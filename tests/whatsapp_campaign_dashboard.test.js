/**
 * GARUDA OS — Plan 1 Verification Suite
 * Direct Meta Cloud API WhatsApp Campaign & Live Delivery Report Dashboard
 * Run: node --test tests/whatsapp_campaign_dashboard.test.js
 */

"use strict";

const { describe, it, beforeEach, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const http = require("http");
const express = require("express");

const {
  createCampaignService,
  normalizePhoneToE164,
  calculateUnitEconomics,
  runComplianceCheck,
  verifyMetaSignature,
  escapeCsvCell
} = require("../src/services/whatsappCampaignService");

const { createWhatsappCampaignRouter } = require("../src/routes/whatsappCampaignRoutes");

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "garuda-wa-camp-"));
}

function signMetaPayload(rawBody, secret) {
  return "sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
}

function requestJson(server, method, urlPath, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const addr = server.address();
    const payload = body !== undefined
      ? (typeof body === "string" ? body : JSON.stringify(body))
      : undefined;

    const req = http.request({
      hostname: "127.0.0.1",
      port: addr.port,
      path: urlPath,
      method,
      headers: {
        ...(payload !== undefined ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}),
        ...headers
      }
    }, (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => {
        let json = null;
        try { json = JSON.parse(data); } catch (_err) { /* plain text or csv */ }
        resolve({ status: res.statusCode, headers: res.headers, text: data, json });
      });
    });

    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

describe("WhatsApp Campaign Service — Core Logic", () => {
  let tmpDir;
  let svc;
  const savedEnv = {};

  const envKeys = [
    "WA_CAMPAIGN_LIVE_ENABLED",
    "WHATSAPP_CLOUD_API_TOKEN",
    "WHATSAPP_PHONE_NUMBER_ID",
    "META_APP_SECRET",
    "WHATSAPP_VERIFY_TOKEN",
    "WA_CAMPAIGN_API_TOKEN",
    "FOUNDER_ADMIN_KEY",
    "NODE_ENV",
    "WA_CAMPAIGN_CLIENT_RATE_INR",
    "WA_CAMPAIGN_DEFAULT_WALLET_INR"
  ];

  beforeEach(() => {
    for (const k of envKeys) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
    tmpDir = makeTempDir();
    svc = createCampaignService({ dataDir: tmpDir });
  });

  afterEach(() => {
    for (const k of envKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("normalizes Indian & international phone numbers to E.164 and rejects invalid inputs", () => {
    assert.deepEqual(normalizePhoneToE164("9876543210").e164, "+919876543210");
    assert.equal(normalizePhoneToE164("09876543210").e164, "+919876543210");
    assert.equal(normalizePhoneToE164("91 98765-43210").e164, "+919876543210");
    assert.equal(normalizePhoneToE164("+91 (987) 654-3210").e164, "+919876543210");
    assert.equal(normalizePhoneToE164("00971501234567").e164, "+971501234567");
    assert.equal(normalizePhoneToE164("+14155550199").e164, "+14155550199");

    assert.equal(normalizePhoneToE164("").valid, false);
    assert.equal(normalizePhoneToE164("12345").valid, false);
    assert.equal(normalizePhoneToE164("abc9876543210").valid, false);
    assert.equal(normalizePhoneToE164("999999999999999999").valid, false);
  });

  it("parses CSV with quoted commas, deduplicates, flags invalid, and filters suppression list", () => {
    svc.addSuppression(["9876543212"], "USER_STOP");

    const csv = [
      "phone,name,var1",
      '9876543210,"Sharma, Aarav",Gold',
      "+919876543210,Duplicate Aarav,Gold",
      "09876543211,Meera Patel,Silver",
      "+919876543212,Opted Out User,Bronze",
      "not-a-phone,Bad Row,None"
    ].join("\n");

    const parsed = svc.parseRecipientsInput(csv);
    assert.equal(parsed.stats.rawCount, 5);
    assert.equal(parsed.stats.validCount, 2);
    assert.equal(parsed.stats.duplicateCount, 1);
    assert.equal(parsed.stats.suppressedCount, 1);
    assert.equal(parsed.stats.invalidCount, 1);
    assert.equal(parsed.recipients[0].phone, "+919876543210");
    assert.equal(parsed.recipients[0].name, "Sharma, Aarav");
    assert.deepEqual(parsed.recipients[0].vars, ["Gold"]);
  });

  it("parses newline-separated raw numbers cleanly", () => {
    const raw = "9999000101\n9999000102\n9999000101\n+919999000103";
    const parsed = svc.parseRecipientsInput(raw);
    assert.equal(parsed.stats.validCount, 3);
    assert.equal(parsed.stats.duplicateCount, 1);
  });

  it("runs pre-flight compliance checker and blocks gambling/casino/teen-patti/guaranteed-cash", () => {
    const risky = runComplianceCheck({
      name: "Diwali Casino Blast",
      templateName: "teen_patti_vip",
      templateBody: "Play Teen Patti betting now! Guaranteed cash jackpot every hour!",
      category: "marketing"
    });
    assert.equal(risky.status, "BLOCK");
    assert.equal(risky.riskLevel, "critical");
    assert.ok(risky.score < 50);
    assert.ok(risky.findings.some((f) => f.code === "GAMBLING_BETTING"));
    assert.ok(risky.findings.some((f) => f.code === "GUARANTEED_CASH_SCAM"));

    const warn = runComplianceCheck({
      name: "Clean Offer",
      templateName: "garuda_offer_v1",
      templateBody: "Hello {{1}}, check our new analytics release.",
      category: "marketing",
      variableMapping: ["{{name}}"]
    });
    assert.equal(warn.status, "WARN");
    assert.ok(warn.findings.some((f) => f.code === "MISSING_OPT_OUT"));

    const clean = runComplianceCheck({
      name: "Invoice Alert",
      templateName: "garuda_invoice_v1",
      templateBody: "Hi {{1}}, your invoice is ready.",
      category: "utility",
      variableMapping: ["{{name}}"]
    });
    assert.equal(clean.status, "PASS");
    assert.equal(clean.score, 100);
  });

  it("calculates exact Meta unit economics + 18% GST + client billing margin", () => {
    const mkt = calculateUnitEconomics({ category: "marketing", recipientCount: 100 });
    assert.equal(mkt.metaBaseRateInr, 0.8631);
    assert.equal(mkt.metaTotalPerMsgInr, 1.0185);
    assert.equal(mkt.clientRateInr, 1.3);
    assert.equal(mkt.marginPerMsgInr, 0.2815);
    assert.equal(mkt.totalMetaCostInr, 101.85);
    assert.equal(mkt.totalClientBillInr, 130);
    assert.equal(mkt.totalMarginInr, 28.15);

    const util = calculateUnitEconomics({ category: "utility", recipientCount: 10, metaBaseRateInr: 0.135, clientRateInr: 0.5 });
    assert.equal(util.metaTotalPerMsgInr, 0.1593);
    assert.equal(util.marginPerMsgInr, 0.3407);
  });

  it("enforces strict dry-run safety gate by default even when dryRun:false is passed", async () => {
    let fetchCalled = false;
    const mockSvc = createCampaignService({
      dataDir: tmpDir,
      fetchImpl: async () => {
        fetchCalled = true;
        throw new Error("Should NEVER call fetch when WA_CAMPAIGN_LIVE_ENABLED is false");
      }
    });

    const campaign = mockSvc.createCampaign({
      name: "Safety Gate Test",
      templateName: "garuda_safe_v1",
      category: "marketing",
      templateBody: "Hello {{1}}, reply STOP to opt out.",
      variableMapping: ["{{name}}"],
      recipientsInput: "+919999000101,Test User"
    });

    const result = await mockSvc.dispatchCampaign(campaign.id, { dryRun: false, batchDelayMs: 0 });
    assert.equal(fetchCalled, false);
    assert.equal(result.mode, "dry_run");
    assert.equal(result.safetyGateBlockedLive, true);
    assert.equal(result.dispatchedCount, 1);
    assert.ok(result.campaign.recipients[0].messageId.startsWith("dryrun."));

    await assert.rejects(
      () => mockSvc.dispatchCampaign(campaign.id, { dryRun: false, requireLive: true }),
      (err) => err.code === "LIVE_MODE_DISABLED"
    );
  });

  it("dispatches live template payloads via Meta Cloud API when explicitly enabled (mocked fetch)", async () => {
    process.env.WA_CAMPAIGN_LIVE_ENABLED = "true";
    process.env.WHATSAPP_CLOUD_API_TOKEN = "test_meta_token_placeholder";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "1234567890";

    const calls = [];
    const mockSvc = createCampaignService({
      dataDir: tmpDir,
      fetchImpl: async (url, opts) => {
        calls.push({ url, opts, body: JSON.parse(opts.body) });
        return {
          ok: true,
          status: 200,
          json: async () => ({ messages: [{ id: `wamid.mock_${calls.length}` }] })
        };
      }
    });

    const campaign = mockSvc.createCampaign({
      name: "Live Mock Dispatch",
      templateName: "garuda_update_v1",
      language: "en_US",
      category: "utility",
      templateBody: "Hello {{1}}, your order is shipped.",
      variableMapping: ["{{name}}"],
      recipientsInput: "phone,name\n+919999000201,Aarav\n+919999000202,Meera",
      batchSize: 1,
      batchDelayMs: 0
    });

    const res = await mockSvc.dispatchCampaign(campaign.id, { dryRun: false, batchDelayMs: 0 });
    assert.equal(res.mode, "live");
    assert.equal(res.dispatchedCount, 2);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "https://graph.facebook.com/v20.0/1234567890/messages");
    assert.equal(calls[0].body.type, "template");
    assert.equal(calls[0].body.template.name, "garuda_update_v1");
    assert.equal(calls[0].body.template.components[0].parameters[0].text, "Aarav");
    assert.equal(res.campaign.recipients[0].messageId, "wamid.mock_1");
  });

  it("blocks dispatching a compliance-blocked campaign", async () => {
    const campaign = svc.createCampaign({
      name: "Blocked Betting Campaign",
      templateName: "casino_bonus",
      templateBody: "Join online casino betting now!",
      category: "marketing",
      recipientsInput: "+919999000301,User"
    });
    assert.equal(campaign.status, "blocked");
    await assert.rejects(
      () => svc.dispatchCampaign(campaign.id),
      (err) => err.code === "COMPLIANCE_BLOCKED"
    );
  });

  it("enforces wallet credit balance checks and records ledger transactions", async () => {
    process.env.WA_CAMPAIGN_DEFAULT_WALLET_INR = "1.5";
    const smallSvc = createCampaignService({ dataDir: tmpDir });

    const campaign = smallSvc.createCampaign({
      name: "Insufficient Wallet Test",
      templateName: "garuda_test_v1",
      templateBody: "Hi, reply STOP to opt out.",
      category: "marketing",
      recipientsInput: "+919999000401,A\n+919999000402,B"
    });

    await assert.rejects(
      () => smallSvc.dispatchCampaign(campaign.id),
      (err) => err.code === "INSUFFICIENT_WALLET_BALANCE"
    );

    const topup = smallSvc.topUpWallet({ amountInr: 10, note: "Test credit" });
    assert.equal(topup.wallet.balanceInr, 11.5);

    const res = await smallSvc.dispatchCampaign(campaign.id, { batchDelayMs: 0 });
    assert.equal(res.dispatchedCount, 2);
    assert.equal(res.totalDebitInr, 2.04);
    assert.equal(smallSvc.getWallet().balanceInr, 9.46);
  });

  it("verifies Meta HMAC-SHA256 X-Hub-Signature-256 and fails closed in production when secret missing", () => {
    const raw = JSON.stringify({ entry: [] });
    const secret = "test_meta_app_secret_xyz";
    const goodSig = signMetaPayload(raw, secret);

    assert.equal(verifyMetaSignature(raw, goodSig, { appSecret: secret }).valid, true);
    assert.equal(verifyMetaSignature(raw + " ", goodSig, { appSecret: secret }).valid, false);
    assert.equal(verifyMetaSignature(raw, "sha256=deadbeef", { appSecret: secret }).valid, false);
    assert.equal(verifyMetaSignature(raw, undefined, { appSecret: secret }).valid, false);

    // Fail-closed in production when secret is missing
    const prodNoSecret = verifyMetaSignature(raw, undefined, { appSecret: "", nodeEnv: "production" });
    assert.equal(prodNoSecret.valid, false);
    assert.equal(prodNoSecret.reason, "SECRET_MISSING_FAIL_CLOSED");
  });

  it("ingests Meta webhook statuses monotonically and captures failure reasons", async () => {
    const campaign = svc.createCampaign({
      name: "Webhook Lifecycle Test",
      templateName: "garuda_hook_v1",
      templateBody: "Hi, reply STOP to opt out.",
      category: "marketing",
      recipientsInput: "+919999000501,Alice\n+919999000502,Bob"
    });
    const dispatched = await svc.dispatchCampaign(campaign.id, { batchDelayMs: 0 });
    const [m1, m2] = dispatched.campaign.recipients.map((r) => r.messageId);

    const nowSec = String(Math.floor(Date.now() / 1000));
    svc.processStatusWebhook({
      entry: [{
        changes: [{
          value: {
            statuses: [
              { id: m1, status: "delivered", timestamp: nowSec },
              { id: m1, status: "read", timestamp: nowSec },
              { id: m1, status: "delivered", timestamp: nowSec }, // regression must be ignored
              {
                id: m2,
                status: "failed",
                timestamp: nowSec,
                errors: [{ code: 131026, message: "Message undeliverable" }]
              }
            ]
          }
        }]
      }]
    });

    const updated = svc.getCampaignById(campaign.id);
    assert.equal(updated.recipients[0].status, "read");
    assert.equal(updated.recipients[1].status, "failed");
    assert.equal(updated.recipients[1].errorCode, "131026");
    assert.equal(updated.recipients[1].errorReason, "Message undeliverable");
    assert.equal(updated.summary.read, 1);
    assert.equal(updated.summary.failed, 1);
  });

  it("exports clean CSV & JSON delivery reports and neutralizes CSV formula injection", async () => {
    assert.equal(escapeCsvCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
    assert.equal(escapeCsvCell("+919876543210"), "+919876543210");

    const campaign = svc.createCampaign({
      name: "Export Test",
      templateName: "garuda_exp_v1",
      templateBody: "Hi, reply STOP to opt out.",
      recipientsInput: '+919999000601,"=Evil Name"'
    });
    await svc.dispatchCampaign(campaign.id, { batchDelayMs: 0 });

    const csvReport = svc.generateDeliveryReport(campaign.id, "csv");
    assert.equal(csvReport.contentType, "text/csv; charset=utf-8");
    assert.ok(csvReport.content.includes("Meta Base Cost (INR)"));
    assert.ok(csvReport.content.includes("'=Evil Name"));

    const jsonReport = svc.generateDeliveryReport(campaign.id, "json");
    assert.equal(jsonReport.content.rows.length, 1);
    assert.equal(jsonReport.content.rows[0].phone, "+919999000601");
  });

  it("persists state atomically across service restarts", async () => {
    const c = svc.createCampaign({
      name: "Persistence Check",
      templateName: "garuda_persist_v1",
      templateBody: "Hi, reply STOP to opt out.",
      recipientsInput: "+919999000701,Persist User"
    });
    svc.addSuppression(["+919999000799"], "DND");
    svc.topUpWallet({ amountInr: 250, note: "Reload test" });

    const reloaded = createCampaignService({ dataDir: tmpDir });
    assert.equal(reloaded.getCampaignById(c.id).name, "Persistence Check");
    assert.equal(reloaded.getSuppressionList().length, 1);
    assert.equal(reloaded.getWallet().balanceInr, 5250);
  });

  it("does not false-positive block benign 'slots' wording and preserves leading CSV var columns", () => {
    const benign = runComplianceCheck({
      name: "Appointment Reminder",
      templateName: "garuda_slots_v1",
      templateBody: "Hi {{1}}, your delivery slots for tomorrow are open.",
      category: "utility",
      variableMapping: ["{{name}}"]
    });
    assert.equal(benign.status, "PASS");

    const gamblingSlots = runComplianceCheck({
      name: "Casino Promo",
      templateName: "casino_slots_v1",
      templateBody: "Spin online slots today!",
      category: "marketing"
    });
    assert.equal(gamblingSlots.status, "BLOCK");

    const csv = "city,phone,name\nRaipur,9876543210,Aarav";
    const parsed = svc.parseRecipientsInput(csv);
    assert.equal(parsed.stats.validCount, 1);
    assert.equal(parsed.recipients[0].phone, "+919876543210");
    assert.equal(parsed.recipients[0].name, "Aarav");
    assert.deepEqual(parsed.recipients[0].vars, ["Raipur"]);
  });

  it("ignores unknown webhook statuses, stale updates after failed, and late failed after read", async () => {
    const campaign = svc.createCampaign({
      name: "Webhook Guard Regression",
      templateName: "garuda_guard_v1",
      templateBody: "Hi, reply STOP to opt out.",
      category: "marketing",
      recipientsInput: "+919999000801,One\n+919999000802,Two"
    });
    const dispatched = await svc.dispatchCampaign(campaign.id, { batchDelayMs: 0 });
    const [m1, m2] = dispatched.campaign.recipients.map((r) => r.messageId);
    const nowSec = String(Math.floor(Date.now() / 1000));

    svc.processStatusWebhook({
      entry: [{
        changes: [{
          value: {
            statuses: [
              { id: m1, status: "read", timestamp: nowSec },
              { id: m1, status: "failed", timestamp: nowSec, errors: [{ code: 131026, message: "late fail" }] },
              { id: m1, status: "bogus_status", timestamp: nowSec },
              { id: m2, status: "failed", timestamp: nowSec, errors: [{ code: 131026, message: "hard bounce" }] },
              { id: m2, status: "delivered", timestamp: nowSec },
              { id: m2, status: "sent", timestamp: nowSec }
            ]
          }
        }]
      }]
    });

    const updated = svc.getCampaignById(campaign.id);
    assert.equal(updated.recipients[0].status, "read");
    assert.equal(updated.recipients[1].status, "failed");
    assert.equal(updated.recipients[1].errorCode, "131026");
  });

  it("prevents concurrent double-dispatch and preserves campaigns created during async dispatch", async () => {
    process.env.WA_CAMPAIGN_LIVE_ENABLED = "true";
    process.env.WHATSAPP_CLOUD_API_TOKEN = "test_token";
    process.env.WHATSAPP_PHONE_NUMBER_ID = "123456";

    let releaseFetch;
    const fetchStarted = new Promise((resolve) => {
      releaseFetch = resolve;
    });
    let unblockFetch;
    const fetchGate = new Promise((resolve) => {
      unblockFetch = resolve;
    });

    const slowSvc = createCampaignService({
      dataDir: tmpDir,
      fetchImpl: async () => {
        releaseFetch();
        await fetchGate;
        return { ok: true, status: 200, json: async () => ({ messages: [{ id: "wamid.slow_1" }] }) };
      }
    });

    const c1 = slowSvc.createCampaign({
      name: "In-Flight Campaign",
      templateName: "garuda_slow_v1",
      templateBody: "Hi, reply STOP to opt out.",
      recipientsInput: "+919999000901,Slow User"
    });

    const p1 = slowSvc.dispatchCampaign(c1.id, { dryRun: false, batchDelayMs: 0 });
    await fetchStarted;

    // Duplicate concurrent dispatch must be rejected with 409 DISPATCH_IN_PROGRESS
    await assert.rejects(
      () => slowSvc.dispatchCampaign(c1.id, { dryRun: false, batchDelayMs: 0 }),
      (err) => err.code === "DISPATCH_IN_PROGRESS" && err.status === 409
    );

    // Concurrent campaign created during dispatch must NOT be lost on completion
    const c2 = slowSvc.createCampaign({
      name: "Created Mid-Dispatch",
      templateName: "garuda_mid_v1",
      templateBody: "Hi, reply STOP to opt out.",
      recipientsInput: "+919999000902,Mid User"
    });

    unblockFetch();
    const res = await p1;
    assert.equal(res.dispatchedCount, 1);
    assert.ok(slowSvc.getCampaignById(c2.id), "Campaign created mid-dispatch must persist");
    assert.equal(slowSvc.getCampaignById(c1.id).status, "completed");
  });
});

describe("WhatsApp Campaign Routes — Security, Webhook & HTTP Integration", () => {
  let tmpDir;
  let server;
  const savedEnv = {};
  const envKeys = ["WA_CAMPAIGN_API_TOKEN", "META_APP_SECRET", "WHATSAPP_VERIFY_TOKEN", "NODE_ENV", "WA_CAMPAIGN_LIVE_ENABLED"];

  beforeEach(async () => {
    for (const k of envKeys) {
      savedEnv[k] = process.env[k];
      delete process.env[k];
    }
    tmpDir = makeTempDir();
    const svc = createCampaignService({ dataDir: tmpDir });
    const app = express();
    app.use(express.json({
      verify: (req, _res, buf) => { req.rawBody = buf.toString("utf8"); }
    }));
    app.use("/api/whatsapp-campaigns", createWhatsappCampaignRouter(svc));
    server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    for (const k of envKeys) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("blocks unauthenticated access and fails closed in production without token", async () => {
    process.env.WA_CAMPAIGN_API_TOKEN = "secret_camp_token_123";

    const unauth = await requestJson(server, "GET", "/api/whatsapp-campaigns/overview");
    assert.equal(unauth.status, 401);

    const status = await requestJson(server, "GET", "/api/whatsapp-campaigns/status");
    assert.equal(status.status, 200);
    assert.equal(status.json.authenticated, false);
    assert.equal(status.json.liveEnabled, false);

    const authed = await requestJson(server, "GET", "/api/whatsapp-campaigns/overview", {
      headers: { "x-wa-campaign-token": "secret_camp_token_123" }
    });
    assert.equal(authed.status, 200);
    assert.equal(authed.json.success, true);

    // Production fail-closed when no token env is configured
    delete process.env.WA_CAMPAIGN_API_TOKEN;
    process.env.NODE_ENV = "production";
    const prodDenied = await requestJson(server, "POST", "/api/whatsapp-campaigns/campaigns", { body: { name: "x" } });
    assert.equal(prodDenied.status, 503);
    assert.equal(prodDenied.json.error, "AUTH_NOT_CONFIGURED_FAIL_CLOSED");
  });

  it("handles Meta webhook challenge verification and HMAC-signed status ingestion", async () => {
    process.env.WHATSAPP_VERIFY_TOKEN = "garuda_verify_test_token";
    process.env.META_APP_SECRET = "meta_hmac_secret_test";
    process.env.WA_CAMPAIGN_API_TOKEN = "tok_test";

    // Challenge verification
    const okChallenge = await requestJson(
      server,
      "GET",
      "/api/whatsapp-campaigns/webhook?hub.mode=subscribe&hub.verify_token=garuda_verify_test_token&hub.challenge=CHALLENGE_OK"
    );
    assert.equal(okChallenge.status, 200);
    assert.equal(okChallenge.text, "CHALLENGE_OK");

    const badChallenge = await requestJson(
      server,
      "GET",
      "/api/whatsapp-campaigns/webhook?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=CHALLENGE_OK"
    );
    assert.equal(badChallenge.status, 403);

    // Reject invalid HMAC
    const payloadStr = JSON.stringify({ entry: [] });
    const badSig = await requestJson(server, "POST", "/api/whatsapp-campaigns/webhook", {
      headers: { "x-hub-signature-256": "sha256=invalid" },
      body: payloadStr
    });
    assert.equal(badSig.status, 401);

    // Accept valid HMAC
    const goodSig = await requestJson(server, "POST", "/api/whatsapp-campaigns/webhook", {
      headers: { "x-hub-signature-256": signMetaPayload(payloadStr, "meta_hmac_secret_test") },
      body: payloadStr
    });
    assert.equal(goodSig.status, 200);
    assert.equal(goodSig.json.success, true);
  });

  it("supports end-to-end sample seed, campaign detail, and CSV/JSON export download", async () => {
    process.env.WA_CAMPAIGN_API_TOKEN = "tok_e2e";
    const headers = { Authorization: "Bearer tok_e2e" };

    const seed = await requestJson(server, "POST", "/api/whatsapp-campaigns/demo/seed", { headers });
    assert.equal(seed.status, 201);
    const id = seed.json.campaign.id;

    const csv = await requestJson(server, "GET", `/api/whatsapp-campaigns/campaigns/${id}/export?format=csv`, { headers });
    assert.equal(csv.status, 200);
    assert.ok(csv.headers["content-type"].includes("text/csv"));
    assert.ok(csv.text.includes("GARUDA Enterprise Launch Preview"));
  });

  it("ships sovereign dark dashboard HTML without personal numbers or third-party vendor leaks", () => {
    const htmlPath = path.join(__dirname, "..", "frontend", "public", "wa-campaigns.html");
    assert.ok(fs.existsSync(htmlPath));
    const html = fs.readFileSync(htmlPath, "utf8");
    assert.ok(html.includes("GARUDA OS"));
    assert.ok(html.includes("DRY-RUN SAFE"));
    assert.ok(html.includes("100dvh"));
    assert.ok(!html.includes("9098750362"));
    assert.ok(!html.includes("HDT"));
  });
});
