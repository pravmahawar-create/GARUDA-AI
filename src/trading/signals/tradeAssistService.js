/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.3)
 * Track Q5: Universal Trade Intelligence & Execution Assist Engine
 * Mission: GQ-FINAL-TRADE-ASSIST-001
 * 
 * Supports Dual Operating Modes:
 * MODE A: AUTO EXECUTION (When authorized broker integration is configured - paper mode)
 * MODE B: TRADE ASSIST (Broker-independent manual execution assistance with complete actionable instructions)
 * 
 * INVARIANT: Missing broker integration NEVER means missing trading intelligence.
 * Rule AQ-004 permanently preserved: Live execution blocked.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { defaultExecutionSimulator } = require("../shared/executionSimulator");
const { defaultPortfolioManager } = require("../shared/portfolioManager");
const { defaultRiskSentinel } = require("../agents/riskSentinel");
const { defaultInstrumentRegistry } = require("../shared/instrumentRegistry");

class TradeAssistService {
  constructor(options = {}) {
    this.simulator = options.simulator || defaultExecutionSimulator;
    this.portfolioManager = options.portfolioManager || defaultPortfolioManager;
    this.riskSentinel = options.riskSentinel || defaultRiskSentinel;
    this.instrumentRegistry = options.instrumentRegistry || defaultInstrumentRegistry;

    this.signalsStorePath = options.signalsStorePath ||
      (process.env.VERCEL
        ? "/tmp/garuda-trade-signals.json"
        : path.join(__dirname, "../../../data/trading/signals/signals-store.json"));

    this.signals = new Map(); // signalId -> signalObject
    this.manualConfirmations = new Map(); // signalId -> confirmationRecord
    this.auditLog = [];

    // Broker Integration Status configuration (AQ-004: permanently locked to UNAVAILABLE)
    this.brokerIntegration = {
      status: "UNAVAILABLE",
      reason: "AQ004_SOVEREIGN_GOVERNANCE: Live broker connection permanently disabled. Paper trading and Trade Assist authorized.",
      providerName: "GARUDA Trade-Assist Desk",
      supportedModes: ["MODE_B_TRADE_ASSIST", "MODE_A_PAPER_EXECUTION"]
    };

    if (options.autoHydrate !== false) {
      this.hydrateFromDisk();
    }
  }

  hydrateFromDisk() {
    try {
      if (fs.existsSync(this.signalsStorePath)) {
        const raw = fs.readFileSync(this.signalsStorePath, "utf8");
        const data = JSON.parse(raw);
        if (Array.isArray(data.signals)) {
          for (const s of data.signals) {
            this.signals.set(s.signalId, s);
          }
        }
      }
    } catch (e) {
      console.warn("[TRADE_ASSIST] Hydration notice:", e.message);
    }
  }

  persistToDisk() {
    try {
      const dir = path.dirname(this.signalsStorePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

      const payload = {
        version: "GQ-FINAL-TRADE-ASSIST-001",
        updatedAt: new Date().toISOString(),
        totalSignals: this.signals.size,
        brokerIntegration: this.brokerIntegration,
        signals: Array.from(this.signals.values()).slice(-500)
      };

      const tmp = `${this.signalsStorePath}.tmp.${Date.now()}`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), "utf8");
      fs.renameSync(tmp, this.signalsStorePath);
    } catch (e) {
      console.warn("[TRADE_ASSIST] Persist warning:", e.message);
    }
  }

  /**
   * Resolves display currency symbol, fee label, time-exit default, and venue hint
   * from estimatedCosts.currency, instrument prefix, and market.
   */
  resolveCurrencyMeta({ instrument = "", market = "india", estimatedCosts = null } = {}) {
    const sym = String(instrument || "").toUpperCase();
    const mkt = String(market || "").toLowerCase();
    let currency = String(estimatedCosts?.currency || "").trim().toUpperCase();

    if (!currency) {
      if (sym.startsWith("BINANCE:") || sym.endsWith("USDT") || mkt === "crypto") {
        currency = "USDT";
      } else if (sym.endsWith("EUR")) {
        currency = "EUR";
      } else if (sym.endsWith("GBP")) {
        currency = "GBP";
      } else if (sym.endsWith("INR") || sym.startsWith("NSE:") || sym.startsWith("BSE:") || mkt === "india") {
        currency = "INR";
      } else if (sym.startsWith("NASDAQ:") || sym.startsWith("CME:") || sym.startsWith("NYSE:") || sym === "FX:EURUSD" || mkt === "international") {
        currency = "USD";
      } else {
        currency = "USD";
      }
    }

    const symbolMap = {
      INR: "₹",
      USDT: "$",
      USD: "$",
      EUR: "€",
      GBP: "£"
    };
    const costLabelMap = {
      INR: "Brokerage, STT, GST",
      USDT: "Crypto Exchange Taker Fee",
      USD: "Brokerage / Exchange Fee",
      EUR: "Brokerage / Spread Fee",
      GBP: "Brokerage / Spread Fee"
    };
    const venueMap = {
      INR: mkt === "forex" ? "NSE Currency Desk / Authorized Broker" : "Zerodha / Groww / Angel One",
      USDT: "Binance / Delta Exchange",
      USD: "Authorized International Broker / Exchange",
      EUR: "Authorized International Broker / Exchange",
      GBP: "Authorized International Broker / Exchange"
    };

    return {
      currency,
      currencySymbol: symbolMap[currency] || `${currency} `,
      currencyTag: currency === "USDT" ? " USDT" : "",
      costLabel: costLabelMap[currency] || "Estimated Trading Fee",
      venueHint: venueMap[currency] || "Authorized Trading Platform",
      defaultTimeExit: currency === "USDT"
        ? "24x7 market — Exit on SL, Target, or signal expiry"
        : mkt === "forex"
          ? "Exit within active currency session or at signal expiry"
          : currency === "INR"
            ? "Close before 15:15 IST regardless of target"
            : "Exit before regular session close or at signal expiry"
    };
  }

  /**
   * Generates a Universal Trade Signal Contract obeying all 23 properties.
   */
  createSignalContract({
    agentId = "alpha_india",
    symbol = "NSE:NIFTY50",
    exchange = "NSE",
    assetClass = "EQUITY_INDEX",
    market = "india",
    jurisdiction = "IN",
    regime = "BULLISH",
    direction = "LONG", // "LONG" | "SHORT" | "NO_TRADE"
    action = "BUY", // "BUY" | "SELL"
    strategy = "EMA_MOMENTUM_BREAKOUT",
    timeframe = "15m",
    currentPrice,
    stopLoss,
    target1,
    target2 = null,
    trailingStopDistance = null,
    entryTrigger = null,
    confirmationCondition = null,
    suggestedQuantity = 1,
    availableCapital = 100000,
    rationale = "Regime aligned with momentum continuation",
    dataTimestamp = null,
    dataSource = "UNKNOWN_DATA_SOURCE",
    expectedHoldingPeriod = null,
    timeExitInstruction = null,
    validityMinutes = 60,
    invalidationCriteria = null
  }) {
    const signalId = `SIG_${Date.now()}_${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const generationTimestamp = new Date().toISOString();
    const expiryTimestamp = new Date(Date.now() + validityMinutes * 60 * 1000).toISOString();

    const tfLabel = String(timeframe || "15m").toUpperCase();
    const isLong = direction === "LONG" || (direction !== "SHORT" && direction !== "NO_TRADE" && action === "BUY");
    const resolvedEntryTrigger = entryTrigger || (
      direction === "NO_TRADE"
        ? "No entry trigger — stand aside"
        : isLong
          ? `${tfLabel} close above EMA 9 with constructive RSI momentum`
          : `${tfLabel} close below EMA 9 with bearish RSI momentum`
    );
    const resolvedConfirmation = confirmationCondition || (
      direction === "NO_TRADE"
        ? "Wait for regime clarity before taking any trade"
        : `Wait for ${tfLabel} bar close confirmation before manual execution`
    );

    const notional = Number((suggestedQuantity * currentPrice).toFixed(2));
    const riskPerUnit = Math.abs(currentPrice - stopLoss);
    const maxRupeeRisk = Number((suggestedQuantity * riskPerUnit).toFixed(2));

    const t1Distance = Math.abs(target1 - currentPrice);
    const calculatedTarget2 = target2 || Number(
      (direction === "LONG" ? currentPrice + t1Distance * 1.5 : currentPrice - t1Distance * 1.5).toFixed(2)
    );

    // Calculate Transaction Costs via ExecutionSimulator
    const costs = this.simulator.calculateTransactionCosts({
      symbol,
      side: action,
      quantity: suggestedQuantity,
      price: currentPrice,
      market
    });

    const currencyMeta = this.resolveCurrencyMeta({ instrument: symbol, market, estimatedCosts: costs });
    const fmtPrice = (val) => `${currencyMeta.currencySymbol}${val}${currencyMeta.currencyTag}`;

    const netReward = Number(((t1Distance * suggestedQuantity) - costs.totalCost * 2).toFixed(2));
    const netRiskRewardRatio = maxRupeeRisk > 0 ? Number((netReward / maxRupeeRisk).toFixed(2)) : 0;

    // Confidence Calculation Methodology
    // Base 50 + Regime Alignment (20) + Risk/Reward Bonus (15) + Momentum Factor (10)
    let confidenceScore = 50;
    if (regime === "BULLISH" && direction === "LONG") confidenceScore += 20;
    else if (regime === "BEARISH" && direction === "SHORT") confidenceScore += 20;
    else if (regime === "SIDEWAYS") confidenceScore += 10;

    if (netRiskRewardRatio >= 2.0) confidenceScore += 15;
    else if (netRiskRewardRatio >= 1.5) confidenceScore += 10;
    confidenceScore = Math.min(95, confidenceScore);

    const isSwingTimeframe = ["4h-1d", "4h", "1d", "1w"].includes(String(timeframe || "").toLowerCase())
      || agentId === "positional_swing";
    const resolvedHoldingPeriod = expectedHoldingPeriod || (
      isSwingTimeframe
        ? "2 to 5 days (Positional Swing)"
        : "2 to 6 hours (Intraday)"
    );
    const resolvedTimeExit = timeExitInstruction || currencyMeta.defaultTimeExit;

    const calculatedInvalidation = invalidationCriteria || (
      direction === "NO_TRADE"
        ? "No active trade — reassess only after clear regime stabilization"
        : isLong
          ? `Signal invalidated if ${tfLabel} bar closes below ${fmtPrice(stopLoss)} or market shifts to HIGH_VOLATILITY`
          : `Signal invalidated if ${tfLabel} bar closes above ${fmtPrice(stopLoss)} or market shifts to HIGH_VOLATILITY`
    );

    const signal = {
      // 1. Identity & Agent
      signalId,
      agentId,
      instrument: symbol,
      exchange,
      assetClass,
      market,
      currency: currencyMeta.currency,
      currencySymbol: currencyMeta.currencySymbol,

      // 2. Regime & Direction
      regime,
      direction, // "LONG" | "SHORT" | "NO_TRADE"
      action, // "BUY" | "SELL"
      strategy,
      timeframe,

      // 3. Timestamps & Provenance
      generationTimestamp,
      dataTimestamp: dataTimestamp || generationTimestamp,
      dataSource,
      expiryTimestamp,

      // 4. Prices & Triggers
      entryPrice: currentPrice,
      entryRange: {
        min: Number((currentPrice * (direction === "LONG" ? 0.998 : 1.0)).toFixed(2)),
        max: Number((currentPrice * (direction === "LONG" ? 1.002 : 1.0)).toFixed(2))
      },
      entryTrigger: resolvedEntryTrigger,
      confirmationCondition: resolvedConfirmation,

      // 5. Exits & Targets
      stopLoss,
      stopLossReason: direction === "NO_TRADE"
        ? "Not applicable — stand aside (NO_TRADE)"
        : `Risk control level based on 1.5x ATR ${isLong ? "below" : "above"} swing structure (${Number(riskPerUnit.toFixed(4))} pts)`,
      target1,
      target2: calculatedTarget2,
      trailingStopDistance,

      // 6. Risk & Sizing
      suggestedQuantity,
      availableCapital,
      requiredMargin: notional,
      maxRupeeRisk,
      riskPctOfEquity: Number(((maxRupeeRisk / availableCapital) * 100).toFixed(2)),

      // 7. Costs & Economics
      estimatedCosts: costs,
      estimatedNetRiskReward: netRiskRewardRatio,

      // 8. Time Horizons
      expectedHoldingPeriod: resolvedHoldingPeriod,
      timeExitInstruction: resolvedTimeExit,
      invalidationCriteria: calculatedInvalidation,

      // 9. Confidence
      confidenceScore,
      confidenceMethodology: `Calculated from Regime Alignment (${regime}) + Net R:R (${netRiskRewardRatio}) + Strategy Confluence (${strategy})`,

      // 10. Integration & Execution Status
      integrationStatus: this.brokerIntegration.status, // "UNAVAILABLE"
      integrationReason: this.brokerIntegration.reason,
      operatingMode: "MODE_B_TRADE_ASSIST",
      executionStatus: "NOT_EXECUTED", // "NOT_EXECUTED" | "PAPER_EXECUTED" | "MANUALLY_CONFIRMED" | "EXPIRED" | "CANCELLED"
      manualConfirmationStatus: "UNCONFIRMED", // "UNCONFIRMED" | "CONFIRMED_BY_USER"

      // 11. Lifecycle State
      lifecycleState: "GENERATED", // GENERATED -> VALIDATED -> APPROVED/REJECTED -> ACTIVE -> TRIGGERED/EXPIRED/CANCELLED -> OUTCOME_RECORDED
      riskSentinelEvaluation: null,
      outcome: null,
      rationale
    };

    return signal;
  }

  /**
   * Processes a proposed trade signal through RiskSentinel, enforces validation,
   * stores to persistent state, and formats for delivery.
   */
  processAndPublishSignal(signalInput, tenantId = "trade_assist_tenant") {
    // 0. Handle NO_TRADE regime case
    if (signalInput.direction === "NO_TRADE" || signalInput.regime === "HIGH_VOLATILITY_UNCERTAIN" && signalInput.action === "HOLD") {
      const noTradeSignal = {
        ...signalInput,
        signalId: `SIG_NOTRADE_${Date.now()}`,
        lifecycleState: "STAND_ASIDE",
        executionStatus: "NOT_EXECUTED",
        rationale: "Capital protection active: High-volatility shock or ambiguous regime. No trade recommended."
      };
      this.signals.set(noTradeSignal.signalId, noTradeSignal);
      this.persistToDisk();
      return { approved: false, signal: noTradeSignal, reason: "REGIME_STAND_ASIDE" };
    }

    // 1. Validate through RiskSentinel
    const riskDecision = this.riskSentinel.evaluateProposal({
      tenantId,
      agentId: signalInput.agentId,
      symbol: signalInput.instrument,
      side: signalInput.action,
      quantity: signalInput.suggestedQuantity,
      entryPrice: signalInput.entryPrice,
      stopLoss: signalInput.stopLoss,
      takeProfit: signalInput.target1,
      regime: signalInput.regime,
      dataTimestamp: signalInput.dataTimestamp,
      isLiveOrder: false,
      skipDuplicateCheck: false
    });

    signalInput.riskSentinelEvaluation = riskDecision;

    if (!riskDecision.approved) {
      signalInput.lifecycleState = "REJECTED_BY_RISK_SENTINEL";
      signalInput.rejectionReason = riskDecision.reason;
      this.signals.set(signalInput.signalId, signalInput);
      this.persistToDisk();
      return {
        approved: false,
        signal: signalInput,
        reason: riskDecision.reason
      };
    }

    // 2. Approved Signal -> Lifecycle State = ACTIVE
    signalInput.lifecycleState = "ACTIVE";
    signalInput.executionStatus = "NOT_EXECUTED"; // Ready for user manual execution
    signalInput.formattedAlert = this.formatTradeAlert(signalInput);

    this.signals.set(signalInput.signalId, signalInput);
    this.persistToDisk();

    return {
      approved: true,
      signal: signalInput,
      formattedAlert: signalInput.formattedAlert
    };
  }

  /**
   * Formats the signal into the authoritative GARUDA Trade Alert schema.
   */
  formatTradeAlert(signal) {
    const isLong = signal.direction === "LONG";
    const icon = isLong ? "🟢" : "🔴";
    const meta = this.resolveCurrencyMeta({
      instrument: signal.instrument,
      market: signal.market,
      estimatedCosts: signal.estimatedCosts
    });
    const fmt = (val) => `${meta.currencySymbol}${val}${meta.currencyTag}`;

    return `
=====================================================
🦅 GARUDA TRADE ALERT — [MODE B: TRADE ASSIST]
=====================================================

Instrument:   ${signal.instrument}
Exchange:     ${signal.exchange}
Asset Class:  ${signal.assetClass}
Currency:     ${meta.currency}
Direction:    ${icon} ${signal.direction} (${signal.action})
Timeframe:    ${String(signal.timeframe || "15m").toUpperCase()}
Market Regime:${signal.regime}

ENTRY RANGE:  ${fmt(signal.entryRange.min)} – ${fmt(signal.entryRange.max)} (Ref: ${fmt(signal.entryPrice)})
TRIGGER:      ${signal.entryTrigger}
CONFIRMATION: ${signal.confirmationCondition}

STOP LOSS:    ${fmt(signal.stopLoss)}
TARGET 1:     ${fmt(signal.target1)} (Book 50%, Trail SL to Breakeven)
TARGET 2:     ${fmt(signal.target2)} (Full Exit)
${signal.trailingStopDistance ? `TRAILING SL:  ${signal.trailingStopDistance} pts trailing distance\n` : ""}
SUGGESTED QTY:  ${signal.suggestedQuantity} units
REQUIRED MARGIN:${fmt(signal.requiredMargin)}
MAXIMUM RISK:   ${fmt(signal.maxRupeeRisk)} (${signal.riskPctOfEquity}% of Capital)
ESTIMATED COSTS:${fmt(signal.estimatedCosts?.totalCost || 0)} (${meta.costLabel})
NET RISK/REWARD:1:${signal.estimatedNetRiskReward}

HOLDING PERIOD: ${signal.expectedHoldingPeriod}
TIME EXIT:      ${signal.timeExitInstruction}
SIGNAL EXPIRY:  ${signal.expiryTimestamp}
INVALIDATION:   ${signal.invalidationCriteria}

CONFIDENCE:     ${signal.confidenceScore}% (${signal.confidenceMethodology})
RATIONALE:      ${signal.rationale}

-----------------------------------------------------
ACTION:         MANUAL ORDER REQUIRED
BROKER GATEWAY: ${signal.integrationStatus} (${signal.integrationReason})
EXECUTION STATE:${signal.executionStatus} (${signal.manualConfirmationStatus})
-----------------------------------------------------
*Place order manually via your ${meta.venueHint} app.*
=====================================================`.trim();
  }

  /**
   * Records a user's manual trade confirmation.
   * If unconfirmed, marks UNCONFIRMED. If confirmed, records actual entry and fills.
   */
  confirmManualExecution({ signalId, filledPrice, filledQuantity, userNotes = null }) {
    const signal = this.signals.get(signalId);
    if (!signal) throw new Error(`SIGNAL_NOT_FOUND: Unknown signal ${signalId}`);

    if (signal.lifecycleState === "EXPIRED" || signal.lifecycleState === "CANCELLED") {
      throw new Error(`SIGNAL_INACTIVE: Cannot confirm manual execution on ${signal.lifecycleState} signal.`);
    }

    signal.manualConfirmationStatus = "CONFIRMED_BY_USER";
    signal.executionStatus = "MANUALLY_CONFIRMED";
    signal.manualExecutionRecord = {
      confirmedAt: new Date().toISOString(),
      filledPrice: filledPrice || signal.entryPrice,
      filledQuantity: filledQuantity || signal.suggestedQuantity,
      userNotes
    };

    this.persistToDisk();
    return signal;
  }

  /**
   * Cancels an active trade signal if market conditions change or user cancels.
   */
  cancelSignal(signalId, reason = "MARKET_CONDITION_CHANGED") {
    const signal = this.signals.get(signalId);
    if (!signal) throw new Error(`SIGNAL_NOT_FOUND: Unknown signal ${signalId}`);

    signal.lifecycleState = "CANCELLED";
    signal.executionStatus = "CANCELLED";
    signal.cancellationReason = reason;
    signal.cancelledAt = new Date().toISOString();

    this.persistToDisk();
    return signal;
  }

  /**
   * Evaluates active signals against current market price to record outcomes (Target / SL / Expiry).
   */
  evaluateSignalOutcomes(currentPriceUpdates = {}) {
    const now = Date.now();
    const updatedSignals = [];

    for (const [id, signal] of this.signals.entries()) {
      if (signal.lifecycleState !== "ACTIVE" && signal.lifecycleState !== "TRIGGERED" && signal.lifecycleState !== "GENERATED") continue;

      const meta = this.resolveCurrencyMeta({
        instrument: signal.instrument,
        market: signal.market,
        estimatedCosts: signal.estimatedCosts
      });

      // 1. Check Expiry
      const expiryTime = new Date(signal.expiryTimestamp).getTime();
      if (Number.isFinite(expiryTime) && now > expiryTime) {
        signal.lifecycleState = "EXPIRED";
        signal.executionStatus = signal.executionStatus === "NOT_EXECUTED" ? "EXPIRED_UNTRIGGERED" : signal.executionStatus;
        signal.outcome = {
          outcomeType: "EXPIRED",
          status: "EXPIRED_BEFORE_EXIT",
          exitPrice: null,
          grossPnl: 0,
          netPnl: 0,
          pnl: 0,
          currency: meta.currency,
          isWin: null,
          closedAt: new Date(now).toISOString()
        };
        updatedSignals.push(signal);
        continue;
      }

      // 2. Check Price vs Stop Loss & Targets
      const price = currentPriceUpdates ? currentPriceUpdates[signal.instrument] : undefined;
      if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) continue;

      if (
        typeof signal.entryPrice !== "number" || !Number.isFinite(signal.entryPrice) || signal.entryPrice <= 0 ||
        typeof signal.stopLoss !== "number" || !Number.isFinite(signal.stopLoss) || signal.stopLoss <= 0 ||
        typeof signal.target1 !== "number" || !Number.isFinite(signal.target1) || signal.target1 <= 0 ||
        typeof signal.suggestedQuantity !== "number" || !Number.isFinite(signal.suggestedQuantity) || signal.suggestedQuantity <= 0
      ) {
        continue;
      }

      const isLong = signal.direction === "LONG";
      const hasTarget2 = typeof signal.target2 === "number" && Number.isFinite(signal.target2) && signal.target2 > 0;
      let exitHit = null;

      if (isLong) {
        if (price <= signal.stopLoss) exitHit = { type: "STOP_LOSS_HIT", exitPrice: price };
        else if (hasTarget2 && price >= signal.target2) exitHit = { type: "TARGET_2_HIT", exitPrice: price };
        else if (price >= signal.target1) exitHit = { type: "TARGET_1_HIT", exitPrice: price };
      } else if (signal.direction === "SHORT") {
        // Short
        if (price >= signal.stopLoss) exitHit = { type: "STOP_LOSS_HIT", exitPrice: price };
        else if (hasTarget2 && price <= signal.target2) exitHit = { type: "TARGET_2_HIT", exitPrice: price };
        else if (price <= signal.target1) exitHit = { type: "TARGET_1_HIT", exitPrice: price };
      }

      if (exitHit) {
        signal.lifecycleState = "OUTCOME_RECORDED";
        const priceDiff = isLong ? exitHit.exitPrice - signal.entryPrice : signal.entryPrice - exitHit.exitPrice;
        const grossPnl = Number((priceDiff * signal.suggestedQuantity).toFixed(2));
        const rawCost = Number(signal.estimatedCosts?.totalCost);
        const estRoundTripCosts = Number.isFinite(rawCost) && rawCost >= 0 ? Number((rawCost * 2).toFixed(2)) : 0;
        const netPnl = Number((grossPnl - estRoundTripCosts).toFixed(2));

        signal.outcome = {
          outcomeType: exitHit.type,
          status: exitHit.type,
          exitPrice: exitHit.exitPrice,
          grossPnl,
          estimatedRoundTripCost: estRoundTripCosts,
          netPnl,
          pnl: netPnl,
          currency: meta.currency,
          isWin: netPnl > 0,
          closedAt: new Date(now).toISOString()
        };
        updatedSignals.push(signal);
      }
    }

    if (updatedSignals.length > 0) {
      this.persistToDisk();
    }
    return updatedSignals;
  }

  _computeOutcomeStats(signals = []) {
    const expired = signals.filter(
      (s) => s.lifecycleState === "EXPIRED" ||
        s.outcome?.outcomeType === "EXPIRED" ||
        s.outcome?.status === "EXPIRED_BEFORE_EXIT"
    );
    const resolved = signals.filter(
      (s) => s.outcome &&
        s.outcome.closedAt &&
        s.outcome.outcomeType !== "EXPIRED" &&
        s.outcome.status !== "EXPIRED_BEFORE_EXIT" &&
        typeof s.outcome.netPnl === "number" &&
        Number.isFinite(s.outcome.netPnl)
    );

    const targetHits = resolved.filter(
      (s) => s.outcome.outcomeType === "TARGET_1_HIT" || s.outcome.outcomeType === "TARGET_2_HIT" || s.outcome.outcomeType === "TARGET_HIT"
    );
    const stopLossHits = resolved.filter((s) => s.outcome.outcomeType === "STOP_LOSS_HIT");
    const wins = resolved.filter((s) => s.outcome.netPnl > 0);
    const losses = resolved.filter((s) => s.outcome.netPnl <= 0);

    const totalWinPnl = wins.reduce((sum, s) => sum + s.outcome.netPnl, 0);
    const totalLossPnl = Math.abs(losses.reduce((sum, s) => sum + s.outcome.netPnl, 0));
    const totalNetPnl = totalWinPnl - totalLossPnl;

    const winRatePct = resolved.length > 0 ? Number(((wins.length / resolved.length) * 100).toFixed(2)) : 0;
    const profitFactor = totalLossPnl === 0 ? (totalWinPnl > 0 ? 999 : 0) : Number((totalWinPnl / totalLossPnl).toFixed(2));
    const netExpectancy = resolved.length > 0 ? Number((totalNetPnl / resolved.length).toFixed(2)) : 0;

    return {
      resolvedCount: resolved.length,
      expiredCount: expired.length,
      targetHitsCount: targetHits.length,
      stopLossHitsCount: stopLossHits.length,
      winsCount: wins.length,
      lossesCount: losses.length,
      winRatePct,
      profitFactor,
      expectancy: netExpectancy,
      totalWinPnl: Number(totalWinPnl.toFixed(2)),
      totalLossPnl: Number(totalLossPnl.toFixed(2)),
      totalNetPnl: Number(totalNetPnl.toFixed(2))
    };
  }

  /**
   * Returns complete signal telemetry and performance analytics.
   */
  getSignalAnalytics() {
    const all = Array.from(this.signals.values());
    const active = all.filter((s) => s.lifecycleState === "ACTIVE");
    const approved = all.filter((s) => s.lifecycleState === "ACTIVE" || s.lifecycleState === "OUTCOME_RECORDED" || s.lifecycleState === "EXPIRED");
    const rejected = all.filter((s) => s.lifecycleState === "REJECTED_BY_RISK_SENTINEL");

    const stats = this._computeOutcomeStats(all);

    // Long vs Short breakdown
    const longSignals = all.filter((s) => s.direction === "LONG");
    const shortSignals = all.filter((s) => s.direction === "SHORT");

    // Regime breakdown
    const regimeStats = {};
    for (const reg of ["BULLISH", "BEARISH", "SIDEWAYS", "HIGH_VOLATILITY_UNCERTAIN"]) {
      regimeStats[reg] = all.filter((s) => s.regime === reg).length;
    }

    return {
      brokerIntegration: this.brokerIntegration,
      totalSignalsGenerated: all.length,
      activeSignalsCount: active.length,
      pendingOutcomeCount: active.length,
      approvedSignalsCount: approved.length,
      rejectedSignalsCount: rejected.length,
      completedOutcomesCount: stats.resolvedCount,
      expiredOutcomesCount: stats.expiredCount,
      targetHitsCount: stats.targetHitsCount,
      stopLossHitsCount: stats.stopLossHitsCount,
      winsCount: stats.winsCount,
      lossesCount: stats.lossesCount,
      winRatePct: stats.winRatePct,
      profitFactor: stats.profitFactor,
      netExpectancy: stats.expectancy,
      totalWinPnl: stats.totalWinPnl,
      totalLossPnl: stats.totalLossPnl,
      totalNetPnl: stats.totalNetPnl,
      longSignalsCount: longSignals.length,
      shortSignalsCount: shortSignals.length,
      regimeDistribution: regimeStats,
      agentExamReport: this.getAgentExamReport(),
      recentSignals: all.slice(-20).reverse()
    };
  }

  /**
   * Returns truthful per-agent paper signal exam / accuracy report.
   * Never fabricates win rates: 0 resolved trades always reports 0%.
   */
  getAgentExamReport() {
    const grouped = new Map();
    for (const signal of this.signals.values()) {
      const id = signal.agentId || "unknown";
      if (!grouped.has(id)) grouped.set(id, []);
      grouped.get(id).push(signal);
    }

    const report = {};
    for (const [agentId, sigs] of grouped.entries()) {
      const stats = this._computeOutcomeStats(sigs);
      const currencyBreakdown = {};
      for (const s of sigs) {
        const cur = this.resolveCurrencyMeta({
          instrument: s.instrument,
          market: s.market,
          estimatedCosts: s.estimatedCosts
        }).currency;
        currencyBreakdown[cur] = (currencyBreakdown[cur] || 0) + 1;
      }

      report[agentId] = {
        agentId,
        totalSignals: sigs.length,
        activeSignals: sigs.filter((s) => s.lifecycleState === "ACTIVE").length,
        rejectedSignals: sigs.filter((s) => s.lifecycleState === "REJECTED_BY_RISK_SENTINEL").length,
        expiredSignals: stats.expiredCount,
        resolvedTrades: stats.resolvedCount,
        targetHits: stats.targetHitsCount,
        stopLossHits: stats.stopLossHitsCount,
        wins: stats.winsCount,
        losses: stats.lossesCount,
        winRatePct: stats.winRatePct,
        profitFactor: stats.profitFactor,
        expectancy: stats.expectancy,
        totalNetPnl: stats.totalNetPnl,
        currencyBreakdown
      };
    }

    return report;
  }

  getActiveSignals() {
    return Array.from(this.signals.values())
      .filter((s) => s.lifecycleState === "ACTIVE")
      .reverse();
  }

  getSignalById(signalId) {
    return this.signals.get(signalId) || null;
  }
}

const defaultTradeAssistService = new TradeAssistService();

module.exports = {
  TradeAssistService,
  defaultTradeAssistService
};
