/**
 * 🦅 GARUDA OS — WORKFLOW ENGINE & AUTOMATION SUITE
 * Unified Skills, Tool Gateways, Schedulers & Autonomous Recovery
 * Spec: GARUDA Autonomous Intelligence Transformation Section 6
 */

const { SkillRegistry, SkillValidator } = require("./SkillRegistry");
const { MCPClientManager, PersistentScheduler } = require("./MCPClientManager");

class WorkflowEngine {
  constructor(options = {}) {
    this.skillRegistry = new SkillRegistry(options.skillOptions || {});
    this.mcpManager = new MCPClientManager();
    this.scheduler = new PersistentScheduler(options.schedulerOptions || {});
    this.activeWorkflows = new Map();
  }

  async runSkillPipeline({ pipelineId, steps = [], agentContext = {} }) {
    const results = [];
    for (const step of steps) {
      const stepResult = await this.skillRegistry.executeSkill(step.skillName, step.inputs, agentContext);
      results.push(stepResult);
    }

    return {
      pipelineId,
      status: "COMPLETED",
      stepsExecuted: results.length,
      results
    };
  }
}

module.exports = {
  WorkflowEngine,
  SkillRegistry,
  SkillValidator,
  MCPClientManager,
  PersistentScheduler
};
