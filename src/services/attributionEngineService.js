"use strict";
/** Deterministic, signal-cited attribution. No signal => no score. Same input => same score + same profileId. */
const { DefenseError, requireRole, sha256 } = require("./gciDefenseCommon");

const WEIGHTS = Object.freeze({ SHARED_C2_INFRA: 30, APK_CERT_MATCH: 25, TTP_CHAIN_MATCH: 25, CANARY_HIT: 20 });
const MITRE_NAMES = {
  T1566: "Phishing", T1404: "Exploitation for Privilege Escalation", T1071: "Application Layer Protocol",
  T1204: "User Execution", T1078: "Valid Accounts", T1046: "Network Service Discovery", T1110: "Brute Force", T1595: "Active Scanning"
};
const TTP_RE = /^T\d{4}(\.\d{3})?$/;
const arr = (x) => (Array.isArray(x) ? x.map(String) : []);
const inter = (a, b) => [...new Set(a.filter((x) => b.includes(x)))].sort();
const band = (s) => (s >= 90 ? "CONFIRMED" : s >= 70 ? "HIGH" : s >= 40 ? "MEDIUM" : s > 0 ? "LOW" : "INSUFFICIENT");

function scoreSignals(known, observed, validCanaryTokens) {
  const signals = [];
  const ips = inter(arr(known.ips), arr(observed.ips)); const asns = inter(arr(known.asns), arr(observed.asns));
  if (ips.length || asns.length) signals.push({ signal: "SHARED_C2_INFRA", weight: WEIGHTS.SHARED_C2_INFRA, matched: { ips, asns } });
  const certs = inter(arr(known.apkCertSha256).map((x) => x.toLowerCase()), arr(observed.apkCertSha256).map((x) => x.toLowerCase()));
  if (certs.length) signals.push({ signal: "APK_CERT_MATCH", weight: WEIGHTS.APK_CERT_MATCH, matched: { certs } });
  const kt = arr(known.ttps); const ttps = inter(kt, arr(observed.ttps));
  if (ttps.length >= 2 && ttps.length / kt.length >= 0.6) signals.push({ signal: "TTP_CHAIN_MATCH", weight: WEIGHTS.TTP_CHAIN_MATCH, matched: { ttps } });
  const hits = (observed.canaryHits || []).map((h) => String(h.token)).filter((t) => validCanaryTokens.includes(t)).sort();
  if (hits.length) signals.push({ signal: "CANARY_HIT", weight: WEIGHTS.CANARY_HIT, matched: { tokens: [...new Set(hits)] } });
  return signals.map((s) => ({ signal: s.signal, weight: s.weight, evidenceSha256: sha256(s.matched), matched: s.matched }));
}

function createAttributionEngineService({ store }) {
  async function correlate(actor, input = {}) {
    requireRole(actor, "OPERATOR");
    const known = input.known || {}; const observed = input.observed || {};
    const clusterName = String(input.clusterName || "").trim();
    if (!clusterName) throw new DefenseError(400, "CLUSTER_REQUIRED", "clusterName required.");
    const bad = [...arr(known.ttps), ...arr(observed.ttps)].find((t) => !TTP_RE.test(t));
    if (bad) throw new DefenseError(400, "BAD_MITRE_ID", `Invalid MITRE ATT&CK technique id: ${bad}`);

    const owned = (await store.find("canaries", { tenantId: actor.tenantId })).map((c) => c.token);
    const signals = scoreSignals(known, observed, owned);
    const score = Math.min(100, signals.reduce((s, x) => s + x.weight, 0));
    const profileId = "AP-" + sha256({ t: actor.tenantId, clusterName, s: signals.map((x) => [x.signal, x.evidenceSha256]) }).slice(0, 14);
    const profile = {
      profileId, tenantId: actor.tenantId, clusterName,
      iocs: [...arr(observed.ips).map((v) => ({ type: "IP", value: v })), ...arr(observed.apkCertSha256).map((v) => ({ type: "APK_CERT", value: v }))],
      infraOverlaps: signals.filter((s) => s.signal === "SHARED_C2_INFRA").map((s) => ({ asns: s.matched.asns, ips: s.matched.ips })),
      mitreAttack: [...new Set(arr(observed.ttps))].sort().map((id) => ({ techniqueId: id, techniqueName: MITRE_NAMES[id.split(".")[0]] || "UNMAPPED", evidenceRef: sha256({ ttp: id }) })),
      confidence: { score, band: band(score), citedSignals: signals.map(({ signal, weight, evidenceSha256 }) => ({ signal, weight, evidenceSha256 })) },
      createdAt: new Date().toISOString()
    };
    if (!signals.length) return { ...profile, persisted: false, note: "No verifiable signals matched; nothing stored." };
    await store.upsert("profiles", profile);
    return { ...profile, persisted: true };
  }
  const list = async (actor) => { requireRole(actor, "OPERATOR"); return store.find("profiles", { tenantId: actor.tenantId }); };
  return { correlate, list };
}
module.exports = { createAttributionEngineService, WEIGHTS };
