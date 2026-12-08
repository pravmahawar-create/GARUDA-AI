"use strict";
/** Canary tokens + tripwire ingestion. Only tokens we issued are accepted; tenant comes from the token, never the caller. */
const crypto = require("crypto");
const { DefenseError, requireRole, sha256 } = require("./gciDefenseCommon");
const KINDS = ["CREDENTIAL", "API_KEY", "DNS_BEACON", "DOCUMENT"];

function createDeceptionGridService({ store, now = () => new Date().toISOString() }) {
  async function createCanary(actor, { kind, label } = {}) {
    requireRole(actor, "OPERATOR");
    if (!KINDS.includes(kind)) throw new DefenseError(400, "BAD_KIND", `kind must be one of ${KINDS.join(", ")}`);
    const c = { token: "gcn_" + crypto.randomBytes(16).toString("hex"), tenantId: actor.tenantId, kind, label: String(label || ""), createdBy: actor.userId, createdAt: now(), hits: 0 };
    await store.upsert("canaries", c);
    return c;
  }
  async function recordTripwire({ token, sourceIp, userAgent, note } = {}) {
    const c = token ? await store.findOne("canaries", { token: String(token) }) : null;
    if (!c) return { recorded: false }; // unknown token: ignored, nothing fabricated
    const ts = now();
    const evidence = { token: c.token, sourceIp: sourceIp || null, userAgent: userAgent || null, note: note || null, at: ts };
    const inc = { incidentId: "INC-" + crypto.randomUUID().slice(0, 12), tenantId: c.tenantId, source: "DECEPTION_GRID", severity: "HIGH", createdAt: ts, summary: `Canary ${c.kind} touched`, evidenceSha256: sha256(evidence), evidence };
    await store.upsert("incidents", inc);
    c.hits += 1; c.lastHitAt = ts; await store.upsert("canaries", c);
    return { recorded: true, incidentId: inc.incidentId, tenantId: c.tenantId, observation: { signal: "CANARY_HIT", token: c.token, at: ts } };
  }
  const listCanaries = async (actor) => { requireRole(actor, "OPERATOR"); return store.find("canaries", { tenantId: actor.tenantId }); };
  return { createCanary, recordTripwire, listCanaries };
}
module.exports = { createDeceptionGridService };
