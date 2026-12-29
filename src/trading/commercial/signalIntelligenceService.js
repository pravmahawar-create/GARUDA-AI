/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Track A2: GARUDA Signal Intelligence Service
 * Market regime detection, quantitative telemetry, and algorithmic research feeds
 */

const { defaultMarketDataEngine } = require("../shared/marketDataEngine");

class SignalIntelligenceService {
  constructor(options = {}) {
    this.marketDataEngine = options.marketDataEngine || defaultMarketDataEngine;
  }

  /**
   * Detects market regime from OHLCV bars.
   * Regimes:
   * - BULL_TRENDING
   * - BEAR_TRENDING
   * - MEAN_REVERTING_RANGE
   * - HIGH_VOLATILITY_EXPANSION
   */
  detectMarketRegime(bars) {
    if (!bars || bars.length < 30) {
      return { regime: "UNKNOWN", confidence: 0, reason: "Insufficient bars" };
    }

    const prices = bars.map((b) => b.close);
    const ema20 = this.marketDataEngine.calculateEMA(prices, 20);
    const ema50 = this.marketDataEngine.calculateEMA(prices, 50);
    const rsi = this.marketDataEngine.calculateRSI(prices, 14);
    const bands = this.marketDataEngine.calculateBollingerBands(prices, 20, 2);

    const lastIdx = bars.length - 1;
    const currPrice = prices[lastIdx];
    const currEma20 = ema20[lastIdx];
    const currEma50 = ema50[lastIdx];
    const currRSI = rsi[lastIdx] || 50;
    const currBand = bands[lastIdx] || { bandwidth: 0.05 };

    let regime = "MEAN_REVERTING_RANGE";
    let confidence = 70;
    let primaryDriver = "Price consolidating within standard deviation envelope";

    if (currPrice > currEma20 && currEma20 > currEma50 && currRSI > 55) {
      regime = "BULL_TRENDING";
      confidence = currRSI > 65 ? 85 : 75;
      primaryDriver = "Price trading above 20 & 50 EMAs with positive momentum";
    } else if (currPrice < currEma20 && currEma20 < currEma50 && currRSI < 45) {
      regime = "BEAR_TRENDING";
      confidence = currRSI < 35 ? 85 : 75;
      primaryDriver = "Price trading below 20 & 50 EMAs with downward pressure";
    } else if (currBand.bandwidth > 0.08) {
      regime = "HIGH_VOLATILITY_EXPANSION";
      confidence = 80;
      primaryDriver = "Bollinger bandwidth expansion indicating regime shift / breakout";
    }

    return {
      regime,
      confidence,
      primaryDriver,
      metrics: {
        currentPrice: currPrice,
        ema20: currEma20,
        ema50: currEma50,
        rsi: currRSI,
        bandwidth: currBand.bandwidth
      },
      timestamp: bars[lastIdx].timestamp
    };
  }

  /**
   * Generates research telemetry and algorithmic opportunity feed.
   */
  generateResearchFeed(symbol = "NSE:NIFTY50", bars = null) {
    const targetBars = bars || this.marketDataEngine.generateSyntheticBars({ symbol, count: 60 });
    const regimeData = this.detectMarketRegime(targetBars);
    const lastBar = targetBars[targetBars.length - 1];

    const support = Number((Math.min(...targetBars.slice(-20).map((b) => b.low))).toFixed(2));
    const resistance = Number((Math.max(...targetBars.slice(-20).map((b) => b.high))).toFixed(2));

    let signalDirection = "NEUTRAL";
    if (regimeData.regime === "BULL_TRENDING") signalDirection = "LONG_BIAS";
    else if (regimeData.regime === "BEAR_TRENDING") signalDirection = "SHORT_BIAS";

    return {
      symbol,
      feedType: "QUANTITATIVE_RESEARCH_TELEMETRY",
      regulatoryNotice: "Algorithmic market research feed. Does not constitute personal investment advice or financial advisory services under SEBI (RA) Regulations.",
      regime: regimeData.regime,
      regimeConfidence: regimeData.confidence,
      signalDirection,
      levels: {
        currentPrice: lastBar.close,
        estimatedSupport: support,
        estimatedResistance: resistance,
        atrRange: Number((resistance - support).toFixed(2))
      },
      invalidationCriteria: signalDirection === "LONG_BIAS"
        ? `Long bias invalidated if price closes below support level of ${support}`
        : signalDirection === "SHORT_BIAS"
        ? `Short bias invalidated if price closes above resistance level of ${resistance}`
        : "No active directional bias; consolidation within range envelope",
      timestamp: lastBar.timestamp
    };
  }

  /**
   * Generates multi-timeframe signal confirmation with confidence scoring and invalidation criteria.
   */
  generateMultiTimeframeSignal({ symbol = "NSE:NIFTY50", tenantId = "client_enterprise" }) {
    const bars15m = this.marketDataEngine.generateSyntheticBars({ symbol, count: 60, intervalMinutes: 15 });
    const bars1h = this.marketDataEngine.generateSyntheticBars({ symbol, count: 60, intervalMinutes: 60 });
    const bars1d = this.marketDataEngine.generateSyntheticBars({ symbol, count: 60, intervalMinutes: 1440 });

    const regime15m = this.detectMarketRegime(bars15m);
    const regime1h = this.detectMarketRegime(bars1h);
    const regime1d = this.detectMarketRegime(bars1d);

    const regimes = [regime15m.regime, regime1h.regime, regime1d.regime];
    const bullCount = regimes.filter((r) => r === "BULL_TRENDING").length;
    const bearCount = regimes.filter((r) => r === "BEAR_TRENDING").length;

    let overallDirection = "NEUTRAL";
    let alignmentScore = 50;
    if (bullCount >= 2) {
      overallDirection = "BULLISH_CONFLUENCE";
      alignmentScore = bullCount === 3 ? 92 : 75;
    } else if (bearCount >= 2) {
      overallDirection = "BEARISH_CONFLUENCE";
      alignmentScore = bearCount === 3 ? 92 : 75;
    }

    const currentPrice = bars15m[bars15m.length - 1].close;
    const support = Number((Math.min(...bars15m.slice(-15).map((b) => b.low))).toFixed(2));
    const resistance = Number((Math.max(...bars15m.slice(-15).map((b) => b.high))).toFixed(2));

    const symUpper = String(symbol || "").toUpperCase();
    const currencySymbol = (symUpper.startsWith("BINANCE:") || symUpper.endsWith("USDT") || symUpper.startsWith("NASDAQ:") || symUpper.startsWith("CME:") || symUpper.startsWith("NYSE:") || symUpper === "FX:EURUSD")
      ? "$"
      : symUpper.endsWith("EUR") ? "€"
      : symUpper.endsWith("GBP") ? "£"
      : "₹";
    const currencyTag = (symUpper.startsWith("BINANCE:") || symUpper.endsWith("USDT")) ? " USDT" : "";

    return {
      reportId: `sig_${Date.now()}_${symbol.replace(/[^a-zA-Z0-9]/g, "_")}`,
      tenantId,
      symbol,
      confluenceDirection: overallDirection,
      confidenceScore: alignmentScore,
      timeframeRegimes: {
        "15M": regime15m,
        "1H": regime1h,
        "1D": regime1d
      },
      currentPrice,
      supportLevel: support,
      resistanceLevel: resistance,
      invalidationCriteria: overallDirection.includes("BULLISH")
        ? `Strict stop / invalidation on breakdown below ${currencySymbol}${support}${currencyTag}`
        : overallDirection.includes("BEARISH")
        ? `Strict stop / invalidation on breakout above ${currencySymbol}${resistance}${currencyTag}`
        : "Mean-reversion boundaries active; monitor range breakout",
      complianceNotice: "GARUDA Signal Intelligence provides quantitative research telemetry only. Independent decision-making required. Zero guaranteed returns.",
      generatedAt: new Date().toISOString()
    };
  }
}

const defaultSignalIntelligenceService = new SignalIntelligenceService();

module.exports = {
  SignalIntelligenceService,
  defaultSignalIntelligenceService
};
