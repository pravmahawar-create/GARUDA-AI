/**
 * 🦅 GARUDA QUANT — GQ-COPILOT-001 Feed Gate & Motilal-First / Yahoo Fallback Fetcher
 * Enforces strict freshness gates:
 *   - Scalp alerts: lastTickAgeMin <= 2 (else "Data late hai, abhi scalp nahi.")
 *   - Swing/info messages: lastTickAgeMin <= 10
 * Anti-Fabrication Law:
 *   - Every quote packet explicitly declares `dataSource`, `priceSource`, `barsSource`, and `isBrokerLive`.
 *   - NEVER silently pretend Yahoo Finance data is Motilal Oswal data.
 */

const { DEFAULT_CONFIG } = require('./gqCopilotConfig');
const { MotilalOswalBrokerAdapter } = require('../execution/brokerAdapter');
const { fetchMotilalQuote, isMotilalStrictMode, hasMotilalConfig } = require('../motilalMarketData');

async function defaultYahooFetcher(symbol, interval = '5m', range = '5d') {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`YAHOO_HTTP_${res.status}`);
    }
    const json = await res.json();
    const result = json && json.chart && json.chart.result && json.chart.result[0];
    if (!result || !result.meta) {
      throw new Error('YAHOO_EMPTY_CHART');
    }
    const meta = result.meta;
    const timestamps = result.timestamp || [];
    const quote = (result.indicators && result.indicators.quote && result.indicators.quote[0]) || {};
    const bars = [];
    for (let i = 0; i < timestamps.length; i++) {
      const o = quote.open && quote.open[i];
      const h = quote.high && quote.high[i];
      const l = quote.low && quote.low[i];
      const c = quote.close && quote.close[i];
      const v = quote.volume && quote.volume[i];
      if (o == null || h == null || l == null || c == null) continue;
      bars.push({
        timeMs: timestamps[i] * 1000,
        open: Number(o),
        high: Number(h),
        low: Number(l),
        close: Number(c),
        volume: Number(v || 0)
      });
    }
    const regularMarketTimeMs = meta.regularMarketTime ? meta.regularMarketTime * 1000 : (bars.length ? bars[bars.length - 1].timeMs : 0);
    return {
      symbol,
      price: Number(meta.regularMarketPrice || (bars.length ? bars[bars.length - 1].close : 0)),
      prevClose: Number(meta.chartPreviousClose || meta.previousClose || 0),
      regularMarketTimeMs,
      bars,
      dataSource: 'YAHOO_FINANCE_V8',
      priceSource: 'YAHOO_FINANCE_V8',
      barsSource: 'YAHOO_FINANCE_V8',
      isBrokerLive: false
    };
  } finally {
    clearTimeout(timer);
  }
}

function createMotilalFirstFetcher({
  adapter = null,
  fallbackFetcher = defaultYahooFetcher,
  strictBrokerOnly = isMotilalStrictMode(),
  unit = process.env.MOTILAL_LTP_UNIT || 'rupees',
  env = process.env
} = {}) {
  return async function motilalFirstFetcher(symbol, interval = '5m', range = '5d') {
    const activeAdapter = adapter || (hasMotilalConfig(env) ? new MotilalOswalBrokerAdapter() : null);
    const motilal = await fetchMotilalQuote(symbol, { adapter: activeAdapter, unit, env });

    if (motilal.ok) {
      let bars = [];
      let prevClose = 0;
      let barsSource = 'NONE';
      let histRegularMarketTimeMs = 0;
      if (typeof fallbackFetcher === 'function' && !strictBrokerOnly) {
        try {
          const hist = await fallbackFetcher(symbol, interval, range);
          if (hist && Array.isArray(hist.bars)) {
            bars = hist.bars;
            barsSource = 'YAHOO_HISTORY_FALLBACK';
          }
          if (hist && Number.isFinite(Number(hist.prevClose))) {
            prevClose = Number(hist.prevClose);
          }
          if (hist && Number.isFinite(Number(hist.regularMarketTimeMs)) && Number(hist.regularMarketTimeMs) > 0) {
            histRegularMarketTimeMs = Number(hist.regularMarketTimeMs);
          }
        } catch (_) {
          barsSource = 'HISTORY_UNAVAILABLE';
        }
      }
      // Never fabricate exchange freshness from Date.now() if Motilal omitted an exchange timestamp
      // and Yahoo history gives a real market timestamp.
      const effectiveTimeMs = motilal.exchangeTimestampMs || histRegularMarketTimeMs || motilal.timestampMs;
      return {
        symbol,
        price: motilal.price,
        prevClose,
        regularMarketTimeMs: effectiveTimeMs,
        exchangeTimestampMs: motilal.exchangeTimestampMs || null,
        motilalFetchedAtMs: motilal.fetchedAtMs || motilal.timestampMs,
        bars,
        dataSource: 'MOTILAL_MOAPI',
        priceSource: 'MOTILAL_MOAPI',
        barsSource,
        isBrokerLive: true,
        motilalExchange: motilal.exchange,
        motilalToken: motilal.token,
        motilalLtpUnit: motilal.unit
      };
    }

    if (strictBrokerOnly || typeof fallbackFetcher !== 'function') {
      throw new Error(`MOTILAL_FEED_REQUIRED: ${motilal.error || motilal.dataSource}`);
    }

    const fb = await fallbackFetcher(symbol, interval, range);
    return {
      ...fb,
      dataSource: 'YAHOO_FINANCE_FALLBACK',
      priceSource: 'YAHOO_FINANCE_FALLBACK',
      barsSource: fb && fb.barsSource ? fb.barsSource : 'YAHOO_FINANCE_FALLBACK',
      isBrokerLive: false,
      motilalFallbackReason: motilal.error || motilal.dataSource
    };
  };
}

function getDefaultMarketFetcher() {
  return createMotilalFirstFetcher();
}

function checkFeedFreshness({ regularMarketTimeMs, nowMs = Date.now(), mode = 'SCALP' }) {
  const maxAgeMin = mode === 'SCALP' ? DEFAULT_CONFIG.scalpMaxTickAgeMin : DEFAULT_CONFIG.swingMaxTickAgeMin;
  if (!Number.isFinite(regularMarketTimeMs) || regularMarketTimeMs <= 0) {
    return {
      allowed: false,
      mode,
      lastTickAgeMin: null,
      maxAllowedMin: maxAgeMin,
      message: mode === 'SCALP' ? 'Data late hai, abhi scalp nahi.' : 'Data late hai, abhi info/swing signal nahi.'
    };
  }
  const ageMin = Number(((nowMs - regularMarketTimeMs) / 60000).toFixed(3));
  const allowed = ageMin <= maxAgeMin;
  return {
    allowed,
    mode,
    lastTickAgeMin: ageMin,
    maxAllowedMin: maxAgeMin,
    message: allowed
      ? 'FEED_OK'
      : (mode === 'SCALP' ? 'Data late hai, abhi scalp nahi.' : 'Data late hai, abhi info/swing signal nahi.')
  };
}

async function fetchGatedMarketData(symbol, { mode = 'SCALP', interval = '5m', range = '5d', nowMs = Date.now(), fetcher = getDefaultMarketFetcher() } = {}) {
  const feed = await fetcher(symbol, interval, range);
  const gate = checkFeedFreshness({ regularMarketTimeMs: feed.regularMarketTimeMs, nowMs, mode });
  return {
    feed,
    gate: {
      ...gate,
      dataSource: feed.dataSource || 'UNKNOWN_SOURCE',
      priceSource: feed.priceSource || feed.dataSource || 'UNKNOWN_SOURCE',
      barsSource: feed.barsSource || null,
      isBrokerLive: Boolean(feed.isBrokerLive),
      motilalFallbackReason: feed.motilalFallbackReason || null
    }
  };
}

module.exports = {
  defaultYahooFetcher,
  createMotilalFirstFetcher,
  getDefaultMarketFetcher,
  checkFeedFreshness,
  fetchGatedMarketData
};
