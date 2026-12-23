/**
 * 🦅 GARUDA Alpha-Quant: 5-Factor Institutional Confluence Scorer
 * Calculates high-conviction probability score (0% to 100%).
 * Strictly filters out low-conviction noise: ONLY triggers when Score >= 75%.
 */

class ConfluenceScorer {
  constructor(options = {}) {
    this.minConfidenceThreshold = options.minConfidenceThreshold || 75; // 75% Hard rule
  }

  /**
   * Evaluate a single candle setup with surrounding context
   */
  evaluateSetup(currentCandle, history, benchmarkCandle = null, options = {}) {
    if (!currentCandle || !history || history.length < 20) {
      return { isQualified: false, score: 0, reason: 'Insufficient historical data', factors: [] };
    }

    const {
      close, high, low, open,
      ema9, ema21, ema50, ema200,
      rsi, macd, macdSignal, macdHist,
      volume, volumeRatio, vwap, atr, time
    } = currentCandle;

    const prevCandle = history[history.length - 1];

    // ==========================================
    // 0. TIME-OF-DAY INSTITUTIONAL FILTER (IST)
    // ==========================================
    const is24x7 = Boolean(options.is24x7 || options.assetClass === 'Crypto' || options.assetClass === 'Forex');
    if (!is24x7 && time instanceof Date) {
      const totalMinutesIST = (time.getUTCHours() * 60 + time.getUTCMinutes() + 330) % 1440;
      // Morning Window: 9:45 AM (585m) to 11:30 AM (690m)
      // Afternoon Window: 1:15 PM (795m) to 2:45 PM (885m)
      const inHighProbabilityWindow = (totalMinutesIST >= 585 && totalMinutesIST <= 690) ||
                                      (totalMinutesIST >= 795 && totalMinutesIST <= 885);

      if (!inHighProbabilityWindow) {
        return {
          isQualified: false,
          score: 0,
          direction: 'NEUTRAL',
          action: 'HOLD',
          reason: 'Outside high-conviction institutional window (Avoiding opening chop & lunch lull)',
          factors: []
        };
      }
    }

    // Benchmark trend classification: BULLISH, BEARISH, or SIDEWAYS
    let niftyTrend = 'SIDEWAYS';
    if (benchmarkCandle && benchmarkCandle.ema9 && benchmarkCandle.ema21) {
      if (benchmarkCandle.ema9 > benchmarkCandle.ema21 && benchmarkCandle.close >= benchmarkCandle.ema21) {
        niftyTrend = 'BULLISH';
      } else if (benchmarkCandle.ema9 < benchmarkCandle.ema21 && benchmarkCandle.close <= benchmarkCandle.ema21) {
        niftyTrend = 'BEARISH';
      }
    }

    const candleRange = high - low;
    const isStrongBullCandle = candleRange > 0 && ((close - low) / candleRange) >= 0.65 && close > open;
    const isStrongBearCandle = candleRange > 0 && ((high - close) / candleRange) >= 0.65 && close < open;

    // Over-extension check (distance from 21 EMA > 1.2% is chasing)
    const isOverExtended = ema21 ? (Math.abs(close - ema21) / ema21) > 0.012 : false;

    // ==========================================
    // 1. BULLISH SCORING PASS
    // ==========================================
    let bullScore = 0;
    const bullFactors = [];

    // Factor 1: Trend Alignment (Max 20 pts)
    if (ema9 && ema21 && ema50) {
      if (ema9 > ema21 && ema21 > ema50) {
        bullScore += 15;
        bullFactors.push('Strong Bullish Trend: 9 EMA > 21 EMA > 50 EMA');
      } else if (ema9 > ema21) {
        bullScore += 10;
        bullFactors.push('Short-term Bullish Momentum: 9 EMA > 21 EMA');
      }

      if (ema200 && close > ema200) {
        bullScore += 5;
        bullFactors.push('Above 200 EMA Baseline (Long-Term Bullish)');
      }
    }

    // Factor 2: Momentum - RSI & MACD (Max 20 pts)
    if (rsi != null) {
      if (rsi >= 54 && rsi <= 67) {
        bullScore += 10;
        bullFactors.push(`RSI Ideal Bullish Sweet-Spot (${rsi}) — High Velocity`);
      } else if (rsi > 50 && rsi < 54) {
        bullScore += 5;
        bullFactors.push(`RSI Bullish Bias (${rsi})`);
      }
    }

    if (macdHist != null && macdSignal != null) {
      if (macd > macdSignal && macdHist > 0) {
        bullScore += 10;
        bullFactors.push('MACD Line above Signal & Histogram Positive');
      } else if (macdHist > (prevCandle.macdHist || 0)) {
        bullScore += 5;
        bullFactors.push('MACD Histogram Expanding Green');
      }
    }

    // Factor 3: Institutional Volume Surge (Max 25 pts)
    if (volumeRatio >= 1.8 && isStrongBullCandle) {
      bullScore += 25;
      bullFactors.push(`Massive Institutional Volume Surge (${volumeRatio}x 20-period avg) with Conviction Close`);
    } else if (volumeRatio >= 1.4) {
      bullScore += 18;
      bullFactors.push(`High Institutional Participation (${volumeRatio}x avg volume)`);
    } else if (volumeRatio >= 1.15) {
      bullScore += 10;
      bullFactors.push(`Above Average Volume (${volumeRatio}x avg volume)`);
    }

    // Factor 4: VWAP & Price Action Breakout (Max 20 pts)
    if (vwap) {
      const recentHighs = history.slice(-5).map(c => c.high);
      const prev5High = Math.max(...recentHighs);

      if (close > vwap && close >= prev5High && isStrongBullCandle) {
        bullScore += 20;
        bullFactors.push('Decisive Price Action Breakout above 5-Candle High & VWAP');
      } else if (close > vwap && low >= vwap * 0.998) {
        bullScore += 12;
        bullFactors.push('Price strongly respecting VWAP as institutional support');
      }
    }

    // Factor 5: Benchmark / Market Tide Confluence (Max 15 pts)
    if (benchmarkCandle && benchmarkCandle.ema9 && benchmarkCandle.ema21) {
      if (benchmarkCandle.ema9 > benchmarkCandle.ema21 && benchmarkCandle.close > benchmarkCandle.open) {
        bullScore += 15;
        bullFactors.push('Market Tide Alignment: Nifty 50 Benchmark is Bullish');
      } else if (benchmarkCandle.close > (benchmarkCandle.vwap || benchmarkCandle.open)) {
        bullScore += 8;
        bullFactors.push('Nifty 50 in green territory');
      }
    } else {
      bullScore += 8;
    }

    // Deduct penalty if overextended or weak wick
    if (isOverExtended) {
      bullScore -= 20;
    }
    if (!isStrongBullCandle && bullScore > 0) {
      bullScore -= 10;
    }

    // ==========================================
    // 2. BEARISH SCORING PASS
    // ==========================================
    let bearScore = 0;
    const bearFactors = [];

    // Factor 1: Trend Alignment (Max 20 pts)
    if (ema9 && ema21 && ema50) {
      if (ema9 < ema21 && ema21 < ema50) {
        bearScore += 15;
        bearFactors.push('Strong Bearish Trend: 9 EMA < 21 EMA < 50 EMA');
      } else if (ema9 < ema21) {
        bearScore += 10;
        bearFactors.push('Short-term Bearish Momentum: 9 EMA < 21 EMA');
      }

      if (ema200 && close < ema200) {
        bearScore += 5;
        bearFactors.push('Below 200 EMA Baseline (Long-Term Bearish)');
      }
    }

    // Factor 2: Momentum - RSI & MACD (Max 20 pts)
    if (rsi != null) {
      if (rsi >= 33 && rsi <= 46) {
        bearScore += 10;
        bearFactors.push(`RSI Ideal Bearish Breakdown Zone (${rsi})`);
      } else if (rsi < 50 && rsi > 46) {
        bearScore += 5;
        bearFactors.push(`RSI Bearish Bias (${rsi})`);
      }
    }

    if (macdHist != null && macdSignal != null) {
      if (macd < macdSignal && macdHist < 0) {
        bearScore += 10;
        bearFactors.push('MACD Line below Signal & Histogram Negative');
      } else if (macdHist < (prevCandle.macdHist || 0)) {
        bearScore += 5;
        bearFactors.push('MACD Histogram Expanding Red');
      }
    }

    // Factor 3: Institutional Volume Surge (Max 25 pts)
    if (volumeRatio >= 1.8 && isStrongBearCandle) {
      bearScore += 25;
      bearFactors.push(`Massive Institutional Selling Volume (${volumeRatio}x 20-period avg)`);
    } else if (volumeRatio >= 1.4) {
      bearScore += 18;
      bearFactors.push(`High Institutional Distribution (${volumeRatio}x avg volume)`);
    } else if (volumeRatio >= 1.15) {
      bearScore += 10;
      bearFactors.push(`Above Average Volume (${volumeRatio}x avg volume)`);
    }

    // Factor 4: VWAP & Price Action Breakdown (Max 20 pts)
    if (vwap) {
      const recentLows = history.slice(-5).map(c => c.low);
      const prev5Low = Math.min(...recentLows);

      if (close < vwap && close <= prev5Low && isStrongBearCandle) {
        bearScore += 20;
        bearFactors.push('Decisive Price Action Breakdown below 5-Candle Low & VWAP');
      } else if (close < vwap) {
        bearScore += 12;
        bearFactors.push('Price rejected by VWAP resistance');
      }
    }

    // Factor 5: Benchmark / Market Tide Confluence (Max 15 pts)
    if (benchmarkCandle && benchmarkCandle.ema9 && benchmarkCandle.ema21) {
      if (benchmarkCandle.ema9 < benchmarkCandle.ema21 && benchmarkCandle.close < benchmarkCandle.open) {
        bearScore += 15;
        bearFactors.push('Market Tide Alignment: Nifty 50 Benchmark is Bearish');
      } else if (benchmarkCandle.close < (benchmarkCandle.vwap || benchmarkCandle.open)) {
        bearScore += 8;
        bearFactors.push('Nifty 50 in red territory');
      }
    } else {
      bearScore += 8;
    }

    // Deduct penalty if overextended or weak wick (symmetric with bullish pass, before ADX bonus)
    if (isOverExtended) {
      bearScore -= 20;
    }
    if (!isStrongBearCandle && bearScore > 0) {
      bearScore -= 10;
    }

    // ==========================================
    // 2B. MEAN-REVERSION / REVERSAL SCALP PASS (15-50 pt Bounces & Rejections)
    // ==========================================
    const prevRsi = prevCandle.rsi;
    const lowerWickRatio = candleRange > 0 ? ((Math.min(open, close) - low) / candleRange) : 0;
    const upperWickRatio = candleRange > 0 ? ((high - Math.max(open, close)) / candleRange) : 0;
    const nearBullSupport = Boolean(
      (ema21 && low <= ema21 * 1.002 && close >= ema21 * 0.998) ||
      (vwap && low <= vwap * 1.002 && close >= vwap * 0.998) ||
      (currentCandle.supertrend && low <= currentCandle.supertrend * 1.0025 && close >= currentCandle.supertrend * 0.998)
    );
    const nearBearResistance = Boolean(
      (ema21 && high >= ema21 * 0.998 && close <= ema21 * 1.002) ||
      (vwap && high >= vwap * 0.998 && close <= vwap * 1.002) ||
      (currentCandle.supertrend && high >= currentCandle.supertrend * 0.9975 && close <= currentCandle.supertrend * 1.002)
    );

    const isBullReversal = rsi != null && rsi >= 25 && rsi <= 42 && close > open && (
      (prevRsi != null && prevRsi < 35 && rsi > prevRsi) ||
      (rsi <= 35 && (isStrongBullCandle || lowerWickRatio >= 0.35)) ||
      (rsi <= 40 && nearBullSupport && isStrongBullCandle)
    );

    const isBearReversal = rsi != null && rsi >= 58 && rsi <= 75 && close < open && (
      (prevRsi != null && prevRsi > 65 && rsi < prevRsi) ||
      (rsi >= 65 && (isStrongBearCandle || upperWickRatio >= 0.35)) ||
      (rsi >= 60 && nearBearResistance && isStrongBearCandle)
    );

    let bullReversalScore = 0;
    const bullReversalFactors = [];
    if (isBullReversal) {
      bullReversalScore += 38;
      bullReversalFactors.push(`Oversold Mean-Reversion Bounce (RSI ${rsi} turning up)`);
      if (nearBullSupport) {
        bullReversalScore += 18;
        bullReversalFactors.push('Bounce from Key Support (EMA21 / VWAP / SuperTrend)');
      }
      if (isStrongBullCandle || lowerWickRatio >= 0.35) {
        bullReversalScore += 15;
        bullReversalFactors.push('Bullish Reversal Candle / Lower Rejection Wick');
      }
      if (volumeRatio >= 1.15) {
        bullReversalScore += 15;
        bullReversalFactors.push(`Reversal Volume Confirmation (${volumeRatio}x avg)`);
      } else if (volumeRatio >= 0.9) {
        bullReversalScore += 8;
        bullReversalFactors.push(`Steady Reversal Participation (${volumeRatio}x avg)`);
      }
    }

    let bearReversalScore = 0;
    const bearReversalFactors = [];
    if (isBearReversal) {
      bearReversalScore += 38;
      bearReversalFactors.push(`Overbought Mean-Reversion Rejection (RSI ${rsi} turning down)`);
      if (nearBearResistance) {
        bearReversalScore += 18;
        bearReversalFactors.push('Rejection from Key Resistance (EMA21 / VWAP / SuperTrend)');
      }
      if (isStrongBearCandle || upperWickRatio >= 0.35) {
        bearReversalScore += 15;
        bearReversalFactors.push('Bearish Rejection Candle / Upper Wick');
      }
      if (volumeRatio >= 1.15) {
        bearReversalScore += 15;
        bearReversalFactors.push(`Breakdown Volume Confirmation (${volumeRatio}x avg)`);
      } else if (volumeRatio >= 0.9) {
        bearReversalScore += 8;
        bearReversalFactors.push(`Steady Selling Participation (${volumeRatio}x avg)`);
      }
    }

    // Factor 6: ADX Trend Strength & Chop Guard (aligned with docs/preregistration-GQ-INTRADAY-002.md: ADX < 22)
    const adx = currentCandle.adx;
    const minAdx = options.minAdx !== undefined ? Number(options.minAdx) : 22;
    const allowMeanReversion = options.allowMeanReversion !== undefined ? Boolean(options.allowMeanReversion) : false;
    const isLowAdxChop = (adx != null && adx < minAdx);
    if (isLowAdxChop && (!allowMeanReversion || (!isBullReversal && !isBearReversal))) {
      bullScore = 0;
      bearScore = 0;
      bullFactors.push(`HARD VETO: Market in Consolidation Chop (ADX: ${adx} < ${minAdx})`);
      bearFactors.push(`HARD VETO: Market in Consolidation Chop (ADX: ${adx} < ${minAdx})`);
    } else {
      if (isLowAdxChop) {
        // Trend momentum paused in chop, allow mean-reversion reversal scalps
        bullScore = 0;
        bearScore = 0;
      } else if (adx != null && adx >= 25) {
        if (bullScore > 0) {
          bullScore += 15;
          bullFactors.push(`Strong Directional Trend (ADX: ${adx} ≥ 25)`);
        }
        if (bearScore > 0) {
          bearScore += 15;
          bearFactors.push(`Strong Directional Trend (ADX: ${adx} ≥ 25)`);
        }
      } else if (adx != null && adx >= minAdx) {
        if (bullScore > 0) {
          bullScore += 8;
          bullFactors.push(`Intraday Trend Momentum Active (ADX: ${adx} ≥ ${minAdx})`);
        }
        if (bearScore > 0) {
          bearScore += 8;
          bearFactors.push(`Intraday Trend Momentum Active (ADX: ${adx} ≥ ${minAdx})`);
        }
      }
    }

    // Benchmark tide adjustment (weighted instead of hard zeroing so two-way scalps survive)
    if (niftyTrend === 'BEARISH' && bullScore > 0) {
      bullScore -= 10;
      bullFactors.push('Counter-Trend Caution: Benchmark EMA9 < EMA21 (-10 Pts)');
    } else if (niftyTrend === 'BULLISH' && bearScore > 0) {
      bearScore -= 10;
      bearFactors.push('Counter-Trend Caution: Benchmark EMA9 > EMA21 (-10 Pts)');
    }

    // Merge Trend Momentum vs Mean-Reversion Scalp on each side
    let bullSetupType = 'TREND_MOMENTUM';
    if (allowMeanReversion && bullReversalScore > bullScore) {
      bullScore = bullReversalScore;
      bullFactors.length = 0;
      bullFactors.push(...bullReversalFactors);
      bullSetupType = 'MEAN_REVERSION_SCALP';
    }
    let bearSetupType = 'TREND_MOMENTUM';
    if (allowMeanReversion && bearReversalScore > bearScore) {
      bearScore = bearReversalScore;
      bearFactors.length = 0;
      bearFactors.push(...bearReversalFactors);
      bearSetupType = 'MEAN_REVERSION_SCALP';
    }

    // Factor 6B: RSI Exhaustion Veto (Never chase extreme overbought Calls or extreme oversold Puts)
    if (rsi != null && rsi > 75) {
      bullScore = 0;
      bullFactors.push(`HARD VETO: RSI Overbought Exhaustion (RSI ${rsi} > 75) — Call Chase Blocked`);
    }
    if (rsi != null && rsi < 25) {
      bearScore = 0;
      bearFactors.push(`HARD VETO: RSI Oversold Exhaustion (RSI ${rsi} < 25) — Put Chase Blocked`);
    }
    // Factor 7: Big-3 Heavyweights Confluence (Reliance, HDFC Bank, ICICI Bank)
    if (options.heavyweights && Array.isArray(options.heavyweights) && options.heavyweights.length > 0) {
      let bullHeavyweightCount = 0;
      let bearHeavyweightCount = 0;

      for (const hw of options.heavyweights) {
        if (!hw.candle) continue;
        const hwClose = hw.candle.close;
        const hwOpen = hw.candle.open;
        const hwVwap = hw.candle.vwap || hwOpen;
        const hwEma9 = hw.candle.ema9;
        const hwEma21 = hw.candle.ema21;

        const isHwBull = hwClose >= hwOpen && hwClose >= hwVwap && (!hwEma9 || hwEma9 >= (hwEma21 || 0));
        const isHwBear = hwClose <= hwOpen && hwClose <= hwVwap && (!hwEma9 || hwEma9 <= (hwEma21 || 0));

        if (isHwBull) bullHeavyweightCount++;
        if (isHwBear) bearHeavyweightCount++;
      }

      if (bullHeavyweightCount >= 2 && bullScore > 0) {
        bullScore += 8;
        bullFactors.push(`Big-3 Heavyweights Confirmation (${bullHeavyweightCount}/3 Green Institutional Support)`);
      } else if (bearHeavyweightCount >= 2 && bullScore > 0) {
        bullScore -= 10;
        bullFactors.push(`Heavyweights Divergence (${bearHeavyweightCount}/3 Red Dragging Down) (-10 Pts)`);
      }

      if (bearHeavyweightCount >= 2 && bearScore > 0) {
        bearScore += 8;
        bearFactors.push(`Big-3 Heavyweights Breakdown Confirmation (${bearHeavyweightCount}/3 Red Dragging Down)`);
      } else if (bullHeavyweightCount >= 2 && bearScore > 0) {
        bearScore -= 10;
        bearFactors.push(`Heavyweights Divergence (${bullHeavyweightCount}/3 Green Supporting) (-10 Pts)`);
      }
    }

    // Factor 8: Multi-Timeframe Fractal Matrix Adjustment (15m Macro Alignment)
    if (options.macro15m) {
      const macro = options.macro15m.macroTrend;
      if (macro === 'BULLISH') {
        if (bullScore > 0) {
          bullScore += 10;
          bullFactors.push('Multi-Timeframe Alignment: 15m Macro Trend is Bullish (+10 Pts)');
        }
        if (bearScore > 0) {
          bearScore -= 10;
          bearFactors.push('Counter-Trend 15m Macro Bullish (-10 Pts)');
        }
      } else if (macro === 'BEARISH') {
        if (bearScore > 0) {
          bearScore += 10;
          bearFactors.push('Multi-Timeframe Alignment: 15m Macro Trend is Bearish (+10 Pts)');
        }
        if (bullScore > 0) {
          bullScore -= 10;
          bullFactors.push('Counter-Trend 15m Macro Bearish (-10 Pts)');
        }
      }
    }

    // Factor 9: Market Breadth Advance/Decline Adjustment
    if (options.marketBreadth) {
      const breadth = options.marketBreadth.breadth;
      if (breadth === 'STRONG_BULLISH') {
        if (bullScore > 0) {
          bullScore += 10;
          bullFactors.push(`Broad Institutional Participation: ${options.marketBreadth.advancePercent}% Constituents Green (+10 Pts)`);
        }
        if (bearScore > 0) {
          bearScore -= 10;
          bearFactors.push(`Counter-Breadth Penalty: ${options.marketBreadth.advancePercent}% Constituents Green (-10 Pts)`);
        }
      } else if (breadth === 'STRONG_BEARISH') {
        if (bearScore > 0) {
          bearScore += 10;
          bearFactors.push(`Broad Institutional Selling: ${100 - options.marketBreadth.advancePercent}% Constituents Red (+10 Pts)`);
        }
        if (bullScore > 0) {
          bullScore -= 10;
          bullFactors.push(`Counter-Breadth Penalty: ${100 - options.marketBreadth.advancePercent}% Constituents Red (-10 Pts)`);
        }
      }
    }

    // Factor 10: Option Chain PCR & Gamma Squeeze Adjustment
    if (options.optionChain) {
      const oc = options.optionChain;
      if (oc.gammaSqueezeRisk && bullScore > 0) {
        bullScore += 15;
        bullFactors.push(`Gamma Squeeze Imminent: Spot crossing Call Wall (₹${oc.callResistanceWall}) — Call Writers Trapped`);
      }
      if (oc.pcr < 0.65) {
        if (bearScore > 0) {
          bearScore -= 10;
          bearFactors.push(`Oversold PCR Caution (${oc.pcr}) (-10 Pts)`);
        }
        if (bullScore > 0) {
          bullScore += 10;
          bullFactors.push(`Oversold Contrarian Tail: PCR (${oc.pcr}) ripe for mean-reversion bounce (+10 Pts)`);
        }
      } else if (oc.pcr > 1.45) {
        if (bullScore > 0) {
          bullScore -= 10;
          bullFactors.push(`Overbought PCR Caution (${oc.pcr}) (-10 Pts)`);
        }
        if (bearScore > 0) {
          bearScore += 10;
          bearFactors.push(`Overbought Fatigue: PCR (${oc.pcr}) ripe for profit-taking pullback (+10 Pts)`);
        }
      }
    }

    // Determine winning side (capped 0..100)
    const isBull = bullScore >= bearScore;
    const finalScore = Math.min(100, Math.max(0, isBull ? bullScore : bearScore));
    const direction = isBull ? 'BULLISH' : 'BEARISH';
    const action = isBull ? 'BUY' : 'SELL';
    const setupType = isBull ? bullSetupType : bearSetupType;
    const expectedHoldMinutes = setupType === 'MEAN_REVERSION_SCALP' ? '10–20 min' : '15–25 min';
    const factors = isBull ? bullFactors : bearFactors;

    const isQualified = finalScore >= this.minConfidenceThreshold && (
      !options.requireMacroAligned ||
      !options.macro15m ||
      (direction === 'BULLISH' && options.macro15m.macroTrend === 'BULLISH') ||
      (direction === 'BEARISH' && options.macro15m.macroTrend === 'BEARISH')
    );

    // Dynamic Risk & Targets with Volatility Breathing Room & Quick Breakeven Lock
    const effectiveAtr = atr || (close * 0.002);
    const recentLows = history.slice(-4).map(c => c.low);
    const recentHighs = history.slice(-4).map(c => c.high);
    const swingLow = Math.min(...recentLows);
    const swingHigh = Math.max(...recentHighs);

    let stopLoss, target1, target2, riskAmount;
    if (isBull) {
      stopLoss = Number((swingLow - (effectiveAtr * 0.35)).toFixed(2));
      riskAmount = Number((close - stopLoss).toFixed(2));
      // Guard against abnormal risk (0.07% floor for 3m/5m intraday scalps up to 2.5% cap)
      if (riskAmount < close * 0.0007 || riskAmount > close * 0.025) {
        return { isQualified: false, score: 0, reason: 'Risk amount outside safe parameters', factors };
      }
      target1 = Number((close + riskAmount * 0.9).toFixed(2)); // Quick 1:1 Partial Profit & Breakeven Lock
      target2 = Number((close + riskAmount * 1.8).toFixed(2)); // 1:1.8 R:R Jackpot
    } else {
      stopLoss = Number((swingHigh + (effectiveAtr * 0.35)).toFixed(2));
      riskAmount = Number((stopLoss - close).toFixed(2));
      if (riskAmount < close * 0.0007 || riskAmount > close * 0.025) {
        return { isQualified: false, score: 0, reason: 'Risk amount outside safe parameters', factors };
      }
      target1 = Number((close - riskAmount * 0.9).toFixed(2));
      target2 = Number((close - riskAmount * 1.8).toFixed(2));
    }

    return {
      isQualified,
      score: finalScore,
      direction,
      action,
      setupType,
      expectedHoldMinutes,
      time: currentCandle.time,
      entry: close,
      price: close,
      stopLoss,
      target1,
      target2,
      riskPerShare: riskAmount,
      rewardPerShare: Number((riskAmount * 2.0).toFixed(2)),
      riskRewardRatio: '1:2.0',
      factors,
      romanHindiSummary: this.buildRomanHindiSummary(direction, close, finalScore, factors, stopLoss, target1, target2, expectedHoldMinutes)
    };
  }

  buildRomanHindiSummary(direction, price, score, factors, sl, t1, t2, expectedHoldMinutes = '10–25 min') {
    const dirText = direction === 'BULLISH' ? 'Bullish (Kareedna / BUY)' : 'Bearish (Bechna / SELL)';
    return `Ye setup ${score}% strong ${dirText} probability show kar raha hai. ` +
      `Entry: ₹${price} | Stop-Loss: ₹${sl} | Target 1: ₹${t1} | Target 2: ₹${t2} | Hold Window: ${expectedHoldMinutes}. ` +
      `Kyunki: ${factors.slice(0, 2).join(' aur ')}.`;
  }
}

module.exports = {
  ConfluenceScorer
};
