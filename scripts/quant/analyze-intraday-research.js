/**
 * 🦅 GARUDA QUANT — GQ-INTRADAY-001 RESEARCH STUDY (READ-ONLY)
 * Pre-registered in docs/preregistration-GQ-INTRADAY-001.md BEFORE execution.
 * Uses computeIntradayMisCost (MIS sell-side STT + 0.05% slippage/side).
 * If < 60 trading days of 5m data exist => explicit "NO VERDICT" ("abhi kam data").
 */

const fs = require('fs');
const path = require('path');
const { computeIntradayMisCost } = require('../../src/services/alphaQuant/math/intradayCostModel');

const ROOT = process.cwd();
const INTRADAY_DIR = path.join(ROOT, 'data', 'intraday');
const HIST_INTRADAY_PATH = path.join(ROOT, 'data', 'historical', 'gq95_60d_intraday_universe.json');

const RULES = {
  entry: 'next 5m bar open after signal bar close',
  atrPeriod: 14,
  maxTradesPerSymbolPerDay: 1,
  flatExitIst: '15:15',
  sameBarSlTp: 'SL_FIRST',
  capitalBaseInr: 100000,
  riskPerTradeInr: 1000,
  maxNotionalInr: 25000,
  minDaysForVerdict: 60
};

function toIstDate(tsSec) {
  return new Date((tsSec + 330 * 60) * 1000).toISOString().slice(0, 10);
}

function toIstTime(tsSec) {
  return new Date((tsSec + 330 * 60) * 1000).toISOString().slice(11, 16);
}

function computeAtr14(bars, idx) {
  if (idx < 14) return null;
  let sum = 0;
  for (let i = idx - 13; i <= idx; i++) {
    const tr = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close)
    );
    sum += tr;
  }
  return sum / 14;
}

function auditDataInventory() {
  const files = fs.existsSync(INTRADAY_DIR)
    ? fs.readdirSync(INTRADAY_DIR).filter(f => f.endsWith('.json')).sort()
    : [];
  const dayBars = new Map();
  const ocStatuses = [];

  for (const f of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(INTRADAY_DIR, f), 'utf8'));
    const syms = Object.keys(raw.bars5m || {});
    for (const s of syms) {
      for (const b of (raw.bars5m[s] || [])) {
        const d = toIstDate(b.timestamp);
        if (!dayBars.has(d)) dayBars.set(d, new Set());
        dayBars.get(d).add(s);
      }
    }
    if (raw.optionChainBestEffort) {
      ocStatuses.push({
        file: f,
        NIFTY: raw.optionChainBestEffort.NIFTY?.error || (raw.optionChainBestEffort.NIFTY?.ok ? 'OK' : 'UNKNOWN'),
        BANKNIFTY: raw.optionChainBestEffort.BANKNIFTY?.error || (raw.optionChainBestEffort.BANKNIFTY?.ok ? 'OK' : 'UNKNOWN')
      });
    }
  }

  let histInfo = { exists: false };
  if (fs.existsSync(HIST_INTRADAY_PATH)) {
    const h = JSON.parse(fs.readFileSync(HIST_INTRADAY_PATH, 'utf8'));
    const keys = Object.keys(h);
    const sample = h['^NSEI'] || h[keys[0]] || [];
    const dates = new Set(sample.map(b => toIstDate(b.timestamp)));
    const intervalMin = sample.length >= 2 ? Math.round((sample[1].timestamp - sample[0].timestamp) / 60) : null;
    histInfo = { exists: true, symbols: keys.length, sampleIntervalMin: intervalMin, tradingDays: dates.size, totalBarsSample: sample.length };
  }

  return {
    live5mFiles: files,
    live5mDays: Array.from(dayBars.keys()).sort(),
    live5mSymbolsPerDay: Object.fromEntries(Array.from(dayBars.entries()).map(([k, v]) => [k, v.size])),
    optionChainAudit: ocStatuses,
    historicalIntradayCache: histInfo
  };
}

function load5mBySymbolAndDay() {
  const bySym = new Map();
  if (!fs.existsSync(INTRADAY_DIR)) return bySym;
  const files = fs.readdirSync(INTRADAY_DIR).filter(f => f.endsWith('.json')).sort();
  for (const f of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(INTRADAY_DIR, f), 'utf8'));
    for (const [sym, bars] of Object.entries(raw.bars5m || {})) {
      if (!bySym.has(sym)) bySym.set(sym, new Map());
      for (const b of bars) {
        const d = toIstDate(b.timestamp);
        if (!bySym.get(sym).has(d)) bySym.get(sym).set(d, []);
        bySym.get(sym).get(d).push(b);
      }
    }
  }
  for (const dayMap of bySym.values()) {
    for (const [d, arr] of dayMap.entries()) {
      const dedup = new Map();
      arr.forEach(b => dedup.set(b.timestamp, b));
      dayMap.set(d, Array.from(dedup.values()).sort((a, b) => a.timestamp - b.timestamp));
    }
  }
  return bySym;
}

function runIntradayStudy(bySym) {
  const symbols = Array.from(bySym.keys()).filter(s => s !== '^NSEBANK'); // NIFTY + 20 stocks = 21
  const strategies = ['ORB_0915_0930', 'PIVOT_R1_S1', 'VWAP_PULLBACK'];
  console.log(`Multiple Testing Disclosure: ${strategies.length} strategies x ${symbols.length} symbols = ${strategies.length * symbols.length} combos\n`);

  const summary = {};
  for (const strat of strategies) summary[strat] = [];

  for (const sym of symbols) {
    const dayMap = bySym.get(sym);
    const days = Array.from(dayMap.keys()).sort();

    for (let dIdx = 0; dIdx < days.length; dIdx++) {
      const bars = dayMap.get(days[dIdx]);
      if (bars.length < 20) continue;

      // Previous closed day pivots (if available)
      let prevPivot = null;
      if (dIdx > 0) {
        const pBars = dayMap.get(days[dIdx - 1]);
        const H = Math.max(...pBars.map(b => b.high));
        const L = Math.min(...pBars.map(b => b.low));
        const C = pBars[pBars.length - 1].close;
        const P = (H + L + C) / 3;
        prevPivot = { P, R1: 2 * P - L, S1: 2 * P - H };
      }

      // ORB 09:15-09:30 range
      const orbBars = bars.filter(b => {
        const t = toIstTime(b.timestamp);
        return t >= '09:15' && t < '09:30';
      });
      const orHigh = orbBars.length ? Math.max(...orbBars.map(b => b.high)) : null;
      const orLow = orbBars.length ? Math.min(...orbBars.map(b => b.low)) : null;

      // Cumulative VWAP
      let cumPV = 0, cumV = 0;
      const vwaps = bars.map(b => {
        const tp = (b.high + b.low + b.close) / 3;
        const vol = Math.max(1, b.volume || 1);
        cumPV += tp * vol;
        cumV += vol;
        return cumPV / cumV;
      });

      for (const strat of strategies) {
        let active = null;
        let tradedToday = false;

        for (let i = 14; i < bars.length - 1; i++) {
          const b = bars[i];
          const next = bars[i + 1];
          const tStr = toIstTime(b.timestamp);

          if (active) {
            let exitP = null;
            if (active.side === 'BUY') {
              if (b.low <= active.sl) exitP = active.sl; // SL first if both touched
              else if (b.high >= active.tp) exitP = active.tp;
            } else {
              if (b.high >= active.sl) exitP = active.sl; // SL first if both touched
              else if (b.low <= active.tp) exitP = active.tp;
            }
            if (exitP !== null || tStr >= RULES.flatExitIst || i === bars.length - 2) {
              const finalExit = exitP ?? b.close;
              const gross = active.side === 'BUY'
                ? (finalExit - active.entry) * active.qty
                : (active.entry - finalExit) * active.qty;
              const cost = computeIntradayMisCost({
                entryPrice: active.entry, exitPrice: finalExit, quantity: active.qty, side: active.side
              }).totalCost;
              summary[strat].push({ sym, net: gross - cost });
              active = null;
              break;
            }
            continue;
          }

          if (tradedToday || tStr < '09:30' || tStr >= '15:00') continue;
          const atr = computeAtr14(bars, i);
          if (!atr || atr <= 0) continue;

          let setup = null;
          if (strat === 'ORB_0915_0930' && orHigh !== null && orLow !== null && orHigh > orLow) {
            if (b.close > orHigh && b.close > b.open) {
              const entry = next.open;
              setup = { side: 'BUY', entry, sl: orLow, tp: entry + 1.5 * (orHigh - orLow) };
            } else if (b.close < orLow && b.close < b.open) {
              const entry = next.open;
              setup = { side: 'SELL', entry, sl: orHigh, tp: entry - 1.5 * (orHigh - orLow) };
            }
          } else if (strat === 'PIVOT_R1_S1' && prevPivot) {
            if (b.high >= prevPivot.R1 && b.close < prevPivot.R1 && b.close < b.open) {
              const entry = next.open;
              setup = { side: 'SELL', entry, sl: prevPivot.R1 + 0.5 * atr, tp: prevPivot.P };
            } else if (b.low <= prevPivot.S1 && b.close > prevPivot.S1 && b.close > b.open) {
              const entry = next.open;
              setup = { side: 'BUY', entry, sl: prevPivot.S1 - 0.5 * atr, tp: prevPivot.P };
            }
          } else if (strat === 'VWAP_PULLBACK' && i >= 15) {
            const v = vwaps[i];
            const prevV = vwaps[i - 1];
            if (bars[i - 1].close > prevV && b.low <= v && b.close > v && b.close > b.open) {
              const entry = next.open;
              const sl = b.low - 0.5 * atr;
              setup = { side: 'BUY', entry, sl, tp: entry + 1.5 * Math.max(0.01, entry - sl) };
            } else if (bars[i - 1].close < prevV && b.high >= v && b.close < v && b.close < b.open) {
              const entry = next.open;
              const sl = b.high + 0.5 * atr;
              setup = { side: 'SELL', entry, sl, tp: entry - 1.5 * Math.max(0.01, sl - entry) };
            }
          }

          if (setup) {
            const risk = Math.abs(setup.entry - setup.sl);
            if (risk > 0) {
              const qty = Math.max(1, Math.min(Math.floor(RULES.riskPerTradeInr / risk), Math.floor(RULES.maxNotionalInr / setup.entry)));
              active = { ...setup, qty };
              tradedToday = true;
            }
          }
        }
      }
    }
  }

  return Object.entries(summary).map(([strat, trades]) => {
    const n = trades.length;
    const wins = trades.filter(t => t.net > 0).length;
    const gw = trades.filter(t => t.net > 0).reduce((a, t) => a + t.net, 0);
    const gl = Math.abs(trades.filter(t => t.net <= 0).reduce((a, t) => a + t.net, 0));
    const netPnl = Number(trades.reduce((a, t) => a + t.net, 0).toFixed(2));
    return {
      strategy: strat,
      N: n,
      winPct: n > 0 ? Number(((wins / n) * 100).toFixed(2)) : 0,
      PF: gl > 0 ? Number((gw / gl).toFixed(2)) : (gw > 0 ? 999 : 0),
      netPnl,
      pnlOver100kPct: Number(((netPnl / RULES.capitalBaseInr) * 100).toFixed(2))
    };
  });
}

console.log('=== PRE-REGISTERED RULES (FIXED BEFORE RUN) ===');
console.log(JSON.stringify(RULES, null, 2));

const inv = auditDataInventory();
console.log('\n=== DATA INVENTORY & GAPS ===');
console.log(JSON.stringify(inv, null, 2));

const bySym = load5mBySymbolAndDay();
const daysCount = inv.live5mDays.length;
console.log('\n=== INTRADAY 5M STUDY RESULTS ===');
const studyResults = runIntradayStudy(bySym);
console.log(JSON.stringify(studyResults, null, 2));

const verdict = daysCount < RULES.minDaysForVerdict
  ? `NO VERDICT (abhi kam data: ${daysCount}/${RULES.minDaysForVerdict} trading days of 5m data)`
  : 'EVALUABLE';
console.log(`\nVERDICT: ${verdict}`);
