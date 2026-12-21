"use strict";

const express = require("express");
const crypto = require("crypto");
const {
  StudioError,
  createDigitalProductStudioService
} = require("../services/digitalProductStudioService");

function timingSafeEqualString(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length === 0 || bufB.length === 0 || bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractRequestToken(req) {
  const authHeader = String(req.headers.authorization || "").trim();
  if (/^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, "").trim();
  }
  const apiKey = req.headers["x-api-key"];
  if (typeof apiKey === "string" && apiKey.trim()) {
    return apiKey.trim();
  }
  return "";
}

function resolveAuthConfig(authOptions = {}) {
  const getEnv = authOptions.getEnv || ((k) => process.env[k]);
  const configuredToken =
    authOptions.apiToken !== undefined
      ? String(authOptions.apiToken || "").trim()
      : String(
          getEnv("DIGITAL_STUDIO_API_TOKEN") ||
            getEnv("GARUDA_ADMIN_TOKEN") ||
            getEnv("ADMIN_API_TOKEN") ||
            ""
        ).trim();
  const nodeEnv =
    authOptions.nodeEnv !== undefined
      ? String(authOptions.nodeEnv || "")
      : String(getEnv("NODE_ENV") || "");
  return { configuredToken, nodeEnv };
}

function parseOptionalNumber(val) {
  if (val === undefined || val === null || String(val).trim() === "") return undefined;
  const num = Number(val);
  return Number.isFinite(num) ? num : undefined;
}

/**
 * Fail-closed auth middleware for mutating routes (POST generate, DELETE bundle).
 * - If a token is configured: strictly require matching Bearer token or x-api-key.
 * - If NO token is configured AND NODE_ENV === 'production': fail closed (503).
 * - If NO token is configured in non-production: allow local dev and flag header.
 */
function createMutatingAuthMiddleware(authOptions = {}) {
  return function requireStudioAuth(req, res, next) {
    const { configuredToken, nodeEnv } = resolveAuthConfig(authOptions);

    if (!configuredToken) {
      if (nodeEnv === "production") {
        return res.status(503).json({
          success: false,
          code: "AUTH_NOT_CONFIGURED",
          error:
            "Digital Product Studio mutating routes are locked (fail-closed) in production until DIGITAL_STUDIO_API_TOKEN is configured."
        });
      }
      res.setHeader("X-Digital-Studio-Auth", "dev-open");
      return next();
    }

    const presented = extractRequestToken(req);
    if (!presented || !timingSafeEqualString(presented, configuredToken)) {
      return res.status(401).json({
        success: false,
        code: "UNAUTHORIZED",
        error: "Valid API token required (Authorization: Bearer <token> or x-api-key)."
      });
    }

    res.setHeader("X-Digital-Studio-Auth", "verified");
    return next();
  };
}

function handleError(res, err) {
  if (err instanceof StudioError) {
    return res.status(err.statusCode).json({
      success: false,
      code: err.code,
      error: err.message
    });
  }
  console.error("[DigitalProductStudio Error]:", err.message);
  return res.status(500).json({
    success: false,
    code: "INTERNAL_ERROR",
    error: "Unexpected Digital Product Studio error."
  });
}

function createDigitalProductRouter(options = {}) {
  const router = express.Router();
  const service = options.service || createDigitalProductStudioService(options.serviceOptions);
  const requireAuth = createMutatingAuthMiddleware(options.authOptions);

  // GET /health
  router.get("/health", (req, res) => {
    const { configuredToken } = resolveAuthConfig(options.authOptions);
    const authTokenSet = Boolean(configuredToken);
    return res.json({
      success: true,
      studio: "GARUDA OS Digital Product Studio",
      version: service.version,
      mode: "zero-inventory-digital",
      authConfigured: authTokenSet,
      timestamp: new Date().toISOString()
    });
  });

  // GET /niches — Honest Trend & Niche Opportunity Scorer
  router.get("/niches", (req, res) => {
    try {
      const data = service.listNiches({
        sortBy: req.query.sortBy,
        order: req.query.order,
        search: req.query.search
      });
      return res.json({ success: true, data });
    } catch (err) {
      return handleError(res, err);
    }
  });

  // POST /niches/score — Evaluate a custom niche idea (pure calculation)
  router.post("/niches/score", (req, res) => {
    try {
      const data = service.evaluateCustomNiche(req.body || {});
      return res.json({ success: true, data });
    } catch (err) {
      return handleError(res, err);
    }
  });

  // GET /assets — Read-only scan of real local disk assets
  router.get("/assets", (req, res) => {
    try {
      const data = service.discoverLocalAssets({
        type: req.query.type || "all"
      });
      return res.json({ success: true, data });
    } catch (err) {
      return handleError(res, err);
    }
  });

  // GET /calculator — Quick query-param unit economics calculator
  router.get("/calculator", (req, res) => {
    try {
      const data = service.calculateUnitEconomics({
        priceInr: parseOptionalNumber(req.query.priceInr),
        priceUsd: parseOptionalNumber(req.query.priceUsd),
        fxRate: parseOptionalNumber(req.query.fxRate),
        refundRatePercent: parseOptionalNumber(req.query.refundRatePercent),
        adSpendPerMonthInr: parseOptionalNumber(req.query.adSpendPerMonthInr),
        creationCostInr: parseOptionalNumber(req.query.creationCostInr)
      });
      return res.json({ success: true, data });
    } catch (err) {
      return handleError(res, err);
    }
  });

  // POST /calculator — Detailed unit economics calculator
  router.post("/calculator", (req, res) => {
    try {
      const data = service.calculateUnitEconomics(req.body || {});
      return res.json({ success: true, data });
    } catch (err) {
      return handleError(res, err);
    }
  });

  // GET /bundles — List generated bundles
  router.get("/bundles", (req, res) => {
    try {
      const data = service.listBundles();
      return res.json({ success: true, data });
    } catch (err) {
      return handleError(res, err);
    }
  });

  // GET /bundles/:slug — Inspect a generated bundle and deliverables
  router.get("/bundles/:slug", (req, res) => {
    try {
      const data = service.getBundle(req.params.slug);
      return res.json({ success: true, data });
    } catch (err) {
      return handleError(res, err);
    }
  });

  // GET /bundles/:slug/files/:filename — Download/view one allowlisted deliverable file
  router.get("/bundles/:slug/files/:filename", (req, res) => {
    try {
      const file = service.getBundleFile(req.params.slug, req.params.filename);
      res.setHeader("Content-Type", file.contentType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (file.filename === "delivery-guide.html") {
        res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
      }
      return res.send(file.content);
    } catch (err) {
      return handleError(res, err);
    }
  });

  // POST /bundles/generate & POST /generate — Auth-gated bundle creation
  const handleGenerate = (req, res) => {
    try {
      const data = service.generateBundle(req.body || {});
      return res.status(201).json({ success: true, data });
    } catch (err) {
      return handleError(res, err);
    }
  };
  router.post("/bundles/generate", requireAuth, handleGenerate);
  router.post("/generate", requireAuth, handleGenerate);

  // DELETE /bundles/:slug — Auth-gated bundle deletion
  router.delete("/bundles/:slug", requireAuth, (req, res) => {
    try {
      const data = service.deleteBundle(req.params.slug);
      return res.json({ success: true, data });
    } catch (err) {
      return handleError(res, err);
    }
  });

  return router;
}

const defaultRouter = createDigitalProductRouter();
defaultRouter.createDigitalProductRouter = createDigitalProductRouter;
defaultRouter.createMutatingAuthMiddleware = createMutatingAuthMiddleware;

module.exports = defaultRouter;
