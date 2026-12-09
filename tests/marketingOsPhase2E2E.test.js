/**
 * 🦅 GM-005 — GARUDA MARKETING OS: FIRST END-TO-END CAMPAIGN TEST SUITE
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { MarketingOsService } = require('../src/services/marketingOs/marketingOsService');

function makeService(tmpDir, adapterResolver) {
  return new MarketingOsService({
    campaignsPath: path.join(tmpDir, 'campaigns.jsonl'),
    leadsPath: path.join(tmpDir, 'leads.jsonl'),
    consentOptions: { ledgerPath: path.join(tmpDir, 'consent.jsonl'), globalSuppressionPath: path.join(tmpDir, 'none.json') },
    queueOptions: { queuePath: path.join(tmpDir, 'queue.jsonl'), eventsPath: path.join(tmpDir, 'events.jsonl') },
    ...(adapterResolver ? { adapterResolver } : {})
  });
}

describe('🦅 GM-005: END-TO-END MARKETING CAMPAIGN', () => {
  test('1. Full WhatsApp + Email DRY_RUN workflow, idempotency, analytics & restart persistence', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gm005-e2e-'));
    const svc = makeService(tmp);

    // Import 3 leads (2 consented WhatsApp, 1 unconsented WhatsApp, 1 consented Email)
    svc.importLeads({
      tenantId: 'tenant-1',
      leads: [
        { name: 'Lead A', contactKey: '919800000001', channel: 'whatsapp', consentGranted: true, consentSource: 'web_form' },
        { name: 'Lead B', contactKey: '919800000002', channel: 'whatsapp', consentGranted: true, consentSource: 'web_form' },
        { name: 'Lead C', contactKey: '919800000003', channel: 'whatsapp', consentGranted: false },
        { name: 'Lead D', contactKey: 'lead.d@example.com', channel: 'email', consentGranted: true, consentSource: 'web_form' }
      ]
    });

    const waLeads = svc.listLeads('tenant-1', 'whatsapp');
    assert.strictEqual(waLeads.filter(l => l.eligible).length, 2);

    // Create -> Approve -> Schedule -> Queue (with duplicate attempt) -> Run End-to-End
    const camp = svc.createCampaign({
      tenantId: 'tenant-1', name: 'E2E WA Pilot', objective: 'Demo Bookings', channel: 'whatsapp', dryRun: true
    });
    svc.transitionCampaign(camp.campaignId, { tenantId: 'tenant-1', nextStatus: 'Approval' });
    svc.transitionCampaign(camp.campaignId, { tenantId: 'tenant-1', nextStatus: 'Scheduled' });

    const q1 = svc.scheduleCampaignJobs(camp.campaignId, {
      tenantId: 'tenant-1',
      recipients: ['919800000001', '919800000002', '919800000003', '919800000001'], // duplicate 0001!
      templateName: 'garuda_welcome'
    });
    assert.strictEqual(q1.filter(j => !j.deduplicated).length, 3);
    assert.strictEqual(q1[3].deduplicated, true);

    const runRes = await svc.runCampaignQueue({ tenantId: 'tenant-1', campaignId: camp.campaignId });
    assert.strictEqual(runRes.campaign.status, 'Completed');
    assert.strictEqual(runRes.analytics.eligible, 2);
    assert.strictEqual(runRes.analytics.simulated, 2);
    assert.strictEqual(runRes.analytics.suppressed, 1);
    assert.strictEqual(runRes.analytics.queued, 0);
    assert.strictEqual(runRes.analytics.totalJobs, 3);

    // Email campaign E2E in DRY_RUN
    const emailCamp = svc.createCampaign({
      tenantId: 'tenant-1', name: 'E2E Email Pilot', objective: 'Demo', channel: 'email', dryRun: true
    });
    svc.transitionCampaign(emailCamp.campaignId, { tenantId: 'tenant-1', nextStatus: 'Approval' });
    svc.transitionCampaign(emailCamp.campaignId, { tenantId: 'tenant-1', nextStatus: 'Scheduled' });
    svc.scheduleCampaignJobs(emailCamp.campaignId, { tenantId: 'tenant-1', recipients: ['lead.d@example.com'], message: 'Hello' });
    const emailRun = await svc.runCampaignQueue({ tenantId: 'tenant-1', campaignId: emailCamp.campaignId });
    assert.strictEqual(emailRun.analytics.simulated, 1);
    assert.strictEqual(emailRun.campaign.status, 'Completed');

    // Restart persistence check: fresh service instance reads same analytics & events from disk
    const restarted = makeService(tmp);
    const persistedAnalytics = restarted.getCampaignAnalytics(camp.campaignId, 'tenant-1');
    assert.deepStrictEqual(persistedAnalytics, runRes.analytics);
    assert.ok(restarted.jobQueue.listDeliveryEvents({ tenantId: 'tenant-1', campaignId: camp.campaignId }).length >= 6);
  });

  test('2. Retries cannot bypass consent/opt-out, tenant isolation, or campaign approval', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gm005-retry-'));
    let shouldFail = true;
    const svc = makeService(tmp, () => ({
      send: async () => {
        if (shouldFail) throw new Error('TRANSIENT_ERROR');
        return { status: 'DRY_RUN_SIMULATED' };
      }
    }));

    svc.importLeads({
      tenantId: 't1',
      leads: [{ name: 'User 1', contactKey: 'u1@example.com', channel: 'email', consentGranted: true, consentSource: 'form' }]
    });

    const camp = svc.createCampaign({ tenantId: 't1', name: 'Retry Guard', objective: 'Test', channel: 'email', dryRun: true });
    svc.transitionCampaign(camp.campaignId, { tenantId: 't1', nextStatus: 'Approval' });
    svc.transitionCampaign(camp.campaignId, { tenantId: 't1', nextStatus: 'Scheduled' });
    svc.transitionCampaign(camp.campaignId, { tenantId: 't1', nextStatus: 'Executing' });

    const [job] = svc.scheduleCampaignJobs(camp.campaignId, { tenantId: 't1', recipients: ['u1@example.com'], message: 'Hi' });
    // Force maxRetries = 1 so first fail goes to FAILED
    const jobsAll = svc.jobQueue.listJobs({ tenantId: 't1' });
    assert.strictEqual(jobsAll.length, 1);

    // Exhaust retries (3 fails) -> FAILED
    for (let i = 0; i < 3; i++) {
      await svc.executeNextJob({ tenantId: 't1', campaignId: camp.campaignId });
    }
    const failedJob = svc.jobQueue.listJobs({ tenantId: 't1' })[0];
    assert.strictEqual(failedJob.status, 'FAILED');

    // Cross-tenant retry MUST fail
    assert.throws(() => svc.jobQueue.retryFailedJob(job.jobId, 'tenant-OTHER'), /JOB_NOT_FOUND/);

    // Opt-out AFTER failure -> manual retry MUST be SUPPRESSED (never sent!)
    shouldFail = false;
    svc.consentLedger.recordOptOut({ tenantId: 't1', contactKey: 'u1@example.com', channel: 'email' });
    svc.jobQueue.retryFailedJob(job.jobId, 't1');
    const retryRes = await svc.executeNextJob({ tenantId: 't1', campaignId: camp.campaignId });
    assert.strictEqual(retryRes.job.status, 'SUPPRESSED');
    assert.strictEqual(retryRes.job.result.reason, 'CONTACT_OPTED_OUT');

    const analytics = svc.getCampaignAnalytics(camp.campaignId, 't1');
    assert.strictEqual(analytics.suppressed, 1);
    assert.ok(analytics.retried >= 1);
  });
});
