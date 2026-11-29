/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Track B3: GARUDA Crypto Trading Agent
 * Specializes in Crypto Spot & Derivatives Liquidity & Volatility Analysis
 * Supported: BTCUSDT, ETHUSDT, SOLUSDT (Paper Simulation Only)
 */

const { defaultMarketDataEngine } = require("../shared/marketDataEngine");
const { defaultMarketDataHub } = require("../connectors/marketDataHub");

class CryptoAgent {
  constructor(options = {}) {
    this.agentId = "crypto_agent";
    this.agentName = "GARUDA Crypto Intelligence Agent";
    this.marketDataEngine = options.marketDataEngine || defaultMarketDataEngine;
    this.marketDataHub = options.marketDataHub || defaultMarketDataHub;
    this.supportedSymbols = ["BINANCE:BTCUSDT", "BINANCE:ETHUSDT", "BINANCE:SOLUSDT"];
  }

  async loadMarketBars(symbol = "BINANCE:BTCUSDT", timeframe = "15M", options = {}) {
    return this.marketDataHub.fetchBars(symbol, timeframe, options);
  }

  analyzeMarket({ symbol = "BINANCE:BTCUSDT", bars15m = null, instrumentType = "SPOT" }) {
    if (!this.supportedSymbols.includes(symbol)) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "UNSUPPORTED_CRYPTO_ASSET" };
    }

    const bars = bars15m || this.marketDataEngine.generateSyntheticBars({ symbol, startPrice: 88000, count: 60, intervalMinutes: 15 });
    if (bars.length < 30) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INSUFFICIENT_BARS" };
    }

    const prices = bars.map((b) => b.close);
    const bands = this.marketDataEngine.calculateBollingerBands(prices, 20, 2);
    const rsi = this.marketDataEngine.calculateRSI(prices, 14);
    const atr = this.marketDataEngine.calculateATR(bars, 14);

    const idx = bars.length - 1;
    const currentPrice = prices[idx];
    const currentBand = bands[idx];
    const currentRsi = rsi[idx] || 50;
    const currentAtr = atr[idx] || (currentPrice * 0.015);

    let side = null;
    let rationale = "";

    // Volatility Breakout beyond Bollinger Bands
    if (currentBand && currentPrice > currentBand.upper && currentRsi > 60 && currentBand.bandwidth > 0.04) {
      side = "BUY";
      rationale = "Crypto volatility expansion breakout above upper Bollinger envelope with high volume.";
    } else if (currentBand && currentPrice < currentBand.lower && currentRsi < 40 && currentBand.bandwidth > 0.04) {
      side = "SELL";
      rationale = "Downward volatility breakdown below lower Bollinger envelope.";
    }

    if (!side) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "NO_VOLATILITY_BREAKOUT" };
    }

    const stopDistance = Number((currentAtr * 1.8).toFixed(2));
    const stopLoss = side === "BUY" ? Number((currentPrice - stopDistance).toFixed(2)) : Number((currentPrice + stopDistance).toFixed(2));
    const targetDistance = Number((stopDistance * 2.2).toFixed(2));
    const takeProfit = side === "BUY" ? Number((currentPrice + targetDistance).toFixed(2)) : Number((currentPrice - targetDistance).toFixed(2));

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      symbol,
      opportunity: {
        symbol,
        market: "international",
        jurisdiction: "GLOBAL",
        instrumentType, // "SPOT" or "DERIVATIVES"
        side,
        entryPrice: currentPrice,
        stopLoss,
        takeProfit,
        riskRewardRatio: 2.2,
        confidenceScore: 75,
        timeframe: "15m",
        fundingRateEstimate: "0.01% / 8h",
        rationale,
        suggestedQuantity: Number((2500 / currentPrice).toFixed(4)),
        timestamp: bars[idx].timestamp
      }
    };
  }
}

const defaultCryptoAgent = new CryptoAgent();

module.exports = {
  CryptoAgent,
  defaultCryptoAgent
};
