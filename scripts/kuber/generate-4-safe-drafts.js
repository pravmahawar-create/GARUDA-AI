/**
 * 🦅 KUBER-OUTREACH-SAFE-001 — Generate 4 Compliant Drafts (dryRun=true, DO NOT SEND)
 * Targets: pexpo.in, promunch.in, godhulionlinestore.com, sexsea.in
 * Marks unverified claims with [VERIFY] and verified_by=PENDING_PRAVEEN so send stays blocked.
 */

const fs = require('fs');
const path = require('path');
const { UNSUBSCRIBE_LINE, writeTrackingRows, readTrackingRows } = require('./safeOutreachEngine');

const DRAFTS = [
  {
    domain: 'pexpo.in',
    to: 'info@pexpo.in',
    subject: 'Two quick UX notes for pexpo.in',
    evidence: [
      {
        url: 'https://pexpo.in/',
        observed: 'Homepage <title> highlights stainless steel bottles/flasks; <h1> tag is empty (""); crm.pexpo@gmail.com listed alongside info@pexpo.in.',
        observedAt: '2026-12-10T12:22:00+05:30',
        verified_by: 'PENDING_PRAVEEN'
      }
    ],
    body: [
      'Hi Aparna and Vedant,',
      '',
      'Your stainless steel water bottle and thermoflask range on pexpo.in is well organized by category on the homepage.',
      '',
      'While checking pexpo.in on mobile, two small things stood out:',
      '1. [VERIFY] Your homepage <h1> tag is currently empty, so search engines miss a clear main headline for your flagship bottles.',
      '2. [VERIFY] The footer/homepage shows crm.pexpo@gmail.com alongside info@pexpo.in — keeping support on @pexpo.in only helps D2C buyer trust.',
      '',
      'I can fix both and tighten your mobile first-screen product flow in 7 days for a fixed Rs [PRICE]. Want me to share a 2-minute walkthrough?',
      '',
      'Praveen Mahawar',
      'praveen@garudaos.in',
      UNSUBSCRIBE_LINE
    ].join('\n')
  },
  {
    domain: 'promunch.in',
    to: 'hello@promunch.in',
    subject: 'Quick mobile first-screen note for promunch.in',
    evidence: [
      {
        url: 'https://promunch.in/',
        observed: 'Clear protein callout in <h1> ("Roasted Edamame Beans 42-45g Protein Per 100g"); first DOM button detected is "Continue shopping" (741 KB page).',
        observedAt: '2026-12-10T12:17:00+05:30',
        verified_by: 'PENDING_PRAVEEN'
      }
    ],
    body: [
      'Hi PROMUNCH team,',
      '',
      'Your 42-45g protein per 100g callout on promunch.in is super clear right on the main headline.',
      '',
      'While checking the homepage HTML, one small thing stood out:',
      '1. [VERIFY] The cart-drawer "Continue shopping" button renders before the main hero CTA in the page flow, and the homepage HTML is ~741 KB on mobile.',
      '',
      'I can streamline your mobile hero CTA and trim the heavy homepage payload in 7 days for a fixed Rs [PRICE]. Would you like a 2-minute screen recording?',
      '',
      'Praveen Mahawar',
      'praveen@garudaos.in',
      UNSUBSCRIBE_LINE
    ].join('\n')
  },
  {
    domain: 'godhulionlinestore.com',
    to: 'info@godhulionlinestore.com',
    subject: 'Quick product flow note for godhulionlinestore.com',
    evidence: [
      {
        url: 'https://godhulionlinestore.com/',
        observed: 'Handcrafted readymade saree blouses with clear "Godhuli Shop Now" CTA; <h1> not clearly detected and featured product link points to a B2B combo.',
        observedAt: '2026-12-10T12:17:00+05:30',
        verified_by: 'PENDING_PRAVEEN'
      }
    ],
    body: [
      'Hi Godhuli team,',
      '',
      'Your handcrafted readymade saree blouse collection and "Godhuli Shop Now" storefront look warm and focused.',
      '',
      'Two small things I noticed while checking the homepage:',
      '1. [VERIFY] A semantic <h1> headline was not clearly detected on the homepage, and a featured product link routes straight to a B2B bulk combo.',
      '',
      'I can separate retail bestsellers from B2B combos on the first screen and add a clean hero headline in 7 days for a fixed Rs [PRICE]. Should I send a quick 2-minute walkthrough?',
      '',
      'Praveen Mahawar',
      'praveen@garudaos.in',
      UNSUBSCRIBE_LINE
    ].join('\n')
  },
  {
    domain: 'sexsea.in',
    to: 'info@nexdo.com',
    subject: 'Quick product page note for sexsea.in',
    evidence: [
      {
        url: 'https://sexsea.in/products/vitamin-c-daily-glow-face-cream',
        observed: 'Clean "Shop By Concern" navigation and Rs 699 product pricing; homepage shows you@sexsea.in alongside info@nexdo.com, and pack-size variants were not clearly detected on the product page.',
        observedAt: '2026-12-10T12:17:00+05:30',
        verified_by: 'PENDING_PRAVEEN'
      }
    ],
    body: [
      'Hi Nexdo / Sexsea team,',
      '',
      'The "Shop By Concern" navigation on sexsea.in makes it easy to browse skincare and haircare categories.',
      '',
      'Two quick things stood out when checking the site:',
      '1. [VERIFY] Homepage publicly displays you@sexsea.in alongside info@nexdo.com, and on the Vitamin C Daily Glow Face Cream page the pack-size/variant selector was not clearly visible.',
      '',
      'I can clean up the brand contact footer and make pack-size options clear above Add to Cart in 7 days for a fixed Rs [PRICE]. Want a 2-minute walkthrough?',
      '',
      'Praveen Mahawar',
      'praveen@garudaos.in',
      UNSUBSCRIBE_LINE
    ].join('\n')
  }
];

function initTrackingDrafts() {
  const existing = readTrackingRows();
  if (!existing.length) {
    writeTrackingRows(DRAFTS.map((d) => ({
      domain: d.domain,
      to_email: d.to,
      status: 'DRAFT_PENDING_VERIFY',
      sent_at: '',
      replied_at: '',
      booked_call: 'NO',
      subject: d.subject,
      notes: 'Requires Praveen manual verify + APPROVE <domain>'
    })));
  }
}

if (require.main === module) {
  initTrackingDrafts();
  console.log(JSON.stringify({ dryRun: true, sentCount: 0, drafts: DRAFTS }, null, 2));
}

module.exports = { DRAFTS, initTrackingDrafts };
