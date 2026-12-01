/**
 * 🦅 GARUDA OS — ENGINEERING AGENT & DEPLOYMENT CONTROLLER
 * Full Lifecycle Software Engineering, LLM-Backed Autonomous Patching, Build Verification & Deployment Gates
 * Spec: GARUDA Autonomous Intelligence Transformation Section 3 & Section 15
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { RepositoryAnalyzer, ArchitectureAnalyzer } = require("./RepositoryAnalyzer");
const { PatchManager, RollbackManager, TestExecutionEngine, DebuggingAgent } = require("./PatchManager");
const { ModelRouter } = require("../intelligence/ModelRouter");

class DeploymentController {
  constructor() {
    this.productionDeploymentsLocked = true; // Permanent Founder Gate
  }

  requestProductionDeployment({ commitSha, artifacts = [], founderApprovalToken = null }) {
    if (!founderApprovalToken) {
      return {
        allowed: false,
        status: "HUMAN_APPROVAL_REQUIRED",
        reason: "MANDATORY_FOUNDER_GATE: Production deployments strictly require explicit Founder Praveen Mahawar authorization."
      };
    }

    return {
      allowed: true,
      status: "APPROVED_FOR_RELEASE",
      commitSha,
      artifacts
    };
  }
}

class EngineeringAgent {
  constructor(options = {}) {
    this.rootPath = options.rootPath || path.resolve(__dirname, "../../");
    this.repoAnalyzer = new RepositoryAnalyzer({ rootPath: this.rootPath });
    this.archAnalyzer = new ArchitectureAnalyzer({ rootPath: this.rootPath });
    this.patchManager = new PatchManager({ rootPath: this.rootPath, securityGateway: options.securityGateway });
    this.testEngine = new TestExecutionEngine();
    this.debugger = new DebuggingAgent();
    this.deployment = new DeploymentController();
    this.modelRouter = options.modelRouter || null;
  }

  getRouter() {
    if (!this.modelRouter) {
      this.modelRouter = new ModelRouter();
    }
    return this.modelRouter;
  }

  inspectTargetFiles(targetFiles = []) {
    const inspected = [];
    for (const filePath of targetFiles) {
      const safeFull = this.patchManager.securityGateway.assertSafePath(filePath);
      this.patchManager.securityGateway.assertSafeRead(filePath);
      this.patchManager.securityGateway.assertSafeRead(safeFull);

      const rel = path.relative(this.rootPath, safeFull).replace(/\\/g, "/");
      if (!fs.existsSync(safeFull)) {
        inspected.push({ path: rel, fullPath: safeFull, exists: false, content: "", sha256: null, imports: [] });
        continue;
      }

      const stat = fs.statSync(safeFull);
      if (!stat.isFile()) {
        inspected.push({ path: rel, fullPath: safeFull, exists: true, isDirectory: stat.isDirectory(), size: 0, content: "", sha256: null, imports: [] });
        continue;
      }

      const content = fs.readFileSync(safeFull, "utf8");
      const sha256 = crypto.createHash("sha256").update(content).digest("hex");
      const imports = this.archAnalyzer.inspectFileImports(safeFull);
      inspected.push({
        path: rel,
        fullPath: safeFull,
        exists: true,
        size: content.length,
        sha256,
        imports,
        content
      });
    }
    return inspected;
  }

  async executeEngineeringTask({ taskId, patchFiles = [], testCommand = null }) {
    const report = {
      taskId,
      patchStatus: "PENDING",
      testStatus: "NOT_RUN",
      passed: null,
      exitCode: null,
      auditResult: "CLEAN"
    };

    // 1. Apply Atomic Patch if files are provided
    if (patchFiles && patchFiles.length > 0) {
      const patchRes = this.patchManager.applyAtomicPatch({
        patchId: taskId,
        files: patchFiles
      });
      report.patchStatus = "APPLIED";
      report.modifiedFiles = patchRes.modifiedFiles;
      report.snapshotId = patchRes.snapshotId;
    }

    // 2. Run automated test if provided
    if (testCommand) {
      const testRes = this.testEngine.runCommand(testCommand, this.rootPath);
      report.testStatus = testRes.success ? "PASS" : "FAIL";
      report.passed = testRes.success;
      report.exitCode = testRes.exitCode;
      report.testOutput = [testRes.output, testRes.error].filter(Boolean).join("\n").trim();

      if (!testRes.success) {
        report.diagnosis = this.debugger.diagnoseFailure({
          command: testCommand,
          output: testRes.output,
          error: testRes.error,
          exitCode: testRes.exitCode
        });

        // Automatically rollback if patch failed tests
        if (report.snapshotId) {
          this.patchManager.rollbackManager.rollback(report.snapshotId);
          report.patchStatus = "ROLLED_BACK_DUE_TO_TEST_FAILURE";
        }
      }
    }

    return report;
  }

  async diagnoseAndProposePatch({
    taskId,
    objective,
    targetFiles = [],
    testCommand = null,
    baselineTestResult = null,
    reviewerCritique = null,
    previousAttemptError = null
  }) {
    const inspected = this.inspectTargetFiles(targetFiles);
    let baseline = baselineTestResult;
    if (!baseline && testCommand) {
      baseline = this.testEngine.runCommand(testCommand, this.rootPath);
    }

    const combinedBaselineOutput = baseline
      ? [baseline.output, baseline.error].filter(Boolean).join("\n").trim()
      : "No baseline test executed";

    const diagnosis = baseline && !baseline.success
      ? this.debugger.diagnoseFailure({
          command: testCommand,
          output: baseline.output,
          error: baseline.error,
          exitCode: baseline.exitCode
        })
      : null;

    const router = this.getRouter();
    const systemPrompt = [
      "You are the GARUDA Engineering Lead (Workstream B).",
      "Analyze the exact file contents and real test failure output to produce a clean, defensive, bug-free code fix.",
      "Rules:",
      "- Never emit TODO, FIXME, or placeholder stubs.",
      "- Preserve exported APIs, function signatures, and return value types (e.g. return a number, NOT a string via .toFixed()).",
      "- Address all edge cases (invalid types, negative inputs, out-of-bounds values) and any reviewer critique.",
      "- Only modify allowed target files using their exact relative paths.",
      "- Return STRICT JSON ONLY matching this schema:",
      '{"rootCause":"...","summary":"...","proposedAction":"...","confidence":0.0-1.0,"files":[{"path":"relative/path.js","reason":"...","content":"FULL_VALID_FILE_CONTENT"}]}'
    ].join("\n");

    const perFileLimit = Math.max(8000, Math.floor(24000 / Math.max(inspected.length, 1)));
    const fileSections = inspected.map((f) => {
      const body = f.content.length > perFileLimit
        ? `${f.content.slice(0, perFileLimit)}\n/* [TRUNCATED: ${f.content.length - perFileLimit} more chars] */`
        : f.content;
      return `FILE: ${f.path} (exists=${f.exists}, truncated=${f.content.length > perFileLimit}, sha256=${f.sha256 || "none"})\n\`\`\`\n${body}\n\`\`\``;
    }).join("\n\n");

    const prompt = [
      `TASK ID: ${taskId}`,
      `OBJECTIVE: ${objective}`,
      fileSections,
      testCommand ? `TEST COMMAND: ${testCommand}` : "",
      `OBSERVED TEST OUTPUT (exitCode=${baseline ? baseline.exitCode : "N/A"}):\n${combinedBaselineOutput.slice(0, 3000)}`,
      diagnosis ? `DIAGNOSTIC CLASSIFIER: ${JSON.stringify(diagnosis)}` : "",
      reviewerCritique ? `REVIEWER CRITIQUE TO INCORPORATE:\n${typeof reviewerCritique === "string" ? reviewerCritique : JSON.stringify(reviewerCritique)}` : "",
      previousAttemptError ? `PREVIOUS PATCH ATTEMPT FAILED WITH:\n${String(previousAttemptError).slice(0, 2000)}` : "",
      "Return STRICT JSON ONLY."
    ].filter(Boolean).join("\n\n");

    const llmRes = await router.routeAndExecute({
      taskType: "CODE_GENERATION",
      prompt,
      context: {
        systemPrompt,
        temperature: 0.1,
        maxOutputTokens: 3072,
        jsonMode: true
      }
    });

    const telemetry = {
      provider: llmRes.provider,
      routedProvider: llmRes.routedProvider,
      model: llmRes.model,
      tokensUsed: llmRes.tokensUsed || 0,
      costEstimateUSD: llmRes.costEstimateUSD || 0,
      latencyMs: llmRes.latencyMs || 0,
      isMockFallback: Boolean(llmRes.isMockFallback)
    };

    if (llmRes.isMockFallback) {
      return {
        success: false,
        llmBacked: false,
        reason: llmRes.primaryError || "LOCAL_FALLBACK_CANNOT_GENERATE_SAFE_PATCH",
        inspected,
        baseline,
        diagnosis,
        files: [],
        telemetry
      };
    }

    const parsed = ModelRouter.parseJsonFromContent(llmRes.content);
    if (!parsed || !Array.isArray(parsed.files) || parsed.files.length === 0) {
      return {
        success: false,
        llmBacked: true,
        reason: "MALFORMED_OR_EMPTY_PATCH_JSON",
        rawContent: llmRes.content,
        inspected,
        baseline,
        diagnosis,
        files: [],
        telemetry
      };
    }

    // Security, Target-Allowlist & Syntax pre-flight on every proposed file
    const allowedRelPaths = new Set(
      inspected.map((f) => f.path.toLowerCase())
    );
    const validatedFiles = [];
    for (const item of parsed.files) {
      if (!item || !item.path || typeof item.content !== "string") continue;
      const safeFull = this.patchManager.securityGateway.assertSafePath(item.path);
      this.patchManager.securityGateway.assertNotProtectedFile(item.path, false);
      const normalizedRel = path.relative(this.rootPath, safeFull).replace(/\\/g, "/");
      if (allowedRelPaths.size > 0 && !allowedRelPaths.has(normalizedRel.toLowerCase())) {
        return {
          success: false,
          llmBacked: true,
          reason: `UNAUTHORIZED_TARGET_FILE_MODIFICATION: Proposed path '${normalizedRel}' is outside allowed targetFiles [${Array.from(allowedRelPaths).join(", ")}]`,
          inspected,
          baseline,
          diagnosis,
          files: [],
          telemetry
        };
      }
      const ext = path.extname(item.path);
      const syntax = this.patchManager.validateSyntax(item.content, ext);
      if (!syntax.valid) {
        return {
          success: false,
          llmBacked: true,
          reason: `PROPOSED_SYNTAX_ERROR in ${item.path}: ${syntax.error}`,
          inspected,
          baseline,
          diagnosis,
          files: [],
          telemetry
        };
      }
      validatedFiles.push({
        path: normalizedRel,
        content: item.content,
        reason: item.reason || parsed.summary || "LLM-synthesized fix"
      });
    }

    return {
      success: validatedFiles.length > 0,
      llmBacked: true,
      rootCause: String(parsed.rootCause || diagnosis?.rootCause || "Identified defect"),
      summary: String(parsed.summary || "Patch synthesized"),
      proposedAction: String(parsed.proposedAction || "Apply atomic patch and verify via unit tests"),
      confidence: typeof parsed.confidence === "number" ? Math.min(1, Math.max(0, parsed.confidence)) : 0.9,
      files: validatedFiles,
      inspected,
      baseline,
      diagnosis,
      telemetry
    };
  }

  async executeAutonomousRepair({
    taskId,
    objective,
    targetFiles = [],
    testCommand,
    maxAttempts = 2,
    precomputedProposal = null,
    reviewerCritique = null
  }) {
    // Section 15 Zero-Loop Law: hard cap retries to <= 2
    const boundedMaxAttempts = Math.min(Math.max(1, Number(maxAttempts) || 2), 2);
    let lastError = null;
    let proposal = precomputedProposal;
    const attemptLogs = [];

    for (let attempt = 1; attempt <= boundedMaxAttempts; attempt++) {
      if (!proposal || !Array.isArray(proposal.files) || proposal.files.length === 0 || attempt > 1) {
        proposal = await this.diagnoseAndProposePatch({
          taskId: `${taskId}_attempt_${attempt}`,
          objective,
          targetFiles,
          testCommand,
          reviewerCritique,
          previousAttemptError: lastError
        });
      }

      if (
        attempt === 1 &&
        proposal &&
        Array.isArray(proposal.files) &&
        proposal.files.length > 0 &&
        Array.isArray(targetFiles) &&
        targetFiles.length > 0
      ) {
        const allowedSet = new Set(
          targetFiles.map((tf) => path.relative(this.rootPath, this.patchManager.securityGateway.assertSafePath(tf)).replace(/\\/g, "/").toLowerCase())
        );
        for (const pf of proposal.files) {
          const safeFull = this.patchManager.securityGateway.assertSafePath(pf.path);
          const rel = path.relative(this.rootPath, safeFull).replace(/\\/g, "/");
          if (!allowedSet.has(rel.toLowerCase())) {
            throw new Error(`UNAUTHORIZED_TARGET_FILE_MODIFICATION: Precomputed proposal targets '${rel}' outside [${Array.from(allowedSet).join(", ")}]`);
          }
        }
      }

      if (!proposal.success || proposal.files.length === 0) {
        lastError = proposal.reason || "Failed to generate valid patch";
        attemptLogs.push({ attempt, status: "PROPOSAL_FAILED", reason: lastError });
        if (!proposal.llmBacked && proposal.telemetry?.isMockFallback) {
          return {
            success: false,
            taskId,
            attemptsUsed: attempt,
            attemptLogs,
            patchStatus: "SKIPPED_OFFLINE_FALLBACK",
            testStatus: "NOT_RUN",
            error: lastError,
            llmBacked: false
          };
        }
        continue;
      }

      const execReport = await this.executeEngineeringTask({
        taskId: `${taskId}_exec_${attempt}`,
        patchFiles: proposal.files,
        testCommand
      });

      if (!testCommand || execReport.passed) {
        const artifactSha256Map = {};
        for (const mf of execReport.modifiedFiles || []) {
          const full = this.patchManager.securityGateway.assertSafePath(mf.path);
          if (fs.existsSync(full)) {
            artifactSha256Map[mf.path] = crypto
              .createHash("sha256")
              .update(fs.readFileSync(full, "utf8"))
              .digest("hex");
          }
        }
        attemptLogs.push({ attempt, status: "PASSED", snapshotId: execReport.snapshotId });
        return {
          success: true,
          taskId,
          attemptsUsed: attempt,
          attemptLogs,
          patchStatus: execReport.patchStatus,
          testStatus: execReport.testStatus,
          exitCode: execReport.exitCode,
          testOutput: execReport.testOutput,
          modifiedFiles: execReport.modifiedFiles || [],
          snapshotId: execReport.snapshotId,
          artifactSha256Map,
          proposalSummary: proposal.summary,
          rootCause: proposal.rootCause,
          llmBacked: Boolean(proposal.llmBacked),
          telemetry: proposal.telemetry
        };
      }

      // Failed test -> already rolled back cleanly inside executeEngineeringTask
      lastError = execReport.testOutput || execReport.diagnosis?.rootCause || "Tests failed after patch";
      attemptLogs.push({
        attempt,
        status: "ROLLED_BACK",
        exitCode: execReport.exitCode,
        diagnosis: execReport.diagnosis
      });
    }

    return {
      success: false,
      taskId,
      attemptsUsed: boundedMaxAttempts,
      attemptLogs,
      patchStatus: "ROLLED_BACK_DUE_TO_TEST_FAILURE",
      testStatus: "FAIL",
      error: lastError || "Autonomous repair failed within bounded attempts",
      llmBacked: Boolean(proposal?.llmBacked)
    };
  }
}

module.exports = {
  EngineeringAgent,
  DeploymentController,
  RepositoryAnalyzer,
  ArchitectureAnalyzer,
  PatchManager,
  RollbackManager,
  TestExecutionEngine,
  DebuggingAgent
};
