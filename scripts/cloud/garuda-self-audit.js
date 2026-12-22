#!/usr/bin/env node
/**
 * GARUDA Cloud Real Self-Audit & Auto-Diagnosis Engine (₹0 Cost — GitHub Actions)
 *
 * Runs REAL verification against the GARUDA codebase (even when Founder's laptop is OFF):
 * 1. Syntax checks (`node -c`) on all core `src/cli/*.js` modules
 * 2. All tracked CLI test suites (in isolated temp GARUDA_MEMORY_DIR — zero live memory pollution)
 * 3. Deploy guardrails (`verify-deploy-guardrail.js` & `verify-vercel-functions.js`)
 * 4. Privacy & secret leak scan across `src/cli/` and `api/`
 * 5. Optional Vite production build (`--with-build`)
 *
 * Outputs:
 * - Writes `data/memory/cloud_health.json` with exact structured pass/fail proof
 * - If ANY check fails, appends a real actionable failure entry to `data/memory/cloud_lessons.jsonl`
 *   (so GARUDA CLI immediately knows what broke when Founder opens the laptop)
 */

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT_DIR = path.resolve(__dirname, "..", "..");
const MEMORY_DIR = process.env.GARUDA_MEMORY_DIR || path.join(ROOT_DIR, "data", "memory");
const HEALTH_FILE = path.join(MEMORY_DIR, "cloud_health.json");
const LESSONS_FILE = path.join(MEMORY_DIR, "cloud_lessons.jsonl");
const WITH_BUILD = process.argv.includes("--with-build");
const DRY_RUN = process.argv.includes("--dry-run");

const CLI_TESTS = [
  "src/cli/security.test.js",
  "src/cli/browserAgent.test.js",
  "src/cli/sessionManager.test.js",
  "src/cli/toolParser.test.js",
  "src/cli/diffEngine.test.js",
  "src/cli/selfEvolution.test.js",
  "src/cli/contextManager.test.js",
  "src/cli/streamProvider.test.js",
  "src/cli/garudaAgent.test.js"
];

const SECRET_PATTERNS = [
  { name: "FOUNDER_PERSONAL_PHONE", re: /9098750362/ },
  { name: "OPENAI_KEY", re: /sk-[A-Za-z0-9]{20,}/ },
  { name: "GROQ_KEY", re: /gsk_[A-Za-z0-9]{20,}/ },
  { name: "GEMINI_KEY", re: /AIza[0-9A-Za-z_-]{20,}/ },
  { name: "GITHUB_TOKEN", re: /ghp_[A-Za-z0-9]{20,}/ }
];

function tailText(str, max = 500) {
  const s = String(str || "").trim();
  return s.length > max ? s.slice(-max) : s;
}

function runNodeCheck(id, args, envExtra = {}, timeoutMs = 45000) {
  const start = Date.now();
  try {
    execFileSync(process.execPath, args, {
      cwd: ROOT_DIR,
      env: { ...process.env, ...envExtra },
      stdio: ["ignore", "pipe", "pipe"],
      timeout: timeoutMs
    });
    return { id, ok: true, durationMs: Date.now() - start };
  } catch (err) {
    const out = [err.stdout?.toString("utf8"), err.stderr?.toString("utf8"), err.message]
      .filter(Boolean)
      .join("\n");
    return {
      id,
      ok: false,
      durationMs: Date.now() - start,
      exitCode: typeof err.status === "number" ? err.status : 1,
      errorTail: tailText(out, 450)
    };
  }
}

function runSecretScan() {
  const start = Date.now();
  const dirs = ["src/cli", "api", "scripts/cloud"];
  const findings = [];
  for (const relDir of dirs) {
    const fullDir = path.join(ROOT_DIR, relDir);
    if (!fs.existsSync(fullDir)) continue;
    const walk = (d) => {
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, entry.name);
        if (entry.isDirectory()) {
          walk(p);
        } else if (/\.(js|mjs|cjs|json)$/.test(entry.name)) {
          // Skip local-only untracked test fixtures with known fixture strings
          if (entry.name === "phaseP3.test.js") continue;
          const content = fs.readFileSync(p, "utf8");
          for (const pat of SECRET_PATTERNS) {
            if (pat.re.test(content)) {
              findings.push(`${path.relative(ROOT_DIR, p).replace(/\\/g, "/")}:${pat.name}`);
            }
          }
        }
      }
    };
    walk(fullDir);
  }
  return {
    id: "privacy_secret_scan",
    ok: findings.length === 0,
    durationMs: Date.now() - start,
    findings
  };
}

function getCommitSha() {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: ROOT_DIR,
      stdio: ["ignore", "pipe", "ignore"]
    }).toString("utf8").trim();
  } catch (_) {
    return "unknown";
  }
}

function main() {
  const checkedAt = new Date().toISOString();
  const commit = getCommitSha();
  const tmpMemDir = fs.mkdtempSync(path.join(os.tmpdir(), "garuda-self-audit-"));
  const checks = [];

  try {
    // 1. Syntax checks on all core src/cli/*.js
    const cliDir = path.join(ROOT_DIR, "src", "cli");
    const cliFiles = fs.readdirSync(cliDir)
      .filter((f) => f.endsWith(".js") && !f.endsWith(".test.js"))
      .sort();
    for (const file of cliFiles) {
      checks.push(runNodeCheck(`syntax:src/cli/${file}`, ["-c", `src/cli/${file}`], {}, 10000));
    }

    // 2. All tracked CLI test suites (isolated temp GARUDA_MEMORY_DIR)
    for (const testFile of CLI_TESTS) {
      if (!fs.existsSync(path.join(ROOT_DIR, testFile))) continue;
      checks.push(runNodeCheck(`test:${testFile}`, [testFile], { GARUDA_MEMORY_DIR: tmpMemDir }, 45000));
    }

    // 3. Deploy guardrails
    for (const script of [
      "scripts/governance/verify-deploy-guardrail.js",
      "scripts/governance/verify-vercel-functions.js"
    ]) {
      if (fs.existsSync(path.join(ROOT_DIR, script))) {
        checks.push(runNodeCheck(`guardrail:${script}`, [script], {}, 20000));
      }
    }

    // 4. Privacy & secret leak scan (do not self-match pattern regex file!)
    const scanResult = runSecretScan();
    checks.push({
      ...scanResult,
      // Exclude this script itself because it defines the detection regex literal
      findings: scanResult.findings.filter((f) => !f.startsWith("scripts/cloud/garuda-self-audit.js:")),
      ok: scanResult.findings.filter((f) => !f.startsWith("scripts/cloud/garuda-self-audit.js:")).length === 0
    });

    // 5. Optional Vite production build
    if (WITH_BUILD) {
      const start = Date.now();
      try {
        execFileSync(process.platform === "win32" ? "npx.cmd" : "npx", ["vite", "build"], {
          cwd: ROOT_DIR,
          stdio: ["ignore", "pipe", "pipe"],
          timeout: 120000,
          shell: process.platform === "win32"
        });
        checks.push({ id: "build:vite", ok: true, durationMs: Date.now() - start });
      } catch (err) {
        checks.push({
          id: "build:vite",
          ok: false,
          durationMs: Date.now() - start,
          errorTail: tailText([err.stdout?.toString("utf8"), err.stderr?.toString("utf8"), err.message].filter(Boolean).join("\n"), 450)
        });
      }
    }
  } finally {
    try {
      fs.rmSync(tmpMemDir, { recursive: true, force: true });
    } catch (_) {}
  }

  const failed = checks.filter((c) => !c.ok);
  const report = {
    checkedAt,
    commit,
    status: failed.length === 0 ? "HEALTHY" : "DEFECTS_DETECTED",
    totalChecks: checks.length,
    passedChecks: checks.length - failed.length,
    failedChecks: failed.length,
    failures: failed
  };

  if (!DRY_RUN) {
    fs.mkdirSync(MEMORY_DIR, { recursive: true });
    const tmpHealth = `${HEALTH_FILE}.tmp`;
    fs.writeFileSync(tmpHealth, JSON.stringify(report, null, 2) + "\n", "utf8");
    fs.renameSync(tmpHealth, HEALTH_FILE);

    if (failed.length > 0) {
      const summary = failed.map((f) => f.id).slice(0, 5).join(", ");
      const lessonEntry = {
        id: `cloud_audit_fail_${commit}_${Date.now()}`,
        dedupeKey: `audit_fail:${commit}:${summary}`,
        category: "SELF_AUDIT_ALERT",
        source: "garuda-self-audit",
        title: `Self-audit failed on ${commit}: ${failed.length} check(s)`,
        url: "",
        publishedAt: checkedAt,
        fetchedAt: checkedAt,
        verified: true,
        lesson: `ACTION NEEDED on ${commit}: ${failed.length} check(s) failed (${summary}). Inspect data/memory/cloud_health.json.`
      };
      fs.appendFileSync(LESSONS_FILE, JSON.stringify(lessonEntry) + "\n", "utf8");
    }
  }

  console.log(JSON.stringify(report, null, 2));
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main();
}

module.exports = { runSecretScan };
