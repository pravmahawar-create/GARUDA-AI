/**
 * 🦅 GM-006.2 — RUNTIME MONGODB WIRING TESTS
 * Proves MarketingOsService runtime methods read/write MongoDB when connected,
 * enforce tenantId across all CRUD, recover on startup, and fall back to JSONL on disconnect.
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

const TEST_DB_NAME = `garuda_mkt_runtime_test_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
const TEST_MONGO_URI = process.env.TEST_MONGODB_URI || `mongodb://127.0.0.1:27017/${TEST_DB_NAME}`;

describe('🦅 GM-006.2: RUNTIME MONGODB WIRING', () => {
  test('Full MarketingOsService runtime CRUD, queue, analytics, tenant isolation & JSONL fallback', async () => {
    const conn = mongoose.createConnection(TEST_MONGO_URI, { serverSelectionTimeoutMS: 3000 });
    await conn.asPromise();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gm0062-'));

    try {
      const mongoAdapter = new MongoPersistenceAdapter({ connection: conn });
      await mongoAdapter.ensureIndexes();

      const svc = new MarketingOsService({
        campaignsPath: path.join(tmpDir, 'campaigns.jsonl'),
        leadsPath: path.join(tmpDir, 'leads.jsonl'),
        consentOptions: { ledgerPath: path.join(tmpDir, 'consent.jsonl'), globalSuppressionPath: path.join(tmpDir, 'none.json') },
        queueOptions: { queuePath: path.join(tmpDir, 'queue.jsonl'), eventsPath: path.join(tmpDir, 'events.jsonl') },
        mongoAdapter
      });

      assert.strictEqual(svc.getStorageMode(), 'mongodb');

      // 1. Lead import & list (MongoDB)
      await svc.importLeadsAsync({
        tenantId: 'tenant-1',
        leads: [
          { name: 'R1', contactKey: '919811111111', channel: 'whatsapp', consentGranted: true, consentSource: 'web' },
          { name: 'R2', contactKey: '919822222222', channel: 'whatsapp', consentGranted: false }
        ]
      });
      const leadsT1 = await svc.listLeadsAsync('tenant-1', 'whatsapp');
      assert.strictEqual(leadsT1.length, 2);
      assert.strictEqual(leadsT1.filter(l => l.eligible).length, 1);
      assert.strictEqual((await svc.listLeadsAsync('tenant-2')).length, 0);

      // 2. Campaign CRUD & lifecycle (MongoDB)
      const camp = await svc.createCampaignAsync({
        tenantId: 'tenant-1', name: 'Runtime Mongo WA', objective: 'Leads', channel: 'whatsapp', dryRun: true
      });
      assert.strictEqual(await mongoAdapter.models.MarketingCampaign.countDocuments({ campaignId: camp.campaignId }), 1);
      assert.strictEqual(await svc.getCampaignAsync(camp.campaignId, 'tenant-2'), null);

      await svc.transitionCampaignAsync(camp.campaignId, { tenantId: 'tenant-1', nextStatus: 'Approval' });
      await svc.transitionCampaignAsync(camp.campaignId, { tenantId: 'tenant-1', nextStatus: 'Scheduled' });

      // 3. Schedule & Run Queue + Analytics + Dashboard Summary (MongoDB)
      const qRes = await svc.scheduleCampaignJobsAsync(camp.campaignId, {
        tenantId: 'tenant-1',
        recipients: ['919811111111', '919822222222', '919811111111'], // dup ignored
        templateName: 'garuda_welcome'
      });
      assert.strictEqual(qRes.filter(j => !j.deduplicated).length, 2);
      assert.strictEqual(qRes[2].deduplicated, true);

      const runRes = await svc.runCampaignQueue({ tenantId: 'tenant-1', campaignId: camp.campaignId });
      assert.strictEqual(runRes.campaign.status, 'Completed');
      assert.strictEqual(runRes.analytics.simulated, 1);
      assert.strictEqual(runRes.analytics.suppressed, 1);

      const dash = await svc.getDashboardSummaryAsync('tenant-1');
      assert.strictEqual(dash.storageMode, 'mongodb');
      assert.strictEqual(dash.campaignsTotal, 1);
      assert.ok(dash.deliveryEventsCount >= 4);

      // 4. Startup recovery in MongoDB mode
      const rec = await svc.recoverOnStartupAsync({ tenantId: 'tenant-1', staleMs: 60000 });
      assert.strictEqual(rec.storageMode, 'mongodb');
      assert.strictEqual(rec.recoveredCount, 0);

      // 5. Disconnect -> Safe JSONL fallback
      await conn.dropDatabase();
      await conn.close();
      assert.strictEqual(svc.getStorageMode(), 'jsonl_fallback');

      const fbCamp = await svc.createCampaignAsync({
        tenantId: 'tenant-1', name: 'Fallback Camp', objective: 'Test', channel: 'email', dryRun: true
      });
      assert.strictEqual(fbCamp.status, 'Draft');
      assert.strictEqual((await svc.getDashboardSummaryAsync('tenant-1')).storageMode, 'jsonl_fallback');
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
