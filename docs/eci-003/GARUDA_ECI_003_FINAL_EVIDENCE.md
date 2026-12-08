# GARUDA-ECI-003 — Final Evidence Summary

## 1. Exact Test Commands & Exit Codes
- `node -c core/intelligence/ModelRouter.js` -> **Exit Code 0**
- `node -c src/services/meetingIntelligenceService.js` -> **Exit Code 0**
- `node --test tests/garuda_eci_001.test.js tests/garuda_eci_002.test.js tests/garuda_eci_003.test.js` -> **10/10 PASS**, `0` fail, `ECI_ALL_EXIT=0` (`4508.27ms`)
- `npm run test:shield` -> **19/19 PASS**, `0` fail, `SHIELD_EXIT=0` (`456.93ms`)
- `node scripts/eci/run_eci003_benchmark.js` -> **BENCH3_EXIT=0** (`Groq 7/7`, `Gemini 5/7`, `Failure/Timeout PASS`)

## 2. Capability Truth Status
- **ModelRouter Normalized Token Telemetry:** `VERIFIED`
- **8-Scenario Realistic Benchmark:** `VERIFIED`
- **Meeting Intelligence (EN Audio + Hinglish Text Extraction + Consent):** `VERIFIED`
- **Meeting Intelligence (Raw Hindi/Hinglish Audio Decision Extraction):** `PARTIAL` (`tiny` misheard `"approved"` as `"approfed"`; `small` mangled loanwords in Devanagari)
- **Live OmniRoute Gateway Pilot:** `PLANNED` (disabled pending Founder approval)
- **Whisper Peak RSS Instrumentation (`peakRssMb`):** `PARTIAL` (`null` on Windows `psapi` call; latency & free RAM monitored instead)
