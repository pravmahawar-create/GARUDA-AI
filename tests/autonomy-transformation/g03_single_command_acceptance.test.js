/**
 * 🦅 GARUDA OS — MISSION G03 SINGLE-COMMAND AUTONOMOUS ACCEPTANCE TEST
 * End-to-end execution of Section 7 Acceptance Criteria
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { UniversalCommandGateway } = require("../../core/orchestration/UniversalCommandGateway");

async function runG03Acceptance() {
  console.log("=================================================================");
  console.log("🦅 MISSION G03 — SINGLE-COMMAND AUTONOMOUS ACCEPTANCE TEST");
  console.log("=================================================================\n");

  // Step 0: Ensure the disposable test repo is in its buggy state
  const buggyCode = `/**
 * Disposable Order Processor with intentionally seeded mathematical bug
 */

function calculateTotal(items = [], discountPercent = 0) {
  if (!Array.isArray(items)) {
    throw new TypeError("Items must be an array");
  }

  const subtotal = items.reduce((acc, item) => {
    const price = Number(item.price) || 0;
    const qty = Number(item.quantity) || 0;
    return acc + (price * qty);
  }, 0);

  // SEEDED DEFECT: Discount is erroneously added instead of subtracted!
  const discountAmount = (subtotal * discountPercent) / 100;
  const grandTotal = subtotal + discountAmount; // <-- INTENTIONAL BUG HERE

  return Math.round(grandTotal * 100) / 100;
}

module.exports = { calculateTotal };
`;
  const targetFile = path.resolve(__dirname, "../../tests/disposable-repo/src/orderProcessor.js");
  fs.writeFileSync(targetFile, buggyCode, "utf8");
  console.log("[PRE-CONDITION] Disposable repository seeded with defect (+ instead of -).");

  // Step 1: Initialize Universal Command Gateway
  const gateway = new UniversalCommandGateway();

  // Step 2: The Exact Founder Instruction
  const instruction = "Analyze the disposable test repository. Identify the intentionally seeded bug, have the engineering agent propose and implement a fix, ask a separate reviewer to challenge the approach, resolve the review, run the test suite and have an independent verification agent confirm the result. Return one consolidated report.";

  console.log(`[EXECUTION] Disagreeing / dispatching via single instruction...`);
  const report = await gateway.executeInstruction(instruction, {
    missionId: `mission_g03_acceptance_${Date.now()}`
  });

  console.log("\n=================================================================");
  console.log("✔ ACCEPTANCE EXECUTION FINISHED — VERIFYING RESULTS");
  console.log("=================================================================\n");

  // Step 3: Formal Assertions
  assert.strictEqual(report.status, "COMPLETED", "Mission status must be COMPLETED");
  assert.strictEqual(report.failedTasks, 0, "Zero tasks should fail in acceptance run");
  assert.ok(report.completedTasks >= 6, "All 6 workflow tasks must be completed");
  assert.ok(report.verifiedTasks >= 1, "At least 1 independent verification must occur");
  assert.ok(report.activatedAgents.length >= 3, "At least 3 distinct specialist agents must be activated");
  assert.ok(report.totalInterAgentMessages >= 5, "At least 5 inter-agent debate messages must be recorded");

  console.log(`  -> Mission Status: ${report.status}`);
  console.log(`  -> Tasks Completed: ${report.completedTasks}/${report.totalTasks}`);
  console.log(`  -> Agents Activated: ${report.activatedAgents.join(", ")}`);
  console.log(`  -> Inter-Agent Messages: ${report.totalInterAgentMessages}`);
  console.log(`  -> Evidence Records: ${report.evidence.length}`);

  // Step 4: Verify that the disposable repo test now passes
  const { execSync } = require("child_process");
  const testOutput = execSync("node tests/disposable-repo/tests/orderProcessor.test.js", {
    cwd: path.resolve(__dirname, "../../"),
    encoding: "utf8"
  });
  assert.ok(testOutput.includes("ALL TESTS PASSED SUCCESSFULLY"), "Disposable test suite must pass cleanly");
  console.log("  -> Disposable repo unit test suite: PASSING CLEANLY (Exit Code 0).");

  // Step 5: Export deliverables for G03
  const outputDir = path.resolve(__dirname, "../../reports/autonomy-transformation/g03");
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });

  // 1. Task graph JSON
  const taskGraphFile = path.join(outputDir, "G03_TASK_GRAPH.json");
  const missionState = gateway.activeMissions.get(report.missionId);
  fs.writeFileSync(taskGraphFile, JSON.stringify(missionState.taskGraph, null, 2), "utf8");

  // 2. Conversation evidence JSONL
  const convoFile = path.join(outputDir, "G03_CONVERSATION_EVIDENCE.jsonl");
  const convoLines = missionState.conversationLog.map(c => JSON.stringify(c)).join("\n");
  fs.writeFileSync(convoFile, convoLines, "utf8");

  // 3. Acceptance summary JSON
  const summaryFile = path.join(outputDir, "acceptance_summary.json");
  fs.writeFileSync(summaryFile, JSON.stringify(report, null, 2), "utf8");

  console.log(`\n  -> Exported Task Graph: ${taskGraphFile}`);
  console.log(`  -> Exported Conversation Evidence: ${convoFile}`);
  console.log(`  -> Exported Summary: ${summaryFile}`);

  console.log("\n=================================================================");
  console.log("✔ MISSION G03 ACCEPTANCE TEST PASSED 100% CLEANLY (Exit Code 0)");
  console.log("=================================================================");

  return report;
}

if (require.main === module) {
  runG03Acceptance().catch(err => {
    console.error("G03 Acceptance Failed:", err);
    process.exit(1);
  });
}

module.exports = { runG03Acceptance };
