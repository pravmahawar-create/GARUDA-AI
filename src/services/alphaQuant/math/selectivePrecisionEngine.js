/**
 * 🦅 GARUDA QUANT — SELECTIVE PRECISION ENGINE (GQ-95-SELECTIVE-PRECISION-001)
 * Abstain-First Multi-Confirmation Veto Stack + Calibrated Probability Gate
 *
 * Strictly zero-lookahead: uses only closed bars up to bar t.
 * Strictly AQ-004 PAPER ONLY: never places live orders.
 */

const { analyzeMarketContext } = require('./signalIntelligenceFilter');

function computeStrictRoundTripCost({ entryPrice, exitPrice, quantity, productType = 'CNC_DELIVERY', slippagePctPerSide = 0.0005 }) {
  const turnover = (entryPrice + exitPrice) * quantity;
  const brokerage = Math.min(40, turnover * 0.0003);
  const stt = productType === 'CNC_DELIVERY'
    ? turnover * 0.001
    : (exitPrice * quantity) * 0.00025;
  const exchangeAndSebi = turnover * 0.000035;
  const stampDuty = (entryPrice * quantity) * (productType === 'CNC_DELIVERY' ? 0.00015 : 0.00003);
  const gst = (brokerage + exchangeAndSebi) * 0.18;
  const slippage = turnover * Math.max(0.0005, slippagePctPerSide); // min 0.05%/side
  const totalCost = Number((brokerage + stt + exchangeAndSebi + stampDuty + gst + slippage).toFixed(2));
  return {
    totalCost,
    brokerage: Number(brokerage.toFixed(2)),
    stt: Number(stt.toFixed(2)),
    slippage: Number(slippage.toFixed(2)),
    taxes: Number((exchangeAndSebi + stampDuty + gst).toFixed(2))
  };
}

/**
 * Evaluate a single closed-bar window with strict abstain-first veto stack.
 * Returns { decision: 'TRADE' | 'NO_TRADE', vetoes: string[], features, setup }
 */
function evaluateSelectiveSetup(symbol, stockBars, niftyBars, options = {}) {
  const cfg = {
    rsiMin: options.rsiMin ?? 38,
    rsiMax: options.rsiMax ?? 58,
    maxExtFromEma20: options.maxExtFromEma20 ?? 0.02,
    maxUpperWick: options.maxUpperWick ?? 0.35,
    minVolumeRatio: options.minVolumeRatio ?? 0.85,
    maxAtrPct: options.maxAtrPct ?? 0.045,
    minAtrPct: options.minAtrPct ?? 0.006,
    slAtrMult: options.slAtrMult ?? 2.0,
    tpAtrMult: options.tpAtrMult ?? 2.0,
    disabledVetoes: new Set(options.disabledVetoes || []),
    // Platt parameters fit on Train only (default neutral prior if not passed)
    plattA: options.plattA ?? 1.0,
    plattB: options.plattB ?? 0.0,
    minCalibratedProb: options.minCalibratedProb ?? 0.0
  };

  if (!Array.isArray(stockBars) || stockBars.length < 55) {
    return { decision: 'NO_TRADE', vetoes: ['INSUFFICIENT_BARS'], reason: 'Need >= 55 closed bars' };
  }

  const curr = stockBars[stockBars.length - 1];
  const prev = stockBars[stockBars.length - 2];
  const ctx = analyzeMarketContext(stockBars.slice(-65), { adxThreshold: 20 });
  if (!ctx.valid || !ctx.ema20 || !ctx.ema50) {
    return { decision: 'NO_TRADE', vetoes: ['INVALID_INDICATORS'], reason: 'Indicators warming up' };
  }

  const vetoes = [];

  // 1. NIFTY Macro Regime Veto
  let niftyBull = true;
  let niftyAdx = 20;
  if (!cfg.disabledVetoes.has('VETO_NIFTY_REGIME') && Array.isArray(niftyBars) && niftyBars.length >= 55) {
    const nCtx = analyzeMarketContext(niftyBars.slice(-65), { adxThreshold: 18 });
    niftyBull = Boolean(nCtx.valid && nCtx.ema20 && nCtx.ema50 && nCtx.price > nCtx.ema20 && nCtx.ema20 > nCtx.ema50);
    niftyAdx = nCtx.valid ? nCtx.adx : 0;
    if (!niftyBull) vetoes.push('VETO_NIFTY_REGIME');
  }

  // 2. Pullback-Resumption Veto (anti-chasing)
  const inUptrend = ctx.ema20 > ctx.ema50 && ctx.price > ctx.ema50;
  const isPullbackBounce = prev.close < prev.open && curr.close > curr.open && curr.close > prev.close;
  if (!cfg.disabledVetoes.has('VETO_PULLBACK_RESUMPTION') && (!inUptrend || !isPullbackBounce)) {
    vetoes.push('VETO_PULLBACK_RESUMPTION');
  }

  // 3. Overextension / RSI Exhaustion Veto
  const extFromEma20 = (curr.close - ctx.ema20) / ctx.ema20;
  if (!cfg.disabledVetoes.has('VETO_OVEREXTENSION') &&
      (ctx.rsi < cfg.rsiMin || ctx.rsi > cfg.rsiMax || extFromEma20 > cfg.maxExtFromEma20)) {
    vetoes.push('VETO_OVEREXTENSION');
  }

  // 4. Wick Trap & Overhead Resistance Veto
  const nearRes = ctx.resistance20 > curr.close && ((ctx.resistance20 - curr.close) / curr.close) < 0.0035 && ctx.volumeRatio < 1.25;
  if (!cfg.disabledVetoes.has('VETO_WICK_TRAP') && (ctx.upperWickRatio > cfg.maxUpperWick || nearRes)) {
    vetoes.push('VETO_WICK_TRAP');
  }

  // 5. Volume Quality Veto
  if (!cfg.disabledVetoes.has('VETO_VOLUME_QUALITY') && ((curr.volume || 0) <= 0 || ctx.volumeRatio < cfg.minVolumeRatio)) {
    vetoes.push('VETO_VOLUME_QUALITY');
  }

  // 6. Volatility Band Veto
  const atrPct = ctx.atr / curr.close;
  if (!cfg.disabledVetoes.has('VETO_VOLATILITY_BAND') && (atrPct > cfg.maxAtrPct || atrPct < cfg.minAtrPct)) {
    vetoes.push('VETO_VOLATILITY_BAND');
  }

  // 7. Fixed RR & Cost-Drag Veto
  const slDist = Number((ctx.atr * cfg.slAtrMult).toFixed(2));
  const tpDist = Number((ctx.atr * cfg.tpAtrMult).toFixed(2));
  const entry = curr.close;
  const qty = Math.max(1, Math.min(Math.floor(1500 / Math.max(0.01, slDist)), Math.floor(25000 / entry)));
  const estCost = computeStrictRoundTripCost({ entryPrice: entry, exitPrice: entry + tpDist, quantity: qty });
  // VETO_COST_DRAG: daily swing mein inactive, intraday ke liye reserved
  if (!cfg.disabledVetoes.has('VETO_COST_DRAG') && (tpDist * qty < estCost.totalCost * 2.5)) {
    vetoes.push('VETO_COST_DRAG');
  }

  // Raw linear score for Platt calibration (higher = cleaner pullback in strong uptrend)
  const rawScore =
    (inUptrend ? 1.0 : 0.0) +
    (ctx.adx >= 22 ? 0.5 : 0.0) +
    (niftyAdx >= 20 ? 0.4 : 0.0) +
    (1 - Math.abs(ctx.rsi - 48) / 20) * 0.6 +
    Math.min(1.0, ctx.volumeRatio / 1.5) * 0.4 -
    ctx.upperWickRatio;

  const calibratedProb = 1 / (1 + Math.exp(-(cfg.plattA * rawScore + cfg.plattB)));

  if (vetoes.length > 0) {
    return {
      decision: 'NO_TRADE',
      vetoes,
      rawScore: Number(rawScore.toFixed(4)),
      calibratedProb: Number(calibratedProb.toFixed(4)),
      reason: `Abstained due to: ${vetoes.join(', ')}`
    };
  }

  if (calibratedProb < cfg.minCalibratedProb) {
    return {
      decision: 'NO_TRADE',
      vetoes: ['VETO_CALIBRATED_PROB_BELOW_THRESHOLD'],
      rawScore: Number(rawScore.toFixed(4)),
      calibratedProb: Number(calibratedProb.toFixed(4)),
      reason: `Calibrated P(win) ${(calibratedProb * 100).toFixed(1)}% < ${(cfg.minCalibratedProb * 100).toFixed(1)}%`
    };
  }

  return {
    decision: 'TRADE',
    vetoes: [],
    symbol,
    action: 'BUY',
    direction: 'BULLISH',
    price: entry,
    stopLoss: Number((entry - slDist).toFixed(2)),
    target1: Number((entry + tpDist).toFixed(2)),
    slDist,
    tpDist,
    qty,
    estCost: estCost.totalCost,
    rawScore: Number(rawScore.toFixed(4)),
    calibratedProb: Number(calibratedProb.toFixed(4)),
    indicators: { adx: ctx.adx, rsi: ctx.rsi, volumeRatio: ctx.volumeRatio, atrPct: Number((atrPct * 100).toFixed(2)) }
  };
}

/**
 * Fit 1D logistic regression (Platt scaling) via gradient descent on Train outcomes only.
 */
function fitPlattScaling(samples) {
  if (!samples || samples.length < 10) return { plattA: 0.5, plattB: 0.0 };
  let a = 0.5;
  let b = 0.0;
  const lr = 0.05;
  for (let epoch = 0; epoch < 400; epoch++) {
    let gradA = 0;
    let gradB = 0;
    for (const s of samples) {
      const p = 1 / (1 + Math.exp(-(a * s.rawScore + b)));
      const err = p - (s.win ? 1 : 0);
      gradA += err * s.rawScore;
      gradB += err;
    }
    a -= lr * (gradA / samples.length);
    b -= lr * (gradB / samples.length);
  }
  return { plattA: Number(a.toFixed(4)), plattB: Number(b.toFixed(4)) };
}

module.exports = {
  computeStrictRoundTripCost,
  evaluateSelectiveSetup,
  fitPlattScaling
};
