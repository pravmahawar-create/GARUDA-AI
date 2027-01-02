/**
 * GARUDA OS — Master Regime Router
 *
 * Deterministically classifies market conditions into 5 sovereign regimes:
 *   1. TRENDING_UP
 *   2. TRENDING_DOWN
 *   3. HIGH_VOL_CHOP
 *   4. RANGE_BOUND
 *   5. DATA_UNAVAILABLE
 *
 * Inputs used: ADX(14)/+DI/-DI, ATR%(14) & expansion ratio, SMA alignment, trend slope.
 *
 * Global Capital Routing Rules:
 *   - TRENDING_UP / TRENDING_DOWN -> HOLDING_SWING + INTRADAY_15M (+ defined-risk directional
 *     options ONLY when live option chain is verified & valid lotSize is supplied)
 *   - RANGE_BOUND -> CASH by default, or SELECTIVE_MEAN_REVERSION ONLY if fee-adjusted expectancy > 0
 *   - HIGH_VOL_CHOP / DATA_UNAVAILABLE -> CASH (0% risk, NO TRADE)
 *
 * Global Survival Gate:
 *   - Applies institutionalMathEngine.computeDrawdownThrottle globally across ALL regimes.
 *   - DD >= 20% overrides EVERY regime to CASH (HALTED, 0% risk).
 *   - DD 10-20% halves riskMultiplier (0.5x DEFENSIVE).
 *   - 100% Paper-Only / Live-Locked.
 */

"use strict";

const {
  computeDrawdownThrottle,
  computeExpectancy
} = require("../risk/institutionalMathEngine");
const { validateAndNormalizeBars } = require("./timeframeResampler");
const { calculateSMA, calculateATR } = require("./multiTimeframeEngine");
const { analyzeOptionChain, resolveLotSize } = require("./optionsIntradayEngine");
const { ADXRegimeEngine } = require("../../services/alphaQuant/math/adxRegimeEngine");
const { SuperTrendEngine } = require("../../services/alphaQuant/math/superTrendEngine");

const REGIMES = Object.freeze({
  TRENDING_UP: "TRENDING_UP",
  TRENDING_DOWN: "TRENDING_DOWN",
  HIGH_VOL_CHOP: "HIGH_VOL_CHOP",
  RANGE_BOUND: "RANGE_BOUND",
  DATA_UNAVAILABLE: "DATA_UNAVAILABLE"
});

function round2(n) {
  return Number(n.toFixed(2));
}

function round4(n) {
  return Number(n.toFixed(4));
}

/**
 * Deterministic Wilder ADX(period) / +DI / -DI calculation.
 * Reuses verified existing ADXRegimeEngine (zero duplication).
 */
function calculateADX(bars, period = 14, threshold = 22) {
  if (!Array.isArray(bars) || bars.length < period * 2) {
    return null;
  }
  const res = ADXRegimeEngine.evaluateRegime(bars, period, threshold);
  if (!res || res.adx === null || res.plusDI === null || res.minusDI === null) {
    return null;
  }
  return {
    adx: round2(res.adx),
    plusDI: round2(res.plusDI),
    minusDI: round2(res.minusDI),
    isChop: res.isChop,
    trendDirection: res.trendDirection,
    source: "REUSED:alphaQuant/math/adxRegimeEngine"
  };
}

/**
 * Computes normalized linear regression slope over the last `period` closes (% per bar).
 */
function calculateNormalizedSlope(closes, period = 20) {
  if (!Array.isArray(closes) || closes.length < period || period < 3) return null;
  const slice = closes.slice(-period);
  const n = slice.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumX2 = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += i;
    sumY += slice[i];
    sumXY += i * slice[i];
    sumX2 += i * i;
  }
  const denom = n * sumX2 - sumX * sumX;
  if (denom === 0) return 0;
  const slopePerBar = (n * sumXY - sumX * sumY) / denom;
  const meanPrice = sumY / n;
  return meanPrice > 0 ? (slopePerBar / meanPrice) * 100 : 0; // % per bar
}

/**
 * Classifies market regime deterministically from closed OHLCV bars.
 */
function classifyMarketRegime(rawBars, options = {}) {
  const minBars = options.minBars || 50;
  const normalized = validateAndNormalizeBars(rawBars);
  const bars = normalized.bars.filter((b) => b.isClosed !== false);

  if (bars.length < minBars) {
    return {
      regime: REGIMES.DATA_UNAVAILABLE,
      confidence: 0,
      metrics: null,
      barCount: bars.length,
      rejectedCount: normalized.rejectedCount,
      reason: `INSUFFICIENT_VALID_BARS:${bars.length}<${minBars}`
    };
  }

  const closes = bars.map((b) => b.close);
  const lastPrice = closes[closes.length - 1];
  const smaFastPeriod = options.smaFastPeriod || 20;
  const smaSlowPeriod = options.smaSlowPeriod || 50;

  const smaFast = calculateSMA(closes, smaFastPeriod);
  const smaSlow = calculateSMA(closes, smaSlowPeriod);
  const atr = calculateATR(bars, 14);
  const adxInfo = calculateADX(bars, 14);
  const slopePctPerBar = calculateNormalizedSlope(closes, 20);

  if (smaFast === null || smaSlow === null || atr === null || adxInfo === null || slopePctPerBar === null) {
    return {
      regime: REGIMES.DATA_UNAVAILABLE,
      confidence: 0,
      metrics: null,
      barCount: bars.length,
      rejectedCount: normalized.rejectedCount,
      reason: "INDICATOR_CALCULATION_FAILED"
    };
  }

  const atrPct = lastPrice > 0 ? (atr / lastPrice) * 100 : 0;

  // Compute historical baseline ATR% using prior window for expansion detection
  const priorSlice = bars.slice(0, Math.max(15, bars.length - 10));
  const baselineAtr = calculateATR(priorSlice, 14) || atr;
  const atrExpansionRatio = baselineAtr > 0 ? atr / baselineAtr : 1.0;

  const highVolAtrPctThreshold = options.highVolAtrPctThreshold || 4.0;
  const highVolExpansionThreshold = options.highVolExpansionThreshold || 1.75;
  const trendAdxThreshold = options.trendAdxThreshold || 22;
  const slopeThreshold = options.slopeThreshold || 0.05; // % per bar

  const stArr = SuperTrendEngine.calculateSuperTrend(bars, 7, 3);
  const latestST = stArr.length > 0 ? stArr[stArr.length - 1] : null;

  const metrics = {
    lastPrice: round4(lastPrice),
    smaFast: round4(smaFast),
    smaSlow: round4(smaSlow),
    atr: round4(atr),
    atrPct: round2(atrPct),
    atrExpansionRatio: round2(atrExpansionRatio),
    adx: adxInfo.adx,
    plusDI: adxInfo.plusDI,
    minusDI: adxInfo.minusDI,
    superTrendDirection: latestST ? latestST.direction : "NEUTRAL",
    slopePctPerBar: round4(slopePctPerBar)
  };

  // 1. High-volatility chop / shock takes highest safety precedence
  const isHighVolShock = atrPct >= highVolAtrPctThreshold || atrExpansionRatio >= highVolExpansionThreshold;
  if (isHighVolShock && adxInfo.adx < 30) {
    return {
      regime: REGIMES.HIGH_VOL_CHOP,
      confidence: 80,
      metrics,
      barCount: bars.length,
      rejectedCount: normalized.rejectedCount,
      reason: "ELEVATED_VOLATILITY_OR_ATR_EXPANSION_WITHOUT_CLEAN_TREND"
    };
  }

  // 2. Strong directional uptrend (requires BOTH ADX trend strength AND +DI > -DI)
  if (
    lastPrice > smaSlow &&
    smaFast >= smaSlow &&
    slopePctPerBar >= slopeThreshold &&
    adxInfo.adx >= trendAdxThreshold &&
    adxInfo.plusDI > adxInfo.minusDI
  ) {
    const confidence = Math.min(95, Math.round(55 + Math.min(40, adxInfo.adx)));
    return {
      regime: REGIMES.TRENDING_UP,
      confidence,
      metrics,
      barCount: bars.length,
      rejectedCount: normalized.rejectedCount,
      reason: "PRICE_ABOVE_SMA_FAST_ABOVE_SLOW_POSITIVE_SLOPE"
    };
  }

  // 3. Strong directional downtrend (requires BOTH ADX trend strength AND -DI > +DI)
  if (
    lastPrice < smaSlow &&
    smaFast <= smaSlow &&
    slopePctPerBar <= -slopeThreshold &&
    adxInfo.adx >= trendAdxThreshold &&
    adxInfo.minusDI > adxInfo.plusDI
  ) {
    const confidence = Math.min(95, Math.round(55 + Math.min(40, adxInfo.adx)));
    return {
      regime: REGIMES.TRENDING_DOWN,
      confidence,
      metrics,
      barCount: bars.length,
      rejectedCount: normalized.rejectedCount,
      reason: "PRICE_BELOW_SMA_FAST_BELOW_SLOW_NEGATIVE_SLOPE"
    };
  }

  // 4. Severe volatility even if mild directional tilt
  if (isHighVolShock) {
    return {
      regime: REGIMES.HIGH_VOL_CHOP,
      confidence: 70,
      metrics,
      barCount: bars.length,
      rejectedCount: normalized.rejectedCount,
      reason: "HIGH_VOL_SHOCK_STAND_ASIDE"
    };
  }

  // 5. Default range-bound / sideways
  return {
    regime: REGIMES.RANGE_BOUND,
    confidence: Math.min(85, Math.round(60 + Math.max(0, 22 - adxInfo.adx))),
    metrics,
    barCount: bars.length,
    rejectedCount: normalized.rejectedCount,
    reason: "LOW_TREND_STRENGTH_RANGE_BOUND"
  };
}

/**
 * Master Capital Router:
 *   1. Applies global CPPI drawdown throttle across the entire router
 *   2. Classifies regime from closed bars
 *   3. Routes capital to allowed strategies only
 */
function routeCapitalByRegime({
  symbol = "UNKNOWN",
  bars,
  peakEquity,
  currentEquity,
  cautionDd = 0.10,
  haltDd = 0.20,
  meanReversionStats = null, // { winRate, avgWin, avgLoss, roundTripCost }
  optionChain = null, // Optional live option chain bundle
  optionsLotSize = null,
  regimeOptions = {}
} = {}) {
  const executionMode = "PAPER_ONLY";

  // Global CPPI Drawdown Throttle (sovereign safety override)
  const drawdown = computeDrawdownThrottle({
    peakEquity,
    currentEquity,
    cautionDd,
    haltDd
  });

  if (!drawdown.valid || drawdown.riskMultiplier <= 0) {
    return {
      symbol,
      executionMode,
      regime: classifyMarketRegime(bars, regimeOptions).regime,
      drawdown,
      action: "CASH",
      approved: false,
      riskMultiplier: 0,
      allowedRoutes: [],
      optionsAllowed: false,
      reason: "GLOBAL_CPPI_DRAWDOWN_HALT"
    };
  }

  const classification = classifyMarketRegime(bars, regimeOptions);
  const { regime } = classification;

  // Fail closed on HIGH_VOL_CHOP or DATA_UNAVAILABLE
  if (regime === REGIMES.HIGH_VOL_CHOP || regime === REGIMES.DATA_UNAVAILABLE) {
    return {
      symbol,
      executionMode,
      regime,
      classification,
      drawdown,
      action: "CASH",
      approved: false,
      riskMultiplier: 0,
      allowedRoutes: [],
      optionsAllowed: false,
      reason: regime === REGIMES.HIGH_VOL_CHOP ? "HIGH_VOL_CHOP_NO_TRADE" : "DATA_UNAVAILABLE_FAIL_CLOSED"
    };
  }

  // Range-bound: CASH unless fee-adjusted expectancy of mean-reversion is strictly positive
  if (regime === REGIMES.RANGE_BOUND) {
    let meanRevApproved = false;
    let expectancy = null;
    if (meanReversionStats && typeof meanReversionStats === "object") {
      expectancy = computeExpectancy(meanReversionStats);
      meanRevApproved = Boolean(expectancy.valid && expectancy.approved);
    }

    if (!meanRevApproved) {
      return {
        symbol,
        executionMode,
        regime,
        classification,
        drawdown,
        action: "CASH",
        approved: false,
        riskMultiplier: 0,
        allowedRoutes: [],
        expectancy,
        optionsAllowed: false,
        reason: "RANGE_BOUND_CASH_NO_POSITIVE_EXPECTANCY_MR"
      };
    }

    return {
      symbol,
      executionMode,
      regime,
      classification,
      drawdown,
      action: "ROUTE_ACTIVE",
      approved: true,
      riskMultiplier: drawdown.riskMultiplier,
      allowedRoutes: ["SELECTIVE_MEAN_REVERSION"],
      expectancy,
      optionsAllowed: false,
      reason: "RANGE_BOUND_POSITIVE_EXPECTANCY_MEAN_REVERSION"
    };
  }

  // TRENDING_UP / TRENDING_DOWN: Swing/Holding + 15m intraday (+ options ONLY if live chain verified)
  const allowedRoutes = ["HOLDING_SWING", "INTRADAY_15M"];
  let optionsAllowed = false;
  let optionsStatus = "OPTION_CHAIN_NOT_PROVIDED";

  if (optionChain && typeof optionChain === "object") {
    const lotSize = resolveLotSize(symbol, optionsLotSize ?? optionChain.lotSize);
    if (lotSize === null) {
      optionsStatus = "MISSING_LOT_SIZE";
    } else {
      const chainCheck = analyzeOptionChain({
        symbol,
        spotPrice: optionChain.spotPrice,
        chain: optionChain.chain,
        ivHistory: optionChain.ivHistory,
        isVerifiedLive: optionChain.isVerifiedLive,
        timestampMs: optionChain.timestampMs,
        nowMs: optionChain.nowMs,
        maxAgeMs: optionChain.maxAgeMs
      });
      if (chainCheck.status === "OK") {
        optionsAllowed = true;
        optionsStatus = "VERIFIED_LIVE_DEFINED_RISK_ALLOWED";
        allowedRoutes.push("OPTIONS_DIRECTIONAL_DEFINED_RISK");
      } else {
        optionsStatus = chainCheck.reason;
      }
    }
  }

  return {
    symbol,
    executionMode,
    regime,
    classification,
    drawdown,
    action: "ROUTE_ACTIVE",
    approved: true,
    riskMultiplier: drawdown.riskMultiplier,
    allowedRoutes,
    optionsAllowed,
    optionsStatus,
    bias: regime === REGIMES.TRENDING_UP ? "BULLISH" : "BEARISH",
    reason: `${regime}_ACTIVE_ROUTING`
  };
}

module.exports = {
  REGIMES,
  calculateADX,
  calculateNormalizedSlope,
  classifyMarketRegime,
  routeCapitalByRegime
};
