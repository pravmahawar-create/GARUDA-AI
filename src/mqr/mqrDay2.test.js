const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const http = require("node:http");
const express = require("express");

const { createMqrRouter } = require("../routes/mqrRoutes");

/**
 * Lightweight in-memory Mongoose-compatible collection adapter for HTTP integration tests.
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
      const copy = { ...doc, createdAt: doc.createdAt || new Date() };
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

const FORBIDDEN_COMMISSION_AND_INTERNAL_KEYS = [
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
  "txCountLimit"
];

function assertNoForbiddenKeys(obj, contextLabel) {
  const json = JSON.stringify(obj);
  for (const key of FORBIDDEN_COMMISSION_AND_INTERNAL_KEYS) {
    assert.equal(
      json.includes(`"${key}"`),
      false,
      `Forbidden key "${key}" leaked in ${contextLabel}: ${json}`
    );
  }
}

async function apiCall(baseUrl, path, { method = "GET", headers = {}, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...headers
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json();
  return { status: res.status, data };
}

test("MQR Day 2 Full End-to-End HTTP Integration Suite", async () => {
  const prevFounderKey = process.env.FOUNDER_ADMIN_KEY;
  process.env.FOUNDER_ADMIN_KEY = "test_founder_secret_mqr_day2";

  let currentMs = Date.UTC(2026, 11, 11, 10, 0, 0);
  const nowFn = () => new Date(currentMs);

  const models = {
    merchantModel: createMemoryCollection(),
    operatorModel: createMemoryCollection(),
    deviceModel: createMemoryCollection(),
    flowModel: createMemoryCollection(),
    accountModel: createMemoryCollection(),
    sessionModel: createMemoryCollection(),
    paymentLedgerModel: createMemoryCollection(),
    exposureModel: createMemoryCollection(),
    commissionModel: createMemoryCollection(),
    auditModel: createMemoryCollection()
  };

  const killSwitchState = { globalPaused: false, reason: null, updatedAt: null };

  const app = express();
  app.use(express.json());
  app.use(
    "/api/mqr",
    createMqrRouter({
      ...models,
      killSwitchState,
      jwtSecret: "test_mqr_operator_jwt_secret",
      jwtTtlSeconds: 900,
      nowFn
    })
  );

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const founderHeaders = { "x-founder-key": "test_founder_secret_mqr_day2" };

  try {
    // 1. Unauthenticated / unauthorized Admin access must return 401/403
    const unauthAdmin = await apiCall(baseUrl, "/api/mqr/admin/merchants", {
      method: "POST",
      body: { merchantId: "m_unauth" }
    });
    assert.ok([401, 403].includes(unauthAdmin.status), `Expected 401/403, got ${unauthAdmin.status}`);

    const badFounderKey = await apiCall(baseUrl, "/api/mqr/admin/commissions/summary?merchantId=m_1", {
      headers: { "x-founder-key": "wrong_key" }
    });
    assert.ok([401, 403].includes(badFounderKey.status));

    // 2. Founder creates merchant, flows, operator, and 2 collection accounts
    const createMerchantRes = await apiCall(baseUrl, "/api/mqr/admin/merchants", {
      method: "POST",
      headers: founderHeaders,
      body: {
        merchantId: "m_alpha",
        legalName: "Alpha Digital Services Pvt Ltd",
        whiteLabelConfig: { brandName: "AlphaPay", primaryColor: "#0ea5e9" },
        commissionTotalBps: 400,
        garudaShareBps: 200,
        partnerShareBps: 200,
        maxConcurrentSessionsPerOperator: 3,
        sessionTtlSeconds: 300,
        businessFlows: [
          {
            flowId: "flow_srv",
            flowName: "Client Service Collection",
            flowType: "CLIENT_SERVICE",
            allowedMinMinor: 100,
            allowedMaxMinor: 5000000,
            requireCustomerRef: true
          }
        ]
      }
    });
    assert.equal(createMerchantRes.status, 201);
    assert.equal(createMerchantRes.data.merchant.commissionTotalBps, 400);

    const createOpRes = await apiCall(baseUrl, "/api/mqr/admin/operators", {
      method: "POST",
      headers: founderHeaders,
      body: {
        operatorId: "op_1",
        merchantId: "m_alpha",
        name: "Rohan Operator",
        phone: "9876543210",
        pin: "4829"
      }
    });
    assert.equal(createOpRes.status, 201);
    assert.equal(createOpRes.data.operator.pinHash, undefined);

    const acc1Res = await apiCall(baseUrl, "/api/mqr/admin/accounts", {
      method: "POST",
      headers: founderHeaders,
      body: {
        accountId: "acc_alpha_1",
        merchantId: "m_alpha",
        upiId: "alpha1@icici",
        payeeName: "Alpha Digital",
        dailyLimitMinor: 5000000,
        txCountLimit: 50,
        priorityWeight: 200
      }
    });
    assert.equal(acc1Res.status, 201);

    const patchAccRes = await apiCall(baseUrl, "/api/mqr/admin/accounts/acc_alpha_1", {
      method: "PATCH",
      headers: founderHeaders,
      body: { priorityWeight: 250 }
    });
    assert.equal(patchAccRes.status, 200);
    assert.equal(patchAccRes.data.account.priorityWeight, 250);

    const listAccRes = await apiCall(baseUrl, "/api/mqr/admin/accounts?merchantId=m_alpha", {
      headers: founderHeaders
    });
    assert.equal(listAccRes.status, 200);
    assert.equal(listAccRes.data.accounts.length, 1);

    // 3. Device registration (PENDING_APPROVAL) -> login blocked -> Admin bind -> Max 3 bound devices enforced
    const deviceSecret = "keystore_secret_dev_1";
    const regRes = await apiCall(baseUrl, "/api/mqr/operator/device/register", {
      method: "POST",
      body: {
        merchantId: "m_alpha",
        operatorId: "op_1",
        deviceId: "dev_1",
        hardwareFingerprint: "fp_android_001",
        devicePublicKeyOrSecretHash: deviceSecret,
        appVersion: "1.0.0"
      }
    });
    assert.equal(regRes.status, 201);
    assert.equal(regRes.data.device.bindStatus, "PENDING_APPROVAL");
    assertNoForbiddenKeys(regRes.data, "device/register");

    const chPreBind = await apiCall(baseUrl, "/api/mqr/operator/device/challenge", {
      method: "POST",
      body: { merchantId: "m_alpha", operatorId: "op_1", deviceId: "dev_1" }
    });
    assert.equal(chPreBind.status, 200);
    const sigPreBind = crypto
      .createHmac("sha256", deviceSecret)
      .update(chPreBind.data.challengeNonce)
      .digest("hex");

    const loginPreBind = await apiCall(baseUrl, "/api/mqr/operator/login", {
      method: "POST",
      body: {
        merchantId: "m_alpha",
        operatorId: "op_1",
        pin: "4829",
        deviceId: "dev_1",
        hardwareFingerprint: "fp_android_001",
        challengeNonce: chPreBind.data.challengeNonce,
        signature: sigPreBind
      }
    });
    assert.equal(loginPreBind.status, 403);
    assert.equal(loginPreBind.data.error, "DEVICE_NOT_BOUND");

    // Admin binds dev_1
    const bind1 = await apiCall(baseUrl, "/api/mqr/admin/devices/dev_1/approve", {
      method: "POST",
      headers: founderHeaders,
      body: { action: "BIND" }
    });
    assert.equal(bind1.status, 200);
    assert.equal(bind1.data.device.bindStatus, "BOUND");

    // Register & bind dev_2, dev_3, and ensure 4th bound device is rejected (max 3)
    for (const d of ["dev_2", "dev_3", "dev_4"]) {
      await apiCall(baseUrl, "/api/mqr/operator/device/register", {
        method: "POST",
        body: {
          merchantId: "m_alpha",
          operatorId: "op_1",
          deviceId: d,
          hardwareFingerprint: `fp_${d}`,
          devicePublicKeyOrSecretHash: `sec_${d}`
        }
      });
    }
    assert.equal(
      (await apiCall(baseUrl, "/api/mqr/admin/devices/dev_2/approve", { method: "POST", headers: founderHeaders, body: { action: "BIND" } })).status,
      200
    );
    assert.equal(
      (await apiCall(baseUrl, "/api/mqr/admin/devices/dev_3/approve", { method: "POST", headers: founderHeaders, body: { action: "BIND" } })).status,
      200
    );
    const bind4 = await apiCall(baseUrl, "/api/mqr/admin/devices/dev_4/approve", {
      method: "POST",
      headers: founderHeaders,
      body: { action: "BIND" }
    });
    assert.equal(bind4.status, 409);
    assert.equal(bind4.data.error, "MAX_BOUND_DEVICES_REACHED");

    // 4. Operator challenge + login + bootstrap
    const chRes = await apiCall(baseUrl, "/api/mqr/operator/device/challenge", {
      method: "POST",
      body: { merchantId: "m_alpha", operatorId: "op_1", deviceId: "dev_1" }
    });
    const loginSig = crypto
      .createHmac("sha256", deviceSecret)
      .update(chRes.data.challengeNonce)
      .digest("hex");

    const loginRes = await apiCall(baseUrl, "/api/mqr/operator/login", {
      method: "POST",
      body: {
        merchantId: "m_alpha",
        operatorId: "op_1",
        pin: "4829",
        deviceId: "dev_1",
        hardwareFingerprint: "fp_android_001",
        challengeNonce: chRes.data.challengeNonce,
        signature: loginSig
      }
    });
    assert.equal(loginRes.status, 200);
    assert.ok(loginRes.data.accessToken);
    assertNoForbiddenKeys(loginRes.data, "operator/login");

    const opHeaders = { authorization: `Bearer ${loginRes.data.accessToken}` };

    const bootRes = await apiCall(baseUrl, "/api/mqr/operator/bootstrap", { headers: opHeaders });
    assert.equal(bootRes.status, 200);
    assert.equal(bootRes.data.merchant.whiteLabelConfig.brandName, "AlphaPay");
    assert.equal(bootRes.data.merchant.maxConcurrentSessions, 3);
    assert.equal(bootRes.data.businessFlows.length, 1);
    assertNoForbiddenKeys(bootRes.data, "operator/bootstrap");

    // 5. QR Generation + Concurrent Cap (3) + Cancel Slot Release
    const qr1 = await apiCall(baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opHeaders,
      body: { flowId: "flow_srv", amountMinor: 100000, payerRef: "CUST_01" }
    });
    assert.equal(qr1.status, 201);
    assert.ok(qr1.data.session.upiUri.startsWith("upi://pay?"));
    assert.ok(qr1.data.session.upiUri.includes(`tr=${qr1.data.session.sessionId}`));
    assertNoForbiddenKeys(qr1.data, "qr/generate");

    const qr2 = await apiCall(baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opHeaders,
      body: { flowId: "flow_srv", amountMinor: 200000, payerRef: "CUST_02" }
    });
    const qr3 = await apiCall(baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opHeaders,
      body: { flowId: "flow_srv", amountMinor: 300000, payerRef: "CUST_03" }
    });
    assert.equal(qr2.status, 201);
    assert.equal(qr3.status, 201);

    // 4th concurrent QR must fail with 429
    const qr4Cap = await apiCall(baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opHeaders,
      body: { flowId: "flow_srv", amountMinor: 150000, payerRef: "CUST_04" }
    });
    assert.equal(qr4Cap.status, 429);
    assert.equal(qr4Cap.data.error, "MAX_CONCURRENT_SESSIONS_REACHED");

    const activeRes = await apiCall(baseUrl, "/api/mqr/qr/sessions/active", { headers: opHeaders });
    assert.equal(activeRes.status, 200);
    assert.equal(activeRes.data.sessions.length, 3);
    assertNoForbiddenKeys(activeRes.data, "qr/sessions/active");

    // Cancel qr3 to free slot
    const cancelRes = await apiCall(baseUrl, `/api/mqr/qr/${qr3.data.session.sessionId}/cancel`, {
      method: "POST",
      headers: opHeaders,
      body: { reason: "Customer changed mind" }
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.data.result.status, "CANCELLED");
    assertNoForbiddenKeys(cancelRes.data, "qr/cancel");

    // Now qr4 succeeds
    const qr4 = await apiCall(baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opHeaders,
      body: { flowId: "flow_srv", amountMinor: 150000, payerRef: "CUST_04" }
    });
    assert.equal(qr4.status, 201);

    // 6. UTR Submission: Invalid format, Valid + Idempotent Replay, Duplicate UTR (409)
    const badUtr = await apiCall(baseUrl, `/api/mqr/qr/${qr1.data.session.sessionId}/utr`, {
      method: "POST",
      headers: opHeaders,
      body: { utr: "12345" }
    });
    assert.equal(badUtr.status, 400);

    const utr1Res = await apiCall(baseUrl, `/api/mqr/qr/${qr1.data.session.sessionId}/utr`, {
      method: "POST",
      headers: opHeaders,
      body: { utr: "612345678901", idempotencyKey: "idem_1" }
    });
    assert.equal(utr1Res.status, 200);
    assert.equal(utr1Res.data.result.status, "UTR_SUBMITTED");
    assert.equal(utr1Res.data.result.verificationStatus, "UNVERIFIED_UTR_SELF_ATTESTED");
    assertNoForbiddenKeys(utr1Res.data, "qr/utr");

    // Idempotent replay
    const utr1Replay = await apiCall(baseUrl, `/api/mqr/qr/${qr1.data.session.sessionId}/utr`, {
      method: "POST",
      headers: opHeaders,
      body: { utr: "612345678901", idempotencyKey: "idem_1" }
    });
    assert.equal(utr1Replay.status, 200);
    assert.equal(utr1Replay.data.result.idempotentReplay, true);

    // Duplicate UTR on qr2 -> 409 DUPLICATE_UTR
    const dupUtrRes = await apiCall(baseUrl, `/api/mqr/qr/${qr2.data.session.sessionId}/utr`, {
      method: "POST",
      headers: opHeaders,
      body: { utr: "612345678901" }
    });
    assert.equal(dupUtrRes.status, 409);
    assert.equal(dupUtrRes.data.error, "DUPLICATE_UTR");

    // Valid UTR on qr2 (for later REJECTED reconciliation test)
    const utr2Res = await apiCall(baseUrl, `/api/mqr/qr/${qr2.data.session.sessionId}/utr`, {
      method: "POST",
      headers: opHeaders,
      body: { utr: "612345678902" }
    });
    assert.equal(utr2Res.status, 200);

    // 7. LATE_PAYMENT_REVIEW on expired QR (advance clock by 301 seconds)
    currentMs += 301 * 1000;
    const lateUtrRes = await apiCall(baseUrl, `/api/mqr/qr/${qr4.data.session.sessionId}/utr`, {
      method: "POST",
      headers: opHeaders,
      body: { utr: "612345678904" }
    });
    assert.equal(lateUtrRes.status, 200);
    assert.equal(lateUtrRes.data.result.status, "LATE_PAYMENT_REVIEW");
    assert.equal(lateUtrRes.data.result.paymentState, "LATE_PAYMENT_REVIEW");
    assertNoForbiddenKeys(lateUtrRes.data, "qr/utr late");

    // Operator ledger sanitized check
    const opLedgerRes = await apiCall(baseUrl, "/api/mqr/operator/ledger", { headers: opHeaders });
    assert.equal(opLedgerRes.status, 200);
    assert.equal(opLedgerRes.data.entries.length, 4);
    assertNoForbiddenKeys(opLedgerRes.data, "operator/ledger");

    // 8. Remote Kill-Switch: Merchant pause -> blocked -> resume; Global pause -> blocked -> resume
    const pauseMerchant = await apiCall(baseUrl, "/api/mqr/admin/kill-switch", {
      method: "POST",
      headers: founderHeaders,
      body: { scope: "MERCHANT", targetId: "m_alpha", paused: true, reason: "Shift audit" }
    });
    assert.equal(pauseMerchant.status, 200);

    const blockedOp = await apiCall(baseUrl, "/api/mqr/operator/bootstrap", { headers: opHeaders });
    assert.equal(blockedOp.status, 423);
    assert.equal(blockedOp.data.error, "MERCHANT_KILL_SWITCH_ACTIVE");

    await apiCall(baseUrl, "/api/mqr/admin/kill-switch", {
      method: "POST",
      headers: founderHeaders,
      body: { scope: "MERCHANT", targetId: "m_alpha", paused: false }
    });

    const pauseGlobal = await apiCall(baseUrl, "/api/mqr/admin/kill-switch", {
      method: "POST",
      headers: founderHeaders,
      body: { scope: "GLOBAL", paused: true, reason: "Emergency drill" }
    });
    assert.equal(pauseGlobal.status, 200);
    const blockedGlobal = await apiCall(baseUrl, "/api/mqr/operator/bootstrap", { headers: opHeaders });
    assert.equal(blockedGlobal.status, 423);
    assert.equal(blockedGlobal.data.error, "GLOBAL_KILL_SWITCH_ACTIVE");

    await apiCall(baseUrl, "/api/mqr/admin/kill-switch", {
      method: "POST",
      headers: founderHeaders,
      body: { scope: "GLOBAL", paused: false }
    });

    // 9. Founder Admin UTR Reconciliation & Internal Commission Summary (4% = 2% GARUDA + 2% Partner)
    const verifyRes = await apiCall(baseUrl, "/api/mqr/admin/reconcile/utr", {
      method: "POST",
      headers: founderHeaders,
      body: {
        merchantId: "m_alpha",
        ledgerId: qr1.data.session.ledgerId,
        decision: "BANK_VERIFIED"
      }
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.data.ledger.verificationStatus, "BANK_VERIFIED");
    assert.equal(verifyRes.data.commissionEntry.accrualState, "VERIFIED");

    const rejectRes = await apiCall(baseUrl, "/api/mqr/admin/reconcile/utr", {
      method: "POST",
      headers: founderHeaders,
      body: {
        merchantId: "m_alpha",
        ledgerId: qr2.data.session.ledgerId,
        decision: "REJECTED",
        note: "UTR not found in bank statement"
      }
    });
    assert.equal(rejectRes.status, 200);
    assert.equal(rejectRes.data.ledger.verificationStatus, "REJECTED");
    assert.equal(rejectRes.data.commissionEntry.entryType, "REVERSAL");

    const commSummary = await apiCall(
      baseUrl,
      "/api/mqr/admin/commissions/summary?merchantId=m_alpha",
      { headers: founderHeaders }
    );
    assert.equal(commSummary.status, 200);
    // qr1 = 100000 paise -> 4% = 4000 paise (2000 GARUDA + 2000 Partner); qr2 reversed -> netProvisional = 0
    assert.equal(commSummary.data.summary.netVerifiedAfterReversals.totalFeeMinor, 4000);
    assert.equal(commSummary.data.summary.netVerifiedAfterReversals.garudaFeeMinor, 2000);
    assert.equal(commSummary.data.summary.netVerifiedAfterReversals.partnerFeeMinor, 2000);
    assert.equal(commSummary.data.summary.netProvisionalAfterReversals.totalFeeMinor, 0);

    // 10. Exceptions Report
    const excReport = await apiCall(
      baseUrl,
      "/api/mqr/admin/exceptions/report?merchantId=m_alpha",
      { headers: founderHeaders }
    );
    assert.equal(excReport.status, 200);
    assert.equal(excReport.data.report.totalQrGenerated, 4);
    assert.equal(excReport.data.report.bankVerifiedCount, 1);
    assert.equal(excReport.data.report.disputedOrRejectedCount, 1);
    assert.equal(excReport.data.report.latePaymentReviewCount, 1);
    assert.equal(excReport.data.report.cancelledCount, 1);

    // 11. Exposure Quarantine + BSA Sec 63 JSON Export
    const expRes = await apiCall(baseUrl, "/api/mqr/admin/exceptions/exposure", {
      method: "POST",
      headers: founderHeaders,
      body: {
        merchantId: "m_alpha",
        accountId: "acc_alpha_1",
        ledgerId: qr1.data.session.ledgerId,
        utr: "612345678901",
        sourceAuthority: "I4C_NCRP",
        complaintRef: "NCRP-2026-99881",
        disputedAmountMinor: 100000,
        reportedLienMinor: 100000
      }
    });
    assert.equal(expRes.status, 201);
    assert.equal(expRes.data.account.healthStatus, "QUARANTINED_I4C");

    const bsaRes = await apiCall(
      baseUrl,
      `/api/mqr/admin/evidence/export/m_alpha?exposureId=${expRes.data.exposure.exposureId}`,
      { headers: founderHeaders }
    );
    assert.equal(bsaRes.status, 200);
    assert.equal(bsaRes.data.bundle.standard, "BSA_2023_SECTION_63_4_C");
    assert.equal(bsaRes.data.bundle.auditChainVerification.valid, true);
    assert.equal(bsaRes.data.bundle.schedulePartA.humanSignatureRequired, true);
    assert.ok(bsaRes.data.bundle.bundleSha256);

    // 12. Device Revocation via Kill-Switch immediately blocks operator JWT
    await apiCall(baseUrl, "/api/mqr/admin/kill-switch", {
      method: "POST",
      headers: founderHeaders,
      body: { scope: "DEVICE", targetId: "dev_1", paused: true, reason: "Lost phone" }
    });
    const revokedOp = await apiCall(baseUrl, "/api/mqr/operator/bootstrap", { headers: opHeaders });
    assert.equal(revokedOp.status, 403);
    assert.equal(revokedOp.data.error, "DEVICE_REVOKED");

    // 12b. Re-approve REVOKED device -> BOUND again, operator bootstrap succeeds
    const reapproveRes = await apiCall(baseUrl, "/api/mqr/admin/devices/dev_1/approve", {
      method: "POST",
      headers: founderHeaders,
      body: { action: "APPROVE" }
    });
    assert.equal(reapproveRes.status, 200);
    assert.equal(reapproveRes.data.device.bindStatus, "BOUND");
    const restoredOp = await apiCall(baseUrl, "/api/mqr/operator/bootstrap", { headers: opHeaders });
    assert.equal(restoredOp.status, 200);

    // 13. Reconcile without UTR must fail with 409 UTR_NOT_SUBMITTED
    const unpaidQr = await apiCall(baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: {
        authorization: `Bearer ${(await (async () => {
          const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
          const pemPub = publicKey.export({ type: "spki", format: "pem" });
          // Create merchant m_beta with configurable maxBoundDevicesPerMerchant: 2
          const mBeta = await apiCall(baseUrl, "/api/mqr/admin/merchants", {
            method: "POST",
            headers: founderHeaders,
            body: {
              merchantId: "m_beta",
              legalName: "Beta Retail",
              maxBoundDevicesPerMerchant: 2,
              commissionTotalBps: 400,
              businessFlows: [{ flowId: "flow_beta", flowName: "Beta Flow", flowType: "CLIENT_SERVICE" }]
            }
          });
          assert.equal(mBeta.status, 201);
          assert.equal(mBeta.data.merchant.maxBoundDevicesPerMerchant, 2);

          // Update commissionTotalBps on existing merchant without passing split bps
          const mBetaUpdate = await apiCall(baseUrl, "/api/mqr/admin/merchants", {
            method: "POST",
            headers: founderHeaders,
            body: { merchantId: "m_beta", commissionTotalBps: 500 }
          });
          assert.equal(mBetaUpdate.status, 200);
          assert.equal(mBetaUpdate.data.merchant.commissionTotalBps, 500);
          assert.equal(mBetaUpdate.data.merchant.garudaShareBps, 250);
          assert.equal(mBetaUpdate.data.merchant.partnerShareBps, 250);

          await apiCall(baseUrl, "/api/mqr/admin/accounts", {
            method: "POST",
            headers: founderHeaders,
            body: { accountId: "acc_beta_1", merchantId: "m_beta", upiId: "beta@icici", payeeName: "Beta" }
          });
          await apiCall(baseUrl, "/api/mqr/admin/operators", {
            method: "POST",
            headers: founderHeaders,
            body: { operatorId: "op_beta", merchantId: "m_beta", name: "Beta Op", pin: "9988" }
          });
          await apiCall(baseUrl, "/api/mqr/operator/device/register", {
            method: "POST",
            body: {
              merchantId: "m_beta",
              operatorId: "op_beta",
              deviceId: "dev_beta_ec1",
              hardwareFingerprint: "fp_ec1",
              devicePublicKeyOrSecretHash: pemPub
            }
          });
          await apiCall(baseUrl, "/api/mqr/operator/device/register", {
            method: "POST",
            body: {
              merchantId: "m_beta",
              operatorId: "op_beta",
              deviceId: "dev_beta_ec2",
              hardwareFingerprint: "fp_ec2",
              devicePublicKeyOrSecretHash: "sec_ec2"
            }
          });
          await apiCall(baseUrl, "/api/mqr/operator/device/register", {
            method: "POST",
            body: {
              merchantId: "m_beta",
              operatorId: "op_beta",
              deviceId: "dev_beta_ec3",
              hardwareFingerprint: "fp_ec3",
              devicePublicKeyOrSecretHash: "sec_ec3"
            }
          });
          assert.equal((await apiCall(baseUrl, "/api/mqr/admin/devices/dev_beta_ec1/approve", { method: "POST", headers: founderHeaders, body: { action: "BIND" } })).status, 200);
          assert.equal((await apiCall(baseUrl, "/api/mqr/admin/devices/dev_beta_ec2/approve", { method: "POST", headers: founderHeaders, body: { action: "BIND" } })).status, 200);
          // 3rd device rejected because maxBoundDevicesPerMerchant=2
          const bind3 = await apiCall(baseUrl, "/api/mqr/admin/devices/dev_beta_ec3/approve", { method: "POST", headers: founderHeaders, body: { action: "BIND" } });
          assert.equal(bind3.status, 409);
          assert.equal(bind3.data.error, "MAX_BOUND_DEVICES_REACHED");

          // Revoke dev_beta_ec1, bind dev_beta_ec3, then re-approving REVOKED dev_beta_ec1 must hit 409 MAX_BOUND_DEVICES_REACHED
          assert.equal((await apiCall(baseUrl, "/api/mqr/admin/devices/dev_beta_ec1/approve", { method: "POST", headers: founderHeaders, body: { action: "REVOKE" } })).status, 200);
          assert.equal((await apiCall(baseUrl, "/api/mqr/admin/devices/dev_beta_ec3/approve", { method: "POST", headers: founderHeaders, body: { action: "BIND" } })).status, 200);
          const reapproveFull = await apiCall(baseUrl, "/api/mqr/admin/devices/dev_beta_ec1/approve", { method: "POST", headers: founderHeaders, body: { action: "APPROVE" } });
          assert.equal(reapproveFull.status, 409);
          assert.equal(reapproveFull.data.error, "MAX_BOUND_DEVICES_REACHED");
          // Free slot by revoking dev_beta_ec3, then re-approve dev_beta_ec1 -> BOUND
          assert.equal((await apiCall(baseUrl, "/api/mqr/admin/devices/dev_beta_ec3/approve", { method: "POST", headers: founderHeaders, body: { action: "REVOKE" } })).status, 200);
          const reapproveOk = await apiCall(baseUrl, "/api/mqr/admin/devices/dev_beta_ec1/approve", { method: "POST", headers: founderHeaders, body: { action: "APPROVE" } });
          assert.equal(reapproveOk.status, 200);
          assert.equal(reapproveOk.data.device.bindStatus, "BOUND");

          // Login with ECDSA Keystore signature
          const ecCh = await apiCall(baseUrl, "/api/mqr/operator/device/challenge", {
            method: "POST",
            body: { merchantId: "m_beta", operatorId: "op_beta", deviceId: "dev_beta_ec1" }
          });
          const ecSig = crypto.sign("sha256", Buffer.from(ecCh.data.challengeNonce, "utf8"), privateKey).toString("base64");
          const ecLogin = await apiCall(baseUrl, "/api/mqr/operator/login", {
            method: "POST",
            body: {
              merchantId: "m_beta",
              operatorId: "op_beta",
              pin: "9988",
              deviceId: "dev_beta_ec1",
              hardwareFingerprint: "fp_ec1",
              challengeNonce: ecCh.data.challengeNonce,
              signature: ecSig
            }
          });
          assert.equal(ecLogin.status, 200);
          return ecLogin.data.accessToken;
        })())}`
      },
      body: { flowId: "flow_beta", amountMinor: 50000, payerRef: "CUST_BETA" }
    });
    assert.equal(unpaidQr.status, 201);
    const verifyUnpaid = await apiCall(baseUrl, "/api/mqr/admin/reconcile/utr", {
      method: "POST",
      headers: founderHeaders,
      body: { merchantId: "m_beta", ledgerId: unpaidQr.data.session.ledgerId, decision: "BANK_VERIFIED" }
    });
    assert.equal(verifyUnpaid.status, 409);
    assert.equal(verifyUnpaid.data.error, "UTR_NOT_SUBMITTED");
  } finally {
    server.close();
    if (prevFounderKey === undefined) {
      delete process.env.FOUNDER_ADMIN_KEY;
    } else {
      process.env.FOUNDER_ADMIN_KEY = prevFounderKey;
    }
  }
});
