const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { createPreviewApp } = require("../../scripts/mqr-local-preview");

async function startTestServer() {
  const { app, collections } = createPreviewApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const addr = server.address();
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    collections,
    close: () => new Promise((resolve) => server.close(resolve))
  };
}

async function requestJson(baseUrl, path, { method = "GET", headers = {}, body = undefined } = {}) {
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
  return { status: res.status, data };
}

test("80%/100% Sweep-Out Alert: overview, pool, mark-swept, and post-sweep delta", async () => {
  const srv = await startTestServer();
  try {
    const mgrLogin = await requestJson(srv.baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_raipur_dev", managerId: "MGR-PANDEY", pin: "5678" }
    });
    assert.equal(mgrLogin.status, 200);
    const mgrHeaders = { Authorization: `Bearer ${mgrLogin.data.accessToken}` };

    // Push acc_raipur_03 to WARNING_80 (₹42,000 / ₹50,000) and acc_raipur_04 to BLOCKED_100 (₹50,000 / ₹50,000)
    await srv.collections.accountModel.findOneAndUpdate(
      { accountId: "acc_raipur_03" },
      { $set: { dailyUsedMinor: 4200000, dailyLimitMinor: 5000000, healthStatus: "WARNING_80" } }
    );
    await srv.collections.accountModel.findOneAndUpdate(
      { accountId: "acc_raipur_04" },
      { $set: { dailyUsedMinor: 5000000, dailyLimitMinor: 5000000, healthStatus: "BLOCKED_100" } }
    );

    const ov1 = await requestJson(srv.baseUrl, "/api/mqr/manager/overview", { headers: mgrHeaders });
    assert.equal(ov1.status, 200);
    assert.equal(ov1.data.poolSummary.sweepOutRequiredCount, 2);
    assert.equal(ov1.data.sweepOutAlerts.length, 2);
    // BLOCKED_100 must be sorted first
    assert.equal(ov1.data.sweepOutAlerts[0].accountId, "acc_raipur_04");
    assert.equal(ov1.data.sweepOutAlerts[0].sweepOutReason, "ROTATED_100_SWEEP_NOW");
    assert.equal(ov1.data.sweepOutAlerts[0].unsweptMinor, 5000000);
    assert.equal(ov1.data.sweepOutAlerts[1].accountId, "acc_raipur_03");
    assert.equal(ov1.data.sweepOutAlerts[1].sweepOutReason, "THRESHOLD_80_SWEEP_SOON");
    assert.equal(ov1.data.sweepOutAlerts[1].unsweptMinor, 4200000);

    // Mark acc_raipur_04 as swept
    const sweep4 = await requestJson(srv.baseUrl, "/api/mqr/manager/accounts/acc_raipur_04/sweep", {
      method: "POST",
      headers: mgrHeaders,
      body: { note: "Swept to primary vault" }
    });
    assert.equal(sweep4.status, 200);
    assert.equal(sweep4.data.account.liveEvaluation.sweepOutRecommended, false);
    assert.equal(sweep4.data.account.liveEvaluation.unsweptMinor, 0);

    // Overview now shows only acc_raipur_03
    const ov2 = await requestJson(srv.baseUrl, "/api/mqr/manager/overview", { headers: mgrHeaders });
    assert.equal(ov2.data.poolSummary.sweepOutRequiredCount, 1);
    assert.equal(ov2.data.sweepOutAlerts[0].accountId, "acc_raipur_03");

    // Mark acc_raipur_03 as swept at ₹42,000, then simulate another ₹8,000 hitting 100%
    await requestJson(srv.baseUrl, "/api/mqr/manager/accounts/acc_raipur_03/sweep", {
      method: "POST",
      headers: mgrHeaders,
      body: { note: "Partial 80% sweep" }
    });
    await srv.collections.accountModel.findOneAndUpdate(
      { accountId: "acc_raipur_03" },
      { $set: { dailyUsedMinor: 5000000, healthStatus: "BLOCKED_100" } }
    );
    const ov3 = await requestJson(srv.baseUrl, "/api/mqr/manager/overview", { headers: mgrHeaders });
    assert.equal(ov3.data.poolSummary.sweepOutRequiredCount, 1);
    assert.equal(ov3.data.sweepOutAlerts[0].accountId, "acc_raipur_03");
    assert.equal(ov3.data.sweepOutAlerts[0].unsweptMinor, 800000);
  } finally {
    await srv.close();
  }
});

test("New vs Verified Payer VPA Tiering: routes NEW->TRIAL, VERIFIED->CLEAN, and blocks NEW from CLEAN-only", async () => {
  const srv = await startTestServer();
  try {
    const mgrLogin = await requestJson(srv.baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_raipur_dev", managerId: "MGR-PANDEY", pin: "5678" }
    });
    const mgrHeaders = { Authorization: `Bearer ${mgrLogin.data.accessToken}` };

    // Invalid tier rejected
    const badTier = await requestJson(srv.baseUrl, "/api/mqr/manager/accounts/acc_raipur_01/tier", {
      method: "PATCH",
      headers: mgrHeaders,
      body: { vpaTier: "VIP_GOLD" }
    });
    assert.equal(badTier.status, 400);
    assert.equal(badTier.data.error, "INVALID_VPA_TIER");

    // Configure: acc_raipur_01 (amir3326@ptyes) = CLEAN (priorityWeight=100), plus a dedicated TRIAL account in the same ₹100-₹2,000 slab
    // Pause acc_raipur_02..05 so only CLEAN (acc_raipur_01) and TRIAL (acc_raipur_trial) are active
    await requestJson(srv.baseUrl, "/api/mqr/manager/accounts/acc_raipur_01/tier", {
      method: "PATCH",
      headers: mgrHeaders,
      body: { vpaTier: "CLEAN" }
    });
    await srv.collections.accountModel.create({
      accountId: "acc_raipur_trial",
      merchantId: "m_raipur_dev",
      upiId: "trial_pool@okaxis",
      payeeName: "TRIAL POOL",
      bankName: "Axis Bank",
      dailyLimitMinor: 5000000,
      dailyUsedMinor: 0,
      txCountToday: 0,
      txCountLimit: 50,
      dailyResetDate: new Date().toISOString().slice(0, 10),
      monthlyLimitMinor: 150000000,
      monthlyUsedMinor: 0,
      minTxAmountMinor: 10000,
      maxTxAmountMinor: 200000,
      cooldownSeconds: 0,
      priorityWeight: 90,
      vpaTier: "TRIAL",
      healthStatus: "ACTIVE"
    });
    for (let i = 2; i <= 5; i++) {
      const id = `acc_raipur_${String(i).padStart(2, "0")}`;
      await requestJson(srv.baseUrl, `/api/mqr/manager/accounts/${id}/health`, {
        method: "PATCH",
        headers: mgrHeaders,
        body: { healthStatus: "PAUSED" }
      });
    }

    // Register & login operator (ECDSA P-256 challenge-response)
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
      namedCurve: "prime256v1",
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" }
    });
    const devReg = await requestJson(srv.baseUrl, "/api/mqr/operator/device/register", {
      method: "POST",
      body: {
        merchantId: "m_raipur_dev",
        operatorId: "OP-101",
        deviceId: "dev_tier_test_01",
        hardwareFingerprint: "hw_tier_01",
        devicePublicKeyOrSecretHash: publicKey
      }
    });
    assert.equal(devReg.status, 201);
    const chRes = await requestJson(srv.baseUrl, "/api/mqr/operator/device/challenge", {
      method: "POST",
      body: { merchantId: "m_raipur_dev", operatorId: "OP-101", deviceId: "dev_tier_test_01" }
    });
    assert.equal(chRes.status, 200);
    const nonce = chRes.data.challengeNonce || chRes.data.nonce;
    const sig = crypto.sign("sha256", Buffer.from(nonce, "utf8"), privateKey).toString("base64");
    const opLogin = await requestJson(srv.baseUrl, "/api/mqr/operator/login", {
      method: "POST",
      body: {
        merchantId: "m_raipur_dev",
        operatorId: "OP-101",
        pin: "1234",
        deviceId: "dev_tier_test_01",
        challengeNonce: nonce,
        signature: sig
      }
    });
    assert.equal(opLogin.status, 200);
    const opHeaders = { Authorization: `Bearer ${opLogin.data.accessToken}` };

    // 1. Unknown/NEW payer -> MUST route to TRIAL (acc_raipur_trial), never CLEAN (acc_raipur_01)
    const newQr = await requestJson(srv.baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opHeaders,
      body: { flowId: "FLOW_CLIENT_SERVICE", amountMinor: 100000, payerRef: "BRAND-NEW-999" }
    });
    assert.equal(newQr.status, 201);
    assert.ok(newQr.data.session.upiUri.includes("trial_pool%40okaxis"), `Expected TRIAL VPA, got ${newQr.data.session.upiUri}`);

    // 2. Verified client in ClientDirectory -> MUST route to CLEAN (acc_raipur_01: amir3326@ptyes)
    const addCli = await requestJson(srv.baseUrl, "/api/mqr/manager/clients", {
      method: "POST",
      headers: mgrHeaders,
      body: { clientName: "Trusted Repeat Client", whatsappNumber: "919876543210", payerRef: "VIP-CLIENT-01" }
    });
    assert.equal(addCli.status, 201);

    const verifiedQr1 = await requestJson(srv.baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opHeaders,
      body: { flowId: "FLOW_CLIENT_SERVICE", amountMinor: 100000, payerRef: "VIP-CLIENT-01" }
    });
    assert.equal(verifiedQr1.status, 201);
    assert.ok(verifiedQr1.data.session.upiUri.includes("amir3326%40ptyes"), `Expected CLEAN VPA, got ${verifiedQr1.data.session.upiUri}`);

    // 3. Payer with prior BANK_VERIFIED payment (CUST-9001 seeded in preview) -> MUST route to CLEAN (acc_raipur_01)
    // Also verify case-insensitive matching ("cust-9001")
    const verifiedQr2 = await requestJson(srv.baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opHeaders,
      body: { flowId: "FLOW_CLIENT_SERVICE", amountMinor: 100000, payerRef: "cust-9001" }
    });
    assert.equal(verifiedQr2.status, 201);
    assert.ok(verifiedQr2.data.session.upiUri.includes("amir3326%40ptyes"), `Expected CLEAN VPA, got ${verifiedQr2.data.session.upiUri}`);

    // 4. Pause TRIAL account (acc_raipur_trial) -> NEW payer MUST fail closed with ALL_ACCOUNTS_EXHAUSTED
    await requestJson(srv.baseUrl, "/api/mqr/manager/accounts/acc_raipur_trial/health", {
      method: "PATCH",
      headers: mgrHeaders,
      body: { healthStatus: "PAUSED" }
    });
    const blockedNew = await requestJson(srv.baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opHeaders,
      body: { flowId: "FLOW_CLIENT_SERVICE", amountMinor: 100000, payerRef: "ANOTHER-NEW-777" }
    });
    assert.equal(blockedNew.status, 503);
    assert.equal(blockedNew.data.error, "ALL_ACCOUNTS_EXHAUSTED");
  } finally {
    await srv.close();
  }
});

test("Sweep-Out Alert clears on Mark Swept even when account dailyResetDate is from yesterday", async () => {
  const srv = await startTestServer();
  try {
    const mgrLogin = await requestJson(srv.baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_raipur_dev", managerId: "MGR-PANDEY", pin: "5678" }
    });
    assert.equal(mgrLogin.status, 200);
    const mgrHeaders = { Authorization: `Bearer ${mgrLogin.data.accessToken}` };

    await srv.collections.accountModel.findOneAndUpdate(
      { accountId: "acc_raipur_05" },
      {
        $set: {
          dailyResetDate: "2020-01-01",
          dailyUsedMinor: 5000000,
          dailyLimitMinor: 5000000,
          healthStatus: "BLOCKED_100",
          lastSweptAt: null,
          lastSweptAmountMinor: 0
        }
      }
    );

    const ovBefore = await requestJson(srv.baseUrl, "/api/mqr/manager/overview", { headers: mgrHeaders });
    assert.equal(ovBefore.status, 200);
    assert.ok(ovBefore.data.sweepOutAlerts.some((a) => a.accountId === "acc_raipur_05"));

    const sweepRes = await requestJson(srv.baseUrl, "/api/mqr/manager/accounts/acc_raipur_05/sweep", {
      method: "POST",
      headers: mgrHeaders,
      body: { note: "Swept next day" }
    });
    assert.equal(sweepRes.status, 200);
    assert.equal(sweepRes.data.account.liveEvaluation.sweepOutRecommended, false);
    assert.equal(sweepRes.data.account.liveEvaluation.unsweptMinor, 0);

    const ovAfter = await requestJson(srv.baseUrl, "/api/mqr/manager/overview", { headers: mgrHeaders });
    assert.equal(ovAfter.status, 200);
    assert.ok(!ovAfter.data.sweepOutAlerts.some((a) => a.accountId === "acc_raipur_05"));
  } finally {
    await srv.close();
  }
});


test("₹20k–₹25k Sweep-Out Increment, UPI Rotation Alerts, and 4% Platform Fees (Overview + Ledger)", async () => {
  const srv = await startTestServer();
  try {
    const mgrLogin = await requestJson(srv.baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_raipur_dev", managerId: "MGR-PANDEY", pin: "5678" }
    });
    assert.equal(mgrLogin.status, 200);
    const mgrHeaders = { Authorization: `Bearer ${mgrLogin.data.accessToken}` };

    // 1. Account at ₹22,000 / ₹1,00,000 (22% ACTIVE, well below 80%) must STILL trigger ₹20k+ sweep-out alert
    await srv.collections.accountModel.findOneAndUpdate(
      { accountId: "acc_raipur_02" },
      { $set: { dailyUsedMinor: 2200000, dailyLimitMinor: 10000000, healthStatus: "ACTIVE" } }
    );
    // 2. Push acc_raipur_04 to 100% BLOCKED_100 so rotationAlerts triggers
    await srv.collections.accountModel.findOneAndUpdate(
      { accountId: "acc_raipur_04" },
      { $set: { dailyUsedMinor: 5000000, dailyLimitMinor: 5000000, healthStatus: "BLOCKED_100" } }
    );
    // 3. Seed ₹1,95,000 verified ledger entry (+ ₹5,000 preview seed = ₹2,00,000 total) -> ₹8,000 (4%) Platform Fees
    await srv.collections.paymentLedgerModel.create({
      ledgerId: "led_fee_test_2l",
      sessionId: "sess_fee_test_2l",
      merchantId: "m_raipur_dev",
      operatorId: "OP-101",
      flowId: "flow_raipur_default",
      accountId: "acc_raipur_02",
      amountMinor: 19500000,
      utr: "412345678901",
      paymentState: "BANK_VERIFIED",
      verificationStatus: "BANK_VERIFIED",
      verifiedAt: new Date()
    });

    const ov = await requestJson(srv.baseUrl, "/api/mqr/manager/overview", { headers: mgrHeaders });
    assert.equal(ov.status, 200);

    const sweep20k = ov.data.sweepOutAlerts.find((a) => a.accountId === "acc_raipur_02");
    assert.ok(sweep20k, "Expected ₹22,000 ACTIVE account to trigger sweepOutAlert");
    assert.equal(sweep20k.sweepOutReason, "SWEEP_THRESHOLD_20K_REACHED");
    assert.equal(sweep20k.unsweptMinor, 2200000);

    // Rotation alert present for acc_raipur_04 pointing to active backup UPI
    assert.ok(Array.isArray(ov.data.rotationAlerts) && ov.data.rotationAlerts.length >= 1);
    const rot4 = ov.data.rotationAlerts.find((r) => r.accountId === "acc_raipur_04");
    assert.ok(rot4, "Expected rotationAlert for BLOCKED_100 acc_raipur_04");
    assert.equal(rot4.reason, "DAILY_LIMIT_HIT");
    assert.ok(rot4.rotatedToUpiId, "Expected rotatedToUpiId for active fallback UPI");

    // 4% Platform Fees on ₹2,00,000 = ₹8,000 (800000 paise)
    assert.equal(ov.data.platformFees.ratePercent, 4);
    assert.equal(ov.data.platformFees.totalVerifiedVolumeMinor, 20000000);
    assert.equal(ov.data.platformFees.totalPayableFeeMinor, 800000);

    // Zero GARUDA or commission-split leakage
    const ovStr = JSON.stringify(ov.data);
    assert.equal(/garuda|commissionTotalBps|garudaShareBps|partnerShareBps/i.test(ovStr), false);

    // Mark acc_raipur_02 swept, then collect another ₹21,000 -> triggers again at ₹43,000
    await requestJson(srv.baseUrl, "/api/mqr/manager/accounts/acc_raipur_02/sweep", {
      method: "POST",
      headers: mgrHeaders,
      body: { note: "20k sweep" }
    });
    const ovSwept = await requestJson(srv.baseUrl, "/api/mqr/manager/overview", { headers: mgrHeaders });
    assert.ok(!ovSwept.data.sweepOutAlerts.some((a) => a.accountId === "acc_raipur_02"));

    await srv.collections.accountModel.findOneAndUpdate(
      { accountId: "acc_raipur_02" },
      { $set: { dailyUsedMinor: 4300000, healthStatus: "ACTIVE" } }
    );
    const ovNext20k = await requestJson(srv.baseUrl, "/api/mqr/manager/overview", { headers: mgrHeaders });
    const sweepNext = ovNext20k.data.sweepOutAlerts.find((a) => a.accountId === "acc_raipur_02");
    assert.ok(sweepNext, "Expected next ₹21,000 increment to trigger sweepOutAlert again");
    assert.equal(sweepNext.unsweptMinor, 2100000);

    // Manager ledger includes per-transaction 4% platformFeeMinor
    const ledRes = await requestJson(srv.baseUrl, "/api/mqr/manager/ledger", { headers: mgrHeaders });
    assert.equal(ledRes.status, 200);
    const feeEntry = ledRes.data.entries.find((e) => e.ledgerId === "led_fee_test_2l");
    assert.ok(feeEntry);
    assert.equal(feeEntry.platformFeeBps, 400);
    assert.equal(feeEntry.platformFeeMinor, 780000);
  } finally {
    await srv.close();
  }
});

test("OpSec & Neutralization: src/app.js & founderAuthHelper.js hide GARUDA/Render/Vercel/Founder fingerprints", async () => {
  const fs = require("fs");
  const path = require("path");
  const appSource = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
  assert.equal(appSource.includes('"GARUDA AI Backend"'), false, "src/app.js must not expose GARUDA AI Backend");
  assert.equal(/vercel\.json rewrite|Render backend is awake/i.test(appSource), false, "src/app.js 404 must not leak Vercel/Render");
  assert.ok(appSource.includes("NEUTRAL_ORIGINS"), "src/app.js must isolate CORS origins for MQR/neutral mode");
  assert.ok(appSource.includes("MQR_NEUTRAL_MODE"), "src/app.js must support MQR_NEUTRAL_MODE");

  const { requireFounderContext } = require("../middleware/founderAuthHelper");
  let statusSent = null;
  let jsonSent = null;
  const mockRes = {
    status(code) {
      statusSent = code;
      return this;
    },
    json(payload) {
      jsonSent = payload;
      return this;
    }
  };
  await requireFounderContext({ headers: {} }, mockRes, () => {});
  assert.equal(statusSent, 403);
  assert.equal(jsonSent.error, "SERVICE_UNAVAILABLE");
  assert.equal(/founder/i.test(JSON.stringify(jsonSent)), false);

  const routesSource = fs.readFileSync(path.join(__dirname, "..", "routes", "mqrRoutes.js"), "utf8");
  assert.equal(/Platform Admin/i.test(routesSource), false, "mqrRoutes.js must not leak Platform Admin");
});
