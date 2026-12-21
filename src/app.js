try { require("dotenv").config(); } catch (err) { console.warn("[auto-recovery] suppressed error in app.js:", String(err.message).slice(0,80)); }
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const path = require("path");

const fs = require("fs");

const app = express();

// ⚡ ULTRA-FAST HEALTH CHECK: Immediate sub-millisecond response for Render & uptime probes
// Must execute BEFORE rate-limiters, body-parsers, and auth middleware.
const healthResponse = (req, res) => {
  let database = "mongodb";
  try {
    const connectDB = require("./database/db");
    database = connectDB.isMongoConnected() ? "mongodb-connected" : "degraded";
  } catch (err) { /* silent check */ }
  if (database === "degraded") res.setHeader("Cache-Control", "no-store, must-revalidate");
  const isNeutral =
    process.env.MQR_NEUTRAL_MODE === "true" ||
    req.headers["x-neutral-mode"] === "1";
  res.json({
    success: true,
    service: isNeutral ? "Core API Service" : "Core API Service",
    status: database === "degraded" ? "degraded" : "healthy",
    database,
    timestamp: new Date().toISOString()
  });
};
app.get("/health", healthResponse);
app.get("/api/health", healthResponse);

// Security headers
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: false
}));

// Locked CORS — only GARUDA origins, expose X-Request-Id
const ALLOWED_ORIGINS = [
  "https://www.garudaos.in",
  "https://garudaos.in",
  "https://garuda-ai-v1.vercel.app",
  "https://garuda-ai-xfif.onrender.com",
  "http://localhost:3000",
  "http://localhost:5173",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:5173",
  "https://localhost",
  "capacitor://localhost"
];
const NEUTRAL_ORIGINS = [
  "http://localhost:3000",
  "http://localhost:5173",
  "http://127.0.0.1:3000",
  "http://127.0.0.1:5173",
  "https://localhost",
  "capacitor://localhost",
  ...String(process.env.MQR_ALLOWED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
];
app.use(cors((req, cb) => {
  const isNeutralReq =
    process.env.MQR_NEUTRAL_MODE === "true" ||
    (req.path && req.path.startsWith("/api/mqr"));
  const allowList = isNeutralReq ? NEUTRAL_ORIGINS : ALLOWED_ORIGINS;
  cb(null, {
    origin: function(origin, originCb) {
      if (!origin) return originCb(null, true);
      if (allowList.includes(origin)) return originCb(null, true);
      return originCb(null, false);
    },
    credentials: true,
    exposedHeaders: ["X-Request-Id"]
  });
}));

// Rate limiters
const globalLimiter = rateLimit({ windowMs: 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false });
const ttsLimiter = rateLimit({ windowMs: 60 * 1000, max: 15, standardHeaders: true, legacyHeaders: false, message: { success:false, message:"TTS rate limit exceeded (15/min)" }});
const webhookLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false });
app.use("/api/", globalLimiter);

app.use("/api/webhook", webhookLimiter, require("./routes/webhookRoutes"));
app.use(express.json({
  // Pawan sends compressed images/PDFs as base64 JSON. Keep this below the
  // Vercel rewrite payload ceiling while allowing useful design attachments.
  limit: "4mb",
  verify: (req, _res, buffer) => {
    req.rawBody = buffer.toString("utf8");
  }
}));
app.use(express.urlencoded({ limit: "1mb", extended: true }));


const distPath = path.join(__dirname, "..", "frontend", "dist");
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));
}
// Sacche Badshah / MQR multi-panel static serving (Payin plug-in link, Operator, Manager, Admin)
const mqrAppRoot = path.join(__dirname, "..", "garuda-mqr-app");
for (const dir of ["dist-payin", "dist-manager", "dist-admin", "dist"]) {
  const assetsDir = path.join(mqrAppRoot, dir, "assets");
  if (fs.existsSync(assetsDir)) {
    app.use("/assets", express.static(assetsDir, { maxAge: "1d", etag: true }));
  }
}
const mqrPanelPages = [
  { routes: ["/pay", "/pay.html"], file: path.join(mqrAppRoot, "dist-payin", "pay.html") },
  { routes: ["/manager", "/manager.html"], file: path.join(mqrAppRoot, "dist-manager", "manager.html") },
  { routes: ["/admin", "/admin.html"], file: path.join(mqrAppRoot, "dist-admin", "admin.html") },
  { routes: ["/operator", "/operator.html"], file: path.join(mqrAppRoot, "dist", "index.html") }
];
for (const entry of mqrPanelPages) {
  app.get(entry.routes, (req, res, next) => {
    if (fs.existsSync(entry.file)) return res.sendFile(entry.file);
    return next();
  });
}
app.use(express.static(path.join(__dirname, "..", "public")));
// Serve Niravi attachment artifacts under /data/proposals (read-only, Founder gated previews)
const proposalsDataPath = path.join(__dirname, "..", "data", "proposals");
if (fs.existsSync(proposalsDataPath)) {
  app.use("/data/proposals", express.static(proposalsDataPath, { maxAge: "1d", etag: true }));
}
// GARUDA Creative Studio — serve sovereign vector + local 2.5D MP4 artifacts (website-first delivery)
const creativeAssetsPath = path.join(__dirname, "..", "data", "creative-assets");
if (!fs.existsSync(creativeAssetsPath)) { try { fs.mkdirSync(creativeAssetsPath, { recursive: true }); } catch (err) { console.warn("[auto-recovery] suppressed error in app.js:", String(err.message).slice(0,80)); } }
app.use("/data/creative-assets", express.static(creativeAssetsPath, { maxAge: "1d", etag: true }));
app.use("/assets/creative", express.static(creativeAssetsPath, { maxAge: "1d", etag: true }));
app.use(require("./middleware/authContextMiddleware"));

app.get("/", (req, res) => {
  const distIndex = path.join(__dirname, "..", "frontend", "dist", "index.html");
  if (fs.existsSync(distIndex)) {
    return res.sendFile(distIndex);
  }
  res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

const safeRoute = (modPath, name = modPath) => {
  try {
    return require(modPath);
  } catch (err) {
    console.warn(`[GARUDA Route Warning] Optional module ${name} failed to load: ${err.message}`);
    const r = express.Router();
    r.all("*", (req, res) => res.status(503).json({ success: false, error: "Service temporarily unavailable", module: name }));
    return r;
  }
};

app.use("/api/mother", require("./routes/motherAgentRoutes"));
app.use("/api/intelligence", require("./routes/intelligenceRoutes"));
app.use("/api/founder-intelligence", require("./routes/founderIntelligenceRoutes"));
app.use("/api/missions", require("./routes/missionRoutes"));
app.use("/api/knowledge", require("./routes/knowledgeRoutes"));
app.use("/api/rag", require("./routes/ragRoutes"));
app.use("/api/dashboard", require("./routes/dashboardRoutes"));
app.use("/api/opportunities", require("./routes/opportunityRoutes"));
app.use("/api/insurance-leads", require("./routes/insuranceLeadRoutes"));
app.use("/api/revenue", require("./routes/revenueRoutes"));
app.use("/api/finance/quant", safeRoute("./routes/financeQuantRoutes", "/api/finance/quant"));
app.use("/api/income-goals", require("./routes/incomeGoalRoutes"));
app.use("/api/discovery", require("./routes/discoveryRoutes"));
app.use("/api/review-queue", require("./routes/permissionReviewRoutes"));
app.use("/api/capabilities", require("./routes/capabilityRoutes"));
app.use("/api/affiliate-pilot", require("./routes/affiliateRoutes"));
app.use("/api/public-chat", require("./routes/publicChatRoutes"));
app.use("/api/conversations", require("./routes/conversationRoutes"));
app.use("/api/track", safeRoute("./routes/trackingRoutes", "/api/track"));
// Retail Dukandaar Merchant Billing (Cement + Steel, GST verify, Voice, OCR, STT)
app.use("/api/merchant-billing", require("./routes/billingRoutes"));
// Backward-compatibility router dispatch for legacy merchant endpoints under /api/billing
app.use("/api/billing", (req, res, next) => {
  if (["/voice", "/stt", "/tts", "/gst-verify", "/sync", "/ocr", "/register-device"].some((p) => req.path.startsWith(p))) {
    return require("./routes/billingRoutes")(req, res, next);
  }
  next();
});
// GARUDA Core SaaS Subscription, Metering & API Keys
app.use("/api/billing", require("./routes/saasBillingRoutes"));
// GARUDA Multi-Tenant Workspaces, Seats & Team Invitations
app.use("/api/tenants", require("./routes/tenantRoutes"));
// GARUDA Offline-First Installment Automation Engine (Kist OS)
app.use("/api/installment", require("./routes/installmentRoutes"));
app.get("/kist", (req, res) => res.redirect("/apps/kist/"));
// GARUDA Sovereign Payment Orchestration & Treasury Infrastructure (V2.0)
app.use("/api/fintech", require("./routes/fintechOrchestrationRoutes"));
// GARUDA Commercial Trading Platform (CTP-01: Bot Studio, Signal Intelligence, Auto Execute)
app.use("/api/trading", require("./routes/commercialTradingRoutes"));
// GARUDA Broker Callbacks & Status (Motilal Oswal moAPI)
app.use("/api/broker", safeRoute("./routes/brokerRoutes", "/api/broker"));
// GARUDA Merchant Operations Terminal API (Legal Eligibility, BSA Sec 63 Evidence & Growth Attribution)
app.use("/api/merchant", require("./routes/merchantOpsRoutes"));
// GARUDA Dynamic MQR + Anti-Freeze Transaction Management System
app.use("/api/mqr", require("./routes/mqrRoutes"));
// GARUDA Live Constituency Intelligence War Room & Commercial Command
app.use("/api/war-room", require("./routes/warRoomRoutes"));

app.use("/api/proposals", require("./routes/proposalRoutes"));
app.use("/api/acquisition", require("./routes/acquisitionRoutes"));
// Cross-Universe Growth Command API (mounted BEFORE legacy /api router so explicit routes win)
app.use("/api/growth", require("./routes/growthCommandRoutes"));
app.use("/api/marketing-os", require("./routes/marketingOsRoutes"));
// Repository Intelligence Engine — GARUDA's self-understanding layer
app.use("/api/repo-intel", require("./routes/repositoryIntelRoutes"));
app.use("/api/engineering", require("./routes/engineeringPipelineRoutes"));
app.use("/api/creative", require("./routes/creativeRoutes"));
app.use("/api/investor", require("./routes/investorPresentationRoutes"));
app.use("/api", require("./routes/growthCreativeRoutes"));
app.use("/api/bot-verse", require("./routes/botVerseRoutes"));
app.use("/api/auth", (req, res) => require("../api/auth")(req, res));
app.use("/api/customer", (req, res) => require("../api/customer")(req, res));
// GARUDA CyberShield™ Sovereign Anti-Troll Defense & Forensic Evidence API
app.use("/api/cybershield", require("./routes/cybershieldRoutes"));
app.use("/api/gci/defense", require("./routes/gciDefenseRoutes"));
// GARUDA Autonomous Revenue Hunter — Cloud Continuous Software Hunting & Outreach
app.use("/api/revenue-hunter", require("./routes/revenueHunterRoutes"));
// GARUDA Autonomous Social Content Operations & Peak-Time Intelligence Engine
app.use("/api/content", require("./routes/contentOperationsRoutes"));

// GARUDA Founder 24/7 Sovereign Mobile Gateway & Cloud Brain Sync
app.use("/api/founder/gateway", require("./routes/founderGatewayRoutes"));
app.use("/api/founder", (req, res, next) => {
  if (req.path.startsWith("/gateway")) {
    return require("./routes/founderGatewayRoutes")(req, res, next);
  }
  return require("../api/founder")(req, res);
});
app.use("/api/founder-command", (req, res) => require("../api/founder")(req, res));
app.use("/api/inbound", require("./routes/inboundRoutes"));
app.use("/api/project-scope", (req, res) => require("../api/project-scope")(req, res));
// GARUDA PAWAN Sovereign Autonomous Coding Agent
app.use("/api/pawan", require("./routes/astraRoutes"));
app.use("/api/astra", require("./routes/astraRoutes"));
// GARUDA Sovereign AI Starter Kit & Boilerplate Store API
app.use("/api/boilerplate", require("./routes/boilerplateRoutes"));
// GARUDA API Marketplace — RapidAPI triage/whatsapp bundle ($9/$19)
app.use("/api/marketplace", require("./routes/marketplaceRoutes"));
// GARUDA Scout & Public Payment Link API (/api/scout/payment/:ref)
app.use("/api/scout", safeRoute("./routes/scoutRoutes", "/api/scout"));
// GARUDA OS Direct Meta Cloud API WhatsApp Campaign & Live Delivery Report Dashboard
app.use("/api/whatsapp-campaigns", safeRoute("./routes/whatsappCampaignRoutes", "/api/whatsapp-campaigns"));
app.get(["/wa-campaigns", "/wa-campaigns.html"], (_req, res, next) => {
  const waDashFile = path.join(__dirname, "..", "frontend", "public", "wa-campaigns.html");
  if (fs.existsSync(waDashFile)) return res.sendFile(waDashFile);
  return next();
});
// GARUDA OS Zero-Inventory Digital Product Pack & Zero-Ad Trend Hunter Studio
app.use("/api/digital-studio", safeRoute("./routes/digitalProductRoutes", "/api/digital-studio"));
app.get(["/digital-studio", "/digital-studio.html"], (_req, res, next) => {
  const studioFile = path.join(__dirname, "..", "frontend", "public", "digital-studio.html");
  if (fs.existsSync(studioFile)) return res.sendFile(studioFile);
  return next();
});
// GARUDA Autonomous — single pane status + trigger (no daily manual)
  app.use("/api/autonomous", require("./routes/autonomousRoutes"));
  // GARUDA AEGIS — Autonomous External AI Agent Evaluation System
  app.use("/api/aegis", safeRoute("./routes/aegisRoutes", "/api/aegis"));
  app.use("/api/feedback", (req, res) => require("./routes/feedbackDashboardRoute")(req, res));
  app.use("/api/brain", (req, res) => require("./routes/garudaBrainRoute")(req, res));
  app.use("/api/site-audit", (req, res) => require("./routes/siteAuditRoute")(req, res));
  app.use("/api/scholar-chat", (req, res) => require("../api/scholar-chat")(req, res));

// 🎙️ Natural Indian Voice Speech Engine (Google Natural TTS stream) — rate-limited
app.get("/api/audio/tts", ttsLimiter, async (req, res) => {
  try {
    const text = (req.query.text || "").trim();
    const lang = req.query.lang || "hi";
    if (!text) return res.status(400).send("Text is required");
    const safeText = text.slice(0, 200);
    const googleUrl = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(safeText)}&tl=${lang}&client=tw-ob`;
    const response = await fetch(googleUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
      }
    });
    if (!response.ok) {
      return res.status(502).send("Upstream voice generation failed");
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    res.set({
      "Content-Type": "audio/mpeg",
      "Content-Length": buffer.length,
      "Cache-Control": "public, max-age=86400"
    });
    res.send(buffer);
  } catch (err) {
    res.status(500).send(err.message);
  }
});

const telegramBotService = require("./services/telegramBotService");
const abslKnowledgeService = require("./services/abslKnowledgeService");
const abslKnowledgeSeedService = require("./services/abslKnowledgeSeedService");
// Note: Revenue Operating Cycle workers boot via server.js only when MongoDB connection is verified.

// Overnight Serper Hunters API endpoints (execution managed via server.js / manual API)
try {
  const overnight = require("./workers/overnightSerperHuntersWorker");
  const appRef = app;
  appRef.get("/api/hunters/overnight/status", (req, res) => res.json({ success: true, ...overnight.getOvernightStatus() }));
  appRef.post("/api/hunters/overnight/start", (req, res) => {
    const r = overnight.startOvernightLoop();
    res.json({ success: true, ...r, status: overnight.getOvernightStatus() });
  });
  appRef.post("/api/hunters/overnight/stop", (req, res) => {
    overnight.stopOvernightLoop();
    res.json({ success: true, stopped: true, status: overnight.getOvernightStatus() });
  });
} catch (e) {
  console.log("[Overnight] routes setup skipped", String(e.message).slice(0, 100));
}

app.get("/api/telegram", async (req, res) => {
  try {
    if (req.query.url) {
      // Founder-only: require founder key to prevent anon webhook hijack
      const founderCheck = require("./services/authContextService").verifyFounderCredentials(req);
      if (!founderCheck.isFounder) return res.status(403).json({ ok:false, error:"Founder approval required to set webhook" });
      const result = await telegramBotService.setWebhook(req.query.url);
      return res.json({ ok: true, result });
    }
    const info = await telegramBotService.getWebhookInfo();
    return res.json({ ok: true, configured: telegramBotService.isConfigured(), webhook: info });
  } catch (error) {
    return res.status(500).json({ ok: false, error: String(error && error.message ? error.message : error) });
  }
});

// Knowledge status + governed one-time seed for the insurance Q&A worker.
app.get("/api/telegram/knowledge", async (req, res) => {
  try {
    const stats = abslKnowledgeService.knowledgeStats();
    const totalChunks = await abslKnowledgeSeedService.countKnowledge().catch(() => 0);
    const absliChunks = await abslKnowledgeSeedService.countByCategory("ABSLI").catch(() => 0);
    return res.json({
      ok: true,
      stats,
      mongoKnowledgeTotal: totalChunks,
      mongoAbsliChunks: absliChunks,
      deployedSource: absliChunks > 0 ? "mongo_knowledge" : "file_fallback"
    });
  } catch (error) {
    return res.status(500).json({ ok: false, error: String(error && error.message ? error.message : error) });
  }
});

app.post("/api/telegram/knowledge/seed", async (req, res) => {
  try {
    const dryRun = req.query.dryRun === "true";
    const { isVerifiedFounderRequest } = require("./middleware/founderAuthHelper");
    if (!dryRun && !(await isVerifiedFounderRequest(req))) {
      return res.status(403).json({ ok: false, error: "Verified Platform Founder authentication required for non-dry-run knowledge seed" });
    }
    const result = await abslKnowledgeSeedService.seedAbslKnowledge({ dryRun });
    return res.json({ ok: true, data: result });
  } catch (error) {
    return res.status(500).json({ ok: false, error: String(error && error.message ? error.message : error) });
  }
});

app.post("/api/telegram", (req, res) => {
  // Immediately acknowledge Telegram within 50ms to eliminate read timeouts and duplicate message retries
  res.status(200).json({ ok: true });

  setImmediate(async () => {
    try {
      await telegramBotService.handleUpdate(req.body || {});
    } catch (error) {
      console.error("[Telegram Webhook Async Error]:", error && error.message ? error.message : error);
    }
  });
});

// 24/7 Radar Monitoring Status Endpoint
app.get("/api/radar/status", (req, res) => {
  if (process.env.MQR_NEUTRAL_MODE === "true") {
    return res.status(404).json({ success: false, message: `API not found: GET ${req.path}`, status: 404 });
  }
  const logFile = path.join(__dirname, "..", "data", "reply_audit_log.json");
  let auditCount = 0;
  if (fs.existsSync(logFile)) {
    try { auditCount = JSON.parse(fs.readFileSync(logFile, "utf8")).length; } catch {}
  }
  return res.json({
    status: "active",
    auditedCount: auditCount,
    timestamp: new Date().toISOString()
  });
});

// Ensure /api 404 always returns JSON (never HTML <!DOCTYPE) — prevents frontend Unexpected token '<'
app.use("/api", (req, res) => res.status(404).json({ success:false, message:`API not found: ${req.method} ${req.path}`, status:404 }));
// Global error handler — for /api always JSON, never HTML
app.use((err, req, res, _next) => {
  if (req.path && req.path.startsWith("/api")) {
    const msg = String(err.message || err).slice(0,600).replace(/</g,'');
    return res.status(err.status || 500).json({ success:false, message: msg, status: err.status||500, error: msg });
  }
  // non-API errors fall through to SPA
  return res.status(500).send(err.message || "Internal error");
});

// SPA catch-all fallback for client-side routing (e.g. /experience, /investor, /command-center)
app.use((req, res, next) => {
  if (req.method !== "GET" || req.path.startsWith("/api") || req.path.startsWith("/webhook")) {
    return next();
  }
  const distIndex = path.join(__dirname, "..", "frontend", "dist", "index.html");
  if (fs.existsSync(distIndex)) {
    return res.sendFile(distIndex);
  }
  return res.sendFile(path.join(__dirname, "..", "public", "index.html"));
});

module.exports = app;
