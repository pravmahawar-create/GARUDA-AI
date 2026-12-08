"use strict";
const test = require("node:test"); const assert = require("node:assert/strict");
const { createMemoryStore } = require("./gciDefenseCommon");
const { createAttributionEngineService, WEIGHTS } = require("./attributionEngineService");
const { createDeceptionGridService } = require("./deceptionGridService");

const actor = { userId: "op1", tenantId: "t1", role: "OPERATOR" };
const known = { ips: ["203.0.113.9"], asns: ["AS64500"], apkCertSha256: ["AABB"], ttps: ["T1566", "T1204", "T1071"] };

test("score is the sum of verified signal weights and is reproducible", async () => {
  const store = createMemoryStore(); const eng = createAttributionEngineService({ store });
  const observed = { ips: ["203.0.113.9"], apkCertSha256: ["aabb"], ttps: ["T1566", "T1204"] };
  const a = await eng.correlate(actor, { clusterName: "C1", known, observed });
  const b = await eng.correlate(actor, { clusterName: "C1", known, observed });
  assert.equal(a.confidence.score, WEIGHTS.SHARED_C2_INFRA + WEIGHTS.APK_CERT_MATCH + WEIGHTS.TTP_CHAIN_MATCH);
  assert.equal(a.confidence.band, "HIGH");
  assert.equal(a.profileId, b.profileId); assert.deepEqual(a.confidence, b.confidence);
  assert.ok(a.confidence.citedSignals.length === 3 && a.confidence.citedSignals.every((s) => /^[0-9a-f]{64}$/.test(s.evidenceSha256)));
});

test("no matching signal means no score and nothing stored", async () => {
  const store = createMemoryStore(); const eng = createAttributionEngineService({ store });
  const r = await eng.correlate(actor, { clusterName: "C2", known, observed: { ips: ["198.51.100.1"], ttps: ["T1566"] } });
  assert.equal(r.confidence.score, 0); assert.equal(r.confidence.band, "INSUFFICIENT"); assert.equal(r.persisted, false);
  assert.equal((await eng.list(actor)).length, 0);
});

test("invalid MITRE ids are rejected; fake canary tokens never score", async () => {
  const store = createMemoryStore(); const eng = createAttributionEngineService({ store });
  await assert.rejects(eng.correlate(actor, { clusterName: "C3", known, observed: { ttps: ["ATTACK-1"] } }), { code: "BAD_MITRE_ID" });
  const r = await eng.correlate(actor, { clusterName: "C3", known, observed: { canaryHits: [{ token: "gcn_fake" }] } });
  assert.equal(r.confidence.score, 0);
});

test("a real canary hit adds the canary weight", async () => {
  const store = createMemoryStore(); const eng = createAttributionEngineService({ store }); const dg = createDeceptionGridService({ store });
  const c = await dg.createCanary(actor, { kind: "API_KEY", label: "decoy" });
  const hit = await dg.recordTripwire({ token: c.token, sourceIp: "203.0.113.50" });
  assert.equal(hit.recorded, true);
  const r = await eng.correlate(actor, { clusterName: "C4", known, observed: { canaryHits: [hit.observation] } });
  assert.equal(r.confidence.score, WEIGHTS.CANARY_HIT); assert.equal(r.persisted, true);
});
