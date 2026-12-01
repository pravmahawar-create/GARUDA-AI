/**
 * 🦅 GARUDA OS — PAWAN ASTRA REASONING ENGINE
 * Real LLM-Backed Cognitive Decomposition, Adversarial Review & Solution Synthesis
 * Spec: GARUDA Autonomous Intelligence Transformation Section 2 & Section 15 (Credit Conservation)
 */

const { ModelRouter } = require("./ModelRouter");

const VALID_WORKSTREAMS = new Set([
  "GLOBAL",
  "WORKSTREAM_A",
  "WORKSTREAM_B",
  "WORKSTREAM_C",
  "WORKSTREAM_D",
  "WORKSTREAM_E",
  "WORKSTREAM_F"
]);

const WORKSTREAM_DEFAULT_AGENTS = {
  GLOBAL: "chief_orchestrator",
  WORKSTREAM_A: "lead_workstream_a",
  WORKSTREAM_B: "lead_workstream_b",
  WORKSTREAM_C: "lead_workstream_c",
  WORKSTREAM_D: "lead_workstream_d",
  WORKSTREAM_E: "lead_workstream_e",
  WORKSTREAM_F: "verifier_workstream_f"
};

class ReasoningEngine {
  constructor(options = {}) {
    this.modelRouter = options.modelRouter || null;
  }

  getRouter() {
    if (!this.modelRouter) {
      this.modelRouter = new ModelRouter();
    }
    return this.modelRouter;
  }

  buildDeterministicFallbackPlan(objectiveText, reason = "OFFLINE_OR_FALLBACK", telemetry = null) {
    const planId = `plan_${Date.now()}`;
    const steps = [
      {
        stepIndex: 1,
        phase: "UNDERSTAND",
        action: `Inspect constraints, workspace files, and baseline status for: ${objectiveText}`,
        verificationCriterion: "Concrete file paths or runtime evidence captured",
        workstream: "GLOBAL"
      },
      {
        stepIndex: 2,
        phase: "PLAN",
        action: "Decompose execution into isolated tasks with file locks and specialist ownership",
        verificationCriterion: "Zero cross-agent lock conflict",
        workstream: "GLOBAL"
      },
      {
        stepIndex: 3,
        phase: "REVIEW",
        action: "Execute independent adversarial review and edge-case challenge",
        verificationCriterion: "All reviewer challenges addressed",
        workstream: "WORKSTREAM_B"
      },
      {
        stepIndex: 4,
        phase: "EXECUTE",
        action: "Execute approved implementation or operational workflow within security bounds",
        verificationCriterion: "Concrete artifacts or tool outputs produced",
        workstream: "WORKSTREAM_B"
      },
      {
        stepIndex: 5,
        phase: "VERIFY",
        action: "Independent verification and cryptographic SHA-256 evidence sealing",
        verificationCriterion: "Exit code 0 and policy compliance confirmed",
        workstream: "WORKSTREAM_F"
      }
    ];

    return {
      objective: objectiveText,
      objectiveSummary: objectiveText.slice(0, 180),
      planId,
      steps,
      tasks: [],
      recommendedWorkstreams: ["GLOBAL", "WORKSTREAM_B", "WORKSTREAM_F"],
      risks: ["Running in deterministic fallback mode without live LLM decomposition"],
      verificationStrategy: "Run automated test suite or independent verification checks",
      estimatedComplexity: "HIGH",
      planSource: "DETERMINISTIC_FALLBACK",
      llmBacked: false,
      fallbackReason: reason,
      modelTelemetry: telemetry
    };
  }

  normalizeDecomposedPlan(parsed, objectiveText, telemetry, rawContent) {
    const planId = `plan_${Date.now()}`;
    const complexity = ["LOW", "MEDIUM", "HIGH"].includes(String(parsed.estimatedComplexity || parsed.complexity || "").toUpperCase())
      ? String(parsed.estimatedComplexity || parsed.complexity).toUpperCase()
      : "MEDIUM";

    const rawTasks = Array.isArray(parsed.tasks) ? parsed.tasks.slice(0, 8) : [];
    const seenIds = new Set();
    const tasks = rawTasks.map((t, idx) => {
      const rawWs = String(t.workstream || "GLOBAL").toUpperCase();
      const workstream = VALID_WORKSTREAMS.has(rawWs) ? rawWs : "GLOBAL";
      const phase = String(t.phase || "EXECUTE").toUpperCase();
      let taskId = String(t.id || t.taskId || `T${idx + 1}_${phase}`).replace(/[^A-Za-z0-9_-]/g, "_");
      if (seenIds.has(taskId)) taskId = `${taskId}_${idx + 1}`;
      seenIds.add(taskId);

      const defaultAgent = phase.includes("REVIEW")
        ? `reviewer_${workstream === "GLOBAL" ? "workstream_b" : workstream.toLowerCase()}`
        : phase.includes("VERIF")
          ? `verifier_${workstream === "GLOBAL" ? "workstream_b" : workstream.toLowerCase()}`
          : (WORKSTREAM_DEFAULT_AGENTS[workstream] || "chief_orchestrator");

      return {
        id: taskId,
        title: String(t.title || t.action || `Task ${idx + 1}`).slice(0, 180),
        phase,
        workstream,
        agentId: String(t.agentId || defaultAgent),
        taskType: ["ARCHITECTURAL_REASONING", "CODE_GENERATION", "FAST_HEURISTICS", "ROUTINE_ROUTING"].includes(t.taskType)
          ? t.taskType
          : (phase.includes("CODE") || phase.includes("FIX") || phase.includes("APPLY") ? "CODE_GENERATION" : "FAST_HEURISTICS"),
        actionType: String(t.actionType || "STANDARD_EXECUTION").toUpperCase(),
        dependencies: Array.isArray(t.dependencies) ? t.dependencies.map(String) : [],
        requiredFiles: Array.isArray(t.requiredFiles) ? t.requiredFiles.map(String) : [],
        acceptanceCriteria: String(t.acceptanceCriteria || t.verificationCriterion || "Verified output with concrete evidence"),
        testCommand: t.testCommand ? String(t.testCommand) : null
      };
    });

    // Sanitize dependencies to only reference earlier valid task IDs (guarantees acyclic DAG)
    const validIds = new Set();
    for (let i = 0; i < tasks.length; i++) {
      const resolvedDeps = [];
      for (const rawDep of tasks[i].dependencies) {
        const cleanDep = String(rawDep || "").replace(/[^A-Za-z0-9_-]/g, "_");
        if (validIds.has(cleanDep)) {
          resolvedDeps.push(cleanDep);
        } else {
          // Match prefix like "T1" -> "T1_ANALYSIS" among earlier tasks
          const prefixMatch = Array.from(validIds).find((vid) => vid === rawDep || vid.startsWith(`${cleanDep}_`));
          if (prefixMatch) resolvedDeps.push(prefixMatch);
        }
      }
      tasks[i].dependencies = Array.from(new Set(resolvedDeps));
      if (tasks[i].dependencies.length === 0 && i > 0 && parsed.enforceSequentialFallback) {
        tasks[i].dependencies = [tasks[i - 1].id];
      }
      validIds.add(tasks[i].id);
    }

    const rawSteps = Array.isArray(parsed.steps) && parsed.steps.length > 0
      ? parsed.steps
      : tasks.map((t, idx) => ({
          stepIndex: idx + 1,
          phase: t.phase,
          action: t.title,
          verificationCriterion: t.acceptanceCriteria,
          workstream: t.workstream,
          targetFiles: t.requiredFiles
        }));

    const steps = rawSteps.map((s, idx) => ({
      stepIndex: Number(s.stepIndex) || (idx + 1),
      phase: String(s.phase || "EXECUTE").toUpperCase(),
      action: String(s.action || s.title || `Execute step ${idx + 1}`),
      verificationCriterion: String(s.verificationCriterion || s.acceptanceCriteria || "Evidence verified"),
      workstream: VALID_WORKSTREAMS.has(String(s.workstream || "").toUpperCase())
        ? String(s.workstream).toUpperCase()
        : "GLOBAL",
      targetFiles: Array.isArray(s.targetFiles) ? s.targetFiles : []
    }));

    const recommendedWorkstreams = Array.isArray(parsed.recommendedWorkstreams) && parsed.recommendedWorkstreams.length > 0
      ? parsed.recommendedWorkstreams.filter((w) => VALID_WORKSTREAMS.has(String(w).toUpperCase())).map((w) => String(w).toUpperCase())
      : Array.from(new Set(tasks.map((t) => t.workstream)));

    return {
      objective: objectiveText,
      objectiveSummary: String(parsed.objectiveSummary || objectiveText).slice(0, 300),
      planId,
      steps,
      tasks,
      recommendedWorkstreams: recommendedWorkstreams.length > 0 ? recommendedWorkstreams : ["GLOBAL"],
      risks: Array.isArray(parsed.risks) ? parsed.risks.map(String) : [],
      verificationStrategy: String(parsed.verificationStrategy || "Independent verification and evidence hashing"),
      estimatedComplexity: complexity,
      planSource: "LIVE_LLM",
      llmBacked: true,
      modelTelemetry: telemetry,
      rawReasoning: rawContent
    };
  }

  async decomposeObjective(objectiveText, options = {}) {
    if (!objectiveText || typeof objectiveText !== "string") {
      throw new Error("REASONING_ERROR: Objective text must be provided");
    }

    const router = this.getRouter();
    const repoFilesSnippet = Array.isArray(options.repoFiles) && options.repoFiles.length > 0
      ? options.repoFiles.slice(0, 30).join(", ")
      : "Not pre-scanned";

    const availableAgentsSnippet = Array.isArray(options.availableAgents) && options.availableAgents.length > 0
      ? options.availableAgents.slice(0, 20).join(", ")
      : "chief_orchestrator, pawan_astra, lead_workstream_a..f, reviewer_workstream_a..f, verifier_workstream_a..f";

    const systemPrompt = [
      "You are PAWAN ASTRA, the central reasoning and architectural decomposition engine of GARUDA OS.",
      "Decompose the objective into a minimal, realistic, verifiable DAG of tasks (3 to 6 tasks max).",
      "Workstreams available: GLOBAL, WORKSTREAM_A (Intelligence), WORKSTREAM_B (Engineering/Code/Tests), WORKSTREAM_C (Agentplace), WORKSTREAM_D (Revenue Ops), WORKSTREAM_E (Skills/Automation), WORKSTREAM_F (Governance/Security Verification).",
      "Rules:",
      "- Never include protected actions like PRODUCTION_DEPLOYMENT, GIT_PUSH, or COMMERCIAL_COMMITMENT unless explicitly requested; if included, label their actionType accurately so the Founder Gate intercepts them.",
      "- For code/bugfix tasks, include ANALYSIS -> PROPOSE_FIX -> PEER_REVIEW_CHALLENGE -> RESOLVE_CHALLENGE -> APPLY_AND_TEST -> INDEPENDENT_VERIFICATION phases.",
      "- Keep dependencies strictly acyclic (a task can only depend on earlier task ids).",
      "- Return STRICT JSON ONLY matching this schema:",
      '{"objectiveSummary":"...","estimatedComplexity":"LOW|MEDIUM|HIGH","recommendedWorkstreams":["..."],"risks":["..."],"verificationStrategy":"...","tasks":[{"id":"T1_ANALYSIS","title":"...","phase":"UNDERSTAND|PLAN|PROPOSE|REVIEW|RESOLVE|EXECUTE|VERIFY","workstream":"WORKSTREAM_B","agentId":"lead_workstream_b","taskType":"CODE_GENERATION|FAST_HEURISTICS|ARCHITECTURAL_REASONING","actionType":"STANDARD_EXECUTION","dependencies":[],"requiredFiles":["relative/path.js"],"acceptanceCriteria":"...","testCommand":"node ... or null"}],"steps":[{"stepIndex":1,"phase":"UNDERSTAND","action":"...","verificationCriterion":"...","workstream":"WORKSTREAM_B"}]}'
    ].join("\n");

    const contextBlock = options.contextSummary
      ? String(options.contextSummary).slice(0, 4500)
      : objectiveText;

    const prompt = [
      `OBJECTIVE: ${objectiveText}`,
      `PRIMARY WORKSTREAM: ${options.workstream || "GLOBAL"}`,
      `DISCOVERED REPO FILES: ${repoFilesSnippet}`,
      `AVAILABLE AGENTS: ${availableAgentsSnippet}`,
      options.contextSummary ? `ASSEMBLED CONTEXT:\n${contextBlock}` : "",
      "Respond with strict JSON only."
    ].filter(Boolean).join("\n\n");

    let llmRes;
    try {
      llmRes = await router.routeAndExecute({
        taskType: options.taskType || "ARCHITECTURAL_REASONING",
        preferredProvider: options.preferredProvider || null,
        prompt,
        context: {
          systemPrompt,
          temperature: 0.15,
          maxOutputTokens: 2048,
          jsonMode: true
        }
      });
    } catch (err) {
      if (/LOOP_GUARD_TRIGGERED|BUDGET_GUARD_TRIGGERED/.test(err.message) || router.strictLive) {
        throw err;
      }
      return this.buildDeterministicFallbackPlan(objectiveText, `ROUTER_ERROR: ${err.message}`, null);
    }

    const telemetry = {
      provider: llmRes.provider,
      routedProvider: llmRes.routedProvider,
      model: llmRes.model,
      tokensUsed: llmRes.tokensUsed || 0,
      costEstimateUSD: llmRes.costEstimateUSD || 0,
      latencyMs: llmRes.latencyMs || 0,
      fallbackUsed: Boolean(llmRes.fallbackUsed),
      isMockFallback: Boolean(llmRes.isMockFallback)
    };

    if (llmRes.isMockFallback) {
      return this.buildDeterministicFallbackPlan(
        objectiveText,
        llmRes.primaryError || "LOCAL_INFERENCE_FALLBACK",
        telemetry
      );
    }

    let parsed = ModelRouter.parseJsonFromContent(llmRes.content);

    // Zero-Loop Law (Section 15): at most 1 repair attempt if malformed JSON
    if (!parsed || typeof parsed !== "object") {
      try {
        const repairRes = await router.routeAndExecute({
          taskType: "FAST_HEURISTICS",
          prompt: `Convert the following plan text into valid JSON matching {"objectiveSummary":"...","estimatedComplexity":"MEDIUM","recommendedWorkstreams":["GLOBAL"],"risks":[],"verificationStrategy":"...","tasks":[],"steps":[{"stepIndex":1,"phase":"UNDERSTAND","action":"...","verificationCriterion":"..."}]}.\n\nTEXT:\n${llmRes.content.slice(0, 2500)}`,
          context: { temperature: 0, maxOutputTokens: 1500, jsonMode: true }
        });
        if (!repairRes.isMockFallback) {
          parsed = ModelRouter.parseJsonFromContent(repairRes.content);
          telemetry.tokensUsed += repairRes.tokensUsed || 0;
          telemetry.costEstimateUSD = Number((telemetry.costEstimateUSD + (repairRes.costEstimateUSD || 0)).toFixed(6));
        }
      } catch (_) {}
    }

    if (!parsed || typeof parsed !== "object") {
      return this.buildDeterministicFallbackPlan(objectiveText, "JSON_PARSE_FAILED_AFTER_REPAIR", telemetry);
    }

    return this.normalizeDecomposedPlan(parsed, objectiveText, telemetry, llmRes.content);
  }

  challengeHypothesis({ claim, supportingEvidence = [] }) {
    // Synchronous adversarial heuristic check (kept for backward compatibility)
    const hasConcreteFile = supportingEvidence.some(e => typeof e === "string" && (e.includes(".js") || e.includes(".json") || e.includes("/")));
    const hasTestLog = supportingEvidence.some(e => typeof e === "string" && (e.includes("PASS") || e.includes("exit code 0") || e.includes("tests")));

    const isSupported = hasConcreteFile || hasTestLog;
    const confidence = isSupported ? 0.95 : 0.20;

    return {
      claim,
      isChallenged: !isSupported,
      confidence,
      critique: isSupported
        ? "Hypothesis backed by concrete repository or runtime evidence"
        : "UNSUPPORTED_HYPOTHESIS: Claim lacks verifiable file path, test output, or cryptographic proof"
    };
  }

  async challengeHypothesisLive({ claim, proposedAction = "", supportingEvidence = [], artifactContext = "", objective = "", highStakes = false }) {
    const router = this.getRouter();
    const systemPrompt = [
      "You are an independent adversarial architecture & security reviewer in GARUDA OS.",
      "Critically challenge the proposed claim/action against actual code/evidence.",
      "Look specifically for boundary flaws, negative/overflow inputs, missing type guards, security gaps, or unverified assumptions.",
      "Return STRICT JSON ONLY:",
      '{"approved":boolean,"isChallenged":boolean,"severity":"NONE|LOW|MEDIUM|HIGH","challenges":["specific edge-case or flaw"],"requiredChanges":["concrete requirement"],"confidence":0.0-1.0,"critique":"concise technical summary"}'
    ].join("\n");

    const prompt = [
      objective ? `OBJECTIVE: ${objective}` : "",
      `CLAIM: ${claim}`,
      proposedAction ? `PROPOSED ACTION: ${proposedAction}` : "",
      `EVIDENCE REFS: ${JSON.stringify(supportingEvidence)}`,
      artifactContext ? `ARTIFACT / CODE CONTEXT:\n${String(artifactContext).slice(0, 5000)}` : "",
      "Respond in strict JSON."
    ].filter(Boolean).join("\n\n");

    try {
      const res = await router.routeAndExecute({
        taskType: highStakes ? "ARCHITECTURAL_REASONING" : "FAST_HEURISTICS",
        prompt,
        context: { systemPrompt, temperature: 0.2, maxOutputTokens: 1200, jsonMode: true }
      });

      const telemetry = {
        provider: res.provider,
        model: res.model,
        tokensUsed: res.tokensUsed || 0,
        costEstimateUSD: res.costEstimateUSD || 0,
        latencyMs: res.latencyMs || 0,
        isMockFallback: Boolean(res.isMockFallback)
      };

      if (res.isMockFallback) {
        const heuristic = this.challengeHypothesis({ claim, supportingEvidence });
        return {
          ...heuristic,
          approved: !heuristic.isChallenged,
          severity: heuristic.isChallenged ? "HIGH" : "NONE",
          challenges: heuristic.isChallenged ? [heuristic.critique] : [],
          requiredChanges: [],
          llmBacked: false,
          modelTelemetry: telemetry
        };
      }

      const parsed = ModelRouter.parseJsonFromContent(res.content);
      if (!parsed || typeof parsed !== "object") {
        return {
          claim,
          approved: false,
          isChallenged: true,
          severity: "MEDIUM",
          challenges: ["Reviewer output could not be parsed as structured JSON; manual clarification required."],
          requiredChanges: ["Provide structured verification details"],
          confidence: 0.5,
          critique: res.content.slice(0, 500),
          llmBacked: true,
          modelTelemetry: telemetry
        };
      }

      const challenges = Array.isArray(parsed.challenges) ? parsed.challenges.map(String) : [];
      const isChallenged = Boolean(parsed.isChallenged ?? (challenges.length > 0 && !parsed.approved));
      const approved = Boolean(parsed.approved ?? !isChallenged);
      const confidence = typeof parsed.confidence === "number"
        ? Math.min(1, Math.max(0, parsed.confidence))
        : (approved ? 0.9 : 0.75);

      return {
        claim,
        approved,
        isChallenged,
        severity: String(parsed.severity || (isChallenged ? "MEDIUM" : "NONE")).toUpperCase(),
        challenges,
        requiredChanges: Array.isArray(parsed.requiredChanges) ? parsed.requiredChanges.map(String) : [],
        confidence,
        critique: String(parsed.critique || (challenges[0] || "Review complete")),
        llmBacked: true,
        modelTelemetry: telemetry
      };
    } catch (err) {
      if (/LOOP_GUARD_TRIGGERED|BUDGET_GUARD_TRIGGERED/.test(err.message) || router.strictLive) {
        throw err;
      }
      const heuristic = this.challengeHypothesis({ claim, supportingEvidence });
      return {
        ...heuristic,
        approved: !heuristic.isChallenged,
        severity: "MEDIUM",
        challenges: [err.message],
        requiredChanges: [],
        llmBacked: false,
        modelTelemetry: { error: err.message }
      };
    }
  }

  async synthesizeSolution({ objective, taskTitle, role = "SPECIALIST", contextText = "", artifactContext = "", critique = null, taskType = "CODE_GENERATION", jsonMode = false }) {
    const router = this.getRouter();
    const systemPrompt = [
      `You are ${role} in the GARUDA Sovereign AI Workforce.`,
      "Base every claim strictly on observed files, tool outputs, and verified engineering principles (100% Anti-Fabrication Law).",
      jsonMode ? "Return STRICT JSON ONLY." : "Be concise, technical, and evidence-backed."
    ].join("\n");

    const prompt = [
      objective ? `MISSION OBJECTIVE: ${objective}` : "",
      `TASK: ${taskTitle}`,
      contextText ? `CONTEXT:\n${String(contextText).slice(0, 4500)}` : "",
      artifactContext ? `SOURCE / ARTIFACTS:\n${String(artifactContext).slice(0, 5000)}` : "",
      critique ? `REVIEWER CRITIQUE TO ADDRESS:\n${typeof critique === "string" ? critique : JSON.stringify(critique)}` : ""
    ].filter(Boolean).join("\n\n");

    const res = await router.routeAndExecute({
      taskType,
      prompt,
      context: { systemPrompt, temperature: 0.2, maxOutputTokens: 2048, jsonMode }
    });

    const parsed = jsonMode && !res.isMockFallback ? ModelRouter.parseJsonFromContent(res.content) : null;
    return {
      content: res.content,
      parsed,
      llmBacked: !res.isMockFallback,
      telemetry: {
        provider: res.provider,
        routedProvider: res.routedProvider,
        model: res.model,
        tokensUsed: res.tokensUsed || 0,
        costEstimateUSD: res.costEstimateUSD || 0,
        latencyMs: res.latencyMs || 0,
        fallbackUsed: Boolean(res.fallbackUsed),
        isMockFallback: Boolean(res.isMockFallback)
      }
    };
  }
}

module.exports = {
  ReasoningEngine,
  VALID_WORKSTREAMS,
  WORKSTREAM_DEFAULT_AGENTS
};
