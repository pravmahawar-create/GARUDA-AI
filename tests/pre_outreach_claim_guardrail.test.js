"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { verifyTargetOutageClaim } = require("../scripts/governance/pre-outreach-verifier");

test("blocks outreach claiming site is down/crash when https://www. returns HTTP 200", async () => {
  const fakeFetch = async (url) => {
    if (url === "https://www.snhclinics.com") return { status: 200 };
    throw new Error("connection refused");
  };
  const res = await verifyTargetOutageClaim(
    "snhclinics.com",
    "aapki website (snhclinics.com) abhi live users ke liye down/crash dikh rahi hai",
    fakeFetch
  );
  assert.equal(res.valid, false);
  assert.equal(res.code, "ABORTED_UNVERIFIED_OUTAGE_CLAIM");
  assert.equal(res.status, 200);
});

test("allows outreach when no outage claim is made", async () => {
  const res = await verifyTargetOutageClaim(
    "snhclinics.com",
    "24/7 AI WhatsApp appointment receptionist live demo"
  );
  assert.equal(res.valid, true);
  assert.equal(res.skipped, true);
});
