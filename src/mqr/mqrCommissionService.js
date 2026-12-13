/**
 * 🦅 GARUDA OS — MQR COMMISSION LEDGER SERVICE
 * Integer-paise 4% (400 bps = 200 bps GARUDA + 200 bps Partner) calculator
 * reusing `computeBpsFeeMinor` from `src/fintech/persistenceRepository.js`.
 *
 * Invariants:
 * - Zero IEEE-754 floating-point drift (all math in integer paise via BigInt bps helper).
 * - Strict separation between PROVISIONAL (UTR_SUBMITTED) and VERIFIED (BANK_VERIFIED).
 * - Append-only reversals: original ACCRUAL records are never deleted or overwritten.
 */

const crypto = require("crypto");
const { computeBpsFeeMinor } = require("../fintech/persistenceRepository");
const { MqrCommissionLedger, getIstDateKey } = require("./models");

class MqrCommissionError extends Error {
  constructor(message, errorCode = "MQR_COMMISSION_ERROR", httpStatus = 400) {
    super(`[MQR_COMMISSION] ${message} (${errorCode})`);
    this.name = "MqrCommissionError";
    this.errorCode = errorCode;
    this.httpStatus = httpStatus;
  }
}

class MqrCommissionService {
  /**
   * @param {object} options
   * @param {object} [options.commissionModel]
   * @param {object} [options.auditService]
   */
  constructor(options = {}) {
    this.commissionModel = options.commissionModel || MqrCommissionLedger;
    this.auditService = options.auditService || null;
  }

  /**
   * Computes exact integer-paise 4% (400 bps) split 50:50 (200 GARUDA + 200 Partner).
   * Guarantees garudaFeeMinor + partnerFeeMinor === totalFeeMinor.
   */
  calculateSplitMinor(
    principalMinor,
    { totalRateBps = 400, garudaShareBps = 200, partnerShareBps = 200 } = {}
  ) {
    const p = Number(principalMinor);
    if (!Number.isInteger(p) || p <= 0) {
      throw new MqrCommissionError(
        "principalMinor must be a positive integer (paise)",
        "INVALID_PRINCIPAL_MINOR",
        400
      );
    }
    const totalBps = Number(totalRateBps);
    const garudaBps = Number(garudaShareBps);
    const partnerBps = Number(partnerShareBps);
    if (
      !Number.isInteger(totalBps) ||
      totalBps < 0 ||
      !Number.isInteger(garudaBps) ||
      garudaBps < 0 ||
      !Number.isInteger(partnerBps) ||
      partnerBps < 0
    ) {
      throw new MqrCommissionError(
        "BPS rates must be non-negative integers",
        "INVALID_BPS_SPLIT",
        400
      );
    }
    if (garudaBps + partnerBps !== totalBps) {
      throw new MqrCommissionError(
        `garudaShareBps (${garudaShareBps}) + partnerShareBps (${partnerShareBps}) must equal totalRateBps (${totalRateBps})`,
        "INVALID_BPS_SPLIT",
        400
      );
    }

    const totalFeeMinor = computeBpsFeeMinor(p, totalBps);
    const garudaFeeMinor =
      totalBps === 0
        ? 0
        : Math.min(totalFeeMinor, computeBpsFeeMinor(p, garudaBps));
    const partnerFeeMinor = totalFeeMinor - garudaFeeMinor;

    return {
      principalMinor: p,
      totalRateBps: totalBps,
      totalFeeMinor,
      garudaShareBps: garudaBps,
      garudaFeeMinor,
      partnerShareBps: partnerBps,
      partnerFeeMinor
    };
  }

  async _findOne(filter) {
    const q = this.commissionModel.findOne(filter);
    return typeof q?.lean === "function" ? await q.lean() : await q;
  }

  async _findMany(filter) {
    const q = this.commissionModel.find(filter);
    return typeof q?.lean === "function" ? await q.lean() : await q;
  }

  /**
   * Records a PROVISIONAL commission accrual on UTR_SUBMITTED.
   * Idempotent: if an accrual for ledgerId already exists, returns it without duplicating.
   */
  async recordProvisionalAccrual({
    ledgerId,
    merchantId,
    principalMinor,
    totalRateBps = 400,
    garudaShareBps = 200,
    partnerShareBps = 200,
    actorId = "SYSTEM"
  }) {
    if (!ledgerId || !merchantId) {
      throw new MqrCommissionError("ledgerId and merchantId are required", "MISSING_FIELDS", 400);
    }

    const existing = await this._findOne({ ledgerId, entryType: "ACCRUAL" });
    if (existing) {
      return existing;
    }

    const split = this.calculateSplitMinor(principalMinor, {
      totalRateBps,
      garudaShareBps,
      partnerShareBps
    });

    const commissionId = `comm_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const doc = {
      commissionId,
      ledgerId,
      referenceLedgerId: ledgerId,
      merchantId,
      entryType: "ACCRUAL",
      ...split,
      accrualState: "PROVISIONAL",
      settlementStatus: "UNSETTLED",
      actorId
    };

    const created = await this.commissionModel.create(doc);
    const result = typeof created.toObject === "function" ? created.toObject() : created;

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId,
        actorType: "SYSTEM",
        actorId,
        action: "COMMISSION_PROVISIONAL_ACCRUAL",
        entityType: "COMMISSION_LEDGER",
        entityId: commissionId,
        oldState: null,
        newState: {
          ledgerId,
          principalMinor: split.principalMinor,
          totalFeeMinor: split.totalFeeMinor,
          garudaFeeMinor: split.garudaFeeMinor,
          partnerFeeMinor: split.partnerFeeMinor,
          accrualState: "PROVISIONAL"
        }
      });
    }

    return result;
  }

  /**
   * Promotes a PROVISIONAL accrual to VERIFIED when BANK_VERIFIED is confirmed.
   */
  async promoteToVerified({
    ledgerId,
    merchantId,
    principalMinor,
    totalRateBps = 400,
    garudaShareBps = 200,
    partnerShareBps = 200,
    verifiedBy = "BANK_RECON_ENGINE"
  }) {
    if (!ledgerId) {
      throw new MqrCommissionError("ledgerId is required", "MISSING_FIELDS", 400);
    }

    const existingReversal = await this._findOne({
      referenceLedgerId: ledgerId,
      entryType: "REVERSAL"
    });
    if (existingReversal) {
      throw new MqrCommissionError(
        `Cannot verify already reversed commission for ledgerId "${ledgerId}"`,
        "COMMISSION_ALREADY_REVERSED",
        409
      );
    }

    const existing = await this._findOne({ ledgerId, entryType: "ACCRUAL" });
    if (!existing) {
      if (!merchantId || !principalMinor) {
        throw new MqrCommissionError(
          `No provisional accrual found for ledgerId "${ledgerId}"`,
          "ACCRUAL_NOT_FOUND",
          404
        );
      }
      const split = this.calculateSplitMinor(principalMinor, {
        totalRateBps,
        garudaShareBps,
        partnerShareBps
      });
      const commissionId = `comm_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
      const created = await this.commissionModel.create({
        commissionId,
        ledgerId,
        referenceLedgerId: ledgerId,
        merchantId,
        entryType: "ACCRUAL",
        ...split,
        accrualState: "VERIFIED",
        settlementStatus: "UNSETTLED",
        actorId: verifiedBy
      });
      const result = typeof created.toObject === "function" ? created.toObject() : created;

      if (this.auditService) {
        await this.auditService.logEvent({
          merchantId: result.merchantId,
          actorType: "SYSTEM",
          actorId: verifiedBy,
          action: "COMMISSION_VERIFIED",
          entityType: "COMMISSION_LEDGER",
          entityId: result.commissionId,
          oldState: null,
          newState: { accrualState: "VERIFIED", ledgerId }
        });
      }

      return result;
    }

    if (existing.accrualState === "REVERSED") {
      throw new MqrCommissionError(
        `Cannot verify already reversed commission for ledgerId "${ledgerId}"`,
        "COMMISSION_ALREADY_REVERSED",
        409
      );
    }
    if (existing.accrualState === "VERIFIED") {
      return existing;
    }

    const updated = await this.commissionModel.findOneAndUpdate(
      { ledgerId, entryType: "ACCRUAL", accrualState: "PROVISIONAL" },
      { $set: { accrualState: "VERIFIED", actorId: verifiedBy } },
      { new: true }
    );
    if (!updated) {
      throw new MqrCommissionError(
        `Commission state changed concurrently for ledgerId "${ledgerId}"`,
        "COMMISSION_STATE_CONFLICT",
        409
      );
    }
    const result = updated && typeof updated.toObject === "function" ? updated.toObject() : updated;

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId: result.merchantId,
        actorType: "SYSTEM",
        actorId: verifiedBy,
        action: "COMMISSION_VERIFIED",
        entityType: "COMMISSION_LEDGER",
        entityId: result.commissionId,
        oldState: { accrualState: "PROVISIONAL" },
        newState: { accrualState: "VERIFIED", ledgerId }
      });
    }

    return result;
  }

  /**
   * Appends an immutable REVERSAL entry (negative fee) without deleting the original ACCRUAL.
   * Idempotent: prevents duplicate reversal for the same ledgerId.
   */
  async recordReversal({ ledgerId, reason = "DISPUTED_OR_REJECTED", actorId = "RISK_ENGINE" }) {
    if (!ledgerId) {
      throw new MqrCommissionError("ledgerId is required", "MISSING_FIELDS", 400);
    }

    const original = await this._findOne({ ledgerId, entryType: "ACCRUAL" });
    if (!original) {
      throw new MqrCommissionError(
        `Original accrual not found for ledgerId "${ledgerId}"`,
        "ACCRUAL_NOT_FOUND",
        404
      );
    }

    const existingReversal = await this._findOne({
      referenceLedgerId: ledgerId,
      entryType: "REVERSAL"
    });
    if (existingReversal) {
      return existingReversal;
    }

    const commissionId = `comm_rev_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const reversalDoc = {
      commissionId,
      ledgerId: `${ledgerId}:REVERSAL:${commissionId}`,
      referenceLedgerId: ledgerId,
      merchantId: original.merchantId,
      entryType: "REVERSAL",
      principalMinor: -Math.abs(Number(original.principalMinor)),
      totalRateBps: original.totalRateBps,
      totalFeeMinor: -Math.abs(Number(original.totalFeeMinor)),
      garudaShareBps: original.garudaShareBps,
      garudaFeeMinor: -Math.abs(Number(original.garudaFeeMinor)),
      partnerShareBps: original.partnerShareBps,
      partnerFeeMinor: -Math.abs(Number(original.partnerFeeMinor)),
      accrualState: "REVERSED",
      settlementStatus: "REVERSED",
      reason,
      actorId
    };

    const created = await this.commissionModel.create(reversalDoc);
    const result = typeof created.toObject === "function" ? created.toObject() : created;

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId: original.merchantId,
        actorType: "SYSTEM",
        actorId,
        action: "COMMISSION_REVERSAL_APPENDED",
        entityType: "COMMISSION_LEDGER",
        entityId: commissionId,
        oldState: { originalCommissionId: original.commissionId, accrualState: original.accrualState },
        newState: {
          entryType: "REVERSAL",
          totalFeeMinor: reversalDoc.totalFeeMinor,
          garudaFeeMinor: reversalDoc.garudaFeeMinor,
          partnerFeeMinor: reversalDoc.partnerFeeMinor,
          reason
        }
      });
    }

    return result;
  }

  /**
   * Summarizes Provisional, Verified, Reversed, and Net Payable fees for a merchant.
   */
  async getMerchantCommissionSummary(merchantId) {
    const entries = await this._findMany({ merchantId });
    const accrualByLedgerId = new Map();
    for (const e of entries || []) {
      if (e.entryType === "ACCRUAL") {
        accrualByLedgerId.set(e.ledgerId, e);
      }
    }

    let provisionalTotalMinor = 0;
    let provisionalGarudaMinor = 0;
    let provisionalPartnerMinor = 0;

    let verifiedTotalMinor = 0;
    let verifiedGarudaMinor = 0;
    let verifiedPartnerMinor = 0;

    let reversedTotalMinor = 0;
    let reversedGarudaMinor = 0;
    let reversedPartnerMinor = 0;

    let verifiedReversedTotalMinor = 0;
    let verifiedReversedGarudaMinor = 0;
    let verifiedReversedPartnerMinor = 0;

    let provisionalReversedTotalMinor = 0;
    let provisionalReversedGarudaMinor = 0;
    let provisionalReversedPartnerMinor = 0;

    const dailyMap = new Map();
    const ensureDay = (istDate) => {
      if (!dailyMap.has(istDate)) {
        dailyMap.set(istDate, {
          istDate,
          txnCount: 0,
          verifiedTxnCount: 0,
          provisionalTxnCount: 0,
          reversedCount: 0,
          verifiedVolumeMinor: 0,
          provisionalVolumeMinor: 0,
          totalFeeMinor: 0,
          garudaFeeMinor: 0,
          partnerFeeMinor: 0,
          reversedFeeMinor: 0
        });
      }
      return dailyMap.get(istDate);
    };

    for (const e of entries || []) {
      const istDate = getIstDateKey(e.createdAt || new Date());
      const day = ensureDay(istDate);

      if (e.entryType === "ACCRUAL" && e.accrualState === "PROVISIONAL") {
        provisionalTotalMinor += Number(e.totalFeeMinor || 0);
        provisionalGarudaMinor += Number(e.garudaFeeMinor || 0);
        provisionalPartnerMinor += Number(e.partnerFeeMinor || 0);

        day.txnCount += 1;
        day.provisionalTxnCount += 1;
        day.provisionalVolumeMinor += Number(e.principalMinor || 0);
        day.totalFeeMinor += Number(e.totalFeeMinor || 0);
        day.garudaFeeMinor += Number(e.garudaFeeMinor || 0);
        day.partnerFeeMinor += Number(e.partnerFeeMinor || 0);
      } else if (e.entryType === "ACCRUAL" && e.accrualState === "VERIFIED") {
        verifiedTotalMinor += Number(e.totalFeeMinor || 0);
        verifiedGarudaMinor += Number(e.garudaFeeMinor || 0);
        verifiedPartnerMinor += Number(e.partnerFeeMinor || 0);

        day.txnCount += 1;
        day.verifiedTxnCount += 1;
        day.verifiedVolumeMinor += Number(e.principalMinor || 0);
        day.totalFeeMinor += Number(e.totalFeeMinor || 0);
        day.garudaFeeMinor += Number(e.garudaFeeMinor || 0);
        day.partnerFeeMinor += Number(e.partnerFeeMinor || 0);
      } else if (e.entryType === "REVERSAL" && e.accrualState === "REVERSED") {
        const t = Number(e.totalFeeMinor || 0);
        const g = Number(e.garudaFeeMinor || 0);
        const p = Number(e.partnerFeeMinor || 0);
        reversedTotalMinor += t;
        reversedGarudaMinor += g;
        reversedPartnerMinor += p;

        day.reversedCount += 1;
        day.reversedFeeMinor += Math.abs(t);
        day.totalFeeMinor += t;
        day.garudaFeeMinor += g;
        day.partnerFeeMinor += p;

        const orig = accrualByLedgerId.get(e.referenceLedgerId);
        if (orig && orig.accrualState === "PROVISIONAL") {
          provisionalReversedTotalMinor += t;
          provisionalReversedGarudaMinor += g;
          provisionalReversedPartnerMinor += p;
        } else {
          verifiedReversedTotalMinor += t;
          verifiedReversedGarudaMinor += g;
          verifiedReversedPartnerMinor += p;
        }
      }
    }

    const dailyBreakdown = Array.from(dailyMap.values()).sort((a, b) =>
      b.istDate.localeCompare(a.istDate)
    );

    return {
      merchantId,
      provisional: {
        totalFeeMinor: provisionalTotalMinor,
        garudaFeeMinor: provisionalGarudaMinor,
        partnerFeeMinor: provisionalPartnerMinor
      },
      verified: {
        totalFeeMinor: verifiedTotalMinor,
        garudaFeeMinor: verifiedGarudaMinor,
        partnerFeeMinor: verifiedPartnerMinor
      },
      reversed: {
        totalFeeMinor: reversedTotalMinor,
        garudaFeeMinor: reversedGarudaMinor,
        partnerFeeMinor: reversedPartnerMinor
      },
      netProvisionalAfterReversals: {
        totalFeeMinor: provisionalTotalMinor + provisionalReversedTotalMinor,
        garudaFeeMinor: provisionalGarudaMinor + provisionalReversedGarudaMinor,
        partnerFeeMinor: provisionalPartnerMinor + provisionalReversedPartnerMinor
      },
      netVerifiedAfterReversals: {
        totalFeeMinor: verifiedTotalMinor + verifiedReversedTotalMinor,
        garudaFeeMinor: verifiedGarudaMinor + verifiedReversedGarudaMinor,
        partnerFeeMinor: verifiedPartnerMinor + verifiedReversedPartnerMinor
      },
      dailyBreakdown,
      entryCount: (entries || []).length
    };
  }

  async getCommissionLedger({ merchantId, limit = 100 } = {}) {
    if (!merchantId) {
      throw new MqrCommissionError("merchantId is required", "MISSING_FIELDS", 400);
    }
    const entries = await this._findMany({ merchantId });
    const sorted = (entries || [])
      .map((e) => ({
        ...e,
        istDate: getIstDateKey(e.createdAt || new Date())
      }))
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    return sorted.slice(0, Number(limit || 100));
  }

  async updateSettlementStatus({ commissionId, settlementStatus, actorId = "FOUNDER", note = "" }) {
    const allowed = new Set(["UNSETTLED", "INVOICED", "SETTLED", "WAIVED"]);
    const nextStatus = String(settlementStatus || "").trim().toUpperCase();
    if (!commissionId || !allowed.has(nextStatus)) {
      throw new MqrCommissionError(
        "commissionId and valid settlementStatus (UNSETTLED, INVOICED, SETTLED, WAIVED) are required",
        "INVALID_SETTLEMENT_STATUS",
        400
      );
    }
    const existing = await this._findOne({ commissionId });
    if (!existing) {
      throw new MqrCommissionError(`Commission entry "${commissionId}" not found`, "COMMISSION_NOT_FOUND", 404);
    }
    if (existing.accrualState === "REVERSED" || existing.entryType === "REVERSAL") {
      throw new MqrCommissionError(
        "Cannot change settlementStatus of a REVERSED commission entry",
        "COMMISSION_REVERSED_LOCKED",
        409
      );
    }
    const updated = await this.commissionModel.findOneAndUpdate(
      { commissionId },
      { $set: { settlementStatus: nextStatus, reason: note || existing.reason || null } },
      { new: true }
    );
    const result = updated && typeof updated.toObject === "function" ? updated.toObject() : updated;

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId: existing.merchantId,
        actorType: "FOUNDER",
        actorId,
        action: `COMMISSION_SETTLEMENT_${nextStatus}`,
        entityType: "COMMISSION_LEDGER",
        entityId: commissionId,
        oldState: { settlementStatus: existing.settlementStatus },
        newState: { settlementStatus: nextStatus, note }
      });
    }
    return result;
  }
}

module.exports = {
  MqrCommissionError,
  MqrCommissionService
};
