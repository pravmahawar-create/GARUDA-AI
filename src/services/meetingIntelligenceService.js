"use strict";
/**
 * GARUDA Meeting Intelligence Service (GARUDA-ECI-003)
 * Consent-gated local audio -> configurable faster-whisper STT (tiny/small) ->
 * Hinglish-aware normalization -> decision/action/requirement extraction.
 * Never invents missing decisions or requirements.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const WHISPER_SCRIPT = path.resolve(__dirname, "..", "..", "scripts", "eci", "local_whisper_stt.py");

function assertConsent(consentGranted) {
  if (consentGranted !== true) {
    const err = new Error("Explicit user consent (consentGranted: true) is required before processing or storing meeting recordings.");
    err.code = "CONSENT_REQUIRED";
    err.status = 403;
    throw err;
  }
}

function splitClauses(rawText) {
  // Split on standard punctuation OR Hinglish/English discourse markers when Whisper omits punctuation
  const normalized = String(rawText || "")
    .replace(/\s+/g, " ")
    .replace(/\s+(?=(?:Action item|We approved|Humne|Client requirement|Client ko)\b)/gi, "\n")
    .trim();
  return normalized
    .split(/\r?\n|(?<=[.!?।])\s+/)
    .map((l) => l.trim())
    .filter(Boolean);
}

function processMeetingTranscript({ title, transcript, consentGranted = false, recordedBy = "operator", audioMeta = null } = {}) {
  assertConsent(consentGranted);
  const text = String(transcript || "").trim();
  if (!text) {
    const err = new Error("Transcript text is required.");
    err.code = "TRANSCRIPT_REQUIRED";
    err.status = 400;
    throw err;
  }

  const lines = splitClauses(text);
  const decisions = lines.filter((l) => /\b(decided|approved|agreed|confirmed|finalized|तय|मंज़ूर|फ़ैसला|फाइनल)\b/i.test(l));
  const actionItems = lines.filter((l) => /\b(todo|action|action item|will|must|need to|follow up|deliver|build|send|bhejna|bhejenge|karna|karega|karenge|भेजना|बनाना|करना|करेगा|करेंगे)\b/i.test(l));
  const clientRequirements = lines.filter((l) => /\b(client|requirement|scope|budget|deadline|feature|want|need|chahiye|website|app|bot|ग्राहक|चाहिए|बजट|ऐप|वेबसाइट)\b/i.test(l));

  const payload = {
    meetingId: "MTG-" + crypto.randomUUID().slice(0, 12),
    title: String(title || "Untitled Meeting"),
    recordedBy,
    consentGranted: true,
    audioMeta,
    transcript: text,
    decisions,
    actionItems,
    clientRequirements,
    lineCount: lines.length,
    processedAt: new Date().toISOString()
  };

  return {
    ...payload,
    knowledgeSha256: crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex")
  };
}

function transcribeLocalAudio(audioPath, { language = "auto", model = process.env.GARUDA_WHISPER_MODEL || "tiny", timeoutMs = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!audioPath || !fs.existsSync(audioPath)) {
      const err = new Error(`Audio file not found: ${audioPath}`);
      err.code = "AUDIO_NOT_FOUND";
      err.status = 404;
      return reject(err);
    }
    execFile("python", [WHISPER_SCRIPT, path.resolve(audioPath), language, String(model)], { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
      if (err) return reject(new Error(`Local Whisper STT failed: ${err.message} ${stderr || ""}`.trim()));
      try {
        const lines = String(stdout).trim().split(/\r?\n/);
        const parsed = JSON.parse(lines[lines.length - 1]);
        if (parsed.error) return reject(new Error(parsed.error));
        return resolve(parsed);
      } catch (e) {
        return reject(new Error(`Failed to parse Whisper output: ${e.message}`));
      }
    });
  });
}

async function transcribeAndProcessAudio({ audioPath, title, consentGranted = false, language = "auto", model = process.env.GARUDA_WHISPER_MODEL || "tiny", recordedBy = "operator" } = {}) {
  assertConsent(consentGranted);
  const stt = await transcribeLocalAudio(audioPath, { language, model });
  return processMeetingTranscript({
    title,
    transcript: stt.transcript,
    consentGranted: true,
    recordedBy,
    audioMeta: {
      engine: stt.engine,
      model: stt.model,
      detectedLanguage: stt.language,
      languageProbability: stt.languageProbability,
      durationSec: stt.durationSec,
      latencyMs: stt.latencyMs,
      peakRssMb: stt.peakRssMb,
      localProcessingOnly: true
    }
  });
}

module.exports = { processMeetingTranscript, transcribeLocalAudio, transcribeAndProcessAudio, splitClauses };
