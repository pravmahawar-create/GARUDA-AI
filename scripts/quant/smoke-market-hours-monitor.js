/**
 * 🦅 GARUDA QUANT — 30-MIN MARKET-HOURS SMOKE MONITOR
 * - Safe to start at 09:14 IST (waits for 09:15 IST open) or 09:15:00 IST.
 * - Runs from 09:15 to 15:30 IST every 30 minutes.
 * - Checks each symbol's lastTickAgeMin and 10-min freshness rule (PASS/FAIL).
 * - Appends JSONL lines to data/aq003v2/smoke-market-hours.log.
 * - Exits automatically after 15:30 IST (POST_MARKET) or on weekends/holidays.
 */

const fs = require('fs');
const path = require('path');
const { MarketDataFeed, BENCHMARK_SYMBOL } = require('../../src/services/alphaQuant/marketDataFeed');
const { ADVISOR_STOCK_UNIVERSE, getMarketSessionStatus } = require('../../src/services/alphaQuant/dailyMarketAdvisor');

const LOG_PATH = path.join(__dirname, '..', '..', 'data', 'aq003v2', 'smoke-market-hours.log');
const INTERVAL_MS = 30 * 60 * 1000;
const MAX_AGE_MIN = 10;

function formatIst(now = new Date()) {
  const ist = new Date(now.getTime() + 330 * 60000);
  return `${ist.toISOString().slice(0, 10)} ${ist.toISOString().slice(11, 19)} IST`;
}

function getMonitorState(now = new Date(), extraHolidays = []) {
  const session = getMarketSessionStatus(now, extraHolidays);
  const ist = new Date(now.getTime() + 330 * 60000);
  const totalMinutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();

  if (session.session === 'MARKET_HOURS') {
    return { action: 'PROBE', session };
  }
  // If started shortly before open (e.g. 09:10 - 09:14 IST), wait for 09:15 open instead of exiting
  if (session.session === 'PRE_MARKET' && totalMinutes >= 545 && totalMinutes < 555) {
    const msUntilOpen = (555 - totalMinutes) * 60000 - ist.getUTCSeconds() * 1000;
    return { action: 'WAIT_FOR_OPEN', waitMs: Math.max(1000, msUntilOpen), session };
  }
  return { action: 'STOP', session };
}

async function runSingleProbe(options = {}) {
  const now = options.now || new Date();
  const logPath = options.logPath || LOG_PATH;
  const state = getMonitorState(now, options.extraHolidays || []);
  const feed = options.dataFeed || new MarketDataFeed();
  const symbols = [BENCHMARK_SYMBOL, ...ADVISOR_STOCK_UNIVERSE.map(u => u.symbol)];

  if (state.action === 'WAIT_FOR_OPEN') {
    return { shouldStop: false, waiting: true, waitMs: state.waitMs, session: state.session.session };
  }

  if (state.action === 'STOP') {
    const entry = {
      istTime: formatIst(now),
      marketStatus: 'CLOSED',
      session: state.session.session,
      label: 'post-close, not valid for 10-min rule',
      action: 'STOPPING_MONITOR'
    };
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, JSON.stringify(entry) + '\n', 'utf8');
    console.log(JSON.stringify(entry));
    return { shouldStop: true, entry };
  }

  const results = [];
  for (const sym of symbols) {
    try {
      const bars = await feed.fetchCandles(sym, '5m', '1d');
      const last = bars && bars.length ? bars[bars.length - 1] : null;
      const lastTickAgeMin = last && last.timestamp
        ? Number(((now.getTime() - last.timestamp * 1000) / 60000).toFixed(2))
        : null;
      const rule10Min = lastTickAgeMin !== null && lastTickAgeMin <= MAX_AGE_MIN ? 'PASS' : 'FAIL';
      results.push({ symbol: sym, lastTickAgeMin, rule10Min });
    } catch (err) {
      results.push({ symbol: sym, lastTickAgeMin: null, rule10Min: 'FAIL', error: err.message });
    }
  }

  const entry = {
    istTime: formatIst(now),
    marketStatus: 'OPEN',
    session: state.session.session,
    passCount: results.filter(r => r.rule10Min === 'PASS').length,
    totalSymbols: results.length,
    symbols: results
  };
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  fs.appendFileSync(logPath, JSON.stringify(entry) + '\n', 'utf8');
  console.log(JSON.stringify({ istTime: entry.istTime, marketStatus: entry.marketStatus, passCount: entry.passCount, totalSymbols: entry.totalSymbols }));
  return { shouldStop: false, entry };
}

async function main() {
  const once = process.argv.includes('--once');
  let first = await runSingleProbe();
  if (first.waiting && !once) {
    await new Promise(r => setTimeout(r, first.waitMs + 500));
    first = await runSingleProbe();
  }
  if (once || first.shouldStop) return;

  const timer = setInterval(async () => {
    const res = await runSingleProbe();
    if (res.shouldStop) clearInterval(timer);
  }, INTERVAL_MS);
}

if (require.main === module) {
  main().catch(err => {
    console.error('Smoke monitor error:', err);
    process.exit(1);
  });
}

module.exports = { runSingleProbe, getMonitorState, LOG_PATH };
