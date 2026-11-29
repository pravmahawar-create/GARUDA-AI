/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-01)
 * Regulatory Classification Gates Engine
 * Enforces Anti-Fabrication & Legal Guardrails
 */

const { evaluateJurisdiction } = require("./ctpTaxonomy");

const GATE_KEYS = [
  "software_development",
  "research_and_analytics",
  "paid_trading_signals",
  "personalized_investment_recommendations",
  "algo_provider_operations",
  "broker_integration",
  "automated_order_execution",
  "international_jurisdiction_requirements"
];

const GATE_DEFINITIONS = {
  software_development: {
    label: "Software Development & Tooling",
    description: "Algorithmic rule creation, backtesting engine, and strategy code execution in sandboxed environments.",
    defaultStatus: "VERIFIED",
    regulated: false
  },
  research_and_analytics: {
    label: "Market Research & Quantitative Analytics",
    description: "General market telemetry, volatility indicators, and systematic regime identification.",
    defaultStatus: "VERIFIED",
    regulated: false
  },
  paid_trading_signals: {
    label: "Paid Trading Signals Feeds",
    description: "Algorithmic research signal dispatch across asset classes. Requires compliance review for recommendation boundaries.",
    defaultStatus: "PLANNED",
    regulated: true
  },
  personalized_investment_recommendations: {
    label: "Personalized Investment Recommendations",
    description: "Tailored portfolio advice or stock tips. STRICTLY BLOCKED — GARUDA does not offer investment advisory.",
    defaultStatus: "BLOCKED",
    regulated: true,
    immutableBlock: true
  },
  algo_provider_operations: {
    label: "Algo-Provider Operations & White-Label Hosting",
    description: "Providing systematic strategy software to external third-party end users under broker empanelment.",
    defaultStatus: "PARTIAL",
    regulated: true
  },
  broker_integration: {
    label: "Broker API & Exchange Gateway Connectivity",
    description: "Connection to broker APIs (OAuth2, FIX, WebSockets) for market data and paper routing.",
    defaultStatus: "PARTIAL",
    regulated: false
  },
  automated_order_execution: {
    label: "Automated Live Order Execution",
    description: "Live routing of real monetary orders to exchanges. STRICTLY DISABLED in CTP-01 mission.",
    defaultStatus: "BLOCKED",
    regulated: true,
    liveExecutionGuard: true
  },
  international_jurisdiction_requirements: {
    label: "Cross-Border & International Regulatory Permissibility",
    description: "Verification of legality for selected asset classes (e.g. crypto derivatives, forex) under local foreign exchange laws.",
    defaultStatus: "UNKNOWN",
    regulated: true
  }
};

/**
 * Evaluates all 8 regulatory gates for a given customer request.
 */
function evaluateComplianceGates(request = {}) {
  const gates = {};
  const flags = [];
  const requiredReviews = [];

  // 1. Software Development
  gates.software_development = "VERIFIED";

  // 2. Research & Analytics
  gates.research_and_analytics = "VERIFIED";

  // 3. Paid Trading Signals
  if (request.productType === "signal_intelligence") {
    // If request mentions specific stock advice or tips, escalate
    const reqText = JSON.stringify(request.requirements || {}).toLowerCase();
    if (reqText.includes("tip") || reqText.includes("buy/sell advice") || reqText.includes("recommendation")) {
      gates.paid_trading_signals = "PARTIAL";
      flags.push("SIGNAL_SPECIFIC_ADVICE_FLAGGED");
      requiredReviews.push("Requires classification as non-advisory algorithmic research under SEBI/jurisdiction rules");
    } else {
      gates.paid_trading_signals = "PLANNED";
    }
  } else {
    gates.paid_trading_signals = "PLANNED";
  }

  // 4. Personalized Investment Recommendations
  // Invariant: GARUDA never provides personalized investment advice
  gates.personalized_investment_recommendations = "BLOCKED";

  // 5. Algo Provider Operations
  if (request.productType === "auto_execute" || request.deploymentMode === "client_hosted") {
    gates.algo_provider_operations = "PARTIAL";
    requiredReviews.push("Client-hosted software licensing terms must preserve GARUDA IP and exclude client-side unauthorized sub-licensing.");
  } else {
    gates.algo_provider_operations = "PARTIAL";
  }

  // 6. Broker Integration
  if (request.broker && request.broker.trim().length > 0) {
    gates.broker_integration = "PARTIAL";
  } else {
    gates.broker_integration = "UNKNOWN";
  }

  // 7. Automated Live Order Execution
  // Permanent CTP-01 Invariant: Live execution is strictly BLOCKED
  gates.automated_order_execution = "BLOCKED";
  flags.push("LIVE_EXECUTION_DISABLED_BY_FOUNDER_DIRECTIVE");

  // 8. International Jurisdiction Requirements
  const jurCheck = evaluateJurisdiction(request.jurisdiction || request.customerCountry);
  if (jurCheck.status === "VERIFIED") {
    gates.international_jurisdiction_requirements = "VERIFIED";
  } else {
    gates.international_jurisdiction_requirements = "UNKNOWN";
    flags.push("UNKNOWN_JURISDICTION_DETECTED");
    requiredReviews.push(`Jurisdiction '${request.jurisdiction || request.customerCountry || "UNKNOWN"}' must undergo formal legal verification.`);
  }

  // Determine Overall Initial Workflow Status
  let complianceStatus = "REQUIREMENTS_RECEIVED";
  if (request.productType === "auto_execute" || request.productType === "signal_intelligence" || gates.international_jurisdiction_requirements === "UNKNOWN" || flags.length > 0) {
    complianceStatus = "COMPLIANCE_REVIEW";
  }

  return {
    gates,
    flags,
    requiredReviews,
    jurisdictionStatus: jurCheck.status,
    complianceStatus,
    liveExecutionDisabled: true
  };
}

module.exports = {
  GATE_KEYS,
  GATE_DEFINITIONS,
  evaluateComplianceGates
};
