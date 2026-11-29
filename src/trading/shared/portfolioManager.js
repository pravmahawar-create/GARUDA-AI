/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Portfolio & Position State Manager
 * Tracks multi-tenant and agent cash balances, open positions, margin allocation, and P&L
 */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

class PortfolioManager {
  constructor(options = {}) {
    this.portfolios = new Map(); // tenantId -> portfolioState
    this.defaultInitialCapital = options.initialCapital || 1000000; // ₹10,00,000 default
    this.seenIdempotencyKeys = new Set();
    this.storePath =
      options.storePath ||
      (process.env.VERCEL
        ? "/tmp/ctp-portfolio-state.json"
        : path.join(__dirname, "../../../data/trading/ctp-portfolio-state.json"));

    if (options.autoHydrate !== false) {
      this.hydrateFromDisk();
    }
  }

  hydrateFromDisk() {
    try {
      if (fs.existsSync(this.storePath)) {
        const raw = fs.readFileSync(this.storePath, "utf8");
        const data = JSON.parse(raw);
        if (data && typeof data === "object") {
          if (Array.isArray(data.seenIdempotencyKeys)) {
            this.seenIdempotencyKeys = new Set(data.seenIdempotencyKeys);
          }
          if (Array.isArray(data.portfolios)) {
            for (const p of data.portfolios) {
              const openPositionsMap = new Map();
              if (Array.isArray(p.openPositions)) {
                for (const pos of p.openPositions) {
                  openPositionsMap.set(pos.symbol, pos);
                }
              }
              this.portfolios.set(p.tenantId, {
                ...p,
                openPositions: openPositionsMap,
                closedTrades: Array.isArray(p.closedTrades) ? p.closedTrades : []
              });
            }
          }
        }
      }
    } catch (err) {
      console.warn("[PORTFOLIO_MANAGER] Hydration warning:", err.message);
    }
  }

  persistToDisk() {
    try {
      const dir = path.dirname(this.storePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      const serializedPortfolios = [];
      for (const [tenantId, p] of this.portfolios.entries()) {
        serializedPortfolios.push({
          tenantId: p.tenantId,
          startingCapital: p.startingCapital,
          cashBalance: p.cashBalance,
          allocatedMargin: p.allocatedMargin,
          realizedPnl: p.realizedPnl,
          unrealizedPnl: p.unrealizedPnl,
          totalCommissions: p.totalCommissions,
          highWaterMark: p.highWaterMark,
          maxDrawdownPct: p.maxDrawdownPct,
          openPositions: Array.from(p.openPositions.values()),
          closedTrades: p.closedTrades.slice(-200) // keep last 200 trades
        });
      }

      const payload = {
        version: "CTP-02.1-PORTFOLIO-SNAPSHOT",
        updatedAt: new Date().toISOString(),
        seenIdempotencyKeys: Array.from(this.seenIdempotencyKeys).slice(-500),
        portfolios: serializedPortfolios
      };

      const tmpPath = `${this.storePath}.tmp.${Date.now()}`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), "utf8");
      fs.renameSync(tmpPath, this.storePath);
    } catch (err) {
      console.warn("[PORTFOLIO_MANAGER] Persistence warning:", err.message);
    }
  }

  clearAll() {
    this.portfolios.clear();
    this.seenIdempotencyKeys.clear();
    try {
      if (fs.existsSync(this.storePath)) {
        fs.unlinkSync(this.storePath);
      }
    } catch (e) {}
  }

  deposit({ tenantId = "internal_agent", amount }) {
    if (!amount || amount <= 0) throw new Error("INVALID_DEPOSIT_AMOUNT");
    const portfolio = this.getOrCreatePortfolio(tenantId);
    portfolio.cashBalance = Number((portfolio.cashBalance + amount).toFixed(2));
    portfolio.startingCapital = Number((portfolio.startingCapital + amount).toFixed(2));
    this.recalculateTotalPortfolio(tenantId);
    this.persistToDisk();
    return this.getSummary(tenantId);
  }

  isDuplicateOrder(idempotencyKey) {
    if (!idempotencyKey) return false;
    return this.seenIdempotencyKeys.has(idempotencyKey);
  }

  getOrCreatePortfolio(tenantId = "internal_agent", initialCapital = null) {
    if (!this.portfolios.has(tenantId)) {
      const startingCapital = initialCapital || this.defaultInitialCapital;
      this.portfolios.set(tenantId, {
        tenantId,
        startingCapital,
        cashBalance: startingCapital,
        allocatedMargin: 0,
        realizedPnl: 0,
        unrealizedPnl: 0,
        totalCommissions: 0,
        highWaterMark: startingCapital,
        maxDrawdownPct: 0,
        openPositions: new Map(), // symbol -> position
        closedTrades: []
      });
    }
    return this.portfolios.get(tenantId);
  }

  /**
   * Opens a paper position upon RiskSentinel approval.
   */
  openPosition({
    tenantId = "internal_agent",
    symbol,
    side, // "BUY" | "SELL"
    quantity,
    entryPrice,
    transactionCosts = 0,
    stopLoss = null,
    takeProfit = null,
    agentId = "alpha_india",
    idempotencyKey = null
  }) {
    if (idempotencyKey) {
      if (this.seenIdempotencyKeys.has(idempotencyKey)) {
        throw new Error(`DUPLICATE_ORDER_REJECTED: Idempotency key '${idempotencyKey}' already processed.`);
      }
      this.seenIdempotencyKeys.add(idempotencyKey);
    }

    const portfolio = this.getOrCreatePortfolio(tenantId);
    const positionId = `pos_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const requiredMargin = Number((quantity * entryPrice).toFixed(2));
    const roundedCost = Number((transactionCosts || 0).toFixed(2));

    if (portfolio.cashBalance < requiredMargin + roundedCost) {
      throw new Error(
        `MARGIN_ERROR: Insufficient cash. Required: ₹${(requiredMargin + roundedCost).toFixed(2)}, Available: ₹${portfolio.cashBalance.toFixed(2)}`
      );
    }

    portfolio.cashBalance = Number((portfolio.cashBalance - (requiredMargin + roundedCost)).toFixed(2));
    portfolio.allocatedMargin = Number((portfolio.allocatedMargin + requiredMargin).toFixed(2));
    portfolio.totalCommissions = Number((portfolio.totalCommissions + roundedCost).toFixed(2));

    const position = {
      positionId,
      agentId,
      symbol,
      side,
      quantity,
      entryPrice,
      currentPrice: entryPrice,
      unrealizedPnl: 0,
      unrealizedPnlPct: 0,
      stopLoss,
      takeProfit,
      transactionCosts: roundedCost,
      idempotencyKey,
      openedAt: new Date().toISOString()
    };

    portfolio.openPositions.set(symbol, position);
    this.persistToDisk();
    return position;
  }

  /**
   * Updates market prices across open positions, recomputing unrealized P&L and checking SL/TP.
   */
  updateMarketPrice(symbol, currentPrice, tenantId = null) {
    const tenants = tenantId ? [tenantId] : Array.from(this.portfolios.keys());
    const triggeredExits = [];

    for (const tid of tenants) {
      const portfolio = this.portfolios.get(tid);
      if (!portfolio || !portfolio.openPositions.has(symbol)) continue;

      const pos = portfolio.openPositions.get(symbol);
      pos.currentPrice = currentPrice;

      const priceDiff = pos.side === "BUY" ? currentPrice - pos.entryPrice : pos.entryPrice - currentPrice;
      pos.unrealizedPnl = Number((priceDiff * pos.quantity).toFixed(2));
      pos.unrealizedPnlPct = Number(((priceDiff / pos.entryPrice) * 100).toFixed(2));

      // Check Stop-Loss Trigger
      if (pos.stopLoss) {
        const slHit = pos.side === "BUY" ? currentPrice <= pos.stopLoss : currentPrice >= pos.stopLoss;
        if (slHit) {
          triggeredExits.push({ position: pos, reason: "STOP_LOSS_TRIGGERED", exitPrice: currentPrice });
        }
      }

      // Check Take-Profit Trigger
      if (pos.takeProfit) {
        const tpHit = pos.side === "BUY" ? currentPrice >= pos.takeProfit : currentPrice <= pos.takeProfit;
        if (tpHit) {
          triggeredExits.push({ position: pos, reason: "TAKE_PROFIT_TRIGGERED", exitPrice: currentPrice });
        }
      }

      // Liquidation / Margin Call Simulation (Loss >= 80% of allocated position margin)
      const positionNotional = pos.quantity * pos.entryPrice;
      const maintenanceMarginBreached = pos.unrealizedPnl <= -0.80 * positionNotional;
      if (maintenanceMarginBreached) {
        triggeredExits.push({ position: pos, reason: "LIQUIDATION_MARGIN_CALL", exitPrice: currentPrice });
      }
    }

    // Recalculate total unrealized P&L and Drawdown
    this.recalculateTotalPortfolio(tenantId);
    return triggeredExits;
  }

  /**
   * Closes an open position, realizes P&L, frees margin, and logs trade.
   */
  closePosition({
    tenantId = "internal_agent",
    symbol,
    exitPrice,
    transactionCosts = 0,
    reason = "MANUAL_OR_STRATEGY_EXIT"
  }) {
    const portfolio = this.getOrCreatePortfolio(tenantId);
    const pos = portfolio.openPositions.get(symbol);
    if (!pos) throw new Error(`POSITION_NOT_FOUND: No open position in ${symbol}`);

    const returnedMargin = Number((pos.quantity * pos.entryPrice).toFixed(2));
    const priceDiff = pos.side === "BUY" ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice;
    const grossPnl = Number((priceDiff * pos.quantity).toFixed(2));
    const entryCosts = Number((pos.transactionCosts || 0).toFixed(2));
    const exitCosts = Number((transactionCosts || 0).toFixed(2));
    const totalCharges = Number((entryCosts + exitCosts).toFixed(2));
    const netPnl = Number((grossPnl - totalCharges).toFixed(2));

    portfolio.allocatedMargin = Number((portfolio.allocatedMargin - returnedMargin).toFixed(2));
    // Returned to cash: principal margin returned + gross gain/loss - exit transaction costs.
    // Entry transaction costs were already deducted from cashBalance upon openPosition().
    portfolio.cashBalance = Number((portfolio.cashBalance + (returnedMargin + grossPnl - exitCosts)).toFixed(2));
    portfolio.realizedPnl = Number((portfolio.realizedPnl + netPnl).toFixed(2));
    portfolio.totalCommissions = Number((portfolio.totalCommissions + exitCosts).toFixed(2));

    const closedRecord = {
      ...pos,
      exitPrice,
      grossPnl,
      netPnl,
      exitReason: reason,
      exitTransactionCosts: exitCosts,
      closedAt: new Date().toISOString()
    };

    portfolio.closedTrades.push(closedRecord);
    portfolio.openPositions.delete(symbol);

    this.recalculateTotalPortfolio(tenantId);
    this.persistToDisk();
    return closedRecord;
  }

  /**
   * Closes a partial fraction of an open position and updates remaining margin.
   */
  closePartialPosition({
    tenantId = "internal_agent",
    symbol,
    quantityToClose,
    exitPrice,
    transactionCosts = 0,
    reason = "PARTIAL_TARGET_EXIT"
  }) {
    const portfolio = this.getOrCreatePortfolio(tenantId);
    const pos = portfolio.openPositions.get(symbol);
    if (!pos) throw new Error(`POSITION_NOT_FOUND: No open position in ${symbol}`);

    if (quantityToClose <= 0 || quantityToClose > pos.quantity) {
      throw new Error(`INVALID_PARTIAL_QUANTITY: Cannot close ${quantityToClose} of ${pos.quantity} units.`);
    }

    if (quantityToClose === pos.quantity) {
      return this.closePosition({ tenantId, symbol, exitPrice, transactionCosts, reason });
    }

    const returnedMargin = Number((quantityToClose * pos.entryPrice).toFixed(2));
    const priceDiff = pos.side === "BUY" ? exitPrice - pos.entryPrice : pos.entryPrice - exitPrice;
    const grossPnl = Number((priceDiff * quantityToClose).toFixed(2));
    const exitCosts = Number((transactionCosts || 0).toFixed(2));
    const netPnl = Number((grossPnl - exitCosts).toFixed(2));

    pos.quantity -= quantityToClose;
    portfolio.allocatedMargin = Number((portfolio.allocatedMargin - returnedMargin).toFixed(2));
    // Returned to cash: principal margin returned + gross gain/loss - exit transaction costs.
    // Entry transaction costs were already deducted from cashBalance upon openPosition().
    portfolio.cashBalance = Number((portfolio.cashBalance + (returnedMargin + grossPnl - exitCosts)).toFixed(2));
    portfolio.realizedPnl = Number((portfolio.realizedPnl + netPnl).toFixed(2));
    portfolio.totalCommissions = Number((portfolio.totalCommissions + exitCosts).toFixed(2));

    const partialRecord = {
      positionId: pos.positionId,
      symbol,
      agentId: pos.agentId,
      side: pos.side,
      entryPrice: pos.entryPrice,
      exitPrice,
      closedQuantity: quantityToClose,
      remainingQuantity: pos.quantity,
      grossPnl,
      netPnl,
      exitReason: reason,
      isPartial: true,
      closedAt: new Date().toISOString()
    };

    portfolio.closedTrades.push(partialRecord);
    this.recalculateTotalPortfolio(tenantId);
    this.persistToDisk();
    return partialRecord;
  }

  /**
   * Reconciles portfolio balances, ensures mathematical integrity of margins and PnL.
   */
  reconcilePortfolio(tenantId = "internal_agent") {
    const portfolio = this.getOrCreatePortfolio(tenantId);
    let expectedMargin = 0;
    let totalUnrealized = 0;
    let openEntryCosts = 0;

    for (const pos of portfolio.openPositions.values()) {
      expectedMargin += pos.quantity * pos.entryPrice;
      totalUnrealized += pos.unrealizedPnl;
      openEntryCosts += (pos.transactionCosts || 0);
    }

    const marginDiscrepancy = Math.abs(portfolio.allocatedMargin - expectedMargin) > 0.01;
    if (marginDiscrepancy) {
      portfolio.allocatedMargin = expectedMargin;
    }

    portfolio.unrealizedPnl = Number(totalUnrealized.toFixed(2));
    this.recalculateTotalPortfolio(tenantId);

    const totalEquity = Number((portfolio.cashBalance + portfolio.allocatedMargin + portfolio.unrealizedPnl).toFixed(2));
    // Theoretical equity accounting for upfront entry transaction costs of currently open positions
    const theoreticalEquity = Number(
      (portfolio.startingCapital + portfolio.realizedPnl + portfolio.unrealizedPnl - openEntryCosts).toFixed(2)
    );
    const equityDiscrepancy = Number(Math.abs(totalEquity - theoreticalEquity).toFixed(2));

    this.persistToDisk();

    return {
      reconciled: equityDiscrepancy <= 0.02 && !marginDiscrepancy,
      marginDiscrepancyCorrected: marginDiscrepancy,
      expectedMargin,
      actualMargin: portfolio.allocatedMargin,
      openEntryCosts,
      cashBalance: portfolio.cashBalance,
      totalEquity,
      theoreticalEquity,
      equityDiscrepancy,
      timestamp: new Date().toISOString()
    };
  }

  recalculateTotalPortfolio(tenantId = "internal_agent") {
    const portfolio = this.getOrCreatePortfolio(tenantId);
    let totalUnrealized = 0;
    for (const pos of portfolio.openPositions.values()) {
      totalUnrealized += pos.unrealizedPnl;
    }
    portfolio.unrealizedPnl = Number(totalUnrealized.toFixed(2));

    const totalEquity = portfolio.cashBalance + portfolio.allocatedMargin + portfolio.unrealizedPnl;
    if (totalEquity > portfolio.highWaterMark) {
      portfolio.highWaterMark = totalEquity;
    }

    const drawdown = ((portfolio.highWaterMark - totalEquity) / portfolio.highWaterMark) * 100;
    portfolio.maxDrawdownPct = Number(Math.max(portfolio.maxDrawdownPct, drawdown).toFixed(2));
  }

  getSummary(tenantId = "internal_agent") {
    const p = this.getOrCreatePortfolio(tenantId);
    const totalEquity = Number((p.cashBalance + p.allocatedMargin + p.unrealizedPnl).toFixed(2));
    return {
      tenantId: p.tenantId,
      startingCapital: p.startingCapital,
      cashBalance: Number(p.cashBalance.toFixed(2)),
      allocatedMargin: Number(p.allocatedMargin.toFixed(2)),
      realizedPnl: Number(p.realizedPnl.toFixed(2)),
      unrealizedPnl: Number(p.unrealizedPnl.toFixed(2)),
      totalEquity,
      totalCommissions: Number(p.totalCommissions.toFixed(2)),
      openPositionsCount: p.openPositions.size,
      openPositions: Array.from(p.openPositions.values()),
      closedTradesCount: p.closedTrades.length,
      highWaterMark: Number(p.highWaterMark.toFixed(2)),
      maxDrawdownPct: p.maxDrawdownPct
    };
  }
}

const defaultPortfolioManager = new PortfolioManager();

module.exports = {
  PortfolioManager,
  defaultPortfolioManager
};
