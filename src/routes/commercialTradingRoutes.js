/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-01.1)
 * Express Router for Commercial Trading Platform
 */

const express = require("express");
const router = express.Router();
const controller = require("../controllers/commercialTradingController");
const authContextService = require("../services/authContextService");

/**
 * Middleware to ensure request context is resolved
 */
async function resolveContext(req, res, next) {
  try {
    if (!req.garudaContext) {
      req.garudaContext = await authContextService.resolveRequestContext(req);
    }
    return next();
  } catch (err) {
    return next();
  }
}

/**
 * Middleware enforcing Platform Founder authorization
 */
async function requireFounder(req, res, next) {
  try {
    let context = req.garudaContext;
    if (!context) {
      context = await authContextService.resolveRequestContext(req);
      req.garudaContext = context;
    }
    if (context && context.role === "platform_founder" && context.isFounderApproved === true) {
      return next();
    }
    return res.status(403).json({
      success: false,
      error: "FOUNDER_APPROVAL_REQUIRED",
      message: "Action strictly restricted to Platform Founder Praveen Mahawar."
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
}

// 1. Discovery & Catalogue (Public)
router.get("/catalogue", controller.getCatalogue);

// 2. Client Intake Submission (Public or Authenticated)
router.post("/intake", resolveContext, controller.submitIntake);

// 3. Request Inspection & Listing (Tenant Isolated)
router.get("/requests", resolveContext, controller.listRequests);
router.get("/requests/:id", resolveContext, controller.getRequest);
router.get("/requests/:id/export", resolveContext, controller.exportRequirements);

// 4. Founder / Admin Commercial Qualification & Review Workflow
router.post("/requests/:id/compliance", requireFounder, controller.updateCompliance);
router.post("/requests/:id/feasibility", requireFounder, controller.markFeasibility);
router.post("/requests/:id/proposal", requireFounder, controller.prepareProposal);
router.post("/proposals/:id/approve", requireFounder, controller.approveProposal);
router.get("/proposals/:id/verify-signature", resolveContext, controller.verifyProposalSignature);

// 5. Audit Trail
router.get("/audit-events", resolveContext, controller.getAuditEvents);

// ── TRACK A: COMMERCIAL TRADING ENGINES (CTP-02) ──
// Bot Studio Backtesting & Strategy Evaluation
router.post("/bot-studio/backtest", resolveContext, controller.runBotStudioBacktest);

// Signal Intelligence Research Feed
router.get("/signal-intel/feed", resolveContext, controller.getSignalIntelligenceFeed);

// Auto Execute Broker Adapters & Paper Order Execution
router.get("/auto-execute/adapters", resolveContext, controller.listAutoExecuteAdapters);
router.post("/auto-execute/order", resolveContext, controller.submitAutoExecuteOrder);

// ── TRACK B: AUTONOMOUS AGENTS WAR ROOM & RISKSENTINEL (CTP-02) ──
// Agent Radar & Multi-Agent Fleet Telemetry
router.get("/agents/radar", resolveContext, controller.getAgentRadar);

// Run Autonomous Intelligence & Paper Cycle
router.post("/agents/run-cycle", resolveContext, controller.runAgentCycle);

// Founder RiskSentinel Emergency Kill Switch
router.post("/risk-sentinel/kill-switch", requireFounder, controller.toggleKillSwitch);

// ── CTP-03: FIVE-AGENT FLEET & COMMERCIAL TRADING STUDIO ROUTES ──
// Five-Agent Fleet Status & Telemetry
router.get("/agents/fleet/status", resolveContext, controller.getFleetStatus);

// Individual Agent Lifecycle Control (Pause, Resume, Stop, Restart)
router.post("/agents/:agentId/control", resolveContext, controller.controlAgent);

// Background Fleet Autonomous Daemon (Start / Stop)
router.post("/agents/fleet/daemon", resolveContext, controller.toggleFleetDaemon);

// Market Data Connectors Status & Bar Ingestion
router.get("/market-data/status", resolveContext, controller.getMarketDataStatus);
router.get("/market-data/bars", resolveContext, controller.getMarketDataBars);

// Portfolio Summary & Open Positions
router.get("/portfolio", resolveContext, controller.getPortfolio);
router.get("/forward-experiment", resolveContext, controller.getForwardExperiment);

// Universal Trade Intelligence & Execution Assist Signals
router.get("/signals/active", resolveContext, controller.getActiveSignals);
router.get("/signals/analytics", resolveContext, controller.getSignalAnalytics);
router.post("/signals/:signalId/manual-confirm", resolveContext, controller.confirmManualExecution);
router.post("/signals/:signalId/cancel", resolveContext, controller.cancelTradeSignal);

// ── CTP-02.3: CLOUD AUTONOMOUS MARKET DESK & TELEGRAM DISPATCH ──
router.get("/cloud-desk/status", resolveContext, controller.getCloudDeskStatus);
router.get("/cloud-desk/alerts", resolveContext, controller.getCloudDeskAlerts);
router.post("/cloud-desk/trigger-briefing", requireFounder, controller.triggerPreMarketBriefing);
router.post("/cloud-desk/trigger-close-report", requireFounder, controller.triggerMarketCloseReport);

// Trade History & CSV Export
router.get("/trade-history", resolveContext, controller.getTradeHistory);

// RiskSentinel Status & Policy Governance
router.get("/risk-sentinel/status", resolveContext, controller.getRiskSentinelStatus);
router.post("/risk-sentinel/policy", requireFounder, controller.configureRiskPolicy);

// ── CTP-05: EXTERNAL MARKET DATA PROVIDERS & DIAGNOSTICS ──
router.get("/market-data/providers", resolveContext, controller.getMarketDataProviders);
router.get("/market-data/diagnostics", resolveContext, controller.getMarketDataDiagnostics);
router.post("/market-data/providers/:id/test", resolveContext, controller.testMarketDataProvider);

// ── CTP-05: MULTI-TENANT WORKSPACES ──
router.get("/workspaces", resolveContext, controller.listWorkspaces);
router.post("/workspaces", resolveContext, controller.createWorkspace);

// ── CTP-05: SAAS & AIR-GAPPED LICENSING ──
router.get("/licensing/status", resolveContext, controller.getLicensingStatus);
router.post("/licensing/verify", resolveContext, controller.verifyLicense);

// ── CTP-05: LONG-RUNNING AUTONOMOUS FLEET ENDURANCE ──
router.post("/agents/fleet/endurance", resolveContext, controller.runFleetEndurance);

// ── CTP-06: COMMERCIAL PILOT ONBOARDING & PROPOSALS ──
router.get("/pilot/packages", resolveContext, controller.getPilotPackages);
router.post("/pilot/enquiry", resolveContext, controller.submitPilotEnquiry);
router.get("/pilot/leads", requireFounder, controller.listPilotLeads);
router.get("/pilot/proposals", requireFounder, controller.listPilotProposals);
router.post("/licensing/issue", requireFounder, controller.issueLicense);
router.post("/licensing/revoke", requireFounder, controller.revokeLicense);

module.exports = router;
