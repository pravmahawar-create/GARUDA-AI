/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.2)
 * Common Market Data Connector Interface & Base Specification
 * Governs genuine market data ingestion, OHLC integrity, outage detection & provenance
 */

const crypto = require("crypto");

class BaseMarketDataConnector {
  /**
   * @param {Object} options
   * @param {string} options.connectorId - Unique connector identifier (e.g., 'crypto_spot_binance')
   * @param {string} options.name - Human-readable connector name
   * @param {string} options.market - Market category ('crypto', 'nse_equity', 'nse_positional', 'nse_currency')
   * @param {string[]} options.permittedInstruments - Array of strictly authorized symbols
   * @param {string} [options.sourceType] - 'LIVE_STREAM', 'REST_API', 'HISTORICAL_REPLAY', 'CACHED_STORE', 'BLOCKED'
   */
  constructor(options = {}) {
    this.connectorId = options.connectorId || `connector_${Date.now()}`;
    this.name = options.name || "BaseConnector";
    this.market = options.market || "unknown";
    this.permittedInstruments = options.permittedInstruments || [];
    this.sourceType = options.sourceType || "HISTORICAL_REPLAY";
    this.status = "INITIALIZED"; // 'ONLINE', 'DEGRADED', 'OUTAGE', 'BLOCKED', 'DISCONNECTED'
    this.lastHeartbeat = null;
    this.lastSuccessfulSync = null;
    this.connectionErrors = [];
    this.subscribers = new Map(); // symbol -> Set of callback handlers
    this.candleCache = new Map(); // symbol:timeframe -> Array of validated bars
  }

  isInstrumentPermitted(symbol) {
    return this.permittedInstruments.includes(symbol);
  }

  /**
   * Validates OHLC mathematical invariants:
   * High >= max(Open, Close), Low <= min(Open, Close), Volume >= 0, timestamps non-decreasing
   */
  validateCandle(candle) {
    if (!candle || typeof candle !== "object") {
      return { isValid: false, reason: "NULL_OR_NON_OBJECT_CANDLE" };
    }
    const { open, high, low, close, volume, timestamp } = candle;
    if (
      typeof open !== "number" ||
      typeof high !== "number" ||
      typeof low !== "number" ||
      typeof close !== "number"
    ) {
      return { isValid: false, reason: "NON_NUMERIC_OHLC_VALUES" };
    }
    if (high < Math.max(open, close) || low > Math.min(open, close)) {
      return { isValid: false, reason: "HIGH_LOW_BOUNDARY_VIOLATION" };
    }
    if (typeof volume === "number" && volume < 0) {
      return { isValid: false, reason: "NEGATIVE_VOLUME_VIOLATION" };
    }
    if (!timestamp || isNaN(new Date(timestamp).getTime())) {
      return { isValid: false, reason: "INVALID_TIMESTAMP" };
    }
    return { isValid: true, reason: null };
  }

  /**
   * Validates a sequence of bars, checking for duplicate timestamps, time regression, and OHLC validity
   */
  validateBarSeries(bars) {
    if (!Array.isArray(bars) || bars.length === 0) {
      return { isValid: false, count: 0, reason: "EMPTY_OR_NON_ARRAY_SERIES" };
    }
    let prevTime = -Infinity;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const val = this.validateCandle(b);
      if (!val.isValid) {
        return { isValid: false, count: bars.length, failedIndex: i, reason: val.reason };
      }
      const t = new Date(b.timestamp).getTime();
      if (t <= prevTime) {
        return { isValid: false, count: bars.length, failedIndex: i, reason: "TIMESTAMP_REGRESSION_OR_DUPLICATE" };
      }
      prevTime = t;
    }
    return { isValid: true, count: bars.length, reason: null };
  }

  /**
   * Detects missing intervals / data outages
   */
  detectGaps(bars, expectedIntervalMinutes = 15) {
    if (!bars || bars.length < 2) return { hasGaps: false, gaps: [] };
    const gaps = [];
    for (let i = 1; i < bars.length; i++) {
      const prevT = new Date(bars[i - 1].timestamp).getTime();
      const currT = new Date(bars[i].timestamp).getTime();
      const diffMinutes = (currT - prevT) / (60 * 1000);
      if (diffMinutes > expectedIntervalMinutes * 1.5) {
        gaps.push({
          from: bars[i - 1].timestamp,
          to: bars[i].timestamp,
          gapMinutes: diffMinutes,
          missingBars: Math.floor(diffMinutes / expectedIntervalMinutes) - 1
        });
      }
    }
    return { hasGaps: gaps.length > 0, gaps };
  }

  /**
   * Computes SHA-256 fingerprint of a bar series for immutable provenance
   */
  computeProvenanceHash(bars) {
    const raw = JSON.stringify(
      (bars || []).map((b) => ({
        t: b.timestamp,
        o: b.open,
        h: b.high,
        l: b.low,
        c: b.close,
        v: b.volume
      }))
    );
    return crypto.createHash("sha256").update(raw).digest("hex");
  }

  recordHeartbeat() {
    this.lastHeartbeat = new Date().toISOString();
  }

  recordError(error) {
    const msg = error && error.message ? error.message : String(error);
    this.connectionErrors.push({ timestamp: new Date().toISOString(), message: msg });
    if (this.connectionErrors.length > 50) this.connectionErrors.shift();
  }

  getStatus() {
    return {
      connectorId: this.connectorId,
      name: this.name,
      market: this.market,
      status: this.status,
      sourceType: this.sourceType,
      permittedInstruments: this.permittedInstruments,
      lastHeartbeat: this.lastHeartbeat,
      lastSuccessfulSync: this.lastSuccessfulSync,
      errorCount: this.connectionErrors.length,
      cachedSymbols: Array.from(this.candleCache.keys())
    };
  }

  // To be implemented by subclasses
  async fetchBars(symbol, timeframe, options = {}) {
    throw new Error("fetchBars must be implemented by concrete connector");
  }
}

module.exports = {
  BaseMarketDataConnector
};
