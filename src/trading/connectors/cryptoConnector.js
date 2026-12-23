/**
 * 🦅 GARUDA OS — CTP-02.2 Crypto Market Data Connector (Public Spot Feeds)
 * Covers BTC, ETH, SOL spot feeds with genuine public endpoints, OHLC validation & local fallback caching
 */

const https = require("https");
const { BaseMarketDataConnector } = require("./baseConnector");

class CryptoMarketDataConnector extends BaseMarketDataConnector {
  constructor(options = {}) {
    super({
      connectorId: options.connectorId || "connector_crypto_spot",
      name: "CryptoSpotConnector (Binance/Public)",
      market: "crypto",
      permittedInstruments: ["BINANCE:BTCUSDT", "BINANCE:ETHUSDT", "BINANCE:SOLUSDT"],
      sourceType: options.sourceType || "REST_API"
    });
    this.baseUrl = options.baseUrl || "https://api.binance.com";
    this.status = "ONLINE";
  }

  _timeframeToInterval(tf) {
    if (tf === "15M" || tf === "15m") return "15m";
    if (tf === "1H" || tf === "1h") return "1h";
    if (tf === "4H" || tf === "4h") return "4h";
    if (tf === "1D" || tf === "1d") return "1d";
    return "15m";
  }

  _symbolToRaw(symbol) {
    return symbol.replace("BINANCE:", "").replace("/", "").trim().toUpperCase();
  }

  async fetchBars(symbol, timeframe = "15M", options = {}) {
    this.recordHeartbeat();
    if (!this.isInstrumentPermitted(symbol)) {
      throw new Error(`INSTRUMENT_NOT_PERMITTED: ${symbol} is not authorized for crypto spot connector`);
    }

    const rawSymbol = this._symbolToRaw(symbol);
    const interval = this._timeframeToInterval(timeframe);
    const limit = options.limit || 50;

    return new Promise((resolve) => {
      const url = `${this.baseUrl}/api/v3/klines?symbol=${rawSymbol}&interval=${interval}&limit=${limit}`;
      const req = https.get(
        url,
        {
          headers: { "User-Agent": "GARUDA-CTP-02.2/MarketData" },
          timeout: 6000
        },
        (res) => {
          let data = "";
          res.on("data", (chunk) => (data += chunk));
          res.on("end", () => {
            try {
              if (res.statusCode !== 200) {
                this.recordError(new Error(`HTTP_${res.statusCode}: ${data.slice(0, 100)}`));
                resolve(this._getCachedOrHistorical(symbol, timeframe, options));
                return;
              }
              const parsed = JSON.parse(data);
              if (!Array.isArray(parsed)) {
                this.recordError(new Error("NON_ARRAY_RESPONSE"));
                resolve(this._getCachedOrHistorical(symbol, timeframe, options));
                return;
              }

              const formattedBars = parsed.map((k) => ({
                timestamp: new Date(k[0]).toISOString(),
                open: Number(k[1]),
                high: Number(k[2]),
                low: Number(k[3]),
                close: Number(k[4]),
                volume: Number(k[5]),
                source: "BINANCE_PUBLIC_REST_FEED",
                isLive: true
              }));

              const val = this.validateBarSeries(formattedBars);
              if (!val.isValid) {
                this.recordError(new Error(`VALIDATION_FAILURE: ${val.reason}`));
                resolve(this._getCachedOrHistorical(symbol, timeframe, options));
                return;
              }

              this.lastSuccessfulSync = new Date().toISOString();
              this.status = "ONLINE";
              this.candleCache.set(`${symbol}:${timeframe}`, formattedBars);

              resolve({
                symbol,
                timeframe,
                bars: formattedBars,
                count: formattedBars.length,
                provenanceHash: this.computeProvenanceHash(formattedBars),
                sourceType: "LIVE_STREAM",
                isFresh: true
              });
            } catch (err) {
              this.recordError(err);
              resolve(this._getCachedOrHistorical(symbol, timeframe, options));
            }
          });
        }
      );

      req.on("error", (err) => {
        this.recordError(err);
        this.status = "DEGRADED";
        resolve(this._getCachedOrHistorical(symbol, timeframe, options));
      });

      req.on("timeout", () => {
        req.destroy();
        this.recordError(new Error("FEED_TIMEOUT"));
        this.status = "OUTAGE";
        resolve(this._getCachedOrHistorical(symbol, timeframe, options));
      });
    });
  }

  _getCachedOrHistorical(symbol, timeframe, options) {
    const cached = this.candleCache.get(`${symbol}:${timeframe}`);
    if (cached && cached.length > 0) {
      return {
        symbol,
        timeframe,
        bars: cached,
        count: cached.length,
        provenanceHash: this.computeProvenanceHash(cached),
        sourceType: "CACHED_STORE",
        isLive: false,
        isSynthetic: false,
        isFresh: false,
        warning: "OFFLINE_FALLBACK_TO_CACHED_STORE"
      };
    }

    // Synthetic sine-wave fallback fixture for offline testing only (NOT real exchange history)
    const basePrice = symbol.includes("BTC") ? 62000 : symbol.includes("ETH") ? 3400 : 145;
    const now = Date.now();
    const bars = [];
    for (let i = 20; i >= 0; i--) {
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
      isLive: false,
      isSynthetic: true,
      isFresh: false,
      warning: "SYNTHETIC_FALLBACK_ACTIVE_BINANCE_UNAVAILABLE"
    };
  }
}

module.exports = {
  CryptoMarketDataConnector
};
