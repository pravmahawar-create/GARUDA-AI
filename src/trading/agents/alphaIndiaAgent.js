/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.2)
 * Track B1: GARUDA Alpha-India Trading Agent
 * Specializes in Indian Equity & Index Market Analysis (NSE)
 * Architecture: Multi-Regime Sovereign Engine (Bullish / Bearish / Sideways / High-Volatility)
 * Supports Bi-Directional Execution: Long (BUY) & Short (SELL)
 */

const { defaultMarketDataEngine } = require("../shared/marketDataEngine");
const { defaultMarketDataHub } = require("../connectors/marketDataHub");
const { defaultMarketRegimeClassifier } = require("../shared/marketRegimeClassifier");

class AlphaIndiaAgent {
  constructor(options = {}) {
    this.agentId = "alpha_india";
    this.agentName = "GARUDA Alpha-India Agent";
    this.marketDataEngine = options.marketDataEngine || defaultMarketDataEngine;
    this.marketDataHub = options.marketDataHub || defaultMarketDataHub;
    this.marketRegimeClassifier = options.marketRegimeClassifier || defaultMarketRegimeClassifier;
    this.supportedSymbols = ["NSE:NIFTY50", "NSE:BANKNIFTY", "NSE:RELIANCE", "NSE:TCS", "NSE:HDFCBANK", "NSE:NIFTYBEES", "NSE:INFY"];
  }

  /**
   * Fetches real/authoritative bars from connector hub
   */
  async loadMarketBars(symbol = "NSE:NIFTY50", timeframe = "15M", options = {}) {
    return this.marketDataHub.fetchBars(symbol, timeframe, options);
  }

  /**
   * Analyzes an instrument and generates a trading opportunity across all 4 regimes.
   */
  analyzeMarket({ symbol = "NSE:NIFTY50", bars15m = null }) {
    if (!this.supportedSymbols.includes(symbol)) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "UNSUPPORTED_SYMBOL_FOR_ALPHA_INDIA" };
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
    if (!Array.isArray(bars) || bars.length < 35) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INSUFFICIENT_DATA" };
    }

    const hasInvalidBar = bars.some(
      (b) => !b || typeof b.close !== "number" || !Number.isFinite(b.close) || b.close <= 0
    );
    if (hasInvalidBar) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "INVALID_BAR_DATA" };
    }

    const prices = bars.map((b) => b.close);
    const ema9 = this.marketDataEngine.calculateEMA(prices, 9);
    const ema21 = this.marketDataEngine.calculateEMA(prices, 21);
    const rsi = this.marketDataEngine.calculateRSI(prices, 14);
    const atr = this.marketDataEngine.calculateATR(bars, 14);
    const bands = this.marketDataEngine.calculateBollingerBands(prices, 20, 2);

    const idx = bars.length - 1;
    const currentPrice = prices[idx];
    const currentAtr = atr[idx] || (currentPrice * 0.01);
    const currentRsi = rsi[idx] || 50;
    const currentBand = bands[idx] || { upper: currentPrice * 1.02, lower: currentPrice * 0.98 };

    // 1. Classify Market Regime using Sovereign Classifier
    const regimeAssessment = this.marketRegimeClassifier.classifyRegime(bars);
    const { regime, riskAdjustmentFactor, confidence } = regimeAssessment;

    // 2. High-Volatility / Uncertain Regime: Strict Capital Protection Gate
    if (regime === "HIGH_VOLATILITY_UNCERTAIN" && riskAdjustmentFactor === 0.0) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: "STAND_ASIDE_VOLATILITY_SHOCK",
        regimeAssessment
      };
    }

    let side = null;
    let rationale = "";
    let confidenceScore = confidence || 80;

    // 3. Regime-Driven Bi-Directional Decision Engine
    if (regime === "BULLISH") {
      // Trend-following Long: 15M EMA 9 > 21 with RSI constructive momentum
      if (ema9[idx] > ema21[idx] && currentRsi >= 48) {
        side = "BUY";
        rationale = "BULLISH_MOMENTUM: Macro uptrend confirmed; 15M EMA 9 > 21 with constructive RSI continuation.";
        confidenceScore = Math.max(confidenceScore, 84);
      }
    } else if (regime === "BEARISH") {
      // Trend-following Short: 15M EMA 9 < 21 with RSI downward momentum
      if (ema9[idx] < ema21[idx] && currentRsi <= 52) {
        side = "SELL";
        rationale = "BEARISH_BREAKDOWN: Macro downtrend confirmed; 15M EMA 9 < 21 with downward continuation pressure.";
        confidenceScore = Math.max(confidenceScore, 84);
      }
    } else if (regime === "SIDEWAYS") {
      // Range-bound Mean Reversion
      if (currentPrice <= currentBand.lower && currentRsi <= 35) {
        side = "BUY";
        rationale = "SIDEWAYS_MEAN_REVERSION_BUY: Price pierced lower Bollinger band in range-bound market with oversold RSI.";
        confidenceScore = Math.max(confidenceScore, 78);
      } else if (currentPrice >= currentBand.upper && currentRsi >= 65) {
        side = "SELL";
        rationale = "SIDEWAYS_MEAN_REVERSION_SHORT: Price pierced upper Bollinger band in range-bound market with overbought RSI.";
        confidenceScore = Math.max(confidenceScore, 78);
      }
    } else if (regime === "HIGH_VOLATILITY_UNCERTAIN" && riskAdjustmentFactor > 0.0) {
      // Reduced-size volatility momentum breakout with wide stop
      if (ema9[idx] > ema21[idx] && currentRsi > 55) {
        side = "BUY";
        rationale = "HIGH_VOLATILITY_REDUCED_LONG: Volatility expansion with bullish directional bias (50% size limit).";
      } else if (ema9[idx] < ema21[idx] && currentRsi < 45) {
        side = "SELL";
        rationale = "HIGH_VOLATILITY_REDUCED_SHORT: Volatility expansion with bearish directional bias (50% size limit).";
      }
    }

    if (!side) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: "NO_CLEAR_REGIME_TRIGGER",
        regimeAssessment
      };
    }

    // Dynamic ATR-based Stop-Loss & Take-Profit Calculation
    const stopDistanceMultiplier = regime === "HIGH_VOLATILITY_UNCERTAIN" ? 2.0 : 1.5;
    const targetMultiplier = regime === "SIDEWAYS" ? 1.5 : 2.0;

    const stopLossDistance = Number((currentAtr * stopDistanceMultiplier).toFixed(2));
    const stopLoss = side === "BUY"
      ? Number((currentPrice - stopLossDistance).toFixed(2))
      : Number((currentPrice + stopLossDistance).toFixed(2));

    const targetDistance = Number((stopLossDistance * targetMultiplier).toFixed(2));
    const takeProfit = side === "BUY"
      ? Number((currentPrice + targetDistance).toFixed(2))
      : Number((currentPrice - targetDistance).toFixed(2));

    // Base quantity sizing scaled by risk adjustment factor & 18% capital target (strictly obeying 20-25% concentration cap)
    const targetNotional = 18000;
    const baseQuantity = Math.max(1, Math.floor(targetNotional / currentPrice));
    const suggestedQuantity = Math.max(1, Math.floor(baseQuantity * (riskAdjustmentFactor || 1.0)));

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      symbol,
      regime,
      regimeAssessment,
      opportunity: {
        symbol,
        market: "india",
        jurisdiction: "IN",
        regime,
        side,
        entryPrice: currentPrice,
        stopLoss,
        takeProfit,
        riskRewardRatio: targetMultiplier,
        confidenceScore,
        timeframe: "15m",
        rationale,
        suggestedQuantity,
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
