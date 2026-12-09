/**
 * 🦅 GARUDA MARKETING OS — FOUNDER SALES COCKPIT & CONVERSION PIPELINE (GM-008)
 * Pipeline:
 *   Prospect -> Qualified -> Proposal_Draft -> Founder_Approval -> Outreach -> Reply ->
 *   Negotiation -> Customer_Acceptance -> Invoice -> Payment_Verification -> Actual_Revenue
 *
 * Strict Governance:
 * - Zero fabricated prospects, testimonials, case studies, or revenue.
 * - All external outreach gated behind explicit Founder approval + DRY_RUN=true default.
 * - Actual collected revenue counts ONLY verified payments (never simulated/expected).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_PIPELINE_PATH = path.join(__dirname, '..', '..', '..', 'data', 'marketing-os', 'sales-pipeline.jsonl');
const GLOBAL_SUPPRESSION_PATH = path.join(__dirname, '..', '..', '..', 'data', 'radar', 'suppression_list.json');
const HOT10_PATH = path.join(__dirname, '..', '..', '..', 'data', 'leads', 'kuber_hot10_verified_deals.json');
const HOT20_PATH = path.join(__dirname, '..', '..', '..', 'data', 'leads', 'kuber_hot20_verified_deals.json');

const CITY_JURISDICTION = Object.freeze({
  miami: 'US',
  london: 'UK',
  toronto: 'CA',
  vancouver: 'CA'
});

function inferJurisdiction(city) {
  return CITY_JURISDICTION[String(city || '').trim().toLowerCase()] || 'UNKNOWN';
}

function getJurisdictionRuleNote(jurisdiction) {
  if (jurisdiction === 'US') return 'US CAN-SPAM: requires truthful subject, physical postal address, opt-out & lawful B2B basis';
  if (jurisdiction === 'CA') return 'Canada CASL: requires express consent or documented conspicuous-publication B2B basis + postal address + unsubscribe';
  if (jurisdiction === 'UK') return 'UK PECR/GDPR: requires corporate subscriber LIA documentation + sender identity + opt-out';
  return 'Requires documented explicit opt-in consent or verified lawful basis';
}

const COMMERCIAL_OFFERS = Object.freeze([
  {
    id: 'AI_AGENT_DEV',
    name: 'AI Agent Development',
    scope: '24/7 AI Receptionist, Lead Qualifier & Workflow Agent',
    priceInr: 25000,
    deliveryDays: 7
  },
  {
    id: 'BUSINESS_AUTOMATION',
    name: 'Business Automation',
    scope: 'Web Speed, Lead Capture, Booking & Automated Billing Integration',
    priceInr: 15000,
    deliveryDays: 7
  },
  {
    id: 'SAAS_MVP_DEV',
    name: 'SaaS / MVP Development',
    scope: 'Production Web App, Auth, Multi-Tenant DB & Payment Portal MVP',
    priceInr: 45000,
    deliveryDays: 14
  }
]);

const CONVERSION_STAGES = Object.freeze([
  'Prospect',
  'Qualified',
  'Proposal_Draft',
  'Founder_Approval',
  'Outreach',
  'Reply',
  'Negotiation',
  'Customer_Acceptance',
  'Invoice',
  'Payment_Verification',
  'Actual_Revenue'
]);

const NEXT_STAGE_MAP = Object.freeze({
  Prospect: ['Qualified'],
  Qualified: ['Proposal_Draft'],
  Proposal_Draft: ['Founder_Approval'],
  Founder_Approval: ['Outreach'],
  Outreach: ['Reply'],
  Reply: ['Negotiation', 'Customer_Acceptance'],
  Negotiation: ['Customer_Acceptance'],
  Customer_Acceptance: ['Invoice'],
  Invoice: ['Payment_Verification'],
  Payment_Verification: ['Actual_Revenue'],
  Actual_Revenue: [],
  Rejected: []
});

class FounderSalesCockpitService {
  constructor(options = {}) {
    this.pipelinePath = options.pipelinePath || DEFAULT_PIPELINE_PATH;
    this.globalSuppressionPath = options.globalSuppressionPath || GLOBAL_SUPPRESSION_PATH;
    this.hot10Path = options.hot10Path || HOT10_PATH;
    this.hot20Path = options.hot20Path || HOT20_PATH;
  }

  _isGloballySuppressed(email) {
    try {
      if (!email || !fs.existsSync(this.globalSuppressionPath)) return false;
      const norm = String(email).trim().toLowerCase();
      const list = JSON.parse(fs.readFileSync(this.globalSuppressionPath, 'utf8'));
      return Array.isArray(list) && list.some(x => String(x?.email || x || '').trim().toLowerCase() === norm);
    } catch {
      return false;
    }
  }

  evaluateOutreachCompliance(prospect) {
    const jurisdiction = inferJurisdiction(prospect.city);
    const ruleNote = getJurisdictionRuleNote(jurisdiction);
    const email = prospect.publishedEmail || '';
    const hasEmail = Boolean(email && prospect.mxValid);
    const suppressed = Boolean(prospect.optedOut) || this._isGloballySuppressed(email);
    const hasLawfulBasis = Boolean(prospect.lawfulBasis && prospect.lawfulBasisEvidence);
    const hasSenderAndUnsub = Boolean(
      prospect.proposal?.emailDraft?.body?.includes('praveen@garudaos.in') &&
      prospect.proposal?.emailDraft?.body?.toLowerCase().includes('opt out')
    );

    const blockers = [];
    if (!hasEmail) blockers.push('NO_MX_VERIFIED_EMAIL');
    if (suppressed) blockers.push('OPTED_OUT_OR_SUPPRESSED');
    if (!hasLawfulBasis) blockers.push('MISSING_CONSENT_OR_LAWFUL_BASIS');
    if (prospect.proposal && !hasSenderAndUnsub) blockers.push('MISSING_SENDER_OR_UNSUBSCRIBE');

    return {
      legallyEligible: blockers.length === 0,
      jurisdiction,
      ruleNote,
      blockers,
      lawfulBasis: prospect.lawfulBasis || null,
      lawfulBasisEvidence: prospect.lawfulBasisEvidence || null
    };
  }

  _append(rec) {
    fs.mkdirSync(path.dirname(this.pipelinePath), { recursive: true });
    fs.appendFileSync(this.pipelinePath, JSON.stringify(rec) + '\n', 'utf8');
    return rec;
  }

  _materialize(tenantId) {
    const map = new Map();
    if (!fs.existsSync(this.pipelinePath)) return map;
    const lines = fs.readFileSync(this.pipelinePath, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
    for (const l of lines) {
      try {
        const r = JSON.parse(l);
        if (r.prospectId && (!tenantId || r.tenantId === String(tenantId))) {
          map.set(r.prospectId, r);
        }
      } catch {}
    }
    return map;
  }

  _loadRealProspectFiles() {
    const results = [];
    for (const [srcName, filePath] of [['kuber_hot20_verified_deals.json', this.hot20Path], ['kuber_hot10_verified_deals.json', this.hot10Path]]) {
      if (!fs.existsSync(filePath)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
        const arr = Array.isArray(raw) ? raw : (raw.leads || raw.deals || []);
        for (const item of arr) {
          const company = item.company || item.businessName || item.name || item.domain;
          const website = item.website || item.url || (item.domain ? `https://${item.domain}` : null);
          if (!company) continue;
          results.push({
            company: String(company),
            city: item.city || null,
            website,
            publishedEmail: item.publishedEmail || item.email || null,
            mxValid: Boolean(item.mxValid),
            loadMs: Number.isFinite(item.loadMs) ? item.loadMs : null,
            problems: Array.isArray(item.problems) ? item.problems : (item.problem ? [item.problem] : []),
            source: srcName
          });
        }
      } catch {}
    }
    return results;
  }

  scoreProspect(p) {
    let score = 0;
    const evidence = [];
    let validWebsite = false;
    let siteHost = '';
    if (p.website) {
      try {
        const u = new URL(p.website);
        siteHost = u.hostname.replace(/^www\./, '').toLowerCase();
        validWebsite = true;
        score += 20;
        evidence.push(`Website: ${p.website}${u.protocol === 'http:' ? ' (HTTP only, no HTTPS)' : ''}`);
      } catch {
        evidence.push(`Invalid website URL: ${p.website}`);
      }
    }

    const hasProblems = Array.isArray(p.problems) && p.problems.length > 0;
    if (hasProblems) {
      score += Math.min(35, 20 + p.problems.length * 10);
      evidence.push(`Observed need: ${p.problems.slice(0, 2).join('; ')}`);
    } else {
      evidence.push('No verified technical problem recorded');
    }

    if (p.loadMs && p.loadMs > 2000) {
      score += 15;
      evidence.push(`Slow load: ${p.loadMs}ms`);
    } else if (p.loadMs) {
      evidence.push(`Fast load: ${p.loadMs}ms`);
    }

    let bestChannel = 'none';
    if (p.publishedEmail && p.mxValid) {
      const emailDomain = String(p.publishedEmail).split('@')[1]?.toLowerCase() || '';
      const isFreeMail = /^(gmail|yahoo|outlook|hotmail)\.com$/.test(emailDomain);
      const domainMatch = siteHost && emailDomain === siteHost;
      if (domainMatch) {
        score += 25;
        evidence.push(`Domain-matched email (${p.publishedEmail}, MX valid)`);
      } else if (!isFreeMail) {
        score += 18;
        evidence.push(`Published corporate email (${p.publishedEmail}, different domain from ${siteHost}, MX valid)`);
      } else {
        score += 12;
        evidence.push(`Published freemail (${p.publishedEmail}, MX valid)`);
      }
      bestChannel = 'email';
    } else {
      evidence.push('No MX-verified published email');
    }

    const qualified = validWebsite && hasProblems && bestChannel === 'email' && score >= 60;
    const offer = (p.problems && p.problems.some(x => /ai|chat|booking|lead/i.test(String(x))))
      ? COMMERCIAL_OFFERS[0]
      : COMMERCIAL_OFFERS[1];

    return {
      score: Math.min(100, score),
      qualified,
      bestChannel,
      whatsappStatus: 'BLOCKED_NO_OPT_IN_CONSENT',
      evidence,
      recommendedOffer: offer
    };
  }

  discoverAndQualifyProspects({ tenantId = 'default', customProspects = null } = {}) {
    const tId = String(tenantId);
    const existing = this._materialize(tId);
    const existingByCompany = new Set(Array.from(existing.values()).map(x => x.company.toLowerCase()));
    const sourceList = Array.isArray(customProspects) ? customProspects : this._loadRealProspectFiles();

    const added = [];
    for (const raw of sourceList) {
      if (!raw.company || existingByCompany.has(raw.company.toLowerCase())) continue;
      const scoring = this.scoreProspect(raw);
      const stage = scoring.qualified ? 'Qualified' : 'Rejected';
      const rec = this._append({
        prospectId: `PROS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        tenantId: tId,
        company: raw.company,
        city: raw.city || null,
        jurisdiction: inferJurisdiction(raw.city),
        website: raw.website || null,
        publishedEmail: raw.publishedEmail || null,
        mxValid: Boolean(raw.mxValid),
        loadMs: raw.loadMs ?? null,
        problems: raw.problems || [],
        source: raw.source || 'public_discovery',
        lawfulBasis: raw.lawfulBasis || null,
        lawfulBasisEvidence: raw.lawfulBasisEvidence || null,
        optedOut: Boolean(raw.optedOut),
        score: scoring.score,
        bestChannel: scoring.bestChannel,
        whatsappStatus: scoring.whatsappStatus,
        qualificationEvidence: scoring.evidence,
        recommendedOffer: scoring.recommendedOffer,
        stage,
        approvalStatus: stage === 'Rejected' ? 'REJECTED' : 'PENDING_REVIEW',
        rejectionReason: stage === 'Rejected' ? 'INSUFFICIENT_VERIFIED_EVIDENCE_OR_CHANNEL' : null,
        founderApproved: false,
        proposal: null,
        outreachStatus: 'NOT_SENT',
        invoiceId: null,
        invoiceAmountInr: scoring.recommendedOffer.priceInr,
        paymentVerified: false,
        collectedRevenueInr: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
      existingByCompany.add(raw.company.toLowerCase());
      added.push(rec);
    }

    return Array.from(this._materialize(tId).values()).sort((a, b) => b.score - a.score);
  }

  generateProposalDraft(prospectId, { tenantId = 'default' } = {}) {
    const map = this._materialize(tenantId);
    const p = map.get(prospectId);
    if (!p) throw Object.assign(new Error('PROSPECT_NOT_FOUND'), { statusCode: 404 });
    if (p.stage !== 'Qualified' && p.stage !== 'Proposal_Draft') {
      throw Object.assign(new Error(`PROSPECT_NOT_QUALIFIED (current: ${p.stage})`), { statusCode: 400 });
    }

    const offer = p.recommendedOffer || COMMERCIAL_OFFERS[1];
    const cityTag = p.city ? ` (${p.city})` : '';
    const isSlow = p.loadMs && p.loadMs > 2000;
    const deliverables = offer.id === 'BUSINESS_AUTOMATION'
      ? `Asset & render optimization to reduce ${p.loadMs || 'page'}ms load time + instant lead capture form`
      : `24/7 website inquiry assistant + structured appointment/lead capture routed to your clinic inbox`;
    const measurableOutcome = isSlow
      ? `Measurable outcome: faster initial page load from ${p.loadMs}ms and zero missed form inquiries`
      : `Measurable outcome: 24/7 capture of after-hours patient inquiries with zero manual copy-paste`;

    const proposal = {
      offerId: offer.id,
      offerName: offer.name,
      priceInr: offer.priceInr,
      proposedForeignNote: 'Note for Founder: foreign clinic (US/CA/UK) — confirm INR or USD pricing before send',
      deliveryDays: offer.deliveryDays,
      deliverables,
      measurableOutcome,
      bestChannel: p.bestChannel || 'email',
      seoLandingRef: `https://www.garudaos.in/chat?ref=${encodeURIComponent(p.prospectId)}`,
      emailDraft: {
        to: p.publishedEmail,
        subject: `${p.company}${cityTag}: ${isSlow ? `${p.loadMs}ms page load` : 'after-hours lead capture'} fix`,
        body: [
          `Hi ${p.company} Team,`,
          `We checked ${p.website || p.company}${cityTag} and observed: ${(p.problems || []).join(' & ') || p.qualificationEvidence[0]}.`,
          `Deliverables (${offer.deliveryDays} days): ${deliverables}.`,
          `${measurableOutcome}. Fixed price: Rs ${offer.priceInr}.`,
          `If useful, reply YES for a 10-minute walkthrough.`,
          `---`,
          `GARUDA OS | praveen@garudaos.in | https://www.garudaos.in`,
          `To opt out of future emails, reply STOP or Unsubscribe.`
        ].join('\n')
      },
      whatsappDraft: {
        status: 'BLOCKED_NO_OPT_IN_CONSENT',
        requiresOptInConsent: true,
        requiresApprovedTemplate: true,
        requiresLiveFounderGate: true,
        text: null
      },
      generatedAt: new Date().toISOString()
    };

    const updated = {
      ...p,
      stage: 'Proposal_Draft',
      approvalStatus: 'AWAITING_FOUNDER_APPROVAL',
      proposal,
      updatedAt: new Date().toISOString()
    };
    updated.compliance = this.evaluateOutreachCompliance(updated);
    return this._append(updated);
  }

  approveIndividualProspect(prospectId, { tenantId = 'default', founderApprovalToken } = {}) {
    return this.advanceStage(prospectId, { tenantId, nextStage: 'Founder_Approval', founderApprovalToken });
  }

  rejectIndividualProspect(prospectId, { tenantId = 'default', reason = 'FOUNDER_REJECTED' } = {}) {
    const map = this._materialize(tenantId);
    const p = map.get(prospectId);
    if (!p) throw Object.assign(new Error('PROSPECT_NOT_FOUND'), { statusCode: 404 });
    return this._append({
      ...p,
      stage: 'Rejected',
      approvalStatus: 'REJECTED',
      founderApproved: false,
      rejectionReason: String(reason),
      updatedAt: new Date().toISOString()
    });
  }

  dispatchApprovedOutreach(prospectId, { tenantId = 'default', dryRun = true } = {}) {
    const map = this._materialize(tenantId);
    const p = map.get(prospectId);
    if (!p) throw Object.assign(new Error('PROSPECT_NOT_FOUND'), { statusCode: 404 });
    if (p.stage !== 'Founder_Approval' || !p.founderApproved) {
      throw Object.assign(new Error('OUTREACH_REQUIRES_INDIVIDUAL_FOUNDER_APPROVAL'), { statusCode: 403 });
    }
    const compliance = this.evaluateOutreachCompliance(p);
    if (!compliance.legallyEligible) {
      throw Object.assign(new Error(`OUTREACH_COMPLIANCE_BLOCKED: ${compliance.blockers.join(', ')}`), { statusCode: 403 });
    }
    const effectiveDryRun = dryRun === false && process.env.MARKETING_OS_ALLOW_LIVE === 'true' ? false : true;
    const outreachStatus = effectiveDryRun ? 'DRY_RUN_SIMULATED' : 'SENT_LIVE';
    return this._append({
      ...p,
      stage: 'Outreach',
      outreachStatus,
      outreachDryRun: effectiveDryRun,
      outreachDispatchedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    });
  }

  advanceStage(prospectId, { tenantId = 'default', nextStage, founderApprovalToken, invoiceId, paymentVerified = false, collectedInr = 0 } = {}) {
    const map = this._materialize(tenantId);
    const p = map.get(prospectId);
    if (!p) throw Object.assign(new Error('PROSPECT_NOT_FOUND'), { statusCode: 404 });

    const allowed = NEXT_STAGE_MAP[p.stage] || [];
    if (!allowed.includes(nextStage)) {
      throw Object.assign(new Error(`ILLEGAL_CONVERSION_TRANSITION: ${p.stage} -> ${nextStage}`), { statusCode: 400 });
    }

    let founderApproved = p.founderApproved;
    let approvalStatus = p.approvalStatus;
    if (nextStage === 'Founder_Approval') {
      if (typeof founderApprovalToken !== 'string' || !/^FOUNDER-SALE-[A-F0-9]{6,}$/.test(founderApprovalToken)) {
        throw Object.assign(new Error('FOUNDER_APPROVAL_TOKEN_REQUIRED'), { statusCode: 403 });
      }
      founderApproved = true;
      approvalStatus = 'APPROVED';
    }

    if (nextStage === 'Outreach' && !founderApproved) {
      throw Object.assign(new Error('OUTREACH_REQUIRES_FOUNDER_APPROVAL'), { statusCode: 403 });
    }

    let invId = p.invoiceId;
    if (nextStage === 'Invoice') {
      invId = invoiceId || `INV-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    }

    let verifiedPaid = p.paymentVerified;
    let collected = p.collectedRevenueInr;
    if (nextStage === 'Payment_Verification' || nextStage === 'Actual_Revenue') {
      if (paymentVerified === true && Number(collectedInr) > 0) {
        verifiedPaid = true;
        collected = Number(collectedInr);
      } else if (nextStage === 'Actual_Revenue' && !verifiedPaid) {
        throw Object.assign(new Error('PAYMENT_NOT_VERIFIED_CANNOT_RECORD_REVENUE'), { statusCode: 400 });
      }
    }

    return this._append({
      ...p,
      stage: nextStage,
      founderApproved,
      approvalStatus,
      invoiceId: invId,
      paymentVerified: verifiedPaid,
      collectedRevenueInr: collected,
      updatedAt: new Date().toISOString()
    });
  }

  listProspects(tenantId = 'default') {
    return Array.from(this._materialize(tenantId).values())
      .map(p => ({ ...p, compliance: p.compliance || this.evaluateOutreachCompliance(p) }))
      .sort((a, b) => b.score - a.score);
  }

  getSalesCockpitMetrics(tenantId = 'default') {
    const list = this.listProspects(tenantId);
    const stageIdx = (s) => CONVERSION_STAGES.indexOf(s);

    const prospectsQualified = list.filter(p => p.stage !== 'Rejected' && stageIdx(p.stage) >= stageIdx('Qualified')).length;
    const legallyEligibleContacts = list.filter(p => p.compliance?.legallyEligible).length;
    const founderApprovedProposals = list.filter(p => p.founderApproved === true).length;
    const proposalsGenerated = list.filter(p => Boolean(p.proposal)).length;
    const messagesActuallySent = list.filter(p => p.outreachStatus === 'SENT_LIVE').length;
    const repliesReceived = list.filter(p => stageIdx(p.stage) >= stageIdx('Reply')).length;
    const customerAcceptances = list.filter(p => stageIdx(p.stage) >= stageIdx('Customer_Acceptance')).length;
    const invoicesIssued = list.filter(p => Boolean(p.invoiceId)).length;
    const paymentsVerified = list.filter(p => p.paymentVerified === true).length;
    const actualCollectedRevenueInr = Number(
      list.filter(p => p.paymentVerified === true).reduce((s, p) => s + Number(p.collectedRevenueInr || 0), 0).toFixed(2)
    );

    return {
      tenantId: String(tenantId),
      offers: COMMERCIAL_OFFERS,
      totalProspects: list.length,
      prospectsQualified,
      qualifiedProspects: prospectsQualified,
      legallyEligibleContacts,
      founderApprovedProposals,
      proposalsGenerated,
      messagesActuallySent,
      proposalsSent: messagesActuallySent,
      repliesReceived,
      customerAcceptances,
      customersAcquired: customerAcceptances,
      invoicesIssued,
      paymentsVerified,
      paymentsActuallyVerified: paymentsVerified,
      actualCollectedRevenueInr
    };
  }
}

module.exports = {
  FounderSalesCockpitService,
  COMMERCIAL_OFFERS,
  CONVERSION_STAGES
};
