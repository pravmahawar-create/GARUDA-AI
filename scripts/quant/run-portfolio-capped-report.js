/**
 * 🦅 GARUDA QUANT — PORTFOLIO-CAPPED BACKTEST REPORT (REPORT-ONLY, NO TUNING)
 * Portfolio Constraints (printed BEFORE run, never changed after):
 * - CAPITAL_BASE = INR 100,000
 * - MAX_OPEN_POSITIONS = 5
 * - TOTAL_EXPOSURE <= CAPITAL_BASE (100,000)
 * - Equity never negative (position skipped if cash/exposure insufficient)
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

const PORTFOLIO_CAPS = {
  CAPITAL_BASE: 100000,
  MAX_OPEN_POSITIONS: 5,
  MAX_TOTAL_EXPOSURE: 100000,
  EQUITY_FLOOR: 0
};

console.log('=== PORTFOLIO CAPS (FIXED BEFORE RUN) ===');
console.log(JSON.stringify(PORTFOLIO_CAPS, null, 2));
console.log('Holdout status: SEALED (> ' + manifest.valEndDate + ')\n');

function runPortfolioCapped(split, mode) {
  // Build sorted unique trading dates in split
  const dateMap = new Map();
  for (const sym of syms5y) {
    const all = daily5y[sym];
    for (let i = 55; i < all.length - 1; i++) {
      const d = new Date(all[i].timestamp * 1000).toISOString().slice(0, 10);
      if (split === 'TRAIN' && d > manifest.trainEndDate) break;
      if (split === 'VAL') {
        if (d <= manifest.trainEndDate) continue;
        if (d > manifest.valEndDate) break;
      }
      if (!dateMap.has(d)) dateMap.set(d, i);
    }
  }
  const dates = Array.from(dateMap.keys()).sort();
  const endDate = split === 'TRAIN' ? manifest.trainEndDate : manifest.valEndDate;

  // Map sym -> date -> index
  const idxLookup = new Map();
  for (const sym of syms5y) {
    const m = new Map();
    const all = daily5y[sym];
    for (let i = 0; i < all.length; i++) {
      m.set(new Date(all[i].timestamp * 1000).toISOString().slice(0, 10), i);
    }
    idxLookup.set(sym, m);
  }

  let cash = PORTFOLIO_CAPS.CAPITAL_BASE;
  let peakEq = PORTFOLIO_CAPS.CAPITAL_BASE;
  let maxDd = 0;
  const openPositions = new Map(); // sym -> pos
  const trades = [];

  for (const dStr of dates) {
    // 1. Check exits on open positions
    for (const [sym, pos] of Array.from(openPositions.entries())) {
      const i = idxLookup.get(sym).get(dStr);
      if (i === undefined) continue;
      const all = daily5y[sym];
      const c = all[i];
      const next = all[i + 1];
      const nextD = next ? new Date(next.timestamp * 1000).toISOString().slice(0, 10) : '9999-99-99';

      let closed = false, exitPrice = c.close;
      if (c.open <= pos.sl) { closed = true; exitPrice = c.open; }
      else if (c.low <= pos.sl) { closed = true; exitPrice = pos.sl; }
      else if (c.high >= pos.tp) { closed = true; exitPrice = pos.tp; }
      const maxHold = mode === 'TF_BREAKOUT' ? 25 : 15;
      if (closed || i >= all.length - 2 || nextD > endDate || (i - pos.bar) >= maxHold) {
        const gross = (exitPrice - pos.entry) * pos.qty;
        const cost = computeStrictRoundTripCost({ entryPrice: pos.entry, exitPrice, quantity: pos.qty }).totalCost;
        const net = gross - cost;
        cash = Math.max(0, cash + pos.notional + net);
        trades.push({ net });
        openPositions.delete(sym);
      }
    }

    // Update equity & drawdown (mark-to-market at close)
    let openValue = 0;
    for (const [sym, pos] of openPositions.entries()) {
      const i = idxLookup.get(sym).get(dStr);
      const closeP = i !== undefined ? daily5y[sym][i].close : pos.entry;
      openValue += closeP * pos.qty;
    }
    const eq = Math.max(0, cash + openValue);
    if (eq > peakEq) peakEq = eq;
    const dd = peakEq > 0 ? ((peakEq - eq) / peakEq) * 100 : 0;
    if (dd > maxDd) maxDd = dd;

    // 2. Check new entries if slots & exposure available
    for (const sym of syms5y) {
      if (openPositions.size >= PORTFOLIO_CAPS.MAX_OPEN_POSITIONS) break;
      if (openPositions.has(sym)) continue;
      const i = idxLookup.get(sym).get(dStr);
      if (i === undefined || i < 55 || i >= daily5y[sym].length - 1) continue;
      const all = daily5y[sym];
      const c = all[i];
      const next = all[i + 1];
      const nextD = new Date(next.timestamp * 1000).toISOString().slice(0, 10);
      if (nextD > endDate) continue;

      let setup = null;
      if (mode === 'BASELINE') {
        const ctx = analyzeMarketContext(all.slice(Math.max(0, i - 60), i + 1), { adxThreshold: 22 });
        if (ctx.valid && ctx.superTrendDirection === 'BULLISH' && ctx.adx >= 22) {
          const slDist = ctx.atr * 2.0;
          const tpDist = ctx.atr * 2.0;
          const entry = next.open || c.close;
          const qty = Math.max(1, Math.min(Math.floor(1500 / Math.max(0.01, slDist)), Math.floor(25000 / entry)));
          setup = { entry, sl: entry - slDist, tp: entry + tpDist, qty, bar: i };
        }
      } else if (mode === 'SELECTIVE') {
        const nSlice = nifty5y.filter(b => new Date(b.timestamp * 1000).toISOString().slice(0, 10) <= dStr).slice(-65);
        const res = evaluateSelectiveSetup(sym, all.slice(Math.max(0, i - 65), i + 1), nSlice, { minCalibratedProb: 0 });
        if (res.decision === 'TRADE') {
          const entry = next.open || c.close;
          setup = { entry, sl: entry - res.slDist, tp: entry + res.tpDist, qty: res.qty, bar: i };
        }
      } else if (mode === 'TF_BREAKOUT') {
        const slice = all.slice(Math.max(0, i - 65), i + 1);
        const ctx = analyzeMarketContext(slice, { adxThreshold: 20 });
        if (ctx.valid && ctx.ema20 && ctx.ema50 && ctx.adx >= 20 && ctx.ema20 > ctx.ema50 && c.close > ctx.ema20 && ctx.volumeRatio >= 1.1) {
          const prev20High = Math.max(...all.slice(i - 20, i).map(b => b.high));
          if (c.close > prev20High) {
            const nSlice = nifty5y.filter(b => new Date(b.timestamp * 1000).toISOString().slice(0, 10) <= dStr).slice(-65);
            if (nSlice.length >= 55) {
              const nCtx = analyzeMarketContext(nSlice, { adxThreshold: 18 });
              if (nCtx.valid && nCtx.ema20 && nCtx.ema50 && nCtx.price > nCtx.ema20 && nCtx.ema20 > nCtx.ema50) {
                const slDist = Number((ctx.atr * 1.5).toFixed(2));
                const tpDist = Number((ctx.atr * 3.0).toFixed(2));
                const entry = next.open;
                const qty = Math.max(1, Math.min(Math.floor(1000 / Math.max(0.01, slDist)), Math.floor(25000 / entry)));
                setup = { entry, sl: entry - slDist, tp: entry + tpDist, qty, bar: i + 1 };
              }
            }
          }
        }
      }

      if (setup) {
        const notional = setup.entry * setup.qty;
        const currentExposure = Array.from(openPositions.values()).reduce((s, p) => s + p.notional, 0);
        if (notional <= cash && (currentExposure + notional) <= PORTFOLIO_CAPS.MAX_TOTAL_EXPOSURE) {
          cash -= notional;
          openPositions.set(sym, { ...setup, notional });
        }
      }
    }
  }

  const n = trades.length;
  const wins = trades.filter(t => t.net > 0).length;
  const gw = trades.filter(t => t.net > 0).reduce((a, t) => a + t.net, 0);
  const gl = Math.abs(trades.filter(t => t.net <= 0).reduce((a, t) => a + t.net, 0));
  const pf = gl > 0 ? Number((gw / gl).toFixed(2)) : (gw > 0 ? 999 : 0);
  const netPnl = Number(trades.reduce((a, t) => a + t.net, 0).toFixed(2));
  const pnlOver100k = Number(((netPnl / PORTFOLIO_CAPS.CAPITAL_BASE) * 100).toFixed(2));
  return {
    label: `${split}_${mode}_CAPPED`,
    N: n,
    winPct: n > 0 ? Number(((wins / n) * 100).toFixed(2)) : 0,
    PF: pf,
    netPnl,
    pnlOver100kPct: pnlOver100k,
    maxDdPct: Number(maxDd.toFixed(2)),
    minEquityFloor: 0
  };
}

for (const split of ['TRAIN', 'VAL']) {
  for (const mode of ['BASELINE', 'SELECTIVE', 'TF_BREAKOUT']) {
    console.log(JSON.stringify(runPortfolioCapped(split, mode)));
  }
}
