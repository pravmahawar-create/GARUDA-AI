/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.2)
 * Comprehensive Quant Dominance Forensic Test Suite
 */

const assert = require("assert");
const { defaultMarketRegimeClassifier } = require("../../src/trading/shared/marketRegimeClassifier");
const { defaultMarketDataEngine } = require("../../src/trading/shared/marketDataEngine");
const { defaultAlphaIndiaAgent } = require("../../src/trading/agents/alphaIndiaAgent");
const { defaultCryptoAgent } = require("../../src/trading/agents/cryptoAgent");
const { RiskSentinel } = require("../../src/trading/agents/riskSentinel");
const { PortfolioManager } = require("../../src/trading/shared/portfolioManager");
const { BacktestEngine } = require("../../src/trading/shared/backtestEngine");
const { defaultForwardExperimentManager } = require("../../src/trading/experiments/forwardExperimentManager");

async function runQuantDominanceTests() {
  console.log("================================================================");
  console.log("🦅 STARTING GARUDA QUANT DOMINANCE FORENSIC VERIFICATION SUITE");
  console.log("================================================================\n");

  let passed = 0;
  let failed = 0;

  function test(name, fn) {
    try {
      fn();
      console.log(`  ✅ PASS: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ FAIL: ${name}`);
      console.error(`     Reason: ${err.message}`);
      failed++;
    }
  }

  async function asyncTest(name, fn) {
    try {
      await fn();
      console.log(`  ✅ PASS: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ FAIL: ${name}`);
      console.error(`     Reason: ${err.message}`);
      failed++;
    }
  }

  // -------------------------------------------------------------
  // TEST SUITE 1: MARKET REGIME CLASSIFIER
  // -------------------------------------------------------------
  console.log("--- 1. MARKET REGIME CLASSIFIER TESTS ---");

  test("Classifies Uptrending Series as BULLISH with Long Suggestions", () => {
    // Generate upward trending series
    const bars = [];
    const base = 24000;
    for (let i = 0; i < 60; i++) {
      const close = base + i * 25 + (Math.sin(i) * 5);
      bars.push({
        open: close - 10,
        high: close + 15,
        low: close - 15,
        close,
        volume: 2000 + i * 10,
        timestamp: new Date(Date.now() - (60 - i) * 15 * 60 * 1000).toISOString()
      });
    }

    const res = defaultMarketRegimeClassifier.classifyRegime(bars);
    assert.strictEqual(res.regime, "BULLISH", `Expected BULLISH but got ${res.regime}`);
    assert.ok(res.suggestedActions.some((a) => a.includes("LONG") || a.includes("BUY")), "Must recommend Long setups");
    assert.strictEqual(res.riskAdjustmentFactor, 1.0);
  });

  test("Classifies Downtrending Series as BEARISH with Short Suggestions", () => {
    // Generate downward trending series
    const bars = [];
    const base = 25000;
    for (let i = 0; i < 60; i++) {
      const close = base - i * 25 + (Math.sin(i) * 5);
      bars.push({
        open: close + 10,
        high: close + 15,
        low: close - 15,
        close,
        volume: 2000 + i * 10,
        timestamp: new Date(Date.now() - (60 - i) * 15 * 60 * 1000).toISOString()
      });
    }

    const res = defaultMarketRegimeClassifier.classifyRegime(bars);
    assert.strictEqual(res.regime, "BEARISH", `Expected BEARISH but got ${res.regime}`);
    assert.ok(res.suggestedActions.some((a) => a.includes("SHORT")), "Must recommend Short setups");
    assert.strictEqual(res.riskAdjustmentFactor, 1.0);
  });

  test("Classifies Range-Bound Series as SIDEWAYS with Mean Reversion Suggestions", () => {
    // Generate oscillating flat series
    const bars = [];
    const base = 24000;
    for (let i = 0; i < 60; i++) {
      const close = base + Math.sin(i * 0.4) * 20;
      bars.push({
        open: close - 5,
        high: close + 8,
        low: close - 8,
        close,
        volume: 1500,
        timestamp: new Date(Date.now() - (60 - i) * 15 * 60 * 1000).toISOString()
      });
    }

    const res = defaultMarketRegimeClassifier.classifyRegime(bars);
    assert.strictEqual(res.regime, "SIDEWAYS", `Expected SIDEWAYS but got ${res.regime}`);
    assert.ok(res.suggestedActions.some((a) => a.includes("MEAN_REVERSION") || a.includes("RANGE") || a.includes("STAND_ASIDE")));
  });

  test("Classifies Sudden Volatility Explosion as HIGH_VOLATILITY_UNCERTAIN", () => {
    // Generate normal series followed by sudden violent price shock
    const bars = [];
    const base = 24000;
    for (let i = 0; i < 58; i++) {
      const close = base + (i % 2 === 0 ? 5 : -5);
      bars.push({
        open: close - 5,
        high: close + 10,
        low: close - 10,
        close,
        volume: 1000,
        timestamp: new Date(Date.now() - (60 - i) * 15 * 60 * 1000).toISOString()
      });
    }
    // Violent shocks
    bars.push({
      open: base,
      high: base + 450,
      low: base - 350,
      close: base + 200,
      volume: 12000,
      timestamp: new Date(Date.now() - 30 * 60 * 1000).toISOString()
    });
    bars.push({
      open: base + 200,
      high: base + 500,
      low: base - 400,
      close: base - 250,
      volume: 15000,
      timestamp: new Date().toISOString()
    });

    const res = defaultMarketRegimeClassifier.classifyRegime(bars);
    assert.strictEqual(res.regime, "HIGH_VOLATILITY_UNCERTAIN", `Expected HIGH_VOLATILITY_UNCERTAIN but got ${res.regime}`);
    assert.ok(res.riskAdjustmentFactor <= 0.5, "Must restrict or eliminate risk factor during shock");
  });

  // -------------------------------------------------------------
  // TEST SUITE 2: STRATEGY BI-DIRECTIONALITY & OPPORTUNITY ENGINE
  // -------------------------------------------------------------
  console.log("\n--- 2. STRATEGY BI-DIRECTIONALITY & OPPORTUNITY ENGINE ---");

  test("Alpha-India Agent Evaluates Bi-Directional Signals (Long & Short)", () => {
    // Generate bullish bars
    const bullBars = [];
    for (let i = 0; i < 50; i++) {
      const c = 24000 + i * 20;
      bullBars.push({ open: c - 10, high: c + 15, low: c - 15, close: c, volume: 2000, timestamp: new Date(Date.now() - (50 - i) * 900000).toISOString() });
    }
    const bullOpp = defaultAlphaIndiaAgent.analyzeMarket({ symbol: "NSE:NIFTY50", bars15m: bullBars });
    assert.strictEqual(bullOpp.opportunity?.side, "BUY", "Must generate BUY in confirmed bull momentum");
    assert.ok(bullOpp.opportunity.takeProfit > bullOpp.opportunity.entryPrice, "Long TP must be above entry");
    assert.ok(bullOpp.opportunity.stopLoss < bullOpp.opportunity.entryPrice, "Long SL must be below entry");

    // Generate bearish bars
    const bearBars = [];
    for (let i = 0; i < 50; i++) {
      const c = 25000 - i * 20;
      bearBars.push({ open: c + 10, high: c + 15, low: c - 15, close: c, volume: 2000, timestamp: new Date(Date.now() - (50 - i) * 900000).toISOString() });
    }
    const bearOpp = defaultAlphaIndiaAgent.analyzeMarket({ symbol: "NSE:NIFTY50", bars15m: bearBars });
    assert.strictEqual(bearOpp.opportunity?.side, "SELL", "Must generate SELL (Short) in confirmed bear trend");
    assert.ok(bearOpp.opportunity.takeProfit < bearOpp.opportunity.entryPrice, "Short TP must be below entry");
    assert.ok(bearOpp.opportunity.stopLoss > bearOpp.opportunity.entryPrice, "Short SL must be above entry");
  });

  test("Crypto Agent Evaluates Bi-Directional Volatility Breakouts", () => {
    // Bullish crypto breakout
    const bullCrypto = [];
    for (let i = 0; i < 50; i++) {
      const c = 88000 + i * 80;
      bullCrypto.push({ open: c - 30, high: c + 60, low: c - 40, close: c, volume: 500, timestamp: new Date(Date.now() - (50 - i) * 900000).toISOString() });
    }
    const bullRes = defaultCryptoAgent.analyzeMarket({ symbol: "BINANCE:BTCUSDT", bars15m: bullCrypto });
    assert.strictEqual(bullRes.opportunity?.side, "BUY");

    // Bearish crypto breakdown
    const bearCrypto = [];
    for (let i = 0; i < 50; i++) {
      const c = 88000 - i * 80;
      bearCrypto.push({ open: c + 30, high: c + 40, low: c - 60, close: c, volume: 500, timestamp: new Date(Date.now() - (50 - i) * 900000).toISOString() });
    }
    const bearRes = defaultCryptoAgent.analyzeMarket({ symbol: "BINANCE:BTCUSDT", bars15m: bearCrypto });
    assert.strictEqual(bearRes.opportunity?.side, "SELL");
  });

  // -------------------------------------------------------------
  // TEST SUITE 3: RISKSENTINEL GOVERNANCE & AUTHORITY
  // -------------------------------------------------------------
  console.log("\n--- 3. RISKSENTINEL GOVERNANCE & GATES ---");

  const testPM = new PortfolioManager({ storePath: "/tmp/test-quant-portfolio.json" });
  testPM.clearAll();
  const testTenant = "quant_test_tenant";
  testPM.getOrCreatePortfolio(testTenant, 100000);

  const sentinel = new RiskSentinel({ portfolioManager: testPM });

  test("RiskSentinel Approves Valid Long Proposal", () => {
    const dec = sentinel.evaluateProposal({
      tenantId: testTenant,
      symbol: "NSE:NIFTY50",
      side: "BUY",
      quantity: 1,
      entryPrice: 15000, // 15% of 100k equity (within 20% limit)
      stopLoss: 14850,   // 150 risk
      takeProfit: 15300, // 300 reward -> 2.0 RR
      skipDuplicateCheck: true
    });
    assert.strictEqual(dec.approved, true, `Expected approval but rejected: ${dec.reason}`);
    assert.strictEqual(dec.riskRewardRatio, 2.0);
  });

  test("RiskSentinel Approves Valid Short Proposal", () => {
    const dec = sentinel.evaluateProposal({
      tenantId: testTenant,
      symbol: "NSE:RELIANCE",
      side: "SELL",
      quantity: 5,
      entryPrice: 2500,  // 12,500 notional = 12.5% of 100k equity (within 20% limit)
      stopLoss: 2530,    // 30 risk
      takeProfit: 2440,  // 60 reward -> 2.0 RR
      skipDuplicateCheck: true
    });
    assert.strictEqual(dec.approved, true, `Expected approval but rejected: ${dec.reason}`);
    assert.strictEqual(dec.riskRewardRatio, 2.0);
  });

  test("RiskSentinel Rejects Inverted Long SL/TP (Stop above entry)", () => {
    const dec = sentinel.evaluateProposal({
      tenantId: testTenant,
      symbol: "NSE:TCS",
      side: "BUY",
      quantity: 1,
      entryPrice: 4000,
      stopLoss: 4100, // Inverted!
      takeProfit: 4200,
      skipDuplicateCheck: true
    });
    assert.strictEqual(dec.approved, false);
    assert.ok(dec.reason.includes("INVALID_LONG_STOP_LOSS"));
  });

  test("RiskSentinel Rejects Inverted Short SL/TP (TakeProfit above entry)", () => {
    const dec = sentinel.evaluateProposal({
      tenantId: testTenant,
      symbol: "NSE:TCS",
      side: "SELL",
      quantity: 1,
      entryPrice: 4000,
      stopLoss: 4100,
      takeProfit: 4200, // Inverted for Short!
      skipDuplicateCheck: true
    });
    assert.strictEqual(dec.approved, false);
    assert.ok(dec.reason.includes("INVALID_SHORT_TAKE_PROFIT"));
  });

  test("RiskSentinel Rejects Poor Risk-to-Reward (< 1.2)", () => {
    const dec = sentinel.evaluateProposal({
      tenantId: testTenant,
      symbol: "NSE:RELIANCE",
      side: "BUY",
      quantity: 1,
      entryPrice: 3000,
      stopLoss: 2900, // 100 risk
      takeProfit: 3050, // 50 reward -> 0.5 RR
      skipDuplicateCheck: true
    });
    assert.strictEqual(dec.approved, false);
    assert.ok(dec.reason.includes("UNFAVORABLE_RISK_REWARD"));
  });

  test("RiskSentinel Rejects Single Asset Concentration Breach (> 20%)", () => {
    const dec = sentinel.evaluateProposal({
      tenantId: testTenant,
      symbol: "NSE:RELIANCE",
      side: "BUY",
      quantity: 10,
      entryPrice: 3000, // 30,000 notional on 100k equity = 30% exposure (limit 20%)
      stopLoss: 2980,
      takeProfit: 3050,
      skipDuplicateCheck: true
    });
    assert.strictEqual(dec.approved, false);
    assert.ok(dec.reason.includes("SINGLE_ASSET_EXPOSURE_EXCEEDED"));
  });

  test("RiskSentinel Blocks ANY Live Order Request (Rule AQ-004 Permanent Invariant)", () => {
    const dec = sentinel.evaluateProposal({
      tenantId: testTenant,
      symbol: "NSE:NIFTY50",
      side: "BUY",
      quantity: 1,
      entryPrice: 24000,
      stopLoss: 23800,
      takeProfit: 24400,
      isLiveOrder: true
    });
    assert.strictEqual(dec.approved, false);
    assert.ok(dec.reason.includes("AQ004_GOVERNANCE_BREACH"));
  });

  // -------------------------------------------------------------
  // TEST SUITE 4: ADVANCED QUANT BACKTEST & WALK-FORWARD ENGINE
  // -------------------------------------------------------------
  console.log("\n--- 4. QUANT BACKTEST & WALK-FORWARD ENGINE ---");

  const backtest = new BacktestEngine();

  asyncTest("Backtest Engine Executes Bi-Directional Strategies with Quant Metrics", async () => {
    // Generate 120 bars with alternating trends
    const testBars = [];
    let p = 24000;
    for (let i = 0; i < 120; i++) {
      if (i < 40) p += 20; // Up
      else if (i < 80) p -= 20; // Down
      else p += 20; // Up
      testBars.push({
        open: p - 5,
        high: p + 15,
        low: p - 15,
        close: p,
        volume: 2000,
        timestamp: new Date(Date.now() - (120 - i) * 900000).toISOString()
      });
    }

    // Bi-directional strategy: BUY in Bullish, SELL in Bearish
    const biDirectionalStrategy = (idx, bars, pos, regime) => {
      if (idx < 30) return "HOLD";
      if (!pos) {
        if (regime === "BULLISH") {
          return { action: "BUY", stopLossDistance: 50, takeProfitDistance: 100 };
        } else if (regime === "BEARISH") {
          return { action: "SELL", stopLossDistance: 50, takeProfitDistance: 100 };
        }
      }
      return "HOLD";
    };

    const res = await backtest.runBacktest({
      symbol: "NSE:NIFTY50",
      bars: testBars,
      strategyFn: biDirectionalStrategy,
      initialCapital: 100000
    });

    assert.ok(res.totalTrades > 0, "Must have executed trades");
    assert.ok(typeof res.netExpectancyPerTrade === "number", "Must compute net expectancy");
    assert.ok(typeof res.profitFactor === "number", "Must compute profit factor");
    assert.ok(res.longStats.count >= 0, "Must record long stats");
    assert.ok(res.shortStats.count >= 0, "Must record short stats");
    assert.ok(res.regimeStats.BULLISH !== undefined, "Must record bullish regime stats");
    assert.ok(res.regimeStats.BEARISH !== undefined, "Must record bearish regime stats");
  });

  asyncTest("Walk-Forward Engine Evaluates In-Sample vs Out-of-Sample", async () => {
    const bars = [];
    let pr = 24000;
    for (let i = 0; i < 100; i++) {
      pr += (i % 2 === 0 ? 15 : -5);
      bars.push({
        open: pr - 5,
        high: pr + 10,
        low: pr - 10,
        close: pr,
        volume: 2000,
        timestamp: new Date(Date.now() - (100 - i) * 900000).toISOString()
      });
    }

    const strat = (idx, b, pos, reg) => {
      if (!pos && idx > 20 && reg === "BULLISH") {
        return { action: "BUY", stopLossDistance: 30, takeProfitDistance: 60 };
      }
      return "HOLD";
    };

    const wf = await backtest.runWalkForward({
      symbol: "NSE:NIFTY50",
      bars,
      strategyFn: strat,
      splitRatio: 0.7
    });

    assert.ok(wf.inSample, "Must have in-sample result");
    assert.ok(wf.outOfSample, "Must have out-of-sample result");
    assert.ok(typeof wf.robustnessRatio === "number", "Must compute robustness ratio");
  });

  // -------------------------------------------------------------
  // TEST SUITE 5: FORWARD EXPERIMENT ISOLATION & SCHEDULE
  // -------------------------------------------------------------
  console.log("\n--- 5. FORWARD EXPERIMENT ISOLATION & SCHEDULE ---");

  test("Forward Experiment Initialized with Clean Balances and SCHEDULED Status", () => {
    const summary = defaultForwardExperimentManager.getExperimentSummary();
    assert.strictEqual(summary.experimentId, "EXP-FORWARD-2026-W49-QUANT");
    assert.strictEqual(summary.status, "SCHEDULED_WAITING_MARKET_OPEN");
    assert.strictEqual(summary.independentPerformance.alphaIndia.startingCapital, 100000);
    assert.strictEqual(summary.independentPerformance.crypto.startingCapital, 100000);
    assert.strictEqual(summary.independentPerformance.combinedFleet.startingCapital, 100000);
    assert.strictEqual(summary.independentPerformance.alphaIndia.openPositionsCount, 0);
    assert.strictEqual(summary.independentPerformance.alphaIndia.realizedPnl, 0);
  });

  console.log("\n================================================================");
  console.log(`🦅 QUANT DOMINANCE SUITE FINISHED: ${passed} PASSED, ${failed} FAILED`);
  console.log("================================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
}

runQuantDominanceTests().catch((err) => {
  console.error("Test runner crash:", err);
  process.exit(1);
});
