"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeUsage } = require("../core/intelligence/ModelRouter");
const { processMeetingTranscript, splitClauses } = require("../src/services/meetingIntelligenceService");
const { validateOmniRouteConfig } = require("../scripts/eci/omniroute-preflight");

test("Priority 2: normalizeUsage handles available, missing, malformed, and zero-token responses without fabrication", () => {
  // Available Gemini metadata
  const g = normalizeUsage({ promptTokenCount: 12, candidatesTokenCount: 8, totalTokenCount: 20 }, "gemini", "gemini-2.5-flash");
  assert.deepEqual(g, { inputTokens: 12, outputTokens: 8, totalTokens: 20, usageAvailable: true, provider: "gemini", model: "gemini-2.5-flash" });

  // Available Anthropic metadata (computes total from input + output)
  const a = normalizeUsage({ input_tokens: 15, output_tokens: 10 }, "anthropic", "claude-3");
  assert.equal(a.totalTokens, 25);
  assert.equal(a.usageAvailable, true);

  // Zero-token valid response
  const z = normalizeUsage({ prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }, "groq", "gpt-oss-20b");
  assert.equal(z.usageAvailable, true);
  assert.equal(z.totalTokens, 0);

  // Missing / null / malformed usage -> usageAvailable: false, never fabricated
  for (const bad of [null, undefined, "bad", [], { total_tokens: "NaN" }, { total_tokens: -5 }]) {
    const r = normalizeUsage(bad, "custom", "m1");
    assert.equal(r.usageAvailable, false);
    assert.equal(r.totalTokens, null);
  }
});

test("Priority 1: Hinglish clause splitting & extraction preserves decisions without inventing missing ones", () => {
  const unpunctuated = "Client ko WhatsApp booking bot chahiye Humne budget 50000 approved kiya hai Action item Friday tak demo bhejna hai";
  const clauses = splitClauses(unpunctuated);
  assert.ok(clauses.length >= 3);

  const out = processMeetingTranscript({ title: "Hinglish Sync", consentGranted: true, transcript: unpunctuated });
  assert.equal(out.decisions.length, 1);
  assert.equal(out.actionItems.length, 1);
  assert.ok(out.clientRequirements.length >= 1);

  // Never invent decisions when none exist
  const noDecision = processMeetingTranscript({ title: "Casual", consentGranted: true, transcript: "We discussed general ideas today." });
  assert.equal(noDecision.decisions.length, 0);
});

test("Priority 4: OmniRoute security preflight blocks all unsafe configs and consent gate blocks unconsented transcripts", () => {
  assert.equal(validateOmniRouteConfig({ bindHost: "0.0.0.0", storageEncryptionKey: "a".repeat(32), managementToken: "x".repeat(24), piiMasking: true, ssrfProtection: true, promptInjectionFilter: true }).ready, false);
  assert.equal(validateOmniRouteConfig({ bindHost: "127.0.0.1", storageEncryptionKey: "a".repeat(32), managementToken: "x".repeat(24), piiMasking: true, ssrfProtection: true, promptInjectionFilter: true }).ready, true);
  assert.throws(() => processMeetingTranscript({ title: "No Consent", consentGranted: false, transcript: "Secret" }), { code: "CONSENT_REQUIRED", status: 403 });
});
