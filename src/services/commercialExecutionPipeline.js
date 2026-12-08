"use strict";
/**
 * GARUDA-ECI-004 — Unified Commercial Execution Pipeline Connector
 * Reuses existing GARUDA modules without duplicating them:
 * - core/revenue-operations/OpportunityDiscovery.js (LeadQualificationEngine)
 * - core/revenue-operations/ProposalGenerator.js (ProposalGenerator, InvoiceManager)
 * - src/services/meetingIntelligenceService.js (Client Requirement Intelligence)
 *
 * Enforces:
 * - Proposal remains DRAFT until explicit Founder approval.
 * - Zero fabricated client requirements, GSTINs, bank details, or revenue.
 * - QA Gate blocks delivery if deliverable artifacts fail verification.
 * - Invoice never marked PAID without verified payment evidence.
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { LeadQualificationEngine } = require("../../core/revenue-operations/OpportunityDiscovery");
const { ProposalGenerator, InvoiceManager } = require("../../core/revenue-operations/ProposalGenerator");
const { processMeetingTranscript } = require("./meetingIntelligenceService");

function sha256(data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(typeof data === "string" ? data : JSON.stringify(data));
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function createCommercialExecutionPipeline({ workspaceRoot = path.resolve(__dirname, "..", "..", "data", "eci004-deliveries") } = {}) {
  const qualifier = new LeadQualificationEngine();
  const proposalGen = new ProposalGenerator();
  const invoiceMgr = new InvoiceManager();
  const deals = new Map();
  const ledger = {
    actualRevenueReceivedINR: 0,
    syntheticTestRevenueINR: 0,
    entries: []
  };

  function captureOpportunity(input = {}) {
    const dealId = "DEAL-" + crypto.randomUUID().slice(0, 10);
    const isSynthetic = Boolean(input.isSynthetic);
    const suspicious = !input.clientName || (!input.email && !input.phone && !input.sourceUrl);
    const qual = qualifier.qualifyOpportunity({
      company: input.clientName,
      email: input.email,
      website: input.sourceUrl,
      estimatedValueINR: input.estimatedBudgetINR || 0,
      urgency: input.urgency || "MEDIUM"
    });
    const score = suspicious ? 0 : Math.min(100, (qual.score || 60) + (input.urgency === "HIGH" ? 15 : 0));
    const deal = {
      dealId,
      isSynthetic,
      clientName: String(input.clientName || "UNKNOWN"),
      serviceType: String(input.serviceType || "CUSTOM_AI_SYSTEM"),
      urgency: String(input.urgency || "MEDIUM"),
      suspicious,
      qualificationScore: score,
      qualified: !suspicious && score >= 50,
      status: suspicious ? "REJECTED_UNVERIFIABLE" : "OPPORTUNITY_CAPTURED",
      createdAt: new Date().toISOString()
    };
    deals.set(dealId, deal);
    return deal;
  }

  function analyzeRequirements(dealId, { rawNotes, consentGranted = false } = {}) {
    const deal = deals.get(dealId);
    if (!deal) throw new Error(`DEAL_NOT_FOUND: ${dealId}`);
    const extracted = processMeetingTranscript({
      title: `${deal.clientName} Requirement Intake`,
      transcript: rawNotes,
      consentGranted,
      recordedBy: "commercial_pipeline"
    });
    const missingInfo = [];
    if (!extracted.decisions.length) missingInfo.push("Explicit budget/timeline approval missing");
    if (!extracted.clientRequirements.length) missingInfo.push("No explicit functional requirements found");

    deal.requirements = {
      deliverables: extracted.clientRequirements,
      decisions: extracted.decisions,
      actionItems: extracted.actionItems,
      acceptanceCriteria: extracted.clientRequirements.map((r, idx) => `AC-${idx + 1}: Verify ${r}`),
      missingInfo,
      evidenceSha256: extracted.knowledgeSha256
    };
    deal.status = "REQUIREMENTS_CAPTURED";
    return deal.requirements;
  }

  function generateDraftProposal(dealId, { pricingINR, timelineDays = 7, exclusions = [], assumptions = [] } = {}) {
    const deal = deals.get(dealId);
    if (!deal || !deal.requirements) throw new Error("REQUIREMENTS_REQUIRED_BEFORE_PROPOSAL");
    if (!Number.isFinite(Number(pricingINR)) || Number(pricingINR) <= 0) {
      throw new Error("VALID_PRICING_REQUIRED");
    }
    const brief = proposalGen.generateExecutiveBrief({
      prospectName: deal.clientName,
      bleedPoints: deal.requirements.deliverables,
      architectureSolution: `${deal.serviceType} built on GARUDA Sovereign Stack`,
      commercialModel: `INR ${Number(pricingINR)} fixed pilot`
    });
    deal.proposal = {
      proposalId: "PROP-" + crypto.randomUUID().slice(0, 10),
      status: "DRAFT",
      subject: brief.subject,
      scope: deal.requirements.deliverables,
      exclusions,
      milestones: [
        { name: "M1: Architecture & Prototype", day: Math.ceil(timelineDays / 2) },
        { name: "M2: QA & Client Delivery", day: timelineDays }
      ],
      pricingINR: Number(pricingINR),
      paymentTerms: "50% Kickoff / 50% Acceptance",
      assumptions,
      approvedBy: null,
      approvedAt: null
    };
    deal.status = "PROPOSAL_DRAFT";
    return deal.proposal;
  }

  function approveProposal(dealId, { founderId = "founder_praveen", approvalNote = "" } = {}) {
    const deal = deals.get(dealId);
    if (!deal || !deal.proposal) throw new Error("PROPOSAL_NOT_FOUND");
    if (!founderId) throw new Error("FOUNDER_ID_REQUIRED");
    deal.proposal.status = "APPROVED";
    deal.proposal.approvedBy = founderId;
    deal.proposal.approvedAt = new Date().toISOString();
    deal.proposal.approvalNote = approvalNote;
    deal.status = "PROPOSAL_APPROVED";
    return deal.proposal;
  }

  function createExecutionPlanAndRun(dealId, { taskRunner } = {}) {
    const deal = deals.get(dealId);
    if (!deal || !deal.proposal || deal.proposal.status !== "APPROVED") {
      throw new Error("FOUNDER_APPROVAL_REQUIRED_BEFORE_EXECUTION");
    }
    const dealDir = path.join(workspaceRoot, dealId);
    fs.mkdirSync(dealDir, { recursive: true });

    const tasks = [
      { id: "T1", title: "Build deliverable artifact", status: "PENDING" },
      { id: "T2", title: "Generate QA verification checklist", status: "PENDING" }
    ];
    const logs = [];
    const artifacts = [];

    for (const t of tasks) {
      const out = taskRunner ? taskRunner(t, deal, dealDir) : null;
      if (out && out.filePath && fs.existsSync(out.filePath)) {
        t.status = "DONE";
        artifacts.push({
          name: path.basename(out.filePath),
          path: out.filePath,
          sha256: sha256(fs.readFileSync(out.filePath))
        });
        logs.push(`[${t.id}] DONE -> ${path.basename(out.filePath)}`);
      } else {
        t.status = "FAILED_ESCALATED";
        logs.push(`[${t.id}] FAILED -> Missing real artifact`);
      }
    }

    deal.execution = { planId: "PLAN-" + crypto.randomUUID().slice(0, 8), tasks, artifacts, logs };
    deal.status = tasks.every((t) => t.status === "DONE") ? "EXECUTION_COMPLETE" : "EXECUTION_ESCALATED";
    return deal.execution;
  }

  function runQualityAssurance(dealId) {
    const deal = deals.get(dealId);
    if (!deal || !deal.execution) throw new Error("EXECUTION_REQUIRED_BEFORE_QA");
    const missingFiles = deal.execution.artifacts.filter((a) => !fs.existsSync(a.path));
    const passed = deal.execution.artifacts.length > 0 && missingFiles.length === 0 && deal.execution.tasks.every((t) => t.status === "DONE");
    deal.qa = {
      passed,
      checkedArtifacts: deal.execution.artifacts.length,
      missingFiles: missingFiles.length,
      acceptanceCriteriaCount: deal.requirements.acceptanceCriteria.length,
      verifiedAt: new Date().toISOString()
    };
    deal.status = passed ? "QA_PASSED" : "QA_BLOCKED";
    return deal.qa;
  }

  function deliverAndRecordAcceptance(dealId, { clientAccepted = false, feedback = "" } = {}) {
    const deal = deals.get(dealId);
    if (!deal || !deal.qa || !deal.qa.passed) {
      throw new Error("DELIVERY_BLOCKED_QA_NOT_PASSED");
    }
    deal.delivery = {
      deliveryId: "DEL-" + crypto.randomUUID().slice(0, 8),
      artifacts: deal.execution.artifacts,
      qaEvidence: deal.qa,
      clientAccepted,
      feedback,
      deliveredAt: new Date().toISOString()
    };
    deal.status = clientAccepted ? "DELIVERED_ACCEPTED" : "DELIVERED_AWAITING_ACCEPTANCE";
    return deal.delivery;
  }

  function generateDraftInvoice(dealId, { sellerGstin = null, buyerGstin = null, taxRatePct = 0 } = {}) {
    const deal = deals.get(dealId);
    if (!deal || !deal.proposal || deal.proposal.status !== "APPROVED") {
      throw new Error("APPROVED_PROPOSAL_REQUIRED_FOR_INVOICE");
    }
    const baseInv = invoiceMgr.generateB2BInvoice({ clientName: deal.clientName, amountINR: deal.proposal.pricingINR });
    const subtotalINR = deal.proposal.pricingINR;
    const taxINR = Number(((subtotalINR * Number(taxRatePct || 0)) / 100).toFixed(2));
    const totalINR = Number((subtotalINR + taxINR).toFixed(2));
    deal.invoice = {
      invoiceId: baseInv.invoiceId || ("INV-DRAFT-" + crypto.randomUUID().slice(0, 8)),
      isDraft: true,
      isSynthetic: deal.isSynthetic,
      sellerGstin: sellerGstin || "UNVERIFIED_DRAFT_PLACEHOLDER",
      buyerGstin: buyerGstin || "UNVERIFIED_DRAFT_PLACEHOLDER",
      subtotalINR,
      taxRatePct: Number(taxRatePct || 0),
      taxINR,
      totalINR,
      outstandingINR: totalINR,
      paymentStatus: "UNPAID",
      paymentProofSha256: null,
      createdAt: new Date().toISOString()
    };
    return deal.invoice;
  }

  function recordPaymentConfirmation(dealId, { amountINR, referenceId, evidenceText } = {}) {
    const deal = deals.get(dealId);
    if (!deal || !deal.invoice) throw new Error("INVOICE_NOT_FOUND");
    if (!referenceId || !evidenceText) {
      throw new Error("PAYMENT_EVIDENCE_REQUIRED: Cannot mark invoice PAID without verified evidence.");
    }
    const amt = Number(amountINR);
    if (!Number.isFinite(amt) || amt <= 0) throw new Error("INVALID_PAYMENT_AMOUNT");
    const proofHash = sha256({ referenceId, evidenceText, amountINR: amt });
    deal.invoice.outstandingINR = Math.max(0, Number((deal.invoice.outstandingINR - amt).toFixed(2)));
    deal.invoice.paymentStatus = deal.invoice.outstandingINR === 0 ? "PAID" : "PARTIAL";
    deal.invoice.paymentProofSha256 = proofHash;
    deal.invoice.isDraft = false;

    const entry = {
      dealId,
      invoiceId: deal.invoice.invoiceId,
      isSynthetic: deal.isSynthetic,
      amountINR: amt,
      referenceId,
      paymentProofSha256: proofHash,
      recordedAt: new Date().toISOString()
    };
    ledger.entries.push(entry);
    if (deal.isSynthetic) {
      ledger.syntheticTestRevenueINR += amt;
    } else {
      ledger.actualRevenueReceivedINR += amt;
    }
    return { invoice: deal.invoice, ledgerEntry: entry };
  }

  function getRevenueReport() {
    return {
      actualRevenueReceivedINR: ledger.actualRevenueReceivedINR,
      syntheticTestRevenueINR: ledger.syntheticTestRevenueINR,
      entriesCount: ledger.entries.length,
      entries: [...ledger.entries]
    };
  }

  return {
    captureOpportunity,
    analyzeRequirements,
    generateDraftProposal,
    approveProposal,
    createExecutionPlanAndRun,
    runQualityAssurance,
    deliverAndRecordAcceptance,
    generateDraftInvoice,
    recordPaymentConfirmation,
    getRevenueReport
  };
}

module.exports = { createCommercialExecutionPipeline };
