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
    this.supportedSymbols = ["NSE:RELIANCE", "NASDAQ:AAPL", "NASDAQ:NVDA", "CME:ES"];
  }

  async loadMarketBars(symbol = "NSE:RELIANCE", timeframe = "1H", options = {}) {
    return this.marketDataHub.fetchBars(symbol, timeframe, options);
  }

  analyzeMarket({ symbol = "NSE:RELIANCE", bars1h = null }) {
    if (!this.supportedSymbols.includes(symbol)) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "UNSUPPORTED_SYMBOL" };
    }

    const bars = bars1h || this.marketDataEngine.generateSyntheticBars({ symbol, count: 120, intervalMinutes: 60 });
    if (bars.length < 50) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INSUFFICIENT_DATA" };
    }

    const prices = bars.map((b) => b.close);
    const ema20 = this.marketDataEngine.calculateEMA(prices, 20);
    const ema50 = this.marketDataEngine.calculateEMA(prices, 50);
    const rsi = this.marketDataEngine.calculateRSI(prices, 14);
    const atr = this.marketDataEngine.calculateATR(bars, 14);

    const idx = bars.length - 1;
    const currentPrice = prices[idx];
    const currentAtr = atr[idx] || (currentPrice * 0.015);
    const currentRsi = rsi[idx] || 50;

    // Daily Macro Trend (Resample 24 bars)
    const barsDaily = this.marketDataEngine.resampleBars(bars, 6);
    const pricesDaily = barsDaily.map((b) => b.close);
    const dailyTrendBullish = pricesDaily.length > 5 ? pricesDaily[pricesDaily.length - 1] > pricesDaily[0] : true;

    let side = null;
    let rationale = "";

    // Pullback to 20 EMA in strong macro trend
    if (dailyTrendBullish && currentPrice >= ema20[idx] * 0.995 && currentPrice <= ema20[idx] * 1.01 && currentRsi >= 48) {
      side = "BUY";
      rationale = "Multi-day trend pullback into 20 EMA support with healthy RSI reset.";
    } else if (!dailyTrendBullish && currentPrice <= ema20[idx] * 1.005 && currentPrice >= ema20[idx] * 0.99 && currentRsi <= 52) {
      side = "SELL";
      rationale = "Multi-day downtrend retracement into 20 EMA resistance.";
    }

    if (!side) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "NO_SWING_PULLBACK_DETECTED" };
    }

    const stopDistance = Number((currentAtr * 2.2).toFixed(2));
    const stopLoss = side === "BUY" ? Number((currentPrice - stopDistance).toFixed(2)) : Number((currentPrice + stopDistance).toFixed(2));
    const targetDistance = Number((stopDistance * 2.5).toFixed(2)); // 1:2.5 Risk to Reward for swings
    const takeProfit = side === "BUY" ? Number((currentPrice + targetDistance).toFixed(2)) : Number((currentPrice - targetDistance).toFixed(2));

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
