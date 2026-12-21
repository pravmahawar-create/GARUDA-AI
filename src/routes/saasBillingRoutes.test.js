/**
 * GARUDA SaaS Billing & Multi-Tenant Routing Test Suite
 */

const assert = require("assert");
const crypto = require("crypto");
const http = require("http");

process.env.FOUNDER_ACCESS_PASSWORD = process.env.FOUNDER_ACCESS_PASSWORD || "test_founder_pin_2026_secure";
process.env.FOUNDER_ADMIN_KEY = process.env.FOUNDER_ADMIN_KEY || process.env.FOUNDER_ACCESS_PASSWORD;
process.env.RAZORPAY_KEY_SECRET_TEST = process.env.RAZORPAY_KEY_SECRET_TEST || "test_rzp_hmac_secret_2026";
process.env.SUPABASE_JWT_SECRET = process.env.SUPABASE_JWT_SECRET || "test_supabase_jwt_secret_2026";

let app;
try {
  app = require("../app");
} catch (err) {
  console.error("✘ Failed to load Express app:", err.message);
  process.exit(1);
}

let server;
let port;

function request(method, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method,
        headers: {
          "Content-Type": "application/json",
          ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}),
          ...headers
        }
      },
      (res) => {
        let raw = "";
        res.on("data", (chunk) => {
          raw += chunk;
        });
        res.on("end", () => {
          let parsed;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function run() {
  console.log("▶ Starting SaaS Billing HTTP Server on ephemeral port...");
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      port = server.address().port;
      console.log(`✓ Listening on http://127.0.0.1:${port}`);
      resolve();
    });
  });

  try {
    const founderKey = process.env.FOUNDER_ADMIN_KEY;
    const hB64 = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const pB64 = Buffer.from(JSON.stringify({ sub: "usr_saas_billing_tester", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
    const jSig = crypto.createHmac("sha256", process.env.SUPABASE_JWT_SECRET).update(`${hB64}.${pB64}`).digest("base64url");
    const customerHeaders = { authorization: `Bearer ${hB64}.${pB64}.${jSig}` };

    // Security check: Unauthenticated billing actions blocked with 401 (S-09)
    const unauthSub = await request("GET", "/api/billing/subscription");
    assert.strictEqual(unauthSub.status, 401);
    console.log("✓ Security Check: Unauthenticated /api/billing/subscription blocked with 401 (S-09)");

    // 1. GET /api/billing/plans
    const r1 = await request("GET", "/api/billing/plans");
    assert.strictEqual(r1.status, 200, "Plans should return 200");
    assert.strictEqual(r1.body.success, true);
    assert.strictEqual(r1.body.data.length, 4, "Should have 4 subscription tiers");
    console.log("✓ GET /api/billing/plans passed");

    // 2. GET /api/billing/subscription (authenticated tenant context)
    const r2 = await request("GET", "/api/billing/subscription", null, customerHeaders);
    assert.strictEqual(r2.status, 200);
    assert.strictEqual(r2.body.data.plan, "personal");
    console.log("✓ GET /api/billing/subscription passed");

    // 3. GET /api/billing/usage
    const r3 = await request("GET", "/api/billing/usage", null, customerHeaders);
    assert.strictEqual(r3.status, 200);
    assert.strictEqual(r3.body.data.limits.maxTokensPerMonth, 500000);
    console.log("✓ GET /api/billing/usage passed");

    // 4. POST /api/billing/subscribe
    const r4 = await request("POST", "/api/billing/subscribe", {
      plan: "creator",
      interval: "monthly"
    }, customerHeaders);
    assert.strictEqual(r4.status, 201);
    assert.strictEqual(r4.body.data.amount, 1499);
    const createdOrderId = r4.body.data.orderId || "order_test_001";
    console.log("✓ POST /api/billing/subscribe passed");

    // 5a. Security check: Unpaid / unsigned activate MUST fail with 403 (S-09 bypass closed)
    const r5Blocked = await request("POST", "/api/billing/activate", {
      plan: "creator",
      interval: "monthly",
      paymentId: "pay_forged_without_sig",
      orderId: createdOrderId
    }, customerHeaders);
    assert.strictEqual(r5Blocked.status, 403);
    assert.strictEqual(r5Blocked.body.error, "PAYMENT_VERIFICATION_REQUIRED");
    console.log("✓ Security Check: Unpaid /api/billing/activate without gateway HMAC signature blocked with 403");

    // 5b. POST /api/billing/activate with valid Razorpay HMAC signature
    const payId = "pay_test_active_1";
    const activeRzpSecret =
      process.env.RAZORPAY_KEY_SECRET_LIVE ||
      process.env.RAZORPAY_KEY_SECRET_TEST ||
      process.env.RAZORPAY_WEBHOOK_SECRET_TEST;
    const rzpSig = crypto
      .createHmac("sha256", activeRzpSecret)
      .update(`${createdOrderId}|${payId}`)
      .digest("hex");
    const r5 = await request("POST", "/api/billing/activate", {
      plan: "creator",
      interval: "monthly",
      paymentId: payId,
      orderId: createdOrderId,
      provider: "razorpay",
      razorpaySignature: rzpSig
    }, customerHeaders);
    assert.strictEqual(r5.status, 200);
    assert.strictEqual(r5.body.data.plan, "creator");
    console.log("✓ POST /api/billing/activate passed with verified gateway signature");

    // 6. POST /api/billing/api-keys
    const r6 = await request("POST", "/api/billing/api-keys", {
      name: "Production Worker Key",
      scopes: ["missions:read", "missions:write"]
    }, customerHeaders);
    assert.strictEqual(r6.status, 201);
    assert(r6.body.data.apiKey.startsWith("grd_live_"));
    const createdKeyId = r6.body.data.keyId;
    console.log("✓ POST /api/billing/api-keys passed");

    // 7. GET /api/billing/api-keys
    const r7 = await request("GET", "/api/billing/api-keys", null, customerHeaders);
    assert.strictEqual(r7.status, 200);
    assert.strictEqual(r7.body.data.length, 1);
    assert.strictEqual(r7.body.data[0].keyId, createdKeyId);
    console.log("✓ GET /api/billing/api-keys passed");

    // 8. DELETE /api/billing/api-keys/:id
    const r8 = await request("DELETE", `/api/billing/api-keys/${createdKeyId}`, null, customerHeaders);
    assert.strictEqual(r8.status, 200);
    console.log("✓ DELETE /api/billing/api-keys/:id passed");

    // 8b. POST /api/billing/activate with provider "upi" returns 202 pending_verification
    const testUtr = "4287" + Date.now().toString().slice(-8);
    const testOrderId = `order_sub_upi_test_${Date.now()}`;
    const r8b = await request("POST", "/api/billing/activate", {
      plan: "sme",
      interval: "monthly",
      provider: "upi",
      orderId: testOrderId,
      utr: testUtr
    }, customerHeaders);
    assert.strictEqual(r8b.status, 202);
    assert.strictEqual(r8b.body.status, "pending_verification");
    console.log("✓ POST /api/billing/activate with UPI correctly queued in pending_verification");

    // 8c. SECURITY CHECK: GET /api/billing/admin/pending-upi without auth returns 403
    const r8c_unauth = await request("GET", "/api/billing/admin/pending-upi");
    assert.strictEqual(r8c_unauth.status, 403);
    assert.strictEqual(r8c_unauth.body.error, "SOVEREIGN_FOUNDER_REQUIRED");
    console.log("✓ Security Check: Unauthenticated access to /admin/pending-upi blocked with 403");

    // 8c2. GET /api/billing/admin/pending-upi with founder auth returns 200
    const founderPin = founderKey;
    const r8c = await request("GET", "/api/billing/admin/pending-upi", null, {
      "x-founder-pin": founderPin
    });
    assert.strictEqual(r8c.status, 200);
    assert(r8c.body.data.some(p => p.utr === testUtr));
    console.log("✓ GET /api/billing/admin/pending-upi returns submitted UTR with founder auth");

    // 8d. SECURITY CHECK: POST /api/billing/admin/verify-upi without auth returns 403
    const r8d_unauth = await request("POST", "/api/billing/admin/verify-upi", {
      orderId: testOrderId,
      utr: testUtr,
      action: "approve"
    });
    assert.strictEqual(r8d_unauth.status, 403);
    assert.strictEqual(r8d_unauth.body.error, "SOVEREIGN_FOUNDER_REQUIRED");
    console.log("✓ Security Check: Unauthenticated approval attempt blocked with 403");

    // 8d2. POST /api/billing/admin/verify-upi with founder auth approves and activates subscription
    const r8d = await request("POST", "/api/billing/admin/verify-upi", {
      orderId: testOrderId,
      utr: testUtr,
      action: "approve"
    }, {
      "x-founder-pin": founderPin
    });
    assert.strictEqual(r8d.status, 200);
    assert.strictEqual(r8d.body.status, "active");
    assert.strictEqual(r8d.body.subscription.plan, "sme");
    console.log("✓ POST /api/billing/admin/verify-upi human bank approval activates subscription with founder auth");

    // 9. Retail merchant billing rejects unauthenticated request (401) and works authenticated (400 text required)
    const r9Unauth = await request("POST", "/api/merchant-billing/voice", {});
    assert.strictEqual(r9Unauth.status, 401);
    const r9 = await request("POST", "/api/merchant-billing/voice", {}, customerHeaders);
    assert.strictEqual(r9.status, 400, "Merchant voice without text returns 400");
    assert.strictEqual(r9.body.message, "text required");
    console.log("✓ Retail merchant billing authenticated & mounted on /api/merchant-billing (S-09)");

    // 10. Backward-compatibility alias: /api/billing/voice forwarded to merchant router
    const r10 = await request("POST", "/api/billing/voice", {}, customerHeaders);
    assert.strictEqual(r10.status, 400, "Legacy /api/billing/voice returns 400");
    assert.strictEqual(r10.body.message, "text required");
    console.log("✓ Legacy /api/billing/voice backward-compatibility alias verified");

    console.log("\n All 10 SaaS billing & merchant routing tests PASSED!");
    process.exit(0);
  } finally {
    if (server) {
      server.close();
    }
  }
}

run().catch((err) => {
  console.error("Test failed:", err);
  if (server) server.close();
  process.exit(1);
});
