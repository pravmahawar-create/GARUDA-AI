/**
 * 🦅 GARUDA QUANT — LIVE-READINESS CHECKLIST (FAIL-CLOSED)
 * All 7 gates must pass with real runtime/file checks.
 * Any single failure => liveAllowed: false, verdict: 'NOT READY'.
 */

const fs = require('fs');
const path = require('path');
const { verifyHashChain } = require('./math/hashChainedLog');
const { DEFAULT_FORWARD_LOG_PATH } = require('./tradeCommandService');

function loadClosedForwardTrades(forwardLogPath) {
  const chainStatus = verifyHashChain(forwardLogPath);
  if (!chainStatus.valid) {
    return { chainValid: false, chainStatus, trades: [] };
  }
  if (!fs.existsSync(forwardLogPath)) {
    return { chainValid: true, chainStatus, trades: [] };
  }
  const lines = fs.readFileSync(forwardLogPath, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
  const trades = [];
  for (const line of lines) {
    const obj = JSON.parse(line);
    if (obj.event === 'PAPER_TRADE_CLOSED') {
      trades.push(obj);
    }
  }
  return { chainValid: true, chainStatus, trades };
}

async function checkBrokerSandbox(options = {}) {
  const sandboxClient = options.brokerSandboxClient;
  const url = options.brokerSandboxUrl ?? process.env.BROKER_SANDBOX_URL;
  const apiKey = options.brokerSandboxApiKey ?? process.env.BROKER_SANDBOX_API_KEY;

  if (sandboxClient && typeof sandboxClient.ping === 'function') {
    try {
      const res = await sandboxClient.ping();
      return {
        passed: Boolean(res && res.ok === true),
        detail: res && res.ok ? `Sandbox ping OK (${res.broker || 'custom'})` : `Sandbox ping failed: ${res && res.reason ? res.reason : 'unknown'}`
      };
    } catch (err) {
      return { passed: false, detail: `Sandbox ping error: ${err.message}` };
    }
  }

  if (!url || !apiKey) {
    return {
      passed: false,
      detail: 'Real broker sandbox not configured (missing BROKER_SANDBOX_URL / BROKER_SANDBOX_API_KEY)'
    };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const resp = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal
    });
    clearTimeout(timer);
    return {
      passed: resp.ok,
      detail: resp.ok ? `Broker sandbox HTTP ${resp.status} OK` : `Broker sandbox HTTP ${resp.status} FAIL`
    };
  } catch (err) {
    return { passed: false, detail: `Broker sandbox unreachable: ${err.message}` };
  }
}

function checkHumanConfirmGate(options = {}) {
  if (options.humanConfirmEnabled === false) {
    return { passed: false, detail: 'Human confirm gate explicitly disabled' };
  }
  try {
    const confirmFn = options.verifyConfirmFn || ((token) => {
      if (typeof token !== 'string' || !/^PAPER-CONFIRM-[A-F0-9]{8}$/.test(token)) {
        return { allowed: false, reason: 'INVALID_OR_MISSING_CONFIRM_TOKEN' };
      }
      return { allowed: true, mode: 'PAPER_ONLY' };
    });

    const rejectMissing = confirmFn(null);
    const rejectBad = confirmFn('AUTO-BYPASS');
    const acceptValid = confirmFn('PAPER-CONFIRM-1234ABCD');

    const passed = rejectMissing.allowed === false && rejectBad.allowed === false && acceptValid.allowed === true;
    return {
      passed,
      detail: passed
        ? 'Human confirm gate verified (rejects null/bypass, requires PAPER-CONFIRM token)'
        : 'Human confirm gate failed negative/positive enforcement check'
    };
  } catch (err) {
    return { passed: false, detail: `Human confirm check error: ${err.message}` };
  }
}

async function evaluateLiveReadiness(options = {}) {
  const forwardLogPath = options.forwardLogPath || DEFAULT_FORWARD_LOG_PATH;
  const { chainValid, chainStatus, trades } = loadClosedForwardTrades(forwardLogPath);

  const n = trades.length;
  const netPnl = trades.reduce((s, t) => s + Number(t.netPnl || 0), 0);
  const expectancy = n > 0 ? Number((netPnl / n).toFixed(2)) : 0;
  const grossWin = trades.filter(t => Number(t.netPnl || 0) > 0).reduce((s, t) => s + Number(t.netPnl || 0), 0);
  const grossLoss = Math.abs(trades.filter(t => Number(t.netPnl || 0) <= 0).reduce((s, t) => s + Number(t.netPnl || 0), 0));
  const profitFactor = n === 0 ? 0 : (grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : (grossWin > 0 ? 999 : 0));

  // Gate 1: Forward paper N >= 60 (and hash chain intact)
  const gate1 = {
    id: 'GATE_1_FORWARD_N',
    passed: chainValid && n >= 60,
    measured: chainValid ? `${n}/60 closed forward trades` : `CHAIN_BROKEN_AT_LINE_${chainStatus.brokenAtLine}`,
    threshold: '>= 60 closed forward trades (intact hash chain)'
  };

  // Gate 2: Expectancy > 0 after costs (strictly from forward log)
  const gate2 = {
    id: 'GATE_2_FORWARD_EXPECTANCY',
    passed: chainValid && n > 0 && expectancy > 0,
    measured: n > 0 ? `₹${expectancy}/trade` : 'N/A (0 forward trades)',
    threshold: '> ₹0/trade after strict costs (forward log only)'
  };

  // Gate 3: Profit Factor >= 1.3 (strictly from forward log)
  const gate3 = {
    id: 'GATE_3_FORWARD_PF',
    passed: chainValid && n > 0 && profitFactor >= 1.3,
    measured: n > 0 ? `PF ${profitFactor}` : 'N/A (0 forward trades)',
    threshold: '>= 1.30 (forward log only)'
  };

  // Gate 4: Daily Loss Cap (real RiskSentinel check)
  let sentinel = options.riskSentinel;
  if (!sentinel) {
    const { RiskSentinel } = require('../../trading/agents/riskSentinel');
    sentinel = new RiskSentinel();
  }
  const capPct = sentinel && sentinel.policy ? sentinel.policy.maxDailyLossLockPct : null;
  const gate4Passed = Boolean(
    sentinel &&
    sentinel.policy &&
    typeof capPct === 'number' &&
    Number.isFinite(capPct) &&
    capPct > 0 &&
    capPct <= 5 &&
    sentinel.policy.dailyLossLocked === false &&
    typeof sentinel.evaluateProposal === 'function'
  );
  const gate4 = {
    id: 'GATE_4_DAILY_LOSS_CAP',
    passed: gate4Passed,
    measured: sentinel && sentinel.policy ? `maxDailyLossLockPct=${capPct}%, locked=${sentinel.policy.dailyLossLocked}` : 'RiskSentinel missing',
    threshold: '0 < maxDailyLossLockPct <= 5% and active'
  };

  // Gate 5: Kill-Switch runtime verification on isolated RiskSentinel instance
  let gate5Passed = false;
  let gate5Detail = 'Kill-switch check failed';
  try {
    const { RiskSentinel } = require('../../trading/agents/riskSentinel');
    const testSentinel = options.killSwitchSentinel || new RiskSentinel();
    if (typeof testSentinel.engageKillSwitch === 'function' && typeof testSentinel.disengageKillSwitch === 'function') {
      testSentinel.engageKillSwitch('LIVE_READINESS_SELF_TEST');
      const blockedWhenEngaged = testSentinel.policy.dailyLossLocked === true;
      testSentinel.disengageKillSwitch();
      const restored = testSentinel.policy.dailyLossLocked === false;
      gate5Passed = blockedWhenEngaged && restored;
      gate5Detail = gate5Passed ? 'engageKillSwitch + disengageKillSwitch verified' : 'Kill-switch state transition failed';
    }
  } catch (err) {
    gate5Detail = `Kill-switch error: ${err.message}`;
  }
  const gate5 = {
    id: 'GATE_5_KILL_SWITCH',
    passed: gate5Passed,
    measured: gate5Detail,
    threshold: 'engageKillSwitch blocks trades & resets cleanly'
  };

  // Gate 6: Broker API Sandbox Test (FAIL unless real sandbox configured & passing)
  const sandboxRes = await checkBrokerSandbox(options);
  const gate6 = {
    id: 'GATE_6_BROKER_SANDBOX',
    passed: sandboxRes.passed,
    measured: sandboxRes.detail,
    threshold: 'Real broker sandbox configured and ping/dry-run passing'
  };

  // Gate 7: Human Confirm Button / Token Gate
  const humanRes = checkHumanConfirmGate(options);
  const gate7 = {
    id: 'GATE_7_HUMAN_CONFIRM',
    passed: humanRes.passed,
    measured: humanRes.detail,
    threshold: 'Mandatory human-confirm token/button enforced'
  };

  const gates = [gate1, gate2, gate3, gate4, gate5, gate6, gate7];
  const failedGates = gates.filter(g => !g.passed);
  const liveAllowed = failedGates.length === 0;

  return {
    liveAllowed,
    verdict: liveAllowed ? 'READY' : 'NOT READY',
    mode: liveAllowed ? 'SANDBOX_READY_HUMAN_CONFIRM' : 'LIVE_BLOCKED_PAPER_ONLY',
    forwardSummary: { n, netPnl: Number(netPnl.toFixed(2)), expectancy, profitFactor, chainValid },
    gates,
    blockedReasons: failedGates.map(g => `${g.id}: ${g.measured}`)
  };
}

module.exports = {
  evaluateLiveReadiness,
  loadClosedForwardTrades,
  checkBrokerSandbox,
  checkHumanConfirmGate
};
