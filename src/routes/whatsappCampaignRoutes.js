/**
 * GARUDA OS — Direct Meta Cloud API WhatsApp Campaign Routes
 * Mounted at `/api/whatsapp-campaigns`
 *
 * Security:
 * - Mutating & admin endpoints strictly protected via Founder Auth OR `WA_CAMPAIGN_API_TOKEN` / `FOUNDER_ADMIN_KEY`.
 * - Fail-closed in production (and whenever unauthenticated).
 * - Meta webhook POST verified with HMAC-SHA256 `X-Hub-Signature-256` (fail-closed in production).
 */

"use strict";

const express = require("express");
const crypto = require("crypto");
const defaultService = require("../services/whatsappCampaignService");
const { isVerifiedFounderRequest } = require("../middleware/founderAuthHelper");

function safeTokenCompare(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided).trim(), "utf8");
  const b = Buffer.from(String(expected).trim(), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractBearerOrHeaderToken(req) {
  const headerToken = req.headers["x-wa-campaign-token"] || req.headers["x-founder-key"] || req.headers["x-admin-key"];
  if (headerToken && typeof headerToken === "string") return headerToken.trim();
  const auth = req.headers.authorization || "";
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

function getConfiguredTokens() {
  const tokens = [];
  if (process.env.WA_CAMPAIGN_API_TOKEN) tokens.push(process.env.WA_CAMPAIGN_API_TOKEN);
  if (process.env.FOUNDER_ADMIN_KEY) tokens.push(process.env.FOUNDER_ADMIN_KEY);
  return tokens;
}

function createWhatsappCampaignRouter(service = defaultService) {
  const router = express.Router();

  async function isAuthorized(req) {
    // 1. Check verified cryptographic token header/bearer
    const provided = extractBearerOrHeaderToken(req);
    const configuredTokens = getConfiguredTokens();
    if (provided && configuredTokens.some((t) => safeTokenCompare(provided, t))) {
      return { ok: true, method: "api_token" };
    }

    // 2. Check existing canonical Founder auth context (never trusts spoofed headers)
    try {
      const founderOk = await isVerifiedFounderRequest(req);
      if (founderOk) {
        return { ok: true, method: "founder_context" };
      }
    } catch (_err) {
      // fall through to deny
    }

    // 3. Fail-closed in production and by default for unauthenticated callers
    const isProd = String(process.env.NODE_ENV).toLowerCase() === "production";
    if (isProd) {
      return { ok: false, status: configuredTokens.length === 0 ? 503 : 401, reason: configuredTokens.length === 0 ? "AUTH_NOT_CONFIGURED_FAIL_CLOSED" : "UNAUTHORIZED" };
    }
    return { ok: false, status: 401, reason: "AUTHENTICATION_REQUIRED" };
  }

  async function requireCampaignAuth(req, res, next) {
    const check = await isAuthorized(req);
    if (!check.ok) {
      return res.status(check.status || 401).json({
        success: false,
        error: check.reason,
        message: check.reason === "AUTH_NOT_CONFIGURED_FAIL_CLOSED"
          ? "Server auth is not configured in production."
          : "Valid WA_CAMPAIGN_API_TOKEN or Founder authentication is required."
      });
    }
    req.waCampaignAuthMethod = check.method;
    return next();
  }

  // Non-sensitive status probe (allows dashboard UI to detect dry-run/live mode & prompt for auth)
  router.get("/status", async (req, res) => {
    const authCheck = await isAuthorized(req);
    return res.json({
      success: true,
      service: "GARUDA OS WhatsApp Campaign Engine",
      mode: service.isLiveEnabled() ? "live" : "dry_run",
      liveEnabled: service.isLiveEnabled(),
      cloudConfigured: service.isCloudConfigured(),
      webhookSecretConfigured: Boolean(process.env.META_APP_SECRET),
      authRequired: true,
      authenticated: authCheck.ok
    });
  });

  // Meta Webhook Challenge Verification (GET)
  router.get("/webhook", (req, res) => {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    const expected = process.env.WHATSAPP_VERIFY_TOKEN;

    if (!expected) {
      return res.status(503).json({ success: false, error: "WHATSAPP_VERIFY_TOKEN not configured" });
    }
    if (mode === "subscribe" && safeTokenCompare(token, expected)) {
      return res.status(200).send(String(challenge || ""));
    }
    return res.sendStatus(403);
  });

  // Meta Webhook Status Ingestion (POST) with HMAC-SHA256 `X-Hub-Signature-256`
  router.post("/webhook", (req, res) => {
    const rawBody = req.rawBody
      ? Buffer.from(req.rawBody, "utf8")
      : Buffer.isBuffer(req.body)
        ? req.body
        : Buffer.from(JSON.stringify(req.body || {}), "utf8");

    const sigHeader = req.headers["x-hub-signature-256"];
    const sigResult = service.verifyMetaSignature(rawBody, sigHeader);
    if (!sigResult.valid) {
      return res.status(401).json({
        success: false,
        error: "INVALID_META_SIGNATURE",
        reason: sigResult.reason
      });
    }

    let payload = req.body;
    if (Buffer.isBuffer(req.body) || typeof req.body === "string") {
      try {
        payload = JSON.parse(rawBody.toString("utf8") || "{}");
      } catch (_err) {
        return res.status(400).json({ success: false, error: "INVALID_JSON" });
      }
    }

    const result = service.processStatusWebhook(payload || {});
    return res.status(200).json({
      success: true,
      signatureVerified: sigResult.enforced ? sigResult.valid : "dev_unconfigured",
      ...result
    });
  });

  // --- Protected Admin & Campaign Endpoints ---
  router.get("/overview", requireCampaignAuth, (_req, res) => {
    return res.json({ success: true, data: service.getDashboardSummary() });
  });

  router.get("/campaigns", requireCampaignAuth, (_req, res) => {
    return res.json({ success: true, campaigns: service.listCampaigns() });
  });

  router.post("/campaigns/preview", requireCampaignAuth, (req, res) => {
    try {
      const preview = service.previewCampaign(req.body || {});
      return res.json({ success: true, data: preview });
    } catch (err) {
      return res.status(400).json({ success: false, error: err.message });
    }
  });

  router.post("/campaigns", requireCampaignAuth, (req, res) => {
    try {
      const campaign = service.createCampaign(req.body || {});
      return res.status(201).json({ success: true, campaign });
    } catch (err) {
      return res.status(400).json({ success: false, error: err.message });
    }
  });

  router.get("/campaigns/:id", requireCampaignAuth, (req, res) => {
    const campaign = service.getCampaignById(req.params.id);
    if (!campaign) return res.status(404).json({ success: false, error: "Campaign not found" });
    return res.json({ success: true, campaign });
  });

  router.post("/campaigns/:id/dispatch", requireCampaignAuth, async (req, res) => {
    try {
      const opts = req.body || {};
      const result = await service.dispatchCampaign(req.params.id, {
        dryRun: opts.dryRun,
        requireLive: opts.requireLive,
        batchSize: opts.batchSize,
        batchDelayMs: opts.batchDelayMs
      });
      return res.json({ success: true, ...result });
    } catch (err) {
      return res.status(err.status || 400).json({
        success: false,
        error: err.code || "DISPATCH_FAILED",
        message: err.message,
        compliance: err.compliance || undefined
      });
    }
  });

  router.delete("/campaigns/:id", requireCampaignAuth, (req, res) => {
    const result = service.deleteCampaign(req.params.id);
    if (!result.deleted) {
      const status = result.reason === "NOT_FOUND" ? 404 : 409;
      return res.status(status).json({ success: false, error: result.reason });
    }
    return res.json({ success: true, ...result });
  });

  router.get("/campaigns/:id/export", requireCampaignAuth, (req, res) => {
    const format = String(req.query.format || "json").toLowerCase();
    if (format !== "csv" && format !== "json") {
      return res.status(400).json({ success: false, error: "Format must be csv or json" });
    }
    const report = service.generateDeliveryReport(req.params.id, format);
    if (!report) return res.status(404).json({ success: false, error: "Campaign not found" });

    res.setHeader("Content-Type", report.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${report.filename}"`);
    if (format === "csv") {
      return res.status(200).send(report.content);
    }
    return res.status(200).json(report.content);
  });

  router.post("/compliance/check", requireCampaignAuth, (req, res) => {
    const result = service.runComplianceCheck(req.body || {});
    return res.json({ success: true, compliance: result });
  });

  router.get("/wallet", requireCampaignAuth, (_req, res) => {
    return res.json({ success: true, wallet: service.getWallet() });
  });

  router.post("/wallet/topup", requireCampaignAuth, (req, res) => {
    try {
      const result = service.topUpWallet(req.body || {});
      return res.json({ success: true, ...result });
    } catch (err) {
      return res.status(400).json({ success: false, error: err.message });
    }
  });

  router.get("/suppression", requireCampaignAuth, (_req, res) => {
    return res.json({ success: true, list: service.getSuppressionList() });
  });

  router.post("/suppression", requireCampaignAuth, (req, res) => {
    const body = req.body || {};
    const result = service.addSuppression(body.phones || body.phone || "", body.reason || "OPT_OUT");
    return res.json({ success: true, ...result });
  });

  router.delete("/suppression/:phone", requireCampaignAuth, (req, res) => {
    const result = service.removeSuppression(decodeURIComponent(req.params.phone));
    return res.json({ success: true, ...result });
  });

  router.post("/demo/seed", requireCampaignAuth, async (_req, res) => {
    try {
      const campaign = await service.loadSampleDemoCampaign();
      return res.status(201).json({ success: true, campaign });
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  return router;
}

const defaultRouter = createWhatsappCampaignRouter(defaultService);
defaultRouter.createWhatsappCampaignRouter = createWhatsappCampaignRouter;

module.exports = defaultRouter;
