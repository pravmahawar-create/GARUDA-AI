"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { createCommercialExecutionPipeline } = require("../src/services/commercialExecutionPipeline");

test("ECI-004 Synthetic 12-Step E2E: Opportunity -> Proposal -> Approval -> Execution -> QA -> Delivery -> Invoice -> Payment -> Reconciliation", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "garuda-eci004-"));
  const pipe = createCommercialExecutionPipeline({ workspaceRoot: tmpRoot });

  // 1. Capture opportunity & requirement (synthetic client clearly labelled)
  const deal = pipe.captureOpportunity({
    isSynthetic: true,
    clientName: "SYNTHETIC_CLIENT: Apex Dental Demo",
    email: "synthetic-demo@example.invalid",
    serviceType: "AI-powered WhatsApp Booking Website",
    estimatedBudgetINR: 35000,
    urgency: "HIGH"
  });
  assert.equal(deal.qualified, true);
  assert.equal(deal.isSynthetic, true);

  // 2. Capture structured requirements
  const reqs = pipe.analyzeRequirements(deal.dealId, {
    consentGranted: true,
    rawNotes: "Client requirement: AI-powered WhatsApp Booking Website with instant slot confirmation. Approved budget of 35000 INR. Action item: deliver responsive HTML portal."
  });
  assert.ok(reqs.deliverables.length >= 1);
  assert.equal(reqs.decisions.length, 1);

  // 3. Generate DRAFT proposal (cannot execute before Founder approval)
  const prop = pipe.generateDraftProposal(deal.dealId, {
    pricingINR: 35000,
    timelineDays: 5,
    exclusions: ["Paid Meta Cloud API charges"],
    assumptions: ["Client provides clinic logo"]
  });
  assert.equal(prop.status, "DRAFT");
  assert.throws(() => pipe.createExecutionPlanAndRun(deal.dealId), /FOUNDER_APPROVAL_REQUIRED_BEFORE_EXECUTION/);

  // 4. Simulate Founder approval
  const approved = pipe.approveProposal(deal.dealId, { founderId: "founder_praveen_sim", approvalNote: "Approved for synthetic E2E" });
  assert.equal(approved.status, "APPROVED");

  // 5 & 6. Execution plan + generate real deliverable artifacts
  const exec = pipe.createExecutionPlanAndRun(deal.dealId, {
    taskRunner: (task, d, dir) => {
      const f = path.join(dir, task.id === "T1" ? "booking-portal.html" : "qa-checklist.md");
      fs.writeFileSync(f, task.id === "T1"
        ? `<!doctype html><html><title>${d.clientName}</title><body><h1>WhatsApp Booking</h1></body></html>`
        : `# QA Checklist for ${d.dealId}\n- Deliverable verified.\n`, "utf8");
      return { filePath: f };
    }
  });
  assert.equal(exec.artifacts.length, 2);

  // 7 & 8. Quality Assurance Gate
  const qa = pipe.runQualityAssurance(deal.dealId);
  assert.equal(qa.passed, true);
  assert.equal(qa.checkedArtifacts, 2);

  // 9. Delivery & client acceptance
  const del = pipe.deliverAndRecordAcceptance(deal.dealId, { clientAccepted: true, feedback: "Synthetic acceptance passed." });
  assert.equal(del.clientAccepted, true);

  // 10. Draft invoice (blocks payment without evidence)
  const inv = pipe.generateDraftInvoice(deal.dealId, { taxRatePct: 0 });
  assert.equal(inv.isDraft, true);
  assert.equal(inv.paymentStatus, "UNPAID");
  assert.throws(() => pipe.recordPaymentConfirmation(deal.dealId, { amountINR: 35000 }), /PAYMENT_EVIDENCE_REQUIRED/);

  // 11 & 12. Simulate test payment confirmation & reconcile ledger (actualRevenueReceivedINR MUST remain 0)
  const pay = pipe.recordPaymentConfirmation(deal.dealId, {
    amountINR: 35000,
    referenceId: "SYNTH_TEST_UTR_001",
    evidenceText: "Synthetic test payment receipt"
  });
  assert.equal(pay.invoice.paymentStatus, "PAID");
  assert.match(pay.invoice.paymentProofSha256, /^[a-f0-9]{64}$/);

  const rep = pipe.getRevenueReport();
  assert.equal(rep.actualRevenueReceivedINR, 0);
  assert.equal(rep.syntheticTestRevenueINR, 35000);
  assert.equal(rep.entriesCount, 1);

  fs.rmSync(tmpRoot, { recursive: true, force: true });
});
