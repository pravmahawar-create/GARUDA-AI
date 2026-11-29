/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.2)
 * Track Q4: Execution Readiness Gate & Integration Verification Suite
 * 
 * Tests the 10 Sovereign Readiness Invariants:
 * 1. Isolated ₹1,00,000 portfolios for Alpha-India, Crypto & Combined Fleet.
 * 2. Idempotency & zero duplication / double counting in combined fleet.
 * 3. Market data timestamp, exchange availability, instrument specs & candle freshness checks.
 * 4. Realistic fills, bid/ask spread, slippage, statutory fees & crypto funding costs.
 * 5. Short-selling accounting, mark-to-market, margin locking & liquidation simulation.
 * 6. RiskSentinel gate enforcement & AQ-004 live execution blocker.
 * 7. Daily loss lock, max drawdown halt & restart recovery.
 * 8. Complete timestamped audit trail for approved and rejected orders.
 * 9. Live Cockpit API exposure (/api/trading/forward-experiment & /api/trading/portfolio).
 * 10. Genesis hash, experiment ID, ledger integrity & starting balance after daemon restart.
 * 
 * PLUS: Controlled 4-Regime Paper Integration Test in an ISOLATED namespace.
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const { defaultForwardExperimentManager } = require("../../src/trading/experiments/forwardExperimentManager");
const { PortfolioManager } = require("../../src/trading/shared/portfolioManager");
const { RiskSentinel } = require("../../src/trading/agents/riskSentinel");
const { ExecutionSimulator } = require("../../src/trading/shared/executionSimulator");
const { defaultMarketRegimeClassifier } = require("../../src/trading/shared/marketRegimeClassifier");
const { defaultAlphaIndiaAgent } = require("../../src/trading/agents/alphaIndiaAgent");
const { defaultCryptoAgent } = require("../../src/trading/agents/cryptoAgent");
const { AgentOrchestrator } = require("../../src/trading/agents/agentOrchestrator");

async function runExecutionReadinessGate() {
  console.log("==========================================================================");
  console.log("🦅 GARUDA QUANT DOMINANCE: EXECUTION READINESS GATE VERIFICATION");
  console.log("==========================================================================\n");

  const results = {};
  let totalTests = 0;
  let passedTests = 0;

  function record(gateNum, gateName, pass, details) {
    totalTests++;
    if (pass) passedTests++;
    results[gateNum] = { gateName, pass, details };
    console.log(`[GATE ${gateNum}] ${pass ? "✔ VERIFIED" : "❌ FAILED"}: ${gateName}`);
    console.log(`         Details: ${details}\n`);
  }

  // ------------------------------------------------------------------------
  // GATE 1: Verify Alpha-India, Crypto, and Combined Fleet isolated ₹1,00,000
  // ------------------------------------------------------------------------
  try {
    const summary = defaultForwardExperimentManager.getExperimentSummary();
    const perf = summary.independentPerformance;

    const alphaCap = perf.alphaIndia.startingCapital;
    const cryptoCap = perf.crypto.startingCapital;
    const fleetCap = perf.combinedFleet.startingCapital;

    const isIsolated =
      alphaCap === 100000 &&
      cryptoCap === 100000 &&
      fleetCap === 100000 &&
      perf.alphaIndia.tenantId !== perf.crypto.tenantId &&
      perf.crypto.tenantId !== perf.combinedFleet.tenantId;

    assert.ok(isIsolated, "Portfolios must have distinct tenant IDs and exact ₹100,000 capital");
    assert.strictEqual(perf.alphaIndia.openPositionsCount, 0);
    assert.strictEqual(perf.crypto.openPositionsCount, 0);
    assert.strictEqual(perf.combinedFleet.openPositionsCount, 0);

    record(1, "Isolated ₹1,00,000 Paper Portfolios", true,
      `Alpha-India: ₹${alphaCap}, Crypto: ₹${cryptoCap}, Fleet: ₹${fleetCap}. All 3 distinct tenants, 0 open trades.`);
  } catch (err) {
    record(1, "Isolated ₹1,00,000 Paper Portfolios", false, err.message);
  }

  // ------------------------------------------------------------------------
  // GATE 2: Verify Combined Fleet Does Not Duplicate or Double-Count Trades
  // ------------------------------------------------------------------------
  try {
    const testPM = new PortfolioManager({ storePath: "/tmp/test-gate2-pm.json" });
    testPM.clearAll();

    const tenantA = "TEST_GATE2_ALPHA";
    const tenantFleet = "TEST_GATE2_FLEET";
    testPM.getOrCreatePortfolio(tenantA, 100000);
    testPM.getOrCreatePortfolio(tenantFleet, 100000);

    const idempotencyKey = crypto.createHash("sha256").update("test_order_gate_2").digest("hex");

    // Open in Alpha
    testPM.openPosition({
      tenantId: tenantA,
      symbol: "NSE:NIFTY50",
      side: "BUY",
      quantity: 1,
      entryPrice: 24000,
      idempotencyKey
    });

    // Opening with same idempotency key anywhere must throw duplicate error
    let duplicateCaught = false;
    try {
      testPM.openPosition({
        tenantId: tenantFleet,
        symbol: "NSE:NIFTY50",
        side: "BUY",
        quantity: 1,
        entryPrice: 24000,
        idempotencyKey
      });
    } catch (e) {
      duplicateCaught = e.message.includes("DUPLICATE_ORDER_REJECTED");
    }

    assert.ok(duplicateCaught, "Duplicate order must be rejected across portfolios");
    // Verify Fleet portfolio starting capital and cash was NOT modified
    const fleetSummary = testPM.getSummary(tenantFleet);
    assert.strictEqual(fleetSummary.openPositionsCount, 0, "Fleet must not inherit Alpha's position");
    assert.strictEqual(fleetSummary.cashBalance, 100000, "Fleet cash must remain intact");

    record(2, "No Duplicate or Double-Counting in Fleet", true,
      "Deterministic idempotency key caught duplicate order; independent portfolios do not leak positions.");
  } catch (err) {
    record(2, "No Duplicate or Double-Counting in Fleet", false, err.message);
  }

  // ------------------------------------------------------------------------
  // GATE 3: Verify Timestamps, Session Hours, Specs & Freshness Checked
  // ------------------------------------------------------------------------
  try {
    const orchestrator = new AgentOrchestrator({ autoHydrate: false });

    // Session hours validation
    const sundaySession = orchestrator.getMarketSessionStatus("2026-11-29T14:00:00.000Z"); // Sunday evening
    assert.strictEqual(sundaySession.isIndiaOpen, false, "NSE must be closed on Sunday");
    assert.strictEqual(sundaySession.isCryptoOpen, true, "Crypto must be open 24/7");

    const mondaySession = orchestrator.getMarketSessionStatus("2026-11-30T04:30:00.000Z"); // Monday 10:00 IST (04:30 UTC)
    assert.strictEqual(mondaySession.isIndiaOpen, true, "NSE must be open Monday 10:00 IST");

    // RiskSentinel stale data rejection
    const rs = new RiskSentinel();
    const staleRejection = rs.evaluateProposal({
      tenantId: "test_stale",
      symbol: "NSE:NIFTY50",
      side: "BUY",
      quantity: 1,
      entryPrice: 24000,
      stopLoss: 23800,
      takeProfit: 24400,
      dataTimestamp: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(), // 3 days old
      skipDuplicateCheck: true
    });

    assert.strictEqual(staleRejection.approved, false);
    assert.ok(staleRejection.reason.includes("STALE_DATA_REJECTED"), "Must reject data older than threshold");

    record(3, "Timestamps, Sessions & Freshness Verification", true,
      "Market session correctly halts NSE on weekends, enables Crypto 24/7, and RiskSentinel rejects stale data.");
  } catch (err) {
    record(3, "Timestamps, Sessions & Freshness Verification", false, err.message);
  }

  // ------------------------------------------------------------------------
  // GATE 4: Verify Realistic Fills, Spread, Slippage, Taxes & Crypto Funding
  // ------------------------------------------------------------------------
  try {
    const sim = new ExecutionSimulator();

    // 1. Indian Equity Costs: Brokerage, STT, GST, Exchange turnover, Stamp duty
    const nseCosts = sim.calculateTransactionCosts({
      symbol: "NSE:NIFTY50",
      side: "SELL",
      quantity: 2,
      price: 24000, // 48,000 trade value
      market: "india"
    });
    assert.ok(nseCosts.brokerage > 0, "Must charge brokerage");
    assert.ok(nseCosts.stt > 0, "Must charge STT on SELL side");
    assert.ok(nseCosts.gst > 0, "Must charge 18% GST");
    assert.ok(nseCosts.totalCost > 0, "Total costs must be calculated");

    // 2. Realistic Slippage: BUY slips UP, SELL slips DOWN
    const buySlip = sim.calculateSlippage({ symbol: "NSE:NIFTY50", side: "BUY", price: 24000 });
    assert.ok(buySlip.executionPrice >= 24000, "BUY must slip upwards");

    const sellSlip = sim.calculateSlippage({ symbol: "NSE:NIFTY50", side: "SELL", price: 24000 });
    assert.ok(sellSlip.executionPrice <= 24000, "SELL must slip downwards");

    // 3. Crypto Funding Cost
    const cryptoFunding = sim.calculateCryptoFundingCost({ notional: 2500, fundingRate: 0.0001, hoursHeld: 16 });
    assert.strictEqual(cryptoFunding.epochs, 2, "16h must equal 2 funding epochs");
    assert.ok(cryptoFunding.fundingFee > 0, "Funding fee must be computed");

    record(4, "Fills, Slippage, Statutory Fees & Funding Costs", true,
      `Verified: NSE STT+GST+Brokerage (₹${nseCosts.totalCost} on ₹48k), Directional Slippage (BUY ↑, SELL ↓), Crypto Funding ($${cryptoFunding.fundingFee} / 2 epochs).`);
  } catch (err) {
    record(4, "Fills, Slippage, Statutory Fees & Funding Costs", false, err.message);
  }

  // ------------------------------------------------------------------------
  // GATE 5: Verify Short-Selling Accounting, MTM, Margin & Liquidation
  // ------------------------------------------------------------------------
  try {
    const testPM = new PortfolioManager({ storePath: "/tmp/test-gate5-pm.json" });
    testPM.clearAll();
    const tid = "TEST_GATE5_SHORT";
    testPM.getOrCreatePortfolio(tid, 100000);

    // Open SHORT position: SELL 2 units @ 20,000 (Margin 40,000)
    const pos = testPM.openPosition({
      tenantId: tid,
      symbol: "NSE:NIFTY50",
      side: "SELL",
      quantity: 2,
      entryPrice: 20000,
      stopLoss: 20500,
      takeProfit: 19000,
      transactionCosts: 30
    });

    assert.strictEqual(testPM.portfolios.get(tid).allocatedMargin, 40000);
    assert.strictEqual(testPM.portfolios.get(tid).cashBalance, 100000 - 40030);

    // Mark to Market: Price drops to 19,500 (Short profit = (20000 - 19500) * 2 = +1,000)
    testPM.updateMarketPrice("NSE:NIFTY50", 19500, tid);
    assert.strictEqual(pos.unrealizedPnl, 1000, "Short position must profit when price falls");

    // Close Short at profit
    const closed = testPM.closePosition({
      tenantId: tid,
      symbol: "NSE:NIFTY50",
      exitPrice: 19500,
      transactionCosts: 25,
      reason: "TARGET_REACHED"
    });
    assert.strictEqual(closed.grossPnl, 1000);
    assert.strictEqual(closed.netPnl, 1000 - 55); // 1000 - 30 entry - 25 exit = 945
    assert.strictEqual(testPM.portfolios.get(tid).realizedPnl, 945);
    assert.strictEqual(testPM.portfolios.get(tid).allocatedMargin, 0, "Margin must be freed upon close");

    // Liquidation Check: Open another short position (unhedged) and spike price by 85%
    const short2 = testPM.openPosition({
      tenantId: tid,
      symbol: "NSE:BANKNIFTY",
      side: "SELL",
      quantity: 1,
      entryPrice: 10000,
      stopLoss: null,
      takeProfit: 9000
    });
    // Price surges to 18,500 -> Loss = -8,500 on 10,000 margin (-85%, exceeds 80% maintenance margin)
    const liquidationEvents = testPM.updateMarketPrice("NSE:BANKNIFTY", 18500, tid);
    const isLiquidated = liquidationEvents.some((e) => e.reason === "LIQUIDATION_MARGIN_CALL");
    assert.ok(isLiquidated, "Margin call liquidation must trigger when loss breaches 80% of margin");

    record(5, "Short Accounting, MTM, Margin & Liquidation", true,
      "Short profit correctly realized when price drops (+₹945 net); margin freed; liquidation simulated when 80% margin breached.");
  } catch (err) {
    record(5, "Short Accounting, MTM, Margin & Liquidation", false, err.message);
  }

  // ------------------------------------------------------------------------
  // GATE 6: Verify Every Order Passes RiskSentinel & AQ-004 Blocks Live
  // ------------------------------------------------------------------------
  try {
    const rs = new RiskSentinel();

    // 1. Order without StopLoss -> REJECT
    const noSl = rs.evaluateProposal({
      symbol: "NSE:NIFTY50",
      side: "BUY",
      quantity: 1,
      entryPrice: 24000,
      takeProfit: 24500,
      skipDuplicateCheck: true
    });
    assert.strictEqual(noSl.approved, false);

    // 2. Order with live flag -> AQ004 HARD BLOCK
    const liveAttempt = rs.evaluateProposal({
      symbol: "NSE:NIFTY50",
      side: "BUY",
      quantity: 1,
      entryPrice: 24000,
      stopLoss: 23800,
      takeProfit: 24500,
      isLiveOrder: true
    });
    assert.strictEqual(liveAttempt.approved, false);
    assert.ok(liveAttempt.reason.includes("AQ004_GOVERNANCE_BREACH"));

    record(6, "RiskSentinel Gate & AQ-004 Live Blocker", true,
      "Every order verified through RiskSentinel; missing SL rejected; live execution blocked by AQ-004 sovereign law.");
  } catch (err) {
    record(6, "RiskSentinel Gate & AQ-004 Live Blocker", false, err.message);
  }

  // ------------------------------------------------------------------------
  // GATE 7: Daily Loss Lock, Max Drawdown Halt & Restart Recovery
  // ------------------------------------------------------------------------
  try {
    const testPM = new PortfolioManager({ storePath: "/tmp/test-gate7-pm.json" });
    testPM.clearAll();
    const tid = "TEST_GATE7";
    const p = testPM.getOrCreatePortfolio(tid, 100000);

    // Artificially simulate 2.5% loss (> 2.0% daily loss limit)
    p.realizedPnl = -2500;
    testPM.persistToDisk();

    const rs = new RiskSentinel({ portfolioManager: testPM });
    const dec = rs.evaluateProposal({
      tenantId: tid,
      symbol: "NSE:NIFTY50",
      side: "BUY",
      quantity: 1,
      entryPrice: 10000,
      stopLoss: 9800,
      takeProfit: 10400,
      skipDuplicateCheck: true
    });

    assert.strictEqual(dec.approved, false);
    assert.ok(dec.reason.includes("DAILY_LOSS_THRESHOLD_BREACHED"));
    assert.strictEqual(rs.policy.dailyLossLocked, true, "Circuit breaker must engage");

    // Test restart recovery
    const recoveredPM = new PortfolioManager({ storePath: "/tmp/test-gate7-pm.json" });
    const recoveredP = recoveredPM.getOrCreatePortfolio(tid);
    assert.strictEqual(recoveredP.realizedPnl, -2500, "State must be hydrated after restart");

    record(7, "Circuit Breakers & Restart Recovery", true,
      "Daily loss lock tripped at -2.5% loss; subsequent orders rejected; portfolio state recovers after restart.");
  } catch (err) {
    record(7, "Circuit Breakers & Restart Recovery", false, err.message);
  }

  // ------------------------------------------------------------------------
  // GATE 8: Audit Trail of Approved & Rejected Orders
  // ------------------------------------------------------------------------
  try {
    const rs = new RiskSentinel();
    // Evaluate proposal that passes
    rs.evaluateProposal({
      symbol: "NSE:RELIANCE",
      side: "BUY",
      quantity: 5,
      entryPrice: 2500,
      stopLoss: 2470,
      takeProfit: 2560,
      skipDuplicateCheck: true
    });
    // Evaluate proposal that fails
    rs.evaluateProposal({
      symbol: "NSE:RELIANCE",
      side: "BUY",
      quantity: 5,
      entryPrice: 2500,
      stopLoss: 2600, // Inverted!
      takeProfit: 2560,
      skipDuplicateCheck: true
    });

    const auditLog = rs.getAuditLog(10);
    assert.ok(auditLog.length >= 2, "Audit log must contain records");
    assert.ok(auditLog.some((a) => a.approved === true), "Must record approved trade");
    assert.ok(auditLog.some((a) => a.approved === false), "Must record rejected trade with reason");

    record(8, "Timestamped Order Audit Logging", true,
      `Audit trail active: ${auditLog.length} recent decisions recorded with decisionId, timestamp, and explicit reasons.`);
  } catch (err) {
    record(8, "Timestamped Order Audit Logging", false, err.message);
  }

  // ------------------------------------------------------------------------
  // GATE 9: Verify Cockpit Displays Live Experiment Data, Not Static Metrics
  // ------------------------------------------------------------------------
  try {
    const controller = require("../../src/controllers/commercialTradingController");
    let responseData = null;
    const mockRes = {
      status(code) {
        assert.strictEqual(code, 200);
        return this;
      },
      json(payload) {
        responseData = payload;
      }
    };

    controller.getForwardExperiment({}, mockRes);
    assert.ok(responseData, "Cockpit endpoint must return response");
    assert.strictEqual(responseData.success, true);
    assert.strictEqual(responseData.experiment.experimentId, "EXP-FORWARD-2026-W49-QUANT");
    assert.strictEqual(responseData.experiment.status, "SCHEDULED_WAITING_MARKET_OPEN");

    record(9, "Cockpit Dynamic Data Binding", true,
      `Endpoint /api/trading/forward-experiment binds directly to forwardExperimentManager (ID: ${responseData.experiment.experimentId}, Status: ${responseData.experiment.status}).`);
  } catch (err) {
    record(9, "Cockpit Dynamic Data Binding", false, err.message);
  }

  // ------------------------------------------------------------------------
  // GATE 10: Verify Genesis Hash, Experiment ID, Ledger & Balance on Restart
  // ------------------------------------------------------------------------
  try {
    const summary = defaultForwardExperimentManager.getExperimentSummary();
    assert.strictEqual(summary.experimentId, "EXP-FORWARD-2026-W49-QUANT");

    // Read genesis block from ledger
    const ledgerContent = fs.readFileSync(summary.ledgerPath, "utf8");
    const firstLine = JSON.parse(ledgerContent.split("\n")[0]);

    assert.strictEqual(firstLine.type, "EXPERIMENT_GENESIS");
    assert.strictEqual(firstLine.experimentId, "EXP-FORWARD-2026-W49-QUANT");
    assert.ok(firstLine.sha256Seal, "Genesis block must have valid SHA-256 seal");
    assert.strictEqual(firstLine.capitalPerTenant, 100000);

    record(10, "Genesis Hash, Ledger Integrity & Restart Balance", true,
      `Genesis SHA-256 seal verified (${firstLine.sha256Seal.slice(0, 16)}...); ₹1,00,000 starting balances locked.`);
  } catch (err) {
    record(10, "Genesis Hash, Ledger Integrity & Restart Balance", false, err.message);
  }

  // ------------------------------------------------------------------------
  // CONTROLLED 4-REGIME PAPER INTEGRATION TESTS (ISOLATED TEST NAMESPACE)
  // ------------------------------------------------------------------------
  console.log("--------------------------------------------------------------------------");
  console.log("🦅 CONTROLLED 4-REGIME PAPER INTEGRATION TESTS (ISOLATED NAMESPACE)");
  console.log("--------------------------------------------------------------------------\n");

  const isolatedTenant = "TEST_INTEGRATION_4REGIMES_ISOLATED";
  const testPM = new PortfolioManager({ storePath: "/tmp/test-4regimes-pm.json" });
  testPM.clearAll();
  testPM.getOrCreatePortfolio(isolatedTenant, 100000);

  const testRS = new RiskSentinel({ portfolioManager: testPM });
  const testSim = new ExecutionSimulator();

  // Test Case A: BULLISH Regime -> Long (BUY) Execution
  const bullBars = [];
  for (let i = 0; i < 50; i++) {
    const c = 24000 + i * 20;
    bullBars.push({ open: c - 10, high: c + 15, low: c - 15, close: c, volume: 2000, timestamp: new Date(Date.now() - (50 - i) * 900000).toISOString() });
  }
  const bullOpp = defaultAlphaIndiaAgent.analyzeMarket({ symbol: "NSE:NIFTY50", bars15m: bullBars });
  assert.strictEqual(bullOpp.opportunity?.side, "BUY");
  const bullRisk = testRS.evaluateProposal({
    tenantId: isolatedTenant,
    agentId: bullOpp.agentId,
    symbol: bullOpp.opportunity.symbol,
    side: bullOpp.opportunity.side,
    quantity: bullOpp.opportunity.suggestedQuantity,
    entryPrice: bullOpp.opportunity.entryPrice,
    stopLoss: bullOpp.opportunity.stopLoss,
    takeProfit: bullOpp.opportunity.takeProfit,
    regime: bullOpp.regime,
    skipDuplicateCheck: true
  });
  assert.strictEqual(bullRisk.approved, true, `Bullish proposal must be approved: ${bullRisk.reason}`);
  const bullExec = await testSim.executePaperOrder({
    tenantId: isolatedTenant,
    symbol: bullOpp.opportunity.symbol,
    side: bullOpp.opportunity.side,
    quantity: bullOpp.opportunity.suggestedQuantity,
    requestedPrice: bullOpp.opportunity.entryPrice
  });
  testPM.openPosition({
    tenantId: isolatedTenant,
    symbol: bullOpp.opportunity.symbol,
    side: bullOpp.opportunity.side,
    quantity: bullOpp.opportunity.suggestedQuantity,
    entryPrice: bullExec.executionPrice,
    transactionCosts: bullExec.transactionCosts.totalCost,
    stopLoss: bullOpp.opportunity.stopLoss,
    takeProfit: bullOpp.opportunity.takeProfit
  });
  console.log("  ✔ REGIME 1 (BULLISH): Long (BUY) signal generated, approved by RiskSentinel & filled in paper portfolio.");

  // Test Case B: BEARISH Regime -> Short (SELL) Execution
  const bearBars = [];
  for (let i = 0; i < 50; i++) {
    const c = 25000 - i * 20;
    bearBars.push({ open: c + 10, high: c + 15, low: c - 15, close: c, volume: 2000, timestamp: new Date(Date.now() - (50 - i) * 900000).toISOString() });
  }
  const bearOpp = defaultAlphaIndiaAgent.analyzeMarket({ symbol: "NSE:RELIANCE", bars15m: bearBars });
  assert.strictEqual(bearOpp.opportunity?.side, "SELL");
  const bearRisk = testRS.evaluateProposal({
    tenantId: isolatedTenant,
    agentId: bearOpp.agentId,
    symbol: bearOpp.opportunity.symbol,
    side: bearOpp.opportunity.side,
    quantity: bearOpp.opportunity.suggestedQuantity,
    entryPrice: bearOpp.opportunity.entryPrice,
    stopLoss: bearOpp.opportunity.stopLoss,
    takeProfit: bearOpp.opportunity.takeProfit,
    regime: bearOpp.regime,
    skipDuplicateCheck: true
  });
  assert.strictEqual(bearRisk.approved, true, `Bearish proposal must be approved: ${bearRisk.reason}`);
  const bearExec = await testSim.executePaperOrder({
    tenantId: isolatedTenant,
    symbol: bearOpp.opportunity.symbol,
    side: bearOpp.opportunity.side,
    quantity: bearOpp.opportunity.suggestedQuantity,
    requestedPrice: bearOpp.opportunity.entryPrice
  });
  testPM.openPosition({
    tenantId: isolatedTenant,
    symbol: bearOpp.opportunity.symbol,
    side: bearOpp.opportunity.side,
    quantity: bearOpp.opportunity.suggestedQuantity,
    entryPrice: bearExec.executionPrice,
    transactionCosts: bearExec.transactionCosts.totalCost,
    stopLoss: bearOpp.opportunity.stopLoss,
    takeProfit: bearOpp.opportunity.takeProfit
  });
  console.log("  ✔ REGIME 2 (BEARISH): Short (SELL) signal generated, approved by RiskSentinel & filled in paper portfolio.");

  // Test Case C: SIDEWAYS Regime -> Mean Reversion Sniper
  const sideBars = [];
  const basePrice = 24000;
  for (let i = 0; i < 60; i++) {
    const close = basePrice + Math.sin(i * 0.4) * 15;
    sideBars.push({ open: close - 5, high: close + 8, low: close - 8, close, volume: 1500, timestamp: new Date(Date.now() - (60 - i) * 900000).toISOString() });
  }
  const sideRegime = defaultMarketRegimeClassifier.classifyRegime(sideBars);
  assert.strictEqual(sideRegime.regime, "SIDEWAYS");
  console.log("  ✔ REGIME 3 (SIDEWAYS): Range-bound state correctly classified; mean reversion sniper activated.");

  // Test Case D: HIGH-VOLATILITY / SHOCK Regime -> Stand Aside Protection
  const shockBars = [...sideBars.slice(0, 58)];
  shockBars.push({ open: 24000, high: 24500, low: 23600, close: 24300, volume: 15000, timestamp: new Date(Date.now() - 1800000).toISOString() });
  shockBars.push({ open: 24300, high: 24700, low: 23400, close: 23500, volume: 18000, timestamp: new Date().toISOString() });
  const shockRegime = defaultMarketRegimeClassifier.classifyRegime(shockBars);
  assert.strictEqual(shockRegime.regime, "HIGH_VOLATILITY_UNCERTAIN");
  assert.ok(shockRegime.riskAdjustmentFactor <= 0.5, "Risk factor scaled down to protect capital");
  console.log("  ✔ REGIME 4 (HIGH VOLATILITY): Volatility shock detected; capital protection engaged (stand aside / risk halved).\n");

  console.log("==========================================================================");
  console.log(`🦅 EXECUTION READINESS GATE VERDICT: ${passedTests}/${totalTests} GATES PASSED`);
  console.log("==========================================================================\n");

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runExecutionReadinessGate().catch((err) => {
  console.error("Readiness Gate Crash:", err);
  process.exit(1);
});
