#!/usr/bin/env node
/**
 * GARUDA Cloud Autonomous Learner (₹0 Cost — Runs on GitHub Actions Cron)
 *
 * Purpose:
 * - Runs on a schedule even when Founder's laptop is completely OFF.
 * - Fetches REAL, public, verified engineering / AI / security feeds from an explicit HTTPS allowlist.
 * - Stores ONLY verified fetched metadata (title, source, URL, publishedAt, fetchedAt) — ZERO fabricated claims.
 * - Deduplicates against existing `data/memory/cloud_lessons.jsonl` and redacts sensitive patterns.
 * - Writes `data/memory/cloud_status.json` with exact run telemetry.
 *
 * Usage:
 *   node scripts/cloud/garuda-cloud-learner.js            # live append to data/memory/cloud_lessons.jsonl
 *   node scripts/cloud/garuda-cloud-learner.js --dry-run  # fetch & print without modifying files
 */

"use strict";

const fs = require("fs");
const path = require("path");
const https = require("https");

const ROOT_DIR = path.resolve(__dirname, "..", "..");
const MEMORY_DIR = process.env.GARUDA_MEMORY_DIR || path.join(ROOT_DIR, "data", "memory");
const CLOUD_LESSONS_FILE = path.join(MEMORY_DIR, "cloud_lessons.jsonl");
const CLOUD_STATUS_FILE = path.join(MEMORY_DIR, "cloud_status.json");
const MAX_LESSONS_KEEP = 500;
const REQUEST_TIMEOUT_MS = 12000;
const MAX_RESPONSE_BYTES = 1024 * 1024; // 1 MB cap per source
const DRY_RUN = process.argv.includes("--dry-run");

const ALLOWED_SOURCES = Object.freeze([
  {
    id: "hn_ai_agents",
    category: "AI_AGENTS",
    label: "Hacker News (AI Agents & Coding)",
    url: "https://hn.algolia.com/api/v1/search_by_date?query=AI%20agent%20coding%20CLI&tags=story&hitsPerPage=8"
  },
  {
    id: "hn_security",
    category: "SECURITY",
    label: "Hacker News (Node/LLM Security)",
    url: "https://hn.algolia.com/api/v1/search_by_date?query=LLM%20security%20OR%20Node.js%20vulnerability&tags=story&hitsPerPage=6"
  },
  {
    id: "github_trending_node",
    category: "GITHUB_RELEASES",
    label: "GitHub Recent Releases (nodejs/node)",
    url: "https://api.github.com/repos/nodejs/node/releases?per_page=3"
  },
  {
    id: "github_ollama_releases",
    category: "LOCAL_AI",
    label: "GitHub Recent Releases (ollama/ollama)",
    url: "https://api.github.com/repos/ollama/ollama/releases?per_page=3"
  }
]);

const ALLOWED_HOSTS = new Set(["hn.algolia.com", "api.github.com"]);

function redactText(text, maxLen = 220) {
  let out = String(text || "").replace(/\s+/g, " ").trim();
  out = out.replace(/(?:\+?91[\s-]?)?0?[6-9]\d{9}/g, "[PHONE_REDACTED]");
  out = out.replace(/(?:sk|gsk|ghp|AIza)[A-Za-z0-9_-]{12,}/g, "[SECRET_REDACTED]");
  if (out.length > maxLen) {
    out = out.slice(0, maxLen - 3) + "...";
  }
  return out;
}

function safeHttpsGetJson(rawUrl) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch (err) {
      return reject(new Error(`Invalid URL: ${rawUrl}`));
    }
    if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.has(parsed.hostname)) {
      return reject(new Error(`Blocked host/protocol: ${parsed.origin}`));
    }

    const req = https.get(
      {
        hostname: parsed.hostname,
        path: parsed.pathname + parsed.search,
        headers: {
          "User-Agent": "GARUDA-Cloud-Learner/1.0 (+https://www.garudaos.in)",
          "Accept": "application/json"
        },
        timeout: REQUEST_TIMEOUT_MS
      },
      (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode} from ${parsed.hostname}`));
        }
        let totalBytes = 0;
        const chunks = [];
        res.on("data", (chunk) => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            req.destroy(new Error(`Response exceeded ${MAX_RESPONSE_BYTES} bytes`));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          try {
            const body = Buffer.concat(chunks).toString("utf8");
            resolve(JSON.parse(body));
          } catch (err) {
            reject(new Error(`JSON parse failed from ${parsed.hostname}: ${err.message}`));
          }
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error(`Timeout after ${REQUEST_TIMEOUT_MS}ms`)));
    req.on("error", reject);
  });
}

function loadExistingKeys() {
  const keys = new Set();
  const lines = [];
  if (!fs.existsSync(CLOUD_LESSONS_FILE)) {
    return { keys, lines };
  }
  const rawLines = fs.readFileSync(CLOUD_LESSONS_FILE, "utf8").split(/\r?\n/).filter(Boolean);
  for (const line of rawLines) {
    try {
      const parsed = JSON.parse(line);
      if (parsed && parsed.dedupeKey) {
        keys.add(String(parsed.dedupeKey));
      } else if (parsed && parsed.url) {
        keys.add(String(parsed.url).toLowerCase());
      }
      lines.push(line);
    } catch (_) {
      // Skip malformed line defensively
    }
  }
  return { keys, lines };
}

function extractEntries(source, payload, fetchedAt) {
  const entries = [];
  if (source.id.startsWith("hn_")) {
    const hits = Array.isArray(payload?.hits) ? payload.hits : [];
    for (const hit of hits) {
      const title = redactText(hit.title || "", 150);
      if (!title || title.length < 10) continue;
      const targetUrl = String(hit.url || `https://news.ycombinator.com/item?id=${hit.objectID || ""}`).trim();
      const dedupeKey = `hn:${hit.objectID || targetUrl.toLowerCase()}`;
      entries.push({
        id: `cloud_${source.id}_${hit.objectID || Date.now()}`,
        dedupeKey,
        category: source.category,
        source: source.label,
        title,
        url: targetUrl,
        publishedAt: hit.created_at || fetchedAt,
        fetchedAt,
        verified: true,
        lesson: `${title} (${targetUrl})`
      });
    }
  } else if (source.id.startsWith("github_")) {
    const releases = Array.isArray(payload) ? payload : [];
    for (const rel of releases) {
      if (rel.draft) continue;
      const repoLabel = source.id.includes("ollama") ? "ollama/ollama" : "nodejs/node";
      const tag = redactText(rel.tag_name || rel.name || "", 60);
      if (!tag) continue;
      const targetUrl = String(rel.html_url || "").trim();
      const dedupeKey = `gh:${repoLabel}:${tag}`;
      const title = `${repoLabel} release ${tag}${rel.prerelease ? " (pre-release)" : ""}`;
      entries.push({
        id: `cloud_${source.id}_${tag.replace(/[^a-zA-Z0-9._-]/g, "_")}`,
        dedupeKey,
        category: source.category,
        source: source.label,
        title,
        url: targetUrl,
        publishedAt: rel.published_at || fetchedAt,
        fetchedAt,
        verified: true,
        lesson: `${title} (${targetUrl})`
      });
    }
  }
  return entries;
}

async function runCloudLearner() {
  const fetchedAt = new Date().toISOString();
  const { keys: existingKeys, lines: existingLines } = loadExistingKeys();
  const newEntries = [];
  const sourceTelemetry = [];

  for (const source of ALLOWED_SOURCES) {
    try {
      const payload = await safeHttpsGetJson(source.url);
      const extracted = extractEntries(source, payload, fetchedAt);
      let added = 0;
      for (const entry of extracted) {
        if (!existingKeys.has(entry.dedupeKey)) {
          existingKeys.add(entry.dedupeKey);
          newEntries.push(entry);
          added++;
        }
      }
      sourceTelemetry.push({ id: source.id, ok: true, fetched: extracted.length, added });
    } catch (err) {
      sourceTelemetry.push({ id: source.id, ok: false, error: redactText(err.message, 160), fetched: 0, added: 0 });
    }
  }

  const succeededSources = sourceTelemetry.filter((s) => s.ok).length;
  const status = {
    lastRunAt: fetchedAt,
    dryRun: DRY_RUN,
    status: succeededSources > 0 ? "OK" : "ALL_SOURCES_FAILED",
    sourcesTotal: ALLOWED_SOURCES.length,
    sourcesSucceeded: succeededSources,
    newLessonsAdded: newEntries.length,
    totalStoredLessons: Math.min(MAX_LESSONS_KEEP, existingLines.length + newEntries.length),
    sources: sourceTelemetry
  };

  if (!DRY_RUN) {
    fs.mkdirSync(MEMORY_DIR, { recursive: true });
    if (newEntries.length > 0) {
      const merged = [...existingLines, ...newEntries.map((e) => JSON.stringify(e))];
      const bounded = merged.slice(-MAX_LESSONS_KEEP);
      const tmpLessons = `${CLOUD_LESSONS_FILE}.tmp`;
      fs.writeFileSync(tmpLessons, bounded.join("\n") + "\n", "utf8");
      fs.renameSync(tmpLessons, CLOUD_LESSONS_FILE);
    }
    const tmpStatus = `${CLOUD_STATUS_FILE}.tmp`;
    fs.writeFileSync(tmpStatus, JSON.stringify(status, null, 2) + "\n", "utf8");
    fs.renameSync(tmpStatus, CLOUD_STATUS_FILE);
  }

  console.log(JSON.stringify(status, null, 2));
  if (DRY_RUN && newEntries.length > 0) {
    console.log("\nSAMPLE_NEW_ENTRIES:");
    for (const e of newEntries.slice(0, 5)) {
      console.log(`- [${e.category}] ${e.lesson}`);
    }
  }

  if (succeededSources === 0) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  runCloudLearner().catch((err) => {
    console.error("CLOUD_LEARNER_FATAL:", err.message);
    process.exit(1);
  });
}

module.exports = { runCloudLearner, extractEntries, redactText, ALLOWED_SOURCES };
