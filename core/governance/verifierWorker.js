/**
 * 🦅 GARUDA OS — ISOLATED VERIFIER WORKER PROCESS
 * Runs in a separate OS process isolated from general agent memory.
 * Possesses exclusive access to the isolated verifier key located OUTSIDE repo tree.
 * 
 * ANTI-SIGNING-ORACLE ARCHITECTURE:
 * Verifier refuses to sign arbitrary hashes or pre-supplied outputs passed by agents.
 * Verifier independently executes the test commands in its own process, captures real output,
 * computes the SHA-256 evidence digest, and signs ONLY its own independently observed execution result.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const OUTSIDE_REPO_KEY_PATH = path.join(
  process.env.USERPROFILE || process.env.HOME || "",
  ".garuda",
  "keys",
  "verifier_isolated.key"
);

function loadSecretKey(customKeyPath) {
  const targetPath = customKeyPath || process.env.GARUDA_VERIFIER_KEY || OUTSIDE_REPO_KEY_PATH;
  if (!fs.existsSync(targetPath)) {
    throw new Error(`VERIFIER_KEY_MISSING: Isolated verifier key not found at ${targetPath}`);
  }
  return fs.readFileSync(targetPath, "utf8").trim();
}

function verifySignature(key, sha256Hash, providedSignature) {
  const expectedSignature = crypto.createHmac("sha256", key).update(sha256Hash).digest("hex");
  const bufExpected = Buffer.from(expectedSignature, "hex");
  const bufProvided = Buffer.from(providedSignature, "hex");
  if (bufExpected.length !== bufProvided.length) return false;
  return crypto.timingSafeEqual(bufExpected, bufProvided);
}

// Read payload from stdin
let inputBuffer = "";
process.stdin.setEncoding("utf8");

process.stdin.on("data", chunk => {
  inputBuffer += chunk;
});

process.stdin.on("end", () => {
  try {
    if (!inputBuffer.trim()) {
      throw new Error("EMPTY_INPUT_PAYLOAD: Expected JSON on stdin");
    }

    const request = JSON.parse(inputBuffer);
    const secretKey = loadSecretKey(request.keyPath);

    // 1. REFUSE SIGNING ORACLE ATTEMPTS
    if (request.action === "sign" || request.action === "signArbitraryHash" || request.action === "signHash") {
      throw new Error("ORACLE_SIGNING_REFUSED: Verifier refuses to sign arbitrary or agent-supplied hashes. Verifier must execute tests directly via action 'executeAndSign'.");
    }

    // 2. INDEPENDENT TEST EXECUTION AND SIGNING
    if (request.action === "executeAndSign") {
      const { taskId, agentId, evidenceType, testCommand, testArgs = [], workingDir = process.cwd(), expectedArtifacts = [] } = request.payload || {};
      
      if (!taskId || !agentId || !evidenceType || !testCommand) {
        throw new Error("INVALID_PAYLOAD: Missing taskId, agentId, evidenceType, or testCommand");
      }

      // Execute test command directly in verifier worker process
      const child = spawnSync(testCommand, testArgs, {
        cwd: workingDir,
        encoding: "utf8",
        timeout: 30000,
        env: { ...process.env, NODE_ENV: "test" }
      });

      if (child.error) {
        process.stdout.write(JSON.stringify({
          success: false,
          reason: "TEST_EXECUTION_SPAWN_ERROR",
          error: child.error.message
        }));
        process.exit(0);
      }

      if (child.status !== 0) {
        process.stdout.write(JSON.stringify({
          success: false,
          reason: "TESTS_FAILED",
          exitCode: child.status,
          output: child.stderr || child.stdout
        }));
        process.exit(0);
      }

      // Verify that expected artifacts exist on disk
      const missingArtifacts = [];
      for (const art of expectedArtifacts) {
        const fullArt = path.isAbsolute(art) ? art : path.join(workingDir, art);
        if (!fs.existsSync(fullArt)) {
          missingArtifacts.push(art);
        }
      }

      if (missingArtifacts.length > 0) {
        process.stdout.write(JSON.stringify({
          success: false,
          reason: "MISSING_EXPECTED_ARTIFACTS",
          missing: missingArtifacts
        }));
        process.exit(0);
      }

      // Real output observed directly by the verifier worker
      const observedOutput = (child.stdout || "").trim();
      const artifactsStr = expectedArtifacts.join(", ");
      const rawEvidence = `${taskId}|${agentId}|${evidenceType}|${artifactsStr}|${observedOutput}`;
      const sha256 = crypto.createHash("sha256").update(rawEvidence).digest("hex");
      const signature = crypto.createHmac("sha256", secretKey).update(sha256).digest("hex");
      const evidenceId = `ev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      const result = {
        success: true,
        evidenceId,
        taskId,
        agentId,
        evidenceType,
        artifactPath: artifactsStr,
        sha256,
        signature,
        signedAt: new Date().toISOString(),
        verifiedExitCode: 0,
        observedOutputSnippet: observedOutput.substring(0, 200)
      };

      process.stdout.write(JSON.stringify(result));
      process.exit(0);
    } else if (request.action === "verify") {
      const { sha256, signature } = request.payload || {};
      if (!sha256 || !signature) {
        throw new Error("INVALID_PAYLOAD: Missing sha256 or signature");
      }

      const valid = verifySignature(secretKey, sha256, signature);
      process.stdout.write(JSON.stringify({ success: true, valid }));
      process.exit(0);
    } else {
      throw new Error(`UNKNOWN_ACTION: Action '${request.action}' not recognized`);
    }
  } catch (err) {
    process.stderr.write(JSON.stringify({ success: false, error: err.message }));
    process.exit(1);
  }
});
