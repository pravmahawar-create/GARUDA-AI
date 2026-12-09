/**
 * 🦅 MISSION GQ-EXECUTION-HARDEN-001 TEST SUITE
 * Covers Items 1-7:
 * 1. LiveGate bound to evaluateLiveReadiness().liveAllowed (N=0 blocks even with env+token+sandbox)
 * 2. Telegram Auth allowlist (ALLOWED_TELEGRAM_USER_IDS)
 * 3. Funds-based caps (0.5% trade, 1% day) + getFunds() failure blocks + inflated config cap ignored
 * 4. SL fail-safe (SL failure -> immediate market exit + alert + persistent kill-switch ON)
 * 5. Idempotency (clientOrderId dedupe on retry) + partial fill SL qty == filledQty
 * 6. Persistent kill-switch survives restart, cleared only by manualUnlock()
 * 7. Gate 6 real sandbox call: env set + HTTP fail = FAIL (NOT READY)
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { checkLiveTradingLock } = require('../src/services/alphaQuant/execution/liveTradingGate');
const { HardRiskGuard } = require('../src/services/alphaQuant/execution/hardRiskCaps');
const { DryRunBroker } = require('../src/services/alphaQuant/execution/brokerAdapter');
const { SafeExecutionEngine } = require('../src/services/alphaQuant/execution/executionEngine');
const { checkBrokerSandbox } = require('../src/services/alphaQuant/liveReadinessChecklist');

describe('🦅 MISSION: GQ-EXECUTION-HARDEN-001', () => {
  test('1. LiveGate blocks when forward N=0 even if env flag, token, and sandbox are true', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-h1-'));
    const tokenFile = path.join(tmp, 'live.token');
    fs.writeFileSync(tokenFile, 'LIVE-APPROVAL-ABCDEF12', 'utf8');
    const emptyFwd = path.join(tmp, 'empty-fwd.jsonl');
    fs.writeFileSync(emptyFwd, '', 'utf8');

    const lock = await checkLiveTradingLock({
      envLiveTrading: 'true',
      tokenPath: tokenFile,
      sandboxPassed: true,
      readinessOptions: {
        forwardLogPath: emptyFwd,
        brokerSandboxClient: { ping: async () => ({ ok: true }) },
        humanConfirmEnabled: true
      }
    });
    assert.strictEqual(lock.allowed, false);
    assert.strictEqual(lock.verdict, 'LIVE_BLOCKED');
    assert.strictEqual(lock.checks.gatesAllPassed, false);
  });

  test('2. Telegram auth rejects unauthorized user & logs alert', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-h2-'));
    const engine = new SafeExecutionEngine({
      broker: new DryRunBroker({ initialFunds: 500000 }),
      riskGuard: new HardRiskGuard({ killSwitchPath: path.join(tmp, 'ks.json') }),
      allowedTelegramUserIds: ['999001'],
      auditLogPath: path.join(tmp, 'audit.jsonl')
    });

    const req = await engine.createPendingConfirmation({
      signalId: 'SIG-TG', symbol: 'INFY.NS', action: 'BUY', qty: 10, entry: 1500, stopLoss: 1460, target: 1580
    });
    assert.strictEqual(req.created, true);

    const bad = await engine.handleConfirmation({
      signalId: 'SIG-TG', confirmToken: req.confirmToken, action: 'CONFIRM', telegramUserId: '123456'
    });
    assert.strictEqual(bad.executed, false);
    assert.strictEqual(bad.alert, true);
    assert.strictEqual(bad.reason, 'UNAUTHORIZED_TELEGRAM_USER');
  });

  test('3. Funds-based caps (0.5%/1%) override inflated config & getFunds failure blocks order', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-h3-'));
    const inflatedCaps = path.join(tmp, 'caps.json');
    fs.writeFileSync(inflatedCaps, JSON.stringify({
      maxLossPerTradeInr: 999999,
      maxLossPerDayInr: 999999,
      maxOpenPositions: 5,
      maxOrderValueInr: 50000,
      rejectNakedOptions: true
    }));

    // With 100,000 funds -> 0.5% trade cap = Rs 500. Order with Rs 600 risk MUST be blocked!
    const engineOk = new SafeExecutionEngine({
      broker: new DryRunBroker({ initialFunds: 100000 }),
      riskGuard: new HardRiskGuard({ capsPath: inflatedCaps, killSwitchPath: path.join(tmp, 'ks1.json') }),
      allowedTelegramUserIds: ['111'],
      auditLogPath: path.join(tmp, 'a1.jsonl')
    });
    const blockedRisk = await engineOk.createPendingConfirmation({
      signalId: 'SIG-CAP', symbol: 'INFY.NS', action: 'BUY', qty: 10, entry: 1500, stopLoss: 1440, target: 1620
    });
    assert.strictEqual(blockedRisk.created, false);
    assert.strictEqual(blockedRisk.reason, 'MAX_LOSS_PER_TRADE_EXCEEDED');

    // getFunds() failure blocks order
    const failBroker = new DryRunBroker();
    failBroker.getFunds = async () => { throw new Error('BROKER_FUNDS_TIMEOUT'); };
    const engineFail = new SafeExecutionEngine({
      broker: failBroker,
      riskGuard: new HardRiskGuard({ killSwitchPath: path.join(tmp, 'ks2.json') }),
      allowedTelegramUserIds: ['111'],
      auditLogPath: path.join(tmp, 'a2.jsonl')
    });
    const blockedFunds = await engineFail.createPendingConfirmation({
      signalId: 'SIG-FF', symbol: 'INFY.NS', action: 'BUY', qty: 10, entry: 1500, stopLoss: 1460, target: 1580
    });
    assert.strictEqual(blockedFunds.created, false);
    assert.strictEqual(blockedFunds.reason, 'FUNDS_FETCH_FAILED');
  });

  test('4. SL fail-safe triggers emergency market exit + persistent kill-switch ON', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-h4-'));
    const ksPath = path.join(tmp, 'ks.json');
    const broker = new DryRunBroker({ initialFunds: 500000 });
    const origPlace = broker.placeOrder.bind(broker);
    broker.placeOrder = async (ord) => {
      if (ord.orderType === 'SL') throw new Error('SL_REJECTED_BY_EXCHANGE');
      return origPlace(ord);
    };

    const guard = new HardRiskGuard({ killSwitchPath: ksPath });
    const engine = new SafeExecutionEngine({
      broker, riskGuard: guard, allowedTelegramUserIds: ['111'], auditLogPath: path.join(tmp, 'audit.jsonl')
    });
    const req = await engine.createPendingConfirmation({
      signalId: 'SIG-SLFAIL', symbol: 'SBIN.NS', action: 'BUY', qty: 10, entry: 800, stopLoss: 780, target: 840
    });
    const res = await engine.handleConfirmation({
      signalId: 'SIG-SLFAIL', confirmToken: req.confirmToken, action: 'CONFIRM', telegramUserId: '111'
    });
    assert.strictEqual(res.executed, false);
    assert.strictEqual(res.reason, 'SL_FAILED_EMERGENCY_EXIT');
    assert.strictEqual(res.killSwitchEngaged, true);
    assert.strictEqual(res.emergencyExit.side, 'SELL');
    // Broker position must be flat (0) after emergency exit
    assert.strictEqual((await broker.getPositions()).length, 0);

    // Item 6: Persistent kill-switch survives restart until manualUnlock()
    const restartedGuard = new HardRiskGuard({ killSwitchPath: ksPath });
    assert.strictEqual(restartedGuard.killSwitchEngaged, true);
    assert.strictEqual(restartedGuard.manualUnlock('WRONG').unlocked, false);
    assert.strictEqual(restartedGuard.manualUnlock('UNLOCK-KILLSWITCH-1234AB').unlocked, true);
    assert.strictEqual(restartedGuard.killSwitchEngaged, false);
  });

  test('5. Idempotent clientOrderId deduplicates retries & partial fill sets SL qty == filledQty', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-h5-'));
    const broker = new DryRunBroker({ initialFunds: 500000 });
    const origPlace = broker.placeOrder.bind(broker);
    let placeCalls = 0;
    broker.placeOrder = async (ord) => {
      placeCalls++;
      if (ord.orderType === 'MARKET') {
        return origPlace({ ...ord, filledQty: 6 }); // partial fill: 6 out of 10
      }
      return origPlace(ord);
    };

    const engine = new SafeExecutionEngine({
      broker,
      riskGuard: new HardRiskGuard({ killSwitchPath: path.join(tmp, 'ks.json') }),
      allowedTelegramUserIds: ['111'],
      auditLogPath: path.join(tmp, 'audit.jsonl')
    });
    const req = await engine.createPendingConfirmation({
      signalId: 'SIG-PARTIAL', symbol: 'INFY.NS', action: 'BUY', qty: 10, entry: 1500, stopLoss: 1460, target: 1580
    });
    const res = await engine.handleConfirmation({
      signalId: 'SIG-PARTIAL', confirmToken: req.confirmToken, action: 'CONFIRM', telegramUserId: '111'
    });
    assert.strictEqual(res.executed, true);
    assert.strictEqual(res.filledQty, 6);
    assert.strictEqual(res.slOrder.qty, 6);

    // Simulate idempotent retry via _placeIdempotentOrder
    const callsBefore = placeCalls;
    const retry = await engine._placeIdempotentOrder({
      clientOrderId: 'GQ-SIG-PARTIAL-ENTRY', symbol: 'INFY.NS', side: 'BUY', qty: 10, orderType: 'MARKET', price: 1500
    });
    assert.strictEqual(retry.deduplicated, true);
    assert.strictEqual(placeCalls, callsBefore);
  });

  test('7. Gate 6 fails when env vars are set but sandbox HTTP endpoint fails', async () => {
    const origFetch = global.fetch;
    global.fetch = async () => ({ ok: false, status: 500 });
    try {
      const res = await checkBrokerSandbox({
        brokerSandboxUrl: 'https://sandbox.example.invalid/ping',
        brokerSandboxApiKey: 'dummy-key'
      });
      assert.strictEqual(res.passed, false);
      assert.ok(res.detail.includes('500 FAIL'));
    } finally {
      global.fetch = origFetch;
    }
  });
});
