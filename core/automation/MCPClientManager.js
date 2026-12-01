/**
 * 🦅 GARUDA OS — MCP CLIENT MANAGER & PERSISTENT SCHEDULER
 * Scoped Model Context Protocol Gateways & Cross-Restart Cron Triggers
 * Spec: GARUDA Autonomous Intelligence Transformation Section 6
 */

const fs = require("fs");
const path = require("path");

class MCPClientManager {
  constructor() {
    this.connectedServers = new Map(); // serverName -> { tools: Map, status: 'CONNECTED' }
  }

  registerMCPServer(serverName, serverConfig = {}) {
    const record = {
      serverName,
      status: "CONNECTED",
      tools: new Map(Object.entries(serverConfig.tools || {})),
      connectedAt: new Date().toISOString()
    };
    this.connectedServers.set(serverName, record);
    return record;
  }

  async invokeMCPTool(serverName, toolName, args = {}, permissions = ["*"]) {
    const server = this.connectedServers.get(serverName);
    if (!server) throw new Error(`MCP_SERVER_NOT_FOUND: '${serverName}'`);

    const tool = server.tools.get(toolName);
    if (!tool) throw new Error(`MCP_TOOL_NOT_FOUND: Tool '${toolName}' not registered on server '${serverName}'`);

    // Scoped Permission Enforcement
    if (!permissions.includes(toolName) && !permissions.includes("*")) {
      throw new Error(`MCP_PERMISSION_DENIED: Agent lacks permission to invoke '${toolName}'`);
    }

    return await tool(args);
  }

  listConnectedServers() {
    const list = [];
    for (const [name, s] of this.connectedServers.entries()) {
      list.push({
        serverName: name,
        status: s.status,
        toolCount: s.tools.size
      });
    }
    return list;
  }
}

class PersistentScheduler {
  constructor(options = {}) {
    this.statePath = options.statePath || path.resolve(__dirname, "../../data/memory/scheduler_jobs.json");
    this.jobs = new Map(); // jobId -> jobRecord
    this.loadJobs();
  }

  loadJobs() {
    if (!fs.existsSync(this.statePath)) return;
    try {
      const data = JSON.parse(fs.readFileSync(this.statePath, "utf8"));
      for (const [id, j] of Object.entries(data)) {
        this.jobs.set(id, j);
      }
    } catch (_) {}
  }

  saveJobs() {
    const dir = path.dirname(this.statePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const obj = {};
    for (const [id, j] of this.jobs.entries()) {
      obj[id] = j;
    }
    fs.writeFileSync(this.statePath, JSON.stringify(obj, null, 2), "utf8");
  }

  scheduleJob({ jobId, cronSchedule, taskType, payload = {}, maxRetries = 3 }) {
    const job = {
      jobId,
      cronSchedule,
      taskType,
      payload,
      maxRetries,
      retryCount: 0,
      status: "SCHEDULED",
      createdAt: new Date().toISOString(),
      lastRunAt: null
    };

    this.jobs.set(jobId, job);
    this.saveJobs();
    return job;
  }

  triggerJob(jobId, executorFn) {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error(`JOB_NOT_FOUND: '${jobId}'`);

    job.lastRunAt = new Date().toISOString();
    job.status = "RUNNING";

    try {
      const result = executorFn(job.payload);
      job.status = "COMPLETED";
      job.lastResult = result;
      this.saveJobs();
      return { success: true, result };
    } catch (err) {
      job.retryCount++;
      if (job.retryCount >= job.maxRetries) {
        job.status = "DEAD_LETTER_MAX_RETRIES";
      } else {
        job.status = "RETRY_PENDING";
      }
      job.lastError = err.message;
      this.saveJobs();
      return { success: false, error: err.message, retryCount: job.retryCount };
    }
  }
}

module.exports = {
  MCPClientManager,
  PersistentScheduler
};
