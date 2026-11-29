/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.3)
 * Comprehensive 18-Point Verification Suite for Mission GQ-FINAL-TRADE-ASSIST-001
 * 
 * Tests:
 * 1. Broker integration available (paper mode).
 * 2. Broker integration unavailable (Mode B Trade Assist).
 * 3. Bullish long signal.
 * 4. Bearish short signal.
 * 5. Sideways mean-reversion signal.
 * 6. High-volatility NO TRADE.
 * 7. Missing market data.
 * 8. Stale market data.
 * 9. Invalid stop-loss.
 * 10. Invalid target geometry.
 * 11. Expired signal.
 * 12. Signal cancellation.
 * 13. Duplicate signal rejection.
 * 14. Manual execution marked unconfirmed.
 * 15. Paper execution and outcome reconciliation.
 * 16. AQ-004 live-order rejection.
 * 17. Restart and persistence recovery.
 * 18. Cockpit dynamic signal rendering.
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const { TradeAssistService } = require("../../src/trading/signals/tradeAssistService");
const { RiskSentinel } = require("../../src/trading/agents/riskSentinel");
const { PortfolioManager } = require("../../src/trading/shared/portfolioManager");
const { defaultAlphaIndiaAgent } = require("../../src/trading/agents/alphaIndiaAgent");
const { defaultCryptoAgent } = require("../../src/trading/agents/cryptoAgent");
const { defaultMarketRegimeClassifier } = require("../../src/trading/shared/marketRegimeClassifier");

async function runTradeAssistVerification() {
  console.log("==========================================================================");
  console.log("🦅 STARTING MISSION GQ-FINAL-TRADE-ASSIST-001: 18-POINT VERIFICATION SUITE");
  console.log("==========================================================================\n");

  const testStore = "/tmp/test-trade-assist-signals.json";
  try { if (fs.existsSync(testStore)) fs.unlinkSync(testStore); } catch (e) {}

  const testPM = new PortfolioManager({ storePath: "/tmp/test-trade-assist-pm.json" });
  testPM.clearAll();
  const testTenant = "TEST_GQ_TRADE_ASSIST_ISOLATED";
  testPM.getOrCreatePortfolio(testTenant, 100000);

  const testRS = new RiskSentinel({ portfolioManager: testPM });
  const service = new TradeAssistService({
    signalsStorePath: testStore,
    riskSentinel: testRS,
    portfolioManager: testPM,
    autoHydrate: false
  });

  let passed = 0;
  let total = 0;

  function verify(testNum, testName, fn) {
    total++;
    try {
      fn();
      console.log(`  [TEST ${testNum.toString().padStart(2, "0")}] ✔ PASS: ${testName}`);
      passed++;
    } catch (err) {
      console.error(`  [TEST ${testNum.toString().padStart(2, "0")}] ❌ FAIL: ${testName}`);
      console.error(`          Reason: ${err.message}`);
    }
  }

  // 1. Broker integration available (in paper mode)
  verify(1, "Broker integration available in Paper mode", () => {
    assert.strictEqual(service.brokerIntegration.supportedModes.includes("MODE_A_PAPER_EXECUTION"), true);
  });

  // 2. Broker integration unavailable (Mode B Trade Assist)
  verify(2, "Broker integration unavailable triggers Mode B Trade Assist", () => {
    assert.strictEqual(service.brokerIntegration.status, "UNAVAILABLE");
    assert.ok(service.brokerIntegration.reason.includes("AQ004"));
  });

  // 3. Bullish long signal
  let sampleLongSignal = null;
  verify(3, "Generates Bullish Long Signal with Full Universal Contract", () => {
    const raw = service.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:RELIANCE",
      exchange: "NSE",
      assetClass: "EQUITY",
      regime: "BULLISH",
      direction: "LONG",
      action: "BUY",
      currentPrice: 2500,
      stopLoss: 2470,
      target1: 2560,
      target2: 2600,
      suggestedQuantity: 6,
      entryTrigger: "15M close above EMA 9 with constructive RSI momentum",
      confirmationCondition: "Wait for 15M bar close confirmation"
    });

    const published = service.processAndPublishSignal(raw, testTenant);
    assert.strictEqual(published.approved, true);
    assert.strictEqual(published.signal.direction, "LONG");
    assert.strictEqual(published.signal.operatingMode, "MODE_B_TRADE_ASSIST");
    assert.strictEqual(published.signal.manualConfirmationStatus, "UNCONFIRMED");
    assert.ok(published.formattedAlert.includes("GARUDA TRADE ALERT"));
    assert.ok(published.formattedAlert.includes("ACTION:         MANUAL ORDER REQUIRED"));
    sampleLongSignal = published.signal;
  });

  // 4. Bearish short signal
  let sampleShortSignal = null;
  verify(4, "Generates Bearish Short Signal with Full Universal Contract", () => {
    const raw = service.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:TCS",
      exchange: "NSE",
      assetClass: "EQUITY",
      regime: "BEARISH",
      direction: "SHORT",
      action: "SELL",
      currentPrice: 4000,
      stopLoss: 4050, // Above entry for Short!
      target1: 3900,  // Below entry for Short!
      target2: 3850,
      suggestedQuantity: 4,
      entryTrigger: "15M breakdown below EMA 21",
      confirmationCondition: "Wait for 15M candle close"
    });

    const published = service.processAndPublishSignal(raw, testTenant);
    assert.strictEqual(published.approved, true);
    assert.strictEqual(published.signal.direction, "SHORT");
    assert.ok(published.signal.stopLoss > published.signal.entryPrice);
    assert.ok(published.signal.target1 < published.signal.entryPrice);
    sampleShortSignal = published.signal;
  });

  // 5. Sideways mean-reversion signal
  verify(5, "Generates Sideways Mean-Reversion Signal", () => {
    const raw = service.createSignalContract({
      agentId: "crypto_agent",
      symbol: "BINANCE:BTCUSDT",
      exchange: "BINANCE",
      assetClass: "CRYPTO_DERIVATIVE",
      regime: "SIDEWAYS",
      direction: "LONG",
      action: "BUY",
      currentPrice: 90000,
      stopLoss: 89000,
      target1: 91500,
      suggestedQuantity: 0.02,
      entryTrigger: "Oversold bounce off lower Bollinger band"
    });

    const published = service.processAndPublishSignal(raw, testTenant);
    assert.strictEqual(published.approved, true);
    assert.strictEqual(published.signal.regime, "SIDEWAYS");
  });

  // 6. High-volatility NO TRADE
  verify(6, "High-Volatility Shock Triggers NO TRADE Stand-Aside", () => {
    const noTrade = service.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:NIFTY50",
      regime: "HIGH_VOLATILITY_UNCERTAIN",
      direction: "NO_TRADE",
      action: "HOLD",
      currentPrice: 24000,
      stopLoss: 23800,
      target1: 24400
    });

    const res = service.processAndPublishSignal(noTrade, testTenant);
    assert.strictEqual(res.approved, false);
    assert.strictEqual(res.signal.lifecycleState, "STAND_ASIDE");
    assert.ok(res.signal.rationale.includes("Capital protection active"));
  });

  // 7. Missing market data
  verify(7, "Rejects Proposal with Missing or Abnormal Price", () => {
    const badPrice = service.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:NIFTY50",
      currentPrice: -100, // Invalid!
      stopLoss: 90,
      target1: 120
    });

    const res = service.processAndPublishSignal(badPrice, testTenant);
    assert.strictEqual(res.approved, false);
    assert.ok(res.reason.includes("ABNORMAL_PRICE_REJECTED"));
  });

  // 8. Stale market data
  verify(8, "Rejects Signal with Stale Market Data Timestamp", () => {
    const staleTime = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    const staleSignal = service.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:RELIANCE",
      currentPrice: 2500,
      stopLoss: 2470,
      target1: 2560,
      dataTimestamp: staleTime
    });

    const res = service.processAndPublishSignal(staleSignal, testTenant);
    assert.strictEqual(res.approved, false);
    assert.ok(res.reason.includes("STALE_DATA_REJECTED"));
  });

  // 9. Invalid stop-loss
  verify(9, "Rejects Inverted Stop-Loss (Long with SL above entry)", () => {
    const invSl = service.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:RELIANCE",
      direction: "LONG",
      action: "BUY",
      currentPrice: 2500,
      stopLoss: 2600, // Inverted!
      target1: 2700
    });

    const res = service.processAndPublishSignal(invSl, testTenant);
    assert.strictEqual(res.approved, false);
    assert.ok(res.reason.includes("INVALID_LONG_STOP_LOSS"));
  });

  // 10. Invalid target geometry
  verify(10, "Rejects Inverted Target Geometry (Short with TP above entry)", () => {
    const invTp = service.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:RELIANCE",
      direction: "SHORT",
      action: "SELL",
      currentPrice: 2500,
      stopLoss: 2550,
      target1: 2600 // Inverted for Short!
    });

    const res = service.processAndPublishSignal(invTp, testTenant);
    assert.strictEqual(res.approved, false);
    assert.ok(res.reason.includes("INVALID_SHORT_TAKE_PROFIT"));
  });

  // 11. Expired signal
  verify(11, "Transitions Past-Expiry Signal to EXPIRED State", () => {
    const expSignal = service.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:TCS",
      direction: "LONG",
      action: "BUY",
      currentPrice: 4000,
      stopLoss: 3950,
      target1: 4100,
      validityMinutes: -5 // Already in past!
    });
    service.signals.set(expSignal.signalId, expSignal);

    const outcomes = service.evaluateSignalOutcomes();
    const updated = service.getSignalById(expSignal.signalId);
    assert.strictEqual(updated.lifecycleState, "EXPIRED");
  });

  // 12. Signal cancellation
  verify(12, "Cancels Active Signal with Reason and Timestamp", () => {
    const toCancel = service.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:HDFCBANK",
      direction: "LONG",
      action: "BUY",
      currentPrice: 1700,
      stopLoss: 1680,
      target1: 1740
    });
    service.processAndPublishSignal(toCancel, testTenant);

    const cancelled = service.cancelSignal(toCancel.signalId, "Technical breakdown on higher timeframe");
    assert.strictEqual(cancelled.lifecycleState, "CANCELLED");
    assert.strictEqual(cancelled.cancellationReason, "Technical breakdown on higher timeframe");
    assert.ok(cancelled.cancelledAt);
  });

  // 13. Duplicate signal rejection
  verify(13, "Suppresses Duplicate Signal Within Window", () => {
    const dup = service.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:RELIANCE",
      direction: "LONG",
      action: "BUY",
      currentPrice: 2500,
      stopLoss: 2470,
      target1: 2560
    });
    // First publication
    const res1 = service.processAndPublishSignal(dup, testTenant);
    // Immediate identical re-publication
    const res2 = service.processAndPublishSignal(dup, testTenant);

    assert.strictEqual(res2.approved, false);
    assert.ok(res2.reason.includes("DUPLICATE_SIGNAL_REJECTED"));
  });

  // 14. Manual execution marked unconfirmed
  verify(14, "Signals Default to UNCONFIRMED Until Explicit User Entry", () => {
    assert.strictEqual(sampleLongSignal.manualConfirmationStatus, "UNCONFIRMED");
    assert.strictEqual(sampleLongSignal.executionStatus, "NOT_EXECUTED");

    // Confirm manually
    const confirmed = service.confirmManualExecution({
      signalId: sampleLongSignal.signalId,
      filledPrice: 2502.5,
      filledQuantity: 6,
      userNotes: "Filled on Zerodha mobile app"
    });

    assert.strictEqual(confirmed.manualConfirmationStatus, "CONFIRMED_BY_USER");
    assert.strictEqual(confirmed.executionStatus, "MANUALLY_CONFIRMED");
    assert.strictEqual(confirmed.manualExecutionRecord.filledPrice, 2502.5);
  });

  // 15. Paper execution and outcome reconciliation
  verify(15, "Reconciles Signal Outcomes (Target Hit Realized PnL)", () => {
    const targetSignal = service.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:NIFTYBEES",
      direction: "LONG",
      action: "BUY",
      currentPrice: 260,
      stopLoss: 255,
      target1: 270,
      suggestedQuantity: 50
    });
    service.processAndPublishSignal(targetSignal, testTenant);

    // Simulate price moving to Target 1 (272 >= 270)
    service.evaluateSignalOutcomes({ "NSE:NIFTYBEES": 272 });

    const updated = service.getSignalById(targetSignal.signalId);
    assert.strictEqual(updated.lifecycleState, "OUTCOME_RECORDED");
    assert.strictEqual(updated.outcome.outcomeType, "TARGET_1_HIT");
    assert.ok(updated.outcome.netPnl > 0, "Net PnL must be positive on Target Hit");
    assert.strictEqual(updated.outcome.isWin, true);
  });

  // 16. AQ-004 live-order rejection
  verify(16, "Preserves AQ-004: Rejects Any Live Broker Order", () => {
    const liveAttempt = testRS.evaluateProposal({
      tenantId: testTenant,
      symbol: "NSE:RELIANCE",
      side: "BUY",
      quantity: 5,
      entryPrice: 2500,
      stopLoss: 2470,
      takeProfit: 2560,
      isLiveOrder: true
    });

    assert.strictEqual(liveAttempt.approved, false);
    assert.ok(liveAttempt.reason.includes("AQ004_GOVERNANCE_BREACH"));
  });

  // 17. Restart and persistence recovery
  verify(17, "Hydrates Signals and State Cleanly After Restart", () => {
    service.persistToDisk();

    // Create fresh instance pointing to same file
    const recovered = new TradeAssistService({
      signalsStorePath: testStore,
      riskSentinel: testRS,
      portfolioManager: testPM,
      autoHydrate: true
    });

    assert.ok(recovered.signals.size > 0, "Recovered instance must have hydrated signals");
    const found = recovered.getSignalById(sampleShortSignal.signalId);
    assert.ok(found, "Short signal must be present after hydration");
    assert.strictEqual(found.instrument, "NSE:TCS");
  });

  // 18. Cockpit dynamic signal rendering
  verify(18, "Cockpit API Exposes Active Signals and Analytics", () => {
    const active = service.getActiveSignals();
    const analytics = service.getSignalAnalytics();

    assert.ok(Array.isArray(active));
    assert.ok(analytics.totalSignalsGenerated > 0);
    assert.strictEqual(analytics.brokerIntegration.status, "UNAVAILABLE");
    assert.ok(analytics.regimeDistribution.BULLISH !== undefined);
    assert.ok(analytics.regimeDistribution.BEARISH !== undefined);
  });

  console.log("\n==========================================================================");
  console.log(`🦅 MISSION GQ-FINAL-TRADE-ASSIST-001: ${passed}/${total} TESTS PASSED`);
  console.log("==========================================================================\n");

  if (passed !== total) {
    process.exit(1);
  }
}

runTradeAssistVerification().catch((err) => {
  console.error("Test Crash:", err);
  process.exit(1);
});
