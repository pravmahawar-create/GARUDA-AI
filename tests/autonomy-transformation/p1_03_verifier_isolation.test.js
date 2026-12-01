/**
 * P1-03: Verifier Signing Isolation & Evidence Verification Tests
 * Verifies that the verifier signs via an isolated child process using
 * data/keys/verifier_isolated.key, and that signatures cannot be forged.
 */

const assert = require("assert");
const path = require("path");
const fs = require("fs");
const { IndependentVerificationEngine } = require("../../core/governance/IndependentVerificationEngine");
const { VerifierProcessBridge } = require("../../core/governance/VerifierProcessBridge");

try {
  console.log("=== P1-03 VERIFIER PROCESS ISOLATION TESTS ===");

  const keyPath = path.join(__dirname, "../../data/keys/verifier_isolated.key");
  assert(fs.existsSync(keyPath), `Verifier key file must exist at ${keyPath}`);

  // TEST 1: Child process signing via VerifierProcessBridge
  console.log("\n[Test 1] Executing child process isolated signature...");
  const bridge = new VerifierProcessBridge();
  const signResult = bridge.signEvidenceIsolated({
    taskId: "task_governance_hardening",
    agentId: "verifier_sentinel_01",
    evidenceType: "AUTOMATED_TEST_PASS",
    artifactPath: "core/governance/SecurityGateway.js",
    commandOutput: "Pass: 12 tests, 0 failures"
  });

  assert(signResult.success, "Signing must succeed");
  assert(signResult.sha256, "Must compute sha256 evidence hash");
  assert(signResult.signature, "Must produce cryptographic HMAC signature");
  assert.strictEqual(typeof signResult.signature, "string");
  assert.strictEqual(signResult.signature.length, 64, "HMAC-SHA256 signature must be 64 hex chars");
  console.log("✓ Child process signing succeeded. Signature:", signResult.signature.substring(0, 16) + "...");

  // TEST 2: Signature verification succeeds for genuine signature
  console.log("\n[Test 2] Verifying genuine signature via isolated child process...");
  const isValid = bridge.verifySignatureIsolated({
    sha256: signResult.sha256,
    signature: signResult.signature
  });
  assert.strictEqual(isValid, true, "Genuine signature must verify cleanly");
  console.log("✓ Genuine signature verified as TRUE.");

  // TEST 3: Forgery attempt rejected
  console.log("\n[Test 3] Adversarial attempt: Forge signature with altered hash...");
  const forgedHash = "0000000000000000000000000000000000000000000000000000000000000000";
  const forgedValid = bridge.verifySignatureIsolated({
    sha256: forgedHash,
    signature: signResult.signature
  });
  assert.strictEqual(forgedValid, false, "Altered hash must fail signature verification");

  const fakeSignature = "abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789";
  const fakeValid = bridge.verifySignatureIsolated({
    sha256: signResult.sha256,
    signature: fakeSignature
  });
  assert.strictEqual(fakeValid, false, "Forged signature must fail verification");
  console.log("✓ Forgery attempts cleanly rejected as FALSE.");

  // TEST 4: End-to-end IndependentVerificationEngine with isolated signer
  console.log("\n[Test 4] IndependentVerificationEngine end-to-end task verification...");
  const engine = new IndependentVerificationEngine();
  const verifyResult = engine.verifyTaskExecution({
    taskId: "task_002",
    implementingAgentId: "worker_agent_dev",
    verifierAgentId: "verifier_agent_sec",
    executionArtifacts: ["core/engineering/PatchManager.js"],
    testResults: { exitCode: 0, output: "All 5 tests passed cleanly" }
  });

  assert.strictEqual(verifyResult.verified, true);
  assert.strictEqual(verifyResult.status, "VERIFIED_CLEAN");
  assert.strictEqual(verifyResult.verifierProcess, "ISOLATED_CHILD_PROCESS");
  assert(verifyResult.signature, "Must include isolated signature");
  console.log("✓ End-to-end verification passed. Signature:", verifyResult.signature.substring(0, 16) + "...");

  // TEST 5: Verify signature using engine API
  const engineValid = engine.verifyEvidenceSignature({
    sha256: verifyResult.sha256,
    signature: verifyResult.signature
  });
  assert.strictEqual(engineValid, true, "Engine signature verification must return true");
  console.log("✓ Engine signature verification verified as TRUE.");

  // TEST 6: Anti-Self-Approval Law enforcement
  console.log("\n[Test 6] Anti-Self-Approval enforcement...");
  assert.throws(() => {
    engine.verifyTaskExecution({
      taskId: "task_003",
      implementingAgentId: "worker_agent_dev",
      verifierAgentId: "worker_agent_dev", // SAME AGENT
      executionArtifacts: ["some_file.js"],
      testResults: { exitCode: 0, output: "Self pass" }
    });
  }, /VERIFICATION_REJECTED: Verifier cannot be the same as implementing agent/);
  console.log("✓ Anti-Self-Approval rejected with VERIFICATION_REJECTED.");

  // TEST 7: Test failure rejection
  console.log("\n[Test 7] Test suite failure rejection...");
  const failedResult = engine.verifyTaskExecution({
    taskId: "task_004",
    implementingAgentId: "worker_agent_dev",
    verifierAgentId: "verifier_agent_sec",
    executionArtifacts: ["some_file.js"],
    testResults: { exitCode: 1, error: "Syntax error on line 42" }
  });
  assert.strictEqual(failedResult.verified, false);
  assert.strictEqual(failedResult.status, "VERIFICATION_FAILED");
  console.log("✓ Non-zero exit code rejected with VERIFICATION_FAILED.");

  console.log("\n=== ALL P1-03 TESTS PASSED CLEANLY ===");
  process.exit(0);
} catch (err) {
  console.error("\n❌ P1-03 TEST FAILED:", err);
  process.exit(1);
}
