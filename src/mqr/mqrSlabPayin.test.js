const test = require("node:test");
const assert = require("node:assert/strict");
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

test("Manager creates/edits UPI+Bank slabs & Public Self-Serve Payin routes by Amount-Slab", async () => {
  const srv = await startTestServer();
  try {
    const mgrLogin = await requestJson(srv.baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_raipur_dev", managerId: "MGR-PANDEY", pin: "5678" }
    });
    assert.equal(mgrLogin.status, 200);
    const mgrHeaders = { Authorization: `Bearer ${mgrLogin.data.accessToken}` };

    // 1. Manager adds Slab-1 (₹1000 - ₹2000) and Slab-3 (₹6000 - ₹9000 with Bank Details)
    const addSlab1 = await requestJson(srv.baseUrl, "/api/mqr/manager/accounts", {
      method: "POST",
      headers: mgrHeaders,
      body: {
        upiId: "slab1@okaxis",
        payeeName: "Slab One Account",
        bankName: "HDFC Bank",
        minTxAmountMinor: 100000,
        maxTxAmountMinor: 200000,
        dailyLimitMinor: 5000000,
        txCountLimit: 50,
        vpaTier: "ALL"
      }
    });
    assert.equal(addSlab1.status, 201);
    assert.equal(addSlab1.data.account.minTxAmountMinor, 100000);
    assert.equal(addSlab1.data.account.maxTxAmountMinor, 200000);

    const addSlab3 = await requestJson(srv.baseUrl, "/api/mqr/manager/accounts", {
      method: "POST",
      headers: mgrHeaders,
      body: {
        upiId: "slab3@okaxis",
        payeeName: "Slab Three Account",
        bankName: "ICICI Bank",
        accountNumber: "123456789012",
        ifscCode: "ICIC0001234",
        minTxAmountMinor: 600000,
        maxTxAmountMinor: 900000,
        dailyLimitMinor: 10000000,
        txCountLimit: 30,
        vpaTier: "ALL"
      }
    });
    assert.equal(addSlab3.status, 201);
    assert.equal(addSlab3.data.account.accountNumber, "123456789012");
    assert.equal(addSlab3.data.account.ifscCode, "ICIC0001234");

    // 2. Manager updates Slab-1 maxTxAmountMinor to ₹2,200
    const patchRes = await requestJson(
      srv.baseUrl,
      `/api/mqr/manager/accounts/${encodeURIComponent(addSlab1.data.account.accountId)}`,
      {
        method: "PATCH",
        headers: mgrHeaders,
        body: { maxTxAmountMinor: 220000 }
      }
    );
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.data.account.maxTxAmountMinor, 220000);

    // 3. Public Payin metadata
    const metaRes = await requestJson(srv.baseUrl, "/api/mqr/public/payin/m_raipur_dev");
    assert.equal(metaRes.status, 200);
    assert.equal(metaRes.data.merchant.merchantId, "m_raipur_dev");

    // 4. Public Payin session for ₹1,500 -> must route to dedicated Slab-1 (slab1@okaxis)
    const sess1 = await requestJson(srv.baseUrl, "/api/mqr/public/payin/m_raipur_dev/session", {
      method: "POST",
      body: { amountInr: 1500, payerRef: "PLAYER_901" }
    });
    assert.equal(sess1.status, 201);
    assert.equal(sess1.data.session.upiId, "slab1@okaxis");
    assert.equal(sess1.data.session.amountMinor, 150000);

    // 5. Public Payin session for ₹7,500 -> must route to dedicated Slab-3 (slab3@okaxis) with Bank details
    const sess3 = await requestJson(srv.baseUrl, "/api/mqr/public/payin/m_raipur_dev/session", {
      method: "POST",
      body: { amountInr: 7500, payerRef: "PLAYER_902" }
    });
    assert.equal(sess3.status, 201);
    assert.equal(sess3.data.session.upiId, "slab3@okaxis");
    assert.equal(sess3.data.session.accountNumber, "123456789012");
    assert.equal(sess3.data.session.ifscCode, "ICIC0001234");

    // 6. Customer submits 12-digit UTR on public Payin page -> lands in Manager UTR Queue
    const uniqueUtr = String(Date.now()).slice(-12).padStart(12, "9");
    const utrRes = await requestJson(srv.baseUrl, "/api/mqr/public/payin/m_raipur_dev/utr", {
      method: "POST",
      body: { sessionId: sess3.data.session.sessionId, utr: uniqueUtr }
    });
    assert.equal(utrRes.status, 200);
    assert.equal(utrRes.data.result.status, "UTR_SUBMITTED");

    const ledgerRes = await requestJson(srv.baseUrl, "/api/mqr/manager/ledger?paymentState=UTR_SUBMITTED", {
      headers: mgrHeaders
    });
    assert.equal(ledgerRes.status, 200);
    assert.ok(ledgerRes.data.entries.some((e) => e.utr === uniqueUtr));
  } finally {
    await srv.close();
  }
});
