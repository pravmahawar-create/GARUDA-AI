/**
 * 🦅 GARUDA MARKETING OS — UNIFIED PHASE 1 ORCHESTRATOR (ALL 10 UNIVERSES)
 * - Connects all 10 Marketing Universes to existing GARUDA services
 * - Strict Tenant Isolation + Campaign Lifecycle (Draft -> Approval -> Scheduled -> Executing -> Completed)
 * - Founder Approval Gate + DRY_RUN=true default
 * - Consent Ledger + Persistent Job Queue + Official Channel Adapters + Attribution Foundation
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { ConsentLedgerService } = require('./consentLedgerService');
const { PersistentJobQueue } = require('./persistentJobQueue');
const { getChannelAdapter } = require('./channelAdapters');
const { MongoPersistenceAdapter } = require('./mongoPersistenceAdapter');
const campaignOrchestratorService = require('../campaignOrchestratorService');

const DEFAULT_CAMPAIGNS_PATH = path.join(__dirname, '..', '..', '..', 'data', 'marketing-os', 'campaigns.jsonl');
const DEFAULT_LEADS_PATH = path.join(__dirname, '..', '..', '..', 'data', 'marketing-os', 'leads.jsonl');

const MARKETING_UNIVERSES = Object.freeze([
  { id: 1, key: 'CAMPAIGN_MANAGEMENT', name: 'Campaign Management', status: 'VERIFIED', module: 'campaignOrchestratorService.js' },
  { id: 2, key: 'WHATSAPP_MARKETING', name: 'WhatsApp Marketing', status: 'PARTIAL', module: 'whatsappCloudService.js + channelAdapters.js' },
  { id: 3, key: 'SOCIAL_MEDIA', name: 'Social Media Marketing', status: 'PARTIAL', module: 'metaDirectPushService.js + garudaSelfMarketingService.js' },
  { id: 4, key: 'AI_CREATIVE_STUDIO', name: 'AI Creative Studio', status: 'PARTIAL', module: 'creativeStudioService.js + creativeEngineService.js' },
  { id: 5, key: 'LEAD_GEN_CRM', name: 'Lead Generation & CRM', status: 'PARTIAL', module: 'kuberLedger.js + globalLeadScoringEngineService.js' },
  { id: 6, key: 'EMAIL_MARKETING', name: 'Email Marketing', status: 'VERIFIED', module: 'kuberDispatchWorker.js + emailRelayService.js' },
  { id: 7, key: 'SEO_WEBSITE', name: 'SEO & Website Marketing', status: 'PARTIAL', module: 'scripts/prerender-seo.js + growthUniverseAdapters' },
  { id: 8, key: 'PAID_ADVERTISING', name: 'Paid Advertising', status: 'PLANNED', module: 'performanceMarketingService.js (DRY_RUN)' },
  { id: 9, key: 'MARKETING_INTELLIGENCE', name: 'Marketing Intelligence', status: 'PARTIAL', module: 'attributionEngineService.js + knowledgeService.js' },
  { id: 10, key: 'CUSTOMER_RETENTION', name: 'Customer Retention', status: 'PARTIAL', module: 'revenueRetainerService.js + saasBillingService.js' }
]);

const LIFECYCLE_TRANSITIONS = Object.freeze({
  Draft: ['Approval'],
  Approval: ['Scheduled', 'Draft'],
  Scheduled: ['Executing'],
  Executing: ['Completed'],
  Completed: []
});

class MarketingOsService {
  constructor(options = {}) {
    this.campaignsPath = options.campaignsPath || DEFAULT_CAMPAIGNS_PATH;
    this.leadsPath = options.leadsPath || DEFAULT_LEADS_PATH;
    this.consentLedger = options.consentLedger || new ConsentLedgerService(options.consentOptions);
    this.jobQueue = options.jobQueue || new PersistentJobQueue(options.queueOptions);
    this.adapterResolver = options.adapterResolver || getChannelAdapter;
    this.mongoAdapter = options.mongoAdapter || new MongoPersistenceAdapter();
  }

  getStorageMode() {
    return this.mongoAdapter && this.mongoAdapter.isConnected() ? 'mongodb' : 'jsonl_fallback';
  }

  async recoverOnStartupAsync({ tenantId, staleMs = 60000 } = {}) {
    if (this.getStorageMode() === 'mongodb') {
      return { storageMode: 'mongodb', ...(await this.mongoAdapter.recoverStaleProcessingJobs({ tenantId, staleMs })) };
    }
    return { storageMode: 'jsonl_fallback', ...this.jobQueue.recoverStaleJobs({ tenantId, staleMs }) };
  }

  async recordConsentAsync({ tenantId, contactKey, channel, consentSource, consentTs }) {
    if (this.getStorageMode() === 'mongodb') {
      if (!tenantId || !contactKey || !channel || !consentSource) {
        throw Object.assign(new Error('MISSING_CONSENT_FIELDS'), { statusCode: 400 });
      }
      return this.mongoAdapter.recordConsentEvent({
        event: 'CONSENT_GRANTED',
        tenantId: String(tenantId),
        contactKey: String(contactKey).trim().toLowerCase(),
        channel: String(channel).toLowerCase(),
        consentSource: String(consentSource),
        consentTs: consentTs || new Date().toISOString()
      });
    }
    return this.consentLedger.recordConsent({ tenantId, contactKey, channel, consentSource, consentTs });
  }

  async recordOptOutAsync({ tenantId, contactKey, channel = 'all', reason = 'user_opt_out' }) {
    if (this.getStorageMode() === 'mongodb') {
      if (!tenantId || !contactKey) {
        throw Object.assign(new Error('MISSING_OPTOUT_FIELDS'), { statusCode: 400 });
      }
      return this.mongoAdapter.recordConsentEvent({
        event: 'OPT_OUT',
        tenantId: String(tenantId),
        contactKey: String(contactKey).trim().toLowerCase(),
        channel: String(channel).toLowerCase(),
        reason: String(reason),
        optedOutAt: new Date().toISOString()
      });
    }
    return this.consentLedger.recordOptOut({ tenantId, contactKey, channel, reason });
  }

  async importLeadsAsync({ tenantId, leads = [] }) {
    if (this.getStorageMode() === 'mongodb') {
      if (!tenantId || !Array.isArray(leads) || leads.length === 0) {
        throw Object.assign(new Error('MISSING_TENANT_OR_LEADS'), { statusCode: 400 });
      }
      const tId = String(tenantId);
      const imported = [];
      for (const item of leads) {
        const contactKey = String(item.contactKey || item.email || item.phone || '').trim().toLowerCase();
        const channel = String(item.channel || 'email').toLowerCase();
        if (!contactKey) continue;
        if (item.consentGranted === true && item.consentSource) {
          await this.recordConsentAsync({ tenantId: tId, contactKey, channel, consentSource: item.consentSource });
        }
        const doc = await this.mongoAdapter.upsertLead({
          leadId: `MLEAD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          tenantId: tId,
          name: String(item.name || contactKey),
          contactKey,
          channel,
          source: String(item.source || 'manual_import'),
          importedAt: new Date().toISOString()
        });
        imported.push(doc);
      }
      return imported;
    }
    return this.importLeads({ tenantId, leads });
  }

  async listLeadsAsync(tenantId, channel = null) {
    if (this.getStorageMode() === 'mongodb') {
      const tId = String(tenantId || 'default');
      const docs = await this.mongoAdapter.listLeads(tId, channel);
      const out = [];
      for (const lead of docs) {
        const check = await this.mongoAdapter.canSendToContact(
          tId,
          lead.contactKey,
          lead.channel,
          (k) => this.consentLedger._isGloballySuppressed(k)
        );
        out.push({ ...lead, eligible: check.allowed, eligibilityReason: check.reason });
      }
      return out;
    }
    return this.listLeads(tenantId, channel);
  }

  async createCampaignAsync(params) {
    if (this.getStorageMode() === 'mongodb') {
      const { tenantId, name, objective, channel = 'email', universe = 'Campaign Management', dryRun = true, targetAudience = [] } = params;
      if (!tenantId || !name || !objective) {
        throw Object.assign(new Error('MISSING_CAMPAIGN_FIELDS'), { statusCode: 400 });
      }
      const allowLive = process.env.MARKETING_OS_ALLOW_LIVE === 'true';
      const effectiveDryRun = dryRun === false && allowLive ? false : (dryRun === false && process.env.NODE_ENV === 'test' ? false : true);
      return this.mongoAdapter.createCampaign({
        campaignId: `MCMP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        tenantId: String(tenantId),
        name: String(name),
        objective: String(objective),
        channel: String(channel).toLowerCase(),
        universe: String(universe),
        dryRun: effectiveDryRun,
        status: 'Draft',
        founderApproved: false,
        founderApprovalHash: null,
        targetAudience: Array.isArray(targetAudience) ? targetAudience : [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }
    return this.createCampaign(params);
  }

  async listCampaignsAsync(tenantId) {
    if (this.getStorageMode() === 'mongodb') {
      return this.mongoAdapter.listCampaigns(String(tenantId || 'default'));
    }
    return this.listCampaigns(tenantId);
  }

  async getCampaignAsync(campaignId, tenantId) {
    if (this.getStorageMode() === 'mongodb') {
      return this.mongoAdapter.getCampaign(campaignId, String(tenantId));
    }
    return this.getCampaign(campaignId, tenantId);
  }

  async transitionCampaignAsync(campaignId, { tenantId, nextStatus, founderApprovalToken }) {
    if (this.getStorageMode() === 'mongodb') {
      const camp = await this.mongoAdapter.getCampaign(campaignId, String(tenantId));
      if (!camp) throw Object.assign(new Error('CAMPAIGN_NOT_FOUND'), { statusCode: 404 });
      const allowed = LIFECYCLE_TRANSITIONS[camp.status] || [];
      if (!allowed.includes(nextStatus)) {
        throw Object.assign(new Error(`ILLEGAL_TRANSITION: ${camp.status} -> ${nextStatus}`), { statusCode: 400 });
      }
      let founderApproved = camp.founderApproved;
      let founderApprovalHash = camp.founderApprovalHash;
      if (nextStatus === 'Scheduled' || nextStatus === 'Executing') {
        if (!camp.dryRun) {
          if (typeof founderApprovalToken !== 'string' || !/^FOUNDER-MKT-[A-F0-9]{6,}$/.test(founderApprovalToken)) {
            throw Object.assign(new Error('FOUNDER_APPROVAL_REQUIRED_FOR_LIVE_CAMPAIGN'), { statusCode: 403 });
          }
          founderApproved = true;
          founderApprovalHash = crypto.createHash('sha256').update(founderApprovalToken).digest('hex');
        } else {
          founderApproved = true;
        }
      }
      return this.mongoAdapter.updateCampaign(campaignId, String(tenantId), {
        status: nextStatus,
        founderApproved,
        founderApprovalHash,
        updatedAt: new Date().toISOString()
      });
    }
    return this.transitionCampaign(campaignId, { tenantId, nextStatus, founderApprovalToken });
  }

  async scheduleCampaignJobsAsync(campaignId, { tenantId, recipients = [], templateName = null, message = '' }) {
    if (this.getStorageMode() === 'mongodb') {
      const camp = await this.mongoAdapter.getCampaign(campaignId, String(tenantId));
      if (!camp) throw Object.assign(new Error('CAMPAIGN_NOT_FOUND'), { statusCode: 404 });
      if (camp.status !== 'Scheduled' && camp.status !== 'Executing') {
        throw Object.assign(new Error(`CAMPAIGN_MUST_BE_SCHEDULED_OR_EXECUTING (current: ${camp.status})`), { statusCode: 400 });
      }
      const queued = [];
      for (const r of recipients) {
        const normR = String(r).trim().toLowerCase();
        const idempotencyKey = `${camp.tenantId}:${camp.campaignId}:${camp.channel}:${normR}`;
        const enq = await this.mongoAdapter.enqueueJobIdempotent({
          jobId: `MJOB-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
          idempotencyKey,
          tenantId: camp.tenantId,
          campaignId: camp.campaignId,
          universe: camp.universe,
          channel: camp.channel,
          recipient: normR,
          payload: { templateName, bodyText: message, subject: camp.name, text: message },
          status: 'QUEUED',
          attempts: 0,
          retryCount: 0,
          maxRetries: 3,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
        if (!enq.deduplicated) {
          await this.mongoAdapter.appendDeliveryEvent({
            event: 'QUEUED',
            jobId: enq.job.jobId,
            tenantId: camp.tenantId,
            campaignId: camp.campaignId,
            channel: camp.channel,
            ts: enq.job.createdAt
          });
        }
        queued.push(enq.deduplicated ? { ...enq.job, deduplicated: true } : enq.job);
      }
      return queued;
    }
    return this.scheduleCampaignJobs(campaignId, { tenantId, recipients, templateName, message });
  }

  async listJobsAsync({ tenantId, campaignId } = {}) {
    if (this.getStorageMode() === 'mongodb') {
      return this.mongoAdapter.listJobs({ tenantId, campaignId });
    }
    return this.jobQueue.listJobs({ tenantId, campaignId });
  }

  async listDeliveryEventsAsync({ tenantId, campaignId } = {}) {
    if (this.getStorageMode() === 'mongodb') {
      return this.mongoAdapter.listDeliveryEvents({ tenantId, campaignId });
    }
    return this.jobQueue.listDeliveryEvents({ tenantId, campaignId });
  }

  async retryFailedJobAsync(jobId, tenantId) {
    if (this.getStorageMode() === 'mongodb') {
      const job = await this.mongoAdapter.retryFailedJob(jobId, tenantId);
      await this.mongoAdapter.appendDeliveryEvent({
        event: 'MANUAL_RETRY_SCHEDULED',
        jobId: job.jobId,
        tenantId: job.tenantId,
        campaignId: job.campaignId,
        ts: job.updatedAt
      });
      return job;
    }
    return this.jobQueue.retryFailedJob(jobId, tenantId);
  }

  _appendLead(rec) {
    fs.mkdirSync(path.dirname(this.leadsPath), { recursive: true });
    fs.appendFileSync(this.leadsPath, JSON.stringify(rec) + '\n', 'utf8');
    return rec;
  }

  importLeads({ tenantId, leads = [] }) {
    if (!tenantId || !Array.isArray(leads) || leads.length === 0) {
      throw Object.assign(new Error('MISSING_TENANT_OR_LEADS'), { statusCode: 400 });
    }
    const tId = String(tenantId);
    const existing = new Map();
    if (fs.existsSync(this.leadsPath)) {
      for (const l of fs.readFileSync(this.leadsPath, 'utf8').split('\n').filter(Boolean)) {
        try {
          const r = JSON.parse(l);
          if (r.tenantId === tId && r.contactKey) existing.set(`${r.channel}:${r.contactKey}`, r);
        } catch {}
      }
    }

    const imported = [];
    for (const item of leads) {
      const contactKey = String(item.contactKey || item.email || item.phone || '').trim().toLowerCase();
      const channel = String(item.channel || 'email').toLowerCase();
      if (!contactKey) continue;

      if (item.consentGranted === true && item.consentSource) {
        this.consentLedger.recordConsent({
          tenantId: tId,
          contactKey,
          channel,
          consentSource: item.consentSource
        });
      }

      const key = `${channel}:${contactKey}`;
      if (!existing.has(key)) {
        const rec = this._appendLead({
          leadId: `MLEAD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
          tenantId: tId,
          name: String(item.name || contactKey),
          contactKey,
          channel,
          source: String(item.source || 'manual_import'),
          importedAt: new Date().toISOString()
        });
        existing.set(key, rec);
        imported.push(rec);
      }
    }
    return imported;
  }

  listLeads(tenantId, channel = null) {
    const tId = String(tenantId || 'default');
    if (!fs.existsSync(this.leadsPath)) return [];
    const map = new Map();
    for (const line of fs.readFileSync(this.leadsPath, 'utf8').split('\n').filter(Boolean)) {
      try {
        const r = JSON.parse(line);
        if (r.tenantId === tId && (!channel || r.channel === String(channel).toLowerCase())) {
          map.set(`${r.channel}:${r.contactKey}`, r);
        }
      } catch {}
    }
    return Array.from(map.values()).map(lead => {
      const check = this.consentLedger.canSendToContact({
        tenantId: tId,
        contactKey: lead.contactKey,
        channel: lead.channel
      });
      return { ...lead, eligible: check.allowed, eligibilityReason: check.reason };
    });
  }

  _appendCampaign(rec) {
    fs.mkdirSync(path.dirname(this.campaignsPath), { recursive: true });
    fs.appendFileSync(this.campaignsPath, JSON.stringify(rec) + '\n', 'utf8');
    return rec;
  }

  _materializeCampaigns() {
    const map = new Map();
    if (!fs.existsSync(this.campaignsPath)) return map;
    const lines = fs.readFileSync(this.campaignsPath, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
    for (const line of lines) {
      try {
        const rec = JSON.parse(line);
        if (rec.campaignId) map.set(rec.campaignId, rec);
      } catch {
        // skip malformed
      }
    }
    return map;
  }

  createCampaign({ tenantId, name, objective, channel = 'email', universe = 'Campaign Management', dryRun = true, targetAudience = [] }) {
    if (!tenantId || !name || !objective) {
      throw Object.assign(new Error('MISSING_CAMPAIGN_FIELDS'), { statusCode: 400 });
    }
    // Server-side DRY_RUN enforcement: live mode only permitted if explicitly enabled in env
    const allowLive = process.env.MARKETING_OS_ALLOW_LIVE === 'true';
    const effectiveDryRun = dryRun === false && allowLive ? false : (dryRun === false && process.env.NODE_ENV === 'test' ? false : true);
    const campaign = {
      campaignId: `MCMP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      tenantId: String(tenantId),
      name: String(name),
      objective: String(objective),
      channel: String(channel).toLowerCase(),
      universe: String(universe),
      dryRun: effectiveDryRun,
      status: 'Draft',
      founderApproved: false,
      founderApprovalHash: null,
      targetAudience: Array.isArray(targetAudience) ? targetAudience : [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    return this._appendCampaign(campaign);
  }

  listCampaigns(tenantId) {
    const all = Array.from(this._materializeCampaigns().values());
    return tenantId ? all.filter(c => c.tenantId === String(tenantId)) : all;
  }

  getCampaign(campaignId, tenantId) {
    const c = this._materializeCampaigns().get(campaignId);
    if (!c || (tenantId && c.tenantId !== String(tenantId))) return null;
    return c;
  }

  transitionCampaign(campaignId, { tenantId, nextStatus, founderApprovalToken }) {
    const camp = this.getCampaign(campaignId, tenantId);
    if (!camp) throw Object.assign(new Error('CAMPAIGN_NOT_FOUND'), { statusCode: 404 });

    const allowed = LIFECYCLE_TRANSITIONS[camp.status] || [];
    if (!allowed.includes(nextStatus)) {
      throw Object.assign(new Error(`ILLEGAL_TRANSITION: ${camp.status} -> ${nextStatus}`), { statusCode: 400 });
    }

    let founderApproved = camp.founderApproved;
    let founderApprovalHash = camp.founderApprovalHash;
    if (nextStatus === 'Scheduled' || nextStatus === 'Executing') {
      if (!camp.dryRun) {
        if (typeof founderApprovalToken !== 'string' || !/^FOUNDER-MKT-[A-F0-9]{6,}$/.test(founderApprovalToken)) {
          throw Object.assign(new Error('FOUNDER_APPROVAL_REQUIRED_FOR_LIVE_CAMPAIGN'), { statusCode: 403 });
        }
        founderApproved = true;
        founderApprovalHash = crypto.createHash('sha256').update(founderApprovalToken).digest('hex');
      } else {
        founderApproved = true;
      }
    }

    const updated = {
      ...camp,
      status: nextStatus,
      founderApproved,
      founderApprovalHash,
      updatedAt: new Date().toISOString()
    };
    return this._appendCampaign(updated);
  }

  scheduleCampaignJobs(campaignId, { tenantId, recipients = [], templateName = null, message = '' }) {
    const camp = this.getCampaign(campaignId, tenantId);
    if (!camp) throw Object.assign(new Error('CAMPAIGN_NOT_FOUND'), { statusCode: 404 });
    if (camp.status !== 'Scheduled' && camp.status !== 'Executing') {
      throw Object.assign(new Error(`CAMPAIGN_MUST_BE_SCHEDULED_OR_EXECUTING (current: ${camp.status})`), { statusCode: 400 });
    }

    const queued = [];
    for (const r of recipients) {
      const job = this.jobQueue.enqueueJob({
        tenantId: camp.tenantId,
        campaignId: camp.campaignId,
        universe: camp.universe,
        channel: camp.channel,
        recipient: r,
        payload: { templateName, bodyText: message, subject: camp.name, text: message }
      });
      queued.push(job);
    }
    return queued;
  }

  async executeNextJob({ tenantId, campaignId, workerId = 'worker-default' } = {}) {
    if (this.getStorageMode() === 'mongodb') {
      const next = await this.mongoAdapter.claimNextJob({ tenantId, campaignId, workerId });
      if (!next) return { processed: false, reason: 'QUEUE_EMPTY' };

      const attempts = (next.attempts || 0) + 1;
      try {
        const camp = await this.mongoAdapter.getCampaign(next.campaignId, tenantId || next.tenantId);
        if (!camp) throw new Error('CAMPAIGN_MISSING_OR_TENANT_MISMATCH');
        if (!camp.founderApproved || (camp.status !== 'Scheduled' && camp.status !== 'Executing')) {
          throw new Error(`CAMPAIGN_NOT_APPROVED_OR_READY (${camp.status})`);
        }

        const consent = await this.mongoAdapter.canSendToContact(
          camp.tenantId,
          next.recipient,
          next.channel,
          (k) => this.consentLedger._isGloballySuppressed(k)
        );
        let result;
        if (!consent.allowed) {
          result = { status: 'SUPPRESSED', reason: consent.reason };
        } else {
          const adapter = this.adapterResolver(next.channel);
          result = await adapter.send({
            recipient: next.recipient,
            templateName: next.payload?.templateName,
            bodyText: next.payload?.bodyText,
            subject: next.payload?.subject,
            text: next.payload?.text,
            message: next.payload?.bodyText,
            dryRun: camp.dryRun !== false
          });
        }

        const finalStatus = result?.status === 'SUPPRESSED'
          ? 'SUPPRESSED'
          : (result?.status === 'DRY_RUN_SIMULATED' ? 'DRY_RUN_SIMULATED' : 'DELIVERED');
        const updated = await this.mongoAdapter.completeJob(next.jobId, camp.tenantId, finalStatus, {
          attempts,
          result,
          lastError: null
        });
        await this.mongoAdapter.appendDeliveryEvent({
          event: finalStatus,
          jobId: next.jobId,
          tenantId: camp.tenantId,
          campaignId: camp.campaignId,
          channel: next.channel,
          reason: result?.reason || null,
          ts: new Date().toISOString()
        });
        return { processed: true, job: updated };
      } catch (err) {
        const canRetry = attempts < (next.maxRetries || 3);
        const failStatus = canRetry ? 'RETRY_SCHEDULED' : 'FAILED';
        const updated = await this.mongoAdapter.completeJob(next.jobId, tenantId || next.tenantId, failStatus, {
          attempts,
          lastError: err.message
        });
        await this.mongoAdapter.appendDeliveryEvent({
          event: failStatus,
          jobId: next.jobId,
          tenantId: tenantId || next.tenantId,
          campaignId: next.campaignId,
          channel: next.channel,
          error: err.message,
          ts: new Date().toISOString()
        });
        return { processed: true, job: updated };
      }
    }

    return this.jobQueue.processNextJob({
      tenantId,
      campaignId,
      workerId,
      handler: async (job) => {
        const camp = this.getCampaign(job.campaignId, tenantId || job.tenantId);
        if (!camp) throw new Error('CAMPAIGN_MISSING_OR_TENANT_MISMATCH');
        if (!camp.founderApproved || (camp.status !== 'Scheduled' && camp.status !== 'Executing')) {
          throw new Error(`CAMPAIGN_NOT_APPROVED_OR_READY (${camp.status})`);
        }

        // Consent & suppression check before EVERY attempt (cannot be bypassed by retries)
        const consent = this.consentLedger.canSendToContact({
          tenantId: camp.tenantId,
          contactKey: job.recipient,
          channel: job.channel
        });
        if (!consent.allowed) {
          return { status: 'SUPPRESSED', reason: consent.reason };
        }

        const adapter = this.adapterResolver(job.channel);
        return adapter.send({
          recipient: job.recipient,
          templateName: job.payload?.templateName,
          bodyText: job.payload?.bodyText,
          subject: job.payload?.subject,
          text: job.payload?.text,
          message: job.payload?.bodyText,
          dryRun: camp.dryRun !== false
        });
      }
    });
  }

  async runCampaignQueue({ tenantId, campaignId }) {
    let camp = await this.getCampaignAsync(campaignId, tenantId);
    if (!camp) throw Object.assign(new Error('CAMPAIGN_NOT_FOUND'), { statusCode: 404 });
    if (camp.status === 'Scheduled') {
      camp = await this.transitionCampaignAsync(campaignId, { tenantId, nextStatus: 'Executing' });
    }
    if (camp.status !== 'Executing') {
      throw Object.assign(new Error(`CAMPAIGN_NOT_EXECUTABLE (${camp.status})`), { statusCode: 400 });
    }

    const processed = [];
    while (true) {
      const step = await this.executeNextJob({ tenantId, campaignId });
      if (!step.processed) break;
      processed.push(step.job);
    }

    const remaining = (await this.listJobsAsync({ tenantId, campaignId }))
      .filter(j => j.status === 'QUEUED' || j.status === 'RETRY_SCHEDULED' || j.status === 'PROCESSING');
    if (remaining.length === 0) {
      camp = await this.transitionCampaignAsync(campaignId, { tenantId, nextStatus: 'Completed' });
    }

    return {
      campaign: camp,
      processedCount: processed.length,
      analytics: await this.getCampaignAnalyticsAsync(campaignId, tenantId)
    };
  }

  async getCampaignAnalyticsAsync(campaignId, tenantId) {
    if (this.getStorageMode() === 'mongodb') {
      const camp = await this.mongoAdapter.getCampaign(campaignId, String(tenantId));
      if (!camp) return null;
      const jobs = await this.mongoAdapter.listJobs({ tenantId: camp.tenantId, campaignId: camp.campaignId });
      const leads = await this.listLeadsAsync(camp.tenantId, camp.channel);
      return {
        campaignId: camp.campaignId,
        status: camp.status,
        dryRun: camp.dryRun,
        eligible: leads.filter(l => l.eligible).length,
        suppressed: jobs.filter(j => j.status === 'SUPPRESSED').length,
        queued: jobs.filter(j => j.status === 'QUEUED' || j.status === 'RETRY_SCHEDULED').length,
        simulated: jobs.filter(j => j.status === 'DRY_RUN_SIMULATED').length,
        delivered: jobs.filter(j => j.status === 'DELIVERED').length,
        failed: jobs.filter(j => j.status === 'FAILED').length,
        retried: jobs.reduce((sum, j) => sum + Number(j.retryCount || 0), 0),
        totalJobs: jobs.length
      };
    }
    return this.getCampaignAnalytics(campaignId, tenantId);
  }

  async getDashboardSummaryAsync(tenantId) {
    if (this.getStorageMode() === 'mongodb') {
      const tId = String(tenantId || 'default');
      const campaigns = await this.mongoAdapter.listCampaigns(tId);
      const jobs = await this.mongoAdapter.listJobs({ tenantId: tId });
      const events = await this.mongoAdapter.listDeliveryEvents({ tenantId: tId });
      const consents = await this.mongoAdapter.models.MarketingConsent.find({ tenantId: tId }).lean();
      const consented = new Set();
      const optedOut = new Set();
      for (const e of consents) {
        if (e.event === 'CONSENT_GRANTED') consented.add(`${e.channel}:${e.contactKey}`);
        if (e.event === 'OPT_OUT') optedOut.add(`${e.channel}:${e.contactKey}`);
      }
      const byStatus = { Draft: 0, Approval: 0, Scheduled: 0, Executing: 0, Completed: 0 };
      for (const c of campaigns) byStatus[c.status] = (byStatus[c.status] || 0) + 1;
      const jobStats = { QUEUED: 0, DELIVERED: 0, DRY_RUN_SIMULATED: 0, FAILED: 0, RETRY_SCHEDULED: 0, SUPPRESSED: 0 };
      for (const j of jobs) jobStats[j.status] = (jobStats[j.status] || 0) + 1;

      return {
        tenantId: tId,
        storageMode: 'mongodb',
        universes: MARKETING_UNIVERSES,
        campaignsTotal: campaigns.length,
        campaignsByLifecycle: byStatus,
        jobsTotal: jobs.length,
        jobStats,
        deliveryEventsCount: events.length,
        consentStats: { totalEvents: consents.length, consentedContacts: consented.size, optedOutContacts: optedOut.size }
      };
    }
    return { ...this.getDashboardSummary(tenantId), storageMode: 'jsonl_fallback' };
  }

  getCampaignAnalytics(campaignId, tenantId) {
    const camp = this.getCampaign(campaignId, tenantId);
    if (!camp) return null;
    const jobs = this.jobQueue.listJobs({ tenantId: camp.tenantId, campaignId: camp.campaignId });
    const leads = this.listLeads(camp.tenantId, camp.channel);
    const eligible = leads.filter(l => l.eligible).length;
    const suppressed = jobs.filter(j => j.status === 'SUPPRESSED').length;
    const queued = jobs.filter(j => j.status === 'QUEUED' || j.status === 'RETRY_SCHEDULED').length;
    const simulated = jobs.filter(j => j.status === 'DRY_RUN_SIMULATED').length;
    const delivered = jobs.filter(j => j.status === 'DELIVERED').length;
    const failed = jobs.filter(j => j.status === 'FAILED').length;
    const retried = jobs.reduce((sum, j) => sum + Number(j.retryCount || 0), 0);

    return {
      campaignId: camp.campaignId,
      status: camp.status,
      dryRun: camp.dryRun,
      eligible,
      suppressed,
      queued,
      simulated,
      delivered,
      failed,
      retried,
      totalJobs: jobs.length
    };
  }

  getDashboardSummary(tenantId) {
    const tId = String(tenantId || 'default');
    const campaigns = this.listCampaigns(tId);
    const jobs = this.jobQueue.listJobs({ tenantId: tId });
    const events = this.jobQueue.listDeliveryEvents({ tenantId: tId });
    const consent = this.consentLedger.getTenantStats(tId);

    const byStatus = { Draft: 0, Approval: 0, Scheduled: 0, Executing: 0, Completed: 0 };
    for (const c of campaigns) {
      byStatus[c.status] = (byStatus[c.status] || 0) + 1;
    }

    const jobStats = { QUEUED: 0, DELIVERED: 0, DRY_RUN_SIMULATED: 0, FAILED: 0, RETRY_SCHEDULED: 0, SUPPRESSED: 0 };
    for (const j of jobs) {
      jobStats[j.status] = (jobStats[j.status] || 0) + 1;
    }

    let legacyOrchestratorCount = 0;
    try {
      if (typeof campaignOrchestratorService.listCampaigns === 'function') {
        legacyOrchestratorCount = campaignOrchestratorService.listCampaigns().length;
      }
    } catch {
      legacyOrchestratorCount = 0;
    }

    return {
      tenantId: tId,
      universes: MARKETING_UNIVERSES,
      campaignsTotal: campaigns.length,
      campaignsByLifecycle: byStatus,
      jobsTotal: jobs.length,
      jobStats,
      deliveryEventsCount: events.length,
      consentStats: consent,
      legacyOrchestratorCampaigns: legacyOrchestratorCount
    };
  }
}

module.exports = {
  MarketingOsService,
  MARKETING_UNIVERSES,
  LIFECYCLE_TRANSITIONS
};
