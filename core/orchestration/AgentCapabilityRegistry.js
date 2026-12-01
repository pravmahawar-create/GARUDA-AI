/**
 * 🦅 GARUDA OS — AGENT CAPABILITY REGISTRY
 * Strict Fine-Grained Capability Matrix for Autonomous Agents
 * Spec: GARUDA Autonomous Intelligence Transformation Section 1
 */

const CAPABILITIES = {
  // Global & Reasoning
  GLOBAL_COORDINATION: "GLOBAL_COORDINATION",
  MULTI_MODEL_REASONING: "MULTI_MODEL_REASONING",
  TASK_DECOMPOSITION: "TASK_DECOMPOSITION",
  CONSENSUS_TIE_BREAKING: "CONSENSUS_TIE_BREAKING",

  // Engineering
  REPOSITORY_ANALYSIS: "REPOSITORY_ANALYSIS",
  ARCHITECTURE_REVIEW: "ARCHITECTURE_REVIEW",
  CODE_GENERATION: "CODE_GENERATION",
  TEST_EXECUTION: "TEST_EXECUTION",
  PATCH_MANAGEMENT: "PATCH_MANAGEMENT",
  DEBUGGING_DIAGNOSIS: "DEBUGGING_DIAGNOSIS",

  // Product & Integrations
  AGENTPLACE_INTEGRATION: "AGENTPLACE_INTEGRATION",
  TENANT_DATA_ISOLATION: "TENANT_DATA_ISOLATION",
  WEBHOOK_HANDLING: "WEBHOOK_HANDLING",

  // Revenue Operations
  OPPORTUNITY_DISCOVERY: "OPPORTUNITY_DISCOVERY",
  MARKET_RESEARCH: "MARKET_RESEARCH",
  BUYER_QUALIFICATION: "BUYER_QUALIFICATION",
  PROPOSAL_GENERATION: "PROPOSAL_GENERATION",
  REVENUE_VERIFICATION: "REVENUE_VERIFICATION",

  // Skills & Automation
  SKILL_EXECUTION: "SKILL_EXECUTION",
  MCP_CLIENT_MANAGEMENT: "MCP_CLIENT_MANAGEMENT",
  BROWSER_AUTOMATION: "BROWSER_AUTOMATION",
  SCHEDULER_MANAGEMENT: "SCHEDULER_MANAGEMENT",

  // Governance & Security
  INDEPENDENT_VERIFICATION: "INDEPENDENT_VERIFICATION",
  PERMISSION_ENFORCEMENT: "PERMISSION_ENFORCEMENT",
  AUDIT_LOG_INSPECTION: "AUDIT_LOG_INSPECTION",
  FOUNDER_GATE_ESCALATION: "FOUNDER_GATE_ESCALATION"
};

class AgentCapabilityRegistry {
  constructor() {
    this.matrix = new Map(); // agentId -> Set of capabilities
  }

  grant(agentId, capabilities = []) {
    const current = this.matrix.get(agentId) || new Set();
    for (const cap of capabilities) {
      if (CAPABILITIES[cap]) {
        current.add(cap);
      } else {
        throw new Error(`UNKNOWN_CAPABILITY_ERROR: '${cap}' is not a recognized capability`);
      }
    }
    this.matrix.set(agentId, current);
    return Array.from(current);
  }

  hasCapability(agentId, capability) {
    const caps = this.matrix.get(agentId);
    return caps ? caps.has(capability) : false;
  }

  assertCapability(agentId, capability) {
    if (!this.hasCapability(agentId, capability)) {
      throw new Error(`PERMISSION_DENIED: Agent '${agentId}' lacks required capability '${capability}'`);
    }
  }

  getCapabilities(agentId) {
    return Array.from(this.matrix.get(agentId) || []);
  }
}

module.exports = {
  AgentCapabilityRegistry,
  CAPABILITIES
};
