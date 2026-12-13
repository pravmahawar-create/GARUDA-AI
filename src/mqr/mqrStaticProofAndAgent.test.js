const test = require("node:test");
const assert = require("node:assert/strict");
const { createPreviewApp } = require("../../scripts/mqr-local-preview");
const { buildStaticUpiUri } = require("./mqrSessionService");
const { extractPaymentProofFromImage } = require("./mqrProofService");

const TINY_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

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

test("buildStaticUpiUri generates static UPI URI without am= or tr=", () => {
  const uri = buildStaticUpiUri({ upiId: "amir3326@ptyes", payeeName: "AMIR" });
  assert.equal(uri, "upi://pay?pa=amir3326%40ptyes&pn=AMIR&cu=INR");
  assert.ok(!uri.includes("am="));
  assert.ok(!uri.includes("tr="));
});

test("Preview seed has 5 real UPIs (zero dummy sacchebadshah) & slab routing works across all 5 bands", async () => {
  const srv = await startTestServer();
  try {
    const mgrLogin = await requestJson(srv.baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_raipur_dev", managerId: "MGR-PANDEY", pin: "5678" }
    });
    assert.equal(mgrLogin.status, 200);
    const mgrHeaders = { Authorization: `Bearer ${mgrLogin.data.accessToken}` };

    const accRes = await requestJson(srv.baseUrl, "/api/mqr/manager/accounts", { headers: mgrHeaders });
    assert.equal(accRes.status, 200);
    assert.equal(accRes.data.accounts.length, 5);
    assert.ok(accRes.data.accounts.every((a) => !a.upiId.includes("sacchebadshah")));

    const expectedRoutes = [
      { amountInr: 1500, expectedUpi: "amir3326@ptyes" },
      { amountInr: 4000, expectedUpi: "harpinder73@ptaxis" },
      { amountInr: 8000, expectedUpi: "chikuji913-1@okaxis" },
      { amountInr: 15000, expectedUpi: "komal0228@ptyes" },
      { amountInr: 35000, expectedUpi: "harjinder277@ptyes" }
    ];

    for (const tc of expectedRoutes) {
      const sim = await requestJson(srv.baseUrl, "/api/mqr/manager/simulate-route", {
        method: "POST",
        headers: mgrHeaders,
        body: { amountInr: tc.amountInr, payerRef: "SLAB_SIM_USER" }
      });
      assert.equal(sim.status, 200);
      assert.equal(sim.data.matched, true);
      assert.equal(sim.data.selectedAccount.upiId, tc.expectedUpi);
    }

    // Out-of-slab amount returns matched: false cleanly
    const outSim = await requestJson(srv.baseUrl, "/api/mqr/manager/simulate-route", {
      method: "POST",
      headers: mgrHeaders,
      body: { amountInr: 95000 }
    });
    assert.equal(outSim.status, 200);
    assert.equal(outSim.data.matched, false);
    assert.equal(outSim.data.error, "ALL_ACCOUNTS_EXHAUSTED");

    // Verify simulation did NOT consume daily limits
    const rawAccounts = await srv.collections.accountModel.find({ merchantId: "m_raipur_dev" });
    assert.ok(
      rawAccounts.every((a) => Number(a.dailyUsedMinor || 0) === 0 && Number(a.txCountToday || 0) === 0)
    );
  } finally {
    await srv.close();
  }
});

test("Static QR public payin defers usage accounting until UTR/proof submission and persists proofImage", async () => {
  const srv = await startTestServer();
  try {
    const mgrLogin = await requestJson(srv.baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_raipur_dev", managerId: "MGR-PANDEY", pin: "5678" }
    });
    const mgrHeaders = { Authorization: `Bearer ${mgrLogin.data.accessToken}` };

    // 1. Create Static QR session for ₹1,500
    const sessRes = await requestJson(srv.baseUrl, "/api/mqr/public/payin/m_raipur_dev/session", {
      method: "POST",
      body: { amountInr: 1500, payerRef: "STATIC_USER_1" }
    });
    assert.equal(sessRes.status, 201);
    assert.equal(sessRes.data.session.upiId, "amir3326@ptyes");
    assert.equal(sessRes.data.session.qrMode, "STATIC");
    assert.equal(sessRes.data.session.usageRecorded, false);
    assert.ok(!sessRes.data.session.upiUri.includes("am="));
    assert.ok(!sessRes.data.session.upiUri.includes("tr="));
    const ttlMs = new Date(sessRes.data.session.expiresAt).getTime() - Date.now();
    assert.ok(ttlMs > 25 * 60 * 1000, "Static QR TTL should be >= 30 min");

    // 2. Account usage must still be 0 before UTR submission (abandoned/Back protection)
    const accBefore = await srv.collections.accountModel.findOne({ accountId: "acc_raipur_01" });
    assert.equal(accBefore.dailyUsedMinor, 0);
    assert.equal(accBefore.txCountToday, 0);

    // 3. Submit UTR + Screenshot proof
    const utr = "612345678901";
    const proofMeta = {
      ocrAvailable: true,
      utrExtracted: true,
      extractedAmountInr: 1500,
      extractedUpiId: "amir3326@ptyes",
      checks: { amountMatch: true, vpaMatch: true }
    };
    const utrRes = await requestJson(srv.baseUrl, "/api/mqr/public/payin/m_raipur_dev/utr", {
      method: "POST",
      body: {
        sessionId: sessRes.data.session.sessionId,
        utr,
        idempotencyKey: `idem_${utr}`,
        proofImage: TINY_PNG_DATA_URL,
        proofMeta
      }
    });
    assert.equal(utrRes.status, 200);
    assert.equal(utrRes.data.result.status, "UTR_SUBMITTED");

    // 4. Now usage must be recorded once
    const accAfter = await srv.collections.accountModel.findOne({ accountId: "acc_raipur_01" });
    assert.equal(accAfter.dailyUsedMinor, 150000);
    assert.equal(accAfter.txCountToday, 1);

    // 5. Idempotent replay must NOT double-count usage
    const replayRes = await requestJson(srv.baseUrl, "/api/mqr/public/payin/m_raipur_dev/utr", {
      method: "POST",
      body: {
        sessionId: sessRes.data.session.sessionId,
        utr,
        idempotencyKey: `idem_${utr}`
      }
    });
    assert.equal(replayRes.status, 200);
    assert.equal(replayRes.data.result.idempotentReplay, true);
    const accReplay = await srv.collections.accountModel.findOne({ accountId: "acc_raipur_01" });
    assert.equal(accReplay.dailyUsedMinor, 150000);
    assert.equal(accReplay.txCountToday, 1);

    // 6. Manager ledger includes proofImage and proofMeta
    const ledRes = await requestJson(srv.baseUrl, "/api/mqr/manager/ledger?paymentState=UTR_SUBMITTED", {
      headers: mgrHeaders
    });
    assert.equal(ledRes.status, 200);
    const row = ledRes.data.entries.find((e) => e.utr === utr);
    assert.ok(row);
    assert.equal(row.proofImage, TINY_PNG_DATA_URL);
    assert.equal(row.proofMeta.utrExtracted, true);
  } finally {
    await srv.close();
  }
});

test("extract-proof endpoint validates image, falls back gracefully offline, and extractPaymentProofFromImage verifies OCR JSON", async () => {
  const srv = await startTestServer();
  try {
    // Bad image rejected
    const badRes = await requestJson(srv.baseUrl, "/api/mqr/public/payin/m_raipur_dev/extract-proof", {
      method: "POST",
      body: { imageDataUrl: "not-an-image" }
    });
    assert.equal(badRes.status, 400);
    assert.equal(badRes.data.error, "INVALID_PROOF_IMAGE");

    // Graceful fallback when GEMINI_API_KEY is absent/offline
    const sessRes = await requestJson(srv.baseUrl, "/api/mqr/public/payin/m_raipur_dev/session", {
      method: "POST",
      body: { amountInr: 1500, payerRef: "OCR_USER" }
    });
    const okFallback = await requestJson(srv.baseUrl, "/api/mqr/public/payin/m_raipur_dev/extract-proof", {
      method: "POST",
      body: { sessionId: sessRes.data.session.sessionId, imageDataUrl: TINY_PNG_DATA_URL }
    });
    assert.equal(okFallback.status, 200);
    assert.equal(okFallback.data.extraction.checks.expectedAmountInr, 1500);
    assert.equal(okFallback.data.extraction.checks.expectedUpiId, "amir3326@ptyes");
    assert.equal(okFallback.data.extraction.checks.npciVerified, false);

    // Mocked Gemini Vision response with duplicate UTR check
    const mockFetch = async () => ({
      ok: true,
      async json() {
        return {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      utr: "412345678901", // already seeded in preview ledger
                      amountInr: 1500,
                      upiId: "amir3326@ptyes",
                      status: "SUCCESS",
                      confidence: "HIGH",
                      rawText: "Paid Rs 1500 to amir3326@ptyes UTR 412345678901"
                    })
                  }
                ]
              }
            }
          ]
        };
      }
    });
    const extracted = await extractPaymentProofFromImage({
      imageDataUrl: TINY_PNG_DATA_URL,
      expectedAmountInr: 1500,
      expectedUpiId: "amir3326@ptyes",
      paymentLedgerModel: srv.collections.paymentLedgerModel,
      sessionId: sessRes.data.session.sessionId,
      geminiApiKey: "test-key",
      fetchImpl: mockFetch
    });
    assert.equal(extracted.ocrAvailable, true);
    assert.equal(extracted.utr, "412345678901");
    assert.equal(extracted.checks.utrValid, true);
    assert.equal(extracted.checks.amountMatch, true);
    assert.equal(extracted.checks.vpaMatch, true);
    assert.equal(extracted.checks.duplicateUtr, true);
  } finally {
    await srv.close();
  }
});

test("Manager ask-agent & DELETE /manager/accounts/:accountId work with white-label neutrality", async () => {
  const srv = await startTestServer();
  try {
    const mgrLogin = await requestJson(srv.baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_raipur_dev", managerId: "MGR-PANDEY", pin: "5678" }
    });
    const mgrHeaders = { Authorization: `Bearer ${mgrLogin.data.accessToken}` };

    const emptyQ = await requestJson(srv.baseUrl, "/api/mqr/manager/ask-agent", {
      method: "POST",
      headers: mgrHeaders,
      body: { question: "" }
    });
    assert.equal(emptyQ.status, 400);

    const rotQ = await requestJson(srv.baseUrl, "/api/mqr/manager/ask-agent", {
      method: "POST",
      headers: mgrHeaders,
      body: { question: "Auto-rotater kaise kaam karta hai?" }
    });
    assert.equal(rotQ.status, 200);
    assert.ok(typeof rotQ.data.answer === "string" && rotQ.data.answer.length > 20);
    if (rotQ.data.mode === "DETERMINISTIC_FALLBACK") {
      assert.ok(rotQ.data.answer.includes("amir3326@ptyes"));
    }
    assert.ok(!/garuda/i.test(rotQ.data.answer), "Must remain strictly white-label");

    const addQ = await requestJson(srv.baseUrl, "/api/mqr/manager/ask-agent", {
      method: "POST",
      headers: mgrHeaders,
      body: { question: "Naya UPI add edit delete kaise karein?" }
    });
    assert.equal(addQ.status, 200);
    assert.ok(addQ.data.answer.includes("UPI Pool"));

    // Delete an account cleanly, and refuse deleting QUARANTINED_I4C
    const delOk = await requestJson(srv.baseUrl, "/api/mqr/manager/accounts/acc_raipur_05", {
      method: "DELETE",
      headers: mgrHeaders
    });
    assert.equal(delOk.status, 200);
    assert.equal(delOk.data.deletedAccountId, "acc_raipur_05");

    await srv.collections.accountModel.findOneAndUpdate(
      { accountId: "acc_raipur_04" },
      { $set: { healthStatus: "QUARANTINED_I4C" } }
    );
    const delLocked = await requestJson(srv.baseUrl, "/api/mqr/manager/accounts/acc_raipur_04", {
      method: "DELETE",
      headers: mgrHeaders
    });
    assert.equal(delLocked.status, 403);
    assert.equal(delLocked.data.error, "QUARANTINE_LOCKED");
  } finally {
    await srv.close();
  }
});

test("askManagerAgent invokes ModelRouter.routeAndExecute and rejects branded or mock-fallback outputs", async () => {
  const { askManagerAgent } = require("./mqrAgentService");

  let calledWith = null;
  const liveMockRouter = {
    async routeAndExecute(args) {
      calledWith = args;
      return { text: "Slab ₹100-₹2000 routes to amir3326@ptyes.", isMockFallback: false };
    }
  };
  const llmRes = await askManagerAgent({
    question: "Which UPI handles 1500?",
    accounts: [{ upiId: "amir3326@ptyes", payeeName: "AMIR", minTxAmountMinor: 10000, maxTxAmountMinor: 200000 }],
    modelRouter: liveMockRouter
  });
  assert.equal(llmRes.mode, "LLM");
  assert.ok(calledWith && calledWith.taskType === "FAST_HEURISTICS");
  assert.ok(llmRes.answer.includes("amir3326@ptyes"));

  const brandedRouter = {
    async routeAndExecute() {
      return { text: "GARUDA handles this automatically.", isMockFallback: false };
    }
  };
  const brandedRes = await askManagerAgent({
    question: "Auto-rotater kaise kaam karta hai?",
    accounts: [],
    modelRouter: brandedRouter
  });
  assert.equal(brandedRes.mode, "DETERMINISTIC_FALLBACK");
  assert.ok(!/garuda/i.test(brandedRes.answer));

  const mockFallbackRouter = {
    async routeAndExecute() {
      return { text: "Generic local mock text", isMockFallback: true };
    }
  };
  const fbRes = await askManagerAgent({
    question: "80% sweep alert kya hai?",
    accounts: [],
    modelRouter: mockFallbackRouter
  });
  assert.equal(fbRes.mode, "DETERMINISTIC_FALLBACK");
  assert.ok(fbRes.answer.includes("WARNING_80"));
});

test("mqrAgentService prompt & output guardrail block UTR auto-approval and coin auto-credit hallucinations", async () => {
  const {
    askManagerAgent,
    buildGroundedSystemPrompt,
    containsOverclaim
  } = require("./mqrAgentService");

  // 1. System prompt explicitly states both truth rules
  const prompt = buildGroundedSystemPrompt({ merchantId: "m_test", merchantName: "Test Portal", accounts: [] });
  assert.match(prompt, /NO live NPCI\/bank auto-approval/i);
  assert.match(prompt, /Verify Credit/);
  assert.match(prompt, /does NOT automatically credit coins/i);

  // 2. containsOverclaim catches hallucinated claims and allows truthful statements
  const badOutputs = [
    "UTR is auto-approved after OCR without any check.",
    "UTR auto-verify ho jata hai screenshot upload hote hi.",
    "OCR ke baad system khud approve kar deta hai.",
    "UTR apne aap verify ho jata hai.",
    "Isme manual approval ki jarurat nahi hai, system khud approve kar deta hai.",
    "Manual verify karne ki koi zaroorat nahi hai.",
    "Manual approval is not required once screenshot is uploaded.",
    "No manual approval is needed once screenshot is uploaded.",
    "Bina manager approval ke UTR pass ho jata hai.",
    "Payment verify hote hi customer ke User ID me coins credit ho jayenge.",
    "The customer's coins on your external gaming website portal will be credited right away.",
    "The portal will credit coins automatically to their gaming ID.",
    "System does auto-credit into the merchant portal balance.",
    "Balance automatically add ho jayega customer ke account me.",
    "Coins automatically add ho jaate hain customer ke User ID me.",
    "Customer ke User ID me points credit ho jayenge.",
    "Wallet me balance auto-add ho jata hai."
  ];
  for (const bad of badOutputs) {
    assert.equal(containsOverclaim(bad), true, `Expected containsOverclaim to block: ${bad}`);
  }

  const goodOutputs = [
    "Slab ₹100-₹2000 routes to amir3326@ptyes.",
    "OCR reads the 12-digit UTR and checks duplicates. Then Manager clicks Verify Credit in UTR Queue.",
    "Go to UPI Pool tab and click + Add UPI / Bank Account to add a new account.",
    "Click Mark Swept after transferring the bank balance."
  ];
  for (const good of goodOutputs) {
    assert.equal(containsOverclaim(good), false, `Expected containsOverclaim to allow: ${good}`);
  }

  // 3. askManagerAgent rejects over-claiming LLM outputs and returns truthful DETERMINISTIC_FALLBACK
  const truthQuestions = [
    "Kya UTR auto-approve hota hai aur customer ke User ID me coins credit hote hain?",
    "Kya customer ke User ID me balance add ho jayega?",
    "Kya payment ke baad gaming portal me points credit hote hain?"
  ];
  for (const question of truthQuestions) {
    for (const hallucination of badOutputs) {
      const overclaimingRouter = {
        async routeAndExecute() {
          return { text: hallucination, isMockFallback: false };
        }
      };
      const res = await askManagerAgent({
        question,
        accounts: [],
        modelRouter: overclaimingRouter
      });
      assert.equal(res.mode, "DETERMINISTIC_FALLBACK");
      assert.match(res.answer, /Verify Credit/);
      assert.match(res.answer, /auto-approval nahi hota/i);
      assert.match(res.answer, /automatically coins\/balance credit nahi karta/i);
    }
  }
});

test("askManagerAgent runs 100% deterministically offline when offlineOnly=true or MQR_OFFLINE_ONLY=true", async () => {
  const { askManagerAgent } = require("./mqrAgentService");
  let routerCalled = false;
  const spyRouter = {
    async routeAndExecute() {
      routerCalled = true;
      return { text: "Should not be called", isMockFallback: false };
    }
  };

  const res1 = await askManagerAgent({
    question: "Auto-rotater kaise kaam karta hai?",
    accounts: [{ upiId: "offline@okaxis", payeeName: "OFFLINE", minTxAmountMinor: 10000, maxTxAmountMinor: 500000 }],
    modelRouter: spyRouter,
    offlineOnly: true
  });
  assert.equal(routerCalled, false, "ModelRouter must be skipped when offlineOnly=true");
  assert.equal(res1.mode, "DETERMINISTIC_FALLBACK");
  assert.ok(res1.answer.includes("offline@okaxis"));

  const prevEnv = process.env.MQR_OFFLINE_ONLY;
  process.env.MQR_OFFLINE_ONLY = "true";
  try {
    const res2 = await askManagerAgent({
      question: "80% sweep alert kya hai?",
      accounts: [],
      modelRouter: spyRouter
    });
    assert.equal(routerCalled, false, "ModelRouter must be skipped when MQR_OFFLINE_ONLY=true");
    assert.equal(res2.mode, "DETERMINISTIC_FALLBACK");
    assert.ok(res2.answer.includes("WARNING_80"));
  } finally {
    if (prevEnv === undefined) delete process.env.MQR_OFFLINE_ONLY;
    else process.env.MQR_OFFLINE_ONLY = prevEnv;
  }
});

test("mqrProofService offline OCR extracts 12-digit UTR, INR amount, and VPA locally and falls back gracefully", async () => {
  const { extractPaymentProofFromImage, parseUpiReceiptText } = require("./mqrProofService");

  const parsedText = parseUpiReceiptText(
    "Payment Successful\nPaid ₹1,500.00 to amir3326@ptyes\nUPI Ref No: 4123 4567 8901\nStatus: Completed",
    { expectedUpiId: "amir3326@ptyes" }
  );
  assert.equal(parsedText.utr, "412345678901");
  assert.equal(parsedText.amountInr, 1500);
  assert.equal(parsedText.upiId, "amir3326@ptyes");
  assert.equal(parsedText.status, "SUCCESS");
  assert.equal(parsedText.confidence, "HIGH");

  let fetchCalled = false;
  const offlineRes = await extractPaymentProofFromImage({
    imageDataUrl: TINY_PNG_DATA_URL,
    expectedAmountInr: 1500,
    expectedUpiId: "amir3326@ptyes",
    geminiApiKey: "should-be-ignored-offline",
    offlineOnly: true,
    fetchImpl: async () => {
      fetchCalled = true;
      throw new Error("Should not call Gemini when offlineOnly=true");
    },
    ocrImpl: async (buf) => {
      assert.ok(Buffer.isBuffer(buf) && buf.length > 0);
      return "PhonePe Paid Rs. 1500 to amir3326@ptyes UTR 512345678909 Success";
    }
  });
  assert.equal(fetchCalled, false, "Gemini fetch must be skipped when offlineOnly=true");
  assert.equal(offlineRes.ocrAvailable, true);
  assert.equal(offlineRes.utr, "512345678909");
  assert.equal(offlineRes.amountInr, 1500);
  assert.equal(offlineRes.upiId, "amir3326@ptyes");
  assert.equal(offlineRes.checks.utrValid, true);
  assert.equal(offlineRes.checks.amountMatch, true);
  assert.equal(offlineRes.checks.vpaMatch, true);

  // Graceful fallback when local OCR throws
  const errorRes = await extractPaymentProofFromImage({
    imageDataUrl: TINY_PNG_DATA_URL,
    geminiApiKey: "",
    ocrImpl: async () => {
      throw new Error("OCR engine failure");
    }
  });
  assert.equal(errorRes.ocrAvailable, false);
  assert.equal(errorRes.utr, null);
  assert.equal(errorRes.checks.utrValid, false);
});

test("askManagerAgent acts as a complete 4-part Hinglish User Manual for all 10 portal features with zero leaks or overclaims", async () => {
  const {
    askManagerAgent,
    buildGroundedSystemPrompt,
    containsForbiddenDisclosure,
    containsOverclaim
  } = require("./mqrAgentService");

  const prompt = buildGroundedSystemPrompt({ merchantId: "m_manual", merchantName: "Demo Store", accounts: [] });
  assert.match(prompt, /User Manual/i);
  assert.match(prompt, /Platform Fees \(4%\)/);
  assert.match(prompt, /Pause Merchant/);
  assert.match(prompt, /Auto-Rotater Live Tester/);

  const featureQueries = [
    { q: "Yeh app kaise use karein?", expect: /Portal User Manual/ },
    { q: "Site/Portal me Payin Link kaise lagayein?", expect: /pay\.html\?merchant=m_manual/ },
    { q: "Naya UPI / Bank-Only add/edit kaise karein?", expect: /UPI Pool/ },
    { q: "Amount Slab & Auto-Rotater kaise kaam karta hai?", expect: /Amount Slabs & Auto-Rotation/ },
    { q: "₹20k–₹25k Sweep-Out alert & Mark Swept kya hai?", expect: /Mark Swept/ },
    { q: "UTR Queue, Screenshot OCR & Verify Credit kaise karein?", expect: /Verify Credit/ },
    { q: "Platform Fees (4%) kya hai?", expect: /Platform Fees \(4%\)/ },
    { q: "Pause / Resume Merchant switch kya hai?", expect: /Pause Merchant/ },
    { q: "Operator, Team Lead & Device Approve kaise karein?", expect: /Team & Devices/ },
    { q: "Auto-Rotater Live Tester kaise chalayein?", expect: /Auto-Rotater Live Tester/ },
    { q: "Daily limit kaise badhayein?", expect: /UPI \/ Bank-Only Add, Edit, Pause & Delete/ },
    { q: "Daily limit kitni hoti hai?", expect: /Amount Slabs & Auto-Rotation/ },
    { q: "UPI band kaise karein?", expect: /UPI \/ Bank-Only Add, Edit, Pause & Delete/ },
    { q: "Paisa bank se kab nikalein?", expect: /Sweep-Out Alerts/ }
  ];

  for (const tc of featureQueries) {
    const res = await askManagerAgent({
      question: tc.q,
      merchantId: "m_manual",
      accounts: [{ upiId: "manual@okaxis", payeeName: "MANUAL", minTxAmountMinor: 50000, maxTxAmountMinor: 200000 }],
      offlineOnly: true
    });
    assert.equal(res.mode, "DETERMINISTIC_FALLBACK");
    assert.match(res.answer, tc.expect, `Expected ${tc.expect} for query: ${tc.q}`);
    if (tc.q !== "Yeh app kaise use karein?") {
      assert.match(res.answer, /Yeh kya hai:/);
      assert.match(res.answer, /Kyu hai:/);
      assert.match(res.answer, /Isse kya kaam hoga:/);
      assert.match(res.answer, /Sabse aasan tareeka/);
    }
    assert.equal(containsForbiddenDisclosure(res.answer), false, `Forbidden disclosure in: ${tc.q}`);
    if (tc.q.includes("UTR Queue")) {
      assert.match(res.answer, /auto-approval nahi hota/i);
      assert.match(res.answer, /automatically coins\/balance credit nahi karta/i);
    } else {
      assert.equal(containsOverclaim(res.answer), false, `Overclaim in: ${tc.q}`);
    }
  }
});
