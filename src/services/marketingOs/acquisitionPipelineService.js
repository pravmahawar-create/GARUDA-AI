/**
 * 🦅 GARUDA MARKETING OS — 10-UNIVERSE ACQUISITION, CHANNEL READINESS & REVENUE PIPELINE
 * - Connects Lead Discovery -> Qualification -> Consent -> Campaign -> Creative/SEO ->
 *   Approval -> Dispatch (DRY_RUN) -> Delivery Tracking -> Conversion -> Revenue Attribution -> Retention.
 * - Strictly separates actualCollectedRevenueInr from simulatedPipelineRevenueInr.
 * - Paid Advertising remains permanently DISABLED unless explicitly unlocked.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_REVENUE_LEDGER = path.join(__dirname, '..', '..', '..', 'data', 'marketing-os', 'revenue-attribution.jsonl');

const CHANNEL_RATE_LIMITS = Object.freeze({
  whatsapp: { maxPerHour: 30, officialOnly: true, puppeteerExcluded: true },
  email: { maxPerHour: 15, officialOnly: true },
  social: { maxPerHour: 5, officialOnly: true },
  paid_ads: { maxPerHour: 0, enabled: false, reason: 'PAID_ADS_LOCKED_BY_GOVERNANCE' }
});

function getChannelReadiness() {
  const waToken = Boolean(process.env.WHATSAPP_CLOUD_API_TOKEN);
  const waPhoneId = Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID);
  const waTemplates = (process.env.WHATSAPP_APPROVED_TEMPLATES || '')
    .split(',').map(s => s.trim()).filter(Boolean);

  const emailHost = Boolean(process.env.GARUDA_EMAIL_HOST);
  const emailUser = Boolean(process.env.GARUDA_EMAIL_USER);
  const emailPass = Boolean(process.env.GARUDA_EMAIL_PASS);

  const metaToken = Boolean(process.env.META_ACCESS_TOKEN);
  const linkedinId = Boolean(process.env.LINKEDIN_CLIENT_ID);
  const paidAdsLocked = process.env.MARKETING_OS_ALLOW_PAID_ADS !== 'true';

  return {
    dryRunDefault: true,
    allowLiveEnv: process.env.MARKETING_OS_ALLOW_LIVE === 'true',
    whatsapp: {
      status: waToken && waPhoneId && waTemplates.length > 0 ? 'CONFIGURED' : (waToken && waPhoneId ? 'PARTIAL_NO_APPROVED_TEMPLATES' : 'NOT_CONFIGURED'),
      hasToken: waToken,
      hasPhoneId: waPhoneId,
      approvedTemplatesCount: waTemplates.length,
      puppeteerExcluded: true,
      rateLimit: CHANNEL_RATE_LIMITS.whatsapp
    },
    email: {
      status: emailHost && emailUser && emailPass ? 'PARTIAL_DMARC_NONE' : 'NOT_CONFIGURED',
      hasSmtpHost: emailHost,
      hasSmtpCreds: emailUser && emailPass,
      dmarcWarning: 'Upgrade _dmarc.garudaos.in from p=none to p=quarantine before scaling',
      rateLimit: CHANNEL_RATE_LIMITS.email
    },
    social: {
      status: metaToken || linkedinId ? 'PARTIAL_UNPROBED' : 'NOT_CONFIGURED',
      hasMetaToken: metaToken,
      hasLinkedInClient: linkedinId,
      rateLimit: CHANNEL_RATE_LIMITS.social
    },
    paidAds: {
      status: 'DISABLED',
      locked: paidAdsLocked,
      reason: 'PAID_ADS_LOCKED_BY_GOVERNANCE'
    }
  };
}

class AcquisitionPipelineService {
  constructor(marketingOsService, options = {}) {
    this.marketingOs = marketingOsService;
    this.revenueLedgerPath = options.revenueLedgerPath || DEFAULT_REVENUE_LEDGER;
  }

  _appendRevenueEvent(rec) {
    fs.mkdirSync(path.dirname(this.revenueLedgerPath), { recursive: true });
    fs.appendFileSync(this.revenueLedgerPath, JSON.stringify(rec) + '\n', 'utf8');
    return rec;
  }

  _readRevenueEvents(tenantId) {
    if (!fs.existsSync(this.revenueLedgerPath)) return [];
    return fs.readFileSync(this.revenueLedgerPath, 'utf8')
      .split('\n').map(l => l.trim()).filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch { return null; } })
      .filter(r => r && (!tenantId || r.tenantId === String(tenantId)));
  }

  qualifyLead(lead) {
    const score = (lead.consentGranted ? 40 : 0) + (lead.problemObserved ? 35 : 15) + (lead.offerValueInr > 0 ? 25 : 10);
    return {
      ...lead,
      qualified: score >= 60,
      qualificationScore: score,
      seoRefUrl: `https://www.garudaos.in/chat?ref=${encodeURIComponent(lead.contactKey || 'lead')}`
    };
  }

  recordProposalAndRevenue({ tenantId, campaignId, contactKey, proposalAmountInr = 0, accepted = false, paymentStatus = 'PENDING', collectedInr = 0, simulated = true }) {
    if (!tenantId || !campaignId || !contactKey) {
      throw new Error('MISSING_REVENUE_FIELDS');
    }
    const rec = {
      eventId: `MREV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
      tenantId: String(tenantId),
      campaignId: String(campaignId),
      contactKey: String(contactKey).toLowerCase(),
      proposalAmountInr: Number(proposalAmountInr),
      accepted: Boolean(accepted),
      paymentStatus: String(paymentStatus),
      actualCollectedRevenueInr: simulated ? 0 : Number(collectedInr),
      simulatedPipelineRevenueInr: simulated ? Number(proposalAmountInr) : 0,
      retentionEnrolled: Boolean(accepted && !simulated && Number(collectedInr) > 0),
      simulated: Boolean(simulated),
      ts: new Date().toISOString()
    };
    return this._appendRevenueEvent(rec);
  }

  getRevenueSummary(tenantId) {
    const events = this._readRevenueEvents(tenantId);
    const actualCollectedRevenueInr = Number(events.reduce((s, e) => s + Number(e.actualCollectedRevenueInr || 0), 0).toFixed(2));
    const simulatedPipelineRevenueInr = Number(events.reduce((s, e) => s + Number(e.simulatedPipelineRevenueInr || 0), 0).toFixed(2));
    const proposalsSent = events.length;
    const acceptedCount = events.filter(e => e.accepted).length;
    const paidCount = events.filter(e => e.paymentStatus === 'PAID' && !e.simulated).length;
    const retentionEnrolledCount = events.filter(e => e.retentionEnrolled).length;

    return {
      tenantId: String(tenantId),
      proposalsSent,
      acceptedCount,
      paidCount,
      retentionEnrolledCount,
      actualCollectedRevenueInr,
      simulatedPipelineRevenueInr
    };
  }

  /**
   * Executes a complete 10-contact DRY_RUN pilot validating per-channel consent independently,
   * creating campaign + approved template spec, running persistent queue, and recording attribution.
   */
  async runTenContactDryRunPilot({ tenantId = 'pilot-tenant', contacts = null } = {}) {
    const tId = String(tenantId);
    const pilotContacts = contacts || [
      { name: 'OptIn WA 1', contactKey: '919800000101', channel: 'whatsapp', consentGranted: true, consentSource: 'web_optin', problemObserved: 'Slow mobile checkout', offerValueInr: 15000 },
      { name: 'OptIn WA 2', contactKey: '919800000102', channel: 'whatsapp', consentGranted: true, consentSource: 'web_optin', problemObserved: 'Missing booking form', offerValueInr: 18000 },
      { name: 'OptIn WA 3', contactKey: '919800000103', channel: 'whatsapp', consentGranted: true, consentSource: 'inbound_chat', problemObserved: 'Broken SSL redirect', offerValueInr: 20000 },
      { name: 'OptIn WA 4', contactKey: '919800000104', channel: 'whatsapp', consentGranted: true, consentSource: 'qr_scan', problemObserved: 'No UPI prompt', offerValueInr: 15000 },
      { name: 'OptIn WA 5', contactKey: '919800000105', channel: 'whatsapp', consentGranted: true, consentSource: 'web_optin', problemObserved: 'Manual PDF billing', offerValueInr: 22000 },
      { name: 'OptIn WA 6', contactKey: '919800000106', channel: 'whatsapp', consentGranted: true, consentSource: 'web_optin', problemObserved: 'High bounce rate', offerValueInr: 25000 },
      { name: 'NoConsent WA 7', contactKey: '919800000107', channel: 'whatsapp', consentGranted: false, problemObserved: 'Cold list', offerValueInr: 15000 },
      { name: 'NoConsent WA 8', contactKey: '919800000108', channel: 'whatsapp', consentGranted: false, problemObserved: 'Cold list', offerValueInr: 15000 },
      { name: 'OptOut WA 9', contactKey: '919800000109', channel: 'whatsapp', consentGranted: true, consentSource: 'web_optin', optedOut: true, offerValueInr: 15000 },
      { name: 'WrongChannel Email 10', contactKey: 'pilot10@example.com', channel: 'email', consentGranted: true, consentSource: 'web_optin', offerValueInr: 20000 }
    ];

    const qualified = pilotContacts.map(c => this.qualifyLead(c));
    await this.marketingOs.importLeadsAsync({ tenantId: tId, leads: qualified });

    // Record explicit opt-out for #9
    for (const c of qualified) {
      if (c.optedOut) {
        await this.marketingOs.recordOptOutAsync({ tenantId: tId, contactKey: c.contactKey, channel: c.channel, reason: 'pilot_opt_out' });
      }
    }

    const camp = await this.marketingOs.createCampaignAsync({
      tenantId: tId,
      name: 'GM-007 10-Contact Pilot (DRY_RUN)',
      objective: 'Acquire First Customer via 10-Universe Pipeline',
      channel: 'whatsapp',
      universe: 'WhatsApp Marketing',
      dryRun: true
    });
    await this.marketingOs.transitionCampaignAsync(camp.campaignId, { tenantId: tId, nextStatus: 'Approval' });
    await this.marketingOs.transitionCampaignAsync(camp.campaignId, { tenantId: tId, nextStatus: 'Scheduled' });

    const recipients = qualified.map(c => c.contactKey);
    await this.marketingOs.scheduleCampaignJobsAsync(camp.campaignId, {
      tenantId: tId,
      recipients,
      templateName: 'garuda_os_7day_fix_v1',
      message: 'GARUDA OS: 7-day speed & lead capture upgrade (DRY_RUN).'
    });

    const runRes = await this.marketingOs.runCampaignQueue({ tenantId: tId, campaignId: camp.campaignId });
    const jobs = await this.marketingOs.listJobsAsync({ tenantId: tId, campaignId: camp.campaignId });

    // Record simulated pipeline attribution ONLY for simulated contacts (actualCollected = 0)
    for (const j of jobs) {
      if (j.status === 'DRY_RUN_SIMULATED') {
        const src = qualified.find(q => q.contactKey === j.recipient);
        this.recordProposalAndRevenue({
          tenantId: tId,
          campaignId: camp.campaignId,
          contactKey: j.recipient,
          proposalAmountInr: src?.offerValueInr || 15000,
          accepted: false,
          paymentStatus: 'SIMULATED_DRY_RUN',
          collectedInr: 0,
          simulated: true
        });
      }
    }

    const perContactReport = jobs.map(j => ({
      recipient: j.recipient,
      status: j.status,
      reason: j.result?.reason || (j.status === 'DRY_RUN_SIMULATED' ? 'CONSENT_VERIFIED_DRY_RUN' : j.lastError)
    }));

    return {
      campaignId: camp.campaignId,
      campaignStatus: runRes.campaign.status,
      dryRun: true,
      liveSendBlocked: true,
      requiredForLiveSend: 'Set MARKETING_OS_ALLOW_LIVE=true + approved Meta WABA template + FOUNDER-MKT-<HEX> approval token',
      analytics: runRes.analytics,
      revenueSummary: this.getRevenueSummary(tId),
      perContactReport
    };
  }
}

module.exports = {
  AcquisitionPipelineService,
  getChannelReadiness,
  CHANNEL_RATE_LIMITS
};
