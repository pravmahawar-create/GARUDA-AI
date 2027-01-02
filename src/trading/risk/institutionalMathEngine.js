/**
 * GARUDA Institutional Math & Capital-Survival Engine
 *
 * Truthful Foundation:
 * No real market strategy wins 100% of trades. Professional desks (trend, stat-arb,
 * macro) win long-term through:
 *   1. Positive fee-adjusted expectancy: E = (p * avgWin) - (q * avgLoss) - cost
 *   2. Fractional Kelly sizing (Quarter-Kelly default, hard-capped) to avoid overbetting
 *   3. Volatility targeting to equalize risk across calm and crash regimes
 *   4. CPPI-style drawdown throttle (hard halt at maxDD) to eliminate risk of ruin
 *   5. Rebalance drift-band gating to prevent fee-bleed & double-buying
 */

"use strict";

function isFinitePositive(n) {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

function clamp(n, min, max) {
  return Math.max(min, Math.min(max, n));
}

/**
 * Fee- & slippage-adjusted expectancy per unit risked (or per dollar notional).
 * Returns null-safe, honest verdict — rejects trade if net expectancy <= 0.
 */
function computeExpectancy({ winRate, avgWin, avgLoss, roundTripCost = 0 }) {
  if (
    typeof winRate !== "number" || !Number.isFinite(winRate) || winRate < 0 || winRate > 1 ||
    !isFinitePositive(avgWin) || !isFinitePositive(avgLoss) ||
    typeof roundTripCost !== "number" || !Number.isFinite(roundTripCost) || roundTripCost < 0
  ) {
    return { valid: false, reason: "INVALID_EXPECTANCY_INPUT", netExpectancy: null, profitFactor: null, approved: false };
  }

  const lossRate = 1 - winRate;
  const grossExpectancy = winRate * avgWin - lossRate * avgLoss;
  const netExpectancy = grossExpectancy - roundTripCost;
  const totalWin = winRate * avgWin;
  const totalLoss = lossRate * avgLoss;
  const profitFactor = totalLoss > 0 ? totalWin / totalLoss : (totalWin > 0 ? Infinity : 0);
  const payoffRatio = avgWin / avgLoss;
  const breakevenWinRate = (avgLoss + roundTripCost) / (avgWin + avgLoss);

  return {
    valid: true,
    winRate,
    lossRate,
    payoffRatio,
    breakevenWinRate: clamp(breakevenWinRate, 0, 1),
    grossExpectancy,
    roundTripCost,
    netExpectancy,
    profitFactor,
    approved: netExpectancy > 0
  };
}

/**
 * Fractional Kelly position fraction:
 *   f* = p - q / b = (p*b - q) / b
 * Strictly returns 0 when edge is non-positive. Default: Quarter-Kelly (0.25)
 * hard-capped at maxRiskFraction (1.5% per trade) for survival.
 */
function computeFractionalKelly({
  winRate,
  payoffRatio,
  kellyMultiplier = 0.25,
  maxRiskFraction = 0.015
}) {
  if (
    typeof winRate !== "number" || !Number.isFinite(winRate) || winRate <= 0 || winRate >= 1 ||
    !isFinitePositive(payoffRatio) ||
    !isFinitePositive(kellyMultiplier) ||
    !isFinitePositive(maxRiskFraction)
  ) {
    return { valid: false, fullKelly: 0, fractionalKelly: 0, riskFraction: 0, reason: "INVALID_KELLY_INPUT" };
  }

  const q = 1 - winRate;
  const fullKelly = (winRate * payoffRatio - q) / payoffRatio;
  if (fullKelly <= 0) {
    return { valid: true, fullKelly: 0, fractionalKelly: 0, riskFraction: 0, reason: "NEGATIVE_OR_ZERO_EDGE" };
  }

  const fractionalKelly = fullKelly * clamp(kellyMultiplier, 0.05, 0.5);
  const riskFraction = Math.min(fractionalKelly, maxRiskFraction);
  return {
    valid: true,
    fullKelly,
    fractionalKelly,
    riskFraction,
    cappedByHardLimit: fractionalKelly > maxRiskFraction,
    reason: "OK"
  };
}

/**
 * CPPI-style drawdown throttle to protect capital against ruin:
 *   DD < 10%  -> 1.0x risk multiplier (NORMAL)
 *   DD 10-20% -> 0.5x risk multiplier (DEFENSIVE)
 *   DD >= 20% -> 0.0x risk multiplier (HALTED — stop trading & review)
 */
function computeDrawdownThrottle({ peakEquity, currentEquity, cautionDd = 0.10, haltDd = 0.20 }) {
  if (!isFinitePositive(peakEquity) || typeof currentEquity !== "number" || !Number.isFinite(currentEquity) || currentEquity < 0) {
    return { valid: false, drawdown: null, riskMultiplier: 0, regime: "HALTED", reason: "INVALID_EQUITY" };
  }

  const effectivePeak = Math.max(peakEquity, currentEquity);
  const drawdown = clamp((effectivePeak - currentEquity) / effectivePeak, 0, 1);

  if (drawdown >= haltDd) {
    return { valid: true, drawdown, riskMultiplier: 0, regime: "HALTED", reason: "MAX_DRAWDOWN_CIRCUIT_BREAKER" };
  }
  if (drawdown >= cautionDd) {
    return { valid: true, drawdown, riskMultiplier: 0.5, regime: "DEFENSIVE", reason: "DRAWDOWN_HALF_RISK_THROTTLE" };
  }
  return { valid: true, drawdown, riskMultiplier: 1.0, regime: "NORMAL", reason: "OK" };
}

/**
 * Volatility-targeted weight scaling (spot-safe, no silent leverage):
 *   scale = clamp(targetVol / realizedVol, minScale, maxScale)
 */
function computeVolTargetScale({ targetVolAnn = 0.35, realizedVolAnn, minScale = 0.10, maxScale = 1.0 }) {
  if (!isFinitePositive(targetVolAnn) || !isFinitePositive(realizedVolAnn)) {
    return { valid: false, scale: 0, reason: "INVALID_VOLATILITY" };
  }
  const raw = targetVolAnn / realizedVolAnn;
  return { valid: true, scale: clamp(raw, minScale, maxScale), rawScale: raw, reason: "OK" };
}

/**
 * Rebalance drift-band gate:
 * Prevents unnecessary fee-bleed and double-buying on tiny weight jitters.
 * Always allows full exit (targetWeight === 0 && currentWeight > 0).
 */
function shouldRebalanceWeight({ currentWeight, targetWeight, minDrift = 0.05 }) {
  if (
    typeof currentWeight !== "number" || !Number.isFinite(currentWeight) || currentWeight < 0 ||
    typeof targetWeight !== "number" || !Number.isFinite(targetWeight) || targetWeight < 0 ||
    typeof minDrift !== "number" || !Number.isFinite(minDrift) || minDrift < 0
  ) {
    return { execute: false, delta: 0, reason: "INVALID_WEIGHT_INPUT" };
  }

  const delta = targetWeight - currentWeight;
  if (targetWeight === 0 && currentWeight > 0) {
    return { execute: true, delta, reason: "FULL_EXIT_TO_CASH" };
  }
  if (currentWeight === 0 && targetWeight > 0) {
    return { execute: targetWeight >= minDrift, delta, reason: targetWeight >= minDrift ? "NEW_ENTRY" : "BELOW_MIN_ENTRY_WEIGHT" };
  }
  if (Math.abs(delta) >= minDrift) {
    return { execute: true, delta, reason: "DRIFT_BAND_EXCEEDED" };
  }
  return { execute: false, delta, reason: "WITHIN_DRIFT_BAND_HOLD" };
}

/**
 * Combined Institutional Position Sizer (one single authoritative gate).
 * Ties together: Expectancy + Quarter-Kelly + Drawdown Throttle + Vol-Target + Stop Distance.
 */
function computeInstitutionalPositionSize({
  equity,
  peakEquity,
  entryPrice,
  stopLossPrice,
  winRate,
  avgWin,
  avgLoss,
  roundTripCost = 0,
  realizedVolAnn,
  targetVolAnn = 0.35,
  kellyMultiplier = 0.25,
  maxRiskFraction = 0.015,
  maxNotionalFraction = 1.0,
  cautionDd = 0.10,
  haltDd = 0.20
}) {
  if (!isFinitePositive(equity) || !isFinitePositive(entryPrice) || !isFinitePositive(stopLossPrice)) {
    return { approved: false, quantity: 0, notional: 0, riskAmount: 0, reason: "INVALID_PRICE_OR_EQUITY" };
  }

  const stopDistance = Math.abs(entryPrice - stopLossPrice);
  if (stopDistance <= 0) {
    return { approved: false, quantity: 0, notional: 0, riskAmount: 0, reason: "ZERO_STOP_DISTANCE" };
  }

  const dd = computeDrawdownThrottle({ peakEquity, currentEquity: equity, cautionDd, haltDd });
  if (!dd.valid || dd.riskMultiplier <= 0) {
    return { approved: false, quantity: 0, notional: 0, riskAmount: 0, reason: dd.reason, drawdown: dd };
  }

  const exp = computeExpectancy({ winRate, avgWin, avgLoss, roundTripCost });
  if (!exp.valid || !exp.approved) {
    return { approved: false, quantity: 0, notional: 0, riskAmount: 0, reason: "NON_POSITIVE_EXPECTANCY", expectancy: exp };
  }

  const kelly = computeFractionalKelly({
    winRate,
    payoffRatio: exp.payoffRatio,
    kellyMultiplier,
    maxRiskFraction
  });
  if (!kelly.valid || kelly.riskFraction <= 0) {
    return { approved: false, quantity: 0, notional: 0, riskAmount: 0, reason: kelly.reason, kelly };
  }

  const vol = realizedVolAnn !== undefined
    ? computeVolTargetScale({ targetVolAnn, realizedVolAnn })
    : { valid: true, scale: 1.0, reason: "NO_VOL_SCALING" };
  if (!vol.valid || vol.scale <= 0) {
    return { approved: false, quantity: 0, notional: 0, riskAmount: 0, reason: vol.reason, vol };
  }

  const effectiveRiskFraction = kelly.riskFraction * dd.riskMultiplier * vol.scale;
  const riskAmount = equity * effectiveRiskFraction;
  const rawQty = riskAmount / stopDistance;
  const maxNotional = equity * maxNotionalFraction;
  const quantity = Math.min(rawQty, maxNotional / entryPrice);
  const notional = quantity * entryPrice;
  const actualRiskAmount = quantity * stopDistance;

  return {
    approved: quantity > 0,
    quantity,
    notional,
    riskAmount: actualRiskAmount,
    effectiveRiskFraction: actualRiskAmount / equity,
    cappedByNotional: rawQty * entryPrice > maxNotional,
    expectancy: exp,
    kelly,
    drawdown: dd,
    vol,
    reason: "APPROVED"
  };
}

/**
 * Honest Compound Doubling Calculator (no fake guarantees):
 *   monthsToDouble = ln(2) / ln(1 + monthlyReturn)
 */
function estimateDoublingMonths(monthlyReturnFraction) {
  if (typeof monthlyReturnFraction !== "number" || !Number.isFinite(monthlyReturnFraction) || monthlyReturnFraction <= 0) {
    return null;
  }
  return Math.log(2) / Math.log(1 + monthlyReturnFraction);
}

/**
 * Approximate risk of ruin for fixed-fractional trading:
 *   RoR ≈ ((1 - edge) / (1 + edge)) ^ units
 * where edge = winRate * payoff - lossRate, units = capital / riskPerTrade.
 */
function estimateRiskOfRuin({ winRate, payoffRatio, riskFraction = 0.015 }) {
  if (
    typeof winRate !== "number" || !Number.isFinite(winRate) || winRate <= 0 || winRate >= 1 ||
    !isFinitePositive(payoffRatio) || !isFinitePositive(riskFraction)
  ) {
    return null;
  }
  const edge = winRate * payoffRatio - (1 - winRate);
  if (edge <= 0) return 1.0;
  const normalizedEdge = clamp(edge / Math.max(1, payoffRatio), 0.0001, 0.9999);
  const units = 1 / riskFraction;
  return clamp(Math.pow((1 - normalizedEdge) / (1 + normalizedEdge), units), 0, 1);
}

module.exports = {
  computeExpectancy,
  computeFractionalKelly,
  computeDrawdownThrottle,
  computeVolTargetScale,
  shouldRebalanceWeight,
  computeInstitutionalPositionSize,
  estimateDoublingMonths,
  estimateRiskOfRuin
};
