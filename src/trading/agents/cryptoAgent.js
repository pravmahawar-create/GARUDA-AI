/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.2)
 * Track B3: GARUDA Crypto Trading Agent
 * Specializes in Crypto Spot & Derivatives Liquidity & Volatility Analysis
 * Supported: BTCUSDT, ETHUSDT, SOLUSDT (Paper Simulation Only)
 * Architecture: Multi-Regime Sovereign Engine with Bi-Directional (Long/Short) Execution
 */

const { defaultMarketDataEngine } = require("../shared/marketDataEngine");
const { defaultMarketDataHub } = require("../connectors/marketDataHub");
const { defaultMarketRegimeClassifier } = require("../shared/marketRegimeClassifier");

class CryptoAgent {
  constructor(options = {}) {
    this.agentId = "crypto_agent";
    this.agentName = "GARUDA Crypto Intelligence Agent";
    this.marketDataEngine = options.marketDataEngine || defaultMarketDataEngine;
    this.marketDataHub = options.marketDataHub || defaultMarketDataHub;
    this.marketRegimeClassifier = options.marketRegimeClassifier || defaultMarketRegimeClassifier;
    this.supportedSymbols = ["BINANCE:BTCUSDT", "BINANCE:ETHUSDT", "BINANCE:SOLUSDT"];
  }

  async loadMarketBars(symbol = "BINANCE:BTCUSDT", timeframe = "15M", options = {}) {
    return this.marketDataHub.fetchBars(symbol, timeframe, options);
  }

  analyzeMarket({ symbol = "BINANCE:BTCUSDT", bars15m = null, instrumentType = "DERIVATIVES" }) {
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
    const currentBand = bands[idx] || { upper: currentPrice * 1.02, lower: currentPrice * 0.98, bandwidth: 0.04 };
    const currentRsi = rsi[idx] || 50;
    const currentAtr = atr[idx] || (currentPrice * 0.015);

    // 1. Classify Market Regime
    const regimeAssessment = this.marketRegimeClassifier.classifyRegime(bars);
    const { regime, riskAdjustmentFactor, confidence } = regimeAssessment;

    // 2. High-Volatility / Extreme Volatility Filter
    if (regime === "HIGH_VOLATILITY_UNCERTAIN" && riskAdjustmentFactor === 0.0) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: "STAND_ASIDE_CRYPTO_VOLATILITY_SHOCK",
        regimeAssessment
      };
    }

    let side = null;
    let rationale = "";
    let confidenceScore = confidence || 75;

    // 3. Multi-Regime Decision Matrix
    if (regime === "BULLISH") {
      if (currentBand && currentPrice > currentBand.middle && currentRsi >= 50) {
        side = "BUY";
        rationale = "CRYPTO_BULLISH_EXPANSION: Upward volatility continuation above 20-EMA with strong RSI momentum.";
        confidenceScore = Math.max(confidenceScore, 82);
      }
    } else if (regime === "BEARISH") {
      if (currentBand && currentPrice < currentBand.middle && currentRsi <= 50) {
        side = "SELL";
        rationale = "CRYPTO_BEARISH_BREAKDOWN: Downward volatility continuation below 20-EMA with negative momentum.";
        confidenceScore = Math.max(confidenceScore, 82);
      }
    } else if (regime === "SIDEWAYS") {
      // Mean Reversion from outer Bollinger Bands
      if (currentPrice <= currentBand.lower && currentRsi <= 35) {
        side = "BUY";
        rationale = "CRYPTO_MEAN_REVERSION_LONG: Oversold test of lower Bollinger band in range-bound market.";
        confidenceScore = Math.max(confidenceScore, 76);
      } else if (currentPrice >= currentBand.upper && currentRsi >= 65) {
        side = "SELL";
        rationale = "CRYPTO_MEAN_REVERSION_SHORT: Overbought test of upper Bollinger band in range-bound market.";
        confidenceScore = Math.max(confidenceScore, 76);
      }
    } else if (regime === "HIGH_VOLATILITY_UNCERTAIN" && riskAdjustmentFactor > 0.0) {
      // Reduced-size breakout
      if (currentPrice > currentBand.upper && currentRsi > 60) {
        side = "BUY";
        rationale = "CRYPTO_VOLATILITY_SURGE_LONG: Volatility expansion breakout (50% risk scaled).";
      } else if (currentPrice < currentBand.lower && currentRsi < 40) {
        side = "SELL";
        rationale = "CRYPTO_VOLATILITY_SURGE_SHORT: Volatility expansion breakdown (50% risk scaled).";
      }
    }

    if (!side) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: "NO_VOLATILITY_TRIGGER",
        regimeAssessment
      };
    }

    const stopDistance = Number((currentAtr * 1.8).toFixed(2));
    const stopLoss = side === "BUY"
      ? Number((currentPrice - stopDistance).toFixed(2))
      : Number((currentPrice + stopDistance).toFixed(2));

    const targetDistance = Number((stopDistance * 2.2).toFixed(2));
    const takeProfit = side === "BUY"
      ? Number((currentPrice + targetDistance).toFixed(2))
      : Number((currentPrice - targetDistance).toFixed(2));

    const baseQuantity = Number((2500 / currentPrice).toFixed(4));
    const suggestedQuantity = Number((baseQuantity * (riskAdjustmentFactor || 1.0)).toFixed(4));

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      symbol,
      regime,
      regimeAssessment,
      opportunity: {
        symbol,
        market: "international",
        jurisdiction: "GLOBAL",
        instrumentType, // "SPOT" or "DERIVATIVES"
        regime,
        side,
        entryPrice: currentPrice,
        stopLoss,
        takeProfit,
        riskRewardRatio: 2.2,
        confidenceScore,
        timeframe: "15m",
        fundingRateEstimate: "0.01% / 8h",
        rationale,
        suggestedQuantity,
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
