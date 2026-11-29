/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Express HTTP Controller — Dual-Track Commercial Studio & Autonomous Agents
 */

const { defaultCtpService } = require("../trading/ctpService");
const { defaultBotStudioService } = require("../trading/commercial/botStudioService");
const { defaultSignalIntelligenceService } = require("../trading/commercial/signalIntelligenceService");
const { defaultAutoExecuteService } = require("../trading/commercial/autoExecuteService");
const { defaultAgentOrchestrator } = require("../trading/agents/agentOrchestrator");
const { defaultRiskSentinel } = require("../trading/agents/riskSentinel");
const { defaultMarketDataHub } = require("../trading/connectors/marketDataHub");
const { defaultExternalMarketDataHub } = require("../trading/connectors/externalMarketDataHub");
const { defaultWorkspaceManager } = require("../trading/workspaces/workspaceManager");
const { defaultSaasLicenseManager } = require("../trading/licensing/saasLicenseManager");
const { defaultPilotService } = require("../trading/commercial/pilotService");
const { defaultPortfolioManager } = require("../trading/shared/portfolioManager");
const { defaultForwardExperimentManager } = require("../trading/experiments/forwardExperimentManager");
const { defaultTradeAssistService } = require("../trading/signals/tradeAssistService");
const authContextService = require("../services/authContextService");

class CommercialTradingController {
  // ── TRACK A: DISCOVERY & INTAKE ──

  async getCatalogue(req, res) {
    try {
      const data = defaultCtpService.getCatalogue();
      return res.status(200).json(data);
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async submitIntake(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const result = await defaultCtpService.submitIntake(req.body, context);
      return res.status(201).json(result);
    } catch (err) {
      const isValidation = err.message.includes("VALIDATION_ERROR") || err.message.includes("CREDENTIALS_FORBIDDEN");
      return res.status(isValidation ? 400 : 500).json({ success: false, error: err.message });
    }
  }

  async getRequest(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const result = await defaultCtpService.getRequest(req.params.id, context);
      return res.status(200).json(result);
    } catch (err) {
      const status = err.message.includes("NOT_FOUND") ? 404 : err.message.includes("FORBIDDEN") ? 403 : 500;
      return res.status(status).json({ success: false, error: err.message });
    }
  }

  async listRequests(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const result = await defaultCtpService.listRequests(req.query, context);
      return res.status(200).json(result);
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async updateCompliance(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const result = await defaultCtpService.updateComplianceReview(req.params.id, req.body, context);
      return res.status(200).json(result);
    } catch (err) {
      const status = err.message.includes("UNAUTHORIZED") ? 403 : err.message.includes("REGULATORY_INVARIANT_VIOLATION") ? 400 : 500;
      return res.status(status).json({ success: false, error: err.message });
    }
  }

  async markFeasibility(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const result = await defaultCtpService.markFeasibility(req.params.id, req.body, context);
      return res.status(200).json(result);
    } catch (err) {
      return res.status(err.message.includes("UNAUTHORIZED") ? 403 : 500).json({ success: false, error: err.message });
    }
  }

  async prepareProposal(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const result = await defaultCtpService.prepareProposalDraft(req.params.id, req.body, context);
      return res.status(200).json(result);
    } catch (err) {
      return res.status(err.message.includes("UNAUTHORIZED") ? 403 : 500).json({ success: false, error: err.message });
    }
  }

  async approveProposal(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const result = await defaultCtpService.approveProposal(req.params.id, req.body, context);
      return res.status(200).json(result);
    } catch (err) {
      return res.status(err.message.includes("UNAUTHORIZED") ? 403 : 500).json({ success: false, error: err.message });
    }
  }

  async verifyProposalSignature(req, res) {
    try {
      const result = await defaultCtpService.verifyProposalSignature(req.params.id);
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return res.status(err.message.includes("NOT_FOUND") ? 404 : 500).json({ success: false, error: err.message });
    }
  }

  async exportRequirements(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const result = await defaultCtpService.exportStructuredRequirements(req.params.id, context);
      return res.status(200).json(result);
    } catch (err) {
      return res.status(err.message.includes("FORBIDDEN") ? 403 : 500).json({ success: false, error: err.message });
    }
  }

  async getAuditEvents(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const result = await defaultCtpService.getAuditEvents(req.query, context);
      return res.status(200).json(result);
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // ── TRACK A: BOT STUDIO, SIGNAL INTEL, AUTO EXECUTE ENGINES ──

  async runBotStudioBacktest(req, res) {
    try {
      const result = await defaultBotStudioService.backtestStrategy(req.body || {});
      return res.status(200).json(result);
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async getSignalIntelligenceFeed(req, res) {
    try {
      const symbol = req.query.symbol || "NSE:NIFTY50";
      const feed = defaultSignalIntelligenceService.generateResearchFeed(symbol);
      return res.status(200).json({ success: true, feed });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async listAutoExecuteAdapters(req, res) {
    try {
      const adapters = defaultAutoExecuteService.listAdapters();
      return res.status(200).json({ success: true, adapters });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async submitAutoExecuteOrder(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const tenantId = context?.tenantId || req.body.tenantId || "commercial_client";
      const result = await defaultAutoExecuteService.submitOrder({ ...req.body, tenantId });
      return res.status(200).json(result);
    } catch (err) {
      const isLock = err.message.includes("LIVE_EXECUTION_BLOCKED");
      return res.status(isLock ? 403 : 400).json({ success: false, error: err.message });
    }
  }

  // ── TRACK B: AUTONOMOUS AGENTS WAR ROOM & RISKSENTINEL ──

  async getAgentRadar(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const tenantId = context?.tenantId || req.query.tenantId || "internal_agents";
      const dashboard = defaultAgentOrchestrator.getDashboardState(tenantId);
      return res.status(200).json({ success: true, data: dashboard });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async runAgentCycle(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const tenantId = context?.tenantId || req.body.tenantId || "internal_agents";
      const clientJurisdiction = req.body.clientJurisdiction || "IN";
      const cycleResult = await defaultAgentOrchestrator.runIntelligenceCycle({ tenantId, clientJurisdiction });
      return res.status(200).json({ success: true, ...cycleResult });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async toggleKillSwitch(req, res) {
    try {
      const { engage, reason } = req.body || {};
      const result = engage !== false
        ? defaultRiskSentinel.engageKillSwitch(reason || "Founder Emergency Kill Switch")
        : defaultRiskSentinel.disengageKillSwitch();
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // ── CTP-03: FIVE-AGENT FLEET & COMMERCIAL TRADING STUDIO ENDPOINTS ──

  async getFleetStatus(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const tenantId = context?.tenantId || req.query.tenantId || "internal_agents";
      const fleetHealth = defaultAgentOrchestrator.getFleetHealth(tenantId);
      const connectorStatuses = defaultMarketDataHub.getAllConnectorStatuses();
      return res.status(200).json({
        success: true,
        fleetHealth,
        connectors: connectorStatuses,
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async controlAgent(req, res) {
    try {
      const agentId = req.params.agentId || req.body.agentId;
      const action = (req.body.action || "pause").toLowerCase();
      const reason = req.body.reason || "Operator Command";

      let agent;
      if (action === "pause") {
        agent = defaultAgentOrchestrator.pauseAgent(agentId, reason);
      } else if (action === "resume") {
        agent = defaultAgentOrchestrator.resumeAgent(agentId);
      } else if (action === "stop") {
        agent = defaultAgentOrchestrator.stopAgent(agentId, reason);
      } else if (action === "restart") {
        agent = defaultAgentOrchestrator.restartAgent(agentId);
      } else {
        return res.status(400).json({ success: false, error: `UNKNOWN_ACTION: ${action}. Allowed: pause, resume, stop, restart` });
      }

      return res.status(200).json({ success: true, action, agent });
    } catch (err) {
      const status = err.message.includes("AGENT_NOT_FOUND") ? 404 : 500;
      return res.status(status).json({ success: false, error: err.message });
    }
  }

  async toggleFleetDaemon(req, res) {
    try {
      const { start, intervalMs, enforceSessionHours } = req.body || {};
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const tenantId = context?.tenantId || "internal_agents";

      const result = start !== false
        ? defaultAgentOrchestrator.startFleetDaemon({ intervalMs, enforceSessionHours, tenantId })
        : defaultAgentOrchestrator.stopFleetDaemon();

      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async getMarketDataStatus(req, res) {
    try {
      const connectors = defaultMarketDataHub.getAllConnectorStatuses();
      return res.status(200).json({ success: true, connectors });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async getMarketDataBars(req, res) {
    try {
      const symbol = req.query.symbol || "NSE:NIFTY50";
      const timeframe = req.query.timeframe || "15M";
      const count = parseInt(req.query.count, 10) || 60;
      const result = await defaultMarketDataHub.fetchBars(symbol, timeframe, { count });
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      const status = err.message.includes("INSTRUMENT_NOT_PERMITTED") || err.message.includes("FEMA") ? 400 : 500;
      return res.status(status).json({ success: false, error: err.message });
    }
  }

  async getPortfolio(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const tenantId = context?.tenantId || req.query.tenantId || "internal_agents";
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
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async getForwardExperiment(req, res) {
    try {
      const summary = defaultForwardExperimentManager.getExperimentSummary();
      return res.status(200).json({
        success: true,
        experiment: summary
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // ── TRACK Q: UNIVERSAL TRADE INTELLIGENCE & ASSIST ──

  async getActiveSignals(req, res) {
    try {
      const signals = defaultTradeAssistService.getActiveSignals();
      return res.status(200).json({
        success: true,
        count: signals.length,
        signals
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async getSignalAnalytics(req, res) {
    try {
      const analytics = defaultTradeAssistService.getSignalAnalytics();
      return res.status(200).json({
        success: true,
        analytics
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async confirmManualExecution(req, res) {
    try {
      const { signalId } = req.params;
      const { filledPrice, filledQuantity, userNotes } = req.body || {};
      const updated = defaultTradeAssistService.confirmManualExecution({
        signalId,
        filledPrice,
        filledQuantity,
        userNotes
      });
      return res.status(200).json({
        success: true,
        message: "Manual execution confirmed by user",
        signal: updated
      });
    } catch (err) {
      return res.status(400).json({ success: false, error: err.message });
    }
  }

  async cancelTradeSignal(req, res) {
    try {
      const { signalId } = req.params;
      const { reason } = req.body || {};
      const cancelled = defaultTradeAssistService.cancelSignal(signalId, reason);
      return res.status(200).json({
        success: true,
        message: "Signal cancelled",
        signal: cancelled
      });
    } catch (err) {
      return res.status(400).json({ success: false, error: err.message });
    }
  }

  async getTradeHistory(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const tenantId = context?.tenantId || req.query.tenantId || "internal_agents";
      const portfolio = defaultPortfolioManager.getOrCreatePortfolio(tenantId);
      const trades = portfolio.closedTrades || [];

      // Filter by agent or symbol if requested
      let filtered = [...trades];
      if (req.query.agent) {
        filtered = filtered.filter((t) => t.agentId === req.query.agent);
      }
      if (req.query.symbol) {
        filtered = filtered.filter((t) => t.symbol === req.query.symbol);
      }

      if (req.query.format === "csv") {
        const header = "tradeId,timestamp,agentId,symbol,side,quantity,entryPrice,exitPrice,realizedPnl,transactionCosts,reason\n";
        const rows = filtered
          .map((t) => `${t.positionId || ""},${t.closedAt || ""},${t.agentId || ""},${t.symbol || ""},${t.side || ""},${t.quantity || ""},${t.entryPrice || ""},${t.exitPrice || ""},${t.realizedPnl || ""},${t.transactionCosts || ""},"${t.reason || ""}"`)
          .join("\n");
        res.setHeader("Content-Type", "text/csv");
        res.setHeader("Content-Disposition", 'attachment; filename="trade-history.csv"');
        return res.status(200).send(header + rows);
      }

      return res.status(200).json({
        success: true,
        tradesCount: filtered.length,
        trades: filtered
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async getRiskSentinelStatus(req, res) {
    try {
      const policy = defaultRiskSentinel.getPolicy();
      const auditLog = defaultRiskSentinel.getAuditLog(50);
      return res.status(200).json({
        success: true,
        policy,
        auditLog,
        killSwitchEngaged: policy.dailyLossLocked === true
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async configureRiskPolicy(req, res) {
    try {
      const context = req.garudaContext || (await authContextService.resolveRequestContext(req));
      const founderKey = req.headers["x-founder-key"] || req.body.founderKey;
      const updates = req.body.policy || req.body;
      const auth = {
        founderKey,
        actorId: context?.userId || "Platform Founder Praveen Mahawar"
      };
      const result = defaultRiskSentinel.configurePolicy(updates, auth);
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      const isForbidden = err.message.includes("FOUNDER_APPROVAL_REQUIRED");
      return res.status(isForbidden ? 403 : 500).json({ success: false, error: err.message });
    }
  }

  // ── CTP-05: EXTERNAL MARKET DATA & PROVIDERS ──

  async getMarketDataProviders(req, res) {
    try {
      const providers = defaultExternalMarketDataHub.getAllProviders();
      return res.status(200).json({ success: true, count: providers.length, providers });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async getMarketDataDiagnostics(req, res) {
    try {
      const diag = await defaultExternalMarketDataHub.runFullDiagnostics();
      return res.status(200).json({ success: true, ...diag });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async testMarketDataProvider(req, res) {
    try {
      const provider = defaultExternalMarketDataHub.getProvider(req.params.id);
      if (!provider) {
        return res.status(404).json({ success: false, error: `PROVIDER_NOT_FOUND: ${req.params.id}` });
      }
      const testResult = await provider.testConnection();
      return res.status(200).json({ success: true, testResult });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // ── CTP-05: MULTI-TENANT WORKSPACES ──

  async listWorkspaces(req, res) {
    try {
      const workspaces = defaultWorkspaceManager.listWorkspaces();
      return res.status(200).json({ success: true, count: workspaces.length, workspaces });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async createWorkspace(req, res) {
    try {
      const ws = defaultWorkspaceManager.createWorkspace(req.body);
      return res.status(201).json({ success: true, workspace: ws });
    } catch (err) {
      const isExist = err.message.includes("WORKSPACE_EXISTS");
      return res.status(isExist ? 400 : 500).json({ success: false, error: err.message });
    }
  }

  // ── CTP-05: SAAS & AIR-GAPPED LICENSING ──

  async getLicensingStatus(req, res) {
    try {
      const activeFp = defaultSaasLicenseManager.generateHardwareFingerprint();
      return res.status(200).json({
        success: true,
        currentHardwareFingerprint: activeFp,
        activeTier: "PRO_STUDIO",
        mode: "PAPER_GATED_COMMERCIAL",
        publicKeyPem: defaultSaasLicenseManager.getPublicKeyPem()
      });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async verifyLicense(req, res) {
    try {
      const { token, verifyHardware } = req.body;
      const result = defaultSaasLicenseManager.verifyLicenseToken(token, { verifyHardware });
      const status = result.isValid ? 200 : 400;
      return res.status(status).json({ success: result.isValid, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // ── CTP-05: LONG-RUNNING AUTONOMOUS ENDURANCE ──

  async runFleetEndurance(req, res) {
    try {
      const cycles = Math.min(500, Math.max(5, Number(req.body.cycles || 100)));
      const tenantId = req.body.tenantId || "internal_agents";
      const result = await defaultAgentOrchestrator.runEnduranceTest({ cycles, tenantId });
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // ── CTP-06: COMMERCIAL PILOT ONBOARDING & PROPOSALS ──

  async getPilotPackages(req, res) {
    try {
      const pkgs = defaultPilotService.getPackages();
      return res.status(200).json({ success: true, packages: pkgs });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async submitPilotEnquiry(req, res) {
    try {
      const result = defaultPilotService.createPilotEnquiry(req.body);
      return res.status(201).json({ success: true, ...result });
    } catch (err) {
      const isVal = err.message.includes("VALIDATION_ERROR");
      return res.status(isVal ? 400 : 500).json({ success: false, error: err.message });
    }
  }

  async listPilotLeads(req, res) {
    try {
      const leads = defaultPilotService.listLeads();
      return res.status(200).json({ success: true, count: leads.length, leads });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async listPilotProposals(req, res) {
    try {
      const proposals = defaultPilotService.listProposals();
      return res.status(200).json({ success: true, count: proposals.length, proposals });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async issueLicense(req, res) {
    try {
      const license = defaultSaasLicenseManager.issueLicense(req.body);
      return res.status(201).json({ success: true, license });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async revokeLicense(req, res) {
    try {
      const { licenseId } = req.body;
      if (!licenseId) return res.status(400).json({ success: false, error: "licenseId required" });
      const result = defaultSaasLicenseManager.revokeLicense(licenseId);
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  // ── CTP-02.3: CLOUD AUTONOMOUS MARKET DESK & TELEGRAM DISPATCH ──

  async getCloudDeskStatus(req, res) {
    try {
      const { defaultCloudMarketDesk } = require("../trading/cloud/cloudAutonomousMarketDesk");
      const status = defaultCloudMarketDesk.getStatus();
      return res.status(200).json({ success: true, status });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async triggerPreMarketBriefing(req, res) {
    try {
      const { defaultCloudMarketDesk } = require("../trading/cloud/cloudAutonomousMarketDesk");
      const force = req.body?.force === true;
      const result = await defaultCloudMarketDesk.generateAndDispatchPreMarketBriefing(force);
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async triggerMarketCloseReport(req, res) {
    try {
      const { defaultCloudMarketDesk } = require("../trading/cloud/cloudAutonomousMarketDesk");
      const force = req.body?.force === true;
      const result = await defaultCloudMarketDesk.generateAndDispatchMarketCloseReport(force);
      return res.status(200).json({ success: true, ...result });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }

  async getCloudDeskAlerts(req, res) {
    try {
      const fs = require("fs");
      const path = require("path");
      const alertLogPath = path.join(__dirname, "../../data/trading/cloud_alert_log.json");
      let logs = [];
      if (fs.existsSync(alertLogPath)) {
        logs = JSON.parse(fs.readFileSync(alertLogPath, "utf8"));
      }
      return res.status(200).json({ success: true, count: logs.length, alerts: logs });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  }
}

module.exports = new CommercialTradingController();
