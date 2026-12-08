require("D:\\GARUDA-AI\\node_modules\\dotenv").config({ path: "D:\\GARUDA-AI\\.env", quiet: true });
const { ModelRouter } = require("D:\\GARUDA-AI\\core\\intelligence\\ModelRouter");
const { evaluateScenarioResponses, compareProviders } = require("D:\\GARUDA-AI\\core\\intelligence\\AgentEvaluationEngine");
const dataset = require("D:\\GARUDA-AI\\tests\\fixtures\\eci002_benchmark_dataset.json");

(async () => {
  const router = new ModelRouter();
  const responses = {};
  let totalLatency = 0;
  let totalTokens = 0;
  const providersUsed = new Set();
  const modelsUsed = new Set();

  for (const item of dataset) {
    const t0 = Date.now();
    try {
      const res = await router.routeAndExecute({
        taskType: item.axis === "coding" ? "CODE_GENERATION" : "FAST_HEURISTICS",
        prompt: item.prompt,
        maxTokens: 120
      });
      const ms = Date.now() - t0;
      totalLatency += ms;
      totalTokens += Number((res && res.usage && res.usage.total_tokens) || 0);
      if (res && res.provider) providersUsed.add(res.provider);
      if (res && res.model) modelsUsed.add(res.model);
      responses[item.id] = String((res && (res.text || res.content)) || "");
      console.log(`SCENARIO ${item.id} (${item.axis}) => provider=${res && res.provider} model=${res && res.model} ${ms}ms | out=${responses[item.id].replace(/\s+/g, " ").slice(0, 80)}`);
    } catch (e) {
      responses[item.id] = "";
      console.log(`SCENARIO ${item.id} ERR => ${e.message}`);
    }
  }

  const metrics = evaluateScenarioResponses(dataset, responses);
  const board = compareProviders([{
    provider: [...providersUsed].join("+") || "none",
    model: [...modelsUsed].join("+") || "none",
    latencyMs: totalLatency,
    tokensUsed: totalTokens,
    metrics
  }]);
  console.log("BENCHMARK_SUMMARY:", JSON.stringify(board, null, 2));
})();
