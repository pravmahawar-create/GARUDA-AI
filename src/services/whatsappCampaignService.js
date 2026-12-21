/**
 * GARUDA OS — Direct Meta Cloud API WhatsApp Campaign & Live Delivery Report Service
 * Sovereign replacement for third-party BSP panels (zero setup bloat, full unit economics control).
 *
 * Security & Safety Guarantees:
 * - Zero hardcoded secrets or personal phone numbers.
 * - Strict Dry-Run Safety Gate ON by default (`WA_CAMPAIGN_LIVE_ENABLED=false`).
 * - Atomic JSON persistence (`temp -> rename`).
 * - HMAC-SHA256 `X-Hub-Signature-256` webhook verification (fail-closed in production).
 * - Pre-flight compliance scanner blocks high-risk gambling/betting/scam content.
 */

"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DEFAULT_DATA_DIR = path.join(__dirname, "..", "..", "data", "whatsapp-campaigns");
const GST_RATE = 0.18;

const DEFAULT_META_BASE_RATES_INR = Object.freeze({
  marketing: 0.8631,
  utility: 0.15,
  authentication: 0.115,
  service: 0.0
});

const STATUS_RANK = Object.freeze({
  queued: 1,
  simulated_sent: 2,
  sent: 2,
  delivered: 3,
  read: 4,
  failed: 5
});

const COMPLIANCE_RULES = Object.freeze([
  {
    code: "GAMBLING_BETTING",
    severity: "critical",
    label: "Gambling / Betting / Casino Content",
    message: "Meta strictly prohibits gambling, casino, and betting promotions without prior written regional authorization. High risk of WABA ban.",
    terms: [
      "betting", "bet now", "casino", "teen patti", "teenpatti", "rummy",
      "satta", "matka", "poker", "roulette", "slot machine", "online slots",
      "casino slots", "slot game", "slots game", "jackpot",
      "aviator", "lottery", "bookie", "wagering", "sportsbook", "dream11 trick",
      "fix match", "match fixing", "colour prediction", "color prediction"
    ]
  },
  {
    code: "GUARANTEED_CASH_SCAM",
    severity: "critical",
    label: "Guaranteed Cash / Unrealistic Return Claim",
    message: "Guaranteed cash or risk-free return claims violate Meta Business Messaging policies and trigger spam blocks.",
    terms: [
      "guaranteed cash", "guaranteed return", "guaranteed profit", "100% return",
      "double your money", "double money", "get rich quick", "instant cash",
      "risk free profit", "risk-free profit", "free money", "earn daily 10000",
      "sure shot", "sureshot", "fixed profit"
    ]
  },
  {
    code: "ILLICIT_HIGH_RISK",
    severity: "critical",
    label: "Restricted / Illicit Keyword",
    message: "Message contains restricted terms that carry severe Meta account suspension risk.",
    terms: [
      "crypto pump", "pump signal", "guaranteed airdrop", "hacked account",
      "pirated", "escort", "adult service", "fake invoice", "carding"
    ]
  },
  {
    code: "URGENCY_SPAM",
    severity: "medium",
    label: "Aggressive Urgency / Spam Phrase",
    message: "High-pressure urgency phrasing lowers template quality rating and increases user block rate.",
    terms: [
      "act now or lose", "last warning", "claim immediately", "limited winner",
      "urgent lottery", "congratulations you won", "you have won"
    ]
  }
]);

function roundMoney(num, decimals = 4) {
  const factor = Math.pow(10, decimals);
  return Math.round((Number(num) + Number.EPSILON) * factor) / factor;
}

function roundInr(num) {
  return roundMoney(num, 2);
}

function escapeCsvCell(val) {
  let str = val === null || val === undefined ? "" : String(val);
  // Mitigate spreadsheet CSV formula injection for text values
  if (/^[=+\-@\t\r]/.test(str) && !/^\+\d{8,15}$/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function splitCsvLine(line) {
  const out = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function atomicWriteJson(filePath, data) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmpPath, filePath);
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, "utf8");
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch (_err) {
    return fallback;
  }
}

/**
 * Normalize phone string to E.164 format (e.g. "+919876543210").
 */
function normalizePhoneToE164(raw, defaultCountryCode = "91") {
  if (raw === null || raw === undefined) {
    return { valid: false, reason: "EMPTY_PHONE", raw: "" };
  }
  const original = String(raw).trim();
  if (!original) {
    return { valid: false, reason: "EMPTY_PHONE", raw: original };
  }
  // Reject strings containing letters (except harmless labels stripped upstream)
  if (/[a-zA-Z]/.test(original)) {
    return { valid: false, reason: "INVALID_CHARACTERS", raw: original };
  }

  let cleaned = original.replace(/[\s\-().]/g, "");
  const hadPlus = cleaned.startsWith("+");
  if (cleaned.startsWith("+")) {
    cleaned = cleaned.slice(1);
  } else if (cleaned.startsWith("00")) {
    cleaned = cleaned.slice(2);
  }

  if (!/^\d+$/.test(cleaned)) {
    return { valid: false, reason: "NON_NUMERIC", raw: original };
  }

  const cc = String(defaultCountryCode || "91").replace(/\D/g, "") || "91";
  let digits = cleaned;

  if (!hadPlus) {
    if (digits.length === 10) {
      digits = `${cc}${digits}`;
    } else if (digits.length === 11 && digits.startsWith("0")) {
      digits = `${cc}${digits.slice(1)}`;
    }
  }

  if (digits.length < 8 || digits.length > 15) {
    return { valid: false, reason: "INVALID_LENGTH", raw: original };
  }

  return { valid: true, e164: `+${digits}`, waId: digits, raw: original };
}

/**
 * Calculate Meta unit economics including 18% GST and client billing margin.
 */
function calculateUnitEconomics({
  category = "marketing",
  recipientCount = 1,
  metaBaseRateInr,
  clientRateInr
} = {}) {
  const normalizedCategory = String(category || "marketing").toLowerCase();
  const baseRate =
    metaBaseRateInr !== undefined && metaBaseRateInr !== null && metaBaseRateInr !== ""
      ? Math.max(0, Number(metaBaseRateInr))
      : DEFAULT_META_BASE_RATES_INR[normalizedCategory] !== undefined
        ? DEFAULT_META_BASE_RATES_INR[normalizedCategory]
        : DEFAULT_META_BASE_RATES_INR.marketing;

  const envClientRate = process.env.WA_CAMPAIGN_CLIENT_RATE_INR;
  const clientRate =
    clientRateInr !== undefined && clientRateInr !== null && clientRateInr !== ""
      ? Math.max(0, Number(clientRateInr))
      : envClientRate !== undefined && envClientRate !== ""
        ? Math.max(0, Number(envClientRate))
        : 1.3;

  const gstPerMsg = roundMoney(baseRate * GST_RATE, 4);
  const metaTotalPerMsg = roundMoney(baseRate + gstPerMsg, 4);
  const marginPerMsg = roundMoney(clientRate - metaTotalPerMsg, 4);
  const marginPct = clientRate > 0 ? roundMoney((marginPerMsg / clientRate) * 100, 2) : 0;

  const count = Math.max(0, Number(recipientCount) || 0);
  const totalMetaBaseInr = roundInr(baseRate * count);
  const totalMetaGstInr = roundInr(gstPerMsg * count);
  const totalMetaCostInr = roundInr(metaTotalPerMsg * count);
  const totalClientBillInr = roundInr(clientRate * count);
  const totalMarginInr = roundInr(totalClientBillInr - totalMetaCostInr);

  return {
    category: normalizedCategory,
    gstRate: GST_RATE,
    metaBaseRateInr: roundMoney(baseRate, 4),
    metaGstPerMsgInr: gstPerMsg,
    metaTotalPerMsgInr: metaTotalPerMsg,
    clientRateInr: roundMoney(clientRate, 4),
    marginPerMsgInr: marginPerMsg,
    marginPct,
    recipientCount: count,
    totalMetaBaseInr,
    totalMetaGstInr,
    totalMetaCostInr,
    totalClientBillInr,
    totalMarginInr
  };
}

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesComplianceTerm(haystack, term) {
  const normalizedTerm = String(term || "").trim().toLowerCase();
  if (!normalizedTerm) return false;
  if (/^[a-z0-9]+$/.test(normalizedTerm)) {
    return new RegExp(`\\b${escapeRegex(normalizedTerm)}\\b`, "i").test(haystack);
  }
  return haystack.includes(normalizedTerm);
}

/**
 * Pre-flight Meta policy & compliance scanner.
 */
function runComplianceCheck({
  name = "",
  templateName = "",
  templateBody = "",
  category = "marketing",
  recipients = [],
  variableMapping = []
} = {}) {
  const combinedParts = [
    String(name || ""),
    String(templateName || "").replace(/_/g, " "),
    String(templateBody || "")
  ];

  if (Array.isArray(variableMapping)) {
    combinedParts.push(variableMapping.map((v) => String(v || "")).join(" "));
  }
  if (Array.isArray(recipients)) {
    for (const r of recipients.slice(0, 50)) {
      if (r && r.vars) {
        combinedParts.push(Array.isArray(r.vars) ? r.vars.join(" ") : Object.values(r.vars).join(" "));
      }
    }
  }

  const haystack = combinedParts.join(" ").toLowerCase();
  const findings = [];
  let score = 100;

  for (const rule of COMPLIANCE_RULES) {
    const matchedTerms = rule.terms.filter((term) => matchesComplianceTerm(haystack, term));
    if (matchedTerms.length > 0) {
      findings.push({
        code: rule.code,
        severity: rule.severity,
        label: rule.label,
        message: rule.message,
        matchedTerms
      });
      score -= rule.severity === "critical" ? 55 : 15;
    }
  }

  // Template name validation (Meta expects lowercase alphanumeric + underscore)
  if (templateName && !/^[a-z0-9_]{2,512}$/.test(String(templateName).trim())) {
    findings.push({
      code: "TEMPLATE_NAME_FORMAT",
      severity: "low",
      label: "Template Name Format",
      message: "Meta template names must use lowercase letters, numbers, and underscores only (e.g. garuda_offer_v1).",
      matchedTerms: [String(templateName)]
    });
    score -= 10;
  }

  // Marketing opt-out hint check
  const normalizedCat = String(category || "marketing").toLowerCase();
  if (normalizedCat === "marketing" && templateBody && templateBody.trim().length > 0) {
    const hasOptOut = /\b(stop|unsubscribe|opt[- ]?out|no thanks|reply stop)\b/i.test(templateBody);
    if (!hasOptOut) {
      findings.push({
        code: "MISSING_OPT_OUT",
        severity: "low",
        label: "Missing Opt-Out Hint",
        message: "Recommended for marketing templates: include 'Reply STOP to opt out' to protect WABA quality score.",
        matchedTerms: []
      });
      score -= 10;
    }
  }

  // Placeholder vs variable count warning
  const placeholders = String(templateBody || "").match(/\{\{\d+\}\}/g) || [];
  const uniquePlaceholderCount = new Set(placeholders).size;
  if (uniquePlaceholderCount > 0 && Array.isArray(variableMapping) && variableMapping.length < uniquePlaceholderCount) {
    findings.push({
      code: "VARIABLE_MISMATCH",
      severity: "medium",
      label: "Template Variable Mapping Incomplete",
      message: `Template contains ${uniquePlaceholderCount} placeholder(s) but only ${variableMapping.length} default variable(s) mapped.`,
      matchedTerms: [...new Set(placeholders)]
    });
    score -= 15;
  }

  score = Math.max(0, Math.min(100, score));
  const hasCritical = findings.some((f) => f.severity === "critical");
  const hasMedium = findings.some((f) => f.severity === "medium");
  const status = hasCritical ? "BLOCK" : findings.length > 0 ? "WARN" : "PASS";
  const riskLevel = hasCritical ? "critical" : hasMedium ? "medium" : findings.length > 0 ? "low" : "low";

  return {
    status,
    score,
    riskLevel,
    findings,
    checkedAt: new Date().toISOString()
  };
}

/**
 * Verify Meta webhook HMAC-SHA256 signature (`X-Hub-Signature-256`).
 */
function verifyMetaSignature(rawBody, signatureHeader, options = {}) {
  const appSecret = options.appSecret !== undefined ? options.appSecret : process.env.META_APP_SECRET;
  const nodeEnv = options.nodeEnv !== undefined ? options.nodeEnv : process.env.NODE_ENV;
  const isProd = String(nodeEnv).toLowerCase() === "production";

  if (!appSecret) {
    if (isProd) {
      return { valid: false, reason: "SECRET_MISSING_FAIL_CLOSED", enforced: true };
    }
    return { valid: true, reason: "SECRET_NOT_CONFIGURED_DEV", enforced: false };
  }

  if (!signatureHeader || typeof signatureHeader !== "string" || !signatureHeader.startsWith("sha256=")) {
    return { valid: false, reason: "SIGNATURE_MISSING_OR_MALFORMED", enforced: true };
  }

  const bodyBuf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody || ""), "utf8");
  const expectedHex = crypto.createHmac("sha256", String(appSecret)).update(bodyBuf).digest("hex");
  const expected = Buffer.from(`sha256=${expectedHex}`, "utf8");
  const provided = Buffer.from(signatureHeader.trim(), "utf8");

  if (expected.length !== provided.length) {
    return { valid: false, reason: "SIGNATURE_LENGTH_MISMATCH", enforced: true };
  }

  const match = crypto.timingSafeEqual(expected, provided);
  return {
    valid: match,
    reason: match ? "VERIFIED" : "SIGNATURE_MISMATCH",
    enforced: true
  };
}

function createCampaignService(options = {}) {
  const dataDir = options.dataDir || process.env.WA_CAMPAIGN_DATA_DIR || DEFAULT_DATA_DIR;
  const campaignsFile = path.join(dataDir, "campaigns.json");
  const suppressionFile = path.join(dataDir, "suppression.json");
  const walletFile = path.join(dataDir, "wallet.json");
  const defaultFetch = options.fetchImpl || global.fetch;
  const activeDispatches = new Set();

  function ensureStore() {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
  }

  function isLiveEnabled() {
    return String(process.env.WA_CAMPAIGN_LIVE_ENABLED || "false").toLowerCase() === "true";
  }

  function isCloudConfigured() {
    return Boolean(process.env.WHATSAPP_CLOUD_API_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
  }

  function getCampaignsRaw() {
    const list = readJsonSafe(campaignsFile, []);
    return Array.isArray(list) ? list : [];
  }

  function saveCampaignsRaw(list) {
    ensureStore();
    atomicWriteJson(campaignsFile, list);
  }

  function getSuppressionList() {
    const list = readJsonSafe(suppressionFile, []);
    return Array.isArray(list) ? list : [];
  }

  function saveSuppressionList(list) {
    ensureStore();
    atomicWriteJson(suppressionFile, list);
  }

  function getSuppressionSet() {
    const set = new Set();
    for (const item of getSuppressionList()) {
      if (item && item.phone) set.add(item.phone);
    }
    return set;
  }

  function addSuppression(inputPhones, reason = "OPT_OUT") {
    const list = getSuppressionList();
    const existing = new Set(list.map((i) => i.phone));
    const phones = Array.isArray(inputPhones) ? inputPhones : String(inputPhones || "").split(/[\n,;]+/);
    const added = [];
    const invalid = [];

    for (const raw of phones) {
      if (!String(raw || "").trim()) continue;
      const norm = normalizePhoneToE164(raw);
      if (!norm.valid) {
        invalid.push({ raw: norm.raw, reason: norm.reason });
        continue;
      }
      if (!existing.has(norm.e164)) {
        const entry = {
          phone: norm.e164,
          reason: String(reason || "OPT_OUT").slice(0, 120),
          addedAt: new Date().toISOString()
        };
        list.push(entry);
        existing.add(norm.e164);
        added.push(entry);
      }
    }

    if (added.length > 0) saveSuppressionList(list);
    return { added, invalid, total: list.length };
  }

  function removeSuppression(phoneRaw) {
    const norm = normalizePhoneToE164(phoneRaw);
    const target = norm.valid ? norm.e164 : String(phoneRaw || "").trim();
    const list = getSuppressionList();
    const filtered = list.filter((i) => i.phone !== target);
    const removed = filtered.length !== list.length;
    if (removed) saveSuppressionList(filtered);
    return { removed, phone: target, total: filtered.length };
  }

  function getWallet() {
    const defaultBalance = Number(process.env.WA_CAMPAIGN_DEFAULT_WALLET_INR || 5000);
    const fallback = {
      currency: "INR",
      balanceInr: Number.isFinite(defaultBalance) ? roundInr(defaultBalance) : 5000,
      totalCreditedInr: Number.isFinite(defaultBalance) ? roundInr(defaultBalance) : 5000,
      totalDebitedInr: 0,
      ledger: [
        {
          id: "tx_init",
          type: "credit",
          amountInr: Number.isFinite(defaultBalance) ? roundInr(defaultBalance) : 5000,
          balanceAfterInr: Number.isFinite(defaultBalance) ? roundInr(defaultBalance) : 5000,
          reference: "opening_balance",
          note: "Initial prepaid WhatsApp campaign wallet",
          createdAt: new Date().toISOString()
        }
      ],
      updatedAt: new Date().toISOString()
    };
    const data = readJsonSafe(walletFile, null);
    if (!data || typeof data.balanceInr !== "number") {
      return fallback;
    }
    return data;
  }

  function saveWallet(wallet) {
    ensureStore();
    wallet.updatedAt = new Date().toISOString();
    atomicWriteJson(walletFile, wallet);
    return wallet;
  }

  function topUpWallet({ amountInr, note = "Prepaid wallet top-up", reference = "" } = {}) {
    const amt = roundInr(Number(amountInr));
    if (!Number.isFinite(amt) || amt <= 0) {
      throw new Error("Top-up amount must be a positive number");
    }
    const wallet = getWallet();
    wallet.balanceInr = roundInr(wallet.balanceInr + amt);
    wallet.totalCreditedInr = roundInr((wallet.totalCreditedInr || 0) + amt);
    const tx = {
      id: `tx_${crypto.randomBytes(6).toString("hex")}`,
      type: "credit",
      amountInr: amt,
      balanceAfterInr: wallet.balanceInr,
      reference: String(reference || "manual_topup").slice(0, 80),
      note: String(note || "Prepaid wallet top-up").slice(0, 160),
      createdAt: new Date().toISOString()
    };
    wallet.ledger = [tx, ...(wallet.ledger || [])].slice(0, 200);
    saveWallet(wallet);
    return { transaction: tx, wallet };
  }

  function debitWallet({ amountInr, note = "Campaign dispatch", reference = "" } = {}) {
    const amt = roundInr(Number(amountInr));
    if (!Number.isFinite(amt) || amt < 0) {
      throw new Error("Debit amount must be non-negative");
    }
    const wallet = getWallet();
    if (amt === 0) return { transaction: null, wallet };
    if (wallet.balanceInr < amt) {
      const err = new Error(`Insufficient wallet balance: available ₹${wallet.balanceInr}, required ₹${amt}`);
      err.code = "INSUFFICIENT_WALLET_BALANCE";
      throw err;
    }
    wallet.balanceInr = roundInr(wallet.balanceInr - amt);
    wallet.totalDebitedInr = roundInr((wallet.totalDebitedInr || 0) + amt);
    const tx = {
      id: `tx_${crypto.randomBytes(6).toString("hex")}`,
      type: "debit",
      amountInr: amt,
      balanceAfterInr: wallet.balanceInr,
      reference: String(reference || "campaign_debit").slice(0, 80),
      note: String(note || "Campaign dispatch").slice(0, 160),
      createdAt: new Date().toISOString()
    };
    wallet.ledger = [tx, ...(wallet.ledger || [])].slice(0, 200);
    saveWallet(wallet);
    return { transaction: tx, wallet };
  }

  /**
   * Parse CSV or newline-separated recipients with E.164 normalization, deduplication, and suppression.
   */
  function parseRecipientsInput(input, opts = {}) {
    const defaultCountryCode = opts.defaultCountryCode || "91";
    const suppressedSet = getSuppressionSet();
    const seen = new Set();

    const valid = [];
    const invalid = [];
    const duplicates = [];
    const suppressed = [];
    let rawCount = 0;

    function handleEntry(phoneRaw, name = "", vars = []) {
      rawCount++;
      const norm = normalizePhoneToE164(phoneRaw, defaultCountryCode);
      if (!norm.valid) {
        invalid.push({ raw: norm.raw, name, reason: norm.reason });
        return;
      }
      if (seen.has(norm.e164)) {
        duplicates.push({ phone: norm.e164, name, reason: "DUPLICATE" });
        return;
      }
      seen.add(norm.e164);

      if (suppressedSet.has(norm.e164)) {
        suppressed.push({ phone: norm.e164, name, reason: "SUPPRESSED_OPT_OUT" });
        return;
      }

      valid.push({
        phone: norm.e164,
        waId: norm.waId,
        name: String(name || "").trim().slice(0, 120),
        vars: Array.isArray(vars) ? vars.map((v) => String(v ?? "").trim()) : []
      });
    }

    if (Array.isArray(input)) {
      for (const item of input) {
        if (typeof item === "string" || typeof item === "number") {
          handleEntry(item);
        } else if (item && typeof item === "object") {
          const phone = item.phone || item.mobile || item.number || item.whatsapp || item.waId || "";
          const name = item.name || item.fullName || item.full_name || "";
          const vars = Array.isArray(item.vars)
            ? item.vars
            : Object.keys(item)
                .filter((k) => /^var\d+$/i.test(k))
                .sort()
                .map((k) => item[k]);
          handleEntry(phone, name, vars);
        }
      }
    } else if (typeof input === "string") {
      const lines = input
        .replace(/\r\n/g, "\n")
        .replace(/\r/g, "\n")
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);

      if (lines.length > 0) {
        const firstCols = splitCsvLine(lines[0]).map((c) => c.toLowerCase());
        const looksLikeHeader =
          lines[0].includes(",") &&
          firstCols.some((c) => /^(phone|mobile|number|whatsapp|contact|wa_id|name|full_name|var\d+)$/.test(c));

        if (looksLikeHeader) {
          const phoneIdx = firstCols.findIndex((c) => /^(phone|mobile|number|whatsapp|contact|wa_id)$/.test(c));
          const nameIdx = firstCols.findIndex((c) => /^(name|full_name|fullname|customer)$/.test(c));
          const varIndices = firstCols
            .map((c, idx) => (/^var\d+$/.test(c) ? idx : -1))
            .filter((idx) => idx >= 0);

          for (let i = 1; i < lines.length; i++) {
            const cols = splitCsvLine(lines[i]);
            const phone = phoneIdx >= 0 ? cols[phoneIdx] : cols[0];
            const name = nameIdx >= 0 ? cols[nameIdx] : "";
            const vars = varIndices.length > 0
              ? varIndices.map((idx) => cols[idx] || "")
              : cols.filter((_, idx) => idx !== phoneIdx && idx !== nameIdx);
            handleEntry(phone, name, vars);
          }
        } else {
          for (const line of lines) {
            if (line.includes(",")) {
              const cols = splitCsvLine(line);
              handleEntry(cols[0], cols[1] || "", cols.slice(2));
            } else if (line.includes(";")) {
              const parts = line.split(";").map((p) => p.trim()).filter(Boolean);
              for (const p of parts) handleEntry(p);
            } else {
              handleEntry(line);
            }
          }
        }
      }
    }

    return {
      recipients: valid,
      stats: {
        rawCount,
        validCount: valid.length,
        invalidCount: invalid.length,
        duplicateCount: duplicates.length,
        suppressedCount: suppressed.length
      },
      invalid,
      duplicates,
      suppressed
    };
  }

  function recomputeCampaignSummary(campaign) {
    const recipients = Array.isArray(campaign.recipients) ? campaign.recipients : [];
    const counts = {
      total: recipients.length,
      queued: 0,
      sent: 0,
      delivered: 0,
      read: 0,
      failed: 0
    };

    for (const r of recipients) {
      const st = r.status || "queued";
      if (st === "queued") {
        counts.queued++;
      } else if (st === "failed") {
        counts.failed++;
      } else if (st === "read") {
        counts.sent++;
        counts.delivered++;
        counts.read++;
      } else if (st === "delivered") {
        counts.sent++;
        counts.delivered++;
      } else if (st === "sent" || st === "simulated_sent") {
        counts.sent++;
      }
    }

    counts.deliveryRatePct = counts.sent > 0 ? roundInr((counts.delivered / counts.sent) * 100) : 0;
    counts.readRatePct = counts.delivered > 0 ? roundInr((counts.read / counts.delivered) * 100) : 0;
    counts.failRatePct = counts.total > 0 ? roundInr((counts.failed / counts.total) * 100) : 0;

    campaign.summary = counts;
    campaign.updatedAt = new Date().toISOString();
    return campaign;
  }

  function previewCampaign(payload = {}) {
    const parsed = parseRecipientsInput(payload.recipientsInput ?? payload.recipients ?? "", {
      defaultCountryCode: payload.defaultCountryCode || "91"
    });
    const compliance = runComplianceCheck({
      name: payload.name,
      templateName: payload.templateName,
      templateBody: payload.templateBody,
      category: payload.category,
      recipients: parsed.recipients,
      variableMapping: payload.variableMapping
    });
    const economics = calculateUnitEconomics({
      category: payload.category || "marketing",
      recipientCount: parsed.stats.validCount,
      metaBaseRateInr: payload.metaBaseRateInr,
      clientRateInr: payload.clientRateInr
    });
    const wallet = getWallet();

    return {
      stats: parsed.stats,
      sampleRecipients: parsed.recipients.slice(0, 10),
      invalid: parsed.invalid.slice(0, 20),
      duplicates: parsed.duplicates.slice(0, 20),
      suppressed: parsed.suppressed.slice(0, 20),
      compliance,
      economics,
      walletBalanceInr: wallet.balanceInr,
      walletSufficient: wallet.balanceInr >= economics.totalMetaCostInr,
      safetyGate: {
        liveEnabled: isLiveEnabled(),
        mode: isLiveEnabled() ? "live" : "dry_run"
      }
    };
  }

  function createCampaign(payload = {}) {
    const name = String(payload.name || "").trim();
    const templateName = String(payload.templateName || "").trim();
    if (!name) throw new Error("Campaign name is required");
    if (!templateName) throw new Error("Template name is required");

    const parsed = parseRecipientsInput(payload.recipientsInput ?? payload.recipients ?? "", {
      defaultCountryCode: payload.defaultCountryCode || "91"
    });
    if (parsed.stats.validCount === 0) {
      throw new Error("At least one valid, non-suppressed recipient is required");
    }

    const category = String(payload.category || "marketing").toLowerCase();
    const language = String(payload.language || "en_US").trim();
    const templateBody = String(payload.templateBody || "").trim();
    const variableMapping = Array.isArray(payload.variableMapping)
      ? payload.variableMapping.map((v) => String(v ?? ""))
      : [];

    const compliance = runComplianceCheck({
      name,
      templateName,
      templateBody,
      category,
      recipients: parsed.recipients,
      variableMapping
    });

    const economics = calculateUnitEconomics({
      category,
      recipientCount: parsed.stats.validCount,
      metaBaseRateInr: payload.metaBaseRateInr,
      clientRateInr: payload.clientRateInr
    });

    const now = new Date().toISOString();
    const id = `cmp_${crypto.randomBytes(6).toString("hex")}`;

    const batchSize = Math.max(1, Math.min(100, Number(payload.batchSize) || 20));
    const batchDelayMs = Math.max(0, Math.min(10000, Number(payload.batchDelayMs ?? 250)));

    const campaign = {
      id,
      name,
      category,
      templateName,
      language,
      templateBody,
      variableMapping,
      mode: isLiveEnabled() ? "live" : "dry_run",
      isSample: Boolean(payload.isSample),
      status: compliance.status === "BLOCK" ? "blocked" : "draft",
      compliance,
      economics,
      parseStats: parsed.stats,
      rateLimit: {
        batchSize,
        batchDelayMs
      },
      recipients: parsed.recipients.map((r) => ({
        phone: r.phone,
        waId: r.waId,
        name: r.name,
        vars: r.vars,
        status: "queued",
        messageId: null,
        errorCode: null,
        errorReason: null,
        metaBaseCostInr: economics.metaBaseRateInr,
        metaGstInr: economics.metaGstPerMsgInr,
        metaTotalCostInr: economics.metaTotalPerMsgInr,
        clientBillInr: economics.clientRateInr,
        marginInr: economics.marginPerMsgInr,
        sentAt: null,
        deliveredAt: null,
        readAt: null,
        failedAt: null,
        statusHistory: [{ status: "queued", at: now }]
      })),
      summary: {},
      createdAt: now,
      updatedAt: now,
      dispatchedAt: null
    };

    recomputeCampaignSummary(campaign);

    const campaigns = getCampaignsRaw();
    campaigns.unshift(campaign);
    saveCampaignsRaw(campaigns);

    return campaign;
  }

  function listCampaigns() {
    return getCampaignsRaw().map(({ recipients, ...meta }) => ({
      ...meta,
      recipientCount: Array.isArray(recipients) ? recipients.length : 0
    }));
  }

  function getCampaignById(id) {
    return getCampaignsRaw().find((c) => c.id === id) || null;
  }

  function deleteCampaign(id) {
    if (activeDispatches.has(id)) {
      return { deleted: false, reason: "DISPATCH_IN_PROGRESS" };
    }
    const list = getCampaignsRaw();
    const target = list.find((c) => c.id === id);
    if (!target) return { deleted: false, reason: "NOT_FOUND" };
    if (target.mode === "live" && target.status === "completed") {
      return { deleted: false, reason: "CANNOT_DELETE_LIVE_COMPLETED" };
    }
    const next = list.filter((c) => c.id !== id);
    saveCampaignsRaw(next);
    return { deleted: true, id };
  }

  async function sleep(ms) {
    if (!ms || ms <= 0) return;
    await new Promise((resolve) => setTimeout(resolve, ms));
  }

  function buildMetaTemplatePayload(campaign, recipient) {
    const bodyParams = [];
    const mapped = Array.isArray(campaign.variableMapping) ? campaign.variableMapping : [];
    const recVars = Array.isArray(recipient.vars) ? recipient.vars : [];
    const count = Math.max(mapped.length, recVars.length);
    for (let i = 0; i < count; i++) {
      let val = recVars[i] !== undefined && recVars[i] !== "" ? recVars[i] : mapped[i] || "";
      if (val === "{{name}}") val = recipient.name || "Customer";
      bodyParams.push({ type: "text", text: String(val) });
    }

    const template = {
      name: campaign.templateName,
      language: { code: campaign.language || "en_US" }
    };
    if (bodyParams.length > 0) {
      template.components = [{ type: "body", parameters: bodyParams }];
    }

    return {
      messaging_product: "whatsapp",
      to: recipient.waId || recipient.phone.replace(/^\+/, ""),
      type: "template",
      template
    };
  }

  async function dispatchCampaign(campaignId, opts = {}) {
    if (activeDispatches.has(campaignId)) {
      const err = new Error("Campaign dispatch is already in progress");
      err.status = 409;
      err.code = "DISPATCH_IN_PROGRESS";
      throw err;
    }

    const campaigns = getCampaignsRaw();
    const idx = campaigns.findIndex((c) => c.id === campaignId);
    if (idx === -1) {
      const err = new Error("Campaign not found");
      err.status = 404;
      throw err;
    }

    const campaign = campaigns[idx];

    if (campaign.compliance && campaign.compliance.status === "BLOCK") {
      const err = new Error("Campaign blocked by pre-flight compliance scanner");
      err.status = 400;
      err.code = "COMPLIANCE_BLOCKED";
      err.compliance = campaign.compliance;
      throw err;
    }

    const envLive = isLiveEnabled();
    const requestLive = opts.dryRun === false;

    if (requestLive && !envLive && opts.requireLive) {
      const err = new Error("Live dispatch is disabled. Set WA_CAMPAIGN_LIVE_ENABLED=true to enable real Meta API sends.");
      err.status = 403;
      err.code = "LIVE_MODE_DISABLED";
      throw err;
    }

    // Strict Safety Gate: real Meta API send requires BOTH env flag AND dryRun !== true
    const executeLive = envLive && opts.dryRun !== true;
    const mode = executeLive ? "live" : "dry_run";

    if (executeLive && !isCloudConfigured()) {
      const err = new Error("Meta Cloud API credentials missing (WHATSAPP_CLOUD_API_TOKEN / WHATSAPP_PHONE_NUMBER_ID)");
      err.status = 500;
      err.code = "CLOUD_NOT_CONFIGURED";
      throw err;
    }

    const queuedRecipients = campaign.recipients.filter((r) => r.status === "queued");
    if (queuedRecipients.length === 0) {
      return {
        campaign,
        mode,
        safetyGateBlockedLive: requestLive && !envLive,
        dispatchedCount: 0,
        failedCount: 0,
        message: "No queued recipients left to dispatch"
      };
    }

    const estimatedDebit = roundInr(queuedRecipients.length * (campaign.economics?.metaTotalPerMsgInr || 0));
    const wallet = getWallet();
    if (wallet.balanceInr < estimatedDebit) {
      const err = new Error(`Insufficient wallet balance: available ₹${wallet.balanceInr}, required ₹${estimatedDebit}`);
      err.status = 402;
      err.code = "INSUFFICIENT_WALLET_BALANCE";
      throw err;
    }

    activeDispatches.add(campaignId);
    try {
      const batchSize = Math.max(1, Math.min(100, Number(opts.batchSize ?? campaign.rateLimit?.batchSize ?? 20)));
      const batchDelayMs = Math.max(0, Math.min(10000, Number(opts.batchDelayMs ?? campaign.rateLimit?.batchDelayMs ?? 250)));
      const fetchImpl = opts.fetchImpl || defaultFetch;

      campaign.mode = mode;
      campaign.status = "sending";
      campaign.dispatchedAt = new Date().toISOString();

      let dispatchedCount = 0;
      let failedCount = 0;
      let debitedMessages = 0;
      const updatedByPhone = new Map();

      const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
      const token = process.env.WHATSAPP_CLOUD_API_TOKEN;
      const graphUrl = `https://graph.facebook.com/v20.0/${phoneId}/messages`;

      for (let i = 0; i < queuedRecipients.length; i++) {
        const rec = queuedRecipients[i];
        const now = new Date().toISOString();

        if (i > 0 && i % batchSize === 0) {
          await sleep(batchDelayMs);
        }

        if (!executeLive) {
          rec.messageId = `dryrun.${crypto.randomBytes(8).toString("hex")}`;
          rec.status = "sent";
          rec.sentAt = now;
          rec.statusHistory.push({ status: "sent", at: now, mode: "dry_run" });
          dispatchedCount++;
          debitedMessages++;
          updatedByPhone.set(rec.phone, rec);
          continue;
        }

        try {
          const body = buildMetaTemplatePayload(campaign, rec);
          const res = await fetchImpl(graphUrl, {
            method: "POST",
            headers: {
              Authorization: `Bearer ${token}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify(body)
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            const errObj = data.error || {};
            rec.status = "failed";
            rec.failedAt = now;
            rec.errorCode = String(errObj.code || res.status);
            rec.errorReason = String(errObj.message || `Meta API HTTP ${res.status}`).slice(0, 240);
            rec.statusHistory.push({ status: "failed", at: now, errorCode: rec.errorCode, errorReason: rec.errorReason });
            failedCount++;
          } else {
            rec.messageId = data.messages?.[0]?.id || `wamid.${crypto.randomBytes(8).toString("hex")}`;
            rec.status = "sent";
            rec.sentAt = now;
            rec.statusHistory.push({ status: "sent", at: now, mode: "live" });
            dispatchedCount++;
            debitedMessages++;
          }
        } catch (err) {
          rec.status = "failed";
          rec.failedAt = now;
          rec.errorCode = "NETWORK_ERROR";
          rec.errorReason = String(err.message || "Network failure").slice(0, 240);
          rec.statusHistory.push({ status: "failed", at: now, errorCode: rec.errorCode, errorReason: rec.errorReason });
          failedCount++;
        }
        updatedByPhone.set(rec.phone, rec);
      }

      const totalDebit = roundInr(debitedMessages * (campaign.economics?.metaTotalPerMsgInr || 0));
      let walletTx = null;
      if (totalDebit > 0) {
        const debitResult = debitWallet({
          amountInr: totalDebit,
          reference: campaign.id,
          note: `Campaign ${campaign.name} (${mode}: ${debitedMessages} msgs)`
        });
        walletTx = debitResult.transaction;
      }

      // Re-read latest store so concurrent creates, deletes, or webhooks are never overwritten
      const latestCampaigns = getCampaignsRaw();
      const latestIdx = latestCampaigns.findIndex((c) => c.id === campaignId);
      const targetCampaign = latestIdx !== -1 ? latestCampaigns[latestIdx] : campaign;

      if (latestIdx !== -1) {
        targetCampaign.mode = mode;
        targetCampaign.dispatchedAt = campaign.dispatchedAt;
        targetCampaign.status = failedCount === queuedRecipients.length && queuedRecipients.length > 0 ? "failed" : "completed";
        for (const r of targetCampaign.recipients || []) {
          const upd = updatedByPhone.get(r.phone);
          if (!upd) continue;
          const curRank = STATUS_RANK[r.status] || 0;
          const updRank = STATUS_RANK[upd.status] || 0;
          if (!r.messageId && upd.messageId) r.messageId = upd.messageId;
          if (!r.sentAt && upd.sentAt) r.sentAt = upd.sentAt;
          if (updRank > curRank) {
            r.status = upd.status;
            if (upd.failedAt) r.failedAt = upd.failedAt;
            if (upd.errorCode) r.errorCode = upd.errorCode;
            if (upd.errorReason) r.errorReason = upd.errorReason;
          }
          if (Array.isArray(upd.statusHistory) && upd.statusHistory.length > 0) {
            const existing = Array.isArray(r.statusHistory) ? r.statusHistory : [];
            const seenKeys = new Set(existing.map((h) => `${h.status}|${h.at}|${h.mode || h.source || ""}`));
            for (const h of upd.statusHistory) {
              const key = `${h.status}|${h.at}|${h.mode || h.source || ""}`;
              if (!seenKeys.has(key)) existing.push(h);
            }
            r.statusHistory = existing;
          }
        }
        recomputeCampaignSummary(targetCampaign);
        latestCampaigns[latestIdx] = targetCampaign;
        saveCampaignsRaw(latestCampaigns);
      } else {
        targetCampaign.status = failedCount === queuedRecipients.length && queuedRecipients.length > 0 ? "failed" : "completed";
        recomputeCampaignSummary(targetCampaign);
      }

      return {
        campaign: targetCampaign,
        mode,
        safetyGateBlockedLive: requestLive && !envLive,
        dispatchedCount,
        failedCount,
        totalDebitInr: totalDebit,
        walletTransaction: walletTx,
        walletBalanceInr: getWallet().balanceInr
      };
    } finally {
      activeDispatches.delete(campaignId);
    }
  }

  /**
   * Process Meta Cloud API webhook `statuses` updates with monotonic transitions.
   */
  function processStatusWebhook(payload = {}) {
    const entries = Array.isArray(payload.entry) ? payload.entry : [];
    const updates = [];

    for (const entry of entries) {
      const changes = Array.isArray(entry.changes) ? entry.changes : [];
      for (const change of changes) {
        const statuses = change?.value?.statuses;
        if (Array.isArray(statuses)) {
          for (const st of statuses) {
            if (st && st.id && st.status) {
              updates.push(st);
            }
          }
        }
      }
    }

    if (updates.length === 0) {
      return { processed: 0, matched: 0, ignored: 0 };
    }

    const campaigns = getCampaignsRaw();
    let matched = 0;
    let ignored = 0;
    const touchedCampaignIndices = new Set();

    for (const upd of updates) {
      const wamid = String(upd.id);
      const nextStatus = String(upd.status).toLowerCase();
      const tsIso = upd.timestamp
        ? new Date(Number(upd.timestamp) * 1000).toISOString()
        : new Date().toISOString();

      let found = false;
      for (let ci = 0; ci < campaigns.length; ci++) {
        const rec = (campaigns[ci].recipients || []).find((r) => r.messageId === wamid);
        if (!rec) continue;
        found = true;

        const allowedStatuses = new Set(["sent", "delivered", "read", "failed"]);
        if (!allowedStatuses.has(nextStatus)) {
          ignored++;
          break;
        }

        const curRank = STATUS_RANK[rec.status] || 0;
        const nextRank = STATUS_RANK[nextStatus] || 0;

        // Monotonic forward guard:
        // - Never accept unknown or regressive/duplicate non-failed transitions
        // - Never overwrite terminal `failed` with stale `sent`/`delivered`/`read`
        // - Never overwrite already-`read` with a late `failed`
        if (rec.status === "failed") {
          ignored++;
          break;
        }
        if (nextStatus === "failed" && curRank === STATUS_RANK.read) {
          ignored++;
          break;
        }
        if (nextStatus !== "failed" && nextRank <= curRank) {
          ignored++;
          break;
        }

        rec.status = nextStatus;
        const historyEntry = { status: nextStatus, at: tsIso, source: "meta_webhook" };

        if (nextStatus === "sent" && !rec.sentAt) rec.sentAt = tsIso;
        if (nextStatus === "delivered") rec.deliveredAt = tsIso;
        if (nextStatus === "read") {
          if (!rec.deliveredAt) rec.deliveredAt = tsIso;
          rec.readAt = tsIso;
        }
        if (nextStatus === "failed") {
          rec.failedAt = tsIso;
          const err0 = Array.isArray(upd.errors) && upd.errors[0] ? upd.errors[0] : null;
          if (err0) {
            rec.errorCode = String(err0.code || "META_DELIVERY_FAILED");
            rec.errorReason = String(
              err0.error_data?.details || err0.message || err0.title || "Delivery failed"
            ).slice(0, 240);
            historyEntry.errorCode = rec.errorCode;
            historyEntry.errorReason = rec.errorReason;
          }
        }

        rec.statusHistory = Array.isArray(rec.statusHistory) ? rec.statusHistory : [];
        rec.statusHistory.push(historyEntry);
        touchedCampaignIndices.add(ci);
        matched++;
        break;
      }

      if (!found) ignored++;
    }

    if (touchedCampaignIndices.size > 0) {
      for (const ci of touchedCampaignIndices) {
        recomputeCampaignSummary(campaigns[ci]);
      }
      saveCampaignsRaw(campaigns);
    }

    return { processed: updates.length, matched, ignored };
  }

  function generateDeliveryReport(campaignId, format = "json") {
    const campaign = getCampaignById(campaignId);
    if (!campaign) return null;

    const rows = (campaign.recipients || []).map((r) => ({
      campaignId: campaign.id,
      campaignName: campaign.name,
      phone: r.phone,
      name: r.name || "",
      category: campaign.category,
      templateName: campaign.templateName,
      status: r.status,
      messageId: r.messageId || "",
      metaBaseCostInr: r.metaBaseCostInr,
      metaGstInr: r.metaGstInr,
      metaTotalCostInr: r.metaTotalCostInr,
      clientBillInr: r.clientBillInr,
      marginInr: r.marginInr,
      mode: campaign.mode,
      sentAt: r.sentAt || "",
      deliveredAt: r.deliveredAt || "",
      readAt: r.readAt || "",
      failedAt: r.failedAt || "",
      errorCode: r.errorCode || "",
      errorReason: r.errorReason || ""
    }));

    if (String(format).toLowerCase() === "csv") {
      const headers = [
        "Campaign ID", "Campaign Name", "Phone", "Name", "Category", "Template",
        "Status", "Message ID", "Meta Base Cost (INR)", "GST 18% (INR)",
        "Meta Total Cost (INR)", "Client Bill (INR)", "Margin (INR)", "Mode",
        "Sent At", "Delivered At", "Read At", "Failed At", "Error Code", "Error Reason"
      ];
      const csvLines = [headers.map(escapeCsvCell).join(",")];
      for (const row of rows) {
        csvLines.push([
          row.campaignId, row.campaignName, row.phone, row.name, row.category, row.templateName,
          row.status, row.messageId, row.metaBaseCostInr, row.metaGstInr,
          row.metaTotalCostInr, row.clientBillInr, row.marginInr, row.mode,
          row.sentAt, row.deliveredAt, row.readAt, row.failedAt, row.errorCode, row.errorReason
        ].map(escapeCsvCell).join(","));
      }
      return {
        format: "csv",
        filename: `${campaign.id}-delivery-report.csv`,
        contentType: "text/csv; charset=utf-8",
        content: csvLines.join("\n")
      };
    }

    return {
      format: "json",
      filename: `${campaign.id}-delivery-report.json`,
      contentType: "application/json; charset=utf-8",
      content: {
        campaign: {
          id: campaign.id,
          name: campaign.name,
          category: campaign.category,
          templateName: campaign.templateName,
          language: campaign.language,
          mode: campaign.mode,
          status: campaign.status,
          summary: campaign.summary,
          economics: campaign.economics,
          compliance: campaign.compliance,
          createdAt: campaign.createdAt,
          dispatchedAt: campaign.dispatchedAt
        },
        rows
      }
    };
  }

  function getDashboardSummary() {
    const campaigns = getCampaignsRaw();
    const wallet = getWallet();
    const suppressionCount = getSuppressionList().length;

    let totalSent = 0;
    let totalDelivered = 0;
    let totalRead = 0;
    let totalFailed = 0;
    let totalMetaCostInr = 0;
    let totalRevenueInr = 0;
    let totalMarginInr = 0;
    let complianceWarnings = 0;

    for (const c of campaigns) {
      const s = c.summary || {};
      totalSent += s.sent || 0;
      totalDelivered += s.delivered || 0;
      totalRead += s.read || 0;
      totalFailed += s.failed || 0;
      if (c.compliance && c.compliance.status !== "PASS") complianceWarnings++;

      for (const r of c.recipients || []) {
        if (r.status === "sent" || r.status === "delivered" || r.status === "read" || r.status === "simulated_sent") {
          totalMetaCostInr += Number(r.metaTotalCostInr || 0);
          totalRevenueInr += Number(r.clientBillInr || 0);
          totalMarginInr += Number(r.marginInr || 0);
        }
      }
    }

    return {
      kpis: {
        totalCampaigns: campaigns.length,
        totalSent,
        totalDelivered,
        deliveredPct: totalSent > 0 ? roundInr((totalDelivered / totalSent) * 100) : 0,
        totalRead,
        readPct: totalDelivered > 0 ? roundInr((totalRead / totalDelivered) * 100) : 0,
        totalFailed,
        totalMetaCostInr: roundInr(totalMetaCostInr),
        totalRevenueInr: roundInr(totalRevenueInr),
        totalMarginInr: roundInr(totalMarginInr),
        walletBalanceInr: wallet.balanceInr,
        complianceWarnings,
        suppressionCount
      },
      pricing: {
        gstRate: GST_RATE,
        marketing: calculateUnitEconomics({ category: "marketing", recipientCount: 1 }),
        utility: calculateUnitEconomics({ category: "utility", recipientCount: 1 }),
        authentication: calculateUnitEconomics({ category: "authentication", recipientCount: 1 })
      },
      system: {
        mode: isLiveEnabled() ? "live" : "dry_run",
        liveEnabled: isLiveEnabled(),
        cloudConfigured: isCloudConfigured(),
        webhookSecretConfigured: Boolean(process.env.META_APP_SECRET)
      },
      wallet: {
        balanceInr: wallet.balanceInr,
        totalCreditedInr: wallet.totalCreditedInr || 0,
        totalDebitedInr: wallet.totalDebitedInr || 0
      },
      campaigns: listCampaigns()
    };
  }

  /**
   * Create a realistic DRY-RUN sample campaign for executive preview (zero real messages sent).
   */
  async function loadSampleDemoCampaign() {
    const sample = createCampaign({
      name: "GARUDA Enterprise Launch Preview",
      category: "marketing",
      templateName: "garuda_cloud_launch_v1",
      language: "en_US",
      templateBody: "Namaste {{1}}, unlock direct Meta Cloud API campaigns with 0% BSP markup. Reply STOP to opt out.",
      variableMapping: ["{{name}}"],
      recipientsInput: [
        "phone,name",
        "+919999000101,Aarav Sharma",
        "+919999000102,Meera Patel",
        "+919999000103,Rohan Verma",
        "+919999000104,Ananya Iyer",
        "+919999000105,Kabir Malhotra",
        "+919999000106,Priya Nair"
      ].join("\n"),
      isSample: true,
      batchSize: 10,
      batchDelayMs: 0
    });

    await dispatchCampaign(sample.id, { dryRun: true, batchDelayMs: 0 });

    // Simulate realistic webhook status callbacks on the dry-run sample IDs
    const loaded = getCampaignById(sample.id);
    if (loaded && loaded.recipients.length >= 6) {
      const nowSec = Math.floor(Date.now() / 1000);
      processStatusWebhook({
        entry: [{
          changes: [{
            value: {
              statuses: [
                { id: loaded.recipients[0].messageId, status: "read", timestamp: String(nowSec) },
                { id: loaded.recipients[1].messageId, status: "read", timestamp: String(nowSec) },
                { id: loaded.recipients[2].messageId, status: "read", timestamp: String(nowSec) },
                { id: loaded.recipients[3].messageId, status: "delivered", timestamp: String(nowSec) },
                { id: loaded.recipients[4].messageId, status: "delivered", timestamp: String(nowSec) },
                {
                  id: loaded.recipients[5].messageId,
                  status: "failed",
                  timestamp: String(nowSec),
                  errors: [{ code: 131026, title: "Message undeliverable", message: "Recipient not on WhatsApp" }]
                }
              ]
            }
          }]
        }]
      });
    }

    return getCampaignById(sample.id);
  }

  return {
    dataDir,
    GST_RATE,
    DEFAULT_META_BASE_RATES_INR,
    isLiveEnabled,
    isCloudConfigured,
    normalizePhoneToE164,
    calculateUnitEconomics,
    runComplianceCheck,
    verifyMetaSignature,
    parseRecipientsInput,
    previewCampaign,
    createCampaign,
    listCampaigns,
    getCampaignById,
    deleteCampaign,
    dispatchCampaign,
    processStatusWebhook,
    generateDeliveryReport,
    getDashboardSummary,
    getWallet,
    topUpWallet,
    debitWallet,
    getSuppressionList,
    addSuppression,
    removeSuppression,
    loadSampleDemoCampaign
  };
}

const defaultService = createCampaignService();

module.exports = {
  ...defaultService,
  createCampaignService,
  normalizePhoneToE164,
  calculateUnitEconomics,
  runComplianceCheck,
  verifyMetaSignature,
  escapeCsvCell,
  GST_RATE,
  DEFAULT_META_BASE_RATES_INR
};
