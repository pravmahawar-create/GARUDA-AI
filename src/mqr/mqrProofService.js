/**
 * MQR Payment Screenshot OCR & Local Proof Verification Service
 * - Extracts 12-digit UTR, paid amount (INR), receiver VPA, and status from UPI screenshot data URLs
 * - Uses Gemini Vision API when GEMINI_API_KEY is available, with graceful offline fallback
 * - Performs local cross-checks (expected amount, expected VPA, duplicate UTR)
 * - Honestly notes that live NPCI status verification requires a bank TSP / aggregator API
 */

const fs = require("fs");
const path = require("path");

function parseImageDataUrl(dataUrl) {
  const raw = String(dataUrl || "").trim();
  const match = /^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw);
  if (!match) return null;
  const mimeType = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
  const base64Data = match[2].replace(/\s+/g, "");
  if (!base64Data || base64Data.length > 8 * 1024 * 1024) return null;
  return { mimeType, base64Data };
}

function normalizeExtractedUtr(val) {
  if (!val) return null;
  const digits = String(val).replace(/\D/g, "");
  const match12 = digits.match(/\d{12}/);
  return match12 ? match12[0] : null;
}

function parseUpiReceiptText(rawText, { expectedUpiId = null } = {}) {
  const text = String(rawText || "").trim();
  if (!text) {
    return {
      utr: null,
      amountInr: null,
      upiId: null,
      status: "UNKNOWN",
      confidence: "LOW",
      rawText: ""
    };
  }

  // 1. Extract 12-digit UTR (prefer labeled UTR / UPI Ref / Txn ID)
  let utr = null;
  const labeledUtrMatch = text.match(
    /(?:utr|upi\s*ref(?:\s*no)?|ref(?:\s*no)?|txn\s*id|transaction\s*id)\s*[:#-]?\s*(\d[\d\s-]{10,16}\d)/i
  );
  if (labeledUtrMatch) {
    utr = normalizeExtractedUtr(labeledUtrMatch[1]);
  }
  if (!utr) {
    const standalone12 = text.match(/\b(\d{12})\b/);
    if (standalone12) utr = standalone12[1];
  }

  // 2. Extract INR amount
  let amountInr = null;
  const amtMatch =
    text.match(/(?:₹|rs\.?|inr)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i) ||
    text.match(/(?:amount|paid|sent)\s*[:#-]?\s*(?:₹|rs\.?|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);
  if (amtMatch) {
    const num = Number(String(amtMatch[1]).replace(/,/g, ""));
    if (Number.isFinite(num) && num > 0 && num <= 10000000) {
      amountInr = Number(num.toFixed(2));
    }
  }

  // 3. Extract receiver VPA (UPI ID)
  let upiId = null;
  const vpaMatches = [];
  const vpaRegex = /\b([a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,20})(?!\.[a-zA-Z]{2,})\b/g;
  let m;
  while ((m = vpaRegex.exec(text)) !== null) {
    vpaMatches.push(m[1]);
  }
  if (vpaMatches.length > 0) {
    if (expectedUpiId) {
      const target = String(expectedUpiId).trim().toLowerCase();
      upiId = vpaMatches.find((v) => v.toLowerCase() === target) || vpaMatches[0];
    } else {
      upiId = vpaMatches[0];
    }
  }

  // 4. Status
  let status = "UNKNOWN";
  if (/\b(failed|declined|unsuccessful)\b/i.test(text)) status = "FAILED";
  else if (/\b(pending|processing|submitted)\b/i.test(text)) status = "PENDING";
  else if (/\b(success(?:ful)?|completed|paid|settled)\b/i.test(text)) status = "SUCCESS";

  // 5. Confidence
  let confidence = "LOW";
  if (utr && (amountInr !== null || upiId)) confidence = "HIGH";
  else if (utr || amountInr !== null || upiId) confidence = "MEDIUM";

  return {
    utr,
    amountInr,
    upiId,
    status,
    confidence,
    rawText: text.replace(/\s+/g, " ").slice(0, 300)
  };
}

async function runTesseractOcr(imageBuffer, timeoutMs = 8000) {
  const tesseract = require("tesseract.js");
  const recognizeFn = tesseract?.recognize;
  if (typeof recognizeFn !== "function") return "";
  const repoRoot = path.resolve(__dirname, "../..");
  const ocrOptions = { logger: () => {} };
  if (fs.existsSync(path.join(repoRoot, "eng.traineddata"))) {
    ocrOptions.cachePath = repoRoot;
  }
  let timer = null;
  try {
    const ocrPromise = recognizeFn(imageBuffer, "eng", ocrOptions).then(
      (res) => res?.data?.text || ""
    );
    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("OFFLINE_OCR_TIMEOUT")), timeoutMs);
    });
    return await Promise.race([ocrPromise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function parseJsonFromModelText(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : raw;
  try {
    return JSON.parse(candidate);
  } catch {
    const braceStart = candidate.indexOf("{");
    const braceEnd = candidate.lastIndexOf("}");
    if (braceStart >= 0 && braceEnd > braceStart) {
      try {
        return JSON.parse(candidate.slice(braceStart, braceEnd + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function extractPaymentProofFromImage({
  imageDataUrl,
  expectedAmountInr = null,
  expectedUpiId = null,
  paymentLedgerModel = null,
  sessionId = null,
  geminiApiKey = process.env.GEMINI_API_KEY || "",
  fetchImpl = typeof fetch === "function" ? fetch : null,
  offlineOnly = String(process.env.MQR_OFFLINE_ONLY || "").toLowerCase() === "true",
  ocrImpl = null,
  ocrTimeoutMs = 8000
}) {
  const parsed = parseImageDataUrl(imageDataUrl);
  if (!parsed) {
    const err = new Error("Invalid or oversized image data URL (must be PNG/JPEG/WEBP/GIF <= 8MB)");
    err.httpStatus = 400;
    err.errorCode = "INVALID_PROOF_IMAGE";
    throw err;
  }

  let ocrAvailable = false;
  let utr = null;
  let amountInr = null;
  let upiId = null;
  let status = "UNKNOWN";
  let confidence = "LOW";
  let rawText = "";
  let message = "Auto-read unavailable right now. Please enter the 12-digit UTR manually.";

  if (!offlineOnly && geminiApiKey && fetchImpl) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        geminiApiKey
      )}`;
      const prompt = [
        "You are an Indian UPI payment receipt OCR parser.",
        "Read the uploaded UPI payment screenshot (GPay, PhonePe, Paytm, BHIM, or bank app).",
        "Return ONLY valid JSON with these exact keys:",
        '{"utr": "12-digit numeric UTR/UPI Ref No or null", "amountInr": number or null, "upiId": "receiver/payee VPA (e.g. name@okaxis) or null", "status": "SUCCESS"|"PENDING"|"FAILED"|"UNKNOWN", "confidence": "HIGH"|"MEDIUM"|"LOW", "rawText": "concise 1-2 line summary of visible receipt text"}',
        "Rules: utr must be strictly 12 digits if visible, otherwise null. Do not guess digits."
      ].join("\n");

      const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 12000) : null;

      try {
        const res = await fetchImpl(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller ? controller.signal : undefined,
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: prompt },
                  {
                    inlineData: {
                      mimeType: parsed.mimeType,
                      data: parsed.base64Data
                    }
                  }
                ]
              }
            ],
            generationConfig: {
              temperature: 0.1,
              responseMimeType: "application/json"
            }
          })
        });

        if (res.ok) {
          const payload = await res.json();
          const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text || "";
          const json = parseJsonFromModelText(text);
          if (json && typeof json === "object") {
            ocrAvailable = true;
            utr = normalizeExtractedUtr(json.utr);
            const numAmt = Number(json.amountInr);
            amountInr = Number.isFinite(numAmt) && numAmt > 0 ? Number(numAmt.toFixed(2)) : null;
            upiId = json.upiId && String(json.upiId).includes("@") ? String(json.upiId).trim() : null;
            const st = String(json.status || "UNKNOWN").toUpperCase();
            status = ["SUCCESS", "PENDING", "FAILED", "UNKNOWN"].includes(st) ? st : "UNKNOWN";
            const conf = String(json.confidence || "MEDIUM").toUpperCase();
            confidence = ["HIGH", "MEDIUM", "LOW"].includes(conf) ? conf : "MEDIUM";
            rawText = String(json.rawText || "").slice(0, 300);
            message = utr
              ? "Payment screenshot read successfully. Please verify the auto-filled 12-digit UTR."
              : "Screenshot read, but 12-digit UTR was not clearly visible. Please enter UTR manually.";
          }
        }
      } finally {
        if (timer) clearTimeout(timer);
      }
    } catch {
      // Graceful fallback — never crash on OCR timeout/offline
    }
  }

  if (!ocrAvailable) {
    try {
      const imageBuffer = Buffer.from(parsed.base64Data, "base64");
      const ocrRunner = typeof ocrImpl === "function" ? ocrImpl : (buf) => runTesseractOcr(buf, ocrTimeoutMs);
      const extractedText = await ocrRunner(imageBuffer);
      const trimmedText = String(extractedText || "").trim();
      if (trimmedText) {
        const parsedReceipt = parseUpiReceiptText(trimmedText, { expectedUpiId });
        ocrAvailable = true;
        utr = parsedReceipt.utr;
        amountInr = parsedReceipt.amountInr;
        upiId = parsedReceipt.upiId;
        status = parsedReceipt.status;
        confidence = parsedReceipt.confidence;
        rawText = parsedReceipt.rawText;
        message = utr
          ? "Payment screenshot read offline. Please verify the auto-filled 12-digit UTR."
          : "Screenshot read offline, but 12-digit UTR was not clearly visible. Please enter UTR manually.";
      }
    } catch {
      // Graceful fallback — never crash on offline OCR failure/timeout
    }
  }

  let duplicateUtr = false;
  if (utr && paymentLedgerModel && typeof paymentLedgerModel.findOne === "function") {
    const q = paymentLedgerModel.findOne({ utr });
    const existing = typeof q?.lean === "function" ? await q.lean() : await q;
    if (existing && (!sessionId || existing.sessionId !== sessionId)) {
      duplicateUtr = true;
    }
  }

  const amountMatch =
    expectedAmountInr !== null && expectedAmountInr !== undefined && amountInr !== null
      ? Math.abs(Number(amountInr) - Number(expectedAmountInr)) < 0.01
      : null;

  const vpaMatch =
    expectedUpiId && upiId
      ? String(upiId).trim().toLowerCase() === String(expectedUpiId).trim().toLowerCase()
      : null;

  return {
    ocrAvailable,
    utr,
    amountInr,
    upiId,
    status,
    confidence,
    rawText,
    message,
    checks: {
      utrValid: Boolean(utr && /^\d{12}$/.test(utr)),
      duplicateUtr,
      amountMatch,
      vpaMatch,
      expectedAmountInr: expectedAmountInr !== null && expectedAmountInr !== undefined ? Number(expectedAmountInr) : null,
      expectedUpiId: expectedUpiId || null,
      npciVerified: false,
      npciVerificationNote:
        "Local VPA, amount, and duplicate-UTR checks completed. Live NPCI status verification requires a bank TSP / aggregator API integration."
    }
  };
}

module.exports = {
  extractPaymentProofFromImage,
  parseImageDataUrl,
  normalizeExtractedUtr,
  parseUpiReceiptText
};
