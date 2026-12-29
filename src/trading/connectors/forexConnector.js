/**
 * 🦅 GARUDA OS — CTP-02.2 Indian Currency Derivatives (Forex) Market Data Connector
 * Strictly limited to permitted exchange-traded currency pairs (NSE:USDINR, NSE:EURINR, NSE:GBPINR, NSE:JPYINR)
 * Offshore retail FX pairs (EURUSD, GBPUSD, etc.) are physically BLOCKED under FEMA / RBI mandates.
 * Strictly NO Yahoo Finance and NO silent synthetic fallback disguised as live data.
 */

const { BaseMarketDataConnector } = require("./baseConnector");

class IndianCurrencyForexMarketDataConnector extends BaseMarketDataConnector {
  constructor(options = {}) {
    super({
      connectorId: options.connectorId || "connector_nse_currency",
      name: "NSECurrencyConnector (FEMA-Regulated)",
      market: "nse_currency",
      permittedInstruments: [
        "NSE:USDINR",
        "NSE:EURINR",
        "NSE:GBPINR",
        "NSE:JPYINR"
      ],
      sourceType: options.sourceType || "LIVE_DATA_UNAVAILABLE"
    });
    this.status = "LIVE_DATA_UNAVAILABLE";
  }

  isOffshoreForexBlocked(symbol) {
    const s = String(symbol || "").toUpperCase();
    const offshoreBlockedList = ["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "NZDUSD", "USDCHF"];
    return offshoreBlockedList.some((pair) => s.includes(pair));
  }

  async fetchBars(symbol, timeframe = "15M", options = {}) {
    this.recordHeartbeat();

    // Strict RBI / FEMA regulatory guard:
    if (this.isOffshoreForexBlocked(symbol)) {
      this.recordError(new Error(`FEMA_REGULATORY_VIOLATION: Offshore retail FX pair ${symbol} is prohibited for Indian entities`));
      return {
        symbol,
        timeframe,
        bars: [],
        count: 0,
        status: "BLOCKED",
        reason: "FEMA_REGULATORY_PROHIBITION",
        legalNotice: "RBI Master Direction strictly limits currency derivatives to authorized domestic exchange-traded contracts (USDINR, EURINR, GBPINR, JPYINR). Offshore retail CFDs are strictly illegal."
      };
    }

    if (!this.isInstrumentPermitted(symbol)) {
      throw new Error(`UNAUTHORIZED_CURRENCY_DERIVATIVE: ${symbol} is not permitted under domestic exchange rules.`);
    }

    if (options.allowSynthetic === true) {
      this.sourceType = "SYNTHETIC_FALLBACK";
      this.status = "SYNTHETIC_FALLBACK_ACTIVE";
      const bars = this._generateSyntheticCurrencyBars(symbol, timeframe, options);
      this.lastSuccessfulSync = new Date().toISOString();
      this.candleCache.set(`${symbol}:${timeframe}`, bars);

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
        regulatoryCompliance: "FEMA_RBI_COMPLIANT_NSE_ETCD",
        status: "SYNTHETIC_FALLBACK",
        governanceNotice: "EXPLICIT_SYNTHETIC_FIXTURE_ENABLED"
      };
    }

    this.sourceType = "LIVE_DATA_UNAVAILABLE";
    this.status = "LIVE_DATA_UNAVAILABLE";

    return {
      symbol,
      timeframe,
      bars: [],
      count: 0,
      provenanceHash: null,
      sourceType: "LIVE_DATA_UNAVAILABLE",
      dataSource: "FOREX_OFFICIAL_FEED_NOT_CONFIGURED",
      isLive: false,
      isSynthetic: false,
      regulatoryCompliance: "FEMA_RBI_COMPLIANT_NSE_ETCD",
      status: "LIVE_DATA_UNAVAILABLE",
      governanceNotice: "NO_OFFICIAL_LICENSED_FX_CANDLE_FEED_CONFIGURED_NO_YAHOO_NO_SILENT_SYNTHETIC"
    };
  }

  _generateSyntheticCurrencyBars(symbol, timeframe, options) {
    let baseRate = 83.95;
    if (symbol.includes("EURINR")) baseRate = 91.20;
    else if (symbol.includes("GBPINR")) baseRate = 108.50;
    else if (symbol.includes("JPYINR")) baseRate = 56.40;

    const requestedCount = Number(options.count ?? options.limit ?? 30);
    const count = Number.isFinite(requestedCount) && requestedCount > 0 ? Math.min(500, Math.floor(requestedCount)) : 30;
    const intervalMinutes = timeframe === "1H" ? 60 : 15;
    const baseTime = new Date("2026-11-20T09:00:00.000Z").getTime();

    const bars = [];
    for (let i = 0; i < count; i++) {
      const t = new Date(baseTime + i * intervalMinutes * 60 * 1000).toISOString();
      const wave = Math.sin(i * 0.25) * (baseRate * 0.001);
      const close = Number((baseRate + wave).toFixed(4));
      const open = Number((close - 0.015).toFixed(4));
      const high = Number((Math.max(open, close) + 0.02).toFixed(4));
      const low = Number((Math.min(open, close) - 0.02).toFixed(4));
      const volume = Math.floor(8000 + Math.abs(Math.sin(i)) * 15000);

      bars.push({
        timestamp: t,
        open,
        high,
        low,
        close,
        volume,
        source: "SYNTHETIC_CURRENCY_FIXTURE",
        isLive: false,
        isSynthetic: true
      });
    }

    return bars;
  }
}

module.exports = {
  IndianCurrencyForexMarketDataConnector
};
