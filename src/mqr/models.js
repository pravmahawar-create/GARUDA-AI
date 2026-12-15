/**
 * 🦅 GARUDA OS — DYNAMIC MQR + ANTI-FREEZE TRANSACTION MANAGEMENT MODELS
 * Isolated Mongoose Schemas & Indexes for all 10 Sovereign Collections.
 * Zero-Custody: All UPI funds settle directly into Merchant Collection Accounts.
 */

const crypto = require("crypto");
const mongoose = require("mongoose");

function normalizeBlacklistIdentifier(value, type = "PAYER_REF") {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const upperType = String(type || "PAYER_REF").trim().toUpperCase();
  if (upperType === "PHONE") {
    const digits = raw.replace(/\D/g, "");
    if (!digits) return "";
    return digits.length > 10 && digits.startsWith("91") ? digits.slice(-10) : digits;
  }
  return raw.toLowerCase();
}

function hashBlacklistIdentifier(value, type = "PAYER_REF") {
  const normalized = normalizeBlacklistIdentifier(value, type);
  if (!normalized) return "";
  return crypto.createHash("sha256").update(normalized).digest("hex");
}

function maskBlacklistIdentifier(value, type = "PAYER_REF") {
  const normalized = normalizeBlacklistIdentifier(value, type);
  if (!normalized) return "";
  if (normalized.includes("@")) {
    const [u, domain] = normalized.split("@");
    const prefix = u.slice(0, 2);
    return `${prefix}***@${domain}`;
  }
  if (normalized.length <= 4) return "****";
  return `${normalized.slice(0, 2)}${"*".repeat(Math.max(2, normalized.length - 4))}${normalized.slice(-2)}`;
}

function extractCandidateIdentifierHashes({ payerRef = "", payerVpa = "", phone = "" } = {}) {
  const hashes = new Set();
  const addIf = (val, t) => {
    const h = hashBlacklistIdentifier(val, t);
    if (h) hashes.add(h);
  };
  if (payerRef) {
    addIf(payerRef, "PAYER_REF");
    if (String(payerRef).includes("@")) addIf(payerRef, "PAYER_VPA");
    const digits = String(payerRef).replace(/\D/g, "");
    if (digits.length >= 10) addIf(digits, "PHONE");
  }
  if (payerVpa) addIf(payerVpa, "PAYER_VPA");
  if (phone) addIf(phone, "PHONE");
  return Array.from(hashes);
}

function getIstDateKey(date = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).formatToParts(new Date(date));
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const d = parts.find((p) => p.type === "day")?.value;
    if (y && m && d) return `${y}-${m}-${d}`;
  } catch {
    // Fallback to UTC ISO date
  }
  return new Date(date).toISOString().slice(0, 10);
}

const schemaOptions = {
  timestamps: true,
  minimize: false
};

// 1. MqrMerchant (collection: merchants)
const MqrMerchantSchema = new mongoose.Schema(
  {
    merchantId: { type: String, required: true, unique: true, index: true },
    legalName: { type: String, default: "" },
    whiteLabelConfig: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    commissionTotalBps: { type: Number, default: 400, min: 0 },
    garudaShareBps: { type: Number, default: 200, min: 0 },
    partnerShareBps: { type: Number, default: 200, min: 0 },
    maxConcurrentSessionsPerOperator: { type: Number, default: 3, min: 1 },
    maxBoundDevicesPerMerchant: { type: Number, default: 3, min: 1 },
    sessionTtlSeconds: { type: Number, default: 86400, min: 30 },
    killSwitchPaused: { type: Boolean, default: false, index: true },
    founderLocked: { type: Boolean, default: false, index: true },
    blacklistedPayerRefs: { type: [String], default: [] },
    managerId: { type: String, default: "" },
    managerName: { type: String, default: "" },
    managerPinHash: { type: String, default: "" },
    operatorAppDownloadUrl: { type: String, default: "" },
    status: {
      type: String,
      enum: ["ACTIVE", "PAUSED", "SUSPENDED", "ONBOARDING"],
      default: "ACTIVE",
      index: true
    }
  },
  schemaOptions
);

// 2. MqrOperator (collection: operators)
const MqrOperatorSchema = new mongoose.Schema(
  {
    operatorId: { type: String, required: true, unique: true, index: true },
    merchantId: { type: String, required: true, index: true },
    teamLeadId: { type: String, default: "", index: true },
    name: { type: String, required: true },
    phone: { type: String, default: "", index: true },
    boundWhatsappNumber: { type: String, default: "", index: true },
    pinHash: { type: String, required: true },
    status: {
      type: String,
      enum: ["ACTIVE", "PAUSED", "REVOKED"],
      default: "ACTIVE",
      index: true
    },
    maxConcurrentSessionsOverride: { type: Number, default: null },
    lastActiveAt: { type: Date, default: null }
  },
  schemaOptions
);
MqrOperatorSchema.index({ merchantId: 1, status: 1 });

// 3. MqrDevice (collection: devices)
const MqrDeviceSchema = new mongoose.Schema(
  {
    deviceId: { type: String, required: true, unique: true, index: true },
    operatorId: { type: String, required: true, index: true },
    merchantId: { type: String, required: true, index: true },
    hardwareFingerprint: { type: String, required: true },
    devicePublicKeyOrSecretHash: { type: String, required: true },
    challengeNonce: { type: String, default: null },
    bindStatus: {
      type: String,
      enum: ["PENDING_APPROVAL", "BOUND", "REVOKED"],
      default: "PENDING_APPROVAL",
      index: true
    },
    appVersion: { type: String, default: "" },
    lastSeenAt: { type: Date, default: null }
  },
  schemaOptions
);
MqrDeviceSchema.index({ merchantId: 1, operatorId: 1, bindStatus: 1 });

// 4. MqrBusinessFlow (collection: business_flows)
const MqrBusinessFlowSchema = new mongoose.Schema(
  {
    flowId: { type: String, required: true, unique: true, index: true },
    merchantId: { type: String, required: true, index: true },
    flowName: { type: String, required: true },
    flowType: {
      type: String,
      enum: [
        "AFFILIATE_AMAZON",
        "AFFILIATE_FLIPKART",
        "CLIENT_SERVICE",
        "DIGITAL_COMMERCE",
        "RETAIL_POS",
        "SUBSCRIPTION_RENEWAL"
      ],
      required: true,
      index: true
    },
    allowedMinMinor: { type: Number, default: 100, min: 1 },
    allowedMaxMinor: { type: Number, default: 10000000, min: 1 },
    requireCustomerRef: { type: Boolean, default: true },
    status: {
      type: String,
      enum: ["ACTIVE", "PAUSED", "ARCHIVED"],
      default: "ACTIVE",
      index: true
    }
  },
  schemaOptions
);
MqrBusinessFlowSchema.index({ merchantId: 1, status: 1 });

// 5. MqrCollectionAccount (collection: collection_accounts)
const MqrCollectionAccountSchema = new mongoose.Schema(
  {
    accountId: { type: String, required: true, unique: true, index: true },
    merchantId: { type: String, required: true, index: true },
    upiId: { type: String, default: "", index: true },
    payeeName: { type: String, required: true },
    bankName: { type: String, default: "" },
    accountNumber: { type: String, default: "" },
    ifscCode: { type: String, default: "" },
    accountHolderName: { type: String, default: "" },
    accountLast4: { type: String, default: "" },
    dailyLimitMinor: { type: Number, default: 5000000, min: 1 }, // ₹50,000 default
    dailyUsedMinor: { type: Number, default: 0, min: 0 },
    txCountToday: { type: Number, default: 0, min: 0 },
    txCountLimit: { type: Number, default: 50, min: 1 },
    dailyResetDate: { type: String, default: () => getIstDateKey() },
    monthlyLimitMinor: { type: Number, default: 150000000, min: 1 },
    monthlyUsedMinor: { type: Number, default: 0, min: 0 },
    minTxAmountMinor: { type: Number, default: 0, min: 0 },
    maxTxAmountMinor: { type: Number, default: 10000000, min: 1 },
    cooldownSeconds: { type: Number, default: 0, min: 0 },
    lastUsedAt: { type: Date, default: null },
    priorityWeight: { type: Number, default: 100, index: true },
    vpaTier: {
      type: String,
      enum: ["ALL", "TRIAL", "CLEAN"],
      default: "ALL",
      index: true
    },
    healthStatus: {
      type: String,
      enum: ["ACTIVE", "WARNING_80", "COOLDOWN", "PAUSED", "BLOCKED_100", "QUARANTINED_I4C"],
      default: "ACTIVE",
      index: true
    },
    quarantineReason: { type: String, default: null },
    lastSweptAt: { type: Date, default: null },
    lastSweptAmountMinor: { type: Number, default: 0, min: 0 },
    lastSweptBy: { type: String, default: null },
    sweepNote: { type: String, default: "" }
  },
  schemaOptions
);
MqrCollectionAccountSchema.index({ merchantId: 1, healthStatus: 1, priorityWeight: -1 });
MqrCollectionAccountSchema.index({ merchantId: 1, upiId: 1 });

// 6. MqrQrSession (collection: qr_sessions)
const MqrQrSessionSchema = new mongoose.Schema(
  {
    sessionId: { type: String, required: true, unique: true, index: true },
    merchantId: { type: String, required: true, index: true },
    operatorId: { type: String, required: true, index: true },
    deviceId: { type: String, required: true, index: true },
    flowId: { type: String, required: true, index: true },
    accountId: { type: String, required: true, index: true },
    payerRef: { type: String, default: "" },
    amountMinor: { type: Number, required: true, min: 1 },
    currency: { type: String, default: "INR" },
    txnRef: { type: String, required: true, unique: true, index: true },
    upiUri: { type: String, default: "" },
    qrMode: { type: String, enum: ["DYNAMIC", "STATIC"], default: "DYNAMIC" },
    usageRecorded: { type: Boolean, default: true },
    proofImage: { type: String, default: null },
    proofMeta: { type: mongoose.Schema.Types.Mixed, default: null },
    status: {
      type: String,
      enum: ["ACTIVE", "UTR_SUBMITTED", "LATE_PAYMENT_REVIEW", "EXPIRED", "CANCELLED"],
      default: "ACTIVE",
      index: true
    },
    expiresAt: { type: Date, required: true, index: true }
  },
  schemaOptions
);
MqrQrSessionSchema.index({ merchantId: 1, operatorId: 1, status: 1 });
MqrQrSessionSchema.index({ expiresAt: 1, status: 1 });

// 7. MqrPaymentLedger (collection: payment_ledger) - Append-only collection ledger
const MqrPaymentLedgerSchema = new mongoose.Schema(
  {
    ledgerId: { type: String, required: true, unique: true, index: true },
    sessionId: { type: String, required: true, unique: true, index: true },
    merchantId: { type: String, required: true, index: true },
    operatorId: { type: String, required: true, index: true },
    deviceId: { type: String, required: true },
    accountId: { type: String, required: true, index: true },
    flowId: { type: String, required: true },
    payerRef: { type: String, default: "" },
    amountMinor: { type: Number, required: true, min: 1 },
    txnRef: { type: String, required: true, index: true },
    utr: { type: String, unique: true, sparse: true, index: true },
    utrSource: { type: String, default: "OPERATOR_MANUAL" },
    proofImage: { type: String, default: null },
    proofMeta: { type: mongoose.Schema.Types.Mixed, default: null },
    verificationStatus: {
      type: String,
      enum: ["UNVERIFIED_UTR_SELF_ATTESTED", "BANK_VERIFIED", "DISPUTE_REQUESTED", "DISPUTED", "REJECTED"],
      default: "UNVERIFIED_UTR_SELF_ATTESTED",
      index: true
    },
    paymentState: {
      type: String,
      enum: ["QR_SHOWN", "UTR_SUBMITTED", "CONFIRMED", "EXPIRED", "LATE_PAYMENT_REVIEW", "DISPUTE_REQUESTED", "DISPUTED"],
      default: "QR_SHOWN",
      index: true
    },
    idempotencyKey: { type: String, default: null, index: true },
    submittedAt: { type: Date, default: null },
    verifiedAt: { type: Date, default: null },
    verifiedBy: { type: String, default: null }
  },
  schemaOptions
);
MqrPaymentLedgerSchema.index({ merchantId: 1, createdAt: -1 });
MqrPaymentLedgerSchema.index({ merchantId: 1, idempotencyKey: 1 });

// 8. MqrComplaintExposure (collection: complaint_exposure_ledger) - Separate Risk/Freeze/I4C ledger
const MqrComplaintExposureSchema = new mongoose.Schema(
  {
    exposureId: { type: String, required: true, unique: true, index: true },
    merchantId: { type: String, required: true, index: true },
    accountId: { type: String, required: true, index: true },
    ledgerId: { type: String, default: null, index: true },
    utr: { type: String, default: null, index: true },
    sourceAuthority: { type: String, required: true },
    complaintRef: { type: String, required: true, index: true },
    disputedAmountMinor: { type: Number, default: 0, min: 0 },
    reportedLienMinor: { type: Number, default: 0, min: 0 },
    reportedFrozenMinor: { type: Number, default: 0, min: 0 },
    freezeStatus: {
      type: String,
      enum: ["OPEN_ALERT", "LIEN_MARKED", "ACCOUNT_FROZEN", "QUARANTINED", "RESOLVED"],
      default: "OPEN_ALERT",
      index: true
    },
    bsaEvidenceCaseId: { type: String, default: null },
    rawNoticePayload: { type: mongoose.Schema.Types.Mixed, default: () => ({}) }
  },
  schemaOptions
);
MqrComplaintExposureSchema.index({ merchantId: 1, accountId: 1, freezeStatus: 1 });

// 9. MqrCommissionLedger (collection: commission_ledger) - Append-only 4% = 400 bps split 50:50
const MqrCommissionLedgerSchema = new mongoose.Schema(
  {
    commissionId: { type: String, required: true, unique: true, index: true },
    ledgerId: { type: String, required: true, unique: true, index: true },
    referenceLedgerId: { type: String, default: null, index: true },
    merchantId: { type: String, required: true, index: true },
    entryType: {
      type: String,
      enum: ["ACCRUAL", "REVERSAL", "ADJUSTMENT"],
      required: true,
      index: true
    },
    principalMinor: { type: Number, required: true },
    totalRateBps: { type: Number, required: true, default: 400 },
    totalFeeMinor: { type: Number, required: true },
    garudaShareBps: { type: Number, required: true, default: 200 },
    garudaFeeMinor: { type: Number, required: true },
    partnerShareBps: { type: Number, required: true, default: 200 },
    partnerFeeMinor: { type: Number, required: true },
    accrualState: {
      type: String,
      enum: ["PROVISIONAL", "VERIFIED", "REVERSED"],
      default: "PROVISIONAL",
      index: true
    },
    settlementStatus: {
      type: String,
      enum: ["UNSETTLED", "INVOICED", "SETTLED", "WAIVED", "REVERSED"],
      default: "UNSETTLED",
      index: true
    },
    reason: { type: String, default: null },
    actorId: { type: String, default: "SYSTEM" }
  },
  schemaOptions
);
MqrCommissionLedgerSchema.index({ merchantId: 1, accrualState: 1, entryType: 1 });

// 10. MqrAuditLog (collection: audit_logs) - Immutable SHA-256 hash-chained log
const MqrAuditLogSchema = new mongoose.Schema(
  {
    seqId: { type: Number, required: true, index: true },
    eventId: { type: String, required: true, unique: true, index: true },
    merchantId: { type: String, required: true, index: true },
    actorType: { type: String, required: true },
    actorId: { type: String, required: true },
    deviceId: { type: String, default: null },
    action: { type: String, required: true, index: true },
    entityType: { type: String, required: true, index: true },
    entityId: { type: String, required: true, index: true },
    oldState: { type: mongoose.Schema.Types.Mixed, default: null },
    newState: { type: mongoose.Schema.Types.Mixed, default: null },
    payloadHash: { type: String, required: true },
    previousHash: { type: String, required: true },
    chainHash: { type: String, required: true, index: true },
    timestampUtc: { type: String, required: true },
    timestampIst: { type: String, required: true }
  },
  schemaOptions
);
MqrAuditLogSchema.index({ merchantId: 1, seqId: 1 }, { unique: true });

// 11. MqrTeamLead (collection: team_leads) - 2-3 Main Aadmi / Supervisors under Manager
const MqrTeamLeadSchema = new mongoose.Schema(
  {
    teamLeadId: { type: String, required: true, unique: true, index: true },
    merchantId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    phone: { type: String, default: "" },
    whatsappNumber: { type: String, default: "" },
    status: {
      type: String,
      enum: ["ACTIVE", "PAUSED"],
      default: "ACTIVE",
      index: true
    }
  },
  schemaOptions
);
MqrTeamLeadSchema.index({ merchantId: 1, status: 1 });

// 12. MqrClientDirectory (collection: client_directory) - Per-operator / per-team saved client base
const MqrClientDirectorySchema = new mongoose.Schema(
  {
    clientId: { type: String, required: true, unique: true, index: true },
    merchantId: { type: String, required: true, index: true },
    operatorId: { type: String, default: "", index: true },
    teamLeadId: { type: String, default: "", index: true },
    clientName: { type: String, required: true },
    whatsappNumber: { type: String, required: true },
    payerRef: { type: String, default: "", index: true },
    notes: { type: String, default: "" },
    status: {
      type: String,
      enum: ["ACTIVE", "ARCHIVED"],
      default: "ACTIVE",
      index: true
    }
  },
  schemaOptions
);
MqrClientDirectorySchema.index({ merchantId: 1, operatorId: 1, status: 1 });
MqrClientDirectorySchema.index({ merchantId: 1, teamLeadId: 1, status: 1 });

// 13. MqrGlobalBlacklist (collection: global_blacklist) - SHA-256 cross-merchant fraud & I4C blacklist
const MqrGlobalBlacklistSchema = new mongoose.Schema(
  {
    blacklistId: { type: String, required: true, unique: true, index: true },
    identifierType: {
      type: String,
      enum: ["PAYER_VPA", "PHONE", "PAYER_REF", "UPI_ID"],
      required: true,
      index: true
    },
    identifierHash: { type: String, required: true, index: true },
    maskedHint: { type: String, default: "" },
    reason: { type: String, default: "" },
    sourceType: {
      type: String,
      enum: ["FRAUD_UTR", "I4C_EXPOSURE", "ADMIN_MANUAL"],
      default: "ADMIN_MANUAL",
      index: true
    },
    sourceMerchantId: { type: String, default: "" },
    sourceRef: { type: String, default: "" },
    status: {
      type: String,
      enum: ["ACTIVE", "UNBLOCKED"],
      default: "ACTIVE",
      index: true
    },
    blockedBy: { type: String, default: "SYSTEM" },
    blockedAt: { type: Date, default: () => new Date() },
    unblockedBy: { type: String, default: null },
    unblockedAt: { type: Date, default: null },
    unblockReason: { type: String, default: "" }
  },
  schemaOptions
);
MqrGlobalBlacklistSchema.index({ identifierType: 1, identifierHash: 1 }, { unique: true });

// 14. MqrSystemState (collection: system_state) - Persistent global kill-switch & platform flags
const MqrSystemStateSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    globalPaused: { type: Boolean, default: false },
    reason: { type: String, default: null },
    updatedAt: { type: String, default: null },
    updatedBy: { type: String, default: null }
  },
  schemaOptions
);

function getOrCreateModel(name, schema, collectionName) {
  return mongoose.models[name] || mongoose.model(name, schema, collectionName);
}

const MqrMerchant = getOrCreateModel("MqrMerchant", MqrMerchantSchema, "merchants");
const MqrOperator = getOrCreateModel("MqrOperator", MqrOperatorSchema, "operators");
const MqrDevice = getOrCreateModel("MqrDevice", MqrDeviceSchema, "devices");
const MqrBusinessFlow = getOrCreateModel("MqrBusinessFlow", MqrBusinessFlowSchema, "business_flows");
const MqrCollectionAccount = getOrCreateModel("MqrCollectionAccount", MqrCollectionAccountSchema, "collection_accounts");
const MqrQrSession = getOrCreateModel("MqrQrSession", MqrQrSessionSchema, "qr_sessions");
const MqrPaymentLedger = getOrCreateModel("MqrPaymentLedger", MqrPaymentLedgerSchema, "payment_ledger");
const MqrComplaintExposure = getOrCreateModel("MqrComplaintExposure", MqrComplaintExposureSchema, "complaint_exposure_ledger");
const MqrCommissionLedger = getOrCreateModel("MqrCommissionLedger", MqrCommissionLedgerSchema, "commission_ledger");
const MqrAuditLog = getOrCreateModel("MqrAuditLog", MqrAuditLogSchema, "audit_logs");
const MqrTeamLead = getOrCreateModel("MqrTeamLead", MqrTeamLeadSchema, "team_leads");
const MqrClientDirectory = getOrCreateModel("MqrClientDirectory", MqrClientDirectorySchema, "client_directory");
const MqrGlobalBlacklist = getOrCreateModel("MqrGlobalBlacklist", MqrGlobalBlacklistSchema, "global_blacklist");
const MqrSystemState = getOrCreateModel("MqrSystemState", MqrSystemStateSchema, "system_state");

module.exports = {
  getIstDateKey,
  normalizeBlacklistIdentifier,
  hashBlacklistIdentifier,
  maskBlacklistIdentifier,
  extractCandidateIdentifierHashes,
  MqrMerchant,
  MqrOperator,
  MqrDevice,
  MqrBusinessFlow,
  MqrCollectionAccount,
  MqrQrSession,
  MqrPaymentLedger,
  MqrComplaintExposure,
  MqrCommissionLedger,
  MqrAuditLog,
  MqrTeamLead,
  MqrClientDirectory,
  MqrGlobalBlacklist,
  MqrSystemState,
  schemas: {
    MqrMerchantSchema,
    MqrOperatorSchema,
    MqrDeviceSchema,
    MqrBusinessFlowSchema,
    MqrCollectionAccountSchema,
    MqrQrSessionSchema,
    MqrPaymentLedgerSchema,
    MqrComplaintExposureSchema,
    MqrCommissionLedgerSchema,
    MqrAuditLogSchema,
    MqrTeamLeadSchema,
    MqrClientDirectorySchema,
    MqrGlobalBlacklistSchema,
    MqrSystemStateSchema
  }
};
