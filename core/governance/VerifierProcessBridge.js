/**
 * 🦅 GARUDA OS — VERIFIER PROCESS BRIDGE
 * Spawns an isolated child process to execute tests and cryptographic evidence signing.
 * Eliminates signing keys from parent agent memory and enforces independent test execution.
 */

const { spawnSync } = require("child_process");
const path = require("path");

const WORKER_SCRIPT = path.join(__dirname, "verifierWorker.js");

class VerifierProcessBridge {
  constructor(options = {}) {
    this.workerScript = options.workerScript || WORKER_SCRIPT;
    this.keyPath = options.keyPath || undefined;
  }

  executeWorker(action, payload) {
    const inputPayload = JSON.stringify({
      action,
      payload,
      keyPath: this.keyPath
    });

    const child = spawnSync(process.execPath, [this.workerScript], {
      input: inputPayload,
      encoding: "utf8",
      timeout: 60000,
      env: { ...process.env, NODE_ENV: "production" }
    });

    if (child.error) {
      throw new Error(`VERIFIER_PROCESS_SPAWN_ERROR: ${child.error.message}`);
    }

    if (child.status !== 0) {
      let errMsg = child.stderr || "Unknown child process failure";
      try {
        const parsed = JSON.parse(child.stderr);
        errMsg = parsed.error || errMsg;
      } catch (_) {}
      throw new Error(`VERIFIER_PROCESS_ERROR: ${errMsg}`);
    }

    try {
      return JSON.parse(child.stdout);
    } catch (parseErr) {
      throw new Error(`VERIFIER_OUTPUT_PARSE_ERROR: Failed to parse worker response '${child.stdout}'`);
    }
  }

  /**
   * Verifier independently executes test command and signs ONLY the verified execution result
   */
  executeAndSignIsolated({ taskId, agentId, evidenceType = "AUTOMATED_TEST_PASS", testCommand, testArgs = [], workingDir, expectedArtifacts = [] }) {
    const response = this.executeWorker("executeAndSign", {
      taskId,
      agentId,
      evidenceType,
      testCommand,
      testArgs,
      workingDir,
      expectedArtifacts
    });

    return response;
  }

  /**
   * Attempting to sign arbitrary unverified hashes - worker will refuse!
   */
  signArbitraryHash(payload) {
    return this.executeWorker("sign", payload);
  }

  verifySignatureIsolated({ sha256, signature }) {
    const response = this.executeWorker("verify", { sha256, signature });
    return Boolean(response && response.success && response.valid);
  }
}

module.exports = {
  VerifierProcessBridge
};
