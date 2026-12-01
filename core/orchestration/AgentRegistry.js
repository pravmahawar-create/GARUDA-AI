/**
 * 🦅 GARUDA OS — AGENT REGISTRY
 * Lifecycle, Identity and Online Status Tracking for the AI Workforce
 * Spec: GARUDA Autonomous Intelligence Transformation Section 1
 */

const { AgentCapabilityRegistry } = require("./AgentCapabilityRegistry");

const AGENT_STATUSES = {
  ONLINE: "ONLINE",
  BUSY: "BUSY",
  OFFLINE: "OFFLINE",
  SUSPENDED: "SUSPENDED"
};

const AGENT_ROLES = {
  CHIEF_ORCHESTRATOR: "CHIEF_ORCHESTRATOR",
  REASONING_COORDINATOR: "REASONING_COORDINATOR", // PAWAN ASTRA
  WORKSTREAM_LEAD: "WORKSTREAM_LEAD",
  ARCHITECTURE_REVIEWER: "ARCHITECTURE_REVIEWER",
  INDEPENDENT_VERIFIER: "INDEPENDENT_VERIFIER",
  SPECIALIST_WORKER: "SPECIALIST_WORKER"
};

class AgentRegistry {
  constructor(options = {}) {
    this.capabilityRegistry = options.capabilityRegistry || new AgentCapabilityRegistry();
    this.agents = new Map(); // agentId -> agentRecord
  }

  registerAgent({ agentId, name, role, workstream, capabilities = [], model = "default" }) {
    if (!agentId || !name || !role) {
      throw new Error("AGENT_REGISTRATION_ERROR: agentId, name, and role are mandatory");
    }

    if (!AGENT_ROLES[role]) {
      throw new Error(`INVALID_ROLE_ERROR: Role '${role}' is not a recognized agent role`);
    }

    const assignedCaps = this.capabilityRegistry.grant(agentId, capabilities);

    const record = {
      agentId,
      name,
      role,
      workstream: workstream || "GLOBAL",
      capabilities: assignedCaps,
      model,
      status: AGENT_STATUSES.ONLINE,
      registeredAt: new Date().toISOString(),
      lastHeartbeat: new Date().toISOString(),
      currentTaskId: null
    };

    this.agents.set(agentId, record);
    return record;
  }

  getAgent(agentId) {
    return this.agents.get(agentId) || null;
  }

  listAgents(filter = {}) {
    let list = Array.from(this.agents.values());
    if (filter.workstream) {
      list = list.filter(a => a.workstream === filter.workstream || a.workstream === "GLOBAL");
    }
    if (filter.role) {
      list = list.filter(a => a.role === filter.role);
    }
    if (filter.status) {
      list = list.filter(a => a.status === filter.status);
    }
    return list;
  }

  updateStatus(agentId, status, currentTaskId = null) {
    const agent = this.agents.get(agentId);
    if (!agent) throw new Error(`AGENT_NOT_FOUND: '${agentId}'`);
    if (!AGENT_STATUSES[status]) throw new Error(`INVALID_STATUS: '${status}'`);

    agent.status = status;
    agent.lastHeartbeat = new Date().toISOString();
    agent.currentTaskId = currentTaskId;
    return agent;
  }

  heartbeat(agentId) {
    const agent = this.agents.get(agentId);
    if (agent) {
      agent.lastHeartbeat = new Date().toISOString();
    }
  }
}

module.exports = {
  AgentRegistry,
  AGENT_STATUSES,
  AGENT_ROLES
};
