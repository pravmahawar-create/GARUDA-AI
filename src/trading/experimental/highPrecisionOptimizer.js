/**
 * 🦅 GARUDA Commercial Trading Platform (CTP-02)
 * High-Precision Quantitative Strategy Optimizer
 * 
 * MODULE: src/trading/experimental/highPrecisionOptimizer.js
 * PURPOSE: Researches systematic alpha improvements targeting high win rates
 *          and positive net expectancy after statutory costs, without curve-fitting
 *          or fabricating metrics.
 * GOVERNANCE: Fully isolated research module. AQ-004 untouched.
 */

const { BacktestEngine } = require('../shared/backtestEngine');
const { defaultMarketDataEngine } = require('../shared/marketDataEngine');

class HighPrecisionOptimizer {
    constructor() {
        this.engine = new BacktestEngine();
        this.marketDataEngine = defaultMarketDataEngine;
    }

    /**
     * Helper to compute ADX on a series of OHLCV bars
     */
    calculateADX(bars, period = 14) {
        if (!bars || bars.length < period * 2) return new Array(bars ? bars.length : 0).fill(null);
        const tr = [];
        const plusDM = [];
        const minusDM = [];

        for (let i = 0; i < bars.length; i++) {
            if (i === 0) {
                tr.push(bars[i].high - bars[i].low);
                plusDM.push(0);
                minusDM.push(0);
                continue;
            }
            const curH = bars[i].high;
            const curL = bars[i].low;
            const prevC = bars[i - 1].close;
            const prevH = bars[i - 1].high;
            const prevL = bars[i - 1].low;

            const trueRange = Math.max(curH - curL, Math.abs(curH - prevC), Math.abs(curL - prevC));
            tr.push(trueRange);

            const upMove = curH - prevH;
            const downMove = prevL - curL;

            plusDM.push((upMove > downMove && upMove > 0) ? upMove : 0);
            minusDM.push((downMove > upMove && downMove > 0) ? downMove : 0);
        }

        const smoothedTR = [tr.slice(0, period).reduce((a, b) => a + b, 0)];
        const smoothedPlusDM = [plusDM.slice(0, period).reduce((a, b) => a + b, 0)];
        const smoothedMinusDM = [minusDM.slice(0, period).reduce((a, b) => a + b, 0)];

        for (let i = period; i < bars.length; i++) {
            smoothedTR.push(smoothedTR[smoothedTR.length - 1] - (smoothedTR[smoothedTR.length - 1] / period) + tr[i]);
            smoothedPlusDM.push(smoothedPlusDM[smoothedPlusDM.length - 1] - (smoothedPlusDM[smoothedPlusDM.length - 1] / period) + plusDM[i]);
            smoothedMinusDM.push(smoothedMinusDM[smoothedMinusDM.length - 1] - (smoothedMinusDM[smoothedMinusDM.length - 1] / period) + minusDM[i]);
        }

        const dx = [];
        for (let i = 0; i < smoothedTR.length; i++) {
            const diPlus = smoothedTR[i] > 0 ? (smoothedPlusDM[i] / smoothedTR[i]) * 100 : 0;
            const diMinus = smoothedTR[i] > 0 ? (smoothedMinusDM[i] / smoothedTR[i]) * 100 : 0;
            const sum = diPlus + diMinus;
            const diff = Math.abs(diPlus - diMinus);
            dx.push(sum === 0 ? 0 : (diff / sum) * 100);
        }

        const adxResult = new Array(period - 1).fill(null);
        if (dx.length >= period) {
            let initialADX = dx.slice(0, period).reduce((a, b) => a + b, 0) / period;
            adxResult.push(initialADX);
            for (let i = period; i < dx.length; i++) {
                const prev = adxResult[adxResult.length - 1];
                adxResult.push((prev * (period - 1) + dx[i]) / period);
            }
        }

        while (adxResult.length < bars.length) adxResult.unshift(null);
        return adxResult;
    }

    /**
     * Builds executable strategyFn closure with customizable quantitative filters
     */
    buildStrategyFn(bars, options = {}) {
        const {
            strategyModel = 'DONCHIAN_BREAKOUT', // 'DONCHIAN_BREAKOUT' | 'EMA_TREND_PULLBACK' | 'MOMENTUM_SNIPER'
            donchianPeriod = 20,
            volumeMultiplier = 1.5,
            rsiThreshold = 55,
            atrMultiplier = 2.0,
            riskRewardRatio = 2.5,
            adxThreshold = 0,
            trendEmaPeriod = 0,
            sessionFilter = false,
            candleBodyThreshold = 0,
            breakevenAtrTrigger = null
        } = options;

        const prices = bars.map(b => b.close);
        const donchian = this.marketDataEngine.calculateDonchianChannel(bars, donchianPeriod);
        const rsi = this.marketDataEngine.calculateRSI(prices, 14);
        const atr = this.marketDataEngine.calculateATR(bars, 14);
        const volumeMA = this.marketDataEngine.calculateVolumeMA(bars, 20);
        const emaTrend = trendEmaPeriod > 0 ? this.marketDataEngine.calculateEMA(prices, trendEmaPeriod) : null;
        const adx = adxThreshold > 0 ? this.calculateADX(bars, 14) : null;

        return (i, barHistory, currentPosition) => {
            if (i < Math.max(donchianPeriod, trendEmaPeriod, 25)) return "HOLD";

            const currentBar = barHistory[i];
            const prevBar = barHistory[i - 1];

            // In-trade management: Breakeven Stop Adjustment
            if (currentPosition && breakevenAtrTrigger !== null) {
                const gain = currentBar.high - currentPosition.entryPrice;
                const atrVal = atr[i] || 40.0;
                if (gain >= atrVal * breakevenAtrTrigger) {
                    // Lock stop to entry + approximate friction (~25 pts on Nifty index value)
                    const costBuffer = 25.0;
                    if (currentPosition.stopLoss < currentPosition.entryPrice + costBuffer) {
                        currentPosition.stopLoss = currentPosition.entryPrice + costBuffer;
                    }
                }
            }

            // Entry Gate 1: Session Time Filter (avoid mid-day chop 11:30 - 13:15 IST)
            if (sessionFilter && currentBar.sessionBar && currentBar.sessionBar >= 10 && currentBar.sessionBar <= 16) {
                return "HOLD";
            }

            // Entry Gate 2: Candle Body Morphology
            if (candleBodyThreshold > 0) {
                const candleRange = currentBar.high - currentBar.low;
                const candleBody = currentBar.close - currentBar.open;
                if (candleRange <= 0 || (candleBody / candleRange) < candleBodyThreshold) {
                    return "HOLD";
                }
            }

            // Entry Gate 3: Higher Timeframe Trend Alignment
            if (emaTrend && prevBar && prevBar.close <= emaTrend[i - 1]) {
                return "HOLD";
            }

            // Entry Gate 4: ADX Trend Strength
            if (adx && adx[i] !== null && adx[i] < adxThreshold) {
                return "HOLD";
            }

            // STRATEGY MODEL LOGIC:
            if (strategyModel === 'DONCHIAN_BREAKOUT') {
                const priorDonchian = donchian[i - 1];
                const currentRsi = rsi[i];
                const currentAtr = atr[i] || 40.0;
                const currentVol = currentBar.volume;
                const avgVol = volumeMA[i];

                if (!priorDonchian || !avgVol) return "HOLD";

                const isBreakout = currentBar.close > priorDonchian.upper;
                const isVolumeSurge = currentVol > (avgVol * volumeMultiplier);
                const isRsiBullish = currentRsi > rsiThreshold;

                if (isBreakout && isVolumeSurge && isRsiBullish && !currentPosition) {
                    const stopLossDist = currentAtr * atrMultiplier;
                    const takeProfitDist = stopLossDist * riskRewardRatio;
                    return {
                        action: "BUY",
                        reason: "DONCHIAN_ENHANCED_BREAKOUT",
                        stopLossDistance: stopLossDist,
                        takeProfitDistance: takeProfitDist,
                        trailingAtr: stopLossDist
                    };
                }

                if (currentPosition && currentBar.close < priorDonchian.lower) {
                    return { action: "SELL", reason: "DONCHIAN_LOWER_BREAKDOWN" };
                }
            }
            else if (strategyModel === 'EMA_TREND_PULLBACK') {
                // Mean Reversion / Pullback Sniper
                // Price is in strong trend (Close > EMA50, ADX > 20), pulls back to Donchian Mid, then closes green
                const priorDonchian = donchian[i - 1];
                const currentAtr = atr[i] || 40.0;
                if (!priorDonchian) return "HOLD";

                const donchianMid = (priorDonchian.upper + priorDonchian.lower) / 2;
                const isPullbackTouch = currentBar.low <= donchianMid && currentBar.close >= donchianMid;
                const isGreenBar = currentBar.close > currentBar.open;
                const isRsiHealthy = rsi[i] >= 45 && rsi[i] <= 68;

                if (isPullbackTouch && isGreenBar && isRsiHealthy && !currentPosition) {
                    const stopLossDist = currentAtr * atrMultiplier;
                    const takeProfitDist = stopLossDist * riskRewardRatio;
                    return {
                        action: "BUY",
                        reason: "EMA_PULLBACK_REVERSAL",
                        stopLossDistance: stopLossDist,
                        takeProfitDistance: takeProfitDist,
                        trailingAtr: stopLossDist
                    };
                }
            }
            else if (strategyModel === 'MOMENTUM_SNIPER') {
                // High-conviction impulse entry: Breakout + Volume >= 2.0x + RSI > 60 + ADX > 25
                const priorDonchian = donchian[i - 1];
                const currentAtr = atr[i] || 40.0;
                const avgVol = volumeMA[i];
                if (!priorDonchian || !avgVol) return "HOLD";

                const isBreakout = currentBar.close > priorDonchian.upper;
                const isUltraVol = currentBar.volume >= (avgVol * 2.0);
                const isStrongRsi = rsi[i] >= 58;

                if (isBreakout && isUltraVol && isStrongRsi && !currentPosition) {
                    const stopLossDist = currentAtr * atrMultiplier;
                    const takeProfitDist = stopLossDist * riskRewardRatio;
                    return {
                        action: "BUY",
                        reason: "MOMENTUM_SNIPER_SURGE",
                        stopLossDistance: stopLossDist,
                        takeProfitDistance: takeProfitDist,
                        trailingAtr: stopLossDist
                    };
                }
            }

            return "HOLD";
        };
    }

    /**
     * Executes backtest on a dataset slice with provided configuration
     */
    async evaluateConfiguration(bars, config, options = {}) {
        const strategyFn = this.buildStrategyFn(bars, config);
        const result = await this.engine.runBacktest({
            symbol: options.symbol || "NSE:NIFTY50",
            bars,
            strategyFn,
            initialCapital: options.initialCapital || 1000000,
            allocationPct: options.allocationPct || 0.5,
            slippageBps: options.slippageBps || 5,
            market: "india"
        });

        return {
            configName: config.name,
            config,
            ...result
        };
    }
}

module.exports = HighPrecisionOptimizer;
