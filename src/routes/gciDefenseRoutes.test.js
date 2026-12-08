"use strict";
const test = require("node:test"); const assert = require("node:assert/strict");
const express = require("express");
const { createMemoryStore } = require("../services/gciDefenseCommon");
const { createGciDefenseRouter } = require("./gciDefenseRoutes");

const FUTURE = "2099-01-01T00:00:00.000Z";
const USERS = {
  op: { userId: "op1", tenantId: "tA", role: "defense_operator" },
  cmd1: { userId: "c1", tenantId: "tA", role: "defense_commander" },
  cmd2: { userId: "c2", tenantId: "tA", role: "defense_commander" },
  other: { userId: "c9", tenantId: "tB", role: "defense_commander" },
  plain: { userId: "u1", tenantId: "tA", role: "tenant_admin" },
  guest: { userId: null, tenantId: "tenant_public_guest", role: "anonymous_guest" }
};
async function boot() {
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { req.garudaContext = USERS[req.get("x-test-user")] || USERS.guest; next(); }); // test-only stand-in for authContextMiddleware
  app.use("/api/gci/defense", createGciDefenseRouter({ store: createMemoryStore() }));
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/gci/defense`;
  const call = async (user, method, path, body, headers = {}) => { const r = await fetch(base + path, { method, headers: { "content-type": "application/json", "x-test-user": user, ...headers }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, body: await r.json() }; };
  return { call, close: () => server.close() };
}

test("RBAC + tenant isolation over HTTP", async (t) => {
  const { call, close } = await boot(); t.after(close);
  assert.equal((await call("guest", "GET", "/assets")).status, 403);
  assert.equal((await call("plain", "GET", "/assets")).status, 403);           // tenant_admin alone gets no Shield access
  assert.equal((await call("op", "POST", "/assets/enroll", { assetId: "a1" })).status, 403);
  const en = await call("cmd1", "POST", "/assets/enroll", { assetId: "a1", assetType: "SERVER", sector: "POWER", signedAgreementHash: "sig", expiresAt: FUTURE });
  assert.equal(en.status, 201);
  const ord = await call("op", "POST", "/orders", { scope: { tier: "NATIONAL" }, reason: "national alert" }, { "x-tenant-id": "tB" }); // header must be ignored
  assert.equal(ord.status, 201); assert.equal(ord.body.data.approval.status, "PENDING_SECOND_APPROVAL");
  const id = ord.body.data.orderId;
  assert.equal((await call("op", "POST", `/orders/${id}/approve`)).status, 403);
  assert.equal((await call("other", "POST", `/orders/${id}/approve`)).status, 404);
  assert.equal((await call("other", "GET", "/orders")).body.data.length, 0);
  const ok = await call("cmd2", "POST", `/orders/${id}/approve`);
  assert.equal(ok.status, 200); assert.equal(ok.body.data.approval.status, "ACTIVE_DEFENSE");
  assert.equal(ok.body.data.executionSummary.dispatcherMode, "HYBRID_LOCAL_AND_SIMULATED");
  assert.equal((await call("op", "GET", `/orders/${id}/audit`)).body.data.valid, true);
});

test("public tripwire never reveals whether a token is valid", async (t) => {
  const { call, close } = await boot(); t.after(close);
  const c = (await call("op", "POST", "/deception/canaries", { kind: "API_KEY" })).body.data;
  const good = await call("guest", "POST", "/deception/tripwire", { token: c.token });
  const bad = await call("guest", "POST", "/deception/tripwire", { token: "gcn_nope" });
  assert.equal(good.status, 202); assert.equal(bad.status, 202); assert.deepEqual(good.body, bad.body);
  assert.equal((await call("op", "GET", "/incidents")).body.data.length, 1);
});
