/**
 * 🦅 GARUDA QUANT — GQ-COPILOT-001 Session Risk Guard
 * Virtual Capital: Rs 20,000 (configurable)
 * Rules:
 *   - Stop new alerts if 2 trades completed today OR 2 consecutive losses OR daily loss limit hit
 *     -> "Aaj ke liye bas, kal dekhenge."
 *   - No new intraday alerts after 14:45 IST
 *   - "profit lock" wording ONLY allowed when closedTradesCount > 0 && realizedNetPnlToday > 0
 */

const { DEFAULT_CONFIG, getDefaultLogPath, getIstClock } = require('./gqCopilotConfig');
const { getMergedAlerts } = require('./alertLedger');

function evaluateSessionGuard({
  logPath = getDefaultLogPath(),
  nowMs = Date.now(),
  virtualCapitalINR = DEFAULT_CONFIG.virtualCapitalINR,
  maxDailyLossINR = DEFAULT_CONFIG.maxDailyLossINR,
  maxAlertsPerDay = DEFAULT_CONFIG.maxAlertsPerDay
} = {}) {
  const clk = getIstClock(nowMs);
  const allAlerts = getMergedAlerts(logPath);
  const todayAlerts = allAlerts.filter((a) => a.istDate === clk.istDate);
  const closedToday = todayAlerts.filter((a) => a.status === 'CLOSED');
  const openToday = todayAlerts.filter((a) => a.status === 'OPEN');

  const realizedNetPnlToday = Number(
    closedToday.reduce((sum, a) => sum + Number(a.netPnl || 0), 0).toFixed(2)
  );

  let consecutiveLosses = 0;
  for (let i = closedToday.length - 1; i >= 0; i--) {
    if (Number(closedToday[i].netPnl || 0) < 0) consecutiveLosses++;
    else break;
  }

  let blocked = false;
  let blockReason = null;
  let message = 'SESSION_ACTIVE';

  if (clk.totalMinutes >= DEFAULT_CONFIG.intradayCutoffMinutesIst) {
    blocked = true;
    blockReason = 'AFTER_14_45_IST_CUTOFF';
    message = '14:45 IST ke baad koi naya intraday alert nahi. Aaj ke liye bas, kal dekhenge.';
  } else if (todayAlerts.length >= maxAlertsPerDay) {
    blocked = true;
    blockReason = 'MAX_ALERTS_4_REACHED';
    message = 'Aaj ke liye bas, kal dekhenge.';
  } else if (closedToday.length >= DEFAULT_CONFIG.maxTradesPerDay) {
    blocked = true;
    blockReason = 'MAX_TRADES_2_REACHED';
    message = 'Aaj ke liye bas, kal dekhenge.';
  } else if (consecutiveLosses >= DEFAULT_CONFIG.maxConsecutiveLosses) {
    blocked = true;
    blockReason = 'TWO_CONSECUTIVE_LOSSES';
    message = 'Aaj ke liye bas, kal dekhenge.';
  } else if (realizedNetPnlToday <= -Math.abs(maxDailyLossINR)) {
    blocked = true;
    blockReason = 'DAILY_MAX_LOSS_HIT';
    message = 'Aaj ke liye bas, kal dekhenge.';
  }

  const canMentionProfitLock = closedToday.length > 0 && realizedNetPnlToday > 0;

  return {
    istDate: clk.istDate,
    istTime: clk.istTime,
    virtualCapitalINR,
    maxDailyLossINR,
    tradesCountToday: todayAlerts.length,
    closedTradesCount: closedToday.length,
    openTradesCount: openToday.length,
    consecutiveLosses,
    realizedNetPnlToday,
    canMentionProfitLock,
    allowed: !blocked,
    blockReason,
    message
  };
}

function formatSessionSummary(guardState) {
  if (guardState.canMentionProfitLock) {
    return `Aaj ${guardState.closedTradesCount} closed trade(s) par ₹${guardState.realizedNetPnlToday} net paper profit lock hua hai (virtual capital ₹${guardState.virtualCapitalINR}). ${guardState.allowed ? 'Next setup check active.' : guardState.message}`;
  }
  return `Aaj closed paper trades: ${guardState.closedTradesCount}, realized P&L: ₹${guardState.realizedNetPnlToday} (virtual capital ₹${guardState.virtualCapitalINR}). ${guardState.allowed ? 'Session active.' : guardState.message}`;
}

module.exports = {
  evaluateSessionGuard,
  formatSessionSummary
};
