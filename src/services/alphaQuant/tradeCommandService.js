/**
 * 🦅 GARUDA QUANT — /trade COMMAND & OUTCOME TRACKER (PAPER + HUMAN-CONFIRM ONLY)
 * - Default: NO_TRADE
 * - Market-hours 10-min freshness enforced on BOTH NIFTY and target instrument
 * - Options: NO_TRADE ("options ke liye validated strategy nahi hai" + educational-only note)
 * - Stock swing only via evaluateSelectiveSetup
 * - Immutable SHA-256 hash-chained JSONL logs for both /trade replies and closed outcomes
 */

const path = require('path');
const crypto = require('crypto');
const { MarketDataFeed, BENCHMARK_SYMBOL } = require('./marketDataFeed');
const {
  ADVISOR_STOCK_UNIVERSE,
  MAX_STALE_MINUTES,
  getMarketSessionStatus,
  computePreviousClosedDailyPivots,
  resolveMaxLossFooter
} = require('./dailyMarketAdvisor');
const { evaluateSelectiveSetup, computeStrictRoundTripCost } = require('./math/selectivePrecisionEngine');
const { toMs } = require('./math/signalIntelligenceFilter');
const { appendHashChainedEntry } = require('./math/hashChainedLog');

const DEFAULT_TRADE_LOG_PATH = path.join(__dirname, '..', '..', '..', 'data', 'aq003v2', 'trade-command-log.jsonl');
const DEFAULT_FORWARD_LOG_PATH = path.join(__dirname, '..', '..', '..', 'data', 'aq003v2', 'gq-expectancy-forward-paper.jsonl');

function isOptionsRequest(argText = '') {
  return /\b(opt|option|options|ce|pe|call|put|straddle|strangle|iron\s*condor|butterfly|spread|nifty\d+|banknifty\d+)\b/i.test(String(argText));
}

function resolveTargetSymbols(argText = '') {
  const clean = String(argText || '').trim().toUpperCase();
  if (!clean) return ADVISOR_STOCK_UNIVERSE.map(s => s.symbol);
  const sym = clean.endsWith('.NS') ? clean : `${clean}.NS`;
  return [sym];
}

function getLastBarAgeMin(candles, now) {
  if (!Array.isArray(candles) || candles.length === 0) return null;
  const last = candles[candles.length - 1];
  const tsMs = toMs(last.timestamp || last.time);
  if (!tsMs) return null;
  return Math.max(0, Math.round((now.getTime() - tsMs) / 60000));
}

async function evaluateTradeCommand(argText = '', options = {}) {
  const now = options.now ? new Date(options.now) : new Date();
  const dataFeed = options.dataFeed || new MarketDataFeed();
  const tradeLogPath = options.tradeLogPath || DEFAULT_TRADE_LOG_PATH;
  const sessionStatus = getMarketSessionStatus(now, options.holidays || []);

  const logAndReturn = (result) => {
    const logged = appendHashChainedEntry(tradeLogPath, {
      event: 'TRADE_COMMAND_REPLY',
      timestamp: now.toISOString(),
      query: String(argText || '').trim(),
      session: sessionStatus.session,
      decision: result.decision,
      instrument: result.setup ? result.setup.instrument : null,
      reason: result.reason,
      paperOnly: true,
      humanConfirmRequired: Boolean(result.humanConfirmRequired),
      confirmToken: result.confirmToken || null
    });
    return { ...result, logHash: logged.hash, prevHash: logged.prevHash };
  };

  // 1. Options Request Guardrail: NO_TRADE + Educational-only separation
  if (isOptionsRequest(argText)) {
    const eduMessage =
      `🔴 NO_TRADE — options ke liye validated strategy nahi hai.\n\n` +
      `📚 EDUCATIONAL IDEA ONLY (NOT A TRADE / PAPER SIGNAL):\n` +
      `• Agar aap options seekh rahe hain, to sirf DEFINED-RISK spreads (jaise Bull Call Spread ya Bear Put Spread) samjhein jahan max loss pehle se fixed hota hai — naked option selling kabhi mat karein.\n\n` +
      `🛡️ yeh paper hai | Koi trade signal nahi diya gaya.`;
    return logAndReturn({
      decision: 'NO_TRADE',
      reason: 'OPTIONS_NOT_VALIDATED',
      message: eduMessage,
      setup: null,
      humanConfirmRequired: false
    });
  }

  const maxLossFooter = await resolveMaxLossFooter(options);

  // 2. Session Gate (Pre-market / Weekend / Holiday / Post-market)
  if (sessionStatus.isPreMarket) {
    return logAndReturn({
      decision: 'WAIT',
      reason: 'PRE_MARKET_WAIT',
      message: `🟡 Aaj ka faisla: WAIT — ${sessionStatus.label}. Abhi market khula nahi hai; 09:15 IST ke baad fresh data par /trade chalayein.\n🛡️ yeh paper hai\n${maxLossFooter}`,
      setup: null,
      humanConfirmRequired: false
    });
  }

  if (sessionStatus.isClosed) {
    return logAndReturn({
      decision: 'NO_TRADE',
      reason: 'MARKET_CLOSED',
      message: `🔴 Aaj ka faisla: NO TRADE — ${sessionStatus.label}. Market band hai, naya trade allowed nahi hai.\n🛡️ yeh paper hai\n${maxLossFooter}`,
      setup: null,
      humanConfirmRequired: false
    });
  }

  // 3. Market Hours: Fetch NIFTY + Target Instrument(s) and check <= 10 min freshness on BOTH
  let niftyBars = [];
  try {
    niftyBars = await dataFeed.fetchCandles(BENCHMARK_SYMBOL, '1d', '6mo');
  } catch {
    niftyBars = [];
  }

  const niftyPivots = computePreviousClosedDailyPivots(niftyBars, sessionStatus.dateKey);
  const pivotLine = niftyPivots
    ? `Upar rukawat: ${niftyPivots.R1}, ${niftyPivots.R2}, ${niftyPivots.R3}. Neeche sahara: ${niftyPivots.S1}, ${niftyPivots.S2}, ${niftyPivots.S3}.`
    : 'Upar rukawat / Neeche sahara: pichhla closed bar unavailable.';

  const niftyAgeMin = getLastBarAgeMin(niftyBars, now);
  if (niftyAgeMin === null || niftyAgeMin > MAX_STALE_MINUTES) {
    return logAndReturn({
      decision: 'NO_TRADE',
      reason: `DATA_STALE_NIFTY (${niftyAgeMin ?? 'unavailable'}m)`,
      message: `🔴 DATA STALE - NO TRADE\n${pivotLine}\nAaj ka faisla: NO TRADE — NIFTY data ${MAX_STALE_MINUTES} min se purana hai (${niftyAgeMin ?? 'N/A'}m).\n🛡️ yeh paper hai\n${maxLossFooter}`,
      setup: null,
      humanConfirmRequired: false
    });
  }

  const targetSymbols = resolveTargetSymbols(argText);
  const candidates = [];
  let sawStaleInstrument = false;
  let lastStaleInfo = '';

  for (const sym of targetSymbols) {
    let stockBars = [];
    try {
      stockBars = await dataFeed.fetchCandles(sym, '1d', '6mo');
    } catch {
      stockBars = [];
    }

    const stockAgeMin = getLastBarAgeMin(stockBars, now);
    if (stockAgeMin === null || stockAgeMin > MAX_STALE_MINUTES) {
      sawStaleInstrument = true;
      lastStaleInfo = `${sym} (${stockAgeMin ?? 'unavailable'}m)`;
      continue;
    }

    const evalRes = evaluateSelectiveSetup(sym, stockBars, niftyBars, {
      minCalibratedProb: options.minCalibratedProb ?? 0
    });

    if (evalRes.decision === 'TRADE') {
      const roundTrip = computeStrictRoundTripCost({
        entryPrice: evalRes.price,
        exitPrice: evalRes.stopLoss,
        quantity: evalRes.qty
      });
      const maxLossInr = Number(((evalRes.price - evalRes.stopLoss) * evalRes.qty + roundTrip.totalCost).toFixed(2));
      candidates.push({
        instrument: sym.replace('.NS', ''),
        symbol: sym,
        action: evalRes.action,
        entry: evalRes.price,
        stopLoss: evalRes.stopLoss,
        target: evalRes.target1,
        size: evalRes.qty,
        maxLossInr,
        estCostInr: roundTrip.totalCost,
        calibratedProb: evalRes.calibratedProb,
        reason: `NIFTY regime bullish + 7-veto pass (ADX ${evalRes.indicators.adx}, RSI ${evalRes.indicators.rsi}, Vol ${evalRes.indicators.volumeRatio}x)`
      });
    }
  }

  // If user asked for a specific symbol and its data was stale -> explicit DATA STALE - NO TRADE
  if (argText && argText.trim() && sawStaleInstrument && candidates.length === 0) {
    return logAndReturn({
      decision: 'NO_TRADE',
      reason: `DATA_STALE_INSTRUMENT (${lastStaleInfo})`,
      message: `🔴 DATA STALE - NO TRADE\n${pivotLine}\nAaj ka faisla: NO TRADE — ${lastStaleInfo} ka data ${MAX_STALE_MINUTES} min se purana hai.\n🛡️ yeh paper hai\n${maxLossFooter}`,
      setup: null,
      humanConfirmRequired: false
    });
  }

  if (candidates.length === 0) {
    return logAndReturn({
      decision: 'NO_TRADE',
      reason: 'NO_VETO_PASSED_SETUP',
      message: `🔴 ${pivotLine}\nAaj ka faisla: NO TRADE — Aaj koi clean stock setup pass nahi hua. Paisa safe rakhein.\n🛡️ yeh paper hai\n${maxLossFooter}`,
      setup: null,
      humanConfirmRequired: false
    });
  }

  candidates.sort((a, b) => b.calibratedProb - a.calibratedProb);
  const best = candidates[0];
  const confirmToken = `PAPER-CONFIRM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const msg =
    `🟢 PAPER SETUP (HUMAN-CONFIRM REQUIRED)\n` +
    `${pivotLine}\n` +
    `Aaj ka faisla: TRADE — ${best.instrument} (${best.action})\n` +
    `• Entry: ₹${best.entry} | SL: ₹${best.stopLoss} | Target: ₹${best.target}\n` +
    `• Size: ${best.size} shares | Trade Max Loss: ₹${best.maxLossInr}\n` +
    `• Confirm Token: ${confirmToken}\n` +
    `🏷️ yeh paper hai (AQ-004 Paper + Human-Confirm Only).\n` +
    `${maxLossFooter}`;

  return logAndReturn({
    decision: 'TRADE',
    reason: best.reason,
    message: msg,
    setup: best,
    humanConfirmRequired: true,
    confirmToken
  });
}

/**
 * Outcome Tracker: Simulates/tracks a /trade signal through subsequent closed bars
 * until SL, Target, or Expiry (15 bars), computes net PnL after strict costs,
 * and appends a hash-chained PAPER_TRADE_CLOSED record to gq-expectancy-forward-paper.jsonl.
 */
function trackSignalOutcome(signal, subsequentBars = [], options = {}) {
  const forwardLogPath = options.forwardLogPath || DEFAULT_FORWARD_LOG_PATH;
  const maxHoldBars = options.maxHoldBars || 15;

  if (!signal || !signal.entry || !signal.stopLoss || !signal.target || !signal.size) {
    throw new Error('Invalid signal for outcome tracking');
  }
  if (!Array.isArray(subsequentBars) || subsequentBars.length === 0) {
    return { closed: false, reason: 'NO_SUBSEQUENT_BARS' };
  }

  let exitPrice = null;
  let outcome = null;
  let exitBarIndex = null;

  const limit = Math.min(subsequentBars.length, maxHoldBars);
  for (let i = 0; i < limit; i++) {
    const bar = subsequentBars[i];
    if (bar.open <= signal.stopLoss) {
      exitPrice = bar.open;
      outcome = 'SL_HIT_GAP';
      exitBarIndex = i + 1;
      break;
    }
    if (bar.low <= signal.stopLoss) {
      exitPrice = signal.stopLoss;
      outcome = 'SL_HIT';
      exitBarIndex = i + 1;
      break;
    }
    if (bar.high >= signal.target) {
      exitPrice = signal.target;
      outcome = 'TARGET_HIT';
      exitBarIndex = i + 1;
      break;
    }
  }

  if (!outcome) {
    if (subsequentBars.length < maxHoldBars && !options.forceClose) {
      return { closed: false, reason: 'STILL_OPEN' };
    }
    const lastBar = subsequentBars[limit - 1];
    exitPrice = lastBar.close;
    outcome = 'EXPIRY_EXIT';
    exitBarIndex = limit;
  }

  const grossPnl = Number(((exitPrice - signal.entry) * signal.size).toFixed(2));
  const costObj = computeStrictRoundTripCost({
    entryPrice: signal.entry,
    exitPrice,
    quantity: signal.size
  });
  const netPnl = Number((grossPnl - costObj.totalCost).toFixed(2));

  const record = appendHashChainedEntry(forwardLogPath, {
    event: 'PAPER_TRADE_CLOSED',
    ...(signal.signalId ? { signalId: signal.signalId } : {}),
    timestamp: (options.now ? new Date(options.now) : new Date()).toISOString(),
    instrument: signal.instrument,
    action: signal.action || 'BUY',
    entry: signal.entry,
    exitPrice,
    stopLoss: signal.stopLoss,
    target: signal.target,
    size: signal.size,
    outcome,
    barsHeld: exitBarIndex,
    grossPnl,
    costInr: costObj.totalCost,
    netPnl,
    isWin: netPnl > 0,
    paperOnly: true
  });

  return { closed: true, record };
}

module.exports = {
  DEFAULT_TRADE_LOG_PATH,
  DEFAULT_FORWARD_LOG_PATH,
  isOptionsRequest,
  evaluateTradeCommand,
  trackSignalOutcome
};
