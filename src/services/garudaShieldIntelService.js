"use strict";
/**
 * GARUDA SHIELD — Live IOC Recon, AI Cyber Analyst & Takedown Dossier Service
 * 100% Defensive-Only, Deterministic Signal-Cited Scoring, Air-Gap Safe Fallback.
 */
const dns = require("dns").promises;
const { URL } = require("url");
const { DefenseError, requireRole, sha256 } = require("./gciDefenseCommon");

const SUSPICIOUS_TLDS = new Set([".tk", ".ml", ".ga", ".cf", ".gq", ".top", ".xyz", ".click", ".zip", ".rest", ".work"]);
const LURE_KEYWORDS = ["kyc", "verify", "urgent", "blocked", "suspend", "sbi", "hdfc", "icici", "upi", "aadhaar", "pan-update", "wallet", "login", "refund"];
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

function parseTarget(raw) {
  const input = String(raw || "").trim();
  if (!input) throw new DefenseError(400, "IOC_REQUIRED", "target URL, domain, or IP is required.");
  if (IPV4_RE.test(input)) return { kind: "IP", host: input, full: input };
  const withProto = /^https?:\/\//i.test(input) ? input : `https://${input}`;
  try {
    const u = new URL(withProto);
    return { kind: input.includes("://") || input.includes("/") ? "URL" : "DOMAIN", host: u.hostname.toLowerCase(), full: u.href, protocol: u.protocol, path: u.pathname + u.search };
  } catch (_) {
    const m = withProto.match(/^(https?:)\/\/([^\/\s?#]+)(.*)$/i);
    if (m && m[2] && m[2].includes(".")) {
      return { kind: input.includes("://") || input.includes("/") ? "URL" : "DOMAIN", host: m[2].toLowerCase(), full: withProto, protocol: m[1].toLowerCase(), path: m[3] || "/" };
    }
    throw new DefenseError(400, "BAD_IOC", "Invalid URL, domain, or IP format.");
  }
}

async function resolveDnsSafe(host) {
  if (IPV4_RE.test(host)) return { skipped: true, reason: "RAW_IP" };
  const wrap = async (p) => { try { return await p; } catch (e) { return { error: e.code || e.message }; } };
  const [a, mx, txt] = await Promise.all([
    wrap(dns.resolve4(host)),
    wrap(dns.resolveMx(host)),
    wrap(dns.resolveTxt(host))
  ]);
  return { skipped: false, a, mx, txt };
}

async function inspectIoc(actor, { target, skipNetwork = false } = {}) {
  requireRole(actor, "OPERATOR");
  const parsed = parseTarget(target);
  const signals = [];

  if (parsed.host.includes("xn--")) {
    signals.push({ signal: "PUNYCODE_HOMOGLYPH_RISK", weight: 30, detail: parsed.host });
  }
  if (IPV4_RE.test(parsed.host) && parsed.kind !== "IP") {
    signals.push({ signal: "RAW_IP_IN_URL", weight: 25, detail: parsed.host });
  }
  const tld = "." + (parsed.host.split(".").pop() || "");
  if (SUSPICIOUS_TLDS.has(tld)) {
    signals.push({ signal: "HIGH_ABUSE_TLD", weight: 20, detail: tld });
  }
  const labels = parsed.host.split(".");
  if (labels.length >= 4) {
    signals.push({ signal: "DEEP_SUBDOMAIN_MASKING", weight: 15, detail: `${labels.length} labels` });
  }
  const lowerFull = parsed.full.toLowerCase();
  const matchedKeywords = LURE_KEYWORDS.filter((k) => lowerFull.includes(k));
  if (matchedKeywords.length > 0) {
    signals.push({ signal: "CREDENTIAL_LURE_KEYWORDS", weight: Math.min(30, matchedKeywords.length * 15), detail: matchedKeywords });
  }
  if (parsed.protocol === "http:") {
    signals.push({ signal: "UNENCRYPTED_HTTP", weight: 10, detail: "http://" });
  }

  let dnsRecords = { skipped: true, reason: "SKIP_NETWORK" };
  if (!skipNetwork && !IPV4_RE.test(parsed.host)) {
    dnsRecords = await resolveDnsSafe(parsed.host);
    if (dnsRecords.a && dnsRecords.a.error) {
      signals.push({ signal: "NXDOMAIN_OR_UNRESOLVED", weight: 10, detail: dnsRecords.a.error });
    }
  }

  const riskScore = Math.min(100, signals.reduce((s, x) => s + x.weight, 0));
  const riskBand = riskScore >= 70 ? "CRITICAL" : riskScore >= 40 ? "HIGH" : riskScore >= 15 ? "MEDIUM" : "LOW";
  const citedSignals = signals.map((s) => ({ ...s, evidenceSha256: sha256(s) }));

  return {
    target: parsed.full,
    host: parsed.host,
    kind: parsed.kind,
    riskScore,
    riskBand,
    citedSignals,
    dnsRecords,
    inspectedAt: new Date().toISOString()
  };
}

function buildDeterministicBrief({ subjectType, payload, lang = "hinglish" }) {
  const isHi = String(lang).toLowerCase() !== "en";
  const score = payload && payload.confidence ? payload.confidence.score : (payload && payload.riskScore) || 0;
  const band = payload && payload.confidence ? payload.confidence.band : (payload && payload.riskBand) || "UNKNOWN";
  const signals = (payload && payload.confidence && payload.confidence.citedSignals) || (payload && payload.citedSignals) || [];
  const signalList = signals.map((s) => s.signal).join(", ") || "NONE";

  if (isHi) {
    return [
      `GARUDA CYBER ANALYST BRIEF (${subjectType || "THREAT"})`,
      `Risk Level: ${band} (${score}/100)`,
      `Verified Signals: ${signalList}`,
      `Kya Karna Hai (Defensive Next Steps):`,
      `1. Sirf enrolled/consented assets par threat-feed blocklist push karein.`,
      `2. Agar score >= 70 hai, toh TakedownCase draft karke Commander se approval lein aur CERT-In / Registrar ko bhejein.`,
      `3. Kisi bhi unverified link ya APK ko sandbox ke bahar open na karein.`
    ].join("\n");
  }
  return [
    `GARUDA CYBER ANALYST BRIEF (${subjectType || "THREAT"})`,
    `Risk Level: ${band} (${score}/100)`,
    `Verified Signals: ${signalList}`,
    `Recommended Defensive Actions:`,
    `1. Push IOC blocklist strictly to enrolled/consented assets.`,
    `2. If score >= 70, create a TakedownCase for Commander approval and CERT-In/Registrar dispatch.`,
    `3. Isolate affected endpoints via Defense Mode if active lateral indicators are observed.`
  ].join("\n");
}

async function generateAnalystBrief(actor, { subjectType = "THREAT", payload = {}, lang = "hinglish", useLiveLlm = false } = {}) {
  requireRole(actor, "OPERATOR");
  const fallback = buildDeterministicBrief({ subjectType, payload, lang });
  if (!useLiveLlm) {
    return { mode: "DETERMINISTIC_AIRGAP_SAFE", brief: fallback, generatedAt: new Date().toISOString() };
  }
  try {
    const ModelRouter = require("../../core/intelligence/ModelRouter");
    if (ModelRouter && typeof ModelRouter.route === "function") {
      const prompt = `You are GARUDA AI Cyber Analyst (defensive-only). Summarize this verified threat in concise ${lang === "en" ? "English" : "Roman Hindi (Hinglish)"} with 3 defensive steps. Never invent signals.\nData: ${JSON.stringify(payload).slice(0, 1500)}`;
      const res = await ModelRouter.route({ prompt, taskType: "analysis", maxTokens: 300 });
      if (res && res.text) {
        return { mode: "LIVE_MODEL_ROUTER", provider: res.provider || "router", brief: res.text, generatedAt: new Date().toISOString() };
      }
    }
  } catch (_) { /* fall back cleanly to deterministic brief */ }
  return { mode: "DETERMINISTIC_FALLBACK", brief: fallback, generatedAt: new Date().toISOString() };
}

function formatTakedownDossier(takedownCase) {
  if (!takedownCase) throw new DefenseError(404, "CASE_NOT_FOUND", "Case not found.");
  const lines = [
    `# GARUDA SHIELD — EVIDENCE & TAKEDOWN DOSSIER`,
    `- **Case ID:** ${takedownCase.caseId}`,
    `- **Status:** ${takedownCase.status}`,
    `- **Target:** ${takedownCase.target.targetType} -> \`${takedownCase.target.value}\``,
    `- **Evidence Pack SHA-256:** \`${takedownCase.evidencePack.packSha256}\``,
    `- **Generated At:** ${takedownCase.evidencePack.generatedAt}`
  ];
  if (takedownCase.certInDraft) {
    lines.push(
      ``,
      `## CERT-In 6-Hour SLA Draft`,
      `- **Incident ID:** ${takedownCase.certInDraft.incidentId}`,
      `- **Detected (IST):** ${takedownCase.certInDraft.detectedAtIST}`,
      `- **6-Hour Reporting Deadline (UTC):** ${takedownCase.certInDraft.reportDeadlineUtc}`
    );
  }
  lines.push(``, `## Verified Artifacts (${takedownCase.evidencePack.artifacts.length})`);
  for (const a of takedownCase.evidencePack.artifacts) {
    lines.push(`- \`${a.name}\` — SHA-256: \`${a.sha256}\``);
  }
  lines.push(``, `## Authorized Recipients`);
  for (const r of takedownCase.recipients) {
    lines.push(`- **${r.channel}** (${r.contact}) — Payload Hash: \`${r.payloadHash}\``);
  }
  return {
    caseId: takedownCase.caseId,
    packSha256: takedownCase.evidencePack.packSha256,
    markdown: lines.join("\n")
  };
}

module.exports = { inspectIoc, generateAnalystBrief, formatTakedownDossier, buildDeterministicBrief };
