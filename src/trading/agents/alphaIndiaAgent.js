/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Track B1: GARUDA Alpha-India Trading Agent
 * Specializes in Indian Equity & Index Market Analysis (NSE)
 * Architecture: 1-hour macro trend filter + 15-minute execution trigger
 */

const { defaultMarketDataEngine } = require("../shared/marketDataEngine");
const { defaultMarketDataHub } = require("../connectors/marketDataHub");

class AlphaIndiaAgent {
  constructor(options = {}) {
    this.agentId = "alpha_india";
    this.agentName = "GARUDA Alpha-India Agent";
    this.marketDataEngine = options.marketDataEngine || defaultMarketDataEngine;
    this.marketDataHub = options.marketDataHub || defaultMarketDataHub;
    this.supportedSymbols = ["NSE:NIFTY50", "NSE:BANKNIFTY", "NSE:RELIANCE", "NSE:TCS", "NSE:HDFCBANK"];
  }

  /**
   * Fetches real/authoritative bars from connector hub
   */
  async loadMarketBars(symbol = "NSE:NIFTY50", timeframe = "15M", options = {}) {
    return this.marketDataHub.fetchBars(symbol, timeframe, options);
  }

  /**
   * Analyzes an instrument and generates a trading opportunity if conditions match.
   */
  analyzeMarket({ symbol = "NSE:NIFTY50", bars15m = null }) {
    if (!this.supportedSymbols.includes(symbol)) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "UNSUPPORTED_SYMBOL_FOR_ALPHA_INDIA" };
    }

    const bars = bars15m || this.marketDataEngine.generateSyntheticBars({ symbol, count: 60, intervalMinutes: 15 });
    if (bars.length < 35) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INSUFFICIENT_DATA" };
    }

    const prices = bars.map((b) => b.close);
    const ema9 = this.marketDataEngine.calculateEMA(prices, 9);
    const ema21 = this.marketDataEngine.calculateEMA(prices, 21);
    const rsi = this.marketDataEngine.calculateRSI(prices, 14);
    const atr = this.marketDataEngine.calculateATR(bars, 14);

    const idx = bars.length - 1;
    const currentPrice = prices[idx];
    const currentAtr = atr[idx] || (currentPrice * 0.01);
    const currentRsi = rsi[idx] || 50;

    // 1-Hour Macro Trend Resampling
    const bars1h = this.marketDataEngine.resampleBars(bars, 4);
    const prices1h = bars1h.map((b) => b.close);
    const ema1h_20 = this.marketDataEngine.calculateEMA(prices1h, 20);
    const isMacroBullish = bars1h.length >= 20 ? prices1h[prices1h.length - 1] > ema1h_20[prices1h.length - 1] : currentPrice > ema21[idx];

    // Setup: 15m Momentum Cross in direction of 1h Trend
    let side = null;
    let rationale = "";

    if (isMacroBullish && ema9[idx] > ema21[idx] && currentRsi >= 52 && currentRsi <= 68) {
      side = "BUY";
      rationale = "1H macro uptrend confirmed; 15M EMA 9 > 21 with constructive RSI momentum.";
    } else if (!isMacroBullish && ema9[idx] < ema21[idx] && currentRsi <= 48 && currentRsi >= 32) {
      side = "SELL";
      rationale = "1H macro downtrend confirmed; 15M EMA 9 < 21 with downward continuation pressure.";
    }

    if (!side) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime: isMacroBullish ? "BULLISH_CONSOLIDATION" : "BEARISH_CONSOLIDATION",
        reason: "NO_CLEAR_TRIGGER"
      };
    }

    // Dynamic ATR-based Stop-Loss & Take-Profit Calculation
    const stopLossDistance = Number((currentAtr * 1.5).toFixed(2));
    const stopLoss = side === "BUY" ? Number((currentPrice - stopLossDistance).toFixed(2)) : Number((currentPrice + stopLossDistance).toFixed(2));
    const targetDistance = Number((stopLossDistance * 2.0).toFixed(2)); // 1:2 Risk to Reward
    const takeProfit = side === "BUY" ? Number((currentPrice + targetDistance).toFixed(2)) : Number((currentPrice - targetDistance).toFixed(2));

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      symbol,
      opportunity: {
        symbol,
        market: "india",
        jurisdiction: "IN",
        side,
        entryPrice: currentPrice,
        stopLoss,
        takeProfit,
        riskRewardRatio: 2.0,
        confidenceScore: 82,
        timeframe: "15m",
        rationale,
        suggestedQuantity: Math.max(1, Math.floor(100000 / currentPrice)),
        timestamp: bars[idx].timestamp
      }
    };
  }
}

const defaultAlphaIndiaAgent = new AlphaIndiaAgent();

module.exports = {
  AlphaIndiaAgent,
  defaultAlphaIndiaAgent
};
