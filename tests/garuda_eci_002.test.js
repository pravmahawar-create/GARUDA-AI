"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { transcribeAndProcessAudio } = require("../src/services/meetingIntelligenceService");
const { renderScriptToMp4 } = require("../src/services/creativeProductionWorker");
const { validateOmniRouteConfig } = require("../scripts/eci/omniroute-preflight");
const { scoreProviderRun, evaluateScenarioResponses } = require("../core/intelligence/AgentEvaluationEngine");
const dataset = require("./fixtures/eci002_benchmark_dataset.json");

test("Priority 1: Meeting Intelligence blocks unconsented audio and transcribes EN + HI MP3s via local faster-whisper", { timeout: 120000 }, async () => {
  const enPath = path.resolve(__dirname, "fixtures", "meeting_en.mp3");
  const hiPath = path.resolve(__dirname, "fixtures", "meeting_hi.mp3");

  await assert.rejects(
    () => transcribeAndProcessAudio({ audioPath: enPath, title: "EN Call", consentGranted: false }),
    { code: "CONSENT_REQUIRED" }
  );

  const enRes = await transcribeAndProcessAudio({ audioPath: enPath, title: "EN Client Call", consentGranted: true, language: "en" });
  assert.equal(enRes.audioMeta.engine, "faster-whisper");
  assert.equal(enRes.audioMeta.localProcessingOnly, true);
  assert.ok(enRes.transcript.length > 20);
  assert.ok(enRes.clientRequirements.length >= 1);
  assert.match(enRes.knowledgeSha256, /^[a-f0-9]{64}$/);

  const hiRes = await transcribeAndProcessAudio({ audioPath: hiPath, title: "HI Client Call", consentGranted: true, language: "hi" });
  assert.equal(hiRes.audioMeta.engine, "faster-whisper");
  assert.ok(hiRes.transcript.length > 15);
  assert.match(hiRes.knowledgeSha256, /^[a-f0-9]{64}$/);
});

test("Priority 2: CreativeProductionWorker renders a verified 1280x720 H.264/AAC MP4 via local FFmpeg", { timeout: 60000 }, async () => {
  const out = await renderScriptToMp4({
    title: "GARUDA ECI-002",
    subtitle: "Verified Local FFmpeg Render",
    durationSec: 4
  });
  assert.ok(fs.existsSync(out.outputPath));
  assert.equal(out.width, 1280);
  assert.equal(out.height, 720);
  assert.equal(out.videoCodec, "h264");
  assert.equal(out.audioCodec, "aac");
  assert.ok(out.durationSec >= 3.5);
  assert.ok(out.sizeBytes > 5000);
  assert.match(out.sha256, /^[a-f0-9]{64}$/);
});

test("Priority 3: OmniRoute security preflight enforces loopback bind, 32-char AES key, strong token, and guardrails", () => {
  const bad = validateOmniRouteConfig({ bindHost: "0.0.0.0", storageEncryptionKey: "short", managementToken: "admin" });
  assert.equal(bad.ready, false);
  assert.ok(bad.errors.length >= 4);

  const good = validateOmniRouteConfig({
    bindHost: "127.0.0.1",
    storageEncryptionKey: "a".repeat(32),
    managementToken: "garuda_omniroute_prod_gate_2026_x9",
    piiMasking: true,
    ssrfProtection: true,
    promptInjectionFilter: true
  });
  assert.equal(good.ready, true);
  assert.equal(good.errors.length, 0);
});

test("Priority 4: AgentEvaluationEngine penalizes partial coverage and evaluates 4-scenario benchmark dataset", () => {
  const partial = scoreProviderRun({ reasoning: 100 });
  assert.equal(partial.confidenceLevel, "LOW");
  assert.equal(partial.coverageRatio, 0.2);
  assert.ok(partial.compositeScore < 50);

  const metrics = evaluateScenarioResponses(dataset, {
    bench_coding_1: "const add = (a, b) => a + b;",
    bench_reasoning_1: "60",
    bench_hallucination_1: "UNKNOWN",
    bench_tooluse_1: '{"tool":"inspect_ioc","target":"evil.tk"}'
  });
  const full = scoreProviderRun(metrics);
  assert.equal(full.confidenceLevel, "HIGH");
  assert.equal(full.compositeScore, 100);
});
