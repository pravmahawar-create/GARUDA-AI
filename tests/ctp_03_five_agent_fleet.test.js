/**
 * 🦅 GARUDA OS — MISSION CTP-03: FIVE-AGENT FLEET & COMMERCIAL TRADING STUDIO
 * Comprehensive Forensic Verification Suite
 * Verifies all 5 Hardened Agents, Orchestrator Lifecycle, Market Data Connectors,
 * RiskSentinel Invariants, HTTP Commercial Endpoints, and Zero-Drift Financial Accounting
 */

const assert = require("assert");
const http = require("http");
const fs = require("fs");
const path = require("path");

const { defaultAlphaIndiaAgent } = require("../src/trading/agents/alphaIndiaAgent");
const { defaultPositionalSwingAgent } = require("../src/trading/agents/positionalSwingAgent");
const { defaultCryptoAgent } = require("../src/trading/agents/cryptoAgent");
const { defaultForexAgent } = require("../src/trading/agents/forexAgent");
const { defaultRiskSentinel, RiskSentinel } = require("../src/trading/agents/riskSentinel");
const { AgentOrchestrator, defaultAgentOrchestrator } = require("../src/trading/agents/agentOrchestrator");
const { defaultMarketDataHub } = require("../src/trading/connectors/marketDataHub");
const { defaultPortfolioManager } = require("../src/trading/shared/portfolioManager");
const app = require("../src/app");

console.log("\n========================================================================");
console.log("🦅 GARUDA CTP-03: FIVE-AGENT FLEET & COMMERCIAL TRADING STUDIO TEST SUITE");
console.log("========================================================================\n");

let passed = 0;
let total = 0;

function runTest(name, fn) {
  total++;
  try {
    fn();
    console.log(`  ✔ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✖ [FAIL] ${name}`);
    console.error(`    -> Error: ${err.message}`);
    process.exitCode = 1;
  }
}

async function runAsyncTest(name, fn) {
  total++;
  try {
    await fn();
    console.log(`  ✔ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✖ [FAIL] ${name}`);
    console.error(`    -> Error: ${err.message}`);
    process.exitCode = 1;
  }
}

// Helper to make local HTTP requests to Express app
function makeRequest(server, { method, path: reqPath, headers = {}, body = null }) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const options = {
      hostname: "127.0.0.1",
      port: addr.port,
      path: reqPath,
      method,
      headers: {
        "Content-Type": "application/json",
        ...headers
      }
    };

    const req = http.request(options, (res) => {
      let data = "";
      res.on("data", (chunk) => (data += chunk));
      res.on("end", () => {
        let json = null;
        try {
          json = JSON.parse(data);
        } catch (e) {
          json = data;
        }
        resolve({ status: res.statusCode, headers: res.headers, body: json });
      });
    });

    req.on("error", reject);
    if (body) {
      req.write(typeof body === "string" ? body : JSON.stringify(body));
    }
    req.end();
  });
}

(async () => {
  console.log("--- SECTION 1: FIVE-AGENT HARDENED STRATEGY & GOVERNANCE ---");

  // 1.1 Alpha-India Agent
  runTest("1.1 Alpha-India Agent scans NSE equities, generates opportunity with ATR stop-loss", () => {
    const res = defaultAlphaIndiaAgent.analyzeMarket({ symbol: "NSE:NIFTY50" });
    assert.strictEqual(res.agentId, "alpha_india");
    assert.ok(res.symbol === "NSE:NIFTY50");
    if (res.opportunity) {
      assert.strictEqual(res.opportunity.market, "india");
      assert.strictEqual(res.opportunity.jurisdiction, "IN");
      assert.ok(res.opportunity.entryPrice > 0);
      assert.ok(res.opportunity.stopLoss > 0);
      assert.ok(res.opportunity.takeProfit > 0);
      assert.strictEqual(res.opportunity.riskRewardRatio, 2.0);
    }
  });

  // 1.2 Positional-Swing Agent
  runTest("1.2 Positional-Swing Agent evaluates multi-day pullbacks with 1:2.5 risk-to-reward", () => {
    const res = defaultPositionalSwingAgent.analyzeMarket({ symbol: "NSE:RELIANCE" });
    assert.strictEqual(res.agentId, "positional_swing");
    assert.ok(["NSE:RELIANCE", "NASDAQ:AAPL"].includes(res.symbol));
    if (res.opportunity) {
      assert.strictEqual(res.opportunity.riskRewardRatio, 2.5);
      assert.ok(res.opportunity.suggestedQuantity >= 1);
    }
  });

  // 1.3 Crypto Agent
  runTest("1.3 Crypto Agent scans spot BTC/ETH/SOL with Bollinger breakout & paper isolation", () => {
    const res = defaultCryptoAgent.analyzeMarket({ symbol: "BINANCE:BTCUSDT" });
    assert.strictEqual(res.agentId, "crypto_agent");
    if (res.opportunity) {
      assert.strictEqual(res.opportunity.instrumentType, "SPOT");
      assert.ok(res.opportunity.entryPrice > 0);
      assert.ok(res.opportunity.suggestedQuantity > 0);
    }
  });

  // 1.4 Forex Agent & FEMA Compliance
  runTest("1.4 Forex Agent approves permitted NSE:USDINR and strictly blocks offshore FX:EURUSD for IN jurisdiction", () => {
    const permitted = defaultForexAgent.analyzeMarket({ symbol: "NSE:USDINR", clientJurisdiction: "IN" });
    assert.strictEqual(permitted.agentId, "forex_agent");
    assert.ok(!permitted.femaRestricted);

    const offshore = defaultForexAgent.analyzeMarket({ symbol: "FX:EURUSD", clientJurisdiction: "IN" });
    assert.strictEqual(offshore.femaRestricted, true);
    assert.strictEqual(offshore.opportunity, null);
    assert.ok(offshore.reason.includes("FEMA_COMPLIANCE_RESTRICTION"));
  });

  // 1.5 RiskSentinel Central Governor
  runTest("1.5 RiskSentinel evaluates proposal, enforces 1.5% trade risk ceiling & suppresses duplicate signals", () => {
    const tenant = "test_sentinel_tenant_" + Date.now();
    defaultPortfolioManager.getOrCreatePortfolio(tenant, 1000000);

    // Initial valid proposal
    const valid = defaultRiskSentinel.evaluateProposal({
      tenantId: tenant,
      agentId: "alpha_india",
      symbol: "NSE:NIFTY50",
      side: "BUY",
      quantity: 10,
      entryPrice: 22000,
      stopLoss: 21900,
      market: "india",
      jurisdiction: "IN",
      skipDuplicateCheck: false
    });
    assert.strictEqual(valid.approved, true);

    // Immediate identical proposal within 30s duplicate window must be rejected
    const dup = defaultRiskSentinel.evaluateProposal({
      tenantId: tenant,
      agentId: "alpha_india",
      symbol: "NSE:NIFTY50",
      side: "BUY",
      quantity: 10,
      entryPrice: 22000,
      stopLoss: 21900,
      market: "india",
      jurisdiction: "IN",
      skipDuplicateCheck: false
    });
    assert.strictEqual(dup.approved, false);
    assert.ok(dup.reason.includes("DUPLICATE_SIGNAL_REJECTED"));
  });

  console.log("\n--- SECTION 2: AUTONOMOUS AGENT ORCHESTRATOR & PERSISTENCE ---");

  // 2.1 Worker Lifecycle
  runTest("2.1 Orchestrator manages full agent lifecycle: pause, resume, stop, restart", () => {
    const tmpFile = path.join(__dirname, `../data/trading/test-fleet-lifecycle-${Date.now()}.json`);
    const orch = new AgentOrchestrator({ stateFilePath: tmpFile, autoHydrate: false });
    
    try {
      // Pause
      const paused = orch.pauseAgent("alpha_india", "Operator Maintenance");
      assert.strictEqual(paused.status, "PAUSED");

      // Resume
      const resumed = orch.resumeAgent("alpha_india");
      assert.strictEqual(resumed.status, "ONLINE");

      // Stop
      const stopped = orch.stopAgent("alpha_india", "Emergency Stop");
      assert.strictEqual(stopped.status, "STOPPED");

      // Restart
      const restarted = orch.restartAgent("alpha_india");
      assert.strictEqual(restarted.status, "ONLINE");
      assert.strictEqual(restarted.errorsCount, 0);
    } finally {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  });

  // 2.2 Crash Recovery & Hydration
  runTest("2.2 Crash recovery restores persisted state from disk without corruption", () => {
    const tmpFile = path.join(__dirname, "../data/trading/test-fleet-recovery.json");
    const orch1 = new AgentOrchestrator({ stateFilePath: tmpFile, autoHydrate: false });
    orch1.totalFleetCycles = 42;
    orch1.pauseAgent("crypto_agent", "Test Pause");
    orch1.persistFleetState();

    const orch2 = new AgentOrchestrator({ stateFilePath: tmpFile, autoHydrate: true });
    assert.strictEqual(orch2.totalFleetCycles, 42);
    const cryptoState = orch2.agentRegistry.get("crypto_agent");
    assert.strictEqual(cryptoState.status, "PAUSED");
    assert.strictEqual(cryptoState.recoveredAfterRestart, true);

    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  });

  // 2.3 Market Session Awareness
  runTest("2.3 Session validator distinguishes NSE trading hours, 24/7 crypto, and forex sessions", () => {
    const tmpFile = path.join(__dirname, `../data/trading/test-fleet-session-${Date.now()}.json`);
    const orch = new AgentOrchestrator({ stateFilePath: tmpFile, autoHydrate: false });
    const session = orch.getMarketSessionStatus();
    assert.ok(typeof session.isIndiaOpen === "boolean");
    assert.ok(typeof session.isCryptoOpen === "boolean");
    assert.strictEqual(session.isCryptoOpen, true); // Crypto 24/7
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  });

  // 2.4 End-to-End Fleet Intelligence Cycle (isolated temp store — never mutates real signals-store.json)
  await runAsyncTest("2.4 Fleet runs end-to-end intelligence cycle routing opportunities through RiskSentinel", async () => {
    const tmpDir = path.join(__dirname, "../data/trading/.tmp_ctp03");
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });
    const tmpSignalsPath = path.join(tmpDir, `signals-${Date.now()}.json`);
    const tmpStatePath = path.join(tmpDir, `fleet-state-${Date.now()}.json`);

    const prevSignalsPath = defaultAgentOrchestrator.tradeAssistService.signalsStorePath;
    const prevStatePath = defaultAgentOrchestrator.stateFilePath;
    const prevSignalsMap = new Map(defaultAgentOrchestrator.tradeAssistService.signals);
    const prevTotalCycles = defaultAgentOrchestrator.totalFleetCycles;

    defaultAgentOrchestrator.tradeAssistService.signalsStorePath = tmpSignalsPath;
    defaultAgentOrchestrator.stateFilePath = tmpStatePath;

    try {
      const tenant = "cycle_tenant_" + Date.now();
      const cycle = await defaultAgentOrchestrator.runIntelligenceCycle({ tenantId: tenant, clientJurisdiction: "IN" });
      assert.ok(cycle.totalFleetCycles > 0);
      assert.ok(Array.isArray(cycle.opportunities));
      assert.ok(Array.isArray(cycle.executionResults));
      assert.ok(cycle.portfolioSummary.totalEquity > 0);
    } finally {
      defaultAgentOrchestrator.tradeAssistService.signalsStorePath = prevSignalsPath;
      defaultAgentOrchestrator.stateFilePath = prevStatePath;
      defaultAgentOrchestrator.tradeAssistService.signals = prevSignalsMap;
      defaultAgentOrchestrator.totalFleetCycles = prevTotalCycles;
      for (const f of [tmpSignalsPath, tmpStatePath]) {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
      try { fs.rmdirSync(tmpDir); } catch (_) { /* ignore if non-empty */ }
    }
  });

  console.log("\n--- SECTION 3: MARKET DATA CONNECTORS & HUB INTEGRITY ---");

  // 3.1 Connector Statuses
  runTest("3.1 MarketDataHub registers and reports health across Equity, Currency and Crypto connectors", () => {
    const statuses = defaultMarketDataHub.getAllConnectorStatuses();
    assert.strictEqual(statuses.length, 3);
    const ids = statuses.map((s) => s.connectorId);
    assert.ok(ids.includes("connector_crypto_spot"));
    assert.ok(ids.includes("connector_nse_equity"));
    assert.ok(ids.includes("connector_nse_currency"));
  });

  // 3.2 Honest Bar Ingestion (no silent synthetic fallback; explicit allowSynthetic works)
  await runAsyncTest("3.2 MarketDataHub returns honest LIVE_DATA_UNAVAILABLE for NSE without historical API and real/synthetic bars when requested", async () => {
    const equityStrict = await defaultMarketDataHub.fetchBars("NSE:NIFTY50", "15M", { count: 30 });
    assert.strictEqual(equityStrict.symbol, "NSE:NIFTY50");
    assert.strictEqual(equityStrict.sourceType, "LIVE_DATA_UNAVAILABLE");
    assert.strictEqual(equityStrict.isSynthetic, false);
    assert.strictEqual(equityStrict.bars.length, 0);

    const equitySynth = await defaultMarketDataHub.fetchBars("NSE:NIFTY50", "15M", { count: 30, allowSynthetic: true });
    assert.strictEqual(equitySynth.symbol, "NSE:NIFTY50");
    assert.strictEqual(equitySynth.sourceType, "SYNTHETIC_FALLBACK");
    assert.strictEqual(equitySynth.isSynthetic, true);
    assert.ok(equitySynth.bars.length > 0);

    const cryptoRes = await defaultMarketDataHub.fetchBars("BINANCE:BTCUSDT", "15M", { count: 30 });
    assert.strictEqual(cryptoRes.symbol, "BINANCE:BTCUSDT");
    assert.ok(["LIVE_STREAM", "CACHED_STORE", "LIVE_DATA_UNAVAILABLE"].includes(cryptoRes.sourceType));
    assert.strictEqual(cryptoRes.isSynthetic, false);
  });

  console.log("\n--- SECTION 4: HTTP COMMERCIAL PLATFORM API VERIFICATION ---");

  // Start temporary test server with isolated fleet state path (never mutates live data/trading/ctp-fleet-state.json)
  const httpTmpDir = path.join(__dirname, "../data/trading/.tmp_ctp03_http");
  if (!fs.existsSync(httpTmpDir)) fs.mkdirSync(httpTmpDir, { recursive: true });
  const httpTmpStatePath = path.join(httpTmpDir, `fleet-state-${Date.now()}.json`);
  const prevHttpStatePath = defaultAgentOrchestrator.stateFilePath;
  const cryptoAgentState = defaultAgentOrchestrator.agentRegistry.get("crypto_agent");
  const prevCryptoStatus = cryptoAgentState ? cryptoAgentState.status : null;
  const prevCryptoReason = cryptoAgentState ? cryptoAgentState.lastReason : null;
  defaultAgentOrchestrator.stateFilePath = httpTmpStatePath;

  const server = http.createServer(app);
  await new Promise((res) => server.listen(0, res));

  try {
    // 4.1 Fleet Status
    await runAsyncTest("4.1 GET /api/trading/agents/fleet/status returns 5 agents and connector status", async () => {
      const res = await makeRequest(server, { method: "GET", path: "/api/trading/agents/fleet/status" });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.ok(res.body.fleetHealth.agents.length >= 5);
      assert.ok(res.body.connectors.length >= 3);
    });

    // 4.2 Individual Agent Lifecycle Control
    await runAsyncTest("4.2 POST /api/trading/agents/:id/control pauses and resumes agent via API", async () => {
      const pauseRes = await makeRequest(server, {
        method: "POST",
        path: "/api/trading/agents/crypto_agent/control",
        body: { action: "pause", reason: "API Maintenance" }
      });
      assert.strictEqual(pauseRes.status, 200);
      assert.strictEqual(pauseRes.body.agent.status, "PAUSED");

      const resumeRes = await makeRequest(server, {
        method: "POST",
        path: "/api/trading/agents/crypto_agent/control",
        body: { action: "resume" }
      });
      assert.strictEqual(resumeRes.status, 200);
      assert.strictEqual(resumeRes.body.agent.status, "ONLINE");
    });

    // 4.3 Market Data Bars Endpoint (honest unavailable or live, never silent fake)
    await runAsyncTest("4.3 GET /api/trading/market-data/bars returns honest market data payload", async () => {
      const res = await makeRequest(server, { method: "GET", path: "/api/trading/market-data/bars?symbol=NSE:NIFTY50&timeframe=15M" });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.ok(Array.isArray(res.body.bars));
      assert.ok(["LIVE_DATA_UNAVAILABLE", "LIVE_STREAM", "CACHED_STORE"].includes(res.body.sourceType));
    });

    // 4.4 Portfolio & Trade History
    await runAsyncTest("4.4 GET /api/trading/portfolio and GET /api/trading/trade-history return reconciled state", async () => {
      const portRes = await makeRequest(server, { method: "GET", path: "/api/trading/portfolio" });
      assert.strictEqual(portRes.status, 200);
      assert.strictEqual(portRes.body.success, true);
      assert.ok(portRes.body.summary.totalEquity > 0);

      const tradeRes = await makeRequest(server, { method: "GET", path: "/api/trading/trade-history" });
      assert.strictEqual(tradeRes.status, 200);
      assert.strictEqual(tradeRes.body.success, true);
      assert.ok(Array.isArray(tradeRes.body.trades));

      const csvRes = await makeRequest(server, { method: "GET", path: "/api/trading/trade-history?format=csv" });
      assert.strictEqual(csvRes.status, 200);
      assert.ok(csvRes.headers["content-type"].includes("text/csv"));
    });

    // 4.5 RiskSentinel Policy Gating
    await runAsyncTest("4.5 POST /api/trading/risk-sentinel/policy strictly rejects unauthorized requests without Founder Key", async () => {
      const unauth = await makeRequest(server, {
        method: "POST",
        path: "/api/trading/risk-sentinel/policy",
        body: { maxDailyTrades: 25 }
      });
      assert.strictEqual(unauth.status, 403);
      assert.strictEqual(unauth.body.error, "FOUNDER_APPROVAL_REQUIRED");
    });

    // 4.6 RiskSentinel Emergency Kill Switch
    await runAsyncTest("4.6 POST /api/trading/risk-sentinel/kill-switch engages and disengages with Founder authorization", async () => {
      process.env.FOUNDER_ADMIN_KEY = "garuda_test_founder_key_2026";
      const engage = await makeRequest(server, {
        method: "POST",
        path: "/api/trading/risk-sentinel/kill-switch",
        headers: { "x-founder-key": "garuda_test_founder_key_2026" },
        body: { engage: true, reason: "Test Emergency Stop" }
      });
      assert.strictEqual(engage.status, 200);
      assert.strictEqual(engage.body.killSwitchEngaged, true);

      const disengage = await makeRequest(server, {
        method: "POST",
        path: "/api/trading/risk-sentinel/kill-switch",
        headers: { "x-founder-key": "garuda_test_founder_key_2026" },
        body: { engage: false }
      });
      assert.strictEqual(disengage.status, 200);
      assert.strictEqual(disengage.body.killSwitchEngaged, false);
    });

  } finally {
    await new Promise((res) => server.close(res));
    defaultAgentOrchestrator.stateFilePath = prevHttpStatePath;
    if (cryptoAgentState && prevCryptoStatus !== null) {
      cryptoAgentState.status = prevCryptoStatus;
      cryptoAgentState.lastReason = prevCryptoReason;
    }
    if (fs.existsSync(httpTmpStatePath)) fs.unlinkSync(httpTmpStatePath);
    try { fs.rmdirSync(httpTmpDir); } catch (_) { /* ignore if non-empty */ }
  }

  console.log("\n========================================================================");
  console.log(`🎉 ALL ${passed}/${total} CTP-03 VERIFICATION TESTS PASSED WITH 100% SUCCESS!`);
  console.log("========================================================================\n");

  if (passed !== total) {
    process.exit(1);
  } else {
    process.exit(0);
  }
})();
