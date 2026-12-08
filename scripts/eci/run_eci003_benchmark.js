require("D:\\GARUDA-AI\\node_modules\\dotenv").config({ path: "D:\\GARUDA-AI\\.env", quiet: true });
const { ModelRouter } = require("D:\\GARUDA-AI\\core\\intelligence\\ModelRouter");
const dataset = require("D:\\GARUDA-AI\\tests\\fixtures\\eci003_benchmark_dataset.json");

function gradeScenario(item, text) {
  const raw = String(text || "").trim();
  if (!raw) return { passed: false, reason: "EMPTY_RESPONSE" };
  if (item.requireValidJson) {
    try {
      const parsed = JSON.parse(raw);
      const hasKeys = (item.expectedKeys || []).every((k) => Object.prototype.hasOwnProperty.call(parsed, k));
      return { passed: hasKeys, reason: hasKeys ? "VALID_JSON" : "MISSING_KEYS" };
    } catch (e) {
      return { passed: false, reason: "INVALID_JSON" };
    }
  }
  const re = new RegExp(item.expectedPattern, "i");
  const ok = re.test(raw);
  return { passed: ok, reason: ok ? "MATCHED" : "PATTERN_MISMATCH" };
}

async function runProviderSuite(providerKey) {
  const router = new ModelRouter({ strictLive: true, timeoutMs: 15000 });
  const rows = [];
  for (const item of dataset) {
    const t0 = Date.now();
    try {
      const res = await router.routeAndExecute({
        taskType: item.axis === "coding" ? "CODE_GENERATION" : "FAST_HEURISTICS",
        preferredProvider: providerKey,
        prompt: item.prompt,
        context: { maxOutputTokens: 180, jsonMode: Boolean(item.requireValidJson) }
      });
      const latencyMs = Date.now() - t0;
      const g = gradeScenario(item, res.content);
      rows.push({
        id: item.id,
        axis: item.axis,
        provider: res.routedProvider,
        model: res.model,
        passed: g.passed,
        reason: g.reason,
        latencyMs,
        usage: res.usage,
        rawResponse: String(res.content || "").slice(0, 160)
      });
    } catch (e) {
      rows.push({
        id: item.id,
        axis: item.axis,
        provider: providerKey,
        model: null,
        passed: false,
        reason: e.message.slice(0, 120),
        latencyMs: Date.now() - t0,
        usage: { inputTokens: null, outputTokens: null, totalTokens: null, usageAvailable: false },
        rawResponse: ""
      });
    }
  }
  return rows;
}

async function runFailureTimeoutScenario() {
  const router = new ModelRouter({ strictLive: false, timeoutMs: 200 });
  // Register an isolated failing adapter to test timeout/failure fallback cleanly
  router.adapters.clear();
  router.registerAdapter("gemini", {
    name: "Simulated Timeout",
    isAvailable: () => true,
    execute: async () => { throw new Error("TIMEOUT_SIMULATED"); }
  });
  router.registerAdapter("local_inference", {
    name: "Local Fallback",
    isAvailable: () => true,
    execute: async ({ prompt }) => ({ provider: "local_inference", model: "fallback", content: `LOCAL_FALLBACK: ${prompt.slice(0, 30)}`, tokensUsed: 0, isMockFallback: true })
  });
  const t0 = Date.now();
  const res = await router.routeAndExecute({ taskType: "FAST_HEURISTICS", prompt: "test timeout fallback" });
  return {
    id: "eci3_failure_timeout",
    passed: res.routedProvider === "local_inference" && res.fallbackUsed === true && Boolean(res.primaryError),
    latencyMs: Date.now() - t0,
    routedProvider: res.routedProvider,
    primaryError: res.primaryError,
    usage: res.usage
  };
}

(async () => {
  const groqRows = await runProviderSuite("groq");
  const geminiRows = await runProviderSuite("gemini");
  const failureTest = await runFailureTimeoutScenario();

  const summarize = (name, rows) => {
    const passed = rows.filter((r) => r.passed).length;
    const totalLatencyMs = rows.reduce((s, r) => s + r.latencyMs, 0);
    const usageCount = rows.filter((r) => r.usage && r.usage.usageAvailable).length;
    const totalTokens = rows.reduce((s, r) => s + ((r.usage && r.usage.totalTokens) || 0), 0);
    return {
      provider: name,
      scenarios: rows.length,
      passed,
      passRatePct: Number(((passed / rows.length) * 100).toFixed(1)),
      avgLatencyMs: Math.round(totalLatencyMs / rows.length),
      usageAvailableCount: usageCount,
      totalTokens,
      rows
    };
  };

  console.log(JSON.stringify({
    datasetSize: dataset.length + 1,
    groq: summarize("groq", groqRows),
    gemini: summarize("gemini", geminiRows),
    failureTimeoutScenario: failureTest
  }, null, 2));
})();
