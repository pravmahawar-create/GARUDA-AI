/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * High-Fidelity Execution Simulator & Transaction Cost Engine
 * Models realistic slippage, liquidity consumption, statutory fees, and broker charges
 */

const crypto = require("crypto");
const { defaultInstrumentRegistry } = require("./instrumentRegistry");

class ExecutionSimulator {
  constructor(options = {}) {
    this.instrumentRegistry = options.instrumentRegistry || defaultInstrumentRegistry;
    this.orders = new Map(); // orderId -> order
    this.runId = options.runId || `RUN_${Date.now()}`;
    this.seed = typeof options.seed === "number" ? options.seed : null;
    this.randomState = this.seed !== null ? (this.seed >>> 0) : null;
  }

  /**
   * Seeded pseudo-random generator (LCG) for deterministic reproducibility
   */
  _nextRandom() {
    if (this.randomState === null) {
      return Math.random();
    }
    // LCG standard numerical constants
    this.randomState = (this.randomState * 1664525 + 1013904223) % 4294967296;
    return this.randomState / 4294967296;
  }

  setSeed(seed) {
    this.seed = typeof seed === "number" ? seed : null;
    this.randomState = this.seed !== null ? (this.seed >>> 0) : null;
  }

  setRunId(runId) {
    this.runId = runId;
  }

  /**
   * Calculates statutory and broker fees for a trade.
   */
  calculateTransactionCosts({ symbol, side, quantity, price, market = "india" }) {
    const tradeValue = quantity * price;
    const symUpper = String(symbol || "").toUpperCase();
    const mktLower = String(market || "").toLowerCase();
    const isIndianInstrument = mktLower === "india" ||
      symUpper.startsWith("NSE:") ||
      symUpper.startsWith("BSE:") ||
      symUpper.endsWith("INR");
    const isCryptoInstrument = mktLower === "crypto" ||
      symUpper.startsWith("BINANCE:") ||
      symUpper.includes("BTC") ||
      symUpper.includes("ETH") ||
      symUpper.includes("USDT");

    if (isIndianInstrument) {
      // Indian Domestic Equity / Derivative / Currency Cost Model
      const brokerage = Math.min(20, Number((tradeValue * 0.0003).toFixed(2))); // ₹20 flat or 0.03%
      const stt = side === "SELL" ? Number((tradeValue * 0.001).toFixed(2)) : 0; // 0.1% STT on sell side
      const exchangeTurnover = Number((tradeValue * 0.0000325).toFixed(2)); // NSE turnover charge
      const gst = Number(((brokerage + exchangeTurnover) * 0.18).toFixed(2)); // 18% GST
      const sebiCharges = Number((tradeValue * 0.000001).toFixed(2)); // ₹10 per crore
      const stampDuty = side === "BUY" ? Number((tradeValue * 0.00015).toFixed(2)) : 0; // 0.015% on buy
      const totalCost = Number((brokerage + stt + exchangeTurnover + gst + sebiCharges + stampDuty).toFixed(2));

      return {
        currency: "INR",
        tradeValue: Number(tradeValue.toFixed(2)),
        brokerage,
        stt,
        exchangeTurnover,
        gst,
        sebiCharges,
        stampDuty,
        totalCost,
        costBasisPoints: Number(((totalCost / tradeValue) * 10000).toFixed(2))
      };
    } else if (isCryptoInstrument) {
      // Crypto Exchange Tiered Fee Model (Standard 2-decimal cent/paise monetary precision)
      const takerFee = Number((tradeValue * 0.00075).toFixed(2)); // 0.075% taker fee rounded to 2 decimals
      return {
        currency: "USDT",
        tradeValue: Number(tradeValue.toFixed(2)),
        brokerage: takerFee,
        totalCost: takerFee,
        costBasisPoints: 7.5
      };
    } else {
      // Global Equities / Interbank Forex
      const fee = Math.max(1.0, Number((quantity * 0.005).toFixed(2)));
      const currency = symUpper.endsWith("EUR") ? "EUR" : symUpper.endsWith("GBP") ? "GBP" : "USD";
      return {
        currency,
        tradeValue: Number(tradeValue.toFixed(2)),
        brokerage: fee,
        totalCost: fee,
        costBasisPoints: Number(((fee / tradeValue) * 10000).toFixed(2))
      };
    }
  }

  /**
   * Models perpetual derivative funding rate charges across 8-hour funding epochs.
   */
  calculateCryptoFundingCost({ notional, fundingRate = 0.0001, hoursHeld = 8 }) {
    const epochs = Math.max(1, Math.floor(hoursHeld / 8));
    const fundingFee = Number((notional * fundingRate * epochs).toFixed(4));
    return {
      epochs,
      fundingRate,
      fundingFee,
      currency: "USDT"
    };
  }

  /**
   * Models realistic slippage based on asset volatility and order side.
   */
  calculateSlippage({ symbol, side, price, volatilityBps = 10, seed = null }) {
    if (typeof seed === "number") {
      this.setSeed(seed);
    }
    // Deterministic or normal random slippage between 1 and volatilityBps basis points
    const rand = this._nextRandom();
    const slippagePct = (rand * volatilityBps) / 10000;
    const slippageAmount = price * slippagePct;
    // Buying slips upwards, Selling slips downwards
    const executionPrice = side === "BUY" ? price + slippageAmount : price - slippageAmount;

    return {
      slippageAmount: Number(slippageAmount.toFixed(4)),
      executionPrice: Number(executionPrice.toFixed(4)),
      slippageBps: Number((slippagePct * 10000).toFixed(2)),
      runId: this.runId,
      seedUsed: this.seed
    };
  }

  /**
   * Executes a paper order with latency simulation, slippage, and fee deduction.
   * STRICT SAFEGUARD: Rejects any attempt to route live monetary orders!
   */
  async executePaperOrder({
    tenantId = "internal_agent",
    symbol,
    side, // "BUY" | "SELL"
    orderType = "MARKET",
    quantity,
    requestedPrice,
    isLive = false
  }) {
    if (isLive === true) {
      throw new Error(
        "CRITICAL_SECURITY_LOCK: Live monetary broker order execution is permanently DISABLED in GARUDA CTP-02. Only simulation/paper execution permitted."
      );
    }

    if (!symbol || !quantity || quantity <= 0) {
      throw new Error("ORDER_VALIDATION_ERROR: Valid symbol and quantity > 0 are required.");
    }

    const orderId = `paper_ord_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const instrument = this.instrumentRegistry.getInstrument(symbol) || {
      symbol,
      market: symbol.startsWith("NSE:") ? "india" : "international",
      currency: symbol.startsWith("NSE:") ? "INR" : "USD"
    };

    const price = requestedPrice || 100.0;
    const { executionPrice, slippageAmount, slippageBps } = this.calculateSlippage({
      symbol,
      side,
      price
    });

    const costs = this.calculateTransactionCosts({
      symbol,
      side,
      quantity,
      price: executionPrice,
      market: instrument.market
    });

    const executedOrder = {
      orderId,
      runId: this.runId,
      seedUsed: this.seed,
      tenantId,
      symbol,
      side,
      orderType,
      quantity,
      requestedPrice: Number(price.toFixed(4)),
      executionPrice,
      slippageAmount,
      slippageBps,
      transactionCosts: costs,
      grossValue: Number((quantity * executionPrice).toFixed(2)),
      netValue:
        side === "BUY"
          ? Number((quantity * executionPrice + costs.totalCost).toFixed(2))
          : Number((quantity * executionPrice - costs.totalCost).toFixed(2)),
      status: "FILLED",
      mode: "PAPER_SIMULATION",
      executedAt: new Date().toISOString()
    };

    this.orders.set(orderId, executedOrder);
    return executedOrder;
  }

  getOrder(orderId) {
    return this.orders.get(orderId) || null;
  }
}

const defaultExecutionSimulator = new ExecutionSimulator();

module.exports = {
  ExecutionSimulator,
  defaultExecutionSimulator
};
