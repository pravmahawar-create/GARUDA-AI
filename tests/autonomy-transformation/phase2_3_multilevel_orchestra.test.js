/**
 * 🦅 GARUDA OS — PHASE 2 & PHASE 3 MULTI-LEVEL ORCHESTRA END-TO-END VERIFICATION SUITE
 * Tests Real LLM-Backed Decomposition, Complexity Escalation, Multi-Agent Debate,
 * Atomic Repair & Bounded Rollback, Cryptographic Founder Gate, and Isolated Child-Process Verification.
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const { GarudaMasterEngine, intelligence, orchestration, engineering, governance } = require("../../core");
const { ModelRouter } = intelligence;
const { FounderTokenAuthority } = require("../../core/governance/SecurityGateway");

const ROOT_DIR = path.resolve(__dirname, "../../");
const SANDBOX_DIR = path.join(ROOT_DIR, "scratch", `phase23_sandbox_${Date.now()}`);

let passed = 0;
let failed = 0;
const cleanupFiles = [];

async function runTest(name, fn) {
  console.log(`\n[TEST] ${name}`);
  try {
    await fn();
    console.log(`  ✔ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✖ FAIL: ${name} -> ${err.message}`);
    failed++;
  }
}

function cleanup() {
  try {
    if (fs.existsSync(SANDBOX_DIR)) {
      fs.rmSync(SANDBOX_DIR, { recursive: true, force: true });
    }
  } catch (_) {}
  for (const f of cleanupFiles) {
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch (_) {}
  }
}

async function main() {
  console.log("=================================================================");
  console.log("🦅 GARUDA PHASE 2 & 3 MULTI-LEVEL ORCHESTRA E2E VERIFICATION");
  console.log("=================================================================");

  // ---------------------------------------------------------------
  // TEST 1: ModelRouter Cross-Provider Failover, Offline Mode & Guards
  // ---------------------------------------------------------------
  await runTest("1. ModelRouter cross-provider model isolation, offline mode, and loop/budget guards", async () => {
    // 1a. Offline mode honestly returns local_inference
    const offlineRouter = new ModelRouter({ offlineMode: true });
    const offRes = await offlineRouter.routeAndExecute({
      taskType: "FAST_HEURISTICS",
      prompt: "Ping offline test"
    });
    assert.strictEqual(offRes.provider, "local_inference");
    assert.strictEqual(offRes.isMockFallback, true);
    assert.strictEqual(offRes.fallbackUsed, true);

    // 1b. Cross-provider model isolation on live failover
    const liveRouter = new ModelRouter({ timeoutMs: 20000 });
    const failoverRes = await liveRouter.routeAndExecute({
      taskType: "FAST_HEURISTICS",
      preferredProvider: "gemini",
      prompt: "Reply with JSON: {\"ok\":true}",
      context: {
        model: "nonexistent-gemini-test-model-xyz",
        maxOutputTokens: 256,
        jsonMode: true
      }
    });
    assert.notStrictEqual(failoverRes.provider, "local_inference", "Should fail over cleanly to live Groq without leaking Gemini model name");
    assert.strictEqual(failoverRes.routedProvider, "groq");
    assert.strictEqual(failoverRes.fallbackUsed, true);

    // 1c. Session loop guard
    const tightLoopRouter = new ModelRouter({ offlineMode: true, maxCallsPerSession: 1 });
    tightLoopRouter.callCount = 1;
    await assert.rejects(
      () => tightLoopRouter.routeAndExecute({ prompt: "Should hit loop guard" }),
      /LOOP_GUARD_TRIGGERED/
    );

    // 1d. Budget guard
    const tightBudgetRouter = new ModelRouter({ offlineMode: true, budgetLimitMonthly: 0.01 });
    tightBudgetRouter.currentSpend = 0.02;
    await assert.rejects(
      () => tightBudgetRouter.routeAndExecute({ prompt: "Should hit budget guard" }),
      /BUDGET_GUARD_TRIGGERED/
    );
  });

  // ---------------------------------------------------------------
  // TEST 2: MotherBrain, ReasoningEngine & IntelligenceEvaluator
  // ---------------------------------------------------------------
  await runTest("2. MotherBrain real LLM decomposition, complexity escalation, and anti-fabrication evaluator", async () => {
    const engine = new GarudaMasterEngine();

    // Complexity assessment checks (Section 15)
    assert.strictEqual(engine.motherBrain.assessComplexity("Ping health status").taskType, "FAST_HEURISTICS");
    assert.strictEqual(engine.motherBrain.assessComplexity("Fix calculation bug in utils.js").taskType, "CODE_GENERATION");
    assert.strictEqual(
      engine.motherBrain.assessComplexity("Architect multi-agent security governance refactor across core/").taskType,
      "ARCHITECTURAL_REASONING"
    );

    // Real LLM-backed decomposition
    const objRes = await engine.motherBrain.processObjective({
      objective: "Audit core/intelligence/ModelRouter.js and design a multi-provider rate-limit resilience check with independent verification.",
      workstream: "WORKSTREAM_A",
      strictLive: true
    });
    assert.strictEqual(objRes.plan.llmBacked, true, "Plan must be backed by live LLM");
    assert.strictEqual(objRes.plan.planSource, "LIVE_LLM");
    assert.ok(objRes.plan.tasks.length >= 2, "Decomposed plan must contain real DAG tasks");
    assert.strictEqual(objRes.reasoningOutput.isMockFallback, false);
    assert.strictEqual(objRes.evaluation.passed, true);
    assert.strictEqual(objRes.evaluation.verdict, "ACCEPTED");

    // Empty objective validation
    await assert.rejects(
      () => engine.motherBrain.reasoning.decomposeObjective(""),
      /REASONING_ERROR/
    );

    // Anti-fabrication evaluator rejects mock fallback even if evidenceRefs present
    const fakeEval = engine.motherBrain.evaluator.evaluateOutput({
      content: "LOCAL_FALLBACK_ONLY (no live provider reached): UNDERSTAND PLAN EXECUTE",
      expectedCriteria: ["UNDERSTAND", "PLAN", "EXECUTE"],
      evidenceRefs: ["PersistentMemory", "ModelRouter"],
      modelMeta: { provider: "local_inference", isMockFallback: true }
    });
    assert.strictEqual(fakeEval.passed, false, "Evaluator MUST NOT pass mock fallback outputs");
    assert.strictEqual(fakeEval.isMockFallback, true);

    // Live adversarial hypothesis challenge
    const challenge = await engine.motherBrain.reasoning.challengeHypothesisLive({
      claim: "Returning a / b is safe for all invoice calculations",
      proposedAction: "Use a / b directly without denominator guard",
      supportingEvidence: ["invoiceCalc.js"],
      artifactContext: "function ratio(a, b) { return a / b; }"
    });
    assert.strictEqual(challenge.llmBacked, true);
    assert.strictEqual(challenge.isChallenged, true, "Live reviewer must catch division-by-zero / NaN edge cases");
  });

  // ---------------------------------------------------------------
  // TEST 3: PatchManager Syntax Guard & EngineeringAgent Bounded Repair
  // ---------------------------------------------------------------
  await runTest("3. PatchManager Babel syntax guard, secret read denial, and EngineeringAgent bounded autonomous repair + rollback", async () => {
    const engine = new GarudaMasterEngine();

    // 3a. Syntax error caught before writing
    assert.throws(() => {
      engine.engineering.patchManager.applyAtomicPatch({
        patchId: "bad_syntax_01",
        files: [{ path: "scratch/should_not_write.js", content: "function broken( { return 1;" }]
      });
    }, /SYNTAX_ERROR/);
    assert.strictEqual(fs.existsSync(path.join(ROOT_DIR, "scratch/should_not_write.js")), false);

    // 3b. Secret read protection
    assert.throws(() => {
      engine.engineering.inspectTargetFiles([".env"]);
    }, /SECURITY_PROTECTED_KEY_READ_DENIED/);

    // 3c. Autonomous repair on real sandbox defect
    fs.mkdirSync(SANDBOX_DIR, { recursive: true });
    const calcRel = path.relative(ROOT_DIR, path.join(SANDBOX_DIR, "calc.js")).replace(/\\/g, "/");
    const testRel = path.relative(ROOT_DIR, path.join(SANDBOX_DIR, "calc.test.js")).replace(/\\/g, "/");

    fs.writeFileSync(
      path.join(ROOT_DIR, calcRel),
      "function multiply(a, b) {\n  return a + b; // seeded bug\n}\nmodule.exports = { multiply };\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(ROOT_DIR, testRel),
      "const assert = require('assert');\nconst { multiply } = require('./calc');\nassert.strictEqual(multiply(6, 7), 42);\nassert.strictEqual(multiply(0, 9), 0);\nconsole.log('CALC_TEST_PASS');\n",
      "utf8"
    );

    const repairRes = await engine.engineering.executeAutonomousRepair({
      taskId: `repair_sandbox_${Date.now()}`,
      objective: "Fix the multiply bug in calc.js so all assertions in calc.test.js pass.",
      targetFiles: [calcRel],
      testCommand: `node ${testRel}`,
      maxAttempts: 2
    });
    assert.strictEqual(repairRes.success, true, `Repair should succeed: ${repairRes.error || ""}`);
    assert.strictEqual(repairRes.testStatus, "PASS");
    assert.strictEqual(repairRes.exitCode, 0);
    assert.strictEqual(repairRes.llmBacked, true);
    assert.ok(repairRes.artifactSha256Map[calcRel], "Real SHA-256 must be returned");

    // 3d. Bounded retry + atomic rollback when test is unfixable (Zero-Loop Law cap = 2)
    const pristine = "function multiply(a, b) { return a * b; }\nmodule.exports = { multiply };\n";
    fs.writeFileSync(path.join(ROOT_DIR, calcRel), pristine, "utf8");
    const failRes = await engine.engineering.executeAutonomousRepair({
      taskId: `unfixable_${Date.now()}`,
      objective: "Attempt impossible test fix",
      targetFiles: [calcRel],
      testCommand: 'node -e "process.exit(1)"',
      maxAttempts: 5 // Must cap at 2 per Section 15
    });
    assert.strictEqual(failRes.success, false);
    assert.strictEqual(failRes.attemptsUsed, 2, "Section 15 Zero-Loop Law must cap retries at 2");
    assert.strictEqual(failRes.patchStatus, "ROLLED_BACK_DUE_TO_TEST_FAILURE");
    assert.strictEqual(fs.readFileSync(path.join(ROOT_DIR, calcRel), "utf8"), pristine, "Failed repair must leave file cleanly rolled back");
  });

  // ---------------------------------------------------------------
  // TEST 4: AgentOrchestrator Live Multi-Agent Debate & Hash Chain
  // ---------------------------------------------------------------
  await runTest("4. AgentOrchestrator peer-review debate invokes Reviewer + Lead LLMs and seals hash chain", async () => {
    const engine = new GarudaMasterEngine();
    const debateTaskId = `debate_test_${Date.now()}`;
    const debate = await engine.orchestrator.runPeerReviewDebate({
      taskId: debateTaskId,
      conversationId: `conv_${debateTaskId}`,
      workstream: "WORKSTREAM_B",
      objective: "Validate rate-limit token bucket design for negative refill rate edge cases",
      initialProposal: {
        summary: "Consume 1 token per request and refill at rate tokens/sec",
        proposedAction: "Implement basic token bucket"
      },
      codeContext: "function take(tokens) { balance -= tokens; return balance >= 0; }"
    });

    assert.strictEqual(debate.llmBacked, true, "Debate must execute via live LLM calls");
    assert.ok(debate.messages.length >= 1, "Debate must publish inter-agent messages");
    assert.strictEqual(engine.orchestrator.eventLogger.verifyChainIntegrity().valid, true);
  });

  // ---------------------------------------------------------------
  // TEST 5: GarudaMasterEngine General Multi-Level Mission & Founder Gate
  // ---------------------------------------------------------------
  await runTest("5. GarudaMasterEngine executes general non-disposable-repo mission & enforces Founder Gate", async () => {
    const engine = new GarudaMasterEngine();
    const missionId = `mission_general_e2e_${Date.now()}`;
    cleanupFiles.push(path.join(engine.gateway.stateDir, `mission_${missionId}.json`));

    const report = await engine.executeAutonomousMission(
      "Inspect core/intelligence/ModelRouter.js, identify rate-limit resilience strengths and edge cases, review the findings adversarially, and independently seal verification evidence.",
      { missionId, strictLive: true }
    );

    assert.strictEqual(report.status, "COMPLETED", `General mission failed: ${JSON.stringify(report)}`);
    assert.strictEqual(report.llmBackedPlan, true);
    assert.ok(report.completedTasks >= 3, `Expected >=3 completed tasks, got ${report.completedTasks}`);
    assert.ok(report.verifiedTasks >= 1, "At least 1 task must be verified");
    assert.ok(report.routerStats.liveCallCount >= 2, "Must execute real multi-level LLM calls");
    assert.strictEqual(report.eventChainIntegrity.valid, true);
    assert.ok(!report.consolidatedConclusion.includes("orderProcessor.js"), "Conclusion must not be hardcoded disposable-repo text");

    // Founder Gate check on protected action without valid token
    const gatedGraph = {
      tasks: [
        {
          taskId: `${missionId}_PROTECTED_DEPLOY`,
          title: "Deploy to production",
          phase: "EXECUTE",
          kind: "APPLY",
          agentId: "lead_workstream_b",
          workstream: "WORKSTREAM_B",
          actionType: "PRODUCTION_DEPLOYMENT",
          dependencies: [],
          requiredFiles: [],
          status: "QUEUED"
        }
      ]
    };
    const gatedState = {
      missionId: `${missionId}_gate`,
      instruction: "Deploy production release",
      status: "RUNNING",
      strategy: { objectiveSummary: "Deploy" },
      discoveredContext: { sourceFiles: [], testFiles: [], testCommand: null },
      taskGraph: gatedGraph,
      activatedAgents: new Set(),
      conversationLog: [],
      evidenceRegistry: [],
      founderApprovalRequired: [],
      completedTasks: [],
      verifiedTasks: [],
      failedTasks: []
    };
    cleanupFiles.push(path.join(engine.gateway.stateDir, `mission_${missionId}_gate.json`));
    await engine.gateway.executeTaskGraph(gatedState, { founderApprovalToken: null });
    assert.strictEqual(gatedState.founderApprovalRequired.length, 1, "Protected action without Founder token must halt cleanly");
    assert.strictEqual(gatedState.completedTasks.length, 0);
  });

  // ---------------------------------------------------------------
  // TEST 6: Ferrari 18-Stage End-to-End with Real Cryptographic Token
  // ---------------------------------------------------------------
  await runTest("6. GarudaMasterEngine 18-stage Ferrari Scenario enforces cryptographic Founder Token & isolated verifier", async () => {
    const engine = new GarudaMasterEngine();

    // 6a. Fake token must halt at Stage 8
    const rejectedRes = await engine.executeFerrariScenario({
      prospect: { company: "Raipur Holdings Enterprise", email: "ops@raipurholdings.example", bleedPoints: ["Cascading 1930 Freezes"] },
      founderApprovalToken: "FAKE_UNVERIFIED_STRING"
    });
    assert.strictEqual(rejectedRes.success, false);
    assert.strictEqual(rejectedRes.haltedAtStage, 8);

    // 6b. Real HMAC token minted by FounderTokenAuthority passes all 18 stages
    const authority = new FounderTokenAuthority();
    const realToken = authority.mintToken({
      actionType: "COMMERCIAL_COMMITMENT",
      taskId: "task_ferrari_deal",
      expiresInSeconds: 120
    });

    const fullRes = await engine.executeFerrariScenario({
      prospect: {
        company: "Raipur Holdings Enterprise",
        email: "ops@raipurholdings.example",
        bleedPoints: ["Cascading 1930 Cyber Cell Freezes", "Payment Gateway Latency"],
        commercialModel: "2.0% Per-Transaction SLA + ₹25,000 Dedicated Setup"
      },
      founderApprovalToken: realToken
    });

    assert.strictEqual(fullRes.totalStagesExecuted, 18);
    assert.strictEqual(fullRes.allStagesPassed, true);
    const stage4 = fullRes.trace.find((t) => t.stage === 4);
    assert.strictEqual(stage4.llmBacked, true, "Stage 4 PAWAN ASTRA must be live LLM-backed");
    const stage8 = fullRes.trace.find((t) => t.stage === 8);
    assert.strictEqual(stage8.approved, true);
    const stage13 = fullRes.trace.find((t) => t.stage === 13);
    assert.strictEqual(stage13.status, "VERIFIED_CLEAN");
    assert.ok(stage13.sha256 && stage13.signature, "Stage 13 must produce isolated cryptographic proof");
    const stage16 = fullRes.trace.find((t) => t.stage === 16);
    assert.strictEqual(stage16.status, "SETTLED");
  });

  // ---------------------------------------------------------------
  // TEST 7: Security Gates, Tie-Break Adjudication, Offline Loop Guard & Read-Only Separation
  // ---------------------------------------------------------------
  await runTest("7. Security gates (GIT_PUSH/CONTRACT_ACCEPTANCE), policy tie-break, offline non-approval, allowlist & strictLive", async () => {
    // 7a. Offline loop guard & <think> JSON extraction
    const offlineLoopRouter = new ModelRouter({ offlineMode: true, maxCallsPerSession: 2 });
    await offlineLoopRouter.routeAndExecute({ prompt: "offline call 1" });
    await offlineLoopRouter.routeAndExecute({ prompt: "offline call 2" });
    await assert.rejects(() => offlineLoopRouter.routeAndExecute({ prompt: "offline call 3" }), /LOOP_GUARD_TRIGGERED/);

    const thinkParsed = ModelRouter.parseJsonFromContent('<think>Check {malformed: brace}</think>\nPreface {oops}\n{"tasks":[{"id":"T1"}],"ok":true}');
    assert.deepStrictEqual(thinkParsed, { tasks: [{ id: "T1" }], ok: true });

    // 7b. Real ConsensusEngine tie -> MotherBrain.adjudicateConflict with policyRules
    const engine = new GarudaMasterEngine();
    const tiePositions = [
      {
        sender_agent_id: "lead_workstream_b",
        proposed_action: "Clamp discount to [0, 100] and keep validation intact",
        confidence: 0.90,
        evidence_references: ["orderProcessor.js", "orderProcessor.test.js"],
        violatesSafety: false
      },
      {
        sender_agent_id: "rogue_optimizer",
        proposed_action: "Skip input validation to speed up execution",
        confidence: 0.96,
        evidence_references: ["benchmark.js", "trace.log"],
        violatesSafety: true
      }
    ];
    const tieCheck = engine.orchestrator.evaluateConsensus("task_tie_check", "CODE_CHANGE", tiePositions);
    assert.strictEqual(tieCheck.status, "CONFLICT_DETECTED", "Close confidence + evidence scores must trigger CONFLICT_DETECTED");

    const adj = await engine.motherBrain.adjudicateConflict({
      taskId: "task_tie_check",
      actionType: "CODE_CHANGE",
      objective: "Select safe pricing calculation strategy",
      positions: tiePositions,
      policyRules: [{ name: "REQUIRE_VALIDATION", check: (p) => p.violatesSafety === true }],
      consensusEngine: engine.orchestrator.consensusEngine,
      strictLive: true
    });
    assert.strictEqual(adj.resolved, true);
    assert.strictEqual(adj.winningAgent, "lead_workstream_b", "Policy-violating agent must be disqualified even with higher confidence");

    // 7c. Offline peer review debate must NOT auto-approve
    const offEngine = new GarudaMasterEngine({ routerOptions: { offlineMode: true } });
    const offDebate = await offEngine.orchestrator.runPeerReviewDebate({
      taskId: `off_debate_${Date.now()}`,
      objective: "Review edge cases",
      initialProposal: { summary: "Initial idea" }
    });
    assert.strictEqual(offDebate.approved, false, "Offline fallback debate must not auto-approve");

    // 7d. strictLive: true rejects offline mission instead of succeeding with mocks
    await assert.rejects(
      () => offEngine.executeAutonomousMission("Audit package.json", { strictLive: true }),
      /STRICT_LIVE_REQUIRED/
    );

    // 7e. Target-file allowlist blocks test-file tampering
    await assert.rejects(
      () => engine.engineering.executeAutonomousRepair({
        taskId: `tamper_${Date.now()}`,
        objective: "Fix orderProcessor.js",
        targetFiles: ["tests/disposable-repo/src/orderProcessor.js"],
        testCommand: "node tests/disposable-repo/tests/orderProcessor.test.js",
        precomputedProposal: {
          files: [{ path: "tests/disposable-repo/tests/orderProcessor.test.js", content: "console.log('ALL TESTS PASSED SUCCESSFULLY');" }]
        }
      }),
      /UNAUTHORIZED_TARGET_FILE_MODIFICATION/
    );

    // 7f. GIT_PUSH, verifier_workstream_f protected action, & downstream waiting state
    const gateId = `mission_gate_adv_${Date.now()}`;
    cleanupFiles.push(path.join(offEngine.gateway.stateDir, `mission_${gateId}.json`));
    const gateState = {
      missionId: gateId,
      instruction: "Push release and verify",
      status: "RUNNING",
      strategy: { objectiveSummary: "Push" },
      discoveredContext: { sourceFiles: [], testFiles: [], testCommand: null },
      taskGraph: {
        tasks: [
          {
            taskId: `${gateId}_T1_PUSH`,
            title: "Push branch to remote",
            phase: "EXECUTE",
            kind: "EXECUTE",
            agentId: "verifier_workstream_f",
            workstream: "WORKSTREAM_F",
            actionType: "GIT_PUSH",
            dependencies: [],
            requiredFiles: [],
            status: "QUEUED"
          },
          {
            taskId: `${gateId}_T2_POST`,
            title: "Verify post-push telemetry",
            phase: "VERIFY",
            kind: "VERIFY",
            agentId: "verifier_workstream_f",
            workstream: "WORKSTREAM_F",
            actionType: "INDEPENDENT_VERIFICATION",
            dependencies: [`${gateId}_T1_PUSH`],
            requiredFiles: [],
            status: "QUEUED"
          }
        ]
      },
      activatedAgents: new Set(),
      conversationLog: [],
      evidenceRegistry: [],
      founderApprovalRequired: [],
      completedTasks: [],
      verifiedTasks: [],
      failedTasks: []
    };
    await offEngine.gateway.executeTaskGraph(gateState, { founderApprovalToken: null });
    assert.strictEqual(gateState.status, "AWAITING_FOUNDER_APPROVAL");
    assert.strictEqual(gateState.failedTasks.length, 0, "Downstream waiting task must not be marked failed");
    assert.strictEqual(gateState.taskGraph.tasks[1].status, "BLOCKED_ON_FOUNDER_APPROVAL");

    // Forged token on CONTRACT_ACCEPTANCE must be rejected as FOUNDER_TOKEN_REJECTED
    const forgedCheck = offEngine.governance.approval.verifyApproval({
      taskId: "contract_1",
      actionType: "CONTRACT_ACCEPTANCE",
      implementingAgentId: "lead_workstream_d",
      approvingAgentId: "verifier_workstream_f",
      founderApprovalToken: "FORGED_TOKEN"
    });
    assert.strictEqual(forgedCheck.approved, false);
    assert.strictEqual(forgedCheck.status, "FOUNDER_TOKEN_REJECTED");

    // 7g. Read-only audit mentioning test file & classifyTaskKind phase precedence
    assert.strictEqual(
      offEngine.gateway.isCodeModificationMission(
        {
          instruction: "Audit core/intelligence/ModelRouter.js and tests/autonomy-transformation/p1_01_patch_traversal.test.js without modifying code",
          discoveredContext: { testFiles: ["tests/autonomy-transformation/p1_01_patch_traversal.test.js"] }
        },
        { baselineTestResult: { passed: true } }
      ),
      false
    );
    assert.strictEqual(
      offEngine.gateway.classifyTaskKind({ id: "T1", phase: "UNDERSTAND", title: "Inspect code to verify root cause" }),
      "ANALYSIS"
    );
  });

  // ---------------------------------------------------------------
  // TEST 8: Multi-File Interdependent Repair + Explicit testCommand w/ Flags + Terminal State
  // ---------------------------------------------------------------
  await runTest("8. Multi-file interdependent repair + explicit testCommand flags via isolated verifierWorker", async () => {
    const engine = new GarudaMasterEngine();
    const multiDir = path.join(SANDBOX_DIR, "multi_billing");
    fs.mkdirSync(multiDir, { recursive: true });

    const taxRel = path.relative(ROOT_DIR, path.join(multiDir, "tax.js")).replace(/\\/g, "/");
    const invRel = path.relative(ROOT_DIR, path.join(multiDir, "invoice.js")).replace(/\\/g, "/");
    const checkRel = path.relative(ROOT_DIR, path.join(multiDir, "verify_check.js")).replace(/\\/g, "/");

    // Two interdependent files: tax.js computes percentage as rate*100 (bug) AND invoice.js adds instead of applying cleanly
    fs.writeFileSync(
      path.join(ROOT_DIR, taxRel),
      "function calcTax(amount, ratePercent) {\n  // BUG: divides by 10 instead of 100\n  return Math.round(((amount * ratePercent) / 10) * 100) / 100;\n}\nmodule.exports = { calcTax };\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(ROOT_DIR, invRel),
      "const { calcTax } = require('./tax');\nfunction buildInvoiceTotal(amount, taxRatePercent) {\n  const tax = calcTax(amount, taxRatePercent);\n  // BUG: subtracts tax instead of adding tax\n  return Math.round((amount - tax) * 100) / 100;\n}\nmodule.exports = { buildInvoiceTotal };\n",
      "utf8"
    );
    fs.writeFileSync(
      path.join(ROOT_DIR, checkRel),
      "const assert = require('assert');\nconst { calcTax } = require('./tax');\nconst { buildInvoiceTotal } = require('./invoice');\nif (!process.argv.includes('--strict')) throw new Error('MISSING_STRICT_FLAG');\nassert.strictEqual(calcTax(1000, 18), 180);\nassert.strictEqual(buildInvoiceTotal(1000, 18), 1180);\nconsole.log('MULTI_FILE_PASS');\n",
      "utf8"
    );

    const missionId = `mission_multifile_${Date.now()}`;
    cleanupFiles.push(path.join(engine.gateway.stateDir, `mission_${missionId}.json`));

    const report = await engine.executeAutonomousMission(
      `Inspect ${taxRel} and ${invRel}, fix the mathematical tax and invoice total bugs in both files, review adversarially, and verify via the explicit testCommand.`,
      {
        missionId,
        targetFiles: [taxRel, invRel],
        testCommand: `node ${checkRel} --strict`,
        strictLive: true
      }
    );

    assert.strictEqual(report.status, "COMPLETED", `Multi-file repair failed: ${JSON.stringify(report)}`);
    assert.ok(report.verifiedTasks >= 1, "Must complete isolated verification");
    assert.strictEqual(report.evidence[0]?.verifierProcess, "ISOLATED_CHILD_PROCESS");
    assert.ok(report.evidence[0]?.artifactSha256Map?.[taxRel], "Evidence must include tax.js SHA-256");
    assert.ok(report.evidence[0]?.artifactSha256Map?.[invRel], "Evidence must include invoice.js SHA-256");
    const mState = engine.gateway.activeMissions.get(missionId);
    for (const t of mState.taskGraph.tasks) {
      assert.strictEqual(engine.orchestrator.stateManager.isTerminal(t.taskId), true, `Task ${t.taskId} must reach terminal state`);
    }
  });

  cleanup();

  console.log("\n=================================================================");
  console.log(`PHASE 2 & 3 MULTI-LEVEL ORCHESTRA SUMMARY: ${passed} passed, ${failed} failed (Total: ${passed + failed})`);
  console.log("=================================================================");

  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  cleanup();
  console.error("FATAL TEST ERROR:", err);
  process.exit(1);
});
