/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Track B4: GARUDA Forex Intelligence Agent
 * Specializes in Permitted Currency Pairs & Macro Spread Analytics
 * Respects RBI / FEMA Regulatory Guidelines for Indian Jurisdiction
 */

const { defaultMarketDataEngine } = require("../shared/marketDataEngine");
const { defaultInstrumentRegistry } = require("../shared/instrumentRegistry");
const { defaultMarketDataHub } = require("../connectors/marketDataHub");

class ForexAgent {
  constructor(options = {}) {
    this.agentId = "forex_agent";
    this.agentName = "GARUDA Forex Intelligence Agent";
    this.marketDataEngine = options.marketDataEngine || defaultMarketDataEngine;
    this.instrumentRegistry = options.instrumentRegistry || defaultInstrumentRegistry;
    this.marketDataHub = options.marketDataHub || defaultMarketDataHub;
    this.supportedSymbols = ["NSE:USDINR", "NSE:EURINR", "NSE:GBPINR", "NSE:JPYINR"];
  }

  async loadMarketBars(symbol = "NSE:USDINR", timeframe = "15M", options = {}) {
    return this.marketDataHub.fetchBars(symbol, timeframe, options);
  }

  analyzeMarket({ symbol = "NSE:USDINR", bars15m = null, clientJurisdiction = "IN" }) {
    const isFemaCompliant = this.instrumentRegistry.isFemaCompliant(symbol);
    // If client is in India, enforce FEMA compliance check before symbol membership
    if (clientJurisdiction === "IN" && (String(symbol || "").toUpperCase().startsWith("FX:") || (this.instrumentRegistry.getInstrument(symbol) && !isFemaCompliant))) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        femaRestricted: true,
        reason: `FEMA_COMPLIANCE_RESTRICTION: ${symbol} is an offshore unpermitted pairing for domestic Indian residents. Only exchange-traded pairs (e.g. NSE:USDINR) permitted.`
      };
    }

    if (!this.supportedSymbols.includes(symbol)) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "UNSUPPORTED_CURRENCY_PAIR" };
    }

    if (bars15m === null || bars15m === undefined) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        status: "UNAVAILABLE",
        reason: "MARKET_DATA_UNAVAILABLE"
      };
    }

    const bars = bars15m;
    if (!Array.isArray(bars) || bars.length < 30) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INSUFFICIENT_BARS" };
    }

    const hasInvalidBar = bars.some(
      (b) => !b || typeof b.close !== "number" || !Number.isFinite(b.close) || b.close <= 0
    );
    if (hasInvalidBar) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INVALID_BAR_DATA" };
    }

    const prices = bars.map((b) => b.close);
    const ema20 = this.marketDataEngine.calculateEMA(prices, 20);
    const rsi = this.marketDataEngine.calculateRSI(prices, 14);
    const atr = this.marketDataEngine.calculateATR(bars, 14);

    const idx = bars.length - 1;
    const currentPrice = prices[idx];
    const currentEma20 = ema20[idx];
    const currentAtr = Number.isFinite(atr[idx]) && atr[idx] > 0 ? atr[idx] : (currentPrice * 0.002);
    const currentRsi = Number.isFinite(rsi[idx]) ? rsi[idx] : 50;

    if (!Number.isFinite(currentPrice) || currentPrice <= 0 || !Number.isFinite(currentEma20) || currentEma20 <= 0) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INVALID_INDICATOR_STATE" };
    }

    let side = null;
    let rationale = "";

    // Trend continuation in FX
    if (currentPrice > currentEma20 && currentRsi > 54 && currentRsi < 68) {
      side = "BUY";
      rationale = "Currency pair trending above 20 EMA with positive spread momentum.";
    } else if (currentPrice < currentEma20 && currentRsi < 46 && currentRsi > 32) {
      side = "SELL";
      rationale = "Downward currency trend below 20 EMA.";
    }

    if (!side) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "NO_CLEAR_FX_TREND" };
    }

    const stopDistance = Number((currentAtr * 1.5).toFixed(4));
    if (!Number.isFinite(stopDistance) || stopDistance <= 0) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INVALID_VOLATILITY_DISTANCE" };
    }
    const stopLoss = side === "BUY" ? Number((currentPrice - stopDistance).toFixed(4)) : Number((currentPrice + stopDistance).toFixed(4));
    const targetDistance = Number((stopDistance * 2.0).toFixed(4));
    const takeProfit = side === "BUY" ? Number((currentPrice + targetDistance).toFixed(4)) : Number((currentPrice - targetDistance).toFixed(4));
    if (stopLoss <= 0 || takeProfit <= 0) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INVALID_SL_TP_GEOMETRY" };
    }

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      symbol,
      opportunity: {
        symbol,
        market: symbol.startsWith("NSE:") ? "india" : "international",
        jurisdiction: clientJurisdiction,
        femaCompliant: isFemaCompliant,
        side,
        entryPrice: currentPrice,
        stopLoss,
        takeProfit,
        riskRewardRatio: 2.0,
        confidenceScore: 76,
        timeframe: "15m",
        estimatedSpreadPips: symbol.includes("INR") ? "0.25p" : "1.2p",
        rationale,
        suggestedQuantity: symbol.includes("INR") ? 10 : 1000,
        timestamp: bars[idx].timestamp
      }
    };
  }
}

const defaultForexAgent = new ForexAgent();

module.exports = {
  ForexAgent,
  defaultForexAgent
};
