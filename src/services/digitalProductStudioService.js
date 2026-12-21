"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const REPO_ROOT = path.resolve(__dirname, "..", "..");
const DEFAULT_BUNDLES_ROOT = path.join(REPO_ROOT, "data", "digital-products");
const DEFAULT_ASSET_DIRS = [
  { key: "raipur-posters", dir: path.join(REPO_ROOT, "data", "raipur-posters") },
  { key: "videos", dir: path.join(REPO_ROOT, "data", "videos") }
];

const OFFICIAL_EMAIL = "praveen@garudaos.in";
const OFFICIAL_PORTAL = "https://www.garudaos.in";
const STUDIO_VERSION = "1.0.0";

const ALLOWED_BUNDLE_FILES = new Set([
  "manifest.json",
  "listing-copy.md",
  "seo-tags.json",
  "delivery-guide.html",
  "README.txt"
]);

const ASSET_MIME_MAP = {
  ".jpg": { mime: "image/jpeg", category: "image" },
  ".jpeg": { mime: "image/jpeg", category: "image" },
  ".png": { mime: "image/png", category: "image" },
  ".webp": { mime: "image/webp", category: "image" },
  ".gif": { mime: "image/gif", category: "image" },
  ".svg": { mime: "image/svg+xml", category: "image" },
  ".mp4": { mime: "video/mp4", category: "video" },
  ".mov": { mime: "video/quicktime", category: "video" },
  ".webm": { mime: "video/webm", category: "video" },
  ".pdf": { mime: "application/pdf", category: "document" },
  ".zip": { mime: "application/zip", category: "archive" }
};

const SCORING_WEIGHTS = Object.freeze({
  demandFit: 0.25,
  repeatability: 0.20,
  zeroRtoScore: 0.20,
  lowCompetitionEdge: 0.20, // 100 - competitionPressure
  easeOfCreation: 0.15      // 100 - creationEffort
});

/**
 * Curated heuristic niche catalog.
 * IMPORTANT: All scores are transparent [ESTIMATE] heuristics, NOT live sales data.
 */
const CURATED_NICHES = Object.freeze([
  {
    id: "whatsapp-business-templates",
    name: "WhatsApp Business Broadcast & Follow-Up Templates",
    category: "B2B Messaging",
    summary: "Ready-to-paste sales, follow-up, appointment reminder, and payment recovery scripts for Indian SMBs.",
    targetAudience: "Clinics, real estate brokers, coaching centers, D2C founders, salons",
    hookAngle: "Stop losing warm inquiries to slow or robotic replies — plug in proven WhatsApp sequences in 10 minutes.",
    demandFit: 92,
    repeatability: 90,
    competitionPressure: 52,
    creationEffort: 24,
    zeroRtoScore: 100,
    priceBandInr: { min: 199, recommended: 499, max: 1499 },
    priceBandUsd: { min: 5, recommended: 12, max: 29 },
    recommendedPlatforms: ["razorpay", "gumroad"],
    deliverableIdeas: [
      "50 Hinglish + English broadcast scripts",
      "7-day lead follow-up cadence sheet",
      "Objection handling reply bank",
      "Payment reminder & review request templates"
    ],
    suggestedTags: ["whatsapp templates", "sales scripts", "smb toolkit", "lead followup", "india business"]
  },
  {
    id: "clinic-gym-restaurant-social-kits",
    name: "Local Business Social Media Kits (Clinic / Gym / Restaurant)",
    category: "Creative Templates",
    summary: "Editable poster packs, reel cover templates, offer banners, and 30-day caption calendars for local brands.",
    targetAudience: "Dental clinics, fitness studios, cafes, cloud kitchens, boutiques",
    hookAngle: "Replace ₹15,000/month retainer guesswork with a ready-to-post 30-day brand pack.",
    demandFit: 89,
    repeatability: 86,
    competitionPressure: 58,
    creationEffort: 34,
    zeroRtoScore: 100,
    priceBandInr: { min: 299, recommended: 699, max: 1999 },
    priceBandUsd: { min: 7, recommended: 15, max: 39 },
    recommendedPlatforms: ["razorpay", "etsy", "gumroad"],
    deliverableIdeas: [
      "30 square social media poster creatives",
      "10 story / reel cover templates",
      "30-day caption & hashtag calendar",
      "Canva / editing quick-start guide"
    ],
    suggestedTags: ["social media kit", "clinic marketing", "gym posters", "cafe templates", "canva pack"]
  },
  {
    id: "cricket-sports-fan-kits",
    name: "Cricket & Sports Fan Engagement Kits",
    category: "Seasonal & Fan Media",
    summary: "High-energy matchday posters, playing XI alerts, quiz cards, and super-fan club graphics for sports communities.",
    targetAudience: "Sports cafes, fantasy league admins, Telegram/WhatsApp fan channels, local academies",
    hookAngle: "Turn every matchday into a crowded cafe or viral fan thread with broadcast-grade visual drops.",
    demandFit: 88,
    repeatability: 82,
    competitionPressure: 44,
    creationEffort: 28,
    zeroRtoScore: 100,
    priceBandInr: { min: 199, recommended: 499, max: 1299 },
    priceBandUsd: { min: 5, recommended: 11, max: 25 },
    recommendedPlatforms: ["razorpay", "gumroad"],
    deliverableIdeas: [
      "Matchday pulse hero posters",
      "Cricket quiz & poll graphic cards",
      "Playing XI alert announcement cards",
      "Super-fan club promo kit & captions"
    ],
    suggestedTags: ["cricket posters", "matchday kit", "sports graphics", "fan club pack", "ipl creatives"]
  },
  {
    id: "gst-invoice-template-bundles",
    name: "GST Invoice & Small-Business Billing Bundles",
    category: "Finance & Ops",
    summary: "Clean Excel, Google Sheets, and printable GST invoice, quotation, receipt, and expense ledger templates.",
    targetAudience: "Freelancers, traders, hardware shops, consultants, small agencies",
    hookAngle: "Send crisp, compliant invoices and track overdue payments without paying monthly SaaS fees.",
    demandFit: 86,
    repeatability: 78,
    competitionPressure: 49,
    creationEffort: 26,
    zeroRtoScore: 100,
    priceBandInr: { min: 199, recommended: 399, max: 999 },
    priceBandUsd: { min: 5, recommended: 9, max: 19 },
    recommendedPlatforms: ["razorpay", "etsy", "gumroad"],
    deliverableIdeas: [
      "Auto-calculating GST invoice template (Sheets + Excel)",
      "Quotation & proforma invoice formats",
      "Monthly income vs expense tracker",
      "Client payment follow-up checklist"
    ],
    suggestedTags: ["gst invoice", "billing template", "excel invoice", "freelancer finance", "india gst"]
  },
  {
    id: "indian-festival-wedding-packs",
    name: "Indian Festivals & Wedding Invites Pack",
    category: "Events & Culture",
    summary: "Digital e-invites, save-the-date cards, Diwali/Eid/Holi greeting packs, and family itinerary flyers.",
    targetAudience: "Families, wedding planners, event vendors, small retail brands running festive offers",
    hookAngle: "Launch royal digital invites and festive wishes in minutes — zero printing delay, zero shipping.",
    demandFit: 90,
    repeatability: 74,
    competitionPressure: 64,
    creationEffort: 38,
    zeroRtoScore: 100,
    priceBandInr: { min: 249, recommended: 599, max: 1799 },
    priceBandUsd: { min: 6, recommended: 14, max: 35 },
    recommendedPlatforms: ["etsy", "razorpay", "gumroad"],
    deliverableIdeas: [
      "Multi-event wedding invite suite (Haldi, Sangeet, Reception)",
      "Festive offer banner templates (Diwali, Holi, Eid, Navratri)",
      "WhatsApp-ready vertical invitation cards",
      "Font & color palette guide"
    ],
    suggestedTags: ["wedding invite", "indian e-invite", "festival pack", "diwali banners", "digital card"]
  },
  {
    id: "notion-sheets-trackers",
    name: "Notion & Google Sheets Operations Trackers",
    category: "Productivity Systems",
    summary: "Plug-and-play client CRMs, content calendars, habit trackers, and solo-founder operating dashboards.",
    targetAudience: "Founders, creators, students, project managers, consultants",
    hookAngle: "Replace scattered notes and missed deadlines with a single clean command dashboard.",
    demandFit: 84,
    repeatability: 88,
    competitionPressure: 62,
    creationEffort: 36,
    zeroRtoScore: 100,
    priceBandInr: { min: 299, recommended: 699, max: 1999 },
    priceBandUsd: { min: 7, recommended: 17, max: 39 },
    recommendedPlatforms: ["gumroad", "etsy", "razorpay"],
    deliverableIdeas: [
      "Client CRM & deal pipeline dashboard",
      "90-day content calendar & KPI tracker",
      "Income/expense cashflow sheet",
      "Video/PDF quick setup walkthrough"
    ],
    suggestedTags: ["notion template", "google sheets", "crm tracker", "founder dashboard", "productivity"]
  },
  {
    id: "resume-ats-career-packs",
    name: "Resume & ATS Career Acceleration Packs",
    category: "Career & Education",
    summary: "ATS-friendly resume layouts, cover letter frameworks, LinkedIn profile checklists, and interview Q&A guides.",
    targetAudience: "Freshers, software engineers, sales professionals, career switchers",
    hookAngle: "Stop getting silently filtered by ATS bots — upgrade your resume formatting and impact bullets today.",
    demandFit: 85,
    repeatability: 70,
    competitionPressure: 71,
    creationEffort: 22,
    zeroRtoScore: 100,
    priceBandInr: { min: 149, recommended: 349, max: 899 },
    priceBandUsd: { min: 4, recommended: 9, max: 19 },
    recommendedPlatforms: ["etsy", "gumroad", "razorpay"],
    deliverableIdeas: [
      "5 clean ATS-safe resume templates",
      "100+ measurable action bullet examples",
      "Cover letter & cold-recruiter DM templates",
      "Interview prep checklist"
    ],
    suggestedTags: ["ats resume", "career pack", "resume template", "interview guide", "job search"]
  },
  {
    id: "digital-agency-proposal-kits",
    name: "Freelancer & Agency Proposal + Pitch Kits",
    category: "B2B Sales Enablement",
    summary: "Executive proposal decks, SOW agreements, onboarding forms, and pricing calculator sheets for agencies.",
    targetAudience: "Web designers, digital marketers, automation agencies, freelancers",
    hookAngle: "Win higher-ticket retainers by sending sharp, structured proposals instead of messy PDF quotes.",
    demandFit: 80,
    repeatability: 84,
    competitionPressure: 46,
    creationEffort: 35,
    zeroRtoScore: 100,
    priceBandInr: { min: 499, recommended: 999, max: 2499 },
    priceBandUsd: { min: 12, recommended: 24, max: 49 },
    recommendedPlatforms: ["gumroad", "razorpay"],
    deliverableIdeas: [
      "Executive proposal deck structure",
      "Scope of Work (SOW) & milestone template",
      "Client onboarding questionnaire",
      "Tiered pricing sheet (Starter / Pro / Retainer)"
    ],
    suggestedTags: ["agency proposal", "pitch deck", "freelancer kit", "sow template", "b2b sales"]
  }
]);

class StudioError extends Error {
  constructor(message, statusCode = 400, code = "STUDIO_ERROR") {
    super(message);
    this.name = "StudioError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function clamp(n, min, max) {
  const num = Number(n);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, num));
}

function formatBytes(bytes) {
  const b = Number(bytes) || 0;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  return `${(b / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function sha256File(filePath) {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  const buf = Buffer.alloc(64 * 1024);
  try {
    let bytesRead;
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizePhoneAndEmailLeaks(text) {
  // Guardrail: Ensure no accidental personal phone leak enters generated collateral.
  return String(text ?? "").replace(/(?:\+?91[\s-]?)?90987[\s-]?50362/g, "[REDACTED]");
}

/**
 * Strictly validates and sanitizes a bundle slug to prevent path traversal.
 * Rejects '..', slashes, null bytes, encoded traversal, leading dots, and empty values.
 */
function sanitizeSlug(rawSlug) {
  if (typeof rawSlug !== "string") {
    throw new StudioError("Slug must be a non-empty string.", 400, "INVALID_SLUG");
  }
  const trimmed = rawSlug.trim();
  if (!trimmed) {
    throw new StudioError("Slug cannot be empty.", 400, "INVALID_SLUG");
  }
  if (
    trimmed.includes("\0") ||
    trimmed.includes("..") ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    /%2e/i.test(trimmed) ||
    /%2f/i.test(trimmed) ||
    /%5c/i.test(trimmed) ||
    trimmed.startsWith(".")
  ) {
    throw new StudioError(
      "Invalid slug: path traversal characters are strictly forbidden.",
      400,
      "PATH_TRAVERSAL_BLOCKED"
    );
  }

  const normalized = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);

  if (!normalized || normalized.length < 2) {
    throw new StudioError(
      "Slug must contain at least 2 alphanumeric characters.",
      400,
      "INVALID_SLUG"
    );
  }
  return normalized;
}

function ensureInsideRoot(targetPath, rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  const rootWithSep = resolvedRoot.endsWith(path.sep) ? resolvedRoot : resolvedRoot + path.sep;
  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(rootWithSep)) {
    throw new StudioError("Resolved path escapes allowed directory.", 400, "PATH_TRAVERSAL_BLOCKED");
  }
  return resolvedTarget;
}

function ensureRealPathInsideRoot(targetPath, rootDir) {
  const resolvedTarget = ensureInsideRoot(targetPath, rootDir);
  if (fs.existsSync(resolvedTarget) && fs.existsSync(rootDir)) {
    const lstat = fs.lstatSync(resolvedTarget);
    if (lstat.isSymbolicLink()) {
      throw new StudioError("Symbolic links are not permitted in bundle/asset paths.", 400, "PATH_TRAVERSAL_BLOCKED");
    }
    const realRoot = fs.realpathSync(rootDir);
    const realTarget = fs.realpathSync(resolvedTarget);
    const realRootWithSep = realRoot.endsWith(path.sep) ? realRoot : realRoot + path.sep;
    if (realTarget !== realRoot && !realTarget.startsWith(realRootWithSep)) {
      throw new StudioError("Resolved real path escapes allowed directory.", 400, "PATH_TRAVERSAL_BLOCKED");
    }
  }
  return resolvedTarget;
}

function parseFinite(val, fallback) {
  if (val === undefined || val === null || val === "") return fallback;
  const num = Number(val);
  return Number.isFinite(num) ? num : fallback;
}

function computeNicheScore(niche) {
  const demandFit = clamp(niche.demandFit, 0, 100);
  const repeatability = clamp(niche.repeatability, 0, 100);
  const competitionPressure = clamp(niche.competitionPressure, 0, 100);
  const creationEffort = clamp(niche.creationEffort, 0, 100);
  const zeroRtoScore = clamp(niche.zeroRtoScore ?? 100, 0, 100);

  const lowCompetitionEdge = 100 - competitionPressure;
  const easeOfCreation = 100 - creationEffort;

  const compositeScore = round2(
    demandFit * SCORING_WEIGHTS.demandFit +
    repeatability * SCORING_WEIGHTS.repeatability +
    zeroRtoScore * SCORING_WEIGHTS.zeroRtoScore +
    lowCompetitionEdge * SCORING_WEIGHTS.lowCompetitionEdge +
    easeOfCreation * SCORING_WEIGHTS.easeOfCreation
  );

  let tier = "Watchlist";
  if (compositeScore >= 80) tier = "Priority Launch";
  else if (compositeScore >= 72) tier = "Strong Candidate";

  return {
    ...niche,
    demandFit,
    repeatability,
    competitionPressure,
    creationEffort,
    zeroRtoScore,
    lowCompetitionEdge,
    easeOfCreation,
    compositeScore,
    tier,
    estimateLabel: "[ESTIMATE]",
    dataSource: "curated_heuristic_model_v1"
  };
}

function buildSku(slug) {
  const shortHash = crypto.createHash("sha256").update(slug).digest("hex").slice(0, 6).toUpperCase();
  return `GOS-DP-${shortHash}`;
}

function buildEtsyTags(rawTags, fallbackName) {
  const candidates = Array.isArray(rawTags) ? rawTags : [];
  const base = candidates
    .map((t) => String(t || "").trim().toLowerCase().replace(/[^a-z0-9 ]+/g, "").replace(/\s+/g, " ").trim())
    .filter((t) => t.length >= 2)
    .map((t) => t.slice(0, 20).trim());

  const extras = [
    String(fallbackName || "").toLowerCase().replace(/[^a-z0-9 ]+/g, "").slice(0, 20).trim(),
    "instant download",
    "digital bundle",
    "zero shipping",
    "ready to use kit",
    "printable template",
    "digital product"
  ];

  const unique = [];
  for (const tag of [...base, ...extras]) {
    if (tag && !unique.includes(tag)) {
      unique.push(tag.slice(0, 20).trim());
    }
    if (unique.length === 13) break;
  }
  return unique;
}

function createDigitalProductStudioService(options = {}) {
  const bundlesRoot = path.resolve(options.bundlesRoot || DEFAULT_BUNDLES_ROOT);
  const assetDirs = (options.assetDirs || DEFAULT_ASSET_DIRS).map((entry) => ({
    key: String(entry.key),
    dir: path.resolve(entry.dir)
  }));

  function resolveBundleDir(rawSlug) {
    const slug = sanitizeSlug(rawSlug);
    const dir = ensureInsideRoot(path.join(bundlesRoot, slug), bundlesRoot);
    return { slug, dir };
  }

  /**
   * 1. Honest Trend & Niche Opportunity Scorer
   */
  function listNiches(query = {}) {
    const sortBy = String(query.sortBy || "compositeScore");
    const order = String(query.order || "desc").toLowerCase() === "asc" ? 1 : -1;
    const search = String(query.search || "").trim().toLowerCase();

    const allowedSorts = new Set([
      "compositeScore",
      "demandFit",
      "repeatability",
      "competitionPressure",
      "creationEffort",
      "zeroRtoScore",
      "recommendedPriceInr"
    ]);
    const sortKey = allowedSorts.has(sortBy) ? sortBy : "compositeScore";

    let items = CURATED_NICHES.map(computeNicheScore);

    if (search) {
      items = items.filter((item) => {
        const hay = `${item.name} ${item.category} ${item.summary} ${item.targetAudience} ${(item.suggestedTags || []).join(" ")}`.toLowerCase();
        return hay.includes(search);
      });
    }

    items.sort((a, b) => {
      const av = sortKey === "recommendedPriceInr" ? a.priceBandInr.recommended : a[sortKey];
      const bv = sortKey === "recommendedPriceInr" ? b.priceBandInr.recommended : b[sortKey];
      return (av - bv) * order;
    });

    return {
      label: "[ESTIMATE]",
      disclaimer:
        "All niche scores and price bands are transparent heuristic estimates ([ESTIMATE]) for directional prioritization only — NOT live marketplace sales, revenue, or guaranteed earnings.",
      methodology: {
        weights: SCORING_WEIGHTS,
        formula:
          "compositeScore = (demandFit * 0.25) + (repeatability * 0.20) + (zeroRtoScore * 0.20) + ((100 - competitionPressure) * 0.20) + ((100 - creationEffort) * 0.15)"
      },
      total: items.length,
      sortBy: sortKey,
      order: order === 1 ? "asc" : "desc",
      niches: items
    };
  }

  function evaluateCustomNiche(input = {}) {
    if (!input || typeof input !== "object") {
      throw new StudioError("Request body must be an object.", 400, "INVALID_INPUT");
    }
    const name = String(input.name || "").trim();
    if (name.length < 2) {
      throw new StudioError("Custom niche name must be at least 2 characters.", 400, "INVALID_INPUT");
    }
    const scored = computeNicheScore({
      id: sanitizeSlug(input.id || name),
      name,
      category: String(input.category || "Custom Digital Niche").trim(),
      summary: String(input.summary || "Custom user-evaluated zero-inventory digital product concept.").trim(),
      targetAudience: String(input.targetAudience || "Digital buyers").trim(),
      hookAngle: String(input.hookAngle || "Instant-download digital asset solving a specific workflow problem.").trim(),
      demandFit: input.demandFit ?? 70,
      repeatability: input.repeatability ?? 70,
      competitionPressure: input.competitionPressure ?? 50,
      creationEffort: input.creationEffort ?? 40,
      zeroRtoScore: input.zeroRtoScore ?? 100,
      priceBandInr: {
        min: clamp(input.priceMinInr ?? 199, 1, 1000000),
        recommended: clamp(input.priceRecommendedInr ?? 499, 1, 1000000),
        max: clamp(input.priceMaxInr ?? 1499, 1, 1000000)
      },
      priceBandUsd: {
        min: clamp(input.priceMinUsd ?? 5, 1, 50000),
        recommended: clamp(input.priceRecommendedUsd ?? 12, 1, 50000),
        max: clamp(input.priceMaxUsd ?? 29, 1, 50000)
      },
      recommendedPlatforms: ["razorpay", "gumroad", "etsy"],
      deliverableIdeas: [],
      suggestedTags: []
    });

    return {
      label: "[ESTIMATE]",
      disclaimer: "Heuristic evaluation score only ([ESTIMATE]) — not a sales or revenue forecast.",
      methodology: { weights: SCORING_WEIGHTS },
      niche: scored
    };
  }

  /**
   * 2. Existing Local Asset Discovery (strictly read-only)
   */
  function discoverLocalAssets(filter = {}) {
    const typeFilter = String(filter.type || "all").toLowerCase();
    const assets = [];
    const warnings = [];

    for (const source of assetDirs) {
      if (!fs.existsSync(source.dir)) {
        warnings.push(`Asset directory not found: ${source.key}`);
        continue;
      }

      let entries;
      try {
        entries = fs.readdirSync(source.dir, { withFileTypes: true });
      } catch (err) {
        warnings.push(`Unable to read asset directory ${source.key}: ${err.message}`);
        continue;
      }

      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const ext = path.extname(entry.name).toLowerCase();
        const meta = ASSET_MIME_MAP[ext];
        if (!meta) continue;
        if (typeFilter !== "all" && meta.category !== typeFilter) continue;

        const fullPath = ensureInsideRoot(path.join(source.dir, entry.name), source.dir);
        try {
          const stat = fs.statSync(fullPath);
          const assetId = `${source.key}/${entry.name}`;
          assets.push({
            assetId,
            sourceKey: source.key,
            fileName: entry.name,
            relativePath: `data/${source.key}/${entry.name}`,
            extension: ext,
            mimeType: meta.mime,
            category: meta.category,
            sizeBytes: stat.size,
            sizeFormatted: formatBytes(stat.size),
            modifiedAt: stat.mtime.toISOString(),
            sha256: sha256File(fullPath),
            readOnly: true
          });
        } catch (err) {
          warnings.push(`Failed to inspect asset ${source.key}/${entry.name}: ${err.message}`);
        }
      }
    }

    assets.sort((a, b) => a.assetId.localeCompare(b.assetId));

    return {
      readOnly: true,
      scannedSources: assetDirs.map((s) => s.key),
      total: assets.length,
      totalBytes: assets.reduce((sum, a) => sum + a.sizeBytes, 0),
      totalSizeFormatted: formatBytes(assets.reduce((sum, a) => sum + a.sizeBytes, 0)),
      warnings,
      assets
    };
  }

  function resolveSelectedAssets(assetIds = []) {
    if (!Array.isArray(assetIds) || assetIds.length === 0) return [];
    const sourceMap = new Map(assetDirs.map((s) => [s.key, s.dir]));
    const resolved = [];
    const seen = new Set();

    for (const rawId of assetIds) {
      if (typeof rawId !== "string") {
        throw new StudioError("Each assetId must be a string.", 400, "INVALID_ASSET_ID");
      }
      const id = rawId.trim().replace(/\\/g, "/");
      if (
        !id ||
        id.includes("\0") ||
        id.includes("..") ||
        id.startsWith("/") ||
        /%2e/i.test(id)
      ) {
        throw new StudioError(
          `Invalid assetId (path traversal blocked): ${rawId}`,
          400,
          "PATH_TRAVERSAL_BLOCKED"
        );
      }

      const slashIdx = id.indexOf("/");
      if (slashIdx <= 0 || slashIdx !== id.lastIndexOf("/")) {
        throw new StudioError(`Invalid assetId format: ${rawId}`, 400, "INVALID_ASSET_ID");
      }

      const sourceKey = id.slice(0, slashIdx);
      const fileName = id.slice(slashIdx + 1);
      const sourceDir = sourceMap.get(sourceKey);
      if (!sourceDir) {
        throw new StudioError(`Unknown asset source: ${sourceKey}`, 400, "UNKNOWN_ASSET_SOURCE");
      }

      const fullPath = ensureRealPathInsideRoot(path.join(sourceDir, fileName), sourceDir);
      if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
        throw new StudioError(`Asset not found: ${id}`, 404, "ASSET_NOT_FOUND");
      }

      const ext = path.extname(fileName).toLowerCase();
      const meta = ASSET_MIME_MAP[ext];
      if (!meta) {
        throw new StudioError(`Unsupported asset extension: ${ext}`, 400, "UNSUPPORTED_ASSET");
      }

      if (seen.has(id)) continue;
      seen.add(id);

      const stat = fs.statSync(fullPath);
      resolved.push({
        assetId: id,
        sourceKey,
        fileName,
        relativePath: `data/${sourceKey}/${fileName}`,
        extension: ext,
        mimeType: meta.mime,
        category: meta.category,
        sizeBytes: stat.size,
        sizeFormatted: formatBytes(stat.size),
        sha256: sha256File(fullPath),
        readOnlyReference: true
      });
    }

    return resolved;
  }

  /**
   * 3. Unit Economics & Pricing Calculator
   */
  function calculateUnitEconomics(input = {}) {
    const fxRate = clamp(parseFinite(input.fxRate, 84), 1, 500);
    const parsedPriceInr = parseFinite(input.priceInr, undefined);
    const parsedPriceUsd = parseFinite(input.priceUsd, undefined);
    const priceInr = clamp(
      parsedPriceInr !== undefined
        ? parsedPriceInr
        : parsedPriceUsd !== undefined
          ? parsedPriceUsd * fxRate
          : 499,
      1,
      1000000
    );
    const priceUsd = round2(
      parsedPriceUsd !== undefined ? clamp(parsedPriceUsd, 0.5, 50000) : priceInr / fxRate
    );
    const refundRatePercent = clamp(parseFinite(input.refundRatePercent, 0), 0, 50);
    const adSpendPerMonthInr = clamp(parseFinite(input.adSpendPerMonthInr, 0), 0, 10000000);
    const creationCostInr = clamp(parseFinite(input.creationCostInr, 0), 0, 10000000);

    const targetsInr = Array.isArray(input.monthlyTargetsInr) && input.monthlyTargetsInr.length > 0
      ? input.monthlyTargetsInr.map((v) => clamp(v, 1000, 100000000))
      : [25000, 50000, 100000];

    const platformDefs = [
      {
        id: "razorpay",
        name: "Razorpay Payment Page",
        region: "India (INR / UPI / Cards)",
        platformFeePercent: 2.0,
        gstOnPlatformFeePercent: 18.0, // 18% GST on the 2% fee => 2.36% effective
        processingFeePercent: 0,
        listingFeeUsd: 0,
        note: "~2% gateway fee + 18% GST on gateway fee (2.36% effective)"
      },
      {
        id: "gumroad",
        name: "Gumroad",
        region: "Global (USD / Cards)",
        platformFeePercent: 10.0,
        gstOnPlatformFeePercent: 0,
        processingFeePercent: 0,
        listingFeeUsd: 0,
        note: "~10% flat platform fee (excludes optional card processing/taxes if applicable)"
      },
      {
        id: "etsy",
        name: "Etsy Digital",
        region: "Global Marketplace (USD)",
        platformFeePercent: 6.5,
        gstOnPlatformFeePercent: 0,
        processingFeePercent: 3.0,
        listingFeeUsd: 0.20,
        note: "~6.5% transaction fee + ~3% processing + $0.20 listing fee per sale"
      }
    ];

    const platforms = platformDefs.map((p) => {
      const platformFeeInr = round2(priceInr * (p.platformFeePercent / 100));
      const gstOnFeeInr = round2(platformFeeInr * (p.gstOnPlatformFeePercent / 100));
      const processingFeeInr = round2(priceInr * (p.processingFeePercent / 100));
      const listingFeeInr = round2(p.listingFeeUsd * fxRate);
      const totalFeesInr = round2(platformFeeInr + gstOnFeeInr + processingFeeInr + listingFeeInr);
      const refundAllowanceInr = round2(priceInr * (refundRatePercent / 100));
      const netPerSaleInr = round2(priceInr - totalFeesInr - refundAllowanceInr);
      const netPerSaleUsd = round2(netPerSaleInr / fxRate);
      const marginPercent = priceInr > 0 ? round2((netPerSaleInr / priceInr) * 100) : 0;
      const effectiveFeePercent = priceInr > 0 ? round2((totalFeesInr / priceInr) * 100) : 0;

      const fixedMonthlyLoad = round2(adSpendPerMonthInr);
      const breakEvenOneTimeUnits =
        netPerSaleInr > 0 && creationCostInr > 0 ? Math.ceil(creationCostInr / netPerSaleInr) : 0;
      const breakEvenMonthlyUnits =
        netPerSaleInr > 0 && fixedMonthlyLoad > 0 ? Math.ceil(fixedMonthlyLoad / netPerSaleInr) : 0;

      const monthlyScenarios = targetsInr.map((targetNetInr) => {
        const unitsNeeded =
          netPerSaleInr > 0 ? Math.ceil((targetNetInr + fixedMonthlyLoad) / netPerSaleInr) : null;
        return {
          targetNetProfitInr: targetNetInr,
          unitsNeeded,
          grossRevenueRequiredInr: unitsNeeded !== null ? round2(unitsNeeded * priceInr) : null,
          totalFeesInr: unitsNeeded !== null ? round2(unitsNeeded * totalFeesInr) : null,
          scenarioType: "[SCENARIO_ESTIMATE]",
          guarantee: false
        };
      });

      return {
        id: p.id,
        name: p.name,
        region: p.region,
        note: p.note,
        feeSchedule: {
          platformFeePercent: p.platformFeePercent,
          gstOnPlatformFeePercent: p.gstOnPlatformFeePercent,
          processingFeePercent: p.processingFeePercent,
          listingFeeUsd: p.listingFeeUsd
        },
        grossPriceInr: round2(priceInr),
        grossPriceUsd: priceUsd,
        platformFeeInr,
        gstOnFeeInr,
        processingFeeInr,
        listingFeeInr,
        totalFeesInr,
        effectiveFeePercent,
        refundAllowanceInr,
        netPerSaleInr,
        netPerSaleUsd,
        marginPercent,
        breakEvenOneTimeUnits,
        breakEvenMonthlyUnits,
        monthlyScenarios
      };
    });

    const bestNetPlatform = [...platforms].sort((a, b) => b.netPerSaleInr - a.netPerSaleInr)[0];

    return {
      label: "[SCENARIO_ESTIMATE]",
      disclaimer:
        "All fee structures and monthly unit goals are mathematical scenarios ([SCENARIO_ESTIMATE]) based on approximate published rates — NOT guaranteed sales, income, or tax advice.",
      inputs: {
        priceInr: round2(priceInr),
        priceUsd,
        fxRate,
        refundRatePercent,
        adSpendPerMonthInr,
        creationCostInr
      },
      bestNetPlatformId: bestNetPlatform ? bestNetPlatform.id : null,
      platforms
    };
  }

  /**
   * Deliverable Builders
   */
  function buildListingCopyMarkdown(ctx) {
    const deliverablesBullets = ctx.deliverables.map((d) => `- ${d}`).join("\n");
    const assetsSection =
      ctx.assets.length > 0
        ? ctx.assets
            .map((a) => `- \`${a.fileName}\` (${a.sizeFormatted}, SHA-256: \`${a.sha256.slice(0, 12)}...\`)`)
            .join("\n")
        : "- Ready-to-customize digital templates & welcome guide";

    return sanitizePhoneAndEmailLeaks(`# ${ctx.title} — Ready-to-Paste Listing Copy

> **SKU:** \`${ctx.sku}\` | **Brand:** GARUDA OS | **Format:** Zero-Shipping Instant Digital Download
> **Pricing Snapshot:** Starter ₹${ctx.tiers.starter.priceInr} ($${ctx.tiers.starter.priceUsd}) · Pro ₹${ctx.tiers.pro.priceInr} ($${ctx.tiers.pro.priceUsd}) · Agency ₹${ctx.tiers.agency.priceInr} ($${ctx.tiers.agency.priceUsd})

---

## 1. Gumroad Listing Copy

**Title:** ${ctx.title} — Instant Digital Pack

**Hook:**
${ctx.hook}

**What's Inside (Zero Waiting, Instant Access):**
${deliverablesBullets}

**Verified Digital Assets Included:**
${assetsSection}

**Why Digital Beats Physical Every Time:**
- Zero shipping delays, zero courier damage, zero RTO loss
- Instant download right after checkout
- Clear buyer welcome guide + SHA-256 integrity verification

**License Summary:**
${ctx.licenseTerms}

**FAQ:**
- **How do I receive my files?** Instantly after checkout via download link and the included \`delivery-guide.html\`.
- **Is there a physical product shipped?** No. This is 100% digital.
- **Need support?** Email **${OFFICIAL_EMAIL}** or visit ${OFFICIAL_PORTAL}.

**Refund Policy:**
Because digital assets are delivered instantaneously and cannot be returned, all sales are final once downloaded. If you face any broken file or technical access issue, email **${OFFICIAL_EMAIL}** within 7 days and we will resolve or replace the package promptly.

---

## 2. Etsy Digital Listing Copy

**Title:** ${ctx.title} | Instant Download Digital Bundle | Editable Kit

**Short Description:**
${ctx.subtitle}

Skip days of blank-screen formatting. This digital bundle is built for rapid execution with clean structure, zero shipping fees, and instant delivery.

**Included Deliverables:**
${deliverablesBullets}

**How It Works:**
1. Complete your order.
2. Open your instant download link.
3. Read \`README.txt\` and \`delivery-guide.html\` to start in under 5 minutes.

**Important Notice:** Digital download only — no physical item will be mailed. For questions, contact **${OFFICIAL_EMAIL}**.

---

## 3. Razorpay Payment Page Copy (India)

**Headline:** ${ctx.title}
**Subheadline:** ${ctx.subtitle}

**Instant Access Price:** ₹${ctx.tiers.starter.priceInr} (One-Time Payment · Zero Subscription)

**You Get Immediately:**
${deliverablesBullets}

**Zero-RTO Digital Delivery:**
No courier wait. Complete UPI / Card / NetBanking payment and follow your instant download welcome guide.

**Support:** ${OFFICIAL_EMAIL} | ${OFFICIAL_PORTAL}

---

## 4. WhatsApp Broadcast Copy

Namaste! Aaj hi launch ho gaya hai **${ctx.title}** — instant digital pack (zero shipping, zero waiting).

${ctx.hook}

Is pack mein milega:
${ctx.deliverables.slice(0, 4).map((d) => `• ${d}`).join("\n")}

Price: **₹${ctx.tiers.starter.priceInr}** (one-time)
Portal: ${OFFICIAL_PORTAL}
Support: ${OFFICIAL_EMAIL}

Reply **PACK** agar aap direct preview link chahte hain.
`);
  }

  function buildDeliveryGuideHtml(ctx) {
    const safeTitle = escapeHtml(ctx.title);
    const safeSubtitle = escapeHtml(ctx.subtitle);
    const safeSku = escapeHtml(ctx.sku);
    const safeLicense = escapeHtml(ctx.licenseTerms);
    const safeHook = escapeHtml(ctx.hook);
    const safeDeliverables = ctx.deliverables
      .map((d) => `<li><span class="dot"></span><span>${escapeHtml(d)}</span></li>`)
      .join("\n");

    const assetRows =
      ctx.assets.length > 0
        ? ctx.assets
            .map(
              (a) => `
          <tr>
            <td>${escapeHtml(a.fileName)}</td>
            <td>${escapeHtml(a.category.toUpperCase())}</td>
            <td>${escapeHtml(a.sizeFormatted)}</td>
            <td class="mono">${escapeHtml(a.sha256.slice(0, 16))}…</td>
          </tr>`
            )
            .join("\n")
        : `<tr><td colspan="4" class="muted">No external disk assets attached — core bundle deliverables included.</td></tr>`;

    return sanitizePhoneAndEmailLeaks(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — Buyer Welcome Guide | GARUDA OS</title>
  <style>
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    body {
      margin: 0;
      padding: 28px 16px;
      background: #07080B;
      color: #F4F6FB;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      line-height: 1.6;
    }
    .shell {
      max-width: 720px;
      margin: 0 auto;
      background: linear-gradient(180deg, #11131A 0%, #0C0E14 100%);
      border: 1px solid rgba(234, 179, 8, 0.28);
      border-radius: 18px;
      overflow: hidden;
      box-shadow: 0 24px 70px rgba(0, 0, 0, 0.55);
    }
    .hero {
      padding: 32px 28px 24px;
      background: radial-gradient(circle at top right, rgba(234, 179, 8, 0.16), transparent 55%), #0D0F15;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }
    .badge {
      display: inline-block;
      padding: 5px 12px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.09em;
      text-transform: uppercase;
      color: #FACC15;
      background: rgba(234, 179, 8, 0.12);
      border: 1px solid rgba(234, 179, 8, 0.35);
      margin-bottom: 14px;
    }
    h1 {
      margin: 0 0 10px;
      font-size: 26px;
      line-height: 1.25;
      letter-spacing: -0.02em;
      color: #FFFFFF;
    }
    .sub {
      margin: 0;
      color: #B6C0D2;
      font-size: 15px;
    }
    .meta {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 18px;
    }
    .meta span {
      font-size: 12px;
      padding: 4px 10px;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.05);
      color: #E2E8F0;
      border: 1px solid rgba(255, 255, 255, 0.08);
    }
    .body { padding: 26px 28px 30px; }
    h2 {
      font-size: 14px;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #FACC15;
      margin: 24px 0 12px;
    }
    h2:first-child { margin-top: 0; }
    p { margin: 0 0 12px; color: #CBD5E1; font-size: 14px; }
    .list { list-style: none; padding: 0; margin: 0; display: grid; gap: 10px; }
    .list li {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 10px 12px;
      background: rgba(255, 255, 255, 0.03);
      border: 1px solid rgba(255, 255, 255, 0.07);
      border-radius: 10px;
      font-size: 14px;
      color: #F1F5F9;
    }
    .dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #EAB308;
      margin-top: 7px;
      flex-shrink: 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
      margin-top: 6px;
    }
    th, td {
      text-align: left;
      padding: 10px 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    }
    th {
      color: #94A3B8;
      font-weight: 600;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    td { color: #E2E8F0; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; color: #FDE047; }
    .muted { color: #94A3B8; font-style: italic; }
    .cta-box {
      margin-top: 24px;
      padding: 18px 20px;
      border-radius: 12px;
      background: rgba(234, 179, 8, 0.08);
      border: 1px solid rgba(234, 179, 8, 0.25);
    }
    .cta-box a {
      color: #FACC15;
      text-decoration: none;
      font-weight: 600;
    }
    .footer {
      padding: 18px 28px;
      background: #090A0E;
      border-top: 1px solid rgba(255, 255, 255, 0.07);
      font-size: 12px;
      color: #94A3B8;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 10px;
    }
  </style>
</head>
<body>
  <div class="shell">
    <div class="hero">
      <div class="badge">GARUDA OS · Verified Digital Pack</div>
      <h1>${safeTitle}</h1>
      <p class="sub">${safeSubtitle}</p>
      <div class="meta">
        <span>SKU: ${safeSku}</span>
        <span>Version: ${escapeHtml(ctx.version)}</span>
        <span>Delivery: Instant Digital</span>
      </div>
    </div>

    <div class="body">
      <h2>Quick Start Welcome</h2>
      <p>${safeHook}</p>
      <p>Thank you for choosing <strong>GARUDA OS</strong>. Everything inside this bundle is ready for immediate use with zero shipping delays.</p>

      <h2>Deliverables Checklist</h2>
      <ul class="list">
        ${safeDeliverables}
      </ul>

      <h2>Verified Attached Assets</h2>
      <table>
        <thead>
          <tr>
            <th>File</th>
            <th>Type</th>
            <th>Size</th>
            <th>SHA-256</th>
          </tr>
        </thead>
        <tbody>
          ${assetRows}
        </tbody>
      </table>

      <h2>License & Usage Terms</h2>
      <p>${safeLicense}</p>

      <div class="cta-box">
        <strong>Need Help or File Verification?</strong><br />
        Contact official GARUDA OS support at <a href="mailto:${OFFICIAL_EMAIL}">${OFFICIAL_EMAIL}</a> or visit <a href="${OFFICIAL_PORTAL}" target="_blank" rel="noopener noreferrer">${OFFICIAL_PORTAL}</a>.
      </div>
    </div>

    <div class="footer">
      <span>© GARUDA OS — Sovereign Digital Product Studio</span>
      <span>${OFFICIAL_EMAIL}</span>
    </div>
  </div>
</body>
</html>
`);
  }

  function buildReadmeText(ctx) {
    const deliverablesLines = ctx.deliverables.map((d, i) => `  ${i + 1}. ${d}`).join("\n");
    const assetLines =
      ctx.assets.length > 0
        ? ctx.assets
            .map((a) => `  - ${a.relativePath} (${a.sizeFormatted}) | sha256=${a.sha256}`)
            .join("\n")
        : "  - No external local assets linked.";

    return sanitizePhoneAndEmailLeaks(`====================================================================
GARUDA OS — DIGITAL PRODUCT BUNDLE QUICK START
====================================================================

Product : ${ctx.title}
SKU     : ${ctx.sku}
Slug    : ${ctx.slug}
Version : ${ctx.version}
Created : ${ctx.createdAt}

WHAT IS IN THIS BUNDLE
----------------------
  - manifest.json        Machine-readable metadata, pricing & SHA-256 checksums
  - listing-copy.md      Ready-to-paste copy (Gumroad, Etsy, Razorpay, WhatsApp)
  - seo-tags.json        Title variations, keywords, Etsy tags & hashtags
  - delivery-guide.html  Branded buyer welcome & download guide
  - README.txt           This quick-start guide

DELIVERABLES CHECKLIST
----------------------
${deliverablesLines}

VERIFIED LOCAL ASSET REFERENCES (READ-ONLY)
-------------------------------------------
${assetLines}

LICENSE SUMMARY
---------------
${ctx.licenseTerms}

OFFICIAL SUPPORT
----------------
Email  : ${OFFICIAL_EMAIL}
Portal : ${OFFICIAL_PORTAL}
====================================================================
`);
  }

  /**
   * 4. Atomic Digital Product Bundle Packager
   */
  function generateBundle(payload = {}) {
    if (!payload || typeof payload !== "object") {
      throw new StudioError("Bundle payload must be an object.", 400, "INVALID_INPUT");
    }

    const title = String(payload.title || "").trim();
    if (title.length < 3) {
      throw new StudioError("Bundle title must be at least 3 characters.", 400, "INVALID_INPUT");
    }

    const slug = sanitizeSlug(payload.slug || title);
    const { dir: targetDir } = resolveBundleDir(slug);
    const overwrite = Boolean(payload.overwrite);

    if (fs.existsSync(targetDir) && !overwrite) {
      throw new StudioError(
        `Bundle "${slug}" already exists. Pass overwrite: true to regenerate.`,
        409,
        "BUNDLE_EXISTS"
      );
    }

    const niche =
      CURATED_NICHES.find((n) => n.id === payload.nicheId) || null;

    const subtitle = String(
      payload.subtitle ||
        (niche ? niche.summary : "Instant-download digital toolkit built by GARUDA OS.")
    ).trim();

    const hook = String(
      payload.hook ||
        (niche
          ? niche.hookAngle
          : "Launch faster with ready-to-use, zero-shipping digital assets verified with SHA-256 checksums.")
    ).trim();

    const starterInr = Math.round(clamp(payload.priceInr ?? (niche ? niche.priceBandInr.recommended : 499), 1, 1000000));
    const fxRate = clamp(payload.fxRate ?? 84, 1, 500);
    const starterUsd = round2(
      payload.priceUsd !== undefined
        ? clamp(payload.priceUsd, 0.5, 50000)
        : Math.max(1, starterInr / fxRate)
    );

    const tiers = {
      starter: {
        name: "Starter (Personal / Single Brand)",
        priceInr: starterInr,
        priceUsd: starterUsd
      },
      pro: {
        name: "Pro (Commercial Use)",
        priceInr: Math.round(starterInr * 1.8),
        priceUsd: round2(starterUsd * 1.8)
      },
      agency: {
        name: "Agency (Multi-Client License)",
        priceInr: Math.round(starterInr * 3.2),
        priceUsd: round2(starterUsd * 3.2)
      }
    };

    const deliverables =
      Array.isArray(payload.deliverables) && payload.deliverables.length > 0
        ? payload.deliverables.map((d) => String(d || "").trim()).filter(Boolean)
        : niche
          ? [...niche.deliverableIdeas]
          : [
              "Ready-to-use digital template pack",
              "Platform listing copy (Gumroad, Etsy, Razorpay, WhatsApp)",
              "SEO keywords & hashtag pack",
              "Branded buyer welcome guide (HTML)"
            ];

    const licenseTerms = String(
      payload.licenseTerms ||
        "Single-buyer commercial usage allowed for your own brand or project. Redistribution, reselling, or sharing raw source files as a competing digital bundle is prohibited unless an Agency License is purchased."
    ).trim();

    const selectedAssets = resolveSelectedAssets(payload.assetIds || []);
    const sku = buildSku(slug);
    const version = String(payload.version || "1.0.0").trim();
    const createdAt = new Date().toISOString();

    const rawTags =
      Array.isArray(payload.tags) && payload.tags.length > 0
        ? payload.tags
        : niche
          ? niche.suggestedTags
          : ["digital product", "instant download", "garuda os", "template kit"];

    const seoTags = {
      sku,
      slug,
      generatedAt: createdAt,
      titleVariations: [
        `${title} — Instant Digital Download`,
        `${title} | Ready-to-Use Pro Pack`,
        `${title} (Zero-Shipping Digital Bundle)`,
        `Complete ${title} by GARUDA OS`,
        `${title} — Commercial Starter Kit`
      ],
      primaryKeywords: rawTags.slice(0, 8),
      longTailKeywords: [
        `${title.toLowerCase()} digital download`,
        `${title.toLowerCase()} templates india`,
        `${(niche ? niche.category : "digital bundle").toLowerCase()} ready made kit`,
        "zero inventory digital product pack"
      ],
      etsyTags: buildEtsyTags(rawTags, title),
      hashtags: rawTags
        .slice(0, 10)
        .map((t) => `#${String(t).toLowerCase().replace(/[^a-z0-9]+/g, "")}`)
        .filter((h) => h.length > 2),
      categories: [
        niche ? niche.category : "Digital Products",
        "Instant Download",
        "Templates & Toolkits"
      ]
    };

    const ctx = {
      sku,
      slug,
      title,
      subtitle,
      hook,
      version,
      createdAt,
      nicheId: niche ? niche.id : null,
      tiers,
      deliverables,
      licenseTerms,
      assets: selectedAssets
    };

    const listingCopyMd = buildListingCopyMarkdown(ctx);
    const deliveryGuideHtml = buildDeliveryGuideHtml(ctx);
    const readmeText = buildReadmeText(ctx);
    const seoTagsJson = sanitizePhoneAndEmailLeaks(JSON.stringify(seoTags, null, 2) + "\n");
    const sanitizedSeoTags = JSON.parse(seoTagsJson);

    const unitEconomics = calculateUnitEconomics({
      priceInr: starterInr,
      priceUsd: starterUsd,
      fxRate
    });

    const deliverableChecksums = {
      "listing-copy.md": {
        sizeBytes: Buffer.byteLength(listingCopyMd, "utf8"),
        sha256: sha256Buffer(Buffer.from(listingCopyMd, "utf8"))
      },
      "seo-tags.json": {
        sizeBytes: Buffer.byteLength(seoTagsJson, "utf8"),
        sha256: sha256Buffer(Buffer.from(seoTagsJson, "utf8"))
      },
      "delivery-guide.html": {
        sizeBytes: Buffer.byteLength(deliveryGuideHtml, "utf8"),
        sha256: sha256Buffer(Buffer.from(deliveryGuideHtml, "utf8"))
      },
      "README.txt": {
        sizeBytes: Buffer.byteLength(readmeText, "utf8"),
        sha256: sha256Buffer(Buffer.from(readmeText, "utf8"))
      }
    };

    const manifest = {
      schemaVersion: "1.0",
      studio: "GARUDA OS Digital Product Studio",
      sku,
      slug,
      title,
      subtitle,
      version,
      nicheId: niche ? niche.id : null,
      createdAt,
      zeroInventory: true,
      zeroRto: true,
      support: {
        email: OFFICIAL_EMAIL,
        portal: OFFICIAL_PORTAL
      },
      pricing: {
        currencyDefault: "INR",
        fxRateUsed: fxRate,
        tiers
      },
      deliverables,
      licenseTerms,
      localAssets: selectedAssets,
      files: deliverableChecksums,
      unitEconomicsSnapshot: unitEconomics
    };

    const manifestJson = sanitizePhoneAndEmailLeaks(JSON.stringify(manifest, null, 2) + "\n");
    const sanitizedManifest = JSON.parse(manifestJson);

    // Atomic write via staging directory inside bundlesRoot (with backup swap for overwrite)
    fs.mkdirSync(bundlesRoot, { recursive: true });
    const randSuffix = crypto.randomBytes(6).toString("hex");
    const stageDir = path.join(bundlesRoot, `.tmp-${slug}-${randSuffix}`);
    const backupDir = path.join(bundlesRoot, `.bak-${slug}-${randSuffix}`);
    ensureInsideRoot(stageDir, bundlesRoot);
    ensureInsideRoot(backupDir, bundlesRoot);

    let movedExistingToBackup = false;
    try {
      fs.mkdirSync(stageDir, { recursive: true });
      fs.writeFileSync(path.join(stageDir, "listing-copy.md"), listingCopyMd, "utf8");
      fs.writeFileSync(path.join(stageDir, "seo-tags.json"), seoTagsJson, "utf8");
      fs.writeFileSync(path.join(stageDir, "delivery-guide.html"), deliveryGuideHtml, "utf8");
      fs.writeFileSync(path.join(stageDir, "README.txt"), readmeText, "utf8");
      fs.writeFileSync(path.join(stageDir, "manifest.json"), manifestJson, "utf8");

      if (fs.existsSync(targetDir)) {
        ensureRealPathInsideRoot(targetDir, bundlesRoot);
        fs.renameSync(targetDir, backupDir);
        movedExistingToBackup = true;
      }
      fs.renameSync(stageDir, targetDir);
      if (movedExistingToBackup && fs.existsSync(backupDir)) {
        fs.rmSync(backupDir, { recursive: true, force: true });
      }
    } catch (err) {
      if (movedExistingToBackup && !fs.existsSync(targetDir) && fs.existsSync(backupDir)) {
        try {
          fs.renameSync(backupDir, targetDir);
        } catch {
          // Best-effort rollback
        }
      }
      if (fs.existsSync(stageDir)) {
        fs.rmSync(stageDir, { recursive: true, force: true });
      }
      throw new StudioError(`Failed to write bundle atomically: ${err.message}`, 500, "WRITE_FAILED");
    }

    return {
      slug,
      sku,
      outputDir: targetDir,
      manifest: sanitizedManifest,
      files: {
        "listing-copy.md": listingCopyMd,
        "seo-tags.json": sanitizedSeoTags,
        "delivery-guide.html": deliveryGuideHtml,
        "README.txt": readmeText
      }
    };
  }

  function listBundles() {
    if (!fs.existsSync(bundlesRoot)) {
      return { total: 0, bundles: [] };
    }
    const entries = fs.readdirSync(bundlesRoot, { withFileTypes: true });
    const bundles = [];

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith(".tmp-") || entry.name.startsWith(".")) continue;
      const manifestPath = path.join(bundlesRoot, entry.name, "manifest.json");
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
        bundles.push({
          slug: manifest.slug || entry.name,
          sku: manifest.sku,
          title: manifest.title,
          subtitle: manifest.subtitle,
          version: manifest.version,
          nicheId: manifest.nicheId,
          createdAt: manifest.createdAt,
          starterPriceInr: manifest.pricing?.tiers?.starter?.priceInr ?? null,
          starterPriceUsd: manifest.pricing?.tiers?.starter?.priceUsd ?? null,
          assetCount: Array.isArray(manifest.localAssets) ? manifest.localAssets.length : 0,
          fileCount: Object.keys(manifest.files || {}).length + 1
        });
      } catch {
        // Skip unreadable manifests rather than crashing listing
      }
    }

    bundles.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    return { total: bundles.length, bundles };
  }

  function getBundle(rawSlug) {
    const { slug, dir } = resolveBundleDir(rawSlug);
    ensureRealPathInsideRoot(dir, bundlesRoot);
    const manifestPath = path.join(dir, "manifest.json");
    if (!fs.existsSync(manifestPath)) {
      throw new StudioError(`Bundle "${slug}" not found.`, 404, "BUNDLE_NOT_FOUND");
    }

    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    const readSafe = (name) => {
      const p = path.join(dir, name);
      return fs.existsSync(p) ? fs.readFileSync(p, "utf8") : null;
    };

    const seoRaw = readSafe("seo-tags.json");
    let seoTags = null;
    try {
      seoTags = seoRaw ? JSON.parse(seoRaw) : null;
    } catch {
      seoTags = null;
    }

    return {
      slug,
      sku: manifest.sku,
      manifest,
      files: {
        "listing-copy.md": readSafe("listing-copy.md"),
        "seo-tags.json": seoTags,
        "delivery-guide.html": readSafe("delivery-guide.html"),
        "README.txt": readSafe("README.txt")
      }
    };
  }

  function getBundleFile(rawSlug, rawFilename) {
    const { slug, dir } = resolveBundleDir(rawSlug);
    ensureRealPathInsideRoot(dir, bundlesRoot);
    const filename = String(rawFilename || "").trim();
    if (!ALLOWED_BUNDLE_FILES.has(filename)) {
      throw new StudioError(
        `Invalid or disallowed bundle file: ${filename}`,
        400,
        "INVALID_FILENAME"
      );
    }
    const filePath = ensureRealPathInsideRoot(path.join(dir, filename), dir);
    if (!fs.existsSync(filePath)) {
      throw new StudioError(`File "${filename}" not found in bundle "${slug}".`, 404, "FILE_NOT_FOUND");
    }
    const contentTypeMap = {
      "manifest.json": "application/json; charset=utf-8",
      "seo-tags.json": "application/json; charset=utf-8",
      "listing-copy.md": "text/markdown; charset=utf-8",
      "delivery-guide.html": "text/html; charset=utf-8",
      "README.txt": "text/plain; charset=utf-8"
    };
    return {
      slug,
      filename,
      filePath,
      contentType: contentTypeMap[filename] || "application/octet-stream",
      content: fs.readFileSync(filePath, "utf8")
    };
  }

  function deleteBundle(rawSlug) {
    const { slug, dir } = resolveBundleDir(rawSlug);
    if (!fs.existsSync(dir)) {
      throw new StudioError(`Bundle "${slug}" not found.`, 404, "BUNDLE_NOT_FOUND");
    }
    ensureRealPathInsideRoot(dir, bundlesRoot);
    fs.rmSync(dir, { recursive: true, force: true });
    return { deleted: true, slug };
  }

  return {
    version: STUDIO_VERSION,
    bundlesRoot,
    listNiches,
    evaluateCustomNiche,
    discoverLocalAssets,
    calculateUnitEconomics,
    generateBundle,
    listBundles,
    getBundle,
    getBundleFile,
    deleteBundle
  };
}

module.exports = {
  STUDIO_VERSION,
  SCORING_WEIGHTS,
  CURATED_NICHES,
  ALLOWED_BUNDLE_FILES,
  StudioError,
  sanitizeSlug,
  computeNicheScore,
  createDigitalProductStudioService
};
