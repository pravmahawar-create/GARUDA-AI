const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  MqrMerchant,
  MqrOperator,
  MqrDevice,
  MqrBusinessFlow,
  MqrCollectionAccount,
  MqrQrSession,
  MqrPaymentLedger,
  MqrComplaintExposure,
  MqrCommissionLedger,
  MqrAuditLog
} = require("./models");
const { MqrPoolService, MqrPoolError } = require("./mqrPoolService");
const { MqrCommissionService, MqrCommissionError } = require("./mqrCommissionService");
const { MqrAuditService, MqrAuditTamperingError, GENESIS_HASH } = require("./mqrAuditService");

/**
 * Lightweight in-memory Mongoose-compatible collection adapter for offline unit tests.
 */
function createMemoryCollection(initialDocs = []) {
  const docs = initialDocs.map((d) => ({ ...d }));

  function matches(doc, filter = {}) {
    return Object.entries(filter).every(([k, v]) => {
      if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) {
        if ("$ne" in v) return doc[k] !== v.$ne;
        if ("$nin" in v) return !v.$nin.includes(doc[k]);
        if ("$in" in v) return v.$in.includes(doc[k]);
      }
      return doc[k] === v;
    });
  }

  function makeQuery(result) {
    let sortSpec = null;
    let limitCount = null;
    const q = {
      sort(spec) {
        sortSpec = spec;
        return q;
      },
      limit(n) {
        limitCount = n;
        return q;
      },
      async lean() {
        let out = Array.isArray(result) ? result.map((d) => ({ ...d })) : result ? { ...result } : null;
        if (Array.isArray(out) && sortSpec) {
          const [[field, dir]] = Object.entries(sortSpec);
          out.sort((a, b) => (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0) * dir);
        }
        if (Array.isArray(out) && limitCount !== null) {
          out = out.slice(0, limitCount);
        }
        return out;
      },
      then(resolve, reject) {
        return q.lean().then(resolve, reject);
      }
    };
    return q;
  }

  return {
    _docs: docs,
    find(filter = {}) {
      return makeQuery(docs.filter((d) => matches(d, filter)));
    },
    findOne(filter = {}) {
      return makeQuery(docs.find((d) => matches(d, filter)) || null);
    },
    async create(doc) {
      const copy = { ...doc };
      docs.push(copy);
      return { ...copy };
    },
    async findOneAndUpdate(filter, update = {}, options = {}) {
      const idx = docs.findIndex((d) => matches(d, filter));
      if (idx === -1) return null;
      const target = docs[idx];
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          target[k] = Number(target[k] || 0) + Number(v);
        }
      }
      if (update.$set) {
        for (const [k, v] of Object.entries(update.$set)) {
          target[k] = v;
        }
      }
      return options.new ? { ...target } : target;
    }
  };
}

test("1. All 10 MQR Mongoose models & defaults are properly registered", () => {
  const expectedCollections = [
    [MqrMerchant, "merchants"],
    [MqrOperator, "operators"],
    [MqrDevice, "devices"],
    [MqrBusinessFlow, "business_flows"],
    [MqrCollectionAccount, "collection_accounts"],
    [MqrQrSession, "qr_sessions"],
    [MqrPaymentLedger, "payment_ledger"],
    [MqrComplaintExposure, "complaint_exposure_ledger"],
    [MqrCommissionLedger, "commission_ledger"],
    [MqrAuditLog, "audit_logs"]
  ];

  for (const [Model, colName] of expectedCollections) {
    assert.equal(Model.collection.name, colName);
  }

  assert.equal(MqrMerchant.schema.path("commissionTotalBps").defaultValue, 400);
  assert.equal(MqrMerchant.schema.path("garudaShareBps").defaultValue, 200);
  assert.equal(MqrMerchant.schema.path("partnerShareBps").defaultValue, 200);
  assert.equal(MqrMerchant.schema.path("maxConcurrentSessionsPerOperator").defaultValue, 3);
  assert.equal(MqrMerchant.schema.path("sessionTtlSeconds").defaultValue, 86400);

  assert.equal(MqrCollectionAccount.schema.path("dailyLimitMinor").defaultValue, 5000000);
  assert.equal(MqrCollectionAccount.schema.path("txCountLimit").defaultValue, 50);
  assert.equal(MqrPaymentLedger.schema.path("utr").options.unique, true);
  assert.equal(MqrPaymentLedger.schema.path("utr").options.sparse, true);
  assert.equal(MqrCommissionLedger.schema.path("ledgerId").options.unique, true);
  assert.equal(MqrAuditLog.schema.path("eventId").options.unique, true);
});

test("2. Pool router triggers WARNING_80 at 80% and auto-rotates at 100% (₹50,000 daily limit)", async () => {
  let currentMs = Date.UTC(2026, 11, 11, 10, 0, 0);
  const nowFn = () => new Date(currentMs);
  const todayIst = "2026-12-11";

  const auditModel = createMemoryCollection();
  const auditService = new MqrAuditService({ auditModel, nowFn });

  const merchantModel = createMemoryCollection([
    { merchantId: "m_001", status: "ACTIVE", killSwitchPaused: false, blacklistedPayerRefs: [] }
  ]);
  const accountModel = createMemoryCollection([
    {
      accountId: "acc_1",
      merchantId: "m_001",
      upiId: "acc1@icici",
      payeeName: "Merchant Pool 1",
      dailyLimitMinor: 5000000,
      dailyUsedMinor: 0,
      txCountToday: 0,
      txCountLimit: 50,
      dailyResetDate: todayIst,
      monthlyLimitMinor: 150000000,
      monthlyUsedMinor: 0,
      maxTxAmountMinor: 10000000,
      cooldownSeconds: 0,
      priorityWeight: 200,
      healthStatus: "ACTIVE"
    },
    {
      accountId: "acc_2",
      merchantId: "m_001",
      upiId: "acc2@hdfc",
      payeeName: "Merchant Pool 2",
      dailyLimitMinor: 5000000,
      dailyUsedMinor: 0,
      txCountToday: 0,
      txCountLimit: 50,
      dailyResetDate: todayIst,
      monthlyLimitMinor: 150000000,
      monthlyUsedMinor: 0,
      maxTxAmountMinor: 10000000,
      cooldownSeconds: 0,
      priorityWeight: 100,
      healthStatus: "ACTIVE"
    }
  ]);
  const exposureModel = createMemoryCollection();

  const pool = new MqrPoolService({ merchantModel, accountModel, exposureModel, auditService, nowFn });

  // 1st txn: ₹40,000 (4000000 paise) -> hits 80% WARNING_80 on acc_1
  const sel1 = await pool.selectAccountForQr({ merchantId: "m_001", amountMinor: 4000000 });
  assert.equal(sel1.account.accountId, "acc_1");
  const usage1 = await pool.recordAccountUsage({ merchantId: "m_001", accountId: "acc_1", amountMinor: 4000000 });
  assert.equal(usage1.healthStatus, "WARNING_80");
  assert.equal(usage1.warning80Triggered, true);
  assert.equal(usage1.rotatedOut, false);

  // 2nd txn: ₹10,000 (1000000 paise) -> hits 100% BLOCKED_100 on acc_1
  const sel2 = await pool.selectAccountForQr({ merchantId: "m_001", amountMinor: 1000000 });
  assert.equal(sel2.account.accountId, "acc_1");
  assert.equal(sel2.warning80Active, true);
  const usage2 = await pool.recordAccountUsage({ merchantId: "m_001", accountId: "acc_1", amountMinor: 1000000 });
  assert.equal(usage2.healthStatus, "BLOCKED_100");
  assert.equal(usage2.rotatedOut, true);

  // 3rd txn: ₹5,000 -> auto-rotates to acc_2
  const sel3 = await pool.selectAccountForQr({ merchantId: "m_001", amountMinor: 500000 });
  assert.equal(sel3.account.accountId, "acc_2");
  assert.ok(sel3.rejectedAccounts.some((r) => r.accountId === "acc_1" && r.reason === "BLOCKED_100"));
});

test("3. Pool router rotates at 50 txns and fails closed with ALL_ACCOUNTS_EXHAUSTED when full", async () => {
  const nowFn = () => new Date(Date.UTC(2026, 11, 11, 11, 0, 0));
  const auditModel = createMemoryCollection();
  const auditService = new MqrAuditService({ auditModel, nowFn });

  const merchantModel = createMemoryCollection([
    { merchantId: "m_002", status: "ACTIVE", killSwitchPaused: false, blacklistedPayerRefs: [] }
  ]);
  const accountModel = createMemoryCollection([
    {
      accountId: "acc_tx_50",
      merchantId: "m_002",
      upiId: "tx50@sbi",
      payeeName: "TX50",
      dailyLimitMinor: 5000000,
      dailyUsedMinor: 490000,
      txCountToday: 49,
      txCountLimit: 50,
      dailyResetDate: "2026-12-11",
      monthlyLimitMinor: 150000000,
      monthlyUsedMinor: 490000,
      maxTxAmountMinor: 10000000,
      cooldownSeconds: 0,
      priorityWeight: 100,
      healthStatus: "WARNING_80"
    }
  ]);
  const exposureModel = createMemoryCollection();

  const pool = new MqrPoolService({ merchantModel, accountModel, exposureModel, auditService, nowFn });

  // 50th txn succeeds
  const sel = await pool.selectAccountForQr({ merchantId: "m_002", amountMinor: 10000 });
  assert.equal(sel.account.accountId, "acc_tx_50");
  const usage = await pool.recordAccountUsage({ merchantId: "m_002", accountId: "acc_tx_50", amountMinor: 10000 });
  assert.equal(usage.healthStatus, "BLOCKED_100");
  assert.equal(usage.rotatedOut, true);

  // 51st txn fails closed
  await assert.rejects(
    () => pool.selectAccountForQr({ merchantId: "m_002", amountMinor: 10000 }),
    (err) => err instanceof MqrPoolError && err.errorCode === "ALL_ACCOUNTS_EXHAUSTED" && err.httpStatus === 503
  );
});

test("4. Cooldown, IST daily reset, and Pre-QR gatekeeper (kill switch, blacklist, I4C exposure)", async () => {
  let currentMs = Date.UTC(2026, 11, 11, 12, 0, 0);
  const nowFn = () => new Date(currentMs);

  const merchantModel = createMemoryCollection([
    {
      merchantId: "m_003",
      status: "ACTIVE",
      killSwitchPaused: false,
      blacklistedPayerRefs: ["bad_payer_99"]
    },
    {
      merchantId: "m_paused",
      status: "ACTIVE",
      killSwitchPaused: true,
      blacklistedPayerRefs: []
    }
  ]);

  const accountModel = createMemoryCollection([
    {
      accountId: "acc_frozen",
      merchantId: "m_003",
      upiId: "frozen@axis",
      payeeName: "Frozen",
      dailyLimitMinor: 5000000,
      dailyUsedMinor: 0,
      txCountToday: 0,
      txCountLimit: 50,
      dailyResetDate: "2026-12-11",
      priorityWeight: 500,
      healthStatus: "ACTIVE"
    },
    {
      accountId: "acc_cool",
      merchantId: "m_003",
      upiId: "cool@icici",
      payeeName: "Cool",
      dailyLimitMinor: 5000000,
      dailyUsedMinor: 0,
      txCountToday: 0,
      txCountLimit: 50,
      dailyResetDate: "2026-12-11",
      cooldownSeconds: 60,
      lastUsedAt: new Date(currentMs - 10 * 1000), // 10s ago -> in cooldown
      priorityWeight: 200,
      healthStatus: "ACTIVE"
    },
    {
      accountId: "acc_yesterday_blocked",
      merchantId: "m_003",
      upiId: "reset@hdfc",
      payeeName: "Resettable",
      dailyLimitMinor: 5000000,
      dailyUsedMinor: 5000000,
      txCountToday: 50,
      txCountLimit: 50,
      dailyResetDate: "2026-12-10", // yesterday -> should reset to 0 & ACTIVE
      cooldownSeconds: 0,
      priorityWeight: 100,
      healthStatus: "BLOCKED_100"
    }
  ]);

  const exposureModel = createMemoryCollection([
    {
      exposureId: "exp_1",
      merchantId: "m_003",
      accountId: "acc_frozen",
      sourceAuthority: "I4C_NCRP",
      complaintRef: "NCRP-2026-999",
      freezeStatus: "ACCOUNT_FROZEN"
    }
  ]);

  const pool = new MqrPoolService({ merchantModel, accountModel, exposureModel, nowFn });

  // Kill switch blocks immediately
  await assert.rejects(
    () => pool.selectAccountForQr({ merchantId: "m_paused", amountMinor: 10000 }),
    (err) => err instanceof MqrPoolError && err.errorCode === "MERCHANT_KILL_SWITCH_ACTIVE"
  );

  // Blacklisted payerRef blocked
  await assert.rejects(
    () => pool.selectAccountForQr({ merchantId: "m_003", amountMinor: 10000, payerRef: "BAD_PAYER_99" }),
    (err) => err instanceof MqrPoolError && err.errorCode === "PAYER_BLACKLISTED"
  );

  // acc_frozen blocked by exposure, acc_cool in cooldown, acc_yesterday_blocked resets and gets selected
  const sel = await pool.selectAccountForQr({ merchantId: "m_003", amountMinor: 50000, payerRef: "good_user" });
  assert.equal(sel.account.accountId, "acc_yesterday_blocked");
  assert.equal(sel.account.dailyUsedMinor, 0);
  assert.equal(sel.account.txCountToday, 0);
  assert.equal(sel.account.healthStatus, "ACTIVE");
});

test("5. 4% (400 bps) 50:50 integer-paise commission math, provisional vs verified, & append-only reversals", async () => {
  const commissionModel = createMemoryCollection();
  const auditModel = createMemoryCollection();
  const auditService = new MqrAuditService({ auditModel });
  const commService = new MqrCommissionService({ commissionModel, auditService });

  // Exact ₹1,000.00 (100000 paise) -> 4000 total = 2000 GARUDA + 2000 Partner
  const splitExact = commService.calculateSplitMinor(100000);
  assert.deepEqual(splitExact, {
    principalMinor: 100000,
    totalRateBps: 400,
    totalFeeMinor: 4000,
    garudaShareBps: 200,
    garudaFeeMinor: 2000,
    partnerShareBps: 200,
    partnerFeeMinor: 2000
  });

  // Odd paise ₹1.25 (125 paise) -> 5 paise total, invariant garuda + partner === total
  const splitOdd = commService.calculateSplitMinor(125);
  assert.equal(splitOdd.totalFeeMinor, 5);
  assert.equal(splitOdd.garudaFeeMinor + splitOdd.partnerFeeMinor, 5);

  // Provisional accrual (UTR_SUBMITTED)
  const prov1 = await commService.recordProvisionalAccrual({
    ledgerId: "led_1",
    merchantId: "m_comm",
    principalMinor: 100000
  });
  assert.equal(prov1.accrualState, "PROVISIONAL");
  assert.equal(prov1.totalFeeMinor, 4000);

  // Idempotent provisional call
  const prov1Dup = await commService.recordProvisionalAccrual({
    ledgerId: "led_1",
    merchantId: "m_comm",
    principalMinor: 100000
  });
  assert.equal(prov1Dup.commissionId, prov1.commissionId);

  // Second payment verified
  await commService.recordProvisionalAccrual({
    ledgerId: "led_2",
    merchantId: "m_comm",
    principalMinor: 200000
  });
  const ver2 = await commService.promoteToVerified({ ledgerId: "led_2" });
  assert.equal(ver2.accrualState, "VERIFIED");
  assert.equal(ver2.totalFeeMinor, 8000);
  assert.equal(ver2.garudaFeeMinor, 4000);
  assert.equal(ver2.partnerFeeMinor, 4000);

  // Append-only reversal on led_2
  const rev2 = await commService.recordReversal({ ledgerId: "led_2", reason: "CHARGEBACK_I4C" });
  assert.equal(rev2.entryType, "REVERSAL");
  assert.equal(rev2.accrualState, "REVERSED");
  assert.equal(rev2.totalFeeMinor, -8000);
  assert.equal(rev2.garudaFeeMinor, -4000);
  assert.equal(rev2.partnerFeeMinor, -4000);

  // Original ACCRUAL for led_2 must still exist untouched in collection
  const allDocs = commissionModel._docs;
  assert.equal(allDocs.length, 3); // led_1 ACCRUAL, led_2 ACCRUAL, led_2 REVERSAL

  const summary = await commService.getMerchantCommissionSummary("m_comm");
  assert.equal(summary.provisional.totalFeeMinor, 4000);
  assert.equal(summary.verified.totalFeeMinor, 8000);
  assert.equal(summary.reversed.totalFeeMinor, -8000);
  assert.equal(summary.netVerifiedAfterReversals.totalFeeMinor, 0);

  // Promoting reversed ledger must fail (including provisional -> reversed -> promote)
  await commService.recordProvisionalAccrual({
    ledgerId: "led_3",
    merchantId: "m_comm",
    principalMinor: 50000
  });
  await commService.recordReversal({ ledgerId: "led_3", reason: "FAKE_UTR_REJECTED" });
  await assert.rejects(
    () => commService.promoteToVerified({ ledgerId: "led_3" }),
    (err) => err instanceof MqrCommissionError && err.errorCode === "COMMISSION_ALREADY_REVERSED" && err.httpStatus === 409
  );

  // Reversal of provisional accrual must NOT make netVerifiedAfterReversals negative
  const summaryAfterProvRev = await commService.getMerchantCommissionSummary("m_comm");
  assert.equal(summaryAfterProvRev.netVerifiedAfterReversals.totalFeeMinor, 0);
  assert.equal(summaryAfterProvRev.netProvisionalAfterReversals.totalFeeMinor, 4000);

  // Negative or non-integer BPS must be rejected
  assert.throws(
    () => commService.calculateSplitMinor(100000, { totalRateBps: 400, garudaShareBps: 500, partnerShareBps: -100 }),
    (err) => err instanceof MqrCommissionError && err.errorCode === "INVALID_BPS_SPLIT"
  );
  assert.throws(
    () => commService.calculateSplitMinor(100000, { totalRateBps: -400, garudaShareBps: -200, partnerShareBps: -200 }),
    (err) => err instanceof MqrCommissionError && err.errorCode === "INVALID_BPS_SPLIT"
  );
});

test("6. SHA-256 audit chain integrity, tamper detection & BSA Section 63 evidence bundle", async () => {
  const auditModel = createMemoryCollection();
  const auditService = new MqrAuditService({ auditModel });

  const e1 = await auditService.logEvent({
    merchantId: "m_aud",
    actorType: "OPERATOR",
    actorId: "op_1",
    deviceId: "dev_1",
    action: "QR_SESSION_CREATED",
    entityType: "QR_SESSION",
    entityId: "sess_1",
    oldState: null,
    newState: { amountMinor: 50000, status: "ACTIVE" }
  });
  assert.equal(e1.seqId, 1);
  assert.equal(e1.previousHash, GENESIS_HASH);

  const e2 = await auditService.logEvent({
    merchantId: "m_aud",
    actorType: "OPERATOR",
    actorId: "op_1",
    deviceId: "dev_1",
    action: "UTR_SUBMITTED",
    entityType: "PAYMENT_LEDGER",
    entityId: "led_100",
    oldState: { paymentState: "QR_SHOWN" },
    newState: { paymentState: "UTR_SUBMITTED", utr: "434512345678" }
  });
  assert.equal(e2.seqId, 2);
  assert.equal(e2.previousHash, e1.chainHash);

  const verification = await auditService.verifyChainIntegrity("m_aud");
  assert.equal(verification.valid, true);
  assert.equal(verification.entryCount, 2);
  assert.equal(verification.latestChainHash, e2.chainHash);

  // Build BSA Section 63 bundle
  const bundle = await auditService.buildBsaSection63EvidenceBundle({
    merchantId: "m_aud",
    exposure: {
      exposureId: "exp_9",
      sourceAuthority: "I4C_NCRP",
      complaintRef: "NCRP-777",
      freezeStatus: "LIEN_MARKED",
      disputedAmountMinor: 50000,
      reportedLienMinor: 50000,
      reportedFrozenMinor: 0
    },
    paymentLedger: {
      ledgerId: "led_100",
      sessionId: "sess_1",
      txnRef: "TXN_100",
      utr: "434512345678",
      amountMinor: 50000,
      payerRef: "cust_1",
      verificationStatus: "UNVERIFIED_UTR_SELF_ATTESTED",
      paymentState: "UTR_SUBMITTED",
      accountId: "acc_1"
    }
  });
  assert.equal(bundle.standard, "BSA_2023_SECTION_63_4_C");
  assert.equal(bundle.schedulePartA.humanSignatureRequired, true);
  assert.equal(bundle.schedulePartA.autoSigned, false);
  assert.equal(bundle.schedulePartB.humanSignatureRequired, true);
  assert.equal(bundle.schedulePartB.autoSigned, false);
  assert.match(bundle.bundleSha256, /^[a-f0-9]{64}$/);

  // Tamper with e1's newState silently
  auditModel._docs[0].newState = { amountMinor: 9999999, status: "ACTIVE" };
  await assert.rejects(
    () => auditService.verifyChainIntegrity("m_aud"),
    (err) => err instanceof MqrAuditTamperingError && err.seqId === 1
  );
});

test("7. src/app.js CORS allows Capacitor Android WebView origins without weakening web security", () => {
  const appSource = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.ok(appSource.includes('"https://localhost"'), "Missing https://localhost in ALLOWED_ORIGINS");
  assert.ok(appSource.includes('"capacitor://localhost"'), "Missing capacitor://localhost in ALLOWED_ORIGINS");
  assert.ok(appSource.includes('"https://www.garudaos.in"'), "Missing primary web origin in ALLOWED_ORIGINS");
});

test("8. Concurrency & state-guard invariants: audit chain parallel writes, quarantined/over-limit usage rejection, & atomic IST reset", async () => {
  const auditModel = createMemoryCollection();
  const auditService = new MqrAuditService({ auditModel });

  // Parallel logEvent calls for same merchant must serialize cleanly without seqId collision
  const events = await Promise.all([
    auditService.logEvent({ merchantId: "m_conc", action: "A1", entityType: "E", entityId: "1" }),
    auditService.logEvent({ merchantId: "m_conc", action: "A2", entityType: "E", entityId: "2" }),
    auditService.logEvent({ merchantId: "m_conc", action: "A3", entityType: "E", entityId: "3" })
  ]);
  assert.deepEqual(
    events.map((e) => e.seqId),
    [1, 2, 3]
  );
  const chainCheck = await auditService.verifyChainIntegrity("m_conc");
  assert.equal(chainCheck.valid, true);
  assert.equal(chainCheck.entryCount, 3);

  // recordAccountUsage rejects QUARANTINED_I4C & over-limit usage
  const nowFn = () => new Date(Date.UTC(2026, 11, 11, 10, 0, 0));
  const accountModel = createMemoryCollection([
    {
      accountId: "acc_q",
      merchantId: "m_conc",
      upiId: "q@sbi",
      payeeName: "Q",
      dailyLimitMinor: 5000000,
      dailyUsedMinor: 0,
      txCountToday: 0,
      txCountLimit: 50,
      dailyResetDate: "2026-12-11",
      healthStatus: "QUARANTINED_I4C"
    },
    {
      accountId: "acc_cap",
      merchantId: "m_conc",
      upiId: "cap@sbi",
      payeeName: "Cap",
      dailyLimitMinor: 10000,
      dailyUsedMinor: 8000,
      txCountToday: 1,
      txCountLimit: 50,
      dailyResetDate: "2026-12-11",
      healthStatus: "WARNING_80"
    }
  ]);
  const pool = new MqrPoolService({
    merchantModel: createMemoryCollection([{ merchantId: "m_conc", status: "ACTIVE" }]),
    accountModel,
    exposureModel: createMemoryCollection(),
    auditService,
    nowFn
  });

  await assert.rejects(
    () => pool.recordAccountUsage({ merchantId: "m_conc", accountId: "acc_q", amountMinor: 1000 }),
    (err) => err instanceof MqrPoolError && err.errorCode === "QUARANTINED_I4C"
  );
  await assert.rejects(
    () => pool.recordAccountUsage({ merchantId: "m_conc", accountId: "acc_cap", amountMinor: 5000 }),
    (err) => err instanceof MqrPoolError && err.errorCode === "WOULD_EXCEED_DAILY_LIMIT"
  );

  // Stale daily-reset snapshot must NOT wipe post-reset usage
  const accYesterday = {
    accountId: "acc_rst",
    merchantId: "m_conc",
    dailyLimitMinor: 5000000,
    dailyUsedMinor: 2500000,
    txCountToday: 10,
    txCountLimit: 50,
    dailyResetDate: "2026-12-10",
    healthStatus: "ACTIVE"
  };
  await accountModel.create({ ...accYesterday });
  const firstReset = await pool._ensureDailyResetIfNeeded(accYesterday, "2026-12-11");
  assert.equal(firstReset.dailyUsedMinor, 0);
  await pool.recordAccountUsage({ merchantId: "m_conc", accountId: "acc_rst", amountMinor: 50000 });
  const staleSecondReset = await pool._ensureDailyResetIfNeeded(accYesterday, "2026-12-11");
  assert.equal(staleSecondReset.dailyUsedMinor, 50000);
});
