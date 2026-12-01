/**
 * 🦅 GARUDA OS — CORE ORCHESTRATION INDEX
 * Unified Entrypoint for Multi-Agent Inter-Agent Protocol & Consensus
 * Spec: GARUDA Autonomous Intelligence Transformation Section 1
 */

const { AgentOrchestrator, WORKFLOW_STATES } = require("./AgentOrchestrator");
const { AgentMessageBus } = require("./AgentMessageBus");
const { AgentRegistry, AGENT_ROLES, AGENT_STATUSES } = require("./AgentRegistry");
const { TaskScheduler, PRIORITIES } = require("./TaskScheduler");
const { AgentConversationStore } = require("./AgentConversationStore");
const { ConsensusEngine, FOUNDER_PROTECTED_ACTIONS } = require("./ConsensusEngine");
const { WorkflowStateManager, ALLOWED_TRANSITIONS } = require("./WorkflowStateManager");
const { AgentEventLogger } = require("./AgentEventLogger");
const { AgentCapabilityRegistry, CAPABILITIES } = require("./AgentCapabilityRegistry");
const { UniversalCommandGateway } = require("./UniversalCommandGateway");

module.exports = {
  UniversalCommandGateway,
  AgentOrchestrator,
  AgentMessageBus,
  AgentRegistry,
  TaskScheduler,
  AgentConversationStore,
  ConsensusEngine,
  WorkflowStateManager,
  AgentEventLogger,
  AgentCapabilityRegistry,
  WORKFLOW_STATES,
  AGENT_ROLES,
  AGENT_STATUSES,
  PRIORITIES,
  CAPABILITIES,
  FOUNDER_PROTECTED_ACTIONS,
  ALLOWED_TRANSITIONS
};
