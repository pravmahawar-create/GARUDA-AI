/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Track B2: GARUDA Positional-Swing Trading Agent
 * Specializes in Multi-Day Swing & Trend Pullback Opportunities
 * Architecture: Daily/4-Hour Context + 1-Hour Entry Evaluation
 */

const { defaultMarketDataEngine } = require("../shared/marketDataEngine");
const { defaultMarketDataHub } = require("../connectors/marketDataHub");

class PositionalSwingAgent {
  constructor(options = {}) {
    this.agentId = "positional_swing";
    this.agentName = "GARUDA Positional-Swing Agent";
    this.marketDataEngine = options.marketDataEngine || defaultMarketDataEngine;
    this.marketDataHub = options.marketDataHub || defaultMarketDataHub;
    this.supportedSymbols = ["NSE:RELIANCE"];
  }

  async loadMarketBars(symbol = "NSE:RELIANCE", timeframe = "1H", options = {}) {
    return this.marketDataHub.fetchBars(symbol, timeframe, options);
  }

  analyzeMarket({ symbol = "NSE:RELIANCE", bars1h = null }) {
    if (!this.supportedSymbols.includes(symbol)) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "UNSUPPORTED_SYMBOL" };
    }

    if (bars1h === null || bars1h === undefined) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        status: "UNAVAILABLE",
        reason: "MARKET_DATA_UNAVAILABLE"
      };
    }

    const bars = bars1h;
    if (!Array.isArray(bars) || bars.length < 50) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INSUFFICIENT_DATA" };
    }

    const hasInvalidBar = bars.some(
      (b) => !b || typeof b.close !== "number" || !Number.isFinite(b.close) || b.close <= 0
    );
    if (hasInvalidBar) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INVALID_BAR_DATA" };
    }

    const prices = bars.map((b) => b.close);
    const ema20 = this.marketDataEngine.calculateEMA(prices, 20);
    const ema50 = this.marketDataEngine.calculateEMA(prices, 50);
    const rsi = this.marketDataEngine.calculateRSI(prices, 14);
    const atr = this.marketDataEngine.calculateATR(bars, 14);

    const idx = bars.length - 1;
    const currentPrice = prices[idx];
    const currentEma20 = ema20[idx];
    const currentAtr = Number.isFinite(atr[idx]) && atr[idx] > 0 ? atr[idx] : (currentPrice * 0.015);
    const currentRsi = Number.isFinite(rsi[idx]) ? rsi[idx] : 50;

    if (!Number.isFinite(currentPrice) || currentPrice <= 0 || !Number.isFinite(currentEma20) || currentEma20 <= 0) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INVALID_INDICATOR_STATE" };
    }

    // Daily Macro Trend (Resample 6 hourly bars per block)
    const barsDaily = this.marketDataEngine.resampleBars(bars, 6);
    const pricesDaily = Array.isArray(barsDaily) ? barsDaily.map((b) => b.close).filter((v) => Number.isFinite(v) && v > 0) : [];
    const dailyTrendBullish = pricesDaily.length > 5 ? pricesDaily[pricesDaily.length - 1] >= pricesDaily[0] : true;

    let side = null;
    let rationale = "";

    // Pullback to 20 EMA in strong macro trend
    if (dailyTrendBullish && currentPrice >= currentEma20 * 0.995 && currentPrice <= currentEma20 * 1.01 && currentRsi >= 48) {
      side = "BUY";
      rationale = "Multi-day trend pullback into 20 EMA support with healthy RSI reset.";
    } else if (!dailyTrendBullish && currentPrice <= currentEma20 * 1.005 && currentPrice >= currentEma20 * 0.99 && currentRsi <= 52) {
      side = "SELL";
      rationale = "Multi-day downtrend retracement into 20 EMA resistance.";
    }

    if (!side) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "NO_SWING_PULLBACK_DETECTED" };
    }

    const stopDistance = Number((currentAtr * 2.2).toFixed(2));
    if (!Number.isFinite(stopDistance) || stopDistance <= 0) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INVALID_VOLATILITY_DISTANCE" };
    }
    const stopLoss = side === "BUY" ? Number((currentPrice - stopDistance).toFixed(2)) : Number((currentPrice + stopDistance).toFixed(2));
    const targetDistance = Number((stopDistance * 2.5).toFixed(2)); // 1:2.5 Risk to Reward for swings
    const takeProfit = side === "BUY" ? Number((currentPrice + targetDistance).toFixed(2)) : Number((currentPrice - targetDistance).toFixed(2));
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
        jurisdiction: symbol.startsWith("NSE:") ? "IN" : "US",
        side,
        entryPrice: currentPrice,
        stopLoss,
        takeProfit,
        riskRewardRatio: 2.5,
        confidenceScore: 78,
        timeframe: "4h-1d",
        rationale,
        suggestedQuantity: Math.max(1, Math.floor(150000 / currentPrice)),
        timestamp: bars[idx].timestamp
      }
    };
  }
}

const defaultPositionalSwingAgent = new PositionalSwingAgent();

module.exports = {
  PositionalSwingAgent,
  defaultPositionalSwingAgent
};
