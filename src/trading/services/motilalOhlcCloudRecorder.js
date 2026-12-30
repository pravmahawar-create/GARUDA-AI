"use strict";

/**
 * GARUDA OS — Read-Only Motilal Oswal MOAPI -> 15m OHLC Cloud Recorder & MongoDB Store
 *
 * - Strictly read-only quote polling (NO order placement, NO Yahoo Finance, NO synthetic bars).
 * - Atomic MongoDB upsert keyed by { symbol, timeframe: "15m", bucketStart }.
 * - Preserves `open` & `firstSampleTs` via $setOnInsert; updates high ($max), low ($min),
 *   close ($set), samples ($inc: 1), and updatedAt atomically.
 * - Opt-in ONLY via ENABLE_MOTILAL_OHLC_CLOUD_RECORDER=true (default: false).
 * - Never logs MONGODB_URI or any broker secrets/tokens.
 */

const DEFAULT_SYMBOLS = Object.freeze([
  "NSE:NIFTY50",
  "NSE:BANKNIFTY",
  "NSE:RELIANCE",
  "NSE:TCS",
  "NSE:HDFCBANK",
  "NSE:INFY"
]);

const DEFAULT_TIMEFRAME = "15m";
const BUCKET_MS = 15 * 60 * 1000;
const DEFAULT_INTERVAL_SEC = 60;
const OFF_HOURS_SLEEP_MS = 60 * 1000;

function sanitizeErrorMessage(err) {
  const raw = String((err && err.message) || err || "UNKNOWN_ERROR");
  return raw
    .replace(/mongodb(\+srv)?:\/\/[^\s"'<>]+/gi, "mongodb://[REDACTED]")
    .replace(/(bearer\s+)[a-z0-9._-]+/gi, "$1[REDACTED]")
    .replace(/(authorization["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, "$1[REDACTED]")
    .replace(/(password|secret|apikey|api_key|token)(["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, "$1$2[REDACTED]")
    .slice(0, 240);
}

function getBucketStartIso(timestampIso) {
  const ms = new Date(timestampIso).getTime();
  const safeMs = Number.isFinite(ms) ? ms : Date.now();
  const bucketMs = Math.floor(safeMs / BUCKET_MS) * BUCKET_MS;
  return new Date(bucketMs).toISOString();
}

function isNseMarketHoursIst(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const istMs = d.getTime() + 5.5 * 60 * 60 * 1000;
  const ist = new Date(istMs);
  const day = ist.getUTCDay(); // 0=Sun, 6=Sat
  if (day === 0 || day === 6) return false;
  const minutesSinceMidnight = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const openMinutes = 9 * 60 + 15; // 09:15 IST
  const closeMinutes = 15 * 60 + 30; // 15:30 IST
  return minutesSinceMidnight >= openMinutes && minutesSinceMidnight <= closeMinutes;
}

function normalizeIsoTimestamp(raw, fallbackDate = new Date()) {
  if (raw !== undefined && raw !== null && raw !== "") {
    const ms = new Date(raw).getTime();
    if (Number.isFinite(ms)) return new Date(ms).toISOString();
  }
  const fallbackMs = fallbackDate instanceof Date ? fallbackDate.getTime() : new Date(fallbackDate).getTime();
  return new Date(Number.isFinite(fallbackMs) ? fallbackMs : Date.now()).toISOString();
}

function normalizeStorageMode(raw) {
  if (raw === undefined || raw === null) return "jsonl";
  const val = String(raw).trim().toLowerCase();
  if (val === "jsonl" || val === "mongo" || val === "both") return val;
  throw new Error(`INVALID_STORAGE_MODE: "${raw}" (expected jsonl | mongo | both)`);
}

function clampIntervalSec(raw, fallback = DEFAULT_INTERVAL_SEC) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 5 || n > 900) return fallback;
  return Math.floor(n);
}

function isCloudRecorderEnabled(env = process.env) {
  return String((env && env.ENABLE_MOTILAL_OHLC_CLOUD_RECORDER) || "false").trim().toLowerCase() === "true";
}

function isDuplicateKeyError(err) {
  if (!err) return false;
  return (
    err.code === 11000 ||
    (err.cause && err.cause.code === 11000) ||
    /E11000|duplicate key/i.test(String(err.message || ""))
  );
}

function resolveModel(customModel) {
  if (customModel) return customModel;
  return require("../../models/MotilalOhlcBar");
}

function buildOhlcUpsertSpec(quote, { timeframe = DEFAULT_TIMEFRAME, now = new Date() } = {}) {
  if (!quote || !quote.symbol) {
    throw new Error("INVALID_QUOTE_SYMBOL");
  }
  const rawPrice = Number(quote.price);
  if (!Number.isFinite(rawPrice) || rawPrice <= 0) {
    throw new Error(`INVALID_QUOTE_PRICE for ${quote.symbol}: ${quote.price}`);
  }
  const price = Number(rawPrice.toFixed(4));
  const sampleTs = normalizeIsoTimestamp(quote.timestamp, now);
  const bucketStart = getBucketStartIso(sampleTs);

  const filter = {
    symbol: String(quote.symbol).trim(),
    timeframe: String(timeframe || DEFAULT_TIMEFRAME).trim(),
    bucketStart
  };

  const update = {
    $setOnInsert: {
      symbol: filter.symbol,
      timeframe: filter.timeframe,
      bucketStart,
      open: price,
      firstSampleTs: sampleTs
    },
    $max: { high: price },
    $min: { low: price },
    $set: {
      close: price,
      lastSampleTs: sampleTs,
      exchange: quote.exchange || "NSE",
      token: quote.token || null,
      dataSource: quote.dataSource || "MOTILAL_MOAPI",
      isBrokerLive: true,
      isSynthetic: false,
      updatedAt: now
    },
    $inc: { samples: 1 }
  };

  return { filter, update, bucketStart, price, sampleTs };
}

async function upsertOhlcBarMongo(quote, options = {}) {
  const model = resolveModel(options.model);
  const { filter, update, bucketStart } = buildOhlcUpsertSpec(quote, {
    timeframe: options.timeframe || DEFAULT_TIMEFRAME,
    now: options.now || new Date()
  });

  const findOpts = {
    upsert: true,
    returnDocument: "after",
    setDefaultsOnInsert: true
  };

  let doc;
  try {
    doc = await model.findOneAndUpdate(filter, update, findOpts);
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;
    // Concurrent insert race on unique index: retry once atomically
    doc = await model.findOneAndUpdate(filter, update, findOpts);
  }

  const plain = doc && typeof doc.toObject === "function" ? doc.toObject() : doc;
  const action = plain && Number(plain.samples) === 1 ? "CREATED" : "UPDATED";
  return {
    action,
    bucketStart,
    bar: plain
  };
}

async function readOhlcBarsMongo(options = {}) {
  const model = resolveModel(options.model);
  const query = {
    timeframe: String(options.timeframe || DEFAULT_TIMEFRAME).trim()
  };

  if (options.symbol) {
    query.symbol = String(options.symbol).trim();
  }
  if (options.from || options.to) {
    query.bucketStart = {};
    if (options.from) {
      const fromMs = new Date(options.from).getTime();
      if (!Number.isFinite(fromMs)) {
        throw new Error(`INVALID_FROM_DATE: "${options.from}"`);
      }
      query.bucketStart.$gte = new Date(fromMs).toISOString();
    }
    if (options.to) {
      const toMs = new Date(options.to).getTime();
      if (!Number.isFinite(toMs)) {
        throw new Error(`INVALID_TO_DATE: "${options.to}"`);
      }
      query.bucketStart.$lte = new Date(toMs).toISOString();
    }
  }

  const limit = Number(options.limit);
  let cursor = model.find(query);
  if (cursor && typeof cursor.sort === "function") {
    cursor = cursor.sort({ bucketStart: 1 });
  }
  if (cursor && typeof cursor.limit === "function" && Number.isFinite(limit) && limit > 0) {
    cursor = cursor.limit(Math.floor(limit));
  }
  if (cursor && typeof cursor.lean === "function") {
    return await cursor.lean();
  }
  const rows = await cursor;
  return Array.isArray(rows) ? rows : [];
}

function createMotilalOhlcCloudRecorder(options = {}) {
  const env = options.env || process.env;
  const symbols = Array.isArray(options.symbols) && options.symbols.length > 0
    ? options.symbols
    : DEFAULT_SYMBOLS;
  const intervalSec = clampIntervalSec(
    options.intervalSec !== undefined ? options.intervalSec : env.MOTILAL_OHLC_INTERVAL_SEC,
    DEFAULT_INTERVAL_SEC
  );
  const offHoursSleepMs = Number.isFinite(Number(options.offHoursSleepMs)) && Number(options.offHoursSleepMs) >= 0
    ? Number(options.offHoursSleepMs)
    : OFF_HOURS_SLEEP_MS;
  const nowFn = typeof options.nowFn === "function" ? options.nowFn : () => new Date();
  const logger = options.logger || console;
  const onPoll = typeof options.onPoll === "function" ? options.onPoll : null;

  let connector = options.connector || null;
  let running = false;
  let timer = null;
  let polling = false;

  const stats = {
    lastPollAt: null,
    lastError: null,
    totalPolls: 0,
    totalUpserts: 0,
    totalSkipped: 0,
    totalErrors: 0
  };

  function getConnector() {
    if (!connector) {
      const { IndianEquityMarketDataConnector } = require("../connectors/indianEquityConnector");
      connector = new IndianEquityMarketDataConnector();
    }
    return connector;
  }

  async function pollOnce() {
    if (polling) return { ok: true, skippedOverlap: true, results: [] };
    polling = true;
    const results = [];
    try {
      const conn = getConnector();
      stats.totalPolls += 1;
      stats.lastPollAt = nowFn().toISOString();

      for (const symbol of symbols) {
        try {
          const quote = await conn.fetchLiveQuote(symbol);
          if (quote && quote.ok && quote.dataSource === "MOTILAL_MOAPI" && quote.isSynthetic === false) {
            const saved = await upsertOhlcBarMongo(quote, {
              model: options.model,
              timeframe: DEFAULT_TIMEFRAME,
              now: nowFn()
            });
            stats.totalUpserts += 1;
            results.push({ ok: true, symbol, ...saved });
          } else {
            stats.totalSkipped += 1;
            results.push({
              ok: false,
              symbol,
              error: (quote && quote.error) || "QUOTE_UNAVAILABLE"
            });
          }
        } catch (err) {
          const safeErr = sanitizeErrorMessage(err);
          stats.totalErrors += 1;
          stats.lastError = safeErr;
          results.push({ ok: false, symbol, error: safeErr });
          if (logger && typeof logger.warn === "function") {
            logger.warn(`[MOTILAL_OHLC_CLOUD] ${symbol} poll error: ${safeErr}`);
          }
        }
      }

      if (onPoll) onPoll(results);
      return { ok: true, results };
    } finally {
      polling = false;
    }
  }

  function scheduleNext(delayMs) {
    if (!running) return;
    timer = setTimeout(async () => {
      timer = null;
      if (!running) return;
      try {
        const now = nowFn();
        if (isNseMarketHoursIst(now)) {
          await pollOnce();
          scheduleNext(intervalSec * 1000);
        } else {
          scheduleNext(offHoursSleepMs);
        }
      } catch (err) {
        const safeErr = sanitizeErrorMessage(err);
        stats.totalErrors += 1;
        stats.lastError = safeErr;
        if (logger && typeof logger.warn === "function") {
          logger.warn(`[MOTILAL_OHLC_CLOUD] loop error: ${safeErr}`);
        }
        scheduleNext(offHoursSleepMs);
      }
    }, delayMs);
    if (timer && typeof timer.unref === "function") {
      timer.unref();
    }
  }

  function start() {
    if (running) return false;
    running = true;
    const now = nowFn();
    if (logger && typeof logger.log === "function") {
      logger.log(
        `[MOTILAL_OHLC_CLOUD] started (interval=${intervalSec}s, symbols=${symbols.length}, storage=mongo, marketOpenNow=${isNseMarketHoursIst(now)})`
      );
    }
    // Kick off first check on next tick so server startup is never blocked
    scheduleNext(0);
    return true;
  }

  function stop() {
    running = false;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (logger && typeof logger.log === "function") {
      logger.log("[MOTILAL_OHLC_CLOUD] stopped");
    }
    return true;
  }

  function getStatus() {
    return {
      running,
      intervalSec,
      storage: "mongo",
      timeframe: DEFAULT_TIMEFRAME,
      symbolsCount: symbols.length,
      ...stats
    };
  }

  return {
    start,
    stop,
    pollOnce,
    getStatus
  };
}

module.exports = {
  DEFAULT_SYMBOLS,
  DEFAULT_TIMEFRAME,
  BUCKET_MS,
  DEFAULT_INTERVAL_SEC,
  OFF_HOURS_SLEEP_MS,
  sanitizeErrorMessage,
  normalizeIsoTimestamp,
  getBucketStartIso,
  isNseMarketHoursIst,
  normalizeStorageMode,
  clampIntervalSec,
  isCloudRecorderEnabled,
  buildOhlcUpsertSpec,
  upsertOhlcBarMongo,
  readOhlcBarsMongo,
  createMotilalOhlcCloudRecorder
};
