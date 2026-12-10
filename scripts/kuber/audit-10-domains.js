/**
 * 🦅 KUBER-PROSPECT-AUDIT-002 — Public Homepage + 1 Product Page Inspector (REPORT-ONLY)
 * Reads strictly what is present in public HTML/text. Marks missing/unclear items as "manual check needed".
 */

const fs = require('fs');
const path = require('path');

const DOMAINS = [
  'clumsybumsy.com',
  'mija.co',
  'theponyandpeony.com',
  'fraisfarms.com',
  'sexsea.in',
  'nariyal.co.in',
  'promunch.in',
  'eatnack.com',
  'pexpo.in',
  'godhulionlinestore.com'
];

function decode(s) {
  return String(s || '')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#8377;|&\#x20B9;/gi, '₹')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html) {
  return decode(
    String(html || '')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  );
}

async function fetchUrl(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; GARUDA-Kuber-Audit/1.0)' },
      signal: controller.signal
    });
    const html = await res.text();
    return { ok: res.ok, status: res.status, finalUrl: res.url, html };
  } catch (err) {
    return { ok: false, status: `ERR:${err.message}`, finalUrl: url, html: '' };
  } finally {
    clearTimeout(timer);
  }
}

function findProductUrl(html, baseUrl) {
  const origin = new URL(baseUrl).origin;
  const hrefs = Array.from(String(html || '').matchAll(/href=["']([^"'#]+)["']/gi)).map((m) => m[1]);
  const patterns = [/\/products\/[^/?#]+/i, /\/product\/[^/?#]+/i, /\/shop\/[^/?#]+/i];
  for (const re of patterns) {
    for (const h of hrefs) {
      if (re.test(h)) {
        try {
          const u = new URL(h, origin);
          if (u.hostname.replace(/^www\./, '') === new URL(origin).hostname.replace(/^www\./, '')) {
            return u.toString();
          }
        } catch (_) {}
      }
    }
  }
  return null;
}

async function inspectDomain(domain) {
  const home = await fetchUrl(`https://${domain}/`);
  const homeRaw = home.html || '';
  const homeText = stripTags(homeRaw);
  const homeBytes = Buffer.byteLength(homeRaw, 'utf8');
  const viewport = /<meta[^>]*name=["']viewport["'][^>]*>/i.test(homeRaw);
  const titleM = homeRaw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleM ? decode(titleM[1]).slice(0, 120) : 'manual check needed';
  const h1M = homeRaw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const h1 = h1M ? stripTags(h1M[1]).slice(0, 120) : 'manual check needed';

  // Hero / primary CTA (exclude "Skip to content")
  const ctaMatches = Array.from(homeRaw.matchAll(/<(?:a|button)\b[^>]*>([\s\S]*?)<\/(?:a|button)>/gi))
    .map((m) => stripTags(m[1]))
    .filter((t) => t && t.length >= 3 && t.length <= 36 && !/skip to content|close|previous|next/i.test(t));
  const primaryCta = ctaMatches.find((t) => /shop|buy|order|explore|view|get|add/i.test(t)) || ctaMatches[0] || 'manual check needed';

  // Trust indicators
  const hasReviews = /review|rating|★|judge\.me|loox|yotpo|verified buyer/i.test(homeRaw);
  const hasReturnPolicy = /return policy|refund policy|returns?\s*&\s*refund/i.test(homeRaw);
  const hasShippingPolicy = /shipping policy|free shipping|delivery/i.test(homeRaw);

  const mailto = Array.from(homeRaw.matchAll(/mailto:([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi)).map((m) => m[1].toLowerCase());
  const textEmails = (homeText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).map((e) => e.toLowerCase());
  const publicEmails = Array.from(new Set([...mailto, ...textEmails])).filter((e) => !e.includes('example.') && !e.includes('sentry')).slice(0, 3);

  const tel = Array.from(homeRaw.matchAll(/tel:([+\d()\s-]{7,20})/gi)).map((m) => m[1].trim());
  const publicPhones = Array.from(new Set(tel)).slice(0, 3);

  // Product page check
  const prodUrl = findProductUrl(homeRaw, home.finalUrl || `https://${domain}/`);
  let productInfo = {
    url: prodUrl || 'manual check needed',
    status: prodUrl ? null : 'NOT_FOUND_ON_HOMEPAGE',
    priceVisible: 'manual check needed',
    variantsVisible: 'manual check needed',
    addToCartVisible: 'manual check needed'
  };

  if (prodUrl) {
    const prod = await fetchUrl(prodUrl);
    const pRaw = prod.html || '';
    const pText = stripTags(pRaw);
    const priceMatch = pText.match(/(?:₹|Rs\.?|INR)\s*[0-9,]+(?:\.[0-9]{1,2})?/i);
    const hasAtc = /add to cart|add to bag|buy now/i.test(pRaw);
    const hasVariants = /<select[^>]*name=["'](?:id|size|options|variant)/i.test(pRaw) || /\b(?:Size|Pack|Weight|Flavour|Flavor|Variant|Color|Colour)\b/i.test(pText);
    productInfo = {
      url: prod.finalUrl,
      status: prod.status,
      priceVisible: priceMatch ? priceMatch[0] : 'manual check needed',
      variantsVisible: hasVariants ? 'Yes (variant/size selector or label present)' : 'manual check needed',
      addToCartVisible: hasAtc ? 'Yes (Add to Cart / Buy Now present)' : 'manual check needed'
    };
  }

  return {
    domain,
    homeStatus: home.status,
    title,
    h1,
    primaryCta,
    mobileViewport: viewport,
    pageSizeKb: Math.round(homeBytes / 1024),
    hasReviews,
    hasReturnPolicy,
    hasShippingPolicy,
    publicEmails: publicEmails.length ? publicEmails.join(', ') : 'none on homepage',
    publicPhones: publicPhones.length ? publicPhones.join(', ') : 'none on homepage',
    productInfo
  };
}

(async () => {
  const out = [];
  for (const d of DOMAINS) {
    out.push(await inspectDomain(d));
  }
  console.log(JSON.stringify(out, null, 2));
})();
