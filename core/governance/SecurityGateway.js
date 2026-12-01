/**
 * 🦅 GARUDA OS — SECURITY GATEWAY & PERMISSION MANAGER
 * Path Traversal Defense, Secret Redaction & Anti-Self-Approval Verification
 * Spec: GARUDA Autonomous Intelligence Transformation Section 7
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

class SecurityGateway {
  constructor(options = {}) {
    this.rootDirectory = path.resolve(options.rootDirectory || path.resolve(__dirname, "../../"));
  }

  assertSafePath(targetPath) {
    if (!targetPath || typeof targetPath !== "string") {
      throw new Error("SECURITY_PATH_TRAVERSAL_BLOCKED: Invalid empty or non-string file path.");
    }

    // 1. Block null byte injection
    if (targetPath.indexOf("\0") !== -1) {
      throw new Error(`SECURITY_PATH_TRAVERSAL_BLOCKED: Null byte detected in path '${targetPath}'`);
    }

    // 2. Block UNC network paths (\\server\share or //server/share)
    if (targetPath.startsWith("\\\\") || targetPath.startsWith("//")) {
      throw new Error(`SECURITY_PATH_TRAVERSAL_BLOCKED: UNC network paths are strictly forbidden: '${targetPath}'`);
    }

    // 3. Block Windows drive-relative paths (e.g. C:foo without slash)
    if (/^[A-Za-z]:[^\\\/]/.test(targetPath)) {
      throw new Error(`SECURITY_PATH_TRAVERSAL_BLOCKED: Drive-relative paths are forbidden: '${targetPath}'`);
    }

    // 4. Resolve against repository root
    const resolved = path.isAbsolute(targetPath) ? path.normalize(targetPath) : path.resolve(this.rootDirectory, targetPath);
    const rootNorm = path.normalize(this.rootDirectory).toLowerCase();
    const resolvedNorm = path.normalize(resolved).toLowerCase();

    // Check if path escapes root directory
    if (!resolvedNorm.startsWith(rootNorm + path.sep) && resolvedNorm !== rootNorm) {
      throw new Error(`SECURITY_PATH_TRAVERSAL_BLOCKED: Attempted access outside repository boundaries: '${targetPath}'`);
    }

    // 5. Symlink and junction escape check (expand native realpath of nearest existing ancestor)
    let checkPath = resolved;
    while (checkPath && checkPath !== path.dirname(checkPath)) {
      if (fs.existsSync(checkPath)) {
        try {
          const real = fs.realpathSync.native ? fs.realpathSync.native(checkPath) : fs.realpathSync(checkPath);
          const realNorm = path.normalize(real).toLowerCase();
          if (!realNorm.startsWith(rootNorm + path.sep) && realNorm !== rootNorm) {
            throw new Error(`SECURITY_PATH_TRAVERSAL_BLOCKED: Symlink or junction escape detected: '${targetPath}' resolves to outside root '${real}'`);
          }
        } catch (err) {
          if (err.message.includes("SECURITY_PATH_TRAVERSAL_BLOCKED")) throw err;
        }
        break;
      }
      checkPath = path.dirname(checkPath);
    }

    return resolved;
  }

  assertNotProtectedFile(targetPath, allowProtected = false) {
    if (allowProtected) return true;
    const resolved = this.assertSafePath(targetPath);
    const rel = path.relative(this.rootDirectory, resolved).replace(/\\/g, "/");

    const protectedPatterns = [
      /^core\/governance(?:\/|$)/i,
      /^core\/govern~[0-9]/i,
      /^\.garuda\/keys(?:\/|$)/i,
      /^data\/keys(?:\/|$)/i,
      /^\.env(?:\.|$)/i,
      /^GARUDA_MASTER_PROMPT\.md$/i,
      /^GARUDA_BASELINE_AUDIT_BRIEF\.md$/i
    ];

    // Check direct relative path
    for (const pattern of protectedPatterns) {
      if (pattern.test(rel)) {
        throw new Error(`PROTECTED_GOVERNANCE_FILE_MUTATION_BLOCKED: Agents are strictly prohibited from modifying governance file '${rel}'`);
      }
    }

    // 8.3 short name and symlink canonical resolution check
    let canonicalCheck = resolved;
    while (canonicalCheck && canonicalCheck !== path.dirname(canonicalCheck)) {
      if (fs.existsSync(canonicalCheck)) {
        try {
          const canonicalReal = fs.realpathSync.native ? fs.realpathSync.native(canonicalCheck) : fs.realpathSync(canonicalCheck);
          const canonicalRel = path.relative(this.rootDirectory, canonicalReal).replace(/\\/g, "/");
          for (const pattern of protectedPatterns) {
            if (pattern.test(canonicalRel)) {
              throw new Error(`PROTECTED_GOVERNANCE_FILE_MUTATION_BLOCKED: Agents are strictly prohibited from modifying canonical governance file '${canonicalRel}'`);
            }
          }
        } catch (err) {
          if (err.message.includes("PROTECTED_GOVERNANCE_FILE_MUTATION_BLOCKED")) throw err;
        }
        break;
      }
      canonicalCheck = path.dirname(canonicalCheck);
    }

    return true;
  }

  assertSafeRead(targetPath) {
    if (!targetPath || typeof targetPath !== "string") {
      throw new Error("SECURITY_READ_DENIED: Invalid path");
    }

    const normalized = targetPath.replace(/\\/g, "/");
    const protectedReadPatterns = [
      /verifier_isolated\.key/i,
      /founder_gate\.key/i,
      /\.garuda\/keys/i,
      /data\/keys/i,
      /^\.env(?:\.|$)/i,
      /\/\.env(?:\.|$)/i
    ];

    for (const pat of protectedReadPatterns) {
      if (pat.test(normalized)) {
        throw new Error(`SECURITY_PROTECTED_KEY_READ_DENIED: Read access to cryptographic key or secret file '${targetPath}' is strictly denied to agent code.`);
      }
    }
    return true;
  }

  redactSecrets(text) {
    if (typeof text !== "string") return text;
    let sanitized = text;
    sanitized = sanitized.replace(/(Bearer\s+)[A-Za-z0-9_\-\.]{8,}/gi, "$1[REDACTED_SECRET]");
    sanitized = sanitized.replace(/(sec_live_[A-Za-z0-9_]{6,})/gi, "[REDACTED_LIVE_SECRET]");
    sanitized = sanitized.replace(/(sk-[A-Za-z0-9_-]{20,})/gi, "[REDACTED_API_KEY]");
    sanitized = sanitized.replace(/(AIza[0-9A-Za-z-_]{35})/gi, "[REDACTED_GOOGLE_KEY]");
    sanitized = sanitized.replace(/(rzp_(?:test|live)_[a-zA-Z0-9]{14})/gi, "[REDACTED_RAZORPAY_SECRET]");
    return sanitized;
  }

  validateInput(input) {
    if (typeof input === "string") {
      if (/;\s*(rm\s+-rf|format\s+[a-z]:|del\s+\/f\/s\/q)/i.test(input)) {
        throw new Error("MALICIOUS_INPUT_BLOCKED: Dangerous destructive system command pattern detected.");
      }
    }
    return true;
  }
}

class FounderTokenAuthority {
  constructor(options = {}) {
    this.keyPath = options.keyPath || path.join(
      process.env.USERPROFILE || process.env.HOME || "",
      ".garuda",
      "keys",
      "founder_gate.key"
    );
    this.consumedNonces = new Set();
  }

  loadSecret() {
    if (!fs.existsSync(this.keyPath)) {
      throw new Error(`FOUNDER_KEY_MISSING: Founder gate key file not found at ${this.keyPath}`);
    }
    return fs.readFileSync(this.keyPath, "utf8").trim();
  }

  mintToken({ actionType, taskId, expiresInSeconds = 300 }) {
    const secret = this.loadSecret();
    const nonce = crypto.randomBytes(16).toString("hex");
    const expiresAt = Date.now() + (expiresInSeconds * 1000);
    const payload = {
      actionType,
      taskId,
      nonce,
      expiresAt,
      founderId: "founder_praveen"
    };
    const payloadB64 = Buffer.from(JSON.stringify(payload)).toString("base64");
    const signature = crypto.createHmac("sha256", secret).update(payloadB64).digest("hex");
    return `${payloadB64}.${signature}`;
  }

  verifyToken(token, expectedActionType, expectedTaskId) {
    if (!token || typeof token !== "string" || !token.includes(".")) {
      throw new Error("INVALID_FOUNDER_TOKEN_FORMAT: Expected <base64>.<hmac>");
    }

    const [payloadB64, providedSig] = token.split(".");
    let payload;
    try {
      payload = JSON.parse(Buffer.from(payloadB64, "base64").toString("utf8"));
    } catch (_) {
      throw new Error("INVALID_FOUNDER_TOKEN_PAYLOAD: Corrupted base64 payload");
    }

    const secret = this.loadSecret();
    const expectedSig = crypto.createHmac("sha256", secret).update(payloadB64).digest("hex");
    const bufExpected = Buffer.from(expectedSig, "hex");
    const bufProvided = Buffer.from(providedSig, "hex");

    if (bufExpected.length !== bufProvided.length || !crypto.timingSafeEqual(bufExpected, bufProvided)) {
      throw new Error("FORGED_FOUNDER_TOKEN: Cryptographic signature mismatch");
    }

    if (Date.now() > payload.expiresAt) {
      throw new Error("EXPIRED_FOUNDER_TOKEN: Token validity window has elapsed");
    }

    if (payload.actionType !== expectedActionType) {
      throw new Error(`FOUNDER_TOKEN_ACTION_MISMATCH: Expected action '${expectedActionType}', got '${payload.actionType}'`);
    }

    if (expectedTaskId && payload.taskId !== expectedTaskId) {
      throw new Error(`FOUNDER_TOKEN_TASK_MISMATCH: Expected taskId '${expectedTaskId}', got '${payload.taskId}'`);
    }

    if (this.consumedNonces.has(payload.nonce)) {
      throw new Error(`TOKEN_REPLAY_ATTEMPT_BLOCKED: Nonce '${payload.nonce}' has already been consumed`);
    }

    this.consumedNonces.add(payload.nonce);
    return { valid: true, payload };
  }
}

class ApprovalController {
  constructor(options = {}) {
    this.tokenAuthority = new FounderTokenAuthority(options);
    this.founderRequiredActions = new Set([
      "PRODUCTION_DEPLOYMENT",
      "PRODUCTION_DEPLOY",
      "DEPLOY",
      "FINANCIAL_TRANSACTION",
      "TREASURY_TRANSFER",
      "PAYMENT",
      "COMMERCIAL_COMMITMENT",
      "COMMERCIAL_PRICING_COMMITMENT",
      "COMMERCIAL_PROPOSAL_DISPATCH",
      "CONTRACT_ACCEPTANCE",
      "CUSTOMER_COMMUNICATION_DISPATCH",
      "EXTERNAL_LIVE_OUTREACH",
      "GIT_PUSH_REMOTE",
      "GIT_PUSH",
      "GIT_COMMIT",
      "DESTRUCTIVE_DATABASE_OPERATION",
      "SECURITY_POLICY_MUTATION",
      "CREDENTIAL_ESCALATION"
    ]);
  }

  verifyApproval({ taskId, actionType, implementingAgentId, approvingAgentId, founderApprovalToken = null }) {
    // 1. Anti-Self-Approval Law (Implementing agent cannot approve its own work)
    if (implementingAgentId && approvingAgentId && implementingAgentId === approvingAgentId) {
      throw new Error(`SELF_APPROVAL_PROHIBITED: Agent '${implementingAgentId}' attempted to approve its own implementation for task '${taskId}'`);
    }

    // 2. Supreme Founder Gate
    if (this.founderRequiredActions.has(actionType)) {
      if (!founderApprovalToken) {
        return {
          approved: false,
          status: "HUMAN_APPROVAL_REQUIRED",
          reason: `FOUNDER_APPROVAL_MANDATE: Action '${actionType}' strictly requires Founder Praveen Mahawar explicit authorization.`
        };
      }

      try {
        const verifyRes = this.tokenAuthority.verifyToken(founderApprovalToken, actionType, taskId);
        return {
          approved: true,
          status: "APPROVED_BY_FOUNDER",
          actionType,
          approvingAgentId: "founder_praveen",
          tokenDetails: verifyRes.payload
        };
      } catch (err) {
        return {
          approved: false,
          status: "FOUNDER_TOKEN_REJECTED",
          reason: `FOUNDER_TOKEN_VERIFICATION_FAILED: ${err.message}`
        };
      }
    }

    return {
      approved: true,
      status: "APPROVED",
      actionType,
      approvingAgentId
    };
  }
}

class ProductionReadinessGate {
  constructor() {
    this.approvalController = new ApprovalController();
  }

  evaluateReadiness({ testSuiteExitCode, independentVerificationPassed, founderApprovalToken = null }) {
    if (testSuiteExitCode !== 0) {
      return { ready: false, reason: "TEST_SUITE_FAILURES: Exit code must be 0" };
    }

    if (!independentVerificationPassed) {
      return { ready: false, reason: "INDEPENDENT_VERIFICATION_PENDING" };
    }

    if (!founderApprovalToken) {
      return { ready: false, reason: "FOUNDER_APPROVAL_REQUIRED_FOR_PRODUCTION" };
    }

    return { ready: true, status: "PRODUCTION_READY" };
  }
}

module.exports = {
  SecurityGateway,
  FounderTokenAuthority,
  ApprovalController,
  ProductionReadinessGate
};
