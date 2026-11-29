/**
 * 🦅 GARUDA OS — MISSION CTP-05
 * Multi-Tenant Workspace Manager & Scoped Financial Isolation Engine
 * 
 * Provides:
 * - Tenant workspace provisioning & lifecycle
 * - Role-Based Access Control (RBAC): ADMIN, TRADER, RISK_OFFICER, AUDITOR
 * - Scoped Portfolio & Ledger Isolation (Zero cross-tenant bleed)
 * - Cross-Tenant Boundary Invariants & IDOR Prevention
 */

const crypto = require("crypto");
const { PortfolioManager } = require("../shared/portfolioManager");

class WorkspaceManager {
  constructor(options = {}) {
    this.workspaces = new Map();
    this.tenantPortfolios = new Map();

    // Seed default internal workspace
    this.createWorkspace({
      workspaceId: "internal_agents",
      tenantName: "GARUDA Autonomous Fleet Core",
      tier: "ENTERPRISE_AIRGAP",
      jurisdiction: "IN",
      riskProfile: { maxDailyLossPct: 2.0, maxDrawdownPct: 5.0, maxRiskPerTradePct: 1.5 }
    });
  }

  createWorkspace({
    workspaceId,
    tenantName,
    tier = "PRO_STUDIO",
    jurisdiction = "IN",
    ownerEmail = "tenant@garudaos.in",
    riskProfile = {}
  }) {
    const id = workspaceId || `ws_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    if (this.workspaces.has(id)) {
      throw new Error(`WORKSPACE_EXISTS: Workspace ${id} already exists`);
    }

    const ws = {
      workspaceId: id,
      tenantName: tenantName || `Workspace ${id}`,
      tier,
      jurisdiction,
      ownerEmail,
      createdAt: new Date().toISOString(),
      status: "ACTIVE",
      riskProfile: {
        maxDailyLossPct: riskProfile.maxDailyLossPct || 2.0,
        maxDrawdownPct: riskProfile.maxDrawdownPct || 5.0,
        maxRiskPerTradePct: riskProfile.maxRiskPerTradePct || 1.5
      },
      members: [
        {
          userId: `usr_owner_${id}`,
          email: ownerEmail,
          role: "TENANT_ADMIN"
        }
      ]
    };

    this.workspaces.set(id, ws);

    // Provision an isolated PortfolioManager instance for this tenant
    const portfolio = new PortfolioManager();
    this.tenantPortfolios.set(id, portfolio);

    return ws;
  }

  getWorkspace(workspaceId) {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) {
      throw new Error(`WORKSPACE_NOT_FOUND: Workspace ${workspaceId} does not exist`);
    }
    return ws;
  }

  listWorkspaces() {
    return Array.from(this.workspaces.values()).map((w) => ({
      workspaceId: w.workspaceId,
      tenantName: w.tenantName,
      tier: w.tier,
      jurisdiction: w.jurisdiction,
      status: w.status,
      memberCount: w.members.length,
      createdAt: w.createdAt
    }));
  }

  getTenantPortfolio(workspaceId) {
    if (!this.tenantPortfolios.has(workspaceId)) {
      this.tenantPortfolios.set(workspaceId, new PortfolioManager());
    }
    return this.tenantPortfolios.get(workspaceId);
  }

  /**
   * Enforces strict RBAC and tenant authorization.
   * Throws 403 on IDOR or unpermitted action.
   */
  authorizeAction({ workspaceId, callerWorkspaceId, callerRole, requiredRole = "TRADER" }) {
    if (!workspaceId) {
      throw new Error("AUTHORIZATION_FAILED: Missing target workspaceId");
    }

    // Cross-tenant IDOR check: caller can only touch their own workspace (unless platform root)
    if (callerWorkspaceId && callerWorkspaceId !== "platform_root" && callerWorkspaceId !== workspaceId) {
      throw new Error(`IDOR_VIOLATION_BLOCKED: Caller from ${callerWorkspaceId} cannot access tenant ${workspaceId}`);
    }

    const roleHierarchy = {
      READ_ONLY: 1,
      AUDITOR: 2,
      TRADER: 3,
      PORTFOLIO_MANAGER: 4,
      TENANT_ADMIN: 5
    };

    const callerLevel = roleHierarchy[callerRole] || 1;
    const requiredLevel = roleHierarchy[requiredRole] || 3;

    if (callerLevel < requiredLevel) {
      throw new Error(`INSUFFICIENT_PERMISSIONS: Action requires role ${requiredRole}, caller has ${callerRole}`);
    }

    return true;
  }
}

const defaultWorkspaceManager = new WorkspaceManager();

module.exports = {
  WorkspaceManager,
  defaultWorkspaceManager
};
