/**
 * 🦅 GARUDA QUANT — HARDENED 4-LOCK LIVE TRADING GATE
 * LIVE_TRADING defaults to FALSE.
 * Requires ALL FOUR to permit a live order:
 * 1) env LIVE_TRADING === 'true'
 * 2) manual approval token file containing /^LIVE-APPROVAL-[A-F0-9]{8,}$/
 * 3) Gate 6 real sandbox pass (sandboxPassed === true)
 * 4) evaluateLiveReadiness().liveAllowed === true (ALL Gates 1-7 passed)
 * Missing ANY single condition => LIVE_BLOCKED.
 */

const fs = require('fs');
const path = require('path');
const { evaluateLiveReadiness } = require('../liveReadinessChecklist');

const DEFAULT_TOKEN_PATH = path.join(__dirname, '..', '..', '..', '..', 'data', 'aq003v2', 'live-approval.token');

async function checkLiveTradingLock(options = {}) {
  const envFlag = (options.envLiveTrading ?? process.env.LIVE_TRADING) === 'true';
  const tokenPath = options.tokenPath || process.env.LIVE_APPROVAL_TOKEN_PATH || DEFAULT_TOKEN_PATH;
  const sandboxPassed = options.sandboxPassed === true;

  let tokenValid = false;
  if (tokenPath && fs.existsSync(tokenPath)) {
    const content = fs.readFileSync(tokenPath, 'utf8').trim();
    tokenValid = /^LIVE-APPROVAL-[A-F0-9]{8,}$/.test(content);
  }

  let readiness = options.readinessResult || null;
  if (!readiness) {
    readiness = await evaluateLiveReadiness(options.readinessOptions || {});
  }
  const gatesAllPassed = readiness && readiness.liveAllowed === true;

  const missing = [];
  if (!envFlag) missing.push('ENV_LIVE_TRADING_NOT_TRUE');
  if (!tokenValid) missing.push('MANUAL_APPROVAL_TOKEN_MISSING_OR_INVALID');
  if (!sandboxPassed) missing.push('GATE_6_SANDBOX_NOT_PASSED');
  if (!gatesAllPassed) missing.push(`LIVE_READINESS_GATES_FAILED (${readiness?.verdict || 'NOT READY'})`);

  const allowed = missing.length === 0;
  return {
    allowed,
    verdict: allowed ? 'LIVE_ALLOWED' : 'LIVE_BLOCKED',
    checks: { envFlag, tokenValid, sandboxPassed, gatesAllPassed },
    missing
  };
}

module.exports = { checkLiveTradingLock, DEFAULT_TOKEN_PATH };
