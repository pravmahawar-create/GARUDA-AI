const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const {
  UNSUBSCRIBE_LINE,
  validateTone,
  validateEvidence,
  handleReplySuppression,
  dispatchApprovedEmail
} = require('./safeOutreachEngine');
const { DRAFTS } = require('./generate-4-safe-drafts');

function makeVerifiedDraft(domain = 'promunch.in', to = 'hello@promunch.in') {
  return {
    domain,
    to,
    subject: `Quick UX note for ${domain}`,
    evidence: [
      {
        url: `https://${domain}/`,
        observed: 'Verified on phone by Praveen',
        observedAt: '2026-12-10T12:40:00+05:30',
        verified_by: 'Praveen'
      }
    ],
    body: [
      `Hi ${domain} team,`,
      'Your headline is clear.',
      'One small fix: trim mobile payload.',
      'Fixed Rs 15,000 for 7 days. Want a 2-min video?',
      UNSUBSCRIBE_LINE
    ].join('\n')
  };
}

describe('KUBER-OUTREACH-SAFE-001', () => {
  it('blocks send when [VERIFY] tag is present or verified_by != Praveen', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kuber-safe-'));
    const trackPath = path.join(tmp, 'track.csv');
    const supPath = path.join(tmp, 'sup.json');

    const unverified = DRAFTS[0]; // has [VERIFY] and verified_by=PENDING_PRAVEEN
    const res1 = await dispatchApprovedEmail({
      draft: unverified,
      approvedByCommand: `APPROVE ${unverified.domain}`,
      dryRun: false,
      trackingPath: trackPath,
      suppressionPath: supPath,
      mailer: async () => ({ messageId: 'should_not_send' })
    });
    assert.equal(res1.sent, false);
    assert.equal(res1.blocked, true);
    assert.equal(res1.reason, 'UNVERIFIED_TAG_PRESENT_[VERIFY]');

    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('blocks send without exact APPROVE <domain> command and enforces dryRun=true', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kuber-app-'));
    const d = makeVerifiedDraft();
    const resNoApp = await dispatchApprovedEmail({
      draft: d,
      approvedByCommand: 'SEND',
      dryRun: false,
      trackingPath: path.join(tmp, 'track.csv'),
      suppressionPath: path.join(tmp, 'sup.json'),
      mailer: async () => ({ messageId: 'nope' })
    });
    assert.equal(resNoApp.sent, false);
    assert.equal(resNoApp.blocked, true);

    const resDry = await dispatchApprovedEmail({
      draft: d,
      approvedByCommand: `APPROVE ${d.domain}`,
      dryRun: true,
      trackingPath: path.join(tmp, 'track.csv'),
      suppressionPath: path.join(tmp, 'sup.json')
    });
    assert.equal(resDry.sent, false);
    assert.equal(resDry.dryRun, true);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('blocks forbidden tone words (#1, guaranteed, best, AI OS, GARUDA) and missing unsubscribe', () => {
    assert.equal(validateTone('We are #1', UNSUBSCRIBE_LINE).ok, false);
    assert.equal(validateTone('Note', 'We offer guaranteed results\n' + UNSUBSCRIBE_LINE).ok, false);
    assert.equal(validateTone('Note', 'GARUDA AI OS will fix it\n' + UNSUBSCRIBE_LINE).ok, false);
    assert.equal(validateTone('Note', 'Clean note without unsubscribe').ok, false);
    assert.equal(validateTone('Quick note', 'Clean note\n' + UNSUBSCRIBE_LINE).ok, true);
  });

  it('enforces daily limit of 5, 1 per domain (5-day follow-up rule), and auto-suppresses on no/stop reply', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kuber-lim-'));
    const trackPath = path.join(tmp, 'track.csv');
    const supPath = path.join(tmp, 'sup.json');
    const now = Date.parse('2026-12-10T12:40:00+05:30');
    let sentCalls = 0;
    const mailer = async () => ({ messageId: `msg_${++sentCalls}` });

    // Send 5 different domains -> allowed
    for (let i = 1; i <= 5; i++) {
      const d = makeVerifiedDraft(`brand${i}.in`, `hi@brand${i}.in`);
      const r = await dispatchApprovedEmail({
        draft: d,
        approvedByCommand: `APPROVE brand${i}.in`,
        dryRun: false,
        nowMs: now,
        trackingPath: trackPath,
        suppressionPath: supPath,
        mailer
      });
      assert.equal(r.sent, true);
    }

    // 6th email same day -> blocked
    const r6 = await dispatchApprovedEmail({
      draft: makeVerifiedDraft('brand6.in', 'hi@brand6.in'),
      approvedByCommand: 'APPROVE brand6.in',
      dryRun: false,
      nowMs: now,
      trackingPath: trackPath,
      suppressionPath: supPath,
      mailer
    });
    assert.equal(r6.sent, false);
    assert.equal(r6.reason, 'DAILY_LIMIT_5_REACHED');

    // Follow-up to brand1.in on day+2 -> blocked; on day+6 -> allowed
    const rEarly = await dispatchApprovedEmail({
      draft: makeVerifiedDraft('brand1.in', 'hi@brand1.in'),
      approvedByCommand: 'APPROVE brand1.in',
      dryRun: false,
      nowMs: now + 2 * 86400_000,
      trackingPath: trackPath,
      suppressionPath: supPath,
      mailer
    });
    assert.equal(rEarly.reason, 'FOLLOWUP_TOO_EARLY_WAIT_5_DAYS');

    const rDay6 = await dispatchApprovedEmail({
      draft: makeVerifiedDraft('brand1.in', 'hi@brand1.in'),
      approvedByCommand: 'APPROVE brand1.in',
      dryRun: false,
      nowMs: now + 6 * 86400_000,
      trackingPath: trackPath,
      suppressionPath: supPath,
      mailer
    });
    assert.equal(rDay6.sent, true);

    // Reply "no / stop" auto-suppresses domain
    const sup = handleReplySuppression({ domain: 'brand2.in', email: 'hi@brand2.in', replyText: 'No thanks, stop emailing', suppressionPath: supPath });
    assert.equal(sup.suppressed, true);
    const rSup = await dispatchApprovedEmail({
      draft: makeVerifiedDraft('brand2.in', 'hi@brand2.in'),
      approvedByCommand: 'APPROVE brand2.in',
      dryRun: false,
      nowMs: now + 7 * 86400_000,
      trackingPath: trackPath,
      suppressionPath: supPath,
      mailer
    });
    assert.equal(rSup.reason, 'DOMAIN_OR_EMAIL_SUPPRESSED');

    fs.rmSync(tmp, { recursive: true, force: true });
  });
});
