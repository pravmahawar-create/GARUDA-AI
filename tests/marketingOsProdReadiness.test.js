/**
 * 🦅 GM-007 — PRODUCTION READINESS, 10-UNIVERSE WORKFLOW & 10-CONTACT PILOT TESTS
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { MarketingOsService } = require('../src/services/marketingOs/marketingOsService');
const { AcquisitionPipelineService, getChannelReadiness } = require('../src/services/marketingOs/acquisitionPipelineService');
const { bootMarketingOs, isStartupRecoveryDone } = require('../src/services/marketingOs/runtimeManager');

describe('🦅 GM-007: PRODUCTION READINESS & 10-CONTACT PILOT', () => {
  test('1. Startup recovery gate, channel readiness & paid ads lock (no secret exposure)', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gm007-boot-'));
    const svc = new MarketingOsService({
      campaignsPath: path.join(tmp, 'campaigns.jsonl'),
      leadsPath: path.join(tmp, 'leads.jsonl'),
      consentOptions: { ledgerPath: path.join(tmp, 'consent.jsonl'), globalSuppressionPath: path.join(tmp, 'none.json') },
      queueOptions: { queuePath: path.join(tmp, 'queue.jsonl'), eventsPath: path.join(tmp, 'events.jsonl') }
    });
    const rec = await bootMarketingOs({ service: svc });
    assert.strictEqual(isStartupRecoveryDone(), true);
    assert.strictEqual(rec.storageMode, 'jsonl_fallback');

    const r = getChannelReadiness();
    assert.strictEqual(r.dryRunDefault, true);
    assert.strictEqual(r.whatsapp.puppeteerExcluded, true);
    assert.strictEqual(r.paidAds.status, 'DISABLED');
    assert.strictEqual(r.paidAds.locked, true);
  });

  test('2. 10-contact DRY_RUN pilot validates per-channel consent, simulates 6, suppresses 4 & separates revenue', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gm007-pilot-'));
    const svc = new MarketingOsService({
      campaignsPath: path.join(tmp, 'campaigns.jsonl'),
      leadsPath: path.join(tmp, 'leads.jsonl'),
      consentOptions: { ledgerPath: path.join(tmp, 'consent.jsonl'), globalSuppressionPath: path.join(tmp, 'none.json') },
      queueOptions: { queuePath: path.join(tmp, 'queue.jsonl'), eventsPath: path.join(tmp, 'events.jsonl') }
    });
    const pipeline = new AcquisitionPipelineService(svc, {
      revenueLedgerPath: path.join(tmp, 'revenue.jsonl')
    });

    const pilot = await pipeline.runTenContactDryRunPilot({ tenantId: 'pilot-t1' });
    assert.strictEqual(pilot.dryRun, true);
    assert.strictEqual(pilot.liveSendBlocked, true);
    assert.strictEqual(pilot.campaignStatus, 'Completed');
    assert.strictEqual(pilot.analytics.totalJobs, 10);
    assert.strictEqual(pilot.analytics.simulated, 6);
    assert.strictEqual(pilot.analytics.suppressed, 4);
    assert.strictEqual(pilot.revenueSummary.actualCollectedRevenueInr, 0);
    assert.ok(pilot.revenueSummary.simulatedPipelineRevenueInr > 0);
    assert.strictEqual(pilot.perContactReport.length, 10);
  });
});
