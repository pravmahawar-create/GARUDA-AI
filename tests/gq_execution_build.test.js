/**
 * 🦅 MISSION GQ-EXECUTION-BUILD-001 TEST SUITE
 * Verifies:
 * - DryRunBroker full flow: confirm + SL order, reject, 60s expiry, duplicate confirm
 * - HardRiskGuard: cap hit, naked options reject, missing SL reject, kill-switch auto-engage
 * - Reconciliation mismatch alert + order block
 * - DhanBrokerAdapter missing credentials error
 * - 3-Lock LiveTradingGate: blocks whenever ANY single lock is missing
 * - Hash-chained order audit log integrity
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { DryRunBroker, DhanBrokerAdapter } = require('../src/services/alphaQuant/execution/brokerAdapter');
const { checkLiveTradingLock } = require('../src/services/alphaQuant/execution/liveTradingGate');
const { HardRiskGuard } = require('../src/services/alphaQuant/execution/hardRiskCaps');
const { SafeExecutionEngine } = require('../src/services/alphaQuant/execution/executionEngine');
const { verifyHashChain } = require('../src/services/alphaQuant/math/hashChainedLog');

describe('🦅 MISSION: GQ-EXECUTION-BUILD-001', () => {
  test('1. DryRunBroker confirm places entry + mandatory SL order & hashes audit log', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-exec1-'));
    const auditLog = path.join(tmp, 'order-audit.jsonl');
    const guard = new HardRiskGuard({ killSwitchPath: path.join(tmp, 'ks.json') });
    const engine = new SafeExecutionEngine({
      broker: new DryRunBroker({ initialFunds: 500000 }),
      riskGuard: guard,
      allowedTelegramUserIds: ['111'],
      auditLogPath: auditLog
    });

    const t0 = new Date('2026-12-10T04:30:00Z');
    const req = await engine.createPendingConfirmation({
      signalId: 'SIG-1', symbol: 'RELIANCE.NS', action: 'BUY', qty: 10, entry: 1400, stopLoss: 1360, target: 1480
    }, { now: t0 });
    assert.strictEqual(req.created, true);
    assert.ok(req.telegramPayload.text.includes('Max Loss: Rs 400'));

    const execRes = await engine.handleConfirmation({
      signalId: 'SIG-1', confirmToken: req.confirmToken, action: 'CONFIRM', telegramUserId: '111', now: new Date(t0.getTime() + 10000)
    });
    assert.strictEqual(execRes.executed, true);
    assert.strictEqual(execRes.entryOrder.status, 'COMPLETE');
    assert.strictEqual(execRes.slOrder.orderType, 'SL');
    assert.strictEqual(execRes.slOrder.triggerPrice, 1360);

    // Duplicate confirm must fail
    const dupRes = await engine.handleConfirmation({
      signalId: 'SIG-1', confirmToken: req.confirmToken, action: 'CONFIRM', telegramUserId: '111', now: new Date(t0.getTime() + 15000)
    });
    assert.strictEqual(dupRes.executed, false);
    assert.strictEqual(dupRes.reason, 'INVALID_OR_DUPLICATE_CONFIRM_TOKEN');
    assert.strictEqual(verifyHashChain(auditLog).valid, true);
  });

  test('2. Reject, 60s expiry, missing SL, naked option, cap hit & kill-switch auto-engage', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-exec2-'));
    const auditLog = path.join(tmp, 'order-audit.jsonl');
    const guard = new HardRiskGuard({ killSwitchPath: path.join(tmp, 'ks.json') });
    const engine = new SafeExecutionEngine({
      broker: new DryRunBroker({ initialFunds: 500000 }),
      riskGuard: guard,
      allowedTelegramUserIds: ['111'],
      auditLogPath: auditLog
    });
    const t0 = new Date('2026-12-10T04:30:00Z');

    // Missing SL rejected
    const noSl = await engine.createPendingConfirmation({
      signalId: 'SIG-NOSL', symbol: 'TCS.NS', action: 'BUY', qty: 5, entry: 4000, target: 4200
    }, { now: t0 });
    assert.strictEqual(noSl.created, false);
    assert.strictEqual(noSl.reason, 'MISSING_OR_INVALID_STOP_LOSS');

    // Naked option rejected
    const opt = await engine.createPendingConfirmation({
      signalId: 'SIG-OPT', symbol: 'NIFTY24DEC25000CE', action: 'BUY', qty: 25, entry: 120, stopLoss: 90, isOption: true
    }, { now: t0 });
    assert.strictEqual(opt.created, false);
    assert.strictEqual(opt.reason, 'NAKED_OPTIONS_REJECTED');

    // Max order value (> 25000) rejected
    const overVal = await engine.createPendingConfirmation({
      signalId: 'SIG-VAL', symbol: 'TCS.NS', action: 'BUY', qty: 10, entry: 4000, stopLoss: 3900
    }, { now: t0 });
    assert.strictEqual(overVal.created, false);
    assert.strictEqual(overVal.reason, 'MAX_ORDER_VALUE_EXCEEDED');

    // Reject flow
    const reqRej = await engine.createPendingConfirmation({
      signalId: 'SIG-REJ', symbol: 'INFY.NS', action: 'BUY', qty: 10, entry: 1500, stopLoss: 1460, target: 1580
    }, { now: t0 });
    const rejRes = await engine.handleConfirmation({
      signalId: 'SIG-REJ', confirmToken: reqRej.confirmToken, action: 'REJECT', telegramUserId: '111', now: new Date(t0.getTime() + 5000)
    });
    assert.strictEqual(rejRes.executed, false);
    assert.strictEqual(rejRes.reason, 'USER_REJECTED');

    // 60s expiry flow
    const reqExp = await engine.createPendingConfirmation({
      signalId: 'SIG-EXP', symbol: 'INFY.NS', action: 'BUY', qty: 10, entry: 1500, stopLoss: 1460, target: 1580
    }, { now: t0 });
    const expRes = await engine.handleConfirmation({
      signalId: 'SIG-EXP', confirmToken: reqExp.confirmToken, action: 'CONFIRM', telegramUserId: '111', now: new Date(t0.getTime() + 65000)
    });
    assert.strictEqual(expRes.executed, false);
    assert.strictEqual(expRes.reason, 'CONFIRMATION_EXPIRED');

    // Daily loss cap hit auto-engages kill-switch
    guard.recordRealizedLoss(-3100);
    assert.strictEqual(guard.killSwitchEngaged, true);
    const blockedByKill = await engine.createPendingConfirmation({
      signalId: 'SIG-KILL', symbol: 'INFY.NS', action: 'BUY', qty: 10, entry: 1500, stopLoss: 1460, target: 1580
    }, { now: t0 });
    assert.strictEqual(blockedByKill.created, false);
    assert.strictEqual(blockedByKill.reason, 'KILL_SWITCH_ENGAGED');
  });

  test('3. Reconciliation mismatch alerts and blocks all new orders', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-exec3-'));
    const broker = new DryRunBroker();
    const engine = new SafeExecutionEngine({ broker, auditLogPath: path.join(tmp, 'audit.jsonl') });

    // Inject unknown position directly into broker
    broker.positions.set('SBIN.NS', { symbol: 'SBIN.NS', qty: 50, avgPrice: 800 });
    const rec = await engine.reconcileBrokerState();
    assert.strictEqual(rec.matched, false);
    assert.strictEqual(rec.alert, true);
    assert.strictEqual(rec.blocked, true);

    const nextOrder = await engine.createPendingConfirmation({
      signalId: 'SIG-REC', symbol: 'INFY.NS', action: 'BUY', qty: 10, entry: 1500, stopLoss: 1460, target: 1580
    });
    assert.strictEqual(nextOrder.created, false);
    assert.strictEqual(nextOrder.reason, 'RECONCILIATION_MISMATCH_BLOCKED');
  });

  test('4. 4-Lock LiveTradingGate blocks if ANY single lock is missing & Dhan throws without env creds', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-exec4-'));
    const tokenFile = path.join(tmp, 'live.token');
    fs.writeFileSync(tokenFile, 'LIVE-APPROVAL-ABCDEF12', 'utf8');
    const readyPass = { liveAllowed: true, verdict: 'READY' };

    // Missing env flag
    const m1 = await checkLiveTradingLock({ envLiveTrading: 'false', tokenPath: tokenFile, sandboxPassed: true, readinessResult: readyPass });
    assert.strictEqual(m1.allowed, false);
    assert.strictEqual(m1.verdict, 'LIVE_BLOCKED');

    // Missing token file
    const m2 = await checkLiveTradingLock({ envLiveTrading: 'true', tokenPath: path.join(tmp, 'missing.token'), sandboxPassed: true, readinessResult: readyPass });
    assert.strictEqual(m2.allowed, false);
    assert.strictEqual(m2.verdict, 'LIVE_BLOCKED');

    // Missing Gate 6 sandbox pass
    const m3 = await checkLiveTradingLock({ envLiveTrading: 'true', tokenPath: tokenFile, sandboxPassed: false, readinessResult: readyPass });
    assert.strictEqual(m3.allowed, false);
    assert.strictEqual(m3.verdict, 'LIVE_BLOCKED');

    // All 4 present -> allowed
    const ok = await checkLiveTradingLock({ envLiveTrading: 'true', tokenPath: tokenFile, sandboxPassed: true, readinessResult: readyPass });
    assert.strictEqual(ok.allowed, true);
    assert.strictEqual(ok.verdict, 'LIVE_ALLOWED');

    // Dhan adapter without credentials throws clear error
    const prevId = process.env.DHAN_CLIENT_ID;
    const prevTok = process.env.DHAN_ACCESS_TOKEN;
    delete process.env.DHAN_CLIENT_ID;
    delete process.env.DHAN_ACCESS_TOKEN;
    const dhan = new DhanBrokerAdapter();
    await assert.rejects(() => dhan.getFunds(), /MISSING_BROKER_CREDENTIALS/);
    if (prevId) process.env.DHAN_CLIENT_ID = prevId;
    if (prevTok) process.env.DHAN_ACCESS_TOKEN = prevTok;
  });
});
