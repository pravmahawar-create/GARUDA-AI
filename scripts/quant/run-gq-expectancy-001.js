/**
 * MISSION: GQ-EXPECTANCY-001 (PAPER ONLY, AQ-004 + RiskSentinel unchanged)
 * Holdout (> 2025-12-05, SHA aaeba3f6...) remains strictly SEALED.
 */
const fs = require('fs');
const path = require('path');
const { evaluateSelectiveSetup, computeStrictRoundTripCost } = require('../../src/services/alphaQuant/math/selectivePrecisionEngine');
const { analyzeMarketContext } = require('../../src/services/alphaQuant/math/signalIntelligenceFilter');

const ROOT = process.cwd();
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'gq95-holdout-manifest.json'), 'utf8'));
const daily5y = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'historical', 'gq95_5y_daily_universe.json'), 'utf8'));
const cache2y = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'historical', 'nse_2y_daily_cache.json'), 'utf8'));

const nifty5y = daily5y['^NSEI'];
const syms5y = Object.keys(daily5y).filter(s => !s.startsWith('^'));

function wilsonLB(wins, n, z = 1.96) {
  if (!n) return 0;
  const p = wins / n;
  const denom = 1 + (z * z) / n;
  const center = p + (z * z) / (2 * n);
  const half = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return Number((((center - half) / denom) * 100).toFixed(2));
}

function summarize(label, trades, startCap = 100000) {
  const n = trades.length;
  const wins = trades.filter(t => t.net > 0).length;
  const losses = n - wins;
  const grossWin = trades.filter(t => t.net > 0).reduce((a, t) => a + t.net, 0);
  const grossLoss = Math.abs(trades.filter(t => t.net <= 0).reduce((a, t) => a + t.net, 0));
  const netPnl = trades.reduce((a, t) => a + t.net, 0);
  const pf = grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : (grossWin > 0 ? 999 : 0);
  const wrPct = n > 0 ? Number(((wins / n) * 100).toFixed(2)) : 0;
  const wlb = wilsonLB(wins, n);
  const exp = n > 0 ? Number((netPnl / n).toFixed(2)) : 0;

  let eq = startCap, peak = startCap, maxDd = 0;
  for (const t of trades) {
    eq += t.net;
    if (eq > peak) peak = eq;
    const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }

  return {
    label,
    N: n,
    wins,
    losses,
    winPct: wrPct,
    wilsonLB: wlb,
    PF: pf,
    netPnl: Number(netPnl.toFixed(2)),
    expectancy: exp,
    maxDdPct: Number(maxDd.toFixed(2))
  };
}

function runSelectiveBacktest(split, { mode = 'SELECTIVE', disabledVetoes = [] } = {}) {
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

      if (active) {
        let closed = false, exitPrice = c.close;
        if (c.open <= active.sl) { closed = true; exitPrice = c.open; }
        else if (c.low <= active.sl) { closed = true; exitPrice = active.sl; }
        else if (c.high >= active.tp) { closed = true; exitPrice = active.tp; }
        const endDate = split === 'TRAIN' ? manifest.trainEndDate : manifest.valEndDate;
        const nextD = new Date(next.timestamp * 1000).toISOString().slice(0, 10);
        if (closed || i === all.length - 2 || nextD > endDate || (i - active.bar) >= 15) {
          const gross = (exitPrice - active.entry) * active.qty;
          const cost = computeStrictRoundTripCost({ entryPrice: active.entry, exitPrice, quantity: active.qty }).totalCost;
          trades.push({ net: gross - cost });
          active = null;
        }
        continue;
      }

      const endDate = split === 'TRAIN' ? manifest.trainEndDate : manifest.valEndDate;
      const nextD = new Date(next.timestamp * 1000).toISOString().slice(0, 10);
      if (nextD > endDate) break;

      if (mode === 'BASELINE') {
        const ctx = analyzeMarketContext(all.slice(Math.max(0, i - 60), i + 1), { adxThreshold: 22 });
        if (ctx.valid && ctx.superTrendDirection === 'BULLISH' && ctx.adx >= 22) {
          const slDist = ctx.atr * 2.0;
          const tpDist = ctx.atr * 2.0;
          const entry = next.open || c.close;
          const qty = Math.max(1, Math.min(Math.floor(1500 / Math.max(0.01, slDist)), Math.floor(25000 / entry)));
          active = { entry, sl: entry - slDist, tp: entry + tpDist, qty, bar: i };
        }
      } else {
        const nSlice = nifty5y.filter(b => new Date(b.timestamp * 1000).toISOString().slice(0, 10) <= dStr).slice(-65);
        const res = evaluateSelectiveSetup(sym, all.slice(Math.max(0, i - 65), i + 1), nSlice, {
          minCalibratedProb: 0,
          disabledVetoes
        });
        if (res.decision === 'TRADE') {
          const entry = next.open || c.close;
          active = { entry, sl: entry - res.slDist, tp: entry + res.tpDist, qty: res.qty, bar: i };
        }
      }
    }
  }
  return trades;
}

function runTrendFollowingBacktest(split) {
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
        if (closed || i === all.length - 2 || nextD > endDate || (i - active.bar) >= 25) {
          const gross = (exitPrice - active.entry) * active.qty;
          const cost = computeStrictRoundTripCost({ entryPrice: active.entry, exitPrice, quantity: active.qty }).totalCost;
          trades.push({ net: gross - cost });
          active = null;
        }
        continue;
      }

      if (nextD > endDate) break;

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
      active = { entry, sl: entry - slDist, tp: entry + tpDist, qty, bar: i + 1 };
    }
  }
  return trades;
}

console.log('=== TASK 1A: SAME-COST TRAIN RECONCILIATION ===');
console.log(JSON.stringify(summarize('TRAIN_BASELINE', runSelectiveBacktest('TRAIN', { mode: 'BASELINE' }))));
console.log(JSON.stringify(summarize('TRAIN_SELECTIVE', runSelectiveBacktest('TRAIN', { mode: 'SELECTIVE' }))));

console.log('\n=== TASK 1B: DATASET COMPARISON ===');
const c2ySyms = Object.keys(cache2y.symbols || cache2y).filter(s => !s.startsWith('^'));
const n2y = (cache2y.symbols && cache2y.symbols['^NSEI']) || cache2y['^NSEI'] || [];
console.log(JSON.stringify({
  dataset_5y: {
    file: 'data/historical/gq95_5y_daily_universe.json',
    symbols: syms5y.length,
    niftyFirst: new Date(nifty5y[0].timestamp * 1000).toISOString().slice(0, 10),
    niftyLast: new Date(nifty5y[nifty5y.length - 1].timestamp * 1000).toISOString().slice(0, 10),
    trainEndDate: manifest.trainEndDate,
    valEndDate: manifest.valEndDate,
    holdoutStatus: 'SEALED (' + manifest.holdoutSha256.slice(0, 12) + '...)'
  },
  dataset_2y: {
    file: 'data/historical/nse_2y_daily_cache.json',
    symbols: c2ySyms.length,
    niftyFirst: n2y.length ? new Date(n2y[0].timestamp * 1000).toISOString().slice(0, 10) : 'N/A',
    niftyLast: n2y.length ? new Date(n2y[n2y.length - 1].timestamp * 1000).toISOString().slice(0, 10) : 'N/A'
  }
}));

console.log('\n=== TASK 2: 7-VETO ABLATION (VALIDATION) ===');
const vetos = [
  null,
  'VETO_NIFTY_REGIME',
  'VETO_PULLBACK_RESUMPTION',
  'VETO_OVEREXTENSION',
  'VETO_WICK_TRAP',
  'VETO_VOLUME_QUALITY',
  'VETO_VOLATILITY_BAND',
  'VETO_COST_DRAG'
];
for (const v of vetos) {
  const res = summarize(v || 'NONE (Full Stack)', runSelectiveBacktest('VAL', { mode: 'SELECTIVE', disabledVetoes: v ? [v] : [] }));
  console.log(JSON.stringify({ vetoRemoved: res.label, N: res.N, winPct: res.winPct, PF: res.PF, expectancy: res.expectancy, netPnl: res.netPnl }));
}

console.log('\n=== TASK 3: PRE-REGISTERED TREND-FOLLOWING VARIANT (TF-BREAKOUT-2R) ===');
console.log(JSON.stringify(summarize('TF_TRAIN', runTrendFollowingBacktest('TRAIN'))));
console.log(JSON.stringify(summarize('TF_VAL', runTrendFollowingBacktest('VAL'))));

console.log('\n=== TASK 4: IMMUTABLE FORWARD PAPER LOG CHECK ===');
const fwdPath = path.join(ROOT, 'data', 'aq003v2', 'gq-expectancy-forward-paper.jsonl');
if (!fs.existsSync(fwdPath)) {
  fs.mkdirSync(path.dirname(fwdPath), { recursive: true });
  fs.writeFileSync(fwdPath, JSON.stringify({
    event: 'FORWARD_LOG_INITIALIZED',
    mission: 'GQ-EXPECTANCY-001',
    mode: 'PAPER_ONLY',
    strategy: 'TF-BREAKOUT-2R',
    targetN: 60,
    initializedAt: new Date().toISOString(),
    holdoutSha256: manifest.holdoutSha256
  }) + '\n', { flag: 'a' });
}
const lines = fs.readFileSync(fwdPath, 'utf8').trim().split('\n').filter(Boolean);
const closedForwardTrades = lines.filter(l => {
  try { return JSON.parse(l).event === 'PAPER_TRADE_CLOSED'; } catch { return false; }
});
console.log(JSON.stringify({
  forwardLogPath: 'data/aq003v2/gq-expectancy-forward-paper.jsonl',
  totalLines: lines.length,
  closedForwardTrades: closedForwardTrades.length,
  targetN: 60,
  status: closedForwardTrades.length >= 60 ? 'READY' : 'COLLECTING (0/60 closed paper trades so far)'
}));
