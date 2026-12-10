/**
 * 🦅 KUBER-OUTREACH-SAFE-001 — Rule-Enforced Safe Outreach Engine
 * Default: dryRun=true. Zero emails sent without explicit "APPROVE <domain>",
 * verified_by="Praveen" on every claim, zero [VERIFY] tags, tone/unsubscribe/limit gates.
 */

const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const TRACKING_CSV_PATH = path.join(ROOT, 'data', 'kuber', 'outreach_tracking_sheet.csv');
const SUPPRESSION_PATH = path.join(ROOT, 'data', 'radar', 'suppression_list.json');
const UNSUBSCRIBE_LINE = 'agar interest nahi hai to bas bata dijiye, dobara nahi bhejunga.';

const FORBIDDEN_TONE_PATTERNS = [
  /aapki site kharab hai/i,
  /#1\b/i,
  /\bguaranteed\b/i,
  /\bbest\b/i,
  /\bAI OS\b/i,
  /\bGARUDA\b/i
];

function validateTone(subject, body) {
  const combined = `${subject || ''}\n${body || ''}`;
  for (const re of FORBIDDEN_TONE_PATTERNS) {
    if (re.test(combined)) {
      return { ok: false, reason: `FORBIDDEN_TONE_MATCH:${re.source}` };
    }
  }
  if (!combined.toLowerCase().includes('agar interest nahi hai to bas bata dijiye, dobara nahi bhejunga')) {
    return { ok: false, reason: 'MISSING_UNSUBSCRIBE_LINE' };
  }
  return { ok: true };
}

function validateEvidence(claims, body, subject) {
  const combined = `${subject || ''}\n${body || ''}`;
  if (/\[VERIFY\]/i.test(combined)) {
    return { ok: false, reason: 'UNVERIFIED_TAG_PRESENT_[VERIFY]' };
  }
  if (!Array.isArray(claims) || claims.length === 0) {
    return { ok: false, reason: 'MISSING_EVIDENCE_RECORDS' };
  }
  for (const c of claims) {
    if (!c.url || !c.observed || !c.observedAt) {
      return { ok: false, reason: 'INCOMPLETE_EVIDENCE_RECORD' };
    }
    if (c.verified_by !== 'Praveen') {
      return { ok: false, reason: `CLAIM_NOT_VERIFIED_BY_PRAVEEN:${c.url}` };
    }
  }
  return { ok: true };
}

function loadSuppression(suppressionPath = SUPPRESSION_PATH) {
  if (!fs.existsSync(suppressionPath)) {
    return { suppressedDomains: [], suppressedEmails: [] };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(suppressionPath, 'utf8'));
    if (Array.isArray(raw)) {
      return { suppressedDomains: raw, suppressedEmails: [] };
    }
    return {
      suppressedDomains: Array.isArray(raw.suppressedDomains) ? raw.suppressedDomains : [],
      suppressedEmails: Array.isArray(raw.suppressedEmails) ? raw.suppressedEmails : []
    };
  } catch (_) {
    return { suppressedDomains: [], suppressedEmails: [] };
  }
}

function handleReplySuppression({ domain, email, replyText, suppressionPath = SUPPRESSION_PATH }) {
  const txt = String(replyText || '').trim();
  const isOptOut = /\b(no|stop|unsubscribe|not interested|mat bhejo)\b/i.test(txt);
  if (!isOptOut) return { suppressed: false };

  const cur = loadSuppression(suppressionPath);
  const dSet = new Set(cur.suppressedDomains.map((d) => String(d).toLowerCase()));
  const eSet = new Set(cur.suppressedEmails.map((e) => String(e).toLowerCase()));
  if (domain) dSet.add(String(domain).toLowerCase());
  if (email) eSet.add(String(email).toLowerCase());

  const updated = {
    updatedAt: new Date().toISOString(),
    suppressedDomains: Array.from(dSet).sort(),
    suppressedEmails: Array.from(eSet).sort()
  };
  fs.mkdirSync(path.dirname(suppressionPath), { recursive: true });
  fs.writeFileSync(suppressionPath, JSON.stringify(updated, null, 2), 'utf8');
  return { suppressed: true, domain, email };
}

function readTrackingRows(trackingPath = TRACKING_CSV_PATH) {
  if (!fs.existsSync(trackingPath)) return [];
  const raw = fs.readFileSync(trackingPath, 'utf8').trim();
  if (!raw) return [];
  const lines = raw.split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',');
  return lines.slice(1).filter(Boolean).map((line) => {
    const cols = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQ = !inQ;
      else if (ch === ',' && !inQ) { cols.push(cur); cur = ''; }
      else cur += ch;
    }
    cols.push(cur);
    const obj = {};
    headers.forEach((h, idx) => { obj[h] = cols[idx] || ''; });
    return obj;
  });
}

function writeTrackingRows(rows, trackingPath = TRACKING_CSV_PATH) {
  const headers = ['domain', 'to_email', 'status', 'sent_at', 'replied_at', 'booked_call', 'subject', 'notes'];
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [headers.join(',')];
  for (const r of rows) {
    lines.push(headers.map((h) => esc(r[h])).join(','));
  }
  fs.mkdirSync(path.dirname(trackingPath), { recursive: true });
  fs.writeFileSync(trackingPath, `${lines.join('\n')}\n`, 'utf8');
}

function checkSendLimits({ domain, email, nowMs = Date.now(), trackingPath = TRACKING_CSV_PATH, suppressionPath = SUPPRESSION_PATH }) {
  const sup = loadSuppression(suppressionPath);
  const dLow = String(domain || '').toLowerCase();
  const eLow = String(email || '').toLowerCase();
  if (sup.suppressedDomains.includes(dLow) || sup.suppressedEmails.includes(eLow)) {
    return { allowed: false, reason: 'DOMAIN_OR_EMAIL_SUPPRESSED' };
  }

  const rows = readTrackingRows(trackingPath);
  const todayStr = new Date(nowMs).toISOString().slice(0, 10);
  const sentToday = rows.filter((r) => r.status === 'SENT' && String(r.sent_at || '').startsWith(todayStr));
  if (sentToday.length >= 5) {
    return { allowed: false, reason: 'DAILY_LIMIT_5_REACHED' };
  }

  const domainSent = rows.filter((r) => String(r.domain).toLowerCase() === dLow && (r.status === 'SENT' || r.status === 'FOLLOWUP_SENT'));
  if (domainSent.length >= 2) {
    return { allowed: false, reason: 'MAX_1_INITIAL_AND_1_FOLLOWUP_REACHED' };
  }
  if (domainSent.length === 1) {
    const first = domainSent[0];
    if (first.replied_at) {
      return { allowed: false, reason: 'FOLLOWUP_BLOCKED_ALREADY_REPLIED' };
    }
    const elapsedDays = (nowMs - Date.parse(first.sent_at || 0)) / (24 * 60 * 60 * 1000);
    if (!Number.isFinite(elapsedDays) || elapsedDays < 5) {
      return { allowed: false, reason: 'FOLLOWUP_TOO_EARLY_WAIT_5_DAYS' };
    }
  }
  return { allowed: true, isFollowUp: domainSent.length === 1 };
}

async function dispatchApprovedEmail({
  draft,
  approvedByCommand,
  dryRun = true,
  nowMs = Date.now(),
  trackingPath = TRACKING_CSV_PATH,
  suppressionPath = SUPPRESSION_PATH,
  mailer = null
}) {
  const expectedCmd = `APPROVE ${draft.domain}`;
  if (String(approvedByCommand || '').trim() !== expectedCmd) {
    return { sent: false, blocked: true, reason: `APPROVAL_REQUIRED_EXACT_${expectedCmd}` };
  }

  const evCheck = validateEvidence(draft.evidence, draft.body, draft.subject);
  if (!evCheck.ok) {
    return { sent: false, blocked: true, reason: evCheck.reason };
  }

  const toneCheck = validateTone(draft.subject, draft.body);
  if (!toneCheck.ok) {
    return { sent: false, blocked: true, reason: toneCheck.reason };
  }

  const limitCheck = checkSendLimits({
    domain: draft.domain,
    email: draft.to,
    nowMs,
    trackingPath,
    suppressionPath
  });
  if (!limitCheck.allowed) {
    return { sent: false, blocked: true, reason: limitCheck.reason };
  }

  if (dryRun) {
    return { sent: false, dryRun: true, blocked: false, reason: 'DRY_RUN_ONLY' };
  }

  if (!mailer) {
    throw new Error('MAILER_REQUIRED_FOR_LIVE_SEND');
  }
  const sendRes = await mailer({ to: draft.to, subject: draft.subject, text: draft.body });

  const rows = readTrackingRows(trackingPath);
  rows.push({
    domain: draft.domain,
    to_email: draft.to,
    status: limitCheck.isFollowUp ? 'FOLLOWUP_SENT' : 'SENT',
    sent_at: new Date(nowMs).toISOString(),
    replied_at: '',
    booked_call: 'NO',
    subject: draft.subject,
    notes: 'Approved by Praveen'
  });
  writeTrackingRows(rows, trackingPath);

  return { sent: true, dryRun: false, messageId: sendRes && sendRes.messageId };
}

module.exports = {
  UNSUBSCRIBE_LINE,
  validateTone,
  validateEvidence,
  loadSuppression,
  handleReplySuppression,
  readTrackingRows,
  writeTrackingRows,
  checkSendLimits,
  dispatchApprovedEmail
};
