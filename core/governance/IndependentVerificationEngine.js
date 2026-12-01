/**
 * 🦅 GARUDA OS — INDEPENDENT VERIFICATION & EVIDENCE REGISTRY
 * Cryptographic SHA-256 Evidence Hashing & Multi-Layer Audit Verification
 * Spec: GARUDA Autonomous Intelligence Transformation Section 7
 */

const crypto = require("crypto");
const { SecurityGateway, ApprovalController, ProductionReadinessGate } = require("./SecurityGateway");
const { VerifierProcessBridge } = require("./VerifierProcessBridge");

class EvidenceRegistry {
  constructor() {
    this.evidences = new Map(); // evidenceId -> record
  }

  registerEvidence({ taskId, agentId, evidenceType, artifactPath, commandOutput = null, signature = null }) {
    const evidenceId = `ev_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const dataToHash = `${taskId}|${agentId}|${evidenceType}|${artifactPath}|${commandOutput || ""}`;
    const sha256 = crypto.createHash("sha256").update(dataToHash).digest("hex");

    const record = {
      evidenceId,
      taskId,
      agentId,
      evidenceType,
      artifactPath,
      sha256,
      signature,
      registeredAt: new Date().toISOString()
    };

    this.evidences.set(evidenceId, record);
    return record;
  }

  getEvidence(evidenceId) {
    return this.evidences.get(evidenceId) || null;
  }
}

class IndependentVerificationEngine {
  constructor(options = {}) {
    this.evidenceRegistry = new EvidenceRegistry();
    this.security = new SecurityGateway();
    this.approval = new ApprovalController();
    this.productionGate = new ProductionReadinessGate();
    this.verifierBridge = new VerifierProcessBridge(options);
  }

  verifyTaskExecution({ taskId, implementingAgentId, verifierAgentId, executionArtifacts = [], testCommand, testArgs = [], workingDir = process.cwd(), testResults = null }) {
    // 1. Anti-Self-Approval
    if (implementingAgentId === verifierAgentId) {
      throw new Error(`VERIFICATION_REJECTED: Verifier cannot be the same as implementing agent '${implementingAgentId}'`);
    }

    // 2. If testCommand is provided, Verifier Worker independently executes the test
    if (testCommand) {
      const signRes = this.verifierBridge.executeAndSignIsolated({
        taskId,
        agentId: verifierAgentId,
        evidenceType: "AUTOMATED_TEST_PASS",
        testCommand,
        testArgs,
        workingDir,
        expectedArtifacts: executionArtifacts
      });

      if (!signRes.success) {
        return {
          verified: false,
          status: "VERIFICATION_FAILED",
          reason: signRes.reason,
          details: signRes.output || signRes.error
        };
      }

      const evidence = this.evidenceRegistry.registerEvidence({
        taskId,
        agentId: verifierAgentId,
        evidenceType: "AUTOMATED_TEST_PASS",
        artifactPath: executionArtifacts.join(", "),
        commandOutput: signRes.observedOutputSnippet,
        signature: signRes.signature
      });

      return {
        verified: true,
        status: "VERIFIED_CLEAN",
        evidenceId: evidence.evidenceId,
        sha256: signRes.sha256,
        signature: signRes.signature,
        verifierProcess: "ISOLATED_CHILD_PROCESS",
        verifiedAt: signRes.signedAt
      };
    }

    // 3. If legacy testResults provided without testCommand, reject as unverified execution attempt
    if (testResults) {
      if (testResults.exitCode !== 0) {
        return {
          verified: false,
          status: "VERIFICATION_FAILED",
          reason: `Automated tests failed with exit code ${testResults.exitCode}`,
          details: testResults.error || testResults.output
        };
      }
      throw new Error("UNVERIFIED_EXECUTION_REJECTED: Verifier must execute tests directly via 'testCommand'. Passing unverified testResults is prohibited.");
    }

    throw new Error("MISSING_TEST_SPEC: testCommand is required for verification");
  }

  verifyEvidenceSignature({ sha256, signature }) {
    return this.verifierBridge.verifySignatureIsolated({ sha256, signature });
  }
}

module.exports = {
  IndependentVerificationEngine,
  EvidenceRegistry,
  SecurityGateway,
  ApprovalController,
  ProductionReadinessGate
};
