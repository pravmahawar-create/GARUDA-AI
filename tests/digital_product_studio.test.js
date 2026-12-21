"use strict";

const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const http = require("node:http");
const express = require("express");

const {
  SCORING_WEIGHTS,
  sanitizeSlug,
  computeNicheScore,
  createDigitalProductStudioService,
  StudioError
} = require("../src/services/digitalProductStudioService");

const {
  createDigitalProductRouter
} = require("../src/routes/digitalProductRoutes");

function sha256(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function makeTempDir(prefix = "garuda-dp-test-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function startServer(router) {
  const app = express();
  app.use(express.json());
  app.use("/api/digital-studio", router);
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}/api/digital-studio`
      });
    });
  });
}

function stopServer(server) {
  return new Promise((resolve) => server.close(resolve));
}

describe("Digital Product Studio — Service Unit Tests", () => {
  let tmpRoot;
  let service;

  before(() => {
    tmpRoot = makeTempDir();
    service = createDigitalProductStudioService({ bundlesRoot: tmpRoot });
  });

  after(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("exposes transparent [ESTIMATE] niche scoring and exact weighted formula", () => {
    const result = service.listNiches();
    assert.equal(result.label, "[ESTIMATE]");
    assert.ok(result.disclaimer.includes("[ESTIMATE]"));
    assert.ok(result.niches.length >= 7);

    // Weights must sum to 1.0
    const weightSum = Object.values(SCORING_WEIGHTS).reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(weightSum - 1.0) < 1e-9);

    for (const niche of result.niches) {
      assert.equal(niche.estimateLabel, "[ESTIMATE]");
      const expected =
        Math.round(
          ((niche.demandFit * 0.25 +
            niche.repeatability * 0.20 +
            niche.zeroRtoScore * 0.20 +
            (100 - niche.competitionPressure) * 0.20 +
            (100 - niche.creationEffort) * 0.15) +
            Number.EPSILON) *
            100
        ) / 100;
      assert.equal(niche.compositeScore, expected);
      assert.ok(niche.priceBandInr.min <= niche.priceBandInr.recommended);
      assert.ok(niche.priceBandInr.recommended <= niche.priceBandInr.max);
      assert.ok(niche.priceBandUsd.min <= niche.priceBandUsd.recommended);
    }

    // Default sort descending by compositeScore
    for (let i = 1; i < result.niches.length; i++) {
      assert.ok(result.niches[i - 1].compositeScore >= result.niches[i].compositeScore);
    }

    // Filter works
    const cricket = service.listNiches({ search: "cricket" });
    assert.ok(cricket.niches.some((n) => n.id === "cricket-sports-fan-kits"));
  });

  it("evaluates custom niche ideas honestly and clamps out-of-range scores", () => {
    const scored = service.evaluateCustomNiche({
      name: "AI Prompt Pack for Doctors",
      demandFit: 150, // should clamp to 100
      repeatability: 80,
      competitionPressure: -10, // should clamp to 0
      creationEffort: 20
    });
    assert.equal(scored.label, "[ESTIMATE]");
    assert.equal(scored.niche.demandFit, 100);
    assert.equal(scored.niche.competitionPressure, 0);
    assert.equal(scored.niche.lowCompetitionEdge, 100);
    assert.equal(scored.niche.easeOfCreation, 80);
    assert.equal(scored.niche.compositeScore, 93);
  });

  it("blocks path traversal and malformed slugs strictly", () => {
    const badSlugs = [
      "",
      "   ",
      "../etc/passwd",
      "..\\windows\\system32",
      "foo/../bar",
      "foo/bar",
      "foo\\bar",
      "%2e%2e%2fsecret",
      ".hidden",
      "null\0byte",
      "a"
    ];
    for (const bad of badSlugs) {
      assert.throws(
        () => sanitizeSlug(bad),
        (err) => err instanceof StudioError && err.statusCode === 400,
        `Expected rejection for slug: ${JSON.stringify(bad)}`
      );
    }

    assert.equal(sanitizeSlug("Cricket Super-Fan Kit! 2026"), "cricket-super-fan-kit-2026");
  });

  it("calculates accurate unit economics across Razorpay, Gumroad, and Etsy", () => {
    const econ = service.calculateUnitEconomics({
      priceInr: 1000,
      fxRate: 84,
      refundRatePercent: 0,
      adSpendPerMonthInr: 0,
      creationCostInr: 2000
    });

    assert.equal(econ.label, "[SCENARIO_ESTIMATE]");
    assert.equal(econ.bestNetPlatformId, "razorpay");

    const rzp = econ.platforms.find((p) => p.id === "razorpay");
    // 2% of 1000 = 20, GST 18% on 20 = 3.60 => total 23.60 => net 976.40
    assert.equal(rzp.platformFeeInr, 20);
    assert.equal(rzp.gstOnFeeInr, 3.6);
    assert.equal(rzp.totalFeesInr, 23.6);
    assert.equal(rzp.netPerSaleInr, 976.4);
    assert.equal(rzp.breakEvenOneTimeUnits, Math.ceil(2000 / 976.4));

    const gumroad = econ.platforms.find((p) => p.id === "gumroad");
    // 10% of 1000 = 100 => net 900
    assert.equal(gumroad.platformFeeInr, 100);
    assert.equal(gumroad.totalFeesInr, 100);
    assert.equal(gumroad.netPerSaleInr, 900);

    const etsy = econ.platforms.find((p) => p.id === "etsy");
    // 6.5% (65) + 3% (30) + $0.20*84 (16.80) = 111.80 => net 888.20
    assert.equal(etsy.platformFeeInr, 65);
    assert.equal(etsy.processingFeeInr, 30);
    assert.equal(etsy.listingFeeInr, 16.8);
    assert.equal(etsy.totalFeesInr, 111.8);
    assert.equal(etsy.netPerSaleInr, 888.2);

    // Monthly targets ₹25k / ₹50k / ₹1L with guarantee: false
    assert.equal(rzp.monthlyScenarios.length, 3);
    assert.equal(rzp.monthlyScenarios[0].targetNetProfitInr, 25000);
    assert.equal(rzp.monthlyScenarios[0].unitsNeeded, Math.ceil(25000 / 976.4));
    assert.equal(rzp.monthlyScenarios[0].guarantee, false);
    assert.equal(rzp.monthlyScenarios[2].targetNetProfitInr, 100000);
    assert.equal(rzp.monthlyScenarios[2].unitsNeeded, Math.ceil(100000 / 976.4));
  });

  it("discovers real local disk assets read-only with valid SHA-256 hashes", () => {
    const scan = service.discoverLocalAssets();
    assert.equal(scan.readOnly, true);
    assert.ok(scan.total >= 1, "Expected at least one real asset in data/raipur-posters or data/videos");

    const first = scan.assets[0];
    assert.ok(first.assetId.includes("/"));
    assert.match(first.sha256, /^[a-f0-9]{64}$/);
    assert.ok(first.sizeBytes > 0);
    assert.equal(first.readOnly, true);

    // Verify hash matches actual file on disk
    const realFilePath = path.resolve(__dirname, "..", first.relativePath);
    const actualHash = sha256(fs.readFileSync(realFilePath));
    assert.equal(first.sha256, actualHash);

    // Gracefully handles missing directory
    const emptySvc = createDigitalProductStudioService({
      bundlesRoot: tmpRoot,
      assetDirs: [{ key: "missing", dir: path.join(tmpRoot, "does-not-exist") }]
    });
    const emptyScan = emptySvc.discoverLocalAssets();
    assert.equal(emptyScan.total, 0);
    assert.equal(emptyScan.warnings.length, 1);
  });

  it("rejects traversal in assetIds when generating a bundle", () => {
    assert.throws(
      () =>
        service.generateBundle({
          title: "Evil Pack",
          slug: "evil-pack",
          assetIds: ["raipur-posters/../../package.json"]
        }),
      (err) => err instanceof StudioError && err.code === "PATH_TRAVERSAL_BLOCKED"
    );
  });

  it("generates an atomic verified bundle with SHA-256 checksums, XSS safety, and zero personal phone leak", () => {
    const assets = service.discoverLocalAssets({ type: "image" });
    const chosenIds = assets.assets.slice(0, 2).map((a) => a.assetId);

    const created = service.generateBundle({
      title: "Cricket <script>alert(1)</script> Kit",
      slug: "cricket-verified-test-kit",
      nicheId: "cricket-sports-fan-kits",
      priceInr: 499,
      priceUsd: 11,
      hook: "Call +91 9098750362 for help", // must be redacted!
      assetIds: chosenIds
    });

    assert.equal(created.slug, "cricket-verified-test-kit");
    assert.ok(created.sku.startsWith("GOS-DP-"));

    // All 5 files exist on disk
    const expectedFiles = [
      "manifest.json",
      "listing-copy.md",
      "seo-tags.json",
      "delivery-guide.html",
      "README.txt"
    ];
    for (const f of expectedFiles) {
      assert.ok(fs.existsSync(path.join(created.outputDir, f)), `Missing ${f}`);
    }

    // Verify manifest SHA-256 checksums match actual bytes on disk
    const manifest = JSON.parse(fs.readFileSync(path.join(created.outputDir, "manifest.json"), "utf8"));
    for (const [name, meta] of Object.entries(manifest.files)) {
      const diskBuf = fs.readFileSync(path.join(created.outputDir, name));
      assert.equal(meta.sizeBytes, diskBuf.length);
      assert.equal(meta.sha256, sha256(diskBuf));
    }

    // Verify branding, zero personal phone leak, XSS escape, Etsy tag rules
    const guideHtml = fs.readFileSync(path.join(created.outputDir, "delivery-guide.html"), "utf8");
    assert.ok(guideHtml.includes("praveen@garudaos.in"));
    assert.ok(guideHtml.includes("https://www.garudaos.in"));
    assert.ok(!guideHtml.includes("<script>alert(1)</script>"));
    assert.ok(guideHtml.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(!guideHtml.includes("9098750362"));

    const listingMd = fs.readFileSync(path.join(created.outputDir, "listing-copy.md"), "utf8");
    assert.ok(listingMd.includes("Gumroad Listing Copy"));
    assert.ok(listingMd.includes("Etsy Digital Listing Copy"));
    assert.ok(listingMd.includes("Razorpay Payment Page Copy"));
    assert.ok(listingMd.includes("WhatsApp Broadcast Copy"));
    assert.ok(!listingMd.includes("9098750362"));

    const seoTags = JSON.parse(fs.readFileSync(path.join(created.outputDir, "seo-tags.json"), "utf8"));
    assert.ok(seoTags.etsyTags.length <= 13);
    for (const tag of seoTags.etsyTags) {
      assert.ok(tag.length <= 20, `Etsy tag too long: "${tag}"`);
    }

    // Duplicate without overwrite throws 409
    assert.throws(
      () =>
        service.generateBundle({
          title: "Duplicate",
          slug: "cricket-verified-test-kit"
        }),
      (err) => err instanceof StudioError && err.statusCode === 409
    );

    // List, get, and delete
    assert.equal(service.listBundles().total, 1);
    const loaded = service.getBundle("cricket-verified-test-kit");
    assert.equal(loaded.sku, created.sku);
    const del = service.deleteBundle("cricket-verified-test-kit");
    assert.equal(del.deleted, true);
    assert.equal(service.listBundles().total, 0);
  });
});

describe("Digital Product Studio — HTTP Router & Auth Gating", () => {
  it("fails closed (503) in production when API token is not configured", async () => {
    const tmp = makeTempDir();
    const svc = createDigitalProductStudioService({ bundlesRoot: tmp });
    const router = createDigitalProductRouter({
      service: svc,
      authOptions: { apiToken: "", nodeEnv: "production" }
    });
    const { server, baseUrl } = await startServer(router);
    try {
      const res = await fetch(`${baseUrl}/bundles/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Prod Test Pack" })
      });
      assert.equal(res.status, 503);
      const body = await res.json();
      assert.equal(body.code, "AUTH_NOT_CONFIGURED");
    } finally {
      await stopServer(server);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("enforces Bearer / x-api-key auth on mutating routes and serves full CRUD flow", async () => {
    const tmp = makeTempDir();
    const secret = "garuda-test-secret-token-2026";
    const svc = createDigitalProductStudioService({ bundlesRoot: tmp });
    const router = createDigitalProductRouter({
      service: svc,
      authOptions: { apiToken: secret, nodeEnv: "production" }
    });
    const { server, baseUrl } = await startServer(router);
    try {
      // Read endpoints are accessible
      const health = await fetch(`${baseUrl}/health`);
      assert.equal(health.status, 200);
      const niches = await fetch(`${baseUrl}/niches`);
      assert.equal(niches.status, 200);
      const calc = await fetch(`${baseUrl}/calculator?priceInr=499`);
      assert.equal(calc.status, 200);
      const assets = await fetch(`${baseUrl}/assets`);
      assert.equal(assets.status, 200);

      // Mutating without token => 401
      const noAuth = await fetch(`${baseUrl}/bundles/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: "HTTP Test Pack" })
      });
      assert.equal(noAuth.status, 401);

      // Mutating with wrong token => 401
      const badAuth = await fetch(`${baseUrl}/bundles/generate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer wrong-token"
        },
        body: JSON.stringify({ title: "HTTP Test Pack" })
      });
      assert.equal(badAuth.status, 401);

      // Mutating with valid Bearer token => 201
      const okGen = await fetch(`${baseUrl}/bundles/generate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`
        },
        body: JSON.stringify({ title: "HTTP Test Pack", slug: "http-test-pack", priceInr: 499 })
      });
      assert.equal(okGen.status, 201);
      const genBody = await okGen.json();
      assert.equal(genBody.data.slug, "http-test-pack");

      // Fetch file cleanly
      const manifestRes = await fetch(`${baseUrl}/bundles/http-test-pack/files/manifest.json`);
      assert.equal(manifestRes.status, 200);
      const manifestJson = await manifestRes.json();
      assert.equal(manifestJson.slug, "http-test-pack");

      // Block disallowed filename
      const badFile = await fetch(`${baseUrl}/bundles/http-test-pack/files/secret.env`);
      assert.equal(badFile.status, 400);

      // Delete without token => 401
      const delNoAuth = await fetch(`${baseUrl}/bundles/http-test-pack`, { method: "DELETE" });
      assert.equal(delNoAuth.status, 401);

      // Delete with valid x-api-key => 200
      const delOk = await fetch(`${baseUrl}/bundles/http-test-pack`, {
        method: "DELETE",
        headers: { "x-api-key": secret }
      });
      assert.equal(delOk.status, 200);
    } finally {
      await stopServer(server);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("redacts personal phone variants across all 5 files including manifest and seo-tags", () => {
    const tmp = makeTempDir();
    const svc = createDigitalProductStudioService({ bundlesRoot: tmp });
    try {
      const created = svc.generateBundle({
        title: "Privacy Audit Pack",
        slug: "privacy-audit-pack",
        subtitle: "Direct line 90987-50362",
        hook: "Call +91 90987 50362 or 9098750362",
        tags: ["digital pack", "9098750362"]
      });

      for (const name of ["manifest.json", "listing-copy.md", "seo-tags.json", "delivery-guide.html", "README.txt"]) {
        const text = fs.readFileSync(path.join(created.outputDir, name), "utf8");
        assert.ok(!/90987[\s-]?50362/.test(text), `Phone leak detected in ${name}`);
      }

      // Atomic overwrite leaves no .tmp-* or .bak-* directories behind
      const regen = svc.generateBundle({
        title: "Privacy Audit Pack v2",
        slug: "privacy-audit-pack",
        overwrite: true,
        priceInr: 799
      });
      assert.equal(regen.manifest.title, "Privacy Audit Pack v2");
      assert.equal(regen.manifest.pricing.tiers.starter.priceInr, 799);
      const rootEntries = fs.readdirSync(tmp);
      assert.deepEqual(rootEntries, ["privacy-audit-pack"]);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("keeps /health authConfigured consistent, defaults empty/NaN calculator params, and sets CSP on delivery-guide.html", async () => {
    const tmp = makeTempDir();
    const svc = createDigitalProductStudioService({ bundlesRoot: tmp });
    const prevToken = process.env.DIGITAL_STUDIO_API_TOKEN;
    process.env.DIGITAL_STUDIO_API_TOKEN = "env-token-should-be-ignored-by-override";
    const router = createDigitalProductRouter({
      service: svc,
      authOptions: { apiToken: "", nodeEnv: "production" }
    });
    const { server, baseUrl } = await startServer(router);
    try {
      // /health must respect explicit apiToken: "" override
      const health = await fetch(`${baseUrl}/health`).then((r) => r.json());
      assert.equal(health.authConfigured, false);

      // Empty / invalid query params fall back to defaults (499, 84) instead of 1 or NaN
      const calc = await fetch(`${baseUrl}/calculator?priceInr=&fxRate=notanumber`).then((r) => r.json());
      assert.equal(calc.data.inputs.priceInr, 499);
      assert.equal(calc.data.inputs.fxRate, 84);

      // Generate bundle directly via service and check CSP header on delivery-guide.html
      svc.generateBundle({ title: "CSP Check Pack", slug: "csp-check-pack", priceInr: 499 });
      const guideRes = await fetch(`${baseUrl}/bundles/csp-check-pack/files/delivery-guide.html`);
      assert.equal(guideRes.status, 200);
      assert.equal(guideRes.headers.get("x-content-type-options"), "nosniff");
      assert.equal(
        guideRes.headers.get("content-security-policy"),
        "default-src 'none'; style-src 'unsafe-inline'"
      );
    } finally {
      if (prevToken === undefined) delete process.env.DIGITAL_STUDIO_API_TOKEN;
      else process.env.DIGITAL_STUDIO_API_TOKEN = prevToken;
      await stopServer(server);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("validates frontend/public/digital-studio.html inline script syntax and security markers", () => {
    const htmlPath = path.resolve(__dirname, "..", "frontend", "public", "digital-studio.html");
    const html = fs.readFileSync(htmlPath, "utf8");
    const match = html.match(/<script>([\s\S]*?)<\/script>/);
    assert.ok(match, "Expected inline <script> block in digital-studio.html");
    assert.doesNotThrow(() => new Function(match[1]), "Inline JS must parse cleanly");
    assert.ok(html.includes('sandbox=""'), "Preview iframe should use strict empty sandbox");
    assert.ok(html.includes("data-sort="), "Table headers must wire sortable data-sort attributes");
    assert.ok(html.includes("active-filter"), "Asset filters must toggle active-filter styling");
    assert.ok(!/90987[\s-]?50362/.test(html), "Personal phone must never appear in UI HTML");
  });
});
