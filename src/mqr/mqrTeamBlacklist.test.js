const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");

const {
  hashBlacklistIdentifier,
  normalizeBlacklistIdentifier,
  MqrGlobalBlacklist,
  MqrTeamLead,
  MqrClientDirectory
} = require("./models");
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

async function registerAndLoginOperator(baseUrl, { merchantId, operatorId, pin, collections }) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" });
  const deviceId = `dev_${operatorId}_${Date.now()}`;

  const reg = await requestJson(baseUrl, "/api/mqr/operator/device/register", {
    method: "POST",
    body: {
      merchantId,
      operatorId,
      deviceId,
      hardwareFingerprint: `hw_${operatorId}`,
      devicePublicKeyOrSecretHash: publicKeyPem,
      appVersion: "1.0.0"
    }
  });
  assert.equal(reg.status, 201);
  if (reg.data.device.bindStatus !== "BOUND") {
    await collections.deviceModel.findOneAndUpdate(
      { deviceId },
      { $set: { bindStatus: "BOUND" } },
      { new: true }
    );
  }

  const ch = await requestJson(baseUrl, "/api/mqr/operator/device/challenge", {
    method: "POST",
    body: { merchantId, operatorId, deviceId }
  });
  assert.equal(ch.status, 200);
  const sig = crypto.sign("sha256", Buffer.from(ch.data.challengeNonce, "utf8"), privateKey).toString("base64");

  const login = await requestJson(baseUrl, "/api/mqr/operator/login", {
    method: "POST",
    body: {
      merchantId,
      operatorId,
      pin,
      deviceId,
      hardwareFingerprint: `hw_${operatorId}`,
      challengeNonce: ch.data.challengeNonce,
      signature: sig
    }
  });
  assert.equal(login.status, 200);
  return { token: login.data.accessToken, deviceId };
}

test("Global Cross-Merchant Blacklist, Team Leads, Bound WhatsApp, Client Directory & QR Share Log", async () => {
  // 1. Validate Mongoose schema registration for new models & SHA-256 normalization
  assert.ok(MqrGlobalBlacklist);
  assert.ok(MqrTeamLead);
  assert.ok(MqrClientDirectory);
  assert.equal(
    normalizeBlacklistIdentifier("+91 98765-43210", "PHONE"),
    "9876543210"
  );
  assert.equal(
    hashBlacklistIdentifier("+919876543210", "PHONE"),
    hashBlacklistIdentifier("9876543210", "PHONE")
  );
  assert.equal(
    hashBlacklistIdentifier("FraudUser@okaxis", "PAYER_VPA"),
    hashBlacklistIdentifier("frauduser@okaxis", "PAYER_VPA")
  );

  const { app, collections } = createPreviewApp();

  // Seed a second independent merchant (m_other) to verify cross-merchant blacklist isolation
  await collections.merchantModel.create({
    merchantId: "m_other",
    legalName: "Other Merchant Co",
    whiteLabelConfig: { brandName: "Other Brand" },
    commissionTotalBps: 400,
    garudaShareBps: 200,
    partnerShareBps: 200,
    maxConcurrentSessionsPerOperator: 5,
    maxBoundDevicesPerMerchant: 5,
    sessionTtlSeconds: 300,
    killSwitchPaused: false,
    blacklistedPayerRefs: [],
    status: "ACTIVE"
  });
  await collections.flowModel.create({
    flowId: "FLOW_OTHER",
    merchantId: "m_other",
    flowName: "Other Flow",
    flowType: "DIGITAL_COMMERCE",
    allowedMinMinor: 100,
    allowedMaxMinor: 10000000,
    requireCustomerRef: true,
    status: "ACTIVE"
  });
  await collections.accountModel.create({
    accountId: "acc_other_01",
    merchantId: "m_other",
    upiId: "other01@okaxis",
    payeeName: "Other Pool 01",
    dailyLimitMinor: 5000000,
    dailyUsedMinor: 0,
    txCountToday: 0,
    txCountLimit: 50,
    priorityWeight: 100,
    healthStatus: "ACTIVE"
  });

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  try {
    // Create operator on m_other via Admin
    const otherOpRes = await requestJson(baseUrl, "/api/mqr/admin/operators", {
      method: "POST",
      body: { merchantId: "m_other", operatorId: "OP-OTHER-1", name: "Other Op", pin: "2468" }
    });
    assert.equal(otherOpRes.status, 201);

    // Manager login on m_raipur_dev
    const mgrLogin = await requestJson(baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_raipur_dev", managerId: "MGR-PANDEY", pin: "5678" }
    });
    assert.equal(mgrLogin.status, 200);
    const mgrHeaders = { Authorization: `Bearer ${mgrLogin.data.accessToken}` };

    // 2. Manager creates Team Leads ("Main Aadmi") & assigns operators with bound WhatsApp numbers
    const tlCreate = await requestJson(baseUrl, "/api/mqr/manager/team-leads", {
      method: "POST",
      headers: mgrHeaders,
      body: { teamLeadId: "TL-SHARMA", name: "Sharma Ji", whatsappNumber: "919800001111" }
    });
    assert.equal(tlCreate.status, 201);
    assert.equal(tlCreate.data.teamLead.teamLeadId, "TL-SHARMA");

    const op2Res = await requestJson(baseUrl, "/api/mqr/manager/operators", {
      method: "POST",
      headers: mgrHeaders,
      body: {
        operatorId: "OP-102",
        name: "Raju Sharma Team",
        pin: "4321",
        teamLeadId: "TL-SHARMA",
        boundWhatsappNumber: "919811112222"
      }
    });
    assert.equal(op2Res.status, 201);
    assert.equal(op2Res.data.operator.teamLeadId, "TL-SHARMA");
    assert.equal(op2Res.data.operator.boundWhatsappNumber, "919811112222");

    const op3Res = await requestJson(baseUrl, "/api/mqr/manager/operators", {
      method: "POST",
      headers: mgrHeaders,
      body: {
        operatorId: "OP-103",
        name: "Vikas Verma Team",
        pin: "4321",
        teamLeadId: "TL-02",
        boundWhatsappNumber: "919833334444"
      }
    });
    assert.equal(op3Res.status, 201);

    // Invalid teamLeadId rejected
    const badOpRes = await requestJson(baseUrl, "/api/mqr/manager/operators", {
      method: "POST",
      headers: mgrHeaders,
      body: { name: "Bad", pin: "1111", teamLeadId: "TL-NONEXISTENT" }
    });
    assert.equal(badOpRes.status, 404);

    // 3. Operator login & bootstrap includes teamLeadName + boundWhatsappNumber
    const op2Auth = await registerAndLoginOperator(baseUrl, {
      merchantId: "m_raipur_dev",
      operatorId: "OP-102",
      pin: "4321",
      collections
    });
    const op2Headers = { Authorization: `Bearer ${op2Auth.token}` };

    const op3Auth = await registerAndLoginOperator(baseUrl, {
      merchantId: "m_raipur_dev",
      operatorId: "OP-103",
      pin: "4321",
      collections
    });
    const op3Headers = { Authorization: `Bearer ${op3Auth.token}` };

    const opOtherAuth = await registerAndLoginOperator(baseUrl, {
      merchantId: "m_other",
      operatorId: "OP-OTHER-1",
      pin: "2468",
      collections
    });
    const opOtherHeaders = { Authorization: `Bearer ${opOtherAuth.token}` };

    const boot2 = await requestJson(baseUrl, "/api/mqr/operator/bootstrap", { headers: op2Headers });
    assert.equal(boot2.status, 200);
    assert.equal(boot2.data.operator.teamLeadId, "TL-SHARMA");
    assert.equal(boot2.data.operator.teamLeadName, "Sharma Ji");
    assert.equal(boot2.data.operator.boundWhatsappNumber, "919811112222");

    // 4. Client Directory: validation + team-lead scoping
    const badClient = await requestJson(baseUrl, "/api/mqr/operator/clients", {
      method: "POST",
      headers: op2Headers,
      body: { clientName: "Short WA", whatsappNumber: "12345" }
    });
    assert.equal(badClient.status, 400);

    const addClient = await requestJson(baseUrl, "/api/mqr/operator/clients", {
      method: "POST",
      headers: op2Headers,
      body: {
        clientName: "Sharma Ji VIP Client",
        whatsappNumber: "919877776666",
        payerRef: "VIP-SHARMA-01",
        sharedWithTeam: true
      }
    });
    assert.equal(addClient.status, 201);

    const op2Clients = await requestJson(baseUrl, "/api/mqr/operator/clients", { headers: op2Headers });
    assert.equal(op2Clients.status, 200);
    assert.ok(op2Clients.data.clients.some((c) => c.clientName === "Sharma Ji VIP Client"));

    // OP-103 is under TL-02, so must NOT see TL-SHARMA's client or delete it
    const op3Clients = await requestJson(baseUrl, "/api/mqr/operator/clients", { headers: op3Headers });
    assert.equal(op3Clients.status, 200);
    assert.equal(
      op3Clients.data.clients.some((c) => c.clientName === "Sharma Ji VIP Client"),
      false
    );
    const forbiddenDel = await requestJson(
      baseUrl,
      `/api/mqr/operator/clients/${addClient.data.client.clientId}`,
      { method: "DELETE", headers: op3Headers }
    );
    assert.equal(forbiddenDel.status, 403);
    assert.equal(forbiddenDel.data.error, "CLIENT_FORBIDDEN");

    // 5. Generate QR & log WhatsApp Share event
    const qrRes = await requestJson(baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: op2Headers,
      body: {
        flowId: "FLOW_CLIENT_SERVICE",
        amountMinor: 150000,
        payerRef: "FRAUD-PAYER-999"
      }
    });
    assert.equal(qrRes.status, 201);
    const sessionId = qrRes.data.session.sessionId;

    const shareLogRes = await requestJson(baseUrl, `/api/mqr/qr/${sessionId}/share-log`, {
      method: "POST",
      headers: op2Headers,
      body: {
        channel: "WHATSAPP",
        recipientWhatsapp: "919877776666",
        clientName: "Sharma Ji VIP Client"
      }
    });
    assert.equal(shareLogRes.status, 200);
    assert.equal(shareLogRes.data.boundWhatsappNumber, "919811112222");

    // Cross-operator share log forbidden
    const badShareLog = await requestJson(baseUrl, `/api/mqr/qr/${sessionId}/share-log`, {
      method: "POST",
      headers: op3Headers,
      body: { channel: "WHATSAPP" }
    });
    assert.equal(badShareLog.status, 403);

    // Submit UTR and REJECT it as fraud on m_raipur_dev -> auto-populates Global Blacklist!
    const utrRes = await requestJson(baseUrl, `/api/mqr/qr/${sessionId}/utr`, {
      method: "POST",
      headers: op2Headers,
      body: { utr: "998877665544" }
    });
    assert.equal(utrRes.status, 200);

    const rejRes = await requestJson(baseUrl, "/api/mqr/manager/reconcile/utr", {
      method: "POST",
      headers: mgrHeaders,
      body: {
        ledgerId: utrRes.data.result.ledgerId,
        utr: "998877665544",
        decision: "REJECTED",
        note: "Fake UTR chargeback"
      }
    });
    assert.equal(rejRes.status, 200);

    // 6. Cross-Merchant Global Blacklist check: m_other MUST be blocked from generating QR for FRAUD-PAYER-999
    // AND response must NOT leak m_raipur_dev!
    const blockedQr = await requestJson(baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opOtherHeaders,
      body: {
        flowId: "FLOW_OTHER",
        amountMinor: 50000,
        payerRef: "fraud-payer-999"
      }
    });
    assert.equal(blockedQr.status, 403);
    assert.equal(blockedQr.data.error, "GLOBAL_PAYER_BLACKLISTED");
    assert.equal(JSON.stringify(blockedQr.data).includes("m_raipur_dev"), false);

    // 7. I4C Exposure auto-populates Global Blacklist for phone/VPA
    const expRes = await requestJson(baseUrl, "/api/mqr/admin/exceptions/exposure", {
      method: "POST",
      headers: { "x-founder-key": "test" },
      body: {
        merchantId: "m_raipur_dev",
        accountId: "acc_raipur_05",
        sourceAuthority: "I4C_NCRP",
        complaintRef: "NCRP-99001",
        phone: "+919999888877",
        payerVpa: "scammer@okicici"
      }
    });
    assert.equal(expRes.status, 201);

    const blockedByPhone = await requestJson(baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opOtherHeaders,
      body: {
        flowId: "FLOW_OTHER",
        amountMinor: 50000,
        payerRef: "9999888877"
      }
    });
    assert.equal(blockedByPhone.status, 403);
    assert.equal(blockedByPhone.data.error, "GLOBAL_PAYER_BLACKLISTED");

    // 8. Admin Blacklist read + Unblock allows QR again
    const blList = await requestJson(baseUrl, "/api/mqr/admin/blacklist");
    assert.equal(blList.status, 200);
    const fraudEntry = blList.data.entries.find((e) => e.sourceRef === "998877665544");
    assert.ok(fraudEntry);
    assert.equal(fraudEntry.status, "ACTIVE");

    const unblockRes = await requestJson(
      baseUrl,
      `/api/mqr/admin/blacklist/${fraudEntry.blacklistId}/unblock`,
      {
        method: "POST",
        body: { reason: "Verified false positive" }
      }
    );
    assert.equal(unblockRes.status, 200);
    assert.equal(unblockRes.data.entry.status, "UNBLOCKED");

    const allowedAfterUnblock = await requestJson(baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opOtherHeaders,
      body: {
        flowId: "FLOW_OTHER",
        amountMinor: 50000,
        payerRef: "FRAUD-PAYER-999"
      }
    });
    assert.equal(allowedAfterUnblock.status, 201);

    // 9. Admin merchant update persists operatorAppDownloadUrl & returns in operator bootstrap
    const updMerchant = await requestJson(baseUrl, "/api/mqr/admin/merchants", {
      method: "POST",
      body: {
        merchantId: "m_raipur_dev",
        operatorAppDownloadUrl: "https://cdn.example.test/sacche-badshah.apk"
      }
    });
    assert.equal(updMerchant.status, 200);
    assert.equal(updMerchant.data.merchant.operatorAppDownloadUrl, "https://cdn.example.test/sacche-badshah.apk");

    const bootAfterUrl = await requestJson(baseUrl, "/api/mqr/operator/bootstrap", { headers: op2Headers });
    assert.equal(bootAfterUrl.status, 200);
    assert.equal(bootAfterUrl.data.merchant.operatorAppDownloadUrl, "https://cdn.example.test/sacche-badshah.apk");

    // 10. I4C Exposure logged with UTR only (no ledgerId/payerRef) resolves payerRef from ledger & blacklists globally
    const qrForUtrOnly = await requestJson(baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: op2Headers,
      body: {
        flowId: "FLOW_CLIENT_SERVICE",
        amountMinor: 80000,
        payerRef: "UTR-ONLY-SCAMMER-77"
      }
    });
    assert.equal(qrForUtrOnly.status, 201);
    const utrSubmit2 = await requestJson(baseUrl, `/api/mqr/qr/${qrForUtrOnly.data.session.sessionId}/utr`, {
      method: "POST",
      headers: op2Headers,
      body: { utr: "776655443322" }
    });
    assert.equal(utrSubmit2.status, 200);

    const expByUtr = await requestJson(baseUrl, "/api/mqr/admin/exceptions/exposure", {
      method: "POST",
      body: {
        merchantId: "m_raipur_dev",
        accountId: "acc_raipur_04",
        utr: "776655443322",
        sourceAuthority: "I4C_NCRP",
        complaintRef: "NCRP-UTR-ONLY-77"
      }
    });
    assert.equal(expByUtr.status, 201);

    const blockedByUtrLookup = await requestJson(baseUrl, "/api/mqr/qr/generate", {
      method: "POST",
      headers: opOtherHeaders,
      body: {
        flowId: "FLOW_OTHER",
        amountMinor: 50000,
        payerRef: "utr-only-scammer-77"
      }
    });
    assert.equal(blockedByUtrLookup.status, 403);
    assert.equal(blockedByUtrLookup.data.error, "GLOBAL_PAYER_BLACKLISTED");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
