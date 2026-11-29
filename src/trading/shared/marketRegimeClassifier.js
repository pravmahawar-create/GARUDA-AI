/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.2)
 * Track Q1: Sovereign Market Regime Classifier & Microstructure Layer
 * 
 * Classifies market conditions into 4 sovereign regimes:
 * 1. BULLISH (Upward Trend, Long Momentum, Breakouts)
 * 2. BEARISH (Downward Trend, Short Breakdowns, Bearish Momentum)
 * 3. SIDEWAYS (Range-Bound, Mean Reversion, Support/Resistance)
 * 4. HIGH_VOLATILITY_UNCERTAIN (Volatility Shock, Stand Aside / Sizing Reduction)
 * 
 * Rule: Do not force trades in uncertain regimes. Capital preservation is sovereign.
 */

const { defaultMarketDataEngine } = require("./marketDataEngine");

class MarketRegimeClassifier {
  constructor(options = {}) {
    this.marketDataEngine = options.marketDataEngine || defaultMarketDataEngine;
  }

  /**
   * Calculates Directional Movement Index (DMI) and ADX (14-period).
   */
  calculateADX(bars, period = 14) {
    if (!bars || bars.length < period * 2) {
      return { adx: 20, plusDI: 20, minusDI: 20 };
    }

    const tr = [];
    const plusDM = [];
    const minusDM = [];

    for (let i = 1; i < bars.length; i++) {
      const h = bars[i].high;
      const l = bars[i].low;
      const ph = bars[i - 1].high;
      const pl = bars[i - 1].low;
      const pc = bars[i - 1].close;

      const currentTR = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
      tr.push(currentTR);

      const upMove = h - ph;
      const downMove = pl - l;

      if (upMove > downMove && upMove > 0) {
        plusDM.push(upMove);
      } else {
        plusDM.push(0);
      }

      if (downMove > upMove && downMove > 0) {
        minusDM.push(downMove);
      } else {
        minusDM.push(0);
      }
    }

    // Smoothed values over initial period
    let smoothTR = tr.slice(0, period).reduce((a, b) => a + b, 0);
    let smoothPlusDM = plusDM.slice(0, period).reduce((a, b) => a + b, 0);
    let smoothMinusDM = minusDM.slice(0, period).reduce((a, b) => a + b, 0);

    const dxValues = [];

    for (let i = period; i < tr.length; i++) {
      smoothTR = smoothTR - (smoothTR / period) + tr[i];
      smoothPlusDM = smoothPlusDM - (smoothPlusDM / period) + plusDM[i];
      smoothMinusDM = smoothMinusDM - (smoothMinusDM / period) + minusDM[i];

      const plusDI = smoothTR > 0 ? (smoothPlusDM / smoothTR) * 100 : 0;
      const minusDI = smoothTR > 0 ? (smoothMinusDM / smoothTR) * 100 : 0;
      const diDiff = Math.abs(plusDI - minusDI);
      const diSum = plusDI + minusDI;
      const dx = diSum > 0 ? (diDiff / diSum) * 100 : 0;
      dxValues.push({ dx, plusDI, minusDI });
    }

    if (dxValues.length < period) {
      const latest = dxValues[dxValues.length - 1] || { dx: 20, plusDI: 20, minusDI: 20 };
      return {
        adx: Number(latest.dx.toFixed(2)),
        plusDI: Number(latest.plusDI.toFixed(2)),
        minusDI: Number(latest.minusDI.toFixed(2))
      };
    }

    const recentDX = dxValues.slice(-period).map((d) => d.dx);
    const adx = recentDX.reduce((a, b) => a + b, 0) / period;
    const latest = dxValues[dxValues.length - 1];

    return {
      adx: Number(adx.toFixed(2)),
      plusDI: Number(latest.plusDI.toFixed(2)),
      minusDI: Number(latest.minusDI.toFixed(2))
    };
  }

  /**
   * Evaluates market regime across OHLCV bars.
   * Returns complete regime assessment with quantitative metrics.
   */
  classifyRegime(bars) {
    if (!bars || !Array.isArray(bars) || bars.length < 30) {
      return {
        regime: "HIGH_VOLATILITY_UNCERTAIN",
        confidence: 50,
        riskAdjustmentFactor: 0.0,
        suggestedActions: ["STAND_ASIDE"],
        reason: "INSUFFICIENT_BARS_FOR_REGIME_CLASSIFICATION",
        metrics: {}
      };
    }

    const prices = bars.map((b) => b.close);
    const lastIdx = bars.length - 1;
    const currentPrice = prices[lastIdx];

    // 1. Moving Averages
    const emaFast = this.marketDataEngine.calculateEMA(prices, 20);
    const emaSlow = this.marketDataEngine.calculateEMA(prices, 50);
    const fastVal = emaFast[lastIdx];
    const slowVal = emaSlow[lastIdx];

    // 2. Momentum & Oscillator
    const rsiArr = this.marketDataEngine.calculateRSI(prices, 14);
    const currentRsi = rsiArr[lastIdx] !== null ? rsiArr[lastIdx] : 50;

    // 3. Volatility Indicators
    const atrArr = this.marketDataEngine.calculateATR(bars, 14);
    const currentAtr = atrArr[lastIdx] || (currentPrice * 0.015);
    
    // Calculate historical baseline ATR (average of past 20 ATR values)
    const validAtrs = atrArr.slice(Math.max(0, lastIdx - 20), lastIdx).filter(Boolean);
    const baselineAtr = validAtrs.length > 0
      ? validAtrs.reduce((a, b) => a + b, 0) / validAtrs.length
      : currentAtr;
    const atrExpansionRatio = baselineAtr > 0 ? Number((currentAtr / baselineAtr).toFixed(2)) : 1.0;

    // 4. Bollinger Bands & Bandwidth
    const bands = this.marketDataEngine.calculateBollingerBands(prices, 20, 2);
    const currentBand = bands[lastIdx] || { upper: currentPrice * 1.02, lower: currentPrice * 0.98, bandwidth: 0.04 };
    const bandwidth = currentBand.bandwidth || 0.04;

    // 5. Trend Strength via ADX / DMI
    const { adx, plusDI, minusDI } = this.calculateADX(bars, 14);

    // 6. Volume Surge
    const volumeMA = this.marketDataEngine.calculateVolumeMA(bars, 20);
    const currentVol = bars[lastIdx].volume || 1000;
    const avgVol = volumeMA[lastIdx] || currentVol;
    const volumeRatio = avgVol > 0 ? Number((currentVol / avgVol).toFixed(2)) : 1.0;

    const metrics = {
      currentPrice,
      emaFast: fastVal,
      emaSlow: slowVal,
      rsi: currentRsi,
      adx,
      plusDI,
      minusDI,
      atr: currentAtr,
      baselineAtr,
      atrExpansionRatio,
      bandwidth,
      volumeRatio
    };

    // --- REGIME 4: HIGH_VOLATILITY / UNCERTAIN GATES ---
    // Extreme ATR expansion (>= 1.8x) or extreme bandwidth shock or chaotic RSI reversals
    const isVolatilityShock = atrExpansionRatio >= 1.85 || bandwidth > 0.085;
    const isAbnormalBarRange = (bars[lastIdx].high - bars[lastIdx].low) > (currentAtr * 2.5);

    if (isVolatilityShock || isAbnormalBarRange) {
      return {
        regime: "HIGH_VOLATILITY_UNCERTAIN",
        confidence: 85,
        riskAdjustmentFactor: isVolatilityShock && atrExpansionRatio > 2.2 ? 0.0 : 0.5,
        suggestedActions: isVolatilityShock && atrExpansionRatio > 2.2
          ? ["STAND_ASIDE", "HALT_NEW_ENTRIES"]
          : ["REDUCE_SIZE_50PCT", "WIDE_STOP_LOSS", "VOLATILITY_PROTECTION"],
        reason: `VOLATILITY_EXPANSION_DETECTED: ATR expansion ratio is ${atrExpansionRatio}x (threshold 1.85x), bandwidth ${bandwidth}`,
        metrics
      };
    }

    // --- REGIME 1: BULLISH REGIME GATES ---
    // Fast EMA > Slow EMA, Price > Slow EMA, plusDI > minusDI, RSI >= 48, ADX >= 18
    const isEmaBullish = fastVal && slowVal && fastVal > slowVal && currentPrice >= slowVal;
    const isDmiBullish = plusDI >= minusDI;
    const isRsiBullish = currentRsi >= 48;

    if (isEmaBullish && isDmiBullish && isRsiBullish && adx >= 18) {
      const confidence = Math.min(95, Math.round(50 + (adx * 0.4) + (currentRsi > 60 ? 15 : 0)));
      return {
        regime: "BULLISH",
        confidence,
        riskAdjustmentFactor: 1.0,
        suggestedActions: [
          "EVALUATE_LONG_ENTRIES",
          "MOMENTUM_BREAKOUT_BUY",
          "EMA_PULLBACK_BUY"
        ],
        reason: `BULLISH_TREND_CONFIRMED: EMA20 (${fastVal}) > EMA50 (${slowVal}), RSI ${currentRsi}, ADX ${adx} with +DI dominant.`,
        metrics
      };
    }

    // --- REGIME 2: BEARISH REGIME GATES ---
    // Fast EMA < Slow EMA, Price <= Slow EMA, minusDI > plusDI, RSI <= 52, ADX >= 18
    const isEmaBearish = fastVal && slowVal && fastVal < slowVal && currentPrice <= slowVal;
    const isDmiBearish = minusDI > plusDI;
    const isRsiBearish = currentRsi <= 52;

    if (isEmaBearish && isDmiBearish && isRsiBearish && adx >= 18) {
      const confidence = Math.min(95, Math.round(50 + (adx * 0.4) + (currentRsi < 40 ? 15 : 0)));
      return {
        regime: "BEARISH",
        confidence,
        riskAdjustmentFactor: 1.0,
        suggestedActions: [
          "EVALUATE_SHORT_ENTRIES",
          "BEARISH_BREAKDOWN_SHORT",
          "EMA_RALLY_SHORT"
        ],
        reason: `BEARISH_TREND_CONFIRMED: EMA20 (${fastVal}) < EMA50 (${slowVal}), RSI ${currentRsi}, ADX ${adx} with -DI dominant.`,
        metrics
      };
    }

    // --- REGIME 3: SIDEWAYS / RANGE-BOUND GATES ---
    // ADX < 20 or EMAs compressed (< 0.35% apart) or RSI between 42 and 58
    const emaCompression = (fastVal && slowVal) ? Math.abs(fastVal - slowVal) / slowVal : 0;
    const isCompressed = emaCompression < 0.0035;
    const isNonTrending = adx < 20;

    if (isNonTrending || isCompressed) {
      return {
        regime: "SIDEWAYS",
        confidence: 80,
        riskAdjustmentFactor: 0.8,
        suggestedActions: [
          "MEAN_REVERSION_SNIPER",
          "SUPPORT_RESISTANCE_RANGE",
          "RSI_OVERSOLD_OVERBOUGHT_FADE"
        ],
        reason: `SIDEWAYS_RANGE_CONFIRMED: ADX ${adx} (< 20) with EMA compression ${(emaCompression * 100).toFixed(2)}%. Range-bound conditions.`,
        metrics
      };
    }

    // Default Fallback: Moderate Volatility Consolidation
    return {
      regime: "SIDEWAYS",
      confidence: 65,
      riskAdjustmentFactor: 0.75,
      suggestedActions: ["STAND_ASIDE", "MEAN_REVERSION_ONLY"],
      reason: "AMBIGUOUS_TREND_CONSOLIDATION: Moving averages neutral, moderate momentum.",
      metrics
    };
  }
}

const defaultMarketRegimeClassifier = new MarketRegimeClassifier();

module.exports = {
  MarketRegimeClassifier,
  defaultMarketRegimeClassifier
};
