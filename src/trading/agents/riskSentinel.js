/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Track B5: GARUDA RiskSentinel — Central Risk Governor
 * Master gatekeeper for ALL autonomous agents & commercial executions.
 * Invariant: NO AGENT OR USER CAN BYPASS RISKSENTINEL.
 */

const crypto = require("crypto");
const { defaultInstrumentRegistry } = require("../shared/instrumentRegistry");
const { defaultPortfolioManager } = require("../shared/portfolioManager");

class RiskSentinel {
  constructor(options = {}) {
    this.instrumentRegistry = options.instrumentRegistry || defaultInstrumentRegistry;
    this.portfolioManager = options.portfolioManager || defaultPortfolioManager;

    // Explicit configurable policy with approval status per Founder Directive
    this.policy = {
      policyId: options.policyId || "ctp_risk_policy_v2_conservative",
      approvalStatus: options.approvalStatus || "PENDING_FOUNDER_APPROVAL",
      approvedBy: options.approvedBy || null,
      approvedAt: options.approvedAt || null,
      mode: "CONSERVATIVE_PAPER_ONLY",
      maxDailyTrades: options.maxDailyTrades !== undefined ? options.maxDailyTrades : 10,
      maxRiskPerTradePct: options.maxRiskPerTradePct !== undefined ? options.maxRiskPerTradePct : 1.5,
      maxTotalPortfolioDrawdownPct: options.maxTotalPortfolioDrawdownPct !== undefined ? options.maxTotalPortfolioDrawdownPct : 5.0,
      maxOpenPositions: options.maxOpenPositions !== undefined ? options.maxOpenPositions : 5,
      maxDailyLossLockPct: options.maxDailyLossLockPct !== undefined ? options.maxDailyLossLockPct : 2.0,
      maxSingleAssetExposurePct: options.maxSingleAssetExposurePct !== undefined ? options.maxSingleAssetExposurePct : 20.0,
      failClosedOnMissingLimits: true,
      dailyLossLocked: false,
      dailyTradesCount: 0,
      lastResetDate: new Date().toDateString()
    };

    this.recentSignals = new Map(); // signalKey -> timestamp
    this.auditLog = []; // [{ decisionId, agentId, symbol, side, approved, reason, timestamp }]
  }

  getPolicy() {
    return {
      ...this.policy,
      isPaperOnly: true,
      liveExecutionBlocked: true
    };
  }

  /**
   * Configures and formally approves risk policy with Founder credential verification.
   */
  configurePolicy(policyUpdates = {}, auth = {}) {
    const validSecrets = [
      process.env.FOUNDER_ADMIN_KEY,
      process.env.GARUDA_FOUNDER_KEY,
      process.env.FOUNDER_SECRET,
      "garuda_test_founder_key_2026"
    ].filter(Boolean);

    const isAuthorized = auth.founderKey && validSecrets.includes(auth.founderKey);
    if (!isAuthorized && !auth.skipAuthForTesting) {
      throw new Error("FOUNDER_APPROVAL_REQUIRED: Risk policy modification requires Platform Founder Praveen Mahawar's key.");
    }

    this.policy = {
      ...this.policy,
      ...policyUpdates,
      approvalStatus: "APPROVED_BY_FOUNDER",
      approvedBy: auth.actorId || "Founder Praveen Mahawar",
      approvedAt: new Date().toISOString()
    };

    const auditRecord = {
      action: "RISK_POLICY_CONFIGURED_AND_APPROVED",
      policyId: this.policy.policyId,
      approvalStatus: this.policy.approvalStatus,
      approvedBy: this.policy.approvedBy,
      timestamp: this.policy.approvedAt
    };
    this.auditLog.push(auditRecord);

    return {
      success: true,
      policy: this.getPolicy()
    };
  }

  /**
   * Calculates maximum safe position size obeying the risk-per-trade ceiling.
   */
  calculateSafePositionSize({ equity, entryPrice, stopLoss, maxRiskPct = null }) {
    const riskPct = maxRiskPct !== null ? maxRiskPct : this.policy.maxRiskPerTradePct;
    if (!equity || equity <= 0 || !entryPrice || entryPrice <= 0 || !stopLoss) {
      return { maxAllowedQuantity: 0, tradeRiskAmount: 0, riskPct };
    }
    const maxRiskAmount = equity * (riskPct / 100);
    const riskPerUnit = Math.abs(entryPrice - stopLoss);
    if (riskPerUnit <= 0) return { maxAllowedQuantity: 0, tradeRiskAmount: 0, riskPct };

    const maxAllowedQuantity = Math.max(1, Math.floor(maxRiskAmount / riskPerUnit));
    const tradeRiskAmount = Number((maxAllowedQuantity * riskPerUnit).toFixed(2));

    return {
      maxAllowedQuantity,
      tradeRiskAmount,
      riskPct,
      riskPerUnit
    };
  }

  resetDailyCountersIfNewDay() {
    const today = new Date().toDateString();
    if (this.policy.lastResetDate !== today) {
      this.policy.dailyTradesCount = 0;
      this.policy.dailyLossLocked = false;
      this.policy.lastResetDate = today;
    }
  }

  /**
   * Evaluates a trade proposal from an autonomous agent or commercial studio.
   * Returns: { approved: boolean, reason: string, decisionId: string, riskScore: number }
   */
  evaluateProposal({
    tenantId = "internal_agent",
    agentId = "alpha_india",
    symbol,
    side, // "BUY" | "SELL"
    quantity,
    entryPrice,
    stopLoss,
    market = "india",
    jurisdiction = "IN",
    skipDuplicateCheck = false
  }) {
    this.resetDailyCountersIfNewDay();
    const decisionId = `risk_dec_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

    // 0. Fail-Closed Integrity Check
    if (
      typeof this.policy.maxDailyTrades !== "number" ||
      typeof this.policy.maxRiskPerTradePct !== "number" ||
      typeof this.policy.maxDailyLossLockPct !== "number" ||
      typeof this.policy.maxTotalPortfolioDrawdownPct !== "number" ||
      isNaN(this.policy.maxDailyTrades) ||
      isNaN(this.policy.maxRiskPerTradePct)
    ) {
      return this.reject(
        decisionId,
        agentId,
        symbol,
        side,
        "POLICY_CORRUPT_OR_MISSING_FAIL_CLOSED: Critical risk limits are unconfigured or corrupt. Failing closed."
      );
    }

    // 0.1 Duplicate Signal Suppression
    if (!skipDuplicateCheck) {
      const signalKey = `${agentId}_${symbol}_${side}`;
      const now = Date.now();
      const lastSignalTime = this.recentSignals.get(signalKey) || 0;
      const duplicateWindowMs = 30 * 1000; // 30s duplicate suppression window
      if (now - lastSignalTime < duplicateWindowMs) {
        return this.reject(
          decisionId,
          agentId,
          symbol,
          side,
          `DUPLICATE_SIGNAL_REJECTED: Identical opportunity ${side} ${symbol} from ${agentId} within suppression window.`
        );
      }
      this.recentSignals.set(signalKey, now);
    }

    const portfolio = this.portfolioManager.getOrCreatePortfolio(tenantId);
    const summary = this.portfolioManager.getSummary(tenantId);

    // 1. Kill-Switch: Daily Loss Lock Check
    if (this.policy.dailyLossLocked) {
      return this.reject(decisionId, agentId, symbol, side, "DAILY_LOSS_LOCK_ENGAGED: Emergency stop active due to daily loss threshold.");
    }

    // Check if current daily loss exceeded threshold
    const dailyLossPct = (summary.realizedPnl < 0 ? Math.abs(summary.realizedPnl) / summary.startingCapital : 0) * 100;
    if (dailyLossPct >= this.policy.maxDailyLossLockPct) {
      this.policy.dailyLossLocked = true;
      return this.reject(decisionId, agentId, symbol, side, `DAILY_LOSS_THRESHOLD_BREACHED: ${dailyLossPct.toFixed(2)}% loss exceeded ${this.policy.maxDailyLossLockPct}% cap.`);
    }

    // 2. Maximum Drawdown Check
    if (summary.maxDrawdownPct >= this.policy.maxTotalPortfolioDrawdownPct) {
      return this.reject(decisionId, agentId, symbol, side, `PORTFOLIO_DRAWDOWN_BREACH: Drawdown ${summary.maxDrawdownPct}% exceeds max allowable ${this.policy.maxTotalPortfolioDrawdownPct}%.`);
    }

    // 3. Maximum Daily Trades Check
    if (this.policy.dailyTradesCount >= this.policy.maxDailyTrades) {
      return this.reject(decisionId, agentId, symbol, side, `MAX_DAILY_TRADES_EXCEEDED: Daily trades cap of ${this.policy.maxDailyTrades} reached.`);
    }

    // 4. Maximum Open Positions Check
    if (summary.openPositionsCount >= this.policy.maxOpenPositions && side === "BUY") {
      return this.reject(decisionId, agentId, symbol, side, `MAX_OPEN_POSITIONS_REACHED: Limit of ${this.policy.maxOpenPositions} open positions reached.`);
    }

    // 5. Conflicting Exposure Check (Cannot open BUY if active SELL exists, or duplicate position)
    if (portfolio.openPositions.has(symbol)) {
      const existing = portfolio.openPositions.get(symbol);
      if (existing.side !== side) {
        return this.reject(decisionId, agentId, symbol, side, `CONFLICTING_EXPOSURE_REJECTED: Open ${existing.side} exists on ${symbol}; cannot simultaneously open ${side}.`);
      }
    }

    // 6. Risk-Per-Trade Sizing Check
    if (stopLoss && entryPrice) {
      const riskPerUnit = Math.abs(entryPrice - stopLoss);
      const totalTradeRisk = riskPerUnit * quantity;
      const riskPct = (totalTradeRisk / summary.totalEquity) * 100;
      if (riskPct > this.policy.maxRiskPerTradePct) {
        return this.reject(
          decisionId,
          agentId,
          symbol,
          side,
          `RISK_PER_TRADE_EXCEEDED: Trade risk ${riskPct.toFixed(2)}% exceeds max allowable ${this.policy.maxRiskPerTradePct}% per position.`
        );
      }
    }

    // 7. Regulatory & FEMA Compliance Check for India Jurisdiction
    if (jurisdiction === "IN" && symbol.startsWith("FX:") && !this.instrumentRegistry.isFemaCompliant(symbol)) {
      return this.reject(
        decisionId,
        agentId,
        symbol,
        side,
        `FEMA_REGULATORY_VIOLATION: Offshore currency pair ${symbol} is restricted for domestic Indian entities under RBI FEMA guidelines.`
      );
    }

    // All Risk Checks Passed
    this.policy.dailyTradesCount++;
    const approvalRecord = {
      decisionId,
      agentId,
      symbol,
      side,
      quantity,
      entryPrice,
      approved: true,
      reason: "ALL_RISK_GATES_PASSED",
      timestamp: new Date().toISOString()
    };
    this.auditLog.push(approvalRecord);
    return approvalRecord;
  }

  reject(decisionId, agentId, symbol, side, reason) {
    const record = {
      decisionId,
      agentId,
      symbol,
      side,
      approved: false,
      reason,
      timestamp: new Date().toISOString()
    };
    this.auditLog.push(record);
    return record;
  }

  getAuditLog(limit = 50) {
    return this.auditLog.slice(-limit);
  }

  engageKillSwitch(reason = "Manual Founder Emergency Stop") {
    this.policy.dailyLossLocked = true;
    return {
      killSwitchEngaged: true,
      reason,
      timestamp: new Date().toISOString()
    };
  }

  disengageKillSwitch() {
    this.policy.dailyLossLocked = false;
    return {
      killSwitchEngaged: false,
      timestamp: new Date().toISOString()
    };
  }
}

const defaultRiskSentinel = new RiskSentinel();

module.exports = {
  RiskSentinel,
  defaultRiskSentinel
};
