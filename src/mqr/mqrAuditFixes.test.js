const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");

const { createMqrRouter } = require("../routes/mqrRoutes");
const { hashPin } = require("./mqrAuthService");
const { askManagerAgent, containsForbiddenDisclosure } = require("./mqrAgentService");

function createMemoryModel(initialDocs = []) {
  const docs = initialDocs.map((d) => ({ ...d }));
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
    async create(doc) {
      const copy = { ...doc, createdAt: doc.createdAt || new Date() };
      docs.push(copy);
      return { ...copy };
    },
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
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          target[k] = Number(target[k] || 0) + Number(v);
        }
      }
      return options.new ? { ...target } : target;
    },
    async deleteOne(filter = {}) {
      const idx = docs.findIndex((d) => matches(d, filter));
      if (idx === -1) return { deletedCount: 0 };
      docs.splice(idx, 1);
      return { deletedCount: 1 };
    }
  };
}

async function requestJson(baseUrl, path, { method = "GET", headers = {}, body = undefined } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

test("MQR Audit Fixes: Kill Switch Lock, Anti-Cheat Commission Lock, Daily Assessment, Bank-Only & Agent Secrecy", async () => {
  const merchantModel = createMemoryModel([
    {
      merchantId: "m_audit_01",
      legalName: "Audit Test Merchant",
      whiteLabelConfig: { brandName: "AuditBrand" },
      commissionTotalBps: 400,
      garudaShareBps: 200,
      partnerShareBps: 200,
      maxConcurrentSessionsPerOperator: 3,
      maxBoundDevicesPerMerchant: 3,
      sessionTtlSeconds: 300,
      killSwitchPaused: false,
      founderLocked: false,
      managerId: "mgr_audit",
      managerName: "Audit Manager",
      managerPinHash: hashPin("1234"),
      status: "ACTIVE"
    }
  ]);
  const operatorModel = createMemoryModel([]);
  const deviceModel = createMemoryModel([]);
  const flowModel = createMemoryModel([
    {
      flowId: "FLOW_DEP",
      merchantId: "m_audit_01",
      flowName: "Deposit",
      flowType: "CLIENT_SERVICE",
      allowedMinMinor: 10000,
      allowedMaxMinor: 50000000,
      requireCustomerRef: false,
      status: "ACTIVE"
    }
  ]);
  const accountModel = createMemoryModel([]);
  const sessionModel = createMemoryModel([]);
  const paymentLedgerModel = createMemoryModel([]);
  const exposureModel = createMemoryModel([]);
  const commissionModel = createMemoryModel([]);
  const auditModel = createMemoryModel([]);
  const systemStateModel = createMemoryModel([]);
  const killSwitchState = { globalPaused: false, reason: null, updatedAt: null };

  const app = express();
  app.use(express.json());
  app.use(
    "/api/mqr",
    createMqrRouter({
      merchantModel,
      operatorModel,
      deviceModel,
      flowModel,
      accountModel,
      sessionModel,
      paymentLedgerModel,
      exposureModel,
      commissionModel,
      auditModel,
      systemStateModel,
      killSwitchState,
      jwtSecret: "test-secret-key",
      requireFounderContext: (req, _res, next) => {
        req.garudaContext = { actorId: "founder_praveen" };
        next();
      }
    })
  );

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Manager login
    const loginRes = await requestJson(baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_audit_01", managerId: "mgr_audit", pin: "1234" }
    });
    assert.equal(loginRes.status, 200);
    const mgrToken = loginRes.data.accessToken;
    const mgrHeaders = { Authorization: `Bearer ${mgrToken}` };

    // 2. Bank-Only Account Creation + Edit Bank Details
    const createBankRes = await requestJson(baseUrl, "/api/mqr/manager/accounts", {
      method: "POST",
      headers: mgrHeaders,
      body: {
        upiId: "",
        payeeName: "Audit Traders",
        bankName: "HDFC Bank",
        accountNumber: "50200012345678",
        ifscCode: "hdfc0001234",
        minTxAmountMinor: 10000,
        maxTxAmountMinor: 5000000
      }
    });
    assert.equal(createBankRes.status, 201);
    assert.equal(createBankRes.data.account.upiId, "");
    assert.equal(createBankRes.data.account.ifscCode, "HDFC0001234");
    const accId = createBankRes.data.account.accountId;

    const patchBankRes = await requestJson(baseUrl, `/api/mqr/manager/accounts/${accId}`, {
      method: "PATCH",
      headers: mgrHeaders,
      body: {
        bankName: "ICICI Bank",
        accountNumber: "000405009988",
        ifscCode: "icic0000004"
      }
    });
    assert.equal(patchBankRes.status, 200);
    assert.equal(patchBankRes.data.account.bankName, "ICICI Bank");
    assert.equal(patchBankRes.data.account.accountLast4, "9988");
    assert.equal(patchBankRes.data.account.ifscCode, "ICIC0000004");

    // Clearing both upiId and bank details must be rejected
    const clearAllRes = await requestJson(baseUrl, `/api/mqr/manager/accounts/${accId}`, {
      method: "PATCH",
      headers: mgrHeaders,
      body: { upiId: "", bankName: "", accountNumber: "", ifscCode: "" }
    });
    assert.equal(clearAllRes.status, 400);
    assert.equal(clearAllRes.data.error, "MISSING_ACCOUNT_FIELDS");

    // 3. Public Payin Session on Bank-Only Account -> empty upiUri & upiId
    const pubSessRes = await requestJson(baseUrl, "/api/mqr/public/payin/m_audit_01/session", {
      method: "POST",
      body: { amountInr: 2500, payerRef: "CUST_BANK_01" }
    });
    assert.equal(pubSessRes.status, 201);
    assert.equal(pubSessRes.data.session.upiId, "");
    assert.equal(pubSessRes.data.session.upiUri, "");
    assert.equal(pubSessRes.data.session.bankName, "ICICI Bank");

    // Submit UTR
    const utrRes = await requestJson(baseUrl, "/api/mqr/public/payin/m_audit_01/utr", {
      method: "POST",
      body: { sessionId: pubSessRes.data.session.sessionId, utr: "412345678901" }
    });
    assert.equal(utrRes.status, 200);
    const ledgerId = utrRes.data.result.ledgerId;

    // 4. Anti-Cheat Commission Lock: Manager REJECTED must flag DISPUTE_REQUESTED, NOT reverse commission
    const mgrRejRes = await requestJson(baseUrl, "/api/mqr/manager/reconcile/utr", {
      method: "POST",
      headers: mgrHeaders,
      body: { ledgerId, decision: "REJECTED", note: "Customer claimed wrong UTR" }
    });
    assert.equal(mgrRejRes.status, 200);
    assert.equal(mgrRejRes.data.ledger.verificationStatus, "DISPUTE_REQUESTED");
    assert.equal(mgrRejRes.data.ledger.paymentState, "DISPUTE_REQUESTED");
    assert.equal(
      commissionModel._docs.filter((c) => c.entryType === "REVERSAL").length,
      0,
      "Manager rejection must NOT create a commission REVERSAL"
    );

    const mgrDisputeAudit = auditModel._docs.find((a) => a.action === "UTR_DISPUTE_REQUESTED");
    assert.ok(mgrDisputeAudit);
    assert.equal(mgrDisputeAudit.actorType, "MANAGER", "Audit actorType must be MANAGER, not hardcoded FOUNDER");

    const excDuringDispute = await requestJson(baseUrl, "/api/mqr/admin/exceptions/report?merchantId=m_audit_01");
    assert.equal(excDuringDispute.status, 200);
    assert.equal(excDuringDispute.data.report.disputedOrRejectedCount, 1);
    assert.equal(excDuringDispute.data.report.utrSubmittedUnverifiedCount, 0);

    // Founder final REJECTED creates REVERSAL
    const adminRejRes = await requestJson(baseUrl, "/api/mqr/admin/reconcile/utr", {
      method: "POST",
      body: { merchantId: "m_audit_01", ledgerId, decision: "REJECTED", note: "Founder verified fake" }
    });
    assert.equal(adminRejRes.status, 200);
    assert.equal(adminRejRes.data.ledger.verificationStatus, "REJECTED");
    assert.equal(commissionModel._docs.filter((c) => c.entryType === "REVERSAL").length, 1);

    // 5. GARUDA Daily Assessment: dailyBreakdown, commission ledger, settlement workflow, & audit verify
    const pubSess2 = await requestJson(baseUrl, "/api/mqr/public/payin/m_audit_01/session", {
      method: "POST",
      body: { amountInr: 5000, payerRef: "CUST_GOOD_02" }
    });
    const utr2 = await requestJson(baseUrl, "/api/mqr/public/payin/m_audit_01/utr", {
      method: "POST",
      body: { sessionId: pubSess2.data.session.sessionId, utr: "412345678902" }
    });
    await requestJson(baseUrl, "/api/mqr/manager/reconcile/utr", {
      method: "POST",
      headers: mgrHeaders,
      body: { ledgerId: utr2.data.result.ledgerId, decision: "BANK_VERIFIED" }
    });

    const summaryRes = await requestJson(baseUrl, "/api/mqr/admin/commissions/summary?merchantId=m_audit_01");
    assert.equal(summaryRes.status, 200);
    assert.ok(Array.isArray(summaryRes.data.summary.dailyBreakdown));
    assert.ok(summaryRes.data.summary.dailyBreakdown.length >= 1);

    const commLedgerRes = await requestJson(baseUrl, "/api/mqr/admin/commissions/ledger?merchantId=m_audit_01");
    assert.equal(commLedgerRes.status, 200);
    const verifiedComm = commLedgerRes.data.entries.find((e) => e.accrualState === "VERIFIED");
    assert.ok(verifiedComm);

    const invRes = await requestJson(
      baseUrl,
      `/api/mqr/admin/commissions/${verifiedComm.commissionId}/settlement`,
      { method: "POST", body: { settlementStatus: "INVOICED" } }
    );
    assert.equal(invRes.status, 200);
    assert.equal(invRes.data.entry.settlementStatus, "INVOICED");

    const setRes = await requestJson(
      baseUrl,
      `/api/mqr/admin/commissions/${verifiedComm.commissionId}/settlement`,
      { method: "POST", body: { settlementStatus: "SETTLED" } }
    );
    assert.equal(setRes.status, 200);
    assert.equal(setRes.data.entry.settlementStatus, "SETTLED");

    const verifyChainRes = await requestJson(baseUrl, "/api/mqr/admin/audit/verify?merchantId=m_audit_01");
    assert.equal(verifyChainRes.status, 200);
    assert.equal(verifyChainRes.data.verification.valid, true);

    // 6. Tamper-Proof Kill Switch: Founder lock blocks Manager login & kill-switch override
    const lockRes = await requestJson(baseUrl, "/api/mqr/admin/kill-switch", {
      method: "POST",
      body: { scope: "MERCHANT", targetId: "m_audit_01", paused: true, reason: "Compliance hold" }
    });
    assert.equal(lockRes.status, 200);

    const mgrOverrideRes = await requestJson(baseUrl, "/api/mqr/manager/kill-switch", {
      method: "POST",
      headers: mgrHeaders,
      body: { paused: false }
    });
    assert.equal(mgrOverrideRes.status, 423);
    assert.equal(mgrOverrideRes.data.error, "SERVICE_HOLD");

    const mgrLockedLogin = await requestJson(baseUrl, "/api/mqr/manager/login", {
      method: "POST",
      body: { merchantId: "m_audit_01", managerId: "mgr_audit", pin: "1234" }
    });
    assert.equal(mgrLockedLogin.status, 423);
    assert.equal(mgrLockedLogin.data.error, "SERVICE_HOLD");

    const pubPausedInfo = await requestJson(baseUrl, "/api/mqr/public/payin/m_audit_01");
    assert.equal(pubPausedInfo.status, 200);
    assert.equal(pubPausedInfo.data.merchant.killSwitchPaused, true);

    // Global kill switch persists in systemStateModel & audit log
    const globalPauseRes = await requestJson(baseUrl, "/api/mqr/admin/kill-switch", {
      method: "POST",
      body: { scope: "GLOBAL", paused: true, reason: "Scheduled maintenance" }
    });
    assert.equal(globalPauseRes.status, 200);
    assert.equal(systemStateModel._docs[0].globalPaused, true);
    assert.ok(auditModel._docs.some((a) => a.action === "GLOBAL_KILL_SWITCH_PAUSED"));

    const pubGlobalInfo = await requestJson(baseUrl, "/api/mqr/public/payin/m_audit_01");
    assert.equal(pubGlobalInfo.data.merchant.serviceHold, true);
    assert.equal(pubGlobalInfo.data.merchant.serviceHoldReason, "System Maintenance");
    assert.equal(pubGlobalInfo.data.merchant.globalPaused, undefined);
    assert.equal(pubGlobalInfo.data.merchant.founderLocked, undefined);
  } finally {
    server.close();
  }
});

test("Ask Your Agent: Zero-Dev Integration guidance + strict secrecy against leaks", async () => {
  const res = await askManagerAgent({
    question: "Bina developer ke apne existing portal me kaise connect karein?",
    merchantId: "m_demo_01",
    merchantName: "Demo Portal",
    accounts: [],
    kpis: {},
    modelRouter: {
      async routeAndExecute() {
        return {
          text: "Aapka screen recording aur admin.html commission tracking panel check kiya hai.",
          isMockFallback: false
        };
      }
    }
  });

  assert.equal(res.mode, "DETERMINISTIC_FALLBACK");
  assert.match(res.answer, /pay\.html\?merchant=m_demo_01/);
  assert.match(res.answer, /returnUrl/);
  assert.equal(containsForbiddenDisclosure(res.answer), false);

  assert.equal(containsForbiddenDisclosure("We recorded your screen at 1.28 min"), true);
  assert.equal(containsForbiddenDisclosure("Check your personal tracking or admin panel"), true);
  assert.equal(containsForbiddenDisclosure("Founder commission is 2%"), true);
  assert.equal(containsForbiddenDisclosure("Paste pay.html?merchant=m_demo_01 in Deposit settings"), false);
});
