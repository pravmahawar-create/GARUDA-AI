"use strict";
/**
 * GARUDA External Tool Registry (GARUDA-ECI-001)
 * Sovereign registry for external ecosystems: tracks license, OS compatibility,
 * security posture, credential state, and replaceable adapter boundaries.
 */

const REGISTRY = Object.freeze([
  {
    id: "openmontage",
    name: "OpenMontage",
    category: "CREATIVE_VIDEO",
    license: "GNU AGPL-3.0",
    osSupport: ["win32", "linux", "darwin"],
    status: "ADAPTER_READY_OPTIONAL",
    requiresPaidApi: false,
    freeLocalPath: ["ffmpeg", "remotion", "piper-tts"],
    securityRisk: "MEDIUM (AGPL-3.0 copyleft if hosted as SaaS; keep isolated)"
  },
  {
    id: "omniroute",
    name: "OmniRoute",
    category: "MODEL_GATEWAY",
    license: "Open Source",
    osSupport: ["win32", "linux", "darwin"],
    status: "PILOT_CANDIDATE_SELECTED",
    requiresPaidApi: false,
    securityRisk: "LOW (AES-256-GCM at rest, localhost bind, PII/SSRF guardrails)"
  },
  {
    id: "9router",
    name: "9Router",
    category: "MODEL_GATEWAY",
    license: "Open Source",
    osSupport: ["win32", "linux", "darwin"],
    status: "REJECTED_COMPETING_GATEWAY",
    requiresPaidApi: false,
    securityRisk: "HIGH_HISTORICAL (CVE-2026-46339 RCE via MCP, CVE-2026-62327 key leak, header spoofing)"
  },
  {
    id: "meetily",
    name: "Meetily AI",
    category: "MEETING_INTELLIGENCE",
    license: "MIT (Community) / Commercial (Pro)",
    osSupport: ["win32", "linux", "darwin"],
    status: "COMMUNITY_RESEARCHED_LOCAL_ADAPTER_BUILT",
    requiresPaidApi: false,
    securityRisk: "LOW (local-first; Pro MCP/diarization gated behind $10/user/mo)"
  },
  {
    id: "freebuff",
    name: "Freebuff",
    category: "CODING_WORKFORCE",
    license: "MIT (CLI) / Apache-2.0 (Repo)",
    osSupport: ["win32", "linux", "darwin"],
    status: "SANDBOX_ONLY_NOT_IN_RUNTIME",
    requiresPaidApi: false,
    securityRisk: "HIGH_DATA_EXPOSURE (ad-supported external models; never expose prod secrets)"
  },
  {
    id: "arena-ai",
    name: "Arena AI (LMArena)",
    category: "EVALUATION_BENCHMARK",
    license: "Platform ToS (User prompts licensed for research)",
    osSupport: ["web"],
    status: "REFERENCE_BENCHMARK_LOCAL_ENGINE_BUILT",
    requiresPaidApi: false,
    securityRisk: "HIGH_DATA_SHARING (prompts submitted externally are licensed to LMArena)"
  },
  {
    id: "meta-ai-vibes",
    name: "Meta AI / Vibes",
    category: "CREATIVE_EXTERNAL",
    license: "Proprietary Consumer ToS",
    osSupport: ["web", "ios", "android"],
    status: "EXTERNAL_SERVICE_NO_OFFICIAL_API",
    requiresPaidApi: false,
    securityRisk: "MEDIUM (unofficial scrapers violate ToS; use official Meta Model API only if needed)"
  },
  {
    id: "meta-voicebox",
    name: "Meta Voicebox",
    category: "AUDIO_SPEECH",
    license: "Unreleased / Restricted Research",
    osSupport: [],
    status: "UNAVAILABLE_PUBLIC_WEIGHTS",
    requiresPaidApi: false,
    alternatives: ["Kokoro-82M (Apache-2.0)", "Piper TTS (MIT)", "Qwen3-TTS"],
    securityRisk: "N/A (weights not publicly released)"
  },
  {
    id: "palmier-pro",
    name: "Palmier Pro",
    category: "VIDEO_TIMELINE_MCP",
    license: "Proprietary macOS App",
    osSupport: ["darwin-arm64"],
    status: "INCOMPATIBLE_OS",
    requiresPaidApi: false,
    securityRisk: "N/A (requires macOS Apple Silicon M-series; incompatible with Windows/Linux)"
  }
]);

function listTools({ category } = {}) {
  return category ? REGISTRY.filter((t) => t.category === category) : [...REGISTRY];
}

function checkPlatformCompatibility(toolId, platform = process.platform) {
  const tool = REGISTRY.find((t) => t.id === toolId);
  if (!tool) return { found: false, compatible: false, reason: "UNKNOWN_TOOL" };
  if (tool.osSupport.includes("web")) return { found: true, compatible: true, mode: "WEB_EXTERNAL_ONLY", tool };
  const ok = tool.osSupport.includes(platform);
  return {
    found: true,
    compatible: ok,
    platform,
    reason: ok ? "SUPPORTED" : `INCOMPATIBLE_OS: requires ${tool.osSupport.join(", ") || "none"}`,
    tool
  };
}

module.exports = { REGISTRY, listTools, checkPlatformCompatibility };
