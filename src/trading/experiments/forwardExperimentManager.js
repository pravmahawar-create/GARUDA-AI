/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.2)
 * Track Q3: Forward Paper-Trading Experiment Governance & Immutable Ledger
 * 
 * Target Experiment Window: 30 NOVEMBER 2026 – 04 DECEMBER 2026
 * Evaluation Capital: ₹1,00,000 per independent agent/portfolio test
 * Governance: Strict AQ-004 Paper Trading Only.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { defaultPortfolioManager } = require("../shared/portfolioManager");
const { defaultRiskSentinel } = require("../agents/riskSentinel");
const { defaultAgentOrchestrator } = require("../agents/agentOrchestrator");

class ForwardExperimentManager {
  constructor(options = {}) {
    this.portfolioManager = options.portfolioManager || defaultPortfolioManager;
    this.riskSentinel = options.riskSentinel || defaultRiskSentinel;
    this.agentOrchestrator = options.agentOrchestrator || defaultAgentOrchestrator;

    this.experimentId = options.experimentId || "EXP-FORWARD-2026-W49-QUANT";
    this.startDate = "2026-11-30T09:15:00.000+05:30";
    this.endDate = "2026-12-04T23:59:59.000+05:30";
    this.startingCapitalPerTenant = 100000; // ₹1,00,000 per independent agent test

    this.baseDir = path.join(__dirname, "../../../data/trading/experiments", this.experimentId);
    this.metaPath = path.join(this.baseDir, "experiment.json");
    this.ledgerPath = path.join(this.baseDir, "ledger.jsonl");

    this.tenants = {
      alphaIndia: `${this.experimentId}_ALPHA_INDIA`,
      crypto: `${this.experimentId}_CRYPTO`,
      combinedFleet: `${this.experimentId}_COMBINED_FLEET`
    };
  }

  /**
   * Initializes the fresh forward experiment.
   * Guarantees: Zero opening trades, zero realized P&L, isolated ₹1,00,000 balances.
   */
  initializeExperiment() {
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }

    const now = new Date();
    const startTime = new Date("2026-11-30T03:45:00.000Z"); // 09:15 IST
    const isStarted = now.getTime() >= startTime.getTime();
    const status = isStarted ? "LIVE_FORWARD_SESSION" : "SCHEDULED_WAITING_MARKET_OPEN";

    // Setup 3 independent fresh portfolios
    for (const [key, tenantId] of Object.entries(this.tenants)) {
      // Overwrite/initialize clean slate
      this.portfolioManager.portfolios.delete(tenantId);
      this.portfolioManager.getOrCreatePortfolio(tenantId, this.startingCapitalPerTenant);
    }
    this.portfolioManager.persistToDisk();

    // Create / Reset ledger file with immutable header
    const headerRecord = {
      type: "EXPERIMENT_GENESIS",
      experimentId: this.experimentId,
      window: { start: this.startDate, end: this.endDate },
      initializedAt: now.toISOString(),
      status,
      capitalPerTenant: this.startingCapitalPerTenant,
      governance: "AQ004_CONSERVATIVE_PAPER_ONLY",
      sha256Seal: crypto.createHash("sha256").update(this.experimentId + now.toISOString()).digest("hex")
    };

    if (!fs.existsSync(this.ledgerPath)) {
      fs.writeFileSync(this.ledgerPath, JSON.stringify(headerRecord) + "\n", "utf8");
    }

    const meta = {
      experimentId: this.experimentId,
      name: "GARUDA QUANT DOMINANCE — Multi-Market Bi-Directional Forward Experiment",
      status,
      window: {
        start: this.startDate,
        end: this.endDate,
        timezone: "Asia/Kolkata (IST)"
      },
      evaluationCapital: {
        alphaIndia: this.startingCapitalPerTenant,
        crypto: this.startingCapitalPerTenant,
        combinedFleet: this.startingCapitalPerTenant,
        currency: "INR (₹)"
      },
      openingState: {
        openingTradesCount: 0,
        openingRealizedPnl: 0,
        openingUnrealizedPnl: 0
      },
      activeAgents: [
        { id: "alpha_india", name: "GARUDA Alpha-India Agent", targetMarket: "NSE Equities / Indices", tenant: this.tenants.alphaIndia },
        { id: "crypto_agent", name: "GARUDA Crypto Intelligence Agent", targetMarket: "Binance Derivatives / Spot", tenant: this.tenants.crypto },
        { id: "fleet_orchestrator", name: "GARUDA Combined Fleet", targetMarket: "Multi-Market", tenant: this.tenants.combinedFleet }
      ],
      rulesEnforced: [
        "AQ004: Paper trading only, zero live broker connection",
        "Bi-Directional: Long and Short evaluation across 4 market regimes",
        "RiskSentinel: Final authority on position sizing, SL/TP validation, concentration cap",
        "Zero Look-Ahead Bias: Next-bar execution with chronological validation"
      ],
      ledgerPath: this.ledgerPath,
      initializedAt: now.toISOString(),
      updatedAt: now.toISOString()
    };

    fs.writeFileSync(this.metaPath, JSON.stringify(meta, null, 2), "utf8");
    return meta;
  }

  /**
   * Appends an auditable record to the forward experiment ledger.
   */
  appendLedger(record) {
    const entry = {
      experimentId: this.experimentId,
      timestamp: new Date().toISOString(),
      ...record
    };
    const line = JSON.stringify(entry) + "\n";
    fs.appendFileSync(this.ledgerPath, line, "utf8");
    return entry;
  }

  /**
   * Returns complete experiment status and audit summary.
   */
  getExperimentSummary() {
    let meta = null;
    if (fs.existsSync(this.metaPath)) {
      meta = JSON.parse(fs.readFileSync(this.metaPath, "utf8"));
    } else {
      meta = this.initializeExperiment();
    }

    const now = new Date();
    const startTime = new Date("2026-11-30T03:45:00.000Z");
    const isStarted = now.getTime() >= startTime.getTime();
    meta.status = isStarted ? "LIVE_FORWARD_SESSION" : "SCHEDULED_WAITING_MARKET_OPEN";

    const alphaSummary = this.portfolioManager.getSummary(this.tenants.alphaIndia);
    const cryptoSummary = this.portfolioManager.getSummary(this.tenants.crypto);
    const fleetSummary = this.portfolioManager.getSummary(this.tenants.combinedFleet);

    return {
      experimentId: this.experimentId,
      status: meta.status,
      window: meta.window,
      evaluationCapital: meta.evaluationCapital,
      independentPerformance: {
        alphaIndia: {
          tenantId: this.tenants.alphaIndia,
          startingCapital: alphaSummary.startingCapital,
          totalEquity: alphaSummary.totalEquity,
          cashBalance: alphaSummary.cashBalance,
          allocatedMargin: alphaSummary.allocatedMargin,
          realizedPnl: alphaSummary.realizedPnl,
          unrealizedPnl: alphaSummary.unrealizedPnl,
          openPositionsCount: alphaSummary.openPositionsCount,
          closedTradesCount: alphaSummary.closedTradesCount,
          roiPct: Number((((alphaSummary.totalEquity - alphaSummary.startingCapital) / alphaSummary.startingCapital) * 100).toFixed(2))
        },
        crypto: {
          tenantId: this.tenants.crypto,
          startingCapital: cryptoSummary.startingCapital,
          totalEquity: cryptoSummary.totalEquity,
          cashBalance: cryptoSummary.cashBalance,
          allocatedMargin: cryptoSummary.allocatedMargin,
          realizedPnl: cryptoSummary.realizedPnl,
          unrealizedPnl: cryptoSummary.unrealizedPnl,
          openPositionsCount: cryptoSummary.openPositionsCount,
          closedTradesCount: cryptoSummary.closedTradesCount,
          roiPct: Number((((cryptoSummary.totalEquity - cryptoSummary.startingCapital) / cryptoSummary.startingCapital) * 100).toFixed(2))
        },
        combinedFleet: {
          tenantId: this.tenants.combinedFleet,
          startingCapital: fleetSummary.startingCapital,
          totalEquity: fleetSummary.totalEquity,
          cashBalance: fleetSummary.cashBalance,
          allocatedMargin: fleetSummary.allocatedMargin,
          realizedPnl: fleetSummary.realizedPnl,
          unrealizedPnl: fleetSummary.unrealizedPnl,
          openPositionsCount: fleetSummary.openPositionsCount,
          closedTradesCount: fleetSummary.closedTradesCount,
          roiPct: Number((((fleetSummary.totalEquity - fleetSummary.startingCapital) / fleetSummary.startingCapital) * 100).toFixed(2))
        }
      },
      ledgerPath: this.ledgerPath
    };
  }
}

const defaultForwardExperimentManager = new ForwardExperimentManager();

module.exports = {
  ForwardExperimentManager,
  defaultForwardExperimentManager
};
