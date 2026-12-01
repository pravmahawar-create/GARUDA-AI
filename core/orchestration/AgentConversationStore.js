/**
 * 🦅 GARUDA OS — AGENT CONVERSATION STORE
 * Persistent Store for Inter-Agent Structured Dialogue and Evidence Chains
 * Spec: GARUDA Autonomous Intelligence Transformation Section 1
 */

const fs = require("fs");
const path = require("path");

const DEFAULT_STORE_PATH = path.join(__dirname, "../../data/memory/agent_conversations.jsonl");

class AgentConversationStore {
  constructor(options = {}) {
    this.storePath = options.storePath || DEFAULT_STORE_PATH;
    this.memoryCache = new Map();
    this.ensureDirectory();
    this.loadInitialCache();
  }

  ensureDirectory() {
    const dir = path.dirname(this.storePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  loadInitialCache() {
    if (!fs.existsSync(this.storePath)) return;
    try {
      const lines = fs.readFileSync(this.storePath, "utf8").split("\n").filter(Boolean);
      for (const line of lines) {
        try {
          const msg = JSON.parse(line);
          const list = this.memoryCache.get(msg.conversation_id) || [];
          list.push(msg);
          this.memoryCache.set(msg.conversation_id, list);
        } catch (_) {}
      }
    } catch (err) {
      console.error("[AgentConversationStore] Error loading cache:", err.message);
    }
  }

  validateMessageSchema(message) {
    const required = [
      "conversation_id",
      "task_id",
      "sender_agent_id",
      "recipient_agent_id",
      "workstream_id",
      "message_type",
      "claims",
      "proposed_action",
      "confidence"
    ];

    for (const field of required) {
      if (message[field] === undefined || message[field] === null) {
        throw new Error(`SCHEMA_VALIDATION_ERROR: Missing required field '${field}'`);
      }
    }

    if (typeof message.confidence !== "number" || message.confidence < 0 || message.confidence > 1) {
      throw new Error("SCHEMA_VALIDATION_ERROR: 'confidence' must be a float between 0.0 and 1.0");
    }
  }

  saveMessage(message) {
    this.validateMessageSchema(message);

    const record = {
      ...message,
      timestamp: message.timestamp || new Date().toISOString(),
      evidence_references: message.evidence_references || [],
      context_reference: message.context_reference || {},
      required_permissions: message.required_permissions || [],
      response_deadline: message.response_deadline || null
    };

    // Cache update
    const list = this.memoryCache.get(record.conversation_id) || [];
    list.push(record);
    this.memoryCache.set(record.conversation_id, list);

    // Append to file
    fs.appendFileSync(this.storePath, JSON.stringify(record) + "\n", "utf8");
    return record;
  }

  getConversation(conversation_id) {
    return this.memoryCache.get(conversation_id) || [];
  }

  getMessagesByTask(task_id) {
    const results = [];
    for (const list of this.memoryCache.values()) {
      for (const msg of list) {
        if (msg.task_id === task_id) {
          results.push(msg);
        }
      }
    }
    return results.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  }

  getMessagesByWorkstream(workstream_id) {
    const results = [];
    for (const list of this.memoryCache.values()) {
      for (const msg of list) {
        if (msg.workstream_id === workstream_id) {
          results.push(msg);
        }
      }
    }
    return results.sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));
  }
}

module.exports = { AgentConversationStore };
