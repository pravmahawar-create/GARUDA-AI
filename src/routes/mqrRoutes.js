/**
 * 🦅 GARUDA OS — DYNAMIC MQR + ANTI-FREEZE TRANSACTION MANAGEMENT ROUTES
 * Mounted at `/api/mqr` in `src/app.js`.
 *
 * Security & Privacy Invariants:
 * - Operator endpoints (`/operator/*`, `/qr/*`) NEVER expose commission bps, splits,
 *   `commission_ledger`, or internal pool thresholds.
 * - Admin endpoints (`/admin/*`) are strictly gated by `requireFounderContext`.
 */

const crypto = require("crypto");
const express = require("express");
const { computeBpsFeeMinor } = require("../fintech/persistenceRepository");
const { requireFounderContext: defaultRequireFounderContext } = require("../middleware/founderAuthHelper");
const {
  getIstDateKey,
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
  MqrSystemState
} = require("../mqr/models");
const { MqrAuditService } = require("../mqr/mqrAuditService");
const { MqrPoolService } = require("../mqr/mqrPoolService");
const { MqrCommissionService } = require("../mqr/mqrCommissionService");
const { MqrAuthService, hashPin } = require("../mqr/mqrAuthService");
const { MqrSessionService, sanitizeForOperator } = require("../mqr/mqrSessionService");
const { extractPaymentProofFromImage } = require("../mqr/mqrProofService");
const { askManagerAgent } = require("../mqr/mqrAgentService");

function createInMemoryFallbackModel() {
  const docs = [];
  function matches(doc, filter = {}) {
    return Object.entries(filter).every(([k, v]) => {
      if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) {
        if ("$ne" in v) return doc[k] !== v.$ne;
        if ("$in" in v) return v.$in.includes(doc[k]);
        if ("$nin" in v) return !v.$nin.includes(doc[k]);
      }
      return doc[k] === v;
    });
  }
  function makeQuery(result) {
    let sortSpec = null;
    let limitCount = null;
    const q = {
      sort(spec) { sortSpec = spec; return q; },
      limit(n) { limitCount = n; return q; },
      async lean() {
        let out = Array.isArray(result) ? result.map((d) => ({ ...d })) : result ? { ...result } : null;
        if (Array.isArray(out) && sortSpec) {
          const [[field, dir]] = Object.entries(sortSpec);
          out.sort((a, b) => (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0) * dir);
        }
        if (Array.isArray(out) && limitCount !== null) out = out.slice(0, limitCount);
        return out;
      },
      then(resolve, reject) { return q.lean().then(resolve, reject); }
    };
    return q;
  }
  return {
    _docs: docs,
    find(filter = {}) { return makeQuery(docs.filter((d) => matches(d, filter))); },
    findOne(filter = {}) { return makeQuery(docs.find((d) => matches(d, filter)) || null); },
    async create(doc) { const copy = { ...doc, createdAt: doc.createdAt || new Date() }; docs.push(copy); return { ...copy }; },
    async findOneAndUpdate(filter, update = {}, options = {}) {
      const idx = docs.findIndex((d) => matches(d, filter));
      if (idx === -1) {
        if (!options.upsert) return null;
        const created = { ...filter, ...(update.$set || {}), createdAt: new Date() };
        docs.push(created);
        return { ...created };
      }
      const target = docs[idx];
      if (update.$set) Object.assign(target, update.$set);
      return options.new ? { ...target } : target;
    }
  };
}

function handleMqrError(res, err) {
  const status = err?.httpStatus || (err?.code === 11000 ? 409 : 500);
  return res.status(status).json({
    success: false,
    error: err?.errorCode || (err?.code === 11000 ? "DUPLICATE_RESOURCE" : "MQR_INTERNAL_ERROR"),
    message: err?.message || "Unexpected MQR error",
    ...(err?.details && Object.keys(err.details).length > 0 ? { details: err.details } : {})
  });
}

function createMqrRouter(deps = {}) {
  const router = express.Router();

  const nowFn = typeof deps.nowFn === "function" ? deps.nowFn : () => new Date();
  const killSwitchState = deps.killSwitchState || { globalPaused: false, reason: null, updatedAt: null };
  const requireFounderContext = deps.requireFounderContext || defaultRequireFounderContext;

  const hasCustomModels = Boolean(deps.merchantModel);
  const merchantModel = deps.merchantModel || MqrMerchant;
  const operatorModel = deps.operatorModel || MqrOperator;
  const deviceModel = deps.deviceModel || MqrDevice;
  const flowModel = deps.flowModel || MqrBusinessFlow;
  const accountModel = deps.accountModel || MqrCollectionAccount;
  const sessionModel = deps.sessionModel || MqrQrSession;
  const paymentLedgerModel = deps.paymentLedgerModel || MqrPaymentLedger;
  const exposureModel = deps.exposureModel || MqrComplaintExposure;
  const commissionModel = deps.commissionModel || MqrCommissionLedger;
  const auditModel = deps.auditModel || MqrAuditLog;
  const teamLeadModel = deps.teamLeadModel || (hasCustomModels ? createInMemoryFallbackModel() : MqrTeamLead);
  const clientDirectoryModel =
    deps.clientDirectoryModel || (hasCustomModels ? createInMemoryFallbackModel() : MqrClientDirectory);
  const globalBlacklistModel =
    deps.globalBlacklistModel || (hasCustomModels ? createInMemoryFallbackModel() : MqrGlobalBlacklist);
  const systemStateModel =
    deps.systemStateModel || (hasCustomModels ? createInMemoryFallbackModel() : MqrSystemState);

  let globalKillSwitchHydrated = Boolean(hasCustomModels || deps.killSwitchState);
  async function ensureGlobalKillSwitchHydrated() {
    if (globalKillSwitchHydrated) return;
    globalKillSwitchHydrated = true;
    try {
      const saved = await findOne(systemStateModel, { key: "GLOBAL_KILL_SWITCH" });
      if (saved && typeof saved.globalPaused === "boolean") {
        killSwitchState.globalPaused = saved.globalPaused;
        killSwitchState.reason = saved.reason || null;
        killSwitchState.updatedAt = saved.updatedAt || null;
      }
    } catch {
      // Ignore DB read errors during early boot
    }
  }

  const auditService =
    deps.auditService || new MqrAuditService({ auditModel, nowFn });

  const poolService =
    deps.poolService ||
    new MqrPoolService({
      merchantModel,
      accountModel,
      exposureModel,
      globalBlacklistModel,
      clientDirectoryModel,
      paymentLedgerModel,
      auditService,
      nowFn
    });

  const commissionService =
    deps.commissionService ||
    new MqrCommissionService({
      commissionModel,
      auditService
    });

  const authService =
    deps.authService ||
    new MqrAuthService({
      merchantModel,
      operatorModel,
      deviceModel,
      auditService,
      killSwitchState,
      jwtSecret: deps.jwtSecret,
      jwtTtlSeconds: deps.jwtTtlSeconds,
      nowFn
    });

  const sessionService =
    deps.sessionService ||
    new MqrSessionService({
      merchantModel,
      operatorModel,
      deviceModel,
      flowModel,
      accountModel,
      sessionModel,
      paymentLedgerModel,
      exposureModel,
      globalBlacklistModel,
      clientDirectoryModel,
      commissionService,
      poolService,
      auditService,
      killSwitchState,
      nowFn
    });

  const requireOperatorAuth = authService.requireOperatorAuth();
  const requireManagerAuth = authService.requireManagerAuth();

  // Security & anti-caching headers on all MQR API responses + lazy global kill-switch hydration
  router.use(async (_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Cache-Control", "no-store");
    await ensureGlobalKillSwitchHydrated();
    next();
  });

  async function findOne(model, filter) {
    const q = model.findOne(filter);
    return typeof q?.lean === "function" ? await q.lean() : await q;
  }

  async function findMany(model, filter) {
    const q = model.find(filter);
    return typeof q?.lean === "function" ? await q.lean() : await q;
  }

  // =========================================================================
  // 1. OPERATOR & DEVICE AUTHENTICATION ENDPOINTS
  // =========================================================================

  router.post("/operator/device/register", async (req, res) => {
    try {
      const device = await authService.registerDevice(req.body || {});
      return res.status(201).json({ success: true, device: sanitizeForOperator(device) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/operator/device/challenge", async (req, res) => {
    try {
      const challenge = await authService.issueDeviceChallenge(req.body || {});
      return res.json({ success: true, ...sanitizeForOperator(challenge) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/operator/login", async (req, res) => {
    try {
      const session = await authService.loginOperator(req.body || {});
      return res.json({ success: true, ...sanitizeForOperator(session) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/operator/bootstrap", requireOperatorAuth, async (req, res) => {
    try {
      const { merchant, operator, device } = req.mqrOperatorContext;
      const flows = await findMany(flowModel, {
        merchantId: merchant.merchantId,
        status: "ACTIVE"
      });

      const maxConcurrentSessions = Number(
        operator.maxConcurrentSessionsOverride ?? merchant.maxConcurrentSessionsPerOperator ?? 3
      );
      let teamLeadName = "";
      if (operator.teamLeadId) {
        const tl = await findOne(teamLeadModel, {
          merchantId: merchant.merchantId,
          teamLeadId: operator.teamLeadId
        });
        if (tl?.name) teamLeadName = tl.name;
      }

      return res.json({
        success: true,
        merchant: sanitizeForOperator({
          merchantId: merchant.merchantId,
          legalName: merchant.legalName,
          whiteLabelConfig: merchant.whiteLabelConfig || {},
          operatorAppDownloadUrl:
            merchant.operatorAppDownloadUrl ||
            merchant.whiteLabelConfig?.operatorAppDownloadUrl ||
            "",
          sessionTtlSeconds: Number(merchant.sessionTtlSeconds || 86400),
          maxConcurrentSessions
        }),
        operator: sanitizeForOperator({
          operatorId: operator.operatorId,
          name: operator.name,
          status: operator.status,
          teamLeadId: operator.teamLeadId || "",
          teamLeadName,
          boundWhatsappNumber: operator.boundWhatsappNumber || ""
        }),
        device: sanitizeForOperator({
          deviceId: device.deviceId,
          bindStatus: device.bindStatus
        }),
        businessFlows: (flows || []).map((f) =>
          sanitizeForOperator({
            flowId: f.flowId,
            flowName: f.flowName,
            flowType: f.flowType,
            allowedMinMinor: f.allowedMinMinor,
            allowedMaxMinor: f.allowedMaxMinor,
            requireCustomerRef: Boolean(f.requireCustomerRef),
            status: f.status
          })
        ),
        killSwitchStatus: {
          serviceHold: Boolean(
            merchant.founderLocked || merchant.serviceHold || killSwitchState.globalPaused
          ),
          serviceHoldReason:
            merchant.founderLocked || merchant.serviceHold || killSwitchState.globalPaused
              ? "System Maintenance"
              : null,
          merchantPaused: Boolean(merchant.killSwitchPaused),
          operatorActive: operator.status === "ACTIVE",
          deviceBound: device.bindStatus === "BOUND"
        }
      });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  // =========================================================================
  // 2. OPERATOR QR SESSION & UTR LIFECYCLE ENDPOINTS
  // =========================================================================

  router.post("/qr/generate", requireOperatorAuth, async (req, res) => {
    try {
      const { claims } = req.mqrOperatorContext;
      const { flowId, amountMinor, payerRef, payerVpa, phone } = req.body || {};
      const session = await sessionService.generateQrSession({
        merchantId: claims.merchantId,
        operatorId: claims.operatorId,
        deviceId: claims.deviceId,
        flowId,
        amountMinor,
        payerRef,
        payerVpa,
        phone
      });
      return res.status(201).json({ success: true, session: sanitizeForOperator(session) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/qr/sessions/active", requireOperatorAuth, async (req, res) => {
    try {
      const { claims } = req.mqrOperatorContext;
      const sessions = await sessionService.getActiveSessions({
        merchantId: claims.merchantId,
        operatorId: claims.operatorId
      });
      return res.json({ success: true, sessions: sanitizeForOperator(sessions) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/qr/:sessionId/utr", requireOperatorAuth, async (req, res) => {
    try {
      const { claims } = req.mqrOperatorContext;
      const { utr, idempotencyKey, utrSource } = req.body || {};
      const result = await sessionService.submitUtr({
        merchantId: claims.merchantId,
        operatorId: claims.operatorId,
        deviceId: claims.deviceId,
        sessionId: req.params.sessionId,
        utr,
        idempotencyKey,
        utrSource
      });
      return res.json({ success: true, result: sanitizeForOperator(result) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/qr/:sessionId/cancel", requireOperatorAuth, async (req, res) => {
    try {
      const { claims } = req.mqrOperatorContext;
      const result = await sessionService.cancelSession({
        merchantId: claims.merchantId,
        operatorId: claims.operatorId,
        deviceId: claims.deviceId,
        sessionId: req.params.sessionId,
        reason: req.body?.reason
      });
      return res.json({ success: true, result: sanitizeForOperator(result) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/operator/ledger", requireOperatorAuth, async (req, res) => {
    try {
      const { claims } = req.mqrOperatorContext;
      const entries = await sessionService.getOperatorLedger({
        merchantId: claims.merchantId,
        operatorId: claims.operatorId,
        limit: req.query?.limit
      });
      return res.json({ success: true, entries: sanitizeForOperator(entries) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/operator/clients", requireOperatorAuth, async (req, res) => {
    try {
      const { claims, operator } = req.mqrOperatorContext;
      const allActive = await findMany(clientDirectoryModel, {
        merchantId: claims.merchantId,
        status: "ACTIVE"
      });
      const visible = (allActive || []).filter(
        (c) =>
          c.operatorId === claims.operatorId ||
          (operator.teamLeadId && c.teamLeadId === operator.teamLeadId)
      );
      return res.json({ success: true, clients: sanitizeForOperator(visible) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/operator/clients", requireOperatorAuth, async (req, res) => {
    try {
      const { claims, operator } = req.mqrOperatorContext;
      const body = req.body || {};
      const clientName = String(body.clientName || "").trim();
      const whatsappNumber = String(body.whatsappNumber || "").replace(/\D/g, "");
      if (!clientName || whatsappNumber.length < 10) {
        return res.status(400).json({
          success: false,
          error: "INVALID_CLIENT_FIELDS",
          message: "clientName and a valid 10+ digit whatsappNumber are required"
        });
      }
      const clientId = `cli_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const payerRef = String(body.payerRef || whatsappNumber).trim();
      const created = await clientDirectoryModel.create({
        clientId,
        merchantId: claims.merchantId,
        operatorId: body.sharedWithTeam ? "" : claims.operatorId,
        teamLeadId: operator.teamLeadId || "",
        clientName,
        whatsappNumber,
        payerRef,
        notes: String(body.notes || "").trim(),
        status: "ACTIVE"
      });
      const cliObj = typeof created?.toObject === "function" ? created.toObject() : created;
      await auditService.logEvent({
        merchantId: claims.merchantId,
        actorType: "OPERATOR",
        actorId: claims.operatorId,
        deviceId: claims.deviceId,
        action: "CLIENT_DIRECTORY_ADDED",
        entityType: "CLIENT_DIRECTORY",
        entityId: clientId,
        oldState: null,
        newState: { clientName, whatsappNumber, payerRef, teamLeadId: cliObj.teamLeadId }
      });
      return res.status(201).json({ success: true, client: sanitizeForOperator(cliObj) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.delete("/operator/clients/:clientId", requireOperatorAuth, async (req, res) => {
    try {
      const { claims, operator } = req.mqrOperatorContext;
      const existing = await findOne(clientDirectoryModel, {
        clientId: req.params.clientId,
        merchantId: claims.merchantId
      });
      if (!existing) {
        return res.status(404).json({ success: false, error: "CLIENT_NOT_FOUND" });
      }
      const canAccess =
        existing.operatorId === claims.operatorId ||
        (operator.teamLeadId && existing.teamLeadId === operator.teamLeadId);
      if (!canAccess) {
        return res.status(403).json({ success: false, error: "CLIENT_FORBIDDEN" });
      }
      const updated = await clientDirectoryModel.findOneAndUpdate(
        { clientId: req.params.clientId, merchantId: claims.merchantId },
        { $set: { status: "ARCHIVED" } },
        { new: true }
      );
      return res.json({ success: true, client: sanitizeForOperator(updated) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/qr/:sessionId/share-log", requireOperatorAuth, async (req, res) => {
    try {
      const { claims, operator } = req.mqrOperatorContext;
      const session = await findOne(sessionModel, {
        sessionId: req.params.sessionId,
        merchantId: claims.merchantId
      });
      if (!session) {
        return res.status(404).json({ success: false, error: "SESSION_NOT_FOUND" });
      }
      if (session.operatorId !== claims.operatorId) {
        return res.status(403).json({ success: false, error: "SESSION_FORBIDDEN" });
      }
      const body = req.body || {};
      const channel = String(body.channel || "WHATSAPP").trim().toUpperCase();
      const recipientWhatsapp = String(body.recipientWhatsapp || "").replace(/\D/g, "");
      const clientId = body.clientId ? String(body.clientId) : null;
      const clientName = String(body.clientName || "").trim();

      await auditService.logEvent({
        merchantId: claims.merchantId,
        actorType: "OPERATOR",
        actorId: claims.operatorId,
        deviceId: claims.deviceId,
        action: "QR_SHARED",
        entityType: "QR_SESSION",
        entityId: session.sessionId,
        oldState: null,
        newState: {
          channel,
          clientId,
          clientName,
          recipientWhatsapp,
          boundWhatsappNumber: operator.boundWhatsappNumber || "",
          teamLeadId: operator.teamLeadId || "",
          amountMinor: session.amountMinor
        }
      });

      return res.json({
        success: true,
        logged: true,
        sessionId: session.sessionId,
        channel,
        boundWhatsappNumber: operator.boundWhatsappNumber || ""
      });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  // =========================================================================
  // 2B. MERCHANT MANAGER ENDPOINTS (PANDEY JI PANEL — MERCHANT-SCOPED, NO COMMISSION LEAKAGE)
  // =========================================================================

  router.post("/manager/login", async (req, res) => {
    try {
      const session = await authService.loginManager(req.body || {});
      return res.json({ success: true, ...sanitizeForOperator(session) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/manager/overview", requireManagerAuth, async (req, res) => {
    try {
      const { claims, merchant } = req.mqrManagerContext;
      const merchantId = claims.merchantId;
      const [accounts, operators, devices, sessions, ledger, teamLeads] = await Promise.all([
        findMany(accountModel, { merchantId }),
        findMany(operatorModel, { merchantId }),
        findMany(deviceModel, { merchantId }),
        findMany(sessionModel, { merchantId, status: { $in: ["ACTIVE", "QR_ISSUED", "UTR_SUBMITTED"] } }),
        findMany(paymentLedgerModel, { merchantId }),
        findMany(teamLeadModel, { merchantId })
      ]);

      const todayKey = getIstDateKey(nowFn());
      let todayVerifiedMinor = 0;
      let totalVerifiedVolumeMinor = 0;
      let pendingUtrCount = 0;
      let lateReviewCount = 0;
      for (const row of ledger || []) {
        const state = row.paymentState || row.verificationStatus;
        if (row.verificationStatus === "BANK_VERIFIED" || state === "CONFIRMED" || state === "BANK_VERIFIED") {
          const amt = Number(row.amountMinor || 0);
          totalVerifiedVolumeMinor += amt;
          const ts = row.verifiedAt || row.submittedAt;
          if (!ts || getIstDateKey(ts) === todayKey) {
            todayVerifiedMinor += amt;
          }
        } else if (state === "UTR_SUBMITTED") {
          pendingUtrCount++;
        } else if (state === "LATE_PAYMENT_REVIEW") {
          lateReviewCount++;
        }
      }

      const PLATFORM_FEE_BPS = 400;
      const totalPayableFeeMinor =
        totalVerifiedVolumeMinor > 0 ? computeBpsFeeMinor(totalVerifiedVolumeMinor, PLATFORM_FEE_BPS) : 0;
      const todayPayableFeeMinor =
        todayVerifiedMinor > 0 ? computeBpsFeeMinor(todayVerifiedMinor, PLATFORM_FEE_BPS) : 0;

      const poolSummary = { total: 0, active: 0, warning80: 0, blocked100: 0, paused: 0, quarantined: 0, sweepOutRequiredCount: 0 };
      const sweepOutAlerts = [];
      const evaluatedAccounts = [];
      for (const acc of accounts || []) {
        poolSummary.total++;
        const evalRes = poolService.evaluateAccountHealth(acc, nowFn());
        const st = evalRes.healthStatus || evalRes.effectiveHealthStatus || acc.healthStatus;
        evaluatedAccounts.push({ acc, evalRes, st });
        if (st === "ACTIVE") poolSummary.active++;
        else if (st === "WARNING_80") poolSummary.warning80++;
        else if (st === "BLOCKED_100") poolSummary.blocked100++;
        else if (st === "QUARANTINED_I4C") poolSummary.quarantined++;
        else poolSummary.paused++;

        if (evalRes.sweepOutRecommended) {
          poolSummary.sweepOutRequiredCount++;
          sweepOutAlerts.push({
            accountId: acc.accountId,
            upiId: acc.upiId,
            payeeName: acc.payeeName,
            bankName: acc.bankName || "",
            accountLast4: acc.accountLast4 || "",
            vpaTier: acc.vpaTier || "ALL",
            healthStatus: st,
            dailyPct: evalRes.dailyPct,
            txPct: evalRes.txPct,
            unsweptMinor: evalRes.unsweptMinor,
            sweepThresholdMinor: evalRes.sweepThresholdMinor,
            sweepOutReason: evalRes.sweepOutReason,
            lastSweptAt: acc.lastSweptAt || null
          });
        }
      }
      sweepOutAlerts.sort((a, b) => {
        const rank = (s) => (s === "BLOCKED_100" ? 2 : s === "WARNING_80" ? 1 : 0);
        const rDiff = rank(b.healthStatus) - rank(a.healthStatus);
        if (rDiff !== 0) return rDiff;
        return Number(b.unsweptMinor || 0) - Number(a.unsweptMinor || 0);
      });

      const activeCandidates = evaluatedAccounts
        .filter((x) => x.st === "ACTIVE" || x.st === "WARNING_80")
        .sort((a, b) => (a.evalRes.dailyPct || 0) - (b.evalRes.dailyPct || 0));
      const nextActiveAcc = activeCandidates[0]?.acc || null;

      const rotationAlerts = evaluatedAccounts
        .filter((x) => x.st === "BLOCKED_100")
        .map(({ acc, evalRes }) => {
          const txExhausted = Number(acc.txCountToday || 0) >= Number(acc.txCountLimit || 50);
          const upiLabel = acc.upiId || acc.payeeName || acc.accountId;
          const nextLabel = nextActiveAcc ? (nextActiveAcc.upiId || nextActiveAcc.payeeName || nextActiveAcc.accountId) : null;
          return {
            accountId: acc.accountId,
            upiId: acc.upiId,
            payeeName: acc.payeeName,
            bankName: acc.bankName || "",
            reason: txExhausted ? "TX_COUNT_LIMIT_HIT" : "DAILY_LIMIT_HIT",
            dailyPct: evalRes.dailyPct,
            txPct: evalRes.txPct,
            dailyUsedMinor: Number(acc.dailyUsedMinor || 0),
            dailyLimitMinor: Number(acc.dailyLimitMinor || 0),
            txCountToday: Number(acc.txCountToday || 0),
            txCountLimit: Number(acc.txCountLimit || 0),
            rotatedToAccountId: nextActiveAcc?.accountId || null,
            rotatedToUpiId: nextActiveAcc?.upiId || null,
            rotatedToPayeeName: nextActiveAcc?.payeeName || null,
            message: nextLabel
              ? `${upiLabel} ki aaj ki limit hit ho gayi hai — auto-rotated to ${nextLabel}`
              : `${upiLabel} ki aaj ki limit hit ho gayi hai (no backup UPI active)`
          };
        });

      return res.json({
        success: true,
        merchant: sanitizeForOperator({
          merchantId: merchant.merchantId,
          legalName: merchant.legalName,
          whiteLabelConfig: merchant.whiteLabelConfig || {},
          operatorAppDownloadUrl:
            merchant.operatorAppDownloadUrl ||
            merchant.whiteLabelConfig?.operatorAppDownloadUrl ||
            "",
          killSwitchPaused: Boolean(merchant.killSwitchPaused),
          serviceHold: Boolean(merchant.founderLocked || merchant.serviceHold),
          sessionTtlSeconds: Number(merchant.sessionTtlSeconds || 86400),
          managerId: merchant.managerId,
          managerName: merchant.managerName
        }),
        kpis: {
          todayVerifiedMinor,
          totalVerifiedVolumeMinor,
          pendingUtrCount,
          lateReviewCount,
          activeSessionCount: (sessions || []).length,
          activeOperators: (operators || []).filter((o) => o.status === "ACTIVE").length,
          totalOperators: (operators || []).length,
          teamLeadCount: (teamLeads || []).filter((t) => t.status === "ACTIVE").length,
          pendingDevices: (devices || []).filter((d) => d.bindStatus === "PENDING_APPROVAL").length,
          boundDevices: (devices || []).filter((d) => d.bindStatus === "BOUND").length
        },
        platformFees: {
          rateBps: PLATFORM_FEE_BPS,
          ratePercent: 4,
          totalVerifiedVolumeMinor,
          totalPayableFeeMinor,
          todayVerifiedVolumeMinor: todayVerifiedMinor,
          todayPayableFeeMinor
        },
        poolSummary,
        sweepOutAlerts,
        rotationAlerts
      });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/manager/team-leads", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const leads = await findMany(teamLeadModel, { merchantId: claims.merchantId });
      return res.json({ success: true, teamLeads: sanitizeForOperator(leads || []) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/manager/team-leads", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const body = req.body || {};
      const name = String(body.name || "").trim();
      if (!name) {
        return res.status(400).json({
          success: false,
          error: "MISSING_TEAM_LEAD_NAME",
          message: "name is required"
        });
      }
      const teamLeadId =
        String(body.teamLeadId || "").trim() ||
        `tl_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const created = await teamLeadModel.create({
        teamLeadId,
        merchantId: claims.merchantId,
        name,
        phone: String(body.phone || "").trim(),
        whatsappNumber: String(body.whatsappNumber || body.phone || "").replace(/\D/g, ""),
        status: body.status || "ACTIVE"
      });
      const tlObj = typeof created?.toObject === "function" ? created.toObject() : created;
      await auditService.logEvent({
        merchantId: claims.merchantId,
        actorType: "MANAGER",
        actorId: claims.managerId,
        action: "TEAM_LEAD_CREATED",
        entityType: "TEAM_LEAD",
        entityId: teamLeadId,
        oldState: null,
        newState: { teamLeadId, name: tlObj.name, whatsappNumber: tlObj.whatsappNumber }
      });
      return res.status(201).json({ success: true, teamLead: sanitizeForOperator(tlObj) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.patch("/manager/team-leads/:teamLeadId/status", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const status = String(req.body?.status || "").trim().toUpperCase();
      if (!["ACTIVE", "PAUSED"].includes(status)) {
        return res.status(400).json({
          success: false,
          error: "INVALID_TEAM_LEAD_STATUS",
          message: "status must be ACTIVE or PAUSED"
        });
      }
      const updated = await teamLeadModel.findOneAndUpdate(
        { teamLeadId: req.params.teamLeadId, merchantId: claims.merchantId },
        { $set: { status } },
        { new: true }
      );
      if (!updated) {
        return res.status(404).json({ success: false, error: "TEAM_LEAD_NOT_FOUND" });
      }
      return res.json({ success: true, teamLead: sanitizeForOperator(updated) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/manager/operators", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const ops = await findMany(operatorModel, { merchantId: claims.merchantId });
      const safeOps = (ops || []).map(({ pinHash: _omit, ...rest }) => sanitizeForOperator(rest));
      return res.json({ success: true, operators: safeOps });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/manager/operators", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const body = req.body || {};
      if (!body.name || !body.pin) {
        return res.status(400).json({
          success: false,
          error: "MISSING_OPERATOR_FIELDS",
          message: "name and pin are required"
        });
      }
      const teamLeadId = String(body.teamLeadId || "").trim();
      if (teamLeadId) {
        const tl = await findOne(teamLeadModel, { teamLeadId, merchantId: claims.merchantId });
        if (!tl) {
          return res.status(404).json({
            success: false,
            error: "TEAM_LEAD_NOT_FOUND",
            message: `Team Lead "${teamLeadId}" not found for merchant`
          });
        }
      }
      const boundWhatsappNumber = String(body.boundWhatsappNumber || body.phone || "").replace(/\D/g, "");
      const operatorId = body.operatorId || `op_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const created = await operatorModel.create({
        operatorId,
        merchantId: claims.merchantId,
        teamLeadId,
        name: body.name,
        phone: body.phone || "",
        boundWhatsappNumber,
        pinHash: hashPin(body.pin),
        status: body.status || "ACTIVE",
        maxConcurrentSessionsOverride: body.maxConcurrentSessionsOverride ?? null,
        lastActiveAt: null
      });
      const opObj = typeof created?.toObject === "function" ? created.toObject() : created;
      await auditService.logEvent({
        merchantId: claims.merchantId,
        actorType: "MANAGER",
        actorId: claims.managerId,
        action: "OPERATOR_CREATED",
        entityType: "OPERATOR",
        entityId: operatorId,
        oldState: null,
        newState: {
          operatorId,
          name: opObj.name,
          teamLeadId,
          boundWhatsappNumber,
          status: opObj.status
        }
      });
      const { pinHash: _omit, ...safeOp } = opObj;
      return res.status(201).json({ success: true, operator: sanitizeForOperator(safeOp) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.patch("/manager/operators/:operatorId", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const body = req.body || {};
      const existingOp = await findOne(operatorModel, {
        operatorId: req.params.operatorId,
        merchantId: claims.merchantId
      });
      if (!existingOp) {
        return res.status(404).json({ success: false, error: "OPERATOR_NOT_FOUND" });
      }
      const updates = {};
      if (body.teamLeadId !== undefined) {
        const tlId = String(body.teamLeadId || "").trim();
        if (tlId) {
          const tl = await findOne(teamLeadModel, { teamLeadId: tlId, merchantId: claims.merchantId });
          if (!tl) {
            return res.status(404).json({ success: false, error: "TEAM_LEAD_NOT_FOUND" });
          }
        }
        updates.teamLeadId = tlId;
      }
      if (body.boundWhatsappNumber !== undefined) {
        updates.boundWhatsappNumber = String(body.boundWhatsappNumber || "").replace(/\D/g, "");
      }
      if (body.phone !== undefined) updates.phone = String(body.phone || "").trim();
      if (body.name !== undefined && String(body.name).trim()) updates.name = String(body.name).trim();

      const updated = await operatorModel.findOneAndUpdate(
        { operatorId: req.params.operatorId, merchantId: claims.merchantId },
        { $set: updates },
        { new: true }
      );
      const opObj = typeof updated?.toObject === "function" ? updated.toObject() : updated;
      await auditService.logEvent({
        merchantId: claims.merchantId,
        actorType: "MANAGER",
        actorId: claims.managerId,
        action: "OPERATOR_ASSIGNMENT_UPDATED",
        entityType: "OPERATOR",
        entityId: req.params.operatorId,
        oldState: {
          teamLeadId: existingOp.teamLeadId || "",
          boundWhatsappNumber: existingOp.boundWhatsappNumber || ""
        },
        newState: updates
      });
      const { pinHash: _omit, ...safeOp } = opObj;
      return res.json({ success: true, operator: sanitizeForOperator(safeOp) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/manager/clients", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const filter = { merchantId: claims.merchantId, status: "ACTIVE" };
      if (req.query?.teamLeadId) filter.teamLeadId = req.query.teamLeadId;
      if (req.query?.operatorId) filter.operatorId = req.query.operatorId;
      const clients = await findMany(clientDirectoryModel, filter);
      return res.json({ success: true, clients: sanitizeForOperator(clients || []) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/manager/clients", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const body = req.body || {};
      const clientName = String(body.clientName || "").trim();
      const whatsappNumber = String(body.whatsappNumber || "").replace(/\D/g, "");
      if (!clientName || whatsappNumber.length < 10) {
        return res.status(400).json({
          success: false,
          error: "INVALID_CLIENT_FIELDS",
          message: "clientName and a valid 10+ digit whatsappNumber are required"
        });
      }
      const clientId = `cli_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const created = await clientDirectoryModel.create({
        clientId,
        merchantId: claims.merchantId,
        operatorId: String(body.operatorId || "").trim(),
        teamLeadId: String(body.teamLeadId || "").trim(),
        clientName,
        whatsappNumber,
        payerRef: String(body.payerRef || whatsappNumber).trim(),
        notes: String(body.notes || "").trim(),
        status: "ACTIVE"
      });
      const cliObj = typeof created?.toObject === "function" ? created.toObject() : created;
      return res.status(201).json({ success: true, client: sanitizeForOperator(cliObj) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.patch("/manager/operators/:operatorId/status", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const status = String(req.body?.status || "").trim().toUpperCase();
      if (!["ACTIVE", "PAUSED"].includes(status)) {
        return res.status(400).json({
          success: false,
          error: "INVALID_OPERATOR_STATUS",
          message: "status must be ACTIVE or PAUSED"
        });
      }
      const existingOp = await findOne(operatorModel, {
        operatorId: req.params.operatorId,
        merchantId: claims.merchantId
      });
      if (!existingOp) {
        return res.status(404).json({ success: false, error: "OPERATOR_NOT_FOUND" });
      }
      if (existingOp.status === "REVOKED") {
        return res.status(403).json({
          success: false,
          error: "OPERATOR_REVOKED",
          message: "Revoked operators cannot be reactivated by Manager"
        });
      }
      const updated = await operatorModel.findOneAndUpdate(
        { operatorId: req.params.operatorId, merchantId: claims.merchantId },
        { $set: { status } },
        { new: true }
      );
      if (!updated) {
        return res.status(404).json({ success: false, error: "OPERATOR_NOT_FOUND" });
      }
      const opObj = typeof updated?.toObject === "function" ? updated.toObject() : updated;
      const { pinHash: _omit, ...safeOp } = opObj;
      return res.json({ success: true, operator: sanitizeForOperator(safeOp) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/manager/devices", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const filter = { merchantId: claims.merchantId };
      if (req.query?.bindStatus) filter.bindStatus = req.query.bindStatus;
      const devices = await findMany(deviceModel, filter);
      return res.json({
        success: true,
        devices: (devices || []).map(({ devicePublicKeyOrSecretHash: _omit, challengeNonce: _c, ...rest }) =>
          sanitizeForOperator(rest)
        )
      });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/manager/devices/:deviceId/approve", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const existing = await findOne(deviceModel, {
        deviceId: req.params.deviceId,
        merchantId: claims.merchantId
      });
      if (!existing) {
        return res.status(404).json({ success: false, error: "DEVICE_NOT_FOUND" });
      }
      const result = await authService.approveOrRevokeDevice({
        deviceId: req.params.deviceId,
        action: req.body?.action || "BIND",
        actorId: claims.managerId
      });
      return res.json({ success: true, device: sanitizeForOperator(result) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/manager/ledger", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const filter = { merchantId: claims.merchantId };
      if (req.query?.paymentState) filter.paymentState = req.query.paymentState;
      const q = paymentLedgerModel.find(filter);
      if (typeof q?.sort === "function") q.sort({ createdAt: -1 });
      if (typeof q?.limit === "function") q.limit(Number(req.query?.limit || 100));
      const rows = typeof q?.lean === "function" ? await q.lean() : await q;
      const entriesWithFees = (rows || []).map((row) => {
        const amt = Number(row.amountMinor || 0);
        return {
          ...row,
          platformFeeBps: 400,
          platformFeeMinor: amt > 0 ? computeBpsFeeMinor(amt, 400) : 0
        };
      });
      return res.json({ success: true, entries: sanitizeForOperator(entriesWithFees) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/manager/reconcile/utr", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const { ledgerId, utr, decision, note } = req.body || {};
      const result = await sessionService.reconcileUtr({
        merchantId: claims.merchantId,
        ledgerId,
        utr,
        decision,
        note,
        actorId: claims.managerId,
        actorType: "MANAGER"
      });
      return res.json({ success: true, ...sanitizeForOperator(result) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/manager/accounts", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const accounts = await findMany(accountModel, { merchantId: claims.merchantId });
      const enriched = (accounts || []).map((acc) =>
        sanitizeForOperator({
          ...acc,
          liveEvaluation: poolService.evaluateAccountHealth(acc, nowFn())
        })
      );
      return res.json({ success: true, accounts: enriched });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/manager/accounts", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const body = req.body || {};
      const upiId = String(body.upiId || "").trim();
      const payeeName = String(body.payeeName || "").trim();
      const bankName = String(body.bankName || "").trim();
      const accountNumber = String(body.accountNumber || "").trim();
      const ifscCode = String(body.ifscCode || "").trim().toUpperCase();
      const hasBankDetails = Boolean(bankName && accountNumber && ifscCode);
      if (!payeeName || (!upiId && !hasBankDetails)) {
        return res.status(400).json({
          success: false,
          error: "MISSING_ACCOUNT_FIELDS",
          message: "payeeName and either upiId or complete bank details (bankName, accountNumber, ifscCode) are required"
        });
      }
      const rawTier = String(body.vpaTier || "ALL").trim().toUpperCase();
      if (!["ALL", "TRIAL", "CLEAN"].includes(rawTier)) {
        return res.status(400).json({
          success: false,
          error: "INVALID_VPA_TIER",
          message: "vpaTier must be ALL, TRIAL, or CLEAN"
        });
      }
      const minTxAmountMinor = Number(body.minTxAmountMinor ?? 0);
      const maxTxAmountMinor = Number(body.maxTxAmountMinor ?? 10000000);
      if (minTxAmountMinor < 0 || maxTxAmountMinor <= 0 || (minTxAmountMinor > 0 && minTxAmountMinor > maxTxAmountMinor)) {
        return res.status(400).json({
          success: false,
          error: "INVALID_AMOUNT_SLAB",
          message: "minTxAmountMinor must be >= 0 and <= maxTxAmountMinor"
        });
      }

      const accountLast4 = String(body.accountLast4 || (accountNumber.length >= 4 ? accountNumber.slice(-4) : "")).trim();
      const accountId = `acc_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

      const created = await accountModel.create({
        accountId,
        merchantId: claims.merchantId,
        upiId,
        payeeName,
        bankName,
        accountNumber,
        ifscCode,
        accountHolderName: String(body.accountHolderName || payeeName).trim(),
        accountLast4,
        dailyLimitMinor: Number(body.dailyLimitMinor ?? 5000000),
        dailyUsedMinor: 0,
        txCountToday: 0,
        txCountLimit: Number(body.txCountLimit ?? 50),
        dailyResetDate: getIstDateKey(nowFn()),
        monthlyLimitMinor: Number(body.monthlyLimitMinor ?? 150000000),
        monthlyUsedMinor: 0,
        minTxAmountMinor,
        maxTxAmountMinor,
        cooldownSeconds: Number(body.cooldownSeconds ?? 0),
        lastUsedAt: null,
        priorityWeight: Number(body.priorityWeight ?? 100),
        vpaTier: rawTier,
        healthStatus: "ACTIVE",
        quarantineReason: null
      });
      const accObj = typeof created?.toObject === "function" ? created.toObject() : created;

      await auditService.logEvent({
        merchantId: claims.merchantId,
        actorType: "MANAGER",
        actorId: claims.managerId,
        action: "MANAGER_COLLECTION_ACCOUNT_CREATED",
        entityType: "COLLECTION_ACCOUNT",
        entityId: accountId,
        oldState: null,
        newState: {
          upiId: accObj.upiId,
          bankName: accObj.bankName,
          minTxAmountMinor: accObj.minTxAmountMinor,
          maxTxAmountMinor: accObj.maxTxAmountMinor,
          dailyLimitMinor: accObj.dailyLimitMinor,
          txCountLimit: accObj.txCountLimit,
          vpaTier: accObj.vpaTier
        }
      });

      return res.status(201).json({
        success: true,
        account: sanitizeForOperator({
          ...accObj,
          liveEvaluation: poolService.evaluateAccountHealth(accObj, nowFn())
        })
      });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.patch("/manager/accounts/:accountId", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const existing = await findOne(accountModel, {
        accountId: req.params.accountId,
        merchantId: claims.merchantId
      });
      if (!existing) {
        return res.status(404).json({ success: false, error: "ACCOUNT_NOT_FOUND" });
      }
      const body = req.body || {};
      const allowedFields = [
        "upiId",
        "payeeName",
        "bankName",
        "accountNumber",
        "ifscCode",
        "accountHolderName",
        "accountLast4",
        "dailyLimitMinor",
        "txCountLimit",
        "minTxAmountMinor",
        "maxTxAmountMinor",
        "cooldownSeconds",
        "vpaTier",
        "healthStatus"
      ];
      const updates = {};
      for (const field of allowedFields) {
        if (body[field] !== undefined) updates[field] = body[field];
      }
      if (updates.healthStatus !== undefined) {
        if (existing.healthStatus === "QUARANTINED_I4C") {
          return res.status(403).json({
            success: false,
            error: "QUARANTINE_LOCKED",
            message: "Quarantined accounts can only be cleared after System Maintenance review"
          });
        }
        const nextHealth = String(updates.healthStatus).trim().toUpperCase();
        if (!["ACTIVE", "PAUSED"].includes(nextHealth)) {
          return res.status(400).json({
            success: false,
            error: "INVALID_HEALTH_STATUS",
            message: "Manager can only set healthStatus to ACTIVE or PAUSED"
          });
        }
        updates.healthStatus = nextHealth;
      }
      if (updates.vpaTier !== undefined) {
        const tierUpper = String(updates.vpaTier).trim().toUpperCase();
        if (!["ALL", "TRIAL", "CLEAN"].includes(tierUpper)) {
          return res.status(400).json({
            success: false,
            error: "INVALID_VPA_TIER",
            message: "vpaTier must be ALL, TRIAL, or CLEAN"
          });
        }
        updates.vpaTier = tierUpper;
      }
      const nextMin = Number(updates.minTxAmountMinor ?? existing.minTxAmountMinor ?? 0);
      const nextMax = Number(updates.maxTxAmountMinor ?? existing.maxTxAmountMinor ?? 10000000);
      if (nextMin < 0 || nextMax <= 0 || (nextMin > 0 && nextMin > nextMax)) {
        return res.status(400).json({
          success: false,
          error: "INVALID_AMOUNT_SLAB",
          message: "minTxAmountMinor must be >= 0 and <= maxTxAmountMinor"
        });
      }
      if (updates.ifscCode !== undefined) {
        updates.ifscCode = String(updates.ifscCode || "").trim().toUpperCase();
      }
      if (updates.upiId !== undefined) {
        updates.upiId = String(updates.upiId || "").trim();
      }
      if (updates.accountNumber && !updates.accountLast4) {
        const cleanAcc = String(updates.accountNumber).trim();
        if (cleanAcc.length >= 4) updates.accountLast4 = cleanAcc.slice(-4);
      }

      const mergedUpiId = updates.upiId !== undefined ? updates.upiId : String(existing.upiId || "").trim();
      const mergedBankName = updates.bankName !== undefined ? String(updates.bankName || "").trim() : String(existing.bankName || "").trim();
      const mergedAccNum = updates.accountNumber !== undefined ? String(updates.accountNumber || "").trim() : String(existing.accountNumber || "").trim();
      const mergedIfsc = updates.ifscCode !== undefined ? updates.ifscCode : String(existing.ifscCode || "").trim();
      const hasCompleteBank = Boolean(mergedBankName && mergedAccNum && mergedIfsc);
      if (!mergedUpiId && !hasCompleteBank) {
        return res.status(400).json({
          success: false,
          error: "MISSING_ACCOUNT_FIELDS",
          message: "Account must retain either upiId or complete bank details (bankName, accountNumber, ifscCode)"
        });
      }

      const updated = await accountModel.findOneAndUpdate(
        { accountId: req.params.accountId, merchantId: claims.merchantId },
        { $set: updates },
        { new: true }
      );
      const accObj = typeof updated?.toObject === "function" ? updated.toObject() : updated;

      await auditService.logEvent({
        merchantId: claims.merchantId,
        actorType: "MANAGER",
        actorId: claims.managerId,
        action: "MANAGER_COLLECTION_ACCOUNT_UPDATED",
        entityType: "COLLECTION_ACCOUNT",
        entityId: req.params.accountId,
        oldState: {
          minTxAmountMinor: existing.minTxAmountMinor,
          maxTxAmountMinor: existing.maxTxAmountMinor,
          dailyLimitMinor: existing.dailyLimitMinor
        },
        newState: updates
      });

      return res.json({
        success: true,
        account: sanitizeForOperator({
          ...accObj,
          liveEvaluation: poolService.evaluateAccountHealth(accObj, nowFn())
        })
      });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.delete("/manager/accounts/:accountId", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const existing = await findOne(accountModel, {
        accountId: req.params.accountId,
        merchantId: claims.merchantId
      });
      if (!existing) {
        return res.status(404).json({ success: false, error: "ACCOUNT_NOT_FOUND" });
      }
      if (existing.healthStatus === "QUARANTINED_I4C") {
        return res.status(403).json({
          success: false,
          error: "QUARANTINE_LOCKED",
          message: "Quarantined accounts cannot be deleted by Manager"
        });
      }
      if (typeof accountModel.deleteOne === "function") {
        await accountModel.deleteOne({ accountId: req.params.accountId, merchantId: claims.merchantId });
      } else {
        await accountModel.findOneAndUpdate(
          { accountId: req.params.accountId, merchantId: claims.merchantId },
          { $set: { healthStatus: "PAUSED" } },
          { new: true }
        );
      }
      await auditService.logEvent({
        merchantId: claims.merchantId,
        actorType: "MANAGER",
        actorId: claims.managerId,
        action: "MANAGER_COLLECTION_ACCOUNT_DELETED",
        entityType: "COLLECTION_ACCOUNT",
        entityId: req.params.accountId,
        oldState: { upiId: existing.upiId },
        newState: null
      });
      return res.json({ success: true, deletedAccountId: req.params.accountId });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/manager/simulate-route", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const body = req.body || {};
      const amountInr = Number(body.amountInr ?? 0);
      const amountMinor =
        body.amountMinor !== undefined ? Number(body.amountMinor) : Math.round(amountInr * 100);
      if (!Number.isInteger(amountMinor) || amountMinor <= 0) {
        return res.status(400).json({
          success: false,
          error: "INVALID_AMOUNT",
          message: "Enter a positive amount in INR or paise"
        });
      }
      const payerRef = String(body.payerRef || "SIM_TEST_PAYER").trim();
      const payerVpa = String(body.payerVpa || "").trim();
      const phone = String(body.phone || "").trim();

      try {
        const result = await poolService.selectAccountForQr({
          merchantId: claims.merchantId,
          amountMinor,
          payerRef,
          payerVpa,
          phone
        });
        const acc = result.account;
        const evalInfo = result.evaluation || poolService.evaluateAccountHealth(acc, nowFn());
        const remainingDailyMinor = Math.max(
          0,
          Number(acc.dailyLimitMinor || 5000000) - Number(evalInfo.dailyUsedMinor ?? acc.dailyUsedMinor ?? 0)
        );
        const remainingTxCount = Math.max(
          0,
          Number(acc.txCountLimit || 50) - Number(evalInfo.txCountToday ?? acc.txCountToday ?? 0)
        );
        return res.json({
          success: true,
          matched: true,
          amountMinor,
          payerTrust: result.payerTrust,
          selectedAccount: sanitizeForOperator({
            ...acc,
            liveEvaluation: evalInfo,
            remainingDailyMinor,
            remainingTxCount
          }),
          rejected: result.rejected || [],
          reason: `Matched slab ₹${((acc.minTxAmountMinor || 0) / 100).toLocaleString("en-IN")} – ₹${((acc.maxTxAmountMinor || 10000000) / 100).toLocaleString("en-IN")} (${result.payerTrust} payer tier, lowest utilization)`
        });
      } catch (simErr) {
        if (simErr?.errorCode === "ALL_ACCOUNTS_EXHAUSTED") {
          return res.json({
            success: true,
            matched: false,
            amountMinor,
            error: "ALL_ACCOUNTS_EXHAUSTED",
            message: simErr.message,
            rejected: simErr.details?.rejected || []
          });
        }
        throw simErr;
      }
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/manager/ask-agent", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const body = req.body || {};
      const [merchant, accounts, ledgerEntries] = await Promise.all([
        findOne(merchantModel, { merchantId: claims.merchantId }),
        findMany(accountModel, { merchantId: claims.merchantId }),
        findMany(paymentLedgerModel, { merchantId: claims.merchantId })
      ]);
      const enrichedAccounts = (accounts || []).map((acc) => ({
        ...acc,
        liveEvaluation: poolService.evaluateAccountHealth(acc, nowFn())
      }));
      const pendingUtrCount = (ledgerEntries || []).filter((e) => e.paymentState === "UTR_SUBMITTED").length;
      const lateReviewCount = (ledgerEntries || []).filter((e) => e.paymentState === "LATE_PAYMENT_REVIEW").length;
      const todayKey = getIstDateKey(nowFn());
      const todayVerifiedMinor = (ledgerEntries || [])
        .filter((e) => e.verificationStatus === "BANK_VERIFIED" && getIstDateKey(e.verifiedAt || e.createdAt) === todayKey)
        .reduce((sum, e) => sum + Number(e.amountMinor || 0), 0);

      const reply = await askManagerAgent({
        question: body.question,
        history: body.history || [],
        merchantId: claims.merchantId,
        merchantName: merchant?.whiteLabelConfig?.brandName || merchant?.legalName || claims.merchantId,
        accounts: enrichedAccounts,
        kpis: { todayVerifiedMinor, pendingUtrCount, lateReviewCount },
        modelRouter: deps.modelRouter || null
      });
      return res.json({ success: true, ...reply });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.patch("/manager/accounts/:accountId/health", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const existing = await findOne(accountModel, {
        accountId: req.params.accountId,
        merchantId: claims.merchantId
      });
      if (!existing) {
        return res.status(404).json({ success: false, error: "ACCOUNT_NOT_FOUND" });
      }
      if (existing.healthStatus === "QUARANTINED_I4C") {
        return res.status(403).json({
          success: false,
          error: "QUARANTINE_LOCKED",
          message: "Quarantined accounts can only be cleared after System Maintenance review"
        });
      }
      const nextHealth = String(req.body?.healthStatus || "").trim().toUpperCase();
      if (!["ACTIVE", "PAUSED"].includes(nextHealth)) {
        return res.status(400).json({
          success: false,
          error: "INVALID_HEALTH_STATUS",
          message: "Manager can only set healthStatus to ACTIVE or PAUSED"
        });
      }
      const updated = await accountModel.findOneAndUpdate(
        { accountId: req.params.accountId, merchantId: claims.merchantId },
        { $set: { healthStatus: nextHealth } },
        { new: true }
      );
      const accObj = typeof updated?.toObject === "function" ? updated.toObject() : updated;
      return res.json({ success: true, account: sanitizeForOperator(accObj) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/manager/accounts/:accountId/sweep", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const existing = await findOne(accountModel, {
        accountId: req.params.accountId,
        merchantId: claims.merchantId
      });
      if (!existing) {
        return res.status(404).json({ success: false, error: "ACCOUNT_NOT_FOUND" });
      }
      const now = nowFn();
      const sweptAmountMinor = Number(existing.dailyUsedMinor || 0);
      const note = String(req.body?.note || "").trim().slice(0, 120);
      const updated = await accountModel.findOneAndUpdate(
        { accountId: req.params.accountId, merchantId: claims.merchantId },
        {
          $set: {
            lastSweptAt: now,
            lastSweptAmountMinor: sweptAmountMinor,
            lastSweptBy: claims.managerId || "MANAGER",
            sweepNote: note
          }
        },
        { new: true }
      );
      const accObj = typeof updated?.toObject === "function" ? updated.toObject() : updated;
      await auditService.logEvent({
        merchantId: claims.merchantId,
        actorType: "MANAGER",
        actorId: claims.managerId || "MANAGER",
        action: "ACCOUNT_SWEPT_OUT",
        entityType: "COLLECTION_ACCOUNT",
        entityId: req.params.accountId,
        oldState: {
          lastSweptAt: existing.lastSweptAt || null,
          lastSweptAmountMinor: Number(existing.lastSweptAmountMinor || 0)
        },
        newState: {
          lastSweptAt: now.toISOString(),
          lastSweptAmountMinor: sweptAmountMinor,
          note
        }
      });
      return res.json({
        success: true,
        account: sanitizeForOperator({
          ...accObj,
          liveEvaluation: poolService.evaluateAccountHealth(accObj, nowFn())
        })
      });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.patch("/manager/accounts/:accountId/tier", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const existing = await findOne(accountModel, {
        accountId: req.params.accountId,
        merchantId: claims.merchantId
      });
      if (!existing) {
        return res.status(404).json({ success: false, error: "ACCOUNT_NOT_FOUND" });
      }
      const nextTier = String(req.body?.vpaTier || "").trim().toUpperCase();
      if (!["ALL", "TRIAL", "CLEAN"].includes(nextTier)) {
        return res.status(400).json({
          success: false,
          error: "INVALID_VPA_TIER",
          message: "vpaTier must be ALL, TRIAL, or CLEAN"
        });
      }
      const updated = await accountModel.findOneAndUpdate(
        { accountId: req.params.accountId, merchantId: claims.merchantId },
        { $set: { vpaTier: nextTier } },
        { new: true }
      );
      const accObj = typeof updated?.toObject === "function" ? updated.toObject() : updated;
      await auditService.logEvent({
        merchantId: claims.merchantId,
        actorType: "MANAGER",
        actorId: claims.managerId || "MANAGER",
        action: "ACCOUNT_VPA_TIER_UPDATED",
        entityType: "COLLECTION_ACCOUNT",
        entityId: req.params.accountId,
        oldState: { vpaTier: existing.vpaTier || "ALL" },
        newState: { vpaTier: nextTier }
      });
      return res.json({
        success: true,
        account: sanitizeForOperator({
          ...accObj,
          liveEvaluation: poolService.evaluateAccountHealth(accObj, nowFn())
        })
      });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/manager/flows", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const flows = await findMany(flowModel, { merchantId: claims.merchantId });
      return res.json({ success: true, flows: sanitizeForOperator(flows || []) });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/manager/kill-switch", requireManagerAuth, async (req, res) => {
    try {
      const { claims } = req.mqrManagerContext;
      const existingMerchant = await findOne(merchantModel, { merchantId: claims.merchantId });
      if (!existingMerchant) {
        return res.status(404).json({ success: false, error: "MERCHANT_NOT_FOUND" });
      }
      if (existingMerchant.founderLocked || existingMerchant.serviceHold) {
        return res.status(403).json({
          success: false,
          error: "SERVICE_HOLD",
          message: "Merchant operations are on hold for System Maintenance"
        });
      }
      const shouldPause = Boolean(req.body?.paused);
      const reason = String(req.body?.reason || "");
      const updated = await merchantModel.findOneAndUpdate(
        { merchantId: claims.merchantId },
        { $set: { killSwitchPaused: shouldPause } },
        { new: true }
      );
      if (!updated) {
        return res.status(404).json({ success: false, error: "MERCHANT_NOT_FOUND" });
      }
      await auditService.logEvent({
        merchantId: claims.merchantId,
        actorType: "MANAGER",
        actorId: claims.managerId,
        action: shouldPause ? "MERCHANT_KILL_SWITCH_PAUSED" : "MERCHANT_KILL_SWITCH_RESUMED",
        entityType: "MERCHANT",
        entityId: claims.merchantId,
        oldState: null,
        newState: { killSwitchPaused: shouldPause, reason }
      });
      return res.json({ success: true, merchantId: claims.merchantId, paused: shouldPause });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  // =========================================================================
  // 2B. PUBLIC SELF-SERVE HOSTED PAYIN ENDPOINTS (For Rented-Site Gateway URL)
  // =========================================================================

  router.get("/public/payin/:merchantId", async (req, res) => {
    try {
      const merchantId = String(req.params.merchantId || "").trim();
      const merchant = await findOne(merchantModel, { merchantId });
      if (!merchant) {
        return res.status(404).json({ success: false, error: "MERCHANT_NOT_FOUND" });
      }
      const flows = await findMany(flowModel, { merchantId, status: "ACTIVE" });
      const isServiceHold = Boolean(
        merchant.founderLocked || merchant.serviceHold || killSwitchState.globalPaused
      );
      return res.json({
        success: true,
        merchant: {
          merchantId: merchant.merchantId,
          brandName: merchant.whiteLabelConfig?.brandName || merchant.legalName || merchant.merchantId,
          status: merchant.status,
          killSwitchPaused: Boolean(merchant.killSwitchPaused),
          serviceHold: isServiceHold,
          serviceHoldReason: isServiceHold ? "System Maintenance" : null,
          sessionTtlSeconds: Number(merchant.sessionTtlSeconds || 86400)
        },
        flows: (flows || []).map((f) => ({
          flowId: f.flowId,
          flowName: f.flowName,
          flowType: f.flowType,
          allowedMinMinor: f.allowedMinMinor,
          allowedMaxMinor: f.allowedMaxMinor
        }))
      });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/public/payin/:merchantId/session", async (req, res) => {
    try {
      const merchantId = String(req.params.merchantId || "").trim();
      const body = req.body || {};
      const amountInr = Number(body.amountInr ?? 0);
      const amountMinor = body.amountMinor !== undefined
        ? Number(body.amountMinor)
        : Math.round(amountInr * 100);

      const session = await sessionService.generatePublicPayinSession({
        merchantId,
        flowId: body.flowId || "",
        amountMinor,
        payerRef: body.payerRef || body.userId || "",
        payerVpa: body.payerVpa || "",
        phone: body.phone || "",
        qrMode: body.qrMode || "STATIC"
      });
      return res.status(201).json({ success: true, session });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/public/payin/:merchantId/extract-proof", async (req, res) => {
    try {
      const merchantId = String(req.params.merchantId || "").trim();
      const body = req.body || {};
      const sessionId = String(body.sessionId || "").trim();
      let expectedAmountInr = null;
      let expectedUpiId = null;

      if (sessionId) {
        const session = await findOne(sessionModel, { sessionId, merchantId });
        if (session) {
          expectedAmountInr = Number(session.amountMinor || 0) / 100;
          const acc = await findOne(accountModel, { accountId: session.accountId, merchantId });
          if (acc?.upiId) expectedUpiId = acc.upiId;
        }
      }

      const extraction = await extractPaymentProofFromImage({
        imageDataUrl: body.imageDataUrl,
        expectedAmountInr,
        expectedUpiId,
        paymentLedgerModel,
        sessionId: sessionId || null
      });
      return res.json({ success: true, extraction });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/public/payin/:merchantId/utr", async (req, res) => {
    try {
      const merchantId = String(req.params.merchantId || "").trim();
      const body = req.body || {};
      const result = await sessionService.submitPublicPayinUtr({
        merchantId,
        sessionId: body.sessionId,
        utr: body.utr,
        idempotencyKey: body.idempotencyKey || null,
        proofImage: body.proofImage || null,
        proofMeta: body.proofMeta || null,
        utrSource: body.utrSource || null
      });
      return res.json({ success: true, result });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  // =========================================================================
  // 3. FOUNDER ADMIN ENDPOINTS (STRICTLY GATED BY requireFounderContext)
  // =========================================================================

  router.post("/admin/merchants", requireFounderContext, async (req, res) => {
    try {
      const body = req.body || {};
      const merchantId =
        body.merchantId || `mqrm_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

      const existing = await findOne(merchantModel, { merchantId });
      const baseTotalBps = existing?.commissionTotalBps ?? 400;
      const totalBps = Number(body.commissionTotalBps ?? baseTotalBps);
      const garudaBps = Number(
        body.garudaShareBps ??
          (body.commissionTotalBps === undefined && existing?.garudaShareBps !== undefined
            ? existing.garudaShareBps
            : Math.floor(totalBps / 2))
      );
      const partnerBps = Number(
        body.partnerShareBps ??
          (body.commissionTotalBps === undefined &&
          body.garudaShareBps === undefined &&
          existing?.partnerShareBps !== undefined
            ? existing.partnerShareBps
            : totalBps - garudaBps)
      );
      if (
        !Number.isInteger(totalBps) ||
        totalBps < 0 ||
        !Number.isInteger(garudaBps) ||
        garudaBps < 0 ||
        !Number.isInteger(partnerBps) ||
        partnerBps < 0 ||
        garudaBps + partnerBps !== totalBps
      ) {
        return res.status(400).json({
          success: false,
          error: "INVALID_BPS_SPLIT",
          message: "garudaShareBps + partnerShareBps must equal commissionTotalBps"
        });
      }

      let merchant;
      if (existing) {
        const updates = {};
        if (body.legalName !== undefined) updates.legalName = body.legalName;
        if (body.whiteLabelConfig !== undefined) updates.whiteLabelConfig = body.whiteLabelConfig;
        if (
          body.commissionTotalBps !== undefined ||
          body.garudaShareBps !== undefined ||
          body.partnerShareBps !== undefined
        ) {
          updates.commissionTotalBps = totalBps;
          updates.garudaShareBps = garudaBps;
          updates.partnerShareBps = partnerBps;
        }
        if (body.maxConcurrentSessionsPerOperator !== undefined) {
          updates.maxConcurrentSessionsPerOperator = Number(body.maxConcurrentSessionsPerOperator);
        }
        if (body.maxBoundDevicesPerMerchant !== undefined) {
          updates.maxBoundDevicesPerMerchant = Number(body.maxBoundDevicesPerMerchant);
        }
        if (body.sessionTtlSeconds !== undefined) {
          updates.sessionTtlSeconds = Number(body.sessionTtlSeconds);
        }
        if (body.blacklistedPayerRefs !== undefined) {
          updates.blacklistedPayerRefs = body.blacklistedPayerRefs;
        }
        if (body.managerId !== undefined) updates.managerId = body.managerId;
        if (body.managerName !== undefined) updates.managerName = body.managerName;
        if (body.managerPin) updates.managerPinHash = hashPin(body.managerPin);
        if (body.operatorAppDownloadUrl !== undefined) {
          updates.operatorAppDownloadUrl = String(body.operatorAppDownloadUrl || "").trim();
        }
        if (body.status !== undefined) updates.status = body.status;

        const updated = await merchantModel.findOneAndUpdate(
          { merchantId },
          { $set: updates },
          { new: true }
        );
        merchant = typeof updated?.toObject === "function" ? updated.toObject() : updated;
      } else {
        const created = await merchantModel.create({
          merchantId,
          legalName: body.legalName || "",
          whiteLabelConfig: body.whiteLabelConfig || {},
          commissionTotalBps: totalBps,
          garudaShareBps: garudaBps,
          partnerShareBps: partnerBps,
          maxConcurrentSessionsPerOperator: Number(body.maxConcurrentSessionsPerOperator ?? 3),
          maxBoundDevicesPerMerchant: Number(body.maxBoundDevicesPerMerchant ?? 3),
          sessionTtlSeconds: Number(body.sessionTtlSeconds ?? 86400),
          killSwitchPaused: Boolean(body.killSwitchPaused ?? false),
          blacklistedPayerRefs: Array.isArray(body.blacklistedPayerRefs) ? body.blacklistedPayerRefs : [],
          managerId: body.managerId || "",
          managerName: body.managerName || "",
          managerPinHash: body.managerPin ? hashPin(body.managerPin) : "",
          operatorAppDownloadUrl: String(body.operatorAppDownloadUrl || "").trim(),
          status: body.status || "ACTIVE"
        });
        merchant = typeof created?.toObject === "function" ? created.toObject() : created;
      }

      const createdFlows = [];
      if (Array.isArray(body.businessFlows)) {
        for (const f of body.businessFlows) {
          const flowId = f.flowId || `flow_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
          const existingFlow = await findOne(flowModel, { flowId });
          if (!existingFlow) {
            const createdFlow = await flowModel.create({
              flowId,
              merchantId,
              flowName: f.flowName || f.flowType || "Standard Flow",
              flowType: f.flowType || "CLIENT_SERVICE",
              allowedMinMinor: Number(f.allowedMinMinor ?? 100),
              allowedMaxMinor: Number(f.allowedMaxMinor ?? 10000000),
              requireCustomerRef: f.requireCustomerRef !== undefined ? Boolean(f.requireCustomerRef) : true,
              status: f.status || "ACTIVE"
            });
            createdFlows.push(typeof createdFlow?.toObject === "function" ? createdFlow.toObject() : createdFlow);
          }
        }
      }

      await auditService.logEvent({
        merchantId,
        actorType: "FOUNDER",
        actorId: req.garudaContext?.actorId || "founder",
        action: existing ? "MERCHANT_UPDATED" : "MERCHANT_CREATED",
        entityType: "MERCHANT",
        entityId: merchantId,
        oldState: null,
        newState: { status: merchant.status, commissionTotalBps: merchant.commissionTotalBps }
      });

      const { managerPinHash: _omitPinHash, ...safeMerchant } = merchant;
      return res.status(existing ? 200 : 201).json({
        success: true,
        merchant: safeMerchant,
        businessFlows: createdFlows
      });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/admin/flows", requireFounderContext, async (req, res) => {
    try {
      const body = req.body || {};
      if (!body.merchantId || !body.flowName || !body.flowType) {
        return res.status(400).json({
          success: false,
          error: "MISSING_FLOW_FIELDS",
          message: "merchantId, flowName, and flowType are required"
        });
      }
      const flowId = body.flowId || `flow_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const created = await flowModel.create({
        flowId,
        merchantId: body.merchantId,
        flowName: body.flowName,
        flowType: body.flowType,
        allowedMinMinor: Number(body.allowedMinMinor ?? 100),
        allowedMaxMinor: Number(body.allowedMaxMinor ?? 10000000),
        requireCustomerRef: body.requireCustomerRef !== undefined ? Boolean(body.requireCustomerRef) : true,
        status: body.status || "ACTIVE"
      });
      return res.status(201).json({
        success: true,
        flow: typeof created?.toObject === "function" ? created.toObject() : created
      });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/admin/operators", requireFounderContext, async (req, res) => {
    try {
      const body = req.body || {};
      if (!body.merchantId || !body.name || !body.pin) {
        return res.status(400).json({
          success: false,
          error: "MISSING_OPERATOR_FIELDS",
          message: "merchantId, name, and pin are required"
        });
      }
      const merchant = await findOne(merchantModel, { merchantId: body.merchantId });
      if (!merchant) {
        return res.status(404).json({
          success: false,
          error: "MERCHANT_NOT_FOUND",
          message: `Merchant "${body.merchantId}" not found`
        });
      }

      const operatorId = body.operatorId || `op_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const pinHash = hashPin(body.pin);
      const created = await operatorModel.create({
        operatorId,
        merchantId: body.merchantId,
        teamLeadId: String(body.teamLeadId || "").trim(),
        name: body.name,
        phone: body.phone || "",
        boundWhatsappNumber: String(body.boundWhatsappNumber || body.phone || "").replace(/\D/g, ""),
        pinHash,
        status: body.status || "ACTIVE",
        maxConcurrentSessionsOverride: body.maxConcurrentSessionsOverride ?? null,
        lastActiveAt: null
      });
      const opObj = typeof created?.toObject === "function" ? created.toObject() : created;

      await auditService.logEvent({
        merchantId: body.merchantId,
        actorType: "FOUNDER",
        actorId: req.garudaContext?.actorId || "founder",
        action: "OPERATOR_CREATED",
        entityType: "OPERATOR",
        entityId: operatorId,
        oldState: null,
        newState: { operatorId, name: opObj.name, status: opObj.status }
      });

      const { pinHash: _omitted, ...safeOperator } = opObj;
      return res.status(201).json({ success: true, operator: safeOperator });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/admin/devices/:deviceId/approve", requireFounderContext, async (req, res) => {
    try {
      const result = await authService.approveOrRevokeDevice({
        deviceId: req.params.deviceId,
        action: req.body?.action || "BIND",
        actorId: req.garudaContext?.actorId || "founder"
      });
      return res.json({ success: true, device: result });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/admin/kill-switch", requireFounderContext, async (req, res) => {
    try {
      const { scope, targetId, paused, reason = "" } = req.body || {};
      const normalizedScope = String(scope || "").trim().toUpperCase();
      const shouldPause = Boolean(paused);
      const actorId = req.garudaContext?.actorId || "founder";

      if (normalizedScope === "GLOBAL") {
        const prevPaused = Boolean(killSwitchState.globalPaused);
        killSwitchState.globalPaused = shouldPause;
        killSwitchState.reason = reason || null;
        killSwitchState.updatedAt = nowFn().toISOString();
        await systemStateModel.findOneAndUpdate(
          { key: "GLOBAL_KILL_SWITCH" },
          {
            $set: {
              key: "GLOBAL_KILL_SWITCH",
              globalPaused: shouldPause,
              reason: killSwitchState.reason,
              updatedAt: killSwitchState.updatedAt,
              updatedBy: actorId
            }
          },
          { upsert: true, new: true }
        );
        await auditService.logEvent({
          merchantId: "GLOBAL_SYSTEM",
          actorType: "FOUNDER",
          actorId,
          action: shouldPause ? "GLOBAL_KILL_SWITCH_PAUSED" : "GLOBAL_KILL_SWITCH_RESUMED",
          entityType: "SYSTEM_STATE",
          entityId: "GLOBAL_KILL_SWITCH",
          oldState: { globalPaused: prevPaused },
          newState: { globalPaused: shouldPause, reason: killSwitchState.reason }
        });
        return res.json({
          success: true,
          scope: "GLOBAL",
          paused: killSwitchState.globalPaused,
          reason: killSwitchState.reason
        });
      }

      if (!targetId) {
        return res.status(400).json({
          success: false,
          error: "TARGET_ID_REQUIRED",
          message: "targetId is required for non-GLOBAL kill-switch scope"
        });
      }

      if (normalizedScope === "MERCHANT") {
        const updated = await merchantModel.findOneAndUpdate(
          { merchantId: targetId },
          { $set: { killSwitchPaused: shouldPause, founderLocked: shouldPause } },
          { new: true }
        );
        if (!updated) {
          return res.status(404).json({ success: false, error: "MERCHANT_NOT_FOUND" });
        }
        await auditService.logEvent({
          merchantId: targetId,
          actorType: "FOUNDER",
          actorId,
          action: shouldPause ? "MERCHANT_KILL_SWITCH_PAUSED" : "MERCHANT_KILL_SWITCH_RESUMED",
          entityType: "MERCHANT",
          entityId: targetId,
          oldState: null,
          newState: { killSwitchPaused: shouldPause, reason }
        });
        return res.json({ success: true, scope: "MERCHANT", targetId, paused: shouldPause });
      }

      if (normalizedScope === "OPERATOR") {
        const nextStatus = shouldPause ? "PAUSED" : "ACTIVE";
        const updated = await operatorModel.findOneAndUpdate(
          { operatorId: targetId },
          { $set: { status: nextStatus } },
          { new: true }
        );
        if (!updated) {
          return res.status(404).json({ success: false, error: "OPERATOR_NOT_FOUND" });
        }
        await auditService.logEvent({
          merchantId: updated.merchantId,
          actorType: "FOUNDER",
          actorId,
          action: shouldPause ? "OPERATOR_KILL_SWITCH_PAUSED" : "OPERATOR_KILL_SWITCH_RESUMED",
          entityType: "OPERATOR",
          entityId: targetId,
          oldState: null,
          newState: { status: nextStatus, reason }
        });
        return res.json({ success: true, scope: "OPERATOR", targetId, status: nextStatus });
      }

      if (normalizedScope === "DEVICE") {
        if (!shouldPause) {
          return res.status(400).json({
            success: false,
            error: "DEVICE_CANNOT_UNREVOKE",
            message: "Revoked devices cannot be resumed via kill-switch"
          });
        }
        const updated = await deviceModel.findOneAndUpdate(
          { deviceId: targetId },
          { $set: { bindStatus: "REVOKED" } },
          { new: true }
        );
        if (!updated) {
          return res.status(404).json({ success: false, error: "DEVICE_NOT_FOUND" });
        }
        await auditService.logEvent({
          merchantId: updated.merchantId,
          actorType: "FOUNDER",
          actorId,
          deviceId: targetId,
          action: "DEVICE_KILL_SWITCH_REVOKED",
          entityType: "DEVICE",
          entityId: targetId,
          oldState: null,
          newState: { bindStatus: "REVOKED", reason }
        });
        return res.json({ success: true, scope: "DEVICE", targetId, bindStatus: "REVOKED" });
      }

      if (normalizedScope === "ACCOUNT") {
        const nextHealth = shouldPause ? "PAUSED" : "ACTIVE";
        const updated = await accountModel.findOneAndUpdate(
          { accountId: targetId },
          { $set: { healthStatus: nextHealth } },
          { new: true }
        );
        if (!updated) {
          return res.status(404).json({ success: false, error: "ACCOUNT_NOT_FOUND" });
        }
        await auditService.logEvent({
          merchantId: updated.merchantId,
          actorType: "FOUNDER",
          actorId,
          action: shouldPause ? "ACCOUNT_KILL_SWITCH_PAUSED" : "ACCOUNT_KILL_SWITCH_RESUMED",
          entityType: "COLLECTION_ACCOUNT",
          entityId: targetId,
          oldState: null,
          newState: { healthStatus: nextHealth, reason }
        });
        return res.json({ success: true, scope: "ACCOUNT", targetId, healthStatus: nextHealth });
      }

      return res.status(400).json({
        success: false,
        error: "INVALID_KILL_SWITCH_SCOPE",
        message: "scope must be GLOBAL, MERCHANT, OPERATOR, DEVICE, or ACCOUNT"
      });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/admin/accounts", requireFounderContext, async (req, res) => {
    try {
      const filter = req.query?.merchantId ? { merchantId: req.query.merchantId } : {};
      const accounts = await findMany(accountModel, filter);
      const enriched = (accounts || []).map((acc) => ({
        ...acc,
        liveEvaluation: poolService.evaluateAccountHealth(acc, nowFn())
      }));
      return res.json({ success: true, accounts: enriched });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/admin/accounts", requireFounderContext, async (req, res) => {
    try {
      const body = req.body || {};
      const hasBankDetails = Boolean(
        String(body.bankName || "").trim() &&
          String(body.accountNumber || "").trim() &&
          String(body.ifscCode || "").trim()
      );
      if (!body.merchantId || !body.payeeName || (!String(body.upiId || "").trim() && !hasBankDetails)) {
        return res.status(400).json({
          success: false,
          error: "MISSING_ACCOUNT_FIELDS",
          message: "merchantId, payeeName, and either upiId or complete bank details are required"
        });
      }
      const rawTier = String(body.vpaTier || "ALL").trim().toUpperCase();
      if (!["ALL", "TRIAL", "CLEAN"].includes(rawTier)) {
        return res.status(400).json({
          success: false,
          error: "INVALID_VPA_TIER",
          message: "vpaTier must be ALL, TRIAL, or CLEAN"
        });
      }
      const accountId = body.accountId || `acc_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      const created = await accountModel.create({
        accountId,
        merchantId: body.merchantId,
        upiId: body.upiId,
        payeeName: body.payeeName,
        bankName: body.bankName || "",
        accountNumber: body.accountNumber || "",
        ifscCode: body.ifscCode || "",
        accountHolderName: body.accountHolderName || body.payeeName || "",
        accountLast4: body.accountLast4 || "",
        dailyLimitMinor: Number(body.dailyLimitMinor ?? 5000000),
        dailyUsedMinor: Number(body.dailyUsedMinor ?? 0),
        txCountToday: Number(body.txCountToday ?? 0),
        txCountLimit: Number(body.txCountLimit ?? 50),
        dailyResetDate: body.dailyResetDate || getIstDateKey(nowFn()),
        monthlyLimitMinor: Number(body.monthlyLimitMinor ?? 150000000),
        monthlyUsedMinor: Number(body.monthlyUsedMinor ?? 0),
        minTxAmountMinor: Number(body.minTxAmountMinor ?? 0),
        maxTxAmountMinor: Number(body.maxTxAmountMinor ?? 10000000),
        cooldownSeconds: Number(body.cooldownSeconds ?? 0),
        lastUsedAt: null,
        priorityWeight: Number(body.priorityWeight ?? 100),
        vpaTier: rawTier,
        healthStatus: body.healthStatus || "ACTIVE",
        quarantineReason: null
      });
      const accObj = typeof created?.toObject === "function" ? created.toObject() : created;

      await auditService.logEvent({
        merchantId: body.merchantId,
        actorType: "FOUNDER",
        actorId: req.garudaContext?.actorId || "founder",
        action: "COLLECTION_ACCOUNT_CREATED",
        entityType: "COLLECTION_ACCOUNT",
        entityId: accountId,
        oldState: null,
        newState: { upiId: accObj.upiId, dailyLimitMinor: accObj.dailyLimitMinor, txCountLimit: accObj.txCountLimit }
      });

      return res.status(201).json({ success: true, account: accObj });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  async function handleAccountPatch(req, res) {
    try {
      const body = req.body || {};
      const accountId = req.params.accountId || body.accountId;
      if (!accountId) {
        return res.status(400).json({
          success: false,
          error: "ACCOUNT_ID_REQUIRED",
          message: "accountId is required"
        });
      }
      const allowedFields = [
        "upiId",
        "payeeName",
        "bankName",
        "accountNumber",
        "ifscCode",
        "accountHolderName",
        "accountLast4",
        "dailyLimitMinor",
        "txCountLimit",
        "monthlyLimitMinor",
        "minTxAmountMinor",
        "maxTxAmountMinor",
        "cooldownSeconds",
        "priorityWeight",
        "vpaTier",
        "healthStatus",
        "quarantineReason"
      ];
      const updates = {};
      for (const field of allowedFields) {
        if (body[field] !== undefined) updates[field] = body[field];
      }
      if (updates.vpaTier !== undefined) {
        const tierUpper = String(updates.vpaTier).trim().toUpperCase();
        if (!["ALL", "TRIAL", "CLEAN"].includes(tierUpper)) {
          return res.status(400).json({
            success: false,
            error: "INVALID_VPA_TIER",
            message: "vpaTier must be ALL, TRIAL, or CLEAN"
          });
        }
        updates.vpaTier = tierUpper;
      }
      const updated = await accountModel.findOneAndUpdate(
        { accountId },
        { $set: updates },
        { new: true }
      );
      if (!updated) {
        return res.status(404).json({ success: false, error: "ACCOUNT_NOT_FOUND" });
      }
      const accObj = typeof updated?.toObject === "function" ? updated.toObject() : updated;
      return res.json({ success: true, account: accObj });
    } catch (err) {
      return handleMqrError(res, err);
    }
  }

  router.patch("/admin/accounts", requireFounderContext, handleAccountPatch);
  router.patch("/admin/accounts/:accountId", requireFounderContext, handleAccountPatch);

  router.post("/admin/reconcile/utr", requireFounderContext, async (req, res) => {
    try {
      const { merchantId, ledgerId, utr, decision, note } = req.body || {};
      const result = await sessionService.reconcileUtr({
        merchantId,
        ledgerId,
        utr,
        decision,
        note,
        actorId: req.garudaContext?.actorId || "founder",
        actorType: "FOUNDER"
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/admin/commissions/summary", requireFounderContext, async (req, res) => {
    try {
      const merchantId = req.query?.merchantId;
      if (!merchantId) {
        return res.status(400).json({
          success: false,
          error: "MERCHANT_ID_REQUIRED",
          message: "merchantId query param is required"
        });
      }
      const summary = await commissionService.getMerchantCommissionSummary(merchantId);
      return res.json({ success: true, summary });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/admin/commissions/ledger", requireFounderContext, async (req, res) => {
    try {
      const merchantId = req.query?.merchantId;
      if (!merchantId) {
        return res.status(400).json({
          success: false,
          error: "MERCHANT_ID_REQUIRED",
          message: "merchantId query param is required"
        });
      }
      const entries = await commissionService.getCommissionLedger({
        merchantId,
        limit: Number(req.query?.limit || 100)
      });
      return res.json({ success: true, entries });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/admin/commissions/:commissionId/settlement", requireFounderContext, async (req, res) => {
    try {
      const updated = await commissionService.updateSettlementStatus({
        commissionId: req.params.commissionId,
        settlementStatus: req.body?.settlementStatus,
        note: req.body?.note || "",
        actorId: req.garudaContext?.actorId || "founder"
      });
      return res.json({ success: true, entry: updated });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/admin/exceptions/report", requireFounderContext, async (req, res) => {
    try {
      const report = await sessionService.getExceptionsReport({
        merchantId: req.query?.merchantId
      });
      return res.json({ success: true, report });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/admin/exceptions/exposure", requireFounderContext, async (req, res) => {
    try {
      const result = await sessionService.logComplaintExposure({
        ...(req.body || {}),
        actorId: req.garudaContext?.actorId || "founder"
      });
      return res.status(201).json({ success: true, ...result });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/admin/evidence/export/:merchantId", requireFounderContext, async (req, res) => {
    try {
      const bundle = await sessionService.exportBsaEvidence({
        merchantId: req.params.merchantId,
        exposureId: req.query?.exposureId,
        ledgerId: req.query?.ledgerId,
        custodianName: req.query?.custodianName,
        technicalExpertName: req.query?.technicalExpertName
      });
      return res.json({ success: true, bundle });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  // Admin read endpoints for Private Founder / Admin UI
  router.get("/admin/merchants", requireFounderContext, async (_req, res) => {
    try {
      const merchants = await findMany(merchantModel, {});
      const safeMerchants = (merchants || []).map(({ managerPinHash: _omit, ...rest }) => rest);
      return res.json({ success: true, merchants: safeMerchants });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/admin/operators", requireFounderContext, async (req, res) => {
    try {
      const filter = req.query?.merchantId ? { merchantId: req.query.merchantId } : {};
      const operators = await findMany(operatorModel, filter);
      const safeOps = (operators || []).map(({ pinHash: _omit, ...rest }) => rest);
      return res.json({ success: true, operators: safeOps });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/admin/devices", requireFounderContext, async (req, res) => {
    try {
      const filter = {};
      if (req.query?.merchantId) filter.merchantId = req.query.merchantId;
      if (req.query?.bindStatus) filter.bindStatus = req.query.bindStatus;
      const devices = await findMany(deviceModel, filter);
      return res.json({ success: true, devices: devices || [] });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/admin/flows", requireFounderContext, async (req, res) => {
    try {
      const filter = req.query?.merchantId ? { merchantId: req.query.merchantId } : {};
      const flows = await findMany(flowModel, filter);
      return res.json({ success: true, flows: flows || [] });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/admin/ledger", requireFounderContext, async (req, res) => {
    try {
      const filter = {};
      if (req.query?.merchantId) filter.merchantId = req.query.merchantId;
      if (req.query?.paymentState) filter.paymentState = req.query.paymentState;
      const q = paymentLedgerModel.find(filter);
      if (typeof q?.sort === "function") q.sort({ createdAt: -1 });
      if (typeof q?.limit === "function") q.limit(Number(req.query?.limit || 100));
      const entries = typeof q?.lean === "function" ? await q.lean() : await q;
      return res.json({ success: true, entries: entries || [] });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/admin/kill-switch/status", requireFounderContext, async (_req, res) => {
    return res.json({
      success: true,
      killSwitch: {
        globalPaused: Boolean(killSwitchState.globalPaused),
        reason: killSwitchState.reason || null,
        updatedAt: killSwitchState.updatedAt || null
      }
    });
  });

  router.get("/admin/audit", requireFounderContext, async (req, res) => {
    try {
      const filter = req.query?.merchantId ? { merchantId: req.query.merchantId } : {};
      const q = auditModel.find(filter);
      if (typeof q?.sort === "function") q.sort({ createdAt: -1 });
      if (typeof q?.limit === "function") q.limit(Number(req.query?.limit || 50));
      const events = typeof q?.lean === "function" ? await q.lean() : await q;
      return res.json({ success: true, events: events || [] });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/admin/audit/verify", requireFounderContext, async (req, res) => {
    try {
      const merchantId = req.query?.merchantId;
      if (!merchantId) {
        return res.status(400).json({
          success: false,
          error: "MERCHANT_ID_REQUIRED",
          message: "merchantId query param is required"
        });
      }
      try {
        const verification = await auditService.verifyChainIntegrity(merchantId);
        return res.json({ success: true, verification });
      } catch (err) {
        if (err?.errorCode === "AUDIT_TAMPERING_DETECTED") {
          return res.json({
            success: true,
            verification: {
              valid: false,
              tampered: true,
              merchantId,
              seqId: err.seqId ?? null,
              message: err.message
            }
          });
        }
        throw err;
      }
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.get("/admin/blacklist", requireFounderContext, async (req, res) => {
    try {
      const filter = {};
      if (req.query?.status) filter.status = String(req.query.status).trim().toUpperCase();
      const q = globalBlacklistModel.find(filter);
      if (typeof q?.sort === "function") q.sort({ createdAt: -1 });
      const entries = typeof q?.lean === "function" ? await q.lean() : await q;
      return res.json({ success: true, entries: entries || [] });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/admin/blacklist", requireFounderContext, async (req, res) => {
    try {
      const body = req.body || {};
      const actorId = req.garudaContext?.actorId || "founder";
      const entry = await sessionService.addToGlobalBlacklist({
        identifier: body.identifier,
        identifierType: body.identifierType || "PAYER_REF",
        reason: body.reason || "Admin manual block",
        sourceType: "ADMIN_MANUAL",
        sourceMerchantId: body.sourceMerchantId || "",
        sourceRef: body.sourceRef || "",
        actorId
      });
      await auditService.logEvent({
        merchantId: body.sourceMerchantId || "GLOBAL",
        actorType: "FOUNDER",
        actorId,
        action: "GLOBAL_BLACKLIST_BLOCKED",
        entityType: "GLOBAL_BLACKLIST",
        entityId: entry.blacklistId,
        oldState: null,
        newState: {
          identifierType: entry.identifierType,
          identifierHash: entry.identifierHash,
          reason: entry.reason
        }
      });
      return res.status(201).json({ success: true, entry });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  router.post("/admin/blacklist/:blacklistId/unblock", requireFounderContext, async (req, res) => {
    try {
      const actorId = req.garudaContext?.actorId || "founder";
      const reason = String(req.body?.reason || "Admin manual unblock").trim();
      const existing = await findOne(globalBlacklistModel, { blacklistId: req.params.blacklistId });
      if (!existing) {
        return res.status(404).json({ success: false, error: "BLACKLIST_ENTRY_NOT_FOUND" });
      }
      const updated = await globalBlacklistModel.findOneAndUpdate(
        { blacklistId: req.params.blacklistId },
        {
          $set: {
            status: "UNBLOCKED",
            unblockedBy: actorId,
            unblockedAt: nowFn(),
            unblockReason: reason
          }
        },
        { new: true }
      );
      const entryObj = typeof updated?.toObject === "function" ? updated.toObject() : updated;
      await auditService.logEvent({
        merchantId: existing.sourceMerchantId || "GLOBAL",
        actorType: "FOUNDER",
        actorId,
        action: "GLOBAL_BLACKLIST_UNBLOCKED",
        entityType: "GLOBAL_BLACKLIST",
        entityId: req.params.blacklistId,
        oldState: { status: existing.status },
        newState: { status: "UNBLOCKED", unblockReason: reason }
      });
      return res.json({ success: true, entry: entryObj });
    } catch (err) {
      return handleMqrError(res, err);
    }
  });

  return router;
}

const defaultRouter = createMqrRouter();
defaultRouter.createMqrRouter = createMqrRouter;

module.exports = defaultRouter;
