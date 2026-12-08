/**
 * 🦅 GARUDA ALPHA-QUANT: SIGNAL INTELLIGENCE & FALSE-BREAKOUT FILTER
 * Mission GQ-ACCURACY-AND-DAILY-ADVISOR-001
 *
 * Deterministic, zero-lookahead market intelligence shared across Alpha-India,
 * Alpha-Positional-Swing, and the Daily Market Advisor:
 * - Normalizes epoch seconds/ms timestamps accurately
 * - Computes EMA(9,20,50), RSI(14), MACD(12,26,9), VWAP, ATR(14), ADX(14), Support/Resistance
 * - Detects false breakouts (wick traps, overhead resistance, exhaustion RSI, overextension)
 * - Enforces fresh entry triggers (no blind bar-by-bar overtrading)
 * - Enforces positive net Risk-to-Reward AFTER estimated brokerage, STT & slippage
 */

const { SuperTrendEngine } = require('./superTrendEngine');
const { ADXRegimeEngine } = require('./adxRegimeEngine');

function toMs(ts) {
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'number' && Number.isFinite(ts)) {
    return ts > 1e12 ? ts : ts * 1000;
  }
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

function calcEMA(values, period) {
  const out = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  let prev = sum / period;
  out[period - 1] = prev;
  for (let i = period; i < values.length; i++) {
    prev = (values[i] * k) + (prev * (1 - k));
    out[i] = prev;
  }
  return out;
}

function calcRSI(closes, period = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gains += d;
    else losses += Math.abs(d);
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  out[period] = avgLoss === 0 ? 100 : 100 - (100 / (1 + avgGain / avgLoss));
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgGain = ((avgGain * (period - 1)) + (d > 0 ? d : 0)) / period;
    avgLoss = ((avgLoss * (period - 1)) + (d < 0 ? Math.abs(d) : 0)) / period;
    out[i] = avgLoss === 0 ? 100 : Number((100 - (100 / (1 + avgGain / avgLoss))).toFixed(2));
  }
  return out;
}

function calcMACD(closes) {
  const ema12 = calcEMA(closes, 12);
  const ema26 = calcEMA(closes, 26);
  const macdLine = closes.map((_, i) => (ema12[i] != null && ema26[i] != null) ? (ema12[i] - ema26[i]) : null);
  const validStart = macdLine.findIndex(v => v != null);
  const signalLine = new Array(closes.length).fill(null);
  if (validStart !== -1 && closes.length - validStart >= 9) {
    const sub = macdLine.slice(validStart);
    const sigSub = calcEMA(sub, 9);
    for (let i = 0; i < sigSub.length; i++) {
      signalLine[validStart + i] = sigSub[i];
    }
  }
  const hist = closes.map((_, i) => (macdLine[i] != null && signalLine[i] != null) ? (macdLine[i] - signalLine[i]) : null);
  return { macdLine, signalLine, hist };
}

function calcSessionVWAP(candles) {
  const vwap = new Array(candles.length).fill(null);
  let cumTPV = 0;
  let cumVol = 0;
  let currentDay = null;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const day = new Date(toMs(c.time || c.timestamp)).toDateString();
    if (day !== currentDay) {
      currentDay = day;
      cumTPV = 0;
      cumVol = 0;
    }
    const tp = (c.high + c.low + c.close) / 3;
    const vol = Number(c.volume || 0);
    cumTPV += tp * vol;
    cumVol += vol;
    vwap[i] = cumVol > 0 ? Number((cumTPV / cumVol).toFixed(2)) : c.close;
  }
  return vwap;
}

/**
 * Estimate realistic NSE round-trip transaction costs + slippage (INR)
 * Explicitly labelled as ASSUMPTIONS pending broker contract note certification.
 */
function estimateRoundTripCost({ entryPrice, exitPrice, quantity, productType = 'MIS', slippagePct = 0.0004 }) {
  const turnover = (entryPrice + exitPrice) * quantity;
  const brokerage = Math.min(40, turnover * 0.0003); // ₹20/order max, capped at ₹40 round-trip
  // MIS STT: 0.025% on sell side; CNC STT: 0.1% on both sides
  const stt = productType === 'CNC_DELIVERY'
    ? turnover * 0.001
    : (exitPrice * quantity) * 0.00025;
  const exchangeAndSebi = turnover * 0.000035;
  const stampDuty = (entryPrice * quantity) * (productType === 'CNC_DELIVERY' ? 0.00015 : 0.00003);
  const gst = (brokerage + exchangeAndSebi) * 0.18;
  const slippage = turnover * slippagePct;
  const totalCost = Number((brokerage + stt + exchangeAndSebi + stampDuty + gst + slippage).toFixed(2));
  return {
    totalCost,
    brokerage: Number(brokerage.toFixed(2)),
    stt: Number(stt.toFixed(2)),
    slippage: Number(slippage.toFixed(2)),
    label: 'ASSUMPTION_PENDING_BROKER_CERTIFICATION'
  };
}

/**
 * Analyze closed candle window and return full technical + false-breakout + trigger context
 */
function analyzeMarketContext(candles, options = {}) {
  if (!Array.isArray(candles) || candles.length < 30) {
    return { valid: false, reason: 'Insufficient closed candles (min 30 required)' };
  }

  const lastIdx = candles.length - 1;
  const curr = candles[lastIdx];
  const prev = candles[lastIdx - 1];
  const closes = candles.map(c => c.close);

  const stSeries = SuperTrendEngine.calculateSuperTrend(candles, 7, 3);
  const adxSeries = ADXRegimeEngine.calculateADX(candles, 14, options.adxThreshold || 24);
  const ema9 = calcEMA(closes, 9);
  const ema20 = calcEMA(closes, 20);
  const ema50 = calcEMA(closes, 50);
  const rsi14 = calcRSI(closes, 14);
  const { macdLine, signalLine, hist } = calcMACD(closes);
  const vwapSeries = calcSessionVWAP(candles);

  const st = stSeries[lastIdx] || { direction: 'NEUTRAL', atr: curr.close * 0.01 };
  const adxObj = adxSeries[lastIdx] || { adx: 0, plusDI: 0, minusDI: 0, canTrade: false };

  // SuperTrend flip age (how many bars since direction changed)
  let stFlipAge = 99;
  for (let i = lastIdx; i >= 1; i--) {
    if (stSeries[i] && stSeries[i - 1] && stSeries[i].direction !== stSeries[i - 1].direction) {
      stFlipAge = lastIdx - i;
      break;
    }
  }

  // EMA9/20 cross age
  let emaCrossAge = 99;
  for (let i = lastIdx; i >= 1; i--) {
    if (ema9[i] != null && ema20[i] != null && ema9[i - 1] != null && ema20[i - 1] != null) {
      const currAbove = ema9[i] > ema20[i];
      const prevAbove = ema9[i - 1] > ema20[i - 1];
      if (currAbove !== prevAbove) {
        emaCrossAge = lastIdx - i;
        break;
      }
    }
  }

  // Volume ratio vs 20-bar average (excluding current bar)
  const volStart = Math.max(0, lastIdx - 20);
  let volSum = 0;
  let volCount = 0;
  for (let i = volStart; i < lastIdx; i++) {
    volSum += Number(candles[i].volume || 0);
    volCount++;
  }
  const avgVol = volCount > 0 ? volSum / volCount : 0;
  const currVol = Number(curr.volume || 0);
  const volumeRatio = avgVol > 0 ? currVol / avgVol : 1.0;

  // 20-bar Support & Resistance (excluding current bar to avoid lookahead)
  const srStart = Math.max(0, lastIdx - 20);
  let support20 = Infinity;
  let resistance20 = -Infinity;
  for (let i = srStart; i < lastIdx; i++) {
    if (candles[i].low < support20) support20 = candles[i].low;
    if (candles[i].high > resistance20) resistance20 = candles[i].high;
  }

  // Candle geometry & wick trap detection
  const range = Math.max(0.0001, curr.high - curr.low);
  const upperWickRatio = (curr.high - Math.max(curr.open, curr.close)) / range;
  const lowerWickRatio = (Math.min(curr.open, curr.close) - curr.low) / range;
  const bodyRatio = Math.abs(curr.close - curr.open) / range;
  const closePosInBar = (curr.close - curr.low) / range;

  const atr = st.atr || (curr.close * 0.012);
  const adx = adxObj.adx || 0;
  const plusDI = adxObj.plusDI || 0;
  const minusDI = adxObj.minusDI || 0;
  const e9 = ema9[lastIdx];
  const e20 = ema20[lastIdx];
  const e50 = ema50[lastIdx];
  const rsi = rsi14[lastIdx] != null ? rsi14[lastIdx] : 50;
  const macd = macdLine[lastIdx];
  const macdSig = signalLine[lastIdx];
  const macdHist = hist[lastIdx];
  const prevMacdHist = hist[lastIdx - 1];
  const vwap = vwapSeries[lastIdx] || curr.close;

  const distFromEma20Pct = e20 ? ((curr.close - e20) / e20) * 100 : 0;
  const distToResPct = resistance20 > curr.close ? ((resistance20 - curr.close) / curr.close) * 100 : 0;
  const distToSupPct = curr.close > support20 ? ((curr.close - support20) / curr.close) * 100 : 0;

  // Pullback / Breakout triggers
  const bullishPullback = e20 != null && (prev.low <= e20 * 1.004 || curr.low <= e20 * 1.004 || curr.low <= vwap * 1.003) &&
    curr.close > curr.open && closePosInBar >= 0.60 && curr.close > e20;
  const bearishPullback = e20 != null && (prev.high >= e20 * 0.996 || curr.high >= e20 * 0.996 || curr.high >= vwap * 0.997) &&
    curr.close < curr.open && closePosInBar <= 0.40 && curr.close < e20;
  const freshBreakoutUp = curr.close > resistance20 && volumeRatio >= 1.25 && closePosInBar >= 0.65;
  const freshBreakdownDown = curr.close < support20 && volumeRatio >= 1.25 && closePosInBar <= 0.35;

  const hasBullTrigger = stFlipAge <= 2 || emaCrossAge <= 2 || bullishPullback || freshBreakoutUp;
  const hasBearTrigger = stFlipAge <= 2 || emaCrossAge <= 2 || bearishPullback || freshBreakdownDown;

  // False breakout / trap flags
  const bullTrapRisk = upperWickRatio > 0.42 || rsi > 69 || distFromEma20Pct > 2.2 ||
    (distToResPct > 0 && distToResPct < 0.35 && volumeRatio < 1.35);
  const bearTrapRisk = lowerWickRatio > 0.42 || rsi < 31 || distFromEma20Pct < -2.2 ||
    (distToSupPct > 0 && distToSupPct < 0.35 && volumeRatio < 1.35);

  // Score calculation (0 - 100)
  const scoreDirection = (dir) => {
    let score = 0;
    const reasons = [];

    if (dir === 'BULLISH') {
      if (st.direction === 'BULLISH') { score += 12; reasons.push('SuperTrend (7,3) Bullish'); }
      if (e9 && e20 && e50 && e9 > e20 && e20 > e50) { score += 13; reasons.push('EMA 9 > 20 > 50 aligned'); }
      else if (e9 && e20 && e9 > e20) { score += 8; reasons.push('EMA 9 > 20 short-term bullish'); }

      if (adx >= 28 && plusDI > minusDI) { score += 20; reasons.push(`Strong trend ADX ${adx.toFixed(1)} (+DI > -DI)`); }
      else if (adx >= 24 && plusDI > minusDI) { score += 15; reasons.push(`Healthy trend ADX ${adx.toFixed(1)}`); }

      if (rsi >= 52 && rsi <= 66) { score += 12; reasons.push(`RSI ${rsi.toFixed(1)} in bullish sweet spot`); }
      else if (rsi > 48 && rsi < 52) { score += 6; }

      if (macd != null && macdSig != null && macd > macdSig && macdHist > 0) {
        score += 8;
        reasons.push('MACD bullish crossover & positive histogram');
      } else if (macdHist != null && prevMacdHist != null && macdHist > prevMacdHist) {
        score += 4;
      }

      if (volumeRatio >= 1.5) { score += 20; reasons.push(`Strong volume surge (${volumeRatio.toFixed(2)}x avg)`); }
      else if (volumeRatio >= 1.15) { score += 14; reasons.push(`Volume confirmed (${volumeRatio.toFixed(2)}x avg)`); }
      else if (volumeRatio >= 1.0) { score += 6; }

      if (curr.close > vwap && closePosInBar >= 0.60) {
        score += 15;
        reasons.push('Price holding above VWAP with strong close');
      } else if (curr.close > vwap) {
        score += 8;
      }

      if (bullTrapRisk) score -= 22;
      if (options.benchmarkTrend === 'BEARISH') score -= 18;
    } else {
      if (st.direction === 'BEARISH') { score += 12; reasons.push('SuperTrend (7,3) Bearish'); }
      if (e9 && e20 && e50 && e9 < e20 && e20 < e50) { score += 13; reasons.push('EMA 9 < 20 < 50 aligned'); }
      else if (e9 && e20 && e9 < e20) { score += 8; reasons.push('EMA 9 < 20 short-term bearish'); }

      if (adx >= 28 && minusDI > plusDI) { score += 20; reasons.push(`Strong downtrend ADX ${adx.toFixed(1)} (-DI > +DI)`); }
      else if (adx >= 24 && minusDI > plusDI) { score += 15; reasons.push(`Healthy downtrend ADX ${adx.toFixed(1)}`); }

      if (rsi >= 34 && rsi <= 48) { score += 12; reasons.push(`RSI ${rsi.toFixed(1)} in bearish momentum zone`); }
      else if (rsi > 48 && rsi < 52) { score += 6; }

      if (macd != null && macdSig != null && macd < macdSig && macdHist < 0) {
        score += 8;
        reasons.push('MACD bearish & negative histogram');
      } else if (macdHist != null && prevMacdHist != null && macdHist < prevMacdHist) {
        score += 4;
      }

      if (volumeRatio >= 1.5) { score += 20; reasons.push(`Heavy selling volume (${volumeRatio.toFixed(2)}x avg)`); }
      else if (volumeRatio >= 1.15) { score += 14; reasons.push(`Volume confirmed (${volumeRatio.toFixed(2)}x avg)`); }
      else if (volumeRatio >= 1.0) { score += 6; }

      if (curr.close < vwap && closePosInBar <= 0.40) {
        score += 15;
        reasons.push('Price below VWAP with weak close');
      } else if (curr.close < vwap) {
        score += 8;
      }

      if (bearTrapRisk) score -= 22;
      if (options.benchmarkTrend === 'BULLISH') score -= 18;
    }

    return {
      score: Math.max(0, Math.min(100, Math.round(score))),
      reasons
    };
  };

  return {
    valid: true,
    price: curr.close,
    timestampMs: toMs(curr.time || curr.timestamp),
    atr: Number(atr.toFixed(2)),
    adx: Number(adx.toFixed(2)),
    plusDI: Number(plusDI.toFixed(2)),
    minusDI: Number(minusDI.toFixed(2)),
    superTrendDirection: st.direction,
    stFlipAge,
    emaCrossAge,
    ema9: e9 ? Number(e9.toFixed(2)) : null,
    ema20: e20 ? Number(e20.toFixed(2)) : null,
    ema50: e50 ? Number(e50.toFixed(2)) : null,
    rsi: Number(rsi.toFixed(2)),
    macd: macd != null ? Number(macd.toFixed(2)) : null,
    macdSignal: macdSig != null ? Number(macdSig.toFixed(2)) : null,
    macdHist: macdHist != null ? Number(macdHist.toFixed(2)) : null,
    vwap: Number(vwap.toFixed(2)),
    volumeRatio: Number(volumeRatio.toFixed(2)),
    support20: Number(support20.toFixed(2)),
    resistance20: Number(resistance20.toFixed(2)),
    bodyRatio: Number(bodyRatio.toFixed(2)),
    upperWickRatio: Number(upperWickRatio.toFixed(2)),
    lowerWickRatio: Number(lowerWickRatio.toFixed(2)),
    hasBullTrigger,
    hasBearTrigger,
    bullTrapRisk,
    bearTrapRisk,
    bullEval: scoreDirection('BULLISH'),
    bearEval: scoreDirection('BEARISH')
  };
}

module.exports = {
  toMs,
  estimateRoundTripCost,
  analyzeMarketContext
};
