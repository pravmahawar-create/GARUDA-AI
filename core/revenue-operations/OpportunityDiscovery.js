/**
 * 🦅 GARUDA OS — REVENUE OPERATIONS: OPPORTUNITY & QUALIFICATION
 * Empirical Lead Scoring, Duplicate Deduplication & Buyer Viability
 * Spec: GARUDA Autonomous Intelligence Transformation Section 5
 */

const fs = require("fs");
const path = require("path");

class OpportunityDiscovery {
  constructor(options = {}) {
    this.leadsPath = options.leadsPath || path.resolve(__dirname, "../../data/leads.json");
  }

  discoverOpportunities() {
    if (!fs.existsSync(this.leadsPath)) return [];
    try {
      const data = JSON.parse(fs.readFileSync(this.leadsPath, "utf8"));
      return Array.isArray(data) ? data : (data.leads || []);
    } catch (_) {
      return [];
    }
  }

  isDuplicate(prospectId, existingList = []) {
    return existingList.some(p => p.id === prospectId || p.email === prospectId);
  }
}

class LeadQualificationEngine {
  qualifyOpportunity(lead) {
    if (!lead) {
      return { qualified: false, score: 0, reason: "NULL_LEAD" };
    }

    let score = 0;
    const checks = [];

    // 1. Clear business presence
    const hasCompany = Boolean(lead.company || lead.businessName);
    checks.push({ check: "HAS_COMPANY", pass: hasCompany });
    if (hasCompany) score += 30;

    // 2. Verified contact channel
    const hasContact = Boolean(lead.email || lead.website || lead.phone);
    checks.push({ check: "HAS_CONTACT", pass: hasContact });
    if (hasContact) score += 30;

    // 3. Documented pain point (Account freeze, latency, lead drop)
    const hasPainPoint = Boolean(lead.painPoint || lead.bleedPoints || lead.requirement);
    checks.push({ check: "HAS_PAIN_POINT", pass: hasPainPoint });
    if (hasPainPoint) score += 40;

    return {
      qualified: score >= 60,
      qualificationScore: score,
      leadId: lead.id || lead.businessName,
      checks,
      verdict: score >= 60 ? "QUALIFIED" : "UNQUALIFIED"
    };
  }
}

module.exports = {
  OpportunityDiscovery,
  LeadQualificationEngine
};
