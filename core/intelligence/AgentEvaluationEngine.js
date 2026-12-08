"use strict";
/**
 * GARUDA Agent Evaluation Engine (GARUDA-ECI-002)
 * Confidence-aware deterministic benchmark harness.
 * Eliminates arbitrary perfect scores when axes/samples are missing or unverified.
 */

const AXES = Object.freeze(["reasoning", "coding", "instruction", "antiHallucination", "toolUse"]);
const DEFAULT_WEIGHTS = Object.freeze({
  reasoning: 0.25,
  coding: 0.25,
  instruction: 0.20,
  antiHallucination: 0.20,
  toolUse: 0.10
});

function scoreProviderRun(metrics = {}, weights = DEFAULT_WEIGHTS) {
  const breakdown = {};
  let total = 0;
  let coveredAxes = 0;

  for (const axis of AXES) {
    const hasVal = metrics[axis] !== undefined && metrics[axis] !== null;
    const raw = hasVal ? Number(metrics[axis]) : 0;
    const clamped = Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 0;
    if (hasVal) coveredAxes += 1;
    breakdown[axis] = clamped;
    total += clamped * (weights[axis] || 0);
  }

  const coverageRatio = Number((coveredAxes / AXES.length).toFixed(2));
  // Confidence-aware penalty: unmeasured axes cannot yield inflated 100% confidence
  const confidenceLevel = coverageRatio === 1 ? "HIGH" : coverageRatio >= 0.6 ? "PARTIAL" : "LOW";

  return {
    compositeScore: Number(total.toFixed(2)),
    coverageRatio,
    confidenceLevel,
    breakdown
  };
}

function compareProviders(runs = []) {
  const ranked = runs.map((r) => {
    const scored = scoreProviderRun(r.metrics);
    return {
      provider: String(r.provider || "unknown"),
      model: String(r.model || "unknown"),
      latencyMs: Number(r.latencyMs) || 0,
      tokensUsed: Number(r.tokensUsed) || 0,
      compositeScore: scored.compositeScore,
      coverageRatio: scored.coverageRatio,
      confidenceLevel: scored.confidenceLevel,
      breakdown: scored.breakdown
    };
  }).sort((a, b) => b.compositeScore - a.compositeScore || a.latencyMs - b.latencyMs);

  return {
    evaluatedAt: new Date().toISOString(),
    winner: ranked[0] || null,
    leaderboard: ranked
  };
}

function evaluateScenarioResponses(dataset = [], responsesById = {}) {
  const axisBuckets = {};
  for (const item of dataset) {
    const text = String(responsesById[item.id] || "");
    const re = new RegExp(item.expectedPattern, "i");
    const passed = re.test(text) ? 100 : 0;
    if (!axisBuckets[item.axis]) axisBuckets[item.axis] = [];
    axisBuckets[item.axis].push(passed);
  }
  const metrics = {};
  for (const [axis, arr] of Object.entries(axisBuckets)) {
    metrics[axis] = Math.round(arr.reduce((s, x) => s + x, 0) / arr.length);
  }
  if (Object.keys(axisBuckets).length > 0) {
    const allScores = Object.values(metrics);
    metrics.instruction = Math.round(allScores.reduce((s, x) => s + x, 0) / allScores.length);
  }
  return metrics;
}

module.exports = { AXES, DEFAULT_WEIGHTS, scoreProviderRun, compareProviders, evaluateScenarioResponses };
