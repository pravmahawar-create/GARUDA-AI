"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const math = require("../src/trading/risk/institutionalMathEngine");

describe("GARUDA Institutional Math & Capital-Survival Engine", () => {
  it("computes honest fee-adjusted expectancy and rejects negative edge", () => {
    const good = math.computeExpectancy({ winRate: 0.40, avgWin: 3.0, avgLoss: 1.0, roundTripCost: 0.05 });
    assert.equal(good.valid, true);
    assert.equal(good.approved, true);
    assert.ok(Math.abs(good.netExpectancy - 0.55) < 1e-9);
    assert.ok(Math.abs(good.profitFactor - 2.0) < 1e-9);

    const bad = math.computeExpectancy({ winRate: 0.28, avgWin: 1.5, avgLoss: 1.0, roundTripCost: 0.05 });
    assert.equal(bad.valid, true);
    assert.equal(bad.approved, false);
    assert.ok(bad.netExpectancy < 0);

    const invalid = math.computeExpectancy({ winRate: NaN, avgWin: 2, avgLoss: 1 });
    assert.equal(invalid.valid, false);
    assert.equal(invalid.approved, false);
  });

  it("caps Fractional Kelly at hard maxRiskFraction and returns 0 on negative edge", () => {
    const k = math.computeFractionalKelly({ winRate: 0.50, payoffRatio: 3.0, kellyMultiplier: 0.25, maxRiskFraction: 0.015 });
    assert.equal(k.valid, true);
    assert.ok(Math.abs(k.fullKelly - (1 / 3)) < 1e-9);
    assert.equal(k.riskFraction, 0.015);
    assert.equal(k.cappedByHardLimit, true);

    const neg = math.computeFractionalKelly({ winRate: 0.25, payoffRatio: 2.0 });
    assert.equal(neg.riskFraction, 0);
    assert.equal(neg.reason, "NEGATIVE_OR_ZERO_EDGE");
  });

  it("throttles risk on drawdown and halts completely at 20% DD", () => {
    const normal = math.computeDrawdownThrottle({ peakEquity: 10000, currentEquity: 9500 });
    assert.equal(normal.regime, "NORMAL");
    assert.equal(normal.riskMultiplier, 1.0);

    const half = math.computeDrawdownThrottle({ peakEquity: 10000, currentEquity: 8800 });
    assert.equal(half.regime, "DEFENSIVE");
    assert.equal(half.riskMultiplier, 0.5);

    const halt = math.computeDrawdownThrottle({ peakEquity: 10000, currentEquity: 8000 });
    assert.equal(halt.regime, "HALTED");
    assert.equal(halt.riskMultiplier, 0);
  });

  it("prevents over-trading with rebalance drift band while always allowing full exit", () => {
    assert.equal(math.shouldRebalanceWeight({ currentWeight: 0.30, targetWeight: 0.32, minDrift: 0.05 }).execute, false);
    assert.equal(math.shouldRebalanceWeight({ currentWeight: 0.30, targetWeight: 0.37, minDrift: 0.05 }).execute, true);
    assert.equal(math.shouldRebalanceWeight({ currentWeight: 0.12, targetWeight: 0.0, minDrift: 0.05 }).execute, true);
    assert.equal(math.shouldRebalanceWeight({ currentWeight: 0.0, targetWeight: 0.03, minDrift: 0.05 }).execute, false);
  });

  it("integrates all gates in computeInstitutionalPositionSize (₹10,000 example)", () => {
    const approved = math.computeInstitutionalPositionSize({
      equity: 10000,
      peakEquity: 10000,
      entryPrice: 100,
      stopLossPrice: 95,
      winRate: 0.35,
      avgWin: 3.0,
      avgLoss: 1.0,
      roundTripCost: 0.05,
      realizedVolAnn: 0.70,
      targetVolAnn: 0.35
    });
    assert.equal(approved.approved, true);
    // Max 1.5% risk * 1.0 DD * 0.5 vol-scale = 0.75% = ₹75 risk / ₹5 stop = 15 units = ₹1,500 notional
    assert.ok(Math.abs(approved.riskAmount - 75) < 1e-9);
    assert.ok(Math.abs(approved.quantity - 15) < 1e-9);
    assert.ok(Math.abs(approved.notional - 1500) < 1e-9);

    const halted = math.computeInstitutionalPositionSize({
      equity: 7900,
      peakEquity: 10000,
      entryPrice: 100,
      stopLossPrice: 95,
      winRate: 0.45,
      avgWin: 3.0,
      avgLoss: 1.0
    });
    assert.equal(halted.approved, false);
    assert.equal(halted.reason, "MAX_DRAWDOWN_CIRCUIT_BREAKER");

    const badEdge = math.computeInstitutionalPositionSize({
      equity: 10000,
      peakEquity: 10000,
      entryPrice: 100,
      stopLossPrice: 95,
      winRate: 0.25,
      avgWin: 1.5,
      avgLoss: 1.0
    });
    assert.equal(badEdge.approved, false);
    assert.equal(badEdge.reason, "NON_POSITIVE_EXPECTANCY");
  });

  it("computes realistic compounding doubling time and risk of ruin", () => {
    const m4 = math.estimateDoublingMonths(0.04);
    assert.ok(m4 > 17 && m4 < 18); // ~17.67 months at 4%/month compounded
    const m8 = math.estimateDoublingMonths(0.08);
    assert.ok(m8 > 8 && m8 < 10); // ~9.01 months at 8%/month compounded
    assert.equal(math.estimateDoublingMonths(0), null);

    const rorNeg = math.estimateRiskOfRuin({ winRate: 0.28, payoffRatio: 1.5, riskFraction: 0.015 });
    assert.equal(rorNeg, 1.0);
    const rorPos = math.estimateRiskOfRuin({ winRate: 0.35, payoffRatio: 3.0, riskFraction: 0.015 });
    assert.ok(rorPos < 0.01);
  });
});
