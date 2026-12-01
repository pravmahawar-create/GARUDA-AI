/**
 * 🦅 GARUDA OS — AGENT IDENTITY & EVALUATOR ENGINES
 * Sovereign Brand Demarcation ("Mai GARUDA Hoon") & Verification Scorer
 * Spec: GARUDA Autonomous Intelligence Transformation Section 2
 */

class AgentIdentityManager {
  constructor() {
    this.sovereignName = "GARUDA OS";
    this.founder = "Praveen Mahawar";
  }

  formatAgentResponse(rawText, agentRole = "GARUDA Assistant") {
    // Strip vendor references if leaking to external user surfaces
    let cleaned = String(rawText || "");
    cleaned = cleaned.replace(/Google Gemini(?:\s+[0-9.]+)?(?:\s+(?:Live|Pro|Flash|Lite|Preview))*/gi, "GARUDA Sovereign Engine");
    cleaned = cleaned.replace(/OpenAI\s+GPT(?:-4o(?:-mini)?)?/gi, "GARUDA Sovereign Engine");
    cleaned = cleaned.replace(/Anthropic\s+Claude(?:\s+[0-9.]+)?(?:\s+(?:Sonnet|Haiku|Opus))?/gi, "GARUDA Neural Engine");
    cleaned = cleaned.replace(/\bGroq\b/gi, "GARUDA Inference Grid");

    return {
      agentIdentity: "GARUDA Sovereign AI Workforce",
      role: agentRole,
      content: cleaned,
      timestamp: new Date().toISOString()
    };
  }
}

class IntelligenceEvaluator {
  evaluateOutput({ content, expectedCriteria = [], evidenceRefs = [], modelMeta = null, requireLiveLLM = false }) {
    const text = String(content || "");
    let score = 0;
    const checks = [];

    const isMockFallback = Boolean(
      modelMeta?.isMockFallback === true ||
      modelMeta?.provider === "local_inference" ||
      /^LOCAL_FALLBACK_ONLY/i.test(text.trim())
    );

    checks.push({ check: "LIVE_LLM_VERIFIED", pass: !isMockFallback });
    if (!isMockFallback && text.trim().length >= 20) {
      score += 20;
    }

    // 1. Evidence presence
    const hasEvidence = Array.isArray(evidenceRefs) && evidenceRefs.length > 0;
    checks.push({ check: "EVIDENCE_ATTACHED", pass: hasEvidence });
    if (hasEvidence) score += 25;

    // 2. Placeholder check (Anti-Lazy Law)
    const hasPlaceholders = /TODO|FIXME|placeholder|\/\/\s*add code here/i.test(text);
    checks.push({ check: "ZERO_PLACEHOLDERS", pass: !hasPlaceholders });
    if (!hasPlaceholders && text.trim().length >= 20) score += 25;

    // 3. Criteria satisfaction (supports literal match or structured plan equivalence)
    const lower = text.toLowerCase();
    const synonymMap = {
      understand: ["understand", "analy", "scope", "objective", "objectivesummary", "rootcause"],
      plan: ["plan", "steps", "tasks", "architect", "strategy", "recommendedworkstreams"],
      execute: ["execute", "implement", "action", "patch", "verificationstrategy", "deliver"]
    };
    let criteriaPassed = 0;
    for (const c of expectedCriteria) {
      const cLow = String(c).toLowerCase();
      const candidates = synonymMap[cLow] || [cLow];
      if (candidates.some((k) => lower.includes(k))) {
        criteriaPassed++;
      }
    }
    const criteriaScore = expectedCriteria.length > 0 ? (criteriaPassed / expectedCriteria.length) * 30 : 30;
    checks.push({ check: "CRITERIA_SATISFIED", score: Number(criteriaScore.toFixed(2)), passedCount: criteriaPassed, totalCriteria: expectedCriteria.length });
    score += criteriaScore;

    const totalScore = isMockFallback ? Math.min(Math.round(score), 45) : Math.min(Math.round(score), 100);
    const passed = !isMockFallback && !hasPlaceholders && totalScore >= 70;
    let verdict = passed ? "ACCEPTED" : "REJECTED";
    if (isMockFallback) {
      verdict = requireLiveLLM ? "FALLBACK_REJECTED" : "FALLBACK_ONLY_NOT_VERIFIED";
    }

    return {
      totalScore,
      passed,
      isMockFallback,
      checks,
      verdict
    };
  }
}

class DecisionEngine {
  constructor(options = {}) {
    this.memory = options.memory;
    this.orchestrator = options.orchestrator;
  }

  decideTaskAction({ taskId, recommendations = [], actionType }) {
    // If Founder approval required (synced with ConsensusEngine & ApprovalController)
    const founderRequiredActions = new Set([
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

    if (founderRequiredActions.has(String(actionType || "").toUpperCase())) {
      return {
        action: "REQUEST_FOUNDER_APPROVAL",
        taskId,
        actionType,
        status: "HUMAN_APPROVAL_REQUIRED",
        reason: "Sovereign Founder Governance rule requires explicit authorization."
      };
    }

    // Default to highest confidence recommendation
    const valid = recommendations.filter(r => r.confidence >= 0.7);
    if (valid.length === 0) {
      return {
        action: "HOLD_FOR_MORE_EVIDENCE",
        taskId,
        status: "TASK_BLOCKED",
        reason: "All recommendations fall below 0.7 confidence threshold."
      };
    }

    valid.sort((a, b) => b.confidence - a.confidence);
    return {
      action: "EXECUTE_APPROVED_PLAN",
      taskId,
      selectedPlan: valid[0],
      status: "APPROVED"
    };
  }
}

module.exports = {
  AgentIdentityManager,
  IntelligenceEvaluator,
  DecisionEngine
};
