# GARUDA-ECI-002 — Test Evidence

## 1. End-to-End Test Suite (`node --test tests/garuda_eci_002.test.js`)
- `Priority 1: Meeting Intelligence blocks unconsented audio and transcribes EN + HI MP3s via local faster-whisper` -> **PASS** (`22940.27ms`)
- `Priority 2: CreativeProductionWorker renders a verified 1280x720 H.264/AAC MP4 via local FFmpeg` -> **PASS** (`2136.53ms`)
- `Priority 3: OmniRoute security preflight enforces loopback bind, 32-char AES key, strong token, and guardrails` -> **PASS** (`0.41ms`)
- `Priority 4: AgentEvaluationEngine penalizes partial coverage and evaluates 4-scenario benchmark dataset` -> **PASS** (`0.55ms`)
- **Total:** `4/4 PASS`, `0` fail, `ECI002_EXIT=0` (`25148.24ms`).

## 2. Live `ModelRouter` Benchmark (`node scripts/eci/run_modelrouter_benchmark.js`)
- **Result:** `4/4` live scenarios passed across `gemini-2.5-flash` (`1071ms`) and `groq/openai/gpt-oss-20b` (`557ms`, `475ms`, `479ms`), `BENCH_EXIT=0`.

## 3. Generated Artifacts Verified on Disk
- `tests/fixtures/meeting_en.mp3` (`74,736` bytes) & `tests/fixtures/meeting_hi.mp3` (`71,136` bytes)
- `data/creative-assets/eci002_test_render.mp4` (`1280x720`, `h264`/`aac`, verified by `ffprobe`)
