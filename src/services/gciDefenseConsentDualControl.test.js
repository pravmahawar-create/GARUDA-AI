"use strict";
const test = require("node:test"); const assert = require("node:assert/strict");
const { createMemoryStore, verifyChain } = require("./gciDefenseCommon");
const { createDefenseModeService } = require("./defenseModeService");

const T = "tenant_a";
const op = { userId: "op1", tenantId: T, role: "OPERATOR" };
const cmd1 = { userId: "cmd1", tenantId: T, role: "COMMANDER" };
const cmd2 = { userId: "cmd2", tenantId: T, role: "COMMANDER" };
const NOW = "2026-12-08T10:00:00.000Z";
const FUTURE = "2027-12-08T10:00:00.000Z";

function setup() {
  const store = createMemoryStore(); const sent = [];
  const dispatcher = { mode: "TEST", async send(x) { sent.push(`${x.asset.assetId}:${x.action}`); return { assetId: x.asset.assetId, action: x.action, status: "OK", sha256: "h" + x.asset.assetId }; } };
  const svc = createDefenseModeService({ store, dispatcher, now: () => NOW });
  return { store, svc, sent };
}
const enroll = (svc, id, sector = "POWER", exp = FUTURE) => svc.enrollAsset(cmd1, { assetId: id, assetType: "SERVER", sector, signedAgreementHash: "sig_" + id, expiresAt: exp });

test("unconsented, revoked and expired assets are never targeted", async () => {
  const { svc, sent, store } = setup();
  await enroll(svc, "ok1"); await enroll(svc, "rev1"); await svc.revokeAsset(cmd1, "rev1");
  await enroll(svc, "exp1"); const e = await store.findOne("assets", { assetId: "exp1" }); e.consent.expiresAt = "2020-01-01T00:00:00.000Z"; await store.upsert("assets", e);
  const o = await svc.initiateOrder(op, { scope: { tier: "SANDBOX", targetAssetIds: ["ok1", "rev1", "exp1", "ghost"] }, reason: "drill one" });
  assert.equal(o.approval.status, "ACTIVE_DEFENSE");
  assert.ok(sent.every((s) => s.startsWith("ok1:")), sent.join());
  assert.equal(o.executionSummary.skippedUnconsentedCount, 2);
  assert.deepEqual(o.executionSummary.assetIds, ["ok1"]);
});

test("enrollment requires signed consent and a future expiry", async () => {
  const { svc } = setup();
  await assert.rejects(svc.enrollAsset(cmd1, { assetId: "x", assetType: "SERVER", sector: "POWER", expiresAt: FUTURE }), { code: "CONSENT_REQUIRED" });
  await assert.rejects(enroll(svc, "x", "POWER", "2020-01-01T00:00:00Z"), { code: "BAD_EXPIRY" });
});

test("NATIONAL order waits for a DIFFERENT commander; self-approval and operators rejected", async () => {
  const { svc, sent } = setup(); await enroll(svc, "a1");
  const o = await svc.initiateOrder(cmd1, { scope: { tier: "NATIONAL" }, reason: "national alert" });
  assert.equal(o.approval.status, "PENDING_SECOND_APPROVAL"); assert.equal(sent.length, 0);
  await assert.rejects(svc.approveOrder(cmd1, o.orderId), { code: "SELF_APPROVAL_FORBIDDEN" });
  await assert.rejects(svc.approveOrder(op, o.orderId), { code: "INSUFFICIENT_ROLE" });
  assert.equal(sent.length, 0);
  const done = await svc.approveOrder(cmd2, o.orderId);
  assert.equal(done.approval.status, "ACTIVE_DEFENSE"); assert.ok(sent.length >= 4);
  assert.equal(done.executionSummary.incidentIds.length, 1);
});

test("audit chain detects tampering", async () => {
  const { svc, store } = setup(); await enroll(svc, "a1");
  const o = await svc.initiateOrder(cmd1, { scope: { tier: "SECTOR", sectors: ["POWER"] }, reason: "sector alert" });
  await svc.approveOrder(cmd2, o.orderId);
  const v = await svc.verifyAudit(op, o.orderId); assert.equal(v.valid, true);
  const raw = await store.findOne("orders", { orderId: o.orderId });
  raw.auditChain[0].payload.reason = "edited later"; await store.upsert("orders", raw);
  const bad = await svc.verifyAudit(op, o.orderId); assert.equal(bad.valid, false); assert.equal(bad.brokenAt, 0);
  assert.equal(verifyChain([]).valid, true);
});

test("stand-down is dual-approved and restores posture", async () => {
  const { svc, store } = setup(); await enroll(svc, "a1");
  const o = await svc.initiateOrder(cmd1, { scope: { tier: "SECTOR", sectors: ["POWER"] }, reason: "sector alert" });
  await svc.approveOrder(cmd2, o.orderId);
  assert.equal((await store.findOne("assets", { assetId: "a1" })).posture.isolationState, "ISOLATED");
  const first = await svc.standDown(cmd1, o.orderId); assert.equal(first.pendingSecondApproval, true);
  await assert.rejects(svc.standDown(cmd1, o.orderId), { code: "SELF_APPROVAL_FORBIDDEN" });
  const second = await svc.standDown(cmd2, o.orderId); assert.equal(second.order.approval.status, "STOOD_DOWN");
  assert.equal((await store.findOne("assets", { assetId: "a1" })).posture.isolationState, "NORMAL");
});

test("tenant isolation: other tenant cannot see or approve orders", async () => {
  const { svc } = setup(); await enroll(svc, "a1");
  const o = await svc.initiateOrder(cmd1, { scope: { tier: "NATIONAL" }, reason: "national alert" });
  const other = { userId: "x", tenantId: "tenant_b", role: "COMMANDER" };
  await assert.rejects(svc.approveOrder(other, o.orderId), { code: "ORDER_NOT_FOUND" });
  assert.equal((await svc.listOrders(other)).length, 0);
});
