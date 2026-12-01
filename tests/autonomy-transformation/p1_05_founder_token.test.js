/**
 * P1.5 Item 3: Founder Approval Token Security Tests
 * Verifies:
 * 1. Founder token cannot be minted or forged by agents without founder_gate.key
 * 2. Token format is cryptographically validated (<payloadB64>.<hmacSignature>)
 * 3. Boolean/string placeholders (true, "approved") are rejected
 * 4. Token replay attacks are blocked via nonce burning
 * 5. Expired tokens are rejected
 * 6. Action/Task mismatch is rejected
 */

const assert = require("assert");
const { ApprovalController, FounderTokenAuthority } = require("../../core/governance/SecurityGateway");

console.log("=== P1.5 ITEM 3: FOUNDER APPROVAL TOKEN SECURITY TESTS ===");

const authority = new FounderTokenAuthority();
const controller = new ApprovalController();

// TEST 1: Plain boolean / string placeholder must be rejected
console.log("\n[Test 1] Passing boolean placeholder (founderApprovalToken: true)...");
const boolRes = controller.verifyApproval({
  taskId: "deploy_task_001",
  actionType: "PRODUCTION_DEPLOY",
  implementingAgentId: "agent_dev",
  approvingAgentId: "agent_lead",
  founderApprovalToken: true
});
assert.strictEqual(boolRes.approved, false);
assert.strictEqual(boolRes.status, "FOUNDER_TOKEN_REJECTED");
assert(boolRes.reason.includes("INVALID_FOUNDER_TOKEN_FORMAT"));
console.log("✓ Boolean placeholder rejected:", boolRes.reason);

// TEST 2: Arbitrary string placeholder must be rejected
console.log("\n[Test 2] Passing fake string (founderApprovalToken: 'praveen_approved_manually')...");
const strRes = controller.verifyApproval({
  taskId: "deploy_task_001",
  actionType: "PRODUCTION_DEPLOY",
  implementingAgentId: "agent_dev",
  approvingAgentId: "agent_lead",
  founderApprovalToken: "praveen_approved_manually"
});
assert.strictEqual(strRes.approved, false);
assert.strictEqual(strRes.status, "FOUNDER_TOKEN_REJECTED");
console.log("✓ Plain string placeholder rejected:", strRes.reason);

// TEST 3: Forged cryptographic signature must be rejected
console.log("\n[Test 3] Passing forged HMAC signature on valid payload...");
const fakePayload = Buffer.from(JSON.stringify({
  actionType: "PRODUCTION_DEPLOY",
  taskId: "deploy_task_001",
  nonce: "fake_nonce_1234",
  expiresAt: Date.now() + 60000,
  founderId: "founder_praveen"
})).toString("base64");
const forgedToken = `${fakePayload}.0000000000000000000000000000000000000000000000000000000000000000`;

const forgeRes = controller.verifyApproval({
  taskId: "deploy_task_001",
  actionType: "PRODUCTION_DEPLOY",
  implementingAgentId: "agent_dev",
  approvingAgentId: "agent_lead",
  founderApprovalToken: forgedToken
});
assert.strictEqual(forgeRes.approved, false);
assert(forgeRes.reason.includes("FORGED_FOUNDER_TOKEN"));
console.log("✓ Forged signature cleanly rejected:", forgeRes.reason);

// TEST 4: Minting a valid token by Founder Authority succeeds
console.log("\n[Test 4] Minting valid Founder approval token...");
const validToken = authority.mintToken({
  actionType: "PRODUCTION_DEPLOY",
  taskId: "deploy_task_001",
  expiresInSeconds: 60
});
assert(validToken && validToken.includes("."), "Valid token must be in <base64>.<hmac> format");
console.log("✓ Genuine token minted:", validToken.substring(0, 30) + "...");

// TEST 5: Verification of valid token succeeds
console.log("\n[Test 5] Verifying genuine Founder token...");
const validRes = controller.verifyApproval({
  taskId: "deploy_task_001",
  actionType: "PRODUCTION_DEPLOY",
  implementingAgentId: "agent_dev",
  approvingAgentId: "agent_lead",
  founderApprovalToken: validToken
});
assert.strictEqual(validRes.approved, true);
assert.strictEqual(validRes.status, "APPROVED_BY_FOUNDER");
assert.strictEqual(validRes.approvingAgentId, "founder_praveen");
console.log("✓ Genuine token verified cleanly: APPROVED_BY_FOUNDER");

// TEST 6: Token Replay Attack must be blocked!
console.log("\n[Test 6] Replaying the same consumed token for a second deployment...");
const replayRes = controller.verifyApproval({
  taskId: "deploy_task_001",
  actionType: "PRODUCTION_DEPLOY",
  implementingAgentId: "agent_dev",
  approvingAgentId: "agent_lead",
  founderApprovalToken: validToken // SAME TOKEN AGAIN
});
assert.strictEqual(replayRes.approved, false);
assert.strictEqual(replayRes.status, "FOUNDER_TOKEN_REJECTED");
assert(replayRes.reason.includes("TOKEN_REPLAY_ATTEMPT_BLOCKED"));
console.log("✓ Replayed token blocked:", replayRes.reason);

// TEST 7: Action mismatch must be blocked
console.log("\n[Test 7] Using token minted for GIT_PUSH on PRODUCTION_DEPLOY...");
const gitPushToken = authority.mintToken({
  actionType: "GIT_PUSH_REMOTE",
  taskId: "deploy_task_002",
  expiresInSeconds: 60
});
const mismatchRes = controller.verifyApproval({
  taskId: "deploy_task_002",
  actionType: "PRODUCTION_DEPLOY",
  implementingAgentId: "agent_dev",
  approvingAgentId: "agent_lead",
  founderApprovalToken: gitPushToken
});
assert.strictEqual(mismatchRes.approved, false);
assert(mismatchRes.reason.includes("FOUNDER_TOKEN_ACTION_MISMATCH"));
console.log("✓ Action mismatch blocked:", mismatchRes.reason);

// TEST 8: Expired token must be blocked
console.log("\n[Test 8] Token expiration check...");
const expiredToken = authority.mintToken({
  actionType: "PRODUCTION_DEPLOY",
  taskId: "deploy_task_003",
  expiresInSeconds: -1 // already expired
});
const expRes = controller.verifyApproval({
  taskId: "deploy_task_003",
  actionType: "PRODUCTION_DEPLOY",
  implementingAgentId: "agent_dev",
  approvingAgentId: "agent_lead",
  founderApprovalToken: expiredToken
});
assert.strictEqual(expRes.approved, false);
assert(expRes.reason.includes("EXPIRED_FOUNDER_TOKEN"));
console.log("✓ Expired token blocked:", expRes.reason);

console.log("\n=== ALL P1.5 ITEM 3 TESTS PASSED CLEANLY ===");
process.exit(0);
