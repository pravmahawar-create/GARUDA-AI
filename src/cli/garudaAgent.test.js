const assert = require("assert");
const path = require("path");
const fs = require("fs");
const os = require("os");

// Isolate persistent memory & evolution logs so tests NEVER mutate live data/memory/
const _prevGarudaMemoryDir = process.env.GARUDA_MEMORY_DIR;
const _testGarudaMemoryDir = fs.mkdtempSync(path.join(os.tmpdir(), "garuda-agent-test-mem-"));
process.env.GARUDA_MEMORY_DIR = _testGarudaMemoryDir;
process.on("exit", () => {
  if (_prevGarudaMemoryDir === undefined) delete process.env.GARUDA_MEMORY_DIR;
  else process.env.GARUDA_MEMORY_DIR = _prevGarudaMemoryDir;
  try { fs.rmSync(_testGarudaMemoryDir, { recursive: true, force: true }); } catch (_) {}
});

const {
  ToolRunner,
  CheckpointManager,
  GARUDA_TOOL_SCHEMAS,
  SYSTEM_PROMPT,
  executeSingleTool,
  parseCliArgs,
  dispatchCommand,
  localSovereignEngine,
  callAgentLLM,
  runAgentTurn,
  sanitizeResponse,
  SessionManager
} = require("./garudaAgent");
const { scaffoldProject } = require("./multiPlatformScaffolder");
const { ModelRouter } = require("../../core/intelligence/ModelRouter");

console.log("\n=== GARUDA SOVEREIGN AGENT CONSOLE TESTS ===\n");

let passed = 0;
let failed = 0;
const asyncQueue = [];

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

function testAsync(name, fn) {
  asyncQueue.push({ name, fn });
}

// 1. Dispatch Command Tests
console.log("--- Deterministic Command Dispatcher ---");
test("dispatchCommand catches /status and status", () => {
  const d1 = dispatchCommand("/status");
  const d2 = dispatchCommand("status");
  assert.strictEqual(d1.type, "print");
  assert.strictEqual(d2.type, "print");
  assert.ok(d1.output.includes("GARUDA OPERATING SYSTEM"));
});

test("dispatchCommand catches doctor and health", () => {
  const d1 = dispatchCommand("doctor");
  const d2 = dispatchCommand("--doctor");
  assert.strictEqual(d1.type, "print");
  assert.strictEqual(d2.type, "print");
  assert.ok(d1.output.includes("GARUDA SOVEREIGN SYSTEM DOCTOR"));
});

test("dispatchCommand catches help flags", () => {
  const d1 = dispatchCommand("--help");
  const d2 = dispatchCommand("-h");
  assert.strictEqual(d1.type, "print");
  assert.strictEqual(d2.type, "print");
  assert.ok(d1.output.includes("COMMAND & CAPABILITY MANUAL"));
});

test("dispatchCommand catches version flags", () => {
  const d1 = dispatchCommand("-v");
  const d2 = dispatchCommand("--version");
  assert.strictEqual(d1.type, "print");
  assert.strictEqual(d2.type, "print");
  assert.ok(d1.output.includes("Praveen Mahawar"));
});

test("dispatchCommand catches exit commands", () => {
  assert.strictEqual(dispatchCommand("exit").type, "exit");
  assert.strictEqual(dispatchCommand("quit").type, "exit");
  assert.strictEqual(dispatchCommand("/exit").type, "exit");
  assert.strictEqual(dispatchCommand("band").type, "exit");
});

test("dispatchCommand catches clear commands", () => {
  assert.strictEqual(dispatchCommand("clear").type, "clear");
  assert.strictEqual(dispatchCommand("/clear").type, "clear");
  assert.strictEqual(dispatchCommand("cls").type, "clear");
});

test("dispatchCommand catches review <file>", () => {
  const d = dispatchCommand("review package.json");
  assert.strictEqual(d.type, "print");
  assert.ok(d.output.includes("package.json"));
});

test("dispatchCommand catches find <query>", () => {
  const d = dispatchCommand("find garudaAgent");
  assert.strictEqual(d.type, "print");
  assert.ok(d.output.includes("garudaAgent"));
});

test("dispatchCommand returns null for NL tasks", () => {
  assert.strictEqual(dispatchCommand("src/app.js me naya API banao"), null);
  assert.strictEqual(dispatchCommand("kitne agents hain?"), null);
});

// 2. ToolRunner Safety & Governance
console.log("\n--- ToolRunner Safety & Governance ---");
test("ToolRunner blocks unauthorized git commit", () => {
  const res = ToolRunner.runCommand("git commit -m 'test'");
  assert.ok(res.includes("GARUDA SOVEREIGN GATEKEEPER"));
});

test("ToolRunner blocks unauthorized git push", () => {
  const res = ToolRunner.runCommand("git push origin main");
  assert.ok(res.includes("GARUDA SOVEREIGN GATEKEEPER"));
});

test("ToolRunner catches placeholder command", () => {
  const res = ToolRunner.runCommand("your command here");
  assert.ok(res.includes("Placeholder command"));
});

test("ToolRunner systemStatus returns complete sovereign info", () => {
  const status = ToolRunner.systemStatus();
  assert.ok(status.includes("Praveen Mahawar"));
  assert.ok(status.includes("PAWAN"));
  assert.ok(status.includes("MOTHER BRAIN"));
  assert.ok(status.includes("LIVE, SOVEREIGN & UNRESTRICTED"));
});

test("ToolRunner systemDoctor audits host environment", () => {
  const doctor = ToolRunner.systemDoctor();
  assert.ok(doctor.includes("Host Environment"));
  assert.ok(doctor.includes("DEMO-READY"));
});

// 3. Sovereign Local Fallback
console.log("\n--- Sovereign Local Fallback Engine ---");
test("localSovereignEngine handles status query gracefully", () => {
  const res = localSovereignEngine("kaisa hai status?", []);
  assert.ok(res.includes("Praveen ji"));
  assert.ok(res.includes("Sovereign Local Engine"));
});

test("localSovereignEngine answers agent scalability truthfully with zero sysadmin jargon", () => {
  const res = localSovereignEngine("kitne agent bana sakte hain?", []);
  assert.ok(res.includes("1 se 5 concurrent subagents") || res.includes("spawn_subagents"));
  assert.ok(!res.toLowerCase().includes("unlimited"));
  assert.ok(!res.toLowerCase().includes("swap memory"));
});

// 4. Zero-Error & Power Features
console.log("\n--- Zero-Error & Power Commands ---");
test("dispatchCommand catches /reset, /provider, /sessions, /resume", () => {
  assert.strictEqual(dispatchCommand("/reset").type, "reset");
  assert.strictEqual(dispatchCommand("/sessions").type, "sessions");
  assert.strictEqual(dispatchCommand("/resume").type, "resume");
  assert.strictEqual(dispatchCommand("/resume session_123").sessionId, "session_123");
  const p = dispatchCommand("/provider groq");
  assert.strictEqual(p.type, "provider");
  assert.strictEqual(p.provider, "groq");
});

test("ToolRunner.verifyFileSyntax passes valid JS/JSON and catches broken JSON", () => {
  const validJs = ToolRunner.verifyFileSyntax(path.resolve(__dirname, "garudaAgent.js"));
  assert.strictEqual(validJs.ok, true);
  const tmpBadJson = path.join(os.tmpdir(), `garuda_bad_${Date.now()}.json`);
  fs.writeFileSync(tmpBadJson, "{ bad json", "utf8");
  const badRes = ToolRunner.verifyFileSyntax(tmpBadJson);
  try { fs.unlinkSync(tmpBadJson); } catch (_) {}
  assert.strictEqual(badRes.ok, false);
});

// 5. Phase P0 Hardening Tests
console.log("\n--- Phase P0 Hardening & Router Tests ---");

test("ToolRunner.editFile preserves $ patterns, enforces uniqueness, and preserves mixed line endings", () => {
  const relTmp = path.join("data", `p0_edit_test_${Date.now()}.txt`);
  const absTmp = path.resolve(__dirname, "..", "..", relTmp);
  try {
    // Mixed CRLF + LF file with duplicate token
    fs.mkdirSync(path.dirname(absTmp), { recursive: true });
    fs.writeFileSync(absTmp, "line1\r\nDUP_TOKEN\r\nline3\nDUP_TOKEN\nline5\n", "utf8");

    // 1. Ambiguous match without replaceAll must fail cleanly
    const ambRes = ToolRunner.editFile(relTmp, "DUP_TOKEN", "REPLACED");
    assert.ok(ambRes.includes("matched 2 times"), `Expected uniqueness error, got: ${ambRes}`);

    // 2. Unique match with $$, $&, $1 must not be corrupted
    const dollarRes = ToolRunner.editFile(relTmp, "line1\r\nDUP_TOKEN", "price $$100 $& $1\r\nUNIQUE_ONE");
    assert.ok(dollarRes.includes("✅"), `Expected success, got: ${dollarRes}`);
    const afterDollar = fs.readFileSync(absTmp, "utf8");
    assert.ok(afterDollar.includes("price $$100 $& $1"), `Dollar patterns corrupted in: ${afterDollar}`);
    // Untouched LF lines must remain LF (not converted to CRLF)
    assert.ok(afterDollar.includes("line3\nDUP_TOKEN\nline5\n"), "Untouched LF lines were corrupted to CRLF");

    // 3. replaceAll: true replaces multiple occurrences
    fs.writeFileSync(absTmp, "A\nDUP\nB\nDUP\n", "utf8");
    const allRes = ToolRunner.editFile(relTmp, "DUP", "$1_FIXED", { replaceAll: true });
    assert.ok(allRes.includes("✅"), `Expected replaceAll success, got: ${allRes}`);
    assert.strictEqual(fs.readFileSync(absTmp, "utf8"), "A\n$1_FIXED\nB\n$1_FIXED\n");
  } finally {
    try { fs.unlinkSync(absTmp); } catch (_) {}
  }
});

test("ToolRunner.codeReview enforces repository path confinement", () => {
  const escaped = ToolRunner.codeReview("../../Windows/System32/drivers/etc/hosts");
  assert.ok(escaped.includes("GARUDA SECURITY BLOCK"), `Expected security block, got: ${escaped}`);
});

test("ToolRunner.verifyFileSyntax handles ESM .js, .jsx, .ts, .tsx without false positives", () => {
  const tmpDir = os.tmpdir();
  const esmJs = path.join(tmpDir, `p0_esm_${Date.now()}.js`);
  const badEsmJs = path.join(tmpDir, `p0_bad_esm_${Date.now()}.js`);
  const tsxFile = path.join(tmpDir, `p0_comp_${Date.now()}.tsx`);
  try {
    fs.writeFileSync(esmJs, "import React from 'react';\nexport default function App() { return <div>Hi</div>; }\n", "utf8");
    fs.writeFileSync(badEsmJs, "import React from 'react';\nexport default function App( { return 1; }\n", "utf8");
    fs.writeFileSync(tsxFile, "type Props = { name: string };\nexport const Greet = ({ name }: Props) => <span>{name}</span>;\n", "utf8");

    const okEsm = ToolRunner.verifyFileSyntax(esmJs);
    assert.strictEqual(okEsm.ok, true, `Expected ESM .js to pass, got: ${JSON.stringify(okEsm)}`);

    const failEsm = ToolRunner.verifyFileSyntax(badEsmJs);
    assert.strictEqual(failEsm.ok, false, "Expected broken ESM .js to fail");

    const okTsx = ToolRunner.verifyFileSyntax(tsxFile);
    assert.strictEqual(okTsx.ok, true, `Expected .tsx to pass, got: ${JSON.stringify(okTsx)}`);
  } finally {
    for (const f of [esmJs, badEsmJs, tsxFile]) {
      try { fs.unlinkSync(f); } catch (_) {}
    }
  }
});

test("ToolRunner.runCommand uses head+tail truncation preserving tail errors", () => {
  const res = ToolRunner.runCommand("node -e \"console.log('HEAD_START_' + 'x'.repeat(5000) + '_TAIL_SUMMARY_END')\"");
  assert.ok(res.includes("HEAD_START_"), "Expected head preserved");
  assert.ok(res.includes("_TAIL_SUMMARY_END"), "Expected tail preserved");
  assert.ok(res.includes("truncated"), "Expected truncation marker");
});

test("sanitizeResponse strips unclosed <action> tags including truncated opening tags", () => {
  const raw = "Pehle check karte hain\n<action name=\"write_file\">{\"filePath\":\"a.js\",\"content\":\"incomplete";
  const cleaned = sanitizeResponse(raw);
  assert.strictEqual(cleaned, "Pehle check karte hain");
  assert.ok(!cleaned.includes("<action"));

  const rawTruncatedTag = "Status:\n<action name=\"write_";
  const cleaned2 = sanitizeResponse(rawTruncatedTag);
  assert.strictEqual(cleaned2, "Status:");
  assert.ok(!cleaned2.includes("<action"));
});

test("ToolRunner.findFiles excludes .garuda, coverage, .next, and android/app/build", () => {
  const out = ToolRunner.findFiles("garudaAgent.js");
  assert.ok(out.includes("garudaAgent.js"), "Expected garudaAgent.js to be found");
  const garudaDirSearch = ToolRunner.findFiles("backups");
  assert.ok(!garudaDirSearch.includes(".garuda"), "Expected .garuda directory to be excluded");
  const buildSearch = ToolRunner.findFiles("intermediates");
  assert.ok(!buildSearch.includes("android/app/build") && !buildSearch.includes("android\\app\\build"), "Expected android/app/build to be excluded");
});

testAsync("ToolRunner.readImage enforces repository path confinement", async () => {
  const escaped = await ToolRunner.readImage("../../outside.png", "test");
  assert.ok(escaped.includes("GARUDA SECURITY BLOCK"), `Expected security block, got: ${escaped}`);
});

testAsync("callAgentLLM cleanly returns null in offline mode without ReferenceError", async () => {
  const prevOffline = process.env.GARUDA_OFFLINE_MODE;
  process.env.GARUDA_OFFLINE_MODE = "true";
  try {
    const res = await callAgentLLM([{ role: "user", content: "hello" }]);
    assert.strictEqual(res, null);
  } finally {
    if (prevOffline === undefined) delete process.env.GARUDA_OFFLINE_MODE;
    else process.env.GARUDA_OFFLINE_MODE = prevOffline;
  }
});

testAsync("ModelRouter 400 Bad Request does not trip circuit breaker, 60s TTL recovers, and resetSessionCounters works", async () => {
  const router = new ModelRouter({ offlineMode: false, strictLive: true, circuitBreakerTtlMs: 40 });
  router.adapters.clear();

  let failMode = "400";
  router.registerAdapter("gemini", {
    name: "Mock Gemini",
    isAvailable: () => true,
    execute: async () => {
      if (failMode === "400") throw new Error("GEMINI_HTTP_400: prompt too long");
      if (failMode === "500") throw new Error("GEMINI_HTTP_500: internal error");
      return { provider: "gemini", model: "gemini-2.5-flash", content: "recovered ok", tokensUsed: 10, costEstimateUSD: 0 };
    }
  });

  // 4 consecutive 400 errors should NOT trip circuit breaker
  for (let i = 0; i < 4; i++) {
    await assert.rejects(() => router.routeAndExecute({ prompt: "test 400", preferredProvider: "gemini" }), /GEMINI_HTTP_400/);
  }
  assert.strictEqual(router._isCircuitOpen("gemini"), false, "400 Bad Request must not open circuit breaker");

  // 3 consecutive 500 errors SHOULD trip circuit breaker
  failMode = "500";
  for (let i = 0; i < 3; i++) {
    await assert.rejects(() => router.routeAndExecute({ prompt: "test 500", preferredProvider: "gemini" }), /ALL_MODEL_PROVIDERS_FAILED/);
  }
  assert.strictEqual(router._isCircuitOpen("gemini"), true, "500 errors should open circuit breaker");

  // Wait past TTL (40ms) -> half-open probe succeeds and recovers
  await new Promise((r) => setTimeout(r, 60));
  failMode = "ok";
  const recovered = await router.routeAndExecute({ prompt: "recover probe", preferredProvider: "gemini" });
  assert.strictEqual(recovered.content, "recovered ok");
  assert.strictEqual(router._isCircuitOpen("gemini"), false);

  // resetSessionCounters clears callCount, attemptCount, providerFailures
  assert.ok(router.callCount > 0 && router.attemptCount > 0);
  router.resetSessionCounters();
  assert.strictEqual(router.callCount, 0);
  assert.strictEqual(router.attemptCount, 0);
  assert.strictEqual(router.providerFailures.size, 0);
});

testAsync("runAgentTurn retries truncated <action>, logs mid-turn provider failover, and preserves conversationHistory alternation on maxSteps", async () => {
  const logs = [];
  const history = [];
  let stepIdx = 0;
  const mockRouter1 = {
    routeAndExecute: async () => {
      stepIdx++;
      if (stepIdx === 1) {
        return { provider: "gemini", model: "gemini-2.5-flash", content: "Working...\n<action name=\"view_file\">{\"filePath\":\"package.json\"", isMockFallback: false };
      }
      if (stepIdx === 2) {
        return { provider: "groq", model: "llama-3.3-70b-versatile", content: "<action name=\"system_status\">{}</action>", isMockFallback: false };
      }
      return { provider: "groq", model: "llama-3.3-70b-versatile", content: "Ho gaya Praveen ji.", isMockFallback: false };
    }
  };
  const reply = await runAgentTurn("status check karo", history, (m) => logs.push(m), { router: mockRouter1, maxSteps: 5, verbose: true });
  assert.strictEqual(reply, "Ho gaya Praveen ji.");
  assert.ok(logs.some((l) => l.includes("[Truncated Action]")), "Expected truncated action retry log");
  assert.ok(logs.some((l) => l.includes("[Provider Failover] gemini -> groq/")), "Expected mid-turn provider failover log");

  // Verify maxSteps ends on assistant role (no consecutive user messages at end)
  const maxHist = [];
  const mockRouterLoop = {
    routeAndExecute: async () => ({
      provider: "gemini",
      model: "gemini-2.5-flash",
      content: "<action name=\"system_status\">{}</action>",
      isMockFallback: false
    })
  };
  const maxReply = await runAgentTurn("loop test", maxHist, () => {}, { router: mockRouterLoop, maxSteps: 2 });
  assert.ok(maxReply.includes("Maximum agent execution steps (2) reached"));
  assert.strictEqual(maxHist[maxHist.length - 1].role, "assistant", "conversationHistory must end with assistant message on maxSteps");
  for (let i = 1; i < maxHist.length; i++) {
    assert.notStrictEqual(maxHist[i].role, maxHist[i - 1].role, `Consecutive ${maxHist[i].role} messages at index ${i}`);
  }
});

// 6. Phase P1 Sovereign Engineering & Native Tools Tests
console.log("\n--- Phase P1 Native Tools, Grep, Gate, Undo, Handoff & CLI Factory ---");

test("parseCliArgs parses --provider, --verbose, --resume, --max-steps, and --from-agy", () => {
  const parsed = parseCliArgs([
    "--provider", "groq",
    "--verbose",
    "--resume=sess_42",
    "--max-steps", "15",
    "--from-agy", "C:/tmp/agy",
    "fix", "bug"
  ]);
  assert.strictEqual(parsed.preferredProvider, "groq");
  assert.strictEqual(parsed.verbose, true);
  assert.strictEqual(parsed.resume, true);
  assert.strictEqual(parsed.resumeId, "sess_42");
  assert.strictEqual(parsed.maxSteps, 15);
  assert.strictEqual(parsed.fromAgy, true);
  assert.strictEqual(parsed.fromAgyPath, "C:/tmp/agy");
  assert.deepStrictEqual(parsed.taskArgs, ["fix", "bug"]);
});

test("dispatchCommand catches /undo, /handoff, and /grep", () => {
  assert.strictEqual(dispatchCommand("/undo").type, "undo");
  assert.strictEqual(dispatchCommand("undo").type, "undo");
  const h = dispatchCommand("/handoff C:/tmp/brain");
  assert.strictEqual(h.type, "handoff");
  assert.strictEqual(h.path, "C:/tmp/brain");
  const g = dispatchCommand("/grep ModelRouter");
  assert.strictEqual(g.type, "print");
  assert.ok(g.output.includes("ModelRouter"));
});

test("ToolRunner.grepSearch finds matches, excludes .garuda/node_modules, and enforces confinement", () => {
  const res = ToolRunner.grepSearch({ query: "GARUDA_TOOL_SCHEMAS", dirPath: "src/cli" });
  assert.ok(res.includes("garudaAgent.js"), `Expected garudaAgent.js match, got: ${res}`);
  assert.ok(!res.includes(".garuda"), "Excluded .garuda");

  const escaped = ToolRunner.grepSearch({ query: "root", dirPath: "../../Windows" });
  assert.ok(escaped.includes("GARUDA SECURITY BLOCK"), `Expected security block, got: ${escaped}`);
});

testAsync("ToolRunner.runCommandAsync streams output and wires approval callback for CONFIRM_REQUIRED", async () => {
  const chunks = [];
  const res = await ToolRunner.runCommandAsync("node -e \"console.log('STREAM_OK')\"", {
    onOutput: (txt) => chunks.push(txt)
  });
  assert.ok(res.includes("STREAM_OK"));
  assert.ok(chunks.join("").includes("STREAM_OK"));

  let promptedCmd = null;
  const declined = await ToolRunner.runCommandAsync("rm some_nonexistent_file.txt", {
    approveCommand: async (cmd) => {
      promptedCmd = cmd;
      return false;
    }
  });
  assert.strictEqual(promptedCmd, "rm some_nonexistent_file.txt");
  assert.ok(declined.includes("GARUDA APPROVAL REQUIRED"));
});

testAsync("ModelRouter.routeAndExecute supports native messages & tools for OpenAI-compatible (Groq) and Gemini", async () => {
  const prevFetch = global.fetch;
  const prevGroq = process.env.GROQ_API_KEY;
  const prevGemini = process.env.GEMINI_API_KEY;
  process.env.GROQ_API_KEY = "test-groq-key";
  process.env.GEMINI_API_KEY = "test-gemini-key";

  try {
    let capturedGroqBody = null;
    global.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (url.includes("groq.com")) {
        capturedGroqBody = body;
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            choices: [{
              finish_reason: "tool_calls",
              message: {
                content: null,
                tool_calls: [{
                  id: "tc_1",
                  type: "function",
                  function: { name: "grep_search", arguments: JSON.stringify({ query: "ModelRouter" }) }
                }]
              }
            }],
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
          })
        };
      }
      // Gemini
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          candidates: [{
            finishReason: "STOP",
            content: {
              parts: [{ functionCall: { name: "system_status", args: {} } }]
            }
          }],
          usageMetadata: { promptTokenCount: 8, candidatesTokenCount: 4, totalTokenCount: 12 }
        })
      };
    };

    const router = new ModelRouter({ offlineMode: false, strictLive: true });
    const tools = [{ name: "grep_search", description: "Search", parameters: { type: "object", properties: { query: { type: "string" } } } }];
    const messages = [{ role: "user", content: "find ModelRouter" }];

    const groqRes = await router.routeAndExecute({ preferredProvider: "groq", messages, tools });
    assert.strictEqual(groqRes.provider, "groq");
    assert.strictEqual(groqRes.finishReason, "tool_calls");
    assert.strictEqual(groqRes.toolCalls.length, 1);
    assert.strictEqual(groqRes.toolCalls[0].name, "grep_search");
    assert.strictEqual(groqRes.toolCalls[0].arguments.query, "ModelRouter");
    assert.ok(Array.isArray(capturedGroqBody.tools) && capturedGroqBody.tools[0].type === "function");

    const gemRes = await router.routeAndExecute({ preferredProvider: "gemini", messages, tools });
    assert.strictEqual(gemRes.provider, "gemini");
    assert.strictEqual(gemRes.toolCalls.length, 1);
    assert.strictEqual(gemRes.toolCalls[0].name, "system_status");
  } finally {
    global.fetch = prevFetch;
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = prevGroq;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prevGemini;
  }
});

testAsync("runAgentTurn executes native toolCalls, enforces Verification Gate (syntax + length), runs Multi-File Review, and supports /undo", async () => {
  const relExisting = path.join("data", `p1_existing_${Date.now()}.js`);
  const relNew = path.join("data", `p1_new_${Date.now()}.js`);
  const absExisting = path.resolve(__dirname, "..", "..", relExisting);
  const absNew = path.resolve(__dirname, "..", "..", relNew);
  fs.mkdirSync(path.dirname(absExisting), { recursive: true });
  fs.writeFileSync(absExisting, "const x = 1;\nmodule.exports = { x };\n", "utf8");

  try {
    let step = 0;
    const history = [];
    const mockRouter = {
      routeAndExecute: async () => {
        step++;
        if (step === 1) {
          // Native tool calls: edit existing file with broken syntax + create new file
          return {
            provider: "groq",
            model: "qwen/qwen3.8-27b",
            content: "",
            finishReason: "tool_calls",
            toolCalls: [
              { id: "c1", name: "write_file", arguments: { filePath: relExisting, content: "const x = ;\n" } },
              { id: "c2", name: "write_file", arguments: { filePath: relNew, content: "const y = 2;\nmodule.exports = { y };\n" } }
            ],
            isMockFallback: false
          };
        }
        if (step === 2) {
          // Model tries to finish prematurely while relExisting has syntax error -> Gate MUST block!
          return {
            provider: "groq",
            model: "qwen/qwen3.8-27b",
            content: "Sab ho gaya Praveen ji.",
            toolCalls: [],
            finishReason: "stop",
            isMockFallback: false
          };
        }
        if (step === 3) {
          // Model fixes syntax error
          return {
            provider: "groq",
            model: "qwen/qwen3.8-27b",
            content: "",
            finishReason: "tool_calls",
            toolCalls: [
              { id: "c3", name: "write_file", arguments: { filePath: relExisting, content: "const x = 42;\nmodule.exports = { x };\n" } }
            ],
            isMockFallback: false
          };
        }
        if (step === 4) {
          // Model returns truncated finishReason === "length" -> Gate MUST block!
          return {
            provider: "groq",
            model: "qwen/qwen3.8-27b",
            content: "Partial...",
            toolCalls: [],
            finishReason: "length",
            isMockFallback: false
          };
        }
        return {
          provider: "groq",
          model: "qwen/qwen3.8-27b",
          content: "Dono files fix aur verify ho gayi hain Praveen ji.",
          toolCalls: [],
          finishReason: "stop",
          isMockFallback: false
        };
      }
    };

    const reply = await runAgentTurn("update both files", history, () => {}, { router: mockRouter, maxSteps: 10 });
    assert.strictEqual(step, 5, "Verification gate must have blocked premature completion at steps 2 and 4");
    assert.ok(reply.includes("Dono files fix aur verify ho gayi hain"));
    assert.ok(reply.includes("GARUDA Multi-File Review"), "Expected multi-file reviewer summary for >= 2 files");
    assert.ok(history.some((m) => m.role === "tool" && m.name === "write_file"), "Expected native tool role message in history");
    assert.ok(fs.readFileSync(absExisting, "utf8").includes("const x = 42;"));
    assert.ok(fs.existsSync(absNew));

    // Now test /undo checkpoint restoration!
    const undoRes = CheckpointManager.undoLastCheckpoint();
    assert.strictEqual(undoRes.success, true);
    assert.strictEqual(fs.readFileSync(absExisting, "utf8"), "const x = 1;\nmodule.exports = { x };\n");
    assert.strictEqual(fs.existsSync(absNew), false, "Newly created file must be removed on /undo");
  } finally {
    try { fs.unlinkSync(absExisting); } catch (_) {}
    try { fs.unlinkSync(absNew); } catch (_) {}
  }
});

test("ToolRunner.loadAntigravityHandoff reads brain session artifacts and git status", () => {
  const tmpBrain = fs.mkdtempSync(path.join(os.tmpdir(), "garuda-agy-handoff-"));
  const sessDir = path.join(tmpBrain, "session-abc");
  try {
    fs.mkdirSync(sessDir, { recursive: true });
    fs.writeFileSync(path.join(sessDir, "task.md"), "- [x] Phase P0\n- [ ] Phase P1\n", "utf8");
    const handoff = ToolRunner.loadAntigravityHandoff(tmpBrain);
    assert.strictEqual(handoff.found, true);
    assert.strictEqual(handoff.sessionId, "session-abc");
    assert.ok(handoff.summaryText.includes("Phase P1"));
  } finally {
    fs.rmSync(tmpBrain, { recursive: true, force: true });
  }
});

test("scaffoldProject({ type: 'cli' }) generates standalone AI CLI and passes node -c & node --test", () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "garuda-cli-factory-"));
  try {
    const res = scaffoldProject({ type: "cli", name: "Astra Mini", targetDir: tmpOut });
    assert.strictEqual(res.success, true);
    assert.strictEqual(res.platform, "cli");
    assert.ok(fs.existsSync(path.join(tmpOut, "bin", "astra-mini.js")));
    assert.ok(fs.existsSync(path.join(tmpOut, "src", "agent.js")));
    assert.ok(fs.existsSync(path.join(tmpOut, "src", "tools.js")));
    assert.ok(fs.existsSync(path.join(tmpOut, "tests", "cli.test.js")));
    assert.ok(res.verification, "Expected verification report");
    assert.strictEqual(res.verification.syntaxOk, true, `Syntax failed: ${JSON.stringify(res.verification)}`);
    assert.strictEqual(res.verification.testsOk, true, `Tests failed: ${res.verification.testOutput}`);
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});

test("ModelRouter Gemini adapter ignores thought: true parts and runAgentTurn streams command output in custom rootDir", async () => {
  const { ModelRouter } = require(path.join(process.cwd(), "core", "intelligence", "ModelRouter"));
  const origFetch = global.fetch;
  const origGemini = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "test-gemini-key";
  global.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => JSON.stringify({
      candidates: [{
        finishReason: "STOP",
        content: {
          parts: [
            { text: "secret internal thought", thought: true },
            { text: "Visible Gemini Reply" }
          ]
        }
      }]
    })
  });
  try {
    const router = new ModelRouter({ strictLive: true });
    const res = await router.routeAndExecute({
      preferredProvider: "gemini",
      messages: [{ role: "user", content: "hi" }]
    });
    assert.strictEqual(res.content, "Visible Gemini Reply");
  } finally {
    global.fetch = origFetch;
    if (origGemini === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = origGemini;
  }

  // Test runAgentTurn with custom rootDir & onCommandOutput streaming
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "garuda-custom-root-"));
  try {
    let step = 0;
    const streamed = [];
    const mockRouter = {
      routeAndExecute: async () => {
        step++;
        if (step === 1) {
          return {
            provider: "groq",
            model: "qwen/qwen3.8-27b",
            content: "",
            finishReason: "tool_calls",
            toolCalls: [
              { id: "c1", name: "write_file", arguments: { filePath: "a.js", content: "const a = 1;\n" } },
              { id: "c2", name: "write_file", arguments: { filePath: "b.js", content: "const b = 2;\n" } },
              { id: "c3", name: "run_command", arguments: { cmd: "Write-Output 'STREAM_OK'" } }
            ],
            isMockFallback: false
          };
        }
        return { provider: "groq", model: "qwen/qwen3.8-27b", content: "All done.", toolCalls: [], finishReason: "stop", isMockFallback: false };
      }
    };
    const reply = await runAgentTurn("create and stream", [], () => {}, {
      router: mockRouter,
      rootDir: tmpRoot,
      onCommandOutput: (chunk) => streamed.push(chunk)
    });
    assert.ok(fs.existsSync(path.join(tmpRoot, "a.js")));
    assert.ok(fs.existsSync(path.join(tmpRoot, "b.js")));
    assert.ok(streamed.join("").includes("STREAM_OK"), "Expected live command output streaming via onCommandOutput");
    assert.ok(reply.includes("GARUDA Multi-File Review"));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

console.log("\n--- Phase P2: ModelRouter Tiers, Backoff, Health/Quota, Streaming & Session Resilience ---");

test("MODEL_FALLBACK_TIERS covers nvidia, cerebras, cloudflare, openai, and anthropic + coding budgets", () => {
  const { ModelRouter, MODEL_FALLBACK_TIERS } = require(path.join(process.cwd(), "core", "intelligence", "ModelRouter"));
  for (const p of ["nvidia", "cerebras", "cloudflare", "openai", "anthropic", "groq", "gemini"]) {
    assert.ok(MODEL_FALLBACK_TIERS[p], `Missing MODEL_FALLBACK_TIERS for ${p}`);
    assert.ok(Array.isArray(MODEL_FALLBACK_TIERS[p].CODE_GENERATION) && MODEL_FALLBACK_TIERS[p].CODE_GENERATION.length >= 2 || p === "gemini", `Expected >= 2 fallback models for ${p}`);
  }
  const router = new ModelRouter({ offlineMode: true });
  assert.ok(router.getDefaultMaxOutputTokens("CODE_GENERATION") >= 8192);
  assert.ok(router.getDefaultMaxOutputTokens("ARCHITECTURAL_REASONING") >= 8192);
  assert.ok(router.getEffectiveTimeoutMs("CODE_GENERATION") >= 90000);
  assert.ok(router.getEffectiveTimeoutMs("ARCHITECTURAL_REASONING") >= 90000);
});

testAsync("ModelRouter retries transient 502/503/network timeouts with exponential backoff and fails over intra-provider", async () => {
  const { ModelRouter } = require(path.join(process.cwd(), "core", "intelligence", "ModelRouter"));
  const origFetch = global.fetch;
  const prevOpenAI = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-test-backoff";

  try {
    // 1. Transient 503 twice then succeeds on 3rd attempt (same model, circuit remains CLOSED)
    let attempts = 0;
    global.fetch = async (_url, init) => {
      attempts++;
      const body = JSON.parse(init.body);
      if (attempts <= 2) {
        return {
          ok: false,
          status: 503,
          statusText: "Service Unavailable",
          headers: { get: () => null },
          text: async () => JSON.stringify({ error: { message: "Overloaded" } })
        };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: (k) => (k === "x-ratelimit-remaining-requests" ? "42" : null) },
        text: async () => JSON.stringify({
          choices: [{ message: { content: "Recovered after 503" }, finish_reason: "stop" }],
          usage: { total_tokens: 20 }
        })
      };
    };

    const router = new ModelRouter({ strictLive: true, transientMaxRetries: 2, transientBaseDelayMs: 5 });
    const res = await router.routeAndExecute({
      preferredProvider: "openai",
      taskType: "CODE_GENERATION",
      messages: [{ role: "user", content: "hi" }]
    });
    assert.strictEqual(attempts, 3);
    assert.strictEqual(res.content, "Recovered after 503");

    const health = router.getProviderHealth();
    assert.strictEqual(health.providers.openai.configured, true);
    assert.strictEqual(health.providers.openai.circuitState, "CLOSED");
    assert.strictEqual(health.providers.openai.rateLimits["x-ratelimit-remaining-requests"], "42");
    assert.ok(health.providers.openai.lastLatencyMs !== null);

    // 2. Intra-provider model fallback on 429 from primary model to secondary model
    const triedModels = [];
    global.fetch = async (_url, init) => {
      const body = JSON.parse(init.body);
      triedModels.push(body.model);
      if (triedModels.length === 1) {
        return {
          ok: false,
          status: 429,
          statusText: "Rate Limit",
          headers: { get: () => null },
          text: async () => JSON.stringify({ error: { message: "Rate limit" } })
        };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => JSON.stringify({
          choices: [{ message: { content: `OK from ${body.model}` }, finish_reason: "stop" }]
        })
      };
    };
    const res2 = await router.routeAndExecute({
      preferredProvider: "openai",
      taskType: "CODE_GENERATION",
      messages: [{ role: "user", content: "fallback model" }]
    });
    assert.strictEqual(triedModels.length, 2);
    assert.notStrictEqual(triedModels[0], triedModels[1]);
    assert.strictEqual(res2.fallbackUsed, true);
  } finally {
    global.fetch = origFetch;
    if (prevOpenAI === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prevOpenAI;
  }
});

test("dispatchCommand catches /quota and /providers and systemStatus/systemDoctor include live provider summary", () => {
  const q = dispatchCommand("/quota");
  assert.ok(q && q.type === "print");
  assert.ok(q.output.includes("QUOTA SHIELD") || q.output.includes("Provider"));

  const p = dispatchCommand("/providers");
  assert.ok(p && p.type === "print");
  assert.ok(p.output.includes("Circuit:"));

  const status = ToolRunner.systemStatus();
  assert.ok(status.includes("LLM Providers & Quota:"));

  const doc = ToolRunner.systemDoctor();
  assert.ok(doc.includes("Provider Quota Shield:"));
});

testAsync("MultilineInputHandler.flushAndWait flushes buffered piped input before close", async () => {
  const { MultilineInputHandler } = require("./multilineInputHandler");
  const received = [];
  const handler = new MultilineInputHandler({
    debounceMs: 5000,
    onComplete: async (text) => {
      await new Promise((r) => setTimeout(r, 10));
      received.push(text);
    }
  });
  handler.handleLine("line one");
  handler.handleLine("line two");
  await handler.flushAndWait("stream_close");
  assert.strictEqual(received.length, 1);
  assert.strictEqual(received[0], "line one\nline two");
});

testAsync("MultilineInputHandler TTY holdOnPaste holds bracketed paste + trailing newline until follow-up instruction", async () => {
  const { MultilineInputHandler } = require("./multilineInputHandler");
  const received = [];
  const holds = [];
  const handler = new MultilineInputHandler({
    debounceMs: 25,
    holdOnPaste: true,
    onPasteHold: (info) => holds.push(info),
    onComplete: (text, meta) => received.push({ text, meta })
  });
  handler.handleLine("\x1b[200~pasted line 1");
  handler.handleLine("pasted line 2");
  handler.handleLine("\x1b[201~");
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(received.length, 0);
  assert.strictEqual(holds.length, 1);
  assert.strictEqual(holds[0].lineCount, 2);
  handler.handleLine("now fix this bug");
  await new Promise((r) => setTimeout(r, 50));
  assert.strictEqual(received.length, 1);
  assert.strictEqual(received[0].text, "pasted line 1\npasted line 2\nnow fix this bug");
  assert.strictEqual(received[0].meta.reason, "paste_hold_instruction");
});

testAsync("runAgentTurn publishes changedFiles/toolsExecuted telemetry and buildResumedContextNote restores context", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "garuda-p2-telemetry-"));
  try {
    let step = 0;
    const mockRouter = {
      routeAndExecute: async () => {
        step++;
        if (step === 1) {
          return {
            provider: "groq",
            model: "qwen/qwen3.8-27b",
            content: "",
            finishReason: "tool_calls",
            toolCalls: [
              { id: "t1", name: "write_file", arguments: { filePath: "hello.js", content: "const x = 1;\n" } }
            ],
            isMockFallback: false
          };
        }
        return { provider: "groq", model: "qwen/qwen3.8-27b", content: "Done.", toolCalls: [], finishReason: "stop", isMockFallback: false };
      }
    };
    await runAgentTurn("create hello.js", [], () => {}, { router: mockRouter, rootDir: tmpRoot });
    assert.ok(runAgentTurn.lastTurnTelemetry);
    assert.deepStrictEqual(runAgentTurn.lastTurnTelemetry.changedFiles, ["hello.js"]);
    assert.strictEqual(runAgentTurn.lastTurnTelemetry.toolsExecuted.length, 1);
    assert.strictEqual(runAgentTurn.lastTurnTelemetry.toolsExecuted[0].tool, "write_file");

    const { buildResumedContextNote } = require("./garudaAgent");
    const note = buildResumedContextNote({
      changedFiles: runAgentTurn.lastTurnTelemetry.changedFiles,
      toolsExecuted: runAgentTurn.lastTurnTelemetry.toolsExecuted
    });
    assert.ok(note.includes("hello.js"));
    assert.ok(note.includes("write_file"));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

testAsync("callAgentLLM wires streaming mode to router.routeAndStream respecting preferredProvider & verbose", async () => {
  const { callAgentLLM } = require("./garudaAgent");
  let capturedArgs = null;
  const logs = [];
  const mockRouter = {
    routeAndStream: async (args) => {
      capturedArgs = args;
      if (args.onChunk) args.onChunk("Streamed ");
      if (args.onChunk) args.onChunk("OK");
      return {
        provider: "nvidia",
        model: "mistralai/mistral-large-4-1t-a52b",
        content: "Streamed OK",
        toolCalls: [],
        finishReason: "stop",
        isMockFallback: false
      };
    }
  };
  const chunks = [];
  const res = await callAgentLLM([{ role: "user", content: "hello" }], {
    router: mockRouter,
    preferredProvider: "nvidia",
    verbose: true,
    onLog: (m) => logs.push(m),
    onChunk: (c) => chunks.push(c)
  });
  assert.strictEqual(capturedArgs.preferredProvider, "nvidia");
  assert.ok(logs.some((l) => l.includes("mode=stream") && l.includes("preferred=nvidia")));
  assert.strictEqual(chunks.join(""), "Streamed OK");
  assert.strictEqual(res.content, "Streamed OK");
  assert.strictEqual(res.provider, "nvidia");
});

testAsync("ModelRouter.routeAndStream retries transient 503 with backoff and falls back intra-provider", async () => {
  const { ModelRouter } = require(path.join(process.cwd(), "core", "intelligence", "ModelRouter"));
  const origFetch = global.fetch;
  const prevNvidia = process.env.NVIDIA_API_KEY;
  process.env.NVIDIA_API_KEY = "nvapi-stream-test";
  const encoder = new TextEncoder();
  const makeStream = (lines) => {
    let idx = 0;
    return {
      ok: true,
      status: 200,
      headers: { get: () => "text/event-stream" },
      body: {
        getReader: () => ({
          read: async () => idx >= lines.length ? { done: true, value: undefined } : { done: false, value: encoder.encode(lines[idx++]) }
        })
      }
    };
  };

  try {
    let attempts = 0;
    const triedModels = [];
    global.fetch = async (_url, init) => {
      attempts++;
      const body = JSON.parse(init.body);
      triedModels.push(body.model);
      if (attempts === 1) {
        return {
          ok: false,
          status: 503,
          statusText: "Service Unavailable",
          headers: { get: () => null },
          text: async () => JSON.stringify({ error: { message: "Transient 503" } })
        };
      }
      if (attempts === 2) {
        return {
          ok: false,
          status: 429,
          statusText: "Rate Limit",
          headers: { get: () => null },
          text: async () => JSON.stringify({ error: { message: "Model rate limit" } })
        };
      }
      return makeStream([
        `data: {"choices":[{"delta":{"content":"Streamed from ${body.model}"},"finish_reason":"stop"}]}\n\n`,
        'data: [DONE]\n\n'
      ]);
    };

    const router = new ModelRouter({ strictLive: true, transientMaxRetries: 1, transientBaseDelayMs: 5 });
    const chunks = [];
    const res = await router.routeAndStream({
      preferredProvider: "nvidia",
      taskType: "CODE_GENERATION",
      messages: [{ role: "user", content: "stream test" }],
      onChunk: (c) => chunks.push(c)
    });
    assert.strictEqual(attempts, 3);
    assert.notStrictEqual(triedModels[0], triedModels[2]);
    assert.strictEqual(res.fallbackUsed, true);
    assert.ok(chunks.join("").includes("Streamed from "));
  } finally {
    global.fetch = origFetch;
    if (prevNvidia === undefined) delete process.env.NVIDIA_API_KEY; else process.env.NVIDIA_API_KEY = prevNvidia;
  }
});

testAsync("Clean mode suppresses internal tool/failover/ModelRouter noise while --verbose surfaces full diagnostics", async () => {
  const cleanLogs = [];
  let stepIdx = 0;
  const mockRouter = {
    routeAndExecute: async () => {
      stepIdx++;
      if (stepIdx === 1) {
        return {
          provider: "gemini",
          model: "gemini-2.5-pro",
          content: "<action name=\"system_status\">{}</action>",
          isMockFallback: false
        };
      }
      if (stepIdx === 2) {
        return {
          provider: "groq",
          model: "openai/gpt-oss-120b",
          content: "Sab clean aur verified hai Praveen ji.",
          isMockFallback: false
        };
      }
      return { provider: "groq", model: "openai/gpt-oss-120b", content: "Done.", isMockFallback: false };
    }
  };

  const cleanReply = await runAgentTurn("status check karo", [], (m) => cleanLogs.push(String(m)), {
    router: mockRouter,
    verbose: false,
    maxSteps: 5
  });
  assert.strictEqual(cleanReply, "Sab clean aur verified hai Praveen ji.");
  assert.ok(cleanLogs.some((l) => l.includes("Checking system status...")), "Expected concise progress line in clean mode");
  assert.ok(cleanLogs.some((l) => l.includes("✔") && l.includes("Checking system status")), "Expected concise completion line in clean mode");
  assert.ok(!cleanLogs.some((l) => l.includes("[GARUDA Tool]")), "Clean mode must suppress [GARUDA Tool] raw dump");
  assert.ok(!cleanLogs.some((l) => l.includes("[Provider Failover]")), "Clean mode must suppress [Provider Failover]");
  assert.ok(!cleanLogs.some((l) => l.includes("[Engine:")), "Clean mode must suppress [Engine:] banner");

  // ModelRouter warning suppression in clean mode vs verbose mode
  const origWarn = console.warn;
  const origFetch = global.fetch;
  const prevOpenAI = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-test-clean-warn";
  const warns = [];
  console.warn = (...args) => warns.push(args.join(" "));
  try {
    let attempts = 0;
    global.fetch = async () => {
      attempts++;
      if (attempts === 1) {
        return { ok: false, status: 503, statusText: "Unavailable", headers: { get: () => null }, text: async () => "{}" };
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { total_tokens: 5 } })
      };
    };

    const quietRouter = new ModelRouter({ strictLive: true, verbose: false, transientMaxRetries: 1, transientBaseDelayMs: 1 });
    await quietRouter.routeAndExecute({ preferredProvider: "openai", taskType: "CODE_GENERATION", messages: [{ role: "user", content: "hi" }] });
    assert.strictEqual(warns.filter((w) => w.includes("[ModelRouter]")).length, 0, "Quiet ModelRouter must suppress [ModelRouter] warnings");

    attempts = 0;
    const loudRouter = new ModelRouter({ strictLive: true, verbose: true, transientMaxRetries: 1, transientBaseDelayMs: 1 });
    await loudRouter.routeAndExecute({ preferredProvider: "openai", taskType: "CODE_GENERATION", messages: [{ role: "user", content: "hi" }] });
    assert.ok(warns.some((w) => w.includes("[ModelRouter]")), "Verbose ModelRouter must emit [ModelRouter] warnings");
  } finally {
    console.warn = origWarn;
    global.fetch = origFetch;
    if (prevOpenAI === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prevOpenAI;
  }
});

testAsync("Complex prompts containing status/audit do not hijack into systemStatus and surface concise LLM failure reason", async () => {
  const logs = [];
  const failingRouter = {
    routeAndExecute: async () => ({
      provider: "local_inference",
      model: "garuda_local_fallback_v1",
      content: "LOCAL_FALLBACK_ONLY",
      isMockFallback: true,
      primaryError: "GEMINI_HTTP_429: Quota exceeded"
    })
  };

  const reply1 = await runAgentTurn(
    "Check why the auth status endpoint is returning 500 and fix it",
    [],
    (m) => logs.push(String(m)),
    { router: failingRouter, verbose: false }
  );
  assert.ok(!reply1.includes("Sovereign Local Engine 100% active"), "Complex prompt must not return fake 100% active status");
  assert.ok(reply1.includes("GEMINI_HTTP_429: Quota exceeded"), "Fallback reply must surface concise LLM failure reason");
  assert.ok(logs.some((l) => l.includes("Live LLM unavailable") && l.includes("GEMINI_HTTP_429")));

  const reply2 = localSovereignEngine("Audit the codebase for security vulnerabilities and fix them", [], { llmError: "All providers timed out" });
  assert.ok(!reply2.includes("forensic audit complete"), "Complex audit prompt must not hijack into systemDoctor");
  assert.ok(reply2.includes("All providers timed out"));

  const reply3 = localSovereignEngine("mere app ka status check kro aur btayo kya dikkat hai", [], { llmError: "OLLAMA_UNREACHABLE" });
  assert.ok(!reply3.includes("Sovereign Local Engine 100% active"), "Hinglish complex prompt with status must not hijack into systemStatus");
  assert.ok(reply3.includes("OLLAMA_UNREACHABLE"));
});

testAsync("ModelRouter prioritizes heavy reasoning models and discovers/ranks Ollama qwen2.5:32b dynamically", async () => {
  const { TASK_COMPLEXITY_ROUTING, MODEL_TIERS } = require(path.join(process.cwd(), "core", "intelligence", "ModelRouter"));
  assert.strictEqual(TASK_COMPLEXITY_ROUTING.ARCHITECTURAL_REASONING[0], "gemini");
  assert.strictEqual(TASK_COMPLEXITY_ROUTING.ARCHITECTURAL_REASONING[1], "groq");
  assert.strictEqual(TASK_COMPLEXITY_ROUTING.ARCHITECTURAL_REASONING[2], "nvidia");
  assert.strictEqual(MODEL_TIERS.gemini.ARCHITECTURAL_REASONING, "gemini-2.5-pro");
  assert.strictEqual(MODEL_TIERS.groq.ARCHITECTURAL_REASONING, "openai/gpt-oss-120b");
  assert.strictEqual(MODEL_TIERS.nvidia.ARCHITECTURAL_REASONING, "nvidia/nemotron-3-ultra-550b-a55b");

  const origFetch = global.fetch;
  const prevOllamaModel = process.env.OLLAMA_MODEL;
  const prevGarudaOllamaModel = process.env.GARUDA_OLLAMA_MODEL;
  delete process.env.OLLAMA_MODEL;
  delete process.env.GARUDA_OLLAMA_MODEL;

  try {
    let tagsCalls = 0;
    let chatModelUsed = null;
    global.fetch = async (url, init) => {
      if (String(url).endsWith("/api/tags")) {
        tagsCalls++;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            models: [
              { name: "qwen2.5-coder:3b" },
              { name: "deepseek-r1:14b" },
              { name: "qwen2.5:32b" },
              { name: "qwen2.5-coder:32b" }
            ]
          })
        };
      }
      const body = JSON.parse(init.body);
      chatModelUsed = body.model;
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          message: { content: "Heavy reasoning complete" },
          prompt_eval_count: 10,
          eval_count: 12
        })
      };
    };

    const router = new ModelRouter({ offlineMode: false, ollamaTagsCacheTtlMs: 60000 });
    const res = await router.routeAndExecute({
      preferredProvider: "ollama",
      taskType: "ARCHITECTURAL_REASONING",
      messages: [{ role: "user", content: "Design distributed architecture" }]
    });
    assert.strictEqual(res.provider, "ollama");
    assert.strictEqual(chatModelUsed, "qwen2.5:32b", "ARCHITECTURAL_REASONING must prefer qwen2.5:32b over 3b");
    assert.strictEqual(tagsCalls, 1);

    // Second call uses cached /api/tags without extra network call
    await router.routeAndExecute({
      preferredProvider: "ollama",
      taskType: "CODE_GENERATION",
      messages: [{ role: "user", content: "Write module" }]
    });
    assert.strictEqual(tagsCalls, 1, "Ollama /api/tags should be cached within TTL");
    assert.strictEqual(chatModelUsed, "qwen2.5-coder:32b", "CODE_GENERATION should prefer qwen2.5-coder:32b");

    // OLLAMA_MODEL env override takes precedence
    process.env.OLLAMA_MODEL = "qwen2.5:14b";
    await router.routeAndExecute({
      preferredProvider: "ollama",
      taskType: "ARCHITECTURAL_REASONING",
      messages: [{ role: "user", content: "Override check" }]
    });
    assert.strictEqual(chatModelUsed, "qwen2.5:14b");
    delete process.env.OLLAMA_MODEL;

    // Graceful fallback when Ollama is not running (fast-fail on ECONNREFUSED without retry delay)
    let chatAttempts = 0;
    global.fetch = async (url) => {
      if (String(url).endsWith("/api/chat")) chatAttempts++;
      throw new Error("connect ECONNREFUSED 127.0.0.1:11434");
    };
    const offlineRouter = new ModelRouter({ offlineMode: false, strictLive: false, transientMaxRetries: 2, transientBaseDelayMs: 50 });
    assert.strictEqual(offlineRouter.selectModel("ollama", "ARCHITECTURAL_REASONING"), "qwen2.5:32b");
    const discovered = await offlineRouter.discoverOllamaModels({ force: true });
    assert.deepStrictEqual(discovered, []);
    const fallbackRes = await offlineRouter.routeAndExecute({
      preferredProvider: "ollama",
      taskType: "ARCHITECTURAL_REASONING",
      messages: [{ role: "user", content: "hi" }]
    });
    assert.strictEqual(fallbackRes.provider, "local_inference");
    assert.strictEqual(chatAttempts, 1, "Ollama ECONNREFUSED must fast-fail in 1 attempt without transient retries");
  } finally {
    global.fetch = origFetch;
    if (prevOllamaModel === undefined) delete process.env.OLLAMA_MODEL; else process.env.OLLAMA_MODEL = prevOllamaModel;
    if (prevGarudaOllamaModel === undefined) delete process.env.GARUDA_OLLAMA_MODEL; else process.env.GARUDA_OLLAMA_MODEL = prevGarudaOllamaModel;
  }
});

// 6. Session Transcript Tools, Anti-Fabrication Prompt & Real Parallel Subagents
console.log("\n--- Session Tools, Anti-Fabrication & Parallel Subagents ---");

test("SYSTEM_PROMPT and systemStatus remove fake infinite/silent-backend claims and register new tools", () => {
  assert.ok(!SYSTEM_PROMPT.includes("INFINITE ON-DEMAND SUBAGENTS"), "Must remove fake infinite subagents claim");
  assert.ok(!SYSTEM_PROMPT.includes("silently in the backend"), "Must remove silent backend claim");
  assert.ok(SYSTEM_PROMPT.includes("spawn_subagents"), "SYSTEM_PROMPT must document spawn_subagents");
  assert.ok(SYSTEM_PROMPT.includes("search_sessions"), "SYSTEM_PROMPT must document search_sessions");
  assert.ok(SYSTEM_PROMPT.includes("read_session"), "SYSTEM_PROMPT must document read_session");

  const status = ToolRunner.systemStatus();
  assert.ok(!status.includes("Unlimited / Infinite On-Demand"), "systemStatus must not claim infinite subagents");
  assert.ok(status.includes("Bounded Parallel Subagents"), "systemStatus must report bounded parallel subagents");

  const toolNames = GARUDA_TOOL_SCHEMAS.map((t) => t.name);
  assert.ok(toolNames.includes("search_sessions"));
  assert.ok(toolNames.includes("read_session"));
  assert.ok(toolNames.includes("spawn_subagents"));
});

testAsync("executeSingleTool search_sessions and read_session read .transcript.jsonl histories", async () => {
  const tmpSessions = path.join(os.tmpdir(), `garuda_tool_sess_${Date.now()}`);
  try {
    const sm = new SessionManager(tmpSessions);
    const s1 = sm.createSession({ messages: [{ role: "user", content: "Deploy OrbitalRelayService to staging" }] });
    sm.appendTranscript(s1.id, { role: "assistant", content: "OrbitalRelayService verified cleanly" });
    // Also create a newer empty session to ensure 'latest' skips empty
    sm.createSession({ messages: [] });

    const searchOut = await executeSingleTool("search_sessions", { query: "OrbitalRelayService" }, { sessionsDir: tmpSessions });
    assert.ok(searchOut.includes(s1.id), `Expected session id in search output: ${searchOut}`);
    assert.ok(searchOut.includes("OrbitalRelayService"));

    const readOut = await executeSingleTool("read_session", { sessionId: "latest", tail: 5 }, { sessionsDir: tmpSessions });
    assert.ok(readOut.includes(s1.id), `Expected latest non-empty session ${s1.id}, got: ${readOut}`);
    assert.ok(readOut.includes("OrbitalRelayService verified cleanly"));
  } finally {
    try { fs.rmSync(tmpSessions, { recursive: true, force: true }); } catch (_) {}
  }
});

testAsync("executeSingleTool spawn_subagents runs bounded parallel workers and emits live numbered terminal progress", async () => {
  const progressLogs = [];
  const res = await executeSingleTool(
    "spawn_subagents",
    {
      maxConcurrency: 2,
      founderApproved: true,
      tasks: [
        { id: "w1", title: "Check Node Version 1", taskType: "command_exec", command: "node -e \"console.log('W1_OK')\"" },
        { id: "w2", title: "Check Node Version 2", taskType: "command_exec", command: "node -e \"console.log('W2_OK')\"" },
        { id: "w3", title: "Check Node Version 3", taskType: "command_exec", command: "node -e \"console.log('W3_OK')\"" }
      ]
    },
    {
      onLog: (line) => progressLogs.push(String(line))
    }
  );

  assert.ok(res.includes("Subagent Queue Status: COMPLETED"), `Expected COMPLETED status, got:\n${res}`);
  assert.ok(res.includes("Completed: 3/3"), `Expected 3/3 completed, got:\n${res}`);
  assert.ok(res.includes("MaxConcurrency: 2"), `Expected MaxConcurrency: 2, got:\n${res}`);

  const plainLogs = progressLogs.map((l) => l.replace(/\x1b\[[0-9;]*m/g, ""));
  for (let i = 1; i <= 3; i++) {
    assert.ok(plainLogs.some((l) => l.includes(`[Agent ${i}/3]`) && l.includes("STARTED")), `Missing STARTED line for Agent ${i}/3`);
    assert.ok(plainLogs.some((l) => l.includes(`[Agent ${i}/3]`) && l.includes("RUNNING")), `Missing RUNNING line for Agent ${i}/3`);
    assert.ok(plainLogs.some((l) => l.includes(`[Agent ${i}/3]`) && l.includes("COMPLETED")), `Missing COMPLETED line for Agent ${i}/3`);
  }
});

test("startRepl resolves --resume before creating a new empty session", () => {
  const src = fs.readFileSync(path.resolve(__dirname, "garudaAgent.js"), "utf8");
  const startReplIdx = src.indexOf("async function startRepl(cliOptions = {})");
  assert.ok(startReplIdx !== -1);
  const block = src.slice(startReplIdx, startReplIdx + 1800);
  const resumeIdx = block.indexOf("if (cliOptions.resume)");
  const createIdx = block.indexOf("sessionMgr.createSession(");
  assert.ok(resumeIdx !== -1 && createIdx !== -1);
  assert.ok(resumeIdx < createIdx, "sessionMgr.createSession() must NOT be called before cliOptions.resume check");
  assert.ok(block.includes("excludeId: activeSession?.id") || src.slice(startReplIdx).includes("excludeId: activeSession?.id"), "/resume must exclude current activeSession.id");
});

testAsync("runAgentTurn.lastTurnTelemetry.transcriptEntries preserves turn messages even when conversationHistory compacts", async () => {
  const { runAgentTurn } = require("./garudaAgent");
  const history = [];
  for (let i = 1; i <= 26; i++) {
    history.push({ role: i % 2 === 1 ? "user" : "assistant", content: `Historical message #${i}` });
  }
  const prevLen = history.length;
  const origOffline = process.env.GARUDA_OFFLINE_MODE;
  process.env.GARUDA_OFFLINE_MODE = "true";
  try {
    runAgentTurn.lastTurnTelemetry = null;
    await runAgentTurn("status", history, () => {}, { maxMessages: 24, recentKeepCount: 10 });
    assert.ok(history.length < prevLen, `Expected history to compact below ${prevLen}, got ${history.length}`);
    assert.strictEqual(history.slice(prevLen).length, 0, "Confirm slice(prevLen) would have lost the turn");
    const entries = runAgentTurn.lastTurnTelemetry?.transcriptEntries || [];
    assert.strictEqual(entries.length, 2, "transcriptEntries must still contain both user and assistant messages from the turn");
    assert.strictEqual(entries[0].role, "user");
    assert.strictEqual(entries[0].content, "status");
    assert.strictEqual(entries[1].role, "assistant");
  } finally {
    if (origOffline === undefined) delete process.env.GARUDA_OFFLINE_MODE;
    else process.env.GARUDA_OFFLINE_MODE = origOffline;
  }
});

testAsync("child process garudaAgent --resume skips empty newest session and resumes populated older session", async () => {
  const { spawn } = require("child_process");
  const os = require("os");
  const { SessionManager } = require("./sessionManager");
  const tmpSessions = fs.mkdtempSync(path.join(os.tmpdir(), "garuda-e2e-resume-"));
  try {
    const sm = new SessionManager(tmpSessions);
    const older = sm.createSession({
      messages: [
        { role: "user", content: "Previous mission objective: Alpha" },
        { role: "assistant", content: "Alpha mission acknowledged." }
      ]
    });
    older.updatedAt = "2026-01-01T00:00:00.000Z";
    fs.writeFileSync(path.join(tmpSessions, `${older.id}.json`), JSON.stringify(older, null, 2), "utf8");

    const newerEmpty = sm.createSession({ messages: [] });
    newerEmpty.updatedAt = "2026-01-02T00:00:00.000Z";
    fs.writeFileSync(path.join(tmpSessions, `${newerEmpty.id}.json`), JSON.stringify(newerEmpty, null, 2), "utf8");

    const output = await new Promise((resolve, reject) => {
      const cp = spawn(process.execPath, [path.resolve(__dirname, "garudaAgent.js"), "--resume"], {
        env: { ...process.env, GARUDA_SESSIONS_DIR: tmpSessions, GARUDA_OFFLINE_MODE: "true" },
        stdio: ["pipe", "pipe", "pipe"]
      });
      let stdout = "";
      let sentExit = false;
      const timer = setTimeout(() => {
        cp.kill();
        reject(new Error(`Timed out waiting for --resume REPL. Captured stdout:\n${stdout}`));
      }, 15000);
      cp.stdout.on("data", (chunk) => {
        stdout += chunk.toString();
        const plainChunk = stdout.replace(/\x1b\[[0-9;]*m/g, "");
        if (!sentExit && plainChunk.includes("🦅 GARUDA >")) {
          sentExit = true;
          cp.stdin.write("/exit\n");
        }
      });
      cp.on("close", () => {
        clearTimeout(timer);
        resolve(stdout);
      });
    });

    const plain = output.replace(/\x1b\[[0-9;]*m/g, "");
    assert.ok(plain.includes(`Session resumed: ${older.id}`), `Expected to resume ${older.id}, got:\n${plain}`);
    assert.ok(!plain.includes(`Session resumed: ${newerEmpty.id}`), "Must NOT resume empty session");
  } finally {
    fs.rmSync(tmpSessions, { recursive: true, force: true });
  }
});

testAsync("executeSingleTool spawn_subagents handles agent tasks and isolates failing command_exec dependencies", async () => {
  const progressLogs = [];
  const origOffline = process.env.GARUDA_OFFLINE_MODE;
  process.env.GARUDA_OFFLINE_MODE = "true";
  try {
    const res = await executeSingleTool(
      "spawn_subagents",
      {
        maxConcurrency: 2,
        founderApproved: true,
        tasks: [
          { id: "a1", title: "Agent status check", taskType: "agent", prompt: "status" },
          { id: "c_fail", title: "Failing command", taskType: "command_exec", command: "node -e \"process.exit(2)\"" },
          { id: "c_dep", title: "Dependent task", taskType: "command_exec", command: "node -e \"console.log('SHOULD_NOT_RUN')\"", dependencies: ["c_fail"] }
        ]
      },
      { onLog: (l) => progressLogs.push(String(l)) }
    );
    assert.ok(res.includes("a1 (VERIFIED_SUCCESS)"), `Expected agent task a1 to succeed, got:\n${res}`);
    assert.ok(res.includes("c_fail (VERIFIED_FAILURE)"), `Expected c_fail to fail, got:\n${res}`);
    assert.ok(res.includes("c_dep (PENDING)"), `Expected dependent c_dep to remain PENDING, got:\n${res}`);
    const plain = progressLogs.map((l) => l.replace(/\x1b\[[0-9;]*m/g, ""));
    assert.ok(plain.some((l) => l.includes("[Agent 1/3]") && l.includes("COMPLETED")));
    assert.ok(plain.some((l) => l.includes("[Agent 2/3]") && l.includes("FAILED")));
  } finally {
    if (origOffline === undefined) delete process.env.GARUDA_OFFLINE_MODE;
    else process.env.GARUDA_OFFLINE_MODE = origOffline;
  }
});

test("generate_image tool schema is registered and validateImageMagicBytes rejects fake 329-byte JSON error .jpg", () => {
  const schema = GARUDA_TOOL_SCHEMAS.find((s) => s.name === "generate_image");
  assert.ok(schema, "generate_image schema must exist in GARUDA_TOOL_SCHEMAS");
  assert.deepStrictEqual(schema.parameters.required, ["prompt"]);

  const { validateImageMagicBytes } = require(path.join(process.cwd(), "src", "services", "imageGenerationRouter"));
  const fakeErrorPayload = Buffer.from(JSON.stringify({
    error: "Model black-forest-labs/FLUX.1-schnell is currently loading or unavailable",
    estimated_time: 20.5,
    padding: "x".repeat(210)
  }), "utf8");
  assert.ok(fakeErrorPayload.length > 250 && fakeErrorPayload.length < 400);

  const jpegCheck = validateImageMagicBytes(fakeErrorPayload, "image/jpeg");
  assert.strictEqual(jpegCheck.ok, false, "Must reject JSON error payload masquerading as JPEG");
  assert.ok(jpegCheck.reason.includes("JSON error payload"));

  const pngCheck = validateImageMagicBytes(Buffer.from("<html><body>502 Bad Gateway</body></html>", "utf8"), "image/png");
  assert.strictEqual(pngCheck.ok, false, "Must reject HTML error page masquerading as PNG");

  const validJpeg = validateImageMagicBytes(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), "image/jpeg");
  assert.strictEqual(validJpeg.ok, true);

  const validPng = validateImageMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), "image/png");
  assert.strictEqual(validPng.ok, true);

  const emptyMimeTextErr = validateImageMagicBytes(Buffer.from("403 Forbidden", "utf8"), "");
  assert.strictEqual(emptyMimeTextErr.ok, false, "Must reject plain text error when mimeType is empty");

  const emptyMimeXmlErr = validateImageMagicBytes(Buffer.from('<?xml version="1.0"?><Error>AccessDenied</Error>', "utf8"), "");
  assert.strictEqual(emptyMimeXmlErr.ok, false, "Must reject XML error when mimeType is empty");

  const charsetBadPng = validateImageMagicBytes(Buffer.from("not-a-png", "utf8"), "image/png; charset=utf-8");
  assert.strictEqual(charsetBadPng.ok, false, "Must strip charset parameter and reject invalid PNG bytes");

  assert.strictEqual(ModelRouter.isTransientError(new Error("NVIDIA_HTTP_410: Gone timeout")), false, "HTTP 410 must never be treated as transient");
});

testAsync("executeSingleTool generate_image rejects fake error JPEG on disk and succeeds on valid PNG", async () => {
  const tmpFakeJpg = path.join(os.tmpdir(), `garuda_fake_err_${Date.now()}.jpg`);
  const tmpValidPng = path.join(os.tmpdir(), `garuda_valid_${Date.now()}.png`);
  try {
    fs.writeFileSync(tmpFakeJpg, JSON.stringify({ error: "fake 329-byte error payload", pad: "a".repeat(280) }), "utf8");
    const badRes = await executeSingleTool(
      "generate_image",
      { prompt: "test fake jpg" },
      {
        imageGenerationRouter: {
          routeGeneration: async () => ({
            success: true,
            asset: {
              filePath: tmpFakeJpg,
              mimeType: "image/jpeg",
              provider: "huggingface_diffusers",
              classification: "REAL_AI_IMAGE",
              assetHash: "abc"
            }
          })
        }
      }
    );
    assert.ok(badRes.includes("magic-byte check rejected"), `Expected magic-byte rejection, got:\n${badRes}`);
    assert.strictEqual(fs.existsSync(tmpFakeJpg), false, "Fake error JPEG must be deleted on rejection");

    const pngBytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=", "base64");
    fs.writeFileSync(tmpValidPng, pngBytes);
    const okRes = await executeSingleTool(
      "generate_image",
      { prompt: "test valid png" },
      {
        imageGenerationRouter: {
          routeGeneration: async () => ({
            success: true,
            asset: {
              filePath: tmpValidPng,
              mimeType: "image/png",
              provider: "gemini_imagen",
              model: "gemini-2.5-flash-image",
              classification: "REAL_AI_IMAGE",
              assetHash: "def123"
            }
          })
        }
      }
    );
    assert.ok(okRes.includes("Magic-Byte Verified"), `Expected verified image output, got:\n${okRes}`);
    assert.ok(okRes.includes("image/png (png)"));
  } finally {
    try { if (fs.existsSync(tmpFakeJpg)) fs.unlinkSync(tmpFakeJpg); } catch (_) {}
    try { if (fs.existsSync(tmpValidPng)) fs.unlinkSync(tmpValidPng); } catch (_) {}
  }
});

testAsync("ModelRouter handles cerebras HTTP 402 and NVIDIA HTTP 410 cleanly without tripping broken fallbacks", async () => {
  const router = new ModelRouter({ offlineMode: false, strictLive: true, circuitBreakerTtlMs: 50 });
  router.adapters.clear();
  const attempted = [];

  router.registerAdapter("cerebras", {
    name: "Mock Cerebras",
    isAvailable: () => true,
    execute: async ({ context }) => {
      attempted.push(`cerebras:${context.modelOverride}`);
      throw new Error("CEREBRAS_HTTP_402: Payment Required");
    }
  });
  router.registerAdapter("nvidia", {
    name: "Mock NVIDIA",
    isAvailable: () => true,
    execute: async ({ context }) => {
      attempted.push(`nvidia:${context.modelOverride}`);
      if (context.modelOverride === "nvidia/nemotron-3-ultra-550b-a55b") {
        throw new Error("NVIDIA_HTTP_410: Gone");
      }
      return { provider: "nvidia", model: context.modelOverride, content: "NVIDIA_OK", tokensUsed: 12, costEstimateUSD: 0 };
    }
  });

  const res = await router.routeAndExecute({
    taskType: "ARCHITECTURAL_REASONING",
    preferredProvider: "cerebras",
    prompt: "test 402 and 410"
  });
  assert.strictEqual(res.content, "NVIDIA_OK");
  assert.strictEqual(router._isCircuitOpen("cerebras"), true, "Cerebras 402 must trip circuit breaker");
  assert.strictEqual(attempted.filter((a) => a.startsWith("cerebras:")).length, 1, "Cerebras 402 must break provider immediately without retrying fallback models");
  assert.deepStrictEqual(
    attempted.filter((a) => a.startsWith("nvidia:")),
    ["nvidia:nvidia/nemotron-3-ultra-550b-a55b", "nvidia:qwen/qwen4-35b-a3b"]
  );
});

testAsync("callAgentLLM routes reasoning tasks to ARCHITECTURAL_REASONING and injects workspace context", async () => {
  let capturedArgs = null;
  const mockRouter = {
    routeAndExecute: async (args) => {
      capturedArgs = args;
      return {
        provider: "gemini",
        model: "gemini-2.5-pro",
        content: "Reasoning OK",
        toolCalls: [],
        finishReason: "stop",
        isMockFallback: false
      };
    }
  };
  const res = await callAgentLLM(
    [{ role: "user", content: "Design a resilient payment architecture and fix bug in ModelRouter" }],
    { router: mockRouter }
  );
  assert.ok(res && res.content === "Reasoning OK");
  assert.strictEqual(capturedArgs.taskType, "ARCHITECTURAL_REASONING");
  assert.ok(capturedArgs.context.systemPrompt.includes("WORKSPACE CAPABILITY & MEMORY CONTEXT") || capturedArgs.context.systemPrompt.includes("RECENT GARUDA LESSONS"));
});

(async () => {
  for (const item of asyncQueue) {
    try {
      await item.fn();
      console.log(`  ✔ ok  ${item.name}`);
      passed++;
    } catch (err) {
      console.error(`  ✖ FAIL ${item.name}:`, err.message);
      failed++;
    }
  }

  console.log(`\n=== Summary ===`);
  console.log(`  passed: ${passed}`);
  console.log(`  failed: ${failed}`);
  console.log(`  total:  ${passed + failed}\n`);

  if (failed > 0) process.exit(1);
})();
