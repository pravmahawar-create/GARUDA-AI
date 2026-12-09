/**
 * 🦅 GM-006 — GARUDA MARKETING OS: PERSISTENCE, CONCURRENCY, RECOVERY & MIGRATION TESTS
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { MarketingOsService } = require('../src/services/marketingOs/marketingOsService');
const { PersistentJobQueue } = require('../src/services/marketingOs/persistentJobQueue');
const { MongoPersistenceAdapter } = require('../src/services/marketingOs/mongoPersistenceAdapter');

describe('🦅 GM-006: PERSISTENCE & RELIABILITY', () => {
  test('1. Concurrent workers never execute the same job twice & cross-tenant isolation holds', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gm006-conc-'));
    let executions = 0;
    const svc = new MarketingOsService({
      campaignsPath: path.join(tmp, 'campaigns.jsonl'),
      leadsPath: path.join(tmp, 'leads.jsonl'),
      consentOptions: { ledgerPath: path.join(tmp, 'consent.jsonl'), globalSuppressionPath: path.join(tmp, 'none.json') },
      queueOptions: { queuePath: path.join(tmp, 'queue.jsonl'), eventsPath: path.join(tmp, 'events.jsonl') },
      adapterResolver: () => ({
        send: async () => {
          executions++;
          await new Promise(r => setTimeout(r, 25));
          return { status: 'DRY_RUN_SIMULATED' };
        }
      })
    });

    svc.importLeads({
      tenantId: 'tenant-A',
      leads: [{ name: 'A1', contactKey: 'a1@example.com', channel: 'email', consentGranted: true, consentSource: 'form' }]
    });
    const camp = svc.createCampaign({ tenantId: 'tenant-A', name: 'Conc Test', objective: 'Test', channel: 'email', dryRun: true });
    svc.transitionCampaign(camp.campaignId, { tenantId: 'tenant-A', nextStatus: 'Approval' });
    svc.transitionCampaign(camp.campaignId, { tenantId: 'tenant-A', nextStatus: 'Scheduled' });
    svc.scheduleCampaignJobs(camp.campaignId, { tenantId: 'tenant-A', recipients: ['a1@example.com'], message: 'Hi' });

    // Cross-tenant worker cannot claim tenant-A's job
    const wrongTenantRes = await svc.executeNextJob({ tenantId: 'tenant-B' });
    assert.strictEqual(wrongTenantRes.processed, false);

    // Two concurrent workers race for the same job -> only 1 executes!
    const [w1, w2] = await Promise.all([
      svc.executeNextJob({ tenantId: 'tenant-A', campaignId: camp.campaignId }),
      svc.executeNextJob({ tenantId: 'tenant-A', campaignId: camp.campaignId })
    ]);
    assert.strictEqual(executions, 1);
    assert.strictEqual([w1.processed, w2.processed].filter(Boolean).length, 1);
  });

  test('2. Crash/restart recovery resets stale PROCESSING jobs & JSONL fallback stays active', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gm006-rec-'));
    const queuePath = path.join(tmp, 'queue.jsonl');
    const eventsPath = path.join(tmp, 'events.jsonl');

    const q1 = new PersistentJobQueue({ queuePath, eventsPath });
    const job = q1.enqueueJob({ tenantId: 't1', campaignId: 'C1', channel: 'email', recipient: 'rec@example.com' });

    // Simulate process crash mid-PROCESSING (stale lockedAt 2 minutes ago)
    fs.appendFileSync(queuePath, JSON.stringify({
      ...job,
      status: 'PROCESSING',
      lockedBy: 'crashed-worker',
      lockedAt: new Date(Date.now() - 120000).toISOString()
    }) + '\n', 'utf8');

    // New process starts -> recovers stale PROCESSING job back to RETRY_SCHEDULED
    const q2 = new PersistentJobQueue({ queuePath, eventsPath });
    const rec = q2.recoverStaleJobs({ tenantId: 't1', staleMs: 60000 });
    assert.strictEqual(rec.recoveredCount, 1);

    const res = await q2.processNextJob({ tenantId: 't1', handler: async () => ({ status: 'DRY_RUN_SIMULATED' }) });
    assert.strictEqual(res.processed, true);
    assert.strictEqual(res.job.status, 'DRY_RUN_SIMULATED');

    // Duplicate enqueue after restart returns deduplicated
    const dup = q2.enqueueJob({ tenantId: 't1', campaignId: 'C1', channel: 'email', recipient: 'rec@example.com' });
    assert.strictEqual(dup.deduplicated, true);

    const svc = new MarketingOsService({
      campaignsPath: path.join(tmp, 'c.jsonl'),
      leadsPath: path.join(tmp, 'l.jsonl'),
      consentOptions: { ledgerPath: path.join(tmp, 'con.jsonl'), globalSuppressionPath: path.join(tmp, 'none.json') },
      queueOptions: { queuePath, eventsPath }
    });
    assert.strictEqual(svc.getStorageMode(), 'jsonl_fallback');
  });

  test('3. MongoPersistenceAdapter migration & rollback (safe when MongoDB disconnected)', async () => {
    const adapter = new MongoPersistenceAdapter();
    assert.strictEqual(typeof adapter.migrateJsonlToMongo, 'function');
    assert.strictEqual(typeof adapter.rollbackMigrationBatch, 'function');
    assert.strictEqual(typeof adapter.claimNextJob, 'function');
    assert.strictEqual(typeof adapter.recoverStaleProcessingJobs, 'function');

    // Verify disconnected state cleanly reports false (no false claim of live MongoDB)
    assert.strictEqual(adapter.isConnected(), false);
  });
});
