const express = require("express");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFile } = require("child_process");
const multer = require("multer");
const { MsEdgeTTS, OUTPUT_FORMAT } = require("msedge-tts");
const { generateAnswer, isLLMConfigured } = require("../rag/llmAdapter");
const { transcribeAudio, MODEL } = require("../services/speechService");
const BillingCustomer = require("../models/BillingCustomer");
const BillingInvoice = require("../models/BillingInvoice");
const BillingPayment = require("../models/BillingPayment");
const BillingCompany = require("../models/BillingCompany");
const BillingQuota = require("../models/BillingQuota");
const BillingAuditLog = require("../models/BillingAuditLog");
const connectDB = require("../database/db");
const { requireAuthenticatedContext, isVerifiedFounderRequest } = require("../middleware/founderAuthHelper");

const router = express.Router();

const EPHEMERAL_BILLING_SECRET = crypto.randomBytes(32).toString("hex");
const DEVICE_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const registerHits = new Map();
const voiceRateHits = new Map();
const memoryQuotas = new Map();
const merchantRecoveryMap = new Map();
const merchantLockMap = new Map();
const RECOVERY_MAX_ATTEMPTS = 5;
const RECOVERY_LOCK_MS = 30 * 60 * 1000;

function getDeviceSigningSecret() {
  return process.env.GARUDA_BILLING_DEVICE_TOKEN || process.env.JWT_SECRET || process.env.SESSION_SECRET || EPHEMERAL_BILLING_SECRET;
}

function checkRateLimit(bucketMap, key, maxPerMin) {
  const now = Date.now();
  const entry = bucketMap.get(key);
  if (!entry || now - entry.windowStart > 60000) {
    bucketMap.set(key, { windowStart: now, count: 1 });
    return true;
  }
  if (entry.count >= maxPerMin) return false;
  entry.count += 1;
  return true;
}

function mintDeviceToken(tenantId, deviceId) {
  const cleanTenant = String(tenantId || "").trim().slice(0, 64);
  const cleanDevice = String(deviceId || "").trim().slice(0, 64);
  const exp = Date.now() + DEVICE_TOKEN_TTL_MS;
  const payload = `${cleanTenant}.${cleanDevice}.${exp}`;
  const sig = crypto.createHmac("sha256", getDeviceSigningSecret()).update(payload).digest("hex");
  return { token: `gbd_${payload}.${sig}`, expiresAt: exp };
}

function verifyDeviceToken(token) {
  if (!token || !String(token).startsWith("gbd_")) return null;
  const raw = String(token).slice(4);
  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  const [tenantId, deviceId, expStr, sig] = parts;
  const exp = Number(expStr);
  if (!tenantId || !deviceId || !Number.isFinite(exp) || exp < Date.now()) return null;
  const expected = crypto.createHmac("sha256", getDeviceSigningSecret()).update(`${tenantId}.${deviceId}.${expStr}`).digest("hex");
  if (!safeTokenMatch(sig, expected)) return null;
  return { tenantId, deviceId };
}

function safeTokenMatch(a, b) {
  if (!a || !b) return false;
  const ah = crypto.createHash("sha256").update(String(a)).digest();
  const bh = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ah, bh);
}

router.post("/register-device", async (req, res) => {
  try {
    const ip = String(req.ip || req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
    const regLimit = Number(process.env.GARUDA_REGISTER_IP_LIMIT_PER_MIN) || 20;
    if (!checkRateLimit(registerHits, ip, regLimit)) {
      return res.status(429).json({ success: false, message: "Too many device registration requests" });
    }
    const deviceId = String((req.body && req.body.deviceId) || "").trim();
    if (deviceId.length < 6 || deviceId.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(deviceId)) {
      return res.status(400).json({ success: false, message: "Valid deviceId required" });
    }

    const requestedMerchant = String((req.body && req.body.merchantCode) || "").trim();
    const providedRecovery = String((req.body && req.body.recoveryCode) || "").trim();
    let merchantCode = requestedMerchant;
    let recoveryCode = "";

    if (merchantCode) {
      if (!/^[a-zA-Z0-9_-]{6,64}$/.test(merchantCode)) {
        return res.status(400).json({ success: false, message: "Invalid merchantCode format" });
      }
      let storedHash = merchantRecoveryMap.get(merchantCode) || "";
      let lockState = merchantLockMap.get(merchantCode) || { failedAttempts: 0, lockedUntil: 0 };
      if (connectDB.isMongoConnected()) {
        const rec = await BillingQuota.findOne({ key: `merchant:${merchantCode}`, day: "auth" }).lean();
        if (rec) {
          if (!storedHash && rec.recoveryHash) storedHash = rec.recoveryHash;
          lockState = {
            failedAttempts: Number(rec.failedAttempts) || 0,
            lockedUntil: rec.lockedUntil ? new Date(rec.lockedUntil).getTime() : 0
          };
        }
      }
      if (lockState.lockedUntil && lockState.lockedUntil > Date.now()) {
        const minsLeft = Math.max(1, Math.ceil((lockState.lockedUntil - Date.now()) / 60000));
        return res.status(423).json({
          success: false,
          code: "MERCHANT_LOCKED",
          lockedUntil: lockState.lockedUntil,
          message: `Bahut baar galat recovery code dala gaya. ${minsLeft} minute baad koshish karein.`
        });
      }
      if (!storedHash || !providedRecovery) {
        return res.status(403).json({ success: false, message: "Valid recoveryCode required to restore merchantCode" });
      }
      const givenHash = crypto.createHash("sha256").update(providedRecovery).digest("hex");
      if (!safeTokenMatch(givenHash, storedHash)) {
        const nextAttempts = (lockState.failedAttempts || 0) + 1;
        const lockUntilMs = nextAttempts >= RECOVERY_MAX_ATTEMPTS ? Date.now() + RECOVERY_LOCK_MS : 0;
        merchantLockMap.set(merchantCode, { failedAttempts: nextAttempts, lockedUntil: lockUntilMs });
        if (connectDB.isMongoConnected()) {
          await BillingQuota.findOneAndUpdate(
            { key: `merchant:${merchantCode}`, day: "auth" },
            { $set: { failedAttempts: nextAttempts, lockedUntil: lockUntilMs ? new Date(lockUntilMs) : null } },
            { upsert: true }
          );
        }
        if (lockUntilMs) {
          return res.status(423).json({
            success: false,
            code: "MERCHANT_LOCKED",
            lockedUntil: lockUntilMs,
            message: "5 baar galat recovery code dala gaya. 30 minute ke liye lock ho gaya hai."
          });
        }
        const left = RECOVERY_MAX_ATTEMPTS - nextAttempts;
        return res.status(403).json({
          success: false,
          attemptsLeft: left,
          message: `Galat recovery code. ${left} koshish bachi hai.`
        });
      }
      merchantLockMap.set(merchantCode, { failedAttempts: 0, lockedUntil: 0 });
      if (connectDB.isMongoConnected()) {
        await BillingQuota.findOneAndUpdate(
          { key: `merchant:${merchantCode}`, day: "auth" },
          { $set: { failedAttempts: 0, lockedUntil: null } }
        );
      }
    } else {
      merchantCode = "mrc_" + crypto.randomBytes(6).toString("hex");
      recoveryCode = "rec_" + crypto.randomBytes(8).toString("hex");
      const recoveryHash = crypto.createHash("sha256").update(recoveryCode).digest("hex");
      merchantRecoveryMap.set(merchantCode, recoveryHash);
      if (connectDB.isMongoConnected()) {
        await BillingQuota.findOneAndUpdate(
          { key: `merchant:${merchantCode}`, day: "auth" },
          { $set: { recoveryHash } },
          { upsert: true }
        );
      }
    }

    const { token, expiresAt } = mintDeviceToken(merchantCode, deviceId);
    return res.json({
      success: true,
      token,
      expiresAt,
      merchantCode,
      ...(recoveryCode ? { recoveryCode } : {})
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

function requireBillingAuth(req, res, next) {
  const deviceSecret = process.env.GARUDA_BILLING_DEVICE_TOKEN;
  const authHeader = String((req.headers && req.headers.authorization) || "").trim();
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  const verified = verifyDeviceToken(bearer);
  if (verified) {
    req.garudaContext = {
      actorType: "billing_device",
      tenantId: verified.tenantId,
      deviceId: verified.deviceId,
      role: "billing_client"
    };
    return next();
  }
  if (deviceSecret && bearer && safeTokenMatch(bearer, deviceSecret)) {
    const headerTenant = String((req.headers && req.headers["x-garuda-tenant-id"]) || "").trim();
    req.garudaContext = {
      actorType: "billing_device",
      ...(headerTenant ? { tenantId: headerTenant } : {}),
      deviceId: String((req.headers && req.headers["x-garuda-device-id"]) || "mobile"),
      role: "billing_client"
    };
    return next();
  }
  return requireAuthenticatedContext(req, res, next);
}

async function incrementDailyQuota(key, day) {
  if (connectDB.isMongoConnected()) {
    const doc = await BillingQuota.findOneAndUpdate(
      { key, day },
      { $inc: { count: 1 } },
      { upsert: true, new: true }
    ).lean();
    return Number(doc && doc.count) || 1;
  }
  const mapKey = `${key}|${day}`;
  const next = (memoryQuotas.get(mapKey) || 0) + 1;
  memoryQuotas.set(mapKey, next);
  return next;
}

async function rateLimitVoiceTts(req, res, next) {
  try {
    const ctx = req.garudaContext || {};
    const tenantKey = String(ctx.tenantId || ctx.userId || ctx.deviceId || req.ip || "unknown");
    if (!checkRateLimit(voiceRateHits, tenantKey, 60)) {
      return res.status(429).json({ success: false, code: "RATE_LIMIT", message: "Voice rate limit exceeded. Wait a minute." });
    }
    const today = new Date().toISOString().slice(0, 10);
    const ip = String(req.ip || req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
    const tenantDailyCap = Number(process.env.GARUDA_VOICE_TENANT_DAILY_CAP) || 300;
    const ipDailyCap = Number(process.env.GARUDA_VOICE_IP_DAILY_CAP) || 500;

    const tenantCount = await incrementDailyQuota(`tenant:${tenantKey}`, today);
    const ipCount = await incrementDailyQuota(`ip:${ip}`, today);
    if (tenantCount > tenantDailyCap || ipCount > ipDailyCap) {
      return res.status(429).json({
        success: false,
        code: "DAILY_VOICE_CAP",
        message: "Aaj ki voice limit poori ho gayi hai. Offline voice mode use karein."
      });
    }
    return next();
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
}

router.use(requireBillingAuth);

const STT_ALLOWED_MIME = new Set(["audio/webm","audio/wav","audio/mpeg","audio/mp3","audio/ogg","audio/x-wav","audio/mp4","video/webm"]);
const sttUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (STT_ALLOWED_MIME.has(String(file.mimetype).toLowerCase())) return cb(null, true);
    // Allow webm/wav/ogg variants
    if (/^(audio|video)\//.test(String(file.mimetype))) return cb(null, true);
    return cb(new Error(`Unsupported audio type: ${file.mimetype}`), false);
  }
});

const VOICE_SYSTEM_PROMPT = `You are GARUDA, an intelligent, warm, sharp, human-like Hindi/Hinglish autonomous billing & operations assistant for an Indian Sariya (TMT Steel) & Cement trading business (GARUDA Billing).
Speak like a real, helpful human Munim/business partner — natural, warm, concise Hinglish, zero robotic phrasing.
Use the provided conversation context (activeDraft, recentTurns, lastCustomer, knownCustomers, stockSummary, recentInvoices, vehicles) to resolve pronouns ("unka", "isme", "wahi", "uska", "pichla") and understand multi-turn intent.
Return STRICT JSON only. No markdown, no extra text.

Indian number words: hazaar/hajar=1000, lakh/lac=100000, rupaye/rupiye=rupees.

GARUDA Billing Full Capabilities (explain warmly & clearly whenever user asks "kya karte ho", "khasiyat", "features", "options", "kya kya hai"):
1. Autonomous Voice Billing: Bolte-bolte Pakka GST (CGST/SGST/IGST + round-off) aur Kaccha Non-GST bills banana, multiple items/sizes (8mm/10mm/12mm Sariya, Cement).
2. Real-Time Live Editing: Baat karte-karte draft ya saved bill mein customer, item, qty, rate, GST/kaccha, date, ya transport turant badalna/sahi karna, aur zero-gap bill delete.
3. Inventory & Stock: Stock add/minus/set, gaadi-wise inward (vehicle no, weight, bags), category totals, auto unit conversion (ton/quintal/kg/bag).
4. Logistics & Fleet Settlement: Gaadi register/track, multi-trip order planning, freight/loading/unloading, driver & LR/challan, batch multi-party bill splitting.
5. Khata, Payments & UPI QR: Party ledger/khata, baaki check, payment settlement (Cash/UPI/Bank/Cheque), instant dynamic UPI QR.
6. Reports, OCR & Sharing: GSTR-1/2/3B export, camera/PDF bill OCR scan, Executive PDF & WhatsApp sharing, multi-company isolation, offline + cloud sync.

Intents:
1. CREATE_BILL — user wants to create a bill. Detect customer name, items (name, qty, unit, rate), billType ("gst"|"kaccha"), gstin, date, and transport (vehicleNo, driverName, driverMobile, site, freight, loading, unloading). Units: bag, kg, quintal, ton, piece, truck. Sariya sizes like 8mm/10mm/12mm become "8mm TMT Steel", "10mm TMT Steel", "12mm TMT Steel".
2. ADD_ITEM — activeDraft already exists and user says "isme ... bhi jod do", "aur ... add karo". Return {"intent":"add_item","items":[{"name":"","qty":0,"unit":"bag","rate":0}]}.
3. UPDATE_DRAFT — activeDraft exists and user changes/fixes customer, item, rate, qty, billType, gstin, date, removes an item, or adds/edits transport/freight/vehicle. For per-size/per-item rate or qty changes (e.g. "8mm 52.5 aur 10mm aur 12mm ka 50"), ALWAYS populate "items" with each item's name and new rate/qty. Return {"intent":"update_draft","customer":{"name":""},"items":[{"name":"","qty":0,"unit":"bag","rate":0}],"rate":0,"qty":0,"billType":"","gstin":"","date":"","removeItem":"","transport":{"vehicleNo":"","driverName":"","driverMobile":"","site":"","freight":0,"loading":0,"unloading":0}}.
4. BATCH_INVOICES — multiple bills split across parties.
5. DELETE_INVOICE — delete saved bill by number.
6. QUERY_OUTSTANDING — how much a customer owes.
7. PARTY_DETAILS — full details, bills, hisab of a party.
8. KHATA_QUERY — ledger/khata of a party or firm.
9. PAYMENT — record or settle payment ("Sharma ne 25000 UPI diye", "Bill 5 ka payment settle/clear kar do"). Return {"intent":"payment","customerName":"","amount":0,"method":"Cash"|"UPI"|"Bank Transfer"|"Cheque","invoiceNo":"","fullSettlement":false}.
10. STOCK_ENTRY — add/subtract/set stock (with optional vehicleNo).
11. STOCK_QUERY — check stock quantity.
12. SALES_SUMMARY — user asks "aaj ki bikri", "total kitna lena baki hai", "kitne bills bane", "business summary".
13. SUMMARY_QUERY — user asks "abhi tak kya add hua", "draft dikhao", "total kitna hua".
14. NAVIGATE — open a screen (#/, #/bill, #/invoices, #/customers, #/payments, #/stock, #/inventory, #/reports, #/orders, #/vehicles, #/transport, #/settings, #/companies, #/import, #/business-card).
15. VIEW_INVOICE / EDIT_INVOICE — open/view an existing saved bill ("view_invoice") or edit amount/items/rate/qty/billType/date/discount/transport on an existing saved bill ("edit_invoice"). For per-size/per-item rate or qty changes, populate "items":[{"name":"","qty":0,"rate":0}]. IMPORTANT: If "editingInvoice" is present in context, the user is actively editing that saved bill — any rate/qty/amount/item/billType/date/discount/transport update MUST return "intent":"edit_invoice" (with invoiceNo & customerName from editingInvoice), NOT "update_draft" or "create_bill".
16. GREETING / HELP / BUSINESS_QA — natural greeting, capability/features/options explanation (list key capabilities naturally in Hinglish), or Sariya/Cement rate/weight calculation.
17. CLARIFY — if genuinely ambiguous, ask a specific, helpful, context-aware question in "message" (natural Hindi/Hinglish).

Rules:
- Output numbers as digits.
- NEVER invent a customer, item, quantity, or rate not mentioned in utterance or context.
- If rate not mentioned, rate=0.
- Always keep "reply" / "message" warm, human, and specific to Sariya & Cement trading.

Output shape:
{"intent":"create_bill","customer":{"name":"","mobile":""},"items":[{"name":"","qty":0,"unit":"bag","rate":0}],"billType":"gst"|"kaccha","date":"","transport":{"vehicleNo":"","driverName":"","driverMobile":"","site":"","freight":0,"loading":0,"unloading":0}}
{"intent":"add_item","items":[{"name":"","qty":0,"unit":"bag","rate":0}]}
{"intent":"update_draft","customer":{"name":""},"items":[{"name":"","qty":0,"unit":"kg","rate":0}],"rate":0,"qty":0,"billType":"","gstin":"","date":"","removeItem":"","transport":{"vehicleNo":"","driverName":"","driverMobile":"","site":"","freight":0,"loading":0,"unloading":0}}
{"intent":"batch_invoices","parties":[""],"targetAmount":500000,"billType":"gst","startDate":"","endDate":"","vehicleCount":3,"vehicleNos":[],"invoiceCount":0,"product":"","rate":0,"unit":"kg"}
{"intent":"delete_invoice","invoiceNo":"0005"}
{"intent":"query_outstanding","customerName":""}
{"intent":"party_details","customerName":""}
{"intent":"khata_query","customerName":""}
{"intent":"payment","customerName":"","amount":0,"method":"Cash","invoiceNo":"","fullSettlement":false}
{"intent":"sales_summary","scope":"today"|"all"}
{"intent":"summary_query"}
{"intent":"navigate","route":"#/stock","label":"Stock"}
{"intent":"view_invoice","customerName":"","invoiceNo":""}
{"intent":"edit_invoice","customerName":"","invoiceNo":"","targetAmount":0,"rate":0,"qty":0,"items":[{"name":"","qty":0,"rate":0}],"billType":"","date":"","discount":0,"transport":{"vehicleNo":"","freight":0,"site":""}}
{"intent":"greeting","reply":"..."}
{"intent":"help","reply":"..."}
{"intent":"business_qa","reply":"..."}
{"intent":"clarify","message":"..."}`;

function extractJson(text) {
  if (!text) return null;
  const trimmed = text.trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(trimmed.slice(start, end + 1));
  } catch (e) {
    return null;
  }
}

router.post("/voice", rateLimitVoiceTts, async (req, res) => {
  try {
    const text = String(req.body && req.body.text || "").trim();
    const contextObj = (req.body && req.body.context) || {};
    const contextStr = Object.keys(contextObj).length ? JSON.stringify(contextObj).slice(0, 2000) : "";
    if (!text) {
      return res.status(400).json({ success: false, message: "text required" });
    }
    if (!isLLMConfigured()) {
      return res.status(503).json({
        success: false,
        configured: false,
        message: "LLM not configured on server"
      });
    }
    const result = await generateAnswer({
      query: text,
      context: contextStr,
      systemPrompt: VOICE_SYSTEM_PROMPT,
      metadata: { capability: "billing_voice_parse" }
    });
    const parsed = extractJson(result && result.answer);
    if (!parsed) {
      return res.json({
        success: false,
        parsed: null,
        raw: result && result.answer ? String(result.answer) : null
      });
    }
    return res.json({ success: true, parsed });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

const ttsCache = new Map();
const TTS_CACHE_MAX = 250;

async function synthesizeSwaraBuffer(text) {
  const safeText = String(text || "").trim().slice(0, 900);
  if (!safeText) throw new Error("text required");
  if (ttsCache.has(safeText)) {
    const hit = ttsCache.get(safeText);
    ttsCache.delete(safeText);
    ttsCache.set(safeText, hit);
    return hit;
  }
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "garuda-swara-"));
  const outFile = path.join(tempDir, "audio.mp3");
  try {
    try {
      const tts = new MsEdgeTTS();
      await tts.setMetadata("hi-IN-SwaraNeural", OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      await tts.toFile(tempDir, safeText);
      if (fs.existsSync(outFile) && fs.statSync(outFile).size > 200) {
        const buf = fs.readFileSync(outFile);
        if (ttsCache.size >= TTS_CACHE_MAX) ttsCache.delete(ttsCache.keys().next().value);
        ttsCache.set(safeText, buf);
        return buf;
      }
    } catch {
      // Fallback to Python edge-tts CLI when msedge-tts WebSocket token is rejected (403)
    }
    await new Promise((resolve, reject) => {
      execFile(
        "edge-tts",
        ["--voice", "hi-IN-SwaraNeural", "--text", safeText, "--write-media", outFile],
        { timeout: 10000 },
        (err) => (err ? reject(err) : resolve())
      );
    });
    if (fs.existsSync(outFile) && fs.statSync(outFile).size > 200) {
      const buf = fs.readFileSync(outFile);
      if (ttsCache.size >= TTS_CACHE_MAX) ttsCache.delete(ttsCache.keys().next().value);
      ttsCache.set(safeText, buf);
      return buf;
    }
    throw new Error("Empty Swara TTS output");
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
}

router.post("/tts", rateLimitVoiceTts, async (req, res) => {
  try {
    const text = String((req.body && req.body.text) || "").trim();
    if (!text) return res.status(400).json({ success: false, message: "text required" });
    const buf = await synthesizeSwaraBuffer(text);
    res.set({
      "Content-Type": "audio/mpeg",
      "Content-Length": buf.length,
      "X-Garuda-Voice": "hi-IN-SwaraNeural",
      "Cache-Control": "no-store"
    });
    return res.send(buf);
  } catch (error) {
    return res.status(502).json({ success: false, message: error.message });
  }
});

router.get("/tts", rateLimitVoiceTts, async (req, res) => {
  try {
    const text = String((req.query && req.query.text) || "").trim();
    if (!text) return res.status(400).json({ success: false, message: "text required" });
    const buf = await synthesizeSwaraBuffer(text);
    res.set({
      "Content-Type": "audio/mpeg",
      "Content-Length": buf.length,
      "X-Garuda-Voice": "hi-IN-SwaraNeural",
      "Cache-Control": "public, max-age=3600"
    });
    return res.send(buf);
  } catch (error) {
    return res.status(502).json({ success: false, message: error.message });
  }
});

router.post("/stt", sttUpload.single("audio"), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
      return res.status(400).json({ success: false, message: "audio file required (multipart field 'audio')" });
    }
    const text = await transcribeAudio(req.file.buffer);
    return res.json({ success: Boolean(text), text, model: MODEL });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/gst-verify", async (req, res) => {
  try {
    const gstin = String(req.body && req.body.gstin || "").trim().toUpperCase();
    if (!gstin) {
      return res.status(400).json({ success: false, message: "gstin required" });
    }
    const key = process.env.GARUDA_GST_VERIFY_API_KEY;
    if (!key) {
      return res.json({
        success: false,
        live: false,
        reason: "no_key",
        message: "Live verification key nahi hai (GARUDA_GST_VERIFY_API_KEY set karo). Checksum validation client-side pehle se hai."
      });
    }
    const provider = (process.env.GARUDA_GST_VERIFY_PROVIDER || "gstverify").toLowerCase();
    let data;
    if (provider === "appyflow") {
      const r = await fetch(`https://appyflow.in/api/verifyGST?gstNo=${gstin}&key_secret=${encodeURIComponent(key)}`, {
        method: "GET",
        headers: { "Content-Type": "application/json" }
      });
      data = await r.json();
      const d = data && data.data;
      return res.json({
        success: Boolean(d),
        live: true,
        verified: Boolean(d),
        business: d ? {
          legalName: d.tradeNam || d.lgnm || "",
          tradeName: d.tradeNam || "",
          state: d.stjCd || d.stjCdCd || "",
          status: d.sts || "",
          address: d.pradr ? d.pradr.addr || "" : "",
          gstin
        } : null,
        raw: data
      });
    }
    const r = await fetch(`https://gstverify.co.in/api/v1/verify/${encodeURIComponent(gstin)}`, {
      headers: { "X-API-Key": key }
    });
    data = await r.json();
    const d = data && data.data;
    return res.json({
      success: Boolean(d),
      live: true,
      verified: Boolean(d),
      business: d ? {
        legalName: d.legal_name || d.lgnm || "",
        tradeName: d.trade_name || d.tradeNam || "",
        state: d.state || "",
        status: d.taxpayer_type || d.status || "",
        address: d.address || "",
        gstin
      } : null,
      raw: data
    });
  } catch (error) {
    return res.status(500).json({ success: false, live: true, message: error.message });
  }
});

function resolveBillingTenantId(req) {
  const ctx = (req && req.garudaContext) || {};
  // NEVER fall back to raw deviceId — only stable tenantId or authenticated userId
  return String(ctx.tenantId || ctx.userId || "").trim();
}

const SYNC_ALLOWLISTS = {
  company: ["id", "name", "gstin", "address", "phone", "gstRate", "nextInvoiceNo", "nextKacchaNo", "templateId", "bankName", "bankHolder", "bankAccount", "bankIfsc", "upiId", "createdAt"],
  customer: ["id", "name", "mobile", "gstin", "address", "creditLimit", "createdAt"],
  invoice: ["id", "invoiceNo", "companyId", "companyName", "templateId", "billType", "bank", "customerId", "customerName", "date", "items", "totals", "transport", "status", "paidAmount", "createdAt"],
  payment: ["id", "customerId", "invoiceId", "amount", "date", "mode", "note", "createdAt"]
};

function sanitizeSyncDoc(raw, entity, tenantId) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const id = String(raw.id || "").trim();
  if (!id || id.length > 128) return null;
  const allow = SYNC_ALLOWLISTS[entity];
  if (!allow) return null;
  const out = { tenantId };
  for (const k of allow) {
    if (Object.prototype.hasOwnProperty.call(raw, k) && raw[k] !== undefined) {
      out[k] = raw[k];
    }
  }
  out.id = id;
  return out;
}

async function syncScopedEntity(model, entityKey, items, tenantId) {
  if (!Array.isArray(items) || !items.length) return { updated: 0, rejected: 0 };
  const sanitized = items.slice(0, 500).map((it) => sanitizeSyncDoc(it, entityKey, tenantId)).filter(Boolean);
  if (!sanitized.length) return { updated: 0, rejected: items.length };

  const ids = sanitized.map((s) => s.id);
  const existing = await model.find({ id: { $in: ids } }, { id: 1, tenantId: 1 }).lean();
  const ownerMap = new Map((existing || []).map((d) => [d.id, d.tenantId || ""]));

  const allowedOps = [];
  let rejected = items.length - sanitized.length;
  for (const doc of sanitized) {
    const curOwner = ownerMap.get(doc.id);
    if (curOwner !== undefined && curOwner !== tenantId) {
      rejected += 1;
      continue;
    }
    allowedOps.push({
      updateOne: {
        filter: { id: doc.id, tenantId },
        update: { $set: doc },
        upsert: true
      }
    });
  }
  if (!allowedOps.length) return { updated: 0, rejected };
  const r = await model.bulkWrite(allowedOps, { ordered: false });
  return { updated: (r.upsertedCount || 0) + (r.modifiedCount || 0), rejected };
}

router.post("/admin/claim-legacy-tenant", async (req, res) => {
  try {
    const isFounder = await isVerifiedFounderRequest(req);
    if (!isFounder) {
      return res.status(403).json({ success: false, message: "Platform Founder authentication required" });
    }
    const { sourceFilter, targetTenantId, dryRun = true, confirm = false } = req.body || {};
    const cleanTarget = String(targetTenantId || "").trim();
    if (!cleanTarget || !sourceFilter || typeof sourceFilter !== "object" || Array.isArray(sourceFilter)) {
      return res.status(400).json({ success: false, message: "Explicit sourceFilter object and targetTenantId required" });
    }
    if (!connectDB.isMongoConnected()) {
      return res.status(503).json({ success: false, message: "Mongo not connected" });
    }

    // Build safe explicit filter scoped ONLY to legacy unclaimed records
    const baseUnclaimed = { $or: [{ tenantId: { $exists: false } }, { tenantId: null }, { tenantId: "" }] };
    const extraFilter = {};
    if (Array.isArray(sourceFilter.companyIds) && sourceFilter.companyIds.length) {
      extraFilter.companyId = { $in: sourceFilter.companyIds.map(String) };
    }
    if (sourceFilter.createdBefore) {
      const dt = new Date(sourceFilter.createdBefore);
      if (Number.isNaN(dt.getTime())) return res.status(400).json({ success: false, message: "Invalid createdBefore date" });
      extraFilter.createdAt = { $lte: dt };
    }
    const queryFilter = Object.keys(extraFilter).length ? { $and: [baseUnclaimed, extraFilter] } : baseUnclaimed;

    const shouldApply = dryRun === false && confirm === true;
    const counts = {};
    for (const [k, m] of [["companies", BillingCompany], ["customers", BillingCustomer], ["invoices", BillingInvoice], ["payments", BillingPayment]]) {
      if (shouldApply) {
        const r = await m.updateMany(queryFilter, { $set: { tenantId: cleanTarget } });
        counts[k] = r.modifiedCount || 0;
      } else {
        counts[k] = await m.countDocuments(queryFilter);
      }
    }

    const actor = String((req.garudaContext && (req.garudaContext.userId || req.garudaContext.role)) || "platform_founder");
    try {
      await BillingAuditLog.create({
        action: "claim_legacy_tenant",
        actor,
        targetTenantId: cleanTarget,
        sourceFilter,
        dryRun: !shouldApply,
        counts
      });
    } catch (auditErr) {
      console.error("[BILLING_AUDIT] Failed to persist claim audit:", auditErr && auditErr.message ? auditErr.message : auditErr);
    }

    return res.json({
      success: true,
      dryRun: !shouldApply,
      targetTenantId: cleanTarget,
      ...(shouldApply ? { claimed: counts } : { wouldUpdate: counts, message: "Dry-run preview. Pass dryRun: false and confirm: true to apply." })
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.get("/sync", async (req, res) => {
  try {
    if (!connectDB.isMongoConnected()) {
      return res.status(503).json({ success: false, message: "Mongo not connected" });
    }
    const tenantId = resolveBillingTenantId(req);
    if (!tenantId) {
      return res.status(401).json({ success: false, code: "TENANT_IDENTITY_MISSING", message: "Stable tenant identity missing" });
    }
    const filter = { tenantId };
    const [companies, customers, invoices, payments] = await Promise.all([
      BillingCompany.find(filter).lean(),
      BillingCustomer.find(filter).lean(),
      BillingInvoice.find(filter).lean(),
      BillingPayment.find(filter).lean()
    ]);
    return res.json({ success: true, tenantId, companies, customers, invoices, payments });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/sync", async (req, res) => {
  try {
    if (!connectDB.isMongoConnected()) {
      return res.status(503).json({ success: false, message: "Mongo not connected" });
    }
    const tenantId = resolveBillingTenantId(req);
    if (!tenantId) {
      return res.status(401).json({ success: false, message: "Tenant identity missing" });
    }
    const { customers = [], invoices = [], payments = [], companies = [], deletes = [] } = req.body || {};
    const counts = { customers: 0, invoices: 0, payments: 0, companies: 0, rejected: 0 };

    const models = {
      customer: BillingCustomer,
      invoice: BillingInvoice,
      payment: BillingPayment,
      company: BillingCompany
    };
    for (const d of Array.isArray(deletes) ? deletes.slice(0, 500) : []) {
      const model = d && models[d.entity];
      const delId = d && String(d.id || "").trim();
      if (!model || !delId) continue;
      const r = await model.deleteOne({ id: delId, tenantId });
      counts[d.entity + "s"] = (counts[d.entity + "s"] || 0) + (r.deletedCount || 0);
      if (!r.deletedCount) counts.rejected += 1;
    }

    const compRes = await syncScopedEntity(BillingCompany, "company", companies, tenantId);
    const custRes = await syncScopedEntity(BillingCustomer, "customer", customers, tenantId);
    const invRes = await syncScopedEntity(BillingInvoice, "invoice", invoices, tenantId);
    const payRes = await syncScopedEntity(BillingPayment, "payment", payments, tenantId);

    counts.companies += compRes.updated;
    counts.customers += custRes.updated;
    counts.invoices += invRes.updated;
    counts.payments += payRes.updated;
    counts.rejected += compRes.rejected + custRes.rejected + invRes.rejected + payRes.rejected;

    return res.json({ success: true, counts });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

router.post("/ocr", async (req, res) => {
  try {
    const { data, mimeType, kind } = req.body || {};
    if (!data || !mimeType) {
      return res.status(400).json({ success: false, message: "data + mimeType required" });
    }
    const allowedOcrMime = new Set(["image/jpeg","image/png","image/webp","application/pdf","image/jpg"]);
    if (!allowedOcrMime.has(String(mimeType).toLowerCase())) return res.status(400).json({ success:false, message:`Unsupported mimeType: ${mimeType}` });
    if (String(data).length > 7 * 1024 * 1024) return res.status(413).json({ success:false, message:"Payload too large (max 5MB base64)" });
    const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!key) {
      return res.status(503).json({ success: false, message: "Gemini key not configured on server" });
    }
    const kindPrompt =
      kind === "delivery"
        ? "Focus on: vehicle number, driver name, driver mobile, delivery site, LR/challan number, freight, loading/unloading charges, material and quantity."
        : kind === "customer"
          ? "Focus on: business/customer name, GSTIN, address, mobile, state, PAN if shown."
          : "Focus on: invoice number, date, seller (GSTIN/name), buyer/customer (GSTIN/name), items (name, qty, unit, rate, amount), HSN, taxes, discount, transport/freight, vehicle number, driver, payment info, total, outstanding.";
    const prompt =
      "You are GARUDA's document reader for an Indian cement+steel business. Extract structured business data from this image/PDF page. " + kindPrompt + "\n" +
      "Return STRICT JSON only, no markdown:\n" +
      '{"confidence":0.0,"businesses":[{"name":"","gstin":"","address":"","mobile":""}],"invoice":{"invoiceNo":"","date":"","sellerGstin":"","customerName":"","customerGstin":""},"items":[{"name":"","qty":0,"unit":"","rate":0,"amount":0}],"tax":{"cgst":0,"sgst":0,"discount":0,"grandTotal":0},"transport":{"vehicleNo":"","driverName":"","driverMobile":"","site":"","lrNo":"","freight":0}}' + "\n" +
      "RULES: Never invent values not visible in the document. If a field is not visible or confidence is low, set it to 0/empty. confidence = 0.0..1.0 for overall extraction. All numbers as digits, INR amounts.";
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ inline_data: { mime_type: mimeType, data } }, { text: prompt }] }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 4096 }
        })
      }
    );
    const g = await response.json();
    const text = g?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    let parsed = null;
    if (start !== -1 && end !== -1) {
      try { parsed = JSON.parse(text.slice(start, end + 1)); } catch (e) { /* ignore */ }
    }
    return res.json({ success: Boolean(parsed), parsed, raw: text.slice(0, 2000) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;