/**
 * 🦅 GARUDA QUANT — GQ-COPILOT-001 Orchestrator
 * - Dry-run print only (NEVER dispatches to Telegram)
 * - Strictly paper-only (LIVE_TRADING=false, OPTIONS=NO_TRADE)
 * - Chat memory strictly grounded in data/logs/telegram_sent.jsonl + live quote
 */

const { DEFAULT_CONFIG, containsPromiseWords } = require('./gqCopilotConfig');
const { fetchGatedMarketData, defaultYahooFetcher } = require('./feedGate');
const { evaluatePreRegisteredSetups } = require('./setupEngine');
const { appendAlert, getMergedAlerts, computeHitRateStats, verifyHashChain } = require('./alertLedger');
const { evaluateSessionGuard, formatSessionSummary } = require('./sessionGuard');

function formatDryRunAlertText(alert, guardState, hitRate) {
  const lines = [
    `🦅 ${alert.label} | ${alert.symbol} (${alert.setupType})`,
    `• Bias: ${alert.bias}`,
    `• Entry Zone: ₹${alert.entryZone}`,
    `• Stop-Loss (SL): ₹${alert.sl}`,
    `• Target 1 (T1): ₹${alert.t1} | Target 2 (T2): ₹${alert.t2}`,
    `• Invalidation: ₹${alert.invalidation}`,
    `• Valid Till: ${alert.validTillIst}`,
    `• Hit-Rate: ${hitRate.message}`,
    `• Session: ${formatSessionSummary(guardState)}`
  ];
  const text = lines.join('\n');
  if (containsPromiseWords(text)) {
    throw new Error('POLICY_VIOLATION_PROMISE_WORD_DETECTED');
  }
  return text;
}

async function runDryRunScan({
  symbols = ['^NSEI', 'ICICIBANK.NS', 'RELIANCE.NS', 'HDFCBANK.NS', 'SBIN.NS'],
  nowMs = Date.now(),
  logPath = DEFAULT_CONFIG.defaultLogPath,
  fetcher = defaultYahooFetcher,
  virtualCapitalINR = DEFAULT_CONFIG.virtualCapitalINR,
  maxDailyLossINR = DEFAULT_CONFIG.maxDailyLossINR
} = {}) {
  const guard = evaluateSessionGuard({ logPath, nowMs, virtualCapitalINR, maxDailyLossINR });
  if (!guard.allowed) {
    return {
      missionId: DEFAULT_CONFIG.missionId,
      liveTrading: false,
      dryRunOnly: true,
      blocked: true,
      blockReason: guard.blockReason,
      dryRunText: guard.message,
      guard,
      alerts: [],
      feedChecks: []
    };
  }

  const allAlerts = getMergedAlerts(logPath);
  const hitRate = computeHitRateStats(allAlerts);
  const feedChecks = [];
  const generatedAlerts = [];

  for (const symbol of symbols) {
    const currentGuard = evaluateSessionGuard({ logPath, nowMs, virtualCapitalINR, maxDailyLossINR });
    if (!currentGuard.allowed) break;

    const { feed, gate } = await fetchGatedMarketData(symbol, { mode: 'SCALP', interval: '5m', range: '5d', nowMs, fetcher });
    feedChecks.push({ symbol, price: feed.price, ...gate });

    if (!gate.allowed) {
      continue;
    }

    const evalRes = evaluatePreRegisteredSetups({ symbol, bars: feed.bars, nowMs });
    if (evalRes.status === 'SETUP_FOUND' && evalRes.setups.length) {
      const setup = evalRes.setups[0];
      const dryRunMessage = formatDryRunAlertText(setup, currentGuard, hitRate);
      const saved = appendAlert({ ...setup, dryRunMessage }, { nowMs, logPath, virtualCapitalINR });
      generatedAlerts.push({ ...saved, dryRunText: dryRunMessage });
    }
  }

  return {
    missionId: DEFAULT_CONFIG.missionId,
    liveTrading: false,
    dryRunOnly: true,
    blocked: false,
    guard: evaluateSessionGuard({ logPath, nowMs, virtualCapitalINR, maxDailyLossINR }),
    hitRate,
    feedChecks,
    alerts: generatedAlerts
  };
}

async function answerChatMemory(query, {
  logPath = DEFAULT_CONFIG.defaultLogPath,
  nowMs = Date.now(),
  fetcher = defaultYahooFetcher,
  limit = 5
} = {}) {
  const alerts = getMergedAlerts(logPath);
  if (!alerts.length) {
    return { found: false, answer: 'mere paas record nahi', alerts: [], liveQuotes: [] };
  }

  const q = String(query || '').toLowerCase();
  const isMorningQuery = /subah|morning|pehle|pichhle|last|kya hua/i.test(q);
  const recent = alerts.slice(-limit);
  const targetAlerts = isMorningQuery ? recent : recent;

  if (!targetAlerts.length) {
    return { found: false, answer: 'mere paas record nahi', alerts: [], liveQuotes: [] };
  }

  const uniqueSyms = Array.from(new Set(targetAlerts.map((a) => a.symbol)));
  const liveQuotes = {};
  for (const sym of uniqueSyms) {
    try {
      const { feed, gate } = await fetchGatedMarketData(sym, { mode: 'INFO', interval: '5m', range: '1d', nowMs, fetcher });
      liveQuotes[sym] = { price: feed.price, lastTickAgeMin: gate.lastTickAgeMin, allowed: gate.allowed };
    } catch (err) {
      liveQuotes[sym] = { price: null, error: err.message };
    }
  }

  const hitRate = computeHitRateStats(alerts);
  const lines = targetAlerts.map((a) => {
    const lq = liveQuotes[a.symbol];
    const liveStr = lq && lq.price !== null ? `Live ₹${lq.price} (age ${lq.lastTickAgeMin}m)` : 'Live quote unavailable';
    if (a.status === 'CLOSED') {
      return `• [${a.id}] ${a.symbol} (${a.istTime}, ${a.bias} @ ₹${a.entryPrice}) -> Outcome: ${a.outcome} @ ₹${a.exitPrice} | Net P&L: ₹${a.netPnl} (MIS cost ₹${a.misCost}) | ${liveStr}`;
    }
    return `• [${a.id}] ${a.symbol} (${a.istTime}, ${a.bias} @ ₹${a.entryPrice}, SL ₹${a.sl}, T1 ₹${a.t1}) -> Status: OPEN | ${liveStr}`;
  });

  lines.push(`• Hit-Rate: ${hitRate.message}`);

  return {
    found: true,
    answer: lines.join('\n'),
    alerts: targetAlerts,
    liveQuotes,
    hitRate
  };
}

function getOwnerWebSyncState({
  logPath = DEFAULT_CONFIG.defaultLogPath,
  nowMs = Date.now(),
  virtualCapitalINR = DEFAULT_CONFIG.virtualCapitalINR,
  maxDailyLossINR = DEFAULT_CONFIG.maxDailyLossINR
} = {}) {
  const alerts = getMergedAlerts(logPath);
  const session = evaluateSessionGuard({ logPath, nowMs, virtualCapitalINR, maxDailyLossINR });
  const hitRate = computeHitRateStats(alerts);
  const openAlerts = alerts.filter((a) => a.status === 'OPEN');
  const closedAlerts = alerts.filter((a) => a.status === 'CLOSED');
  const chainIntegrity = verifyHashChain(logPath);

  return {
    missionId: DEFAULT_CONFIG.missionId,
    liveTrading: false,
    optionsPolicy: DEFAULT_CONFIG.optionsPolicy,
    session,
    hitRate,
    openAlerts,
    tradeLog: closedAlerts,
    allAlertsCount: alerts.length,
    chainIntegrity
  };
}

module.exports = {
  formatDryRunAlertText,
  runDryRunScan,
  answerChatMemory,
  getOwnerWebSyncState
};
