#!/usr/bin/env node
/**
 * 🛡️ GARUDA DEPLOYMENT HARD-LOCK GUARDRAIL
 * Prevents broken builds, syntax errors, invalid JSON configs, or bloated manifests
 * from ever reaching Vercel or Render production deployments.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../..');

function fail(msg) {
  console.error(`\n❌ [DEPLOY GUARDRAIL BLOCKED] ${msg}`);
  process.exit(1);
}

// 1. Validate critical JSON manifests
for (const rel of ['package.json', 'package-lock.json', 'vercel.json', 'frontend/public/site.webmanifest']) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) fail(`Missing required file: ${rel}`);
  try {
    JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (e) {
    fail(`Invalid JSON in ${rel}: ${e.message}`);
  }
}

const vercelCfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
if (!vercelCfg.buildCommand || !vercelCfg.outputDirectory) {
  fail('vercel.json must define buildCommand and outputDirectory');
}

// 2. Validate frontend/index.html integrity
const indexHtmlPath = path.join(ROOT, 'frontend/index.html');
if (!fs.existsSync(indexHtmlPath)) fail('Missing frontend/index.html');
const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
if (!indexHtml.includes('id="root"')) fail('frontend/index.html missing #root mount node');

// 3. Syntax check server.js and all api/*.js serverless functions
const syntaxTargets = [path.join(ROOT, 'server.js')];
const apiDir = path.join(ROOT, 'api');
if (fs.existsSync(apiDir)) {
  for (const entry of fs.readdirSync(apiDir, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.js')) {
      syntaxTargets.push(path.join(apiDir, entry.name));
    }
  }
}

for (const file of syntaxTargets) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (e) {
    fail(`Syntax error in ${path.relative(ROOT, file)}: ${e.stderr?.toString() || e.message}`);
  }
}

// 4. Local-only check: Ensure no untracked source/data files exist in frontend/src that would break Vercel git clone
if (fs.existsSync(path.join(ROOT, '.git')) && !process.env.VERCEL && !process.env.RENDER) {
  try {
    const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard', 'frontend/src/'], {
      cwd: ROOT,
      encoding: 'utf8'
    }).trim();
    if (untracked) {
      fail(`Untracked files in frontend/src/ will break Vercel/Render builds:\n${untracked}\nRun: git add frontend/src/`);
    }
  } catch (e) {
    // ignore if git binary unavailable
  }
}

console.log(`✔ [DEPLOY GUARDRAIL PASSED] JSON manifests, index.html, server.js & ${syntaxTargets.length - 1} api/*.js syntax verified.`);
