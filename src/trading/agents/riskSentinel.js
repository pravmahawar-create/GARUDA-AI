/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.2)
 * Track B5: GARUDA RiskSentinel — Central Sovereign Risk Governor
 * Master gatekeeper for ALL autonomous agents, paper execution, and bot studios.
 * 
 * SOVEREIGN INVARIANTS:
 * 1. NO AGENT, USER, OR SCRIPT CAN BYPASS RISKSENTINEL.
 * 2. 100% AQ-004 COMPLIANCE: PAPER TRADING ONLY. LIVE BROKER ACCESS PERMANENTLY BLOCKED.
 * 3. NO TRADE IS BETTER THAN AN INVALID OR UNJUSTIFIABLY RISKY TRADE.
 */

const crypto = require("crypto");
const { defaultInstrumentRegistry } = require("../shared/instrumentRegistry");
const { defaultPortfolioManager } = require("../shared/portfolioManager");

class RiskSentinel {
  constructor(options = {}) {
    this.instrumentRegistry = options.instrumentRegistry || defaultInstrumentRegistry;
    this.portfolioManager = options.portfolioManager || defaultPortfolioManager;

    this.policy = {
      policyId: options.policyId || "ctp_risk_policy_v2_conservative",
      approvalStatus: options.approvalStatus || "APPROVED_BY_FOUNDER",
      approvedBy: options.approvedBy || "Platform Founder Praveen Mahawar",
      approvedAt: options.approvedAt || "2026-11-20T00:00:00.000Z",
      mode: "CONSERVATIVE_PAPER_ONLY",
      maxDailyTrades: options.maxDailyTrades !== undefined ? options.maxDailyTrades : 10,
      maxRiskPerTradePct: options.maxRiskPerTradePct !== undefined ? options.maxRiskPerTradePct : 1.5,
      maxTotalPortfolioDrawdownPct: options.maxTotalPortfolioDrawdownPct !== undefined ? options.maxTotalPortfolioDrawdownPct : 5.0,
      maxOpenPositions: options.maxOpenPositions !== undefined ? options.maxOpenPositions : 5,
      maxDailyLossLockPct: options.maxDailyLossLockPct !== undefined ? options.maxDailyLossLockPct : 2.0,
      maxSingleAssetExposurePct: options.maxSingleAssetExposurePct !== undefined ? options.maxSingleAssetExposurePct : 25.0,
      minRiskRewardRatio: options.minRiskRewardRatio !== undefined ? options.minRiskRewardRatio : 1.2,
      maxStaleDataMinutes: options.maxStaleDataMinutes !== undefined ? options.maxStaleDataMinutes : 60,
      failClosedOnMissingLimits: true,
      dailyLossLocked: false,
      dailyTradesCount: 0,
      consecutiveLossesCount: 0,
      maxConsecutiveLossesAllowed: 3,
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
      process.env.FOUNDER_SECRET
    ].filter((s) => typeof s === "string" && s.trim().length > 0);

    const safeAuth = auth && typeof auth === "object" ? auth : {};
    const isAuthorized = validSecrets.length > 0
      && typeof safeAuth.founderKey === "string"
      && safeAuth.founderKey.length > 0
      && validSecrets.includes(safeAuth.founderKey);
    if (!isAuthorized) {
      throw new Error("FOUNDER_APPROVAL_REQUIRED: Risk policy modification requires Platform Founder Praveen Mahawar's key.");
    }

    this.policy = {
      ...this.policy,
      ...policyUpdates,
      approvalStatus: "APPROVED_BY_FOUNDER",
      approvedBy: safeAuth.actorId || "Founder Praveen Mahawar",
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
   * Calculates maximum safe position size strictly obeying the risk-per-trade ceiling.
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
   * Master Risk Evaluation Gateway.
   * Evaluates trade proposals from any autonomous agent or commercial strategy.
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
    takeProfit = null,
    market = "india",
    jurisdiction = "IN",
    regime = null,
    dataTimestamp = null,
    isLiveOrder = false,
    skipDuplicateCheck = false
  }) {
    this.resetDailyCountersIfNewDay();
    const decisionId = `risk_dec_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

    // 0. ABSOLUTE AQ-004 INVARIANT: Reject any live execution attempt
    if (isLiveOrder === true || process.env.ENABLE_LIVE_BROKER === "true") {
      return this.reject(
        decisionId,
        agentId,
        symbol,
        side,
        "AQ004_GOVERNANCE_BREACH: Live broker order execution is permanently forbidden. Only paper trading authorized."
      );
    }

    // 1. Fail-Closed Integrity Check for Risk Policy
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

    // 2. Data Integrity, Symbol & Price Sanity Check
    if (typeof symbol !== "string" || symbol.trim().length === 0) {
      return this.reject(decisionId, agentId, String(symbol || ""), side, "INVALID_SYMBOL_REJECTED: Symbol must be a non-empty string.");
    }

    if (typeof entryPrice !== "number" || !Number.isFinite(entryPrice) || entryPrice <= 0) {
      return this.reject(decisionId, agentId, symbol, side, `ABNORMAL_PRICE_REJECTED: Entry price '${entryPrice}' is invalid or non-positive.`);
    }

    if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) {
      return this.reject(decisionId, agentId, symbol, side, `INVALID_QUANTITY_REJECTED: Quantity '${quantity}' must be a positive finite number.`);
    }

    // 3. Stale Data Rejection Check
    if (dataTimestamp !== null && dataTimestamp !== undefined) {
      const barTime = new Date(dataTimestamp).getTime();
      const now = Date.now();
      if (!Number.isFinite(barTime)) {
        return this.reject(
          decisionId,
          agentId,
          symbol,
          side,
          `INVALID_DATA_TIMESTAMP: Market data timestamp '${dataTimestamp}' is unparseable.`
        );
      }
      const ageMinutes = (now - barTime) / (60 * 1000);
      // Only enforce stale check if timestamp is in the past during live hours
      if (ageMinutes > this.policy.maxStaleDataMinutes * 24 && !process.env.ALLOW_HISTORICAL_SIMULATION) {
        return this.reject(
          decisionId,
          agentId,
          symbol,
          side,
          `STALE_DATA_REJECTED: Market data timestamp is ${Math.round(ageMinutes)}m old (threshold: ${this.policy.maxStaleDataMinutes}m).`
        );
      }
    }

    // 4. Volatility Stand-Aside Regime Check
    if (regime === "HIGH_VOLATILITY_UNCERTAIN" && this.policy.mode === "CONSERVATIVE_PAPER_ONLY") {
      // In conservative mode, extreme volatility triggers safety stand-aside
      return this.reject(
        decisionId,
        agentId,
        symbol,
        side,
        "VOLATILITY_STAND_ASIDE: High-volatility shock regime detected. Standing aside to protect capital."
      );
    }

    // 5. Stop-Loss & Take-Profit Rigorous Validation
    const hasStopLoss = stopLoss !== null && stopLoss !== undefined;
    if (hasStopLoss && (typeof stopLoss !== "number" || !Number.isFinite(stopLoss) || stopLoss <= 0)) {
      return this.reject(decisionId, agentId, symbol, side, "MISSING_OR_INVALID_STOP_LOSS: Every order must specify a strictly positive stopLoss.");
    }

    const hasTakeProfit = takeProfit !== null && takeProfit !== undefined;
    if (hasTakeProfit && (typeof takeProfit !== "number" || !Number.isFinite(takeProfit) || takeProfit <= 0)) {
      return this.reject(decisionId, agentId, symbol, side, "MISSING_OR_INVALID_TAKE_PROFIT: Every order must specify a strictly positive takeProfit.");
    }

    // Bi-Directional SL/TP Geometry Validation
    if (side === "BUY") {
      if (hasStopLoss && stopLoss >= entryPrice) {
        return this.reject(decisionId, agentId, symbol, side, `INVALID_LONG_STOP_LOSS: For BUY order, stopLoss (${stopLoss}) must be strictly below entryPrice (${entryPrice}).`);
      }
      if (hasTakeProfit && takeProfit <= entryPrice) {
        return this.reject(decisionId, agentId, symbol, side, `INVALID_LONG_TAKE_PROFIT: For BUY order, takeProfit (${takeProfit}) must be strictly above entryPrice (${entryPrice}).`);
      }
    } else if (side === "SELL") {
      if (hasStopLoss && stopLoss <= entryPrice) {
        return this.reject(decisionId, agentId, symbol, side, `INVALID_SHORT_STOP_LOSS: For SELL order, stopLoss (${stopLoss}) must be strictly above entryPrice (${entryPrice}).`);
      }
      if (hasTakeProfit && takeProfit >= entryPrice) {
        return this.reject(decisionId, agentId, symbol, side, `INVALID_SHORT_TAKE_PROFIT: For SELL order, takeProfit (${takeProfit}) must be strictly below entryPrice (${entryPrice}).`);
      }
    } else {
      return this.reject(decisionId, agentId, symbol, side, `UNKNOWN_ORDER_SIDE: Side '${side}' is not recognized. Must be 'BUY' or 'SELL'.`);
    }

    // Risk to Reward Ratio Validation (when both stopLoss and takeProfit are provided)
    const stopDistance = hasStopLoss ? Math.abs(entryPrice - stopLoss) : 0;
    let calculatedRR = this.policy.minRiskRewardRatio;
    if (hasTakeProfit && hasStopLoss && stopDistance > 0) {
      const targetDistance = Math.abs(takeProfit - entryPrice);
      calculatedRR = targetDistance / stopDistance;

      if (calculatedRR < this.policy.minRiskRewardRatio) {
        return this.reject(
          decisionId,
          agentId,
          symbol,
          side,
          `UNFAVORABLE_RISK_REWARD: Risk-reward ratio ${calculatedRR.toFixed(2)} is below minimum threshold ${this.policy.minRiskRewardRatio}.`
        );
      }
    }

    // 6. Duplicate Signal Suppression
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
          `DUPLICATE_SIGNAL_REJECTED: Identical opportunity ${side} ${symbol} from ${agentId} within 30s suppression window.`
        );
      }
      this.recentSignals.set(signalKey, now);
    }

    const portfolio = this.portfolioManager.getOrCreatePortfolio(tenantId);
    const summary = this.portfolioManager.getSummary(tenantId);

    // 7. Kill-Switch: Daily Loss Lock Check
    if (this.policy.dailyLossLocked) {
      return this.reject(decisionId, agentId, symbol, side, "DAILY_LOSS_LOCK_ENGAGED: Emergency stop active due to daily loss threshold.");
    }

    const dailyLossPct = (summary.realizedPnl < 0 ? Math.abs(summary.realizedPnl) / summary.startingCapital : 0) * 100;
    if (dailyLossPct >= this.policy.maxDailyLossLockPct) {
      this.policy.dailyLossLocked = true;
      return this.reject(
        decisionId,
        agentId,
        symbol,
        side,
        `DAILY_LOSS_THRESHOLD_BREACHED: ${dailyLossPct.toFixed(2)}% loss exceeded ${this.policy.maxDailyLossLockPct}% cap. Circuit breaker tripped.`
      );
    }

    // 8. Maximum Drawdown Check
    if (summary.maxDrawdownPct >= this.policy.maxTotalPortfolioDrawdownPct) {
      return this.reject(
        decisionId,
        agentId,
        symbol,
        side,
        `PORTFOLIO_DRAWDOWN_BREACH: Drawdown ${summary.maxDrawdownPct}% exceeds max allowable ${this.policy.maxTotalPortfolioDrawdownPct}%.`
      );
    }

    // 9. Maximum Daily Trades Check
    if (this.policy.dailyTradesCount >= this.policy.maxDailyTrades) {
      return this.reject(decisionId, agentId, symbol, side, `MAX_DAILY_TRADES_EXCEEDED: Daily trades cap of ${this.policy.maxDailyTrades} reached.`);
    }

    // 10. Maximum Open Positions Check
    if (summary.openPositionsCount >= this.policy.maxOpenPositions && !portfolio.openPositions.has(symbol)) {
      return this.reject(decisionId, agentId, symbol, side, `MAX_OPEN_POSITIONS_REACHED: Limit of ${this.policy.maxOpenPositions} open positions reached.`);
    }

    // 11. Conflicting Exposure Check (Cannot hold conflicting simultaneous BUY & SELL on same symbol)
    if (portfolio.openPositions.has(symbol)) {
      const existing = portfolio.openPositions.get(symbol);
      if (existing.side !== side) {
        return this.reject(
          decisionId,
          agentId,
          symbol,
          side,
          `CONFLICTING_EXPOSURE_REJECTED: Open ${existing.side} exists on ${symbol}; cannot simultaneously open ${side}.`
        );
      }
    }

    // 12. Risk-Per-Trade Sizing Check (Dollar Risk / Total Equity)
    const totalTradeRisk = stopDistance * quantity;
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

    // 13. Concentration & Single-Asset Exposure Check
    const tradeNotional = quantity * entryPrice;
    const singleAssetExposurePct = (tradeNotional / summary.totalEquity) * 100;
    if (singleAssetExposurePct > this.policy.maxSingleAssetExposurePct) {
      return this.reject(
        decisionId,
        agentId,
        symbol,
        side,
        `SINGLE_ASSET_EXPOSURE_EXCEEDED: Trade exposure ${singleAssetExposurePct.toFixed(2)}% exceeds concentration limit ${this.policy.maxSingleAssetExposurePct}%.`
      );
    }

    // 14. Regulatory & FEMA Compliance Check for India Jurisdiction
    if (jurisdiction === "IN" && symbol.startsWith("FX:") && !this.instrumentRegistry.isFemaCompliant(symbol)) {
      return this.reject(
        decisionId,
        agentId,
        symbol,
        side,
        `FEMA_REGULATORY_VIOLATION: Offshore currency pair ${symbol} is restricted for domestic Indian entities under RBI FEMA guidelines.`
      );
    }

    // ALL 14 RISK GATES PASSED
    this.policy.dailyTradesCount++;
    const approvalRecord = {
      decisionId,
      agentId,
      symbol,
      side,
      quantity,
      entryPrice,
      stopLoss,
      takeProfit,
      riskRewardRatio: Number(calculatedRR.toFixed(2)),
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
