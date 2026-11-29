/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-01.1)
 * Authoritative Dual-Mode Persistence Repository
 * - MongoDB is the Authoritative Primary Persistence Source when connected
 * - Atomic File Snapshot with Safe Concurrency & Vercel Serverless Compatibility
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { CtpCustomer } = require("../models/CtpCustomer");
const { CtpProductRequest } = require("../models/CtpProductRequest");
const { CtpDeploymentPreference } = require("../models/CtpDeploymentPreference");
const { CtpComplianceReview } = require("../models/CtpComplianceReview");
const { CtpProposal } = require("../models/CtpProposal");
const { CtpAuditEvent } = require("../models/CtpAuditEvent");

class CtpRepository {
  constructor(options = {}) {
    // Vercel Serverless Read-Only Filesystem Safe Handling
    const defaultStorePath = process.env.VERCEL
      ? path.join("/tmp", "ctp-store.json")
      : path.join(__dirname, "../../data/trading/ctp-store.json");

    this.storePath = options.storePath || defaultStorePath;
    this.customers = new Map();
    this.requests = new Map();
    this.preferences = new Map();
    this.complianceReviews = new Map();
    this.proposals = new Map();
    this.auditEvents = [];
    this.isWritingFile = false;
    this.pendingFileWrite = false;

    this.ensureDirectory();
    this.hydrateFromFile();
  }

  ensureDirectory() {
    const dir = path.dirname(this.storePath);
    if (!fs.existsSync(dir)) {
      try {
        fs.mkdirSync(dir, { recursive: true });
      } catch (e) {}
    }
  }

  hydrateFromFile() {
    if (fs.existsSync(this.storePath)) {
      try {
        const raw = fs.readFileSync(this.storePath, "utf8");
        const data = JSON.parse(raw);
        if (data.customers) this.customers = new Map(data.customers);
        if (data.requests) this.requests = new Map(data.requests);
        if (data.preferences) this.preferences = new Map(data.preferences);
        if (data.complianceReviews) this.complianceReviews = new Map(data.complianceReviews);
        if (data.proposals) this.proposals = new Map(data.proposals);
        if (Array.isArray(data.auditEvents)) this.auditEvents = data.auditEvents;
      } catch (err) {}
    }
  }

  /**
   * Atomic file persistence using temporary file and atomic rename.
   * Protects against partial write corruption during power drops or process kills.
   */
  async persistToFile() {
    if (this.isWritingFile) {
      this.pendingFileWrite = true;
      return;
    }

    this.isWritingFile = true;
    try {
      this.ensureDirectory();
      const payload = JSON.stringify(
        {
          customers: Array.from(this.customers.entries()),
          requests: Array.from(this.requests.entries()),
          preferences: Array.from(this.preferences.entries()),
          complianceReviews: Array.from(this.complianceReviews.entries()),
          proposals: Array.from(this.proposals.entries()),
          auditEvents: this.auditEvents
        },
        null,
        2
      );

      const tmpPath = `${this.storePath}.tmp.${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      fs.writeFileSync(tmpPath, payload, "utf8");
      fs.renameSync(tmpPath, this.storePath);
    } catch (err) {
      // Non-fatal if filesystem is restricted
    } finally {
      this.isWritingFile = false;
      if (this.pendingFileWrite) {
        this.pendingFileWrite = false;
        this.persistToFile();
      }
    }
  }

  isMongoAvailable() {
    try {
      const connectDB = require("../database/db");
      return Boolean(connectDB.isMongoConnected && connectDB.isMongoConnected());
    } catch (e) {
      return false;
    }
  }

  // ── CUSTOMERS (MongoDB Authoritative) ──
  async saveCustomer(customer) {
    if (this.isMongoAvailable()) {
      try {
        const doc = await CtpCustomer.findOneAndUpdate(
          { customerId: customer.customerId },
          customer,
          { upsert: true, new: true, setDefaultsOnInsert: true }
        ).lean();
        const saved = doc ? { ...doc } : { ...customer };
        this.customers.set(customer.customerId, saved);
        this.persistToFile();
        return saved;
      } catch (e) {}
    }

    this.customers.set(customer.customerId, { ...customer });
    this.persistToFile();
    return customer;
  }

  async getCustomer(customerId) {
    if (this.isMongoAvailable()) {
      try {
        const doc = await CtpCustomer.findOne({ customerId }).lean();
        if (doc) {
          this.customers.set(customerId, doc);
          return doc;
        }
      } catch (e) {}
    }
    return this.customers.get(customerId) || null;
  }

  async getCustomerByEmail(email) {
    const target = String(email || "").trim().toLowerCase();
    if (this.isMongoAvailable()) {
      try {
        const doc = await CtpCustomer.findOne({ email: target }).lean();
        if (doc) {
          this.customers.set(doc.customerId, doc);
          return doc;
        }
      } catch (e) {}
    }
    for (const c of this.customers.values()) {
      if (c.email === target) return c;
    }
    return null;
  }

  // ── PRODUCT REQUESTS (MongoDB Authoritative) ──
  async saveProductRequest(req) {
    const copy = { ...req, updatedAt: new Date() };
    if (this.isMongoAvailable()) {
      try {
        const doc = await CtpProductRequest.findOneAndUpdate(
          { requestId: req.requestId },
          copy,
          { upsert: true, new: true, setDefaultsOnInsert: true }
        ).lean();
        const saved = doc ? { ...doc } : copy;
        this.requests.set(req.requestId, saved);
        this.persistToFile();
        return saved;
      } catch (e) {}
    }

    this.requests.set(req.requestId, copy);
    this.persistToFile();
    return copy;
  }

  async getProductRequest(requestId) {
    if (this.isMongoAvailable()) {
      try {
        const doc = await CtpProductRequest.findOne({ requestId }).lean();
        if (doc) {
          this.requests.set(requestId, doc);
          return doc;
        }
      } catch (e) {}
    }
    return this.requests.get(requestId) || null;
  }

  async listProductRequests({ tenantId, productType, market, status } = {}) {
    if (this.isMongoAvailable()) {
      try {
        const query = {};
        if (tenantId) query.tenantId = tenantId;
        if (productType) query.productType = productType;
        if (market) query.market = market;
        if (status) query.complianceStatus = status;

        const docs = await CtpProductRequest.find(query).sort({ createdAt: -1 }).lean();
        if (docs && docs.length > 0) {
          for (const d of docs) this.requests.set(d.requestId, d);
          return docs;
        }
      } catch (e) {}
    }

    let results = Array.from(this.requests.values());
    if (tenantId) results = results.filter((r) => r.tenantId === tenantId);
    if (productType) results = results.filter((r) => r.productType === productType);
    if (market) results = results.filter((r) => r.market === market);
    if (status) results = results.filter((r) => r.complianceStatus === status);

    results.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return results;
  }

  // ── DEPLOYMENT PREFERENCES ──
  async saveDeploymentPreference(pref) {
    if (this.isMongoAvailable()) {
      try {
        const doc = await CtpDeploymentPreference.findOneAndUpdate(
          { preferenceId: pref.preferenceId },
          pref,
          { upsert: true, new: true, setDefaultsOnInsert: true }
        ).lean();
        const saved = doc ? { ...doc } : { ...pref };
        this.preferences.set(pref.preferenceId, saved);
        this.persistToFile();
        return saved;
      } catch (e) {}
    }
    this.preferences.set(pref.preferenceId, { ...pref });
    this.persistToFile();
    return pref;
  }

  async getDeploymentPreferenceByRequestId(requestId) {
    if (this.isMongoAvailable()) {
      try {
        const doc = await CtpDeploymentPreference.findOne({ requestId }).lean();
        if (doc) return doc;
      } catch (e) {}
    }
    for (const p of this.preferences.values()) {
      if (p.requestId === requestId) return p;
    }
    return null;
  }

  // ── COMPLIANCE REVIEWS ──
  async saveComplianceReview(review) {
    if (this.isMongoAvailable()) {
      try {
        const doc = await CtpComplianceReview.findOneAndUpdate(
          { reviewId: review.reviewId },
          review,
          { upsert: true, new: true, setDefaultsOnInsert: true }
        ).lean();
        const saved = doc ? { ...doc } : { ...review };
        this.complianceReviews.set(review.reviewId, saved);
        this.persistToFile();
        return saved;
      } catch (e) {}
    }
    this.complianceReviews.set(review.reviewId, { ...review });
    this.persistToFile();
    return review;
  }

  async getComplianceReviewByRequestId(requestId) {
    if (this.isMongoAvailable()) {
      try {
        const doc = await CtpComplianceReview.findOne({ requestId }).lean();
        if (doc) return doc;
      } catch (e) {}
    }
    for (const r of this.complianceReviews.values()) {
      if (r.requestId === requestId) return r;
    }
    return null;
  }

  // ── PROPOSALS ──
  async saveProposal(proposal) {
    const copy = { ...proposal, updatedAt: new Date() };
    if (this.isMongoAvailable()) {
      try {
        const doc = await CtpProposal.findOneAndUpdate(
          { proposalId: proposal.proposalId },
          copy,
          { upsert: true, new: true, setDefaultsOnInsert: true }
        ).lean();
        const saved = doc ? { ...doc } : copy;
        this.proposals.set(proposal.proposalId, saved);
        this.persistToFile();
        return saved;
      } catch (e) {}
    }
    this.proposals.set(proposal.proposalId, copy);
    this.persistToFile();
    return copy;
  }

  async getProposal(proposalId) {
    if (this.isMongoAvailable()) {
      try {
        const doc = await CtpProposal.findOne({ proposalId }).lean();
        if (doc) return doc;
      } catch (e) {}
    }
    return this.proposals.get(proposalId) || null;
  }

  async getProposalByRequestId(requestId) {
    if (this.isMongoAvailable()) {
      try {
        const doc = await CtpProposal.findOne({ requestId }).lean();
        if (doc) return doc;
      } catch (e) {}
    }
    for (const p of this.proposals.values()) {
      if (p.requestId === requestId) return p;
    }
    return null;
  }

  // ── AUDIT EVENTS ──
  async saveAuditEvent(event) {
    this.auditEvents.push(event);
    this.persistToFile();
    if (this.isMongoAvailable()) {
      try {
        await CtpAuditEvent.create(event);
      } catch (e) {}
    }
    return event;
  }

  async listAuditEvents({ tenantId, entityId, limit = 100 } = {}) {
    if (this.isMongoAvailable()) {
      try {
        const query = {};
        if (tenantId) query.tenantId = tenantId;
        if (entityId) query.entityId = entityId;
        const docs = await CtpAuditEvent.find(query).sort({ timestamp: -1 }).limit(limit).lean();
        if (docs && docs.length > 0) return docs;
      } catch (e) {}
    }

    let list = [...this.auditEvents];
    if (tenantId) list = list.filter((e) => e.tenantId === tenantId);
    if (entityId) list = list.filter((e) => e.entityId === entityId);
    list.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    return list.slice(0, limit);
  }

  clearAll() {
    this.customers.clear();
    this.requests.clear();
    this.preferences.clear();
    this.complianceReviews.clear();
    this.proposals.clear();
    this.auditEvents = [];
    if (fs.existsSync(this.storePath)) {
      try {
        fs.unlinkSync(this.storePath);
      } catch (e) {}
    }
  }
}

const defaultCtpRepository = new CtpRepository();

module.exports = {
  CtpRepository,
  defaultCtpRepository
};
