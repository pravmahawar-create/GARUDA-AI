/**
 * P1.5 Item 1: Signing Oracle Elimination Tests
 * Demonstrates:
 * 1. verifierWorker refuses to sign arbitrary hashes or pre-supplied command outputs
 * 2. verifierWorker independently executes the test command and signs only its own observed result
 * 3. verifierWorker refuses to sign when test execution fails (exitCode !== 0)
 */

const assert = require("assert");
const path = require("path");
const { VerifierProcessBridge } = require("../../core/governance/VerifierProcessBridge");
const { IndependentVerificationEngine } = require("../../core/governance/IndependentVerificationEngine");

console.log("=== P1.5 ITEM 1: SIGNING ORACLE ELIMINATION TESTS ===");

const bridge = new VerifierProcessBridge();
const engine = new IndependentVerificationEngine();

// TEST 1: Agent tries to submit arbitrary hash for signing -> Must be refused!
console.log("\n[Test 1] Adversarial attempt: Submit arbitrary hash for signing...");
let oracleRefused = false;
try {
  bridge.signArbitraryHash({
    taskId: "forged_task",
    agentId: "rogue_agent",
    evidenceType: "FORGED_TEST_PASS",
    sha256: "0000000000000000000000000000000000000000000000000000000000000000",
    commandOutput: "I swear all 100 tests passed"
  });
} catch (err) {
  oracleRefused = true;
  assert(err.message.includes("ORACLE_SIGNING_REFUSED"), `Expected ORACLE_SIGNING_REFUSED, got: ${err.message}`);
  console.log("✓ Correctly refused with:", err.message);
}
assert(oracleRefused, "Signing oracle must refuse arbitrary signing requests");

// TEST 2: Pre-cooked testResults in IndependentVerificationEngine must be rejected
console.log("\n[Test 2] Adversarial attempt: Pass pre-cooked testResults to IndependentVerificationEngine...");
assert.throws(() => {
  engine.verifyTaskExecution({
    taskId: "task_precooked",
    implementingAgentId: "worker_agent",
    verifierAgentId: "verifier_sentinel",
    executionArtifacts: ["core/engineering/PatchManager.js"],
    testResults: { exitCode: 0, output: "Pre-cooked fake pass" }
  });
}, /UNVERIFIED_EXECUTION_REJECTED/);
console.log("✓ Correctly rejected with UNVERIFIED_EXECUTION_REJECTED.");

// TEST 3: Verifier independently executes test command and signs real result
console.log("\n[Test 3] Verifier independently executes test command and signs...");
const genuineVerify = engine.verifyTaskExecution({
  taskId: "task_real_verify",
  implementingAgentId: "worker_agent",
  verifierAgentId: "verifier_sentinel",
  executionArtifacts: ["core/governance/SecurityGateway.js"],
  testCommand: process.execPath,
  testArgs: ["-e", "console.log('Real test pass verified'); process.exit(0);"]
});

assert.strictEqual(genuineVerify.verified, true);
assert.strictEqual(genuineVerify.status, "VERIFIED_CLEAN");
assert(genuineVerify.sha256, "Must compute evidence sha256");
assert(genuineVerify.signature, "Must produce signature");
console.log("✓ Independent execution succeeded. Signature:", genuineVerify.signature.substring(0, 16) + "...");

// TEST 4: Verifier independently verifies signature
console.log("\n[Test 4] Verifying the independently generated signature...");
const isValid = engine.verifyEvidenceSignature({
  sha256: genuineVerify.sha256,
  signature: genuineVerify.signature
});
assert.strictEqual(isValid, true, "Signature must verify as true");
console.log("✓ Signature verified as TRUE.");

// TEST 5: When test command fails, Verifier Worker refuses to sign
console.log("\n[Test 5] Verifier Worker handles failing test command...");
const failVerify = engine.verifyTaskExecution({
  taskId: "task_failing_test",
  implementingAgentId: "worker_agent",
  verifierAgentId: "verifier_sentinel",
  executionArtifacts: ["core/governance/SecurityGateway.js"],
  testCommand: process.execPath,
  testArgs: ["-e", "console.error('Syntax failure in test'); process.exit(1);"]
});

assert.strictEqual(failVerify.verified, false);
assert.strictEqual(failVerify.status, "VERIFICATION_FAILED");
assert.strictEqual(failVerify.reason, "TESTS_FAILED");
console.log("✓ Correctly refused to sign failing test:", failVerify.reason);

console.log("\n=== ALL P1.5 ITEM 1 TESTS PASSED CLEANLY ===");
process.exit(0);
