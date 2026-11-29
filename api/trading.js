/**
 * 🦅 GARUDA OS — VERCEL SERVERLESS HANDLER FOR COMMERCIAL TRADING PLATFORM (CTP-01.1)
 */

const { defaultCtpService } = require("../src/trading/ctpService");
const authContextService = require("../src/services/authContextService");
const { defaultBotStudioService } = require("../src/trading/commercial/botStudioService");
const { defaultSignalIntelligenceService } = require("../src/trading/commercial/signalIntelligenceService");
const { defaultAutoExecuteService } = require("../src/trading/commercial/autoExecuteService");
const { defaultAgentOrchestrator } = require("../src/trading/agents/agentOrchestrator");
const { defaultRiskSentinel } = require("../src/trading/agents/riskSentinel");
const { defaultMarketDataHub } = require("../src/trading/connectors/marketDataHub");
const { defaultPortfolioManager } = require("../src/trading/shared/portfolioManager");

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Credentials", "true");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, X-API-Key, X-Founder-Key, X-Tenant-Id"
  );

  if (req.method === "OPTIONS") {
    return res.status(200).end();
  }

  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathParts = url.pathname.replace(/^\/api\/trading\/?/, "").split("/").filter(Boolean);
  const resource = pathParts[0] || (req.query && req.query.resource) || "catalogue";
  const idOrSubAction = pathParts[1];
  const subAction = pathParts[2];

  try {
    const context = await authContextService.resolveRequestContext(req);

    // GET /api/trading/catalogue
    if (req.method === "GET" && resource === "catalogue") {
      return res.status(200).json(defaultCtpService.getCatalogue());
    }

    // POST /api/trading/intake
    if (req.method === "POST" && resource === "intake") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const result = await defaultCtpService.submitIntake(body, context);
      return res.status(201).json(result);
    }

    // GET /api/trading/requests
    if (req.method === "GET" && resource === "requests" && !idOrSubAction) {
      const result = await defaultCtpService.listRequests(req.query || {}, context);
      return res.status(200).json(result);
    }

    // GET /api/trading/requests/:id
    if (req.method === "GET" && resource === "requests" && idOrSubAction && !subAction) {
      const result = await defaultCtpService.getRequest(idOrSubAction, context);
      return res.status(200).json(result);
    }

    // GET /api/trading/requests/:id/export
    if (req.method === "GET" && resource === "requests" && idOrSubAction && subAction === "export") {
      const result = await defaultCtpService.exportStructuredRequirements(idOrSubAction, context);
      return res.status(200).json(result);
    }

    // GET /api/trading/proposals/:id/verify-signature
    if (req.method === "GET" && resource === "proposals" && idOrSubAction && subAction === "verify-signature") {
      const result = await defaultCtpService.verifyProposalSignature(idOrSubAction);
      return res.status(200).json({ success: true, ...result });
    }

    // Founder-gated operations
    const isFounder = context && context.role === "platform_founder" && context.isFounderApproved === true;

    // POST /api/trading/requests/:id/compliance
    if (req.method === "POST" && resource === "requests" && idOrSubAction && subAction === "compliance") {
      if (!isFounder) return res.status(403).json({ success: false, error: "FOUNDER_APPROVAL_REQUIRED" });
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const result = await defaultCtpService.updateComplianceReview(idOrSubAction, body, context);
      return res.status(200).json(result);
    }

    // POST /api/trading/requests/:id/feasibility
    if (req.method === "POST" && resource === "requests" && idOrSubAction && subAction === "feasibility") {
      if (!isFounder) return res.status(403).json({ success: false, error: "FOUNDER_APPROVAL_REQUIRED" });
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const result = await defaultCtpService.markFeasibility(idOrSubAction, body, context);
      return res.status(200).json(result);
    }

    // POST /api/trading/requests/:id/proposal
    if (req.method === "POST" && resource === "requests" && idOrSubAction && subAction === "proposal") {
      if (!isFounder) return res.status(403).json({ success: false, error: "FOUNDER_APPROVAL_REQUIRED" });
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const result = await defaultCtpService.prepareProposalDraft(idOrSubAction, body, context);
      return res.status(200).json(result);
    }

    // POST /api/trading/proposals/:id/approve
    if (req.method === "POST" && resource === "proposals" && idOrSubAction && subAction === "approve") {
      if (!isFounder) return res.status(403).json({ success: false, error: "FOUNDER_APPROVAL_REQUIRED" });
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const result = await defaultCtpService.approveProposal(idOrSubAction, body, context);
      return res.status(200).json(result);
    }

    // GET /api/trading/audit-events
    if (req.method === "GET" && resource === "audit-events") {
      const result = await defaultCtpService.getAuditEvents(req.query || {}, context);
      return res.status(200).json(result);
    }

    // ── TRACK A: CTP-02 COMMERCIAL ENGINES ──
    // POST /api/trading/bot-studio/backtest
    if (req.method === "POST" && resource === "bot-studio" && idOrSubAction === "backtest") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const result = await defaultBotStudioService.backtestStrategy(body);
      return res.status(200).json(result);
    }

    // GET /api/trading/signal-intel/feed
    if (req.method === "GET" && resource === "signal-intel" && idOrSubAction === "feed") {
      const symbol = (req.query && req.query.symbol) || "NSE:NIFTY50";
      const feed = defaultSignalIntelligenceService.generateResearchFeed(symbol);
      return res.status(200).json({ success: true, feed });
    }

    // GET /api/trading/auto-execute/adapters
    if (req.method === "GET" && resource === "auto-execute" && idOrSubAction === "adapters") {
      const adapters = defaultAutoExecuteService.listAdapters();
      return res.status(200).json({ success: true, adapters });
    }

    // POST /api/trading/auto-execute/order
    if (req.method === "POST" && resource === "auto-execute" && idOrSubAction === "order") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const tenantId = context?.tenantId || body.tenantId || "commercial_client";
      const result = await defaultAutoExecuteService.submitOrder({ ...body, tenantId });
      return res.status(200).json(result);
    }

    // ── TRACK B: CTP-02 AUTONOMOUS AGENTS WAR ROOM ──
    // GET /api/trading/agents/radar
    if (req.method === "GET" && resource === "agents" && idOrSubAction === "radar") {
      const tenantId = context?.tenantId || (req.query && req.query.tenantId) || "internal_agents";
      const dashboard = defaultAgentOrchestrator.getDashboardState(tenantId);
      return res.status(200).json({ success: true, data: dashboard });
    }

    // POST /api/trading/agents/run-cycle
    if (req.method === "POST" && resource === "agents" && idOrSubAction === "run-cycle") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const tenantId = context?.tenantId || body.tenantId || "internal_agents";
      const clientJurisdiction = body.clientJurisdiction || "IN";
      const cycleResult = await defaultAgentOrchestrator.runIntelligenceCycle({ tenantId, clientJurisdiction });
      return res.status(200).json({ success: true, ...cycleResult });
    }

    // POST /api/trading/risk-sentinel/kill-switch
    if (req.method === "POST" && resource === "risk-sentinel" && idOrSubAction === "kill-switch") {
      if (!isFounder) return res.status(403).json({ success: false, error: "FOUNDER_APPROVAL_REQUIRED" });
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const result = body.engage !== false
        ? defaultRiskSentinel.engageKillSwitch(body.reason || "Founder Emergency Kill Switch")
        : defaultRiskSentinel.disengageKillSwitch();
      return res.status(200).json({ success: true, ...result });
    }

    // GET /api/trading/risk-sentinel/status
    if (req.method === "GET" && resource === "risk-sentinel" && idOrSubAction === "status") {
      return res.status(200).json({
        success: true,
        killSwitchEngaged: defaultRiskSentinel.killSwitchEngaged,
        killSwitchReason: defaultRiskSentinel.killSwitchReason,
        auditLog: defaultRiskSentinel.getAuditLog(10)
      });
    }

    // GET /api/trading/agents/fleet/status
    if (req.method === "GET" && resource === "agents" && idOrSubAction === "fleet" && subAction === "status") {
      const tenantId = context?.tenantId || (req.query && req.query.tenantId) || "internal_agents";
      const fleetHealth = defaultAgentOrchestrator.getFleetHealth(tenantId);
      const connectorStatuses = defaultMarketDataHub.getAllConnectorStatuses();
      return res.status(200).json({
        success: true,
        fleetHealth,
        connectors: connectorStatuses,
        timestamp: new Date().toISOString()
      });
    }

    // POST /api/trading/agents/fleet/daemon
    if (req.method === "POST" && resource === "agents" && idOrSubAction === "fleet" && subAction === "daemon") {
      const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
      const tenantId = context?.tenantId || body.tenantId || "internal_agents";
      const result = body.start !== false
        ? defaultAgentOrchestrator.startFleetDaemon({ intervalMs: body.intervalMs, enforceSessionHours: body.enforceSessionHours, tenantId })
        : defaultAgentOrchestrator.stopFleetDaemon();
      return res.status(200).json({ success: true, ...result });
    }

    // GET /api/trading/forward-experiment
    if (req.method === "GET" && resource === "forward-experiment") {
      const { defaultForwardExperimentManager } = require("../src/trading/experiments/forwardExperimentManager");
      return res.status(200).json({
        success: true,
        experiment: defaultForwardExperimentManager.getExperimentSummary()
      });
    }

    // GET /api/trading/signals/active or /api/trading/signals/analytics
    if (resource === "signals") {
      const { defaultTradeAssistService } = require("../src/trading/signals/tradeAssistService");
      if (req.method === "GET" && idOrSubAction === "active") {
        const signals = defaultTradeAssistService.getActiveSignals();
        return res.status(200).json({ success: true, count: signals.length, signals });
      }
      if (req.method === "GET" && idOrSubAction === "analytics") {
        return res.status(200).json({ success: true, analytics: defaultTradeAssistService.getSignalAnalytics() });
      }
      if (req.method === "POST" && idOrSubAction && subAction === "manual-confirm") {
        const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
        const updated = defaultTradeAssistService.confirmManualExecution({
          signalId: idOrSubAction,
          filledPrice: body.filledPrice,
          filledQuantity: body.filledQuantity,
          userNotes: body.userNotes
        });
        return res.status(200).json({ success: true, signal: updated });
      }
      if (req.method === "POST" && idOrSubAction && subAction === "cancel") {
        const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
        const cancelled = defaultTradeAssistService.cancelSignal(idOrSubAction, body.reason);
        return res.status(200).json({ success: true, signal: cancelled });
      }
    }

    // GET /api/trading/cloud-desk/status or trigger endpoints
    if (resource === "cloud-desk") {
      const { defaultCloudMarketDesk } = require("../src/trading/cloud/cloudAutonomousMarketDesk");
      if (req.method === "GET" && idOrSubAction === "status") {
        return res.status(200).json({ success: true, status: defaultCloudMarketDesk.getStatus() });
      }
      if (req.method === "POST" && idOrSubAction === "trigger-briefing") {
        const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
        const result = await defaultCloudMarketDesk.generateAndDispatchPreMarketBriefing(body.force === true);
        return res.status(200).json({ success: true, ...result });
      }
      if (req.method === "POST" && idOrSubAction === "trigger-close-report") {
        const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
        const result = await defaultCloudMarketDesk.generateAndDispatchMarketCloseReport(body.force === true);
        return res.status(200).json({ success: true, ...result });
      }
    }

    // GET /api/trading/portfolio
    if (req.method === "GET" && resource === "portfolio") {
      const tenantId = context?.tenantId || (req.query && req.query.tenantId) || "internal_agents";
      const summary = defaultPortfolioManager.getSummary(tenantId);
      const portfolio = defaultPortfolioManager.getOrCreatePortfolio(tenantId);
      const openPositions = Array.from(portfolio.openPositions.values());
      return res.status(200).json({
        success: true,
        summary: {
          ...summary,
          openPositions
        }
      });
    }

    // GET /api/trading/trade-history
    if (req.method === "GET" && resource === "trade-history") {
      const tenantId = context?.tenantId || (req.query && req.query.tenantId) || "internal_agents";
      const portfolio = defaultPortfolioManager.getOrCreatePortfolio(tenantId);
      const trades = portfolio.closedTrades || [];
      return res.status(200).json({
        success: true,
        tradesCount: trades.length,
        trades
      });
    }

    // GET /api/trading/market-data/bars
    if (req.method === "GET" && resource === "market-data" && idOrSubAction === "bars") {
      const symbol = (req.query && req.query.symbol) || "NSE:NIFTY50";
      const timeframe = (req.query && req.query.timeframe) || "15M";
      const count = parseInt(req.query && req.query.count, 10) || 60;
      const result = await defaultMarketDataHub.fetchBars(symbol, timeframe, { count });
      return res.status(200).json({ success: true, ...result });
    }

    return res.status(404).json({ success: false, error: `Trading endpoint '${resource}' not found.` });
  } catch (err) {
    const isValidation = err.message.includes("VALIDATION_ERROR") || err.message.includes("CREDENTIALS_FORBIDDEN");
    const isForbidden = err.message.includes("FORBIDDEN") || err.message.includes("UNAUTHORIZED");
    const isNotFound = err.message.includes("NOT_FOUND");
    const status = isValidation ? 400 : isForbidden ? 403 : isNotFound ? 404 : 500;
    return res.status(status).json({ success: false, error: err.message });
  }
};
