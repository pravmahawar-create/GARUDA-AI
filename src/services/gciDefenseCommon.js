"use strict";
/**
 * GARUDA SHIELD — shared primitives: errors, RBAC, canonical hashing,
 * hash-chained audit log, and a tiny store abstraction (memory | mongo).
 * DEFENSIVE ONLY. Nothing here touches any asset without recorded consent.
 */
const crypto = require("crypto");

const ROLE_RANK = { OPERATOR: 1, COMMANDER: 2, AUTHORITY: 3 };

class DefenseError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.name = "DefenseError";
    this.status = status;
    this.code = code;
  }
}

function sortKeys(v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object" && !(v instanceof Date)) {
    return Object.keys(v).sort().reduce((a, k) => { a[k] = sortKeys(v[k]); return a; }, {});
  }
  return v;
}
const canon = (v) => JSON.stringify(sortKeys(v === undefined ? null : v));
const sha256 = (v) =>
  crypto.createHash("sha256").update(typeof v === "string" ? v : canon(v)).digest("hex");

function requireTenant(actor) {
  if (!actor || !actor.tenantId || actor.tenantId === "tenant_public_guest") {
    throw new DefenseError(403, "NO_TENANT", "Authenticated tenant required.");
  }
}
function requireRole(actor, min) {
  requireTenant(actor);
  if (!ROLE_RANK[actor.role]) throw new DefenseError(403, "NO_DEFENSE_ROLE", "No Garuda Shield role assigned.");
  if (ROLE_RANK[actor.role] < ROLE_RANK[min]) {
    throw new DefenseError(403, "INSUFFICIENT_ROLE", `${min} or higher required.`);
  }
}

/* ---------- hash-chained audit ---------- */
function appendAudit(chain, event, actorId, payload, ts) {
  const prevHash = chain.length ? chain[chain.length - 1].entryHash : "GENESIS";
  const entryHash = sha256(prevHash + event + canon(payload || {}) + ts + actorId);
  chain.push({ event, actorId, timestamp: ts, payload: payload || {}, prevHash, entryHash });
}
function verifyChain(chain) {
  let prev = "GENESIS";
  for (let i = 0; i < (chain || []).length; i++) {
    const e = chain[i];
    const expect = sha256(prev + e.event + canon(e.payload || {}) + e.timestamp + e.actorId);
    if (e.prevHash !== prev || e.entryHash !== expect) return { valid: false, brokenAt: i };
    prev = e.entryHash;
  }
  return { valid: true, length: (chain || []).length };
}

/* ---------- store abstraction ---------- */
const KEYS = { orders: "orderId", assets: "assetId", profiles: "profileId", cases: "caseId", canaries: "token", incidents: "incidentId" };
const clone = (o) => (o == null ? o : structuredClone(o));
const matches = (d, f) => Object.keys(f || {}).every((k) => d[k] === f[k]);

function createMemoryStore() {
  const data = {};
  const coll = (n) => data[n] || (data[n] = []);
  return {
    mode: "memory",
    async upsert(n, doc) {
      const k = KEYS[n]; const c = coll(n);
      const i = c.findIndex((d) => d[k] === doc[k]);
      if (i >= 0) c[i] = clone(doc); else c.push(clone(doc));
      return clone(doc);
    },
    async findOne(n, f) { return clone(coll(n).find((d) => matches(d, f)) || null); },
    async find(n, f) { return coll(n).filter((d) => matches(d, f)).map(clone); }
  };
}

function createMongoStore(models) {
  const strip = (d) => { if (!d) return d; const { _id, __v, ...rest } = d; return rest; };
  return {
    mode: "mongo",
    async upsert(n, doc) {
      const k = KEYS[n];
      const out = await models[n].findOneAndUpdate({ [k]: doc[k] }, { $set: doc }, { upsert: true, new: true }).lean();
      return strip(out);
    },
    async findOne(n, f) { return strip(await models[n].findOne(f).lean()); },
    async find(n, f) { return (await models[n].find(f).lean()).map(strip); }
  };
}

const simulatedDispatcher = {
  mode: "SIMULATED",
  // Phase 6 replaces this with real signed agent commands. Until then receipts are
  // explicitly marked simulated so nothing claims a device was really locked down.
  async send({ asset, action, orderId }) {
    return { assetId: asset.assetId, action, status: "SIMULATED_ACK", simulated: true, sha256: sha256({ assetId: asset.assetId, action, orderId }) };
  }
};

module.exports = { ROLE_RANK, DefenseError, canon, sha256, requireRole, requireTenant, appendAudit, verifyChain, createMemoryStore, createMongoStore, simulatedDispatcher };
