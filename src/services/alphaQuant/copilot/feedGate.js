/**
 * 🦅 GARUDA QUANT — GQ-COPILOT-001 Feed Gate & Yahoo Finance Fetcher
 * Enforces strict freshness gates:
 *   - Scalp alerts: lastTickAgeMin <= 2 (else "Data late hai, abhi scalp nahi.")
 *   - Swing/info messages: lastTickAgeMin <= 10
 */

const { DEFAULT_CONFIG } = require('./gqCopilotConfig');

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
      bars
    };
  } finally {
    clearTimeout(timer);
  }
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

async function fetchGatedMarketData(symbol, { mode = 'SCALP', interval = '5m', range = '5d', nowMs = Date.now(), fetcher = defaultYahooFetcher } = {}) {
  const feed = await fetcher(symbol, interval, range);
  const gate = checkFeedFreshness({ regularMarketTimeMs: feed.regularMarketTimeMs, nowMs, mode });
  return { feed, gate };
}

module.exports = {
  defaultYahooFetcher,
  checkFeedFreshness,
  fetchGatedMarketData
};
