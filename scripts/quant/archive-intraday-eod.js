/**
 * 🦅 GARUDA QUANT — EOD INTRADAY DATA ARCHIVER (APPEND-ONLY)
 * Saves 5m bars for ^NSEI, ^NSEBANK and 20 liquid NSE stocks to data/intraday/YYYY-MM-DD.json.
 * Best-effort NIFTY/BANKNIFTY option chain fetch (logs failure honestly, never fakes data).
 */

const fs = require('fs');
const path = require('path');
const { MarketDataFeed, BENCHMARK_SYMBOL } = require('../../src/services/alphaQuant/marketDataFeed');
const { ADVISOR_STOCK_UNIVERSE } = require('../../src/services/alphaQuant/dailyMarketAdvisor');

const EXTRA_LIQUID = [
  { symbol: 'WIPRO.NS', name: 'Wipro', sector: 'IT' },
  { symbol: 'HCLTECH.NS', name: 'HCL Tech', sector: 'IT' }
];

const ARCHIVE_STOCKS = [...ADVISOR_STOCK_UNIVERSE, ...EXTRA_LIQUID].slice(0, 20);
const ARCHIVE_DIR = path.join(__dirname, '..', '..', 'data', 'intraday');

function getIstDateKey(date = new Date()) {
  const ist = new Date(date.getTime() + 330 * 60000);
  return ist.toISOString().slice(0, 10);
}

async function fetchOptionChainBestEffort(indexSymbol) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const resp = await fetch(`https://www.nseindia.com/api/option-chain-indices?symbol=${indexSymbol}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: 'application/json'
      },
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!resp.ok) {
      return { ok: false, error: `HTTP ${resp.status}`, data: null };
    }
    const json = await resp.json();
    return { ok: true, error: null, recordsCount: json?.records?.data?.length || 0, data: json?.filtered || null };
  } catch (err) {
    clearTimeout(timer);
    return { ok: false, error: err.message, data: null };
  }
}

async function archiveIntradayEod(options = {}) {
  const now = options.now || new Date();
  const dateKey = getIstDateKey(now);
  const outDir = options.archiveDir || ARCHIVE_DIR;
  const outPath = path.join(outDir, `${dateKey}.json`);

  // Append-only: never overwrite an already archived date file
  if (fs.existsSync(outPath)) {
    return { skipped: true, reason: 'ALREADY_ARCHIVED', outPath };
  }

  const feed = options.dataFeed || new MarketDataFeed();
  const symbols = [BENCHMARK_SYMBOL, '^NSEBANK', ...ARCHIVE_STOCKS.map(s => s.symbol)];
  const bars5m = {};
  const failures = [];

  for (const sym of symbols) {
    try {
      const bars = await feed.fetchCandles(sym, '5m', '1d');
      bars5m[sym] = bars || [];
    } catch (err) {
      bars5m[sym] = [];
      failures.push({ symbol: sym, error: err.message });
    }
  }

  const niftyOc = await fetchOptionChainBestEffort('NIFTY');
  const bankNiftyOc = await fetchOptionChainBestEffort('BANKNIFTY');

  const payload = {
    dateIst: dateKey,
    archivedAt: now.toISOString(),
    symbolCount: symbols.length,
    bars5m,
    failures,
    optionChainBestEffort: {
      NIFTY: niftyOc,
      BANKNIFTY: bankNiftyOc
    }
  };

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', flag: 'wx' });

  return {
    skipped: false,
    outPath,
    symbolCount: symbols.length,
    barsFetchedSymbols: Object.values(bars5m).filter(a => a.length > 0).length,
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

module.exports = { archiveIntradayEod, ARCHIVE_STOCKS };
