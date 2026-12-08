# GARUDA-ECI-002 — Security & Privacy Report

1. **Meeting Intelligence Privacy (`src/services/meetingIntelligenceService.js`):**
   - `transcribeAndProcessAudio()` validates `consentGranted === true` **before** invoking `local_whisper_stt.py`. Unconsented calls throw `403 CONSENT_REQUIRED`.
   - Audio is processed **100% locally** via `faster-whisper` (`tiny`, CPU `int8`, `localProcessingOnly: true`) — zero audio leaves the machine.
2. **AGPL-3.0 Compliance (`src/services/creativeProductionWorker.js`):**
   - Instead of copying/merging OpenMontage (`GNU AGPL-3.0`) into GARUDA's proprietary codebase, GARUDA uses its own MIT/local `FFmpeg` rendering worker (`creativeProductionWorker.js`), avoiding SaaS copyleft contamination.
3. **OmniRoute Security Preflight (`scripts/eci/omniroute-preflight.js`):**
   - Enforces `bindHost` strictly `127.0.0.1` / `localhost` (blocks `0.0.0.0`).
   - Enforces `STORAGE_ENCRYPTION_KEY >= 32 chars` (AES-256-GCM at rest).
   - Enforces non-default `managementToken >= 24 chars`.
   - Requires `piiMasking: true`, `ssrfProtection: true`, `promptInjectionFilter: true`.
4. **Core Isolation:** Zero modifications to `MotherBrain.js`, `AgentOrchestrator.js`, or `ModelRouter.js`. Zero paid keys activated.
