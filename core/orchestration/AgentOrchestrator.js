/**
 * 🦅 GARUDA OS — AGENT ORCHESTRATOR
 * Master Orchestrator for Multi-Agent Lifecycle, Real LLM Agent Dispatch, Inter-Agent Consensus & Debate
 * Spec: GARUDA Autonomous Intelligence Transformation Section 1 & Section 15
 */

const path = require("path");
const { AgentRegistry, AGENT_ROLES } = require("./AgentRegistry");
const { AgentMessageBus } = require("./AgentMessageBus");
const { WorkflowStateManager, WORKFLOW_STATES } = require("./WorkflowStateManager");
const { ConsensusEngine } = require("./ConsensusEngine");
const { TaskScheduler } = require("./TaskScheduler");
const { AgentCapabilityRegistry } = require("./AgentCapabilityRegistry");
const { AgentConversationStore } = require("./AgentConversationStore");
const { AgentEventLogger } = require("./AgentEventLogger");
const { ModelRouter } = require("../intelligence/ModelRouter");
const { SecurityGateway } = require("../governance/SecurityGateway");
const { PatchManager } = require("../engineering/PatchManager");

class AgentOrchestrator {
  constructor(options = {}) {
    this.capabilityRegistry = new AgentCapabilityRegistry();
    this.agentRegistry = new AgentRegistry({ capabilityRegistry: this.capabilityRegistry });
    this.conversationStore = new AgentConversationStore(options.storeOptions || {});
    this.eventLogger = new AgentEventLogger(options.loggerOptions || {});
    this.messageBus = new AgentMessageBus({
      conversationStore: this.conversationStore,
      eventLogger: this.eventLogger
    });
    this.stateManager = new WorkflowStateManager();
    this.consensusEngine = new ConsensusEngine();
    this.taskScheduler = new TaskScheduler();
    this.modelRouter = options.modelRouter || null;
    this.reasoningEngine = options.reasoningEngine || null;
    this.security = options.securityGateway || new SecurityGateway();
    this.patchValidator = new PatchManager({ securityGateway: this.security });

    this.initDefaultWorkforce();
  }

  getRouter() {
    if (!this.modelRouter) {
      this.modelRouter = new ModelRouter();
    }
    return this.modelRouter;
  }

  resolveWorkstreamLead(workstream) {
    const ws = String(workstream || "GLOBAL").toUpperCase();
    if (ws === "GLOBAL") return "chief_orchestrator";
    const normalized = ws.startsWith("WORKSTREAM_") ? ws.toLowerCase() : `workstream_${ws.toLowerCase()}`;
    return `lead_${normalized}`;
  }

  initDefaultWorkforce() {
    // 1. Chief Orchestrator
    this.agentRegistry.registerAgent({
      agentId: "chief_orchestrator",
      name: "GARUDA Chief Orchestrator",
      role: AGENT_ROLES.CHIEF_ORCHESTRATOR,
      workstream: "GLOBAL",
      model: "architectural_reasoning",
      capabilities: [
        "GLOBAL_COORDINATION",
        "TASK_DECOMPOSITION",
        "CONSENSUS_TIE_BREAKING"
      ]
    });

    // 2. PAWAN ASTRA (Reasoning Coordinator)
    this.agentRegistry.registerAgent({
      agentId: "pawan_astra",
      name: "PAWAN ASTRA Reasoning Engine",
      role: AGENT_ROLES.REASONING_COORDINATOR,
      workstream: "GLOBAL",
      model: "architectural_reasoning",
      capabilities: [
        "MULTI_MODEL_REASONING",
        "TASK_DECOMPOSITION",
        "CONSENSUS_TIE_BREAKING"
      ]
    });

    // 3. Workstream Leads
    const workstreams = [
      { id: "A", name: "Mother Brain Lead", model: "architectural_reasoning", caps: ["MULTI_MODEL_REASONING"] },
      { id: "B", name: "Engineering Lead", model: "code_generation", caps: ["REPOSITORY_ANALYSIS", "CODE_GENERATION", "PATCH_MANAGEMENT"] },
      { id: "C", name: "Agentplace Lead", model: "fast_heuristics", caps: ["AGENTPLACE_INTEGRATION", "TENANT_DATA_ISOLATION"] },
      { id: "D", name: "Revenue Ops Lead", model: "fast_heuristics", caps: ["OPPORTUNITY_DISCOVERY", "BUYER_QUALIFICATION", "PROPOSAL_GENERATION"] },
      { id: "E", name: "Skills Automation Lead", model: "fast_heuristics", caps: ["SKILL_EXECUTION", "MCP_CLIENT_MANAGEMENT", "BROWSER_AUTOMATION"] },
      { id: "F", name: "Governance & Security Lead", model: "architectural_reasoning", caps: ["INDEPENDENT_VERIFICATION", "PERMISSION_ENFORCEMENT", "FOUNDER_GATE_ESCALATION"] }
    ];

    for (const ws of workstreams) {
      this.agentRegistry.registerAgent({
        agentId: `lead_workstream_${ws.id.toLowerCase()}`,
        name: ws.name,
        role: AGENT_ROLES.WORKSTREAM_LEAD,
        workstream: `WORKSTREAM_${ws.id}`,
        model: ws.model,
        capabilities: ws.caps
      });

      // Independent reviewer and verifier for each workstream
      this.agentRegistry.registerAgent({
        agentId: `reviewer_workstream_${ws.id.toLowerCase()}`,
        name: `${ws.name} Reviewer`,
        role: AGENT_ROLES.ARCHITECTURE_REVIEWER,
        workstream: `WORKSTREAM_${ws.id}`,
        model: "fast_heuristics",
        capabilities: ["ARCHITECTURE_REVIEW", "INDEPENDENT_VERIFICATION"]
      });

      this.agentRegistry.registerAgent({
        agentId: `verifier_workstream_${ws.id.toLowerCase()}`,
        name: `${ws.name} Verifier`,
        role: AGENT_ROLES.INDEPENDENT_VERIFIER,
        workstream: `WORKSTREAM_${ws.id}`,
        model: "isolated_verifier",
        capabilities: ["INDEPENDENT_VERIFICATION", "TEST_EXECUTION"]
      });
    }
  }

  submitTaskProposal({ taskId, title, workstream, proposingAgentId, actionType, claims, requiredFiles = [], priority = "NORMAL", dependencies = [] }) {
    // 1. Init in State Manager
    const workflow = this.stateManager.initTask(taskId, { title, workstream, actionType });

    // 2. Schedule in Task Queue
    const task = this.taskScheduler.createTask({
      taskId,
      title,
      workstream,
      priority,
      dependencies,
      requiredFiles,
      assignedAgent: proposingAgentId
    });

    // 3. Dispatch proposal message to MessageBus
    this.messageBus.publish({
      conversation_id: `conv_${taskId}`,
      task_id: taskId,
      sender_agent_id: proposingAgentId,
      recipient_agent_id: this.resolveWorkstreamLead(workstream),
      workstream_id: workstream,
      message_type: "TASK_PROPOSED",
      claims: claims || `Proposed execution for ${title}`,
      proposed_action: actionType,
      confidence: 0.9,
      context_reference: { requiredFiles }
    });

    return { task, workflow };
  }

  processTransition(taskId, nextState, { actor, reason, evidence = {} }) {
    return this.stateManager.transition(taskId, nextState, { actor, reason, evidence });
  }

  evaluateConsensus(taskId, actionType, positions = [], policyRules = []) {
    return this.consensusEngine.evaluateDispute({ taskId, actionType, positions, policyRules });
  }

  selectTaskTypeForAgent(agentId, explicitTaskType = null) {
    if (explicitTaskType) return explicitTaskType;
    const agent = this.agentRegistry.getAgent(agentId);
    if (!agent) return "FAST_HEURISTICS";
    if (agent.role === AGENT_ROLES.CHIEF_ORCHESTRATOR || agent.role === AGENT_ROLES.REASONING_COORDINATOR) {
      return "ARCHITECTURAL_REASONING";
    }
    if (agent.role === AGENT_ROLES.WORKSTREAM_LEAD && agent.workstream === "WORKSTREAM_B") {
      return "CODE_GENERATION";
    }
    return "FAST_HEURISTICS";
  }

  async invokeAgentReasoning({
    agentId,
    taskId,
    conversationId,
    workstream = "GLOBAL",
    recipientAgentId = "chief_orchestrator",
    messageType = "FINDING",
    prompt,
    systemPrompt = "",
    taskType = null,
    evidenceRefs = [],
    proposedAction = null,
    jsonMode = false,
    maxOutputTokens = 2048,
    contextReference = {},
    publishMessage = true,
    strictLive = false
  }) {
    const agent = this.agentRegistry.getAgent(agentId);
    if (!agent) {
      throw new Error(`AGENT_NOT_FOUND: Cannot invoke unregistered agent '${agentId}'`);
    }

    const router = this.getRouter();
    const resolvedTaskType = this.selectTaskTypeForAgent(agentId, taskType);
    this.agentRegistry.updateStatus(agentId, "BUSY", taskId);

    try {
      const llmResult = await router.routeAndExecute({
        taskType: resolvedTaskType,
        prompt,
        context: {
          systemPrompt: systemPrompt || `You are ${agent.name} (${agent.role}) in GARUDA OS (${agent.workstream}). Ground every claim in concrete evidence.`,
          temperature: 0.15,
          maxOutputTokens,
          jsonMode,
          strictLive
        }
      });

      const sanitizedContent = this.security.redactSecrets(llmResult.content || "");
      const llmBacked = !llmResult.isMockFallback;
      const parsed = jsonMode && llmBacked ? ModelRouter.parseJsonFromContent(sanitizedContent) : null;

      let claims = [];
      if (parsed && Array.isArray(parsed.claims) && parsed.claims.length > 0) {
        claims = parsed.claims.map((c) => this.security.redactSecrets(String(c)));
      } else if (parsed && Array.isArray(parsed.challenges) && parsed.challenges.length > 0) {
        claims = parsed.challenges.map((c) => this.security.redactSecrets(String(c)));
      } else if (parsed && (parsed.summary || parsed.rootCause || parsed.critique)) {
        claims = [this.security.redactSecrets(String(parsed.summary || parsed.rootCause || parsed.critique))];
      } else {
        claims = [sanitizedContent.slice(0, 600)];
      }

      const derivedAction = proposedAction
        || (parsed && (parsed.proposedAction || parsed.proposed_action))
        || `${agent.name} completed ${messageType}`;

      const confidence = llmBacked
        ? (typeof parsed?.confidence === "number" ? Math.min(1, Math.max(0, parsed.confidence)) : 0.88)
        : 0.25;

      let message = null;
      if (publishMessage) {
        message = this.messageBus.publish({
          conversation_id: conversationId || `conv_${taskId}`,
          task_id: taskId,
          sender_agent_id: agentId,
          recipient_agent_id: recipientAgentId,
          workstream_id: workstream,
          message_type: messageType,
          claims,
          evidence_references: evidenceRefs,
          proposed_action: String(derivedAction),
          confidence,
          context_reference: {
            ...contextReference,
            llmBacked,
            provider: llmResult.provider,
            model: llmResult.model,
            tokensUsed: llmResult.tokensUsed || 0,
            isMockFallback: Boolean(llmResult.isMockFallback)
          }
        });
      }

      return {
        llmResult: { ...llmResult, content: sanitizedContent },
        parsed,
        message,
        llmBacked
      };
    } finally {
      this.agentRegistry.updateStatus(agentId, "ONLINE", null);
    }
  }

  safeAdvanceState(taskId, nextState, info) {
    try {
      const current = this.stateManager.getState(taskId);
      if (!current) return null;
      return this.stateManager.transition(taskId, nextState, info);
    } catch (_) {
      return null;
    }
  }

  advanceThroughStates(taskId, statesSequence = [], info = {}) {
    for (const st of statesSequence) {
      this.safeAdvanceState(taskId, st, info);
    }
    return this.stateManager.getState(taskId);
  }

  completeTaskWorkflow(taskId, actor, reason = "Task execution completed", evidence = {}) {
    const current = this.stateManager.getState(taskId);
    if (!current) return null;
    const pipeline = [
      WORKFLOW_STATES.TASK_ACCEPTED,
      WORKFLOW_STATES.CONTEXT_SHARED,
      WORKFLOW_STATES.PLAN_SUBMITTED,
      WORKFLOW_STATES.PEER_REVIEW,
      WORKFLOW_STATES.PLAN_APPROVED,
      WORKFLOW_STATES.EXECUTION_STARTED,
      WORKFLOW_STATES.RESULT_SUBMITTED,
      WORKFLOW_STATES.INDEPENDENT_VERIFICATION,
      WORKFLOW_STATES.CONSENSUS_REACHED,
      WORKFLOW_STATES.INTEGRATION_APPROVED,
      WORKFLOW_STATES.TASK_COMPLETED
    ];
    const startIdx = pipeline.indexOf(current);
    const remaining = startIdx >= 0 ? pipeline.slice(startIdx + 1) : pipeline;
    return this.advanceThroughStates(taskId, remaining, { actor, reason, evidence });
  }

  failTaskWorkflow(taskId, actor, reason = "Task execution failed") {
    const current = this.stateManager.getState(taskId);
    if (!current) return null;
    if (current === WORKFLOW_STATES.TASK_PROPOSED || current === WORKFLOW_STATES.TASK_ACCEPTED) {
      this.advanceThroughStates(
        taskId,
        [
          WORKFLOW_STATES.TASK_ACCEPTED,
          WORKFLOW_STATES.CONTEXT_SHARED,
          WORKFLOW_STATES.PLAN_SUBMITTED,
          WORKFLOW_STATES.PEER_REVIEW,
          WORKFLOW_STATES.PLAN_APPROVED,
          WORKFLOW_STATES.EXECUTION_STARTED
        ],
        { actor, reason: "Advancing to execution stage before failure recording" }
      );
    }
    return this.safeAdvanceState(taskId, WORKFLOW_STATES.EXECUTION_FAILED, { actor, reason });
  }

  async runPeerReviewDebate({
    taskId,
    conversationId,
    workstream = "WORKSTREAM_B",
    authorAgentId = "lead_workstream_b",
    reviewerAgentId = "reviewer_workstream_b",
    objective = "",
    initialProposal,
    codeContext = "",
    targetFiles = [],
    evidenceRefs = [],
    strictLive = false
  }) {
    const debateMessages = [];
    const convId = conversationId || `conv_${taskId}`;

    // Ensure workflow task initialized & advanced to PEER_REVIEW regardless of starting pre-review state
    if (!this.stateManager.getState(taskId)) {
      this.stateManager.initTask(taskId, { title: objective || "Peer Review Debate", workstream, actionType: "PEER_REVIEW" });
    }
    this.advanceThroughStates(
      taskId,
      [
        WORKFLOW_STATES.TASK_ACCEPTED,
        WORKFLOW_STATES.CONTEXT_SHARED,
        WORKFLOW_STATES.PLAN_SUBMITTED,
        WORKFLOW_STATES.PEER_REVIEW
      ],
      { actor: reviewerAgentId, reason: "Adversarial peer review started" }
    );

    const proposalSummary = typeof initialProposal === "string"
      ? initialProposal
      : JSON.stringify({
          summary: initialProposal?.summary,
          rootCause: initialProposal?.rootCause,
          proposedAction: initialProposal?.proposedAction,
          files: (initialProposal?.files || []).map((f) => ({ path: f.path, content: f.content }))
        }, null, 2);

    // Round 1: Adversarial Reviewer Challenge
    const reviewPrompt = [
      `OBJECTIVE: ${objective}`,
      `INITIAL PROPOSAL BY ${authorAgentId}:\n${proposalSummary.slice(0, 5000)}`,
      codeContext ? `ORIGINAL SOURCE / TEST CONTEXT:\n${String(codeContext).slice(0, 4000)}` : "",
      "As an adversarial Senior Reviewer, inspect the proposal for edge-case bugs (negative numbers, >100% discounts, non-array inputs, NaN/null handling, security, rounding, regressions).",
      "Even if the primary fix works, challenge any missing defensive bounds or subtle flaws!",
      "Return STRICT JSON ONLY:",
      '{"approved":false,"isChallenged":true,"challenges":["concrete edge case or flaw"],"requiredChanges":["specific fix to incorporate"],"proposedAction":"...","confidence":0.92}'
    ].filter(Boolean).join("\n\n");

    const reviewTurn = await this.invokeAgentReasoning({
      agentId: reviewerAgentId,
      taskId,
      conversationId: convId,
      workstream,
      recipientAgentId: authorAgentId,
      messageType: "CHALLENGE",
      prompt: reviewPrompt,
      systemPrompt: "You are an independent adversarial Architecture & Security Reviewer in GARUDA OS. Catch real edge cases and return strict JSON.",
      taskType: "FAST_HEURISTICS",
      evidenceRefs,
      jsonMode: true,
      maxOutputTokens: 1500,
      strictLive
    });
    if (reviewTurn.message) debateMessages.push(reviewTurn.message);

    const challenges = Array.isArray(reviewTurn.parsed?.challenges) && reviewTurn.parsed.challenges.length > 0
      ? reviewTurn.parsed.challenges.map(String)
      : (reviewTurn.parsed?.isChallenged === false ? [] : [reviewTurn.llmResult.content.slice(0, 300)]);

    const needsRevision = !reviewTurn.llmBacked
      ? true
      : Boolean(reviewTurn.parsed ? (reviewTurn.parsed.isChallenged !== false || !reviewTurn.parsed.approved) : challenges.length > 0);
    let revisedProposal = initialProposal;
    let approved = reviewTurn.llmBacked && !needsRevision;
    let revisionValidationError = null;

    // Round 2 (Bounded by Section 15 Zero-Loop Law): Author Counter-Proposal + Reviewer Verification
    if (needsRevision) {
      const hasFilePatch = Array.isArray(targetFiles) && targetFiles.length > 0;
      const schemaFilesExample = hasFilePatch
        ? targetFiles.map((tf) => `{"path":"${tf}","reason":"...","content":"FULL_HARDENED_FILE_CONTENT"}`).join(",")
        : "";
      const revisionPrompt = [
        `OBJECTIVE: ${objective}`,
        `REVIEWER (${reviewerAgentId}) CHALLENGES:\n${JSON.stringify(challenges, null, 2)}`,
        `REQUIRED CHANGES:\n${JSON.stringify(reviewTurn.parsed?.requiredChanges || challenges, null, 2)}`,
        `YOUR INITIAL PROPOSAL:\n${proposalSummary.slice(0, 4500)}`,
        codeContext ? `ORIGINAL SOURCE CONTEXT:\n${String(codeContext).slice(0, 3500)}` : "",
        hasFilePatch
          ? `Incorporate ALL reviewer challenges into a hardened implementation for target files [${targetFiles.join(", ")}] ONLY. Preserve all exports & test compatibility. Return STRICT JSON ONLY: {"claims":["..."],"proposedAction":"...","confidence":0.97,"files":[${schemaFilesExample}]}`
          : 'Incorporate ALL reviewer challenges into a hardened architectural plan. Return STRICT JSON ONLY: {"claims":["..."],"proposedAction":"...","confidence":0.95,"summary":"..."}'
      ].filter(Boolean).join("\n\n");

      const counterTurn = await this.invokeAgentReasoning({
        agentId: authorAgentId,
        taskId,
        conversationId: convId,
        workstream,
        recipientAgentId: reviewerAgentId,
        messageType: "COUNTER_PROPOSAL",
        prompt: revisionPrompt,
        systemPrompt: "You are the GARUDA Engineering Lead. Address every reviewer challenge cleanly with defensive, zero-placeholder code/architecture. Return strict JSON.",
        taskType: hasFilePatch ? "CODE_GENERATION" : "ARCHITECTURAL_REASONING",
        evidenceRefs: [...evidenceRefs, ...targetFiles],
        jsonMode: true,
        maxOutputTokens: 3072,
        strictLive
      });
      if (counterTurn.message) debateMessages.push(counterTurn.message);

      if (counterTurn.parsed && Array.isArray(counterTurn.parsed.files) && counterTurn.parsed.files.length > 0) {
        // Security, Target-Allowlist + Syntax verification before accepting revised code
        const allowedTargets = new Set(
          targetFiles.map((tf) => path.relative(this.patchValidator.rootPath, this.security.assertSafePath(tf)).replace(/\\/g, "/").toLowerCase())
        );
        const validFiles = [];
        for (const f of counterTurn.parsed.files) {
          if (!f || !f.path || typeof f.content !== "string") continue;
          const safeFull = this.security.assertSafePath(f.path);
          this.security.assertNotProtectedFile(f.path, false);
          const rel = path.relative(this.patchValidator.rootPath, safeFull).replace(/\\/g, "/");
          if (allowedTargets.size > 0 && !allowedTargets.has(rel.toLowerCase())) {
            revisionValidationError = `UNAUTHORIZED_TARGET_FILE_MODIFICATION: ${rel}`;
            continue;
          }
          const syntaxCheck = this.patchValidator.validateSyntax(f.content, path.extname(f.path));
          if (!syntaxCheck.valid) {
            revisionValidationError = `PROPOSED_SYNTAX_ERROR in ${rel}: ${syntaxCheck.error}`;
            continue;
          }
          validFiles.push({ path: rel, content: f.content, reason: f.reason || "Hardened per peer review" });
        }
        if (validFiles.length > 0 && !revisionValidationError) {
          revisedProposal = {
            ...(typeof initialProposal === "object" && initialProposal ? initialProposal : {}),
            summary: counterTurn.parsed.claims?.join("; ") || initialProposal?.summary,
            proposedAction: counterTurn.parsed.proposedAction || "Implement hardened counter-proposal",
            files: validFiles,
            llmBacked: counterTurn.llmBacked
          };
        } else if (!revisionValidationError) {
          revisionValidationError = "COUNTER_PROPOSAL_EMPTY_FILES";
        }
      } else if (counterTurn.parsed) {
        revisedProposal = {
          ...(typeof initialProposal === "object" && initialProposal ? initialProposal : {}),
          summary: counterTurn.parsed.summary || counterTurn.parsed.claims?.join("; "),
          proposedAction: counterTurn.parsed.proposedAction,
          llmBacked: counterTurn.llmBacked
        };
      }

      // Reviewer confirms revised proposal
      const confirmPrompt = [
        `CHALLENGES RAISED PREVIOUSLY: ${JSON.stringify(challenges)}`,
        `REVISED COUNTER-PROPOSAL BY ${authorAgentId}:\n${JSON.stringify(revisedProposal, null, 2).slice(0, 5000)}`,
        revisionValidationError ? `VALIDATION ERROR OBSERVED: ${revisionValidationError}` : "",
        "Verify whether the revised proposal resolves the raised challenges without introducing regressions.",
        'Return STRICT JSON ONLY: {"approved":true,"claims":["Verification summary"],"proposedAction":"Approve for isolated workspace execution","confidence":0.98}'
      ].filter(Boolean).join("\n\n");

      const acceptTurn = await this.invokeAgentReasoning({
        agentId: reviewerAgentId,
        taskId,
        conversationId: convId,
        workstream,
        recipientAgentId: authorAgentId,
        messageType: "TASK_ACCEPTED",
        prompt: confirmPrompt,
        systemPrompt: "You are an independent Reviewer verifying whether challenges were resolved. Return strict JSON.",
        taskType: "FAST_HEURISTICS",
        evidenceRefs: [...evidenceRefs, ...targetFiles],
        jsonMode: true,
        maxOutputTokens: 1000,
        strictLive
      });
      if (acceptTurn.message) debateMessages.push(acceptTurn.message);

      // Anti-Fabrication: cannot approve offline/mock fallback or unparsed/rejected confirmation or validation errors
      approved = Boolean(
        !revisionValidationError &&
        acceptTurn.llmBacked &&
        acceptTurn.parsed &&
        acceptTurn.parsed.approved !== false
      );
    }

    const finalConsensus = approved
      ? {
          resolved: true,
          status: "CONSENSUS_REACHED",
          winningAgent: authorAgentId,
          acceptedAction: revisedProposal?.proposedAction || "Approved after peer review",
          reason: "Independent reviewer verified resolution of raised challenges"
        }
      : this.evaluateConsensus(taskId, "PEER_REVIEW_APPROVAL", debateMessages.slice(-2));

    if (approved) {
      this.safeAdvanceState(taskId, WORKFLOW_STATES.PLAN_APPROVED, {
        actor: reviewerAgentId,
        reason: "Peer review challenges resolved and accepted",
        evidence: { messageCount: debateMessages.length }
      });
    } else {
      this.safeAdvanceState(taskId, WORKFLOW_STATES.CONFLICT_DETECTED, {
        actor: reviewerAgentId,
        reason: revisionValidationError || "Unresolved disagreement or offline fallback during peer review",
        evidence: { challenges }
      });
    }

    return {
      approved,
      debateRounds: needsRevision ? 2 : 1,
      messages: debateMessages,
      challenges,
      revisedProposal,
      revisionValidationError,
      finalConsensus,
      llmBacked: debateMessages.some((m) => m.context_reference?.llmBacked)
    };
  }
}

module.exports = {
  AgentOrchestrator,
  WORKFLOW_STATES
};
