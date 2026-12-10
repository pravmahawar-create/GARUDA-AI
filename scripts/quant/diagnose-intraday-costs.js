/**
 * 🦅 GARUDA QUANT — GQ-INTRADAY-DIAGNOSE-001 (REPORT-ONLY)
 * 1. Cost Decomposition: Gross P&L, Brokerage, STT, Exchange/SEBI/Stamp/GST, Slippage, Net P&L,
 *    Cost per trade, Gross edge per trade -> Diagnoses whether loss is from costs or missing gross edge.
 * 2. Slippage Sensitivity: 0%, 0.02%, 0.05% per side.
 * ZERO rule/threshold changes. Uses existing data/intraday/ 60-day 5m bars.
 */

const fs = require('fs');
const path = require('path');
const { computeIntradayMisCost } = require('../../src/services/alphaQuant/math/intradayCostModel');

const INTRADAY_DIR = path.join(process.cwd(), 'data', 'intraday');

const RULES = {
  riskPerTradeInr: 1000,
  maxNotionalInr: 25000,
  flatExitIst: '15:15'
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

function loadAll5mBySymbol() {
  const files = fs.readdirSync(INTRADAY_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
  const bySym = new Map();
  for (const f of files) {
    const raw = JSON.parse(fs.readFileSync(path.join(INTRADAY_DIR, f), 'utf8'));
    for (const [sym, bars] of Object.entries(raw.bars5m || {})) {
      if (!bySym.has(sym)) bySym.set(sym, new Map());
      for (const b of bars) bySym.get(sym).set(b.timestamp, b);
    }
  }
  const result = {};
  for (const [sym, map] of bySym.entries()) {
    result[sym] = Array.from(map.values()).sort((a, b) => a.timestamp - b.timestamp);
  }
  return result;
}

function simulateRawTrade(dayBars, signalIdx, side, sl, tp) {
  if (signalIdx + 1 >= dayBars.length) return null;
  const entry = dayBars[signalIdx + 1].open;
  const riskPerShare = Math.abs(entry - sl);
  if (riskPerShare <= 0) return null;
  const qty = Math.max(1, Math.min(Math.floor(RULES.riskPerTradeInr / riskPerShare), Math.floor(RULES.maxNotionalInr / entry)));

  let exitPrice = dayBars[dayBars.length - 1].close;
  for (let j = signalIdx + 1; j < dayBars.length; j++) {
    const b = dayBars[j];
    const t = toIstTime(b.timestamp);
    if (side === 'BUY') {
      if (b.low <= sl) { exitPrice = sl; break; }
      if (b.high >= tp) { exitPrice = tp; break; }
    } else {
      if (b.high >= sl) { exitPrice = sl; break; }
      if (b.low <= tp) { exitPrice = tp; break; }
    }
    if (t >= RULES.flatExitIst) { exitPrice = b.close; break; }
  }

  const grossPnl = side === 'BUY' ? (exitPrice - entry) * qty : (entry - exitPrice) * qty;
  const mis = computeIntradayMisCost({ entryPrice: entry, exitPrice, quantity: qty, side });
  const buyVal = side === 'SELL' ? exitPrice * qty : entry * qty;
  const sellVal = side === 'SELL' ? entry * qty : exitPrice * qty;
  const turnover = buyVal + sellVal;
  const otherStatutory = mis.exchangeTxn + mis.sebi + mis.stamp + mis.gst;

  return {
    grossPnl,
    brokerage: mis.brokerage,
    stt: mis.stt,
    otherStatutory,
    slippage05: mis.slippage,
    turnover,
    totalCost05: mis.totalCost,
    netPnl05: grossPnl - mis.totalCost
  };
}

function collectTrades(bySym) {
  const trades = { ORB_0915_0930: [], PIVOT_R1_S1: [], VWAP_PULLBACK: [] };
  for (const [sym, bars] of Object.entries(bySym)) {
    const isIndex = sym.startsWith('^');
    const byDay = new Map();
    for (const b of bars) {
      const d = toIstDate(b.timestamp);
      const t = toIstTime(b.timestamp);
      if (t >= '09:15' && t <= '15:25') {
        if (!byDay.has(d)) byDay.set(d, []);
        byDay.get(d).push(b);
      }
    }
    const days = Array.from(byDay.keys()).sort();
    for (let di = 1; di < days.length; di++) {
      const prevBars = byDay.get(days[di - 1]);
      const dayBars = byDay.get(days[di]);
      if (!prevBars.length || dayBars.length < 15) continue;

      const prevH = Math.max(...prevBars.map((b) => b.high));
      const prevL = Math.min(...prevBars.map((b) => b.low));
      const prevC = prevBars[prevBars.length - 1].close;
      const pivot = (prevH + prevL + prevC) / 3;
      const r1 = 2 * pivot - prevL;
      const s1 = 2 * pivot - prevH;

      const orbBars = dayBars.filter((b) => {
        const t = toIstTime(b.timestamp);
        return t >= '09:15' && t <= '09:25';
      });
      const orHigh = orbBars.length === 3 ? Math.max(...orbBars.map((b) => b.high)) : null;
      const orLow = orbBars.length === 3 ? Math.min(...orbBars.map((b) => b.low)) : null;

      let cumPv = 0;
      let cumV = 0;
      const vwaps = dayBars.map((b) => {
        const tp = (b.high + b.low + b.close) / 3;
        const vol = b.volume > 0 ? b.volume : 1;
        cumPv += tp * vol;
        cumV += vol;
        return cumPv / cumV;
      });

      const done = { ORB_0915_0930: false, PIVOT_R1_S1: false, VWAP_PULLBACK: false };
      for (let i = 14; i < dayBars.length - 1; i++) {
        const b = dayBars[i];
        const prevB = dayBars[i - 1];
        const t = toIstTime(b.timestamp);
        const atr = computeAtr14(dayBars, i);
        if (!atr || t >= '14:45') continue;

        if (!done.ORB_0915_0930 && orHigh !== null && t >= '09:30' && b.close !== b.open) {
          const range = orHigh - orLow;
          if (range > 0 && b.close > orHigh) {
            const tr = simulateRawTrade(dayBars, i, 'BUY', orLow, b.close + 1.5 * range);
            if (tr) trades.ORB_0915_0930.push(tr);
            done.ORB_0915_0930 = true;
          } else if (range > 0 && b.close < orLow) {
            const tr = simulateRawTrade(dayBars, i, 'SELL', orHigh, b.close - 1.5 * range);
            if (tr) trades.ORB_0915_0930.push(tr);
            done.ORB_0915_0930 = true;
          }
        }

        if (!done.PIVOT_R1_S1) {
          if (b.high >= r1 && b.close < r1 && b.close < b.open) {
            const tr = simulateRawTrade(dayBars, i, 'SELL', r1 + 0.5 * atr, pivot);
            if (tr) trades.PIVOT_R1_S1.push(tr);
            done.PIVOT_R1_S1 = true;
          } else if (b.low <= s1 && b.close > s1 && b.close > b.open) {
            const tr = simulateRawTrade(dayBars, i, 'BUY', s1 - 0.5 * atr, pivot);
            if (tr) trades.PIVOT_R1_S1.push(tr);
            done.PIVOT_R1_S1 = true;
          }
        }

        if (!done.VWAP_PULLBACK && !isIndex) {
          const vw = vwaps[i];
          const prevVw = vwaps[i - 1];
          if (prevB.close > prevVw && b.low <= vw && b.close > vw && b.close > b.open) {
            const sl = b.low - 0.5 * atr;
            const risk = Math.max(0.5, b.close - sl);
            const tr = simulateRawTrade(dayBars, i, 'BUY', sl, b.close + 1.5 * risk);
            if (tr) trades.VWAP_PULLBACK.push(tr);
            done.VWAP_PULLBACK = true;
          } else if (prevB.close < prevVw && b.high >= vw && b.close < vw && b.close < b.open) {
            const sl = b.high + 0.5 * atr;
            const risk = Math.max(0.5, sl - b.close);
            const tr = simulateRawTrade(dayBars, i, 'SELL', sl, b.close - 1.5 * risk);
            if (tr) trades.VWAP_PULLBACK.push(tr);
            done.VWAP_PULLBACK = true;
          }
        }
      }
    }
  }
  return trades;
}

const bySym = loadAll5mBySymbol();
const trades = collectTrades(bySym);

const decomposition = [];
const sensitivity = [];

for (const [strat, list] of Object.entries(trades)) {
  const n = list.length;
  const grossPnl = Number(list.reduce((s, t) => s + t.grossPnl, 0).toFixed(2));
  const brokerage = Number(list.reduce((s, t) => s + t.brokerage, 0).toFixed(2));
  const stt = Number(list.reduce((s, t) => s + t.stt, 0).toFixed(2));
  const otherStatutory = Number(list.reduce((s, t) => s + t.otherStatutory, 0).toFixed(2));
  const slippage = Number(list.reduce((s, t) => s + t.slippage05, 0).toFixed(2));
  const totalCost = Number(list.reduce((s, t) => s + t.totalCost05, 0).toFixed(2));
  const netPnl = Number((grossPnl - totalCost).toFixed(2));
  const grossEdgePerTrade = n > 0 ? Number((grossPnl / n).toFixed(2)) : 0;
  const costPerTrade = n > 0 ? Number((totalCost / n).toFixed(2)) : 0;
  const diagnosis = grossPnl <= 0
    ? 'NO_GROSS_EDGE (losses even before costs; costs compound loss)'
    : (netPnl < 0 ? 'COST_DRAG_KILLED_EDGE (positive gross edge wiped out by costs)' : 'POSITIVE_NET_EDGE');

  decomposition.push({
    strategy: strat,
    N: n,
    grossPnlInr: grossPnl,
    brokerageInr: brokerage,
    sttInr: stt,
    otherStatutoryInr: otherStatutory,
    slippageInr: slippage,
    totalCostInr: totalCost,
    netPnlInr: netPnl,
    grossEdgePerTradeInr: grossEdgePerTrade,
    costPerTradeInr: costPerTrade,
    diagnosis
  });

  const baseNoSlipCost = brokerage + stt + otherStatutory;
  const turnover = list.reduce((s, t) => s + t.turnover, 0);
  sensitivity.push({
    strategy: strat,
    N: n,
    netPnl_0_00pct: Number((grossPnl - baseNoSlipCost).toFixed(2)),
    netPnl_0_02pct: Number((grossPnl - baseNoSlipCost - turnover * 0.0002).toFixed(2)),
    netPnl_0_05pct: Number((grossPnl - baseNoSlipCost - turnover * 0.0005).toFixed(2))
  });
}

console.log('=== 1. COST DECOMPOSITION (60 TRADING DAYS, REPORT-ONLY) ===');
console.log(JSON.stringify(decomposition, null, 2));
console.log('\n=== 2. SLIPPAGE SENSITIVITY (0%, 0.02%, 0.05% PER SIDE) ===');
console.log(JSON.stringify(sensitivity, null, 2));
