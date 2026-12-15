const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");

const { MqrBusinessFlow } = require("./models");
const { createPreviewApp } = require("../../scripts/mqr-local-preview");

async function requestJson(baseUrl, path, { method = "GET", body = undefined, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json();
  return { status: res.status, headers: res.headers, data };
}

test("3-Tier MQR: Manager Panel auth, merchant isolation, zero commission leakage, Admin reads & Neutral flows", async () => {
  const { app, collections } = createPreviewApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Neutral business flows in preview seed (zero GAMING)
    const flowsRes = await requestJson(baseUrl, "/api/mqr/admin/flows");
    assert.equal(flowsRes.status, 200);
    assert.ok(flowsRes.data.flows.length >= 4);
    assert.equal(
      flowsRes.data.flows.some((f) => /gaming/i.test(f.flowType) || /gaming/i.test(f.flowName)),
      false,
      "Seeded business flows must be neutral (no GAMING)"
    );
    assert.ok(flowsRes.data.flows.some((f) => f.flowType === "DIGITAL_COMMERCE"));

    // Verify Mongoose schema rejects GAMING
    const badFlow = new MqrBusinessFlow({
      flowId: "f_bad",
      merchantId: "m1",
      flowName: "Bad",
      flowType: "GAMING"
    });
    const valErr = badFlow.validateSync();
    assert.ok(valErr && valErr.errors && valErr.errors.flowType, "GAMING must be rejected by MqrBusinessFlow schema");

    // 2. Security headers present on /api/mqr responses
    assert.equal(flowsRes.headers.get("x-content-type-options"), "nosniff");
    assert.equal(flowsRes.headers.get("x-frame-options"), "DENY");
    assert.equal(flowsRes.headers.get("cache-control"), "no-store");

    // 3. Manager login fails with wrong PIN, succeeds with MGR-PANDEY / 5678
    const badLogin = await requestJson(baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_raipur_dev", managerId: "MGR-PANDEY", pin: "0000" }
    });
    assert.equal(badLogin.status, 401);

    const mgrLogin = await requestJson(baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_raipur_dev", managerId: "MGR-PANDEY", pin: "5678" }
    });
    assert.equal(mgrLogin.status, 200);
    assert.ok(mgrLogin.data.accessToken);
    assert.equal(mgrLogin.data.manager.managerName, "Pandey Ji");
    const mgrHeaders = { Authorization: `Bearer ${mgrLogin.data.accessToken}` };

    // 4. Manager overview & zero commission leakage
    const ov = await requestJson(baseUrl, "/api/mqr/manager/overview", { headers: mgrHeaders });
    assert.equal(ov.status, 200);
    assert.equal(ov.data.merchant.whiteLabelConfig.brandName, "Sacche Badshah");
    const ovStr = JSON.stringify(ov.data);
    assert.equal(/commissionTotalBps|garudaShareBps|partnerShareBps/i.test(ovStr), false);

    // 5. Manager can view & toggle non-quarantined account, but cannot un-quarantine QUARANTINED_I4C
    const accs = await requestJson(baseUrl, "/api/mqr/manager/accounts", { headers: mgrHeaders });
    assert.equal(accs.status, 200);
    assert.equal(accs.data.accounts.length, 5);

    const pauseAcc = await requestJson(baseUrl, "/api/mqr/manager/accounts/acc_raipur_03/health", {
      method: "PATCH",
      headers: mgrHeaders,
      body: { healthStatus: "PAUSED" }
    });
    assert.equal(pauseAcc.status, 200);
    assert.equal(pauseAcc.data.account.healthStatus, "PAUSED");

    // Quarantine acc_raipur_04 and verify manager cannot override it
    await collections.accountModel.findOneAndUpdate(
      { accountId: "acc_raipur_04" },
      { $set: { healthStatus: "QUARANTINED_I4C" } },
      { new: true }
    );
    const unqAttempt = await requestJson(baseUrl, "/api/mqr/manager/accounts/acc_raipur_04/health", {
      method: "PATCH",
      headers: mgrHeaders,
      body: { healthStatus: "ACTIVE" }
    });
    assert.equal(unqAttempt.status, 403);
    assert.equal(unqAttempt.data.error, "QUARANTINE_LOCKED");

    // 6. Manager can reconcile pending UTR
    const recRes = await requestJson(baseUrl, "/api/mqr/manager/reconcile/utr", {
      method: "POST",
      headers: mgrHeaders,
      body: {
        ledgerId: "mqrl_seed_pending_02",
        utr: "412345678902",
        decision: "BANK_VERIFIED",
        note: "Pandey Ji verified"
      }
    });
    assert.equal(recRes.status, 200);

    // 6B. Regression checks for /manager/overview:
    // - ACTIVE sessions are counted in activeSessionCount
    // - CONFIRMED/BANK_VERIFIED ledger entries from reconcileUtr increment todayVerifiedMinor
    // - poolSummary uses evaluateAccountHealth().healthStatus (WARNING_80 / BLOCKED_100)
    await collections.sessionModel.create({
      sessionId: "mqrs_active_test_01",
      merchantId: "m_raipur_dev",
      operatorId: "OP-101",
      deviceId: "dev_seed_01",
      flowId: "FLOW_CLIENT_SERVICE",
      accountId: "acc_raipur_01",
      amountMinor: 100000,
      txnRef: "MQRACTIVE0001",
      upiUri: "upi://pay?pa=test@upi",
      status: "ACTIVE",
      expiresAt: new Date(Date.now() + 300000)
    });
    await collections.accountModel.findOneAndUpdate(
      { accountId: "acc_raipur_05" },
      { $set: { dailyUsedMinor: 4250000, dailyLimitMinor: 5000000, healthStatus: "ACTIVE" } },
      { new: true }
    );
    await collections.accountModel.create({
      accountId: "acc_raipur_06",
      merchantId: "m_raipur_dev",
      upiId: "extra06@okaxis",
      payeeName: "EXTRA 06",
      dailyUsedMinor: 5000000,
      dailyLimitMinor: 5000000,
      healthStatus: "ACTIVE"
    });

    const ov2 = await requestJson(baseUrl, "/api/mqr/manager/overview", { headers: mgrHeaders });
    assert.equal(ov2.status, 200);
    assert.equal(
      ov2.data.kpis.activeSessionCount,
      ov.data.kpis.activeSessionCount + 1,
      "ACTIVE sessions must be counted in activeSessionCount"
    );
    assert.equal(
      ov2.data.kpis.todayVerifiedMinor,
      ov.data.kpis.todayVerifiedMinor + 250000,
      "Reconciled BANK_VERIFIED (paymentState=CONFIRMED) entry must increment todayVerifiedMinor"
    );
    assert.equal(ov2.data.poolSummary.total, 6);
    assert.ok(ov2.data.poolSummary.warning80 >= 1, "WARNING_80 from evaluateAccountHealth must be counted");
    assert.ok(ov2.data.poolSummary.blocked100 >= 1, "BLOCKED_100 from evaluateAccountHealth must be counted");
    assert.ok(ov2.data.poolSummary.paused >= 1, "PAUSED account must be counted");
    assert.ok(ov2.data.poolSummary.quarantined >= 1, "QUARANTINED_I4C account must be counted");
    assert.equal(
      ov2.data.poolSummary.active +
        ov2.data.poolSummary.warning80 +
        ov2.data.poolSummary.blocked100 +
        ov2.data.poolSummary.paused +
        ov2.data.poolSummary.quarantined,
      ov2.data.poolSummary.total
    );

    // 7. Admin read endpoints return merchants, operators, ledger, audit, kill-switch status
    const [mList, opList, ledList, ksStatus, audList] = await Promise.all([
      requestJson(baseUrl, "/api/mqr/admin/merchants"),
      requestJson(baseUrl, "/api/mqr/admin/operators?merchantId=m_raipur_dev"),
      requestJson(baseUrl, "/api/mqr/admin/ledger?merchantId=m_raipur_dev"),
      requestJson(baseUrl, "/api/mqr/admin/kill-switch/status"),
      requestJson(baseUrl, "/api/mqr/admin/audit?merchantId=m_raipur_dev")
    ]);
    assert.equal(mList.status, 200);
    assert.equal(mList.data.merchants[0].managerPinHash, undefined, "managerPinHash must never be exposed");
    assert.equal(opList.status, 200);
    assert.equal(opList.data.operators[0].pinHash, undefined, "operator pinHash must never be exposed");
    assert.equal(ledList.status, 200);
    assert.equal(ksStatus.status, 200);
    assert.equal(ksStatus.data.killSwitch.globalPaused, false);
    assert.equal(audList.status, 200);

    // 8. Admin commission summary & I4C exposure logging shape matches AdminApp.jsx
    const commSum = await requestJson(baseUrl, "/api/mqr/admin/commissions/summary?merchantId=m_raipur_dev");
    assert.equal(commSum.status, 200);
    assert.ok(commSum.data.summary.netVerifiedAfterReversals !== undefined);

    const expRes = await requestJson(baseUrl, "/api/mqr/admin/exceptions/exposure", {
      method: "POST",
      body: {
        merchantId: "m_raipur_dev",
        accountId: "acc_raipur_02",
        complaintRef: "NCRP-TEST-001",
        sourceAuthority: "I4C_NCRP",
        disputedAmountMinor: 100000,
        rawNoticePayload: { reason: "Test freeze" }
      }
    });
    assert.equal(expRes.status, 201);

    // 9. Manager cannot reactivate a REVOKED operator
    await collections.operatorModel.create({
      operatorId: "OP-REVOKED-1",
      merchantId: "m_raipur_dev",
      name: "Revoked Op",
      phone: "",
      pinHash: "scrypt$00$00",
      status: "REVOKED"
    });
    const revAttempt = await requestJson(baseUrl, "/api/mqr/manager/operators/OP-REVOKED-1/status", {
      method: "PATCH",
      headers: mgrHeaders,
      body: { status: "ACTIVE" }
    });
    assert.equal(revAttempt.status, 403);
    assert.equal(revAttempt.data.error, "OPERATOR_REVOKED");

    // 9b. Manager can re-approve a REVOKED device -> BOUND (with DEVICE_REAPPROVED audit log)
    await collections.deviceModel.create({
      deviceId: "DEV-REVOKED-1",
      operatorId: "OP-101",
      merchantId: "m_raipur_dev",
      hardwareFingerprint: "fp_rev_1",
      devicePublicKeyOrSecretHash: "sec_rev_1",
      bindStatus: "REVOKED"
    });
    const mgrReapprove = await requestJson(baseUrl, "/api/mqr/manager/devices/DEV-REVOKED-1/approve", {
      method: "POST",
      headers: mgrHeaders,
      body: { action: "APPROVE" }
    });
    assert.equal(mgrReapprove.status, 200);
    assert.equal(mgrReapprove.data.device.bindStatus, "BOUND");
    const audAfterReapprove = await requestJson(baseUrl, "/api/mqr/admin/audit?merchantId=m_raipur_dev");
    assert.ok(
      (audAfterReapprove.data.events || []).some(
        (l) => l.deviceId === "DEV-REVOKED-1" && l.action === "DEVICE_REAPPROVED"
      ),
      "Audit log must record DEVICE_REAPPROVED"
    );

    // 10. Rotating managerId immediately invalidates old Manager JWT
    const rotateRes = await requestJson(baseUrl, "/api/mqr/admin/merchants", {
      method: "POST",
      body: {
        merchantId: "m_raipur_dev",
        managerId: "MGR-PANDEY-V2",
        managerPin: "9999"
      }
    });
    assert.equal(rotateRes.status, 200);
    const staleMgrCall = await requestJson(baseUrl, "/api/mqr/manager/overview", { headers: mgrHeaders });
    assert.equal(staleMgrCall.status, 401);
    assert.equal(staleMgrCall.data.error, "MANAGER_REVOKED");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
