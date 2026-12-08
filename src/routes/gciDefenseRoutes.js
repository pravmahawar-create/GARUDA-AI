"use strict";
/**
 * GARUDA SHIELD — /api/gci/defense  (defensive only)
 * Identity comes ONLY from server-resolved req.garudaContext (never headers/body).
 * Shield roles: ctx.role in {defense_operator, defense_commander, defense_authority}; platform founder = AUTHORITY.
 */
const express = require("express");
const { createMemoryStore, createMongoStore, DefenseError } = require("../services/gciDefenseCommon");
const { createDefenseModeService } = require("../services/defenseModeService");
const { createAttributionEngineService } = require("../services/attributionEngineService");
const { createDeceptionGridService } = require("../services/deceptionGridService");
const { createTakedownAutomationService } = require("../services/takedownAutomationService");
const { collectLocalHostPosture, createHybridDispatcher } = require("../services/localDefenseNodeAdapter");
const { inspectIoc, generateAnalystBrief, formatTakedownDossier } = require("../services/garudaShieldIntelService");

const ROLE_MAP = { defense_operator: "OPERATOR", defense_commander: "COMMANDER", defense_authority: "AUTHORITY", platform_founder: "AUTHORITY" };

function actorFrom(req) {
  const c = req.garudaContext || {};
  const role = (c.isFounderApproved === true && c.actorType === "founder") ? "AUTHORITY" : ROLE_MAP[c.role];
  return { userId: c.userId || c.actorId || null, tenantId: c.tenantId || null, role: role || null };
}

let defaultStore = null;
function resolveDefaultStore() {
  if (defaultStore) return defaultStore;
  try {
    const mongoose = require("mongoose");
    if (mongoose.connection && mongoose.connection.readyState === 1) {
      const aux = require("../models/GciDefenseAux");
      defaultStore = createMongoStore({
        orders: require("../models/DefenseOrder"), assets: require("../models/AssetEnrollment"),
        profiles: require("../models/AttributionProfile"), cases: require("../models/TakedownCase"),
        canaries: aux.Canary, incidents: aux.Incident
      });
      return defaultStore;
    }
  } catch (_) { /* fall through */ }
  console.warn("[SHIELD] MongoDB not connected; using in-memory store (data lost on restart).");
  return (defaultStore = createMemoryStore());
}

function createGciDefenseRouter(opts = {}) {
  const router = express.Router();
  const lazy = {};
  const svc = () => {
    if (lazy.s) return lazy.s;
    const store = opts.store || resolveDefaultStore();
    const dispatcher = (opts.defense && opts.defense.dispatcher) || createHybridDispatcher({ includePorts: false });
    return (lazy.s = {
      store,
      defense: createDefenseModeService({ store, dispatcher, ...(opts.defense || {}) }),
      attribution: createAttributionEngineService({ store }),
      deception: createDeceptionGridService({ store }),
      takedown: createTakedownAutomationService({ store, ...(opts.takedown || {}) })
    });
  };
  const h = (fn) => async (req, res) => {
    try { const out = await fn(actorFrom(req), req, svc()); res.status(out && out.__status || 200).json({ success: true, data: out && out.__status ? out.data : out }); }
    catch (e) {
      if (e instanceof DefenseError) return res.status(e.status).json({ success: false, code: e.code, error: e.message });
      console.error("[SHIELD]", e); res.status(500).json({ success: false, error: "Internal error" });
    }
  };

  router.get("/status", h(async (a, r, s) => ({ role: a.role, storage: s.store.mode, dispatcher: (opts.defense && opts.defense.dispatcher && opts.defense.dispatcher.mode) || "HYBRID_LOCAL_AND_SIMULATED" })));
  router.get("/node/posture", h(async (a) => {
    if (!a.role) throw new DefenseError(403, "FORBIDDEN", "Shield role required.");
    return collectLocalHostPosture({ includePorts: true });
  }));
  router.post("/intel/inspect-ioc", h((a, r) => inspectIoc(a, r.body)));
  router.post("/analyst/brief", h((a, r) => generateAnalystBrief(a, r.body)));
  router.get("/assets", h((a, r, s) => s.defense.listAssets(a)));
  router.post("/assets/enroll", h(async (a, r, s) => ({ __status: 201, data: await s.defense.enrollAsset(a, r.body) })));
  router.post("/assets/:assetId/revoke", h((a, r, s) => s.defense.revokeAsset(a, r.params.assetId)));
  router.get("/orders", h((a, r, s) => s.defense.listOrders(a)));
  router.post("/orders", h(async (a, r, s) => ({ __status: 201, data: await s.defense.initiateOrder(a, r.body) })));
  router.post("/orders/:orderId/approve", h((a, r, s) => s.defense.approveOrder(a, r.params.orderId)));
  router.post("/orders/:orderId/stand-down", h((a, r, s) => s.defense.standDown(a, r.params.orderId)));
  router.get("/orders/:orderId/audit", h((a, r, s) => s.defense.verifyAudit(a, r.params.orderId)));
  router.get("/incidents", h((a, r, s) => s.defense.listIncidents(a)));
  router.get("/deception/canaries", h((a, r, s) => s.deception.listCanaries(a)));
  router.post("/deception/canaries", h(async (a, r, s) => ({ __status: 201, data: await s.deception.createCanary(a, r.body) })));
  router.post("/attribution/correlate", h((a, r, s) => s.attribution.correlate(a, r.body)));
  router.get("/attribution", h((a, r, s) => s.attribution.list(a)));
  router.get("/takedowns", h((a, r, s) => s.takedown.list(a)));
  router.post("/takedowns", h(async (a, r, s) => ({ __status: 201, data: await s.takedown.createCase(a, r.body) })));
  router.post("/takedowns/:caseId/approve", h((a, r, s) => s.takedown.approveCase(a, r.params.caseId)));
  router.post("/takedowns/:caseId/dispatch", h((a, r, s) => s.takedown.dispatchCase(a, r.params.caseId)));
  router.get("/takedowns/:caseId/export", h(async (a, r, s) => {
    const list = await s.takedown.list(a);
    const found = list.find((c) => c.caseId === r.params.caseId);
    return formatTakedownDossier(found);
  }));

  // Live decoy HTTP trap: captures intruder IP/UA/method on canary URLs and replies with a neutral 404.
  router.all("/trap/:token", async (req, res) => {
    try {
      await svc().deception.recordTripwire({
        token: req.params.token,
        sourceIp: req.ip,
        userAgent: req.get("user-agent"),
        note: `HTTP ${req.method} ${req.originalUrl}`
      });
    } catch (_) {}
    res.status(404).json({ error: "Not found" });
  });

  // Public tripwire ingest: only tokens WE issued are recorded; reply is identical either way.
  router.post("/deception/tripwire", async (req, res) => {
    try { await svc().deception.recordTripwire({ token: req.body && req.body.token, sourceIp: req.ip, userAgent: req.get("user-agent"), note: req.body && req.body.note }); } catch (_) {}
    res.status(202).json({ success: true });
  });
  return router;
}
module.exports = createGciDefenseRouter();
module.exports.createGciDefenseRouter = createGciDefenseRouter;
