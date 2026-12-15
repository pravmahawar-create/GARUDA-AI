/**
 * 🦅 GARUDA OS — MQR SESSION LIFECYCLE, UTR SUBMISSION & RECONCILIATION SERVICE
 * - Dynamic QR session generation with Pre-QR gatekeeper, concurrent cap, & ₹50k/50-txn pool rotation
 * - Idempotent 12-digit UTR submission with duplicate detection & LATE_PAYMENT_REVIEW on expiry
 * - Strict operator response sanitization (zero commission/split/pool-internal leakage)
 * - Founder Admin reconciliation, I4C exposure auto-quarantine, & BSA Sec 63 export
 */

const crypto = require("crypto");
const {
  hashBlacklistIdentifier,
  maskBlacklistIdentifier,
  MqrMerchant,
  MqrOperator,
  MqrDevice,
  MqrBusinessFlow,
  MqrCollectionAccount,
  MqrQrSession,
  MqrPaymentLedger,
  MqrComplaintExposure,
  MqrGlobalBlacklist,
  MqrClientDirectory
} = require("./models");
const { MqrPoolService } = require("./mqrPoolService");
const { MqrCommissionService } = require("./mqrCommissionService");

const FORBIDDEN_OPERATOR_KEYS = new Set([
  "commissionTotalBps",
  "garudaShareBps",
  "partnerShareBps",
  "totalRateBps",
  "totalFeeMinor",
  "garudaFeeMinor",
  "partnerFeeMinor",
  "commission_ledger",
  "commissionId",
  "accrualState",
  "settlementStatus",
  "pinHash",
  "devicePublicKeyOrSecretHash",
  "dailyUsedMinor",
  "dailyLimitMinor",
  "txCountToday",
  "txCountLimit",
  "monthlyUsedMinor",
  "monthlyLimitMinor",
  "priorityWeight",
  "blacklistedPayerRefs"
]);

class MqrSessionError extends Error {
  constructor(message, errorCode = "MQR_SESSION_ERROR", httpStatus = 400, details = {}) {
    super(`[MQR_SESSION] ${message} (${errorCode})`);
    this.name = "MqrSessionError";
    this.errorCode = errorCode;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

function sanitizeForOperator(value) {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => sanitizeForOperator(item));
  if (typeof value !== "object") return value;
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (FORBIDDEN_OPERATOR_KEYS.has(k)) continue;
    out[k] = sanitizeForOperator(v);
  }
  return out;
}

function buildUpiUri({ upiId, payeeName, amountMinor, sessionId, note = "Payment" }) {
  const am = (Number(amountMinor) / 100).toFixed(2);
  const pa = encodeURIComponent(String(upiId));
  const pn = encodeURIComponent(String(payeeName));
  const tr = encodeURIComponent(String(sessionId));
  const tn = encodeURIComponent(String(note).slice(0, 60));
  return `upi://pay?pa=${pa}&pn=${pn}&am=${am}&cu=INR&tr=${tr}&tn=${tn}`;
}

function buildStaticUpiUri({ upiId, payeeName }) {
  const cleanUpi = String(upiId || "").trim();
  if (!cleanUpi) return "";
  const pa = encodeURIComponent(cleanUpi);
  const pn = encodeURIComponent(String(payeeName || "Merchant").trim());
  return `upi://pay?pa=${pa}&pn=${pn}&cu=INR`;
}

class MqrSessionService {
  /**
   * @param {object} options
   */
  constructor(options = {}) {
    this.merchantModel = options.merchantModel || MqrMerchant;
    this.operatorModel = options.operatorModel || MqrOperator;
    this.deviceModel = options.deviceModel || MqrDevice;
    this.flowModel = options.flowModel || MqrBusinessFlow;
    this.accountModel = options.accountModel || MqrCollectionAccount;
    this.sessionModel = options.sessionModel || MqrQrSession;
    this.paymentLedgerModel = options.paymentLedgerModel || MqrPaymentLedger;
    this.exposureModel = options.exposureModel || MqrComplaintExposure;
    this.globalBlacklistModel =
      options.globalBlacklistModel !== undefined
        ? options.globalBlacklistModel
        : options.merchantModel
          ? null
          : MqrGlobalBlacklist;
    this.clientDirectoryModel =
      options.clientDirectoryModel !== undefined
        ? options.clientDirectoryModel
        : options.merchantModel
          ? null
          : MqrClientDirectory;
    this.auditService = options.auditService || null;
    this.killSwitchState = options.killSwitchState || { globalPaused: false, reason: null };
    this.nowFn = typeof options.nowFn === "function" ? options.nowFn : () => new Date();

    this.poolService =
      options.poolService ||
      new MqrPoolService({
        merchantModel: this.merchantModel,
        accountModel: this.accountModel,
        exposureModel: this.exposureModel,
        globalBlacklistModel: this.globalBlacklistModel,
        clientDirectoryModel: this.clientDirectoryModel,
        paymentLedgerModel: this.paymentLedgerModel,
        auditService: this.auditService,
        nowFn: this.nowFn
      });

    this.commissionService =
      options.commissionService ||
      new MqrCommissionService({
        auditService: this.auditService
      });
  }

  async _findOne(model, filter) {
    const q = model.findOne(filter);
    return typeof q?.lean === "function" ? await q.lean() : await q;
  }

  async _findMany(model, filter) {
    const q = model.find(filter);
    return typeof q?.lean === "function" ? await q.lean() : await q;
  }

  _assertNotGloballyPaused() {
    if (this.killSwitchState && this.killSwitchState.globalPaused === true) {
      throw new MqrSessionError(
        "Global MQR kill switch is active",
        "GLOBAL_KILL_SWITCH_ACTIVE",
        423
      );
    }
  }

  async _expireStaleSessionsForOperator(merchantId, operatorId, now) {
    const activeSessions = await this._findMany(this.sessionModel, {
      merchantId,
      operatorId,
      status: "ACTIVE"
    });
    const stillActive = [];
    for (const sess of activeSessions || []) {
      if (new Date(sess.expiresAt).getTime() <= now.getTime()) {
        await this.sessionModel.findOneAndUpdate(
          { sessionId: sess.sessionId, status: "ACTIVE" },
          { $set: { status: "EXPIRED" } },
          { new: true }
        );
        await this.paymentLedgerModel.findOneAndUpdate(
          { sessionId: sess.sessionId, paymentState: "QR_SHOWN" },
          { $set: { paymentState: "EXPIRED" } },
          { new: true }
        );
      } else {
        stillActive.push(sess);
      }
    }
    return stillActive;
  }

  /**
   * Generates a dynamic MQR session + UPI intent URI + QR_SHOWN ledger entry.
   */
  async generateQrSession({
    merchantId,
    operatorId,
    deviceId,
    flowId,
    amountMinor,
    payerRef = "",
    payerVpa = "",
    phone = ""
  }) {
    this._assertNotGloballyPaused();

    const amt = Number(amountMinor);
    if (!Number.isInteger(amt) || amt <= 0) {
      throw new MqrSessionError("amountMinor must be a positive integer (paise)", "INVALID_AMOUNT_MINOR", 400);
    }
    if (!merchantId || !operatorId || !deviceId || !flowId) {
      throw new MqrSessionError(
        "merchantId, operatorId, deviceId, and flowId are required",
        "MISSING_QR_FIELDS",
        400
      );
    }

    const now = this.nowFn();

    const merchant = await this._findOne(this.merchantModel, { merchantId });
    if (!merchant) {
      throw new MqrSessionError(`Merchant "${merchantId}" not found`, "MERCHANT_NOT_FOUND", 404);
    }
    if (merchant.killSwitchPaused) {
      throw new MqrSessionError(`Merchant "${merchantId}" is paused by kill switch`, "MERCHANT_KILL_SWITCH_ACTIVE", 423);
    }
    if (merchant.status !== "ACTIVE") {
      throw new MqrSessionError(`Merchant "${merchantId}" is not ACTIVE`, "MERCHANT_NOT_ACTIVE", 403);
    }

    const operator = await this._findOne(this.operatorModel, { merchantId, operatorId });
    if (!operator || operator.status !== "ACTIVE") {
      throw new MqrSessionError("Operator is not ACTIVE", "OPERATOR_NOT_ACTIVE", 403);
    }

    const device = await this._findOne(this.deviceModel, { merchantId, operatorId, deviceId });
    if (!device || device.bindStatus !== "BOUND") {
      throw new MqrSessionError("Device is not BOUND", "DEVICE_NOT_BOUND", 403);
    }

    const flow = await this._findOne(this.flowModel, { merchantId, flowId });
    if (!flow) {
      throw new MqrSessionError(`Business flow "${flowId}" not found`, "FLOW_NOT_FOUND", 404);
    }
    if (flow.status !== "ACTIVE") {
      throw new MqrSessionError(`Business flow "${flowId}" is ${flow.status}`, "FLOW_NOT_ACTIVE", 403);
    }
    if (amt < Number(flow.allowedMinMinor || 1) || amt > Number(flow.allowedMaxMinor || 10000000)) {
      throw new MqrSessionError(
        `amountMinor (${amt}) outside flow limits [${flow.allowedMinMinor}, ${flow.allowedMaxMinor}]`,
        "AMOUNT_OUT_OF_FLOW_RANGE",
        400
      );
    }
    if (flow.requireCustomerRef && !String(payerRef || "").trim()) {
      throw new MqrSessionError("payerRef is required for this business flow", "PAYER_REF_REQUIRED", 400);
    }

    // Concurrent session cap enforcement (default 3)
    const stillActive = await this._expireStaleSessionsForOperator(merchantId, operatorId, now);
    const maxConcurrent = Number(
      operator.maxConcurrentSessionsOverride ?? merchant.maxConcurrentSessionsPerOperator ?? 3
    );
    if (stillActive.length >= maxConcurrent) {
      throw new MqrSessionError(
        `Operator "${operatorId}" reached max concurrent active QR sessions (${maxConcurrent})`,
        "MAX_CONCURRENT_SESSIONS_REACHED",
        429,
        { activeCount: stillActive.length, maxConcurrent }
      );
    }

    // Pre-QR Gatekeeper + Pool Account Selection + Atomic Usage Increment
    const { account } = await this.poolService.selectAccountForQr({
      merchantId,
      amountMinor: amt,
      payerRef,
      payerVpa,
      phone
    });
    await this.poolService.recordAccountUsage({
      merchantId,
      accountId: account.accountId,
      amountMinor: amt
    });

    const sessionId = `mqrsess_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const ledgerId = `mqrled_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const ttlSeconds = Number(merchant.sessionTtlSeconds || 86400);
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
    const upiUri = account.upiId
      ? buildUpiUri({
          upiId: account.upiId,
          payeeName: account.payeeName,
          amountMinor: amt,
          sessionId,
          note: flow.flowName || flow.flowType || "Payment"
        })
      : "";

    const sessionDoc = {
      sessionId,
      merchantId,
      operatorId,
      deviceId,
      flowId,
      accountId: account.accountId,
      payerRef: String(payerRef || "").trim(),
      amountMinor: amt,
      currency: "INR",
      txnRef: sessionId,
      upiUri,
      status: "ACTIVE",
      expiresAt
    };

    const createdSession = await this.sessionModel.create(sessionDoc);
    const sessionObj =
      typeof createdSession.toObject === "function" ? createdSession.toObject() : createdSession;

    // Omit `utr` on QR_SHOWN so sparse unique index on `utr` never collides across unsubmitted rows
    const ledgerDoc = {
      ledgerId,
      sessionId,
      merchantId,
      operatorId,
      deviceId,
      accountId: account.accountId,
      flowId,
      payerRef: sessionDoc.payerRef,
      amountMinor: amt,
      txnRef: sessionId,
      utrSource: "OPERATOR_MANUAL",
      verificationStatus: "UNVERIFIED_UTR_SELF_ATTESTED",
      paymentState: "QR_SHOWN",
      idempotencyKey: null,
      submittedAt: null,
      verifiedAt: null,
      verifiedBy: null
    };
    await this.paymentLedgerModel.create(ledgerDoc);

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId,
        actorType: "OPERATOR",
        actorId: operatorId,
        deviceId,
        action: "QR_SESSION_GENERATED",
        entityType: "QR_SESSION",
        entityId: sessionId,
        oldState: null,
        newState: {
          sessionId,
          ledgerId,
          flowId,
          accountId: account.accountId,
          amountMinor: amt,
          expiresAt: expiresAt.toISOString()
        }
      });
    }

    return sanitizeForOperator({
      sessionId: sessionObj.sessionId,
      ledgerId,
      merchantId: sessionObj.merchantId,
      operatorId: sessionObj.operatorId,
      flowId: sessionObj.flowId,
      payerRef: sessionObj.payerRef,
      amountMinor: sessionObj.amountMinor,
      currency: sessionObj.currency,
      txnRef: sessionObj.txnRef,
      upiUri: sessionObj.upiUri,
      qrMode: sessionObj.qrMode || "DYNAMIC",
      usageRecorded: sessionObj.usageRecorded !== false,
      payeeName: account.payeeName,
      upiId: account.upiId,
      status: sessionObj.status,
      expiresAt: expiresAt.toISOString()
    });
  }

  /**
   * Self-serve public checkout session for rented-site Gateway URL / Payin Link.
   * Routes by Amount-Slab + VPA Tier + Pool Limits without requiring operator login.
   */
  async generatePublicPayinSession({
    merchantId,
    flowId = "",
    amountMinor,
    payerRef = "",
    payerVpa = "",
    phone = "",
    qrMode = "STATIC"
  }) {
    this._assertNotGloballyPaused();

    const amt = Number(amountMinor);
    if (!Number.isInteger(amt) || amt <= 0) {
      throw new MqrSessionError("amountMinor must be a positive integer (paise)", "INVALID_AMOUNT_MINOR", 400);
    }
    if (!merchantId) {
      throw new MqrSessionError("merchantId is required", "MERCHANT_REQUIRED", 400);
    }

    const now = this.nowFn();
    const merchant = await this._findOne(this.merchantModel, { merchantId });
    if (!merchant) {
      throw new MqrSessionError(`Merchant "${merchantId}" not found`, "MERCHANT_NOT_FOUND", 404);
    }
    if (merchant.killSwitchPaused) {
      throw new MqrSessionError(`Merchant "${merchantId}" is paused by kill switch`, "MERCHANT_KILL_SWITCH_ACTIVE", 423);
    }
    if (merchant.status !== "ACTIVE") {
      throw new MqrSessionError(`Merchant "${merchantId}" is not ACTIVE`, "MERCHANT_NOT_ACTIVE", 403);
    }

    const flows = await this._findMany(this.flowModel, { merchantId, status: "ACTIVE" });
    const flow = flowId
      ? (flows || []).find((f) => f.flowId === flowId)
      : (flows || [])[0] || null;

    if (flowId && !flow) {
      throw new MqrSessionError(`Business flow "${flowId}" not found or inactive`, "FLOW_NOT_FOUND", 404);
    }
    if (flow) {
      if (amt < Number(flow.allowedMinMinor || 1) || amt > Number(flow.allowedMaxMinor || 10000000)) {
        throw new MqrSessionError(
          `amountMinor (${amt}) outside flow limits [${flow.allowedMinMinor}, ${flow.allowedMaxMinor}]`,
          "AMOUNT_OUT_OF_FLOW_RANGE",
          400
        );
      }
    }

    const normalizedQrMode = String(qrMode || "STATIC").trim().toUpperCase() === "DYNAMIC" ? "DYNAMIC" : "STATIC";
    const resolvedPayerRef = String(payerRef || phone || "SELF_SERVE_GUEST").trim();
    const { account } = await this.poolService.selectAccountForQr({
      merchantId,
      amountMinor: amt,
      payerRef: resolvedPayerRef,
      payerVpa,
      phone
    });
    const usageRecorded = normalizedQrMode === "DYNAMIC";
    if (usageRecorded) {
      await this.poolService.recordAccountUsage({
        merchantId,
        accountId: account.accountId,
        amountMinor: amt
      });
    }

    const sessionId = `mqrsess_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const ledgerId = `mqrled_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const baseTtl = Number(merchant.sessionTtlSeconds || 86400);
    const ttlSeconds = normalizedQrMode === "STATIC" ? Math.max(baseTtl, 1800) : baseTtl;
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);
    const upiUri = !account.upiId
      ? ""
      : normalizedQrMode === "STATIC"
        ? buildStaticUpiUri({ upiId: account.upiId, payeeName: account.payeeName })
        : buildUpiUri({
            upiId: account.upiId,
            payeeName: account.payeeName,
            amountMinor: amt,
            sessionId,
            note: flow?.flowName || "Deposit"
          });

    const sessionDoc = {
      sessionId,
      merchantId,
      operatorId: "SELF_SERVE_PAYIN",
      deviceId: "WEB_PAYIN",
      flowId: flow?.flowId || "SELF_SERVE_DEFAULT",
      accountId: account.accountId,
      payerRef: resolvedPayerRef,
      amountMinor: amt,
      currency: "INR",
      txnRef: sessionId,
      upiUri,
      qrMode: normalizedQrMode,
      usageRecorded,
      status: "ACTIVE",
      expiresAt
    };

    const createdSession = await this.sessionModel.create(sessionDoc);
    const sessionObj =
      typeof createdSession.toObject === "function" ? createdSession.toObject() : createdSession;

    await this.paymentLedgerModel.create({
      ledgerId,
      sessionId,
      merchantId,
      operatorId: "SELF_SERVE_PAYIN",
      deviceId: "WEB_PAYIN",
      accountId: account.accountId,
      flowId: sessionDoc.flowId,
      payerRef: resolvedPayerRef,
      amountMinor: amt,
      txnRef: sessionId,
      utrSource: "OPERATOR_MANUAL",
      verificationStatus: "UNVERIFIED_UTR_SELF_ATTESTED",
      paymentState: "QR_SHOWN",
      idempotencyKey: null,
      submittedAt: null,
      verifiedAt: null,
      verifiedBy: null
    });

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId,
        actorType: "SYSTEM",
        actorId: "SELF_SERVE_PAYIN",
        deviceId: "WEB_PAYIN",
        action: "PUBLIC_PAYIN_SESSION_GENERATED",
        entityType: "QR_SESSION",
        entityId: sessionId,
        oldState: null,
        newState: {
          accountId: account.accountId,
          amountMinor: amt,
          payerRef: resolvedPayerRef
        }
      });
    }

    return sanitizeForOperator({
      sessionId: sessionObj.sessionId,
      ledgerId,
      merchantId: sessionObj.merchantId,
      flowId: sessionObj.flowId,
      payerRef: sessionObj.payerRef,
      amountMinor: sessionObj.amountMinor,
      currency: sessionObj.currency,
      txnRef: sessionObj.txnRef,
      upiUri: sessionObj.upiUri,
      qrMode: sessionObj.qrMode || normalizedQrMode,
      usageRecorded: sessionObj.usageRecorded !== false,
      payeeName: account.payeeName,
      upiId: account.upiId,
      bankName: account.bankName || "",
      accountNumber: account.accountNumber || "",
      ifscCode: account.ifscCode || "",
      accountHolderName: account.accountHolderName || account.payeeName || "",
      status: sessionObj.status,
      expiresAt: expiresAt.toISOString()
    });
  }

  /**
   * Customer self-serve 12-digit UTR submission for public Payin sessions.
   */
  async submitPublicPayinUtr({
    merchantId,
    sessionId,
    utr,
    idempotencyKey = null,
    proofImage = null,
    proofMeta = null,
    utrSource = null
  }) {
    const resolvedSource =
      utrSource || (proofMeta && proofMeta.utrExtracted ? "SCREENSHOT_OCR" : "OPERATOR_MANUAL");
    return this.submitUtr({
      merchantId,
      operatorId: "SELF_SERVE_PAYIN",
      deviceId: "WEB_PAYIN",
      sessionId,
      utr,
      idempotencyKey,
      utrSource: resolvedSource,
      proofImage,
      proofMeta
    });
  }

  /**
   * Idempotent 12-digit UTR submission.
   * - Duplicate UTR -> 409 DUPLICATE_UTR
   * - Expired session (now > expiresAt) -> LATE_PAYMENT_REVIEW (does not silently credit or reject)
   * - Active session -> UTR_SUBMITTED + internal PROVISIONAL commission accrual (hidden from operator)
   */
  async submitUtr({
    merchantId,
    operatorId,
    deviceId,
    sessionId,
    utr,
    idempotencyKey = null,
    utrSource = "OPERATOR_MANUAL",
    proofImage = null,
    proofMeta = null
  }) {
    this._assertNotGloballyPaused();

    const normalizedUtr = String(utr || "").trim();
    if (!/^\d{12}$/.test(normalizedUtr)) {
      throw new MqrSessionError("UTR must be a 12-digit numeric string", "INVALID_UTR_FORMAT", 400);
    }

    const session = await this._findOne(this.sessionModel, { sessionId, merchantId });
    if (!session) {
      throw new MqrSessionError(`QR session "${sessionId}" not found`, "SESSION_NOT_FOUND", 404);
    }
    if (session.operatorId !== operatorId) {
      throw new MqrSessionError("Session belongs to another operator", "SESSION_FORBIDDEN", 403);
    }

    const ledger = await this._findOne(this.paymentLedgerModel, { sessionId, merchantId });
    if (!ledger) {
      throw new MqrSessionError(`Payment ledger not found for "${sessionId}"`, "LEDGER_NOT_FOUND", 404);
    }

    // Idempotent replay check
    if (
      ledger.utr === normalizedUtr &&
      (session.status === "UTR_SUBMITTED" || session.status === "LATE_PAYMENT_REVIEW")
    ) {
      return sanitizeForOperator({
        idempotentReplay: true,
        sessionId: session.sessionId,
        ledgerId: ledger.ledgerId,
        utr: ledger.utr,
        status: session.status,
        paymentState: ledger.paymentState,
        verificationStatus: ledger.verificationStatus,
        amountMinor: ledger.amountMinor,
        submittedAt: ledger.submittedAt
      });
    }

    if (session.status === "CANCELLED") {
      throw new MqrSessionError("Cannot submit UTR for a cancelled session", "SESSION_CANCELLED", 409);
    }

    if (ledger.utr && ledger.utr !== normalizedUtr) {
      throw new MqrSessionError(
        `Session "${sessionId}" already has a different UTR recorded`,
        "SESSION_UTR_ALREADY_SUBMITTED",
        409
      );
    }

    // Global duplicate UTR check across ledger
    const existingUtrRow = await this._findOne(this.paymentLedgerModel, { utr: normalizedUtr });
    if (existingUtrRow && existingUtrRow.sessionId !== sessionId) {
      throw new MqrSessionError(
        `UTR "${normalizedUtr}" has already been submitted on another session`,
        "DUPLICATE_UTR",
        409,
        { utr: normalizedUtr }
      );
    }

    const now = this.nowFn();
    const isExpired =
      session.status === "EXPIRED" || now.getTime() > new Date(session.expiresAt).getTime();

    const nextSessionStatus = isExpired ? "LATE_PAYMENT_REVIEW" : "UTR_SUBMITTED";
    const nextPaymentState = isExpired ? "LATE_PAYMENT_REVIEW" : "UTR_SUBMITTED";

    const cleanProofImage =
      typeof proofImage === "string" && proofImage.startsWith("data:image/") && proofImage.length <= 8 * 1024 * 1024
        ? proofImage
        : null;
    const cleanProofMeta = proofMeta && typeof proofMeta === "object" ? proofMeta : null;

    const updatedLedger = await this.paymentLedgerModel.findOneAndUpdate(
      { sessionId, merchantId, paymentState: { $in: ["QR_SHOWN", "EXPIRED"] } },
      {
        $set: {
          utr: normalizedUtr,
          utrSource: String(utrSource || "OPERATOR_MANUAL"),
          ...(cleanProofImage ? { proofImage: cleanProofImage } : {}),
          ...(cleanProofMeta ? { proofMeta: cleanProofMeta } : {}),
          paymentState: nextPaymentState,
          verificationStatus: "UNVERIFIED_UTR_SELF_ATTESTED",
          idempotencyKey: idempotencyKey ? String(idempotencyKey) : null,
          submittedAt: now
        }
      },
      { new: true }
    );
    if (!updatedLedger) {
      throw new MqrSessionError(
        `Session "${sessionId}" already has a UTR recorded`,
        "SESSION_UTR_ALREADY_SUBMITTED",
        409
      );
    }

    // Deferred Static QR usage accounting: only increment account daily usage once payment proof/UTR is actually submitted
    if (session.usageRecorded === false) {
      await this.poolService.recordAccountUsage({
        merchantId,
        accountId: session.accountId,
        amountMinor: session.amountMinor
      });
    }

    await this.sessionModel.findOneAndUpdate(
      { sessionId, merchantId },
      {
        $set: {
          status: nextSessionStatus,
          usageRecorded: true,
          ...(cleanProofImage ? { proofImage: cleanProofImage } : {}),
          ...(cleanProofMeta ? { proofMeta: cleanProofMeta } : {})
        }
      },
      { new: true }
    );
    const ledgerObj =
      updatedLedger && typeof updatedLedger.toObject === "function"
        ? updatedLedger.toObject()
        : updatedLedger;

    if (!isExpired) {
      const merchant = await this._findOne(this.merchantModel, { merchantId });
      await this.commissionService.recordProvisionalAccrual({
        ledgerId: ledgerObj.ledgerId,
        merchantId,
        principalMinor: ledgerObj.amountMinor,
        totalRateBps: merchant?.commissionTotalBps ?? 400,
        garudaShareBps: merchant?.garudaShareBps ?? 200,
        partnerShareBps: merchant?.partnerShareBps ?? 200,
        actorId: operatorId
      });
    }

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId,
        actorType: "OPERATOR",
        actorId: operatorId,
        deviceId: deviceId || session.deviceId,
        action: isExpired ? "UTR_SUBMITTED_LATE_PAYMENT_REVIEW" : "UTR_SUBMITTED",
        entityType: "PAYMENT_LEDGER",
        entityId: ledgerObj.ledgerId,
        oldState: { status: session.status, paymentState: ledger.paymentState },
        newState: {
          status: nextSessionStatus,
          paymentState: nextPaymentState,
          utr: normalizedUtr,
          verificationStatus: "UNVERIFIED_UTR_SELF_ATTESTED"
        }
      });
    }

    return sanitizeForOperator({
      idempotentReplay: false,
      sessionId,
      ledgerId: ledgerObj.ledgerId,
      utr: normalizedUtr,
      status: nextSessionStatus,
      paymentState: nextPaymentState,
      verificationStatus: "UNVERIFIED_UTR_SELF_ATTESTED",
      amountMinor: ledgerObj.amountMinor,
      submittedAt: now.toISOString()
    });
  }

  /**
   * Cancels an unused ACTIVE QR session to free the operator's concurrent slot.
   */
  async cancelSession({ merchantId, operatorId, deviceId, sessionId, reason = "OPERATOR_CANCELLED" }) {
    this._assertNotGloballyPaused();

    const session = await this._findOne(this.sessionModel, { sessionId, merchantId, operatorId });
    if (!session) {
      throw new MqrSessionError(`QR session "${sessionId}" not found`, "SESSION_NOT_FOUND", 404);
    }
    if (session.status === "CANCELLED") {
      return sanitizeForOperator({ sessionId, status: "CANCELLED", idempotentReplay: true });
    }
    if (session.status !== "ACTIVE") {
      throw new MqrSessionError(
        `Cannot cancel session in status "${session.status}"`,
        "SESSION_CANNOT_CANCEL",
        409
      );
    }

    await this.sessionModel.findOneAndUpdate(
      { sessionId, merchantId, operatorId },
      { $set: { status: "CANCELLED" } },
      { new: true }
    );
    await this.paymentLedgerModel.findOneAndUpdate(
      { sessionId, merchantId },
      { $set: { paymentState: "EXPIRED" } },
      { new: true }
    );

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId,
        actorType: "OPERATOR",
        actorId: operatorId,
        deviceId: deviceId || session.deviceId,
        action: "QR_SESSION_CANCELLED",
        entityType: "QR_SESSION",
        entityId: sessionId,
        oldState: { status: "ACTIVE" },
        newState: { status: "CANCELLED", reason }
      });
    }

    return sanitizeForOperator({ sessionId, status: "CANCELLED", idempotentReplay: false });
  }

  async getActiveSessions({ merchantId, operatorId }) {
    const now = this.nowFn();
    const stillActive = await this._expireStaleSessionsForOperator(merchantId, operatorId, now);
    return stillActive.map((s) =>
      sanitizeForOperator({
        sessionId: s.sessionId,
        flowId: s.flowId,
        payerRef: s.payerRef,
        amountMinor: s.amountMinor,
        currency: s.currency,
        txnRef: s.txnRef,
        upiUri: s.upiUri,
        status: s.status,
        expiresAt: s.expiresAt
      })
    );
  }

  async getOperatorLedger({ merchantId, operatorId, limit = 50 }) {
    const rows = await this._findMany(this.paymentLedgerModel, { merchantId, operatorId });
    const sorted = [...(rows || [])].sort((a, b) => {
      const tA = new Date(a.submittedAt || a.createdAt || 0).getTime();
      const tB = new Date(b.submittedAt || b.createdAt || 0).getTime();
      return tB - tA;
    });
    return sorted.slice(0, Number(limit || 50)).map((r) =>
      sanitizeForOperator({
        ledgerId: r.ledgerId,
        sessionId: r.sessionId,
        flowId: r.flowId,
        payerRef: r.payerRef,
        amountMinor: r.amountMinor,
        txnRef: r.txnRef,
        utr: r.utr || null,
        verificationStatus: r.verificationStatus,
        paymentState: r.paymentState,
        submittedAt: r.submittedAt,
        verifiedAt: r.verifiedAt
      })
    );
  }

  /**
   * Reconcile UTR:
   * - BANK_VERIFIED (Manager or Founder): confirms payment & promotes commission to VERIFIED.
   * - REJECTED / DISPUTED by MANAGER: flags DISPUTE_REQUESTED without reversing commission (anti-cheat lock).
   * - REJECTED / DISPUTED by FOUNDER: marks REJECTED/DISPUTED, appends commission REVERSAL, & auto-blacklists.
   */
  async reconcileUtr({
    merchantId,
    ledgerId,
    utr,
    decision,
    actorId = "FOUNDER",
    actorType = "FOUNDER",
    note = ""
  }) {
    const resolvedActorType =
      String(actorType || "FOUNDER").trim().toUpperCase() === "MANAGER" ? "MANAGER" : "FOUNDER";
    const normalizedDecision = String(decision || "").trim().toUpperCase();
    if (!["BANK_VERIFIED", "REJECTED", "DISPUTED"].includes(normalizedDecision)) {
      throw new MqrSessionError(
        `Invalid reconciliation decision "${decision}"`,
        "INVALID_RECONCILE_DECISION",
        400
      );
    }

    const normalizedUtr = String(utr || "").trim();
    if (!ledgerId && (!merchantId || !normalizedUtr)) {
      throw new MqrSessionError(
        "Either ledgerId or both merchantId and utr are required",
        "MISSING_RECONCILE_TARGET",
        400
      );
    }

    const filter = ledgerId
      ? merchantId
        ? { ledgerId, merchantId }
        : { ledgerId }
      : { merchantId, utr: normalizedUtr };
    const ledger = await this._findOne(this.paymentLedgerModel, filter);
    if (!ledger) {
      throw new MqrSessionError("Payment ledger entry not found", "LEDGER_NOT_FOUND", 404);
    }
    if (normalizedDecision === "BANK_VERIFIED" && !ledger.utr) {
      throw new MqrSessionError(
        "Cannot mark BANK_VERIFIED before a UTR has been submitted",
        "UTR_NOT_SUBMITTED",
        409
      );
    }

    const now = this.nowFn();
    const isManagerDisputeRequest =
      resolvedActorType === "MANAGER" && normalizedDecision !== "BANK_VERIFIED";
    const nextVerificationStatus = isManagerDisputeRequest
      ? "DISPUTE_REQUESTED"
      : normalizedDecision;
    const nextPaymentState =
      normalizedDecision === "BANK_VERIFIED"
        ? "CONFIRMED"
        : isManagerDisputeRequest
          ? "DISPUTE_REQUESTED"
          : "DISPUTED";

    const updated = await this.paymentLedgerModel.findOneAndUpdate(
      { ledgerId: ledger.ledgerId },
      {
        $set: {
          verificationStatus: nextVerificationStatus,
          paymentState: nextPaymentState,
          verifiedAt: now,
          verifiedBy: actorId
        }
      },
      { new: true }
    );
    const ledgerObj = updated && typeof updated.toObject === "function" ? updated.toObject() : updated;

    const merchant = await this._findOne(this.merchantModel, { merchantId: ledger.merchantId });

    let commissionEntry = null;
    if (normalizedDecision === "BANK_VERIFIED") {
      commissionEntry = await this.commissionService.promoteToVerified({
        ledgerId: ledger.ledgerId,
        merchantId: ledger.merchantId,
        principalMinor: ledger.amountMinor,
        totalRateBps: merchant?.commissionTotalBps ?? 400,
        garudaShareBps: merchant?.garudaShareBps ?? 200,
        partnerShareBps: merchant?.partnerShareBps ?? 200,
        verifiedBy: actorId
      });
    } else {
      if (!isManagerDisputeRequest) {
        try {
          commissionEntry = await this.commissionService.recordReversal({
            ledgerId: ledger.ledgerId,
            reason: note || normalizedDecision,
            actorId
          });
        } catch (err) {
          if (err.errorCode !== "ACCRUAL_NOT_FOUND") throw err;
        }
      }

      // Auto-populate Global Cross-Merchant Blacklist on DISPUTED / REJECTED / DISPUTE_REQUESTED fraud UTRs
      await this._autoBlacklistIdentifiers({
        payerRef: ledger.payerRef,
        reason: note || `UTR_${nextVerificationStatus}`,
        sourceType: "FRAUD_UTR",
        sourceMerchantId: ledger.merchantId,
        sourceRef: ledger.utr || ledger.ledgerId,
        actorId
      });
    }

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId: ledger.merchantId,
        actorType: resolvedActorType,
        actorId,
        action: isManagerDisputeRequest
          ? "UTR_DISPUTE_REQUESTED"
          : `UTR_RECONCILED_${normalizedDecision}`,
        entityType: "PAYMENT_LEDGER",
        entityId: ledger.ledgerId,
        oldState: {
          verificationStatus: ledger.verificationStatus,
          paymentState: ledger.paymentState
        },
        newState: {
          verificationStatus: nextVerificationStatus,
          paymentState: nextPaymentState,
          requestedDecision: normalizedDecision,
          note
        }
      });
    }

    return {
      ledger: ledgerObj,
      commissionEntry
    };
  }

  /**
   * Founder Admin: Exception & leakage report (QR generated vs verified vs expired without UTR vs late payment).
   */
  async getExceptionsReport({ merchantId }) {
    if (!merchantId) {
      throw new MqrSessionError("merchantId is required", "MERCHANT_REQUIRED", 400);
    }
    const now = this.nowFn();
    const sessions = await this._findMany(this.sessionModel, { merchantId });
    const ledgers = await this._findMany(this.paymentLedgerModel, { merchantId });

    const ledgerBySession = new Map();
    for (const l of ledgers || []) {
      ledgerBySession.set(l.sessionId, l);
    }

    let bankVerifiedCount = 0;
    let utrSubmittedUnverifiedCount = 0;
    let expiredWithoutUtrCount = 0;
    let latePaymentReviewCount = 0;
    let disputedOrRejectedCount = 0;
    let cancelledCount = 0;
    let activeOpenCount = 0;

    const latePaymentReviewItems = [];
    const expiredWithoutUtrItems = [];

    for (const s of sessions || []) {
      const l = ledgerBySession.get(s.sessionId);
      const isTimeExpired = s.status === "ACTIVE" && new Date(s.expiresAt).getTime() <= now.getTime();

      if (l?.verificationStatus === "BANK_VERIFIED") {
        bankVerifiedCount++;
      } else if (
        l?.verificationStatus === "REJECTED" ||
        l?.verificationStatus === "DISPUTED" ||
        l?.verificationStatus === "DISPUTE_REQUESTED"
      ) {
        disputedOrRejectedCount++;
      } else if (s.status === "LATE_PAYMENT_REVIEW" || l?.paymentState === "LATE_PAYMENT_REVIEW") {
        latePaymentReviewCount++;
        latePaymentReviewItems.push({
          sessionId: s.sessionId,
          ledgerId: l?.ledgerId || null,
          utr: l?.utr || null,
          amountMinor: s.amountMinor,
          operatorId: s.operatorId,
          expiresAt: s.expiresAt
        });
      } else if (s.status === "UTR_SUBMITTED") {
        utrSubmittedUnverifiedCount++;
      } else if (s.status === "CANCELLED") {
        cancelledCount++;
      } else if (s.status === "EXPIRED" || isTimeExpired) {
        expiredWithoutUtrCount++;
        expiredWithoutUtrItems.push({
          sessionId: s.sessionId,
          ledgerId: l?.ledgerId || null,
          amountMinor: s.amountMinor,
          operatorId: s.operatorId,
          expiresAt: s.expiresAt
        });
      } else if (s.status === "ACTIVE") {
        activeOpenCount++;
      }
    }

    return {
      merchantId,
      totalQrGenerated: (sessions || []).length,
      bankVerifiedCount,
      utrSubmittedUnverifiedCount,
      expiredWithoutUtrCount,
      latePaymentReviewCount,
      disputedOrRejectedCount,
      cancelledCount,
      activeOpenCount,
      latePaymentReviewItems,
      expiredWithoutUtrItems
    };
  }

  async addToGlobalBlacklist({
    identifier,
    identifierType = "PAYER_REF",
    reason = "",
    sourceType = "ADMIN_MANUAL",
    sourceMerchantId = "",
    sourceRef = "",
    actorId = "SYSTEM"
  }) {
    if (!this.globalBlacklistModel) return null;
    const upperType = String(identifierType || "PAYER_REF").trim().toUpperCase();
    if (!["PAYER_VPA", "PHONE", "PAYER_REF", "UPI_ID"].includes(upperType)) {
      throw new MqrSessionError(
        `Invalid identifierType "${identifierType}"`,
        "INVALID_BLACKLIST_TYPE",
        400
      );
    }
    const identifierHash = hashBlacklistIdentifier(identifier, upperType);
    if (!identifierHash) {
      throw new MqrSessionError("Valid identifier is required", "INVALID_BLACKLIST_IDENTIFIER", 400);
    }
    const maskedHint = maskBlacklistIdentifier(identifier, upperType);
    const now = this.nowFn();

    const existing = await this._findOne(this.globalBlacklistModel, {
      identifierType: upperType,
      identifierHash
    });
    if (existing) {
      if (existing.status === "ACTIVE") return existing;
      const updated = await this.globalBlacklistModel.findOneAndUpdate(
        { blacklistId: existing.blacklistId },
        {
          $set: {
            status: "ACTIVE",
            reason: reason || existing.reason || "",
            sourceType,
            sourceMerchantId,
            sourceRef,
            blockedBy: actorId,
            blockedAt: now,
            unblockedBy: null,
            unblockedAt: null,
            unblockReason: ""
          }
        },
        { new: true }
      );
      return updated && typeof updated.toObject === "function" ? updated.toObject() : updated;
    }

    const doc = {
      blacklistId: `mqrbl_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`,
      identifierType: upperType,
      identifierHash,
      maskedHint,
      reason: String(reason || ""),
      sourceType,
      sourceMerchantId: String(sourceMerchantId || ""),
      sourceRef: String(sourceRef || ""),
      status: "ACTIVE",
      blockedBy: actorId,
      blockedAt: now,
      unblockedBy: null,
      unblockedAt: null,
      unblockReason: ""
    };
    const created = await this.globalBlacklistModel.create(doc);
    return created && typeof created.toObject === "function" ? created.toObject() : created;
  }

  async _autoBlacklistIdentifiers({
    payerRef = "",
    payerVpa = "",
    phone = "",
    reason = "",
    sourceType = "FRAUD_UTR",
    sourceMerchantId = "",
    sourceRef = "",
    actorId = "SYSTEM"
  }) {
    if (!this.globalBlacklistModel) return [];
    const targets = [];
    const seen = new Set();
    const queue = (val, t) => {
      const h = hashBlacklistIdentifier(val, t);
      if (!h) return;
      const k = `${t}:${h}`;
      if (seen.has(k)) return;
      seen.add(k);
      targets.push({ identifier: val, identifierType: t });
    };

    if (payerRef) {
      queue(payerRef, "PAYER_REF");
      if (String(payerRef).includes("@")) queue(payerRef, "PAYER_VPA");
      const digits = String(payerRef).replace(/\D/g, "");
      if (digits.length >= 10) queue(digits, "PHONE");
    }
    if (payerVpa) queue(payerVpa, "PAYER_VPA");
    if (phone) queue(phone, "PHONE");

    const results = [];
    for (const item of targets) {
      try {
        const entry = await this.addToGlobalBlacklist({
          ...item,
          reason,
          sourceType,
          sourceMerchantId,
          sourceRef,
          actorId
        });
        if (entry) results.push(entry);
      } catch {
        // Ignore individual duplicate race errors
      }
    }
    return results;
  }

  /**
   * Founder Admin: Log I4C/bank lien/dispute in MqrComplaintExposure & auto-quarantine linked account.
   */
  async logComplaintExposure({
    merchantId,
    accountId,
    ledgerId = null,
    utr = null,
    payerRef = "",
    payerVpa = "",
    phone = "",
    sourceAuthority,
    complaintRef,
    disputedAmountMinor = 0,
    reportedLienMinor = 0,
    reportedFrozenMinor = 0,
    freezeStatus = "QUARANTINED",
    rawNoticePayload = {},
    actorId = "FOUNDER"
  }) {
    if (!merchantId || !accountId || !sourceAuthority || !complaintRef) {
      throw new MqrSessionError(
        "merchantId, accountId, sourceAuthority, and complaintRef are required",
        "MISSING_EXPOSURE_FIELDS",
        400
      );
    }

    const exposureId = `mqrexp_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const doc = {
      exposureId,
      merchantId,
      accountId,
      ledgerId,
      utr,
      sourceAuthority,
      complaintRef,
      disputedAmountMinor: Number(disputedAmountMinor || 0),
      reportedLienMinor: Number(reportedLienMinor || 0),
      reportedFrozenMinor: Number(reportedFrozenMinor || 0),
      freezeStatus,
      bsaEvidenceCaseId: null,
      rawNoticePayload
    };

    const created = await this.exposureModel.create(doc);
    const exposureObj = typeof created.toObject === "function" ? created.toObject() : created;

    const quarantinedAccount = await this.accountModel.findOneAndUpdate(
      { merchantId, accountId },
      {
        $set: {
          healthStatus: "QUARANTINED_I4C",
          quarantineReason: `${sourceAuthority}:${complaintRef}`
        }
      },
      { new: true }
    );

    let linkedPayerRef = payerRef || rawNoticePayload?.payerRef || "";
    if (!linkedPayerRef && ledgerId) {
      const linkedLedger = await this._findOne(this.paymentLedgerModel, { merchantId, ledgerId });
      if (linkedLedger?.payerRef) linkedPayerRef = linkedLedger.payerRef;
    }
    if (!linkedPayerRef && utr) {
      const linkedLedger = await this._findOne(this.paymentLedgerModel, {
        merchantId,
        utr: String(utr).trim()
      });
      if (linkedLedger?.payerRef) linkedPayerRef = linkedLedger.payerRef;
    }
    await this._autoBlacklistIdentifiers({
      payerRef: linkedPayerRef,
      payerVpa: payerVpa || rawNoticePayload?.payerVpa || "",
      phone: phone || rawNoticePayload?.phone || "",
      reason: `${sourceAuthority}:${complaintRef}`,
      sourceType: "I4C_EXPOSURE",
      sourceMerchantId: merchantId,
      sourceRef: complaintRef,
      actorId
    });

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId,
        actorType: "FOUNDER",
        actorId,
        action: "COMPLAINT_EXPOSURE_QUARANTINE",
        entityType: "COLLECTION_ACCOUNT",
        entityId: accountId,
        oldState: null,
        newState: {
          exposureId,
          sourceAuthority,
          complaintRef,
          freezeStatus,
          healthStatus: "QUARANTINED_I4C"
        }
      });
    }

    return {
      exposure: exposureObj,
      account:
        quarantinedAccount && typeof quarantinedAccount.toObject === "function"
          ? quarantinedAccount.toObject()
          : quarantinedAccount
    };
  }

  /**
   * Founder Admin: 1-click BSA Section 63 JSON evidence bundle export.
   */
  async exportBsaEvidence({
    merchantId,
    exposureId = null,
    ledgerId = null,
    custodianName,
    technicalExpertName
  }) {
    if (!merchantId) {
      throw new MqrSessionError("merchantId is required", "MERCHANT_REQUIRED", 400);
    }
    if (!this.auditService) {
      throw new MqrSessionError("Audit service not configured", "AUDIT_SERVICE_MISSING", 500);
    }

    let exposure = null;
    if (exposureId) {
      exposure = await this._findOne(this.exposureModel, { merchantId, exposureId });
    } else {
      const exposures = await this._findMany(this.exposureModel, { merchantId });
      exposure = exposures && exposures.length > 0 ? exposures[exposures.length - 1] : null;
    }

    const resolvedLedgerId = ledgerId || exposure?.ledgerId || null;
    const paymentLedger = resolvedLedgerId
      ? await this._findOne(this.paymentLedgerModel, { merchantId, ledgerId: resolvedLedgerId })
      : null;

    const qrSession = paymentLedger?.sessionId
      ? await this._findOne(this.sessionModel, { merchantId, sessionId: paymentLedger.sessionId })
      : null;

    const resolvedAccountId =
      paymentLedger?.accountId || exposure?.accountId || qrSession?.accountId || null;
    const collectionAccount = resolvedAccountId
      ? await this._findOne(this.accountModel, { merchantId, accountId: resolvedAccountId })
      : null;

    return this.auditService.buildBsaSection63EvidenceBundle({
      merchantId,
      exposure,
      paymentLedger,
      qrSession,
      collectionAccount,
      custodianName,
      technicalExpertName
    });
  }
}

module.exports = {
  MqrSessionService,
  MqrSessionError,
  sanitizeForOperator,
  buildUpiUri,
  buildStaticUpiUri,
  FORBIDDEN_OPERATOR_KEYS
};
