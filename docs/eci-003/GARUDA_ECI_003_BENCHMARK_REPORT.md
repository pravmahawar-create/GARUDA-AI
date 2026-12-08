# GARUDA-ECI-003 — 8-Scenario Realistic Benchmark Report

**Runner:** `scripts/eci/run_eci003_benchmark.js`  
**Dataset:** `tests/fixtures/eci003_benchmark_dataset.json` (7 live LLM scenarios + 1 `failureTimeout` scenario = 8 total)

## 1. Head-to-Head Provider Comparison (Same 7 Scenarios)

| Metric | Groq (`qwen/qwen3.8-27b` + `openai/gpt-oss-20b`) | Gemini (`gemini-2.5-flash` + `gemini-3.5-flash-lite`) |
| :--- | :--- | :--- |
| **Pass Rate** | **7 / 7 (100.0%)** | **5 / 7 (71.4%)** |
| **Avg Latency** | **330 ms** | **832 ms** |
| **Token Usage Available** | **7 / 7** | **7 / 7** |
| **Total Tokens Consumed** | `856` | `307` |

## 2. Scenario-by-Scenario Breakdown & Honest Failure Analysis
- **Groq:** Passed `coding` (`321ms`, `59` tok), `reasoning` (`158ms`, `155` tok), `antiHallucination` (`155ms`, `124` tok), `toolUse` (`266ms`, `127` tok), `hindiInstruction` (`573ms`, `157` tok), `structuredJson` (`372ms`, `113` tok), `contextRetention` (`466ms`, `121` tok).
- **Gemini:** Passed `reasoning` (`530ms`), `antiHallucination` (`875ms`), `hindiInstruction` (`888ms`), `structuredJson` (`969ms`), `contextRetention` (`953ms`).
  - Failed `eci3_coding` regex: returned semantically valid ternary `const clamp01 = x => x < 0 ? 0 : x > 1 ? 1 : x;` (`PATTERN_MISMATCH` because regex expected `Math.min/max`).
  - Failed `eci3_tooluse` regex: returned valid pretty-printed JSON with newlines, which failed single-line `.*` regex.
- **Scenario 8 (`eci3_failure_timeout`):** Simulated `TIMEOUT_SIMULATED` on primary -> fell back cleanly to `local_inference` (`fallbackUsed: true`, `primaryError: "TIMEOUT_SIMULATED"`, `usageAvailable: false`).

## 3. Sample Size & Confidence Limitations
- `N = 1` run per scenario per provider (`7` scenarios). Results reflect single-shot determinism and strict regex grading, not multi-run statistical variance.
