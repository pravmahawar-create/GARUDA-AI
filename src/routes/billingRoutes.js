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
const connectDB = require("../database/db");
const { requireAuthenticatedContext } = require("../middleware/founderAuthHelper");

const router = express.Router();

function safeTokenMatch(a, b) {
  if (!a || !b) return false;
  const ah = crypto.createHash("sha256").update(String(a)).digest();
  const bh = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ah, bh);
}

function requireBillingAuth(req, res, next) {
  const deviceSecret = process.env.GARUDA_BILLING_DEVICE_TOKEN;
  const authHeader = String((req.headers && req.headers.authorization) || "").trim();
  const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (deviceSecret && bearer && safeTokenMatch(bearer, deviceSecret)) {
    req.garudaContext = {
      actorType: "billing_device",
      deviceId: String((req.headers && req.headers["x-garuda-device-id"]) || "mobile"),
      role: "billing_client"
    };
    return next();
  }
  return requireAuthenticatedContext(req, res, next);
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

const VOICE_SYSTEM_PROMPT = `You are Swara, an intelligent, warm, sharp Hindi/Hinglish billing & business assistant for an Indian Sariya (TMT Steel) & Cement trading business (GARUDA Billing).
The user speaks natural Hindi/Hinglish. Use the provided conversation context (activeDraft, recentTurns, lastCustomer, knownCustomers, stockSummary) to resolve pronouns ("unka", "isme", "wahi", "uska") and understand multi-turn intent.
Return STRICT JSON only. No markdown, no extra text.

Indian number words: hazaar/hajar=1000, lakh/lac=100000, rupaye/rupiye=rupees.

Intents:
1. CREATE_BILL — user wants to create a bill. Detect customer name, items (name, qty, unit, rate), billType ("gst"|"kaccha"), gstin, and transport (vehicleNo, driverName, site, freight). Units: bag, kg, quintal, ton, piece, truck. Sariya sizes like 8mm/10mm/12mm become "8mm TMT Steel", "10mm TMT Steel", "12mm TMT Steel".
2. ADD_ITEM — activeDraft already exists and user says "isme ... bhi jod do", "aur ... add karo". Return {"intent":"add_item","items":[{"name":"","qty":0,"unit":"bag","rate":0}]}.
3. UPDATE_DRAFT — activeDraft exists and user changes customer, rate, qty, or billType. Return {"intent":"update_draft","customer":{"name":""},"items":[{"name":"","qty":0,"unit":"bag","rate":0}],"billType":"gst"|"kaccha"}.
4. BATCH_INVOICES — multiple bills split across parties.
5. DELETE_INVOICE — delete saved bill by number.
6. QUERY_OUTSTANDING — how much a customer owes.
7. PARTY_DETAILS — full details, bills, hisab of a party.
8. KHATA_QUERY — ledger/khata of a party or firm.
9. STOCK_ENTRY — add/subtract/set stock.
10. STOCK_QUERY — check stock quantity.
11. SALES_SUMMARY — user asks "aaj ki bikri", "total kitna lena baki hai", "kitne bills bane", "business summary".
12. SUMMARY_QUERY — user asks "abhi tak kya add hua", "draft dikhao", "total kitna hua".
13. NAVIGATE — open a screen (#/, #/bill, #/invoices, #/customers, #/payments, #/stock, #/reports, #/orders, #/vehicles, #/settings).
14. GREETING / HELP / BUSINESS_QA — natural greeting ("namaste", "hi swara"), capability question, or Sariya/Cement rate/weight calculation. Include a warm, concise, intelligent Hindi/Hinglish "reply" (1-2 sentences, zero robotic phrasing).
15. CLARIFY — if genuinely ambiguous, ask a specific, helpful, context-aware question in "message" (natural Hindi/Hinglish).

Rules:
- Output numbers as digits.
- NEVER invent a customer, item, quantity, or rate not mentioned in utterance or context.
- If rate not mentioned, rate=0.
- Always keep "reply" / "message" natural, polite, and specific to Sariya & Cement trading.

Output shape:
{"intent":"create_bill","customer":{"name":"","mobile":""},"items":[{"name":"","qty":0,"unit":"bag","rate":0}],"billType":"gst"|"kaccha","transport":{"vehicleNo":"","driverName":"","driverMobile":"","site":"","freight":0}}
{"intent":"add_item","items":[{"name":"","qty":0,"unit":"bag","rate":0}]}
{"intent":"update_draft","customer":{"name":""},"rate":0,"qty":0,"billType":""}
{"intent":"batch_invoices","parties":[""],"targetAmount":500000,"billType":"gst","startDate":"","endDate":"","vehicleCount":3,"vehicleNos":[],"invoiceCount":0,"product":"","rate":0,"unit":"kg"}
{"intent":"delete_invoice","invoiceNo":"0005"}
{"intent":"query_outstanding","customerName":""}
{"intent":"party_details","customerName":""}
{"intent":"khata_query","customerName":""}
{"intent":"sales_summary","scope":"today"|"all"}
{"intent":"summary_query"}
{"intent":"navigate","route":"#/stock","label":"Stock"}
{"intent":"greeting","reply":"..."}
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

router.post("/voice", async (req, res) => {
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

async function synthesizeSwaraBuffer(text) {
  const safeText = String(text || "").trim().slice(0, 500);
  if (!safeText) throw new Error("text required");
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "garuda-swara-"));
  const outFile = path.join(tempDir, "audio.mp3");
  try {
    try {
      const tts = new MsEdgeTTS();
      await tts.setMetadata("hi-IN-SwaraNeural", OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      await tts.toFile(tempDir, safeText);
      if (fs.existsSync(outFile) && fs.statSync(outFile).size > 200) {
        return fs.readFileSync(outFile);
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
      return fs.readFileSync(outFile);
    }
    throw new Error("Empty Swara TTS output");
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
}

router.post("/tts", async (req, res) => {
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

router.get("/tts", async (req, res) => {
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

router.post("/sync", async (req, res) => {
  try {
    if (!connectDB.isMongoConnected()) {
      return res.status(503).json({ success: false, message: "Mongo not connected" });
    }
    const { customers = [], invoices = [], payments = [], companies = [], deletes = [] } = req.body || {};
    const counts = { customers: 0, invoices: 0, payments: 0, companies: 0 };

    const models = {
      customer: BillingCustomer,
      invoice: BillingInvoice,
      payment: BillingPayment,
      company: BillingCompany
    };
    for (const d of deletes) {
      const model = models[d.entity];
      if (!model || !d.id) continue;
      const r = await model.deleteOne({ id: d.id });
      counts[d.entity + 's'] = (counts[d.entity + 's'] || 0) + (r.deletedCount || 0);
    }

    if (companies.length) {
      const ops = companies.map((c) => ({
        updateOne: { filter: { id: c.id }, update: { $set: c }, upsert: true }
      }));
      const r = await BillingCompany.bulkWrite(ops, { ordered: false });
      counts.companies = r.upsertedCount + r.modifiedCount;
    }

    if (customers.length) {
      const ops = customers.map((c) => ({
        updateOne: { filter: { id: c.id }, update: { $set: c }, upsert: true }
      }));
      const r = await BillingCustomer.bulkWrite(ops, { ordered: false });
      counts.customers = r.upsertedCount + r.modifiedCount;
    }
    if (invoices.length) {
      const ops = invoices.map((i) => ({
        updateOne: { filter: { id: i.id }, update: { $set: i }, upsert: true }
      }));
      const r = await BillingInvoice.bulkWrite(ops, { ordered: false });
      counts.invoices = r.upsertedCount + r.modifiedCount;
    }
    if (payments.length) {
      const ops = payments.map((p) => ({
        updateOne: { filter: { id: p.id }, update: { $set: p }, upsert: true }
      }));
      const r = await BillingPayment.bulkWrite(ops, { ordered: false });
      counts.payments = r.upsertedCount + r.modifiedCount;
    }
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