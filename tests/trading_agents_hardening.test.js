/**
 * Focused regression suite for GARUDA trading agents hardening:
 *  (a) Currency & fee label formatting (INR vs USDT / USD / EUR / GBP)
 *  (b) Signal lifecycle outcome resolution (TARGET_1_HIT / TARGET_2_HIT / STOP_LOSS_HIT / EXPIRED) & exact math (zero NaN)
 *  (c) Agent & connector robustness (options.count support, malformed/NaN/empty bar rejection)
 *  (d) RiskSentinel & Orchestrator protection gates (Infinity, empty symbol, bad timestamp, live block, truthful attribution)
 */

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { TradeAssistService } = require("../src/trading/signals/tradeAssistService");
const { SignalIntelligenceService } = require("../src/trading/commercial/signalIntelligenceService");
const { PositionalSwingAgent } = require("../src/trading/agents/positionalSwingAgent");
const { ForexAgent } = require("../src/trading/agents/forexAgent");
const { RiskSentinel } = require("../src/trading/agents/riskSentinel");
const { AgentOrchestrator } = require("../src/trading/agents/agentOrchestrator");
const { IndianEquityMarketDataConnector } = require("../src/trading/connectors/indianEquityConnector");
const { IndianCurrencyForexMarketDataConnector } = require("../src/trading/connectors/forexConnector");
const { CryptoMarketDataConnector } = require("../src/trading/connectors/cryptoConnector");
const { PortfolioManager } = require("../src/trading/shared/portfolioManager");

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✔ [PASS] ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ✘ [FAIL] ${name}`);
    console.error(`      ${err.stack || err.message}`);
  }
}

function makeTempFile(name) {
  return path.join(os.tmpdir(), `garuda_hardening_${Date.now()}_${Math.random().toString(16).slice(2)}_${name}`);
}

async function run() {
  console.log("\n========================================================================");
  console.log("🦅 GARUDA TRADING AGENTS HARDENING — REGRESSION TEST SUITE");
  console.log("========================================================================\n");

  const tempFiles = [];
  const track = (f) => { tempFiles.push(f); return f; };

  // --- (a) Currency & cost-label formatting ---
  await test("1.1 Crypto (USDT) signal alert uses $, USDT, crypto fee label and NO ₹ or STT/GST", () => {
    const svc = new TradeAssistService({
      signalsStorePath: track(makeTempFile("crypto.json")),
      autoHydrate: false,
      riskSentinel: new RiskSentinel({ portfolioManager: new PortfolioManager() })
    });
    const sig = svc.createSignalContract({
      agentId: "crypto_agent",
      symbol: "BINANCE:BTCUSDT",
      exchange: "BINANCE",
      assetClass: "CRYPTO_DERIVATIVE",
      market: "crypto",
      direction: "LONG",
      action: "BUY",
      currentPrice: 45000,
      stopLoss: 44500,
      target1: 46200,
      suggestedQuantity: 0.05,
      availableCapital: 100000
    });
    const alert = svc.formatTradeAlert(sig);
    assert.strictEqual(sig.currency, "USDT");
    assert(!sig.invalidationCriteria.includes("₹"), "invalidationCriteria must not contain ₹ for USDT");
    assert(!alert.includes("₹"), "USDT alert must not contain ₹");
    assert(!alert.includes("STT, GST"), "USDT alert must not claim Indian STT, GST");
    assert(alert.includes("USDT"), "USDT alert must label USDT");
    assert(alert.includes("Crypto Exchange Taker Fee"), "USDT alert must use crypto fee label");
    assert(!alert.includes("15:15 IST"), "24x7 crypto signal must not tell user to exit at 15:15 IST");
  });

  await test("1.2 INR signal alert retains ₹ and (Brokerage, STT, GST)", () => {
    const svc = new TradeAssistService({
      signalsStorePath: track(makeTempFile("inr.json")),
      autoHydrate: false,
      riskSentinel: new RiskSentinel({ portfolioManager: new PortfolioManager() })
    });
    const sig = svc.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:NIFTY50",
      exchange: "NSE",
      assetClass: "EQUITY_INDEX",
      market: "india",
      direction: "LONG",
      action: "BUY",
      currentPrice: 24500,
      stopLoss: 24300,
      target1: 24900,
      suggestedQuantity: 1,
      availableCapital: 100000
    });
    const alert = svc.formatTradeAlert(sig);
    assert.strictEqual(sig.currency, "INR");
    assert(alert.includes("₹24500"), "INR alert must contain ₹");
    assert(alert.includes("Brokerage, STT, GST"), "INR alert must include Indian cost label");
    assert(sig.invalidationCriteria.includes("₹24300"), "INR invalidationCriteria must contain ₹");
  });

  await test("1.3 USD / EUR / GBP signals use $, €, £ with no ₹ or STT/GST", () => {
    const svc = new TradeAssistService({
      signalsStorePath: track(makeTempFile("fx.json")),
      autoHydrate: false,
      riskSentinel: new RiskSentinel({ portfolioManager: new PortfolioManager() })
    });
    for (const [symbol, expectedSym, market, cur] of [
      ["NASDAQ:AAPL", "$", "international", "USD"],
      ["FX:EURUSD", "$", "forex", "USD"],
      ["TEST:FOOEUR", "€", "international", "EUR"],
      ["TEST:BARGBP", "£", "international", "GBP"]
    ]) {
      const meta = svc.resolveCurrencyMeta({ instrument: symbol, market });
      assert.strictEqual(meta.currency, cur, `${symbol} currency`);
      assert.strictEqual(meta.currencySymbol, expectedSym, `${symbol} symbol`);
      assert(!meta.costLabel.includes("STT"), `${symbol} must not use STT`);
    }
  });

  await test("1.4 SignalIntelligenceService multi-timeframe invalidation respects non-INR currency", () => {
    const sis = new SignalIntelligenceService();
    const res = sis.generateMultiTimeframeSignal({ symbol: "BINANCE:BTCUSDT" });
    assert(!res.invalidationCriteria.includes("₹"), "BTCUSDT MTF invalidation must not contain ₹");
  });

  // --- (b) Outcome resolution & analytics math ---
  await test("2.1 Outcome resolution handles TARGET_1_HIT, STOP_LOSS_HIT, and EXPIRED with zero NaN", () => {
    const svc = new TradeAssistService({
      signalsStorePath: track(makeTempFile("outcomes.json")),
      autoHydrate: false,
      riskSentinel: new RiskSentinel({ portfolioManager: new PortfolioManager() })
    });

    // Signal 1: Target 1 hit (WIN)
    const s1 = svc.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:NIFTY50",
      market: "india",
      direction: "LONG",
      action: "BUY",
      currentPrice: 1000,
      stopLoss: 950,
      target1: 1100,
      target2: 1200,
      suggestedQuantity: 10,
      validityMinutes: 60
    });
    s1.lifecycleState = "ACTIVE";
    svc.signals.set(s1.signalId, s1);

    // Signal 2: Stop loss hit (LOSS)
    const s2 = svc.createSignalContract({
      agentId: "alpha_india",
      symbol: "NSE:TCS",
      market: "india",
      direction: "LONG",
      action: "BUY",
      currentPrice: 1000,
      stopLoss: 950,
      target1: 1100,
      target2: 1200,
      suggestedQuantity: 10,
      validityMinutes: 60
    });
    s2.lifecycleState = "ACTIVE";
    svc.signals.set(s2.signalId, s2);

    // Signal 3: Expired (must NOT be counted as a loss or produce NaN)
    const s3 = svc.createSignalContract({
      agentId: "crypto_agent",
      symbol: "BINANCE:BTCUSDT",
      market: "crypto",
      direction: "LONG",
      action: "BUY",
      currentPrice: 45000,
      stopLoss: 44000,
      target1: 47000,
      suggestedQuantity: 0.05,
      validityMinutes: -5 // already expired
    });
    s3.lifecycleState = "ACTIVE";
    svc.signals.set(s3.signalId, s3);

    const updated = svc.evaluateSignalOutcomes({
      "NSE:NIFTY50": 1105,
      "NSE:TCS": 940
    });
    assert.strictEqual(updated.length, 3, "All 3 signals should transition out of ACTIVE");
    assert.strictEqual(svc.getSignalById(s1.signalId).outcome.outcomeType, "TARGET_1_HIT");
    assert.strictEqual(svc.getSignalById(s1.signalId).outcome.isWin, true);
    assert.strictEqual(svc.getSignalById(s2.signalId).outcome.outcomeType, "STOP_LOSS_HIT");
    assert.strictEqual(svc.getSignalById(s2.signalId).outcome.isWin, false);
    assert.strictEqual(svc.getSignalById(s3.signalId).lifecycleState, "EXPIRED");
    assert.strictEqual(svc.getSignalById(s3.signalId).outcome.outcomeType, "EXPIRED");
    assert.strictEqual(svc.getSignalById(s3.signalId).outcome.netPnl, 0);
    assert.strictEqual(svc.getSignalById(s3.signalId).outcome.isWin, null);

    const analytics = svc.getSignalAnalytics();
    assert.strictEqual(analytics.activeSignalsCount, 0);
    assert.strictEqual(analytics.completedOutcomesCount, 2, "Only 2 resolved trades (expired excluded)");
    assert.strictEqual(analytics.expiredOutcomesCount, 1);
    assert.strictEqual(analytics.targetHitsCount, 1);
    assert.strictEqual(analytics.stopLossHitsCount, 1);
    assert.strictEqual(analytics.winRatePct, 50);
    assert(Number.isFinite(analytics.profitFactor) && analytics.profitFactor > 0, "profitFactor must be finite");
    assert(Number.isFinite(analytics.netExpectancy), "netExpectancy must be finite");

    const exam = svc.getAgentExamReport();
    assert.strictEqual(exam.alpha_india.resolvedTrades, 2);
    assert.strictEqual(exam.alpha_india.winRatePct, 50);
    assert.strictEqual(exam.crypto_agent.resolvedTrades, 0);
    assert.strictEqual(exam.crypto_agent.expiredSignals, 1);
    assert.strictEqual(exam.crypto_agent.winRatePct, 0);
  });

  await test("2.2 Short signal TARGET_2_HIT and invalid price update ignored safely", () => {
    const svc = new TradeAssistService({
      signalsStorePath: track(makeTempFile("short.json")),
      autoHydrate: false,
      riskSentinel: new RiskSentinel({ portfolioManager: new PortfolioManager() })
    });
    const s = svc.createSignalContract({
      agentId: "crypto_agent",
      symbol: "BINANCE:ETHUSDT",
      market: "crypto",
      direction: "SHORT",
      action: "SELL",
      currentPrice: 3000,
      stopLoss: 3100,
      target1: 2800,
      target2: 2700,
      suggestedQuantity: 1,
      validityMinutes: 60
    });
    s.lifecycleState = "ACTIVE";
    svc.signals.set(s.signalId, s);

    // Bad prices must not resolve or crash
    assert.strictEqual(svc.evaluateSignalOutcomes({ "BINANCE:ETHUSDT": NaN }).length, 0);
    assert.strictEqual(svc.evaluateSignalOutcomes({ "BINANCE:ETHUSDT": -10 }).length, 0);
    assert.strictEqual(svc.evaluateSignalOutcomes({ "BINANCE:ETHUSDT": 0 }).length, 0);

    // Valid target2 hit
    const hit = svc.evaluateSignalOutcomes({ "BINANCE:ETHUSDT": 2650 });
    assert.strictEqual(hit.length, 1);
    assert.strictEqual(hit[0].outcome.outcomeType, "TARGET_2_HIT");
    assert(hit[0].outcome.netPnl > 300, "Short profit should be > 300 USDT minus small taker fee");
  });

  // --- (c) Connectors & agent robustness ---
  await test("3.1 Connectors honor options.count when allowSynthetic=true so positional_swing and forex_agent receive 60 bars", async () => {
    const eq = new IndianEquityMarketDataConnector();
    const eqRes = await eq.fetchBars("NSE:RELIANCE", "1H", { count: 60, allowSynthetic: true });
    assert.strictEqual(eqRes.bars.length, 60, "IndianEquity connector must honor options.count=60");
    assert.strictEqual(eqRes.isSynthetic, true);

    const fx = new IndianCurrencyForexMarketDataConnector();
    const fxRes = await fx.fetchBars("NSE:USDINR", "15M", { count: 60, allowSynthetic: true });
    assert.strictEqual(fxRes.bars.length, 60, "Forex connector must honor options.count=60");
    assert.strictEqual(fxRes.isSynthetic, true);

    const swing = new PositionalSwingAgent();
    const swingRes = swing.analyzeMarket({ symbol: "NSE:RELIANCE", bars1h: eqRes.bars });
    assert.notStrictEqual(swingRes.reason, "INSUFFICIENT_DATA", "Positional swing must no longer hit INSUFFICIENT_DATA on { count: 60 }");

    const fxAgent = new ForexAgent();
    const fxAnalysis = fxAgent.analyzeMarket({ symbol: "NSE:USDINR", bars15m: fxRes.bars });
    assert.strictEqual(fxAnalysis.symbol, "NSE:USDINR", "ForexAgent must include top-level symbol");
    assert(fxAnalysis.opportunity !== null, "ForexAgent should find clear trend opportunity on 60-bar USDINR series");
  });

  await test("3.1b Connectors refuse silent synthetic fallback by default (zero Yahoo, honest LIVE_DATA_UNAVAILABLE)", async () => {
    const eq = new IndianEquityMarketDataConnector();
    const eqRes = await eq.fetchBars("NSE:RELIANCE", "1H", { count: 60, probeMotilal: false });
    assert.strictEqual(eqRes.sourceType, "LIVE_DATA_UNAVAILABLE");
    assert.strictEqual(eqRes.isSynthetic, false);
    assert.strictEqual(eqRes.bars.length, 0);

    const fx = new IndianCurrencyForexMarketDataConnector();
    const fxRes = await fx.fetchBars("NSE:USDINR", "15M", { count: 60 });
    assert.strictEqual(fxRes.sourceType, "LIVE_DATA_UNAVAILABLE");
    assert.strictEqual(fxRes.isSynthetic, false);
    assert.strictEqual(fxRes.bars.length, 0);

    // FEMA guard must still block offshore pairs
    const offshore = await fx.fetchBars("FX:EURUSD", "15M", { count: 60 });
    assert.strictEqual(offshore.status, "BLOCKED");
    assert.strictEqual(offshore.reason, "FEMA_REGULATORY_PROHIBITION");

    // Unreachable Binance + Delta must return LIVE_DATA_UNAVAILABLE, NOT silent synthetic fixture
    const cr = new CryptoMarketDataConnector({
      baseUrl: "https://127.0.0.1:1",
      deltaBaseUrl: "https://127.0.0.1:1"
    });
    const crRes = await cr.fetchBars("BINANCE:BTCUSDT", "15M", { count: 30 });
    assert.strictEqual(crRes.sourceType, "LIVE_DATA_UNAVAILABLE");
    assert.strictEqual(crRes.isSynthetic, false);
    assert.strictEqual(crRes.bars.length, 0);
  });

  await test("3.1c CryptoMarketDataConnector falls back from failing Binance to DELTA_INDIA_PUBLIC cleanly", async () => {
    const cr = new CryptoMarketDataConnector({ baseUrl: "https://127.0.0.1:1" });
    const nowSec = Math.floor(Date.now() / 1000) - 1800;
    cr._httpGetJson = async (url) => {
      if (url.includes("127.0.0.1:1")) throw new Error("MOCK_BINANCE_500");
      return {
        result: Array.from({ length: 12 }, (_, idx) => ({
          time: nowSec - (12 - idx) * 900,
          open: 50000 + idx,
          high: 50100 + idx,
          low: 49900 + idx,
          close: 50050 + idx,
          volume: 1000
        }))
      };
    };
    const res = await cr.fetchBars("BINANCE:BTCUSDT", "15M", { count: 10, closedOnly: true });
    assert.strictEqual(res.dataSource, "DELTA_INDIA_PUBLIC");
    assert.strictEqual(res.sourceType, "LIVE_STREAM");
    assert.strictEqual(res.isLive, true);
    assert.strictEqual(res.isSynthetic, false);
    assert.strictEqual(res.bars.length, 10);
    assert(String(res.warning || "").includes("BINANCE_UNAVAILABLE_USED_DELTA"));
  });

  await test("3.1d BinancePublicSpotAdapter refuses silent synthetic fallback unless allowSynthetic=true", async () => {
    const { BinancePublicSpotAdapter } = require("../src/trading/connectors/externalMarketDataHub");
    const adapter = new BinancePublicSpotAdapter();
    adapter.baseUrl = "https://127.0.0.1:1";
    const strictRes = await adapter.fetchCandles("BINANCE:BTCUSDT", "15m", { limit: 20 });
    assert.strictEqual(strictRes.sourceType, "LIVE_DATA_UNAVAILABLE");
    assert.strictEqual(strictRes.isSynthetic, false);
    assert.strictEqual(strictRes.candles.length, 0);

    const synthRes = await adapter.fetchCandles("BINANCE:BTCUSDT", "15m", { limit: 20, allowSynthetic: true });
    assert.strictEqual(synthRes.sourceType, "SYNTHETIC_FALLBACK");
    assert.strictEqual(synthRes.isSynthetic, true);
    assert.strictEqual(synthRes.candles.length, 20);
  });

  await test("3.1e CryptoMarketDataConnector closedOnly=true excludes still-forming Binance candle", async () => {
    const cr = new CryptoMarketDataConnector();
    const now = Date.now();
    cr._httpGetJson = async () => [
      [now - 1800000, "50000", "50100", "49900", "50050", "10", now - 900001],
      [now - 900000, "50050", "50150", "49950", "50100", "12", now - 1],
      [now - 1000, "50100", "50200", "50000", "50150", "1", now + 899000]
    ];
    const closedRes = await cr.fetchBars("BINANCE:BTCUSDT", "15M", { count: 3, closedOnly: true });
    assert.strictEqual(closedRes.bars.length, 2, "Still-forming candle must be excluded when closedOnly=true");
    assert.strictEqual(closedRes.bars[1].close, 50100);
  });

  await test("3.2 PositionalSwingAgent & ForexAgent reject empty/malformed/NaN bars safely", () => {
    const swing = new PositionalSwingAgent();
    const fxAgent = new ForexAgent();

    assert.strictEqual(swing.analyzeMarket({ symbol: "NSE:RELIANCE", bars1h: [] }).reason, "INSUFFICIENT_DATA");
    assert.strictEqual(fxAgent.analyzeMarket({ symbol: "NSE:USDINR", bars15m: [] }).reason, "INSUFFICIENT_BARS");

    const badBars = Array.from({ length: 60 }, (_, i) => ({
      timestamp: new Date(Date.now() + i * 60000).toISOString(),
      open: 100, high: 101, low: 99, close: i === 25 ? NaN : 100, volume: 1000
    }));
    assert.strictEqual(swing.analyzeMarket({ symbol: "NSE:RELIANCE", bars1h: badBars }).reason, "INVALID_BAR_DATA");
    assert.strictEqual(fxAgent.analyzeMarket({ symbol: "NSE:USDINR", bars15m: badBars }).reason, "INVALID_BAR_DATA");
  });

  // --- (d) RiskSentinel & Orchestrator gates ---
  await test("4.1 RiskSentinel rejects Infinity, empty symbol, bad timestamp, and live orders", () => {
    const rs = new RiskSentinel({ portfolioManager: new PortfolioManager() });

    assert.strictEqual(
      rs.evaluateProposal({ symbol: "", side: "BUY", quantity: 1, entryPrice: 100, stopLoss: 95, takeProfit: 110 }).approved,
      false
    );
    assert.strictEqual(
      rs.evaluateProposal({ symbol: "NSE:TCS", side: "BUY", quantity: 1, entryPrice: Infinity, stopLoss: 95, takeProfit: 110 }).approved,
      false
    );
    assert.strictEqual(
      rs.evaluateProposal({ symbol: "NSE:TCS", side: "BUY", quantity: Infinity, entryPrice: 100, stopLoss: 95, takeProfit: 110 }).approved,
      false
    );
    assert.strictEqual(
      rs.evaluateProposal({ symbol: "NSE:TCS", side: "BUY", quantity: 1, entryPrice: 100, stopLoss: 95, takeProfit: 110, dataTimestamp: "not-a-date" }).approved,
      false
    );
    assert.strictEqual(
      rs.evaluateProposal({ symbol: "NSE:TCS", side: "BUY", quantity: 1, entryPrice: 100, stopLoss: 95, takeProfit: 110, isLiveOrder: true }).approved,
      false
    );
  });

  await test("4.2 Orchestrator reports truthful attribution (no hardcoded 66.7%) and evaluates signal outcomes", async () => {
    const pm = new PortfolioManager();
    const rs = new RiskSentinel({ portfolioManager: pm });
    const tas = new TradeAssistService({
      signalsStorePath: track(makeTempFile("orch_sig.json")),
      autoHydrate: false,
      riskSentinel: rs,
      portfolioManager: pm
    });
    const orch = new AgentOrchestrator({
      stateFilePath: track(makeTempFile("orch_state.json")),
      autoHydrate: false,
      tradeAssistService: tas,
      riskSentinel: rs,
      portfolioManager: pm
    });

    // Simulate executed trades count with 0 resolved signals -> winRatePct must be 0, NOT 66.7
    orch.agentRegistry.get("alpha_india").executedTradesCount = 3;
    const attr = orch.getPerformanceAttribution();
    assert.strictEqual(attr.alpha_india.winRatePct, 0, "Must never fabricate 66.7% win rate");

    // Seed an already-expired signal -> cycle should auto-resolve it
    const expired = tas.createSignalContract({
      agentId: "crypto_agent",
      symbol: "BINANCE:BTCUSDT",
      market: "crypto",
      direction: "LONG",
      action: "BUY",
      currentPrice: 45000,
      stopLoss: 44000,
      target1: 47000,
      suggestedQuantity: 0.05,
      validityMinutes: -10
    });
    expired.lifecycleState = "ACTIVE";
    tas.signals.set(expired.signalId, expired);

    const cycleRes = await orch.runIntelligenceCycle({ tenantId: "hardening_test" });
    assert(cycleRes.resolvedSignalsCount >= 1, "Cycle must auto-resolve expired signals");
    assert.strictEqual(tas.getSignalById(expired.signalId).lifecycleState, "EXPIRED");
  });

  await test("5.1 NSE:USDINR with market='forex' uses INR/₹ (not USD/$)", () => {
    const svc = new TradeAssistService({
      signalsStorePath: track(makeTempFile("usdinr_fx.json")),
      autoHydrate: false,
      riskSentinel: new RiskSentinel({ portfolioManager: new PortfolioManager() })
    });
    const sig = svc.createSignalContract({
      agentId: "forex_agent",
      symbol: "NSE:USDINR",
      exchange: "NSE",
      assetClass: "CURRENCY_DERIVATIVE",
      market: "forex",
      direction: "LONG",
      action: "BUY",
      currentPrice: 84.5,
      stopLoss: 84.2,
      target1: 85.1,
      suggestedQuantity: 10
    });
    assert.strictEqual(sig.estimatedCosts.currency, "INR", "NSE:USDINR cost currency must be INR");
    assert.strictEqual(sig.currency, "INR", "NSE:USDINR signal currency must be INR");
    const alert = svc.formatTradeAlert(sig);
    assert(alert.includes("₹84.5"), "NSE:USDINR alert must show ₹");
    assert(!alert.includes("$84.5"), "NSE:USDINR alert must not show $");
  });

  await test("5.2 AQ-004: ENABLE_LIVE_BROKER=true cannot unlock TradeAssistService broker status", () => {
    const prev = process.env.ENABLE_LIVE_BROKER;
    process.env.ENABLE_LIVE_BROKER = "true";
    try {
      const svc = new TradeAssistService({
        signalsStorePath: track(makeTempFile("aq004_env.json")),
        autoHydrate: false,
        riskSentinel: new RiskSentinel({ portfolioManager: new PortfolioManager() })
      });
      assert.strictEqual(svc.brokerIntegration.status, "UNAVAILABLE", "Live broker must stay permanently locked");
    } finally {
      if (prev === undefined) delete process.env.ENABLE_LIVE_BROKER;
      else process.env.ENABLE_LIVE_BROKER = prev;
    }
  });

  await test("5.3 evaluateSignalOutcomes deducts round-trip fee matching createSignalContract", () => {
    const svc = new TradeAssistService({
      signalsStorePath: track(makeTempFile("rt_fee.json")),
      autoHydrate: false,
      riskSentinel: new RiskSentinel({ portfolioManager: new PortfolioManager() })
    });
    const sig = svc.createSignalContract({
      agentId: "crypto_agent",
      symbol: "BINANCE:BTCUSDT",
      market: "crypto",
      direction: "LONG",
      action: "BUY",
      currentPrice: 50000,
      stopLoss: 49000,
      target1: 52000,
      suggestedQuantity: 0.1,
      validityMinutes: 60
    });
    sig.lifecycleState = "ACTIVE";
    svc.signals.set(sig.signalId, sig);

    svc.evaluateSignalOutcomes({ "BINANCE:BTCUSDT": 52000 });
    const updated = svc.getSignalById(sig.signalId);
    const expectedRoundTrip = Number((sig.estimatedCosts.totalCost * 2).toFixed(2));
    assert.strictEqual(updated.outcome.estimatedRoundTripCost, expectedRoundTrip);
    assert.strictEqual(updated.outcome.netPnl, Number((200 - expectedRoundTrip).toFixed(2)));
  });

  await test("5.4 AlphaIndiaAgent & CryptoAgent reject NaN/negative/null bars safely", () => {
    const { AlphaIndiaAgent } = require("../src/trading/agents/alphaIndiaAgent");
    const { CryptoAgent } = require("../src/trading/agents/cryptoAgent");
    const alpha = new AlphaIndiaAgent();
    const crypto = new CryptoAgent();

    const badBars = Array.from({ length: 40 }, (_, i) => ({
      close: i === 20 ? NaN : 100 + i,
      open: 100 + i,
      high: 101 + i,
      low: 99 + i,
      volume: 1000,
      timestamp: new Date().toISOString()
    }));

    assert.strictEqual(alpha.analyzeMarket({ symbol: "NSE:NIFTY50", bars15m: badBars }).reason, "INVALID_BAR_DATA");
    assert.strictEqual(alpha.analyzeMarket({ symbol: "NSE:NIFTY50", bars15m: [] }).reason, "INSUFFICIENT_DATA");
    assert.strictEqual(crypto.analyzeMarket({ symbol: "BINANCE:BTCUSDT", bars15m: badBars }).reason, "INVALID_BAR_DATA");
  });

  // Cleanup temp files
  for (const f of tempFiles) {
    try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (_) {}
  }

  console.log(`\n========================================================================`);
  console.log(`RESULT: ${passed} passed, ${failed} failed`);
  console.log(`========================================================================\n`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
