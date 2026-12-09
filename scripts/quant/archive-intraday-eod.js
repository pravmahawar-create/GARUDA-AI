/**
 * 🦅 GARUDA QUANT — EOD INTRADAY DATA ARCHIVER (POST-CLOSE ONLY, BAR-DATE NAMED, IDEMPOTENT)
 * - Runs strictly POST_MARKET (after 15:30 IST close on trading days).
 * - File name YYYY-MM-DD.json is derived from the bars' IST trading date (never wall-clock `now`).
 * - Dedupes bars by `timestamp` so re-runs are 100% idempotent.
 * - Best-effort NIFTY/BANKNIFTY option chain fetch (logs failure honestly, never fakes data).
 */

const fs = require('fs');
const path = require('path');
const { MarketDataFeed, BENCHMARK_SYMBOL } = require('../../src/services/alphaQuant/marketDataFeed');
const { ADVISOR_STOCK_UNIVERSE, getMarketSessionStatus } = require('../../src/services/alphaQuant/dailyMarketAdvisor');

const EXTRA_LIQUID = [
  { symbol: 'WIPRO.NS', name: 'Wipro', sector: 'IT' },
  { symbol: 'HCLTECH.NS', name: 'HCL Tech', sector: 'IT' }
];

const ARCHIVE_STOCKS = [...ADVISOR_STOCK_UNIVERSE, ...EXTRA_LIQUID].slice(0, 20);
const ARCHIVE_DIR = path.join(__dirname, '..', '..', 'data', 'intraday');

function barTimestampToIstDate(tsSec) {
  const ist = new Date((tsSec + 330 * 60) * 1000);
  return ist.toISOString().slice(0, 10);
}

function dedupeBarsByTimestamp(existing = [], incoming = []) {
  const map = new Map();
  for (const b of existing) {
    if (b && Number.isFinite(b.timestamp)) map.set(b.timestamp, b);
  }
  for (const b of incoming) {
    if (b && Number.isFinite(b.timestamp)) map.set(b.timestamp, b);
  }
  return Array.from(map.values()).sort((a, b) => a.timestamp - b.timestamp);
}

async function fetchOptionChainBestEffort(indexSymbol) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const resp = await fetch(`https://www.nseindia.com/api/option-chain-indices?symbol=${indexSymbol}`, {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}`, data: null };
    const json = await resp.json();
    return { ok: true, error: null, recordsCount: json?.records?.data?.length || 0, data: json?.filtered || null };
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: err.message, data: null };
  }
}

async function archiveIntradayEod(options = {}) {
  const now = options.now || new Date();
  const session = getMarketSessionStatus(now, options.extraHolidays || []);
  if (session.session !== 'POST_MARKET') {
    return { skipped: true, reason: 'NOT_POST_CLOSE', session: session.session };
  }

  const outDir = options.archiveDir || ARCHIVE_DIR;
  const feed = options.dataFeed || new MarketDataFeed();
  const symbols = [BENCHMARK_SYMBOL, '^NSEBANK', ...ARCHIVE_STOCKS.map(s => s.symbol)];
  const fetchedBars = {};
  const failures = [];
  let barDateKey = null;

  for (const sym of symbols) {
    try {
      const bars = await feed.fetchCandles(sym, '5m', '1d');
      fetchedBars[sym] = bars || [];
      if (!barDateKey && fetchedBars[sym].length > 0) {
        const lastBar = fetchedBars[sym][fetchedBars[sym].length - 1];
        barDateKey = barTimestampToIstDate(lastBar.timestamp);
      }
    } catch (err) {
      fetchedBars[sym] = [];
      failures.push({ symbol: sym, error: err.message });
    }
  }

  if (!barDateKey) {
    return { skipped: true, reason: 'NO_BARS_FETCHED', failures };
  }

  const outPath = path.join(outDir, `${barDateKey}.json`);
  let existing = null;
  if (fs.existsSync(outPath)) {
    try {
      existing = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    } catch {
      existing = null;
    }
  }

  const mergedBars5m = {};
  for (const sym of symbols) {
    const prev = existing?.bars5m?.[sym] || [];
    mergedBars5m[sym] = dedupeBarsByTimestamp(prev, fetchedBars[sym]);
  }

  const niftyOc = options.skipOptionChain ? { ok: false, error: 'SKIPPED_IN_TEST', data: null } : await fetchOptionChainBestEffort('NIFTY');
  const bankNiftyOc = options.skipOptionChain ? { ok: false, error: 'SKIPPED_IN_TEST', data: null } : await fetchOptionChainBestEffort('BANKNIFTY');

  const payload = {
    dateIst: barDateKey,
    archivedAt: now.toISOString(),
    symbolCount: symbols.length,
    bars5m: mergedBars5m,
    failures,
    optionChainBestEffort: {
      NIFTY: niftyOc,
      BANKNIFTY: bankNiftyOc
    }
  };

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');

  return {
    skipped: false,
    outPath,
    barDateKey,
    symbolCount: symbols.length,
    barsFetchedSymbols: Object.values(mergedBars5m).filter(a => a.length > 0).length,
    failuresCount: failures.length,
    optionChain: {
      NIFTY: niftyOc.ok ? 'OK' : `FAIL (${niftyOc.error})`,
      BANKNIFTY: bankNiftyOc.ok ? 'OK' : `FAIL (${bankNiftyOc.error})`
    }
  };
}

if (require.main === module) {
  archiveIntradayEod()
    .then(res => {
      console.log(JSON.stringify(res, null, 2));
      process.exit(0);
    })
    .catch(err => {
      console.error('Intraday archive failed:', err);
      process.exit(1);
    });
}

module.exports = { archiveIntradayEod, barTimestampToIstDate, dedupeBarsByTimestamp, ARCHIVE_STOCKS };
