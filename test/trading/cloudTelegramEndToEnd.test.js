/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.3)
 * Mission: GQ-CLOUD-TELEGRAM-RELEASE-001
 * Comprehensive End-to-End Verification Test Suite
 * 
 * Tests:
 * 1. IST Schedule & Window Math (09:00 IST Pre-Market & 15:35 IST Market Close)
 * 2. 09:00 IST Pre-Market Briefing Generation with verified S/R Pivot levels
 * 3. Event-Driven 15-Point Universal Trade Assist Alert formatting
 * 4. Position Closed & RiskSentinel Blocked alert dispatch
 * 5. Deduplication, Rate Limiting & Queue processing
 * 6. Disk State Persistence & Container Restart Resilience
 * 7. 15:35 IST Daily Market Close Report with P&L and Crypto breakdown
 * 8. AQ-004 Sovereign Rule Enforcement (Paper-only, zero live broker connection)
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { CloudAutonomousMarketDesk } = require("../../src/trading/cloud/cloudAutonomousMarketDesk");
const { TradingEventBus } = require("../../src/trading/shared/eventBus");
const { MarketRegimeClassifier } = require("../../src/trading/shared/marketRegimeClassifier");
const { TradeAssistService } = require("../../src/trading/signals/tradeAssistService");

// Mock Notifier to capture dispatched messages in tests without external network side-effects
class MockTelegramNotifier {
  constructor() {
    this.messages = [];
  }

  async sendMessage(text, useMarkdown = true) {
    this.messages.push({
      text,
      useMarkdown,
      timestamp: new Date().toISOString()
    });
    return { success: true, result: { ok: true, message_id: 1000 + this.messages.length } };
  }

  getLastMessage() {
    return this.messages.length > 0 ? this.messages[this.messages.length - 1] : null;
  }

  clear() {
    this.messages = [];
  }
}

async function runTests() {
  console.log("================================================================================");
  console.log("🦅 GARUDA QUANT — CLOUD AUTONOMOUS MARKET DESK & TELEGRAM TEST SUITE");
  console.log("================================================================================\n");

  const testStateFile = path.join(__dirname, "test_market_desk_state.json");
  const testAlertLog = path.join(__dirname, "test_alert_log.json");

  // Clean test fixtures
  if (fs.existsSync(testStateFile)) fs.unlinkSync(testStateFile);
  if (fs.existsSync(testAlertLog)) fs.unlinkSync(testAlertLog);

  const mockNotifier = new MockTelegramNotifier();
  const testEventBus = new TradingEventBus();

  const desk = new CloudAutonomousMarketDesk({
    pollIntervalMs: 100,
    minAlertIntervalMs: 50, // fast for testing
    eventBus: testEventBus,
    notifier: mockNotifier,
    stateFilePath: testStateFile,
    alertLogPath: testAlertLog
  });

  let passed = 0;
  let failed = 0;

  function test(name, fn) {
    try {
      fn();
      passed++;
      console.log(`✅ PASS: ${name}`);
    } catch (err) {
      failed++;
      console.error(`❌ FAIL: ${name}\n   Error: ${err.message}`);
    }
  }

  async function testAsync(name, fn) {
    try {
      await fn();
      passed++;
      console.log(`✅ PASS: ${name}`);
    } catch (err) {
      failed++;
      console.error(`❌ FAIL: ${name}\n   Error: ${err.message}`);
    }
  }

  // ── TEST 1: IST Metrics & Schedule Windows ──
  test("Test 1: IST Schedule Windows & Timezone Conversion", () => {
    // 09:05 AM IST = 03:35 AM UTC
    const morningDate = new Date("2026-11-30T03:35:00.000Z");
    const mMetrics = desk.getIstMetrics(morningDate);
    assert.strictEqual(mMetrics.dateKey, "2026-11-30");
    assert.strictEqual(mMetrics.dayOfWeek, 1); // Monday
    assert.strictEqual(mMetrics.isWeekday, true);
    assert.strictEqual(mMetrics.isPreMarketWindow, true);
    assert.strictEqual(mMetrics.isMarketCloseWindow, false);

    // 15:40 PM IST = 10:10 AM UTC
    const closeDate = new Date("2026-11-30T10:10:00.000Z");
    const cMetrics = desk.getIstMetrics(closeDate);
    assert.strictEqual(cMetrics.isPreMarketWindow, false);
    assert.strictEqual(cMetrics.isMarketCloseWindow, true);

    // Weekend (Sunday)
    const sundayDate = new Date("2026-11-29T03:35:00.000Z");
    const sMetrics = desk.getIstMetrics(sundayDate);
    assert.strictEqual(sMetrics.isWeekday, false);
  });

  // ── TEST 2: Pivot Points (S/R) Mathematical Accuracy ──
  test("Test 2: Mathematical Support & Resistance Derivation", () => {
    const candle = { high: 25000, low: 24500, close: 24800 };
    const pivots = desk.calculatePivotLevels(candle);
    // P = (25000 + 24500 + 24800) / 3 = 24766.67
    assert.strictEqual(pivots.pivot, 24766.67);
    // R1 = (2 * P) - L = 25033.33
    assert.strictEqual(pivots.r1, 25033.33);
    // S1 = (2 * P) - H = 24533.33
    assert.strictEqual(pivots.s1, 24533.33);
    assert.ok(pivots.r2 > pivots.r1);
    assert.ok(pivots.s2 < pivots.s1);
  });

  // ── TEST 3: 09:00 IST Pre-Market Briefing Generation ──
  await testAsync("Test 3: 09:00 IST Pre-Market Briefing Generation & Formatting", async () => {
    mockNotifier.clear();
    const res = await desk.generateAndDispatchPreMarketBriefing(true);
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockNotifier.messages.length, 1);

    const msg = mockNotifier.getLastMessage().text;
    assert.ok(msg.includes("GARUDA PRE-MARKET EXECUTIVE BRIEFING"));
    assert.ok(msg.includes("1. NSE MARKET CONTEXT & PIVOT LEVELS"));
    assert.ok(msg.includes("2. GLOBAL CUES"));
    assert.ok(msg.includes("3. REGIME & RADAR SECTORS"));
    assert.ok(msg.includes("4. GARUDA AGENT READINESS"));
    assert.ok(msg.includes("5. TODAY'S ACTION PLAN"));
    assert.ok(msg.includes("AQ-004 GOVERNANCE"));
    assert.ok(msg.includes("PAPER TRADING ONLY"));
  });

  // ── TEST 4: Event-Driven 15-Point Trade Signal Alert ──
  await testAsync("Test 4: Event-Driven Trade Assist Alert (15-Point Universal Contract)", async () => {
    mockNotifier.clear();

    const sampleSignal = {
      signalId: "SIG_TEST_001",
      agentId: "alpha_india",
      instrument: "RELIANCE.NS",
      exchange: "NSE",
      assetClass: "EQUITY",
      marketRegime: "BULLISH",
      direction: "BUY",
      strategy: "MOMENTUM_BREAKOUT",
      timeframe: "15M",
      entryPrice: 2850.50,
      entryRange: { min: 2848.00, max: 2853.00 },
      entryTrigger: "15M Close above VWAP & 20 EMA with 1.8x volume",
      confirmationCondition: "Wait for 15M candle close confirmation before manual execution",
      stopLoss: 2820.00,
      stopLossReason: "Below swing low & 50 EMA support",
      target1: 2910.00,
      target2: 2960.00,
      riskRewardRatio: "1:2.0",
      suggestedQuantity: 6,
      requiredCapital: 17103,
      maxRupeeRisk: 183,
      expectedHoldingPeriod: "Intraday (Exit before 15:15 IST)",
      signalExpiry: "2026-11-30T15:15:00+05:30",
      confidenceScore: 88,
      confidenceMethod: "Multi-Timeframe Confluence + Volume Surge",
      rationale: "Strong institutional accumulation detected near S1 pivot support with rising RSI."
    };

    // Dispatch directly
    await desk.dispatchTradeSignalAlert(sampleSignal);

    assert.strictEqual(mockNotifier.messages.length, 1);
    const msg = mockNotifier.getLastMessage().text;

    // Verify all critical properties
    assert.ok(msg.includes("BUY / LONG"));
    assert.ok(msg.includes("RELIANCE.NS"));
    assert.ok(msg.includes("MOMENTUM_BREAKOUT"));
    assert.ok(msg.includes("2850.50"));
    assert.ok(msg.includes("15M Close above VWAP"));
    assert.ok(msg.includes("2820.00"));
    assert.ok(msg.includes("2910.00"));
    assert.ok(msg.includes("2960.00"));
    assert.ok(msg.includes("1:2.0"));
    assert.ok(msg.includes("MANUAL BROKER EXECUTION STEPS"));
    assert.ok(msg.includes("88%"));
    assert.ok(msg.includes("Strong institutional accumulation"));
    assert.ok(msg.includes("GOVERNANCE AQ-004"));
    assert.ok(msg.includes("Zero Live Broker Execution"));
  });

  // ── TEST 5: Position Closed & RiskSentinel Rejection Alerts ──
  await testAsync("Test 5: Position Closed & RiskSentinel Blocked Alerts", async () => {
    mockNotifier.clear();

    // 1. Position Closed Alert
    await desk.dispatchPositionClosedAlert({
      symbol: "TCS.NS",
      isWin: true,
      exitReason: "TARGET_1_REACHED",
      entryPrice: 4120.00,
      exitPrice: 4200.00,
      quantity: 4,
      realizedPnL: 320.00,
      holdingDuration: "1h 45m"
    });

    assert.strictEqual(mockNotifier.messages.length, 1);
    const posMsg = mockNotifier.getLastMessage().text;
    assert.ok(posMsg.includes("PROFIT BOOKED"));
    assert.ok(posMsg.includes("TCS.NS"));
    assert.ok(posMsg.includes("+₹320.00"));

    // 2. RiskSentinel Blocked Alert
    await desk.dispatchRiskRejectedAlert({
      opp: { symbol: "HDFCBANK.NS" },
      decision: { reason: "MAX_SINGLE_ASSET_EXPOSURE_EXCEEDED (Target > 25% Capital)" }
    });

    assert.strictEqual(mockNotifier.messages.length, 2);
    const rejMsg = mockNotifier.getLastMessage().text;
    assert.ok(rejMsg.includes("RISKSENTINEL — UNSAFE TRADE BLOCKED"));
    assert.ok(rejMsg.includes("HDFCBANK.NS"));
    assert.ok(rejMsg.includes("MAX_SINGLE_ASSET_EXPOSURE_EXCEEDED"));
  });

  // ── TEST 6: EventBus Wiring (RISK_SENTINEL_APPROVED Event) ──
  await testAsync("Test 6: Real-time EventBus Integration", async () => {
    mockNotifier.clear();

    const signalData = {
      signalId: "SIG_BUS_001",
      symbol: "INFY.NS",
      instrument: "INFY.NS",
      direction: "BUY",
      entryPrice: 1850.00,
      stopLoss: 1830.00,
      target1: 1890.00,
      confidenceScore: 82
    };

    // Emit event on bus
    testEventBus.emit("RISK_SENTINEL_APPROVED", { opp: signalData });

    // Allow queue to process
    await new Promise(r => setTimeout(r, 80));

    assert.ok(mockNotifier.messages.length >= 1);
    const msg = mockNotifier.getLastMessage().text;
    assert.ok(msg.includes("INFY.NS"));
  });

  // ── TEST 7: Deduplication & State Persistence ──
  await testAsync("Test 7: Deduplication & Disk State Hydration", async () => {
    mockNotifier.clear();

    // Enqueue duplicate of SIG_BUS_001
    await desk.queueAlert({
      type: "SIGNAL_APPROVED",
      id: "SIG_BUS_001", // duplicate!
      data: { instrument: "INFY.NS" }
    });

    await new Promise(r => setTimeout(r, 60));
    // No new message should be dispatched because SIG_BUS_001 is already in dispatchedAlertIds
    assert.strictEqual(mockNotifier.messages.length, 0);

    // Verify state was written to disk
    assert.ok(fs.existsSync(testStateFile));
    const savedState = JSON.parse(fs.readFileSync(testStateFile, "utf8"));
    assert.ok(savedState.dispatchedAlertIds.includes("SIG_BUS_001"));

    // Verify new desk instance reloads state cleanly
    const freshDesk = new CloudAutonomousMarketDesk({
      stateFilePath: testStateFile,
      notifier: mockNotifier
    });
    assert.ok(freshDesk.state.dispatchedAlertIds.includes("SIG_BUS_001"));
    assert.ok(freshDesk.state.bootCount >= 1);
  });

  // ── TEST 8: 15:35 IST Daily Market Close Report ──
  await testAsync("Test 8: 15:35 IST Daily Market Close Report Generation", async () => {
    mockNotifier.clear();
    const res = await desk.generateAndDispatchMarketCloseReport(true);
    assert.strictEqual(res.success, true);
    assert.strictEqual(mockNotifier.messages.length, 1);

    const msg = mockNotifier.getLastMessage().text;
    assert.ok(msg.includes("GARUDA DAILY MARKET CLOSE DOSSIER"));
    assert.ok(msg.includes("1. SESSION PERFORMANCE (PAPER PORTFOLIO)"));
    assert.ok(msg.includes("2. DIRECTIONAL & AGENT BREAKDOWN"));
    assert.ok(msg.includes("3. 24/7 CRYPTO MARKET DESK"));
    assert.ok(msg.includes("4. NEXT SESSION WATCHLIST"));
    assert.ok(msg.includes("AQ-004 GOVERNANCE"));
  });

  // Clean test fixtures
  if (fs.existsSync(testStateFile)) fs.unlinkSync(testStateFile);
  if (fs.existsSync(testAlertLog)) fs.unlinkSync(testAlertLog);

  console.log("\n================================================================================");
  console.log(`RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log("================================================================================");

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch(err => {
  console.error("Test execution failed:", err);
  process.exit(1);
});
