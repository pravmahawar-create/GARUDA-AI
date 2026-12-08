# GARUDA-ECI-001 — Security & Governance Audit

## 1. Gateway Security Decision: OmniRoute vs 9Router
- **9Router Rejected:** Unpatched legacy Next.js versions suffered critical advisories:
  - **CVE-2026-46339 (`GHSA-63p9-g54h-prrp`):** Unauthenticated RCE via `/api/mcp/*` and `/api/cli-tools/*` custom plugin registration.
  - **CVE-2026-62327:** Plaintext API key disclosure via unauthenticated `/api/usage/stats`.
  - **`X-9r-Real-Ip` Header Spoofing:** Remote requests spoofed as `127.0.0.1` loopback.
- **OmniRoute Selected for Isolated Pilot:** Enforces **AES-256-GCM** encryption at rest (`STORAGE_ENCRYPTION_KEY`), 3-tier route guards (`LOCAL_ONLY`, `ALWAYS_PROTECTED`, `MANAGEMENT`), `127.0.0.1` localhost binding by default, and built-in PII masking + SSRF protection.

## 2. Data Sovereignty & Privacy Controls
- **Arena AI (`lmarena.ai`):** External prompts are licensed to LMArena for research/training. GARUDA **must never** send proprietary client code or PII to Arena AI. Instead, `core/intelligence/AgentEvaluationEngine.js` runs deterministic local scoring.
- **Meetily AI:** Recording and transcript ingestion **must** enforce explicit user consent (`consentGranted === true` enforced in `src/services/meetingIntelligenceService.js`). Pro-only MCP features are not assumed in Community Edition.
- **Freebuff:** Ad-supported external model catalog. Strictly barred from GARUDA production runtime and production `.env` secrets; sandbox/disposable branches only.
- **Meta AI / Vibes:** Zero unauthorized browser automation or anti-bot bypasses permitted.
- **OpenMontage:** Licensed under **GNU AGPL-3.0**. Must remain an isolated local/optional pipeline and not be merged directly into proprietary GARUDA core files.
