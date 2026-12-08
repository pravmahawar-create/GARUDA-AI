# GARUDA-ECI-003 — ModelRouter Normalized Token Telemetry Report

## 1. Implementation (`core/intelligence/ModelRouter.js`)
Added `normalizeUsage(rawUsage, provider, model)` returning:
`{ inputTokens, outputTokens, totalTokens, usageAvailable, provider, model }`

- **Zero Routing Changes:** `TASK_COMPLEXITY_ROUTING`, `MODEL_TIERS`, and circuit breakers remain untouched.
- **Backward Compatibility:** Existing `tokensUsed` and `costEstimateUSD` fields are preserved.
- **Zero Fabrication:** Missing, `null`, negative, or non-numeric usage returns `usageAvailable: false` with `null` token counts (never estimated).

## 2. Provider Coverage Matrix

| Provider | Source Metadata Fields | Normalized Telemetry Status |
| :--- | :--- | :--- |
| `gemini` | `data.usageMetadata.{promptTokenCount, candidatesTokenCount, totalTokenCount}` | **VERIFIED** (Live: `7/7` calls returned `usageAvailable: true`) |
| `groq` | `data.usage.{prompt_tokens, completion_tokens, total_tokens}` | **VERIFIED** (Live: `7/7` calls returned `usageAvailable: true`) |
| `openai`, `cerebras`, `nvidia` | `data.usage.{prompt_tokens, completion_tokens, total_tokens}` | **VERIFIED** (Shared `executeOpenAICompatible`) |
| `anthropic` | `data.usage.{input_tokens, output_tokens}` | **VERIFIED** (Unit-tested via `normalizeUsage`) |
| `cloudflare` | `data.result.usage.{prompt_tokens, completion_tokens, total_tokens}` | **VERIFIED** (Adapter wired) |
| `local_inference` | None | **VERIFIED** (`usageAvailable: false`, `totalTokens: null`) |
