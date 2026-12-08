"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const { collectLocalHostPosture, createHybridDispatcher } = require("./localDefenseNodeAdapter");
const { inspectIoc, generateAnalystBrief, formatTakedownDossier } = require("./garudaShieldIntelService");
const { createGciDefenseRouter } = require("../routes/gciDefenseRoutes");
const { createMemoryStore } = require("./gciDefenseCommon");

const OP = { userId: "op1", tenantId: "t1", role: "OPERATOR" };

test("localDefenseNodeAdapter captures real SHA-256 host posture and distinguishes local vs simulated dispatch", async () => {
  const posture = await collectLocalHostPosture({ includePorts: false });
  assert.ok(posture.hostname);
  assert.match(posture.snapshotSha256, /^[a-f0-9]{64}$/);

  const dispatcher = createHybridDispatcher({ includePorts: false });
  const localReceipt = await dispatcher.dispatch({ asset: { assetId: "LOCAL_HOST" }, action: "FORENSIC_SNAPSHOT", orderId: "ORD-1" });
  assert.equal(localReceipt.mode, "LIVE_LOCAL_HOST");
  assert.equal(localReceipt.status, "EXECUTED_LIVE");
  assert.match(localReceipt.snapshotSha256, /^[a-f0-9]{64}$/);

  const remoteReceipt = await dispatcher.dispatch({ asset: { assetId: "REMOTE-99" }, action: "FORENSIC_SNAPSHOT", orderId: "ORD-1" });
  assert.equal(remoteReceipt.mode, "SIMULATED");
});

test("inspectIoc flags phishing punycode/lure URL deterministically with cited SHA-256 signals", async () => {
  const res = await inspectIoc(OP, { target: "http://xn--sbi-kyc-verify.tk/upi-login", skipNetwork: true });
  assert.equal(res.riskBand, "CRITICAL");
  assert.ok(res.riskScore >= 70);
  assert.ok(res.citedSignals.some((s) => s.signal === "PUNYCODE_HOMOGLYPH_RISK"));
  assert.ok(res.citedSignals.some((s) => s.signal === "HIGH_ABUSE_TLD"));
  assert.ok(res.citedSignals.every((s) => /^[a-f0-9]{64}$/.test(s.evidenceSha256)));
});

test("generateAnalystBrief produces air-gap safe Hinglish briefing and formatTakedownDossier builds CERT-In markdown", async () => {
  const briefRes = await generateAnalystBrief(OP, {
    subjectType: "IOC_RECON",
    payload: { riskScore: 85, riskBand: "CRITICAL", citedSignals: [{ signal: "PUNYCODE_HOMOGLYPH_RISK" }] },
    lang: "hinglish"
  });
  assert.equal(briefRes.mode, "DETERMINISTIC_AIRGAP_SAFE");
  assert.match(briefRes.brief, /GARUDA CYBER ANALYST BRIEF/);
  assert.match(briefRes.brief, /TakedownCase/);

  const dossier = formatTakedownDossier({
    caseId: "TK-123",
    status: "APPROVED",
    target: { targetType: "PHISHING_DOMAIN", value: "evil.tk" },
    evidencePack: { packSha256: "a".repeat(64), generatedAt: "2026-12-08T10:00:00Z", artifacts: [{ name: "dns.txt", sha256: "b".repeat(64) }] },
    recipients: [{ channel: "CERT_IN", contact: "incident@cert-in.org.in", payloadHash: "c".repeat(64) }]
  });
  assert.match(dossier.markdown, /GARUDA SHIELD/);
  assert.match(dossier.markdown, /CERT_IN/);
});

test("live decoy /trap/:token returns 404 to intruder while silently recording canary incident", async () => {
  const store = createMemoryStore();
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.garudaContext = { userId: "op1", tenantId: "t1", role: "defense_operator" };
    next();
  });
  app.use("/api/gci/defense", createGciDefenseRouter({ store }));

  const srv = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  try {
    const port = srv.address().port;
    const base = `http://127.0.0.1:${port}/api/gci/defense`;
    const cRes = await fetch(`${base}/deception/canaries`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "API_KEY", label: "decoy-admin" })
    });
    const cJson = await cRes.json();
    assert.equal(cRes.status, 201);
    const token = cJson.data.token;

    const trapRes = await fetch(`${base}/trap/${token}`);
    assert.equal(trapRes.status, 404);

    const incRes = await fetch(`${base}/incidents`);
    const incJson = await incRes.json();
    assert.equal(incJson.data.length, 1);
    assert.equal(incJson.data[0].source, "DECEPTION_GRID");
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});
