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
 *   node scripts/record-motilal-ohlc.js --help
 *   node scripts/record-motilal-ohlc.js --probe
 *   node scripts/record-motilal-ohlc.js --loop [--interval-sec=30]
 *   node scripts/record-motilal-ohlc.js --probe --mongo
 *   node scripts/record-motilal-ohlc.js --loop --mongo --no-jsonl
 *   OHLC_RECORDER_STORAGE=both node scripts/record-motilal-ohlc.js --loop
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
const {
  DEFAULT_SYMBOLS,
  DEFAULT_TIMEFRAME,
  getBucketStartIso,
  isNseMarketHoursIst,
  normalizeStorageMode,
  upsertOhlcBarMongo,
  sanitizeErrorMessage
} = require("../src/trading/services/motilalOhlcCloudRecorder");

const OUT_DIR = path.join(__dirname, "..", "data", "trading", "motilal-ohlc");

function getSymbolFilePath(symbol) {
  const safe = String(symbol).replace(/[^A-Z0-9_-]/gi, "_");
  return path.join(OUT_DIR, `${safe}_15m.jsonl`);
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

function printHelp() {
  console.log(`
GARUDA MOTILAL_MOAPI -> 15m OHLC Recorder (READ-ONLY / NO YAHOO / NO SYNTHETIC)

Usage:
  node scripts/record-motilal-ohlc.js --probe [options]
  node scripts/record-motilal-ohlc.js --loop [options]
  node scripts/record-motilal-ohlc.js --help

Options:
  --probe                  Run a single read-only poll and exit
  --loop                   Poll continuously during NSE hours (Mon-Fri 09:15-15:30 IST)
  --interval-sec=<5..900>  Poll interval in seconds for --loop (default: 30)
  --mongo                  Enable MongoDB upsert persistence (uses MONGODB_URI)
  --no-jsonl               Disable local JSONL file writes
  --storage=<mode>         Storage mode: jsonl | mongo | both (overrides env)
  --help, -h               Show this help and exit

Environment:
  OHLC_RECORDER_STORAGE    jsonl | mongo | both (default: jsonl)
  MONGODB_URI              Required when storage mode is mongo or both
`);
}

function resolveStorageMode(flags, env = process.env) {
  if (flags.storageArg !== null) {
    return normalizeStorageMode(flags.storageArg);
  }
  if (flags.mongo && flags.noJsonl) return "mongo";
  if (flags.mongo) return "both";
  if (flags.noJsonl) return "mongo";
  if (env.OHLC_RECORDER_STORAGE !== undefined && String(env.OHLC_RECORDER_STORAGE).trim() !== "") {
    return normalizeStorageMode(env.OHLC_RECORDER_STORAGE);
  }
  return "jsonl";
}

async function pollOnce(connector, symbols, { storageMode = "jsonl", mongoModel = null } = {}) {
  const useJsonl = storageMode === "jsonl" || storageMode === "both";
  const useMongo = storageMode === "mongo" || storageMode === "both";
  const results = [];

  for (const symbol of symbols) {
    try {
      const quote = await connector.fetchLiveQuote(symbol);
      if (quote && quote.ok && quote.dataSource === "MOTILAL_MOAPI" && quote.isSynthetic === false) {
        let jsonlRes = null;
        let mongoRes = null;

        if (useJsonl) {
          jsonlRes = upsertBar(quote);
        }
        if (useMongo) {
          mongoRes = await upsertOhlcBarMongo(quote, {
            model: mongoModel,
            timeframe: DEFAULT_TIMEFRAME
          });
        }

        const primary = jsonlRes || mongoRes;
        const targets = [];
        if (jsonlRes) targets.push(path.basename(jsonlRes.filePath));
        if (mongoRes) targets.push(`mongo:${mongoRes.action}`);
        results.push({ ok: true, symbol, jsonl: jsonlRes, mongo: mongoRes });
        console.log(
          `  ✔ ${symbol.padEnd(14)} ${primary.action.padEnd(7)} bucket=${primary.bar.bucketStart} O=${primary.bar.open} H=${primary.bar.high} L=${primary.bar.low} C=${primary.bar.close} n=${primary.bar.samples} -> ${targets.join(", ")}`
        );
      } else {
        results.push({ ok: false, symbol, error: (quote && quote.error) || "QUOTE_UNAVAILABLE" });
        console.log(`  ⚠ ${symbol.padEnd(14)} SKIPPED  err=${(quote && quote.error) || "QUOTE_UNAVAILABLE"}`);
      }
    } catch (err) {
      const safeErr = sanitizeErrorMessage(err);
      results.push({ ok: false, symbol, error: safeErr });
      console.log(`  ✖ ${symbol.padEnd(14)} ERROR    err=${safeErr}`);
    }
  }
  return results;
}

function parseArgs(argv) {
  const isHelp = argv.includes("--help") || argv.includes("-h");
  const isProbe = argv.includes("--probe");
  const isLoop = argv.includes("--loop");
  const mongo = argv.includes("--mongo");
  const noJsonl = argv.includes("--no-jsonl");
  let storageArg = null;
  let intervalSec = 30;
  for (const arg of argv) {
    if (arg.startsWith("--interval-sec=")) {
      const v = Number(arg.split("=")[1]);
      if (Number.isFinite(v) && v >= 5 && v <= 900) intervalSec = Math.floor(v);
    } else if (arg.startsWith("--storage=")) {
      storageArg = arg.slice("--storage=".length);
    }
  }
  return { isHelp, isProbe, isLoop, intervalSec, mongo, noJsonl, storageArg };
}

let activeSleepTimer = null;
let activeSleepResolve = null;

function sleep(ms) {
  return new Promise((resolve) => {
    activeSleepResolve = resolve;
    activeSleepTimer = setTimeout(() => {
      activeSleepTimer = null;
      activeSleepResolve = null;
      resolve();
    }, ms);
  });
}

function cancelSleep() {
  if (activeSleepTimer) {
    clearTimeout(activeSleepTimer);
    activeSleepTimer = null;
  }
  if (activeSleepResolve) {
    const fn = activeSleepResolve;
    activeSleepResolve = null;
    fn();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.isHelp) {
    printHelp();
    process.exit(0);
  }
  if (!args.isProbe && !args.isLoop) {
    printHelp();
    process.exit(1);
  }

  let storageMode;
  try {
    storageMode = resolveStorageMode(args, process.env);
  } catch (err) {
    console.error(`CONFIGURATION ERROR: ${sanitizeErrorMessage(err)}`);
    process.exit(1);
  }

  const useJsonl = storageMode === "jsonl" || storageMode === "both";
  const useMongo = storageMode === "mongo" || storageMode === "both";

  if (useJsonl) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
  }

  let mongoose = null;
  if (useMongo) {
    const connectDB = require("../src/database/db");
    const ok = await connectDB();
    if (!ok) {
      console.error("FATAL: MongoDB connection required for storage mode:", storageMode);
      process.exit(2);
    }
    mongoose = require("mongoose");
  }

  const connector = new IndianEquityMarketDataConnector();

  console.log(`\n🦅 GARUDA MOTILAL_MOAPI → 15m OHLC RECORDER (READ-ONLY / NO YAHOO / NO SYNTHETIC)`);
  console.log(`   Mode: ${args.isProbe ? "PROBE (single read-only poll)" : `LOOP (${args.intervalSec}s during 09:15–15:30 IST)`}`);
  console.log(`   Storage: ${storageMode}${useJsonl ? ` (dir=${OUT_DIR})` : ""}${useMongo ? " (mongodb=connected)" : ""}\n`);

  const cleanupMongo = async () => {
    if (mongoose && mongoose.connection && mongoose.connection.readyState !== 0) {
      try {
        await mongoose.disconnect();
      } catch (_) {
        // Ignore disconnect errors during exit
      }
    }
  };

  if (args.isProbe) {
    const results = await pollOnce(connector, DEFAULT_SYMBOLS, { storageMode });
    const okCount = results.filter((r) => r.ok).length;
    console.log(`\n   Summary: ${okCount}/${DEFAULT_SYMBOLS.length} live MOTILAL_MOAPI bars recorded.`);
    await cleanupMongo();
    process.exit(okCount > 0 ? 0 : 2);
  }

  // Loop mode (NSE hours only: 09:15–15:30 IST Mon–Fri)
  let running = true;
  const onStopSignal = () => {
    running = false;
    cancelSleep();
  };
  process.on("SIGINT", onStopSignal);
  process.on("SIGTERM", onStopSignal);

  while (running) {
    const now = new Date();
    if (isNseMarketHoursIst(now)) {
      console.log(`[${now.toISOString()}] Polling live MOTILAL_MOAPI quotes...`);
      await pollOnce(connector, DEFAULT_SYMBOLS, { storageMode });
      if (!running) break;
      await sleep(args.intervalSec * 1000);
    } else {
      console.log(`[${now.toISOString()}] Outside NSE hours (09:15–15:30 IST Mon–Fri). Standby 60s.`);
      await sleep(60 * 1000);
    }
  }

  await cleanupMongo();
}

main().catch((err) => {
  console.error("FATAL MOTILAL RECORDER ERROR:", sanitizeErrorMessage(err));
  process.exit(1);
});
