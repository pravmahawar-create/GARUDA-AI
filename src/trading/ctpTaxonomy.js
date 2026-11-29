/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-01.1)
 * Structured Product Catalogue, Market Taxonomy & Integration Reconciliation
 * Spec: Reconciles Taxonomy Support vs Actual Validated Connectivity
 * Anti-Fabrication Law: Clear distinction between defined taxonomy and live connectivity
 */

const PRODUCTS = {
  bot_studio: {
    id: "bot_studio",
    title: "GARUDA Bot Studio",
    tagline: "Custom Strategy Development & Algorithmic Rule Engine",
    description: "Design, backtest, paper-trade, and refine custom algorithmic strategies with advanced risk management modules and multi-timeframe analytics.",
    capabilities: [
      "Custom strategy logic & quantitative indicators",
      "Historical backtesting & walk-forward optimization",
      "High-fidelity paper-trading simulation",
      "Modular risk management (drawdown caps, kill-switch, position sizing)",
      "Multi-broker compatibility assessment",
      "SaaS and client-hosted deployment options"
    ],
    regulatedAdvice: false,
    liveExecutionDefault: false,
    regulatoryClassification: "SOFTWARE_DEVELOPMENT_AND_SIMULATION",
    taxonomyStatus: "DEFINED",
    runtimeConnectivityStatus: "SIMULATION_AND_BACKTEST_READY",
    liveExecutionCertified: false
  },
  signal_intelligence: {
    id: "signal_intelligence",
    title: "GARUDA Signal Intelligence",
    tagline: "Market Research, Quantitative Analytics & Signal Delivery",
    description: "Algorithmic research feeds, multi-asset technical analytics, and systematic market intelligence delivered via Webhooks, API, or Dashboard.",
    capabilities: [
      "Algorithmic research & market regime detection",
      "Multi-instrument & timeframe telemetry",
      "Structured signal dispatch (Webhooks, WebSocket, Portal)",
      "Historical research records & risk analytics",
      "Custom research subscription feeds"
    ],
    regulatedAdvice: false, // Personalized advice strictly prohibited
    liveExecutionDefault: false,
    regulatoryClassification: "FINANCIAL_RESEARCH_AND_ANALYTICS",
    taxonomyStatus: "DEFINED",
    runtimeConnectivityStatus: "RESEARCH_TELEMETRY_FEED_READY",
    liveExecutionCertified: false
  },
  auto_execute: {
    id: "auto_execute",
    title: "GARUDA Auto Execute",
    tagline: "Systematic Order Automation Architecture (Paper-Mode Gated)",
    description: "Low-latency broker integration harness with institutional risk bounds, fail-safe disconnects, and sovereign client-hosted deployment.",
    capabilities: [
      "Broker & exchange connectivity adapter layer (Paper simulation)",
      "Automated order routing architecture (Simulation sandbox only)",
      "Institutional risk controls & hardware emergency stops",
      "Audit-logged execution telemetry",
      "Tenant-isolated licensed runtime"
    ],
    regulatedAdvice: false,
    liveExecutionDefault: false, // Live trading permanently DISABLED in CTP-01
    regulatoryClassification: "ALGO_EXECUTION_HARNESS_SUBJECT_TO_EMPANELMENT",
    taxonomyStatus: "DEFINED",
    runtimeConnectivityStatus: "PAPER_SIMULATION_SANDBOX_ONLY",
    liveExecutionCertified: false,
    liveExecutionLockReason: "Live exchange routing disabled pending regulatory empanelment and founder release."
  }
};

const MARKETS = {
  india: {
    id: "india",
    name: "India (Domestic)",
    countryCode: "IN",
    defaultCurrency: "INR",
    permittedAssetClasses: ["equities", "derivatives", "permitted_etfs"],
    exchanges: ["NSE", "BSE", "MCX"],
    standardBrokers: ["Zerodha", "AngelOne", "Upstox", "ICICI Direct", "Custom / Institutional API"],
    regulatoryAuthority: "SEBI / Exchange Regulations",
    jurisdictionStatus: "VERIFIED",
    taxonomyStatus: "DEFINED",
    runtimeConnectivityStatus: "PAPER_ADAPTER_MAPPED",
    liveOrderRouting: "DISABLED_IN_CTP01"
  },
  international: {
    id: "international",
    name: "International (Global Markets)",
    countryCode: "GLOBAL",
    defaultCurrency: "USD",
    permittedAssetClasses: ["international_equities", "regulated_derivatives", "crypto_spot", "crypto_derivatives", "forex_metals"],
    exchanges: ["NASDAQ", "NYSE", "CME", "LSE", "BINANCE", "BYBIT", "INTERACTIVE_BROKERS", "OTHER"],
    standardBrokers: ["Interactive Brokers", "Alpaca", "Binance API", "Tradovate", "Custom / Institutional FIX"],
    regulatoryAuthority: "Jurisdiction-Specific Regulators (SEC, CFTC, FCA, MAS, ESMA, etc.)",
    jurisdictionStatus: "VERIFIED",
    taxonomyStatus: "DEFINED",
    runtimeConnectivityStatus: "PAPER_ADAPTER_MAPPED",
    liveOrderRouting: "DISABLED_IN_CTP01"
  }
};

const ASSET_CLASSES = [
  { id: "equities", name: "Equities / Cash Market", market: "india", taxonomyStatus: "DEFINED", connectivityStatus: "PAPER_SIMULATION" },
  { id: "derivatives", name: "Exchange-Traded Derivatives (Futures & Options)", market: "india", taxonomyStatus: "DEFINED", connectivityStatus: "PAPER_SIMULATION" },
  { id: "permitted_etfs", name: "Permitted Indian Exchange-Traded Products / ETFs", market: "india", taxonomyStatus: "DEFINED", connectivityStatus: "PAPER_SIMULATION" },
  { id: "international_equities", name: "International Equities", market: "international", taxonomyStatus: "DEFINED", connectivityStatus: "PAPER_SIMULATION" },
  { id: "regulated_derivatives", name: "Regulated Exchange-Traded Derivatives (Global)", market: "international", taxonomyStatus: "DEFINED", connectivityStatus: "PAPER_SIMULATION" },
  { id: "crypto_spot", name: "Crypto Spot", market: "international", taxonomyStatus: "DEFINED", connectivityStatus: "PAPER_SIMULATION" },
  { id: "crypto_derivatives", name: "Crypto Derivatives (Subject to Local Permissibility)", market: "international", taxonomyStatus: "DEFINED", connectivityStatus: "SUBJECT_TO_LOCAL_JURISDICTION" },
  { id: "forex_metals", name: "Forex & Precious Metals (Subject to Local Foreign Exchange Laws)", market: "international", taxonomyStatus: "DEFINED", connectivityStatus: "SUBJECT_TO_LOCAL_JURISDICTION" }
];

const DEPLOYMENT_MODES = {
  saas: {
    id: "saas",
    name: "GARUDA-Hosted SaaS",
    description: "Fully managed, multi-tenant isolated cloud deployment with automated version management and managed uptime.",
    ipPolicy: "100% GARUDA Core IP retained. Client receives dedicated tenant workspace and runtime entitlement.",
    licensingType: "CLOUD_SUBSCRIPTION"
  },
  client_hosted: {
    id: "client_hosted",
    name: "Client-Hosted Licensed Software",
    description: "Deploy in client AWS / GCP / On-premise infrastructure with dedicated local broker connection and environment controls.",
    ipPolicy: "100% GARUDA Core IP retained. Client receives licensed containerized binary/runtime without private source exposure.",
    licensingType: "CRYPTOGRAPHICALLY_SIGNED_BINARY_LICENSE"
  }
};

const VERIFIED_JURISDICTIONS = new Set([
  "IN", "INDIA",
  "US", "USA", "UNITED STATES",
  "UK", "GB", "UNITED KINGDOM",
  "SG", "SINGAPORE",
  "AE", "UAE", "DUBAI",
  "AU", "AUSTRALIA",
  "CA", "CANADA",
  "DE", "GERMANY",
  "CH", "SWITZERLAND"
]);

function evaluateJurisdiction(country) {
  if (!country || typeof country !== "string") {
    return { status: "UNKNOWN", verified: false, note: "Country unspecified" };
  }
  const normalized = country.trim().toUpperCase();
  if (VERIFIED_JURISDICTIONS.has(normalized)) {
    return { status: "VERIFIED", verified: true, note: `Jurisdiction recognized: ${normalized}` };
  }
  return {
    status: "UNKNOWN",
    verified: false,
    note: `Jurisdiction '${country}' requires explicit legal and regulatory verification before service activation.`
  };
}

module.exports = {
  PRODUCTS,
  MARKETS,
  ASSET_CLASSES,
  DEPLOYMENT_MODES,
  VERIFIED_JURISDICTIONS,
  evaluateJurisdiction
};
