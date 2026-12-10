/**
 * 🦅 GARUDA QUANT — GQ-INTRADAY-001 Real 5m Backfill & Pre-Registered Study
 * - Fetches ONLY real 5m bars from Yahoo Finance (range=60d). Never synthesizes 5m from 60m/daily.
 * - Dedupes and saves into data/intraday/YYYY-MM-DD.json.
 * - Runs pre-registered ORB_0915_0930, PIVOT_R1_S1, VWAP_PULLBACK (stocks only).
 * - Reports N, win%, PF, expectancy, day-wise P&L, 1000x day-bootstrap 95% CI,
 *   same-period NIFTY comparison, and 63-combo multiple-testing disclosure.
 */

const fs = require('fs');
const path = require('path');
const { computeIntradayMisCost } = require('../../src/services/alphaQuant/math/intradayCostModel');

const ROOT = process.cwd();
const INTRADAY_DIR = path.join(ROOT, 'data', 'intraday');

const SYMBOLS = [
  '^NSEI', '^NSEBANK',
  'RELIANCE.NS', 'HDFCBANK.NS', 'ICICIBANK.NS', 'SBIN.NS', 'AXISBANK.NS',
  'KOTAKBANK.NS', 'BAJFINANCE.NS', 'TCS.NS', 'INFY.NS', 'LT.NS',
  'BHARTIARTL.NS', 'SUNPHARMA.NS', 'MARUTI.NS', 'M&M.NS', 'TITAN.NS',
  'ITC.NS', 'TATASTEEL.NS', 'ADANIPORTS.NS', 'WIPRO.NS', 'HCLTECH.NS'
];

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

async function fetchYahoo5m60d(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=5m&range=60d`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: controller.signal });
    if (!res.ok) return { symbol, status: `missing (HTTP ${res.status})`, bars: [] };
    const j = await res.json();
    const result = j?.chart?.result?.[0];
    if (!result || !result.timestamp) return { symbol, status: 'missing (EMPTY)', bars: [] };
    const ts = result.timestamp || [];
    const q = result.indicators?.quote?.[0] || {};
    const bars = [];
    for (let i = 0; i < ts.length; i++) {
      const o = q.open?.[i];
      const h = q.high?.[i];
      const l = q.low?.[i];
      const c = q.close?.[i];
      const v = q.volume?.[i];
      if (o == null || h == null || l == null || c == null) continue;
      bars.push({
        timestamp: ts[i],
        open: Number(o),
        high: Number(h),
        low: Number(l),
        close: Number(c),
        volume: Number(v || 0)
      });
    }
    return { symbol, status: bars.length ? 'OK' : 'missing (0 bars)', bars };
  } catch (err) {
    return { symbol, status: `missing (${err.message})`, bars: [] };
  } finally {
    clearTimeout(timer);
  }
}

function backfillToDisk(symbolBarsMap) {
  fs.mkdirSync(INTRADAY_DIR, { recursive: true });
  const byDate = new Map();

  for (const [sym, bars] of Object.entries(symbolBarsMap)) {
    for (const b of bars) {
      const d = toIstDate(b.timestamp);
      if (!byDate.has(d)) byDate.set(d, {});
      if (!byDate.get(d)[sym]) byDate.get(d)[sym] = [];
      byDate.get(d)[sym].push(b);
    }
  }

  let filesWritten = 0;
  for (const [dateStr, symMap] of byDate.entries()) {
    const filePath = path.join(INTRADAY_DIR, `${dateStr}.json`);
    let doc = { dateIst: dateStr, source: 'Yahoo Finance 5m (range=60d)', bars5m: {} };
    if (fs.existsSync(filePath)) {
      try {
        doc = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        doc.bars5m = doc.bars5m || {};
      } catch (_) {}
    }
    for (const [sym, newBars] of Object.entries(symMap)) {
      const merged = new Map();
      for (const oldB of (doc.bars5m[sym] || [])) merged.set(oldB.timestamp, oldB);
      for (const nb of newBars) merged.set(nb.timestamp, nb);
      doc.bars5m[sym] = Array.from(merged.values()).sort((a, b) => a.timestamp - b.timestamp);
    }
    fs.writeFileSync(filePath, JSON.stringify(doc), 'utf8');
    filesWritten++;
  }
  return { filesWritten, totalDates: byDate.size };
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

function simulateTrade(dayBars, signalIdx, side, sl, tp) {
  if (signalIdx + 1 >= dayBars.length) return null;
  const entryBar = dayBars[signalIdx + 1];
  const entry = entryBar.open;
  const riskPerShare = Math.abs(entry - sl);
  if (riskPerShare <= 0) return null;
  const qtyByRisk = Math.floor(RULES.riskPerTradeInr / riskPerShare);
  const qtyByNotional = Math.floor(RULES.maxNotionalInr / entry);
  const qty = Math.max(1, Math.min(qtyByRisk, qtyByNotional));

  let exitPrice = dayBars[dayBars.length - 1].close;
  let exitReason = 'EOD_1515';

  for (let j = signalIdx + 1; j < dayBars.length; j++) {
    const b = dayBars[j];
    const t = toIstTime(b.timestamp);
    if (side === 'BUY') {
      if (b.low <= sl) { exitPrice = sl; exitReason = 'SL'; break; }
      if (b.high >= tp) { exitPrice = tp; exitReason = 'TP'; break; }
    } else {
      if (b.high >= sl) { exitPrice = sl; exitReason = 'SL'; break; }
      if (b.low <= tp) { exitPrice = tp; exitReason = 'TP'; break; }
    }
    if (t >= RULES.flatExitIst) {
      exitPrice = b.close;
      exitReason = 'FLAT_1515';
      break;
    }
  }

  const grossPnl = side === 'BUY' ? (exitPrice - entry) * qty : (entry - exitPrice) * qty;
  const cost = computeIntradayMisCost({ entryPrice: entry, exitPrice, quantity: qty, side }).totalCost;
  return {
    grossPnl: Number(grossPnl.toFixed(2)),
    cost,
    netPnl: Number((grossPnl - cost).toFixed(2)),
    exitReason
  };
}

function bootstrapDailyCI(dayTotals, iterations = 1000) {
  if (!dayTotals.length) return { meanDailyInr: 0, totalCi95: [0, 0] };
  // Deterministic LCG PRNG for reproducible bootstrap
  let seed = 42197;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const totals = [];
  const n = dayTotals.length;
  for (let i = 0; i < iterations; i++) {
    let sum = 0;
    for (let j = 0; j < n; j++) {
      sum += dayTotals[Math.floor(rand() * n)];
    }
    totals.push(Number(sum.toFixed(2)));
  }
  totals.sort((a, b) => a - b);
  const lo = totals[Math.floor(0.025 * iterations)];
  const hi = totals[Math.floor(0.975 * iterations)];
  const avg = Number((dayTotals.reduce((a, b) => a + b, 0) / n).toFixed(2));
  return { days: n, meanDailyInr: avg, totalCi95: [lo, hi] };
}

function runPreRegisteredStudy(bySym) {
  const strategies = ['ORB_0915_0930', 'PIVOT_R1_S1', 'VWAP_PULLBACK'];
  const tradesByStrategy = { ORB_0915_0930: [], PIVOT_R1_S1: [], VWAP_PULLBACK: [] };
  const allTradingDates = new Set();

  for (const [sym, bars] of Object.entries(bySym)) {
    const isIndex = sym.startsWith('^');
    const byDay = new Map();
    for (const b of bars) {
      const d = toIstDate(b.timestamp);
      const t = toIstTime(b.timestamp);
      if (t >= '09:15' && t <= '15:25') {
        if (!byDay.has(d)) byDay.set(d, []);
        byDay.get(d).push(b);
        allTradingDates.add(d);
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

      // ORB 09:15-09:30 (first 3 bars)
      const orbBars = dayBars.filter((b) => {
        const t = toIstTime(b.timestamp);
        return t >= '09:15' && t <= '09:25';
      });
      const orHigh = orbBars.length === 3 ? Math.max(...orbBars.map((b) => b.high)) : null;
      const orLow = orbBars.length === 3 ? Math.min(...orbBars.map((b) => b.low)) : null;

      // Cumulative VWAP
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
            const tr = simulateTrade(dayBars, i, 'BUY', orLow, b.close + 1.5 * range);
            if (tr) tradesByStrategy.ORB_0915_0930.push({ date: days[di], sym, ...tr });
            done.ORB_0915_0930 = true;
          } else if (range > 0 && b.close < orLow) {
            const tr = simulateTrade(dayBars, i, 'SELL', orHigh, b.close - 1.5 * range);
            if (tr) tradesByStrategy.ORB_0915_0930.push({ date: days[di], sym, ...tr });
            done.ORB_0915_0930 = true;
          }
        }

        if (!done.PIVOT_R1_S1) {
          if (b.high >= r1 && b.close < r1 && b.close < b.open) {
            const tr = simulateTrade(dayBars, i, 'SELL', r1 + 0.5 * atr, pivot);
            if (tr) tradesByStrategy.PIVOT_R1_S1.push({ date: days[di], sym, ...tr });
            done.PIVOT_R1_S1 = true;
          } else if (b.low <= s1 && b.close > s1 && b.close > b.open) {
            const tr = simulateTrade(dayBars, i, 'BUY', s1 - 0.5 * atr, pivot);
            if (tr) tradesByStrategy.PIVOT_R1_S1.push({ date: days[di], sym, ...tr });
            done.PIVOT_R1_S1 = true;
          }
        }

        if (!done.VWAP_PULLBACK && !isIndex) {
          const vw = vwaps[i];
          const prevVw = vwaps[i - 1];
          if (prevB.close > prevVw && b.low <= vw && b.close > vw && b.close > b.open) {
            const sl = b.low - 0.5 * atr;
            const risk = Math.max(0.5, b.close - sl);
            const tr = simulateTrade(dayBars, i, 'BUY', sl, b.close + 1.5 * risk);
            if (tr) tradesByStrategy.VWAP_PULLBACK.push({ date: days[di], sym, ...tr });
            done.VWAP_PULLBACK = true;
          } else if (prevB.close < prevVw && b.high >= vw && b.close < vw && b.close < b.open) {
            const sl = b.high + 0.5 * atr;
            const risk = Math.max(0.5, sl - b.close);
            const tr = simulateTrade(dayBars, i, 'SELL', sl, b.close - 1.5 * risk);
            if (tr) tradesByStrategy.VWAP_PULLBACK.push({ date: days[di], sym, ...tr });
            done.VWAP_PULLBACK = true;
          }
        }
      }
    }
  }

  const sortedDates = Array.from(allTradingDates).sort();
  const summary = [];
  const dailyMapAll = new Map();
  for (const d of sortedDates) dailyMapAll.set(d, 0);

  for (const st of strategies) {
    const list = tradesByStrategy[st];
    const n = list.length;
    const wins = list.filter((t) => t.netPnl > 0).length;
    const grossWin = list.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
    const grossLoss = Math.abs(list.filter((t) => t.netPnl < 0).reduce((s, t) => s + t.netPnl, 0));
    const netPnl = Number(list.reduce((s, t) => s + t.netPnl, 0).toFixed(2));
    const pf = grossLoss > 0 ? Number((grossWin / grossLoss).toFixed(2)) : (grossWin > 0 ? 999 : 0);
    const expectancy = n > 0 ? Number((netPnl / n).toFixed(2)) : 0;

    const stDaily = new Map();
    for (const d of sortedDates) stDaily.set(d, 0);
    for (const t of list) {
      stDaily.set(t.date, Number(((stDaily.get(t.date) || 0) + t.netPnl).toFixed(2)));
      dailyMapAll.set(t.date, Number(((dailyMapAll.get(t.date) || 0) + t.netPnl).toFixed(2)));
    }
    const ci = bootstrapDailyCI(Array.from(stDaily.values()), 1000);
    summary.push({
      strategy: st,
      N: n,
      winPct: n > 0 ? Number(((wins / n) * 100).toFixed(2)) : 0,
      PF: pf,
      expectancyInr: expectancy,
      netPnlInr: netPnl,
      bootstrapDailyMeanInr: ci.meanDailyInr,
      bootstrapTotalCi95: ci.totalCi95
    });
  }

  const niftyBars = bySym['^NSEI'] || [];
  let niftyComparison = null;
  if (niftyBars.length >= 2) {
    const startClose = niftyBars[0].open;
    const endClose = niftyBars[niftyBars.length - 1].close;
    const pts = Number((endClose - startClose).toFixed(2));
    const pct = Number(((pts / startClose) * 100).toFixed(2));
    niftyComparison = {
      fromDate: toIstDate(niftyBars[0].timestamp),
      toDate: toIstDate(niftyBars[niftyBars.length - 1].timestamp),
      startPrice: startClose,
      endPrice: endClose,
      points: pts,
      pct
    };
  }

  const combinedCi = bootstrapDailyCI(Array.from(dailyMapAll.values()), 1000);
  const totalTradingDays = sortedDates.length;
  const verdict = totalTradingDays < RULES.minDaysForVerdict
    ? `preliminary, NO VERDICT (${totalTradingDays}/${RULES.minDaysForVerdict} trading days)`
    : 'COMPLETE_SAMPLE';

  return {
    totalTradingDays,
    dateRange: sortedDates.length ? [sortedDates[0], sortedDates[sortedDates.length - 1]] : [],
    multipleTestingNote: '3 strategies x 21 symbols (VWAP stocks-only: 20 stocks) = 63 pre-registered combinations tested (no p-value hacking / no parameter tuning)',
    summary,
    combinedBootstrapCi95: combinedCi,
    niftyComparison,
    dayWisePnl: Array.from(dailyMapAll.entries()).map(([date, netPnlInr]) => ({ date, netPnlInr })),
    verdict
  };
}

(async () => {
  console.log('=== 1. YAHOO FINANCE 5M DATA LIMIT AUDIT (range=60d) ===');
  const symbolBarsMap = {};
  const inventoryRows = [];
  for (const sym of SYMBOLS) {
    const res = await fetchYahoo5m60d(sym);
    symbolBarsMap[sym] = res.bars;
    const days = new Set(res.bars.map((b) => toIstDate(b.timestamp)));
    inventoryRows.push({
      symbol: sym,
      status: res.status,
      bars: res.bars.length,
      tradingDays: days.size,
      oldestIst: res.bars.length ? toIstDate(res.bars[0].timestamp) : 'missing',
      newestIst: res.bars.length ? toIstDate(res.bars[res.bars.length - 1].timestamp) : 'missing'
    });
  }
  console.log(JSON.stringify(inventoryRows, null, 2));

  console.log('\n=== 2. BACKFILL TO data/intraday/YYYY-MM-DD.json ===');
  const bf = backfillToDisk(symbolBarsMap);
  console.log(JSON.stringify(bf));

  console.log('\n=== 3. PRE-REGISTERED 5M BACKTEST RESULTS ===');
  const bySym = loadAll5mBySymbol();
  const study = runPreRegisteredStudy(bySym);
  console.log(JSON.stringify({
    totalTradingDays: study.totalTradingDays,
    dateRange: study.dateRange,
    multipleTestingNote: study.multipleTestingNote,
    summary: study.summary,
    combinedBootstrapCi95: study.combinedBootstrapCi95,
    niftyComparison: study.niftyComparison,
    verdict: study.verdict
  }, null, 2));

  console.log('\n=== 4. DAY-WISE P&L (FIRST 10 & LAST 10 DAYS) ===');
  console.log(JSON.stringify({
    first10: study.dayWisePnl.slice(0, 10),
    last10: study.dayWisePnl.slice(-10),
    totalDaysLogged: study.dayWisePnl.length
  }, null, 2));
})().catch((err) => {
  console.error('BACKTEST_ERR:', err);
  process.exit(1);
});
