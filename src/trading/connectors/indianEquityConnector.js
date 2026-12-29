/**
 * 🦅 GARUDA OS — CTP-02.2 Indian Equity & Positional Market Data Connector
 * Covers NSE Equities & Indices (NIFTY 50, BANKNIFTY, RELIANCE, TCS, INFY, HDFCBANK)
 * Strictly wired to official Motilal Oswal moAPI (MOTILAL_MOAPI) for live quotes.
 * Strictly NO Yahoo Finance and NO silent synthetic fallback disguised as live data.
 */

const { BaseMarketDataConnector } = require("./baseConnector");
const { fetchMotilalQuote, isMotilalStrictMode, hasMotilalConfig } = require("../../services/alphaQuant/motilalMarketData");
const { MotilalOswalBrokerAdapter } = require("../../services/alphaQuant/execution/brokerAdapter");

class IndianEquityMarketDataConnector extends BaseMarketDataConnector {
  constructor(options = {}) {
    super({
      connectorId: options.connectorId || "connector_nse_equity",
      name: "NSEEquityConnector (Motilal Oswal moAPI)",
      market: "nse_equity",
      permittedInstruments: [
        "NSE:NIFTY50",
        "NSE:BANKNIFTY",
        "NSE:RELIANCE",
        "NSE:TCS",
        "NSE:INFY",
        "NSE:HDFCBANK"
      ],
      sourceType: options.sourceType || "LIVE_DATA_UNAVAILABLE"
    });
    // Motilal Oswal moAPI provides official read-only LTP/index quote snapshots, NOT historical OHLC candles.
    this.brokerStreamingAvailable = Boolean(options.brokerStreamingAvailable || hasMotilalConfig());
    this.motilalAdapter = options.motilalAdapter !== undefined
      ? options.motilalAdapter
      : (hasMotilalConfig() ? new MotilalOswalBrokerAdapter() : null);
    this.status = this.brokerStreamingAvailable ? "QUOTE_ONLY_NO_HISTORICAL_CANDLES" : "LIVE_DATA_UNAVAILABLE";
  }

  _toLookupSymbol(symbol) {
    const normalized = String(symbol).replace(/^NSE:/i, "").trim().toUpperCase();
    if (normalized === "NIFTY50") return "^NSEI";
    if (normalized === "BANKNIFTY") return "^NSEBANK";
    return `${normalized}.NS`;
  }

  /**
   * Read-only live quote via official Motilal Oswal moAPI (never places orders, respects MOTILAL_LIVE_ENABLED=false).
   */
  async fetchLiveQuote(symbol, options = {}) {
    this.recordHeartbeat();
    if (!this.isInstrumentPermitted(symbol)) {
      throw new Error(`INSTRUMENT_NOT_PERMITTED: ${symbol} is not authorized for Indian Equity connector`);
    }

    const lookupSymbol = this._toLookupSymbol(symbol);
    const adapter = options.motilalAdapter || this.motilalAdapter || (hasMotilalConfig() ? new MotilalOswalBrokerAdapter() : null);
    const quote = await fetchMotilalQuote(lookupSymbol, { adapter });
    if (quote.ok) {
      this.lastSuccessfulSync = new Date().toISOString();
      return {
        ok: true,
        symbol,
        lookupSymbol,
        price: quote.price,
        rawLtp: quote.rawLtp,
        unit: quote.unit,
        exchange: quote.exchange,
        token: quote.token,
        isLive: true,
        isBrokerLive: true,
        isSynthetic: false,
        dataSource: quote.dataSource || "MOTILAL_MOAPI",
        timestamp: new Date(quote.timestampMs).toISOString()
      };
    }

    return {
      ok: false,
      symbol,
      lookupSymbol,
      price: null,
      isLive: false,
      isBrokerLive: false,
      isSynthetic: false,
      strictBroker: isMotilalStrictMode(),
      dataSource: quote.dataSource || "MOTILAL_UNAVAILABLE",
      error: quote.error || "MOTILAL_QUOTE_UNAVAILABLE"
    };
  }

  async fetchBars(symbol, timeframe = "15M", options = {}) {
    this.recordHeartbeat();
    if (!this.isInstrumentPermitted(symbol)) {
      throw new Error(`INSTRUMENT_NOT_PERMITTED: ${symbol} is not authorized for Indian Equity connector`);
    }

    // Explicit opt-in only for isolated offline unit tests
    if (options.allowSynthetic === true) {
      this.sourceType = "SYNTHETIC_FALLBACK";
      this.status = "SYNTHETIC_FALLBACK_ACTIVE";

      const bars = this._generateSyntheticReplayBars(symbol, timeframe, options);
      const val = this.validateBarSeries(bars);
      if (!val.isValid) {
        this.recordError(new Error(`SYNTHETIC_VALIDATION_ERROR: ${val.reason}`));
        throw new Error(`Corrupt synthetic series: ${val.reason}`);
      }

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
        isLiveMarket: false,
        isLive: false,
        isHistorical: false,
        isSynthetic: true,
        governanceNotice: "EXPLICIT_SYNTHETIC_FIXTURE_ENABLED"
      };
    }

    // Strict Anti-Fabrication & No-Yahoo Law:
    // Motilal Oswal moAPI exposes official live LTP quotes only — NO historical OHLC candle endpoint.
    let liveQuote = null;
    if (options.probeMotilal === true && (this.motilalAdapter || hasMotilalConfig())) {
      liveQuote = await this.fetchLiveQuote(symbol, options).catch(() => null);
    }

    this.sourceType = "LIVE_DATA_UNAVAILABLE";
    this.status = this.brokerStreamingAvailable ? "QUOTE_ONLY_NO_HISTORICAL_CANDLES" : "LIVE_DATA_UNAVAILABLE";

    return {
      symbol,
      timeframe,
      bars: [],
      count: 0,
      provenanceHash: null,
      sourceType: "LIVE_DATA_UNAVAILABLE",
      dataSource: this.brokerStreamingAvailable ? "MOTILAL_QUOTE_ONLY_NO_HISTORICAL_CANDLES" : "MOTILAL_UNAVAILABLE",
      status: "LIVE_DATA_UNAVAILABLE",
      isLiveMarket: false,
      isLive: false,
      isHistorical: false,
      isSynthetic: false,
      liveQuote,
      governanceNotice: "MOTILAL_MOAPI_EXPOSES_LTP_QUOTES_ONLY_NO_HISTORICAL_OHLC_NO_YAHOO_NO_SILENT_SYNTHETIC"
    };
  }

  _generateSyntheticReplayBars(symbol, timeframe, options) {
    // Deterministic synthetic fixture bars for offline paper testing only (NOT real NSE historical data).
    let basePrice = 24500;
    if (symbol.includes("BANKNIFTY")) basePrice = 51200;
    else if (symbol.includes("RELIANCE")) basePrice = 2950;
    else if (symbol.includes("TCS")) basePrice = 4150;
    else if (symbol.includes("INFY")) basePrice = 1880;
    else if (symbol.includes("HDFCBANK")) basePrice = 1680;

    const requestedCount = Number(options.count ?? options.limit ?? 40);
    const count = Number.isFinite(requestedCount) && requestedCount > 0 ? Math.min(500, Math.floor(requestedCount)) : 40;
    const intervalMinutes = timeframe === "1H" ? 60 : timeframe === "4H" ? 240 : timeframe === "1D" ? 1440 : 15;
    const baseTime = new Date("2026-11-20T09:15:00.000Z").getTime();

    const bars = [];
    for (let i = 0; i < count; i++) {
      const t = new Date(baseTime + i * intervalMinutes * 60 * 1000).toISOString();
      const wave = Math.sin(i * 0.35) * (basePrice * 0.006);
      const close = Number((basePrice + wave).toFixed(2));
      const open = Number((close - Math.cos(i) * 10).toFixed(2));
      const high = Number((Math.max(open, close) + 8).toFixed(2));
      const low = Number((Math.min(open, close) - 8).toFixed(2));
      const volume = Math.floor(15000 + Math.abs(Math.sin(i)) * 30000);

      bars.push({
        timestamp: t,
        open,
        high,
        low,
        close,
        volume,
        source: "SYNTHETIC_SINE_WAVE_FIXTURE",
        isLive: false,
        isSynthetic: true
      });
    }

    return bars;
  }
}

module.exports = {
  IndianEquityMarketDataConnector
};
