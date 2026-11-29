/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Track A4: Commercial Operations & Tenant Entitlements Engine
 * Multi-tenant customer workspace, entitlements, usage quotas, and license binding
 */

const crypto = require("crypto");
const { defaultLicenseService } = require("../ctpLicenseService");

class CommercialOperationsService {
  constructor(options = {}) {
    this.licenseService = options.licenseService || defaultLicenseService;
    this.workspaces = new Map(); // tenantId -> workspace
  }

  getOrCreateWorkspace(tenantId, customerData = {}) {
    if (!this.workspaces.has(tenantId)) {
      this.workspaces.set(tenantId, {
        tenantId,
        organization: customerData.organization || "Corporate Client",
        entitlements: {
          bot_studio: true,
          signal_intelligence: true,
          auto_execute: false, // auto_execute requires separate commercial empanelment
          maxConcurrentPaperBots: 3,
          maxMonthlyBacktests: 100
        },
        usage: {
          backtestsRun: 0,
          activePaperBots: 0
        },
        deploymentMode: customerData.deploymentMode || "saas",
        activeLicenseId: null,
        createdAt: new Date().toISOString()
      });
    }
    return this.workspaces.get(tenantId);
  }

  recordBacktestUsage(tenantId) {
    const ws = this.getOrCreateWorkspace(tenantId);
    if (ws.usage.backtestsRun >= ws.entitlements.maxMonthlyBacktests) {
      throw new Error(`QUOTA_EXCEEDED: Monthly backtest limit of ${ws.entitlements.maxMonthlyBacktests} reached.`);
    }
    ws.usage.backtestsRun++;
    return ws.usage;
  }

  upgradeEntitlement(tenantId, productType, allowed = true) {
    const ws = this.getOrCreateWorkspace(tenantId);
    ws.entitlements[productType] = allowed;
    return ws;
  }

  issueClientLicense(tenantId) {
    const ws = this.getOrCreateWorkspace(tenantId);
    const activeProducts = Object.keys(ws.entitlements).filter((k) => ws.entitlements[k] === true);

    const lic = this.licenseService.generateLicense({
      tenantId,
      organization: ws.organization,
      allowedProducts: activeProducts,
      maxSeats: 5,
      validityDays: 365
    });

    ws.activeLicenseId = lic.licenseId;
    return lic;
  }
}

const defaultCommercialOperationsService = new CommercialOperationsService();

module.exports = {
  CommercialOperationsService,
  defaultCommercialOperationsService
};
