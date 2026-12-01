/**
 * 🦅 GARUDA OS — AGENT EVENT LOGGER
 * Cryptographic SHA-256 Hash-Chained Audit Trail for Inter-Agent Events
 * Spec: GARUDA Autonomous Intelligence Transformation Section 1
 */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const DEFAULT_LOG_PATH = path.join(__dirname, "../../data/memory/agent_events.jsonl");

class AgentEventLogger {
  constructor(options = {}) {
    this.logPath = options.logPath || DEFAULT_LOG_PATH;
    this.previousHash = "0000000000000000000000000000000000000000000000000000000000000000";
    this.chain = [];
    this.ensureDirectory();
    this.loadChain();
  }

  ensureDirectory() {
    const dir = path.dirname(this.logPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  loadChain() {
    if (!fs.existsSync(this.logPath)) return;
    try {
      const lines = fs.readFileSync(this.logPath, "utf8").split("\n").filter(Boolean);
      for (const line of lines) {
        try {
          const entry = JSON.parse(line);
          this.chain.push(entry);
          this.previousHash = entry.hash;
        } catch (_) {}
      }
    } catch (err) {
      console.error("[AgentEventLogger] Error loading event chain:", err.message);
    }
  }

  computeHash(index, previousHash, timestamp, eventType, agentId, payload) {
    const data = `${index}|${previousHash}|${timestamp}|${eventType}|${agentId}|${JSON.stringify(payload)}`;
    return crypto.createHash("sha256").update(data).digest("hex");
  }

  logEvent(eventType, agentId, payload = {}) {
    const index = this.chain.length;
    const timestamp = new Date().toISOString();
    const hash = this.computeHash(index, this.previousHash, timestamp, eventType, agentId, payload);

    const entry = {
      index,
      previousHash: this.previousHash,
      timestamp,
      eventType,
      agentId,
      payload,
      hash
    };

    this.chain.push(entry);
    this.previousHash = hash;

    fs.appendFileSync(this.logPath, JSON.stringify(entry) + "\n", "utf8");
    return entry;
  }

  verifyChainIntegrity() {
    for (let i = 0; i < this.chain.length; i++) {
      const current = this.chain[i];
      const prevHash = i === 0 ? "0000000000000000000000000000000000000000000000000000000000000000" : this.chain[i - 1].hash;

      if (current.previousHash !== prevHash) {
        return {
          valid: false,
          error: `CHAIN_BROKEN: Block ${i} previousHash mismatch`,
          blockIndex: i
        };
      }

      const recalculated = this.computeHash(
        current.index,
        current.previousHash,
        current.timestamp,
        current.eventType,
        current.agentId,
        current.payload
      );

      if (current.hash !== recalculated) {
        return {
          valid: false,
          error: `HASH_TAMPERED: Block ${i} recalculation mismatch`,
          blockIndex: i
        };
      }
    }

    return { valid: true, totalBlocks: this.chain.length };
  }
}

module.exports = { AgentEventLogger };
