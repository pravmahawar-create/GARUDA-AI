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
const { DeltaExchangeBrokerAdapter } = require("../../services/alphaQuant/execution/brokerAdapter");

class CryptoAgent {
  constructor(options = {}) {
    this.agentId = "crypto_agent";
    this.agentName = "GARUDA Crypto Intelligence Agent";
    this.marketDataEngine = options.marketDataEngine || defaultMarketDataEngine;
    this.marketDataHub = options.marketDataHub || defaultMarketDataHub;
    this.marketRegimeClassifier = options.marketRegimeClassifier || defaultMarketRegimeClassifier;
    this.deltaBroker = options.deltaBroker || new DeltaExchangeBrokerAdapter(options.deltaOptions);
    this.supportedSymbols = ["BINANCE:BTCUSDT", "BINANCE:ETHUSDT", "BINANCE:SOLUSDT"];
  }

  toDeltaSymbol(symbol = "BINANCE:BTCUSDT") {
    const clean = String(symbol || "").trim().toUpperCase().replace(/^BINANCE:/, "");
    if (clean.endsWith("USDT")) {
      return clean.replace(/USDT$/, "USD");
    }
    return clean;
  }

  async verifyLiveDeltaQuote(symbol = "BINANCE:BTCUSDT") {
    const deltaSymbol = this.toDeltaSymbol(symbol);
    try {
      const quote = await this.deltaBroker.getQuote(deltaSymbol);
      return {
        connected: true,
        broker: "DELTA_EXCHANGE",
        symbol: quote.symbol || deltaSymbol,
        ltp: quote.ltp,
        markPrice: quote.markPrice,
        spotPrice: quote.spotPrice,
        quote
      };
    } catch (err) {
      return {
        connected: false,
        broker: "DELTA_EXCHANGE",
        symbol: deltaSymbol,
        error: err.message
      };
    }
  }

  async loadMarketBars(symbol = "BINANCE:BTCUSDT", timeframe = "15M", options = {}) {
    return this.marketDataHub.fetchBars(symbol, timeframe, options);
  }

  async analyzeMarketWithLiveQuote({ symbol = "BINANCE:BTCUSDT", bars15m = null, instrumentType = "SPOT" } = {}) {
    let resolvedBars = bars15m;
    let liveQuote = null;
    let marketDataError = null;
    if (!resolvedBars) {
      try {
        const hubRes = await this.loadMarketBars(symbol, "15M", { count: 60, limit: 60 });
        if (hubRes && Array.isArray(hubRes.bars) && hubRes.bars.length > 0) {
          resolvedBars = hubRes.bars;
        } else if (hubRes && (hubRes.error || hubRes.reason)) {
          marketDataError = hubRes.error || hubRes.reason;
        }
      } catch (err) {
        marketDataError = err && err.message ? err.message : "MARKET_DATA_FETCH_FAILED";
      }
    }
    liveQuote = await this.verifyLiveDeltaQuote(symbol);
    const analysis = this.analyzeMarket({ symbol, bars15m: resolvedBars, instrumentType });
    if (marketDataError && !analysis.error) {
      return {
        ...analysis,
        error: marketDataError,
        liveQuote
      };
    }
    return {
      ...analysis,
      liveQuote
    };
  }

  _roundPrice(value, referencePrice = value) {
    const ref = Math.abs(Number(referencePrice) || 0);
    const decimals = ref >= 100 ? 2 : ref >= 1 ? 4 : ref >= 0.01 ? 6 : 8;
    return Number((Number.isFinite(value) ? value : 0).toFixed(decimals));
  }

  analyzeMarket({ symbol = "BINANCE:BTCUSDT", bars15m = null, instrumentType = "SPOT", timeframe = "15m" } = {}) {
    if (!this.supportedSymbols.includes(symbol)) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "UNSUPPORTED_CRYPTO_ASSET" };
    }

    if (!Array.isArray(bars15m) || bars15m.length === 0) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        status: "UNAVAILABLE",
        reason: "MARKET_DATA_UNAVAILABLE"
      };
    }

    const bars = bars15m;
    if (bars.length < 30) {
      return { agentId: this.agentId, symbol, opportunity: null, status: "UNAVAILABLE", reason: "INSUFFICIENT_BARS" };
    }

    const hasInvalidBar = bars.some((b) => {
      if (!b || typeof b.close !== "number" || !Number.isFinite(b.close) || b.close <= 0) return true;
      if (b.open !== undefined && (typeof b.open !== "number" || !Number.isFinite(b.open) || b.open <= 0)) return true;
      if (b.high !== undefined && (typeof b.high !== "number" || !Number.isFinite(b.high) || b.high <= 0)) return true;
      if (b.low !== undefined && (typeof b.low !== "number" || !Number.isFinite(b.low) || b.low <= 0)) return true;
      if (typeof b.high === "number" && typeof b.low === "number" && b.high < b.low) return true;
      return false;
    });
    if (hasInvalidBar) {
      return { agentId: this.agentId, symbol, opportunity: null, status: "UNAVAILABLE", reason: "INVALID_BAR_DATA" };
    }

    const prices = bars.map((b) => b.close);
    const bands = this.marketDataEngine.calculateBollingerBands(prices, 20, 2);
    const rsi = this.marketDataEngine.calculateRSI(prices, 14);
    const atr = this.marketDataEngine.calculateATR(bars, 14);
    const ema20 = this.marketDataEngine.calculateEMA(prices, 20);
    const ema50 = this.marketDataEngine.calculateEMA(prices, 50);
    const volumeMA = this.marketDataEngine.calculateVolumeMA(bars, 20);

    const idx = bars.length - 1;
    const currentBar = bars[idx];
    const prevBar = bars[idx - 1];
    const currentPrice = prices[idx];
    const currentBand = bands[idx] || null;
    const currentRsi = rsi[idx] !== null && rsi[idx] !== undefined ? rsi[idx] : 50;
    const currentAtr = atr[idx] || (currentPrice * 0.015);
    const currentEma20 = ema20[idx];
    const currentEma50 = ema50[idx];
    const prevEma50 = idx >= 5 ? ema50[idx - 5] : null;
    const avgVol = volumeMA[idx] || currentBar.volume || 1;
    const volumeRatio = avgVol > 0 ? (currentBar.volume || 0) / avgVol : 1;
    const atrPct = currentPrice > 0 ? currentAtr / currentPrice : 0;

    // 1. Classify Market Regime
    const regimeAssessment = this.marketRegimeClassifier.classifyRegime(bars);
    const { regime, riskAdjustmentFactor, confidence, metrics = {} } = regimeAssessment;
    const adx = Number(metrics.adx || 0);

    // 2. Capital Preservation Regime Gates (Stand aside in shocks and choppy sideways)
    if (regime === "HIGH_VOLATILITY_UNCERTAIN") {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: "STAND_ASIDE_CRYPTO_VOLATILITY_SHOCK",
        regimeAssessment
      };
    }

    if (regime === "SIDEWAYS") {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: "STAND_ASIDE_SIDEWAYS_CHOP",
        regimeAssessment
      };
    }

    // 3. Trend, Volatility, and Volume Quality Gates
    if (bars.length < 55 || !currentEma20 || !currentEma50 || !prevEma50 || !currentBand) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: "INSUFFICIENT_BARS_FOR_TREND_FILTER",
        regimeAssessment
      };
    }

    if (adx < 25) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: "WEAK_TREND_ADX_BELOW_25",
        regimeAssessment
      };
    }

    if (atrPct < 0.005 || atrPct > 0.035) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: atrPct < 0.005 ? "LOW_VOLATILITY_FEE_DRAG_RISK" : "EXTREME_ATR_PERCENT_STAND_ASIDE",
        regimeAssessment
      };
    }

    if (volumeRatio < 1.0) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: "INSUFFICIENT_VOLUME_CONFIRMATION",
        regimeAssessment
      };
    }

    let side = null;
    let rationale = "";
    let confidenceScore = confidence || 75;

    // 4. Disciplined Trend-Pullback Decision Matrix (avoid chasing overextended outer-band moves)
    if (regime === "BULLISH") {
      const ema50Rising = currentEma50 > prevEma50;
      const rsiHealthy = currentRsi >= 48 && currentRsi <= 62;
      const pulledBackToEma20 = currentBar.low <= currentEma20 + currentAtr * 0.35 && currentPrice > currentEma20;
      const reversalConfirm = currentBar.close > prevBar.close;
      const notOverextended = currentPrice < currentBand.upper;

      if (ema50Rising && rsiHealthy && pulledBackToEma20 && reversalConfirm && notOverextended) {
        side = "BUY";
        rationale = "CRYPTO_BULLISH_PULLBACK: Confirmed EMA20 pullback in rising ADX>=25 uptrend with healthy RSI and volume.";
        confidenceScore = Math.max(confidenceScore, 80);
      }
    } else if (regime === "BEARISH") {
      const ema50Falling = currentEma50 < prevEma50;
      const rsiHealthy = currentRsi >= 38 && currentRsi <= 52;
      const pulledBackToEma20 = currentBar.high >= currentEma20 - currentAtr * 0.35 && currentPrice < currentEma20;
      const reversalConfirm = currentBar.close < prevBar.close;
      const notOverextended = currentPrice > currentBand.lower;

      if (ema50Falling && rsiHealthy && pulledBackToEma20 && reversalConfirm && notOverextended) {
        side = "SELL";
        rationale = "CRYPTO_BEARISH_PULLBACK: Confirmed EMA20 rally rejection in falling ADX>=25 downtrend with healthy RSI and volume.";
        confidenceScore = Math.max(confidenceScore, 80);
      }
    }

    if (!side) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: "NO_TREND_PULLBACK_TRIGGER",
        regimeAssessment
      };
    }

    const stopDistance = this._roundPrice(currentAtr * 2.0, currentPrice);
    const stopLoss = side === "BUY"
      ? this._roundPrice(currentPrice - stopDistance, currentPrice)
      : this._roundPrice(currentPrice + stopDistance, currentPrice);

    const riskRewardRatio = 2.0;
    const targetDistance = this._roundPrice(stopDistance * riskRewardRatio, currentPrice);
    const takeProfit = side === "BUY"
      ? this._roundPrice(currentPrice + targetDistance, currentPrice)
      : this._roundPrice(currentPrice - targetDistance, currentPrice);

    if (!Number.isFinite(stopDistance) || stopDistance <= 0 || stopLoss <= 0 || takeProfit <= 0) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: "INVALID_STOP_OR_TARGET_GEOMETRY",
        regimeAssessment
      };
    }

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
        riskRewardRatio,
        confidenceScore,
        timeframe,
        fundingRateEstimate: "0.01% / 8h",
        rationale,
        suggestedQuantity,
        timestamp: currentBar.timestamp
      }
    };
  }
}

const defaultCryptoAgent = new CryptoAgent();

module.exports = {
  CryptoAgent,
  defaultCryptoAgent
};
