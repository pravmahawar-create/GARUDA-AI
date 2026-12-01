/**
 * 🦅 GARUDA OS — REVENUE ORCHESTRATOR
 * Autonomous Pipeline: Discovery -> Qualification -> Proposal -> Founder Gate -> Invoice
 * Spec: GARUDA Autonomous Intelligence Transformation Section 5
 */

const { OpportunityDiscovery, LeadQualificationEngine } = require("./OpportunityDiscovery");
const { ProposalGenerator, InvoiceManager, PaymentReconciliation } = require("./ProposalGenerator");

class RevenueOrchestrator {
  constructor(options = {}) {
    this.discovery = new OpportunityDiscovery(options.discoveryOptions || {});
    this.qualification = new LeadQualificationEngine();
    this.proposal = new ProposalGenerator();
    this.invoice = new InvoiceManager();
    this.recon = new PaymentReconciliation();
    this.pipeline = new Map(); // dealId -> stageData
  }

  processLead(lead) {
    const dealId = `deal_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    
    // 1. Qualify lead
    const qual = this.qualification.qualifyOpportunity(lead);
    if (!qual.qualified) {
      this.pipeline.set(dealId, { dealId, lead, status: "DISQUALIFIED", reason: "Below threshold" });
      return { dealId, status: "DISQUALIFIED", qual };
    }

    // 2. Generate Proposal Brief
    const brief = this.proposal.generateExecutiveBrief({
      prospectName: lead.company || lead.businessName,
      bleedPoints: lead.bleedPoints || ["High-risk dispute cascading freezes", "Conversion latency"],
      architectureSolution: "GARUDA Zero-Custody Master Treasury Firewall with dynamic sub-nodes.",
      commercialModel: lead.commercialModel || "2.0% Per-Transaction SLA + ₹25,000 Pilot Setup"
    });

    const record = {
      dealId,
      lead,
      qualification: qual,
      proposal: brief,
      status: "AWAITING_FOUNDER_APPROVAL",
      createdAt: new Date().toISOString()
    };

    this.pipeline.set(dealId, record);
    return record;
  }

  dispatchOutreach(dealId, founderApprovalToken) {
    const deal = this.pipeline.get(dealId);
    if (!deal) throw new Error(`DEAL_NOT_FOUND: '${dealId}'`);

    if (!founderApprovalToken) {
      return {
        dispatched: false,
        status: "HUMAN_APPROVAL_REQUIRED",
        reason: "MANDATORY_FOUNDER_GATE: Commercial proposals require explicit Founder Praveen Mahawar approval before live transmission."
      };
    }

    deal.status = "OUTREACH_DISPATCHED";
    deal.dispatchedAt = new Date().toISOString();
    return {
      dispatched: true,
      dealId,
      recipient: deal.lead.email || deal.lead.company,
      subject: deal.proposal.subject
    };
  }

  generateInvoiceForDeal(dealId, amountINR) {
    const deal = this.pipeline.get(dealId);
    if (!deal) throw new Error(`DEAL_NOT_FOUND: '${dealId}'`);

    const inv = this.invoice.generateB2BInvoice({
      clientName: deal.lead.company || deal.lead.businessName,
      amountINR
    });

    deal.invoice = inv;
    deal.status = "INVOICE_GENERATED";
    return inv;
  }

  verifyPayment(dealId, webhookPayload, signatureVerified) {
    const deal = this.pipeline.get(dealId);
    if (!deal || !deal.invoice) throw new Error(`INVALID_DEAL_STATE: Deal must have an invoice to verify payment`);

    const reconRes = this.recon.reconcileWebhook({
      expectedAmount: deal.invoice.amountINR,
      webhookPayload,
      signatureVerified
    });

    if (reconRes.reconciled) {
      deal.status = "PAYMENT_SETTLED";
      deal.settlementEvidence = reconRes;
    }

    return reconRes;
  }
}

module.exports = {
  RevenueOrchestrator,
  OpportunityDiscovery,
  LeadQualificationEngine,
  ProposalGenerator,
  InvoiceManager,
  PaymentReconciliation
};
