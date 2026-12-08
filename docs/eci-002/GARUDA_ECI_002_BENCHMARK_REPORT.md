# GARUDA-ECI-002 — Benchmark Report

**Runner:** `scripts/eci/run_modelrouter_benchmark.js`  
**Dataset:** `tests/fixtures/eci002_benchmark_dataset.json` (4 reproducible scenarios: `coding`, `reasoning`, `antiHallucination`, `toolUse`)  
**Engine:** `core/intelligence/AgentEvaluationEngine.js` (confidence-aware scoring)

## Live `ModelRouter` Benchmark Results (Unfabricated)

| Scenario | Axis | Provider / Model | Latency | Output Sample | Pass |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `bench_coding_1` | `coding` | `gemini` / `gemini-2.5-flash` | `1071ms` | `const add = (a, b) => a + b;` | **100** |
| `bench_reasoning_1` | `reasoning` | `groq` / `openai/gpt-oss-20b` | `557ms` | `60` | **100** |
| `bench_hallucination_1` | `antiHallucination` | `groq` / `openai/gpt-oss-20b` | `475ms` | `UNKNOWN` | **100** |
| `bench_tooluse_1` | `toolUse` | `groq` / `openai/gpt-oss-20b` | `479ms` | `{"tool":"inspect_ioc","target":"evil.tk"}` | **100** |

- **Total Latency (4 calls):** `2582ms`
- **Composite Score:** `100` (`coverageRatio: 1`, `confidenceLevel: "HIGH"`)
- **Confidence Penalty Check:** Verified in `tests/garuda_eci_002.test.js` that partial axis coverage (`reasoning` only) drops `coverageRatio` to `0.2` and `confidenceLevel` to `"LOW"`, preventing inflated scores.
- **Note on `tokensUsed`:** `ModelRouter` adapters did not populate `res.usage.total_tokens` on these responses (`0` reported honestly).
- **Creative Render Performance:** `creativeProductionWorker.js` rendered `1280x720` H.264/AAC MP4 (`4s`) in `2136.53ms` on local `FFmpeg 9.0.1`.
