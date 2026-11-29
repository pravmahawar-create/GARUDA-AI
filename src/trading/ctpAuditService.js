/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-01.1)
 * Tamper-Evident Audit Event Logger & Forensic Chain Verifier
 * Cryptographic SHA-256 Audit Trail
 */

const crypto = require("crypto");

class CtpAuditService {
  constructor(options = {}) {
    this.repository = options.repository || null;
    this.GENESIS_HASH = "0000000000000000000000000000000000000000000000000000000000000000";
    this.lastEventHash = this.GENESIS_HASH;
  }

  setRepository(repo) {
    this.repository = repo;
  }

  /**
   * Deterministic JSON stringifier to guarantee identical hash calculation.
   */
  canonicalJson(obj) {
    if (obj === null || typeof obj !== "object") {
      return JSON.stringify(obj);
    }
    if (Array.isArray(obj)) {
      return "[" + obj.map((i) => this.canonicalJson(i)).join(",") + "]";
    }
    const keys = Object.keys(obj).sort();
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + this.canonicalJson(obj[k])).join(",") + "}";
  }

  /**
   * Sanitizes metadata to ensure zero credentials, API keys, or tokens are logged.
   */
  sanitizeMetadata(metadata = {}) {
    if (!metadata || typeof metadata !== "object") return {};
    const sanitized = {};
    const FORBIDDEN_KEYS = [
      "password", "secret", "token", "apiKey", "apikey", "api_key",
      "secretKey", "secret_key", "pin", "auth", "credential", "privateKey", "private_key"
    ];

    for (const [key, value] of Object.entries(metadata)) {
      const lower = key.toLowerCase();
      if (FORBIDDEN_KEYS.some((f) => lower.includes(f))) {
        sanitized[key] = "[REDACTED_BY_CTP_AUDIT_POLICY]";
      } else if (typeof value === "object" && value !== null) {
        sanitized[key] = this.sanitizeMetadata(value);
      } else {
        sanitized[key] = value;
      }
    }
    return sanitized;
  }

  computeEventHash({ eventId, previousHash, actor, actorType, tenantId, entityType, entityId, action, timestamp, metadata }) {
    const canonical = this.canonicalJson({
      eventId,
      previousHash: previousHash || this.GENESIS_HASH,
      actor,
      actorType,
      tenantId,
      entityType,
      entityId,
      action,
      timestamp: new Date(timestamp).toISOString(),
      metadata: metadata || {}
    });
    return crypto.createHash("sha256").update(canonical).digest("hex");
  }

  /**
   * Creates an auditable event with cryptographic hash chaining.
   */
  async logEvent({ actor, actorType = "customer", tenantId, entityType, entityId, action, metadata = {} }) {
    const timestamp = new Date();
    const eventId = `audit_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const cleanMeta = this.sanitizeMetadata(metadata);
    const previousHash = this.lastEventHash;

    const eventHash = this.computeEventHash({
      eventId,
      previousHash,
      actor,
      actorType,
      tenantId,
      entityType,
      entityId,
      action,
      timestamp,
      metadata: cleanMeta
    });

    this.lastEventHash = eventHash;

    const eventRecord = {
      eventId,
      previousHash,
      actor: actor || "anonymous",
      actorType,
      tenantId: tenantId || "anonymous",
      entityType,
      entityId,
      action,
      timestamp,
      metadata: cleanMeta,
      eventHash
    };

    if (this.repository) {
      await this.repository.saveAuditEvent(eventRecord);
    }

    return eventRecord;
  }

  /**
   * Forensically verifies the integrity of an audit chain.
   * Catches:
   * 1. Modified payload/metadata in any past event.
   * 2. Deleted event or broken previousHash link.
   * 3. Forged event hash.
   */
  verifyAuditChain(events = []) {
    if (!Array.isArray(events) || events.length === 0) {
      return { valid: true, verifiedCount: 0, reason: "EMPTY_CHAIN" };
    }

    const sorted = [...events].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

    for (let i = 0; i < sorted.length; i++) {
      const current = sorted[i];

      // Check linkage with previous event
      if (i > 0) {
        const prev = sorted[i - 1];
        if (current.previousHash !== prev.eventHash) {
          return {
            valid: false,
            brokenIndex: i,
            eventId: current.eventId,
            reason: `CHAIN_LINK_BROKEN: Event ${current.eventId} previousHash does not match prior event ${prev.eventId} hash.`
          };
        }
      }

      // Recompute SHA-256 hash from canonical event payload
      const expectedHash = this.computeEventHash(current);
      if (current.eventHash !== expectedHash) {
        return {
          valid: false,
          brokenIndex: i,
          eventId: current.eventId,
          reason: `PAYLOAD_TAMPERED: Event ${current.eventId} hash mismatch. Stored: ${current.eventHash}, Computed: ${expectedHash}`
        };
      }
    }

    return {
      valid: true,
      verifiedCount: sorted.length,
      latestHash: sorted[sorted.length - 1].eventHash
    };
  }
}

const defaultAuditService = new CtpAuditService();

module.exports = {
  CtpAuditService,
  defaultAuditService
};
