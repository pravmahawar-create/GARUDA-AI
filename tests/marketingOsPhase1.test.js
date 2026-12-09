/**
 * 🦅 GM-004 — GARUDA MARKETING OS PHASE 1 TEST SUITE
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { MarketingOsService, MARKETING_UNIVERSES } = require('../src/services/marketingOs/marketingOsService');
const { PersistentJobQueue } = require('../src/services/marketingOs/persistentJobQueue');
const { WhatsAppCloudAdapter, EmailZohoAdapter, SocialMetaAdapter } = require('../src/services/marketingOs/channelAdapters');

describe('🦅 GM-004: GARUDA MARKETING OS PHASE 1', () => {
  test('1. Registers all 10 Marketing Universes & enforces tenant isolation', () => {
    assert.strictEqual(MARKETING_UNIVERSES.length, 10);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-os-1-'));
    const svc = new MarketingOsService({
      campaignsPath: path.join(tmp, 'campaigns.jsonl'),
      consentOptions: { ledgerPath: path.join(tmp, 'consent.jsonl'), globalSuppressionPath: path.join(tmp, 'none.json') },
      queueOptions: { queuePath: path.join(tmp, 'queue.jsonl'), eventsPath: path.join(tmp, 'events.jsonl') }
    });

    const cA = svc.createCampaign({ tenantId: 'tenant-A', name: 'Diwali Offer', objective: 'Leads', channel: 'whatsapp' });
    assert.strictEqual(cA.status, 'Draft');
    assert.strictEqual(cA.dryRun, true);
    assert.strictEqual(svc.listCampaigns('tenant-B').length, 0);
    assert.strictEqual(svc.getCampaign(cA.campaignId, 'tenant-B'), null);
  });

  test('2. Lifecycle transitions, Founder approval gate for live mode, and consent/opt-out enforcement', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-os-2-'));
    const svc = new MarketingOsService({
      campaignsPath: path.join(tmp, 'campaigns.jsonl'),
      consentOptions: { ledgerPath: path.join(tmp, 'consent.jsonl'), globalSuppressionPath: path.join(tmp, 'none.json') },
      queueOptions: { queuePath: path.join(tmp, 'queue.jsonl'), eventsPath: path.join(tmp, 'events.jsonl') }
    });

    const prevAllowLive = process.env.MARKETING_OS_ALLOW_LIVE;
    process.env.MARKETING_OS_ALLOW_LIVE = 'true';
    const liveCamp = svc.createCampaign({ tenantId: 't1', name: 'Live WA', objective: 'Demo', channel: 'whatsapp', dryRun: false });
    if (prevAllowLive === undefined) delete process.env.MARKETING_OS_ALLOW_LIVE;
    else process.env.MARKETING_OS_ALLOW_LIVE = prevAllowLive;

    assert.throws(() => svc.transitionCampaign(liveCamp.campaignId, { tenantId: 't1', nextStatus: 'Scheduled' }), /ILLEGAL_TRANSITION/);
    svc.transitionCampaign(liveCamp.campaignId, { tenantId: 't1', nextStatus: 'Approval' });
    assert.throws(() => svc.transitionCampaign(liveCamp.campaignId, { tenantId: 't1', nextStatus: 'Scheduled' }), /FOUNDER_APPROVAL_REQUIRED/);

    // Dry-run campaign lifecycle + consent check
    const dryCamp = svc.createCampaign({ tenantId: 't1', name: 'Dry WA', objective: 'Demo', channel: 'whatsapp', dryRun: true });
    svc.transitionCampaign(dryCamp.campaignId, { tenantId: 't1', nextStatus: 'Approval' });
    svc.transitionCampaign(dryCamp.campaignId, { tenantId: 't1', nextStatus: 'Scheduled' });

    svc.consentLedger.recordConsent({ tenantId: 't1', contactKey: '919876543210', channel: 'whatsapp', consentSource: 'web_optin' });
    svc.scheduleCampaignJobs(dryCamp.campaignId, {
      tenantId: 't1',
      recipients: ['919876543210', '919999999999'], // 2nd has NO consent
      templateName: 'garuda_welcome'
    });

    const r1 = await svc.executeNextJob({ tenantId: 't1' });
    assert.strictEqual(r1.job.status, 'DRY_RUN_SIMULATED');
    const r2 = await svc.executeNextJob({ tenantId: 't1' });
    assert.strictEqual(r2.job.status, 'SUPPRESSED');
    assert.strictEqual(r2.job.result.reason, 'NO_EXPLICIT_CONSENT');

    // Opt-out blocks future sends
    svc.consentLedger.recordOptOut({ tenantId: 't1', contactKey: '919876543210', channel: 'whatsapp' });
    assert.strictEqual(svc.consentLedger.canSendToContact({ tenantId: 't1', contactKey: '919876543210', channel: 'whatsapp' }).reason, 'CONTACT_OPTED_OUT');
  });

  test('3. Persistent job queue survives restart, tracks failures/retries, and WhatsApp adapter isolates Puppeteer', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mkt-os-3-'));
    const queuePath = path.join(tmp, 'queue.jsonl');
    const eventsPath = path.join(tmp, 'events.jsonl');

    const q1 = new PersistentJobQueue({ queuePath, eventsPath });
    const job = q1.enqueueJob({ tenantId: 't1', campaignId: 'C1', channel: 'email', recipient: 'a@example.com', maxRetries: 2 });

    // 1st failure -> RETRY_SCHEDULED
    const p1 = await q1.processNextJob({ tenantId: 't1', handler: async () => { throw new Error('SMTP_TIMEOUT'); } });
    assert.strictEqual(p1.job.status, 'RETRY_SCHEDULED');

    // Restart queue from disk -> job still persisted!
    const q2 = new PersistentJobQueue({ queuePath, eventsPath });
    const p2 = await q2.processNextJob({ tenantId: 't1', handler: async () => { throw new Error('SMTP_TIMEOUT_2'); } });
    assert.strictEqual(p2.job.status, 'FAILED');

    // Manual retry
    const retried = q2.retryFailedJob(job.jobId, 't1');
    assert.strictEqual(retried.status, 'RETRY_SCHEDULED');
    const p3 = await q2.processNextJob({ tenantId: 't1', handler: async () => ({ status: 'DELIVERED' }) });
    assert.strictEqual(p3.job.status, 'DELIVERED');

    // WhatsAppCloudAdapter dryRun & missing creds check (never invokes Puppeteer)
    const wa = new WhatsAppCloudAdapter();
    const dry = await wa.send({ recipient: '919876543210', templateName: 'welcome', dryRun: true });
    assert.strictEqual(dry.status, 'DRY_RUN_SIMULATED');

    const prevTok = process.env.WHATSAPP_CLOUD_API_TOKEN;
    delete process.env.WHATSAPP_CLOUD_API_TOKEN;
    await assert.rejects(() => wa.send({ recipient: '919876543210', templateName: 'welcome', dryRun: false }), /MISSING_WHATSAPP_CLOUD_CREDENTIALS/);
    if (prevTok) process.env.WHATSAPP_CLOUD_API_TOKEN = prevTok;

    // Email & Social dryRun check
    assert.strictEqual((await new EmailZohoAdapter().send({ recipient: 'x@y.com', subject: 'Hi', dryRun: true })).status, 'DRY_RUN_SIMULATED');
    assert.strictEqual((await new SocialMetaAdapter().send({ message: 'Hello', dryRun: true })).status, 'DRY_RUN_SIMULATED');
  });
});
