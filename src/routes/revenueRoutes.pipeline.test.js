const assert = require("assert");
const crypto = require("crypto");
const http = require("http");
const express = require("express");
process.env.FOUNDER_ADMIN_KEY = process.env.FOUNDER_ADMIN_KEY || "test_founder_pipeline_key";
process.env.RAZORPAY_LIVE_ENABLED = "false";
process.env.RAZORPAY_KEY_ID_TEST = process.env.RAZORPAY_KEY_ID_TEST || "rzp_test_garuda1234";
process.env.RAZORPAY_KEY_SECRET_TEST = process.env.RAZORPAY_KEY_SECRET_TEST || "rzp_test_secret_123456";
process.env.RAZORPAY_WEBHOOK_SECRET_TEST = process.env.RAZORPAY_WEBHOOK_SECRET_TEST || "garuda_webhook_secret_12345";
const authContextMiddleware = require("../middleware/authContextMiddleware");
const revenueRoutes = require("./revenueRoutes");

async function testRevenuePipelineRoutes() {
  console.log("Testing Revenue Pipeline HTTP Routes...\n");

  const app = express();
  app.use(express.json());
  app.use(authContextMiddleware);
  app.use("/api/revenue", revenueRoutes);

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/revenue`;
  const authHeaders = { "x-founder-key": process.env.FOUNDER_ADMIN_KEY };

  try {
    // Unauthenticated access rejected with 401 (S-08)
    const unauth = await fetch(`${baseUrl}/pipeline/metrics`);
    assert.strictEqual(unauth.status, 401);

    // 1. Ingest Lead
    const ingestRes = await fetch(`${baseUrl}/pipeline/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({
        businessName: "Shree Krishna Traders",
        contactName: "Ramesh Sharma",
        phone: "9827001122",
        email: "ramesh@krishnatraders.in",
        category: "kirana_grocery",
        painPoint: "Daily notebook khata management & fast hindi voice billing"
      })
    });
    const ingestJson = await ingestRes.json();
    assert.strictEqual(ingestRes.status, 201);
    assert.strictEqual(ingestJson.success, true);
    const pipelineId = ingestJson.data.pipelineId;
    assert.ok(pipelineId);
    console.log("✔ POST /api/revenue/pipeline/ingest passed");

    // 2. Qualify
    const qualRes = await fetch(`${baseUrl}/pipeline/qualify/${pipelineId}`, { method: "POST", headers: authHeaders });
    const qualJson = await qualRes.json();
    assert.strictEqual(qualRes.status, 200);
    assert.strictEqual(qualJson.data.qualification.status, "QUALIFIED");
    console.log("✔ POST /api/revenue/pipeline/qualify/:id passed");

    // 3. Demonstrate
    const demoRes = await fetch(`${baseUrl}/pipeline/demonstrate/${pipelineId}`, { method: "POST", headers: authHeaders });
    const demoJson = await demoRes.json();
    assert.strictEqual(demoRes.status, 200);
    assert.ok(demoJson.data.demonstration.demoUrl);
    console.log("✔ POST /api/revenue/pipeline/demonstrate/:id passed");

    // 4. Propose
    const propRes = await fetch(`${baseUrl}/pipeline/propose/${pipelineId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ amountINR: 1999 })
    });
    const propJson = await propRes.json();
    assert.strictEqual(propRes.status, 200);
    assert.strictEqual(propJson.data.proposal.quotedAmountINR, 1999);
    console.log("✔ POST /api/revenue/pipeline/propose/:id passed");

    // 5. Checkout
    const checkRes = await fetch(`${baseUrl}/pipeline/checkout/${pipelineId}`, { method: "POST", headers: authHeaders });
    const checkJson = await checkRes.json();
    assert.strictEqual(checkRes.status, 200);
    assert.ok(checkJson.data.checkout.upiString);
    console.log("✔ POST /api/revenue/pipeline/checkout/:id passed");

    // 6. Verify Payment (Negative test: unverified claim)
    const negPayRes = await fetch(`${baseUrl}/pipeline/verify-payment/${pipelineId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ claimText: "Payment ho gaya" })
    });
    assert.strictEqual(negPayRes.status, 400);
    console.log("✔ POST /api/revenue/pipeline/verify-payment/:id blocked unverified claim with HTTP 400");

    // 7. Verify Payment (Positive test: authoritative UTR)
    const posPayRes = await fetch(`${baseUrl}/pipeline/verify-payment/${pipelineId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ utr: "528994829103", authoritative: true, amountINR: 1999 })
    });
    const posPayJson = await posPayRes.json();
    assert.strictEqual(posPayRes.status, 200);
    assert.strictEqual(posPayJson.data.payment.verified, true);
    console.log("✔ POST /api/revenue/pipeline/verify-payment/:id approved authoritative UTR with HTTP 200");

    // 8. Deliver
    const delivRes = await fetch(`${baseUrl}/pipeline/deliver/${pipelineId}`, { method: "POST", headers: authHeaders });
    const delivJson = await delivRes.json();
    assert.strictEqual(delivRes.status, 200);
    assert.strictEqual(delivJson.data.delivery.delivered, true);
    assert.strictEqual(delivJson.data.delivery.manifest.artifacts[0].sha256, "28a57588aafdb8b77e6e4ca415ee43724db0ab02db17d1a95c0f1410cffb4eab");
    console.log("✔ POST /api/revenue/pipeline/deliver/:id generated delivery package with verified SHA-256");

    // 9. Status & Metrics
    const statusRes = await fetch(`${baseUrl}/pipeline/status/${pipelineId}`, { headers: authHeaders });
    const statusJson = await statusRes.json();
    assert.strictEqual(statusRes.status, 200);
    assert.strictEqual(statusJson.data.currentStage, "DELIVER");

    const metricsRes = await fetch(`${baseUrl}/pipeline/metrics`, { headers: authHeaders });
    const metricsJson = await metricsRes.json();
    assert.strictEqual(metricsRes.status, 200);
    assert(metricsJson.data.totalRevenueVerifiedINR >= 1999);
    assert.strictEqual(metricsJson.data.actualRevenueReceivedINR, metricsJson.data.totalRevenueVerifiedINR);
    console.log("✔ GET /api/revenue/pipeline/status and /metrics verified cleanly");

    // 10. ECI-004 Strict Gates + Synthetic Revenue Separation + Razorpay Webhook Signature Verification
    const baselineActualRevenue = metricsJson.data.actualRevenueReceivedINR;
    const baselineSyntheticRevenue = metricsJson.data.syntheticTestRevenueINR || 0;

    const synthIngestRes = await fetch(`${baseUrl}/pipeline/ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({
        businessName: `SYNTHETIC_CLIENT_ECI004_${Date.now()}`,
        contactName: "Synthetic QA",
        phone: "9999900000",
        email: `synth_${Date.now()}@example.invalid`,
        isSynthetic: true,
        strictGates: true
      })
    });
    const synthIngestJson = await synthIngestRes.json();
    assert.strictEqual(synthIngestRes.status, 201);
    const synthId = synthIngestJson.data.pipelineId;

    // Propose in strict mode -> DRAFT
    const synthPropRes = await fetch(`${baseUrl}/pipeline/propose/${synthId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ amountINR: 4999 })
    });
    const synthPropJson = await synthPropRes.json();
    assert.strictEqual(synthPropRes.status, 200);
    assert.strictEqual(synthPropJson.data.proposal.status, "DRAFT");

    // Execute & Checkout blocked before Founder approval
    const blockedExecRes = await fetch(`${baseUrl}/pipeline/execute/${synthId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({})
    });
    const blockedExecJson = await blockedExecRes.json();
    assert.strictEqual(blockedExecRes.status, 400);
    assert.match(blockedExecJson.message, /FOUNDER_APPROVAL_REQUIRED_BEFORE_EXECUTION/);

    const blockedCheckoutRes = await fetch(`${baseUrl}/pipeline/checkout/${synthId}`, {
      method: "POST",
      headers: authHeaders
    });
    const blockedCheckoutJson = await blockedCheckoutRes.json();
    assert.strictEqual(blockedCheckoutRes.status, 400);
    assert.match(blockedCheckoutJson.message, /FOUNDER_APPROVAL_REQUIRED_BEFORE_EXECUTION/);

    // QA before execution must also be blocked on strictGates
    const qaBeforeExecRes = await fetch(`${baseUrl}/pipeline/qa/${synthId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({})
    });
    const qaBeforeExecJson = await qaBeforeExecRes.json();
    assert.strictEqual(qaBeforeExecRes.status, 400);
    assert.match(qaBeforeExecJson.message, /EXECUTION_REQUIRED_BEFORE_QA/);
    console.log("✔ ECI-004 Gate: execute, QA & checkout blocked before Founder approval/execution");

    // Founder approves proposal
    const approveRes = await fetch(`${baseUrl}/pipeline/approve/${synthId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ founderId: "founder_praveen", approvalNote: "Synthetic ECI-004 test" })
    });
    const approveJson = await approveRes.json();
    assert.strictEqual(approveRes.status, 200);
    assert.strictEqual(approveJson.data.proposal.status, "APPROVED");

    // Execute & Checkout succeed after approval
    const execRes = await fetch(`${baseUrl}/pipeline/execute/${synthId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({})
    });
    assert.strictEqual(execRes.status, 200);

    const synthCheckRes = await fetch(`${baseUrl}/pipeline/checkout/${synthId}`, {
      method: "POST",
      headers: authHeaders
    });
    assert.strictEqual(synthCheckRes.status, 200);
    console.log("✔ ECI-004 Gate: Founder approval unlocked execute & checkout");

    // Invalid Razorpay webhook signature blocked
    const rawWebhookBody = JSON.stringify({ event: "payment.captured", payload: { payment: { entity: { id: "pay_rzp_synth_001", amount: 499900 } } } });
    const badSigRes = await fetch(`${baseUrl}/pipeline/verify-payment/${synthId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({
        rawBody: rawWebhookBody,
        razorpaySignature: "0".repeat(64),
        amountINR: 4999
      })
    });
    assert.strictEqual(badSigRes.status, 400);

    // Attacker trying to override webhook secret via req.body.env must be rejected
    const attackerSecret = "attacker_forged_secret_12345";
    const forgedSig = crypto
      .createHmac("sha256", attackerSecret)
      .update(rawWebhookBody)
      .digest("hex");
    const envSpoofRes = await fetch(`${baseUrl}/pipeline/verify-payment/${synthId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({
        rawBody: rawWebhookBody,
        razorpaySignature: forgedSig,
        env: { RAZORPAY_WEBHOOK_SECRET_TEST: attackerSecret },
        amountINR: 4999
      })
    });
    assert.strictEqual(envSpoofRes.status, 400);

    // Empty razorpaySignature with pay_ prefix must not bypass HMAC check
    const emptySigRes = await fetch(`${baseUrl}/pipeline/verify-payment/${synthId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({
        rawBody: rawWebhookBody,
        razorpaySignature: "",
        paymentId: "pay_rzp_bypass_attempt",
        amountINR: 4999
      })
    });
    assert.strictEqual(emptySigRes.status, 400);

    // Valid Razorpay HMAC-SHA256 webhook signature accepted
    const validSig = crypto
      .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET_TEST)
      .update(rawWebhookBody)
      .digest("hex");
    const goodSigRes = await fetch(`${baseUrl}/pipeline/verify-payment/${synthId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({
        rawBody: rawWebhookBody,
        razorpaySignature: validSig,
        paymentId: "pay_rzp_synth_001",
        amountINR: 4999
      })
    });
    const goodSigJson = await goodSigRes.json();
    assert.strictEqual(goodSigRes.status, 200);
    assert.strictEqual(goodSigJson.data.payment.verified, true);
    assert.strictEqual(goodSigJson.data.payment.razorpayVerified, true);
    console.log("✔ ECI-004 Gate: Razorpay HMAC webhook signature verification enforced");

    // Delivery blocked before QA passes
    const blockedDelivRes = await fetch(`${baseUrl}/pipeline/deliver/${synthId}`, {
      method: "POST",
      headers: authHeaders
    });
    const blockedDelivJson = await blockedDelivRes.json();
    assert.strictEqual(blockedDelivRes.status, 400);
    assert.match(blockedDelivJson.message, /DELIVERY_BLOCKED_QA_NOT_PASSED/);

    // Failed QA keeps delivery blocked
    const failQaRes = await fetch(`${baseUrl}/pipeline/qa/${synthId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ passed: false, notes: "Missing checksum" })
    });
    assert.strictEqual(failQaRes.status, 400);

    // Passing QA unlocks delivery
    const passQaRes = await fetch(`${baseUrl}/pipeline/qa/${synthId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders },
      body: JSON.stringify({ passed: true })
    });
    assert.strictEqual(passQaRes.status, 200);

    const synthDelivRes = await fetch(`${baseUrl}/pipeline/deliver/${synthId}`, {
      method: "POST",
      headers: authHeaders
    });
    assert.strictEqual(synthDelivRes.status, 200);
    console.log("✔ ECI-004 Gate: QA gate blocked delivery until QA passed");

    // Verify synthetic revenue separation in metrics
    const finalMetricsRes = await fetch(`${baseUrl}/pipeline/metrics`, { headers: authHeaders });
    const finalMetricsJson = await finalMetricsRes.json();
    assert.strictEqual(finalMetricsRes.status, 200);
    assert.strictEqual(finalMetricsJson.data.actualRevenueReceivedINR, baselineActualRevenue);
    assert.strictEqual(finalMetricsJson.data.syntheticTestRevenueINR, baselineSyntheticRevenue + 4999);
    console.log("✔ ECI-004 Gate: syntheticTestRevenueINR strictly separated from actualRevenueReceivedINR");

    console.log("\nAll Revenue Pipeline HTTP Route Tests PASSED!");
  } finally {
    server.close();
  }
}

testRevenuePipelineRoutes().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
