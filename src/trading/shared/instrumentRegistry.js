/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Instrument & Exchange Registry
 * Central catalog of all tradeable and research instruments with regulatory bounds
 */

const INSTRUMENTS = {
  // ── INDIA EQUITIES & DERIVATIVES ──
  "NSE:NIFTY50": {
    symbol: "NSE:NIFTY50",
    name: "Nifty 50 Index",
    market: "india",
    exchange: "NSE",
    assetClass: "derivatives",
    currency: "INR",
    lotSize: 25,
    tickSize: 0.05,
    femaCompliant: true,
    jurisdiction: "IN",
    liveExecutionAllowed: false
  },
  "NSE:BANKNIFTY": {
    symbol: "NSE:BANKNIFTY",
    name: "Bank Nifty Index",
    market: "india",
    exchange: "NSE",
    assetClass: "derivatives",
    currency: "INR",
    lotSize: 15,
    tickSize: 0.05,
    femaCompliant: true,
    jurisdiction: "IN",
    liveExecutionAllowed: false
  },
  "NSE:RELIANCE": {
    symbol: "NSE:RELIANCE",
    name: "Reliance Industries Ltd",
    market: "india",
    exchange: "NSE",
    assetClass: "equities",
    currency: "INR",
    lotSize: 1,
    tickSize: 0.05,
    femaCompliant: true,
    jurisdiction: "IN",
    liveExecutionAllowed: false
  },
  "NSE:TCS": {
    symbol: "NSE:TCS",
    name: "Tata Consultancy Services Ltd",
    market: "india",
    exchange: "NSE",
    assetClass: "equities",
    currency: "INR",
    lotSize: 1,
    tickSize: 0.05,
    femaCompliant: true,
    jurisdiction: "IN",
    liveExecutionAllowed: false
  },
  "NSE:HDFCBANK": {
    symbol: "NSE:HDFCBANK",
    name: "HDFC Bank Ltd",
    market: "india",
    exchange: "NSE",
    assetClass: "equities",
    currency: "INR",
    lotSize: 1,
    tickSize: 0.05,
    femaCompliant: true,
    jurisdiction: "IN",
    liveExecutionAllowed: false
  },
  "NSE:INFY": {
    symbol: "NSE:INFY",
    name: "Infosys Ltd",
    market: "india",
    exchange: "NSE",
    assetClass: "equities",
    currency: "INR",
    lotSize: 1,
    tickSize: 0.05,
    femaCompliant: true,
    jurisdiction: "IN",
    liveExecutionAllowed: false
  },

  // ── INTERNATIONAL EQUITIES & FUTURES ──
  "NASDAQ:AAPL": {
    symbol: "NASDAQ:AAPL",
    name: "Apple Inc.",
    market: "international",
    exchange: "NASDAQ",
    assetClass: "international_equities",
    currency: "USD",
    lotSize: 1,
    tickSize: 0.01,
    femaCompliant: false, // Subject to LRS rules for Indian residents
    jurisdiction: "US",
    liveExecutionAllowed: false
  },
  "NASDAQ:NVDA": {
    symbol: "NASDAQ:NVDA",
    name: "NVIDIA Corporation",
    market: "international",
    exchange: "NASDAQ",
    assetClass: "international_equities",
    currency: "USD",
    lotSize: 1,
    tickSize: 0.01,
    femaCompliant: false,
    jurisdiction: "US",
    liveExecutionAllowed: false
  },
  "CME:ES": {
    symbol: "CME:ES",
    name: "E-mini S&P 500 Futures",
    market: "international",
    exchange: "CME",
    assetClass: "regulated_derivatives",
    currency: "USD",
    lotSize: 50,
    tickSize: 0.25,
    femaCompliant: false,
    jurisdiction: "US",
    liveExecutionAllowed: false
  },

  // ── CRYPTO ASSETS (SPOT & DERIVATIVES) ──
  "BINANCE:BTCUSDT": {
    symbol: "BINANCE:BTCUSDT",
    name: "Bitcoin / Tether USDT",
    market: "international",
    exchange: "BINANCE",
    assetClass: "crypto_spot",
    currency: "USDT",
    lotSize: 0.001,
    tickSize: 0.1,
    femaCompliant: false,
    jurisdiction: "GLOBAL",
    liveExecutionAllowed: false
  },
  "BINANCE:ETHUSDT": {
    symbol: "BINANCE:ETHUSDT",
    name: "Ethereum / Tether USDT",
    market: "international",
    exchange: "BINANCE",
    assetClass: "crypto_spot",
    currency: "USDT",
    lotSize: 0.01,
    tickSize: 0.01,
    femaCompliant: false,
    jurisdiction: "GLOBAL",
    liveExecutionAllowed: false
  },
  "BINANCE:SOLUSDT": {
    symbol: "BINANCE:SOLUSDT",
    name: "Solana / Tether USDT",
    market: "international",
    exchange: "BINANCE",
    assetClass: "crypto_spot",
    currency: "USDT",
    lotSize: 0.1,
    tickSize: 0.01,
    femaCompliant: false,
    jurisdiction: "GLOBAL",
    liveExecutionAllowed: false
  },

  // ── FOREX (RBI / FEMA PERMITTED & INTERNATIONAL MAJOR CROSSES) ──
  "NSE:USDINR": {
    symbol: "NSE:USDINR",
    name: "US Dollar / Indian Rupee (Exchange Traded Currency Future)",
    market: "india",
    exchange: "NSE",
    assetClass: "forex_metals",
    currency: "INR",
    lotSize: 1000,
    tickSize: 0.0025,
    femaCompliant: true, // Specifically permitted on Indian exchanges under RBI regulations
    jurisdiction: "IN",
    liveExecutionAllowed: false
  },
  "NSE:EURINR": {
    symbol: "NSE:EURINR",
    name: "Euro / Indian Rupee",
    market: "india",
    exchange: "NSE",
    assetClass: "forex_metals",
    currency: "INR",
    lotSize: 1000,
    tickSize: 0.0025,
    femaCompliant: true,
    jurisdiction: "IN",
    liveExecutionAllowed: false
  },
  "NSE:GBPINR": {
    symbol: "NSE:GBPINR",
    name: "British Pound / Indian Rupee",
    market: "india",
    exchange: "NSE",
    assetClass: "forex_metals",
    currency: "INR",
    lotSize: 1000,
    tickSize: 0.0025,
    femaCompliant: true,
    jurisdiction: "IN",
    liveExecutionAllowed: false
  },
  "NSE:JPYINR": {
    symbol: "NSE:JPYINR",
    name: "Japanese Yen / Indian Rupee",
    market: "india",
    exchange: "NSE",
    assetClass: "forex_metals",
    currency: "INR",
    lotSize: 1000,
    tickSize: 0.0025,
    femaCompliant: true,
    jurisdiction: "IN",
    liveExecutionAllowed: false
  },
  "FX:EURUSD": {
    symbol: "FX:EURUSD",
    name: "Euro / US Dollar",
    market: "international",
    exchange: "INTERBANK",
    assetClass: "forex_metals",
    currency: "USD",
    lotSize: 100000,
    tickSize: 0.0001,
    femaCompliant: false, // Offshore unpermitted pairing for domestic retail Indian residents
    jurisdiction: "GLOBAL",
    liveExecutionAllowed: false
  }
};

class InstrumentRegistry {
  getInstrument(symbol) {
    return INSTRUMENTS[symbol] || null;
  }

  listInstruments(filter = {}) {
    let list = Object.values(INSTRUMENTS);
    if (filter.market) list = list.filter((i) => i.market === filter.market);
    if (filter.assetClass) list = list.filter((i) => i.assetClass === filter.assetClass);
    if (filter.exchange) list = list.filter((i) => i.exchange === filter.exchange);
    if (filter.femaOnly) list = list.filter((i) => i.femaCompliant === true);
    return list;
  }

  isFemaCompliant(symbol) {
    const inst = this.getInstrument(symbol);
    return Boolean(inst && inst.femaCompliant);
  }
}

const defaultInstrumentRegistry = new InstrumentRegistry();

module.exports = {
  INSTRUMENTS,
  InstrumentRegistry,
  defaultInstrumentRegistry
};
