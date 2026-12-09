/**
 * 🦅 GARUDA MARKETING OS — MONGODB PERSISTENCE ADAPTER (WITH SAFE JSONL MIGRATION & ROLLBACK)
 * - Tenant-scoped queries & indexes
 * - DB-enforced unique constraint on job idempotencyKey
 * - Atomic findOneAndUpdate worker claim lock (prevents concurrent double-execution)
 * - Stale PROCESSING job recovery after process crash/restart
 * - Safe additive JSONL -> MongoDB migration + batch rollback (never deletes JSONL)
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');

function getModels(conn = mongoose) {
  const CampaignSchema = new mongoose.Schema({
    campaignId: { type: String, required: true },
    tenantId: { type: String, required: true, index: true },
    name: String,
    objective: String,
    channel: String,
    universe: String,
    dryRun: { type: Boolean, default: true },
    status: String,
    founderApproved: Boolean,
    founderApprovalHash: String,
    migrationBatchId: String,
    createdAt: String,
    updatedAt: String
  }, { collection: 'marketing_os_campaigns' });
  CampaignSchema.index({ tenantId: 1, campaignId: 1 }, { unique: true });

  const LeadSchema = new mongoose.Schema({
    leadId: String,
    tenantId: { type: String, required: true, index: true },
    name: String,
    contactKey: { type: String, required: true },
    channel: { type: String, required: true },
    source: String,
    migrationBatchId: String,
    importedAt: String
  }, { collection: 'marketing_os_leads' });
  LeadSchema.index({ tenantId: 1, channel: 1, contactKey: 1 }, { unique: true });

  const ConsentSchema = new mongoose.Schema({
    event: String,
    tenantId: { type: String, required: true, index: true },
    contactKey: { type: String, required: true },
    channel: { type: String, required: true },
    consentSource: String,
    reason: String,
    migrationBatchId: String,
    consentTs: String,
    optedOutAt: String
  }, { collection: 'marketing_os_consents' });
  ConsentSchema.index({ tenantId: 1, contactKey: 1, channel: 1 });

  const JobSchema = new mongoose.Schema({
    jobId: { type: String, required: true, unique: true },
    idempotencyKey: { type: String, required: true, unique: true },
    tenantId: { type: String, required: true, index: true },
    campaignId: { type: String, required: true, index: true },
    universe: String,
    channel: String,
    recipient: String,
    payload: mongoose.Schema.Types.Mixed,
    status: { type: String, index: true },
    attempts: { type: Number, default: 0 },
    retryCount: { type: Number, default: 0 },
    maxRetries: { type: Number, default: 3 },
    lockedBy: { type: String, default: null },
    lockedAt: { type: Date, default: null },
    lastError: String,
    result: mongoose.Schema.Types.Mixed,
    migrationBatchId: String,
    createdAt: String,
    updatedAt: String
  }, { collection: 'marketing_os_jobs' });
  JobSchema.index({ tenantId: 1, status: 1, lockedAt: 1 });

  const EventSchema = new mongoose.Schema({
    event: String,
    jobId: String,
    tenantId: { type: String, required: true, index: true },
    campaignId: { type: String, index: true },
    channel: String,
    reason: String,
    error: String,
    migrationBatchId: String,
    ts: String
  }, { collection: 'marketing_os_delivery_events' });
  EventSchema.index({ tenantId: 1, campaignId: 1, ts: -1 });

  return {
    MarketingCampaign: conn.models.MarketingCampaign || conn.model('MarketingCampaign', CampaignSchema),
    MarketingLead: conn.models.MarketingLead || conn.model('MarketingLead', LeadSchema),
    MarketingConsent: conn.models.MarketingConsent || conn.model('MarketingConsent', ConsentSchema),
    MarketingJob: conn.models.MarketingJob || conn.model('MarketingJob', JobSchema),
    MarketingDeliveryEvent: conn.models.MarketingDeliveryEvent || conn.model('MarketingDeliveryEvent', EventSchema)
  };
}

class MongoPersistenceAdapter {
  constructor(options = {}) {
    this.conn = options.connection || mongoose;
    this.models = getModels(this.conn);
  }

  isConnected() {
    return this.conn?.connection?.readyState === 1 || this.conn?.readyState === 1;
  }

  async ensureIndexes() {
    await Promise.all(Object.values(this.models).map(m => m.init()));
  }

  async createCampaign(campaign) {
    const doc = await this.models.MarketingCampaign.create(campaign);
    return doc.toObject();
  }

  async listCampaigns(tenantId) {
    return this.models.MarketingCampaign.find({ tenantId: String(tenantId) }).sort({ createdAt: -1 }).lean();
  }

  async getCampaign(campaignId, tenantId) {
    return this.models.MarketingCampaign.findOne({ campaignId: String(campaignId), tenantId: String(tenantId) }).lean();
  }

  async updateCampaign(campaignId, tenantId, patch) {
    return this.models.MarketingCampaign.findOneAndUpdate(
      { campaignId: String(campaignId), tenantId: String(tenantId) },
      { $set: patch },
      { returnDocument: 'after' }
    ).lean();
  }

  async upsertLead(lead) {
    const res = await this.models.MarketingLead.findOneAndUpdate(
      { tenantId: String(lead.tenantId), channel: String(lead.channel), contactKey: String(lead.contactKey) },
      { $setOnInsert: lead },
      { upsert: true, returnDocument: 'after' }
    ).lean();
    return res;
  }

  async listLeads(tenantId, channel = null) {
    const q = { tenantId: String(tenantId) };
    if (channel) q.channel = String(channel).toLowerCase();
    return this.models.MarketingLead.find(q).lean();
  }

  async recordConsentEvent(entry) {
    const doc = await this.models.MarketingConsent.create(entry);
    return doc.toObject();
  }

  async canSendToContact(tenantId, contactKey, channel, isGloballySuppressedFn) {
    const tId = String(tenantId || '');
    const key = String(contactKey || '').trim().toLowerCase();
    const ch = String(channel || '').toLowerCase();
    if (!tId || !key || !ch) return { allowed: false, reason: 'INVALID_CONSENT_QUERY' };
    if (isGloballySuppressedFn && isGloballySuppressedFn(key)) {
      return { allowed: false, reason: 'GLOBAL_SUPPRESSION_LIST' };
    }
    const entries = await this.models.MarketingConsent.find({ tenantId: tId, contactKey: key }).lean();
    let hasConsent = false;
    let optedOut = false;
    for (const e of entries) {
      if (e.event === 'CONSENT_GRANTED' && (e.channel === ch || e.channel === 'all')) hasConsent = true;
      if (e.event === 'OPT_OUT' && (e.channel === ch || e.channel === 'all')) optedOut = true;
    }
    if (optedOut) return { allowed: false, reason: 'CONTACT_OPTED_OUT' };
    if (!hasConsent) return { allowed: false, reason: 'NO_EXPLICIT_CONSENT' };
    return { allowed: true, reason: 'CONSENT_VERIFIED' };
  }

  async appendDeliveryEvent(evt) {
    const doc = await this.models.MarketingDeliveryEvent.create(evt);
    return doc.toObject();
  }

  async listJobs({ tenantId, campaignId } = {}) {
    const q = { tenantId: String(tenantId) };
    if (campaignId) q.campaignId = String(campaignId);
    return this.models.MarketingJob.find(q).lean();
  }

  async listDeliveryEvents({ tenantId, campaignId } = {}) {
    const q = { tenantId: String(tenantId) };
    if (campaignId) q.campaignId = String(campaignId);
    return this.models.MarketingDeliveryEvent.find(q).sort({ ts: -1 }).lean();
  }

  async retryFailedJob(jobId, tenantId) {
    const job = await this.models.MarketingJob.findOne({ jobId: String(jobId), tenantId: String(tenantId) }).lean();
    if (!job) throw new Error('JOB_NOT_FOUND');
    if (job.status !== 'FAILED') throw new Error(`JOB_NOT_FAILED: ${job.status}`);
    return this.models.MarketingJob.findOneAndUpdate(
      { jobId: String(jobId), tenantId: String(tenantId) },
      {
        $set: {
          status: 'RETRY_SCHEDULED',
          lockedBy: null,
          lockedAt: null,
          updatedAt: new Date().toISOString()
        },
        $inc: { retryCount: 1, maxRetries: 1 }
      },
      { returnDocument: 'after' }
    ).lean();
  }

  async enqueueJobIdempotent(job) {
    try {
      const created = await this.models.MarketingJob.create(job);
      return { deduplicated: false, job: created.toObject() };
    } catch (err) {
      if (err && err.code === 11000) {
        const existing = await this.models.MarketingJob.findOne({
          tenantId: job.tenantId,
          idempotencyKey: job.idempotencyKey
        }).lean();
        return { deduplicated: true, job: existing };
      }
      throw err;
    }
  }

  async claimNextJob({ tenantId, campaignId, workerId, lockTimeoutMs = 60000 }) {
    const staleCutoff = new Date(Date.now() - lockTimeoutMs);
    const query = {
      tenantId: String(tenantId),
      ...(campaignId ? { campaignId: String(campaignId) } : {}),
      $or: [
        { status: { $in: ['QUEUED', 'RETRY_SCHEDULED'] }, lockedAt: null },
        { status: { $in: ['QUEUED', 'RETRY_SCHEDULED'] }, lockedAt: { $lt: staleCutoff } }
      ]
    };
    return this.models.MarketingJob.findOneAndUpdate(
      query,
      { $set: { status: 'PROCESSING', lockedBy: workerId, lockedAt: new Date(), updatedAt: new Date().toISOString() } },
      { new: true, sort: { createdAt: 1 } }
    ).lean();
  }

  async completeJob(jobId, tenantId, status, extra = {}) {
    return this.models.MarketingJob.findOneAndUpdate(
      { jobId, tenantId: String(tenantId) },
      { $set: { status, lockedBy: null, lockedAt: null, updatedAt: new Date().toISOString(), ...extra } },
      { new: true }
    ).lean();
  }

  async recoverStaleProcessingJobs({ tenantId, staleMs = 60000 } = {}) {
    const cutoff = new Date(Date.now() - staleMs);
    const filter = {
      ...(tenantId ? { tenantId: String(tenantId) } : {}),
      status: 'PROCESSING',
      lockedAt: { $lt: cutoff }
    };
    const res = await this.models.MarketingJob.updateMany(filter, {
      $set: { status: 'RETRY_SCHEDULED', lockedBy: null, lockedAt: null, updatedAt: new Date().toISOString() }
    });
    return { recoveredCount: res.modifiedCount || 0 };
  }

  async migrateJsonlToMongo({ dataDir }) {
    const batchId = `MIG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const readJsonl = (file) => {
      const p = path.join(dataDir, file);
      if (!fs.existsSync(p)) return [];
      return fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map(l => {
        try { return JSON.parse(l); } catch { return null; }
      }).filter(Boolean);
    };

    const campaigns = new Map();
    for (const c of readJsonl('campaigns.jsonl')) {
      if (c.campaignId && c.tenantId) campaigns.set(`${c.tenantId}:${c.campaignId}`, c);
    }
    const leads = new Map();
    for (const l of readJsonl('leads.jsonl')) {
      if (l.tenantId && l.contactKey) leads.set(`${l.tenantId}:${l.channel}:${l.contactKey}`, l);
    }
    const jobs = new Map();
    for (const j of readJsonl('job-queue.jsonl')) {
      if (j.jobId && j.tenantId) jobs.set(j.jobId, j);
    }
    const consents = readJsonl('consent-ledger.jsonl');
    const events = readJsonl('delivery-events.jsonl');

    let counts = { campaigns: 0, leads: 0, jobs: 0, consents: 0, events: 0 };

    for (const c of campaigns.values()) {
      await this.models.MarketingCampaign.updateOne(
        { tenantId: c.tenantId, campaignId: c.campaignId },
        { $setOnInsert: { ...c, migrationBatchId: batchId } },
        { upsert: true }
      );
      counts.campaigns++;
    }
    for (const l of leads.values()) {
      await this.models.MarketingLead.updateOne(
        { tenantId: l.tenantId, channel: l.channel, contactKey: l.contactKey },
        { $setOnInsert: { ...l, migrationBatchId: batchId } },
        { upsert: true }
      );
      counts.leads++;
    }
    for (const j of jobs.values()) {
      const idempotencyKey = j.idempotencyKey || `${j.tenantId}:${j.campaignId}:${j.channel}:${j.recipient}`;
      await this.models.MarketingJob.updateOne(
        { idempotencyKey },
        { $setOnInsert: { ...j, idempotencyKey, migrationBatchId: batchId } },
        { upsert: true }
      );
      counts.jobs++;
    }
    if (consents.length > 0) {
      await this.models.MarketingConsent.insertMany(consents.map(x => ({ ...x, migrationBatchId: batchId })));
      counts.consents = consents.length;
    }
    if (events.length > 0) {
      await this.models.MarketingDeliveryEvent.insertMany(events.map(x => ({ ...x, migrationBatchId: batchId })));
      counts.events = events.length;
    }

    return { batchId, migrated: counts, jsonlPreserved: true };
  }

  async rollbackMigrationBatch(batchId) {
    if (!batchId) throw new Error('MISSING_BATCH_ID');
    const results = await Promise.all([
      this.models.MarketingCampaign.deleteMany({ migrationBatchId: batchId }),
      this.models.MarketingLead.deleteMany({ migrationBatchId: batchId }),
      this.models.MarketingJob.deleteMany({ migrationBatchId: batchId }),
      this.models.MarketingConsent.deleteMany({ migrationBatchId: batchId }),
      this.models.MarketingDeliveryEvent.deleteMany({ migrationBatchId: batchId })
    ]);
    return {
      batchId,
      deletedCount: results.reduce((s, r) => s + (r.deletedCount || 0), 0)
    };
  }
}

module.exports = { MongoPersistenceAdapter, getModels };
