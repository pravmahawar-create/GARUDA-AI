/**
 * 🦅 KUBER-PROSPECT-LIST-001 — Public Homepage Checker & CSV Exporter (REPORT-ONLY)
 * - Reads data/kuber/candidate_domains.txt & data/kuber/exclusion_list.json
 * - Skips any domain in exclusion_list.json
 * - Fetches ONLY the public homepage (no subpage crawling, no email guessing/scraping)
 * - Writes data/kuber/prospects_checked.csv with manual_review_needed=YES
 */

const fs = require('fs');
const path = require('path');
const { normalizeDomain } = require('./build-exclusion-list');

const ROOT = process.cwd();
const CANDIDATES_PATH = path.join(ROOT, 'data', 'kuber', 'candidate_domains.txt');
const EXCLUSION_PATH = path.join(ROOT, 'data', 'kuber', 'exclusion_list.json');
const CSV_OUT_PATH = path.join(ROOT, 'data', 'kuber', 'prospects_checked.csv');

function decodeEntities(str) {
  return String(str || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decodeEntities(String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '));
}

function analyzeHomepageHtml(html, { domain, usedHttps, httpStatus }) {
  const raw = String(html || '');
  const pageSizeBytes = Buffer.byteLength(raw, 'utf8');

  const viewportMatch = raw.match(/<meta[^>]*name=["']viewport["'][^>]*>/i);
  const mobileViewport = Boolean(viewportMatch);

  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const titleText = titleMatch ? decodeEntities(titleMatch[1]).slice(0, 160) : '';
  const hasTitle = titleText.length > 0;

  const descMatch =
    raw.match(/<meta[^>]*name=["']description["'][^>]*content=["']([^"']*)["'][^>]*>/i) ||
    raw.match(/<meta[^>]*content=["']([^"']*)["'][^>]*name=["']description["'][^>]*>/i);
  const descText = descMatch ? decodeEntities(descMatch[1]).slice(0, 200) : '';
  const hasDescription = descText.length > 0;

  // First-screen / above-the-fold CTA buttons & links (top ~35% of body or first 15KB)
  const bodyMatch = raw.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const bodyHtml = bodyMatch ? bodyMatch[1] : raw;
  const firstScreenChunk = bodyHtml.slice(0, Math.min(18000, Math.max(6000, Math.floor(bodyHtml.length * 0.35))));
  const ctaMatches = firstScreenChunk.match(/<(?:button|a)\b[^>]*>([\s\S]*?)<\/(?:button|a)>/gi) || [];
  const ctas = [];
  for (const tag of ctaMatches) {
    const txt = stripTags(tag);
    if (txt && txt.length >= 2 && txt.length <= 45 && !ctas.includes(txt)) {
      ctas.push(txt);
      if (ctas.length >= 6) break;
    }
  }

  // Strictly public emails/phones explicitly written on the homepage (no guessing)
  const mailtoMatches = Array.from(raw.matchAll(/mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi)).map((m) => m[1].toLowerCase());
  const visibleText = stripTags(raw);
  const textEmailMatches = (visibleText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).map((e) => e.toLowerCase());
  const publicEmails = Array.from(new Set([...mailtoMatches, ...textEmailMatches])).slice(0, 5);

  const telMatches = Array.from(raw.matchAll(/tel:([+\d()\s-]{7,20})/gi)).map((m) => m[1].trim());
  const textPhoneMatches = (visibleText.match(/(?:\+91[\s-]?)?[6-9]\d{9}\b|\+\d{1,3}[\s-]?\(?\d{2,4}\)?[\s-]?\d{3,4}[\s-]?\d{3,4}/g) || []).map((p) => p.trim());
  const publicPhones = Array.from(new Set([...telMatches, ...textPhoneMatches])).slice(0, 5);

  return {
    domain,
    status: 'CHECKED',
    https: usedHttps,
    http_status: httpStatus,
    mobile_viewport: mobileViewport,
    has_title: hasTitle,
    title: titleText,
    has_description: hasDescription,
    page_size_bytes: pageSizeBytes,
    above_fold_ctas: ctas.join(' | '),
    public_email_present: publicEmails.length > 0,
    public_emails: publicEmails.join(' | '),
    public_phone_present: publicPhones.length > 0,
    public_phones: publicPhones.join(' | '),
    manual_review_needed: 'YES'
  };
}

async function defaultFetchHomepage(domain) {
  const tryFetch = async (url) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(url, {
        redirect: 'follow',
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GARUDA-Kuber-Audit/1.0)' },
        signal: controller.signal
      });
      const html = await res.text();
      return { ok: true, usedHttps: res.url.startsWith('https://'), httpStatus: res.status, html };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await tryFetch(`https://${domain}/`);
  } catch (httpsErr) {
    try {
      return await tryFetch(`http://${domain}/`);
    } catch (httpErr) {
      return { ok: false, usedHttps: false, httpStatus: `ERR:${httpErr.message}`, html: '' };
    }
  }
}

function csvCell(val) {
  const s = String(val === undefined || val === null ? '' : val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

const CSV_HEADERS = [
  'domain',
  'status',
  'https',
  'http_status',
  'mobile_viewport',
  'has_title',
  'title',
  'has_description',
  'page_size_bytes',
  'above_fold_ctas',
  'public_email_present',
  'public_emails',
  'public_phone_present',
  'public_phones',
  'manual_review_needed'
];

function rowsToCsv(rows) {
  const lines = [CSV_HEADERS.join(',')];
  for (const r of rows) {
    lines.push(CSV_HEADERS.map((h) => csvCell(r[h])).join(','));
  }
  return `${lines.join('\n')}\n`;
}

async function checkProspectDomains({
  candidatesPath = CANDIDATES_PATH,
  exclusionPath = EXCLUSION_PATH,
  csvOutPath = CSV_OUT_PATH,
  fetcher = defaultFetchHomepage
} = {}) {
  const excludedDomains = new Set();
  if (fs.existsSync(exclusionPath)) {
    const ex = JSON.parse(fs.readFileSync(exclusionPath, 'utf8'));
    for (const d of (ex.excludedDomains || [])) excludedDomains.add(String(d).toLowerCase());
  }

  const rawList = fs.existsSync(candidatesPath) ? fs.readFileSync(candidatesPath, 'utf8') : '';
  const candidates = rawList
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map(normalizeDomain)
    .filter(Boolean);

  const uniqueCandidates = Array.from(new Set(candidates));
  const rows = [];

  for (const domain of uniqueCandidates) {
    if (excludedDomains.has(domain)) {
      rows.push({
        domain,
        status: 'SKIPPED_EXCLUDED',
        https: '',
        http_status: '',
        mobile_viewport: '',
        has_title: '',
        title: '',
        has_description: '',
        page_size_bytes: '',
        above_fold_ctas: '',
        public_email_present: '',
        public_emails: '',
        public_phone_present: '',
        public_phones: '',
        manual_review_needed: 'NO_EXCLUDED'
      });
      continue;
    }

    const res = await fetcher(domain);
    if (!res.ok) {
      rows.push({
        domain,
        status: 'FETCH_FAILED',
        https: res.usedHttps,
        http_status: res.httpStatus,
        mobile_viewport: false,
        has_title: false,
        title: '',
        has_description: false,
        page_size_bytes: 0,
        above_fold_ctas: '',
        public_email_present: false,
        public_emails: '',
        public_phone_present: false,
        public_phones: '',
        manual_review_needed: 'YES'
      });
      continue;
    }

    rows.push(analyzeHomepageHtml(res.html, { domain, usedHttps: res.usedHttps, httpStatus: res.httpStatus }));
  }

  fs.mkdirSync(path.dirname(csvOutPath), { recursive: true });
  fs.writeFileSync(csvOutPath, rowsToCsv(rows), 'utf8');

  return {
    candidatesTotal: uniqueCandidates.length,
    skippedExcluded: rows.filter((r) => r.status === 'SKIPPED_EXCLUDED').length,
    checkedCount: rows.filter((r) => r.status === 'CHECKED').length,
    failedCount: rows.filter((r) => r.status === 'FETCH_FAILED').length,
    csvOutPath,
    rows
  };
}

if (require.main === module) {
  checkProspectDomains().then((res) => {
    console.log(JSON.stringify({
      candidatesTotal: res.candidatesTotal,
      skippedExcluded: res.skippedExcluded,
      checkedCount: res.checkedCount,
      failedCount: res.failedCount,
      csvOutPath: path.relative(ROOT, res.csvOutPath).replace(/\\/g, '/')
    }, null, 2));
  }).catch((err) => {
    console.error('CHECK_ERR:', err);
    process.exit(1);
  });
}

module.exports = { analyzeHomepageHtml, rowsToCsv, checkProspectDomains, CSV_HEADERS };
