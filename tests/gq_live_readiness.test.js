/**
 * 🦅 GARUDA QUANT — MISSION GQ-LIVE-READINESS-001 TEST SUITE
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { DailyMarketAdvisor, getMarketSessionStatus, NSE_HOLIDAYS } = require('../src/services/alphaQuant/dailyMarketAdvisor');
const { CloudAutonomousMarketDesk } = require('../src/trading/cloud/cloudAutonomousMarketDesk');
const { dispatchCommand, detectCommand } = require('../src/services/garudaCommandRouter');
const { evaluateTradeCommand, trackSignalOutcome } = require('../src/services/alphaQuant/tradeCommandService');
const { verifyHashChain, writeDailyHashAnchor, appendHashChainedEntry } = require('../src/services/alphaQuant/math/hashChainedLog');
const { evaluateLiveReadiness } = require('../src/services/alphaQuant/liveReadinessChecklist');
const { RiskSentinel } = require('../src/trading/agents/riskSentinel');

function makePullbackBounceCandles(lastTsSec, count = 65, basePrice = 1000) {
  const bars = [];
  let price = basePrice;
  const unit = basePrice * 0.01; // ~1% ATR band (inside 0.6%..4.5%)
  for (let i = 0; i < count; i++) {
    const ts = lastTsSec - (count - 1 - i) * 86400;
    let open = price;
    let close, high, low, volume = 100000;

    if (i < count - 7) {
      const step = (i % 3 === 2) ? -unit * 0.5 : unit * 0.9;
      close = open + step;
      high = Math.max(open, close) + unit * 0.5;
      low = Math.min(open, close) - unit * 0.5;
    } else if (i < count - 1) {
      close = open - unit * 0.9;
      high = open + unit * 0.2;
      low = close - unit * 0.3;
    } else {
      close = open + unit * 1.1;
      high = close + unit * 0.1;
      low = open - unit * 0.15;
      volume = 180000;
    }

    price = close;
    bars.push({
      timestamp: ts,
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume
    });
  }
  return bars;
}

describe('🦅 MISSION: GQ-LIVE-READINESS-001', () => {
  test('1. /plan & Pre-Market Briefing use single engine with zero contradiction', async () => {
    // Market hours: Wednesday 2026-12-09 11:00 IST => 05:30 UTC
    const now = new Date('2026-12-09T05:30:00Z');
    const lastSec = Math.floor((now.getTime() - 2 * 60000) / 1000); // 2m old
    const mockBars = makePullbackBounceCandles(lastSec, 65, 24000);
    const mockFeed = {
      fetchCandles: async () => mockBars,
      fetchIndiaVix: async () => ({ vix: 13.5, regime: 'NORMAL' })
    };
    const universe = [{ symbol: 'RELIANCE.NS', name: 'Reliance', sector: 'Energy' }];
    const advisor = new DailyMarketAdvisor({ dataFeed: mockFeed, universe });

    const planCmd = await dispatchCommand('/plan', { founderApproved: true, advisor, now });
    const desk = new CloudAutonomousMarketDesk({
      marketDataFeed: mockFeed,
      notifier: { sendMessage: async () => ({ success: true, simulated: true }) },
      stateFilePath: path.join(os.tmpdir(), `desk-state-${Date.now()}.json`),
      alertLogPath: path.join(os.tmpdir(), `desk-alerts-${Date.now()}.json`)
    });
    const preMarket = await desk.generateAndDispatchPreMarketBriefing(true, { advisor, now });

    assert.strictEqual(planCmd.plan.regime, preMarket.plan.regime);
    assert.deepStrictEqual(planCmd.plan.levels, preMarket.plan.levels);
    assert.strictEqual(planCmd.plan.decision, preMarket.plan.decision);
  });

  test('2. Market-hours 10-min stale rule vs Pre-market WAIT vs Weekend/Holiday non-stale', async () => {
    // A) Market hours (11:00 IST) with 15m old data => DATA STALE - NO TRADE
    const mktNow = new Date('2026-12-09T05:30:00Z');
    const staleSec = Math.floor((mktNow.getTime() - 15 * 60000) / 1000);
    const staleBars = makePullbackBounceCandles(staleSec, 65, 24000);
    const staleFeed = {
      fetchCandles: async () => staleBars,
      fetchIndiaVix: async () => ({ vix: 13.5, regime: 'NORMAL' })
    };
    const advisor = new DailyMarketAdvisor({ dataFeed: staleFeed, universe: [{ symbol: 'RELIANCE.NS', name: 'Reliance', sector: 'Energy' }] });
    const staleRes = await advisor.generateDailyPlan({ now: mktNow });
    assert.strictEqual(staleRes.plan.freshnessLabel, 'STALE');
    assert.strictEqual(staleRes.plan.decision, 'NO_TRADE');
    assert.ok(staleRes.message.includes('DATA STALE - NO TRADE'));

    // B) Pre-market (08:45 IST = 03:15 UTC) with yesterday close => PRE-MARKET (pichhla close) & WAIT
    const preNow = new Date('2026-12-09T03:15:00Z');
    const prevCloseSec = Math.floor(new Date('2026-12-08T10:00:00Z').getTime() / 1000);
    const preBars = makePullbackBounceCandles(prevCloseSec, 65, 24000);
    const preAdvisor = new DailyMarketAdvisor({
      dataFeed: { fetchCandles: async () => preBars, fetchIndiaVix: async () => ({ vix: 13.5 }) },
      universe: [{ symbol: 'RELIANCE.NS', name: 'Reliance', sector: 'Energy' }]
    });
    const preRes = await preAdvisor.generateDailyPlan({ now: preNow });
    assert.strictEqual(preRes.plan.freshnessLabel, 'PRE-MARKET (pichhla close)');
    assert.strictEqual(preRes.plan.decision, 'WAIT');
    assert.ok(!preRes.message.includes('DATA STALE - NO TRADE'));

    // C) Weekend (Sunday 2026-12-06 11:00 IST) => not stale-blocked, no TRADE
    const sunNow = new Date('2026-12-06T05:30:00Z');
    const sunRes = await preAdvisor.generateDailyPlan({ now: sunNow });
    assert.notStrictEqual(sunRes.plan.freshnessLabel, 'STALE');
    assert.strictEqual(sunRes.plan.decision, 'NO_TRADE');
  });

  test('3. /trade enforces instrument-level 10m freshness, rejects options, and logs hash-chained stock setup', async () => {
    assert.strictEqual(detectCommand('/trade RELIANCE').command, 'trade');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-trade-'));
    const tradeLog = path.join(tmpDir, 'trade-command-log.jsonl');
    const mktNow = new Date('2026-12-09T05:30:00Z'); // 11:00 IST
    const freshSec = Math.floor((mktNow.getTime() - 2 * 60000) / 1000);
    const staleSec = Math.floor((mktNow.getTime() - 25 * 60000) / 1000);

    // A) Options request => NO_TRADE + explicit message
    const optRes = await evaluateTradeCommand('NIFTY 24500 CE', {
      now: mktNow,
      tradeLogPath: tradeLog,
      dataFeed: { fetchCandles: async () => [] }
    });
    assert.strictEqual(optRes.decision, 'NO_TRADE');
    assert.ok(optRes.message.includes('options ke liye validated strategy nahi hai'));

    // B) NIFTY fresh (2m) but RELIANCE.NS stale (25m) => DATA STALE - NO TRADE
    const staleInstRes = await evaluateTradeCommand('RELIANCE', {
      now: mktNow,
      tradeLogPath: tradeLog,
      dataFeed: {
        fetchCandles: async (sym) => sym === '^NSEI'
          ? makePullbackBounceCandles(freshSec, 65, 24000)
          : makePullbackBounceCandles(staleSec, 65, 1400)
      }
    });
    assert.strictEqual(staleInstRes.decision, 'NO_TRADE');
    assert.ok(staleInstRes.message.includes('DATA STALE - NO TRADE'));

    // C) Valid stock swing setup (both NIFTY & RELIANCE fresh) => TRADE + "yeh paper hai" + confirmToken
    const niftyBullBars = [];
    for (let i = 0; i < 65; i++) {
      const ts = freshSec - (64 - i) * 86400;
      const o = 24000 + i * 25;
      const c = o + 18;
      niftyBullBars.push({ timestamp: ts, open: o, high: c + 5, low: o - 5, close: c, volume: 200000 });
    }
    const validRes = await evaluateTradeCommand('RELIANCE', {
      now: mktNow,
      tradeLogPath: tradeLog,
      dataFeed: {
        fetchCandles: async (sym) => sym === '^NSEI'
          ? niftyBullBars
          : makePullbackBounceCandles(freshSec, 65, 1400)
      }
    });
    assert.strictEqual(validRes.decision, 'TRADE');
    assert.ok(validRes.message.includes('yeh paper hai'));
    assert.ok(validRes.setup && validRes.setup.maxLossInr > 0 && validRes.setup.size >= 1);
    assert.strictEqual(validRes.humanConfirmRequired, true);
    assert.match(validRes.confirmToken, /^PAPER-CONFIRM-[A-F0-9]{8}$/);

    // Verify trade-command-log hash chain
    const chainCheck = verifyHashChain(tradeLog);
    assert.strictEqual(chainCheck.valid, true);
    assert.strictEqual(chainCheck.totalEntries, 3);
  });

  test('4. Outcome tracker records closed trades with costs and hash-chain catches tampering', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-fwd-'));
    const fwdLog = path.join(tmpDir, 'gq-expectancy-forward-paper.jsonl');

    const signal = {
      instrument: 'RELIANCE',
      action: 'BUY',
      entry: 1400,
      stopLoss: 1370,
      target: 1430,
      size: 10
    };
    const bars = [
      { open: 1402, high: 1415, low: 1395, close: 1410 },
      { open: 1412, high: 1435, low: 1408, close: 1432 } // Target hit
    ];
    const tracked = trackSignalOutcome(signal, bars, { forwardLogPath: fwdLog });
    assert.strictEqual(tracked.closed, true);
    assert.strictEqual(tracked.record.outcome, 'TARGET_HIT');
    assert.ok(tracked.record.costInr > 0);
    assert.strictEqual(tracked.record.netPnl, Number((300 - tracked.record.costInr).toFixed(2)));
    assert.strictEqual(verifyHashChain(fwdLog).valid, true);

    // Tamper with 1 byte in fwdLog and verify chain catches it
    const original = fs.readFileSync(fwdLog, 'utf8');
    const tampered = original.replace('"TARGET_HIT"', '"SL_HIT"');
    fs.writeFileSync(fwdLog, tampered, 'utf8');
    const badCheck = verifyHashChain(fwdLog);
    assert.strictEqual(badCheck.valid, false);
    assert.strictEqual(badCheck.brokenAtLine, 1);
  });

  test('5. Live-readiness checklist fails (NOT READY) whenever ANY single gate fails', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-ready-'));
    const goodFwdLog = path.join(tmpDir, 'good-fwd.jsonl');
    for (let i = 0; i < 60; i++) {
      trackSignalOutcome(
        { instrument: 'RELIANCE', action: 'BUY', entry: 1000, stopLoss: 980, target: 1030, size: 10 },
        [{ open: 1005, high: 1035, low: 995, close: 1030 }],
        { forwardLogPath: goodFwdLog }
      );
    }

    const goodOpts = {
      forwardLogPath: goodFwdLog,
      riskSentinel: new RiskSentinel(),
      killSwitchSentinel: new RiskSentinel(),
      brokerSandboxClient: { ping: async () => ({ ok: true, broker: 'SANDBOX_MOCK' }) },
      humanConfirmEnabled: true
    };

    const allPass = await evaluateLiveReadiness(goodOpts);
    assert.strictEqual(allPass.liveAllowed, true);
    assert.strictEqual(allPass.verdict, 'READY');

    // Fail Gate 1: N < 60
    const fewFwd = path.join(tmpDir, 'few-fwd.jsonl');
    trackSignalOutcome(
      { instrument: 'RELIANCE', action: 'BUY', entry: 1000, stopLoss: 980, target: 1030, size: 10 },
      [{ open: 1005, high: 1035, low: 995, close: 1030 }],
      { forwardLogPath: fewFwd }
    );
    assert.strictEqual((await evaluateLiveReadiness({ ...goodOpts, forwardLogPath: fewFwd })).verdict, 'NOT READY');

    // Fail Gate 2 & 3: Negative expectancy / PF < 1.3
    const lossFwd = path.join(tmpDir, 'loss-fwd.jsonl');
    for (let i = 0; i < 60; i++) {
      trackSignalOutcome(
        { instrument: 'RELIANCE', action: 'BUY', entry: 1000, stopLoss: 980, target: 1030, size: 10 },
        [{ open: 995, high: 1002, low: 975, close: 980 }],
        { forwardLogPath: lossFwd }
      );
    }
    assert.strictEqual((await evaluateLiveReadiness({ ...goodOpts, forwardLogPath: lossFwd })).verdict, 'NOT READY');

    // Fail Gate 4: Daily loss cap locked
    const lockedSentinel = new RiskSentinel();
    lockedSentinel.policy.dailyLossLocked = true;
    assert.strictEqual((await evaluateLiveReadiness({ ...goodOpts, riskSentinel: lockedSentinel })).verdict, 'NOT READY');

    // Fail Gate 5: Kill-switch broken
    assert.strictEqual((await evaluateLiveReadiness({ ...goodOpts, killSwitchSentinel: {} })).verdict, 'NOT READY');

    // Fail Gate 6: Broker sandbox unconfigured / failing
    assert.strictEqual((await evaluateLiveReadiness({ ...goodOpts, brokerSandboxClient: null, brokerSandboxUrl: '', brokerSandboxApiKey: '' })).verdict, 'NOT READY');

    // Fail Gate 7: Human confirm disabled
    assert.strictEqual((await evaluateLiveReadiness({ ...goodOpts, humanConfirmEnabled: false })).verdict, 'NOT READY');
  });

  test('6. Externalized 2026-27 NSE holiday calendar & daily hash anchor log', () => {
    assert.ok(NSE_HOLIDAYS.has('2026-10-02'), '2026 Gandhi Jayanti holiday loaded');
    assert.ok(NSE_HOLIDAYS.has('2027-03-26'), '2027 Good Friday holiday loaded');

    // 2027-03-26 11:00 IST (05:30 UTC) -> Friday, must be CLOSED_WEEKEND_HOLIDAY
    const holiday2027 = getMarketSessionStatus(new Date('2027-03-26T05:30:00Z'));
    assert.strictEqual(holiday2027.isClosed, true);
    assert.strictEqual(holiday2027.label, 'MARKET CLOSED (Holiday)');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-anchor-'));
    const tradeLog = path.join(tmpDir, 'trade-command-log.jsonl');
    const fwdLog = path.join(tmpDir, 'gq-expectancy-forward-paper.jsonl');
    const anchorPath = path.join(tmpDir, 'hash-anchors.log');

    const tRec = appendHashChainedEntry(tradeLog, { event: 'TRADE_COMMAND', decision: 'NO_TRADE' });
    const fRec = appendHashChainedEntry(fwdLog, { event: 'PAPER_TRADE_CLOSED', netPnl: 120 });

    const now = new Date('2026-12-09T10:00:00Z');
    const a1 = writeDailyHashAnchor({ anchorPath, tradeLogPath: tradeLog, forwardLogPath: fwdLog, now });
    assert.strictEqual(a1.written, true);
    assert.ok(a1.line.includes(tRec.hash));
    assert.ok(a1.line.includes(fRec.hash));

    // Idempotent on same IST day
    const a2 = writeDailyHashAnchor({ anchorPath, tradeLogPath: tradeLog, forwardLogPath: fwdLog, now });
    assert.strictEqual(a2.written, false);
    assert.strictEqual(a2.reason, 'ALREADY_ANCHORED_TODAY');
    assert.strictEqual(fs.readFileSync(anchorPath, 'utf8').trim().split('\n').length, 1);
  });
});
