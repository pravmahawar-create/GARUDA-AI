/**
 * 🦅 KUBER-PROSPECT-LIST-001 — Exclusion List Builder (REPORT-ONLY)
 * Scans data/leads/, data/radar/suppression_list.json, and all dispatch logs in data/
 * to build data/kuber/exclusion_list.json.
 */

const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const LEADS_DIR = path.join(ROOT, 'data', 'leads');
const SUPPRESSION_PATH = path.join(ROOT, 'data', 'radar', 'suppression_list.json');
const DATA_DIR = path.join(ROOT, 'data');
const OUT_PATH = path.join(ROOT, 'data', 'kuber', 'exclusion_list.json');

const FREE_EMAIL_PROVIDERS = new Set([
  'gmail.com', 'yahoo.com', 'yahoo.in', 'outlook.com', 'hotmail.com',
  'live.com', 'icloud.com', 'proton.me', 'protonmail.com', 'rediffmail.com',
  'aol.com', 'zoho.com', 'yandex.com', 'example.com'
]);

const IGNORE_SYSTEM_DOMAINS = new Set([
  'garudaos.in', 'www.garudaos.in', 'garuda-client-demos.vercel.app',
  'vercel.app', 'onrender.com', 'github.com', 'linkedin.com', 'reddit.com',
  'instagram.com', 'facebook.com', 'x.com', 'twitter.com', 'youtube.com',
  'youtu.be', 'wa.me', 'api.whatsapp.com', 't.me', 'google.com', 'schema.org',
  'w3.org', 'news.ycombinator.com'
]);

function normalizeDomain(raw) {
  if (!raw) return null;
  let s = String(raw).trim().toLowerCase();
  s = s.replace(/^https?:\/\//, '').split('/')[0].split('?')[0].split('#')[0].split(':')[0];
  s = s.replace(/^www\./, '');
  if (!s || !s.includes('.') || s.length < 4) return null;
  if (!/^[a-z0-9.-]+$/.test(s)) return null;
  if (IGNORE_SYSTEM_DOMAINS.has(s)) return null;
  return s;
}

function extractFromText(text, emailsSet, domainsSet) {
  const s = String(text || '');
  const emailMatches = s.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  for (const em of emailMatches) {
    const clean = em.toLowerCase();
    if (clean.endsWith('@garudaos.in') || clean === 'garudaos.ai@gmail.com') continue;
    emailsSet.add(clean);
    const dom = clean.split('@')[1];
    if (dom && !FREE_EMAIL_PROVIDERS.has(dom) && !IGNORE_SYSTEM_DOMAINS.has(dom)) {
      domainsSet.add(normalizeDomain(dom));
    }
  }

  const urlMatches = s.match(/https?:\/\/[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  for (const u of urlMatches) {
    const dom = normalizeDomain(u);
    if (dom) domainsSet.add(dom);
  }
}

function collectSourceFiles() {
  const files = [];
  if (fs.existsSync(LEADS_DIR)) {
    for (const entry of fs.readdirSync(LEADS_DIR, { withFileTypes: true })) {
      if (entry.isFile() && /\.(json|jsonl|csv|md|txt|html)$/i.test(entry.name)) {
        files.push(path.join(LEADS_DIR, entry.name));
      }
    }
  }
  if (fs.existsSync(SUPPRESSION_PATH)) {
    files.push(SUPPRESSION_PATH);
  }
  if (fs.existsSync(DATA_DIR)) {
    for (const entry of fs.readdirSync(DATA_DIR, { withFileTypes: true })) {
      if (entry.isFile() && /(dispatch|outreach|ledger|suppression)/i.test(entry.name)) {
        files.push(path.join(DATA_DIR, entry.name));
      }
    }
    const radarDir = path.join(DATA_DIR, 'radar');
    if (fs.existsSync(radarDir)) {
      for (const entry of fs.readdirSync(radarDir, { withFileTypes: true })) {
        if (entry.isFile() && /(dispatch|outreach|ledger|suppression)/i.test(entry.name)) {
          const p = path.join(radarDir, entry.name);
          if (!files.includes(p)) files.push(p);
        }
      }
    }
  }
  return files.sort();
}

function buildExclusionList({ sourceFiles = collectSourceFiles(), outPath = OUT_PATH } = {}) {
  const emailsSet = new Set();
  const domainsSet = new Set();
  const scanned = [];

  for (const f of sourceFiles) {
    if (!fs.existsSync(f)) continue;
    const content = fs.readFileSync(f, 'utf8');
    extractFromText(content, emailsSet, domainsSet);
    scanned.push(path.relative(ROOT, f).replace(/\\/g, '/'));
  }

  domainsSet.delete(null);
  const excludedEmails = Array.from(emailsSet).sort();
  const excludedDomains = Array.from(domainsSet).sort();

  const payload = {
    generatedAt: new Date().toISOString(),
    sourcesScannedCount: scanned.length,
    excludedEmailsCount: excludedEmails.length,
    excludedDomainsCount: excludedDomains.length,
    sourcesScanned: scanned,
    excludedEmails,
    excludedDomains
  };

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

if (require.main === module) {
  const res = buildExclusionList();
  console.log(JSON.stringify({
    outPath: path.relative(ROOT, OUT_PATH).replace(/\\/g, '/'),
    sourcesScannedCount: res.sourcesScannedCount,
    excludedEmailsCount: res.excludedEmailsCount,
    excludedDomainsCount: res.excludedDomainsCount,
    sampleExcludedDomains: res.excludedDomains.slice(0, 15),
    sampleExcludedEmails: res.excludedEmails.slice(0, 10)
  }, null, 2));
}

module.exports = { normalizeDomain, extractFromText, collectSourceFiles, buildExclusionList };
