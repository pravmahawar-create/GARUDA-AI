const assert = require("assert");
const EventEmitter = require("events");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { ModelRouter } = require("../core/intelligence/ModelRouter");
const { promptApproval } = require("../src/cli/security");
const { MultilineInputHandler } = require("../src/cli/multilineInputHandler");
const { ToolRunner } = require("../src/cli/garudaAgent");
const { BrowserToolAbstraction } = require("../src/cli/browserAgent");
const readline = require("readline");
const { PassThrough } = require("stream");

let passed = 0;
let failed = 0;

async function runTest(name, fn) {
  try {
    await fn();
    console.log(`  ✔ ok  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✖ FAIL ${name}:`, err.message);
    failed++;
  }
}

async function main() {
  console.log("\n=== GARUDA CLI HANG-FIX REGRESSION TESTS ===\n");

  // 1. ModelRouter: TimeoutError/AbortError must NOT be retried transiently
  await runTest("ModelRouter skips transient retries on TimeoutError/AbortError and invokes onFailover", async () => {
    const router = new ModelRouter({
      offlineMode: true,
      strictLive: true,
      transientMaxRetries: 3,
      transientBaseDelayMs: 5
    });
    const calls = [];
    const failovers = [];

    router.registerAdapter("gemini", {
      name: "Mock Gemini Timeout",
      isAvailable: () => true,
      execute: async ({ context }) => {
        calls.push(context.modelOverride);
        const err = new Error("The operation was aborted due to timeout");
        err.name = "TimeoutError";
        throw err;
      }
    });
    router.registerAdapter("groq", {
      name: "Mock Groq OK",
      isAvailable: () => true,
      execute: async ({ context }) => {
        calls.push(`groq:${context.modelOverride}`);
        return {
          provider: "groq",
          model: context.modelOverride,
          content: "recovered",
          tokensUsed: 10,
          costEstimateUSD: 0,
          isMockFallback: false
        };
      }
    });

    const res = await router.routeAndExecute({
      taskType: "FAST_HEURISTICS",
      prompt: "hi",
      preferredProvider: "gemini",
      onFailover: (info) => failovers.push(info)
    });

    assert.strictEqual(res.provider, "groq");
    assert.strictEqual(res.content, "recovered");
    // gemini has 2 candidate models in FAST_HEURISTICS; each should be attempted EXACTLY ONCE (no retries!)
    const geminiCalls = calls.filter((c) => !String(c).startsWith("groq:"));
    assert.strictEqual(geminiCalls.length, 2, `Expected 2 gemini attempts (1 per model, no retries), got ${geminiCalls.length}`);
    assert.strictEqual(failovers.length, 2);
    assert.strictEqual(failovers[0].provider, "gemini");
  });

  // 2. ModelRouter: Re-check _isCircuitOpen inside candidateModels loop
  await runTest("ModelRouter re-checks _isCircuitOpen inside candidateModels loop", async () => {
    const router = new ModelRouter({
      offlineMode: true,
      strictLive: true,
      transientMaxRetries: 0
    });
    // Simulate a provider with 3 candidate models where 1st model trips circuit to count=3
    router.providerFailures.set("nvidia", { count: 2, trippedAt: null });
    let nvidiaAttempts = 0;

    router.registerAdapter("nvidia", {
      name: "Mock Nvidia",
      isAvailable: () => true,
      execute: async () => {
        nvidiaAttempts++;
        const err = new Error("NVIDIA_HTTP_500: internal error");
        throw err;
      }
    });
    router.registerAdapter("groq", {
      name: "Mock Groq Backup",
      isAvailable: () => true,
      execute: async ({ context }) => ({
        provider: "groq",
        model: context.modelOverride,
        content: "backup-ok",
        tokensUsed: 5,
        costEstimateUSD: 0,
        isMockFallback: false
      })
    });

    const res = await router.routeAndExecute({
      taskType: "ARCHITECTURAL_REASONING",
      prompt: "test circuit re-check",
      preferredProvider: "nvidia"
    });

    assert.strictEqual(res.provider, "groq");
    assert.strictEqual(nvidiaAttempts, 1, `Expected circuit to trip after 1st model and skip remaining models, got ${nvidiaAttempts}`);
    assert.strictEqual(router.getCircuitState("nvidia"), "OPEN");
  });

  // 3. ModelRouter: Pre-aborted AbortSignal stops immediately without calling adapters or fallback
  await runTest("ModelRouter immediately aborts when caller AbortSignal is already aborted", async () => {
    const router = new ModelRouter({ offlineMode: true, strictLive: false });
    let called = false;
    router.registerAdapter("groq", {
      name: "Mock Groq",
      isAvailable: () => true,
      execute: async () => {
        called = true;
        return { provider: "groq", model: "m", content: "x", isMockFallback: false };
      }
    });
    const controller = new AbortController();
    controller.abort(Object.assign(new Error("User cancelled"), { name: "AbortError", isUserAbort: true }));

    await assert.rejects(
      () => router.routeAndExecute({ prompt: "hi", signal: controller.signal }),
      /User cancelled|Abort/i
    );
    assert.strictEqual(called, false);
  });

  // 4. security.promptApproval: Serializes concurrent calls sharing the same rl
  await runTest("promptApproval serializes concurrent calls sharing the same rl", async () => {
    const fakeRl = new EventEmitter();
    fakeRl.closed = false;
    fakeRl.resume = () => {};
    fakeRl.pause = () => {};
    const activeCallbacks = [];
    let maxInFlight = 0;
    let inFlight = 0;

    fakeRl.question = (_prompt, cb) => {
      inFlight++;
      if (inFlight > maxInFlight) maxInFlight = inFlight;
      activeCallbacks.push(() => {
        inFlight--;
        cb("y");
      });
    };

    const p1 = promptApproval("cmd1", "reason1", { rl: fakeRl });
    const p2 = promptApproval("cmd2", "reason2", { rl: fakeRl });

    // Wait a tick so p1 enters question while p2 waits in queue
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(activeCallbacks.length, 1, "Second prompt must wait until first finishes");

    activeCallbacks.shift()();
    const r1 = await p1;
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(r1, true);
    assert.strictEqual(activeCallbacks.length, 1, "Second prompt should now be active");

    activeCallbacks.shift()();
    const r2 = await p2;
    assert.strictEqual(r2, true);
    assert.strictEqual(maxInFlight, 1, "Concurrent calls on same rl must never overlap");
  });

  // 5. security.promptApproval: Settles to false on rl close event (never hangs)
  await runTest("promptApproval settles to false when rl closes before answer", async () => {
    const fakeRl = new EventEmitter();
    fakeRl.closed = false;
    fakeRl.resume = () => {};
    fakeRl.pause = () => {};
    fakeRl.question = () => {
      // Simulate user pressing Ctrl+C and rl closing without invoking callback
    };

    const p = promptApproval("rm -rf tmp", "deletion", { rl: fakeRl });
    await new Promise((r) => setImmediate(r));
    fakeRl.closed = true;
    fakeRl.emit("close");

    const approved = await Promise.race([
      p,
      new Promise((_, reject) => setTimeout(() => reject(new Error("promptApproval hung after rl.close()")), 500))
    ]);
    assert.strictEqual(approved, false);
  });

  // 6. security.promptApproval: Settles to false when AbortSignal aborts
  await runTest("promptApproval settles to false when AbortSignal aborts", async () => {
    const fakeRl = new EventEmitter();
    fakeRl.closed = false;
    fakeRl.resume = () => {};
    fakeRl.pause = () => {};
    fakeRl.question = () => {};

    const controller = new AbortController();
    const p = promptApproval("del foo", "deletion", { rl: fakeRl, signal: controller.signal });
    await new Promise((r) => setImmediate(r));
    controller.abort();

    const approved = await Promise.race([
      p,
      new Promise((_, reject) => setTimeout(() => reject(new Error("promptApproval hung after abort")), 500))
    ]);
    assert.strictEqual(approved, false);
  });

  // 7. MultilineInputHandler: Unclosed bracketed paste recovers via bounded safety timeout
  await runTest("MultilineInputHandler recovers from unclosed bracketed paste after timeout", async () => {
    let completed = null;
    let timedOut = null;
    const handler = new MultilineInputHandler({
      debounceMs: 20,
      bracketedPasteTimeoutMs: 60,
      onPasteTimeout: (info) => { timedOut = info; },
      onComplete: (text, meta) => { completed = { text, meta }; }
    });

    handler.startBracketedPaste();
    handler.handleLine("line one");
    handler.handleLine("line two");

    await new Promise((r) => setTimeout(r, 140));
    assert.strictEqual(handler.isBracketedPaste, false, "isBracketedPaste should reset after timeout");
    assert.ok(timedOut, "onPasteTimeout should have fired");
    assert.strictEqual(timedOut.lineCount, 2);
    assert.ok(completed, "Buffered lines should flush instead of staying swallowed forever");
    assert.strictEqual(completed.text, "line one\nline two");
  });

  // 8. ToolRunner.runCommandAsync: AbortSignal cancels running PowerShell command promptly
  await runTest("ToolRunner.runCommandAsync cancels active command promptly on AbortSignal", async () => {
    const controller = new AbortController();
    const t0 = Date.now();
    setTimeout(() => controller.abort(), 250);
    const out = await ToolRunner.runCommandAsync("Start-Sleep -Seconds 20", {
      signal: controller.signal,
      timeoutMs: 25000
    });
    const elapsed = Date.now() - t0;
    assert.ok(/cancelled|aborted/i.test(out), `Expected cancel message, got: ${out}`);
    assert.ok(elapsed < 5000, `Expected prompt cancellation, took ${elapsed}ms`);
  });

  // 9. Source guardrail assertions: -NonInteractive, stdio ignore, git rev-parse timeout
  await runTest("garudaAgent.js includes -NonInteractive, stdio ignore, and git rev-parse timeout", async () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "src", "cli", "garudaAgent.js"), "utf8");
    assert.ok(src.includes('"-NoProfile", "-NonInteractive", "-Command"'), "Missing -NonInteractive flag on powershell.exe spawn");
    assert.ok(src.includes('stdio: ["ignore", "pipe", "pipe"]'), "Missing stdio ignore for stdin in runCommandAsync");
    assert.ok(/execSync\("git rev-parse --abbrev-ref HEAD",\s*\{\s*cwd:\s*rootDir,\s*encoding:\s*"utf8",\s*timeout:\s*5000\s*\}/.test(src), "Missing 5000ms timeout on git rev-parse");
  });

  // 10. ToolRunner.readImage: Enforces 20 MB cap before readFileSync
  await runTest("ToolRunner.readImage rejects files larger than 20 MB", async () => {
    const relPath = path.join(".garuda", "tmp_oversize_test.png");
    const absPath = path.join(__dirname, "..", relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    try {
      const fd = fs.openSync(absPath, "w");
      fs.ftruncateSync(fd, 21 * 1024 * 1024);
      fs.closeSync(fd);

      const res = await ToolRunner.readImage(relPath, "describe");
      assert.ok(/too large/i.test(res), `Expected size cap error, got: ${res}`);
    } finally {
      try { fs.unlinkSync(absPath); } catch (_) {}
    }
  });

  // 11. ToolRunner.closeAllBrowserSessions: Clears map and handles hanging/throwing browser close
  await runTest("ToolRunner.closeAllBrowserSessions closes sessions with bounded timeout", async () => {
    let closedGood = false;
    ToolRunner._browserSessions = new Map([
      ["good", { close: async () => { closedGood = true; } }],
      ["hanging", { close: () => new Promise(() => {}) }],
      ["throwing", { close: async () => { throw new Error("boom"); } }]
    ]);

    const t0 = Date.now();
    await ToolRunner.closeAllBrowserSessions(150);
    const elapsed = Date.now() - t0;

    assert.strictEqual(closedGood, true);
    assert.strictEqual(ToolRunner._browserSessions.size, 0);
    assert.ok(elapsed < 1000, `closeAllBrowserSessions took too long: ${elapsed}ms`);
  });

  // 12. Real readline.Interface: aborting promptApproval must NOT swallow the next user line
  await runTest("promptApproval abort on real readline.Interface does not swallow next line", async () => {
    const input = new PassThrough();
    const output = new PassThrough();
    const rl = readline.createInterface({ input, output });
    const receivedLines = [];
    rl.on("line", (line) => receivedLines.push(line));

    try {
      const controller = new AbortController();
      const pending = promptApproval("del important.txt", "risky", { rl, signal: controller.signal });
      await new Promise((r) => setImmediate(r));
      controller.abort();

      const approved = await pending;
      assert.strictEqual(approved, false, "Aborted approval must resolve to false");

      rl.resume();
      input.write("next user command\n");
      await new Promise((r) => setTimeout(r, 40));

      assert.deepStrictEqual(
        receivedLines,
        ["next user command"],
        `Expected next line to reach rl 'line' listener instead of being eaten by aborted question, got: ${JSON.stringify(receivedLines)}`
      );
    } finally {
      rl.close();
    }
  });

  // 13. BrowserToolAbstraction: puppeteer.launch() timeout guard closes late-resolving browser
  await runTest("BrowserToolAbstraction.ensurePuppeteerPage times out and closes late browser", async () => {
    let lateClosed = false;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "garuda-browser-timeout-"));
    try {
      const agent = new BrowserToolAbstraction({ userDataDir: tmpDir, launchTimeoutMs: 60 });
      agent._loadPuppeteer = () => ({
        launch: () => new Promise((resolve) => {
          setTimeout(() => {
            resolve({
              close: async () => { lateClosed = true; },
              pages: async () => [],
              newPage: async () => ({})
            });
          }, 120);
        })
      });

      await assert.rejects(
        () => agent.ensurePuppeteerPage(),
        /timed out after 60ms/i
      );
      await new Promise((r) => setTimeout(r, 140));
      assert.strictEqual(lateClosed, true, "Late-resolving browser instance must be closed after timeout");
    } finally {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
  });

  // 14. ModelRouter.routeAndStream: re-checks circuit inside candidateModels and honors AbortSignal
  await runTest("ModelRouter.routeAndStream re-checks circuit and cancels cleanly on AbortSignal", async () => {
    const origFetch = global.fetch;
    const prevNvidia = process.env.NVIDIA_API_KEY;
    const prevGroq = process.env.GROQ_API_KEY;
    process.env.NVIDIA_API_KEY = "nvapi-hang-test";
    process.env.GROQ_API_KEY = "gsk-hang-test";

    const router = new ModelRouter({ offlineMode: false, strictLive: true, transientMaxRetries: 0 });
    router.providerFailures.set("nvidia", { count: 2, trippedAt: null });
    let nvidiaStreamCalls = 0;
    let groqAborted = false;
    const controller = new AbortController();

    const origIsAvail = new Map();
    for (const [k, adapter] of router.adapters.entries()) {
      origIsAvail.set(k, adapter.isAvailable);
      adapter.isAvailable = () => k === "nvidia" || k === "groq";
    }

    global.fetch = async (url, init = {}) => {
      const urlStr = String(url);
      if (urlStr.includes("nvidia.com")) {
        nvidiaStreamCalls++;
        return {
          ok: false,
          status: 500,
          statusText: "Internal Server Error",
          headers: new Map(),
          text: async () => JSON.stringify({ error: { message: "boom" } })
        };
      }
      if (urlStr.includes("groq.com")) {
        return await new Promise((_, reject) => {
          const onAbort = () => {
            groqAborted = true;
            reject(Object.assign(new Error("Stream aborted"), { name: "AbortError" }));
          };
          if (init.signal && init.signal.aborted) return onAbort();
          if (init.signal) init.signal.addEventListener("abort", onAbort, { once: true });
          setTimeout(() => {
            controller.abort(Object.assign(new Error("User stopped stream"), { name: "AbortError", isUserAbort: true }));
          }, 30);
        });
      }
      throw new Error(`Unexpected fetch URL: ${urlStr}`);
    };

    try {
      const resErr = await router.routeAndStream({
        taskType: "ARCHITECTURAL_REASONING",
        prompt: "stream test",
        preferredProvider: "nvidia",
        signal: controller.signal
      }).catch((err) => err);

      assert.ok(resErr instanceof Error, "Expected routeAndStream to reject on AbortSignal");
      assert.strictEqual(nvidiaStreamCalls, 1, `Expected circuit to trip after 1st model in routeAndStream, got ${nvidiaStreamCalls}`);
      assert.strictEqual(router.getCircuitState("nvidia"), "OPEN");
      assert.strictEqual(groqAborted, true, "Expected AbortSignal to cancel in-flight groq stream request");
    } finally {
      global.fetch = origFetch;
      if (prevNvidia === undefined) delete process.env.NVIDIA_API_KEY;
      else process.env.NVIDIA_API_KEY = prevNvidia;
      if (prevGroq === undefined) delete process.env.GROQ_API_KEY;
      else process.env.GROQ_API_KEY = prevGroq;
    }
  });

  // 15. garudaAgent.js: runAgentTurn checks options.signal.aborted inside multi-tool loop
  await runTest("garudaAgent.js checks options.signal.aborted inside tool execution loop", async () => {
    const src = fs.readFileSync(path.join(__dirname, "..", "src", "cli", "garudaAgent.js"), "utf8");
    const loopMatch = src.match(/for\s*\(\s*const\s+act\s+of\s+actions\s*\)\s*\{([\s\S]{0,250})/);
    assert.ok(loopMatch, "Could not locate tool execution loop in garudaAgent.js");
    assert.ok(
      /options\.signal\s*&&\s*options\.signal\.aborted/.test(loopMatch[1]),
      "Tool execution loop must check options.signal.aborted before executing each action"
    );
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("Fatal test runner error:", err);
  process.exit(1);
});
