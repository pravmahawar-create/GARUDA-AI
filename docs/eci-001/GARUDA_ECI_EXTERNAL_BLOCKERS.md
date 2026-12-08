# GARUDA-ECI-001 — External Blockers & Remaining Founder Approvals

## 1. External Blockers & Unavailable Systems
- **Palmier Pro:** Requires macOS Tahoe+ on Apple Silicon (`darwin-arm64`). Blocked on current Windows (`win32 x64`) and Linux servers.
- **Meta Voicebox:** Public model weights and commercial API were never released by Meta due to deepfake/impersonation risks.
- **Meta AI / Vibes:** No official developer REST/GraphQL API exists for Vibes video generation (`api.meta.ai/v1` covers Muse/SAM only).
- **Meetily Pro MCP:** Embedded MCP server, speaker diarization, and auto-meeting detection require a paid Pro license (`$10/user/month`).
- **Hardware Constraint:** Host has `8.2 GB` total RAM (`1.6 GB` free during active workloads), preventing simultaneous heavy local Whisper/TTS/LLM Docker stacks.

## 2. Missing Credentials (Kept Disabled by Default)
- Paid video/voice APIs (ElevenLabs, Kling, fal.ai, Meta Model API `MODEL_API_KEY`) remain **disabled** until explicit Founder credential provisioning and spend approval.

## 3. Remaining Founder Approvals Required
1. Approval before running an isolated **OmniRoute** pilot on a dedicated development branch.
2. Approval before any paid subscription (e.g., Meetily Pro `$10/user/mo`, ElevenLabs, or Meta Model API).
3. Approval before any `git commit`, `git push`, or production deployment.
