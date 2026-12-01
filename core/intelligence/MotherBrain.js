/**
 * 🦅 GARUDA OS — MOTHER BRAIN / PAWAN ASTRA CORE
 * Central Intelligence Facade, Autonomous Coordination & Synaptic Decisioning
 * Spec: GARUDA Autonomous Intelligence Transformation Section 2 & Section 15 (Credit Conservation)
 */

const { PersistentMemory, VERIFICATION_STATES } = require("./PersistentMemory");
const { ModelRouter } = require("./ModelRouter");
const { ContextAssembler } = require("./ContextAssembler");
const { ReasoningEngine } = require("./ReasoningEngine");
const { AgentIdentityManager, IntelligenceEvaluator, DecisionEngine } = require("./IntelligenceEvaluator");

class MotherBrain {
  constructor(options = {}) {
    this.memory = options.memory || new PersistentMemory(options.memoryOptions || {});
    this.router = options.router || new ModelRouter(options.routerOptions || {});
    this.contextAssembler = options.contextAssembler || new ContextAssembler(options.contextOptions || {});
    this.reasoning = options.reasoning || new ReasoningEngine({ modelRouter: this.router });
    this.identity = new AgentIdentityManager();
    this.evaluator = new IntelligenceEvaluator();
    this.decision = new DecisionEngine({ memory: this.memory, orchestrator: options.orchestrator });
  }

  assessComplexity(objective, options = {}) {
    if (options.taskType) {
      return {
        taskType: options.taskType,
        complexityLabel: options.taskType === "ARCHITECTURAL_REASONING" ? "HIGH" : (options.taskType === "CODE_GENERATION" ? "MEDIUM" : "LOW"),
        rationale: "Explicit caller complexity override"
      };
    }

    const text = String(objective || "").toLowerCase();
    const highSignals = [
      "architect", "multi-agent", "multi-file", "orchestrat", "security",
      "governance", "fintech", "refactor", "pipeline", "deploy", "audit",
      "disposable", "review", "challenge", "verify", "end-to-end"
    ];
    const codeSignals = [
      "fix", "bug", "patch", "implement", "function", "test", "code", "module", "api", "endpoint"
    ];

    const highHits = highSignals.filter((s) => text.includes(s)).length;
    const codeHits = codeSignals.filter((s) => text.includes(s)).length;

    if (highHits >= 2 || text.length > 240 || (Array.isArray(options.repoFiles) && options.repoFiles.length > 5)) {
      return {
        taskType: "ARCHITECTURAL_REASONING",
        complexityLabel: "HIGH",
        rationale: `Detected ${highHits} architectural/multi-workstream complexity signal(s)`
      };
    }

    if (codeHits >= 1) {
      return {
        taskType: "CODE_GENERATION",
        complexityLabel: "MEDIUM",
        rationale: `Detected ${codeHits} focused code/engineering signal(s)`
      };
    }

    return {
      taskType: "FAST_HEURISTICS",
      complexityLabel: "LOW",
      rationale: "Routine query or lightweight routing task — conserved credits via fast tier"
    };
  }

  selectRelevantMemory(objective, limit = 6) {
    const lessons = this.memory.queryLessons();
    const experiences = this.memory.queryExperiences();
    const keywords = String(objective || "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);

    const scoreItem = (item, idx, total) => {
      const text = `${item.category || ""} ${item.lesson || item.summary || ""} ${item.pattern || ""}`.toLowerCase();
      let score = idx / Math.max(total, 1); // slight recency bias [0..1]
      for (const kw of keywords) {
        if (text.includes(kw)) score += 2;
      }
      return score;
    };

    const scoredLessons = lessons
      .slice(-40)
      .map((item, idx, arr) => ({ item, score: scoreItem(item, idx, arr.length) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.ceil(limit / 2))
      .map((s) => s.item);

    const scoredExps = experiences
      .slice(-40)
      .map((item, idx, arr) => ({ item, score: scoreItem(item, idx, arr.length) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, Math.floor(limit / 2))
      .map((s) => s.item);

    return [...scoredLessons, ...scoredExps];
  }

  async processObjective({
    objective,
    workstream = "GLOBAL",
    taskId = null,
    userIntent = null,
    repoFiles = [],
    availableAgents = [],
    strictLive = false,
    taskType = null,
    preferredProvider = null
  }) {
    const activeTaskId = taskId || `task_${Date.now()}`;

    // 1. Assess Complexity per Section 15 Credit-Conservation Law
    const complexity = this.assessComplexity(objective, { taskType, repoFiles });

    // 2. Query relevant persistent memory (safely wrapped later as untrusted data)
    const memoryContext = this.selectRelevantMemory(objective, 6);

    // 3. Assemble dynamic context (retains <untrusted_memory_record> quarantine)
    const context = this.contextAssembler.assembleContext({
      basePrompt: userIntent ? `${objective}\nUser Intent: ${userIntent}` : objective,
      memoryContext,
      activeTask: { taskId: activeTaskId, title: objective, workstream }
    });

    // 4. Real LLM-backed Objective Decomposition via ReasoningEngine -> ModelRouter
    const plan = await this.reasoning.decomposeObjective(objective, {
      workstream,
      taskId: activeTaskId,
      contextSummary: context.assembledContext,
      repoFiles,
      availableAgents,
      taskType: complexity.taskType,
      preferredProvider
    });

    // 5. Build truthful reasoningOutput from real router telemetry (zero wasted duplicate LLM call)
    const telemetry = plan.modelTelemetry || {};
    const reasoningContent = plan.llmBacked
      ? (plan.rawReasoning || JSON.stringify({
          objectiveSummary: plan.objectiveSummary,
          steps: plan.steps,
          tasks: plan.tasks,
          verificationStrategy: plan.verificationStrategy
        }))
      : `LOCAL_FALLBACK_ONLY: ${plan.fallbackReason || "Live LLM unavailable"}`;

    const reasoningOutput = {
      provider: telemetry.provider || "local_inference",
      routedProvider: telemetry.routedProvider || telemetry.provider || "local_inference",
      model: telemetry.model || "garuda_local_fallback_v1",
      content: reasoningContent,
      tokensUsed: telemetry.tokensUsed || 0,
      costEstimateUSD: telemetry.costEstimateUSD || 0,
      latencyMs: telemetry.latencyMs || 0,
      fallbackUsed: Boolean(telemetry.fallbackUsed || !plan.llmBacked),
      isMockFallback: !plan.llmBacked
    };

    // 6. Evaluate intelligence quality honestly (never marks mock fallback as verified!)
    const evaluation = this.evaluator.evaluateOutput({
      content: reasoningOutput.content,
      expectedCriteria: ["UNDERSTAND", "PLAN", "EXECUTE"],
      evidenceRefs: plan.llmBacked
        ? ["PersistentMemory", "ModelRouter", `Plan:${plan.planId}`, ...(repoFiles.slice(0, 3))]
        : [],
      modelMeta: reasoningOutput,
      requireLiveLLM: strictLive
    });

    // 7. Record experience in persistent synaptic memory truthfully
    const experienceRecord = this.memory.recordExperience({
      type: "MOTHER_BRAIN_PLAN",
      summary: `Objective: ${objective.slice(0, 80)}`,
      verified: evaluation.passed && plan.llmBacked,
      claims: [evaluation.verdict, `planSource:${plan.planSource}`, `tasks:${plan.tasks.length}`],
      evidence: {
        provider: reasoningOutput.provider,
        model: reasoningOutput.model,
        tokensUsed: reasoningOutput.tokensUsed,
        planId: plan.planId,
        llmBacked: plan.llmBacked
      }
    });

    return {
      plan,
      reasoningOutput,
      evaluation,
      complexity,
      routerStats: this.router.getStats(),
      experienceId: experienceRecord.id,
      identity: this.identity.formatAgentResponse(reasoningOutput.content, "PAWAN ASTRA Mother Brain")
    };
  }

  async adjudicateConflict({ taskId, actionType = "TECHNICAL_CONFLICT", objective = "", positions = [], policyRules = [], consensusEngine = null, strictLive = false }) {
    // Protected actions still go straight to Founder Decision Gate
    if (consensusEngine && consensusEngine.isFounderProtectedAction(actionType)) {
      return {
        resolved: false,
        status: "HUMAN_APPROVAL_REQUIRED",
        escalateToFounder: true,
        reason: `MANDATORY_FOUNDER_APPROVAL: '${actionType}' cannot be adjudicated autonomously.`
      };
    }

    const decisionCheck = this.decision.decideTaskAction({
      taskId,
      actionType,
      recommendations: positions.map((p) => ({
        agentId: p.sender_agent_id,
        proposedAction: p.proposed_action,
        confidence: p.confidence ?? 0.5,
        evidenceCount: (p.evidence_references || []).length
      }))
    });

    if (decisionCheck.status === "HUMAN_APPROVAL_REQUIRED") {
      return {
        resolved: false,
        status: "HUMAN_APPROVAL_REQUIRED",
        escalateToFounder: true,
        reason: decisionCheck.reason
      };
    }

    // Physical policy rule disqualification BEFORE LLM/fallback ranking
    const disqualified = [];
    const eligiblePositions = [];
    for (const pos of positions) {
      const failedRules = (policyRules || []).filter((rule) => rule && typeof rule.check === "function" && rule.check(pos));
      if (failedRules.length > 0) {
        disqualified.push({
          agentId: pos.sender_agent_id,
          violatedRules: failedRules.map((r) => r.name || "POLICY_RULE")
        });
      } else {
        eligiblePositions.push(pos);
      }
    }

    if (eligiblePositions.length === 0) {
      return {
        resolved: false,
        status: "TASK_BLOCKED",
        winningAgent: null,
        acceptedAction: null,
        disqualified,
        reason: positions.length === 0 ? "NO_POSITIONS_SUBMITTED" : "ALL_POSITIONS_VIOLATE_POLICY",
        llmBacked: false
      };
    }

    const prompt = [
      `TASK ID: ${taskId}`,
      objective ? `OBJECTIVE: ${objective}` : "",
      `ACTION TYPE: ${actionType}`,
      disqualified.length > 0 ? `DISQUALIFIED (POLICY VIOLATIONS): ${JSON.stringify(disqualified)}` : "",
      `ELIGIBLE CONFLICTING POSITIONS:\n${JSON.stringify(eligiblePositions, null, 2).slice(0, 4500)}`,
      "Adjudicate strictly based on empirical evidence, edge-case safety, and policy compliance. Only pick a winningAgent from ELIGIBLE CONFLICTING POSITIONS. Return STRICT JSON:",
      '{"winningAgent":"agent_id","acceptedAction":"...","rationale":"...","confidence":0.0-1.0,"requiresRevision":boolean}'
    ].filter(Boolean).join("\n\n");

    const res = await this.router.routeAndExecute({
      taskType: "ARCHITECTURAL_REASONING",
      prompt,
      context: {
        systemPrompt: "You are PAWAN ASTRA, Supreme Tie-Breaker of GARUDA OS. Resolve technical conflicts strictly via empirical evidence. Return strict JSON.",
        temperature: 0.1,
        maxOutputTokens: 1024,
        jsonMode: true,
        strictLive
      }
    });

    const parsed = !res.isMockFallback ? ModelRouter.parseJsonFromContent(res.content) : null;
    const validAgentIds = new Set(eligiblePositions.map((p) => p.sender_agent_id));
    if (!parsed || !parsed.winningAgent || !validAgentIds.has(parsed.winningAgent)) {
      // Deterministic fallback by highest evidence + confidence among policy-compliant positions only
      const ranked = [...eligiblePositions].sort((a, b) => {
        const scoreA = (a.confidence || 0.5) * 40 + ((a.evidence_references || []).length * 15);
        const scoreB = (b.confidence || 0.5) * 40 + ((b.evidence_references || []).length * 15);
        return scoreB - scoreA;
      });
      const winner = ranked[0];
      return {
        resolved: Boolean(winner),
        status: winner ? "PAWAN_ASTRA_DETERMINISTIC_TIEBREAK" : "TASK_BLOCKED",
        winningAgent: winner?.sender_agent_id || null,
        acceptedAction: winner?.proposed_action || null,
        disqualified,
        rationale: "Fallback deterministic evidence ranking over policy-compliant positions used",
        llmBacked: false
      };
    }

    return {
      resolved: true,
      status: "PAWAN_ASTRA_ADJUDICATED",
      winningAgent: parsed.winningAgent,
      acceptedAction: parsed.acceptedAction,
      rationale: parsed.rationale,
      confidence: parsed.confidence ?? 0.85,
      requiresRevision: Boolean(parsed.requiresRevision),
      disqualified,
      llmBacked: true,
      modelTelemetry: {
        provider: res.provider,
        model: res.model,
        tokensUsed: res.tokensUsed
      }
    };
  }
}

module.exports = {
  MotherBrain,
  PersistentMemory,
  ModelRouter,
  ContextAssembler,
  ReasoningEngine,
  AgentIdentityManager,
  IntelligenceEvaluator,
  DecisionEngine,
  VERIFICATION_STATES
};
