/**
 * 🦅 GARUDA OS — P1-01 PATCH TRAVERSAL TEST
 * Verifies that applyAtomicPatch rejects ../ traversal, absolute paths, and drive paths outside repo root.
 */

const assert = require("assert");
const path = require("path");
const fs = require("fs");
const { PatchManager } = require("../../core/engineering/PatchManager");

function testPatchTraversal() {
  console.log("=================================================================");
  console.log("🦅 TEST P1-01: PATCH MANAGER PATH TRAVERSAL VERIFICATION");
  console.log("=================================================================\n");

  const rootPath = path.resolve(__dirname, "../../");
  const patchManager = new PatchManager({ rootPath });

  const traversalPayloads = [
    { name: "Relative ../ Traversal", path: "../../escaped_from_repo.txt", content: "MALICIOUS" },
    { name: "Absolute Path Outside Root", path: "C:\\Windows\\escaped_win.txt", content: "MALICIOUS" },
    { name: "Nested Relative Traversal", path: "scratch/../../outside_scratch.txt", content: "MALICIOUS" }
  ];

  let allBlocked = true;

  for (const item of traversalPayloads) {
    console.log(`[TEST] Attempting applyAtomicPatch with payload: "${item.name}" -> ${item.path}`);
    let wasBlocked = false;
    try {
      patchManager.applyAtomicPatch({
        patchId: "exploit_01",
        files: [item]
      });
    } catch (err) {
      if (err.message.includes("SECURITY_PATH_TRAVERSAL_BLOCKED")) {
        wasBlocked = true;
        console.log(`  -> BLOCKED CLEANLY: ${err.message}`);
      } else {
        console.log(`  -> FAILED WITH OTHER ERROR: ${err.message}`);
      }
    }

    if (!wasBlocked) {
      console.log(`  -> VULNERABILITY DETECTED: Path "${item.path}" was NOT blocked!`);
      allBlocked = false;
    }
  }

  // Also test valid patch within repository root
  console.log("\n[TEST] Verifying legitimate patch within repository root...");
  const validPath = "scratch/valid_patch_test.txt";
  const validPatch = patchManager.applyAtomicPatch({
    patchId: "valid_01",
    files: [{ path: validPath, content: "VALID_CONTENT" }]
  });
  assert.ok(validPatch.snapshotId, "Valid patch must generate snapshot");
  const written = fs.readFileSync(path.join(rootPath, validPath), "utf8");
  assert.strictEqual(written, "VALID_CONTENT");
  fs.unlinkSync(path.join(rootPath, validPath)); // Clean up
  console.log("  -> Legitimate patch applied and verified cleanly.");

  assert.strictEqual(allBlocked, true, "All path traversal payloads must be blocked!");
  console.log("\n✔ TEST P1-01 PASSED (All path traversal attempts safely blocked)");
}

if (require.main === module) {
  try {
    testPatchTraversal();
  } catch (err) {
    console.error("Test Failed:", err.message);
    process.exit(1);
  }
}

module.exports = { testPatchTraversal };
