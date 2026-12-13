/**
 * 🦅 GARUDA OS — MQR IMMUTABLE AUDIT & BSA SECTION 63 EVIDENCE SERVICE
 * Persists SHA-256 hash-chained audit entries to MqrAuditLog (audit_logs)
 * and builds BSA Section 63(4)(c) electronic evidence bundles.
 */

const crypto = require("crypto");
const { MqrAuditLog } = require("./models");

const GENESIS_HASH = "0".repeat(64);

class MqrAuditTamperingError extends Error {
  constructor(message, seqId = null) {
    super(`[MQR_AUDIT_TAMPERING_DETECTED] ${message}${seqId !== null ? ` at seqId ${seqId}` : ""}`);
    this.name = "MqrAuditTamperingError";
    this.errorCode = "AUDIT_TAMPERING_DETECTED";
    this.seqId = seqId;
    this.httpStatus = 500;
  }
}

function formatIst(date = new Date()) {
  try {
    return (
      new Date(date).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
      }) + " IST"
    );
  } catch {
    return new Date(date).toISOString();
  }
}

function canonicalStringify(value) {
  if (value === null || value === undefined) return "null";
  if (typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(value[k])}`).join(",")}}`;
}

function sha256Hex(input) {
  return crypto.createHash("sha256").update(String(input)).digest("hex");
}

class MqrAuditService {
  /**
   * @param {object} options
   * @param {object} [options.auditModel] - Mongoose model or compatible adapter for MqrAuditLog
   * @param {Function} [options.nowFn] - Clock injection for deterministic testing
   */
  constructor(options = {}) {
    this.auditModel = options.auditModel || MqrAuditLog;
    this.nowFn = typeof options.nowFn === "function" ? options.nowFn : () => new Date();
    this._merchantQueues = new Map();
  }

  _enqueueForMerchant(merchantId, fn) {
    const key = String(merchantId);
    const prev = this._merchantQueues.get(key) || Promise.resolve();
    const next = prev.then(fn, fn);
    const cleanup = next.then(
      () => {
        if (this._merchantQueues.get(key) === cleanup) {
          this._merchantQueues.delete(key);
        }
      },
      () => {
        if (this._merchantQueues.get(key) === cleanup) {
          this._merchantQueues.delete(key);
        }
      }
    );
    this._merchantQueues.set(key, cleanup);
    return next;
  }

  computePayloadHash({ action, entityType, entityId, oldState = null, newState = null }) {
    return sha256Hex(canonicalStringify({ action, entityType, entityId, oldState, newState }));
  }

  computeChainHash(entry, previousHash) {
    const raw = [
      entry.seqId,
      entry.eventId,
      entry.merchantId,
      entry.timestampUtc,
      entry.actorType,
      entry.actorId,
      entry.deviceId || "",
      entry.action,
      entry.entityType,
      entry.entityId,
      entry.payloadHash,
      previousHash
    ].join(":");
    return sha256Hex(raw);
  }

  async _getLatestEntry(merchantId) {
    const query = this.auditModel.find({ merchantId }).sort({ seqId: -1 }).limit(1);
    const docs = typeof query.lean === "function" ? await query.lean() : await query;
    return Array.isArray(docs) && docs.length > 0 ? docs[0] : null;
  }

  async _getAllEntries(merchantId) {
    const query = this.auditModel.find({ merchantId }).sort({ seqId: 1 });
    return typeof query.lean === "function" ? await query.lean() : await query;
  }

  /**
   * Appends an immutable SHA-256 hash-chained audit entry to MqrAuditLog.
   */
  async logEvent({
    merchantId,
    actorType = "SYSTEM",
    actorId = "SYSTEM",
    deviceId = null,
    action,
    entityType,
    entityId,
    oldState = null,
    newState = null
  }) {
    if (!merchantId) throw new Error("merchantId is required for MQR audit logging");
    if (!action || !entityType || !entityId) {
      throw new Error("action, entityType, and entityId are required for MQR audit logging");
    }

    return this._enqueueForMerchant(merchantId, async () => {
      const maxAttempts = 3;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const latest = await this._getLatestEntry(merchantId);
        const seqId = latest ? Number(latest.seqId) + 1 : 1;
        const previousHash = latest ? latest.chainHash : GENESIS_HASH;

        const now = this.nowFn();
        const timestampUtc = now.toISOString();
        const timestampIst = formatIst(now);
        const eventId = `mqraud_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

        const payloadHash = this.computePayloadHash({
          action,
          entityType,
          entityId,
          oldState,
          newState
        });

        const entry = {
          seqId,
          eventId,
          merchantId: String(merchantId),
          actorType: String(actorType),
          actorId: String(actorId),
          deviceId: deviceId ? String(deviceId) : null,
          action: String(action),
          entityType: String(entityType),
          entityId: String(entityId),
          oldState,
          newState,
          payloadHash,
          previousHash,
          chainHash: "",
          timestampUtc,
          timestampIst
        };

        entry.chainHash = this.computeChainHash(entry, previousHash);

        try {
          const created = await this.auditModel.create(entry);
          return typeof created.toObject === "function" ? created.toObject() : created;
        } catch (err) {
          if (err && err.code === 11000 && attempt < maxAttempts) {
            continue;
          }
          throw err;
        }
      }
    });
  }

  /**
   * Verifies the cryptographic integrity and sequence continuity of a merchant's audit chain.
   * Throws MqrAuditTamperingError if any entry was modified, reordered, or deleted.
   */
  async verifyChainIntegrity(merchantId) {
    const entries = await this._getAllEntries(merchantId);

    for (let i = 0; i < entries.length; i++) {
      const current = entries[i];
      const expectedSeq = i + 1;
      if (Number(current.seqId) !== expectedSeq) {
        throw new MqrAuditTamperingError(
          `Sequence gap or reordering detected: expected seqId ${expectedSeq}, found ${current.seqId}`,
          current.seqId
        );
      }

      const expectedPrevHash = i === 0 ? GENESIS_HASH : entries[i - 1].chainHash;
      if (current.previousHash !== expectedPrevHash) {
        throw new MqrAuditTamperingError(
          `Previous hash mismatch: expected ${expectedPrevHash}, found ${current.previousHash}`,
          current.seqId
        );
      }

      const expectedPayloadHash = this.computePayloadHash({
        action: current.action,
        entityType: current.entityType,
        entityId: current.entityId,
        oldState: current.oldState ?? null,
        newState: current.newState ?? null
      });
      if (current.payloadHash !== expectedPayloadHash) {
        throw new MqrAuditTamperingError(
          `Payload hash mismatch: expected ${expectedPayloadHash}, recorded ${current.payloadHash}`,
          current.seqId
        );
      }

      const recalculatedChainHash = this.computeChainHash(current, expectedPrevHash);
      if (current.chainHash !== recalculatedChainHash) {
        throw new MqrAuditTamperingError(
          `Chain hash corrupted: expected ${recalculatedChainHash}, recorded ${current.chainHash}`,
          current.seqId
        );
      }
    }

    return {
      valid: true,
      merchantId,
      entryCount: entries.length,
      genesisHash: GENESIS_HASH,
      latestChainHash: entries.length > 0 ? entries[entries.length - 1].chainHash : GENESIS_HASH
    };
  }

  /**
   * Builds a structured BSA Section 63(4)(c) JSON evidence bundle for freeze/I4C disputes.
   * Truthful compliance: drafts Schedule Part A & Part B with humanSignatureRequired = true.
   */
  async buildBsaSection63EvidenceBundle({
    merchantId,
    exposure = null,
    paymentLedger = null,
    qrSession = null,
    collectionAccount = null,
    custodianName = "Authorized Merchant Custodian",
    technicalExpertName = "Qualified Technical Officer"
  }) {
    if (!merchantId) throw new Error("merchantId is required to build BSA Section 63 bundle");

    const chainVerification = await this.verifyChainIntegrity(merchantId);
    const auditTrail = await this._getAllEntries(merchantId);

    const now = this.nowFn();
    const generatedAtUtc = now.toISOString();
    const generatedAtIst = formatIst(now);

    const coreBundle = {
      standard: "BSA_2023_SECTION_63_4_C",
      bundleId: `bsa63_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
      generatedAtUtc,
      generatedAtIst,
      clockSyncMetadata: {
        internalClock: "UTC_ISO_8601",
        displayTimezone: "Asia/Kolkata (IST)"
      },
      merchantId,
      exposureSummary: exposure
        ? {
            exposureId: exposure.exposureId,
            sourceAuthority: exposure.sourceAuthority,
            complaintRef: exposure.complaintRef,
            freezeStatus: exposure.freezeStatus,
            disputedAmountMinor: exposure.disputedAmountMinor,
            reportedLienMinor: exposure.reportedLienMinor,
            reportedFrozenMinor: exposure.reportedFrozenMinor
          }
        : null,
      transactionProvenance: {
        ledgerId: paymentLedger?.ledgerId || null,
        sessionId: paymentLedger?.sessionId || qrSession?.sessionId || null,
        txnRef: paymentLedger?.txnRef || qrSession?.txnRef || null,
        utr: paymentLedger?.utr || exposure?.utr || null,
        amountMinor: paymentLedger?.amountMinor ?? qrSession?.amountMinor ?? null,
        currency: qrSession?.currency || "INR",
        payerRef: paymentLedger?.payerRef || qrSession?.payerRef || null,
        verificationStatus: paymentLedger?.verificationStatus || null,
        paymentState: paymentLedger?.paymentState || null,
        accountId: collectionAccount?.accountId || paymentLedger?.accountId || exposure?.accountId || null,
        upiId: collectionAccount?.upiId || null
      },
      auditChainVerification: chainVerification,
      auditTrailCount: auditTrail.length,
      auditTrail,
      schedulePartA: {
        role: "DEPONENT_OR_CUSTODIAN",
        custodianName,
        statement: "Draft statement of electronic record control and ordinary-course operation under BSA 2023 Section 63(4).",
        humanSignatureRequired: true,
        autoSigned: false,
        signedAt: null
      },
      schedulePartB: {
        role: "QUALIFIED_TECHNICAL_EXPERT",
        technicalExpertName,
        hashAlgorithm: "SHA-256",
        latestChainHash: chainVerification.latestChainHash,
        humanSignatureRequired: true,
        autoSigned: false,
        signedAt: null
      }
    };

    const bundleSha256 = sha256Hex(canonicalStringify(coreBundle));
    return {
      ...coreBundle,
      bundleSha256
    };
  }
}

module.exports = {
  GENESIS_HASH,
  MqrAuditTamperingError,
  MqrAuditService,
  formatIst,
  canonicalStringify,
  sha256Hex
};
