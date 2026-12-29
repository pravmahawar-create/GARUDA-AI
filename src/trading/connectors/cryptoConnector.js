/**
 * 🦅 GARUDA OS — CTP-02.2 Crypto Market Data Connector (Official Public Exchange Feeds)
 * Covers BTC, ETH, SOL spot feeds with official Binance Public REST & Delta Exchange India Public REST.
 * Strictly NO Yahoo Finance and NO silent synthetic fallback disguised as live data.
 */

const https = require("https");
const { BaseMarketDataConnector } = require("./baseConnector");

class CryptoMarketDataConnector extends BaseMarketDataConnector {
  constructor(options = {}) {
    super({
      connectorId: options.connectorId || "connector_crypto_spot",
      name: "CryptoSpotConnector (Binance/Delta Public)",
      market: "crypto",
      permittedInstruments: ["BINANCE:BTCUSDT", "BINANCE:ETHUSDT", "BINANCE:SOLUSDT"],
      sourceType: options.sourceType || "REST_API"
    });
    this.baseUrl = (options.baseUrl || "https://api.binance.com").replace(/\/+$/, "");
    this.deltaBaseUrl = (options.deltaBaseUrl || process.env.DELTA_BASE_URL || "https://api.india.delta.exchange").replace(/\/+$/, "");
    this.status = "ONLINE";
  }

  _timeframeToInterval(tf) {
    if (tf === "15M" || tf === "15m") return "15m";
    if (tf === "1H" || tf === "1h") return "1h";
    if (tf === "4H" || tf === "4h") return "4h";
    if (tf === "1D" || tf === "1d") return "1d";
    return "15m";
  }

  _intervalToSeconds(interval) {
    if (interval === "1h") return 3600;
    if (interval === "4h") return 14400;
    if (interval === "1d") return 86400;
    return 900;
  }

  _symbolToRaw(symbol) {
    return symbol.replace("BINANCE:", "").replace("/", "").trim().toUpperCase();
  }

  _symbolToDelta(symbol) {
    const raw = this._symbolToRaw(symbol);
    if (raw.endsWith("USDT")) return raw.replace(/USDT$/, "USD");
    return raw;
  }

  _httpGetJson(url, timeoutMs = 6000) {
    return new Promise((resolve, reject) => {
      const req = https.get(
        url,
        {
          headers: { "User-Agent": "GARUDA-CTP-02.2/MarketData" },
          timeout: timeoutMs
        },
        (res) => {
          let data = "";
          res.on("data", (chunk) => (data += chunk));
          res.on("end", () => {
            if (res.statusCode !== 200) {
              reject(new Error(`HTTP_${res.statusCode}: ${data.slice(0, 120)}`));
              return;
            }
            try {
              resolve(JSON.parse(data));
            } catch (err) {
              reject(new Error(`JSON_PARSE_ERROR: ${err.message}`));
            }
          });
        }
      );

      req.on("error", (err) => reject(err));
      req.on("timeout", () => {
        req.destroy();
        reject(new Error("FEED_TIMEOUT"));
      });
    });
  }

  async _fetchBinanceBars(symbol, interval, limit, { closedOnly = false } = {}) {
    const rawSymbol = this._symbolToRaw(symbol);
    const fetchLimit = closedOnly ? Math.min(1000, limit + 1) : limit;
    const url = `${this.baseUrl}/api/v3/klines?symbol=${rawSymbol}&interval=${interval}&limit=${fetchLimit}`;
    const parsed = await this._httpGetJson(url, 6000);
    if (!Array.isArray(parsed)) {
      throw new Error("BINANCE_NON_ARRAY_RESPONSE");
    }

    const nowMs = Date.now();
    const filtered = closedOnly
      ? parsed.filter((k) => Array.isArray(k) && (!Number.isFinite(Number(k[6])) || Number(k[6]) <= nowMs))
      : parsed;

    const formattedBars = filtered
      .filter((k) => Array.isArray(k) && Number.isFinite(Number(k[0])))
      .map((k) => ({
        timestamp: new Date(Number(k[0])).toISOString(),
        open: Number(k[1]),
        high: Number(k[2]),
        low: Number(k[3]),
        close: Number(k[4]),
        volume: Number(k[5]),
        source: "BINANCE_PUBLIC_REST_FEED",
        isLive: true,
        isSynthetic: false
      }))
      .slice(-limit);

    const val = this.validateBarSeries(formattedBars);
    if (!val.isValid) {
      throw new Error(`BINANCE_VALIDATION_FAILURE: ${val.reason}`);
    }
    return { bars: formattedBars, dataSource: "BINANCE_PUBLIC" };
  }

  async _fetchDeltaBars(symbol, interval, limit, { closedOnly = false } = {}) {
    const deltaSymbol = this._symbolToDelta(symbol);
    const stepSec = this._intervalToSeconds(interval);
    const endSec = Math.floor(Date.now() / 1000);
    const startSec = endSec - stepSec * (limit + 5);
    const url = `${this.deltaBaseUrl}/v2/history/candles?resolution=${interval}&symbol=${deltaSymbol}&start=${startSec}&end=${endSec}`;
    const parsed = await this._httpGetJson(url, 6000);
    const rows = Array.isArray(parsed?.result) ? parsed.result : null;
    if (!rows || rows.length === 0) {
      throw new Error("DELTA_EMPTY_CANDLES");
    }

    const sorted = rows
      .filter((r) => r && Number.isFinite(Number(r.time)))
      .filter((r) => !closedOnly || (Number(r.time) + stepSec) <= endSec)
      .sort((a, b) => Number(a.time) - Number(b.time));

    const dedup = [];
    let lastTs = -1;
    for (const r of sorted) {
      const ts = Number(r.time);
      if (ts === lastTs) continue;
      lastTs = ts;
      const open = Number(r.open);
      const close = Number(r.close);
      const high = Math.max(Number(r.high), open, close);
      const low = Math.min(Number(r.low), open, close);
      dedup.push({
        timestamp: new Date(ts * 1000).toISOString(),
        open,
        high,
        low,
        close,
        volume: Math.max(0, Number(r.volume || 0)),
        source: "DELTA_INDIA_PUBLIC_REST_FEED",
        isLive: true,
        isSynthetic: false
      });
    }

    const trimmed = dedup.slice(-limit);
    const val = this.validateBarSeries(trimmed);
    if (!val.isValid) {
      throw new Error(`DELTA_VALIDATION_FAILURE: ${val.reason}`);
    }
    return { bars: trimmed, dataSource: "DELTA_INDIA_PUBLIC" };
  }

  async fetchBars(symbol, timeframe = "15M", options = {}) {
    this.recordHeartbeat();
    if (!this.isInstrumentPermitted(symbol)) {
      throw new Error(`INSTRUMENT_NOT_PERMITTED: ${symbol} is not authorized for crypto spot connector`);
    }

    const interval = this._timeframeToInterval(timeframe);
    const requestedLimit = Number(options.count ?? options.limit ?? 50);
    const limit = Number.isFinite(requestedLimit) && requestedLimit > 0 ? Math.min(500, Math.floor(requestedLimit)) : 50;

    let lastError = null;

    const closedOnly = options.closedOnly === true;

    // 1. Primary: Official Binance Public REST API
    if (!options.preferDelta) {
      try {
        const res = await this._fetchBinanceBars(symbol, interval, limit, { closedOnly });
        this.lastSuccessfulSync = new Date().toISOString();
        this.status = "ONLINE";
        this.candleCache.set(`${symbol}:${timeframe}`, res.bars);
        return {
          symbol,
          timeframe,
          bars: res.bars,
          count: res.bars.length,
          provenanceHash: this.computeProvenanceHash(res.bars),
          sourceType: "LIVE_STREAM",
          dataSource: res.dataSource,
          isLive: true,
          isSynthetic: false,
          isFresh: true,
          closedOnly
        };
      } catch (err) {
        lastError = err.message;
        this.recordError(err);
      }
    }

    // 2. Secondary: Official Delta Exchange India Public REST API
    try {
      const res = await this._fetchDeltaBars(symbol, interval, limit, { closedOnly });
      this.lastSuccessfulSync = new Date().toISOString();
      this.status = "ONLINE";
      this.candleCache.set(`${symbol}:${timeframe}`, res.bars);
      return {
        symbol,
        timeframe,
        bars: res.bars,
        count: res.bars.length,
        provenanceHash: this.computeProvenanceHash(res.bars),
        sourceType: "LIVE_STREAM",
        dataSource: res.dataSource,
        isLive: true,
        isSynthetic: false,
        isFresh: true,
        closedOnly,
        warning: lastError ? `BINANCE_UNAVAILABLE_USED_DELTA: ${lastError}` : undefined
      };
    } catch (err) {
      lastError = err.message;
      this.recordError(err);
      this.status = "DEGRADED";
    }

    return this._getCachedOrUnavailable(symbol, timeframe, options, lastError);
  }

  _getCachedOrUnavailable(symbol, timeframe, options = {}, lastError = null) {
    const cached = this.candleCache.get(`${symbol}:${timeframe}`);
    if (cached && cached.length > 0) {
      return {
        symbol,
        timeframe,
        bars: cached,
        count: cached.length,
        provenanceHash: this.computeProvenanceHash(cached),
        sourceType: "CACHED_STORE",
        dataSource: "CACHED_REAL_BARS",
        isLive: false,
        isSynthetic: false,
        isFresh: false,
        warning: "OFFLINE_FALLBACK_TO_CACHED_STORE"
      };
    }

    if (options.allowSynthetic === true) {
      const requestedCount = Number(options.count ?? options.limit ?? 21);
      const count = Number.isFinite(requestedCount) && requestedCount > 0 ? Math.min(500, Math.floor(requestedCount)) : 21;
      const basePrice = symbol.includes("BTC") ? 62000 : symbol.includes("ETH") ? 3400 : 145;
      const now = Date.now();
      const bars = [];
      for (let i = count - 1; i >= 0; i--) {
        const t = new Date(now - i * 15 * 60 * 1000).toISOString();
        const p = basePrice + Math.sin(i) * (basePrice * 0.005);
        bars.push({
          timestamp: t,
          open: Number(p.toFixed(2)),
          high: Number((p * 1.002).toFixed(2)),
          low: Number((p * 0.998).toFixed(2)),
          close: Number((p * 1.001).toFixed(2)),
          volume: Number((10 + Math.abs(Math.sin(i) * 5)).toFixed(2)),
          source: "SYNTHETIC_CRYPTO_FIXTURE",
          isLive: false,
          isSynthetic: true
        });
      }

      return {
        symbol,
        timeframe,
        bars,
        count: bars.length,
        provenanceHash: this.computeProvenanceHash(bars),
        sourceType: "SYNTHETIC_FALLBACK",
        dataSource: "SYNTHETIC_FALLBACK",
        isLive: false,
        isSynthetic: true,
        isFresh: false,
        warning: "EXPLICIT_SYNTHETIC_FIXTURE_ENABLED"
      };
    }

    this.status = "OUTAGE";
    return {
      symbol,
      timeframe,
      bars: [],
      count: 0,
      provenanceHash: null,
      sourceType: "LIVE_DATA_UNAVAILABLE",
      dataSource: "LIVE_DATA_UNAVAILABLE",
      status: "LIVE_DATA_UNAVAILABLE",
      isLive: false,
      isSynthetic: false,
      isFresh: false,
      error: lastError || "BINANCE_AND_DELTA_UNAVAILABLE",
      warning: "LIVE_DATA_UNAVAILABLE_NO_SILENT_SYNTHETIC_FALLBACK"
    };
  }
}

module.exports = {
  CryptoMarketDataConnector
};
