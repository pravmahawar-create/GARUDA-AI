/**
 * 🦅 GARUDA OS — ISOLATED LOCAL MQR PREVIEW SERVER (PORT 3099)
 * - In-memory Mongoose-compatible collection adapter (ZERO live MongoDB Atlas mutation)
 * - Pre-seeded with merchant `m_raipur_dev`, operator `OP-101` (PIN `1234`),
 *   12 UPI collection accounts (₹50,000 / 50 txns daily cap each), 4 business flows,
 *   and 2 historical ledger entries for Screen 4 preview.
 * - Preview-only auto-bind hook on `POST /api/mqr/operator/device/register`
 *   so browser testing works seamlessly without manual admin approval curl.
 */

const express = require("express");
const { createMqrRouter } = require("../src/routes/mqrRoutes");
const { hashPin } = require("../src/mqr/mqrAuthService");
const { getIstDateKey } = require("../src/mqr/models");

function createMemoryCollection(initialDocs = []) {
  const docs = initialDocs.map((d) => ({ ...d }));

  function matches(doc, filter = {}) {
    return Object.entries(filter).every(([k, v]) => {
      if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) {
        if ("$ne" in v) return doc[k] !== v.$ne;
        if ("$nin" in v) return !v.$nin.includes(doc[k]);
        if ("$in" in v) return v.$in.includes(doc[k]);
        if ("$gt" in v) return doc[k] > v.$gt;
        if ("$gte" in v) return doc[k] >= v.$gte;
        if ("$lt" in v) return doc[k] < v.$lt;
        if ("$lte" in v) return doc[k] <= v.$lte;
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
        let out = Array.isArray(result)
          ? result.map((d) => ({ ...d }))
          : result
            ? { ...result }
            : null;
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
    },
    async deleteOne(filter = {}) {
      const idx = docs.findIndex((d) => matches(d, filter));
      if (idx === -1) return { deletedCount: 0 };
      docs.splice(idx, 1);
      return { deletedCount: 1 };
    }
  };
}

function createSeededCollections() {
  const now = new Date();
  const istToday = getIstDateKey(now);
  const merchantId = "m_raipur_dev";
  const operatorId = "OP-101";

  const merchantModel = createMemoryCollection([
    {
      merchantId,
      legalName: "Sacche Badshah Enterprises",
      whiteLabelConfig: {
        brandName: "Sacche Badshah",
        appName: "Sacche Badshah",
        shortName: "Sacche Badshah",
        accentColor: "#1F6E58"
      },
      commissionTotalBps: 400,
      garudaShareBps: 200,
      partnerShareBps: 200,
      maxConcurrentSessionsPerOperator: 5,
      maxBoundDevicesPerMerchant: 10,
      sessionTtlSeconds: 300,
      killSwitchPaused: false,
      blacklistedPayerRefs: [],
      managerId: "MGR-PANDEY",
      managerName: "Pandey Ji",
      managerPinHash: hashPin("5678"),
      status: "ACTIVE"
    }
  ]);

  const teamLeadModel = createMemoryCollection([
    {
      teamLeadId: "TL-01",
      merchantId,
      name: "Sharma Ji (Main Aadmi)",
      phone: "9800000001",
      whatsappNumber: "919800000001",
      status: "ACTIVE"
    },
    {
      teamLeadId: "TL-02",
      merchantId,
      name: "Verma Ji (Main Aadmi)",
      phone: "9800000002",
      whatsappNumber: "919800000002",
      status: "ACTIVE"
    }
  ]);

  const operatorModel = createMemoryCollection([
    {
      operatorId,
      merchantId,
      teamLeadId: "TL-01",
      name: "Raipur Desk Operator",
      phone: "9811111111",
      boundWhatsappNumber: "919811111111",
      pinHash: hashPin("1234"),
      status: "ACTIVE",
      maxConcurrentSessionsOverride: null,
      lastActiveAt: now
    }
  ]);

  const deviceModel = createMemoryCollection([]);

  const flowModel = createMemoryCollection([
    {
      flowId: "FLOW_AFFILIATE_AMAZON",
      merchantId,
      flowName: "Amazon Affiliate",
      flowType: "AFFILIATE_AMAZON",
      allowedMinMinor: 100,
      allowedMaxMinor: 10000000,
      requireCustomerRef: true,
      status: "ACTIVE"
    },
    {
      flowId: "FLOW_AFFILIATE_FLIPKART",
      merchantId,
      flowName: "Flipkart Affiliate",
      flowType: "AFFILIATE_FLIPKART",
      allowedMinMinor: 100,
      allowedMaxMinor: 10000000,
      requireCustomerRef: true,
      status: "ACTIVE"
    },
    {
      flowId: "FLOW_CLIENT_SERVICE",
      merchantId,
      flowName: "Client Service",
      flowType: "CLIENT_SERVICE",
      allowedMinMinor: 100,
      allowedMaxMinor: 10000000,
      requireCustomerRef: true,
      status: "ACTIVE"
    },
    {
      flowId: "FLOW_DIGITAL_COMMERCE",
      merchantId,
      flowName: "Digital Commerce",
      flowType: "DIGITAL_COMMERCE",
      allowedMinMinor: 100,
      allowedMaxMinor: 10000000,
      requireCustomerRef: true,
      status: "ACTIVE"
    },
    {
      flowId: "FLOW_RETAIL_POS",
      merchantId,
      flowName: "Retail POS Collection",
      flowType: "RETAIL_POS",
      allowedMinMinor: 100,
      allowedMaxMinor: 10000000,
      requireCustomerRef: true,
      status: "ACTIVE"
    }
  ]);

  const accountDocs = [
    {
      accountId: "acc_raipur_01",
      merchantId,
      upiId: "amir3326@ptyes",
      payeeName: "AMIR",
      bankName: "Yes Bank (Paytm)",
      accountLast4: "3326",
      dailyLimitMinor: 5000000, // ₹50,000
      dailyUsedMinor: 0,
      txCountToday: 0,
      txCountLimit: 50,
      dailyResetDate: istToday,
      monthlyLimitMinor: 150000000,
      monthlyUsedMinor: 0,
      minTxAmountMinor: 10000, // ₹100
      maxTxAmountMinor: 200000, // ₹2,000
      cooldownSeconds: 0,
      lastUsedAt: null,
      priorityWeight: 100,
      vpaTier: "ALL",
      healthStatus: "ACTIVE",
      quarantineReason: null
    },
    {
      accountId: "acc_raipur_02",
      merchantId,
      upiId: "harpinder73@ptaxis",
      payeeName: "HARPINDER",
      bankName: "Axis Bank (Paytm)",
      accountLast4: "7302",
      dailyLimitMinor: 5000000, // ₹50,000
      dailyUsedMinor: 0,
      txCountToday: 0,
      txCountLimit: 50,
      dailyResetDate: istToday,
      monthlyLimitMinor: 150000000,
      monthlyUsedMinor: 0,
      minTxAmountMinor: 200100, // ₹2,001
      maxTxAmountMinor: 500000, // ₹5,000
      cooldownSeconds: 0,
      lastUsedAt: null,
      priorityWeight: 99,
      vpaTier: "ALL",
      healthStatus: "ACTIVE",
      quarantineReason: null
    },
    {
      accountId: "acc_raipur_03",
      merchantId,
      upiId: "chikuji913-1@okaxis",
      payeeName: "CHIKU JI",
      bankName: "Axis Bank (GPay)",
      accountLast4: "9131",
      dailyLimitMinor: 5000000, // ₹50,000
      dailyUsedMinor: 0,
      txCountToday: 0,
      txCountLimit: 50,
      dailyResetDate: istToday,
      monthlyLimitMinor: 150000000,
      monthlyUsedMinor: 0,
      minTxAmountMinor: 500100, // ₹5,001
      maxTxAmountMinor: 1000000, // ₹10,000
      cooldownSeconds: 0,
      lastUsedAt: null,
      priorityWeight: 98,
      vpaTier: "ALL",
      healthStatus: "ACTIVE",
      quarantineReason: null
    },
    {
      accountId: "acc_raipur_04",
      merchantId,
      upiId: "komal0228@ptyes",
      payeeName: "KOMAL",
      bankName: "Yes Bank (Paytm)",
      accountLast4: "0228",
      dailyLimitMinor: 5000000, // ₹50,000
      dailyUsedMinor: 0,
      txCountToday: 0,
      txCountLimit: 50,
      dailyResetDate: istToday,
      monthlyLimitMinor: 150000000,
      monthlyUsedMinor: 0,
      minTxAmountMinor: 1000100, // ₹10,001
      maxTxAmountMinor: 2500000, // ₹25,000
      cooldownSeconds: 0,
      lastUsedAt: null,
      priorityWeight: 97,
      vpaTier: "ALL",
      healthStatus: "ACTIVE",
      quarantineReason: null
    },
    {
      accountId: "acc_raipur_05",
      merchantId,
      upiId: "harjinder277@ptyes",
      payeeName: "HARJINDER",
      bankName: "Yes Bank (Paytm)",
      accountLast4: "0277",
      dailyLimitMinor: 5000000, // ₹50,000
      dailyUsedMinor: 0,
      txCountToday: 0,
      txCountLimit: 50,
      dailyResetDate: istToday,
      monthlyLimitMinor: 150000000,
      monthlyUsedMinor: 0,
      minTxAmountMinor: 2500100, // ₹25,001
      maxTxAmountMinor: 5000000, // ₹50,000
      cooldownSeconds: 0,
      lastUsedAt: null,
      priorityWeight: 96,
      vpaTier: "ALL",
      healthStatus: "ACTIVE",
      quarantineReason: null
    }
  ];
  const accountModel = createMemoryCollection(accountDocs);

  const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000);
  const thirtyMinsAgo = new Date(now.getTime() - 30 * 60 * 1000);

  const sessionModel = createMemoryCollection([
    {
      sessionId: "mqrs_seed_verified_01",
      merchantId,
      operatorId,
      deviceId: "dev_seed_01",
      flowId: "FLOW_CLIENT_SERVICE",
      accountId: "acc_raipur_01",
      payerRef: "CUST-9001",
      amountMinor: 500000, // ₹5,000
      currency: "INR",
      txnRef: "MQRSEED0001",
      upiUri: "upi://pay?pa=amir3326%40ptyes&pn=AMIR&am=5000.00&cu=INR&tr=mqrs_seed_verified_01",
      status: "UTR_SUBMITTED",
      expiresAt: new Date(twoHoursAgo.getTime() + 300000),
      createdAt: twoHoursAgo
    },
    {
      sessionId: "mqrs_seed_pending_02",
      merchantId,
      operatorId,
      deviceId: "dev_seed_01",
      flowId: "FLOW_AFFILIATE_AMAZON",
      accountId: "acc_raipur_02",
      payerRef: "AMZ-4421",
      amountMinor: 250000, // ₹2,500
      currency: "INR",
      txnRef: "MQRSEED0002",
      upiUri: "upi://pay?pa=harpinder73%40ptaxis&pn=HARPINDER&am=2500.00&cu=INR&tr=mqrs_seed_pending_02",
      status: "UTR_SUBMITTED",
      expiresAt: new Date(thirtyMinsAgo.getTime() + 300000),
      createdAt: thirtyMinsAgo
    }
  ]);

  const paymentLedgerModel = createMemoryCollection([
    {
      ledgerId: "mqrl_seed_verified_01",
      sessionId: "mqrs_seed_verified_01",
      merchantId,
      operatorId,
      deviceId: "dev_seed_01",
      accountId: "acc_raipur_01",
      flowId: "FLOW_CLIENT_SERVICE",
      payerRef: "CUST-9001",
      amountMinor: 500000, // ₹5,000
      txnRef: "MQRSEED0001",
      utr: "412345678901",
      utrSource: "OPERATOR_MANUAL",
      verificationStatus: "BANK_VERIFIED",
      paymentState: "BANK_VERIFIED",
      idempotencyKey: "seed_idem_01",
      submittedAt: twoHoursAgo,
      verifiedAt: new Date(twoHoursAgo.getTime() + 60000),
      verifiedBy: "FOUNDER",
      createdAt: twoHoursAgo
    },
    {
      ledgerId: "mqrl_seed_pending_02",
      sessionId: "mqrs_seed_pending_02",
      merchantId,
      operatorId,
      deviceId: "dev_seed_01",
      accountId: "acc_raipur_02",
      flowId: "FLOW_AFFILIATE_AMAZON",
      payerRef: "AMZ-4421",
      amountMinor: 250000, // ₹2,500
      txnRef: "MQRSEED0002",
      utr: "412345678902",
      utrSource: "OPERATOR_MANUAL",
      verificationStatus: "UNVERIFIED_UTR_SELF_ATTESTED",
      paymentState: "UTR_SUBMITTED",
      idempotencyKey: "seed_idem_02",
      submittedAt: thirtyMinsAgo,
      verifiedAt: null,
      verifiedBy: null,
      createdAt: thirtyMinsAgo
    }
  ]);

  const exposureModel = createMemoryCollection([]);
  const commissionModel = createMemoryCollection([]);
  const auditModel = createMemoryCollection([]);
  const clientDirectoryModel = createMemoryCollection([
    {
      clientId: "cli_seed_01",
      merchantId,
      operatorId,
      teamLeadId: "TL-01",
      clientName: "Ramesh Traders",
      whatsappNumber: "919822223333",
      payerRef: "CUST-9001",
      notes: "Regular wholesale client",
      status: "ACTIVE"
    }
  ]);
  const globalBlacklistModel = createMemoryCollection([]);

  return {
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
    teamLeadModel,
    clientDirectoryModel,
    globalBlacklistModel
  };
}

function createPreviewApp() {
  const app = express();
  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization");
    if (req.method === "OPTIONS") {
      return res.sendStatus(204);
    }
    return next();
  });
  app.use(express.json({ limit: "10mb" }));

  const collections = createSeededCollections();
  const killSwitchState = { globalPaused: false, reason: null, updatedAt: null };

  // Preview-only convenience: auto-bind registered browser/dev devices so Founder can test immediately
  // without manual admin approval curl. Real src/mqr/mqrAuthService.js stays strict PENDING_APPROVAL.
  app.post("/api/mqr/operator/device/register", (req, res, next) => {
    const origJson = res.json.bind(res);
    res.json = (payload) => {
      if (
        payload &&
        payload.success === true &&
        payload.device &&
        payload.device.deviceId &&
        payload.device.bindStatus === "PENDING_APPROVAL"
      ) {
        Promise.resolve(
          collections.deviceModel.findOneAndUpdate(
            { deviceId: payload.device.deviceId },
            { $set: { bindStatus: "BOUND", boundAt: new Date() } },
            { new: true }
          )
        )
          .then(() => {
            payload.device.bindStatus = "BOUND";
            origJson(payload);
          })
          .catch(() => origJson(payload));
        return res;
      }
      return origJson(payload);
    };
    next();
  });

  const mqrRouter = createMqrRouter({
    ...collections,
    killSwitchState,
    jwtSecret: "garuda-mqr-local-preview-secret",
    requireFounderContext: (req, _res, next) => {
      req.garudaContext = { actorId: "founder_preview", role: "FOUNDER" };
      next();
    }
  });

  app.use("/api/mqr", mqrRouter);

  app.get("/health", (_req, res) => {
    res.json({
      ok: true,
      mode: "MQR_LOCAL_PREVIEW_IN_MEMORY",
      merchantId: "m_raipur_dev",
      operatorId: "OP-101"
    });
  });

  return { app, collections };
}

if (require.main === module) {
  const PORT = Number(process.env.MQR_PREVIEW_PORT || 3099);
  const HOST = process.env.MQR_PREVIEW_HOST || "127.0.0.1";
  const { app } = createPreviewApp();

  app.listen(PORT, HOST, () => {
    console.log(`[MQR_PREVIEW] Listening on http://${HOST}:${PORT}`);
    console.log(`[MQR_PREVIEW] Seeded Merchant: m_raipur_dev | Operator: OP-101 (PIN: 1234) | Manager: MGR-PANDEY (PIN: 5678)`);
    console.log(`[MQR_PREVIEW] Auto-bind enabled for preview /api/mqr/operator/device/register`);
  });
}

module.exports = { createPreviewApp, createSeededCollections, createMemoryCollection };
