#!/usr/bin/env node
/**
 * 🦅 GARUDA OS — READ-ONLY MOTILAL OSWAL MOAPI → 15m OHLC CANDLE RECORDER
 *
 * STRICT GOVERNANCE & ANTI-FABRICATION LAW:
 * - Uses ONLY official Motilal Oswal MOAPI read-only live LTP snapshots.
 * - ZERO Yahoo Finance endpoints anywhere.
 * - ZERO synthetic/fabricated bars.
 * - ZERO live order placement (read-only quote polling only).
 * - Persists deduplicated JSONL 15-minute OHLC bars under data/trading/motilal-ohlc/.
 *
 * Usage:
 *   node scripts/record-motilal-ohlc.js --probe
 *   node scripts/record-motilal-ohlc.js --loop [--interval-sec=30]
 */

const fs = require("fs");
const path = require("path");

function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv(path.join(__dirname, "..", ".env"));

const { IndianEquityMarketDataConnector } = require("../src/trading/connectors/indianEquityConnector");

const DEFAULT_SYMBOLS = [
  "NSE:NIFTY50",
  "NSE:BANKNIFTY",
  "NSE:RELIANCE",
  "NSE:TCS",
  "NSE:HDFCBANK",
  "NSE:INFY"
];

const OUT_DIR = path.join(__dirname, "..", "data", "trading", "motilal-ohlc");
const BUCKET_MS = 15 * 60 * 1000;

function getBucketStartIso(timestampIso) {
  const ms = new Date(timestampIso).getTime();
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  const bucketMs = Math.floor(safeMs / BUCKET_MS) * BUCKET_MS;
  return new Date(bucketMs).toISOString();
}

function getSymbolFilePath(symbol) {
  const safe = String(symbol).replace(/[^A-Z0-9_-]/gi, "_");
  return path.join(OUT_DIR, `${safe}_15m.jsonl`);
}

function isNseMarketHoursIst(now = new Date()) {
  // Convert UTC timestamp to IST (UTC+5:30)
  const istMs = now.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const day = ist.getUTCDay(); // 0=Sun, 6=Sat
  if (day === 0 || day === 6) return false;
  const minutesSinceMidnight = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const openMinutes = 9 * 60 + 15; // 09:15 IST
  const closeMinutes = 15 * 60 + 30; // 15:30 IST
  return minutesSinceMidnight >= openMinutes && minutesSinceMidnight <= closeMinutes;
}

function readJsonlBars(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8").trim();
  if (!raw) return [];
  const bars = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const obj = JSON.parse(trimmed);
      if (obj && obj.bucketStart) bars.push(obj);
    } catch (_) {
      // Skip malformed trailing line cleanly rather than crashing recorder
    }
  }
  return bars;
}

function writeJsonlBarsAtomic(filePath, bars) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  const payload = bars.map((b) => JSON.stringify(b)).join("\n") + (bars.length ? "\n" : "");
  fs.writeFileSync(tmpPath, payload, "utf8");
  fs.renameSync(tmpPath, filePath);
}

function upsertBar(quote) {
  const price = Number(quote.price);
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error(`INVALID_QUOTE_PRICE for ${quote.symbol}: ${quote.price}`);
  }
  const sampleTs = quote.timestamp || new Date().toISOString();
  const bucketStart = getBucketStartIso(sampleTs);
  const filePath = getSymbolFilePath(quote.symbol);
  const bars = readJsonlBars(filePath);

  const existingIdx = bars.findIndex((b) => b.bucketStart === bucketStart);
  let bar;
  let action;

  if (existingIdx >= 0) {
    const prev = bars[existingIdx];
    const sampleMs = new Date(sampleTs).getTime();
    const prevLastMs = new Date(prev.lastSampleTs || 0).getTime();
    if (Number.isFinite(sampleMs) && Number.isFinite(prevLastMs) && sampleMs < prevLastMs) {
      return { action: "IGNORED_STALE", filePath, bar: prev, totalBars: bars.length };
    }
    bar = {
      ...prev,
      high: Number(Math.max(prev.high, price).toFixed(4)),
      low: Number(Math.min(prev.low, price).toFixed(4)),
      close: Number(price.toFixed(4)),
      samples: Number(prev.samples || 1) + 1,
      lastSampleTs: sampleTs,
      dataSource: quote.dataSource || "MOTILAL_MOAPI",
      isBrokerLive: true,
      isSynthetic: false
    };
    bars[existingIdx] = bar;
    action = "UPDATED";
  } else {
    bar = {
      symbol: quote.symbol,
      timeframe: "15M",
      bucketStart,
      open: Number(price.toFixed(4)),
      high: Number(price.toFixed(4)),
      low: Number(price.toFixed(4)),
      close: Number(price.toFixed(4)),
      samples: 1,
      firstSampleTs: sampleTs,
      lastSampleTs: sampleTs,
      exchange: quote.exchange || "NSE",
      token: quote.token || null,
      dataSource: quote.dataSource || "MOTILAL_MOAPI",
      isBrokerLive: true,
      isSynthetic: false
    };
    bars.push(bar);
    bars.sort((a, b) => new Date(a.bucketStart).getTime() - new Date(b.bucketStart).getTime());
    action = "CREATED";
  }

  writeJsonlBarsAtomic(filePath, bars);
  return { action, filePath, bar, totalBars: bars.length };
}

async function pollOnce(connector, symbols) {
  const results = [];
  for (const symbol of symbols) {
    try {
      const quote = await connector.fetchLiveQuote(symbol);
      if (quote && quote.ok && quote.dataSource === "MOTILAL_MOAPI" && quote.isSynthetic === false) {
        const saved = upsertBar(quote);
        results.push({ ok: true, symbol, ...saved });
        console.log(
          `  ✔ ${symbol.padEnd(14)} ${saved.action.padEnd(7)} bucket=${saved.bar.bucketStart} O=${saved.bar.open} H=${saved.bar.high} L=${saved.bar.low} C=${saved.bar.close} n=${saved.bar.samples} -> ${path.basename(saved.filePath)}`
        );
      } else {
        results.push({ ok: false, symbol, error: (quote && quote.error) || "QUOTE_UNAVAILABLE" });
        console.log(`  ⚠ ${symbol.padEnd(14)} SKIPPED  err=${(quote && quote.error) || "QUOTE_UNAVAILABLE"}`);
      }
    } catch (err) {
      results.push({ ok: false, symbol, error: err.message });
      console.log(`  ✖ ${symbol.padEnd(14)} ERROR    err=${err.message}`);
    }
  }
  return results;
}

function parseArgs(argv) {
  const isProbe = argv.includes("--probe");
  const isLoop = argv.includes("--loop");
  let intervalSec = 30;
  for (const arg of argv) {
    if (arg.startsWith("--interval-sec=")) {
      const v = Number(arg.split("=")[1]);
      if (Number.isFinite(v) && v >= 5 && v <= 900) intervalSec = Math.floor(v);
    }
  }
  return { isProbe, isLoop, intervalSec };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const { isProbe, isLoop, intervalSec } = parseArgs(process.argv.slice(2));
  if (!isProbe && !isLoop) {
    console.log("Usage: node scripts/record-motilal-ohlc.js --probe | --loop [--interval-sec=30]");
    process.exit(1);
  }

  fs.mkdirSync(OUT_DIR, { recursive: true });
  const connector = new IndianEquityMarketDataConnector();

  console.log(`\n🦅 GARUDA MOTILAL_MOAPI → 15m OHLC RECORDER (READ-ONLY / NO YAHOO / NO SYNTHETIC)`);
  console.log(`   Mode: ${isProbe ? "PROBE (single read-only poll)" : `LOOP (${intervalSec}s during 09:15–15:30 IST)`}`);
  console.log(`   Output: ${OUT_DIR}\n`);

  if (isProbe) {
    const results = await pollOnce(connector, DEFAULT_SYMBOLS);
    const okCount = results.filter((r) => r.ok).length;
    console.log(`\n   Summary: ${okCount}/${DEFAULT_SYMBOLS.length} live MOTILAL_MOAPI bars recorded.`);
    process.exit(okCount > 0 ? 0 : 2);
  }

  // Loop mode (NSE hours only: 09:15–15:30 IST Mon–Fri)
  let running = true;
  process.on("SIGINT", () => { running = false; });
  process.on("SIGTERM", () => { running = false; });

  while (running) {
    const now = new Date();
    if (isNseMarketHoursIst(now)) {
      console.log(`[${now.toISOString()}] Polling live MOTILAL_MOAPI quotes...`);
      await pollOnce(connector, DEFAULT_SYMBOLS);
      await sleep(intervalSec * 1000);
    } else {
      console.log(`[${now.toISOString()}] Outside NSE hours (09:15–15:30 IST Mon–Fri). Standby 60s.`);
      await sleep(60 * 1000);
    }
  }
}

main().catch((err) => {
  console.error("FATAL MOTILAL RECORDER ERROR:", err);
  process.exit(1);
});
