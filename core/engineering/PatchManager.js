/**
 * 🦅 GARUDA OS — PATCH MANAGER & ROLLBACK ENGINE
 * Atomic Multi-File Patching with Syntax Pre-Flight & Instant Rollback
 * Spec: GARUDA Autonomous Intelligence Transformation Section 3
 */

const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");
const { SecurityGateway } = require("../governance/SecurityGateway");
let babelParser = null;
try {
  babelParser = require("@babel/parser");
} catch (_) {}

class RollbackManager {
  constructor(options = {}) {
    this.backupDir = options.backupDir || path.resolve(__dirname, "../../data/backups/engineering");
    this.snapshots = new Map(); // snapshotId -> { files: Map(relPath -> content) }
    this.ensureDirectory();
  }

  ensureDirectory() {
    if (!fs.existsSync(this.backupDir)) {
      fs.mkdirSync(this.backupDir, { recursive: true });
    }
  }

  createSnapshot(snapshotId, filePaths = [], rootPath) {
    const fileMap = new Map();
    for (const f of filePaths) {
      const full = path.isAbsolute(f) ? f : path.join(rootPath, f);
      if (fs.existsSync(full)) {
        fileMap.set(full, fs.readFileSync(full, "utf8"));
      } else {
        fileMap.set(full, null); // Marked as non-existent (new file)
      }
    }

    this.snapshots.set(snapshotId, fileMap);
    return snapshotId;
  }

  rollback(snapshotId) {
    const fileMap = this.snapshots.get(snapshotId);
    if (!fileMap) {
      throw new Error(`ROLLBACK_ERROR: Snapshot '${snapshotId}' not found`);
    }

    const restored = [];
    for (const [fullPath, content] of fileMap.entries()) {
      if (content === null) {
        if (fs.existsSync(fullPath)) {
          fs.unlinkSync(fullPath);
          restored.push({ path: fullPath, action: "DELETED_NEW_FILE" });
        }
      } else {
        fs.writeFileSync(fullPath, content, "utf8");
        restored.push({ path: fullPath, action: "RESTORED_ORIGINAL" });
      }
    }

    return restored;
  }
}

class PatchManager {
  constructor(options = {}) {
    this.rootPath = (typeof options === "string" ? options : options.rootPath) || path.resolve(__dirname, "../../");
    this.rollbackManager = new RollbackManager();
    const secOpts = (typeof options === "object" && options && options.securityGateway) ? options.securityGateway : new SecurityGateway({ rootDirectory: this.rootPath });
    this.securityGateway = secOpts;
  }

  validateSyntax(content, ext = ".js") {
    const extLower = String(ext || "").toLowerCase();
    if (extLower === ".json") {
      try {
        JSON.parse(content);
        return { valid: true };
      } catch (err) {
        return { valid: false, error: err.message };
      }
    }

    if ([".js", ".mjs", ".cjs", ".jsx"].includes(extLower)) {
      if (babelParser) {
        try {
          babelParser.parse(content, {
            sourceType: "unambiguous",
            plugins: ["jsx", "classProperties", "optionalChaining", "nullishCoalescingOperator"]
          });
          return { valid: true };
        } catch (err) {
          return { valid: false, error: err.message };
        }
      }
      // Fallback if babel parser unavailable
      try {
        new Function(content);
        return { valid: true };
      } catch (err) {
        if (/import|export|jsx/i.test(content)) {
          return { valid: true, note: "Contains modules/JSX" };
        }
        return { valid: false, error: err.message };
      }
    }

    return { valid: true };
  }

  applyAtomicPatch(patchPayload) {
    let files = [];
    let patchId = `patch_${Date.now()}`;
    let allowProtectedFiles = false;

    if (Array.isArray(patchPayload)) {
      files = patchPayload;
    } else if (patchPayload && typeof patchPayload === "object") {
      files = patchPayload.files || [];
      patchId = patchPayload.patchId || patchId;
      allowProtectedFiles = Boolean(patchPayload.allowProtectedFiles);
    }

    // 0. Pre-flight security validation: verify safe path & protected file boundaries
    for (const item of files) {
      this.securityGateway.assertSafePath(item.path);
      this.securityGateway.assertNotProtectedFile(item.path, allowProtectedFiles);
    }

    // files: [{ path, content, reason }]
    const filePaths = files.map(f => f.path);
    const snapshotId = `snap_${patchId}_${Date.now()}`;

    // 1. Snapshot originals
    this.rollbackManager.createSnapshot(snapshotId, filePaths, this.rootPath);

    try {
      const modified = [];
      for (const item of files) {
        const full = this.securityGateway.assertSafePath(item.path);
        const dir = path.dirname(full);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }

        // Validate syntax
        const ext = path.extname(full);
        const syntaxCheck = this.validateSyntax(item.content, ext);
        if (!syntaxCheck.valid) {
          throw new Error(`SYNTAX_ERROR in ${item.path}: ${syntaxCheck.error}`);
        }

        fs.writeFileSync(full, item.content, "utf8");
        modified.push({ path: item.path, size: item.content.length, reason: item.reason || "Patch modification" });
      }

      return {
        success: true,
        snapshotId,
        modifiedFiles: modified
      };
    } catch (err) {
      // Automatic Rollback on failure
      this.rollbackManager.rollback(snapshotId);
      throw new Error(`PATCH_FAILED_AUTOMATICALLY_ROLLED_BACK: ${err.message}`);
    }
  }
}

class TestExecutionEngine {
  runCommand(command, cwd) {
    try {
      const output = execSync(command, { cwd: cwd || path.resolve(__dirname, "../../"), encoding: "utf8", timeout: 30000 });
      return { success: true, exitCode: 0, output };
    } catch (err) {
      return {
        success: false,
        exitCode: err.status || 1,
        output: err.stdout || "",
        error: err.stderr || err.message
      };
    }
  }

  runSyntaxCheck(filePath) {
    const full = path.resolve(filePath);
    return this.runCommand(`node -c "${full}"`);
  }
}

class DebuggingAgent {
  diagnoseFailure({ command, output, error, exitCode }) {
    const analysis = {
      severity: exitCode === 0 ? "NONE" : "CRITICAL",
      rootCause: "UNKNOWN",
      recommendedFix: "Inspect logs"
    };

    const combined = `${output}\n${error}`;
    if (combined.includes("Cannot find module")) {
      const missing = combined.match(/Cannot find module ['"]([^'"]+)['"]/);
      analysis.rootCause = `MISSING_MODULE: ${missing ? missing[1] : "Unknown module"}`;
      analysis.recommendedFix = `Install missing dependency or verify relative import path.`;
    } else if (combined.includes("SyntaxError")) {
      analysis.rootCause = `SYNTAX_ERROR: Unexpected token or malformed grammar.`;
      analysis.recommendedFix = `Run node -c to pinpoint line and column.`;
    } else if (combined.includes("TypeError")) {
      analysis.rootCause = `TYPE_ERROR: Invoking undefined method or accessing property of null.`;
      analysis.recommendedFix = `Add defensive guard or null-check.`;
    }

    return analysis;
  }
}

module.exports = {
  PatchManager,
  RollbackManager,
  TestExecutionEngine,
  DebuggingAgent
};
