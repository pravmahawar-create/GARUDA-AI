/**
 * 🦅 GARUDA OS — UNIVERSAL COMMAND GATEWAY
 * Single-Command Multi-Agent Autonomous Workforce Orchestrator (Real LLM-Backed DAG Engine)
 * Spec: GARUDA G03 Master Execution Mission & Phase 2/3 Multi-Level Orchestra Upgrade
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const { AgentOrchestrator, WORKFLOW_STATES } = require("./AgentOrchestrator");
const { MotherBrain } = require("../intelligence/MotherBrain");
const { ModelRouter } = require("../intelligence/ModelRouter");
const { EngineeringAgent } = require("../engineering/EngineeringAgent");
const { IndependentVerificationEngine } = require("../governance/IndependentVerificationEngine");
const { RevenueOrchestrator } = require("../revenue-operations/RevenueOrchestrator");
const { SkillRegistry } = require("../automation/SkillRegistry");
const { FOUNDER_PROTECTED_ACTIONS } = require("./ConsensusEngine");

class UniversalCommandGateway {
  constructor(options = {}) {
    this.router = options.router || options.motherBrain?.router || options.orchestrator?.modelRouter || new ModelRouter(options.routerOptions || {});
    this.orchestrator = options.orchestrator || new AgentOrchestrator({ ...(options.orchestratorOptions || {}), modelRouter: this.router });
    this.motherBrain = options.motherBrain || new MotherBrain({ orchestrator: this.orchestrator, router: this.router });

    // Ensure shared router & reasoning wiring across all levels
    this.orchestrator.modelRouter = this.router;
    this.orchestrator.reasoningEngine = this.motherBrain.reasoning;

    this.engineering = options.engineering || new EngineeringAgent({ modelRouter: this.router });
    this.engineering.modelRouter = this.router;

    this.governance = options.governance || new IndependentVerificationEngine(options.governanceOptions || {});
    this.revenue = options.revenue || new RevenueOrchestrator();
    this.skills = options.skills || new SkillRegistry({ modelRouter: this.router, rootDir: this.engineering.rootPath });

    this.activeMissions = new Map();
    this.stateDir = options.stateDir || path.resolve(__dirname, "../../data/memory");
    this.ensureStateDirectory();
  }

  ensureStateDirectory() {
    if (!fs.existsSync(this.stateDir)) {
      fs.mkdirSync(this.stateDir, { recursive: true });
    }
  }

  discoverMissionContext(instruction, options = {}) {
    const rootPath = this.engineering.rootPath;
    const explicitTargets = Array.isArray(options.targetFiles) ? [...options.targetFiles] : [];
    const explicitTestFiles = Array.isArray(options.testFiles) ? [...options.testFiles] : [];
    for (const tf of explicitTestFiles) {
      if (!explicitTargets.includes(tf)) explicitTargets.push(tf);
    }

    // Extract explicit relative file references from instruction
    const pathMatches = String(instruction || "").match(/[A-Za-z0-9_./\\-]+\.(?:js|jsx|mjs|cjs|json)/g) || [];
    for (const m of pathMatches) {
      const normalized = m.replace(/\\/g, "/");
      try {
        const full = this.governance.security.assertSafePath(normalized);
        this.governance.security.assertSafeRead(normalized);
        if (fs.existsSync(full) && fs.statSync(full).isFile() && !explicitTargets.includes(normalized)) {
          explicitTargets.push(normalized);
        }
      } catch (_) {}
    }

    // Scan repository files (depth 6, filtered)
    const scanned = this.engineering.repoAnalyzer.scanDirectory(rootPath, 6)
      .filter((item) => item.type === "file")
      .map((item) => item.path)
      .filter((p) => {
        try {
          this.governance.security.assertSafeRead(p);
          return !p.startsWith("scratch/") && !p.startsWith("data/") && !p.startsWith("reports/");
        } catch (_) {
          return false;
        }
      });

    // Dynamic matching for subsystem keywords in instruction (e.g. "disposable test repo")
    const lowerInst = String(instruction || "").toLowerCase();
    const matchedFiles = [...explicitTargets];

    if (/disposable.*test.*repo|seeded.*bug/i.test(lowerInst)) {
      for (const p of scanned) {
        if (p.includes("disposable-repo/") && !matchedFiles.includes(p)) {
          matchedFiles.push(p);
        }
      }
    } else if (matchedFiles.length === 0) {
      // Match folder/module keywords from instruction against repository file paths
      const tokens = lowerInst
        .split(/[^a-z0-9_-]+/)
        .filter((t) => t.length >= 4 && !["test", "repo", "repository", "code", "file", "with", "that", "this", "from", "have", "identify", "verify", "agent", "report"].includes(t));
      for (const p of scanned) {
        const pLow = p.toLowerCase();
        if (tokens.some((tok) => pLow.includes(tok)) && !matchedFiles.includes(p)) {
          matchedFiles.push(p);
          if (matchedFiles.length >= 12) break;
        }
      }
    }

    const isTestFile = (p) =>
      explicitTestFiles.includes(p) ||
      /\.(?:test|spec)\.(?:js|mjs|cjs|jsx)$/i.test(p) ||
      /(?:^|\/)__tests__\/.*\.(?:js|mjs|cjs|jsx)$/i.test(p) ||
      /(?:^|\/)tests?\/[^/]+\.(?:js|mjs|cjs|jsx)$/i.test(p);

    const testFiles = matchedFiles.filter((p) => isTestFile(p));
    const codeFiles = matchedFiles.filter((p) => !isTestFile(p) && /\.(?:js|jsx|mjs|cjs)$/i.test(p));
    const sourceFiles = codeFiles.length > 0
      ? codeFiles
      : matchedFiles.filter((p) => !isTestFile(p) && /\.(?:js|jsx|mjs|cjs|json)$/i.test(p));
    const testCommand = options.testCommand
      || (testFiles.length > 0 ? testFiles.map((tf) => `node ${tf}`).join(" && ") : null);

    return {
      explicitTargets,
      matchedFiles,
      sourceFiles,
      testFiles,
      testCommand,
      scannedSample: scanned.slice(0, 35)
    };
  }

  /**
   * Primary Entry Point: Execute any founder instruction autonomously end-to-end
   */
  async executeInstruction(instruction, options = {}) {
    if (!instruction || typeof instruction !== "string" || !instruction.trim()) {
      throw new Error("GATEWAY_ERROR: instruction must be a non-empty string");
    }

    const missionId = options.missionId || `mission_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const startTime = Date.now();

    console.log(`\n=================================================================`);
    console.log(`🦅 UNIVERSAL COMMAND GATEWAY: INSTRUCTION RECEIVED`);
    console.log(`Mission ID: ${missionId}`);
    console.log(`Instruction: "${instruction}"`);
    console.log(`=================================================================\n`);

    // 1. Discover real workspace context safely
    const discoveredContext = this.discoverMissionContext(instruction, options);

    // 2. Mother Brain interprets objective & decomposes via real LLM (Level 1)
    const strategyAnalysis = await this.motherBrain.processObjective({
      objective: instruction,
      workstream: options.workstream || "GLOBAL",
      taskId: missionId,
      repoFiles: discoveredContext.matchedFiles.length > 0
        ? discoveredContext.matchedFiles
        : discoveredContext.scannedSample,
      availableAgents: this.orchestrator.agentRegistry.listAgents().map((a) => a.agentId),
      strictLive: Boolean(options.strictLive)
    });

    if (options.strictLive && !strategyAnalysis.plan.llmBacked) {
      throw new Error(`STRICT_LIVE_REQUIRED: MotherBrain decomposition fell back to ${strategyAnalysis.plan.planSource} (${strategyAnalysis.plan.fallbackReason || "NO_LIVE_PROVIDER"})`);
    }

    // 3. Build executable DAG Task Graph from MotherBrain's real decomposition
    const taskGraph = this.buildTaskGraph(missionId, instruction, strategyAnalysis, discoveredContext);

    const missionState = {
      missionId,
      instruction,
      status: "RUNNING",
      strategy: strategyAnalysis.plan,
      strategyEvaluation: strategyAnalysis.evaluation,
      discoveredContext,
      taskGraph,
      activatedAgents: new Set(["pawan_astra"]),
      conversationLog: [],
      recoveryAttempts: 0,
      evidenceRegistry: [],
      founderApprovalRequired: [],
      completedTasks: [],
      verifiedTasks: [],
      failedTasks: [],
      workspaceArtifacts: {},
      startedAt: new Date().toISOString()
    };

    this.activeMissions.set(missionId, missionState);
    this.persistMissionState(missionState);

    // 4. Execute DAG with Dependency Resolution, File Locks, Real LLM Agents & Isolated Verification
    await this.executeTaskGraph(missionState, options);

    // 5. Finalize Mission Status & Telemetry
    if (missionState.failedTasks.length > 0) {
      missionState.status = "FAILED";
    } else if (missionState.founderApprovalRequired.length > 0 && missionState.completedTasks.length < missionState.taskGraph.tasks.length) {
      missionState.status = "AWAITING_FOUNDER_APPROVAL";
    } else {
      missionState.status = "COMPLETED";
    }

    missionState.completedAt = new Date().toISOString();
    missionState.durationMs = Date.now() - startTime;
    missionState.routerStats = this.router.getStats();
    missionState.eventChainIntegrity = this.orchestrator.eventLogger.verifyChainIntegrity();

    // 6. Record truthful mission outcome in PersistentMemory
    try {
      this.motherBrain.memory.recordExperience({
        type: "GATEWAY_MISSION",
        summary: `Mission ${missionId}: ${instruction.slice(0, 90)}`,
        verified: missionState.status === "COMPLETED" && missionState.verifiedTasks.length > 0,
        claims: [
          `status:${missionState.status}`,
          `completed:${missionState.completedTasks.length}/${missionState.taskGraph.tasks.length}`,
          `verified:${missionState.verifiedTasks.length}`
        ],
        evidence: {
          missionId,
          llmCalls: missionState.routerStats.liveCallCount,
          tokensUsed: missionState.routerStats.totalTokens,
          evidenceCount: missionState.evidenceRegistry.length
        }
      });
    } catch (_) {}

    this.persistMissionState(missionState);
    return this.synthesizeMissionReport(missionState);
  }

  classifyTaskKind(rawTask) {
    const phase = String(rawTask.phase || "").trim().toUpperCase();
    const idAndTitle = `${rawTask.taskId || rawTask.id || ""} ${rawTask.title || ""}`.toUpperCase();

    // Explicit structured phase takes precedence over fuzzy keywords in title
    if (phase) {
      if (phase === "VERIF" || phase === "VERIFY" || phase === "VERIFICATION" || phase === "INDEPENDENT_VERIFICATION") return "VERIFY";
      if (phase === "RESOLV" || phase === "RESOLVE" || phase === "COUNTER_PROPOSAL") return "RESOLVE";
      if (phase === "REVIEW" || phase === "PEER_REVIEW" || phase === "CHALLENGE") return "REVIEW";
      if (phase === "APPLY" || phase === "PATCH" || phase === "IMPLEMENT") return "APPLY";
      if (phase === "PROPOSE" || phase === "PLAN" || phase === "DESIGN") return "PROPOSE";
      if (phase === "UNDERSTAND" || phase === "ANALYSIS" || phase === "ANALYZE" || phase === "INSPECT" || phase === "RESEARCH") return "ANALYSIS";
      if (phase === "EXECUTE") {
        if (idAndTitle.includes("APPLY") || idAndTitle.includes("PATCH") || idAndTitle.includes("IMPLEMENT")) return "APPLY";
        return "EXECUTE";
      }
    }

    if (idAndTitle.includes("VERIF") && !idAndTitle.includes("REVIEW")) return "VERIFY";
    if (idAndTitle.includes("RESOLV") || idAndTitle.includes("COUNTER")) return "RESOLVE";
    if (idAndTitle.includes("REVIEW") || idAndTitle.includes("CHALLENGE")) return "REVIEW";
    if (idAndTitle.includes("APPLY") || idAndTitle.includes("PATCH") || idAndTitle.includes("IMPLEMENT") || idAndTitle.includes("EXECUTE")) return "APPLY";
    if (idAndTitle.includes("PROPOS") || idAndTitle.includes("DESIGN") || idAndTitle.includes("PLAN")) return "PROPOSE";
    if (idAndTitle.includes("ANALY") || idAndTitle.includes("INSPECT") || idAndTitle.includes("UNDERSTAND") || idAndTitle.includes("RESEARCH")) return "ANALYSIS";
    return "EXECUTE";
  }

  hasExplicitReadOnlyIntent(instruction) {
    return /\b(?:do\s+not|don't|never|without)\s+(?:modify|edit|change|patch|touch|rewrite|update)\b|read[-\s]?only|\baudit\s+only\b/i.test(String(instruction || ""));
  }

  hasModificationIntent(instruction) {
    if (this.hasExplicitReadOnlyIntent(instruction)) return false;
    return /\b(fix|patch|repair|modify|edit|refactor|implement|rewrite|harden|seeded.*bug|resolve.*bug|update\s+code|add\s+feature)\b/i.test(String(instruction || ""));
  }

  buildTaskGraph(missionId, instruction, strategyAnalysis = null, discoveredContext = null) {
    const ctx = discoveredContext || this.discoverMissionContext(instruction);
    const hasTests = ctx.testFiles.length > 0 || Boolean(ctx.testCommand);
    const isCodeRepairMission = !this.hasExplicitReadOnlyIntent(instruction) && (
      (ctx.sourceFiles.length > 0 && hasTests && (this.hasModificationIntent(instruction) || ctx.testFiles.length > 0)) ||
      /disposable.*test.*repo|seeded.*bug/i.test(instruction)
    );

    const llmTasks = strategyAnalysis?.plan?.llmBacked && Array.isArray(strategyAnalysis.plan.tasks)
      ? strategyAnalysis.plan.tasks
      : null;

    // 1. If MotherBrain produced a genuine LLM DAG and it covers the mission cleanly:
    if (llmTasks && llmTasks.length >= 3) {
      const idMap = new Map();
      const normalizedTasks = llmTasks.map((t, idx) => {
        const mappedId = `${missionId}_${t.id || `T${idx + 1}`}`;
        idMap.set(t.id, mappedId);
        return {
          taskId: mappedId,
          rawId: t.id,
          title: t.title,
          phase: t.phase || this.classifyTaskKind(t),
          kind: this.classifyTaskKind(t),
          agentId: this.orchestrator.agentRegistry.getAgent(t.agentId)
            ? t.agentId
            : this.orchestrator.resolveWorkstreamLead(t.workstream || "GLOBAL"),
          workstream: t.workstream || "GLOBAL",
          priority: idx === llmTasks.length - 1 ? "CRITICAL" : "HIGH",
          taskType: t.taskType || "FAST_HEURISTICS",
          actionType: t.actionType || "STANDARD_EXECUTION",
          dependencies: Array.isArray(t.dependencies) ? t.dependencies : [],
          requiredFiles: Array.isArray(t.requiredFiles) && t.requiredFiles.length > 0
            ? t.requiredFiles.filter((f) => {
                try {
                  this.governance.security.assertSafePath(f);
                  return fs.existsSync(path.resolve(this.engineering.rootPath, f));
                } catch (_) {
                  return false;
                }
              })
            : (isCodeRepairMission && ["ANALYSIS", "PROPOSE", "APPLY", "VERIFY"].includes(this.classifyTaskKind(t)) ? ctx.sourceFiles : []),
          testCommand: (t.testCommand && String(t.testCommand).toLowerCase() !== "null") ? t.testCommand : (isCodeRepairMission ? ctx.testCommand : null),
          acceptanceCriteria: t.acceptanceCriteria || "Evidence verified",
          status: "QUEUED"
        };
      });

      // Remap dependency IDs
      for (const nt of normalizedTasks) {
        nt.dependencies = nt.dependencies
          .map((d) => idMap.get(d) || d)
          .filter((d) => normalizedTasks.some((other) => other.taskId === d && other.taskId !== nt.taskId));
      }

      // Ensure code-repair missions with test files always end with an INDEPENDENT_VERIFICATION task
      const hasVerify = normalizedTasks.some((t) => t.kind === "VERIFY");
      const hasReview = normalizedTasks.some((t) => t.kind === "REVIEW");
      const hasApply = normalizedTasks.some((t) => t.kind === "APPLY");
      if (isCodeRepairMission && hasVerify && hasReview && hasApply) {
        return { tasks: normalizedTasks, graphSource: "LIVE_LLM_DECOMPOSITION" };
      }
      if (!isCodeRepairMission && hasVerify) {
        return { tasks: normalizedTasks, graphSource: "LIVE_LLM_DECOMPOSITION" };
      }
      // If LLM skipped explicit review/verify on a mission requiring it, append missing verification cleanly
      if (!hasVerify) {
        const lastTask = normalizedTasks[normalizedTasks.length - 1];
        normalizedTasks.push({
          taskId: `${missionId}_T_INDEPENDENT_VERIFICATION`,
          title: "Independent Verification, Policy Check & Cryptographic Evidence Sealing",
          phase: "VERIFY",
          kind: "VERIFY",
          agentId: isCodeRepairMission ? "verifier_workstream_b" : "verifier_workstream_f",
          workstream: isCodeRepairMission ? "WORKSTREAM_B" : "WORKSTREAM_F",
          priority: "CRITICAL",
          taskType: "FAST_HEURISTICS",
          actionType: "INDEPENDENT_VERIFICATION",
          dependencies: lastTask ? [lastTask.taskId] : [],
          requiredFiles: isCodeRepairMission ? ctx.sourceFiles : [],
          testCommand: isCodeRepairMission ? ctx.testCommand : null,
          acceptanceCriteria: "Independent verification passed with SHA-256 evidence",
          status: "QUEUED"
        });
      }
      if (!isCodeRepairMission) {
        return { tasks: normalizedTasks, graphSource: "LIVE_LLM_DECOMPOSITION" };
      }
      // For code-repair missions where LLM collapsed review/resolve/apply into fewer phases,
      // preserve a clean 6-stage engineering + debate + verify pipeline using discovered files.
    }

    // 2. Engineering 6-Stage Debate & Verification Pipeline (used for synchronous buildTaskGraph & code-repair missions)
    if (isCodeRepairMission || /disposable.*test.*repo|seeded.*bug/i.test(instruction)) {
      const sourceFiles = ctx.sourceFiles.length > 0 ? ctx.sourceFiles : ["tests/disposable-repo/src/orderProcessor.js"];
      const testFiles = ctx.testFiles.length > 0 ? ctx.testFiles : (ctx.testCommand ? [] : ["tests/disposable-repo/tests/orderProcessor.test.js"]);
      const testCmd = ctx.testCommand || `node ${testFiles[0]}`;

      const engineeringTasks = [
        {
          taskId: `${missionId}_T1_ANALYSIS`,
          title: "Inspect Repository & Diagnose Failing Baseline",
          phase: "UNDERSTAND",
          kind: "ANALYSIS",
          agentId: "lead_workstream_b",
          workstream: "WORKSTREAM_B",
          priority: "HIGH",
          taskType: "CODE_GENERATION",
          actionType: "REPOSITORY_ANALYSIS",
          dependencies: [],
          requiredFiles: [...sourceFiles, ...testFiles],
          testCommand: testCmd,
          status: "QUEUED"
        },
        {
          taskId: `${missionId}_T2_PROPOSE_FIX`,
          title: "Formulate Algorithmic Fix Proposal & Submit for Peer Review",
          phase: "PROPOSE",
          kind: "PROPOSE",
          agentId: "lead_workstream_b",
          workstream: "WORKSTREAM_B",
          priority: "HIGH",
          taskType: "CODE_GENERATION",
          actionType: "PROPOSE_PATCH",
          dependencies: [`${missionId}_T1_ANALYSIS`],
          requiredFiles: sourceFiles,
          testCommand: testCmd,
          status: "QUEUED"
        },
        {
          taskId: `${missionId}_T3_PEER_REVIEW_CHALLENGE`,
          title: "Adversarial Architecture Review & Edge-Case Challenge",
          phase: "REVIEW",
          kind: "REVIEW",
          agentId: "reviewer_workstream_b",
          workstream: "WORKSTREAM_B",
          priority: "NORMAL",
          taskType: "FAST_HEURISTICS",
          actionType: "ARCHITECTURE_REVIEW",
          dependencies: [`${missionId}_T2_PROPOSE_FIX`],
          requiredFiles: [],
          status: "QUEUED"
        },
        {
          taskId: `${missionId}_T4_RESOLVE_CHALLENGE`,
          title: "Incorporate Reviewer Critique & Finalize Hardened Counter-Proposal",
          phase: "RESOLVE",
          kind: "RESOLVE",
          agentId: "lead_workstream_b",
          workstream: "WORKSTREAM_B",
          priority: "NORMAL",
          taskType: "CODE_GENERATION",
          actionType: "COUNTER_PROPOSAL",
          dependencies: [`${missionId}_T3_PEER_REVIEW_CHALLENGE`],
          requiredFiles: [],
          status: "QUEUED"
        },
        {
          taskId: `${missionId}_T5_APPLY_AND_TEST`,
          title: "Apply Atomic Patch with Snapshot/Rollback & Execute Unit Tests",
          phase: "APPLY",
          kind: "APPLY",
          agentId: "lead_workstream_b",
          workstream: "WORKSTREAM_B",
          priority: "HIGH",
          taskType: "CODE_GENERATION",
          actionType: "APPLY_PATCH",
          dependencies: [`${missionId}_T4_RESOLVE_CHALLENGE`],
          requiredFiles: sourceFiles,
          testCommand: testCmd,
          status: "QUEUED"
        },
        {
          taskId: `${missionId}_T6_INDEPENDENT_VERIFICATION`,
          title: "Isolated Child-Process Test Verification & Cryptographic Evidence Hashing",
          phase: "VERIFY",
          kind: "VERIFY",
          agentId: "verifier_workstream_b",
          workstream: "WORKSTREAM_B",
          priority: "CRITICAL",
          taskType: "FAST_HEURISTICS",
          actionType: "INDEPENDENT_VERIFICATION",
          dependencies: [`${missionId}_T5_APPLY_AND_TEST`],
          requiredFiles: sourceFiles,
          testCommand: testCmd,
          status: "QUEUED"
        }
      ];

      // Preserve any protected Founder-gated actions emitted by LLM decomposition
      if (Array.isArray(llmTasks)) {
        for (const t of llmTasks) {
          const act = String(t.actionType || "").toUpperCase();
          if (FOUNDER_PROTECTED_ACTIONS.includes(act)) {
            engineeringTasks.push({
              taskId: `${missionId}_${t.id || `T_GATED_${engineeringTasks.length + 1}`}`,
              title: t.title || `Execute protected action ${act}`,
              phase: t.phase || "EXECUTE",
              kind: "EXECUTE",
              agentId: this.orchestrator.agentRegistry.getAgent(t.agentId)
                ? t.agentId
                : this.orchestrator.resolveWorkstreamLead(t.workstream || "WORKSTREAM_B"),
              workstream: t.workstream || "WORKSTREAM_B",
              priority: "CRITICAL",
              taskType: t.taskType || "FAST_HEURISTICS",
              actionType: act,
              dependencies: [`${missionId}_T6_INDEPENDENT_VERIFICATION`],
              requiredFiles: [],
              status: "QUEUED"
            });
          }
        }
      }

      return {
        graphSource: llmTasks ? "LLM_GUIDED_ENGINEERING_DAG" : "STRUCTURAL_ENGINEERING_DAG",
        tasks: engineeringTasks
      };
    }

    // 3. General Multi-Level Workstream DAG Fallback (for general strategy/research/architecture missions)
    return {
      graphSource: "STRUCTURAL_GENERAL_DAG",
      tasks: [
        {
          taskId: `${missionId}_T1_ANALYSIS`,
          title: "Scope Constraints, Repository Manifest & Historical Memory Inspection",
          phase: "UNDERSTAND",
          kind: "ANALYSIS",
          agentId: "chief_orchestrator",
          workstream: "GLOBAL",
          priority: "HIGH",
          taskType: "FAST_HEURISTICS",
          actionType: "SCOPE_ANALYSIS",
          dependencies: [],
          requiredFiles: ctx.sourceFiles,
          status: "QUEUED"
        },
        {
          taskId: `${missionId}_T2_PROPOSE`,
          title: "Synthesize Concrete Workstream Execution Plan",
          phase: "PROPOSE",
          kind: "PROPOSE",
          agentId: "lead_workstream_a",
          workstream: "WORKSTREAM_A",
          priority: "HIGH",
          taskType: "ARCHITECTURAL_REASONING",
          actionType: "SYNTHESIZE_PLAN",
          dependencies: [`${missionId}_T1_ANALYSIS`],
          requiredFiles: [],
          status: "QUEUED"
        },
        {
          taskId: `${missionId}_T3_REVIEW`,
          title: "Adversarial Risk, Security & Edge-Case Challenge",
          phase: "REVIEW",
          kind: "REVIEW",
          agentId: "reviewer_workstream_f",
          workstream: "WORKSTREAM_F",
          priority: "NORMAL",
          taskType: "FAST_HEURISTICS",
          actionType: "ADVERSARIAL_REVIEW",
          dependencies: [`${missionId}_T2_PROPOSE`],
          requiredFiles: [],
          status: "QUEUED"
        },
        {
          taskId: `${missionId}_T4_VERIFY`,
          title: "Independent Evidence Evaluation & Cryptographic Record Sealing",
          phase: "VERIFY",
          kind: "VERIFY",
          agentId: "verifier_workstream_f",
          workstream: "WORKSTREAM_F",
          priority: "CRITICAL",
          taskType: "FAST_HEURISTICS",
          actionType: "INDEPENDENT_VERIFICATION",
          dependencies: [`${missionId}_T3_REVIEW`],
          requiredFiles: [],
          status: "QUEUED"
        }
      ]
    };
  }

  parseCommandSegmentsForVerifier(cmdStr) {
    const raw = String(cmdStr || "").trim();
    if (!raw) return [];

    // Split top-level `&&` outside quotes
    const segments = [];
    let current = "";
    let quote = null;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (quote) {
        if (ch === "\\" && i + 1 < raw.length && quote === '"') {
          current += ch + raw[++i];
          continue;
        }
        if (ch === quote) quote = null;
        current += ch;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        current += ch;
      } else if (ch === "&" && raw[i + 1] === "&") {
        if (current.trim()) segments.push(current.trim());
        current = "";
        i++;
      } else {
        current += ch;
      }
    }
    if (current.trim()) segments.push(current.trim());

    return segments.map((seg) => {
      const tokens = [];
      let tok = "";
      let q = null;
      let hasToken = false;
      for (let i = 0; i < seg.length; i++) {
        const ch = seg[i];
        if (q) {
          if (ch === "\\" && i + 1 < seg.length && q === '"') {
            tok += seg[++i];
          } else if (ch === q) {
            q = null;
          } else {
            tok += ch;
          }
          hasToken = true;
        } else if (ch === '"' || ch === "'") {
          q = ch;
          hasToken = true;
        } else if (/\s/.test(ch)) {
          if (hasToken) {
            tokens.push(tok);
            tok = "";
            hasToken = false;
          }
        } else {
          tok += ch;
          hasToken = true;
        }
      }
      if (hasToken) tokens.push(tok);
      if (tokens.length === 0) return null;

      const binLower = tokens[0].toLowerCase();
      const command = (binLower === "node" || binLower === "node.exe" || /[\\/]node(?:\.exe)?$/i.test(tokens[0]))
        ? process.execPath
        : tokens[0];
      return {
        rawSegment: seg,
        command,
        args: tokens.slice(1)
      };
    }).filter(Boolean);
  }

  async executeTaskGraph(missionState, options = {}) {
    const tasks = missionState.taskGraph.tasks;
    const conversationId = `conv_${missionState.missionId}`;
    const ctx = missionState.discoveredContext || { sourceFiles: [], testFiles: [], testCommand: null };
    const strictLive = Boolean(options.strictLive);

    // Shared mission blackboard carrying real intermediate outputs (no mock assumptions!)
    const blackboard = {
      inspectedFiles: [],
      baselineTestResult: null,
      diagnosisSummary: null,
      currentProposal: null,
      reviewChallenge: null,
      appliedPatchReport: null,
      findingsList: []
    };

    const pending = [...tasks];
    const gatedTasks = new Set();
    let guardIterations = 0;
    const maxIterations = tasks.length * 2 + 4;

    while (pending.length > 0 && guardIterations < maxIterations) {
      guardIterations++;

      // Find next task whose dependencies are all COMPLETED
      const readyIdx = pending.findIndex((t) =>
        (t.dependencies || []).every((depId) => missionState.completedTasks.includes(depId))
      );

      if (readyIdx === -1) {
        // Distinguish tasks waiting on Founder Approval from failed/cyclic dependencies
        const waitingSet = new Set(gatedTasks);
        let changed = true;
        while (changed) {
          changed = false;
          for (const t of pending) {
            const deps = t.dependencies || [];
            const hasFailedDep = deps.some((d) => missionState.failedTasks.includes(d));
            const hasWaitingDep = deps.some((d) => waitingSet.has(d));
            const allDepsCompletedOrWaiting = deps.every((d) => missionState.completedTasks.includes(d) || waitingSet.has(d));
            if (!hasFailedDep && hasWaitingDep && allDepsCompletedOrWaiting && !waitingSet.has(t.taskId)) {
              waitingSet.add(t.taskId);
              changed = true;
            }
          }
        }

        for (const blocked of pending) {
          if (waitingSet.has(blocked.taskId) && !gatedTasks.has(blocked.taskId)) {
            blocked.status = "BLOCKED_ON_FOUNDER_APPROVAL";
            this.orchestrator.safeAdvanceState(blocked.taskId, WORKFLOW_STATES.TASK_BLOCKED, {
              actor: "chief_orchestrator",
              reason: "Waiting on upstream Founder Approval Gate"
            });
          } else {
            blocked.status = "BLOCKED";
            missionState.failedTasks.push(blocked.taskId);
          }
        }
        break;
      }

      const task = pending.splice(readyIdx, 1)[0];
      console.log(`\n[TASK SCHEDULER] Activating Task ${task.taskId}: "${task.title}" (${task.agentId})`);
      missionState.activatedAgents.add(task.agentId);

      // Initialize workflow state tracking
      this.orchestrator.stateManager.initTask(task.taskId, {
        title: task.title,
        workstream: task.workstream,
        actionType: task.actionType || task.kind
      });
      this.orchestrator.safeAdvanceState(task.taskId, WORKFLOW_STATES.TASK_ACCEPTED, {
        actor: task.agentId,
        reason: "Dependencies satisfied"
      });

      // Enforce Supreme Founder Gate on protected actions
      const normalizedAction = String(task.actionType || "").toUpperCase();
      if (FOUNDER_PROTECTED_ACTIONS.includes(normalizedAction)) {
        const gateApprover = task.agentId === "verifier_workstream_f" ? "chief_orchestrator" : "verifier_workstream_f";
        const gate = this.governance.approval.verifyApproval({
          taskId: task.taskId,
          actionType: normalizedAction,
          implementingAgentId: task.agentId,
          approvingAgentId: gateApprover,
          founderApprovalToken: options.founderApprovalToken || null
        });
        if (!gate.approved) {
          if (gate.status === "FOUNDER_TOKEN_REJECTED") {
            task.status = "FOUNDER_TOKEN_REJECTED";
            task.error = gate.reason;
            missionState.failedTasks.push(task.taskId);
            missionState.founderApprovalRequired.push({
              taskId: task.taskId,
              actionType: normalizedAction,
              status: gate.status,
              reason: gate.reason
            });
            this.orchestrator.failTaskWorkflow(task.taskId, gateApprover, gate.reason);
          } else {
            task.status = "HUMAN_APPROVAL_REQUIRED";
            gatedTasks.add(task.taskId);
            missionState.founderApprovalRequired.push({
              taskId: task.taskId,
              actionType: normalizedAction,
              status: gate.status,
              reason: gate.reason
            });
            this.orchestrator.advanceThroughStates(
              task.taskId,
              [
                WORKFLOW_STATES.CONTEXT_SHARED,
                WORKFLOW_STATES.PLAN_SUBMITTED,
                WORKFLOW_STATES.PEER_REVIEW,
                WORKFLOW_STATES.HUMAN_APPROVAL_REQUIRED
              ],
              { actor: gateApprover, reason: gate.reason }
            );
          }
          continue;
        }
      }

      const locksRequired = Array.isArray(task.requiredFiles) && task.requiredFiles.length > 0;
      if (locksRequired) {
        this.orchestrator.taskScheduler.acquireFileLocks(task.agentId, task.requiredFiles);
      }

      try {
        const kind = task.kind || this.classifyTaskKind(task);
        const nonTestRequired = (task.requiredFiles && task.requiredFiles.length > 0
          ? task.requiredFiles.filter((f) => !ctx.testFiles.includes(f))
          : ctx.sourceFiles);
        const codeOnlyTargets = nonTestRequired.filter((f) => /\.(?:js|jsx|mjs|cjs)$/i.test(f));
        const isCodeMod = this.isCodeModificationMission(missionState, blackboard);
        let sourceTargets = codeOnlyTargets.length > 0
          ? codeOnlyTargets
          : (ctx.sourceFiles.length > 0 ? ctx.sourceFiles : nonTestRequired);
        // For multi-file code modification missions, ensure all discovered sourceFiles are visible
        if (isCodeMod && ctx.sourceFiles.length > 1) {
          sourceTargets = Array.from(new Set([...sourceTargets, ...ctx.sourceFiles]));
        }
        const activeTestCmd = (task.testCommand && String(task.testCommand).toLowerCase() !== "null")
          ? task.testCommand
          : ctx.testCommand;

        if (kind === "ANALYSIS") {
          await this.executeAnalysisTask(task, missionState, blackboard, { sourceTargets, activeTestCmd, conversationId, strictLive });
        } else if (kind === "PROPOSE") {
          await this.executeProposalTask(task, missionState, blackboard, { sourceTargets, activeTestCmd, conversationId, strictLive });
        } else if (kind === "REVIEW") {
          await this.executeReviewTask(task, missionState, blackboard, { sourceTargets, conversationId, strictLive });
        } else if (kind === "RESOLVE") {
          await this.executeResolveTask(task, missionState, blackboard, { sourceTargets, conversationId, strictLive });
        } else if (kind === "APPLY") {
          await this.executeApplyTask(task, missionState, blackboard, { sourceTargets, activeTestCmd, conversationId, strictLive });
        } else if (kind === "VERIFY") {
          await this.executeVerifyTask(task, missionState, blackboard, { sourceTargets, activeTestCmd, ctx, conversationId, strictLive });
        } else {
          await this.executeGeneralSpecialistTask(task, missionState, blackboard, { conversationId, strictLive });
        }

        task.status = "COMPLETED";
        missionState.completedTasks.push(task.taskId);
        this.orchestrator.completeTaskWorkflow(task.taskId, task.agentId, `Completed ${kind} task`);
      } catch (err) {
        console.error(`  ✖ [TASK FAILED] ${task.taskId}:`, err.message);
        task.status = "FAILED";
        task.error = err.message;
        missionState.failedTasks.push(task.taskId);
        this.orchestrator.failTaskWorkflow(task.taskId, task.agentId, err.message);
      } finally {
        if (locksRequired) {
          this.orchestrator.taskScheduler.releaseFileLocks(task.agentId);
        }
        this.persistMissionState(missionState);
      }
    }

    if (missionState.failedTasks.length > 0) {
      missionState.status = "FAILED";
    } else if (missionState.founderApprovalRequired.length > 0 && missionState.completedTasks.length < missionState.taskGraph.tasks.length) {
      missionState.status = "AWAITING_FOUNDER_APPROVAL";
    } else {
      missionState.status = "COMPLETED";
    }
    this.persistMissionState(missionState);
  }

  async executeAnalysisTask(task, missionState, blackboard, { sourceTargets, activeTestCmd, conversationId, strictLive = false }) {
    const inspected = sourceTargets.length > 0
      ? this.engineering.inspectTargetFiles(sourceTargets)
      : [];
    blackboard.inspectedFiles = inspected;

    let baseline = null;
    if (activeTestCmd) {
      baseline = await this.engineering.executeEngineeringTask({
        taskId: task.taskId,
        testCommand: activeTestCmd
      });
      blackboard.baselineTestResult = baseline;
      console.log(`  -> Baseline Test Execution: ${baseline.testStatus} (exitCode=${baseline.exitCode})`);
    }

    const pkg = this.engineering.repoAnalyzer.analyzePackageManifest();
    const fileEvidence = inspected.map((f) => `${f.path} (sha256:${(f.sha256 || "").slice(0, 12)})`);

    const prompt = [
      `MISSION OBJECTIVE: ${missionState.instruction}`,
      `TASK: ${task.title}`,
      `PACKAGE: ${pkg.name}@${pkg.version}`,
      inspected.length > 0
        ? `SOURCE FILES ON DISK:\n${inspected.map((f) => `--- ${f.path} ---\n${f.content.slice(0, 5000)}`).join("\n\n")}`
        : `SCANNED REPO SAMPLE: ${(missionState.discoveredContext?.scannedSample || []).slice(0, 20).join(", ")}`,
      baseline
        ? `BASELINE TEST COMMAND: ${activeTestCmd}\nSTATUS: ${baseline.testStatus} (exitCode=${baseline.exitCode})\nOUTPUT:\n${baseline.testOutput}`
        : "",
      "Diagnose the exact root cause / architectural state strictly from the observed files and outputs above.",
      'Return STRICT JSON ONLY: {"claims":["specific observed finding 1","specific observed finding 2"],"rootCause":"...","proposedAction":"...","confidence":0.95}'
    ].filter(Boolean).join("\n\n");

    const turn = await this.orchestrator.invokeAgentReasoning({
      agentId: task.agentId,
      taskId: task.taskId,
      conversationId,
      workstream: task.workstream,
      recipientAgentId: task.workstream === "WORKSTREAM_B" ? "reviewer_workstream_b" : "chief_orchestrator",
      messageType: "FINDING",
      prompt,
      taskType: task.taskType || "CODE_GENERATION",
      evidenceRefs: [...fileEvidence, ...(activeTestCmd ? [activeTestCmd] : [])],
      jsonMode: true,
      strictLive
    });

    if (turn.message) missionState.conversationLog.push(turn.message);
    blackboard.diagnosisSummary = turn.parsed?.rootCause || turn.message?.claims?.join("; ") || turn.llmResult.content;
    blackboard.findingsList.push(...(turn.message?.claims || []));
  }

  isCodeModificationMission(missionState, blackboard) {
    const inst = missionState.instruction || "";
    if (this.hasExplicitReadOnlyIntent(inst)) return false;
    if (blackboard.baselineTestResult && blackboard.baselineTestResult.passed === false) return true;
    if (this.hasModificationIntent(inst)) return true;
    const ctx = missionState.discoveredContext || {};
    // Only auto-assume modification from test files if baseline didn't pass cleanly or instruction isn't purely observational
    const isObservationalOnly = /\b(audit|inspect|analyze|review|check|examine|evaluate|report|summarize)\b/i.test(inst) && !this.hasModificationIntent(inst);
    if (ctx.testFiles && ctx.testFiles.length > 0 && !isObservationalOnly) return true;
    return false;
  }

  async executeProposalTask(task, missionState, blackboard, { sourceTargets, activeTestCmd, conversationId, strictLive = false }) {
    const wantsCodePatch = sourceTargets.length > 0
      && this.isCodeModificationMission(missionState, blackboard)
      && this.engineering.inspectTargetFiles(sourceTargets).some((f) => f.exists);

    if (wantsCodePatch) {
      const proposal = await this.engineering.diagnoseAndProposePatch({
        taskId: task.taskId,
        objective: `${missionState.instruction}\nPrior Diagnosis: ${blackboard.diagnosisSummary || ""}`,
        targetFiles: sourceTargets,
        testCommand: activeTestCmd,
        baselineTestResult: blackboard.baselineTestResult
          ? {
              success: Boolean(blackboard.baselineTestResult.passed),
              exitCode: blackboard.baselineTestResult.exitCode ?? 1,
              output: blackboard.baselineTestResult.testOutput || "",
              error: ""
            }
          : null
      });

      if (strictLive && !proposal.llmBacked) {
        throw new Error(`STRICT_LIVE_REQUIRED: Proposal failed to reach live LLM (${proposal.reason})`);
      }
      if (!proposal.success && proposal.llmBacked) {
        throw new Error(`PROPOSAL_FAILED: ${proposal.reason}`);
      }

      blackboard.currentProposal = proposal;
      const msg = this.orchestrator.messageBus.publish({
        conversation_id: conversationId,
        task_id: task.taskId,
        sender_agent_id: task.agentId,
        recipient_agent_id: "reviewer_workstream_b",
        workstream_id: task.workstream,
        message_type: "TASK_PROPOSAL",
        claims: [
          `Root Cause: ${proposal.rootCause || blackboard.diagnosisSummary || "Defect analyzed"}`,
          `Proposed Fix: ${proposal.summary || "Patch synthesized"}`,
          `Target Files: ${(proposal.files || []).map((f) => f.path).join(", ")}`
        ],
        evidence_references: sourceTargets,
        proposed_action: proposal.proposedAction || "Submit patch proposal for adversarial peer review",
        confidence: proposal.confidence ?? (proposal.llmBacked ? 0.92 : 0.3),
        context_reference: {
          llmBacked: proposal.llmBacked,
          telemetry: proposal.telemetry
        }
      });
      missionState.conversationLog.push(msg);
      return;
    }

    // Analytical / non-patch proposal (grounds in inspected file excerpts if present without rewriting files)
    const inspectedSnippet = (blackboard.inspectedFiles || [])
      .map((f) => `--- ${f.path} (sha256:${(f.sha256 || "").slice(0, 12)}) ---\n${f.content.slice(0, 3500)}`)
      .join("\n\n");
    const turn = await this.orchestrator.invokeAgentReasoning({
      agentId: task.agentId,
      taskId: task.taskId,
      conversationId,
      workstream: task.workstream,
      recipientAgentId: "reviewer_workstream_f",
      messageType: "TASK_PROPOSAL",
      prompt: `OBJECTIVE: ${missionState.instruction}\nFINDINGS SO FAR:\n${blackboard.findingsList.join("\n")}\n${inspectedSnippet ? `INSPECTED FILES:\n${inspectedSnippet}\n` : ""}Formulate a concrete, verifiable analytical proposal or architectural checklist. Do NOT emit full source file rewrites. Return STRICT JSON ONLY: {"claims":["..."],"proposedAction":"...","summary":"...","confidence":0.9}`,
      taskType: task.taskType || "ARCHITECTURAL_REASONING",
      evidenceRefs: [...sourceTargets, ...blackboard.findingsList.slice(0, 3)],
      jsonMode: true,
      strictLive
    });
    if (turn.message) missionState.conversationLog.push(turn.message);
    blackboard.currentProposal = {
      summary: turn.parsed?.summary || turn.message?.claims?.join("; "),
      proposedAction: turn.message?.proposed_action,
      llmBacked: turn.llmBacked
    };
    blackboard.findingsList.push(...(turn.message?.claims || []));
  }

  async executeReviewTask(task, missionState, blackboard, { sourceTargets, conversationId, strictLive = false }) {
    const reviewerId = task.agentId.startsWith("reviewer_") ? task.agentId : "reviewer_workstream_b";
    missionState.activatedAgents.add(reviewerId);

    const codeContext = (blackboard.inspectedFiles || [])
      .map((f) => `--- ${f.path} ---\n${f.content.slice(0, 4000)}`)
      .join("\n\n");

    const proposalText = blackboard.currentProposal
      ? JSON.stringify({
          rootCause: blackboard.currentProposal.rootCause,
          summary: blackboard.currentProposal.summary,
          files: (blackboard.currentProposal.files || []).map((f) => ({ path: f.path, content: f.content }))
        }, null, 2)
      : (blackboard.diagnosisSummary || missionState.instruction);

    const prompt = [
      `MISSION OBJECTIVE: ${missionState.instruction}`,
      `PROPOSAL UNDER REVIEW:\n${proposalText.slice(0, 5000)}`,
      codeContext ? `ORIGINAL SOURCE:\n${codeContext.slice(0, 4000)}` : "",
      "Critically challenge this proposal as an adversarial Senior Reviewer.",
      "Check edge cases (negative inputs, >100% bounds, invalid types, NaN/null, concurrency, security, silent failures).",
      'Return STRICT JSON ONLY: {"isChallenged":true,"challenges":["concrete edge case or risk 1","concrete edge case or risk 2"],"requiredChanges":["required defensive fix"],"proposedAction":"Demand bounded defensive hardening","confidence":0.93}'
    ].filter(Boolean).join("\n\n");

    const turn = await this.orchestrator.invokeAgentReasoning({
      agentId: reviewerId,
      taskId: task.taskId,
      conversationId,
      workstream: task.workstream,
      recipientAgentId: task.workstream === "WORKSTREAM_B" ? "lead_workstream_b" : "chief_orchestrator",
      messageType: "CHALLENGE",
      prompt,
      systemPrompt: "You are an independent adversarial Reviewer in GARUDA OS. Expose subtle edge cases and enforce defensive code/architecture.",
      taskType: "FAST_HEURISTICS",
      evidenceRefs: sourceTargets,
      jsonMode: true,
      strictLive
    });

    if (turn.message) missionState.conversationLog.push(turn.message);
    blackboard.reviewChallenge = {
      reviewerId,
      challenges: turn.parsed?.challenges || turn.message?.claims || [],
      requiredChanges: turn.parsed?.requiredChanges || turn.message?.claims || [],
      raw: turn.llmResult.content,
      llmBacked: turn.llmBacked
    };
  }

  async executeResolveTask(task, missionState, blackboard, { sourceTargets, conversationId, strictLive = false }) {
    const reviewerId = blackboard.reviewChallenge?.reviewerId || "reviewer_workstream_b";
    missionState.activatedAgents.add(reviewerId);

    const codeContext = (blackboard.inspectedFiles || [])
      .map((f) => `--- ${f.path} ---\n${f.content.slice(0, 4000)}`)
      .join("\n\n");

    const hasSourceFiles = sourceTargets.length > 0 && this.isCodeModificationMission(missionState, blackboard);
    const filesSchemaExample = sourceTargets
      .map((sf) => `{"path":"${sf}","reason":"...","content":"FULL_VALID_FILE_CONTENT"}`)
      .join(",");

    const prompt = [
      `MISSION OBJECTIVE: ${missionState.instruction}`,
      `REVIEWER CHALLENGES:\n${JSON.stringify(blackboard.reviewChallenge?.challenges || [], null, 2)}`,
      `REQUIRED CHANGES:\n${JSON.stringify(blackboard.reviewChallenge?.requiredChanges || [], null, 2)}`,
      `PREVIOUS PROPOSAL:\n${JSON.stringify(blackboard.currentProposal?.files || blackboard.currentProposal?.summary || "", null, 2).slice(0, 6000)}`,
      codeContext ? `ORIGINAL FILE CONTEXT:\n${codeContext.slice(0, 5000)}` : "",
      hasSourceFiles
        ? `Produce the FINAL hardened code incorporating ALL reviewer edge-case challenges ONLY for target files [${sourceTargets.join(", ")}]. Preserve exact exports, function names, and return value types (e.g. return numbers, never strings from .toFixed()).\nIMPORTANT (Anti-Fabrication Rule): You are submitting this counter-proposal BEFORE patch application and test execution. Do NOT claim tests have already run or passed in 'claims'.\nReturn STRICT JSON ONLY: {"claims":["concise summary of changes made to address reviewer challenges"],"proposedAction":"Implement hardened defensive fix","confidence":0.98,"files":[${filesSchemaExample}]}`
        : 'Address all reviewer challenges cleanly without claiming unexecuted steps. Return STRICT JSON ONLY: {"claims":["..."],"proposedAction":"Proceed with hardened execution","confidence":0.96,"summary":"..."}'
    ].filter(Boolean).join("\n\n");

    const counterTurn = await this.orchestrator.invokeAgentReasoning({
      agentId: task.agentId,
      taskId: task.taskId,
      conversationId,
      workstream: task.workstream,
      recipientAgentId: reviewerId,
      messageType: "COUNTER_PROPOSAL",
      prompt,
      taskType: hasSourceFiles ? "CODE_GENERATION" : "ARCHITECTURAL_REASONING",
      evidenceRefs: sourceTargets,
      jsonMode: true,
      maxOutputTokens: 3500,
      strictLive
    });
    if (counterTurn.message) missionState.conversationLog.push(counterTurn.message);

    if (counterTurn.parsed && Array.isArray(counterTurn.parsed.files) && counterTurn.parsed.files.length > 0) {
      const allowedTargets = new Set(
        sourceTargets.map((sf) => path.relative(this.engineering.rootPath, this.governance.security.assertSafePath(sf)).replace(/\\/g, "/").toLowerCase())
      );
      const validFiles = [];
      for (const f of counterTurn.parsed.files) {
        if (!f || !f.path || typeof f.content !== "string") continue;
        const safeFull = this.governance.security.assertSafePath(f.path);
        this.governance.security.assertNotProtectedFile(f.path, false);
        const normalizedRel = path.relative(this.engineering.rootPath, safeFull).replace(/\\/g, "/");
        if (allowedTargets.size > 0 && !allowedTargets.has(normalizedRel.toLowerCase())) {
          throw new Error(`UNAUTHORIZED_TARGET_FILE_MODIFICATION: Counter-proposal tried to edit '${normalizedRel}' outside [${Array.from(allowedTargets).join(", ")}]`);
        }
        const syn = this.engineering.patchManager.validateSyntax(f.content, path.extname(f.path));
        if (!syn.valid) {
          throw new Error(`COUNTER_PROPOSAL_SYNTAX_ERROR in ${normalizedRel}: ${syn.error}`);
        }
        validFiles.push({ path: normalizedRel, content: f.content, reason: f.reason || "Resolved peer review challenge" });
      }
      if (validFiles.length > 0) {
        blackboard.currentProposal = {
          ...(blackboard.currentProposal || {}),
          success: true,
          summary: counterTurn.message?.claims?.join("; ") || "Hardened counter-proposal",
          files: validFiles,
          llmBacked: counterTurn.llmBacked
        };
      }
    }

    // Reviewer verifies & accepts the counter-proposal (do not publish TASK_ACCEPTED if reviewer rejects)
    const confirmTurn = await this.orchestrator.invokeAgentReasoning({
      agentId: reviewerId,
      taskId: task.taskId,
      conversationId,
      workstream: task.workstream,
      recipientAgentId: task.agentId,
      messageType: "TASK_ACCEPTED",
      prompt: `Verify whether this revised counter-proposal resolves your previous challenges (${JSON.stringify(blackboard.reviewChallenge?.challenges || [])}):\n${JSON.stringify(blackboard.currentProposal?.files || blackboard.currentProposal?.summary || "", null, 2).slice(0, 5000)}\nReturn STRICT JSON ONLY: {"approved":true,"claims":["Verification of resolved edge cases"],"proposedAction":"Approve for isolated workspace patch and testing","confidence":0.99}`,
      taskType: "FAST_HEURISTICS",
      evidenceRefs: sourceTargets,
      jsonMode: true,
      publishMessage: false,
      strictLive
    });

    const reviewerRejected = Boolean(confirmTurn.parsed && confirmTurn.parsed.approved === false);
    const confirmMsg = this.orchestrator.messageBus.publish({
      conversation_id: conversationId,
      task_id: task.taskId,
      sender_agent_id: reviewerId,
      recipient_agent_id: task.agentId,
      workstream_id: task.workstream,
      message_type: reviewerRejected ? "CHALLENGE" : "TASK_ACCEPTED",
      claims: (confirmTurn.parsed?.claims && confirmTurn.parsed.claims.length > 0)
        ? confirmTurn.parsed.claims.map(String)
        : [confirmTurn.llmResult.content.slice(0, 400)],
      evidence_references: sourceTargets,
      proposed_action: confirmTurn.parsed?.proposedAction || (reviewerRejected ? "Hold for PAWAN ASTRA adjudication" : "Approve for isolated workspace patch and testing"),
      confidence: typeof confirmTurn.parsed?.confidence === "number" ? Math.min(1, Math.max(0, confirmTurn.parsed.confidence)) : (confirmTurn.llmBacked ? 0.95 : 0.25),
      context_reference: {
        llmBacked: confirmTurn.llmBacked,
        provider: confirmTurn.llmResult.provider,
        model: confirmTurn.llmResult.model,
        tokensUsed: confirmTurn.llmResult.tokensUsed || 0,
        isMockFallback: Boolean(confirmTurn.llmResult.isMockFallback)
      }
    });
    missionState.conversationLog.push(confirmMsg);

    if (reviewerRejected) {
      const adjudication = await this.motherBrain.adjudicateConflict({
        taskId: task.taskId,
        actionType: task.actionType || "PEER_REVIEW_DISPUTE",
        objective: missionState.instruction,
        positions: [counterTurn.message, confirmMsg].filter(Boolean),
        consensusEngine: this.orchestrator.consensusEngine,
        strictLive
      });
      if (!adjudication.resolved || adjudication.requiresRevision || adjudication.winningAgent === reviewerId) {
        throw new Error(`PEER_REVIEW_REJECTED: ${adjudication.rationale || "Reviewer rejected counter-proposal"}`);
      }
    }
  }

  async executeApplyTask(task, missionState, blackboard, { sourceTargets, activeTestCmd, conversationId, strictLive = false }) {
    if (sourceTargets.length > 0 && this.isCodeModificationMission(missionState, blackboard)) {
      const repairReport = await this.engineering.executeAutonomousRepair({
        taskId: task.taskId,
        objective: missionState.instruction,
        targetFiles: sourceTargets,
        testCommand: activeTestCmd,
        maxAttempts: 2,
        precomputedProposal: blackboard.currentProposal,
        reviewerCritique: blackboard.reviewChallenge?.challenges || null
      });

      if (strictLive && !repairReport.llmBacked) {
        throw new Error("STRICT_LIVE_REQUIRED: Autonomous repair lacked live LLM backing");
      }
      if (!repairReport.success) {
        throw new Error(`POST_PATCH_TEST_FAILED: ${repairReport.error || "Tests did not pass within bounded attempts"}`);
      }

      blackboard.appliedPatchReport = repairReport;
      console.log(`  -> Atomic Patch Applied & Tests Passed (${repairReport.attemptsUsed} attempt(s)): ${repairReport.modifiedFiles.map((f) => f.path).join(", ")}`);

      const msg = this.orchestrator.messageBus.publish({
        conversation_id: conversationId,
        task_id: task.taskId,
        sender_agent_id: task.agentId,
        recipient_agent_id: "verifier_workstream_b",
        workstream_id: task.workstream,
        message_type: "RESULT_SUBMITTED",
        claims: [
          `Atomic patch applied to ${repairReport.modifiedFiles.map((f) => f.path).join(", ")}`,
          `Unit test execution: ${repairReport.testStatus} (exitCode=${repairReport.exitCode})`,
          ...Object.entries(repairReport.artifactSha256Map || {}).map(([p, h]) => `SHA-256(${p}): ${h}`)
        ],
        evidence_references: repairReport.modifiedFiles.map((f) => f.path),
        proposed_action: "Submit artifacts for independent isolated verification",
        confidence: 1.0,
        context_reference: {
          snapshotId: repairReport.snapshotId,
          artifactSha256Map: repairReport.artifactSha256Map,
          llmBacked: repairReport.llmBacked
        }
      });
      missionState.conversationLog.push(msg);
      return;
    }

    await this.executeGeneralSpecialistTask(task, missionState, blackboard, { conversationId, strictLive });
  }

  async executeVerifyTask(task, missionState, blackboard, { sourceTargets, activeTestCmd, ctx, conversationId, strictLive = false }) {
    const verifierId = task.agentId.startsWith("verifier_") ? task.agentId : "verifier_workstream_b";
    missionState.activatedAgents.add(verifierId);

    const implementingAgentId = blackboard.appliedPatchReport
      ? "lead_workstream_b"
      : (missionState.taskGraph.tasks.find((t) => t.kind === "APPLY" || t.kind === "PROPOSE")?.agentId || "lead_workstream_a");

    const hasTestFiles = Array.isArray(ctx.testFiles) && ctx.testFiles.length > 0;
    const hasExplicitCmd = Boolean(activeTestCmd && String(activeTestCmd).trim());

    if (hasTestFiles || hasExplicitCmd) {
      const artifactList = sourceTargets.length > 0 ? sourceTargets : (ctx.testFiles || []);
      const artifactSha256Map = {};
      for (const art of artifactList) {
        const fullArtPath = this.governance.security.assertSafePath(art);
        if (fs.existsSync(fullArtPath) && fs.statSync(fullArtPath).isFile()) {
          artifactSha256Map[art] = crypto
            .createHash("sha256")
            .update(fs.readFileSync(fullArtPath, "utf8"))
            .digest("hex");
        }
      }

      // Build concrete command segments to execute inside isolated VerifierWorker
      const parsedSegments = hasExplicitCmd
        ? this.parseCommandSegmentsForVerifier(activeTestCmd)
        : ctx.testFiles.map((tf) => ({
            rawSegment: `node ${tf}`,
            command: process.execPath,
            args: [tf]
          }));

      if (parsedSegments.length === 0) {
        throw new Error("INDEPENDENT_VERIFICATION_FAILED: No executable test segments parsed");
      }

      const verificationResults = [];
      for (let i = 0; i < parsedSegments.length; i++) {
        const seg = parsedSegments[i];
        const vr = this.governance.verifyTaskExecution({
          taskId: parsedSegments.length === 1 ? task.taskId : `${task.taskId}_cmd_${i + 1}`,
          implementingAgentId,
          verifierAgentId: verifierId,
          executionArtifacts: artifactList,
          testCommand: seg.command,
          testArgs: seg.args,
          workingDir: this.engineering.rootPath
        });
        if (!vr.verified) {
          throw new Error(`INDEPENDENT_VERIFICATION_FAILED (${seg.rawSegment}): ${vr.reason}`);
        }
        const sigValid = this.governance.verifyEvidenceSignature({
          sha256: vr.sha256,
          signature: vr.signature
        });
        if (!sigValid) {
          throw new Error("VERIFICATION_SIGNATURE_INVALID: Isolated cryptographic signature check failed");
        }
        verificationResults.push({ ...vr, sigValid, commandLabel: seg.rawSegment });
      }

      const primaryVerif = verificationResults[0];
      const primaryArtifact = artifactList[0] || activeTestCmd;
      const primarySha = artifactSha256Map[primaryArtifact] || primaryVerif.sha256;

      console.log(`  -> Independent Verification: ${primaryVerif.status} (${verificationResults.length} command(s), Evidence SHA: ${primaryVerif.sha256})`);
      for (const [artPath, artHash] of Object.entries(artifactSha256Map)) {
        console.log(`  -> Artifact File SHA-256 (${artPath}): ${artHash}`);
      }

      const msg = this.orchestrator.messageBus.publish({
        conversation_id: conversationId,
        task_id: task.taskId,
        sender_agent_id: verifierId,
        recipient_agent_id: "chief_orchestrator",
        workstream_id: task.workstream,
        message_type: "REVIEW_RESULT",
        claims: [
          `Independent isolated child-process verification passed (${verificationResults.map((r) => r.commandLabel).join(" && ")}, Exit Code 0).`,
          ...Object.entries(artifactSha256Map).map(([artPath, artHash]) => `Artifact File SHA-256 (${artPath}): ${artHash}`),
          `Verification Evidence SHA-256: ${primaryVerif.sha256}`,
          `Cryptographic Signature Valid: ${verificationResults.every((r) => r.sigValid)}`
        ],
        evidence_references: artifactList,
        proposed_action: "Mark mission verified complete and return consolidated report",
        confidence: 1.0,
        context_reference: {
          verifierProcess: primaryVerif.verifierProcess,
          signature: primaryVerif.signature,
          verifiedCommandsCount: verificationResults.length
        }
      });
      missionState.conversationLog.push(msg);

      missionState.verifiedTasks.push(task.taskId);
      missionState.evidenceRegistry.push({
        artifact: primaryArtifact,
        artifacts: artifactList,
        artifactSha256: primarySha,
        artifactSha256Map,
        verificationSha256: primaryVerif.sha256,
        signature: primaryVerif.signature,
        signatureVerified: verificationResults.every((r) => r.sigValid),
        verifierProcess: primaryVerif.verifierProcess,
        verifiedCommands: verificationResults.map((r) => r.commandLabel),
        verifiedBy: verifierId,
        status: "VERIFIED_COMPLETE"
      });
      return;
    }

    // Cognitive / non-code verification (live evaluation + adversarial hypothesis check + evidence hash)
    const claimsSummary = JSON.stringify(blackboard.findingsList.slice(-5));
    const hypothesis = await this.motherBrain.reasoning.challengeHypothesisLive({
      claim: blackboard.currentProposal?.summary || missionState.strategy.objectiveSummary || missionState.instruction,
      proposedAction: blackboard.currentProposal?.proposedAction || "Seal cognitive mission deliverable",
      supportingEvidence: [...(missionState.discoveredContext?.matchedFiles || []), ...blackboard.findingsList.slice(0, 3)],
      artifactContext: claimsSummary,
      objective: missionState.instruction
    });

    if (strictLive && !hypothesis.llmBacked) {
      throw new Error("STRICT_LIVE_REQUIRED: Cognitive verification fell back to local heuristic");
    }

    const evalRes = this.motherBrain.evaluator.evaluateOutput({
      content: `${blackboard.currentProposal?.summary || ""} ${claimsSummary} ${hypothesis.critique || ""}`,
      expectedCriteria: [],
      evidenceRefs: missionState.conversationLog.map((m) => m.task_id),
      modelMeta: { isMockFallback: !hypothesis.llmBacked },
      requireLiveLLM: strictLive
    });

    const evidenceRecord = this.governance.evidenceRegistry.registerEvidence({
      taskId: task.taskId,
      agentId: verifierId,
      evidenceType: "COGNITIVE_MISSION_VERIFIED",
      artifactPath: `data/memory/mission_${missionState.missionId}.json`,
      commandOutput: `Score=${evalRes.totalScore} | HypothesisApproved=${hypothesis.approved}`
    });

    const msg = this.orchestrator.messageBus.publish({
      conversation_id: conversationId,
      task_id: task.taskId,
      sender_agent_id: verifierId,
      recipient_agent_id: "chief_orchestrator",
      workstream_id: task.workstream,
      message_type: "REVIEW_RESULT",
      claims: [
        `Cognitive verification verdict: ${evalRes.verdict} (Score: ${evalRes.totalScore}/100)`,
        `Adversarial hypothesis confidence: ${hypothesis.confidence}`,
        `Evidence SHA-256: ${evidenceRecord.sha256}`
      ],
      evidence_references: [`evidence:${evidenceRecord.evidenceId}`],
      proposed_action: "Seal mission cognitive verification report",
      confidence: hypothesis.confidence
    });
    missionState.conversationLog.push(msg);

    if (!evalRes.passed) {
      throw new Error(`COGNITIVE_VERIFICATION_REJECTED: ${evalRes.verdict} (score=${evalRes.totalScore})`);
    }

    missionState.verifiedTasks.push(task.taskId);
    missionState.evidenceRegistry.push({
      artifact: evidenceRecord.artifactPath,
      verificationSha256: evidenceRecord.sha256,
      verifiedBy: verifierId,
      status: "EVIDENCE_SEALED"
    });
  }

  async executeGeneralSpecialistTask(task, missionState, blackboard, { conversationId, strictLive = false }) {
    // Skill-backed execution if research or repo analysis requested
    if (task.workstream === "WORKSTREAM_E" || /research|business/i.test(task.title)) {
      const skillRes = await this.skills.executeSkill(
        "complete-business-research",
        { companyName: task.title, targetSector: "TECHNOLOGY" },
        { permissions: ["search_web", "read_file", "evaluate_output"], modelRouter: this.router }
      );
      blackboard.findingsList.push(...(skillRes.result.findings || []));
    }

    const turn = await this.orchestrator.invokeAgentReasoning({
      agentId: task.agentId,
      taskId: task.taskId,
      conversationId,
      workstream: task.workstream,
      recipientAgentId: "chief_orchestrator",
      messageType: "PROGRESS_REPORTED",
      prompt: `OBJECTIVE: ${missionState.instruction}\nTASK: ${task.title}\nPRIOR FINDINGS:\n${blackboard.findingsList.slice(-4).join("\n")}\nExecute this task concisely with concrete deliverables. Return STRICT JSON ONLY: {"claims":["concrete output 1","concrete output 2"],"proposedAction":"...","confidence":0.9}`,
      taskType: task.taskType || "FAST_HEURISTICS",
      evidenceRefs: blackboard.findingsList.slice(0, 2),
      jsonMode: true,
      strictLive
    });
    if (turn.message) missionState.conversationLog.push(turn.message);
    blackboard.findingsList.push(...(turn.message?.claims || []));
  }

  recordAgentMessage(msg, missionState) {
    const published = this.orchestrator.messageBus.publish(msg);
    missionState.conversationLog.push(published);
    return published;
  }

  persistMissionState(missionState) {
    const stateFile = path.join(this.stateDir, `mission_${missionState.missionId}.json`);
    const serializable = {
      ...missionState,
      activatedAgents: Array.from(missionState.activatedAgents)
    };
    fs.writeFileSync(stateFile, JSON.stringify(serializable, null, 2), "utf8");
  }

  synthesizeMissionReport(missionState) {
    const agentsList = Array.from(missionState.activatedAgents);
    const stats = missionState.routerStats || this.router.getStats();
    const conclusion = missionState.status === "COMPLETED"
      ? `Mission '${missionState.missionId}' completed autonomously across ${agentsList.length} agents (${missionState.completedTasks.length}/${missionState.taskGraph.tasks.length} tasks, ${missionState.verifiedTasks.length} verified, ${stats.liveCallCount} live LLM calls, ${stats.totalTokens} tokens).`
      : `Mission '${missionState.missionId}' finished with status ${missionState.status} (completed=${missionState.completedTasks.length}, failed=${missionState.failedTasks.length}, founderApprovalsPending=${missionState.founderApprovalRequired.length}).`;

    return {
      missionId: missionState.missionId,
      status: missionState.status,
      instruction: missionState.instruction,
      durationMs: missionState.durationMs,
      strategySummary: missionState.strategy?.objectiveSummary || missionState.strategy?.objective || missionState.instruction,
      planSource: missionState.strategy?.planSource || "UNKNOWN",
      llmBackedPlan: Boolean(missionState.strategy?.llmBacked),
      activatedAgents: agentsList,
      totalTasks: missionState.taskGraph.tasks.length,
      completedTasks: missionState.completedTasks.length,
      verifiedTasks: missionState.verifiedTasks.length,
      failedTasks: missionState.failedTasks.length,
      totalInterAgentMessages: missionState.conversationLog.length,
      evidence: missionState.evidenceRegistry,
      founderApprovalsRequired: missionState.founderApprovalRequired,
      routerStats: stats,
      eventChainIntegrity: missionState.eventChainIntegrity || this.orchestrator.eventLogger.verifyChainIntegrity(),
      consolidatedConclusion: conclusion
    };
  }
}

module.exports = {
  UniversalCommandGateway
};
