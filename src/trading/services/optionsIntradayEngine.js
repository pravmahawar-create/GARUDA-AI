/**
 * GARUDA OS — Options Intraday Intelligence Engine
 *
 * Truthful, Fail-Closed Options Analytics & Defined-Risk Setup Selection:
 *   - PCR (Put-Call Ratio by OI & Volume)
 *   - OI Concentration (Max Call OI resistance wall, Max Put OI support wall, Max Pain)
 *   - IV Percentile & Volatility Regime classification
 *   - Black-Scholes-Merton Greeks — ALWAYS explicitly labeled "[THEORETICAL_MODEL]"
 *     (NEVER "[LIVE_LTP]")
 *   - Defined-risk intraday setup selection (Debit Spreads / Long Directional / NO_TRADE)
 *     with strict Theta, IV, Max-Loss, and Institutional Math gates
 *
 * Hard Anti-Fabrication Rules (Section 18):
 *   - ZERO fake/synthetic live option premiums or chains
 *   - ZERO stale hardcoded lot sizes (lotSize MUST come from caller or explicit env var)
 *   - Fails closed with DATA_UNAVAILABLE when live option chain / spot data is missing or stale
 *   - 100% Paper-Only / Live-Locked
 */

"use strict";

const { computeInstitutionalPositionSize } = require("../risk/institutionalMathEngine");
const { calculateRoundTripCost } = require("./multiTimeframeEngine");
const { DerivativesMath } = require("../../services/alphaQuant/derivativesMath");

const THEORETICAL_LABEL = "[THEORETICAL_MODEL]";
const VERIFIED_LIVE_LABEL = "[VERIFIED_LIVE_CHAIN]";

// Reuse verified normal distribution primitives from DerivativesMath (zero duplication).
// NOTE: DerivativesMath.calculateDynamicCapitalSizing is intentionally NOT called because
// it carries a stale hardcoded `|| 65` lot-size fallback; resolveLotSize() enforces explicit input.
const normPdf = (x) => DerivativesMath.normalPdf(x);
const normCdf = (x) => DerivativesMath.normalCdf(x);

function isFinitePositive(n) {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

function isFiniteNonNegative(n) {
  return typeof n === "number" && Number.isFinite(n) && n >= 0;
}

function round4(n) {
  return Number(n.toFixed(4));
}

function round2(n) {
  return Number(n.toFixed(2));
}

/**
 * Resolves explicit lotSize with ZERO stale hardcoded defaults.
 * Checks caller-supplied lotSize first, then optional env var OPTIONS_LOT_SIZE_<SYMBOL>.
 * Returns null if missing or invalid.
 */
function resolveLotSize(symbol, explicitLotSize) {
  if (explicitLotSize !== undefined && explicitLotSize !== null) {
    const n = Number(explicitLotSize);
    if (Number.isInteger(n) && n > 0) return n;
    return null;
  }

  if (typeof symbol === "string" && symbol.trim()) {
    const cleanSym = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, "_");
    const envVal = process.env[`OPTIONS_LOT_SIZE_${cleanSym}`];
    if (envVal !== undefined && envVal !== null && String(envVal).trim() !== "") {
      const n = Number(envVal);
      if (Number.isInteger(n) && n > 0) return n;
    }
  }

  return null;
}

/**
 * Computes Black-Scholes-Merton theoretical option price and Greeks.
 * ALWAYS tagged with priceLabel: "[THEORETICAL_MODEL]" (NEVER "[LIVE_LTP]").
 */
function computeBlackScholesGreeks({
  spotPrice,
  strikePrice,
  timeToExpiryYears,
  riskFreeRate = 0.065,
  impliedVol,
  optionType = "CE" // 'CE' | 'CALL' | 'PE' | 'PUT'
}) {
  if (
    !isFinitePositive(spotPrice) ||
    !isFinitePositive(strikePrice) ||
    !isFinitePositive(timeToExpiryYears) ||
    !isFinitePositive(impliedVol) ||
    typeof riskFreeRate !== "number" || !Number.isFinite(riskFreeRate)
  ) {
    return {
      valid: false,
      priceLabel: THEORETICAL_LABEL,
      reason: "INVALID_BS_INPUT"
    };
  }

  // Guard against accidental percentage IV (e.g. 16 instead of 0.16)
  if (impliedVol > 5) {
    return {
      valid: false,
      priceLabel: THEORETICAL_LABEL,
      reason: "INVALID_IMPLIED_VOL_EXPECTED_DECIMAL"
    };
  }

  const type = String(optionType || "CE").toUpperCase();
  const isCall = type === "CE" || type === "CALL" || type === "C";
  const isPut = type === "PE" || type === "PUT" || type === "P";
  if (!isCall && !isPut) {
    return {
      valid: false,
      priceLabel: THEORETICAL_LABEL,
      reason: "INVALID_OPTION_TYPE"
    };
  }

  const S = spotPrice;
  const K = strikePrice;
  const T = timeToExpiryYears;
  const r = riskFreeRate;
  const sigma = impliedVol;
  const sqrtT = Math.sqrt(T);

  const d1 = (Math.log(S / K) + (r + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;

  const pdfD1 = normPdf(d1);
  const discountK = K * Math.exp(-r * T);

  let theoreticalPrice;
  let delta;
  let thetaPerYear;
  let rho;

  if (isCall) {
    theoreticalPrice = S * normCdf(d1) - discountK * normCdf(d2);
    delta = normCdf(d1);
    thetaPerYear = -(S * pdfD1 * sigma) / (2 * sqrtT) - r * discountK * normCdf(d2);
    rho = discountK * T * normCdf(d2);
  } else {
    theoreticalPrice = discountK * normCdf(-d2) - S * normCdf(-d1);
    delta = normCdf(d1) - 1;
    thetaPerYear = -(S * pdfD1 * sigma) / (2 * sqrtT) + r * discountK * normCdf(-d2);
    rho = -discountK * T * normCdf(-d2);
  }

  const gamma = pdfD1 / (S * sigma * sqrtT);
  const vegaPer1Pct = (S * pdfD1 * sqrtT) / 100;
  const thetaPerDay = thetaPerYear / 365;
  const rhoPer1Pct = rho / 100;

  return {
    valid: true,
    optionType: isCall ? "CE" : "PE",
    priceLabel: THEORETICAL_LABEL,
    isLiveLtp: false,
    theoreticalPrice: round4(Math.max(0, theoreticalPrice)),
    delta: round4(delta),
    gamma: round4(gamma),
    thetaPerDay: round4(thetaPerDay),
    vegaPer1Pct: round4(vegaPer1Pct),
    rhoPer1Pct: round4(rhoPer1Pct),
    d1: round4(d1),
    d2: round4(d2)
  };
}

/**
 * Classifies IV percentile into a volatility regime.
 */
function computeIvPercentileRegime(currentIv, ivHistory) {
  if (!isFinitePositive(currentIv)) {
    return { valid: false, ivPercentile: null, ivRegime: "UNKNOWN", reason: "INVALID_CURRENT_IV" };
  }
  if (!Array.isArray(ivHistory) || ivHistory.length < 5) {
    return { valid: false, ivPercentile: null, ivRegime: "UNKNOWN", reason: "INSUFFICIENT_IV_HISTORY" };
  }

  const cleanHistory = ivHistory.filter(isFinitePositive);
  if (cleanHistory.length < 5) {
    return { valid: false, ivPercentile: null, ivRegime: "UNKNOWN", reason: "INSUFFICIENT_VALID_IV_HISTORY" };
  }

  const belowOrEqual = cleanHistory.filter((v) => v <= currentIv).length;
  const ivPercentile = round2((belowOrEqual / cleanHistory.length) * 100);

  let ivRegime = "NORMAL_IV";
  if (ivPercentile < 25) ivRegime = "LOW_IV";
  else if (ivPercentile >= 85) ivRegime = "EXTREME_IV";
  else if (ivPercentile >= 65) ivRegime = "ELEVATED_IV";

  return {
    valid: true,
    currentIv: round4(currentIv),
    ivPercentile,
    ivRegime,
    sampleCount: cleanHistory.length,
    reason: "OK"
  };
}

/**
 * Validates and analyzes a live option chain snapshot.
 * Each row: { strike, callOI, putOI, callVolume?, putVolume?, callIV?, putIV?, callLtp?, putLtp?, callChangeOI?, putChangeOI? }
 * Fails closed (DATA_UNAVAILABLE) if spotPrice or chain is missing/malformed/unverified/stale.
 */
function analyzeOptionChain({
  symbol = "UNKNOWN",
  spotPrice,
  chain,
  ivHistory,
  isVerifiedLive = false,
  timestampMs,
  nowMs = Date.now(),
  maxAgeMs = 5 * 60 * 1000
} = {}) {
  if (!isFinitePositive(spotPrice)) {
    return {
      status: "DATA_UNAVAILABLE",
      symbol,
      quoteLabel: "MISSING",
      reason: "MISSING_OR_INVALID_SPOT_PRICE"
    };
  }

  if (!Array.isArray(chain) || chain.length < 3) {
    return {
      status: "DATA_UNAVAILABLE",
      symbol,
      quoteLabel: "MISSING",
      reason: "MISSING_OR_INSUFFICIENT_OPTION_CHAIN"
    };
  }

  if (isVerifiedLive !== true) {
    return {
      status: "DATA_UNAVAILABLE",
      symbol,
      quoteLabel: "UNVERIFIED",
      reason: "OPTION_CHAIN_NOT_VERIFIED_LIVE"
    };
  }

  if (typeof timestampMs === "number" && Number.isFinite(timestampMs)) {
    if (nowMs - timestampMs > maxAgeMs) {
      return {
        status: "DATA_UNAVAILABLE",
        symbol,
        quoteLabel: "STALE",
        reason: "OPTION_CHAIN_STALE"
      };
    }
  } else {
    return {
      status: "DATA_UNAVAILABLE",
      symbol,
      quoteLabel: "UNVERIFIED",
      reason: "MISSING_CHAIN_TIMESTAMP"
    };
  }

  const validRows = [];
  for (const row of chain) {
    if (!row || typeof row !== "object") continue;
    const strike = Number(row.strike);
    const callOI = Number(row.callOI ?? 0);
    const putOI = Number(row.putOI ?? 0);
    if (!isFinitePositive(strike) || !isFiniteNonNegative(callOI) || !isFiniteNonNegative(putOI)) {
      continue;
    }
    validRows.push({
      strike,
      callOI,
      putOI,
      callVolume: isFiniteNonNegative(Number(row.callVolume ?? 0)) ? Number(row.callVolume ?? 0) : 0,
      putVolume: isFiniteNonNegative(Number(row.putVolume ?? 0)) ? Number(row.putVolume ?? 0) : 0,
      callChangeOI: Number.isFinite(Number(row.callChangeOI ?? 0)) ? Number(row.callChangeOI ?? 0) : 0,
      putChangeOI: Number.isFinite(Number(row.putChangeOI ?? 0)) ? Number(row.putChangeOI ?? 0) : 0,
      callIV: isFinitePositive(Number(row.callIV)) ? Number(row.callIV) : null,
      putIV: isFinitePositive(Number(row.putIV)) ? Number(row.putIV) : null,
      callLtp: isFinitePositive(Number(row.callLtp)) ? Number(row.callLtp) : null,
      putLtp: isFinitePositive(Number(row.putLtp)) ? Number(row.putLtp) : null
    });
  }

  if (validRows.length < 3) {
    return {
      status: "DATA_UNAVAILABLE",
      symbol,
      quoteLabel: "INVALID",
      reason: "INSUFFICIENT_VALID_CHAIN_STRIKES"
    };
  }

  validRows.sort((a, b) => a.strike - b.strike);

  let totalCallOI = 0;
  let totalPutOI = 0;
  let totalCallVol = 0;
  let totalPutVol = 0;
  let maxCallOI = -1;
  let maxPutOI = -1;
  let maxCallOIStrike = null;
  let maxPutOIStrike = null;
  let atmRow = validRows[0];
  let minSpotDiff = Math.abs(validRows[0].strike - spotPrice);

  for (const r of validRows) {
    totalCallOI += r.callOI;
    totalPutOI += r.putOI;
    totalCallVol += r.callVolume;
    totalPutVol += r.putVolume;

    if (r.callOI > maxCallOI) {
      maxCallOI = r.callOI;
      maxCallOIStrike = r.strike;
    }
    if (r.putOI > maxPutOI) {
      maxPutOI = r.putOI;
      maxPutOIStrike = r.strike;
    }
    const diff = Math.abs(r.strike - spotPrice);
    if (diff < minSpotDiff) {
      minSpotDiff = diff;
      atmRow = r;
    }
  }

  if (totalCallOI === 0 && totalPutOI === 0) {
    return {
      status: "DATA_UNAVAILABLE",
      symbol,
      quoteLabel: "EMPTY_OI",
      reason: "ZERO_TOTAL_OPEN_INTEREST"
    };
  }

  const pcrOI = totalCallOI > 0 ? round4(totalPutOI / totalCallOI) : null;
  const pcrVolume = totalCallVol > 0 ? round4(totalPutVol / totalCallVol) : null;

  // Max Pain strike calculation (strike minimizing total intrinsic payout to option buyers)
  let maxPainStrike = null;
  let minPainValue = Infinity;
  for (const candidate of validRows) {
    const expiryPrice = candidate.strike;
    let pain = 0;
    for (const r of validRows) {
      if (expiryPrice > r.strike) pain += (expiryPrice - r.strike) * r.callOI;
      if (expiryPrice < r.strike) pain += (r.strike - expiryPrice) * r.putOI;
    }
    if (pain < minPainValue) {
      minPainValue = pain;
      maxPainStrike = expiryPrice;
    }
  }

  // ATM IV average (decimal, e.g., 0.16 for 16%)
  let atmIV = null;
  if (atmRow.callIV !== null && atmRow.putIV !== null) {
    atmIV = round4((atmRow.callIV + atmRow.putIV) / 2);
  } else {
    atmIV = atmRow.callIV ?? atmRow.putIV ?? null;
  }

  const ivInfo = atmIV !== null
    ? computeIvPercentileRegime(atmIV, ivHistory)
    : { valid: false, ivPercentile: null, ivRegime: "UNKNOWN", reason: "MISSING_ATM_IV" };

  // Infer strike step deterministically from sorted strikes
  let strikeStep = null;
  if (validRows.length >= 2) {
    let minStep = Infinity;
    for (let i = 1; i < validRows.length; i += 1) {
      const s = validRows[i].strike - validRows[i - 1].strike;
      if (s > 0 && s < minStep) minStep = s;
    }
    if (Number.isFinite(minStep)) strikeStep = minStep;
  }

  return {
    status: "OK",
    symbol,
    quoteLabel: VERIFIED_LIVE_LABEL,
    spotPrice,
    atmStrike: atmRow.strike,
    strikeStep,
    strikeCount: validRows.length,
    totalCallOI,
    totalPutOI,
    totalCallVolume: totalCallVol,
    totalPutVolume: totalPutVol,
    pcrOI,
    pcrVolume,
    maxCallOIWall: totalCallOI > 0 ? { strike: maxCallOIStrike, oi: maxCallOI } : null,
    maxPutOIWall: totalPutOI > 0 ? { strike: maxPutOIStrike, oi: maxPutOI } : null,
    maxPainStrike,
    atmIV,
    ivPercentile: ivInfo.ivPercentile,
    ivRegime: ivInfo.ivRegime,
    rows: validRows,
    timestampMs
  };
}

/**
 * Evaluates a defined-risk intraday options setup with strict gates:
 *   1. Verified live option chain + spot price (fails closed -> DATA_UNAVAILABLE)
 *   2. Explicit lotSize (fails closed -> MISSING_LOT_SIZE, zero hardcoded defaults)
 *   3. Theta/DTE gate (blocks near-zero expiry burn unless caller allows)
 *   4. IV regime gate (high/extreme IV prefers debit spreads, blocks naked long)
 *   5. Strictly defined-risk only (NO naked short options)
 *   6. Institutional Math gate (expectancy, Quarter-Kelly, CPPI DD throttle)
 *   7. 100% Paper-Only / Live-Locked
 */
function evaluateOptionsIntradaySetup(params = {}) {
  const {
    symbol = "UNKNOWN",
    spotPrice,
    chain,
    ivHistory,
    lotSize: explicitLotSize,
    isVerifiedLive = false,
    timestampMs,
    nowMs = Date.now(),
    maxAgeMs = 5 * 60 * 1000,
    marketBias = "AUTO", // 'BULLISH' | 'BEARISH' | 'RANGE_BOUND' | 'AUTO'
    dteDays = 3,
    minDteDays = 0.5,
    riskFreeRate = 0.065,
    equity,
    peakEquity,
    winRate = 0.45,
    avgWin,
    avgLoss,
    maxRiskFraction = 0.015,
    slippageBps = 10
  } = params;

  const lotSize = resolveLotSize(symbol, explicitLotSize);
  if (lotSize === null) {
    return {
      status: "MISSING_LOT_SIZE",
      approved: false,
      executionMode: "PAPER_ONLY",
      symbol,
      priceLabel: THEORETICAL_LABEL,
      setup: null,
      reason: "EXPLICIT_VALID_LOT_SIZE_REQUIRED_NO_HARDCODED_DEFAULT"
    };
  }

  const analysis = analyzeOptionChain({
    symbol,
    spotPrice,
    chain,
    ivHistory,
    isVerifiedLive,
    timestampMs,
    nowMs,
    maxAgeMs
  });

  if (analysis.status !== "OK") {
    return {
      status: "DATA_UNAVAILABLE",
      approved: false,
      executionMode: "PAPER_ONLY",
      symbol,
      lotSize,
      priceLabel: THEORETICAL_LABEL,
      analysis,
      setup: null,
      reason: analysis.reason
    };
  }

  if (!isFinitePositive(dteDays) || dteDays < minDteDays) {
    return {
      status: "NO_TRADE",
      approved: false,
      executionMode: "PAPER_ONLY",
      symbol,
      lotSize,
      priceLabel: THEORETICAL_LABEL,
      analysis,
      setup: null,
      reason: "THETA_DECAY_BLOCK_DTE_TOO_LOW"
    };
  }

  // Determine directional bias cleanly from caller or PCR/OI walls
  let bias = String(marketBias || "AUTO").toUpperCase();
  if (bias === "AUTO") {
    if (analysis.pcrOI !== null && analysis.pcrOI >= 1.15 && spotPrice > analysis.maxPutOIWall.strike) {
      bias = "BULLISH";
    } else if (analysis.pcrOI !== null && analysis.pcrOI <= 0.85 && spotPrice < analysis.maxCallOIWall.strike) {
      bias = "BEARISH";
    } else {
      bias = "RANGE_BOUND";
    }
  }

  if (bias === "RANGE_BOUND" || bias === "NEUTRAL" || bias === "HIGH_VOL_CHOP") {
    return {
      status: "NO_TRADE",
      approved: false,
      executionMode: "PAPER_ONLY",
      symbol,
      lotSize,
      priceLabel: THEORETICAL_LABEL,
      analysis,
      setup: {
        strategy: "NO_TRADE_CASH",
        definedRisk: true,
        bias
      },
      reason: "RANGE_BOUND_OR_CHOP_NO_INTRADAY_DIRECTIONAL_OPTION_EDGE"
    };
  }

  const timeToExpiryYears = dteDays / 365;
  const atmStrike = analysis.atmStrike;
  const step = analysis.strikeStep || Math.max(1, Math.round(spotPrice * 0.01));
  const useSpread = analysis.ivRegime === "ELEVATED_IV" || analysis.ivRegime === "EXTREME_IV";
  const ivForModel = analysis.atmIV || 0.2;

  const isBull = bias === "BULLISH";
  const optType = isBull ? "CE" : "PE";
  const longStrike = atmStrike;
  const shortStrike = isBull ? atmStrike + step : atmStrike - step;

  const longGreeks = computeBlackScholesGreeks({
    spotPrice,
    strikePrice: longStrike,
    timeToExpiryYears,
    riskFreeRate,
    impliedVol: ivForModel,
    optionType: optType
  });

  if (!longGreeks.valid) {
    return {
      status: "NO_TRADE",
      approved: false,
      executionMode: "PAPER_ONLY",
      symbol,
      lotSize,
      priceLabel: THEORETICAL_LABEL,
      analysis,
      reason: longGreeks.reason
    };
  }

  // Prefer live market LTP for the long leg when present in verified chain; else explicitly mark theoretical
  const atmRow = analysis.rows.find((r) => r.strike === longStrike);
  const longLiveLtp = atmRow ? (isBull ? atmRow.callLtp : atmRow.putLtp) : null;
  const longLegPrice = isFinitePositive(longLiveLtp) ? longLiveLtp : longGreeks.theoreticalPrice;
  const longLegPriceLabel = isFinitePositive(longLiveLtp) ? VERIFIED_LIVE_LABEL : THEORETICAL_LABEL;

  let shortLegPrice = 0;
  let shortLegPriceLabel = THEORETICAL_LABEL;
  let shortGreeks = null;
  let strategy = isBull ? "LONG_CALL_DEFINED_RISK" : "LONG_PUT_DEFINED_RISK";
  let netDebit = longLegPrice;
  let maxProfitPerUnit = null;
  let maxLossPerUnit = longLegPrice;

  if (useSpread) {
    const shortRow = analysis.rows.find((r) => r.strike === shortStrike);
    shortGreeks = computeBlackScholesGreeks({
      spotPrice,
      strikePrice: shortStrike,
      timeToExpiryYears,
      riskFreeRate,
      impliedVol: ivForModel,
      optionType: optType
    });
    const shortLiveLtp = shortRow ? (isBull ? shortRow.callLtp : shortRow.putLtp) : null;
    if (isFinitePositive(shortLiveLtp)) {
      shortLegPrice = shortLiveLtp;
      shortLegPriceLabel = VERIFIED_LIVE_LABEL;
    } else if (shortGreeks.valid) {
      shortLegPrice = shortGreeks.theoreticalPrice;
      shortLegPriceLabel = shortGreeks.priceLabel;
    } else {
      return {
        status: "NO_TRADE",
        approved: false,
        executionMode: "PAPER_ONLY",
        symbol,
        lotSize,
        priceLabel: THEORETICAL_LABEL,
        analysis,
        reason: shortGreeks.reason || "INVALID_SHORT_LEG_PRICING"
      };
    }

    if (longLegPrice <= shortLegPrice) {
      return {
        status: "NO_TRADE",
        approved: false,
        executionMode: "PAPER_ONLY",
        symbol,
        lotSize,
        priceLabel: THEORETICAL_LABEL,
        analysis,
        reason: "CROSSED_OR_INVERTED_SPREAD_QUOTES"
      };
    }

    netDebit = longLegPrice - shortLegPrice;
    maxLossPerUnit = netDebit;
    maxProfitPerUnit = Math.max(0, step - netDebit);
    strategy = isBull ? "BULL_CALL_DEBIT_SPREAD" : "BEAR_PUT_DEBIT_SPREAD";
  }

  const maxLossPerLot = round2(maxLossPerUnit * lotSize);
  const stopLossPrice = round4(Math.max(0.01, netDebit * 0.5)); // Strict 50% premium stop loss
  const targetPrice = round4(useSpread ? Math.min(step, netDebit * 1.8) : netDebit * 2.0);

  const longLegCosts = calculateRoundTripCost({
    market: "india",
    segment: "options",
    entryPrice: longLegPrice,
    exitPrice: useSpread ? Math.max(0.01, longLegPrice + (targetPrice - netDebit)) : targetPrice,
    quantity: lotSize,
    side: "LONG",
    slippageBps
  });
  let costs = longLegCosts;
  if (useSpread && longLegCosts.valid) {
    const shortLegCosts = calculateRoundTripCost({
      market: "india",
      segment: "options",
      entryPrice: shortLegPrice,
      exitPrice: Math.max(0.01, shortLegPrice),
      quantity: lotSize,
      side: "SHORT",
      slippageBps
    });
    if (shortLegCosts.valid) {
      const totalRoundTripCost = round2(longLegCosts.totalRoundTripCost + shortLegCosts.totalRoundTripCost);
      costs = {
        ...longLegCosts,
        legsCount: 2,
        brokerage: round2(longLegCosts.brokerage + shortLegCosts.brokerage),
        stt: round2(longLegCosts.stt + shortLegCosts.stt),
        exchangeTurnover: round2(longLegCosts.exchangeTurnover + shortLegCosts.exchangeTurnover),
        gst: round2(longLegCosts.gst + shortLegCosts.gst),
        sebiCharges: round2(longLegCosts.sebiCharges + shortLegCosts.sebiCharges),
        stampDuty: round2(longLegCosts.stampDuty + shortLegCosts.stampDuty),
        slippageCost: round2(longLegCosts.slippageCost + shortLegCosts.slippageCost),
        totalStatutoryAndBrokerage: round2(longLegCosts.totalStatutoryAndBrokerage + shortLegCosts.totalStatutoryAndBrokerage),
        totalRoundTripCost,
        costPerUnit: round4(totalRoundTripCost / lotSize)
      };
    }
  }

  // Institutional capital-survival gate
  const hasEquity = isFinitePositive(equity) && isFinitePositive(peakEquity);
  let sizing = null;
  let approvedLots = 1;
  if (hasEquity) {
    const maxRiskAmount = equity * maxRiskFraction;
    if (maxLossPerLot > maxRiskAmount) {
      return {
        status: "NO_TRADE",
        approved: false,
        executionMode: "PAPER_ONLY",
        symbol,
        lotSize,
        priceLabel: THEORETICAL_LABEL,
        analysis,
        setup: { strategy, definedRisk: true, longStrike, shortStrike: useSpread ? shortStrike : null, maxLossPerLot },
        reason: "MAX_LOSS_PER_LOT_EXCEEDS_RISK_CAP"
      };
    }

    const resolvedAvgWin = isFinitePositive(avgWin) ? avgWin : Math.max(0.01, targetPrice - netDebit);
    const resolvedAvgLoss = isFinitePositive(avgLoss) ? avgLoss : Math.max(0.01, netDebit - stopLossPrice);

    sizing = computeInstitutionalPositionSize({
      equity,
      peakEquity,
      entryPrice: netDebit,
      stopLossPrice,
      winRate,
      avgWin: resolvedAvgWin,
      avgLoss: resolvedAvgLoss,
      roundTripCost: costs.valid ? costs.costPerUnit : 0,
      maxRiskFraction
    });

    if (!sizing.approved) {
      return {
        status: "NO_TRADE",
        approved: false,
        executionMode: "PAPER_ONLY",
        symbol,
        lotSize,
        priceLabel: THEORETICAL_LABEL,
        analysis,
        costs,
        sizing,
        reason: sizing.reason
      };
    }

    // Quantize strictly to whole integer lots (zero fractional option contracts)
    approvedLots = Math.floor(sizing.quantity / lotSize);
    if (approvedLots < 1) {
      return {
        status: "NO_TRADE",
        approved: false,
        executionMode: "PAPER_ONLY",
        symbol,
        lotSize,
        priceLabel: THEORETICAL_LABEL,
        analysis,
        costs,
        sizing,
        reason: "POSITION_SIZE_BELOW_ONE_LOT"
      };
    }
    sizing = {
      ...sizing,
      rawQuantity: sizing.quantity,
      lots: approvedLots,
      quantity: approvedLots * lotSize,
      notional: round2(approvedLots * lotSize * netDebit),
      riskAmount: round2(approvedLots * lotSize * (netDebit - stopLossPrice))
    };
  }

  const legs = [
    {
      action: "BUY",
      optionType: optType,
      strike: longStrike,
      quantity: lotSize * approvedLots,
      entryPrice: round4(longLegPrice),
      priceLabel: longLegPriceLabel,
      greeks: longGreeks
    }
  ];
  if (useSpread && shortGreeks && shortGreeks.valid) {
    legs.push({
      action: "SELL",
      optionType: optType,
      strike: shortStrike,
      quantity: lotSize * approvedLots,
      entryPrice: round4(shortLegPrice),
      priceLabel: shortLegPriceLabel,
      greeks: shortGreeks
    });
  }

  return {
    status: "SETUP_READY",
    approved: hasEquity ? Boolean(sizing && sizing.approved) : true,
    executionMode: "PAPER_ONLY",
    symbol,
    lotSize,
    priceLabel: THEORETICAL_LABEL,
    quoteLabel: analysis.quoteLabel,
    analysis,
    setup: {
      strategy,
      bias,
      definedRisk: true,
      dteDays,
      netDebit: round4(netDebit),
      stopLossPrice,
      targetPrice,
      maxLossPerLot,
      maxProfitPerLot: maxProfitPerUnit !== null ? round2(maxProfitPerUnit * lotSize) : "THEORETICALLY_UNLIMITED_UPSIDE",
      legs
    },
    costs,
    sizing,
    reason: "DEFINED_RISK_OPTIONS_SETUP_PAPER_ONLY"
  };
}

module.exports = {
  THEORETICAL_LABEL,
  VERIFIED_LIVE_LABEL,
  normPdf,
  normCdf,
  resolveLotSize,
  computeBlackScholesGreeks,
  computeIvPercentileRegime,
  analyzeOptionChain,
  evaluateOptionsIntradaySetup
};
