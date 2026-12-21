const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const mongoose = require("mongoose");

const billingRoutes = require("./billingRoutes");
const saasBillingService = require("../services/saasBillingService");
const connectDB = require("../database/db");
const authContextService = require("../services/authContextService");
const BillingCompany = require("../models/BillingCompany");
const BillingCustomer = require("../models/BillingCustomer");
const BillingInvoice = require("../models/BillingInvoice");
const BillingPayment = require("../models/BillingPayment");
const BillingQuota = require("../models/BillingQuota");
const BillingAuditLog = require("../models/BillingAuditLog");
const { Subscription } = require("../models/Subscription");

process.env.GARUDA_REGISTER_IP_LIMIT_PER_MIN = "200";

function buildTestApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/billing", billingRoutes);
  return app;
}

async function withServer(app, fn) {
  const srv = app.listen(0);
  await new Promise((resolve) => srv.once("listening", resolve));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
}

test("1. /register-device rejects invalid deviceId (400)", async () => {
  await withServer(buildTestApp(), async (base) => {
    const r = await fetch(`${base}/api/billing/register-device`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "ab" })
    });
    assert.equal(r.status, 400);
  });
});

test("2. /register-device mints token + stable merchantCode + recoveryCode", async () => {
  await withServer(buildTestApp(), async (base) => {
    const r = await fetch(`${base}/api/billing/register-device`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "dev_alpha_101" })
    });
    assert.equal(r.status, 200);
    const data = await r.json();
    assert.equal(data.success, true);
    assert.ok(String(data.token).startsWith("gbd_"));
    assert.ok(String(data.merchantCode).startsWith("mrc_"));
    assert.ok(String(data.recoveryCode).startsWith("rec_"));
    assert.ok(data.expiresAt > Date.now());
  });
});

test("3. /register-device restores same merchantCode on new phone with recoveryCode, rejects wrong code (403)", async () => {
  await withServer(buildTestApp(), async (base) => {
    const reg1 = await fetch(`${base}/api/billing/register-device`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "dev_phone_old" })
    }).then((r) => r.json());

    const bad = await fetch(`${base}/api/billing/register-device`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "dev_phone_new", merchantCode: reg1.merchantCode, recoveryCode: "rec_wrong" })
    });
    assert.equal(bad.status, 403);

    const ok = await fetch(`${base}/api/billing/register-device`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "dev_phone_new", merchantCode: reg1.merchantCode, recoveryCode: reg1.recoveryCode })
    });
    assert.equal(ok.status, 200);
    const reg2 = await ok.json();
    assert.equal(reg2.merchantCode, reg1.merchantCode);
    assert.notEqual(reg2.token, reg1.token);
  });
});

test("4. Unauthenticated /tts, /voice, and /sync return 401", async () => {
  await withServer(buildTestApp(), async (base) => {
    for (const [p, body] of [["/tts", { text: "hi" }], ["/voice", { text: "hi" }], ["/sync", {}]]) {
      const r = await fetch(`${base}/api/billing${p}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      assert.equal(r.status, 401);
    }
  });
});

test("5. Tampered gbd_ device token is rejected with 401", async () => {
  await withServer(buildTestApp(), async (base) => {
    const reg = await fetch(`${base}/api/billing/register-device`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "dev_tamper_1" })
    }).then((r) => r.json());
    const tampered = reg.token.slice(0, -4) + "0000";
    const r = await fetch(`${base}/api/billing/voice`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${tampered}` },
      body: JSON.stringify({ text: "test" })
    });
    assert.equal(r.status, 401);
  });
});

test("6. Expired gbd_ device token is rejected with 401", async () => {
  await withServer(buildTestApp(), async (base) => {
    const expiredToken = "gbd_mrc_fake.dev_exp." + (Date.now() - 10000) + ".deadbeef";
    const r = await fetch(`${base}/api/billing/tts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${expiredToken}` },
      body: JSON.stringify({ text: "test" })
    });
    assert.equal(r.status, 401);
  });
});

test("7. Valid device token passes auth on /tts and /voice (non-401)", async () => {
  await withServer(buildTestApp(), async (base) => {
    const reg = await fetch(`${base}/api/billing/register-device`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "dev_valid_tts" })
    }).then((r) => r.json());
    const auth = { "Content-Type": "application/json", Authorization: `Bearer ${reg.token}` };
    const r1 = await fetch(`${base}/api/billing/tts`, { method: "POST", headers: auth, body: JSON.stringify({ text: "" }) });
    const r2 = await fetch(`${base}/api/billing/voice`, { method: "POST", headers: auth, body: JSON.stringify({ text: "" }) });
    assert.equal(r1.status, 400);
    assert.equal(r2.status, 400);
  });
});

test("8. Per-tenant daily voice quota blocks abusive Tenant A (429) without blocking Tenant B", async () => {
  const prevCap = process.env.GARUDA_VOICE_TENANT_DAILY_CAP;
  process.env.GARUDA_VOICE_TENANT_DAILY_CAP = "2";
  try {
    await withServer(buildTestApp(), async (base) => {
      const regA = await fetch(`${base}/api/billing/register-device`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deviceId: "dev_cap_A" })
      }).then((r) => r.json());
      const regB = await fetch(`${base}/api/billing/register-device`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deviceId: "dev_cap_B" })
      }).then((r) => r.json());

      const hA = { "Content-Type": "application/json", Authorization: `Bearer ${regA.token}` };
      const hB = { "Content-Type": "application/json", Authorization: `Bearer ${regB.token}` };

      await fetch(`${base}/api/billing/tts`, { method: "POST", headers: hA, body: JSON.stringify({ text: "" }) });
      await fetch(`${base}/api/billing/tts`, { method: "POST", headers: hA, body: JSON.stringify({ text: "" }) });
      const blockedA = await fetch(`${base}/api/billing/tts`, { method: "POST", headers: hA, body: JSON.stringify({ text: "" }) });
      assert.equal(blockedA.status, 429);

      const okB = await fetch(`${base}/api/billing/tts`, { method: "POST", headers: hB, body: JSON.stringify({ text: "" }) });
      assert.equal(okB.status, 400); // Not 429!
    });
  } finally {
    if (prevCap === undefined) delete process.env.GARUDA_VOICE_TENANT_DAILY_CAP;
    else process.env.GARUDA_VOICE_TENANT_DAILY_CAP = prevCap;
  }
});

test("9. /register-device enforces per-IP rate limit (429)", async () => {
  const prevLimit = process.env.GARUDA_REGISTER_IP_LIMIT_PER_MIN;
  process.env.GARUDA_REGISTER_IP_LIMIT_PER_MIN = "2";
  try {
    await withServer(buildTestApp(), async (base) => {
      const hit = () => fetch(`${base}/api/billing/register-device`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": "10.99.99.99" }, body: JSON.stringify({ deviceId: "dev_ip_limit" })
      });
      await hit();
      await hit();
      const third = await hit();
      assert.equal(third.status, 429);
    });
  } finally {
    if (prevLimit === undefined) process.env.GARUDA_REGISTER_IP_LIMIT_PER_MIN = "200";
    else process.env.GARUDA_REGISTER_IP_LIMIT_PER_MIN = prevLimit;
  }
});

function withMockedMongo(fn) {
  const store = new Map();
  const auditLogs = [];
  const origIsConnected = connectDB.isMongoConnected;
  const origAuditCreate = BillingAuditLog.create;
  const origQFindOne = BillingQuota.findOne;
  const origQFindUpd = BillingQuota.findOneAndUpdate;
  const quotaStore = new Map();
  const stubs = [
    () => { connectDB.isMongoConnected = origIsConnected; },
    () => { BillingAuditLog.create = origAuditCreate; },
    () => { BillingQuota.findOne = origQFindOne; },
    () => { BillingQuota.findOneAndUpdate = origQFindUpd; }
  ];
  connectDB.isMongoConnected = () => true;
  BillingAuditLog.create = async (doc) => { auditLogs.push(doc); return doc; };
  BillingQuota.findOne = (q) => ({ lean: async () => quotaStore.get(`${q.key}|${q.day}`) || null });
  BillingQuota.findOneAndUpdate = (q, upd) => {
    const k = `${q.key}|${q.day}`;
    const cur = quotaStore.get(k) || { key: q.key, day: q.day, count: 0 };
    const next = { ...cur, ...(upd.$set || {}), count: (cur.count || 0) + ((upd.$inc && upd.$inc.count) || 0) };
    quotaStore.set(k, next);
    return { lean: async () => next };
  };

  function matchExtra(doc, query) {
    if (query.$and) return query.$and.every((sub) => matchExtra(doc, sub));
    if (query.$or) return query.$or.some((sub) => matchExtra(doc, sub));
    for (const [k, v] of Object.entries(query)) {
      if (v && typeof v === "object" && "$exists" in v) {
        const exists = doc[k] !== undefined;
        if (v.$exists !== exists) return false;
      } else if (v === null) {
        if (doc[k] !== null && doc[k] !== undefined) return false;
      } else if (doc[k] !== v) return false;
    }
    return true;
  }

  for (const [model, prefix] of [[BillingCompany, "company"], [BillingCustomer, "customer"], [BillingInvoice, "invoice"], [BillingPayment, "payment"]]) {
    const oFind = model.find, oBulk = model.bulkWrite, oDel = model.deleteOne, oCount = model.countDocuments, oUpdMany = model.updateMany;
    stubs.push(() => { model.find = oFind; model.bulkWrite = oBulk; model.deleteOne = oDel; model.countDocuments = oCount; model.updateMany = oUpdMany; });

    model.find = (query) => {
      let docs = [];
      if (query && query.id && query.id.$in) {
        docs = query.id.$in.map((id) => store.get(`${prefix}:${id}`)).filter(Boolean);
      } else if (query && query.tenantId) {
        docs = [...store.entries()].filter(([k, d]) => k.startsWith(`${prefix}:`) && d.tenantId === query.tenantId).map(([, d]) => d);
      }
      return { lean: async () => docs };
    };
    model.bulkWrite = async (ops) => {
      let upsertedCount = 0, modifiedCount = 0;
      for (const op of ops) {
        const { filter, update } = op.updateOne;
        const key = `${prefix}:${filter.id}`;
        const existing = store.get(key);
        if (existing && existing.tenantId !== filter.tenantId) continue;
        store.set(key, { ...(existing || {}), ...(update.$set || {}) });
        if (existing) modifiedCount += 1; else upsertedCount += 1;
      }
      return { upsertedCount, modifiedCount };
    };
    model.deleteOne = async (filter) => {
      const key = `${prefix}:${filter.id}`;
      const existing = store.get(key);
      if (existing && existing.tenantId === filter.tenantId) { store.delete(key); return { deletedCount: 1 }; }
      return { deletedCount: 0 };
    };
    model.countDocuments = async (q) => [...store.entries()].filter(([k, d]) => k.startsWith(`${prefix}:`) && matchExtra(d, q)).length;
    model.updateMany = async (q, upd) => {
      let modifiedCount = 0;
      for (const [k, d] of store.entries()) {
        if (k.startsWith(`${prefix}:`) && matchExtra(d, q)) {
          store.set(k, { ...d, ...(upd.$set || {}) });
          modifiedCount += 1;
        }
      }
      return { modifiedCount };
    };
  }
  return fn({ store, auditLogs }).finally(() => { for (const s of stubs) s(); });
}

test("10. /sync enforces server-derived tenantId and strips extra fields via allowlist", async () => {
  await withMockedMongo(async ({ store }) => {
    await withServer(buildTestApp(), async (base) => {
      const regA = await fetch(`${base}/api/billing/register-device`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deviceId: "dev_iso_A1" }) }).then((r) => r.json());
      const regB = await fetch(`${base}/api/billing/register-device`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deviceId: "dev_iso_B1" }) }).then((r) => r.json());

      const r = await fetch(`${base}/api/billing/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${regA.token}` },
        body: JSON.stringify({ customers: [{ id: "c_1", name: "Alpha", tenantId: regB.merchantCode, evil: "x", $where: "1" }] })
      });
      assert.equal(r.status, 200);
      const saved = store.get("customer:c_1");
      assert.equal(saved.tenantId, regA.merchantCode);
      assert.equal(saved.evil, undefined);
      assert.equal(saved.$where, undefined);
    });
  });
});

test("11. GET /sync isolates tenant data (Device B cannot read Device A)", async () => {
  await withMockedMongo(async () => {
    await withServer(buildTestApp(), async (base) => {
      const regA = await fetch(`${base}/api/billing/register-device`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deviceId: "dev_iso_A2" }) }).then((r) => r.json());
      const regB = await fetch(`${base}/api/billing/register-device`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deviceId: "dev_iso_B2" }) }).then((r) => r.json());

      await fetch(`${base}/api/billing/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${regA.token}` },
        body: JSON.stringify({ customers: [{ id: "c_get_1", name: "Alpha" }] })
      });

      const getB = await fetch(`${base}/api/billing/sync`, { headers: { Authorization: `Bearer ${regB.token}` } }).then((x) => x.json());
      assert.equal(getB.customers.length, 0);

      const getA = await fetch(`${base}/api/billing/sync`, { headers: { Authorization: `Bearer ${regA.token}` } }).then((x) => x.json());
      assert.equal(getA.customers.length, 1);
    });
  });
});

test("12. /sync blocks Device B from overwriting or deleting Device A's records", async () => {
  await withMockedMongo(async ({ store }) => {
    await withServer(buildTestApp(), async (base) => {
      const regA = await fetch(`${base}/api/billing/register-device`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deviceId: "dev_blk_A" }) }).then((r) => r.json());
      const regB = await fetch(`${base}/api/billing/register-device`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deviceId: "dev_blk_B" }) }).then((r) => r.json());

      await fetch(`${base}/api/billing/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${regA.token}` },
        body: JSON.stringify({ customers: [{ id: "c_priv", name: "Secret Party" }] })
      });

      const atk = await fetch(`${base}/api/billing/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${regB.token}` },
        body: JSON.stringify({ customers: [{ id: "c_priv", name: "Pwned" }], deletes: [{ entity: "customer", id: "c_priv" }] })
      }).then((x) => x.json());

      assert.equal(atk.counts.customers, 0);
      assert.ok(atk.counts.rejected >= 2);
      assert.equal(store.get("customer:c_priv").name, "Secret Party");
    });
  });
});

test("13. /admin/claim-legacy-tenant blocks device & normal tenant (403)", async () => {
  await withMockedMongo(async ({ store }) => {
    store.set("customer:legacy_1", { id: "legacy_1", name: "Old Customer" });
    const origResolve = authContextService.resolveRequestContext;
    try {
      await withServer(buildTestApp(), async (base) => {
        const reg = await fetch(`${base}/api/billing/register-device`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ deviceId: "dev_claim_deny" }) }).then((r) => r.json());
        const rDev = await fetch(`${base}/api/billing/admin/claim-legacy-tenant`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${reg.token}` },
          body: JSON.stringify({ sourceFilter: { unclaimedOnly: true }, targetTenantId: "mrc_target" })
        });
        assert.equal(rDev.status, 403);

        authContextService.resolveRequestContext = async () => ({ actorType: "tenant", tenantId: "t_norm", role: "member", isFounderApproved: false });
        const rNorm = await fetch(`${base}/api/billing/admin/claim-legacy-tenant`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer dummy" },
          body: JSON.stringify({ sourceFilter: { unclaimedOnly: true }, targetTenantId: "mrc_target" })
        });
        assert.equal(rNorm.status, 403);
      });
    } finally {
      authContextService.resolveRequestContext = origResolve;
    }
  });
});

test("14. /admin/claim-legacy-tenant allows Founder dry-run + confirm + audit log", async () => {
  await withMockedMongo(async ({ store, auditLogs }) => {
    store.set("customer:legacy_1", { id: "legacy_1", name: "Old Customer" });
    const origResolve = authContextService.resolveRequestContext;
    try {
      await withServer(buildTestApp(), async (base) => {
        authContextService.resolveRequestContext = async () => ({ actorType: "founder", userId: "founder_praveen", role: "platform_founder", isFounderApproved: true });
        const rDry = await fetch(`${base}/api/billing/admin/claim-legacy-tenant`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer founder" },
          body: JSON.stringify({ sourceFilter: { unclaimedOnly: true }, targetTenantId: "mrc_target", dryRun: true })
        });
        assert.equal(rDry.status, 200);
        const dryData = await rDry.json();
        assert.equal(dryData.dryRun, true);
        assert.equal(dryData.wouldUpdate.customers, 1);
        assert.equal(store.get("customer:legacy_1").tenantId, undefined);

        const rApply = await fetch(`${base}/api/billing/admin/claim-legacy-tenant`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer founder" },
          body: JSON.stringify({ sourceFilter: { unclaimedOnly: true }, targetTenantId: "mrc_target", dryRun: false, confirm: true })
        });
        assert.equal(rApply.status, 200);
        const applyData = await rApply.json();
        assert.equal(applyData.dryRun, false);
        assert.equal(applyData.claimed.customers, 1);
        assert.equal(store.get("customer:legacy_1").tenantId, "mrc_target");
        assert.equal(auditLogs.length, 2);
      });
    } finally {
      authContextService.resolveRequestContext = origResolve;
    }
  });
});

test("15. F-05: saasBillingService.activateSubscription throws loudly when connected MongoDB write fails (no silent in-memory active)", async () => {
  const origReadyState = Object.getOwnPropertyDescriptor(mongoose.connection, "readyState");
  const origUpdMany = Subscription.updateMany;
  Object.defineProperty(mongoose.connection, "readyState", { configurable: true, get: () => 1 });
  Subscription.updateMany = async () => { throw new Error("MONGO_WRITE_FAILED"); };
  const paidPlan = Object.keys(saasBillingService.PLAN_CATALOG).find((k) => saasBillingService.PLAN_CATALOG[k].priceInr > 0) || Object.keys(saasBillingService.PLAN_CATALOG)[1];
  try {
    await assert.rejects(
      () => saasBillingService.activateSubscription({
        tenantId: "t_fail_test",
        plan: paidPlan,
        interval: "monthly",
        provider: "razorpay",
        paymentId: "pay_123"
      }),
      /Subscription activation could not be persisted to database: MONGO_WRITE_FAILED/
    );
  } finally {
    if (origReadyState) {
      Object.defineProperty(mongoose.connection, "readyState", origReadyState);
    } else {
      delete mongoose.connection.readyState;
    }
    Subscription.updateMany = origUpdMany;
  }
  const sub = await saasBillingService.getSubscription("t_fail_test");
  assert.notEqual(sub.plan, paidPlan);
});

test("16. A2-v3: Per-merchantCode 5 wrong recoveryCode attempts trigger 30-min lockout (423) even across IPs", async () => {
  await withServer(buildTestApp(), async (base) => {
    const reg = await fetch(`${base}/api/billing/register-device`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: "dev_lock_orig" })
    }).then((r) => r.json());

    for (let i = 1; i <= 4; i++) {
      const r = await fetch(`${base}/api/billing/register-device`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": `10.1.1.${i}` },
        body: JSON.stringify({ deviceId: `dev_atk_${i}`, merchantCode: reg.merchantCode, recoveryCode: "rec_wrong_code" })
      });
      assert.equal(r.status, 403);
      const d = await r.json();
      assert.equal(d.attemptsLeft, 5 - i);
    }

    // 5th wrong attempt -> 423 Locked
    const lockRes = await fetch(`${base}/api/billing/register-device`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "10.1.1.5" },
      body: JSON.stringify({ deviceId: "dev_atk_5", merchantCode: reg.merchantCode, recoveryCode: "rec_wrong_code" })
    });
    assert.equal(lockRes.status, 423);

    // Even valid code is blocked while locked
    const blockedValid = await fetch(`${base}/api/billing/register-device`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": "10.1.1.6" },
      body: JSON.stringify({ deviceId: "dev_legit_2", merchantCode: reg.merchantCode, recoveryCode: reg.recoveryCode })
    });
    assert.equal(blockedValid.status, 423);
  });
});

test("17. A2-v3 E2E: register -> bill sync -> device B restore -> data pull -> wrong code lockout -> claim dry-run", async () => {
  await withMockedMongo(async ({ store }) => {
    store.set("invoice:legacy_inv_1", { id: "legacy_inv_1", invoiceNo: 1, customerName: "Legacy Party" });
    const origResolve = authContextService.resolveRequestContext;
    try {
      await withServer(buildTestApp(), async (base) => {
        // 1. Register Device A
        const regA = await fetch(`${base}/api/billing/register-device`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceId: "dev_e2e_A" })
        }).then((r) => r.json());
        assert.ok(regA.merchantCode && regA.recoveryCode);

        // 2. Device A syncs a bill
        const syncRes = await fetch(`${base}/api/billing/sync`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${regA.token}` },
          body: JSON.stringify({
            invoices: [{ id: "inv_e2e_1", invoiceNo: 101, customerName: "Ramesh", billType: "kaccha", totals: { grandTotal: 19500 } }]
          })
        }).then((r) => r.json());
        assert.equal(syncRes.counts.invoices, 1);

        // 3. Device B restores with merchantCode + recoveryCode
        const regB = await fetch(`${base}/api/billing/register-device`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceId: "dev_e2e_B", merchantCode: regA.merchantCode, recoveryCode: regA.recoveryCode })
        }).then((r) => r.json());
        assert.equal(regB.merchantCode, regA.merchantCode);

        // 4. Device B pulls data via GET /sync
        const pullB = await fetch(`${base}/api/billing/sync`, {
          headers: { Authorization: `Bearer ${regB.token}` }
        }).then((r) => r.json());
        assert.equal(pullB.invoices.length, 1);
        assert.equal(pullB.invoices[0].customerName, "Ramesh");

        // 5. Wrong code 5x -> 423 lockout
        for (let i = 1; i <= 4; i++) {
          const r = await fetch(`${base}/api/billing/register-device`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ deviceId: "dev_e2e_bad", merchantCode: regA.merchantCode, recoveryCode: "rec_bad" })
          });
          assert.equal(r.status, 403);
        }
        const r5 = await fetch(`${base}/api/billing/register-device`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceId: "dev_e2e_bad", merchantCode: regA.merchantCode, recoveryCode: "rec_bad" })
        });
        assert.equal(r5.status, 423);

        // 6. Founder claim dry-run
        authContextService.resolveRequestContext = async () => ({ actorType: "founder", userId: "founder_praveen", role: "platform_founder", isFounderApproved: true });
        const dry = await fetch(`${base}/api/billing/admin/claim-legacy-tenant`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer founder" },
          body: JSON.stringify({ sourceFilter: { unclaimedOnly: true }, targetTenantId: regA.merchantCode, dryRun: true })
        }).then((r) => r.json());
        assert.equal(dry.dryRun, true);
        assert.equal(dry.wouldUpdate.invoices, 1);
      });
    } finally {
      authContextService.resolveRequestContext = origResolve;
    }
  });
});
