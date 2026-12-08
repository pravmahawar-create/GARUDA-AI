# GARUDA-ECI-001 — 6-Module Architecture & Integration Plan

All 6 modules preserve `MotherBrain`, `AgentOrchestrator`, `ModelRouter`, and all 27 universes, keeping external tools replaceable via `ExternalToolRegistry`.

| # | Proposed GARUDA Module | Target Location | External Instrument | Integration Status |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **GARUDA Model Gateway** | `core/intelligence/ModelRouter.js` (+ optional OmniRoute pilot) | OmniRoute (localhost `127.0.0.1`, AES-256-GCM) | Existing `ModelRouter` preserved; OmniRoute ready for isolated branch pilot |
| 2 | **GARUDA Creative Production Engine** | `src/services/videoGenerationRouter.js` + `ffmpeg` / Remotion adapter | OpenMontage (local free path only) | Local FFmpeg `9.0.1` verified; paid generators disabled by default |
| 3 | **GARUDA Meeting Intelligence** | `src/services/meetingIntelligenceService.js` | Meetily Community (optional) | **Built & Tested** (consent-gated decision/action/requirement extractor) |
| 4 | **GARUDA Agent Evaluation Engine** | `core/intelligence/AgentEvaluationEngine.js` | Arena AI (reference only) | **Built & Tested** (5-axis weighted leaderboard) |
| 5 | **GARUDA External Tool Registry** | `core/automation/ExternalToolRegistry.js` | All 9 evaluated tools | **Built & Tested** (OS/license/security/replacement guardrails) |
| 6 | **GARUDA Audio Intelligence** | `src/services/audioGenerationRouter.js` + `speechService.js` | Kokoro-82M / Piper TTS (replacing unavailable Voicebox) | Existing router preserved; Voicebox marked unavailable |
