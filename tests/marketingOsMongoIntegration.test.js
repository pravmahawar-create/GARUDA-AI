/**
 * 🦅 GM-006.1 — ISOLATED MONGODB INTEGRATION VERIFICATION
 * Uses a dedicated local isolated test database (mongodb://127.0.0.1:27017/garuda_marketing_os_test_*).
 * Never uses production credentials or production database.
 * Drops ONLY the isolated test DB in cleanup.
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');

const { MongoPersistenceAdapter } = require('../src/services/marketingOs/mongoPersistenceAdapter');
const { MarketingOsService } = require('../src/services/marketingOs/marketingOsService');

const TEST_DB_NAME = `garuda_marketing_os_test_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
const TEST_MONGO_URI = process.env.TEST_MONGODB_URI || `mongodb://127.0.0.1:27017/${TEST_DB_NAME}`;

describe('🦅 GM-006.1: ISOLATED MONGODB INTEGRATION', () => {
  test('Full MongoDB persistence, E11000, concurrent claim, crash recovery, migration, rollback & fallback', async () => {
    const conn = mongoose.createConnection(TEST_MONGO_URI, { serverSelectionTimeoutMS: 3000 });
    await conn.asPromise();

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gm0061-'));
    try {
      const adapter = new MongoPersistenceAdapter({ connection: conn });
      assert.strictEqual(adapter.isConnected(), true);
      await adapter.ensureIndexes();

      // 1. Persist campaign, lead, consent, job & delivery event
      await adapter.models.MarketingCampaign.create({
        campaignId: 'CMP-M1', tenantId: 'tenant-A', name: 'Mongo Pilot', objective: 'Test', channel: 'email', dryRun: true, status: 'Scheduled'
      });
      await adapter.models.MarketingLead.create({
        leadId: 'L-M1', tenantId: 'tenant-A', name: 'Lead 1', contactKey: 'm1@example.com', channel: 'email'
      });
      await adapter.models.MarketingConsent.create({
        event: 'CONSENT_GRANTED', tenantId: 'tenant-A', contactKey: 'm1@example.com', channel: 'email', consentSource: 'web_form'
      });
      await adapter.models.MarketingDeliveryEvent.create({
        event: 'QUEUED', jobId: 'JOB-M1', tenantId: 'tenant-A', campaignId: 'CMP-M1', channel: 'email', ts: new Date().toISOString()
      });

      assert.strictEqual(await adapter.models.MarketingCampaign.countDocuments({ tenantId: 'tenant-A' }), 1);
      assert.strictEqual(await adapter.models.MarketingLead.countDocuments({ tenantId: 'tenant-A' }), 1);
      assert.strictEqual(await adapter.models.MarketingConsent.countDocuments({ tenantId: 'tenant-A' }), 1);
      assert.strictEqual(await adapter.models.MarketingDeliveryEvent.countDocuments({ tenantId: 'tenant-A' }), 1);

      // 2. Verify compound unique index E11000 on campaign & idempotent job enqueue
      await assert.rejects(
        () => adapter.models.MarketingCampaign.create({ campaignId: 'CMP-M1', tenantId: 'tenant-A', name: 'Dup' }),
        (err) => err && err.code === 11000
      );

      const jobPayload = {
        jobId: 'JOB-M1',
        idempotencyKey: 'tenant-A:CMP-M1:email:m1@example.com',
        tenantId: 'tenant-A',
        campaignId: 'CMP-M1',
        channel: 'email',
        recipient: 'm1@example.com',
        status: 'QUEUED',
        createdAt: new Date().toISOString()
      };
      const enq1 = await adapter.enqueueJobIdempotent(jobPayload);
      const enq2 = await adapter.enqueueJobIdempotent({ ...jobPayload, jobId: 'JOB-M1-DUP' });
      assert.strictEqual(enq1.deduplicated, false);
      assert.strictEqual(enq2.deduplicated, true);
      assert.strictEqual(enq2.job.jobId, 'JOB-M1');

      // 3. Cross-tenant isolation: tenant-B cannot claim tenant-A's job
      const wrongTenantClaim = await adapter.claimNextJob({ tenantId: 'tenant-B', workerId: 'w-other' });
      assert.strictEqual(wrongTenantClaim, null);

      // 4. Two concurrent workers race for the same job -> only ONE claims it!
      const [c1, c2] = await Promise.all([
        adapter.claimNextJob({ tenantId: 'tenant-A', campaignId: 'CMP-M1', workerId: 'worker-1' }),
        adapter.claimNextJob({ tenantId: 'tenant-A', campaignId: 'CMP-M1', workerId: 'worker-2' })
      ]);
      const claimed = [c1, c2].filter(Boolean);
      assert.strictEqual(claimed.length, 1);
      assert.strictEqual(claimed[0].status, 'PROCESSING');

      // 5. Simulate worker crash (stale lockedAt 2 mins ago) -> recoverStaleProcessingJobs -> complete
      await adapter.models.MarketingJob.updateOne(
        { jobId: 'JOB-M1' },
        { $set: { lockedAt: new Date(Date.now() - 120000) } }
      );
      const rec = await adapter.recoverStaleProcessingJobs({ tenantId: 'tenant-A', staleMs: 60000 });
      assert.strictEqual(rec.recoveredCount, 1);

      const reclaimed = await adapter.claimNextJob({ tenantId: 'tenant-A', campaignId: 'CMP-M1', workerId: 'worker-3' });
      assert.strictEqual(reclaimed.jobId, 'JOB-M1');
      const done = await adapter.completeJob('JOB-M1', 'tenant-A', 'DRY_RUN_SIMULATED');
      assert.strictEqual(done.status, 'DRY_RUN_SIMULATED');

      // 6. JSONL migration + migrationBatchId + Rollback (preserving original JSONL files untouched)
      const campJsonl = path.join(tmpDir, 'campaigns.jsonl');
      const leadJsonl = path.join(tmpDir, 'leads.jsonl');
      const consJsonl = path.join(tmpDir, 'consent-ledger.jsonl');
      const jobJsonl = path.join(tmpDir, 'job-queue.jsonl');
      const evtJsonl = path.join(tmpDir, 'delivery-events.jsonl');

      fs.writeFileSync(campJsonl, JSON.stringify({ campaignId: 'CMP-MIG-1', tenantId: 'tenant-M', name: 'Mig Camp', status: 'Draft', dryRun: true }) + '\n');
      fs.writeFileSync(leadJsonl, JSON.stringify({ leadId: 'L-MIG-1', tenantId: 'tenant-M', contactKey: 'mig@example.com', channel: 'email' }) + '\n');
      fs.writeFileSync(consJsonl, JSON.stringify({ event: 'CONSENT_GRANTED', tenantId: 'tenant-M', contactKey: 'mig@example.com', channel: 'email' }) + '\n');
      fs.writeFileSync(jobJsonl, JSON.stringify({ jobId: 'J-MIG-1', tenantId: 'tenant-M', campaignId: 'CMP-MIG-1', channel: 'email', recipient: 'mig@example.com', status: 'QUEUED' }) + '\n');
      fs.writeFileSync(evtJsonl, JSON.stringify({ event: 'QUEUED', jobId: 'J-MIG-1', tenantId: 'tenant-M', campaignId: 'CMP-MIG-1' }) + '\n');

      const preCampContent = fs.readFileSync(campJsonl, 'utf8');
      const mig = await adapter.migrateJsonlToMongo({ dataDir: tmpDir });
      assert.ok(mig.batchId.startsWith('MIG-'));
      assert.strictEqual(mig.migrated.campaigns, 1);
      assert.strictEqual(mig.migrated.leads, 1);
      assert.strictEqual(mig.migrated.jobs, 1);
      assert.strictEqual(mig.jsonlPreserved, true);

      const migDoc = await adapter.models.MarketingCampaign.findOne({ campaignId: 'CMP-MIG-1' }).lean();
      assert.strictEqual(migDoc.migrationBatchId, mig.batchId);

      // 7. Rollback removes migrated batch ONLY & JSONL remains identical
      const rb = await adapter.rollbackMigrationBatch(mig.batchId);
      assert.strictEqual(rb.deletedCount, 5);
      assert.strictEqual(await adapter.models.MarketingCampaign.countDocuments({ campaignId: 'CMP-MIG-1' }), 0);
      assert.strictEqual(fs.readFileSync(campJsonl, 'utf8'), preCampContent);

      // 8. Storage mode & fallback when MongoDB disconnects
      const svc = new MarketingOsService({
        campaignsPath: campJsonl,
        leadsPath: leadJsonl,
        consentOptions: { ledgerPath: consJsonl, globalSuppressionPath: path.join(tmpDir, 'none.json') },
        queueOptions: { queuePath: jobJsonl, eventsPath: evtJsonl },
        mongoAdapter: adapter
      });
      assert.strictEqual(svc.getStorageMode(), 'mongodb');

      await conn.dropDatabase();
      await conn.close();
      assert.strictEqual(adapter.isConnected(), false);
      assert.strictEqual(svc.getStorageMode(), 'jsonl_fallback');
    } finally {
      try {
        if (conn.readyState === 1) {
          await conn.dropDatabase();
          await conn.close();
        }
      } catch {}
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
