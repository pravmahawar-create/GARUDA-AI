/**
 * MISSION: GQ-LIVE-READINESS-001 — PART B (READ-ONLY ANALYSIS)
 * Zero code tuning. Holdout (> 2025-12-05, SHA aaeba3f6...) remains strictly SEALED.
 */
const fs = require('fs');
const path = require('path');
const { evaluateSelectiveSetup, computeStrictRoundTripCost } = require('../../src/services/alphaQuant/math/selectivePrecisionEngine');
const { analyzeMarketContext } = require('../../src/services/alphaQuant/math/signalIntelligenceFilter');

const ROOT = process.cwd();
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'gq95-holdout-manifest.json'), 'utf8'));
const daily5y = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'historical', 'gq95_5y_daily_universe.json'), 'utf8'));

const nifty5y = daily5y['^NSEI'];
const syms5y = Object.keys(daily5y).filter(s => !s.startsWith('^'));

// PRE-REGISTERED TRENDING vs CHOPPY DEFINITIONS (fixed BEFORE running any backtest)
const OLD_REGIME_DEF = {
  name: 'OLD_REGIME_DEF (OR rule)',
  rule: 'TRENDING if |NIFTY_monthly_return_%| >= 2.5% OR monthly_avg_NIFTY_ADX14 >= 22; else CHOPPY',
  minAbsMonthlyReturnPct: 2.5,
  minMonthlyAvgAdx: 22
};

const STRICT_REGIME_DEF = {
  name: 'STRICT_REGIME_DEF (ADX-only, no OR)',
  rule: 'TRENDING if monthly_avg_NIFTY_ADX14 >= 22; else CHOPPY',
  minMonthlyAvgAdx: 22
};

const CAPITAL_BASE = 100000;

console.log('=== PRE-REGISTERED REGIME DEFINITIONS & CAPITAL BASE (FIXED BEFORE RUN) ===');
console.log(JSON.stringify({ CAPITAL_BASE, OLD_REGIME_DEF, STRICT_REGIME_DEF }, null, 2));
console.log('Holdout status: SEALED (> ' + manifest.valEndDate + ', SHA ' + manifest.holdoutSha256 + ')\n');

function buildMonthlyRegimeMap() {
  const byMonth = new Map();
  for (let i = 55; i < nifty5y.length; i++) {
    const b = nifty5y[i];
    const dStr = new Date(b.timestamp * 1000).toISOString().slice(0, 10);
    if (dStr > manifest.valEndDate) break; // strictly never touch holdout
    const ym = dStr.slice(0, 7);
    const ctx = analyzeMarketContext(nifty5y.slice(Math.max(0, i - 60), i + 1), { adxThreshold: 20 });
    if (!byMonth.has(ym)) byMonth.set(ym, { firstClose: b.close, lastClose: b.close, adxSum: 0, adxCount: 0 });
    const m = byMonth.get(ym);
    m.lastClose = b.close;
    if (ctx.valid && Number.isFinite(ctx.adx)) {
      m.adxSum += ctx.adx;
      m.adxCount += 1;
    }
  }
  const map = new Map();
  for (const [ym, m] of byMonth.entries()) {
    const retPct = m.firstClose > 0 ? ((m.lastClose - m.firstClose) / m.firstClose) * 100 : 0;
    const avgAdx = m.adxCount > 0 ? m.adxSum / m.adxCount : 0;
    const oldLabel = (Math.abs(retPct) >= OLD_REGIME_DEF.minAbsMonthlyReturnPct || avgAdx >= OLD_REGIME_DEF.minMonthlyAvgAdx)
      ? 'TRENDING'
      : 'CHOPPY';
    const strictLabel = avgAdx >= STRICT_REGIME_DEF.minMonthlyAvgAdx ? 'TRENDING' : 'CHOPPY';
    map.set(ym, { oldLabel, strictLabel, retPct: Number(retPct.toFixed(2)), avgAdx: Number(avgAdx.toFixed(2)) });
  }
  return map;
}

function summarize(label, trades, startCap = CAPITAL_BASE) {
  const n = trades.length;
  const wins = trades.filter(t => t.net > 0).length;
  const grossWin = trades.filter(t => t.net > 0).reduce((a, t) => a + t.net, 0);
  const grossLoss = Math.abs(trades.filter(t => t.net <= 0).reduce((a, t) => a + t.net, 0));
  const pf = grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : (grossWin > 0 ? 999 : 0);
  const netPnl = Number(trades.reduce((a, t) => a + t.net, 0).toFixed(2));
  const returnPct = Number(((netPnl / startCap) * 100).toFixed(2));
  const wrPct = n > 0 ? Number(((wins / n) * 100).toFixed(2)) : 0;
  const exp = n > 0 ? Number((netPnl / n).toFixed(2)) : 0;

  let eq = startCap, peak = startCap, maxDd = 0;
  for (const t of trades) {
    eq += t.net;
    if (eq > peak) peak = eq;
    const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }

  return { label, capitalBase: startCap, N: n, winPct: wrPct, PF: pf, netPnl, returnPct, expectancy: exp, maxDdPct: Number(maxDd.toFixed(2)) };
}

function computeNiftyBuyAndHold(split) {
  const bars = nifty5y.filter(b => {
    const d = new Date(b.timestamp * 1000).toISOString().slice(0, 10);
    if (split === 'TRAIN') return d <= manifest.trainEndDate;
    return d > manifest.trainEndDate && d <= manifest.valEndDate;
  });
  const first = bars[0];
  const last = bars[bars.length - 1];
  const retPct = ((last.close - first.close) / first.close) * 100;
  let peak = first.close, maxDd = 0;
  for (const b of bars) {
    if (b.close > peak) peak = b.close;
    const dd = ((peak - b.close) / peak) * 100;
    if (dd > maxDd) maxDd = dd;
  }
  return {
    split,
    startDate: new Date(first.timestamp * 1000).toISOString().slice(0, 10),
    endDate: new Date(last.timestamp * 1000).toISOString().slice(0, 10),
    startClose: first.close,
    endClose: last.close,
    returnPct: Number(retPct.toFixed(2)),
    maxDdPct: Number(maxDd.toFixed(2))
  };
}

function runStrategy(split, mode) {
  const trades = [];
  for (const sym of syms5y) {
    const all = daily5y[sym];
    let active = null;
    for (let i = 55; i < all.length - 1; i++) {
      const c = all[i];
      const next = all[i + 1];
      const dStr = new Date(c.timestamp * 1000).toISOString().slice(0, 10);
      if (split === 'TRAIN' && dStr > manifest.trainEndDate) break;
      if (split === 'VAL') {
        if (dStr <= manifest.trainEndDate) continue;
        if (dStr > manifest.valEndDate) break;
      }

      const endDate = split === 'TRAIN' ? manifest.trainEndDate : manifest.valEndDate;
      const nextD = new Date(next.timestamp * 1000).toISOString().slice(0, 10);

      if (active) {
        let closed = false, exitPrice = c.close;
        if (c.open <= active.sl) { closed = true; exitPrice = c.open; }
        else if (c.low <= active.sl) { closed = true; exitPrice = active.sl; }
        else if (c.high >= active.tp) { closed = true; exitPrice = active.tp; }
        const maxHold = mode === 'TF_BREAKOUT' ? 25 : 15;
        if (closed || i === all.length - 2 || nextD > endDate || (i - active.bar) >= maxHold) {
          const gross = (exitPrice - active.entry) * active.qty;
          const cost = computeStrictRoundTripCost({ entryPrice: active.entry, exitPrice, quantity: active.qty }).totalCost;
          trades.push({ net: gross - cost, entryMonth: active.entryMonth });
          active = null;
        }
        continue;
      }

      if (nextD > endDate) break;

      if (mode === 'BASELINE') {
        const ctx = analyzeMarketContext(all.slice(Math.max(0, i - 60), i + 1), { adxThreshold: 22 });
        if (ctx.valid && ctx.superTrendDirection === 'BULLISH' && ctx.adx >= 22) {
          const slDist = ctx.atr * 2.0;
          const tpDist = ctx.atr * 2.0;
          const entry = next.open || c.close;
          const qty = Math.max(1, Math.min(Math.floor(1500 / Math.max(0.01, slDist)), Math.floor(25000 / entry)));
          active = { entry, sl: entry - slDist, tp: entry + tpDist, qty, bar: i, entryMonth: nextD.slice(0, 7) };
        }
      } else if (mode === 'SELECTIVE') {
        const nSlice = nifty5y.filter(b => new Date(b.timestamp * 1000).toISOString().slice(0, 10) <= dStr).slice(-65);
        const res = evaluateSelectiveSetup(sym, all.slice(Math.max(0, i - 65), i + 1), nSlice, { minCalibratedProb: 0 });
        if (res.decision === 'TRADE') {
          const entry = next.open || c.close;
          active = { entry, sl: entry - res.slDist, tp: entry + res.tpDist, qty: res.qty, bar: i, entryMonth: nextD.slice(0, 7) };
        }
      } else if (mode === 'TF_BREAKOUT') {
        const slice = all.slice(Math.max(0, i - 65), i + 1);
        const ctx = analyzeMarketContext(slice, { adxThreshold: 20 });
        if (!ctx.valid || !ctx.ema20 || !ctx.ema50 || ctx.adx < 20) continue;
        if (!(ctx.ema20 > ctx.ema50 && c.close > ctx.ema20 && ctx.volumeRatio >= 1.1)) continue;
        const prev20High = Math.max(...all.slice(i - 20, i).map(b => b.high));
        if (!(c.close > prev20High)) continue;
        const nSlice = nifty5y.filter(b => new Date(b.timestamp * 1000).toISOString().slice(0, 10) <= dStr).slice(-65);
        if (nSlice.length < 55) continue;
        const nCtx = analyzeMarketContext(nSlice, { adxThreshold: 18 });
        if (!(nCtx.valid && nCtx.ema20 && nCtx.ema50 && nCtx.price > nCtx.ema20 && nCtx.ema20 > nCtx.ema50)) continue;
        const slDist = Number((ctx.atr * 1.5).toFixed(2));
        const tpDist = Number((ctx.atr * 3.0).toFixed(2));
        const entry = next.open;
        const qty = Math.max(1, Math.min(Math.floor(1000 / Math.max(0.01, slDist)), Math.floor(25000 / entry)));
        active = { entry, sl: entry - slDist, tp: entry + tpDist, qty, bar: i + 1, entryMonth: nextD.slice(0, 7) };
      }
    }
  }
  return trades;
}

function inspectVetoCostDragOnVal() {
  let totalBarsChecked = 0;
  let costDragFiredTotal = 0;
  let costDragSoleVeto = 0;
  let costDragMaskedByOtherVetoes = 0;

  for (const sym of syms5y) {
    const all = daily5y[sym];
    for (let i = 55; i < all.length - 1; i++) {
      const c = all[i];
      const dStr = new Date(c.timestamp * 1000).toISOString().slice(0, 10);
      if (dStr <= manifest.trainEndDate) continue;
      if (dStr > manifest.valEndDate) break;
      totalBarsChecked++;
      const nSlice = nifty5y.filter(b => new Date(b.timestamp * 1000).toISOString().slice(0, 10) <= dStr).slice(-65);
      const res = evaluateSelectiveSetup(sym, all.slice(Math.max(0, i - 65), i + 1), nSlice, { minCalibratedProb: 0 });
      if (res.vetoes && res.vetoes.includes('VETO_COST_DRAG')) {
        costDragFiredTotal++;
        if (res.vetoes.length === 1) costDragSoleVeto++;
        else costDragMaskedByOtherVetoes++;
      }
    }
  }
  return { totalBarsChecked, costDragFiredTotal, costDragSoleVeto, costDragMaskedByOtherVetoes };
}

const monthlyRegime = buildMonthlyRegimeMap();
const modes = ['BASELINE', 'SELECTIVE', 'TF_BREAKOUT'];
const splits = ['TRAIN', 'VAL'];

console.log('=== TASK 8: STRATEGY COMPARISON (TRAIN & VAL) + NIFTY BUY-AND-HOLD ===');
const allTrades = {};
for (const split of splits) {
  allTrades[split] = {};
  for (const mode of modes) {
    const t = runStrategy(split, mode);
    allTrades[split][mode] = t;
    console.log(JSON.stringify(summarize(`${split}_${mode}`, t)));
  }
  console.log(JSON.stringify({ NIFTY_BUY_AND_HOLD: computeNiftyBuyAndHold(split) }));
}

function inspectVetoCostDragOnTrainOnly() {
  let totalBarsChecked = 0;
  let oldThresholdFires = 0;
  let strict15PctCapFires = 0;
  let strict15PctSoleVeto = 0;

  for (const sym of syms5y) {
    const all = daily5y[sym];
    for (let i = 55; i < all.length - 1; i++) {
      const c = all[i];
      const dStr = new Date(c.timestamp * 1000).toISOString().slice(0, 10);
      if (dStr > manifest.trainEndDate) break; // STRICTLY TRAIN ONLY
      totalBarsChecked++;
      const nSlice = nifty5y.filter(b => new Date(b.timestamp * 1000).toISOString().slice(0, 10) <= dStr).slice(-65);
      const res = evaluateSelectiveSetup(sym, all.slice(Math.max(0, i - 65), i + 1), nSlice, { minCalibratedProb: 0 });
      if (res.vetoes && res.vetoes.includes('VETO_COST_DRAG')) oldThresholdFires++;
      if (res.atr && c.close > 0) {
        const slDist = res.slDist || res.atr * 2.0;
        const tpDist = res.tpDist || res.atr * 2.0;
        const qty = res.qty || Math.max(1, Math.min(Math.floor(1500 / Math.max(0.01, slDist)), Math.floor(25000 / c.close)));
        const estCost = computeStrictRoundTripCost({ entryPrice: c.close, exitPrice: c.close + tpDist, quantity: qty });
        if (tpDist * qty < estCost.totalCost * 6.67) {
          strict15PctCapFires++;
          if (!res.vetoes || res.vetoes.length === 0) strict15PctSoleVeto++;
        }
      }
    }
  }
  return { split: 'TRAIN_ONLY', totalBarsChecked, oldThreshold2_5xFires: oldThresholdFires, strict15PctCap6_67xFires: strict15PctCapFires, strict15PctSoleVeto };
}

console.log('\n=== TASK 9A: OLD REGIME DEF (|ret| >= 2.5% OR ADX >= 22) ===');
let oldTrMonths = 0, oldChMonths = 0;
for (const v of monthlyRegime.values()) {
  if (v.oldLabel === 'TRENDING') oldTrMonths++; else oldChMonths++;
}
console.log(JSON.stringify({ totalMonthsClassified: monthlyRegime.size, trendingMonths: oldTrMonths, choppyMonths: oldChMonths }));
for (const split of splits) {
  for (const mode of modes) {
    const t = allTrades[split][mode];
    const tr = t.filter(x => (monthlyRegime.get(x.entryMonth)?.oldLabel) === 'TRENDING');
    const ch = t.filter(x => (monthlyRegime.get(x.entryMonth)?.oldLabel) === 'CHOPPY');
    console.log(JSON.stringify({ split, mode, TRENDING: summarize(`${split}_${mode}_TRENDING`, tr), CHOPPY: summarize(`${split}_${mode}_CHOPPY`, ch) }));
  }
}

console.log('\n=== TASK 9B: STRICT REGIME DEF (ONLY ADX >= 22, NO OR) ===');
let stTrMonths = 0, stChMonths = 0;
for (const v of monthlyRegime.values()) {
  if (v.strictLabel === 'TRENDING') stTrMonths++; else stChMonths++;
}
console.log(JSON.stringify({ totalMonthsClassified: monthlyRegime.size, trendingMonths: stTrMonths, choppyMonths: stChMonths }));
for (const split of splits) {
  for (const mode of modes) {
    const t = allTrades[split][mode];
    const tr = t.filter(x => (monthlyRegime.get(x.entryMonth)?.strictLabel) === 'TRENDING');
    const ch = t.filter(x => (monthlyRegime.get(x.entryMonth)?.strictLabel) === 'CHOPPY');
    console.log(JSON.stringify({ split, mode, TRENDING: summarize(`${split}_${mode}_TRENDING`, tr), CHOPPY: summarize(`${split}_${mode}_CHOPPY`, ch) }));
  }
}

console.log('\n=== TASK 10: VETO_COST_DRAG (VAL 0-FIRE AUDIT + TRAIN-ONLY 15% CAP TEST) ===');
console.log(JSON.stringify({ valAudit: inspectVetoCostDragOnVal(), trainOnlyPreRegisteredTest: inspectVetoCostDragOnTrainOnly() }, null, 2));
