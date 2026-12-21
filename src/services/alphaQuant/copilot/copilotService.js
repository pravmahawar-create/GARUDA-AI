/**
 * 🦅 GARUDA QUANT — GQ-COPILOT-001/002 Orchestrator
 * - runCopilotCycle(): single scan + outcome cycle (dry-run or owner-only Telegram)
 * - Strictly paper-only (LIVE_TRADING=false, OPTIONS=NO_TRADE)
 * - Chat memory strictly grounded in DATA_DIR/logs/telegram_sent.jsonl + live quote
 * - Daily scoreboard with MIS-adjusted paper P&L and same-day NIFTY move
 */

const { DEFAULT_CONFIG, INTRADAY_SETUP_STATUS, canEnableIntradaySetup, getDefaultLogPath, getIstClock, containsPromiseWords } = require('./gqCopilotConfig');
const { fetchGatedMarketData, getDefaultMarketFetcher } = require('./feedGate');
const { formatDataSourceLabel, shortSourceTag } = require('../motilalMarketData');
const { evaluatePreRegisteredSetups, splitSessionBars } = require('./setupEngine');
const { appendAlert, evaluateOpenAlerts, getMergedAlerts, computeHitRateStats, verifyHashChain } = require('./alertLedger');
const { evaluateSessionGuard, formatSessionSummary } = require('./sessionGuard');

function computePivotLevels(bars, istDate) {
  const { prevHlc } = splitSessionBars(bars, istDate);
  if (!prevHlc) return null;
  const h = prevHlc.high;
  const l = prevHlc.low;
  const c = prevHlc.close;
  const p = (h + l + c) / 3;
  const r1 = 2 * p - l;
  const s1 = 2 * p - h;
  const r2 = p + (h - l);
  const s2 = p - (h - l);
  const r3 = h + 2 * (p - l);
  const s3 = l - 2 * (h - p);
  return {
    p: Number(p.toFixed(2)),
    r1: Number(r1.toFixed(2)),
    r2: Number(r2.toFixed(2)),
    r3: Number(r3.toFixed(2)),
    s1: Number(s1.toFixed(2)),
    s2: Number(s2.toFixed(2)),
    s3: Number(s3.toFixed(2))
  };
}

async function runInfoOnlyBriefing({
  dryRun = true,
  nowMs = Date.now(),
  dataDir = null,
  fetcher = getDefaultMarketFetcher(),
  telegramSender = defaultTelegramOwnerSender,
  ownerChatId = process.env.TELEGRAM_FOUNDER_CHAT_ID,
  maxDailyLossINR = DEFAULT_CONFIG.maxDailyLossINR
} = {}) {
  const clk = getIstClock(nowMs);
  const indices = ['^NSEI', '^NSEBANK'];
  const snapshots = {};
  for (const sym of indices) {
    try {
      const { feed, gate } = await fetchGatedMarketData(sym, { mode: 'INFO', interval: '5m', range: '5d', nowMs, fetcher });
      const pivots = computePivotLevels(feed.bars, clk.istDate);
      snapshots[sym] = {
        price: feed.price,
        prevClose: feed.prevClose,
        lastTickAgeMin: gate.lastTickAgeMin,
        dataSource: gate.dataSource || feed.dataSource || 'UNKNOWN_SOURCE',
        isBrokerLive: Boolean(feed.isBrokerLive),
        motilalFallbackReason: feed.motilalFallbackReason || null,
        pivots
      };
    } catch (err) {
      snapshots[sym] = { price: null, lastTickAgeMin: null, dataSource: 'FEED_ERROR', isBrokerLive: false, pivots: null, error: err.message };
    }
  }

  const nifty = snapshots['^NSEI'];
  let regime = 'SIDEWAYS';
  if (nifty && nifty.price && nifty.prevClose) {
    const chgPct = ((nifty.price - nifty.prevClose) / nifty.prevClose) * 100;
    if (chgPct >= 0.35) regime = 'BULLISH';
    else if (chgPct <= -0.35) regime = 'BEARISH';
  }

  const fmtIdx = (label, snap) => {
    const tag = snap && snap.dataSource ? ` [${shortSourceTag(snap.dataSource)}]` : '';
    if (!snap || !snap.pivots) return `• ${label}: ₹${snap?.price ?? 'N/A'}${tag} (age ${snap?.lastTickAgeMin ?? 'N/A'}m) | Pivots unavailable`;
    const pv = snap.pivots;
    return `• ${label}: ₹${snap.price}${tag} (age ${snap.lastTickAgeMin}m) | R1 ${pv.r1}, R2 ${pv.r2}, R3 ${pv.r3} | S1 ${pv.s1}, S2 ${pv.s2}, S3 ${pv.s3}`;
  };

  const sources = Array.from(new Set(Object.values(snapshots).map((s) => s.dataSource).filter(Boolean)));
  const sourceLine = sources.length
    ? sources.map((s) => formatDataSourceLabel(s)).join(' / ')
    : 'UNKNOWN_SOURCE';

  const text = [
    `🦅 GARUDA QUANT — INFO ONLY BRIEFING (${clk.istDate} ${clk.istTime})`,
    `• Data Source: ${sourceLine}`,
    `• Market Regime: ${regime}`,
    fmtIdx('NIFTY 50', snapshots['^NSEI']),
    fmtIdx('BANKNIFTY', snapshots['^NSEBANK']),
    `• Status: aaj koi validated setup nahi (ORB/Pivot/VWAP: NEGATIVE_60D locked)`,
    `• Aaj ka Max Nuksan Limit: ₹${maxDailyLossINR} (PAPER ONLY)`
  ].join('\n');

  let dispatch = { dryRun: true };
  if (!dryRun) {
    if (!ownerChatId) throw new Error('OWNER_CHAT_ID_REQUIRED');
    dispatch = await telegramSender(text, ownerChatId);
  }

  return {
    missionId: DEFAULT_CONFIG.missionId,
    mode: 'INFO_ONLY',
    liveTrading: false,
    dryRun,
    regime,
    snapshots,
    text,
    dispatch,
    alerts: []
  };
}

function formatSimpleHindiAlert(alert, { pivots = null, maxLossPerTradeINR = DEFAULT_CONFIG.maxLossPerTradeINR, guardState, hitRate, dataSource = null, barsSource = null }) {
  const rsLine = pivots
    ? `• R/S Levels: Support S1 ₹${pivots.s1} | Pivot ₹${pivots.p} | Resistance R1 ₹${pivots.r1}`
    : `• Invalidation Level: ₹${alert.invalidation}`;
  const sourceDetail = dataSource
    ? (barsSource && barsSource !== dataSource ? `${formatDataSourceLabel(dataSource)} (bars: ${barsSource})` : formatDataSourceLabel(dataSource))
    : null;
  const lines = [
    `🦅 ${alert.label} | ${alert.symbol} (${alert.setupType})`,
    ...(sourceDetail ? [`• Data Source: ${sourceDetail}`] : []),
    `• Disha (Bias): ${alert.bias === 'LONG' ? 'UPAR (BUY)' : 'NEECHE (SELL)'}`,
    `• Entry Zone: ₹${alert.entryZone}`,
    rsLine,
    `• Stop-Loss (SL): ₹${alert.sl}`,
    `• Target 1 (T1): ₹${alert.t1} | Target 2 (T2): ₹${alert.t2}`,
    `• Max Nuksan (Paper Cap): ₹${maxLossPerTradeINR}`,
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

function formatClosedOutcomeMessage(ev) {
  const text = [
    `📊 UNVALIDATED PAPER IDEA — OUTCOME CLOSED`,
    `• Alert ID: ${ev.alertId} (${ev.symbol})`,
    `• Result: ${ev.outcome} @ ₹${ev.exitPrice} (${ev.closedAtIst})`,
    `• Gross P&L: ₹${ev.grossPnl} | MIS Cost: ₹${ev.misCost} | Net P&L: ₹${ev.netPnl}`
  ].join('\n');
  if (containsPromiseWords(text)) {
    throw new Error('POLICY_VIOLATION_PROMISE_WORD_DETECTED');
  }
  return text;
}

async function defaultTelegramOwnerSender(text, ownerChatId) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = ownerChatId || process.env.TELEGRAM_FOUNDER_CHAT_ID;
  if (!token || !chatId) {
    return { sent: false, reason: 'TELEGRAM_OWNER_CREDENTIALS_MISSING' };
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text })
  });
  const json = await res.json().catch(() => ({}));
  return { sent: Boolean(json && json.ok), response: json };
}

async function runCopilotCycle({
  mode = DEFAULT_CONFIG.copilotMode,
  dryRun = true,
  symbols = ['^NSEI', 'ICICIBANK.NS', 'RELIANCE.NS', 'HDFCBANK.NS', 'SBIN.NS'],
  nowMs = Date.now(),
  dataDir = null,
  logPath = null,
  fetcher = getDefaultMarketFetcher(),
  telegramSender = defaultTelegramOwnerSender,
  ownerChatId = process.env.TELEGRAM_FOUNDER_CHAT_ID,
  virtualCapitalINR = DEFAULT_CONFIG.virtualCapitalINR,
  maxLossPerTradeINR = DEFAULT_CONFIG.maxLossPerTradeINR,
  maxDailyLossINR = DEFAULT_CONFIG.maxDailyLossINR,
  feedBlocked = false,
  newPreregistrationDocPath = null,
  freshForwardClosedCount = 0
} = {}) {
  if (mode === 'INFO_ONLY') {
    return runInfoOnlyBriefing({ dryRun, nowMs, dataDir, fetcher, telegramSender, ownerChatId, maxDailyLossINR });
  }
  const resolvedLogPath = logPath || getDefaultLogPath(dataDir);
  const clk = getIstClock(nowMs);
  const inMarketWindow =
    clk.totalMinutes >= DEFAULT_CONFIG.copilotScanStartMinutesIst &&
    clk.totalMinutes <= DEFAULT_CONFIG.intradayCutoffMinutesIst;

  const feedChecks = [];
  const barsBySymbol = {};
  for (const symbol of symbols) {
    try {
      const { feed, gate } = await fetchGatedMarketData(symbol, { mode: 'SCALP', interval: '5m', range: '5d', nowMs, fetcher });
      feedChecks.push({ symbol, price: feed.price, ...gate });
      if (gate.allowed) barsBySymbol[symbol] = feed.bars;
    } catch (err) {
      feedChecks.push({ symbol, price: null, allowed: false, mode: 'SCALP', message: err.message });
    }
  }

  // Evaluate open alerts for closed outcomes (follow-up ONLY for closed trades)
  const settledOutcomes = evaluateOpenAlerts(barsBySymbol, resolvedLogPath);
  const outcomeFollowUps = [];
  for (const ev of settledOutcomes) {
    const followUpText = formatClosedOutcomeMessage(ev);
    let dispatch = { dryRun: true };
    if (!dryRun) {
      if (!ownerChatId) throw new Error('OWNER_CHAT_ID_REQUIRED');
      dispatch = await telegramSender(followUpText, ownerChatId);
    }
    outcomeFollowUps.push({ alertId: ev.alertId, outcome: ev.outcome, text: followUpText, dispatch });
  }

  if (feedBlocked) {
    return {
      missionId: DEFAULT_CONFIG.missionId,
      liveTrading: false,
      dryRun,
      blocked: true,
      blockReason: 'DATA_FEED_BLOCKED',
      dryRunText: 'Data feed blocked — scalp alerts band hain.',
      feedChecks,
      outcomeFollowUps,
      alerts: []
    };
  }

  if (!inMarketWindow) {
    return {
      missionId: DEFAULT_CONFIG.missionId,
      liveTrading: false,
      dryRun,
      blocked: true,
      blockReason: 'OUTSIDE_MARKET_HOURS_0920_1445_IST',
      dryRunText: `Market hours (09:20-14:45 IST) ke bahar (${clk.istTime}) — naya alert nahi.`,
      feedChecks,
      outcomeFollowUps,
      alerts: []
    };
  }

  const guard = evaluateSessionGuard({ logPath: resolvedLogPath, nowMs, virtualCapitalINR, maxDailyLossINR });
  if (!guard.allowed) {
    return {
      missionId: DEFAULT_CONFIG.missionId,
      liveTrading: false,
      dryRun,
      blocked: true,
      blockReason: guard.blockReason,
      dryRunText: guard.message,
      guard,
      feedChecks,
      outcomeFollowUps,
      alerts: []
    };
  }

  const allAlerts = getMergedAlerts(resolvedLogPath);
  const hitRate = computeHitRateStats(allAlerts);
  const generatedAlerts = [];

  for (const symbol of symbols) {
    const currentGuard = evaluateSessionGuard({ logPath: resolvedLogPath, nowMs, virtualCapitalINR, maxDailyLossINR });
    if (!currentGuard.allowed) break;
    const bars = barsBySymbol[symbol];
    if (!bars) continue;

    const evalRes = evaluatePreRegisteredSetups({ symbol, bars, nowMs });
    if (evalRes.status === 'SETUP_FOUND' && evalRes.setups.length) {
      const setup = evalRes.setups[0];
      const gateLock = canEnableIntradaySetup({
        setupType: setup.setupType,
        newPreregistrationDocPath,
        freshForwardClosedCount
      });
      if (!gateLock.allowed) {
        continue;
      }
      const pivots = computePivotLevels(bars, clk.istDate);
      const fc = feedChecks.find((c) => c.symbol === symbol) || {};
      const text = formatSimpleHindiAlert(setup, {
        pivots,
        maxLossPerTradeINR,
        guardState: currentGuard,
        hitRate,
        dataSource: fc.dataSource || null,
        barsSource: fc.barsSource || null
      });

      let dispatch = { dryRun: true };
      if (!dryRun) {
        if (!ownerChatId) throw new Error('OWNER_CHAT_ID_REQUIRED');
        dispatch = await telegramSender(text, ownerChatId);
      }
      const saved = appendAlert({ ...setup, dryRunMessage: text }, {
        nowMs,
        logPath: resolvedLogPath,
        virtualCapitalINR,
        maxLossPerTradeINR
      });
      generatedAlerts.push({ ...saved, dryRunText: text, dispatch });
    }
  }

  return {
    missionId: DEFAULT_CONFIG.missionId,
    liveTrading: false,
    dryRun,
    blocked: false,
    guard: evaluateSessionGuard({ logPath: resolvedLogPath, nowMs, virtualCapitalINR, maxDailyLossINR }),
    hitRate,
    feedChecks,
    outcomeFollowUps,
    alerts: generatedAlerts
  };
}

async function runDryRunScan(opts = {}) {
  return runCopilotCycle({ ...opts, dryRun: true });
}

async function generateDailyScoreboard({
  logPath = null,
  dataDir = null,
  nowMs = Date.now(),
  fetcher = getDefaultMarketFetcher()
} = {}) {
  const resolvedLogPath = logPath || getDefaultLogPath(dataDir);
  const clk = getIstClock(nowMs);
  const allAlerts = getMergedAlerts(resolvedLogPath);
  const todayAlerts = allAlerts.filter((a) => a.istDate === clk.istDate);
  const closedToday = todayAlerts.filter((a) => a.status === 'CLOSED');
  const paperPnlAfterMisINR = Number(closedToday.reduce((s, a) => s + Number(a.netPnl || 0), 0).toFixed(2));
  const hitRate = computeHitRateStats(allAlerts);

  let sameDayNiftyMove = null;
  let niftySource = null;
  try {
    const nifty = await fetcher('^NSEI', '5m', '1d');
    niftySource = nifty && nifty.dataSource ? nifty.dataSource : null;
    const prev = Number(nifty.prevClose || 0);
    const curr = Number(nifty.price || 0);
    if (prev > 0 && curr > 0) {
      const pts = Number((curr - prev).toFixed(2));
      const pct = Number(((pts / prev) * 100).toFixed(2));
      sameDayNiftyMove = { price: curr, prevClose: prev, points: pts, pct, dataSource: niftySource || 'UNKNOWN_SOURCE' };
    }
  } catch (_) {}

  const summaryText = [
    `📋 GARUDA PAPER SCOREBOARD (${clk.istDate})`,
    `• Alerts Sent: ${todayAlerts.length} | Closed: ${closedToday.length}`,
    `• Paper P&L (after MIS costs): ₹${paperPnlAfterMisINR}`,
    `• NIFTY Same-Day Move: ${sameDayNiftyMove ? `${sameDayNiftyMove.points >= 0 ? '+' : ''}${sameDayNiftyMove.points} pts (${sameDayNiftyMove.pct}%) [${shortSourceTag(sameDayNiftyMove.dataSource)}]` : 'unavailable'}`,
    `• Hit-Rate: ${hitRate.message}`
  ].join('\n');

  return {
    istDate: clk.istDate,
    alertsCount: todayAlerts.length,
    closedCount: closedToday.length,
    paperPnlAfterMisINR,
    sameDayNiftyMove,
    hitRate,
    summaryText
  };
}

async function answerChatMemory(query, {
  logPath = null,
  dataDir = null,
  nowMs = Date.now(),
  fetcher = getDefaultMarketFetcher(),
  limit = 5
} = {}) {
  const resolvedLogPath = logPath || getDefaultLogPath(dataDir);
  const alerts = getMergedAlerts(resolvedLogPath);
  if (!alerts.length) {
    return { found: false, answer: 'mere paas record nahi', alerts: [], liveQuotes: [] };
  }

  const targetAlerts = alerts.slice(-limit);
  const uniqueSyms = Array.from(new Set(targetAlerts.map((a) => a.symbol)));
  const liveQuotes = {};
  for (const sym of uniqueSyms) {
    try {
      const { feed, gate } = await fetchGatedMarketData(sym, { mode: 'INFO', interval: '5m', range: '1d', nowMs, fetcher });
      liveQuotes[sym] = {
        price: feed.price,
        lastTickAgeMin: gate.lastTickAgeMin,
        allowed: gate.allowed,
        dataSource: gate.dataSource || feed.dataSource || 'UNKNOWN_SOURCE',
        isBrokerLive: Boolean(feed.isBrokerLive)
      };
    } catch (err) {
      liveQuotes[sym] = { price: null, error: err.message };
    }
  }

  const hitRate = computeHitRateStats(alerts);
  const lines = targetAlerts.map((a) => {
    const lq = liveQuotes[a.symbol];
    const liveStr = lq && lq.price !== null
      ? `Live ₹${lq.price} [${shortSourceTag(lq.dataSource)}] (age ${lq.lastTickAgeMin}m)`
      : 'Live quote unavailable';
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
  logPath = null,
  dataDir = null,
  nowMs = Date.now(),
  virtualCapitalINR = DEFAULT_CONFIG.virtualCapitalINR,
  maxDailyLossINR = DEFAULT_CONFIG.maxDailyLossINR
} = {}) {
  const resolvedLogPath = logPath || getDefaultLogPath(dataDir);
  const alerts = getMergedAlerts(resolvedLogPath);
  const session = evaluateSessionGuard({ logPath: resolvedLogPath, nowMs, virtualCapitalINR, maxDailyLossINR });
  const hitRate = computeHitRateStats(alerts);
  const openAlerts = alerts.filter((a) => a.status === 'OPEN');
  const closedAlerts = alerts.filter((a) => a.status === 'CLOSED');
  const chainIntegrity = verifyHashChain(resolvedLogPath);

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
  computePivotLevels,
  runInfoOnlyBriefing,
  formatSimpleHindiAlert,
  formatClosedOutcomeMessage,
  formatDryRunAlertText: (a, g, h) => formatSimpleHindiAlert(a, { guardState: g, hitRate: h }),
  runCopilotCycle,
  runDryRunScan,
  generateDailyScoreboard,
  answerChatMemory,
  getOwnerWebSyncState
};
