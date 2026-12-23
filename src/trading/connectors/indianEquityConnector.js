/**
 * 🦅 GARUDA OS — CTP-02.2 Indian Equity & Positional Market Data Connector
 * Covers NSE Equities & Indices (NIFTY 50, BANKNIFTY, RELIANCE, TCS, INFY, HDFCBANK)
 * Distinguishes between Authorized Live Data, Historical Archive, and Blocked Broker States
 */

const { BaseMarketDataConnector } = require("./baseConnector");
const { fetchMotilalQuote, isMotilalStrictMode, hasMotilalConfig } = require("../../services/alphaQuant/motilalMarketData");
const { MotilalOswalBrokerAdapter } = require("../../services/alphaQuant/execution/brokerAdapter");

class IndianEquityMarketDataConnector extends BaseMarketDataConnector {
  constructor(options = {}) {
    super({
      connectorId: options.connectorId || "connector_nse_equity",
      name: "NSEEquityConnector (Indian Markets)",
      market: "nse_equity",
      permittedInstruments: [
        "NSE:NIFTY50",
        "NSE:BANKNIFTY",
        "NSE:RELIANCE",
        "NSE:TCS",
        "NSE:INFY",
        "NSE:HDFCBANK"
      ],
      sourceType: options.sourceType || "SYNTHETIC_FALLBACK"
    });
    // In paper mode without live broker credentials, direct live streaming is blocked.
    // Note: Motilal Oswal moAPI provides read-only LTP/quote snapshots, NOT historical OHLC candles.
    this.brokerStreamingAvailable = Boolean(options.brokerStreamingAvailable);
    this.motilalAdapter = options.motilalAdapter !== undefined
      ? options.motilalAdapter
      : (hasMotilalConfig() ? new MotilalOswalBrokerAdapter() : null);
    this.status = this.brokerStreamingAvailable ? "QUOTE_ONLY_NO_HISTORICAL_CANDLES" : "SYNTHETIC_FALLBACK_ACTIVE";
  }

  /**
   * Read-only live quote via Motilal Oswal moAPI (never places orders, respects MOTILAL_LIVE_ENABLED=false).
   */
  async fetchLiveQuote(symbol, options = {}) {
    this.recordHeartbeat();
    if (!this.isInstrumentPermitted(symbol)) {
      throw new Error(`INSTRUMENT_NOT_PERMITTED: ${symbol} is not authorized for Indian Equity connector`);
    }

    const normalized = String(symbol).replace(/^NSE:/i, "").trim().toUpperCase();
    const lookupSymbol = normalized === "NIFTY50" ? "^NSEI"
      : normalized === "BANKNIFTY" ? "^NSEBANK"
      : `${normalized}.NS`;

    const adapter = options.motilalAdapter || this.motilalAdapter || (hasMotilalConfig() ? new MotilalOswalBrokerAdapter() : null);
    const quote = await fetchMotilalQuote(lookupSymbol, { adapter });
    if (quote.ok) {
      this.lastSuccessfulSync = new Date().toISOString();
      return {
        symbol,
        lookupSymbol,
        price: quote.price,
        isLive: true,
        isBrokerLive: true,
        isSynthetic: false,
        dataSource: quote.dataSource || "MOTILAL_MOAPI",
        timestamp: new Date(quote.timestampMs).toISOString()
      };
    }

    return {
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

    // Strict Anti-Fabrication Law: NEVER label synthetic sine-wave bars as LIVE_STREAM or VERIFIED/AUTHORITATIVE.
    // Motilal Oswal moAPI does not expose a historical OHLC candle endpoint; fallback bars are explicitly synthetic.
    this.sourceType = "SYNTHETIC_FALLBACK";
    this.status = this.brokerStreamingAvailable ? "QUOTE_ONLY_NO_HISTORICAL_CANDLES" : "SYNTHETIC_FALLBACK_ACTIVE";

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
      isLiveMarket: false,
      isLive: false,
      isHistorical: false,
      isSynthetic: true,
      governanceNotice: "SYNTHETIC_FALLBACK_NO_HISTORICAL_CANDLES_API"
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

    const count = options.limit || 40;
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
