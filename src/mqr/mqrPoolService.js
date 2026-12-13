/**
 * 🦅 GARUDA OS — MQR MULTI-ACCOUNT CAPACITY POOL ROUTER & PRE-QR GATEKEEPER
 * Anti-Freeze Transaction Management:
 * - Enforces configurable dailyLimitMinor (₹50,000 default) & txCountLimit (50 default)
 * - Flags WARNING_80 at >= 80% utilization
 * - Auto-rotates at 100% (BLOCKED_100) to next healthy account
 * - Fails closed with ALL_ACCOUNTS_EXHAUSTED when no healthy account can accept the QR
 * - Enforces cooldownSeconds and Pre-QR blacklist / I4C freeze gatekeeper
 */

const {
  getIstDateKey,
  extractCandidateIdentifierHashes,
  MqrMerchant,
  MqrCollectionAccount,
  MqrComplaintExposure,
  MqrGlobalBlacklist,
  MqrClientDirectory,
  MqrPaymentLedger
} = require("./models");

const DEFAULT_DAILY_LIMIT_MINOR = 5000000; // ₹50,000.00
const DEFAULT_TX_COUNT_LIMIT = 50;
const DEFAULT_SWEEP_THRESHOLD_MINOR = 2000000; // ₹20,000.00 increment sweep-out alert
const FREEZE_BLOCKING_STATUSES = new Set(["LIEN_MARKED", "ACCOUNT_FROZEN", "QUARANTINED"]);
const VALID_VPA_TIERS = new Set(["ALL", "TRIAL", "CLEAN"]);

class MqrPoolError extends Error {
  constructor(message, errorCode = "MQR_POOL_ERROR", httpStatus = 400, details = {}) {
    super(`[MQR_POOL] ${message} (${errorCode})`);
    this.name = "MqrPoolError";
    this.errorCode = errorCode;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

class MqrPoolService {
  /**
   * @param {object} options
   * @param {object} [options.merchantModel]
   * @param {object} [options.accountModel]
   * @param {object} [options.exposureModel]
   * @param {object} [options.auditService]
   * @param {Function} [options.nowFn]
   */
  constructor(options = {}) {
    this.merchantModel = options.merchantModel || MqrMerchant;
    this.accountModel = options.accountModel || MqrCollectionAccount;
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
    this.paymentLedgerModel =
      options.paymentLedgerModel !== undefined
        ? options.paymentLedgerModel
        : options.merchantModel
          ? null
          : MqrPaymentLedger;
    this.auditService = options.auditService || null;
    this.nowFn = typeof options.nowFn === "function" ? options.nowFn : () => new Date();
  }

  async _findOne(model, filter) {
    const q = model.findOne(filter);
    return typeof q?.lean === "function" ? await q.lean() : await q;
  }

  async _findMany(model, filter) {
    const q = model.find(filter);
    return typeof q?.lean === "function" ? await q.lean() : await q;
  }

  _computeSweepMeta(account, healthStatus, dailyUsedMinor, now) {
    const currentIstDay = getIstDateKey(now);
    const sweptDay = account.lastSweptAt ? getIstDateKey(account.lastSweptAt) : null;
    const isSweptCurrentCycle = Boolean(
      sweptDay &&
        (sweptDay === currentIstDay ||
          (account.dailyResetDate && sweptDay === account.dailyResetDate))
    );
    const sweptTodayMinor = isSweptCurrentCycle
      ? Number(account.lastSweptAmountMinor || 0)
      : 0;
    const unsweptMinor = Math.max(0, Number(dailyUsedMinor || 0) - sweptTodayMinor);
    const sweepThresholdMinor = Number(account.sweepThresholdMinor || DEFAULT_SWEEP_THRESHOLD_MINOR);
    const thresholdReached = unsweptMinor >= sweepThresholdMinor;
    const sweepOutRecommended =
      unsweptMinor > 0 &&
      (healthStatus === "WARNING_80" || healthStatus === "BLOCKED_100" || thresholdReached);
    const sweepOutReason = !sweepOutRecommended
      ? null
      : healthStatus === "BLOCKED_100"
        ? "ROTATED_100_SWEEP_NOW"
        : healthStatus === "WARNING_80"
          ? "THRESHOLD_80_SWEEP_SOON"
          : "SWEEP_THRESHOLD_20K_REACHED";
    return { unsweptMinor, sweepThresholdMinor, sweepOutRecommended, sweepOutReason };
  }

  /**
   * Computes utilization & healthStatus for an account snapshot.
   */
  evaluateAccountHealth(account, now = this.nowFn()) {
    const dailyLimitMinor = Number(account.dailyLimitMinor || DEFAULT_DAILY_LIMIT_MINOR);
    const txCountLimit = Number(account.txCountLimit || DEFAULT_TX_COUNT_LIMIT);
    const monthlyLimitMinor = Number(account.monthlyLimitMinor || 150000000);
    const dailyUsedMinor = Number(account.dailyUsedMinor || 0);
    const txCountToday = Number(account.txCountToday || 0);
    const monthlyUsedMinor = Number(account.monthlyUsedMinor || 0);

    if (account.healthStatus === "QUARANTINED_I4C") {
      return {
        healthStatus: "QUARANTINED_I4C",
        dailyPct: Math.min(100, Math.round((dailyUsedMinor / dailyLimitMinor) * 100)),
        txPct: Math.min(100, Math.round((txCountToday / txCountLimit) * 100)),
        warning80Triggered: false,
        ...this._computeSweepMeta(account, "QUARANTINED_I4C", dailyUsedMinor, now)
      };
    }

    if (account.healthStatus === "PAUSED") {
      return {
        healthStatus: "PAUSED",
        dailyPct: Math.min(100, Math.round((dailyUsedMinor / dailyLimitMinor) * 100)),
        txPct: Math.min(100, Math.round((txCountToday / txCountLimit) * 100)),
        warning80Triggered: false,
        ...this._computeSweepMeta(account, "PAUSED", dailyUsedMinor, now)
      };
    }

    const dailyExhausted = dailyUsedMinor >= dailyLimitMinor;
    const txExhausted = txCountToday >= txCountLimit;
    const monthlyExhausted = monthlyUsedMinor >= monthlyLimitMinor;

    if (dailyExhausted || txExhausted || monthlyExhausted) {
      return {
        healthStatus: "BLOCKED_100",
        dailyPct: Math.min(100, Math.round((dailyUsedMinor / dailyLimitMinor) * 100)),
        txPct: Math.min(100, Math.round((txCountToday / txCountLimit) * 100)),
        warning80Triggered: false,
        ...this._computeSweepMeta(account, "BLOCKED_100", dailyUsedMinor, now)
      };
    }

    const cooldownSeconds = Number(account.cooldownSeconds || 0);
    const inCooldown =
      cooldownSeconds > 0 &&
      account.lastUsedAt &&
      now.getTime() - new Date(account.lastUsedAt).getTime() < cooldownSeconds * 1000;

    const warning80ThresholdMinor = Math.floor(dailyLimitMinor * 0.8);
    const warning80ThresholdTx = Math.floor(txCountLimit * 0.8);
    const isWarning80 =
      dailyUsedMinor >= warning80ThresholdMinor || txCountToday >= warning80ThresholdTx;

    if (inCooldown) {
      return {
        healthStatus: "COOLDOWN",
        dailyPct: Math.round((dailyUsedMinor / dailyLimitMinor) * 100),
        txPct: Math.round((txCountToday / txCountLimit) * 100),
        warning80Triggered: isWarning80,
        ...this._computeSweepMeta(account, isWarning80 ? "WARNING_80" : "COOLDOWN", dailyUsedMinor, now)
      };
    }

    const finalHealth = isWarning80 ? "WARNING_80" : "ACTIVE";
    return {
      healthStatus: finalHealth,
      dailyPct: Math.round((dailyUsedMinor / dailyLimitMinor) * 100),
      txPct: Math.round((txCountToday / txCountLimit) * 100),
      warning80Triggered: isWarning80,
      ...this._computeSweepMeta(account, finalHealth, dailyUsedMinor, now)
    };
  }

  /**
   * Resets daily counters if dailyResetDate !== current IST date.
   * Never un-quarantines QUARANTINED_I4C or PAUSED accounts.
   */
  async _ensureDailyResetIfNeeded(account, todayKey) {
    if (account.dailyResetDate === todayKey) return account;

    const nextHealth =
      account.healthStatus === "QUARANTINED_I4C" || account.healthStatus === "PAUSED"
        ? account.healthStatus
        : "ACTIVE";

    const updated = await this.accountModel.findOneAndUpdate(
      {
        accountId: account.accountId,
        merchantId: account.merchantId,
        dailyResetDate: { $ne: todayKey }
      },
      {
        $set: {
          dailyUsedMinor: 0,
          txCountToday: 0,
          dailyResetDate: todayKey,
          healthStatus: nextHealth,
          lastSweptAmountMinor: 0
        }
      },
      { new: true }
    );
    if (updated) {
      return typeof updated.toObject === "function" ? updated.toObject() : updated;
    }
    const latest = await this._findOne(this.accountModel, {
      accountId: account.accountId,
      merchantId: account.merchantId
    });
    return latest || account;
  }

  /**
   * Pre-QR Gatekeeper: verifies merchant status, kill switch, payer blacklist,
   * and returns active I4C/freeze exposure accountIds to block.
   */
  async runPreQrGatekeeper({ merchantId, payerRef = "", payerVpa = "", phone = "", blacklistedRefs = [] }) {
    if (!merchantId) {
      throw new MqrPoolError("merchantId is required", "MERCHANT_REQUIRED", 400);
    }

    const merchant = await this._findOne(this.merchantModel, { merchantId });
    if (!merchant) {
      throw new MqrPoolError(`Merchant "${merchantId}" not found`, "MERCHANT_NOT_FOUND", 404);
    }
    if (merchant.killSwitchPaused) {
      throw new MqrPoolError(
        `Merchant "${merchantId}" is paused by kill switch`,
        "MERCHANT_KILL_SWITCH_ACTIVE",
        423
      );
    }
    if (merchant.status !== "ACTIVE") {
      throw new MqrPoolError(
        `Merchant "${merchantId}" is not ACTIVE (status=${merchant.status})`,
        "MERCHANT_NOT_ACTIVE",
        403
      );
    }

    const normalizedPayer = String(payerRef || "").trim().toLowerCase();
    if (normalizedPayer) {
      const combinedBlacklist = [
        ...(Array.isArray(merchant.blacklistedPayerRefs) ? merchant.blacklistedPayerRefs : []),
        ...(Array.isArray(blacklistedRefs) ? blacklistedRefs : [])
      ].map((r) => String(r || "").trim().toLowerCase());

      if (combinedBlacklist.includes(normalizedPayer)) {
        throw new MqrPoolError(
          `Payer reference "${payerRef}" is blacklisted`,
          "PAYER_BLACKLISTED",
          403,
          { payerRef }
        );
      }
    }

    if (this.globalBlacklistModel) {
      const candidateHashes = extractCandidateIdentifierHashes({ payerRef, payerVpa, phone });
      if (candidateHashes.length > 0) {
        const globalHits = await this._findMany(this.globalBlacklistModel, {
          identifierHash: { $in: candidateHashes },
          status: "ACTIVE"
        });
        if (Array.isArray(globalHits) && globalHits.length > 0) {
          throw new MqrPoolError(
            "Payer is blocked by global risk protection",
            "GLOBAL_PAYER_BLACKLISTED",
            403,
            { blocked: true }
          );
        }
      }
    }

    const exposures = await this._findMany(this.exposureModel, { merchantId });
    const frozenAccountIds = new Set();
    for (const exp of exposures || []) {
      if (FREEZE_BLOCKING_STATUSES.has(exp.freezeStatus) && exp.accountId) {
        frozenAccountIds.add(exp.accountId);
      }
    }

    return {
      allowed: true,
      merchant,
      frozenAccountIds
    };
  }

  /**
   * Determines whether a payer is VERIFIED (known in MqrClientDirectory or prior BANK_VERIFIED payment)
   * or NEW (first-time / unknown payer) for VPA tier isolation.
   */
  async resolvePayerTrustTier({ merchantId, payerRef = "", payerVpa = "", phone = "" }) {
    const trimmedRef = String(payerRef || "").trim();
    const lowerRef = trimmedRef.toLowerCase();
    const digits = String(phone || payerRef || "").replace(/\D/g, "");
    const last10 = digits.length >= 10 ? digits.slice(-10) : "";

    if (!trimmedRef && !last10 && !String(payerVpa || "").trim()) {
      return { payerTrust: "NEW", reason: "NO_PAYER_IDENTIFIER" };
    }

    if (this.clientDirectoryModel && (lowerRef || last10)) {
      const clients = await this._findMany(this.clientDirectoryModel, {
        merchantId,
        status: "ACTIVE"
      });
      const matchedClient = (clients || []).find((c) => {
        const cRef = String(c.payerRef || "").trim().toLowerCase();
        const cWaDigits = String(c.whatsappNumber || "").replace(/\D/g, "");
        const cLast10 = cWaDigits.length >= 10 ? cWaDigits.slice(-10) : "";
        if (lowerRef && cRef && cRef === lowerRef) return true;
        if (last10 && cLast10 && cLast10 === last10) return true;
        return false;
      });
      if (matchedClient) {
        return { payerTrust: "VERIFIED", reason: "CLIENT_DIRECTORY_MATCH" };
      }
    }

    if (this.paymentLedgerModel && lowerRef) {
      const priorVerified = await this._findOne(this.paymentLedgerModel, {
        merchantId,
        payerRef: trimmedRef,
        verificationStatus: "BANK_VERIFIED"
      });
      if (priorVerified) {
        return { payerTrust: "VERIFIED", reason: "PRIOR_BANK_VERIFIED_PAYMENT" };
      }
      const verifiedRows = await this._findMany(this.paymentLedgerModel, {
        merchantId,
        verificationStatus: "BANK_VERIFIED"
      });
      const ciMatch = (verifiedRows || []).find(
        (r) => String(r.payerRef || "").trim().toLowerCase() === lowerRef
      );
      if (ciMatch) {
        return { payerTrust: "VERIFIED", reason: "PRIOR_BANK_VERIFIED_PAYMENT" };
      }
    }

    return { payerTrust: "NEW", reason: "NEW_OR_UNVERIFIED_PAYER" };
  }

  /**
   * Selects the optimal healthy collection account for a QR session.
   * Fails closed with ALL_ACCOUNTS_EXHAUSTED when no account can safely accept the amount.
   */
  async selectAccountForQr({ merchantId, amountMinor, payerRef = "", payerVpa = "", phone = "", blacklistedRefs = [] }) {
    const amt = Number(amountMinor);
    if (!Number.isInteger(amt) || amt <= 0) {
      throw new MqrPoolError("amountMinor must be a positive integer (paise)", "INVALID_AMOUNT_MINOR", 400);
    }

    const now = this.nowFn();
    const todayKey = getIstDateKey(now);

    const { merchant, frozenAccountIds } = await this.runPreQrGatekeeper({
      merchantId,
      payerRef,
      payerVpa,
      phone,
      blacklistedRefs
    });

    const trustInfo = await this.resolvePayerTrustTier({
      merchantId,
      payerRef,
      payerVpa,
      phone
    });

    const rawAccounts = await this._findMany(this.accountModel, { merchantId });
    if (!rawAccounts || rawAccounts.length === 0) {
      throw new MqrPoolError(
        `No collection accounts configured for merchant "${merchantId}"`,
        "ALL_ACCOUNTS_EXHAUSTED",
        503,
        { reason: "NO_ACCOUNTS_CONFIGURED" }
      );
    }

    const eligible = [];
    const rejected = [];

    for (const rawAcc of rawAccounts) {
      const acc = await this._ensureDailyResetIfNeeded(rawAcc, todayKey);
      const evalResult = this.evaluateAccountHealth(acc, now);

      if (frozenAccountIds.has(acc.accountId) || evalResult.healthStatus === "QUARANTINED_I4C") {
        rejected.push({ accountId: acc.accountId, reason: "QUARANTINED_I4C" });
        continue;
      }
      if (evalResult.healthStatus === "PAUSED") {
        rejected.push({ accountId: acc.accountId, reason: "PAUSED" });
        continue;
      }
      if (evalResult.healthStatus === "BLOCKED_100") {
        rejected.push({ accountId: acc.accountId, reason: "BLOCKED_100" });
        continue;
      }
      if (evalResult.healthStatus === "COOLDOWN") {
        rejected.push({ accountId: acc.accountId, reason: "COOLDOWN" });
        continue;
      }

      const rawTier = String(acc.vpaTier || "ALL").trim().toUpperCase();
      const accTier = VALID_VPA_TIERS.has(rawTier) ? rawTier : "ALL";
      if (trustInfo.payerTrust === "NEW" && accTier === "CLEAN") {
        rejected.push({ accountId: acc.accountId, reason: "TIER_RESTRICTED_CLEAN_ONLY" });
        continue;
      }

      const minTx = Number(acc.minTxAmountMinor || 0);
      if (minTx > 0 && amt < minTx) {
        rejected.push({ accountId: acc.accountId, reason: "BELOW_MIN_TX_AMOUNT" });
        continue;
      }

      const maxTx = Number(acc.maxTxAmountMinor || 10000000);
      if (amt > maxTx) {
        rejected.push({ accountId: acc.accountId, reason: "EXCEEDS_MAX_TX_AMOUNT" });
        continue;
      }

      const dailyLimit = Number(acc.dailyLimitMinor || DEFAULT_DAILY_LIMIT_MINOR);
      const dailyUsed = Number(acc.dailyUsedMinor || 0);
      if (dailyUsed + amt > dailyLimit) {
        rejected.push({ accountId: acc.accountId, reason: "WOULD_EXCEED_DAILY_LIMIT" });
        continue;
      }

      const txLimit = Number(acc.txCountLimit || DEFAULT_TX_COUNT_LIMIT);
      const txToday = Number(acc.txCountToday || 0);
      if (txToday + 1 > txLimit) {
        rejected.push({ accountId: acc.accountId, reason: "WOULD_EXCEED_TX_COUNT_LIMIT" });
        continue;
      }

      const monthlyLimit = Number(acc.monthlyLimitMinor || 150000000);
      const monthlyUsed = Number(acc.monthlyUsedMinor || 0);
      if (monthlyUsed + amt > monthlyLimit) {
        rejected.push({ accountId: acc.accountId, reason: "WOULD_EXCEED_MONTHLY_LIMIT" });
        continue;
      }

      const tierScore =
        trustInfo.payerTrust === "VERIFIED"
          ? accTier === "CLEAN"
            ? 2
            : accTier === "ALL"
              ? 1
              : 0
          : accTier === "TRIAL"
            ? 2
            : 1;

      const slabSpecificity =
        minTx > 0 || maxTx < 10000000 ? 1 : 0;

      eligible.push({
        account: acc,
        evalResult,
        vpaTier: accTier,
        tierScore,
        slabSpecificity,
        slabSpan: Math.max(1, maxTx - minTx),
        utilizationRatio: dailyUsed / dailyLimit
      });
    }

    if (eligible.length === 0) {
      if (this.auditService) {
        await this.auditService.logEvent({
          merchantId,
          actorType: "SYSTEM",
          actorId: "MQR_POOL_ROUTER",
          action: "ALL_ACCOUNTS_EXHAUSTED",
          entityType: "COLLECTION_POOL",
          entityId: merchantId,
          oldState: null,
          newState: { amountMinor: amt, payerTrust: trustInfo.payerTrust, rejected }
        });
      }
      throw new MqrPoolError(
        `All collection accounts exhausted or unavailable for merchant "${merchantId}"`,
        "ALL_ACCOUNTS_EXHAUSTED",
        503,
        { merchantId, amountMinor: amt, payerTrust: trustInfo.payerTrust, rejected }
      );
    }

    // Sort: dedicated amount-slab match first, then best VPA tier match, then highest priorityWeight, then lowest daily utilization, then oldest lastUsedAt
    eligible.sort((a, b) => {
      const specDiff = b.slabSpecificity - a.slabSpecificity;
      if (specDiff !== 0) return specDiff;
      if (b.slabSpecificity === 1 && a.slabSpecificity === 1 && a.slabSpan !== b.slabSpan) {
        return a.slabSpan - b.slabSpan;
      }
      const tierDiff = b.tierScore - a.tierScore;
      if (tierDiff !== 0) return tierDiff;
      const pwDiff = Number(b.account.priorityWeight || 0) - Number(a.account.priorityWeight || 0);
      if (pwDiff !== 0) return pwDiff;
      const utilDiff = a.utilizationRatio - b.utilizationRatio;
      if (Math.abs(utilDiff) > 1e-9) return utilDiff;
      const aTime = a.account.lastUsedAt ? new Date(a.account.lastUsedAt).getTime() : 0;
      const bTime = b.account.lastUsedAt ? new Date(b.account.lastUsedAt).getTime() : 0;
      return aTime - bTime;
    });

    const chosen = eligible[0];
    return {
      merchant,
      account: chosen.account,
      healthStatus: chosen.evalResult.healthStatus,
      warning80Active: chosen.evalResult.warning80Triggered,
      payerTrust: trustInfo.payerTrust,
      payerTrustReason: trustInfo.reason,
      selectedVpaTier: chosen.vpaTier,
      rejectedAccounts: rejected
    };
  }

  /**
   * Atomically increments dailyUsedMinor, monthlyUsedMinor, txCountToday and updates healthStatus.
   */
  async recordAccountUsage({ merchantId, accountId, amountMinor }) {
    const amt = Number(amountMinor);
    if (!Number.isInteger(amt) || amt <= 0) {
      throw new MqrPoolError("amountMinor must be a positive integer", "INVALID_AMOUNT_MINOR", 400);
    }

    const now = this.nowFn();
    const todayKey = getIstDateKey(now);

    const existing = await this._findOne(this.accountModel, { merchantId, accountId });
    if (!existing) {
      throw new MqrPoolError(`Collection account "${accountId}" not found`, "ACCOUNT_NOT_FOUND", 404);
    }

    const resetAcc = await this._ensureDailyResetIfNeeded(existing, todayKey);
    const prevHealth = resetAcc.healthStatus;

    if (prevHealth === "QUARANTINED_I4C" || prevHealth === "PAUSED" || prevHealth === "BLOCKED_100") {
      throw new MqrPoolError(
        `Collection account "${accountId}" is not eligible for usage (healthStatus=${prevHealth})`,
        prevHealth,
        409,
        { accountId, healthStatus: prevHealth }
      );
    }

    const dailyLimit = Number(resetAcc.dailyLimitMinor || DEFAULT_DAILY_LIMIT_MINOR);
    const txLimit = Number(resetAcc.txCountLimit || DEFAULT_TX_COUNT_LIMIT);
    const monthlyLimit = Number(resetAcc.monthlyLimitMinor || 150000000);
    if (Number(resetAcc.dailyUsedMinor || 0) + amt > dailyLimit) {
      throw new MqrPoolError(
        `Usage would exceed dailyLimitMinor for account "${accountId}"`,
        "WOULD_EXCEED_DAILY_LIMIT",
        409,
        { accountId }
      );
    }
    if (Number(resetAcc.txCountToday || 0) + 1 > txLimit) {
      throw new MqrPoolError(
        `Usage would exceed txCountLimit for account "${accountId}"`,
        "WOULD_EXCEED_TX_COUNT_LIMIT",
        409,
        { accountId }
      );
    }
    if (Number(resetAcc.monthlyUsedMinor || 0) + amt > monthlyLimit) {
      throw new MqrPoolError(
        `Usage would exceed monthlyLimitMinor for account "${accountId}"`,
        "WOULD_EXCEED_MONTHLY_LIMIT",
        409,
        { accountId }
      );
    }

    const incremented = await this.accountModel.findOneAndUpdate(
      {
        merchantId,
        accountId,
        healthStatus: { $nin: ["QUARANTINED_I4C", "PAUSED", "BLOCKED_100"] }
      },
      {
        $inc: {
          dailyUsedMinor: amt,
          monthlyUsedMinor: amt,
          txCountToday: 1
        },
        $set: {
          lastUsedAt: now,
          dailyResetDate: todayKey
        }
      },
      { new: true }
    );
    if (!incremented) {
      throw new MqrPoolError(
        `Collection account "${accountId}" could not be updated atomically`,
        "ACCOUNT_STATE_CONFLICT",
        409,
        { accountId }
      );
    }

    const accObj =
      incremented && typeof incremented.toObject === "function"
        ? incremented.toObject()
        : incremented;

    // Evaluate health without COOLDOWN masking WARNING_80/BLOCKED_100 status persistence
    const evalWithoutCooldown = this.evaluateAccountHealth(
      { ...accObj, cooldownSeconds: 0 },
      now
    );

    let finalAccount = accObj;
    if (evalWithoutCooldown.healthStatus !== accObj.healthStatus) {
      const statusUpdated = await this.accountModel.findOneAndUpdate(
        {
          merchantId,
          accountId,
          dailyUsedMinor: accObj.dailyUsedMinor,
          txCountToday: accObj.txCountToday,
          healthStatus: accObj.healthStatus
        },
        { $set: { healthStatus: evalWithoutCooldown.healthStatus } },
        { new: true }
      );
      if (statusUpdated) {
        finalAccount =
          typeof statusUpdated.toObject === "function"
            ? statusUpdated.toObject()
            : statusUpdated;
      } else {
        const latestAcc = await this._findOne(this.accountModel, { merchantId, accountId });
        finalAccount = latestAcc || { ...accObj, healthStatus: evalWithoutCooldown.healthStatus };
      }
    }

    const warning80Triggered = evalWithoutCooldown.healthStatus === "WARNING_80";
    const rotatedOut = evalWithoutCooldown.healthStatus === "BLOCKED_100";

    if (this.auditService && (warning80Triggered || rotatedOut) && prevHealth !== evalWithoutCooldown.healthStatus) {
      await this.auditService.logEvent({
        merchantId,
        actorType: "SYSTEM",
        actorId: "MQR_POOL_ROUTER",
        action: rotatedOut ? "ACCOUNT_BLOCKED_100_ROTATED" : "ACCOUNT_WARNING_80_THRESHOLD",
        entityType: "COLLECTION_ACCOUNT",
        entityId: accountId,
        oldState: { healthStatus: prevHealth },
        newState: {
          healthStatus: evalWithoutCooldown.healthStatus,
          dailyUsedMinor: finalAccount.dailyUsedMinor,
          dailyLimitMinor: finalAccount.dailyLimitMinor,
          txCountToday: finalAccount.txCountToday,
          txCountLimit: finalAccount.txCountLimit
        }
      });
    }

    return {
      account: finalAccount,
      healthStatus: evalWithoutCooldown.healthStatus,
      warning80Triggered,
      rotatedOut,
      dailyPct: evalWithoutCooldown.dailyPct,
      txPct: evalWithoutCooldown.txPct
    };
  }

  /**
   * Quarantines a collection account immediately (e.g., on I4C/CyberCell/Lien notice).
   */
  async quarantineAccount({ merchantId, accountId, reason = "I4C_OR_FREEZE_EXPOSURE", actorId = "RISK_ENGINE" }) {
    const existing = await this._findOne(this.accountModel, { merchantId, accountId });
    if (!existing) {
      throw new MqrPoolError(`Collection account "${accountId}" not found`, "ACCOUNT_NOT_FOUND", 404);
    }

    const updated = await this.accountModel.findOneAndUpdate(
      { merchantId, accountId },
      {
        $set: {
          healthStatus: "QUARANTINED_I4C",
          quarantineReason: reason
        }
      },
      { new: true }
    );
    const accObj = updated && typeof updated.toObject === "function" ? updated.toObject() : updated;

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId,
        actorType: "SYSTEM",
        actorId,
        action: "ACCOUNT_QUARANTINED_I4C",
        entityType: "COLLECTION_ACCOUNT",
        entityId: accountId,
        oldState: { healthStatus: existing.healthStatus },
        newState: { healthStatus: "QUARANTINED_I4C", quarantineReason: reason }
      });
    }

    return accObj;
  }
}

module.exports = {
  DEFAULT_DAILY_LIMIT_MINOR,
  DEFAULT_TX_COUNT_LIMIT,
  DEFAULT_SWEEP_THRESHOLD_MINOR,
  MqrPoolError,
  MqrPoolService
};
