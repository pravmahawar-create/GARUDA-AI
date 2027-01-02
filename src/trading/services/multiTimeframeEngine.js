/**
 * GARUDA OS — Multi-Timeframe Fee-Aware Intraday & Holding Engine
 *
 * Modes:
 *   - Intraday (1m, 5m, 10m, 15m): Momentum / Breakout / Pullback setups
 *     with exact round-trip cost deduction:
 *       * India: brokerage + STT + exchange turnover + GST + stamp duty + SEBI + slippage
 *       * Crypto: maker/taker fees + slippage
 *   - Holding / Positional / Swing (1H, 1D): TSMOM multi-lookback ensemble
 *     + SMA trend/cash filter + rebalance drift-band gating
 *
 * Hard Guarantees:
 *   - Every candidate trade MUST pass institutionalMathEngine.computeInstitutionalPositionSize(...)
 *     AND institutionalMathEngine.shouldRebalanceWeight(...)
 *   - Auto-rejects if fee-adjusted expectancy <= 0, DD >= 20%, or inside drift band
 *   - 100% Paper-Only / Live-Locked (MOTILAL_LIVE_ENABLED=false respected everywhere)
 *   - Zero synthetic bars / zero fake live data
 */

"use strict";

const {
  computeInstitutionalPositionSize,
  shouldRebalanceWeight
} = require("../risk/institutionalMathEngine");
const {
  normalizeTimeframe,
  validateAndNormalizeBars,
  resampleBars
} = require("./timeframeResampler");
const { computeIntradayMisCost } = require("../../services/alphaQuant/math/intradayCostModel");

const INTRADAY_TIMEFRAMES = Object.freeze(["1m", "5m", "10m", "15m"]);
const HOLDING_TIMEFRAMES = Object.freeze(["1H", "1D"]);

function isFinitePositive(n) {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

function round2(n) {
  return Number(n.toFixed(2));
}

function round4(n) {
  return Number(n.toFixed(4));
}

function isLiveExecutionAllowed() {
  return String(process.env.MOTILAL_LIVE_ENABLED || "false").toLowerCase() === "true";
}

/**
 * Computes exact round-trip statutory, brokerage, exchange, and slippage costs.
 *
 * India segments:
 *   - equity_intraday (default for 1m/5m/10m/15m)
 *   - equity_delivery (default for 1H/1D)
 *   - options (premium-based turnover)
 *
 * Crypto fees:
 *   - feeTier: 'taker' (0.075% default) | 'maker' (0.02% default)
 */
function calculateRoundTripCost({
  market = "india",
  segment = "equity_intraday",
  entryPrice,
  exitPrice,
  quantity = 1,
  side = "LONG",
  slippageBps = 5,
  cryptoFeeTier = "taker",
  makerFeeRate = 0.0002,
  takerFeeRate = 0.00075
}) {
  if (!isFinitePositive(entryPrice) || !isFinitePositive(exitPrice) || !isFinitePositive(quantity)) {
    return { valid: false, reason: "INVALID_COST_INPUT", totalRoundTripCost: null, costPerUnit: null };
  }

  const mkt = String(market || "india").toLowerCase();
  const safeSlipBps = typeof slippageBps === "number" && Number.isFinite(slippageBps) && slippageBps >= 0
    ? slippageBps
    : 0;
  const slipFrac = safeSlipBps / 10000;

  const entryNotional = entryPrice * quantity;
  const exitNotional = exitPrice * quantity;
  const buyNotional = side === "SHORT" ? exitNotional : entryNotional;
  const sellNotional = side === "SHORT" ? entryNotional : exitNotional;
  const slippageCost = (entryNotional + exitNotional) * slipFrac;

  if (mkt === "crypto") {
    const rate = String(cryptoFeeTier).toLowerCase() === "maker" ? makerFeeRate : takerFeeRate;
    const safeRate = typeof rate === "number" && Number.isFinite(rate) && rate >= 0 ? rate : 0.00075;
    const entryFee = entryNotional * safeRate;
    const exitFee = exitNotional * safeRate;
    const totalRoundTripCost = entryFee + exitFee + slippageCost;
    const avgNotional = (entryNotional + exitNotional) / 2;

    return {
      valid: true,
      market: "crypto",
      currency: "USDT",
      feeTier: String(cryptoFeeTier).toLowerCase() === "maker" ? "maker" : "taker",
      feeRate: safeRate,
      entryFee: round4(entryFee),
      exitFee: round4(exitFee),
      slippageCost: round4(slippageCost),
      slippageBps: safeSlipBps,
      totalRoundTripCost: round4(totalRoundTripCost),
      costPerUnit: round4(totalRoundTripCost / quantity),
      costBps: round2((totalRoundTripCost / avgNotional) * 10000)
    };
  }

  // India market statutory + brokerage model
  const seg = String(segment || "equity_intraday").toLowerCase();

  // Reuse verified existing NSE Equity Intraday MIS cost model
  if (seg === "equity_intraday") {
    const misSide = side === "SHORT" ? "SELL" : "BUY";
    const mis = computeIntradayMisCost({
      entryPrice,
      exitPrice,
      quantity,
      side: misSide
    });
    const statutoryTotal = mis.brokerage + mis.stt + mis.exchangeTxn + mis.sebi + mis.stamp + mis.gst;
    const totalRoundTripCost = statutoryTotal + slippageCost;
    const avgNotional = (entryNotional + exitNotional) / 2;

    return {
      valid: true,
      market: "india",
      segment: seg,
      currency: "INR",
      costModelSource: "REUSED:alphaQuant/math/intradayCostModel",
      brokerage: mis.brokerage,
      stt: mis.stt,
      exchangeTurnover: mis.exchangeTxn,
      gst: mis.gst,
      sebiCharges: mis.sebi,
      stampDuty: mis.stamp,
      slippageCost: round2(slippageCost),
      slippageBps: safeSlipBps,
      totalStatutoryAndBrokerage: round2(statutoryTotal),
      totalRoundTripCost: round2(totalRoundTripCost),
      costPerUnit: round4(totalRoundTripCost / quantity),
      costBps: round2((totalRoundTripCost / avgNotional) * 10000)
    };
  }

  let brokerageRate = 0.0003;
  let brokerageCap = 20;
  let sttSellRate = 0.001; // equity delivery sell side
  let sttBuyRate = 0.001; // equity delivery buy side
  let exchangeRate = 0.0000325; // NSE equity turnover
  let stampBuyRate = 0.00015; // equity delivery buy side

  if (seg === "options") {
    brokerageRate = 1.0; // flat ₹20 cap per executed order
    brokerageCap = 20;
    sttBuyRate = 0;
    sttSellRate = 0.001; // 0.1% on sell-side premium
    exchangeRate = 0.0005; // ~0.05% NSE options turnover
    stampBuyRate = 0.00003; // 0.003% buy
  }

  const buyBrokerage = Math.min(brokerageCap, buyNotional * brokerageRate);
  const sellBrokerage = Math.min(brokerageCap, sellNotional * brokerageRate);
  const brokerage = buyBrokerage + sellBrokerage;

  const stt = buyNotional * sttBuyRate + sellNotional * sttSellRate;
  const exchangeTurnover = (buyNotional + sellNotional) * exchangeRate;
  const sebiCharges = (buyNotional + sellNotional) * 0.000001; // ₹10 per crore
  const stampDuty = buyNotional * stampBuyRate;
  const gst = (brokerage + exchangeTurnover + sebiCharges) * 0.18;

  const totalFees = brokerage + stt + exchangeTurnover + gst + sebiCharges + stampDuty;
  const totalRoundTripCost = totalFees + slippageCost;
  const avgNotional = (entryNotional + exitNotional) / 2;

  return {
    valid: true,
    market: "india",
    segment: seg,
    currency: "INR",
    brokerage: round2(brokerage),
    stt: round2(stt),
    exchangeTurnover: round2(exchangeTurnover),
    gst: round2(gst),
    sebiCharges: round2(sebiCharges),
    stampDuty: round2(stampDuty),
    slippageCost: round2(slippageCost),
    slippageBps: safeSlipBps,
    totalStatutoryAndBrokerage: round2(totalFees),
    totalRoundTripCost: round2(totalRoundTripCost),
    costPerUnit: round4(totalRoundTripCost / quantity),
    costBps: round2((totalRoundTripCost / avgNotional) * 10000)
  };
}

// --- Pure Deterministic Technical Indicators (Zero Lookahead) ---

function calculateSMA(values, period) {
  if (!Array.isArray(values) || values.length < period || period <= 0) return null;
  let sum = 0;
  for (let i = values.length - period; i < values.length; i += 1) {
    sum += values[i];
  }
  return sum / period;
}

function calculateEMA(values, period) {
  if (!Array.isArray(values) || values.length < period || period <= 0) return null;
  const k = 2 / (period + 1);
  let ema = 0;
  for (let i = 0; i < period; i += 1) ema += values[i];
  ema /= period;
  for (let i = period; i < values.length; i += 1) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

function calculateATR(bars, period = 14) {
  if (!Array.isArray(bars) || bars.length < period + 1 || period <= 0) return null;
  let sumTR = 0;
  const start = bars.length - period;
  for (let i = start; i < bars.length; i += 1) {
    const h = bars[i].high;
    const l = bars[i].low;
    const pc = bars[i - 1].close;
    sumTR += Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
  }
  return sumTR / period;
}

function calculateRSI(closes, period = 14) {
  if (!Array.isArray(closes) || closes.length < period + 1 || period <= 0) return null;
  let gains = 0;
  let losses = 0;
  const start = closes.length - period;
  for (let i = start; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gains += diff;
    else losses -= diff;
  }
  if (losses === 0) return gains === 0 ? 50 : 100;
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}

function calculateRealizedVolAnn(closes, lookback = 20, periodsPerYear = 252) {
  if (!Array.isArray(closes) || closes.length < lookback + 1 || lookback < 2) return null;
  const rets = [];
  const start = closes.length - lookback;
  for (let i = start; i < closes.length; i += 1) {
    if (!isFinitePositive(closes[i]) || !isFinitePositive(closes[i - 1])) return null;
    rets.push(Math.log(closes[i] / closes[i - 1]));
  }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(variance * periodsPerYear);
}

/**
 * Evaluates Intraday Setup for 1m, 5m, 10m, 15m timeframes.
 * Setup Modes: 'MOMENTUM' | 'BREAKOUT' | 'PULLBACK' | 'NO_TRADE'
 */
function evaluateIntradaySetup(rawBars, timeframe = "15m", options = {}) {
  const tf = normalizeTimeframe(timeframe);
  if (!tf || !INTRADAY_TIMEFRAMES.includes(tf)) {
    return {
      status: "INVALID_TIMEFRAME",
      timeframe,
      mode: "NO_TRADE",
      side: null,
      reason: `UNSUPPORTED_INTRADAY_TIMEFRAME:${timeframe}`
    };
  }

  const normalized = validateAndNormalizeBars(rawBars);
  const bars = normalized.bars.filter((b) => b.isClosed !== false);
  const minBars = options.minBars || 25;

  if (bars.length < minBars) {
    return {
      status: "DATA_UNAVAILABLE",
      timeframe: tf,
      mode: "NO_TRADE",
      side: null,
      barCount: bars.length,
      rejectedCount: normalized.rejectedCount,
      reason: `INSUFFICIENT_BARS:${bars.length}<${minBars}`
    };
  }

  const closes = bars.map((b) => b.close);
  const lastBar = bars[bars.length - 1];
  const price = lastBar.close;

  const emaFast = calculateEMA(closes, 9);
  const emaSlow = calculateEMA(closes, 21);
  const atr = calculateATR(bars, 14);
  const rsi = calculateRSI(closes, 14);

  if (emaFast === null || emaSlow === null || !isFinitePositive(atr) || rsi === null) {
    return {
      status: "DATA_UNAVAILABLE",
      timeframe: tf,
      mode: "NO_TRADE",
      side: null,
      reason: "INDICATOR_COMPUTATION_FAILED"
    };
  }

  // Prior 10-bar Donchian channel (strictly excluding current bar to avoid lookahead)
  const lookbackSlice = bars.slice(-11, -1);
  const priorHigh = Math.max(...lookbackSlice.map((b) => b.high));
  const priorLow = Math.min(...lookbackSlice.map((b) => b.low));

  const preferredMode = String(options.mode || "AUTO").toUpperCase();
  const atrStopMult = isFinitePositive(options.atrStopMult) ? options.atrStopMult : 1.5;
  const rrTarget = isFinitePositive(options.riskRewardTarget) ? options.riskRewardTarget : 2.0;

  let detectedMode = "NO_TRADE";
  let side = null;
  let reason = "NO_CLEAN_INTRADAY_EDGE";

  const checkBreakout = preferredMode === "AUTO" || preferredMode === "BREAKOUT";
  const checkPullback = preferredMode === "AUTO" || preferredMode === "PULLBACK";
  const checkMomentum = preferredMode === "AUTO" || preferredMode === "MOMENTUM";

  if (checkBreakout && price > priorHigh && emaFast >= emaSlow) {
    detectedMode = "BREAKOUT";
    side = "LONG";
    reason = "DONCHIAN_HIGH_BREAKOUT_WITH_TREND";
  } else if (checkBreakout && price < priorLow && emaFast <= emaSlow) {
    detectedMode = "BREAKOUT";
    side = "SHORT";
    reason = "DONCHIAN_LOW_BREAKDOWN_WITH_TREND";
  } else if (checkPullback && emaFast > emaSlow && lastBar.low <= emaFast && price > emaFast && rsi >= 40 && rsi <= 65) {
    detectedMode = "PULLBACK";
    side = "LONG";
    reason = "UPTREND_EMA9_PULLBACK_RECLAIM";
  } else if (checkPullback && emaFast < emaSlow && lastBar.high >= emaFast && price < emaFast && rsi >= 35 && rsi <= 60) {
    detectedMode = "PULLBACK";
    side = "SHORT";
    reason = "DOWNTREND_EMA9_PULLBACK_REJECT";
  } else if (checkMomentum && emaFast > emaSlow && rsi >= 55 && rsi <= 75) {
    detectedMode = "MOMENTUM";
    side = "LONG";
    reason = "EMA_ALIGNMENT_BULL_MOMENTUM";
  } else if (checkMomentum && emaFast < emaSlow && rsi <= 45 && rsi >= 25) {
    detectedMode = "MOMENTUM";
    side = "SHORT";
    reason = "EMA_ALIGNMENT_BEAR_MOMENTUM";
  }

  const indicators = {
    emaFast: round4(emaFast),
    emaSlow: round4(emaSlow),
    atr: round4(atr),
    rsi: round2(rsi),
    priorHigh: round4(priorHigh),
    priorLow: round4(priorLow)
  };

  if (!side) {
    return {
      status: "NO_TRADE",
      timeframe: tf,
      mode: "NO_TRADE",
      side: null,
      entryPrice: price,
      stopLossPrice: null,
      targetPrice: null,
      riskReward: null,
      indicators,
      rejectedCount: normalized.rejectedCount,
      reason
    };
  }

  const stopDist = atr * atrStopMult;
  const stopLossPrice = side === "LONG" ? price - stopDist : price + stopDist;
  const targetPrice = side === "LONG" ? price + stopDist * rrTarget : price - stopDist * rrTarget;

  return {
    status: "SIGNAL",
    timeframe: tf,
    mode: detectedMode,
    side,
    entryPrice: round4(price),
    stopLossPrice: round4(Math.max(0.0001, stopLossPrice)),
    targetPrice: round4(Math.max(0.0001, targetPrice)),
    riskReward: rrTarget,
    indicators,
    rejectedCount: normalized.rejectedCount,
    reason
  };
}

/**
 * Evaluates Holding / Positional / Swing Setup for 1H and 1D timeframes.
 * Aligned with CryptoAgent's TSMOM ensemble + SMA macro/trend cash filter principle.
 */
function evaluateHoldingSetup(rawBars, timeframe = "1D", options = {}) {
  const tf = normalizeTimeframe(timeframe);
  if (!tf || !HOLDING_TIMEFRAMES.includes(tf)) {
    return {
      status: "INVALID_TIMEFRAME",
      timeframe,
      side: "CASH",
      targetWeight: 0,
      reason: `UNSUPPORTED_HOLDING_TIMEFRAME:${timeframe}`
    };
  }

  const normalized = validateAndNormalizeBars(rawBars);
  const bars = normalized.bars.filter((b) => b.isClosed !== false);

  const lookbacks = Array.isArray(options.lookbacks) && options.lookbacks.length > 0
    ? options.lookbacks
    : (tf === "1D" ? [20, 40, 60] : [20, 48, 72]);
  const smaPeriod = Number.isInteger(options.smaPeriod) && options.smaPeriod > 0
    ? options.smaPeriod
    : (tf === "1D" ? 50 : 50);
  const maxLookback = Math.max(...lookbacks, smaPeriod);

  if (bars.length < maxLookback + 1) {
    return {
      status: "DATA_UNAVAILABLE",
      timeframe: tf,
      side: "CASH",
      targetWeight: 0,
      barCount: bars.length,
      requiredBars: maxLookback + 1,
      rejectedCount: normalized.rejectedCount,
      reason: `INSUFFICIENT_BARS:${bars.length}<${maxLookback + 1}`
    };
  }

  const closes = bars.map((b) => b.close);
  const lastPrice = closes[closes.length - 1];
  const sma = calculateSMA(closes, smaPeriod);
  const atr = calculateATR(bars, 14);
  if (!isFinitePositive(atr)) {
    return {
      status: "DATA_UNAVAILABLE",
      timeframe: tf,
      side: "CASH",
      targetWeight: 0,
      barCount: bars.length,
      rejectedCount: normalized.rejectedCount,
      reason: "INVALID_OR_ZERO_ATR"
    };
  }
  const periodsPerYear = options.market === "crypto"
    ? (tf === "1D" ? 365 : 365 * 24)
    : (tf === "1D" ? 252 : 252 * 6);
  const realizedVolAnn = calculateRealizedVolAnn(closes, Math.min(20, closes.length - 1), periodsPerYear);

  // TSMOM ensemble score in [0, 1] — fraction of lookbacks with positive return
  const componentSignals = lookbacks.map((lb) => {
    const past = closes[closes.length - 1 - lb];
    const ret = past > 0 ? (lastPrice - past) / past : 0;
    return { lookback: lb, returnPct: round4(ret * 100), positive: ret > 0 };
  });
  const positiveCount = componentSignals.filter((c) => c.positive).length;
  const tsmomScore = positiveCount / lookbacks.length;
  const trendOk = sma !== null && lastPrice > sma;

  const baseMaxWeight = isFinitePositive(options.maxWeight) ? Math.min(1.0, options.maxWeight) : 0.33;
  const targetWeight = trendOk && tsmomScore > 0 ? round4(tsmomScore * baseMaxWeight) : 0;
  const side = targetWeight > 0 ? "LONG" : "CASH";
  const stopLossPrice = side === "LONG" ? round4(Math.max(0.0001, lastPrice - atr * 2.5)) : null;
  const targetPrice = side === "LONG" ? round4(lastPrice + atr * 5.0) : null;

  return {
    status: side === "LONG" ? "SIGNAL" : "CASH_FILTER",
    timeframe: tf,
    mode: "TSMOM_HOLDING",
    side,
    entryPrice: round4(lastPrice),
    stopLossPrice,
    targetPrice,
    riskReward: side === "LONG" ? 2.0 : null,
    targetWeight,
    tsmomScore: round4(tsmomScore),
    trendOk,
    sma: sma !== null ? round4(sma) : null,
    realizedVolAnn: realizedVolAnn !== null ? round4(realizedVolAnn) : null,
    componentSignals,
    rejectedCount: normalized.rejectedCount,
    reason: trendOk && tsmomScore > 0
      ? "TSMOM_ENSEMBLE_POSITIVE_ABOVE_SMA"
      : (!trendOk ? "BELOW_SMA_CASH_FILTER" : "TSMOM_NON_POSITIVE_CASH")
  };
}

/**
 * End-to-End Governed Candidate Trade Evaluation.
 * Ties together:
 *   1. Hard Paper-Only Lock (never live unless explicit guard & always outputs PAPER_ONLY)
 *   2. Optional Resampling from baseBars -> target timeframe closed candles
 *   3. Intraday (1m/5m/10m/15m) or Holding (1H/1D) Setup Evaluation
 *   4. Exact India / Crypto round-trip fee + slippage deduction
 *   5. institutionalMathEngine.computeInstitutionalPositionSize(...)
 *   6. institutionalMathEngine.shouldRebalanceWeight(...)
 */
function evaluateCandidateTrade(params = {}) {
  const {
    symbol = "UNKNOWN",
    market = "india",
    segment,
    timeframe = "15m",
    bars,
    baseBars,
    asOfMs,
    session,
    equity,
    peakEquity,
    winRate,
    avgWin,
    avgLoss,
    slippageBps = 5,
    cryptoFeeTier = "taker",
    currentWeight = 0,
    minDrift = 0.05,
    maxRiskFraction = 0.015,
    targetVolAnn = 0.35,
    isLive = false
  } = params;

  // Hard Paper-Only / Live-Locked safeguard
  if (isLive === true && !isLiveExecutionAllowed()) {
    return {
      approved: false,
      executionMode: "PAPER_ONLY",
      symbol,
      timeframe,
      reason: "LIVE_EXECUTION_LOCKED_MOTILAL_LIVE_DISABLED"
    };
  }

  const tf = normalizeTimeframe(timeframe);
  if (!tf) {
    return {
      approved: false,
      executionMode: "PAPER_ONLY",
      symbol,
      timeframe,
      reason: `UNSUPPORTED_TIMEFRAME:${timeframe}`
    };
  }

  const resolvedSession = session || (String(market).toLowerCase() === "crypto" ? "UTC" : "IST");
  let workingBars = bars;
  let resampleMeta = null;

  if (!workingBars && Array.isArray(baseBars)) {
    resampleMeta = resampleBars(baseBars, tf, {
      session: resolvedSession,
      closedOnly: true,
      asOfMs
    });
    if (resampleMeta.status !== "OK") {
      return {
        approved: false,
        executionMode: "PAPER_ONLY",
        symbol,
        timeframe: tf,
        resampleMeta,
        reason: `RESAMPLE_${resampleMeta.status}`
      };
    }
    workingBars = resampleMeta.bars;
  }

  const isHolding = HOLDING_TIMEFRAMES.includes(tf);
  const setup = isHolding
    ? evaluateHoldingSetup(workingBars, tf, { market, ...params.setupOptions })
    : evaluateIntradaySetup(workingBars, tf, params.setupOptions);

  // Holding CASH exit handling (must always pass drift-band gate for full exit!)
  if (isHolding && setup.side === "CASH") {
    const rebalance = shouldRebalanceWeight({
      currentWeight,
      targetWeight: 0,
      minDrift
    });
    return {
      approved: false,
      executionMode: "PAPER_ONLY",
      symbol,
      market,
      timeframe: tf,
      setup,
      rebalance,
      resampleMeta,
      action: rebalance.execute ? "EXIT_TO_CASH" : "HOLD_CASH",
      quantity: 0,
      notional: 0,
      reason: setup.reason
    };
  }

  if (setup.status !== "SIGNAL") {
    return {
      approved: false,
      executionMode: "PAPER_ONLY",
      symbol,
      market,
      timeframe: tf,
      setup,
      resampleMeta,
      action: "NO_TRADE",
      quantity: 0,
      notional: 0,
      reason: setup.reason
    };
  }

  const resolvedSegment = segment || (isHolding ? "equity_delivery" : "equity_intraday");
  const costQuote = calculateRoundTripCost({
    market,
    segment: resolvedSegment,
    entryPrice: setup.entryPrice,
    exitPrice: setup.targetPrice || setup.entryPrice,
    quantity: 1,
    side: setup.side,
    slippageBps,
    cryptoFeeTier
  });

  if (!costQuote.valid) {
    return {
      approved: false,
      executionMode: "PAPER_ONLY",
      symbol,
      market,
      timeframe: tf,
      setup,
      reason: costQuote.reason
    };
  }

  // Round-trip cost normalized per unit price-risk basis (same unit as avgWin/avgLoss)
  const effectiveRoundTripCost = typeof params.roundTripCost === "number" && Number.isFinite(params.roundTripCost)
    ? params.roundTripCost
    : costQuote.costPerUnit;

  const sizing = computeInstitutionalPositionSize({
    equity,
    peakEquity,
    entryPrice: setup.entryPrice,
    stopLossPrice: setup.stopLossPrice,
    winRate,
    avgWin,
    avgLoss,
    roundTripCost: effectiveRoundTripCost,
    realizedVolAnn: setup.realizedVolAnn !== null && setup.realizedVolAnn !== undefined
      ? setup.realizedVolAnn
      : params.realizedVolAnn,
    targetVolAnn,
    maxRiskFraction
  });

  if (!sizing.approved) {
    return {
      approved: false,
      executionMode: "PAPER_ONLY",
      symbol,
      market,
      timeframe: tf,
      setup,
      costs: costQuote,
      sizing,
      resampleMeta,
      action: "REJECTED_BY_RISK_MATH",
      quantity: 0,
      notional: 0,
      reason: sizing.reason
    };
  }

  // Rebalance drift-band gate (prevents fee-bleed & double-buying)
  const proposedWeight = isHolding
    ? setup.targetWeight
    : (equity > 0 ? sizing.notional / equity : 0);
  const rebalance = shouldRebalanceWeight({
    currentWeight,
    targetWeight: proposedWeight,
    minDrift
  });

  if (!rebalance.execute) {
    return {
      approved: false,
      executionMode: "PAPER_ONLY",
      symbol,
      market,
      timeframe: tf,
      setup,
      costs: costQuote,
      sizing,
      rebalance,
      resampleMeta,
      action: "HOLD_WITHIN_DRIFT_BAND",
      quantity: 0,
      notional: 0,
      reason: rebalance.reason
    };
  }

  // Recompute final exact lot/notional round-trip cost for sized quantity
  const finalCosts = calculateRoundTripCost({
    market,
    segment: resolvedSegment,
    entryPrice: setup.entryPrice,
    exitPrice: setup.targetPrice || setup.entryPrice,
    quantity: sizing.quantity,
    side: setup.side,
    slippageBps,
    cryptoFeeTier
  });

  return {
    approved: true,
    executionMode: "PAPER_ONLY",
    symbol,
    market,
    timeframe: tf,
    action: setup.side === "LONG" ? "PAPER_BUY" : "PAPER_SELL_SHORT",
    quantity: sizing.quantity,
    notional: sizing.notional,
    riskAmount: sizing.riskAmount,
    effectiveRiskFraction: sizing.effectiveRiskFraction,
    setup,
    costs: finalCosts,
    sizing,
    rebalance,
    resampleMeta,
    reason: "APPROVED_PAPER_ONLY"
  };
}

module.exports = {
  INTRADAY_TIMEFRAMES,
  HOLDING_TIMEFRAMES,
  isLiveExecutionAllowed,
  calculateRoundTripCost,
  calculateSMA,
  calculateEMA,
  calculateATR,
  calculateRSI,
  calculateRealizedVolAnn,
  evaluateIntradaySetup,
  evaluateHoldingSetup,
  evaluateCandidateTrade
};
