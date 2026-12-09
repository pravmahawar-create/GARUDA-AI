/**
 * 🦅 GM-008 — FOUNDER SALES COCKPIT & FIRST REAL CUSTOMER REVENUE TESTS
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { FounderSalesCockpitService, COMMERCIAL_OFFERS } = require('../src/services/marketingOs/founderSalesCockpitService');

describe('🦅 GM-008: FOUNDER SALES COCKPIT & CONVERSION PIPELINE', () => {
  test('1. Discovers real workspace prospects, scores them & generates honest proposals', () => {
    assert.strictEqual(COMMERCIAL_OFFERS.length, 3);
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gm008-1-'));
    const svc = new FounderSalesCockpitService({ pipelinePath: path.join(tmp, 'sales.jsonl') });

    const prospects = svc.discoverAndQualifyProspects({ tenantId: 't-sales' });
    assert.ok(prospects.length >= 5);

    const top = prospects[0];
    assert.ok(top.score >= 50);
    assert.ok(Array.isArray(top.qualificationEvidence) && top.qualificationEvidence.length > 0);

    const drafted = svc.generateProposalDraft(top.prospectId, { tenantId: 't-sales' });
    assert.strictEqual(drafted.stage, 'Proposal_Draft');
    assert.ok(drafted.proposal.emailDraft.subject.includes(top.company));
    assert.strictEqual(drafted.proposal.whatsappDraft.requiresOptInConsent, true);

    const metrics = svc.getSalesCockpitMetrics('t-sales');
    assert.strictEqual(metrics.proposalsGenerated, 1);
    assert.strictEqual(metrics.proposalsSent, 0);
    assert.strictEqual(metrics.actualCollectedRevenueInr, 0);
  });

  test('2. Enforces Founder approval before Outreach and Payment Verification before Actual_Revenue', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gm008-2-'));
    const svc = new FounderSalesCockpitService({ pipelinePath: path.join(tmp, 'sales.jsonl') });

    const [p] = svc.discoverAndQualifyProspects({
      tenantId: 't-flow',
      customProspects: [{
        company: 'Test Clinic',
        website: 'https://testclinic.example',
        publishedEmail: 'hello@testclinic.example',
        mxValid: true,
        loadMs: 3500,
        problems: ['Slow mobile load', 'No booking automation']
      }]
    });
    svc.generateProposalDraft(p.prospectId, { tenantId: 't-flow' });

    // Cannot jump to Outreach without Founder_Approval
    assert.throws(
      () => svc.advanceStage(p.prospectId, { tenantId: 't-flow', nextStage: 'Outreach' }),
      /ILLEGAL_CONVERSION_TRANSITION/
    );
    // Cannot approve without valid token
    assert.throws(
      () => svc.advanceStage(p.prospectId, { tenantId: 't-flow', nextStage: 'Founder_Approval', founderApprovalToken: 'BAD' }),
      /FOUNDER_APPROVAL_TOKEN_REQUIRED/
    );

    svc.advanceStage(p.prospectId, { tenantId: 't-flow', nextStage: 'Founder_Approval', founderApprovalToken: 'FOUNDER-SALE-1234AB' });
    svc.advanceStage(p.prospectId, { tenantId: 't-flow', nextStage: 'Outreach' });
    svc.advanceStage(p.prospectId, { tenantId: 't-flow', nextStage: 'Reply' });
    svc.advanceStage(p.prospectId, { tenantId: 't-flow', nextStage: 'Customer_Acceptance' });
    svc.advanceStage(p.prospectId, { tenantId: 't-flow', nextStage: 'Invoice' });

    // Unverified payment cannot record Actual_Revenue
    svc.advanceStage(p.prospectId, { tenantId: 't-flow', nextStage: 'Payment_Verification', paymentVerified: false, collectedInr: 0 });
    assert.throws(
      () => svc.advanceStage(p.prospectId, { tenantId: 't-flow', nextStage: 'Actual_Revenue' }),
      /PAYMENT_NOT_VERIFIED_CANNOT_RECORD_REVENUE/
    );

    // Verified payment updates Actual_Revenue
    const [p2] = svc.discoverAndQualifyProspects({
      tenantId: 't-flow2',
      customProspects: [{ company: 'Paid Clinic', website: 'https://paid.example', publishedEmail: 'a@paid.example', mxValid: true, problems: ['No AI chat'] }]
    });
    svc.generateProposalDraft(p2.prospectId, { tenantId: 't-flow2' });
    svc.advanceStage(p2.prospectId, { tenantId: 't-flow2', nextStage: 'Founder_Approval', founderApprovalToken: 'FOUNDER-SALE-9999FF' });
    svc.advanceStage(p2.prospectId, { tenantId: 't-flow2', nextStage: 'Outreach' });
    svc.advanceStage(p2.prospectId, { tenantId: 't-flow2', nextStage: 'Reply' });
    svc.advanceStage(p2.prospectId, { tenantId: 't-flow2', nextStage: 'Customer_Acceptance' });
    svc.advanceStage(p2.prospectId, { tenantId: 't-flow2', nextStage: 'Invoice' });
    svc.advanceStage(p2.prospectId, { tenantId: 't-flow2', nextStage: 'Payment_Verification', paymentVerified: true, collectedInr: 25000 });
    svc.advanceStage(p2.prospectId, { tenantId: 't-flow2', nextStage: 'Actual_Revenue', paymentVerified: true, collectedInr: 25000 });

    const m2 = svc.getSalesCockpitMetrics('t-flow2');
    assert.strictEqual(m2.paymentsActuallyVerified, 1);
    assert.strictEqual(m2.actualCollectedRevenueInr, 25000);
  });

  test('3. GM-009 strict revalidation rejects weak prospects & enforces individual approve/reject', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gm009-3-'));
    const svc = new FounderSalesCockpitService({ pipelinePath: path.join(tmp, 'sales.jsonl') });

    const list = svc.discoverAndQualifyProspects({
      tenantId: 't-reval',
      customProspects: [
        { company: 'NoProb Clinic', website: 'https://noprob.example', publishedEmail: 'a@noprob.example', mxValid: true, problems: [] },
        { company: 'NoLawful Clinic', city: 'Miami', website: 'https://nolaw.example', publishedEmail: 'info@nolaw.example', mxValid: true, loadMs: 3200, problems: ['Slow load (3200ms)'] },
        { company: 'OptOut Clinic', city: 'London', website: 'https://optout.example', publishedEmail: 'info@optout.example', mxValid: true, loadMs: 3200, problems: ['Slow load (3200ms)'], lawfulBasis: 'UK_PECR_LIA', lawfulBasisEvidence: 'LIA-001', optedOut: true },
        { company: 'Good Clinic', city: 'Miami', website: 'https://good.example', publishedEmail: 'info@good.example', mxValid: true, loadMs: 3200, problems: ['Slow load (3200ms)'], lawfulBasis: 'CAN_SPAM_B2B', lawfulBasisEvidence: 'Published clinic contact page' }
      ]
    });

    const bad = list.find(x => x.company === 'NoProb Clinic');
    const noLaw = list.find(x => x.company === 'NoLawful Clinic');
    const optOut = list.find(x => x.company === 'OptOut Clinic');
    const good = list.find(x => x.company === 'Good Clinic');
    assert.strictEqual(bad.stage, 'Rejected');

    // Cross-tenant isolation check
    assert.strictEqual(svc.listProspects('tenant-OTHER').length, 0);

    // Missing consent/lawful basis blocks outreach even after Founder approval
    svc.generateProposalDraft(noLaw.prospectId, { tenantId: 't-reval' });
    svc.approveIndividualProspect(noLaw.prospectId, { tenantId: 't-reval', founderApprovalToken: 'FOUNDER-SALE-7777AA' });
    assert.throws(
      () => svc.dispatchApprovedOutreach(noLaw.prospectId, { tenantId: 't-reval' }),
      /MISSING_CONSENT_OR_LAWFUL_BASIS/
    );

    // Opt-out blocks outreach
    svc.generateProposalDraft(optOut.prospectId, { tenantId: 't-reval' });
    svc.approveIndividualProspect(optOut.prospectId, { tenantId: 't-reval', founderApprovalToken: 'FOUNDER-SALE-7777BB' });
    assert.throws(
      () => svc.dispatchApprovedOutreach(optOut.prospectId, { tenantId: 't-reval' }),
      /OPTED_OUT_OR_SUPPRESSED/
    );

    // Valid lawful basis + Founder approval -> DRY_RUN_SIMULATED (no live send, messagesActuallySent === 0)
    svc.generateProposalDraft(good.prospectId, { tenantId: 't-reval' });
    assert.throws(() => svc.dispatchApprovedOutreach(good.prospectId, { tenantId: 't-reval' }), /OUTREACH_REQUIRES_INDIVIDUAL_FOUNDER_APPROVAL/);

    svc.approveIndividualProspect(good.prospectId, { tenantId: 't-reval', founderApprovalToken: 'FOUNDER-SALE-7777CC' });
    const dispatched = svc.dispatchApprovedOutreach(good.prospectId, { tenantId: 't-reval', dryRun: true });
    assert.strictEqual(dispatched.stage, 'Outreach');
    assert.strictEqual(dispatched.outreachStatus, 'DRY_RUN_SIMULATED');

    const m = svc.getSalesCockpitMetrics('t-reval');
    assert.strictEqual(m.legallyEligibleContacts, 1);
    assert.strictEqual(m.messagesActuallySent, 0);
    assert.strictEqual(m.actualCollectedRevenueInr, 0);
  });
});
