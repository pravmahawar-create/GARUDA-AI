# GARUDA-ECI-002 — FINAL EVIDENCE AUDIT

**Audit Date:** `2026-12-08`  
**Workspace:** `D:\GARUDA-AI`  
**Policy:** Zero production code modifications, zero paid APIs, zero commits/pushes/deployments, zero fabricated results.

---

## 1. EN / HI Transcription Outputs vs Source Audio
- **English (`tests/fixtures/meeting_en.mp3`, `12.46s`):** — **Status: `VERIFIED`**
  - *Source:* `"Client requirement is a twenty four seven WhatsApp booking bot. We approved a budget of fifty thousand rupees. Action item: deliver the prototype by Friday."`
  - *Whisper (`tiny`, `en`, prob `1.0`):* `"Client requirement is a 24-7 WhatsApp booking bot. We approved a budget of 50,000 rupees. Action item deliver the prototype by Friday."`
  - *Extracted:* `decisions`: `["We approved a budget of 50,000 rupees."]`, `actionItems`: `["Action item deliver the prototype by Friday."]`, `clientRequirements`: `2` items. `knowledgeSha256`: `690cb1da945e3b0f80c3a23c150ee075d79e65afdc0c701d74f0a4b17ea05ad0`.
- **Hindi/Hinglish (`tests/fixtures/meeting_hi.mp3`, `11.86s`):** — **Status: `PARTIAL`**
  - *Source:* `"Client ko ek WhatsApp booking website chahiye. Humne budget fifty thousand approved kiya hai. Action item: Friday tak demo bhejna hai."`
  - *Whisper (`tiny`, `hi`, prob `1.0`):* `"client co 1 WhatsApp booking website chehi wemne budget 50,000 approfed kya hai action item Friday tuk demo bhejna hai"`
  - *Honest Failure / Gap:* `tiny` quantized CPU model mis-transcribed `"approved"` as `"approfed"` and omitted sentence punctuation, causing `decisions` to return `[]` (empty), while `actionItems` (`1`) and `clientRequirements` (`1`) matched the single unsplit string. Upgrading to Whisper `small` (or dedicated Hindi Devanagari prompts) is required for high-accuracy Hindi decision extraction.

---

## 2. Consent Bypass & HTTP 403 Enforcement — **Status: `VERIFIED`**
- Calling `transcribeAndProcessAudio({ audioPath: "...meeting_en.mp3", consentGranted: false })` immediately threw:
  `{"code":"CONSENT_REQUIRED","status":403,"message":"Explicit user consent (consentGranted: true) is required before processing or storing meeting recordings."}`

---

## 3. Generated MP4 Integrity (`data/creative-assets/eci002_test_render.mp4`) — **Status: `VERIFIED`**
- **SHA-256:** `c5f01e91479d2bc6e1d427dad165486ecb8865a4bee76c2207ca9de23ae5f437`
- **`ffprobe -count_packets`:**
  - Video stream: `h264`, `1280x720`, `nb_read_packets: 120`
  - Audio stream: `aac`, `nb_read_packets: 174`
  - Format: `duration: 4.000000s`, `size: 289324 bytes`, `bit_rate: 578648 bps`
- **OpenMontage External Worker:** **Status: `PLANNED`** (not installed; isolated for AGPL-3.0 compliance).

---

## 4. OmniRoute Security Preflight (Negative + Positive Cases) — **Status: `VERIFIED` (Preflight Only) / `PLANNED` (Live Gateway)**
Live OmniRoute integration is **NOT** running (`PLANNED`). Preflight validator (`scripts/eci/omniroute-preflight.js`) tested on all 6 negative cases:
- `bindHost: "0.0.0.0"` -> `ready: false` (`BIND_EXPOSURE`)
- `storageEncryptionKey: "short"` -> `ready: false` (`WEAK_ENCRYPTION_KEY`)
- `managementToken: "admin..."` -> `ready: false` (`WEAK_MANAGEMENT_TOKEN`)
- `piiMasking: false` -> `ready: false` (`GUARDRAIL_OFF: piiMasking`)
- `ssrfProtection: false` -> `ready: false` (`GUARDRAIL_OFF: ssrfProtection`)
- `promptInjectionFilter: false` -> `ready: false` (`GUARDRAIL_OFF: promptInjectionFilter`)
- All 6 valid -> `ready: true`, `errors: []`.

---

## 5. Benchmark Verification & Missing Evidence — **Status: `VERIFIED` (Scoring) / `PARTIAL` (Token Telemetry)**
- **Reproducibility:** `evaluateScenarioResponses()` + `scoreProviderRun()` produced byte-identical outputs across repeated runs (`equal: true`, `compositeScore: 100`, `coverageRatio: 1`, `confidenceLevel: "HIGH"`).
- **Live Scenario Results (`scripts/eci/run_modelrouter_benchmark.js`):**
  - `bench_coding_1` (`gemini` / `gemini-2.5-flash`, `1071ms`): `"const add = (a, b) => a + b;"` -> PASS
  - `bench_reasoning_1` (`groq` / `openai/gpt-oss-20b`, `557ms`): `"60"` -> PASS
  - `bench_hallucination_1` (`groq` / `openai/gpt-oss-20b`, `475ms`): `"UNKNOWN"` -> PASS
  - `bench_tooluse_1` (`groq` / `openai/gpt-oss-20b`, `479ms`): `'{"tool":"inspect_ioc","target":"evil.tk"}'` -> PASS
- **Missing Evidence Reported Honestly:** `tokensUsed` reported `0` because `ModelRouter` provider adapters did not populate `usage.total_tokens` in the returned payload.

---

## 6. Core & Shield Regression Check — **Status: `VERIFIED`**
- `MotherBrain.js` & `AgentOrchestrator.js`: `0` modifications (`git diff --stat` clean).
- `ModelRouter.js`: `0` ECI-001/ECI-002 modifications.
- `npm run test:shield`: `19/19 PASS` (`0` fail).
- `tests/garuda_eci_001.test.js`: `3/3 PASS` (`0` fail).
- `tests/garuda_eci_002.test.js`: `4/4 PASS` (`0` fail).
