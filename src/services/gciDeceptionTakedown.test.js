"use strict";
const test = require("node:test"); const assert = require("node:assert/strict");
const { createMemoryStore } = require("./gciDefenseCommon");
const { createDeceptionGridService } = require("./deceptionGridService");
const { createTakedownAutomationService, buildEvidencePack } = require("./takedownAutomationService");

const op = { userId: "op1", tenantId: "t1", role: "OPERATOR" };
const cmdA = { userId: "c1", tenantId: "t1", role: "COMMANDER" };
const cmdB = { userId: "c2", tenantId: "t1", role: "COMMANDER" };

test("canary tripwire creates an incident for the owning tenant; unknown tokens are ignored", async () => {
  const store = createMemoryStore(); const dg = createDeceptionGridService({ store });
  const c = await dg.createCanary(op, { kind: "CREDENTIAL", label: "fake admin" });
  assert.equal((await dg.recordTripwire({ token: "gcn_unknown" })).recorded, false);
  const r = await dg.recordTripwire({ token: c.token, sourceIp: "203.0.113.7", userAgent: "curl" });
  assert.equal(r.recorded, true);
  const incs = await store.find("incidents", { tenantId: "t1" });
  assert.equal(incs.length, 1); assert.equal(incs[0].severity, "HIGH"); assert.match(incs[0].evidenceSha256, /^[0-9a-f]{64}$/);
});

test("evidence pack hash is deterministic and order-independent", () => {
  const a = buildEvidencePack([{ name: "b.txt", content: "2" }, { name: "a.txt", content: "1" }], "t");
  const b = buildEvidencePack([{ name: "a.txt", content: "1" }, { name: "b.txt", content: "2" }], "t");
  assert.equal(a.packSha256, b.packSha256); assert.notEqual(a.packSha256, buildEvidencePack([{ name: "a.txt", content: "X" }], "t").packSha256);
});

test("takedown cannot dispatch before a different commander approves", async () => {
  const store = createMemoryStore(); const dg = createDeceptionGridService({ store }); const sent = [];
  const td = createTakedownAutomationService({ store, sender: { mode: "TEST", async send(r) { sent.push(r.channel); return { status: "SENT" }; } } });
  const c = await dg.createCanary(op, { kind: "DNS_BEACON" }); const hit = await dg.recordTripwire({ token: c.token });
  const kase = await td.createCase(op, { incidentId: hit.incidentId, targetType: "PHISHING_DOMAIN", value: "evil.example", artifacts: [{ name: "whois.txt", content: "data" }], recipients: [{ channel: "REGISTRAR", contact: "abuse@reg.example" }, { channel: "CERT_IN", contact: "incident@cert-in.org.in" }] });
  assert.equal(kase.status, "READY_FOR_APPROVAL"); assert.match(kase.evidencePack.packSha256, /^[0-9a-f]{64}$/); assert.ok(kase.certInDraft.reportDeadlineUtc);
  await assert.rejects(td.dispatchCase(cmdA, kase.caseId), { code: "APPROVAL_REQUIRED" });
  await assert.rejects(td.approveCase(op, kase.caseId), { code: "INSUFFICIENT_ROLE" });
  assert.equal(sent.length, 0);
  const own = await td.createCase(cmdA, { targetType: "C2_IP", value: "203.0.113.1", artifacts: [{ name: "n", content: "x" }], recipients: [{ channel: "HOST", contact: "abuse@host.example" }] });
  await assert.rejects(td.approveCase(cmdA, own.caseId), { code: "SELF_APPROVAL_FORBIDDEN" });
  await td.approveCase(cmdB, kase.caseId); const done = await td.dispatchCase(cmdB, kase.caseId);
  assert.equal(done.status, "DISPATCHED"); assert.deepEqual(sent, ["REGISTRAR", "CERT_IN"]);
});
