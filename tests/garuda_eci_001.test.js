"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { listTools, checkPlatformCompatibility } = require("../core/automation/ExternalToolRegistry");
const { compareProviders } = require("../core/intelligence/AgentEvaluationEngine");
const { processMeetingTranscript } = require("../src/services/meetingIntelligenceService");

test("ExternalToolRegistry tracks all 9 technologies and marks Palmier Pro incompatible on Windows/Linux", () => {
  const all = listTools();
  assert.equal(all.length, 9);

  const palmierWin = checkPlatformCompatibility("palmier-pro", "win32");
  assert.equal(palmierWin.compatible, false);
  assert.match(palmierWin.reason, /INCOMPATIBLE_OS/);

  const palmierLinux = checkPlatformCompatibility("palmier-pro", "linux");
  assert.equal(palmierLinux.compatible, false);

  const voicebox = all.find((t) => t.id === "meta-voicebox");
  assert.equal(voicebox.status, "UNAVAILABLE_PUBLIC_WEIGHTS");
  assert.ok(voicebox.alternatives.length >= 2);

  const nineRouter = all.find((t) => t.id === "9router");
  assert.equal(nineRouter.status, "REJECTED_COMPETING_GATEWAY");
});

test("AgentEvaluationEngine ranks providers deterministically on 5 quality axes", () => {
  const board = compareProviders([
    { provider: "groq", model: "llama-3.3-70b", latencyMs: 320, metrics: { reasoning: 86, coding: 84, instruction: 88, antiHallucination: 85, toolUse: 82 } },
    { provider: "gemini", model: "gemini-2.5-flash", latencyMs: 410, metrics: { reasoning: 92, coding: 90, instruction: 93, antiHallucination: 91, toolUse: 90 } }
  ]);
  assert.equal(board.winner.provider, "gemini");
  assert.ok(board.winner.compositeScore > 90);
  assert.equal(board.leaderboard.length, 2);
});

test("MeetingIntelligenceService blocks capture without explicit consent and extracts decisions/actions with SHA-256", () => {
  assert.throws(
    () => processMeetingTranscript({ title: "Client Call", transcript: "Client needs mobile app.", consentGranted: false }),
    { code: "CONSENT_REQUIRED" }
  );

  const out = processMeetingTranscript({
    title: "Discovery Call",
    consentGranted: true,
    transcript: "Client requirement: 24/7 WhatsApp booking bot.\nApproved budget of INR 50,000.\nAction: Send proposal by Friday."
  });
  assert.equal(out.consentGranted, true);
  assert.equal(out.decisions.length, 1);
  assert.equal(out.actionItems.length, 1);
  assert.ok(out.clientRequirements.length >= 1);
  assert.match(out.knowledgeSha256, /^[a-f0-9]{64}$/);
});
