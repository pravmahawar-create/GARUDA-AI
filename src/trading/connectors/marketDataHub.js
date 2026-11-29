/**
 * 🦅 GARUDA OS — CTP-02.2 Market Data Hub & Unified Connector Registry
 * Routes requests across Alpha-India, Positional-Swing, Crypto, and Forex connectors
 */

const { CryptoMarketDataConnector } = require("./cryptoConnector");
const { IndianEquityMarketDataConnector } = require("./indianEquityConnector");
const { IndianCurrencyForexMarketDataConnector } = require("./forexConnector");

class MarketDataHub {
  constructor(options = {}) {
    this.cryptoConnector = options.cryptoConnector || new CryptoMarketDataConnector();
    this.equityConnector = options.equityConnector || new IndianEquityMarketDataConnector();
    this.forexConnector = options.forexConnector || new IndianCurrencyForexMarketDataConnector();
    this.connectors = [this.cryptoConnector, this.equityConnector, this.forexConnector];
  }

  getConnectorForSymbol(symbol) {
    const s = String(symbol || "").toUpperCase();
    if (s.startsWith("BINANCE:") || s.includes("BTC") || s.includes("ETH") || s.includes("SOL")) {
      return this.cryptoConnector;
    }
    if (s.includes("USDINR") || s.includes("EURINR") || s.includes("GBPINR") || s.includes("JPYINR") || s.includes("EURUSD")) {
      return this.forexConnector;
    }
    return this.equityConnector;
  }

  async fetchBars(symbol, timeframe = "15M", options = {}) {
    const connector = this.getConnectorForSymbol(symbol);
    return connector.fetchBars(symbol, timeframe, options);
  }

  getAllConnectorStatuses() {
    return this.connectors.map((c) => c.getStatus());
  }
}

const defaultMarketDataHub = new MarketDataHub();

module.exports = {
  MarketDataHub,
  defaultMarketDataHub
};
