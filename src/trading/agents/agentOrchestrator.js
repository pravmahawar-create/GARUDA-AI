/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.1)
 * Master Autonomous Trading Agent Orchestrator & Persistent Fleet Runtime
 * Coordinates Alpha-India, Positional-Swing, Crypto & Forex Agents with RiskSentinel,
 * Session Awareness, Idempotent Paper Execution, State Recovery & Fleet Daemon
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { defaultAlphaIndiaAgent } = require("./alphaIndiaAgent");
const { defaultPositionalSwingAgent } = require("./positionalSwingAgent");
const { defaultCryptoAgent } = require("./cryptoAgent");
const { defaultForexAgent } = require("./forexAgent");
const { defaultRiskSentinel } = require("./riskSentinel");
const { defaultExecutionSimulator } = require("../shared/executionSimulator");
const { defaultPortfolioManager } = require("../shared/portfolioManager");
const { defaultEventBus } = require("../shared/eventBus");
const { defaultTradeAssistService } = require("../signals/tradeAssistService");

class AgentOrchestrator {
  constructor(options = {}) {
    this.alphaIndia = options.alphaIndia || defaultAlphaIndiaAgent;
    this.positionalSwing = options.positionalSwing || defaultPositionalSwingAgent;
    this.crypto = options.crypto || defaultCryptoAgent;
    this.forex = options.forex || defaultForexAgent;
    this.riskSentinel = options.riskSentinel || defaultRiskSentinel;
    this.simulator = options.simulator || defaultExecutionSimulator;
    this.portfolioManager = options.portfolioManager || defaultPortfolioManager;
    this.eventBus = options.eventBus || defaultEventBus;
    this.tradeAssistService = options.tradeAssistService || defaultTradeAssistService;

    this.latestOpportunities = [];
    this.fleetDaemonTimer = null;
    this.fleetDaemonRunning = false;
    this.totalFleetCycles = 0;
    this.startupTimestamp = new Date().toISOString();

    this.stateFilePath =
      options.stateFilePath ||
      (process.env.VERCEL
        ? "/tmp/ctp-fleet-state.json"
        : path.join(__dirname, "../../../data/trading/ctp-fleet-state.json"));

    // 4 Independent Autonomous Agent State Trackers
    this.agentRegistry = new Map([
      [
        "alpha_india",
        {
          id: "alpha_india",
          name: "GARUDA Alpha-India Agent",
          market: "india",
          status: "ONLINE",
          heartbeat: new Date().toISOString(),
          cyclesRun: 0,
          opportunitiesGenerated: 0,
          executedTradesCount: 0,
          errorsCount: 0,
          lastError: null
        }
      ],
      [
        "positional_swing",
        {
          id: "positional_swing",
          name: "GARUDA Positional-Swing Agent",
          market: "international",
          status: "ONLINE",
          heartbeat: new Date().toISOString(),
          cyclesRun: 0,
          opportunitiesGenerated: 0,
          executedTradesCount: 0,
          errorsCount: 0,
          lastError: null
        }
      ],
      [
        "crypto_agent",
        {
          id: "crypto_agent",
          name: "GARUDA Crypto Agent",
          market: "crypto",
          status: "ONLINE",
          heartbeat: new Date().toISOString(),
          cyclesRun: 0,
          opportunitiesGenerated: 0,
          executedTradesCount: 0,
          errorsCount: 0,
          lastError: null
        }
      ],
      [
        "forex_agent",
        {
          id: "forex_agent",
          name: "GARUDA Forex Agent",
          market: "forex",
          status: "ONLINE",
          heartbeat: new Date().toISOString(),
          cyclesRun: 0,
          opportunitiesGenerated: 0,
          executedTradesCount: 0,
          errorsCount: 0,
          lastError: null
        }
      ]
    ]);

    if (options.autoHydrate !== false) {
      this.hydrateFleetState();
    }
  }

  hydrateFleetState() {
    try {
      if (fs.existsSync(this.stateFilePath)) {
        const raw = fs.readFileSync(this.stateFilePath, "utf8");
        const data = JSON.parse(raw);
        if (data && typeof data === "object") {
          this.totalFleetCycles = data.totalFleetCycles || 0;
          if (Array.isArray(data.agents)) {
            for (const saved of data.agents) {
              if (this.agentRegistry.has(saved.id)) {
                const current = this.agentRegistry.get(saved.id);
                this.agentRegistry.set(saved.id, {
                  ...current,
                  ...saved,
                  heartbeat: new Date().toISOString(),
                  recoveredAfterRestart: true
                });
              }
            }
          }
        }
      }
    } catch (err) {
      console.warn("[FLEET_ORCHESTRATOR] Hydration notice:", err.message);
    }
  }

  persistFleetState() {
    try {
      const dir = path.dirname(this.stateFilePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

      const payload = {
        version: "CTP-02.1-FLEET-RUNTIME",
        updatedAt: new Date().toISOString(),
        daemonRunning: this.fleetDaemonRunning,
        totalFleetCycles: this.totalFleetCycles,
        agents: Array.from(this.agentRegistry.values())
      };

      const tmp = `${this.stateFilePath}.tmp.${Date.now()}`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), "utf8");
      fs.renameSync(tmp, this.stateFilePath);
    } catch (err) {
      console.warn("[FLEET_ORCHESTRATOR] Persist warning:", err.message);
    }
  }

  /**
   * Session awareness validator for active trading venues.
   */
  getMarketSessionStatus(date = new Date()) {
    const d = new Date(date);
    const day = d.getUTCDay(); // 0 = Sun, 6 = Sat
    const hour = d.getUTCHours();
    const minute = d.getUTCMinutes();
    const totalMinutesUtc = hour * 60 + minute;

    // IST = UTC + 5h30m -> totalMinutesIst
    const totalMinutesIst = (totalMinutesUtc + 330) % 1440;
    const isIndiaWeekday = day >= 1 && day <= 5;
    const isIndiaOpen = isIndiaWeekday && totalMinutesIst >= 555 && totalMinutesIst <= 930; // 09:15 - 15:30 IST

    // US regular trading: 14:30 - 21:00 UTC Mon-Fri
    const isUsOpen = isIndiaWeekday && totalMinutesUtc >= 870 && totalMinutesUtc <= 1260;

    // Forex: Sun 22:00 UTC to Fri 22:00 UTC
    const isForexOpen = (day === 0 && hour >= 22) || (day >= 1 && day <= 4) || (day === 5 && hour < 22);

    // Crypto: continuous 24/7
    const isCryptoOpen = true;

    return {
      evaluatedAt: d.toISOString(),
      isIndiaOpen,
      isUsOpen,
      isForexOpen,
      isCryptoOpen
    };
  }

  pauseAgent(agentId, reason = "Manual Operator Pause") {
    const agent = this.agentRegistry.get(agentId);
    if (!agent) throw new Error(`AGENT_NOT_FOUND: Unknown agent ${agentId}`);
    agent.status = "PAUSED";
    agent.pauseReason = reason;
    this.persistFleetState();
    return agent;
  }

  resumeAgent(agentId) {
    const agent = this.agentRegistry.get(agentId);
    if (!agent) throw new Error(`AGENT_NOT_FOUND: Unknown agent ${agentId}`);
    agent.status = "ONLINE";
    agent.pauseReason = null;
    agent.heartbeat = new Date().toISOString();
    this.persistFleetState();
    return agent;
  }

  stopAgent(agentId, reason = "Manual Operator Stop") {
    const agent = this.agentRegistry.get(agentId);
    if (!agent) throw new Error(`AGENT_NOT_FOUND: Unknown agent ${agentId}`);
    agent.status = "STOPPED";
    agent.stopReason = reason;
    this.persistFleetState();
    return agent;
  }

  restartAgent(agentId) {
    const agent = this.agentRegistry.get(agentId);
    if (!agent) throw new Error(`AGENT_NOT_FOUND: Unknown agent ${agentId}`);
    agent.status = "ONLINE";
    agent.pauseReason = null;
    agent.stopReason = null;
    agent.errorsCount = 0;
    agent.lastError = null;
    agent.heartbeat = new Date().toISOString();
    this.persistFleetState();
    return agent;
  }

  /**
   * Runs a complete intelligence cycle across all 4 autonomous trading agents.
   */
  async runIntelligenceCycle({
    tenantId = "internal_agents",
    clientJurisdiction = "IN",
    enforceSessionHours = false,
    syntheticMarketShocks = false
  } = {}) {
    this.totalFleetCycles++;
    const cycleTimestamp = new Date().toISOString();
    const sessionStatus = this.getMarketSessionStatus(cycleTimestamp);
    const opportunities = [];
    const executionResults = [];
    const closedPositionsInCycle = [];
    const latestPrices = {};

    // 0. Mark-to-Market & SL/TP auto-triggers for all existing open positions
    const portfolio = this.portfolioManager.getOrCreatePortfolio(tenantId);
    if (portfolio.openPositions && portfolio.openPositions.size > 0) {
      for (const [sym, pos] of portfolio.openPositions.entries()) {
        try {
          const barData = await this.alphaIndia.marketDataHub.fetchBars(sym, "15M", { count: 2 }).catch(() => null);
          const currentPrice = barData && barData.bars && barData.bars.length > 0
            ? barData.bars[barData.bars.length - 1].close
            : pos.currentPrice || pos.entryPrice;
          if (typeof currentPrice === "number" && Number.isFinite(currentPrice) && currentPrice > 0) {
            latestPrices[sym] = currentPrice;
          }
          const updateRes = this.processPriceUpdate({ symbol: sym, currentPrice, tenantId });
          if (updateRes.closedPositionsCount > 0) {
            closedPositionsInCycle.push(...updateRes.closedPositions);
          }
        } catch (posErr) {
          // Keep resilient
        }
      }
    }

    // Helper to record latest close from fetched bars
    const recordLatestPrice = (sym, bars) => {
      if (Array.isArray(bars) && bars.length > 0) {
        const lastClose = bars[bars.length - 1]?.close;
        if (typeof lastClose === "number" && Number.isFinite(lastClose) && lastClose > 0) {
          latestPrices[sym] = lastClose;
        }
      }
    };

    // Helper to evaluate agent safely
    const evaluateAgent = async (agentKey, scanFn, isSessionOpen) => {
      const reg = this.agentRegistry.get(agentKey);
      if (!reg) return;
      reg.heartbeat = cycleTimestamp;
      reg.cyclesRun++;

      if (reg.status !== "ONLINE") {
        return; // Skipped while PAUSED or STOPPED
      }

      if (enforceSessionHours && !isSessionOpen) {
        reg.sessionStatus = "OUT_OF_SESSION";
        return;
      }

      try {
        const scan = await Promise.resolve(scanFn());
        const scanOpps = Array.isArray(scan?.opportunities)
          ? scan.opportunities
          : (scan && scan.opportunity ? [scan.opportunity] : []);
        for (const oppItem of scanOpps) {
          if (!oppItem) continue;
          reg.opportunitiesGenerated++;
          const provenanceHash = crypto
            .createHash("sha256")
            .update(JSON.stringify({ agent: agentKey, ...oppItem, t: cycleTimestamp }))
            .digest("hex");
          opportunities.push({ agent: agentKey, provenanceHash, ...oppItem });
        }
      } catch (err) {
        reg.errorsCount++;
        reg.lastError = err.message;
      }
    };

    // 1. Scan Indian Equities (Alpha-India Agent)
    await evaluateAgent("alpha_india", async () => {
      const barsObj = await this.alphaIndia.loadMarketBars("NSE:NIFTY50", "15M", { count: 60 }).catch(() => null);
      recordLatestPrice("NSE:NIFTY50", barsObj?.bars);
      const res = this.alphaIndia.analyzeMarket({ symbol: "NSE:NIFTY50", bars15m: barsObj?.bars });
      if (res?.opportunity) res.opportunity.dataSource = barsObj?.dataSource || barsObj?.sourceType || "UNKNOWN_DATA_SOURCE";
      return res;
    }, sessionStatus.isIndiaOpen);

    // 2. Scan Swing Assets (Positional-Swing Agent)
    await evaluateAgent("positional_swing", async () => {
      const barsObj = await this.positionalSwing.loadMarketBars("NSE:RELIANCE", "1H", { count: 60 }).catch(() => null);
      recordLatestPrice("NSE:RELIANCE", barsObj?.bars);
      const res = this.positionalSwing.analyzeMarket({ symbol: "NSE:RELIANCE", bars1h: barsObj?.bars });
      if (res?.opportunity) res.opportunity.dataSource = barsObj?.dataSource || barsObj?.sourceType || "UNKNOWN_DATA_SOURCE";
      return res;
    }, sessionStatus.isIndiaOpen || sessionStatus.isUsOpen);

    // 3. Scan Crypto Basket (Crypto Agent — BTC+ETH+SOL equal-weight, ENS_30/45/60D + BTC>SMA200 macro gate)
    await evaluateAgent("crypto_agent", async () => {
      const symbols = Array.isArray(this.crypto.supportedSymbols) && this.crypto.supportedSymbols.length > 0
        ? this.crypto.supportedSymbols
        : ["BINANCE:BTCUSDT", "BINANCE:ETHUSDT", "BINANCE:SOLUSDT"];
      const barMap = new Map();
      await Promise.all(symbols.map(async (sym) => {
        const barsObj = await this.crypto.loadMarketBars(sym, "1D", { count: 205, limit: 205, closedOnly: true }).catch(() => null);
        recordLatestPrice(sym, barsObj?.bars);
        barMap.set(sym, barsObj);
      }));

      const btcBars = barMap.get("BINANCE:BTCUSDT")?.bars || null;
      const hasEnsemble = typeof this.crypto.analyzeTsmomEnsemble === "function";
      const basketOpps = [];
      for (const sym of symbols) {
        const barsObj = barMap.get(sym);
        const bars1d = barsObj?.bars;
        // Fail closed on missing/truncated/invalid BTC macro bars whenever ensemble strategy is available
        // (never silently bypass BTC > SMA200 risk-off gate by falling back to ungated TSMOM_60D_L).
        const res = hasEnsemble
          ? this.crypto.analyzeTsmomEnsemble({ symbol: sym, bars1d, btcBars1d: btcBars })
          : this.crypto.analyzeTsmom60D({ symbol: sym, bars1d });
        if (res?.opportunity) {
          res.opportunity.dataSource = barsObj?.dataSource || barsObj?.sourceType || "UNKNOWN_DATA_SOURCE";
          basketOpps.push(res.opportunity);
        }
      }
      return { opportunities: basketOpps };
    }, sessionStatus.isCryptoOpen);

    // 4. Scan Forex (Forex Agent)
    await evaluateAgent("forex_agent", async () => {
      const barsObj = await this.forex.loadMarketBars("NSE:USDINR", "15M", { count: 60 }).catch(() => null);
      recordLatestPrice("NSE:USDINR", barsObj?.bars);
      const res = this.forex.analyzeMarket({ symbol: "NSE:USDINR", clientJurisdiction, bars15m: barsObj?.bars });
      if (res?.opportunity) res.opportunity.dataSource = barsObj?.dataSource || barsObj?.sourceType || "UNKNOWN_DATA_SOURCE";
      return res;
    }, sessionStatus.isForexOpen);

    // 4.5 Resolve active/expired paper signals against latest fetched prices
    let resolvedSignalsCount = 0;
    try {
      const resolved = this.tradeAssistService.evaluateSignalOutcomes(latestPrices);
      resolvedSignalsCount = Array.isArray(resolved) ? resolved.length : 0;
    } catch (outcomeErr) {
      // Non-fatal: keep cycle resilient
    }

    this.latestOpportunities = opportunities;

    // 5. Route Opportunities through Trade Assist & RiskSentinel
    for (const opp of opportunities) {
      if (
        !opp ||
        typeof opp.symbol !== "string" || !opp.symbol.trim() ||
        typeof opp.entryPrice !== "number" || !Number.isFinite(opp.entryPrice) || opp.entryPrice <= 0 ||
        typeof opp.stopLoss !== "number" || !Number.isFinite(opp.stopLoss) || opp.stopLoss <= 0 ||
        typeof opp.takeProfit !== "number" || !Number.isFinite(opp.takeProfit) || opp.takeProfit <= 0 ||
        typeof opp.suggestedQuantity !== "number" || !Number.isFinite(opp.suggestedQuantity) || opp.suggestedQuantity <= 0
      ) {
        executionResults.push({
          status: "REJECTED_MALFORMED_OPPORTUNITY",
          symbol: opp?.symbol || "UNKNOWN",
          agent: opp?.agent || "unknown",
          reason: "INVALID_OPPORTUNITY_FIELDS"
        });
        continue;
      }

      this.eventBus.emit("OPPORTUNITY_GENERATED", opp);

      const isCrypto = opp.symbol.startsWith("BINANCE:");
      const isForex = opp.agent === "forex_agent" || opp.symbol.startsWith("FX:") || /USDINR|EURINR|GBPINR|JPYINR/.test(opp.symbol);
      const isInternational = opp.symbol.startsWith("NASDAQ:") || opp.symbol.startsWith("NYSE:") || opp.symbol.startsWith("CME:");
      const exchange = opp.symbol.includes(":") ? opp.symbol.split(":")[0] : (isCrypto ? "BINANCE" : "NSE");
      const assetClass = isCrypto
        ? "CRYPTO_DERIVATIVE"
        : isForex
          ? "CURRENCY_DERIVATIVE"
          : isInternational
            ? "INTERNATIONAL_EQUITY"
            : "EQUITY_INDEX";
      const market = opp.market || (isCrypto ? "crypto" : isForex ? "forex" : isInternational ? "international" : "india");

      // Create Universal Trade Signal Contract (Mode B: Trade Assist)
      const signalContract = this.tradeAssistService.createSignalContract({
        agentId: opp.agent,
        symbol: opp.symbol,
        exchange,
        assetClass,
        market,
        jurisdiction: opp.jurisdiction || "IN",
        regime: opp.regime || "SIDEWAYS",
        direction: opp.side === "BUY" ? "LONG" : "SHORT",
        action: opp.side,
        strategy: opp.strategy || opp.strategyId || "REGIME_MOMENTUM_BREAKOUT",
        timeframe: opp.timeframe || "15m",
        currentPrice: opp.entryPrice,
        stopLoss: opp.stopLoss,
        target1: opp.takeProfit,
        suggestedQuantity: opp.suggestedQuantity,
        availableCapital: 100000,
        rationale: opp.rationale,
        dataTimestamp: opp.timestamp,
        dataSource: opp.dataSource || "UNKNOWN_DATA_SOURCE"
      });

      // Process and Validate through RiskSentinel
      const publishResult = this.tradeAssistService.processAndPublishSignal(signalContract, tenantId);
      opp.tradeSignal = publishResult.signal;
      opp.formattedAlert = publishResult.formattedAlert;

      if (publishResult.approved) {
        this.eventBus.emit("RISK_SENTINEL_APPROVED", { opp, decision: publishResult.signal.riskSentinelEvaluation });

        // Deterministic order idempotency key
        const idempotencyKey = crypto
          .createHash("sha256")
          .update(`${tenantId}_${opp.agent}_${opp.symbol}_${opp.side}_${opp.entryPrice}_${opp.timestamp || cycleTimestamp.slice(0, 16)}`)
          .digest("hex");

        try {
          // Execute Paper Order
          const executed = await this.simulator.executePaperOrder({
            tenantId,
            symbol: opp.symbol,
            side: opp.side,
            quantity: opp.suggestedQuantity,
            requestedPrice: opp.entryPrice,
            isLive: false // Strictly paper execution
          });

          // Open Position in Portfolio
          const pos = this.portfolioManager.openPosition({
            tenantId,
            symbol: opp.symbol,
            side: opp.side,
            quantity: opp.suggestedQuantity,
            entryPrice: executed.executionPrice,
            transactionCosts: executed.transactionCosts.totalCost,
            stopLoss: opp.stopLoss,
            takeProfit: opp.takeProfit,
            agentId: opp.agent,
            idempotencyKey
          });

          // Mark Signal Execution Status as PAPER_EXECUTED
          publishResult.signal.executionStatus = "PAPER_EXECUTED";
          this.tradeAssistService.persistToDisk();

          const reg = this.agentRegistry.get(opp.agent);
          if (reg) reg.executedTradesCount++;

          executionResults.push({
            status: "EXECUTED_PAPER_TRADE",
            symbol: opp.symbol,
            positionId: pos.positionId,
            agent: opp.agent,
            executionPrice: executed.executionPrice,
            transactionCosts: executed.transactionCosts.totalCost,
            signalId: publishResult.signal.signalId,
            idempotencyKey
          });
        } catch (orderErr) {
          executionResults.push({
            status: "ORDER_EXECUTION_FAILED",
            symbol: opp.symbol,
            agent: opp.agent,
            reason: orderErr.message
          });
        }
      } else {
        this.eventBus.emit("RISK_SENTINEL_REJECTED", { opp, decision: publishResult.signal.riskSentinelEvaluation });
        executionResults.push({
          status: "REJECTED_BY_RISK_SENTINEL",
          symbol: opp.symbol,
          agent: opp.agent,
          signalId: publishResult.signal.signalId,
          reason: publishResult.reason
        });
      }
    }

    this.persistFleetState();

    return {
      timestamp: cycleTimestamp,
      cycleTimestamp,
      totalFleetCycles: this.totalFleetCycles,
      sessionStatus,
      opportunitiesCount: opportunities.length,
      opportunities,
      executionResults,
      resolvedSignalsCount,
      closedPositionsCount: closedPositionsInCycle.length,
      closedPositions: closedPositionsInCycle,
      portfolioSummary: this.portfolioManager.getSummary(tenantId),
      riskAuditLog: this.riskSentinel.getAuditLog(10)
    };
  }

  /**
   * Updates market prices for open positions and checks SL/TP auto-triggers.
   */
  processPriceUpdate({ symbol, currentPrice, tenantId = "internal_agents" }) {
    const exits = this.portfolioManager.updateMarketPrice(symbol, currentPrice, tenantId);
    const closed = [];

    for (const exit of exits) {
      const closedPos = this.portfolioManager.closePosition({
        tenantId,
        symbol,
        exitPrice: exit.exitPrice,
        transactionCosts: 20, // nominal exit cost
        reason: exit.reason
      });
      closed.push(closedPos);
      this.eventBus.emit("POSITION_CLOSED", closedPos);
    }

    return {
      symbol,
      currentPrice,
      closedPositionsCount: closed.length,
      closedPositions: closed,
      portfolioSummary: this.portfolioManager.getSummary(tenantId)
    };
  }

  /**
   * Starts the persistent background fleet autonomous loop.
   */
  startFleetDaemon({ intervalMs = 15000, enforceSessionHours = false, tenantId = "internal_agents" } = {}) {
    if (this.fleetDaemonRunning) {
      return { daemonRunning: true, message: "Fleet daemon is already actively cycling." };
    }

    this.fleetDaemonRunning = true;
    this.fleetDaemonTimer = setInterval(async () => {
      try {
        await this.runIntelligenceCycle({ tenantId, enforceSessionHours });
      } catch (daemonErr) {
        console.error("[FLEET_DAEMON_ERROR]", daemonErr.message);
      }
    }, intervalMs);

    this.persistFleetState();
    return {
      daemonStarted: true,
      intervalMs,
      status: "RUNNING",
      startupTime: new Date().toISOString()
    };
  }

  stopFleetDaemon() {
    if (this.fleetDaemonTimer) {
      clearInterval(this.fleetDaemonTimer);
      this.fleetDaemonTimer = null;
    }
    this.fleetDaemonRunning = false;
    this.persistFleetState();
    return {
      daemonStopped: true,
      status: "STOPPED",
      stoppedAt: new Date().toISOString()
    };
  }

  getFleetHealth(tenantId = "internal_agents") {
    return {
      runtime: "CTP_03_PERSISTENT_FLEET_RUNTIME",
      uptimeSeconds: Math.floor((Date.now() - new Date(this.startupTimestamp).getTime()) / 1000),
      totalFleetCycles: this.totalFleetCycles,
      daemonRunning: this.fleetDaemonRunning,
      sessionStatus: this.getMarketSessionStatus(),
      riskPolicy: this.riskSentinel.getPolicy(),
      agents: [
        ...Array.from(this.agentRegistry.values()),
        {
          id: "risk_sentinel",
          name: "GARUDA RiskSentinel Governor",
          market: "all_markets",
          status: this.riskSentinel.policy.dailyLossLocked ? "KILL_SWITCH_ACTIVE" : "GOVERNING",
          heartbeat: new Date().toISOString(),
          policy: this.riskSentinel.getPolicy()
        }
      ],
      portfolioSummary: this.portfolioManager.getSummary(tenantId),
      persistedStateFile: this.stateFilePath
    };
  }

  getDashboardState(tenantId = "internal_agents") {
    const registeredAgents = Array.from(this.agentRegistry.values()).map((a) => ({
      id: a.id,
      name: a.name,
      market: a.market,
      status: a.status,
      cyclesRun: a.cyclesRun,
      opportunitiesGenerated: a.opportunitiesGenerated
    }));

    return {
      orchestratorStatus: this.fleetDaemonRunning ? "PERSISTENT_DAEMON_CYCLING" : "OPERATIONAL_AUTONOMOUS_CYCLE",
      liveTradingStatus: "PERMANENTLY_DISABLED_IN_CTP02",
      activeAgents: [
        ...registeredAgents,
        {
          id: "risk_sentinel",
          name: "GARUDA RiskSentinel Governor",
          focus: "Central Portfolio Risk & Loss Lock",
          status: this.riskSentinel.policy.dailyLossLocked ? "KILL_SWITCH_ACTIVE" : "GOVERNING"
        }
      ],
      portfolioSummary: this.portfolioManager.getSummary(tenantId),
      latestOpportunities: this.latestOpportunities,
      recentRiskDecisions: this.riskSentinel.getAuditLog(15)
    };
  }

  /**
   * 🦅 CTP-05 Long-Running Autonomous Worker Endurance Engine
   * Executes continuous cycles (100, 500, etc.), monitors memory delta, event loop lag, and financial drift
   */
  async runEnduranceTest({ cycles = 100, intervalMs = 0, tenantId = "internal_agents" } = {}) {
    const startTime = Date.now();
    const initialMemory = process.memoryUsage();
    let totalProposals = 0;
    let totalExecuted = 0;
    let maxCycleDurationMs = 0;
    const cycleLatencies = [];

    const initialSummary = this.portfolioManager.getSummary(tenantId);
    const initialEquity = initialSummary.totalEquity;

    for (let c = 1; c <= cycles; c++) {
      const cycleStart = Date.now();
      const res = await this.runIntelligenceCycle({ tenantId, enforceSessionHours: false });
      const cycleDuration = Date.now() - cycleStart;
      cycleLatencies.push(cycleDuration);
      if (cycleDuration > maxCycleDurationMs) maxCycleDurationMs = cycleDuration;

      totalProposals += (res.opportunities || []).length;
      totalExecuted += (res.executionResults || []).length;

      if (intervalMs > 0) {
        await new Promise((r) => setTimeout(r, intervalMs));
      }
    }

    const finalMemory = process.memoryUsage();
    const heapUsedDeltaMb = (finalMemory.heapUsed - initialMemory.heapUsed) / (1024 * 1024);
    const finalSummary = this.portfolioManager.getSummary(tenantId);

    // Verify zero financial drift equation: Cash + Allocated Margin + Unrealized P&L = Total Equity
    const margin = finalSummary.allocatedMargin || 0;
    const unrealized = finalSummary.unrealizedPnl || 0;
    const balanceEquationHolds = Math.abs((finalSummary.cashBalance + margin + unrealized) - finalSummary.totalEquity) < 0.01;

    return {
      mission: "CTP_05_ENDURANCE_VERIFICATION",
      completedCycles: cycles,
      elapsedTimeMs: Date.now() - startTime,
      averageCycleDurationMs: Math.round(cycleLatencies.reduce((a, b) => a + b, 0) / cycles),
      maxCycleDurationMs,
      totalProposalsEvaluated: totalProposals,
      totalTradesExecuted: totalExecuted,
      memoryMetrics: {
        initialHeapUsedMb: Number((initialMemory.heapUsed / (1024 * 1024)).toFixed(2)),
        finalHeapUsedMb: Number((finalMemory.heapUsed / (1024 * 1024)).toFixed(2)),
        heapUsedDeltaMb: Number(heapUsedDeltaMb.toFixed(2)),
        hasMemoryLeak: heapUsedDeltaMb > 50.0 // Fail if heap grew by > 50MB
      },
      financialIntegrity: {
        startingEquity: initialEquity,
        finalTotalEquity: finalSummary.totalEquity,
        cashBalance: finalSummary.cashBalance,
        allocatedMargin: margin,
        unrealizedPnl: unrealized,
        balanceEquationHolds,
        driftPaise: Math.round(Math.abs((finalSummary.cashBalance + margin + unrealized) - finalSummary.totalEquity) * 100)
      },
      agentAttribution: this.getPerformanceAttribution()
    };
  }

  getPerformanceAttribution() {
    const examReport = typeof this.tradeAssistService.getAgentExamReport === "function"
      ? this.tradeAssistService.getAgentExamReport()
      : {};
    const attribution = {};
    for (const [key, agent] of this.agentRegistry.entries()) {
      const exam = examReport[key] || {
        totalSignals: 0,
        activeSignals: 0,
        expiredSignals: 0,
        resolvedTrades: 0,
        targetHits: 0,
        stopLossHits: 0,
        wins: 0,
        losses: 0,
        winRatePct: 0.0,
        profitFactor: 0,
        expectancy: 0,
        totalNetPnl: 0
      };
      attribution[key] = {
        id: agent.id,
        name: agent.name,
        market: agent.market,
        cyclesRun: agent.cyclesRun,
        opportunitiesGenerated: agent.opportunitiesGenerated,
        executedTradesCount: agent.executedTradesCount,
        errorsCount: agent.errorsCount,
        winRatePct: exam.winRatePct,
        resolvedTrades: exam.resolvedTrades,
        targetHits: exam.targetHits,
        stopLossHits: exam.stopLossHits,
        expiredSignals: exam.expiredSignals,
        activeSignals: exam.activeSignals,
        profitFactor: exam.profitFactor,
        expectancy: exam.expectancy,
        totalNetPnl: exam.totalNetPnl,
        status: agent.status
      };
    }
    return attribution;
  }
}

const defaultAgentOrchestrator = new AgentOrchestrator();

module.exports = {
  AgentOrchestrator,
  defaultAgentOrchestrator
};
