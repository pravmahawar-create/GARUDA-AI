const assert = require("assert");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { SessionManager } = require("./sessionManager");

console.log("\n=== GARUDA CLI SESSION MANAGER TESTS ===\n");

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  ✔ ok  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✖ FAIL ${name}:`, err.message);
    failed++;
  }
}

// Use a temporary isolated test directory
const testDir = path.join(os.tmpdir(), "garuda-sessions-test-" + Date.now());
const sm = new SessionManager(testDir);

test("creates and saves new session with timestamps", () => {
  const s = sm.createSession({
    messages: [{ role: "user", content: "Build test feature" }]
  });
  assert.ok(s.id.startsWith("session_"));
  assert.ok(s.createdAt);
  assert.strictEqual(s.messages.length, 1);

  const loaded = sm.loadSession(s.id);
  assert.strictEqual(loaded.id, s.id);
  assert.strictEqual(loaded.messages[0].content, "Build test feature");
});

test("redacts secret tokens from persistent disk session", () => {
  const s = sm.createSession({
    messages: [{ role: "user", content: "Hello" }],
    metadata: {
      API_KEY: "secret12345",
      AUTH_TOKEN: "bearer-token-abc"
    }
  });

  const loaded = sm.loadSession(s.id);
  assert.strictEqual(loaded.metadata.API_KEY, "[REDACTED]");
  assert.strictEqual(loaded.metadata.AUTH_TOKEN, "[REDACTED]");
});

test("lists sessions ordered by update timestamp descending", () => {
  const s1 = sm.createSession({ messages: [{ role: "user", content: "Task 1" }] });
  const s2 = sm.createSession({ messages: [{ role: "user", content: "Task 2" }] });

  const list = sm.listSessions();
  assert.ok(list.length >= 2);
  assert.strictEqual(list[0].id, s2.id); // s2 is newest
});

test("getMostRecentSession retrieves the latest session", () => {
  const latest = sm.getMostRecentSession();
  assert.ok(latest);
  assert.ok(latest.id);
});

test("handles corrupted session file gracefully without crashing", () => {
  const corruptFile = path.join(testDir, "corrupted_session.json");
  fs.writeFileSync(corruptFile, "{not valid json at all...}}}", "utf8");

  const loaded = sm.loadSession("corrupted_session");
  assert.strictEqual(loaded, null);

  const list = sm.listSessions();
  assert.ok(Array.isArray(list));
});

test("persists and merges changedFiles and toolsExecuted across save/load/list", () => {
  const s = sm.createSession({
    messages: [{ role: "user", content: "Edit files" }],
    changedFiles: ["src/a.js"],
    toolsExecuted: [{ tool: "view_file", target: "src/a.js", ok: true, timestamp: "2026-01-01T00:00:00.000Z" }]
  });

  sm.mergeTurnContext(s, {
    changedFiles: ["src/a.js", "src/b.js"],
    toolsExecuted: [{ tool: "write_file", target: "src/b.js", ok: true }]
  });
  sm.saveSession(s);

  const loaded = sm.loadSession(s.id);
  assert.deepStrictEqual(loaded.changedFiles, ["src/a.js", "src/b.js"]);
  assert.strictEqual(loaded.toolsExecuted.length, 2);
  assert.strictEqual(loaded.toolsExecuted[1].tool, "write_file");
  assert.strictEqual(loaded.toolsExecuted[1].target, "src/b.js");

  const list = sm.listSessions();
  const entry = list.find((x) => x.id === s.id);
  assert.ok(entry);
  assert.strictEqual(entry.changedFilesCount, 2);
  assert.strictEqual(entry.toolsExecutedCount, 2);
});

test("getMostRecentSession skips empty sessions and respects excludeId", () => {
  const nonEmpty = sm.createSession({
    messages: [{ role: "user", content: "Real conversation turn" }]
  });
  const emptyNewest = sm.createSession({ messages: [] });
  assert.strictEqual(emptyNewest.messages.length, 0);

  const resumed = sm.getMostRecentSession();
  assert.ok(resumed);
  assert.strictEqual(resumed.id, nonEmpty.id, "Must skip empty session and resume non-empty session");

  const older = sm.getMostRecentSession({ excludeId: nonEmpty.id });
  assert.ok(older);
  assert.notStrictEqual(older.id, nonEmpty.id, "Must skip excluded sessionId");
  assert.ok(older.messages.length > 0, "Fallback resumed session must also be non-empty");
});

test("appendTranscript and readTranscript persist full >40-turn history with secret redaction", () => {
  const s = sm.createSession({ messages: [] });
  const batch = [];
  for (let i = 1; i <= 55; i++) {
    batch.push({ role: i % 2 === 1 ? "user" : "assistant", content: `Turn message #${i}`, meta: { API_KEY: "top-secret-key" } });
  }
  const ok = sm.appendTranscript(s.id, batch);
  assert.strictEqual(ok, true);

  const transcriptPath = sm.getTranscriptPath(s.id);
  assert.ok(fs.existsSync(transcriptPath), "Transcript JSONL file must exist");

  const allEntries = sm.readTranscript(s.id);
  assert.strictEqual(allEntries.length, 55, "All 55 turns must be preserved in append-only transcript");
  assert.strictEqual(allEntries[0].content, "Turn message #1");
  assert.strictEqual(allEntries[54].content, "Turn message #55");
  assert.strictEqual(allEntries[0].meta.API_KEY, "[REDACTED]");

  const tailEntries = sm.readTranscript(s.id, { tail: 5 });
  assert.strictEqual(tailEntries.length, 5);
  assert.strictEqual(tailEntries[0].content, "Turn message #51");

  const paged = sm.readTranscript(s.id, { offset: 10, limit: 3 });
  assert.strictEqual(paged.length, 3);
  assert.strictEqual(paged[0].content, "Turn message #11");
});

test("searchSessions finds keyword matches across .transcript.jsonl and legacy .json sessions", () => {
  const s1 = sm.createSession({
    messages: [{ role: "user", content: "Investigate QuantumFluxPipeline latency" }]
  });
  sm.appendTranscript(s1.id, { role: "assistant", content: "QuantumFluxPipeline fixed in workerQueue.js" });

  const hits = sm.searchSessions("quantumfluxpipeline");
  assert.ok(hits.length >= 1, "Must find case-insensitive match");
  assert.strictEqual(hits[0].id, s1.id);
  assert.ok(hits[0].matches[0].snippet.toLowerCase().includes("quantumfluxpipeline"));
});

// Cleanup temp test directory
try {
  fs.rmSync(testDir, { recursive: true, force: true });
} catch (_) {}

console.log(`\n=== Summary ===`);
console.log(`  passed: ${passed}`);
console.log(`  failed: ${failed}`);
console.log(`  total:  ${passed + failed}\n`);

if (failed > 0) process.exit(1);
