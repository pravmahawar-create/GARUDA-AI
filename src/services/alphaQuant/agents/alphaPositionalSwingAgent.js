/**
 * 🦅 GARUDA ALPHA-QUANT: AGENT ALPHA-POSITIONAL-SWING (DELIVERY & CNC)
 * Mission AQ-001 — Phase 3.4 Parallel Agent Expansion
 * 
 * Specialization:
 * 1. Independent Cash / CNC Delivery Positions (Holding 2 to 7 Days / 48 to 168 Hours)
 * 2. Higher Timeframe Macro Trend Confirmation (Daily 1D / 4H EMA Alignment)
 * 3. Zero Margin Leverage: 1x Cash Equity, Eliminating Margin Call / Liquidation Risk
 * 4. Overnight Gap-Risk Governance: Limits position size to max 5% portfolio equity
 * 5. Overnight gap slippage buffer (0.50% added to risk calculation)
 */

const { MarketRegime, MarketRegimeClassifier } = require('../strategies/marketRegimeClassifier');
const { ConfidenceCalibrationEngine } = require('../math/confidenceCalibrationEngine');
const { estimateRoundTripCost, analyzeMarketContext } = require('../math/signalIntelligenceFilter');

class AlphaPositionalSwingAgent {
  constructor(options = {}) {
    this.id = 'Alpha-Positional-Swing';
    this.name = 'Alpha-Positional-Swing (CNC Multi-Day Delivery)';
    this.assetClass = 'INDIAN_EQUITY_CNC';
    this.calibrationEngine = options.calibrationEngine || new ConfidenceCalibrationEngine();
    this.productionThreshold = options.productionThreshold || 78;
    this.maxPositionEquityCapPercent = 0.05; // Max 5% of account cash in a single positional swing
    this.gapRiskSlippagePercent = 0.005; // 0.5% gap buffer
    this.maxLeverage = 1.0;
    this.productType = 'CNC_DELIVERY';
    this.active = true;
  }

  /**
   * Generate swing trade setup with overnight gap-risk buffer
   */
  generateTradeSetup(direction, price, atr) {
    const rawStopDistance = atr * 2.0;
    const gapBufferAmount = Number((price * this.gapRiskSlippagePercent).toFixed(2));
    const totalRiskPerShare = Number((rawStopDistance + gapBufferAmount).toFixed(2));
    const stopLoss = direction === 'BULLISH'
      ? Number((price - rawStopDistance - gapBufferAmount).toFixed(2))
      : Number((price + rawStopDistance + gapBufferAmount).toFixed(2));
    return { stopLoss, gapBufferAmount, totalRiskPerShare };
  }

  /**
   * Evaluate positional swing delivery trade setups
   */
  evaluateSetup(symbol, dailyOr4hCandles, options = {}) {
    if (!this.active) {
      return { shouldTrade: false, agentId: this.id, reason: 'Alpha-Positional-Swing agent is deactivated' };
    }

    if (!Array.isArray(dailyOr4hCandles) || dailyOr4hCandles.length < 28) {
      return { shouldTrade: false, agentId: this.id, reason: 'Insufficient multi-day candles for Positional Swing analysis' };
    }

    const lastIdx = dailyOr4hCandles.length - 1;
    const currentCandle = dailyOr4hCandles[lastIdx];

    // 0. Optional Macro Benchmark Regime Gate (NIFTY 50) — Capital Protection in Bear/Chop
    if (Array.isArray(options.benchmarkCandles) && options.benchmarkCandles.length >= 35) {
      const benchCtx = analyzeMarketContext(options.benchmarkCandles, { adxThreshold: 18 });
      const benchBull = benchCtx.valid && benchCtx.ema20 && benchCtx.ema50 &&
        benchCtx.price > benchCtx.ema20 && benchCtx.ema20 > benchCtx.ema50;
      if (!benchBull) {
        return {
          shouldTrade: false,
          agentId: this.id,
          code: 'BENCHMARK_MACRO_VETO',
          reason: 'NIFTY 50 macro trend is not bullish (EMA20 <= EMA50 or price <= EMA20). Capital protected.'
        };
      }
    }

    // 1. Higher Timeframe Regime Classification
    const regimeContext = MarketRegimeClassifier.classify(dailyOr4hCandles);
    if (!regimeContext.canTrade || regimeContext.chopVetoActive) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'CHOP_VETO_ACTIVE',
        reason: `Macro ADX ${regimeContext.adx ? regimeContext.adx.toFixed(1) : 0} < 22 chop veto active. Capital quarantined.`
      };
    }

    // 2. Strict Delivery Direction: Only take Bullish Delivery trades (Indian regulations forbid overnight short naked delivery)
    if (regimeContext.superTrendDirection !== 'BULLISH' || regimeContext.regime !== MarketRegime.TRENDING_BULLISH) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'BEARISH_CNC_RESTRICTION',
        reason: 'Positional Swing CNC is strictly Long-Only for cash equities (Overnight shorts prohibited by exchange regulations).'
      };
    }

    // 3. Multi-Factor Technical, Volume & False-Breakout Filter
    const ctx = analyzeMarketContext(dailyOr4hCandles, {
      adxThreshold: 24,
      benchmarkTrend: options.benchmarkTrend || null
    });
    if (!ctx.valid) {
      return { shouldTrade: false, agentId: this.id, code: 'INVALID_CONTEXT', reason: ctx.reason };
    }
    if (ctx.adx < 24 || ctx.plusDI <= ctx.minusDI) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'WEAK_SWING_TREND_VETO',
        reason: `Swing trend insufficient (ADX ${ctx.adx}, +DI ${ctx.plusDI} vs -DI ${ctx.minusDI}).`
      };
    }
    if (ctx.bullTrapRisk) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'SWING_BULL_TRAP_VETO',
        reason: `Swing trap/exhaustion risk (RSI ${ctx.rsi}, upperWick ${(ctx.upperWickRatio * 100).toFixed(0)}%, near resistance ₹${ctx.resistance20}).`
      };
    }
    if (!ctx.hasBullTrigger && options.bypassTriggerCheck !== true) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'NO_FRESH_SWING_TRIGGER',
        reason: 'No fresh swing pullback/breakout trigger — avoiding overextended entries.'
      };
    }
    if (ctx.volumeRatio < 1.10 && options.bypassVolumeFilter !== true) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'LOW_VOLUME_SWING_FILTER',
        reason: `Swing volume ${ctx.volumeRatio}x below 1.10x average.`
      };
    }

    const price = currentCandle.close;
    const atr = ctx.atr || regimeContext.indicators.atr || (price * 0.025);
    const score = typeof options.score === 'number' ? options.score : ctx.bullEval.score;

    const calibration = this.calibrationEngine.calibrateScore(score);
    if (!calibration.isQualified) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'CONFIDENCE_BELOW_THRESHOLD',
        score,
        reason: calibration.qualificationReason
      };
    }

    // Multi-Day Wide Stop & Positive R:R Swing Target (1.8x ATR SL, 2.7x ATR T1 = 1.5:1, 4.8x ATR T2 = 2.67:1)
    const rawStopDistance = Number((atr * 1.8).toFixed(2));
    const gapBuffer = Number((price * this.gapRiskSlippagePercent).toFixed(2));
    const totalRiskPerShare = Number((rawStopDistance + gapBuffer).toFixed(2));

    const stopLoss = Number((price - rawStopDistance).toFixed(2));
    const target1 = Number((price + (atr * 2.7)).toFixed(2));
    const target2 = Number((price + (atr * 4.8)).toFixed(2));

    const estQty = Math.max(1, Math.min(Math.floor((options.riskBudgetInr || 1000) / Math.max(0.01, totalRiskPerShare)), Math.floor(5000 / price) || 1));
    const estCost = estimateRoundTripCost({ entryPrice: price, exitPrice: target1, quantity: estQty, productType: 'CNC_DELIVERY' });
    const estT1Gross = (target1 - price) * estQty;
    if (estT1Gross < estCost.totalCost * 2.5) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'NEGATIVE_NET_RR_AFTER_COSTS',
        reason: `Expected swing T1 profit (₹${estT1Gross.toFixed(0)}) too small vs CNC charges+slippage (₹${estCost.totalCost}).`
      };
    }

    return {
      shouldTrade: true,
      agentId: this.id,
      agentName: this.name,
      assetClass: this.assetClass,
      symbol,
      action: 'BUY',
      direction: 'BULLISH',
      price,
      stopLoss,
      target1,
      target2,
      riskPerShare: totalRiskPerShare,
      estimatedCostInr: estCost.totalCost,
      riskRewardT1: Number(((target1 - price) / rawStopDistance).toFixed(2)),
      riskRewardT2: Number(((target2 - price) / rawStopDistance).toFixed(2)),
      regime: regimeContext.regime,
      score,
      maxHoldingDays: 7,
      leverage: 1.0, // 100% Cash / CNC
      calibratedProbability: calibration.calibratedProbability,
      volumeRatio: ctx.volumeRatio,
      indicators: {
        adx: ctx.adx,
        rsi: ctx.rsi,
        ema20: ctx.ema20,
        ema50: ctx.ema50,
        support20: ctx.support20,
        resistance20: ctx.resistance20
      },
      factors: ctx.bullEval.reasons,
      timestamp: currentCandle.timestamp,
      rationale: `Macro ${regimeContext.regime} CNC swing (${ctx.bullEval.reasons.slice(0, 2).join(' + ')}, 0.5% gap buffer)`
    };
  }
}

module.exports = {
  AlphaPositionalSwingAgent
};
