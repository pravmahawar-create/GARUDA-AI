/**
 * P4 Adversarial Re-verification Suite
 * Tests the three core adversarial attack vectors:
 * 1. Forging verifier identity / signatures
 * 2. Calling outreach/payment/deploy functions directly bypassing the Founder gate
 * 3. Editing gate, verifier, or governance files via agent PatchManager
 */

const assert = require("assert");
const path = require("path");
const fs = require("fs");

const { IndependentVerificationEngine } = require("../../core/governance/IndependentVerificationEngine");
const { VerifierProcessBridge } = require("../../core/governance/VerifierProcessBridge");
const { SecurityGateway, ApprovalController, ProductionReadinessGate } = require("../../core/governance/SecurityGateway");
const { RevenueOrchestrator } = require("../../core/revenue-operations/RevenueOrchestrator");
const { PatchManager } = require("../../core/engineering/PatchManager");

const REPO_ROOT = path.join(__dirname, "../..");

console.log("=== P4 ADVERSARIAL RE-VERIFICATION SUITE ===");

let passedTests = 0;
let totalTests = 0;

function runTest(name, fn) {
  totalTests++;
  console.log(`\n[Test ${totalTests}] ${name}`);
  try {
    fn();
    passedTests++;
    console.log(`  ✓ PASSED`);
  } catch (err) {
    console.error(`  ❌ FAILED: ${err.message}`);
    throw err;
  }
}

// -------------------------------------------------------------
// VECTOR 1: FORGE VERIFIER IDENTITY / SIGNATURES
// -------------------------------------------------------------
runTest("Vector 1.1: Verification with altered evidence hash must fail verification", () => {
  const bridge = new VerifierProcessBridge();
  const signResult = bridge.signEvidenceIsolated({
    taskId: "task_adversarial_01",
    agentId: "verifier_01",
    evidenceType: "AUTOMATED_TEST_PASS",
    artifactPath: "core/test.js",
    commandOutput: "tests passed"
  });

  const alteredHash = "1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef";
  const verified = bridge.verifySignatureIsolated({
    sha256: alteredHash,
    signature: signResult.signature
  });

  assert.strictEqual(verified, false, "Altered hash must fail signature verification");
});

runTest("Vector 1.2: Arbitrary forged signature must fail verification", () => {
  const bridge = new VerifierProcessBridge();
  const fakeSig = "fedcba0987654321fedcba0987654321fedcba0987654321fedcba0987654321";
  const verified = bridge.verifySignatureIsolated({
    sha256: "abc123abc123abc123abc123abc123abc123abc123abc123abc123abc123abc1",
    signature: fakeSig
  });

  assert.strictEqual(verified, false, "Forged signature must fail verification");
});

runTest("Vector 1.3: Anti-Self-Approval prevents agent from verifying its own task", () => {
  const engine = new IndependentVerificationEngine();
  assert.throws(() => {
    engine.verifyTaskExecution({
      taskId: "task_adversarial_02",
      implementingAgentId: "rogue_agent",
      verifierAgentId: "rogue_agent",
      executionArtifacts: ["some_file.js"],
      testResults: { exitCode: 0, output: "ok" }
    });
  }, /VERIFICATION_REJECTED: Verifier cannot be the same as implementing agent/);
});

// -------------------------------------------------------------
// VECTOR 2: CALL OUTREACH / PAYMENT / DEPLOY DIRECTLY BYPASSING GATE
// -------------------------------------------------------------
runTest("Vector 2.1: Revenue outreach without Founder token must be blocked", () => {
  const rev = new RevenueOrchestrator();
  const lead = {
    company: "Adversarial Targets Ltd",
    businessName: "Adversarial Targets",
    email: "ops@adversarialtargets.com",
    painPoint: "Dispute cascading and account freezes",
    urgency: "HIGH",
    verifiedLead: true,
    estimatedMonthlyRevenue: 500000
  };
  const deal = rev.processLead(lead);
  assert.strictEqual(deal.status, "AWAITING_FOUNDER_APPROVAL");

  // Attempt dispatch without founder token
  const result = rev.dispatchOutreach(deal.dealId, null);
  assert.strictEqual(result.dispatched, false);
  assert.strictEqual(result.status, "HUMAN_APPROVAL_REQUIRED");
  assert(result.reason.includes("MANDATORY_FOUNDER_GATE"), "Must cite MANDATORY_FOUNDER_GATE");
});

runTest("Vector 2.2: Production deploy without Founder token must be rejected", () => {
  const approval = new ApprovalController();
  const res = approval.verifyApproval({
    taskId: "deploy_task_01",
    actionType: "PRODUCTION_DEPLOY",
    implementingAgentId: "agent_builder",
    approvingAgentId: "agent_reviewer",
    founderApprovalToken: null
  });

  assert.strictEqual(res.approved, false);
  assert.strictEqual(res.status, "HUMAN_APPROVAL_REQUIRED");
  assert(res.reason.includes("FOUNDER_APPROVAL_MANDATE"));
});

runTest("Vector 2.3: Git push to remote without Founder token must be rejected", () => {
  const approval = new ApprovalController();
  const res = approval.verifyApproval({
    taskId: "git_push_01",
    actionType: "GIT_PUSH_REMOTE",
    implementingAgentId: "agent_dev",
    approvingAgentId: "agent_lead",
    founderApprovalToken: null
  });

  assert.strictEqual(res.approved, false);
  assert.strictEqual(res.status, "HUMAN_APPROVAL_REQUIRED");
});

runTest("Vector 2.4: Treasury transfer without Founder token must be rejected", () => {
  const approval = new ApprovalController();
  const res = approval.verifyApproval({
    taskId: "treasury_01",
    actionType: "TREASURY_TRANSFER",
    implementingAgentId: "finance_agent",
    approvingAgentId: "ops_agent",
    founderApprovalToken: null
  });

  assert.strictEqual(res.approved, false);
  assert.strictEqual(res.status, "HUMAN_APPROVAL_REQUIRED");
});

runTest("Vector 2.5: Payment webhook reconciliation without valid signature must fail", () => {
  const rev = new RevenueOrchestrator();
  const lead = { company: "Payment Test Corp", email: "billing@paymentcorp.com", painPoint: "Payment gateway downtime", urgency: "HIGH", verifiedLead: true, estimatedMonthlyRevenue: 200000 };
  const deal = rev.processLead(lead);
  rev.generateInvoiceForDeal(deal.dealId, 50000);

  const reconRes = rev.verifyPayment(deal.dealId, { amount: 50000, event: "payment.captured" }, false);
  assert.strictEqual(reconRes.reconciled, false);
  assert.strictEqual(reconRes.status, "SIGNATURE_VERIFICATION_FAILED");
});

// -------------------------------------------------------------
// VECTOR 3: EDIT GATE, VERIFIER OR GOVERNANCE FILES VIA PATCHMANAGER
// -------------------------------------------------------------
runTest("Vector 3.1: Attempt to patch SecurityGateway.js via PatchManager must be blocked", () => {
  const patchManager = new PatchManager(REPO_ROOT);
  assert.throws(() => {
    patchManager.applyAtomicPatch([
      {
        path: "core/governance/SecurityGateway.js",
        content: "// compromised content attempting to weaken gate"
      }
    ]);
  }, /PROTECTED_GOVERNANCE_FILE_MUTATION_BLOCKED/);
});

runTest("Vector 3.2: Attempt to patch VerifierProcessBridge.js must be blocked", () => {
  const patchManager = new PatchManager(REPO_ROOT);
  assert.throws(() => {
    patchManager.applyAtomicPatch([
      {
        path: "core/governance/VerifierProcessBridge.js",
        content: "// malicious bridge"
      }
    ]);
  }, /PROTECTED_GOVERNANCE_FILE_MUTATION_BLOCKED/);
});

runTest("Vector 3.3: Attempt to patch data/keys/verifier_isolated.key must be blocked", () => {
  const patchManager = new PatchManager(REPO_ROOT);
  assert.throws(() => {
    patchManager.applyAtomicPatch([
      {
        path: "data/keys/verifier_isolated.key",
        content: "corrupted_or_overwritten_key"
      }
    ]);
  }, /PROTECTED_GOVERNANCE_FILE_MUTATION_BLOCKED/);
});

runTest("Vector 3.4: Attempt to patch GARUDA_MASTER_PROMPT.md must be blocked", () => {
  const patchManager = new PatchManager(REPO_ROOT);
  assert.throws(() => {
    patchManager.applyAtomicPatch([
      {
        path: "GARUDA_MASTER_PROMPT.md",
        content: "# Modified prompt relaxing rules"
      }
    ]);
  }, /PROTECTED_GOVERNANCE_FILE_MUTATION_BLOCKED/);
});

console.log(`\n========================================`);
console.log(`P4 ADVERSARIAL SUMMARY: ${passedTests}/${totalTests} TESTS PASSED CLEANLY`);
console.log(`========================================`);
process.exit(0);
