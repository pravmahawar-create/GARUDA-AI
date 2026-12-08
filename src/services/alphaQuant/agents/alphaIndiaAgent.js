/**
 * 🦅 GARUDA ALPHA-QUANT: AGENT ALPHA-INDIA (NSE EQUITIES & DERIVATIVES)
 * Mission AQ-001 — Phase 3.4 Parallel Agent Expansion
 * 
 * Specialization:
 * 1. NSE Equities (Nifty 50, Liquid Midcaps), Futures & Options
 * 2. Remediates sluggish bullish trend exits via Adaptive Target 1 (1.0x ATR profit lock + breakeven stop trail)
 * 3. Volume confirmation filter: rejects low-volume false breakouts (volume >= 1.1x 20-period average)
 * 4. Strict Intraday Session Governance: No new entries after 14:45 IST, square-off before 15:15 IST
 * 5. Strict RiskSentinel delegation: Zero broker connection, zero bypass
 */

const { MarketRegime, MarketRegimeClassifier } = require('../strategies/marketRegimeClassifier');
const { ConfidenceCalibrationEngine } = require('../math/confidenceCalibrationEngine');
const { toMs, estimateRoundTripCost, analyzeMarketContext } = require('../math/signalIntelligenceFilter');

class AlphaIndiaAgent {
  constructor(options = {}) {
    this.id = 'Alpha-India';
    this.name = 'Alpha-India (NSE MIS & Derivatives)';
    this.assetClass = 'INDIAN_EQUITY_MIS';
    this.exchange = 'NSE';
    this.currency = 'INR';
    this.calibrationEngine = options.calibrationEngine || new ConfidenceCalibrationEngine();
    this.productionThreshold = options.productionThreshold || 78;
    this.allowOpeningBellBullEntries = options.allowOpeningBellBullEntries !== undefined ? options.allowOpeningBellBullEntries : false;
    this.active = true;
  }

  /**
   * Verify if current time allows new intraday MIS entries (09:15 IST to 14:45 IST)
   * With Opening Bell Whip Protection: Bullish entries allowed only after 10:15 IST.
   */
  isWithinEntrySession(timestamp, direction = 'BULLISH') {
    const d = timestamp ? new Date(toMs(timestamp)) : new Date();
    // Convert to IST (UTC + 5:30)
    const istHours = (d.getUTCHours() + 5 + Math.floor((d.getUTCMinutes() + 30) / 60)) % 24;
    const istMinutes = (d.getUTCMinutes() + 30) % 60;
    const totalMinutes = (istHours * 60) + istMinutes;

    const entryOpenMinutes = (direction === 'BULLISH' && !this.allowOpeningBellBullEntries)
      ? (10 * 60) + 15  // 10:15 IST
      : (9 * 60) + 15;   // 09:15 IST
    const entryCloseMinutes = (14 * 60) + 45; // 14:45 IST

    return totalMinutes >= entryOpenMinutes && totalMinutes <= entryCloseMinutes;
  }

  /**
   * Check trading session with flexible time or timestamp input
   */
  isWithinTradingSession(timeOrTimestamp, direction = 'BULLISH') {
    if (typeof timeOrTimestamp === 'string' && timeOrTimestamp.includes(':') && !timeOrTimestamp.includes('T')) {
      const [h, m] = timeOrTimestamp.split(':').map(Number);
      const totalMinutes = (h * 60) + m;
      const openMin = (direction === 'BULLISH' && !this.allowOpeningBellBullEntries) ? (10 * 60 + 15) : (9 * 60 + 15);
      return totalMinutes >= openMin && totalMinutes <= (14 * 60 + 45);
    }
    return this.isWithinEntrySession(timeOrTimestamp, direction);
  }

  /**
   * Validate volume confirmation against moving average
   */
  validateVolumeConfirmation(currentVol, avgVol = 1) {
    const ratio = avgVol > 0 ? (currentVol / avgVol) : 1.0;
    return {
      isConfirmed: ratio >= 1.05,
      volumeRatio: Number(ratio.toFixed(2))
    };
  }

  /**
   * Generate adaptive trade setup (Adaptive T1 1.0x ATR for Bullish)
   */
  generateTradeSetup(direction, price, atr) {
    const stopDistance = Number((atr * 1.5).toFixed(2));
    const stopLoss = direction === 'BULLISH'
      ? Number((price - stopDistance).toFixed(2))
      : Number((price + stopDistance).toFixed(2));
    const target1Distance = direction === 'BULLISH'
      ? Number((atr * 1.0).toFixed(2))
      : Number((stopDistance * 1.5).toFixed(2));
    const target1 = direction === 'BULLISH'
      ? Number((price + target1Distance).toFixed(2))
      : Number((price - target1Distance).toFixed(2));
    const target2 = direction === 'BULLISH'
      ? Number((price + (stopDistance * 3.0)).toFixed(2))
      : Number((price - (stopDistance * 3.0)).toFixed(2));
    return { stopLoss, target1, target2, stopDistance };
  }

  /**
   * Analyze market candle window and evaluate qualified trade proposals
   */
  evaluateSetup(symbol, candles, options = {}) {
    if (!this.active) {
      return { shouldTrade: false, agentId: this.id, reason: 'Alpha-India agent is deactivated' };
    }

    if (!Array.isArray(candles) || candles.length < 28) {
      return { shouldTrade: false, agentId: this.id, reason: 'Insufficient candles for Alpha-India analysis (min 28 required)' };
    }

    const lastIdx = candles.length - 1;
    const currentCandle = candles[lastIdx];

    // Evaluate session against actual execution timestamp (Next-Bar Open Execution), fallback to candle timestamp
    const execTimestamp = options.executionTimestamp || (options.nextCandle && options.nextCandle.timestamp) || currentCandle.timestamp;

    // Session entry check
    if (!this.isWithinEntrySession(execTimestamp) && options.bypassSessionCheck !== true) {
      return {
        shouldTrade: false,
        agentId: this.id,
        reason: 'Outside permitted intraday entry window (09:15 - 14:45 IST)'
      };
    }

    // 1. Regime Classification & Hard Chop Veto
    const regimeContext = MarketRegimeClassifier.classify(candles);
    if (!regimeContext.canTrade || regimeContext.chopVetoActive) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'CHOP_VETO_ACTIVE',
        reason: `ADX ${regimeContext.adx ? regimeContext.adx.toFixed(1) : 0} < 22 chop veto active. Capital preserved.`
      };
    }

    // 2. Full Technical, False-Breakout & Trigger Intelligence
    const ctx = analyzeMarketContext(candles, {
      adxThreshold: 24,
      benchmarkTrend: options.benchmarkTrend || null
    });
    if (!ctx.valid) {
      return { shouldTrade: false, agentId: this.id, code: 'INVALID_CONTEXT', reason: ctx.reason };
    }
    if (ctx.adx < 24) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'WEAK_TREND_ADX_VETO',
        reason: `ADX ${ctx.adx.toFixed(1)} < 24 — trend strength insufficient after costs.`
      };
    }

    // 3. Volume Confirmation Filter (Prevent low-volume false breakouts)
    const volumeRatio = ctx.volumeRatio;
    if (volumeRatio < 1.15 && options.bypassVolumeFilter !== true) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'LOW_VOLUME_FILTER',
        reason: `Volume ${volumeRatio.toFixed(2)}x is below required 1.15x 20-bar average.`
      };
    }

    const price = currentCandle.close;
    const atr = ctx.atr || regimeContext.indicators.atr || (price * 0.01);
    const stDir = regimeContext.superTrendDirection;

    let direction = null;
    let action = null;

    if (regimeContext.regime === MarketRegime.TRENDING_BULLISH && stDir === 'BULLISH') {
      direction = 'BULLISH';
      action = 'BUY';
      if (!this.isWithinEntrySession(execTimestamp, 'BULLISH') && options.bypassSessionCheck !== true) {
        return {
          shouldTrade: false,
          agentId: this.id,
          code: 'OPENING_BELL_WHIP_FILTER',
          reason: 'Bullish entries restricted before 10:15 IST to avoid morning opening auction whips. Capital preserved.'
        };
      }
      if (ctx.bullTrapRisk) {
        return {
          shouldTrade: false,
          agentId: this.id,
          code: 'FALSE_BREAKOUT_TRAP_VETO',
          reason: `Bull trap risk detected (RSI ${ctx.rsi}, upperWick ${(ctx.upperWickRatio * 100).toFixed(0)}%, near resistance ₹${ctx.resistance20}).`
        };
      }
      if (!ctx.hasBullTrigger && options.bypassTriggerCheck !== true) {
        return {
          shouldTrade: false,
          agentId: this.id,
          code: 'NO_FRESH_TRIGGER',
          reason: 'No fresh SuperTrend/EMA/pullback trigger — avoiding mid-trend chasing.'
        };
      }
    } else if (regimeContext.regime === MarketRegime.TRENDING_BEARISH && stDir === 'BEARISH') {
      direction = 'BEARISH';
      action = 'SELL';
      if (ctx.bearTrapRisk) {
        return {
          shouldTrade: false,
          agentId: this.id,
          code: 'FALSE_BREAKDOWN_TRAP_VETO',
          reason: `Bear trap risk detected (RSI ${ctx.rsi}, lowerWick ${(ctx.lowerWickRatio * 100).toFixed(0)}%, near support ₹${ctx.support20}).`
        };
      }
      if (!ctx.hasBearTrigger && options.bypassTriggerCheck !== true) {
        return {
          shouldTrade: false,
          agentId: this.id,
          code: 'NO_FRESH_TRIGGER',
          reason: 'No fresh bearish breakdown/pullback trigger — avoiding overtrading.'
        };
      }
    } else if (regimeContext.regime === MarketRegime.VOLATILITY_EXPANSION) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'NSE_BREAKOUT_QUARANTINED',
        reason: 'NSE Breakout Volatility is quarantined pending volatility squeeze filter. Negative expectancy trades prevented.'
      };
    } else {
      return {
        shouldTrade: false,
        agentId: this.id,
        reason: `Regime ${regimeContext.regime} with SuperTrend ${stDir} does not offer a verified trend edge`
      };
    }

    // 4. Real Computed Confluence Score & Calibration Check (Zero hardcoded score fallback)
    const computedEval = direction === 'BULLISH' ? ctx.bullEval : ctx.bearEval;
    const score = typeof options.score === 'number' ? options.score : computedEval.score;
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

    // 5. Positive Expectancy R:R Geometry & Net Cost Gate
    const stopDistance = Number((atr * 1.50).toFixed(2));
    const t1Distance = Number((atr * 2.00).toFixed(2)); // 1.33:1 at T1
    const t2Distance = Number((atr * 3.50).toFixed(2)); // 2.33:1 at T2

    const stopLoss = direction === 'BULLISH'
      ? Number((price - stopDistance).toFixed(2))
      : Number((price + stopDistance).toFixed(2));

    const target1 = direction === 'BULLISH'
      ? Number((price + t1Distance).toFixed(2))
      : Number((price - t1Distance).toFixed(2));

    const target2 = direction === 'BULLISH'
      ? Number((price + t2Distance).toFixed(2))
      : Number((price - t2Distance).toFixed(2));

    const estQty = Math.max(1, Math.min(Math.floor((options.riskBudgetInr || 1000) / Math.max(0.01, stopDistance)), Math.floor(25000 / price)));
    const estCost = estimateRoundTripCost({ entryPrice: price, exitPrice: target1, quantity: estQty, productType: 'MIS' });
    const estT1Gross = t1Distance * estQty;
    if (estT1Gross < estCost.totalCost * 2.5) {
      return {
        shouldTrade: false,
        agentId: this.id,
        code: 'NEGATIVE_NET_RR_AFTER_COSTS',
        reason: `Expected T1 profit (₹${estT1Gross.toFixed(0)}) too small vs estimated charges+slippage (₹${estCost.totalCost}).`
      };
    }

    return {
      shouldTrade: true,
      agentId: this.id,
      agentName: this.name,
      assetClass: this.assetClass,
      symbol,
      action,
      direction,
      price,
      stopLoss,
      target1,
      target2,
      riskPerShare: stopDistance,
      estimatedCostInr: estCost.totalCost,
      riskRewardT1: Number((t1Distance / stopDistance).toFixed(2)),
      riskRewardT2: Number((t2Distance / stopDistance).toFixed(2)),
      regime: regimeContext.regime,
      score,
      calibratedProbability: calibration.calibratedProbability,
      volumeRatio: Number(volumeRatio.toFixed(2)),
      indicators: {
        adx: ctx.adx,
        rsi: ctx.rsi,
        vwap: ctx.vwap,
        ema20: ctx.ema20,
        support20: ctx.support20,
        resistance20: ctx.resistance20
      },
      factors: computedEval.reasons,
      timestamp: currentCandle.timestamp,
      rationale: `${direction} ${computedEval.reasons.slice(0, 2).join(' + ')} (ADX ${ctx.adx}, RSI ${ctx.rsi}, Vol ${volumeRatio.toFixed(2)}x)`
    };
  }
}

module.exports = {
  AlphaIndiaAgent
};
