/**
 * 🦅 GARUDA QUANT — GQ-COPILOT-001 Comprehensive Test Suite
 * Tests: stale feed gate, pre-registered setups, options NO_TRADE, guard triggers,
 * memory strictly from log, no profit-promise words, 401 auth on web sync,
 * hash-chain tamper detection, outcome tracking with MIS costs, N<30 hit-rate gate.
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const express = require('express');
const http = require('http');

const { containsPromiseWords } = require('./gqCopilotConfig');
const { checkFeedFreshness } = require('./feedGate');
const { evaluatePreRegisteredSetups } = require('./setupEngine');
const {
  appendAlert,
  verifyHashChain,
  evaluateOpenAlerts,
  getMergedAlerts,
  computeHitRateStats
} = require('./alertLedger');
const { evaluateSessionGuard, formatSessionSummary } = require('./sessionGuard');
const { runDryRunScan, answerChatMemory, formatDryRunAlertText } = require('./copilotService');
const quantRouter = require('../../../routes/financeQuantRoutes');

function istMs(dateStr, hh, mm) {
  // dateStr YYYY-MM-DD in IST (+05:30)
  return Date.parse(`${dateStr}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`);
}

function buildOrbBars(dateStr = '2026-12-10') {
  const prevDate = '2026-12-09';
  return [
    { timeMs: istMs(prevDate, 9, 15), open: 1000, high: 1015, low: 995, close: 1005, volume: 1000 },
    { timeMs: istMs(prevDate, 15, 10), open: 1005, high: 1010, low: 1000, close: 1008, volume: 1000 },
    { timeMs: istMs(dateStr, 9, 15), open: 1008, high: 1012, low: 1004, close: 1010, volume: 1200 },
    { timeMs: istMs(dateStr, 9, 20), open: 1010, high: 1014, low: 1006, close: 1011, volume: 1100 },
    { timeMs: istMs(dateStr, 9, 25), open: 1011, high: 1013, low: 1005, close: 1009, volume: 1050 },
    // 09:30 breakout strictly above OR_High (1014)
    { timeMs: istMs(dateStr, 9, 30), open: 1010, high: 1018, low: 1009, close: 1017, volume: 2200 }
  ];
}

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-copilot-test-'));
  let passed = 0;

  // 1. Feed gate: stale feed blocks scalp, allows <= 2m, swing allows <= 10m
  {
    const nowMs = istMs('2026-12-10', 10, 30);
    const staleScalp = checkFeedFreshness({ regularMarketTimeMs: nowMs - 2.5 * 60000, nowMs, mode: 'SCALP' });
    assert.strictEqual(staleScalp.allowed, false);
    assert.strictEqual(staleScalp.message, 'Data late hai, abhi scalp nahi.');

    const freshScalp = checkFeedFreshness({ regularMarketTimeMs: nowMs - 1.5 * 60000, nowMs, mode: 'SCALP' });
    assert.strictEqual(freshScalp.allowed, true);

    const swingOk = checkFeedFreshness({ regularMarketTimeMs: nowMs - 8 * 60000, nowMs, mode: 'SWING' });
    assert.strictEqual(swingOk.allowed, true);
    passed++;
    console.log('PASS [1] Feed gate (scalp <=2m block/allow, swing <=10m)');
  }

  // 2. Setup engine: ORB breakout + Options NO_TRADE + UNVALIDATED PAPER IDEA label
  {
    const nowMs = istMs('2026-12-10', 9, 35);
    const res = evaluatePreRegisteredSetups({ symbol: 'ICICIBANK.NS', bars: buildOrbBars('2026-12-10'), nowMs });
    assert.strictEqual(res.status, 'SETUP_FOUND');
    assert.strictEqual(res.setups[0].setupType, 'ORB_BREAKOUT');
    assert.strictEqual(res.setups[0].bias, 'LONG');
    assert.strictEqual(res.setups[0].label, 'UNVALIDATED PAPER IDEA');
    assert.ok(res.setups[0].sl < res.setups[0].entryPrice && res.setups[0].t1 > res.setups[0].entryPrice);

    const optRes = evaluatePreRegisteredSetups({ symbol: 'NIFTY26DEC26000CE', bars: buildOrbBars('2026-12-10'), nowMs, isOption: true });
    assert.strictEqual(optRes.status, 'NO_TRADE');
    passed++;
    console.log('PASS [2] Pre-registered ORB setup & Options NO_TRADE');
  }

  // 3. Profit-promise words check & "profit lock" rule
  {
    const logPath = path.join(tmpDir, 'promise.jsonl');
    const guardZero = evaluateSessionGuard({ logPath, nowMs: istMs('2026-12-10', 10, 0) });
    assert.strictEqual(guardZero.canMentionProfitLock, false);
    assert.ok(!/profit lock/i.test(formatSessionSummary(guardZero)));

    const setup = evaluatePreRegisteredSetups({ symbol: 'ICICIBANK.NS', bars: buildOrbBars('2026-12-10'), nowMs: istMs('2026-12-10', 9, 35) }).setups[0];
    const msg = formatDryRunAlertText(setup, guardZero, { message: 'abhi data kam hai' });
    assert.strictEqual(containsPromiseWords(msg), false);
    assert.ok(msg.includes('UNVALIDATED PAPER IDEA'));
    assert.strictEqual(containsPromiseWords('100% guaranteed pakka profit'), true);
    passed++;
    console.log('PASS [3] Anti-profit-promise & closed-P&L-only profit lock wording');
  }

  // 4. Hash-chain ledger + outcome with MIS cost + tamper detection + N<30 gate
  {
    const logPath = path.join(tmpDir, 'chain.jsonl');
    const t0 = istMs('2026-12-10', 9, 35);
    appendAlert({
      symbol: 'ICICIBANK.NS',
      setupType: 'ORB_BREAKOUT',
      bias: 'LONG',
      entryPrice: 1017,
      entryZone: '1016 - 1018',
      sl: 1004,
      t1: 1027,
      t2: 1032,
      invalidation: 1004,
      validTillIst: '09:50 IST',
      quantity: 10
    }, { nowMs: t0, logPath });

    const barsAfter = [
      { timeMs: istMs('2026-12-10', 9, 40), open: 1017, high: 1020, low: 1015, close: 1019, volume: 1000 },
      { timeMs: istMs('2026-12-10', 9, 45), open: 1019, high: 1033, low: 1018, close: 1031, volume: 1500 }
    ];
    const settled = evaluateOpenAlerts({ 'ICICIBANK.NS': barsAfter }, logPath);
    assert.strictEqual(settled.length, 1);
    assert.strictEqual(settled[0].outcome, 'T2');
    assert.ok(settled[0].misCost > 0);
    assert.strictEqual(settled[0].netPnl, Number((settled[0].grossPnl - settled[0].misCost).toFixed(2)));

    const merged = getMergedAlerts(logPath);
    const hr = computeHitRateStats(merged);
    assert.strictEqual(hr.sufficient, false);
    assert.strictEqual(hr.message, 'abhi data kam hai');

    assert.strictEqual(verifyHashChain(logPath).valid, true);

    // Tamper line 1
    const lines = fs.readFileSync(logPath, 'utf8').trim().split('\n');
    const obj0 = JSON.parse(lines[0]);
    obj0.entryPrice = 9999;
    lines[0] = JSON.stringify(obj0);
    fs.writeFileSync(logPath, lines.join('\n') + '\n');
    const tamperRes = verifyHashChain(logPath);
    assert.strictEqual(tamperRes.valid, false);
    assert.strictEqual(tamperRes.brokenIndex, 0);
    passed++;
    console.log('PASS [4] Hash-chain outcome + MIS cost + N<30 gate + tamper detection');
  }

  // 5. Session guard triggers (2 trades, 2 consecutive losses, daily loss limit, 14:45 cutoff)
  {
    const logLoss = path.join(tmpDir, 'guard_loss.jsonl');
    const barsLoss = [
      { timeMs: istMs('2026-12-10', 9, 40), open: 1000, high: 1002, low: 980, close: 985, volume: 1000 }
    ];
    appendAlert({ symbol: 'SBIN.NS', setupType: 'ORB_BREAKOUT', bias: 'LONG', entryPrice: 1000, entryZone: '999-1001', sl: 985, t1: 1015, t2: 1025, invalidation: 985, validTillIst: '09:50 IST', quantity: 40 }, { nowMs: istMs('2026-12-10', 9, 35), logPath: logLoss });
    evaluateOpenAlerts({ 'SBIN.NS': barsLoss }, logLoss);

    // 1 loss of ~600 + MIS cost; check 14:45 cutoff
    const afterCutoff = evaluateSessionGuard({ logPath: logLoss, nowMs: istMs('2026-12-10', 14, 46) });
    assert.strictEqual(afterCutoff.allowed, false);
    assert.strictEqual(afterCutoff.blockReason, 'AFTER_14_45_IST_CUTOFF');

    // Add 2nd loss -> hits both 2 trades & 2 consecutive losses & > 1000 daily loss
    appendAlert({ symbol: 'RELIANCE.NS', setupType: 'ORB_BREAKOUT', bias: 'LONG', entryPrice: 1000, entryZone: '999-1001', sl: 985, t1: 1015, t2: 1025, invalidation: 985, validTillIst: '10:05 IST', quantity: 40 }, { nowMs: istMs('2026-12-10', 9, 50), logPath: logLoss });
    evaluateOpenAlerts({ 'RELIANCE.NS': [{ timeMs: istMs('2026-12-10', 9, 55), open: 1000, high: 1001, low: 980, close: 985, volume: 1000 }] }, logLoss);

    const gBlocked = evaluateSessionGuard({ logPath: logLoss, nowMs: istMs('2026-12-10', 10, 15) });
    assert.strictEqual(gBlocked.allowed, false);
    assert.strictEqual(gBlocked.message, 'Aaj ke liye bas, kal dekhenge.');

    const dryBlocked = await runDryRunScan({ mode: 'TRADE_IDEA', logPath: logLoss, nowMs: istMs('2026-12-10', 10, 15) });
    assert.strictEqual(dryBlocked.blocked, true);
    assert.strictEqual(dryBlocked.dryRunText, 'Aaj ke liye bas, kal dekhenge.');
    passed++;
    console.log('PASS [5] Session guard triggers (2 trades, 2 losses, daily loss, 14:45 cutoff)');
  }

  // 6. Chat memory strictly from log
  {
    const emptyLog = path.join(tmpDir, 'empty.jsonl');
    const emptyAns = await answerChatMemory('subah wale ka kya hua?', { logPath: emptyLog });
    assert.strictEqual(emptyAns.found, false);
    assert.strictEqual(emptyAns.answer, 'mere paas record nahi');

    const memLog = path.join(tmpDir, 'mem.jsonl');
    const nowMs = istMs('2026-12-10', 11, 0);
    appendAlert({ symbol: 'ICICIBANK.NS', setupType: 'ORB_BREAKOUT', bias: 'LONG', entryPrice: 1665, entryZone: '1664-1666', sl: 1655, t1: 1675, t2: 1682, invalidation: 1655, validTillIst: '09:50 IST', quantity: 6 }, { nowMs: istMs('2026-12-10', 9, 35), logPath: memLog });
    const ans = await answerChatMemory('subah wale ka kya hua?', {
      logPath: memLog,
      nowMs,
      fetcher: async (sym) => ({ symbol: sym, price: 1668.4, regularMarketTimeMs: nowMs - 30000, bars: [] })
    });
    assert.strictEqual(ans.found, true);
    assert.ok(ans.answer.includes('ICICIBANK.NS'));
    assert.ok(ans.answer.includes('1668.4'));
    passed++;
    console.log('PASS [6] Chat memory strictly from log + live quote');
  }

  // 7. Web sync endpoint requires auth (401 without auth, 200 with founder key)
  {
    process.env.FOUNDER_ACCESS_PASSWORD = process.env.FOUNDER_ACCESS_PASSWORD || 'test_founder_pin_gq001';
    const app = express();
    app.use('/api/finance/quant', quantRouter);
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = server.address().port;
    try {
      const unauth = await fetch(`http://127.0.0.1:${port}/api/finance/quant/copilot/state`);
      assert.strictEqual(unauth.status, 401);

      const auth = await fetch(`http://127.0.0.1:${port}/api/finance/quant/copilot/state`, {
        headers: { 'x-founder-pin': process.env.FOUNDER_ACCESS_PASSWORD }
      });
      assert.strictEqual(auth.status, 200);
      const body = await auth.json();
      assert.strictEqual(body.success, true);
      assert.strictEqual(body.liveTrading, false);
      assert.strictEqual(body.optionsPolicy, 'NO_TRADE');
      passed++;
      console.log('PASS [7] Web sync endpoint auth (401 unauthenticated, 200 authenticated)');
    } finally {
      await new Promise((r) => server.close(r));
    }
  }

  fs.rmSync(tmpDir, { recursive: true, force: true });
  console.log(`\nALL ${passed}/7 GQ-COPILOT-001 TESTS PASSED`);
  process.exit(0);
}

runTests().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
