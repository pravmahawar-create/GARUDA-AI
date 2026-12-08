"use strict";
/** Evidence packs + abuse/CERT-In drafts. Nothing leaves the system until a different Commander approves. */
const crypto = require("crypto");
const { DefenseError, requireRole, sha256 } = require("./gciDefenseCommon");
const TARGETS = ["PHISHING_DOMAIN", "SCAM_NUMBER", "MALICIOUS_APK", "C2_IP"];
const CHANNELS = ["REGISTRAR", "HOST", "CERT_IN", "PLATFORM"];

// Default sender only queues to an outbox. Real email/API dispatch is wired in explicitly later.
const outboxSender = { mode: "OUTBOX", async send(r) { return { channel: r.channel, status: "QUEUED_OUTBOX" }; } };

function buildEvidencePack(artifacts, generatedAt) {
  const list = (artifacts || []).map((a) => ({ name: String(a.name), sha256: sha256(String(a.content)) })).sort((a, b) => a.name.localeCompare(b.name));
  return { packSha256: sha256(list.map((a) => `${a.name}:${a.sha256}`).join("\n")), generatedAt, artifacts: list };
}
function buildCertInReport(incident, c) {
  const detected = new Date(incident.createdAt);
  return {
    incidentId: incident.incidentId, target: c.target, packSha256: c.evidencePack.packSha256,
    detectedAtIST: detected.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
    reportDeadlineUtc: new Date(detected.getTime() + 6 * 3600 * 1000).toISOString(), // CERT-In 6-hour window
    note: "Draft. Human approval required before submission."
  };
}

function createTakedownAutomationService({ store, sender = outboxSender, now = () => new Date().toISOString() }) {
  const get = async (actor, caseId) => {
    const c = await store.findOne("cases", { caseId, tenantId: actor.tenantId });
    if (!c) throw new DefenseError(404, "CASE_NOT_FOUND", "Case not found.");
    return c;
  };
  async function createCase(actor, input = {}) {
    requireRole(actor, "OPERATOR");
    if (!TARGETS.includes(input.targetType) || !input.value) throw new DefenseError(400, "BAD_TARGET", "Valid targetType and value required.");
    if (!Array.isArray(input.artifacts) || !input.artifacts.length) throw new DefenseError(400, "EVIDENCE_REQUIRED", "At least one evidence artifact required.");
    const recipients = (input.recipients || []).filter((r) => CHANNELS.includes(r.channel) && r.contact);
    if (!recipients.length) throw new DefenseError(400, "RECIPIENT_REQUIRED", "At least one valid recipient required.");
    const incident = input.incidentId ? await store.findOne("incidents", { incidentId: input.incidentId, tenantId: actor.tenantId }) : null;
    if (input.incidentId && !incident) throw new DefenseError(404, "INCIDENT_NOT_FOUND", "Incident not found.");
    const ts = now();
    const pack = buildEvidencePack(input.artifacts, ts);
    const target = { targetType: input.targetType, value: String(input.value) };
    const c = {
      caseId: "TK-" + crypto.randomUUID().slice(0, 12), tenantId: actor.tenantId, incidentId: input.incidentId || null,
      attributionProfileId: input.attributionProfileId || null, target, evidencePack: pack,
      recipients: recipients.map((r) => ({ channel: r.channel, contact: r.contact, payloadHash: sha256({ r, pack: pack.packSha256, target }) })),
      status: "READY_FOR_APPROVAL", draftedBy: actor.userId, approvedBy: null, createdAt: ts, dispatchResults: []
    };
    if (incident) c.certInDraft = buildCertInReport(incident, c);
    return store.upsert("cases", c);
  }
  async function approveCase(actor, caseId) {
    requireRole(actor, "COMMANDER");
    const c = await get(actor, caseId);
    if (c.status !== "READY_FOR_APPROVAL") throw new DefenseError(409, "NOT_READY", "Case is not awaiting approval.");
    if (c.draftedBy === actor.userId) throw new DefenseError(403, "SELF_APPROVAL_FORBIDDEN", "A different person must approve.");
    c.status = "APPROVED"; c.approvedBy = { userId: actor.userId, role: actor.role, approvedAt: now() };
    return store.upsert("cases", c);
  }
  async function dispatchCase(actor, caseId) {
    requireRole(actor, "COMMANDER");
    const c = await get(actor, caseId);
    if (c.status !== "APPROVED") throw new DefenseError(409, "APPROVAL_REQUIRED", "Approved case required before dispatch.");
    c.dispatchResults = []; for (const r of c.recipients) c.dispatchResults.push(await sender.send({ ...r, packSha256: c.evidencePack.packSha256 }));
    c.status = "DISPATCHED"; c.dispatchedAt = now(); c.senderMode = sender.mode;
    return store.upsert("cases", c);
  }
  const list = async (actor) => { requireRole(actor, "OPERATOR"); return store.find("cases", { tenantId: actor.tenantId }); };
  return { createCase, approveCase, dispatchCase, list };
}
module.exports = { createTakedownAutomationService, buildEvidencePack };
