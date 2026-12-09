/**
 * 🦅 GARUDA MARKETING OS — PERSISTENT JOB QUEUE & DELIVERY EVENT TRACKER
 * Append-only JSONL persistence so jobs & delivery events survive restarts.
 * Supports retry controls (maxRetries), failure tracking, and per-tenant isolation.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_QUEUE_PATH = path.join(__dirname, '..', '..', '..', 'data', 'marketing-os', 'job-queue.jsonl');
const DEFAULT_EVENTS_PATH = path.join(__dirname, '..', '..', '..', 'data', 'marketing-os', 'delivery-events.jsonl');

class PersistentJobQueue {
  constructor(options = {}) {
    this.queuePath = options.queuePath || DEFAULT_QUEUE_PATH;
    this.eventsPath = options.eventsPath || DEFAULT_EVENTS_PATH;
    this.activeClaims = new Set();
  }

  claimNextJob({ tenantId, campaignId, workerId = 'worker-default' } = {}) {
    const jobs = this.listJobs({ tenantId, campaignId });
    const next = jobs.find(j => (j.status === 'QUEUED' || j.status === 'RETRY_SCHEDULED') && !this.activeClaims.has(j.jobId));
    if (!next) return null;
    this.activeClaims.add(next.jobId);
    const claimed = {
      ...next,
      status: 'PROCESSING',
      lockedBy: workerId,
      lockedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this._append(this.queuePath, claimed);
    return claimed;
  }

  recoverStaleJobs({ tenantId, staleMs = 60000 } = {}) {
    const nowMs = Date.now();
    const jobs = this.listJobs({ tenantId });
    let recovered = 0;
    for (const j of jobs) {
      if (j.status === 'PROCESSING') {
        const lockedMs = j.lockedAt ? new Date(j.lockedAt).getTime() : 0;
        if (nowMs - lockedMs >= staleMs) {
          this.activeClaims.delete(j.jobId);
          this._append(this.queuePath, {
            ...j,
            status: 'RETRY_SCHEDULED',
            lockedBy: null,
            lockedAt: null,
            updatedAt: new Date().toISOString()
          });
          recovered++;
        }
      }
    }
    return { recoveredCount: recovered };
  }

  _append(filePath, obj) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.appendFileSync(filePath, JSON.stringify(obj) + '\n', 'utf8');
    return obj;
  }

  _readLines(filePath) {
    if (!fs.existsSync(filePath)) return [];
    return fs.readFileSync(filePath, 'utf8')
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch { return null; } })
      .filter(Boolean);
  }

  _materializeJobs() {
    const map = new Map();
    for (const rec of this._readLines(this.queuePath)) {
      if (rec.jobId) map.set(rec.jobId, rec);
    }
    return map;
  }

  enqueueJob({ tenantId, campaignId, universe, channel, recipient, payload = {}, maxRetries = 3 }) {
    if (!tenantId || !campaignId || !channel || !recipient) {
      throw new Error('MISSING_JOB_FIELDS');
    }
    const normRecipient = String(recipient).trim().toLowerCase();
    const normChannel = String(channel).toLowerCase();
    const idempotencyKey = `${String(tenantId)}:${String(campaignId)}:${normChannel}:${normRecipient}`;

    const existing = Array.from(this._materializeJobs().values()).find(j => j.idempotencyKey === idempotencyKey);
    if (existing) {
      return { ...existing, deduplicated: true };
    }

    const job = {
      jobId: `MJOB-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
      idempotencyKey,
      tenantId: String(tenantId),
      campaignId: String(campaignId),
      universe: String(universe || 'Campaign Management'),
      channel: normChannel,
      recipient: normRecipient,
      payload,
      status: 'QUEUED',
      attempts: 0,
      retryCount: 0,
      maxRetries: Number(maxRetries),
      lastError: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this._append(this.queuePath, job);
    this._append(this.eventsPath, {
      event: 'QUEUED',
      jobId: job.jobId,
      tenantId: job.tenantId,
      campaignId: job.campaignId,
      channel: job.channel,
      ts: job.createdAt
    });
    return job;
  }

  listJobs({ tenantId, campaignId } = {}) {
    const all = Array.from(this._materializeJobs().values());
    return all.filter(j => {
      if (tenantId && j.tenantId !== String(tenantId)) return false;
      if (campaignId && j.campaignId !== String(campaignId)) return false;
      return true;
    });
  }

  listDeliveryEvents({ tenantId, campaignId } = {}) {
    return this._readLines(this.eventsPath).filter(e => {
      if (tenantId && e.tenantId !== String(tenantId)) return false;
      if (campaignId && e.campaignId !== String(campaignId)) return false;
      return true;
    });
  }

  async processNextJob({ tenantId, campaignId, workerId = 'worker-default', handler }) {
    const next = this.claimNextJob({ tenantId, campaignId, workerId });
    if (!next) return { processed: false, reason: 'QUEUE_EMPTY' };

    const attempts = next.attempts + 1;
    const retryCount = (next.retryCount || 0);
    try {
      const result = await handler(next);
      const finalStatus = result?.status === 'SUPPRESSED'
        ? 'SUPPRESSED'
        : (result?.status === 'DRY_RUN_SIMULATED' ? 'DRY_RUN_SIMULATED' : 'DELIVERED');
      const updated = {
        ...next,
        status: finalStatus,
        attempts,
        retryCount,
        lockedBy: null,
        lockedAt: null,
        result,
        lastError: null,
        updatedAt: new Date().toISOString()
      };
      this._append(this.queuePath, updated);
      this._append(this.eventsPath, {
        event: finalStatus,
        jobId: next.jobId,
        tenantId: next.tenantId,
        campaignId: next.campaignId,
        channel: next.channel,
        reason: result?.reason || null,
        ts: updated.updatedAt
      });
      this.activeClaims.delete(next.jobId);
      return { processed: true, job: updated };
    } catch (err) {
      const canRetry = attempts < next.maxRetries;
      const failStatus = canRetry ? 'RETRY_SCHEDULED' : 'FAILED';
      const updated = {
        ...next,
        status: failStatus,
        attempts,
        retryCount,
        lockedBy: null,
        lockedAt: null,
        lastError: err.message,
        updatedAt: new Date().toISOString()
      };
      this._append(this.queuePath, updated);
      this._append(this.eventsPath, {
        event: failStatus,
        jobId: next.jobId,
        tenantId: next.tenantId,
        campaignId: next.campaignId,
        channel: next.channel,
        error: err.message,
        ts: updated.updatedAt
      });
      this.activeClaims.delete(next.jobId);
      return { processed: true, job: updated };
    }
  }

  retryFailedJob(jobId, tenantId) {
    const job = this._materializeJobs().get(jobId);
    if (!job || (tenantId && job.tenantId !== String(tenantId))) {
      throw new Error('JOB_NOT_FOUND');
    }
    if (job.status !== 'FAILED') {
      throw new Error(`JOB_NOT_FAILED: ${job.status}`);
    }
    const updated = {
      ...job,
      status: 'RETRY_SCHEDULED',
      retryCount: (job.retryCount || 0) + 1,
      maxRetries: job.maxRetries + 1,
      updatedAt: new Date().toISOString()
    };
    this._append(this.queuePath, updated);
    this._append(this.eventsPath, {
      event: 'MANUAL_RETRY_SCHEDULED',
      jobId: job.jobId,
      tenantId: job.tenantId,
      campaignId: job.campaignId,
      ts: updated.updatedAt
    });
    return updated;
  }
}

module.exports = { PersistentJobQueue, DEFAULT_QUEUE_PATH, DEFAULT_EVENTS_PATH };
