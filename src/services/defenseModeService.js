"use strict";
/** One-Click Defense Mode: consent gate + two-person rule + hash-chained audit + safe stand-down. */
const crypto = require("crypto");
const { DefenseError, requireRole, appendAudit, verifyChain, sha256, simulatedDispatcher } = require("./gciDefenseCommon");

const TIERS = ["SANDBOX", "SECTOR", "NATIONAL"];
const SECTORS = ["DEFENSE", "TELECOM", "POWER", "FINTECH", "GOV", "ENTERPRISE"];
const ASSET_TYPES = ["ANDROID_DEVICE", "SERVER", "GATEWAY", "HONEYPOT_NODE"];
const ACTION_MAP = [
  ["lockdownProfile", "APPLY_LOCKDOWN_PROFILE"],
  ["networkIsolation", "NETWORK_ISOLATE"],
  ["threatFeedPush", "PUSH_THREAT_FEED"],
  ["forensicSnapshot", "FORENSIC_SNAPSHOT"]
];

function createDefenseModeService({ store, dispatcher = simulatedDispatcher, now = () => new Date().toISOString(), autoExecute = true } = {}) {
  if (!store) throw new Error("store required");

  const isActive = (a) =>
    a.consent && a.consent.consentStatus === "ACTIVE" && !!a.consent.signedAgreementHash &&
    new Date(a.consent.expiresAt) > new Date(now());

  async function getOrder(actor, orderId) {
    const o = await store.findOne("orders", { orderId, tenantId: actor.tenantId });
    if (!o) throw new DefenseError(404, "ORDER_NOT_FOUND", "Order not found.");
    return o;
  }

  async function enrollAsset(actor, input) {
    requireRole(actor, "COMMANDER");
    const { assetId, assetType, sector, owner, signedAgreementHash, expiresAt } = input || {};
    if (!assetId || !ASSET_TYPES.includes(assetType) || !SECTORS.includes(sector)) throw new DefenseError(400, "BAD_ASSET", "assetId, valid assetType and sector required.");
    if (!signedAgreementHash) throw new DefenseError(400, "CONSENT_REQUIRED", "signedAgreementHash (owner consent) required.");
    if (!expiresAt || new Date(expiresAt) <= new Date(now())) throw new DefenseError(400, "BAD_EXPIRY", "expiresAt must be in the future.");
    const existing = await store.findOne("assets", { assetId });
    if (existing && existing.tenantId !== actor.tenantId) throw new DefenseError(409, "ASSET_TAKEN", "Asset id already enrolled elsewhere.");
    return store.upsert("assets", {
      assetId, tenantId: actor.tenantId, assetType, sector,
      owner: { orgName: (owner && owner.orgName) || "", contactId: (owner && owner.contactId) || "", jurisdiction: "IN" },
      consent: { consentStatus: "ACTIVE", signedAgreementHash, enrolledBy: actor.userId, enrolledAt: now(), expiresAt },
      posture: { isolationState: "NORMAL", lockdownProfile: null, lastHeartbeatAt: null, lastSnapshotSha256: null }
    });
  }

  async function revokeAsset(actor, assetId) {
    requireRole(actor, "COMMANDER");
    const a = await store.findOne("assets", { assetId, tenantId: actor.tenantId });
    if (!a) throw new DefenseError(404, "ASSET_NOT_FOUND", "Asset not found.");
    a.consent.consentStatus = "REVOKED"; a.consent.revokedAt = now(); a.consent.revokedBy = actor.userId;
    return store.upsert("assets", a);
  }

  async function listAssets(actor) { requireRole(actor, "OPERATOR"); return store.find("assets", { tenantId: actor.tenantId }); }
  async function listOrders(actor) { requireRole(actor, "OPERATOR"); return store.find("orders", { tenantId: actor.tenantId }); }

  async function initiateOrder(actor, input = {}) {
    requireRole(actor, "OPERATOR");
    const scopeIn = input.scope || {};
    const tier = scopeIn.tier;
    if (!TIERS.includes(tier)) throw new DefenseError(400, "BAD_TIER", `tier must be one of ${TIERS.join(", ")}`);
    const targetAssetIds = Array.isArray(scopeIn.targetAssetIds) ? scopeIn.targetAssetIds.map(String) : [];
    const sectors = Array.isArray(scopeIn.sectors) ? scopeIn.sectors.filter((s) => SECTORS.includes(s)) : [];
    if (tier === "SANDBOX" && !targetAssetIds.length) throw new DefenseError(400, "SCOPE_EMPTY", "SANDBOX needs explicit targetAssetIds.");
    if (tier === "SECTOR" && !targetAssetIds.length && !sectors.length) throw new DefenseError(400, "SCOPE_EMPTY", "SECTOR needs sectors or targetAssetIds.");
    if (!input.reason || String(input.reason).trim().length < 5) throw new DefenseError(400, "REASON_REQUIRED", "A written reason is required.");
    const idem = input.idempotencyKey || crypto.randomUUID();
    const prior = (await store.find("orders", { tenantId: actor.tenantId })).find((o) => o.idempotencyKey === idem);
    if (prior) return prior;

    const a = input.actions || {};
    const actions = {
      lockdownProfile: a.lockdownProfile === false ? false : (a.lockdownProfile || "STANDARD_LOCKDOWN"),
      networkIsolation: a.networkIsolation !== false, threatFeedPush: a.threatFeedPush !== false,
      forensicSnapshot: a.forensicSnapshot !== false, declareIncident: a.declareIncident !== false
    };
    const requiresTwoPerson = tier !== "SANDBOX";
    const ts = now();
    const order = {
      orderId: "DO-" + crypto.randomUUID().slice(0, 13), tenantId: actor.tenantId, idempotencyKey: idem,
      reason: String(input.reason).trim(), scope: { tier, targetAssetIds, sectors }, actions,
      approval: { requiresTwoPerson, initiatedBy: { userId: actor.userId, role: actor.role, at: ts }, approvedBy: null, status: requiresTwoPerson ? "PENDING_SECOND_APPROVAL" : "APPROVED" },
      executionSummary: null, standDown: null, createdAt: ts, auditChain: []
    };
    appendAudit(order.auditChain, "ORDER_INITIATED", actor.userId, { tier, targetAssetIds, sectors, actions, reason: order.reason }, ts);
    await store.upsert("orders", order);
    return (!requiresTwoPerson && autoExecute) ? executeOrder(order.orderId, actor.tenantId) : order;
  }

  async function approveOrder(actor, orderId) {
    requireRole(actor, "COMMANDER");
    const o = await getOrder(actor, orderId);
    if (o.approval.status !== "PENDING_SECOND_APPROVAL") throw new DefenseError(409, "NOT_PENDING", "Order is not awaiting second approval.");
    if (o.approval.initiatedBy.userId === actor.userId) throw new DefenseError(403, "SELF_APPROVAL_FORBIDDEN", "A different person must approve.");
    const ts = now();
    o.approval.approvedBy = { userId: actor.userId, role: actor.role, at: ts };
    o.approval.status = "APPROVED";
    appendAudit(o.auditChain, "SECOND_APPROVAL_GRANTED", actor.userId, {}, ts);
    await store.upsert("orders", o);
    return autoExecute ? executeOrder(orderId, actor.tenantId) : o;
  }

  async function executeOrder(orderId, tenantId) {
    const o = await store.findOne("orders", { orderId, tenantId });
    if (!o) throw new DefenseError(404, "ORDER_NOT_FOUND", "Order not found.");
    if (o.approval.status !== "APPROVED") throw new DefenseError(409, "NOT_APPROVED", "Order is not approved.");
    o.approval.status = "EXECUTING"; await store.upsert("orders", o);

    const s = o.scope;
    const all = await store.find("assets", { tenantId });
    const scoped = all.filter((a) => s.tier === "NATIONAL" || s.targetAssetIds.includes(a.assetId) || (s.tier !== "SANDBOX" && s.sectors.includes(a.sector)));
    const live = scoped.filter(isActive);
    const skipped = scoped.filter((a) => !isActive(a));
    const ts = now();
    skipped.forEach((a) => appendAudit(o.auditChain, "ASSET_SKIPPED_NO_CONSENT", "system", { assetId: a.assetId, status: a.consent && a.consent.consentStatus }, ts));

    const receipts = []; let failed = 0;
    for (const asset of live) {
      for (const [flag, action] of ACTION_MAP) {
        if (!o.actions[flag]) continue;
        try { receipts.push(await dispatcher.send({ asset, action, orderId, params: { lockdownProfile: o.actions.lockdownProfile } })); }
        catch (e) { failed++; receipts.push({ assetId: asset.assetId, action, status: "FAILED" }); }
      }
      const snap = receipts.find((r) => r.assetId === asset.assetId && r.action === "FORENSIC_SNAPSHOT" && r.sha256);
      asset.posture.isolationState = o.actions.networkIsolation ? "ISOLATED" : asset.posture.isolationState;
      asset.posture.lockdownProfile = o.actions.lockdownProfile || asset.posture.lockdownProfile;
      if (snap) asset.posture.lastSnapshotSha256 = snap.sha256;
      await store.upsert("assets", asset);
    }

    const incidentIds = [];
    if (o.actions.declareIncident) {
      const inc = { incidentId: "INC-" + crypto.randomUUID().slice(0, 12), tenantId, orderId, source: "DEFENSE_MODE", severity: s.tier === "NATIONAL" ? "CRITICAL" : "HIGH", createdAt: ts, summary: o.reason };
      await store.upsert("incidents", inc); incidentIds.push(inc.incidentId);
    }
    o.executionSummary = {
      enrolledCount: scoped.length, targetedCount: live.length, failedActions: failed,
      skippedUnconsentedCount: skipped.length, assetIds: live.map((a) => a.assetId), incidentIds,
      snapshotHashes: receipts.filter((r) => r.action === "FORENSIC_SNAPSHOT" && r.sha256).map((r) => r.sha256),
      dispatcherMode: dispatcher.mode || "UNKNOWN", receiptsSha256: sha256(receipts)
    };
    o.approval.status = "ACTIVE_DEFENSE";
    appendAudit(o.auditChain, "ORDER_EXECUTED", "system", o.executionSummary, ts);
    await store.upsert("orders", o);
    return o;
  }

  async function standDown(actor, orderId) {
    requireRole(actor, "COMMANDER");
    const o = await getOrder(actor, orderId);
    if (o.approval.status !== "ACTIVE_DEFENSE") throw new DefenseError(409, "NOT_ACTIVE", "Order is not in active defense.");
    const ts = now();
    if (o.approval.requiresTwoPerson) {
      if (!o.standDown) {
        o.standDown = { requestedBy: actor.userId, at: ts };
        appendAudit(o.auditChain, "STAND_DOWN_REQUESTED", actor.userId, {}, ts);
        await store.upsert("orders", o);
        return { order: o, pendingSecondApproval: true };
      }
      if (o.standDown.requestedBy === actor.userId) throw new DefenseError(403, "SELF_APPROVAL_FORBIDDEN", "A different person must co-sign stand-down.");
    }
    for (const id of (o.executionSummary && o.executionSummary.assetIds) || []) {
      const a = await store.findOne("assets", { assetId: id, tenantId: o.tenantId });
      if (!a) continue;
      try { await dispatcher.send({ asset: a, action: "RESTORE_PRE_LOCKDOWN", orderId }); } catch (_) {}
      a.posture.isolationState = "NORMAL"; a.posture.lockdownProfile = null; await store.upsert("assets", a);
    }
    o.approval.status = "STOOD_DOWN";
    appendAudit(o.auditChain, "STAND_DOWN_COMPLETED", actor.userId, {}, ts);
    await store.upsert("orders", o);
    return { order: o, pendingSecondApproval: false };
  }

  async function verifyAudit(actor, orderId) {
    requireRole(actor, "OPERATOR");
    const o = await getOrder(actor, orderId);
    return { orderId, ...verifyChain(o.auditChain), auditChain: o.auditChain };
  }
  async function listIncidents(actor) { requireRole(actor, "OPERATOR"); return store.find("incidents", { tenantId: actor.tenantId }); }

  return { enrollAsset, revokeAsset, listAssets, listOrders, listIncidents, initiateOrder, approveOrder, executeOrder, standDown, verifyAudit };
}
module.exports = { createDefenseModeService, SECTORS, ASSET_TYPES, TIERS };
