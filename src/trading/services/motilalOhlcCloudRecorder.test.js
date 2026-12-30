"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
  DEFAULT_TIMEFRAME,
  DEFAULT_INTERVAL_SEC,
  sanitizeErrorMessage,
  getBucketStartIso,
  isNseMarketHoursIst,
  normalizeStorageMode,
  normalizeIsoTimestamp,
  isCloudRecorderEnabled,
  upsertOhlcBarMongo,
  readOhlcBarsMongo,
  createMotilalOhlcCloudRecorder
} = require("./motilalOhlcCloudRecorder");

function createMockOhlcModel({ failFirstUpsertWith11000 = false } = {}) {
  const store = new Map();
  let failedOnce = false;

  const keyOf = (filter) => `${filter.symbol}|${filter.timeframe}|${filter.bucketStart}`;

  return {
    _store: store,
    async findOneAndUpdate(filter, update, _opts) {
      if (failFirstUpsertWith11000 && !failedOnce) {
        failedOnce = true;
        const err = new Error("E11000 duplicate key error collection");
        err.code = 11000;
        throw err;
      }

      const key = keyOf(filter);
      let doc = store.get(key);
      if (!doc) {
        doc = { ...(update.$setOnInsert || {}), samples: 0 };
        if (update.$max) {
          for (const [k, v] of Object.entries(update.$max)) doc[k] = v;
        }
        if (update.$min) {
          for (const [k, v] of Object.entries(update.$min)) doc[k] = v;
        }
      } else {
        if (update.$max) {
          for (const [k, v] of Object.entries(update.$max)) {
            doc[k] = doc[k] === undefined ? v : Math.max(doc[k], v);
          }
        }
        if (update.$min) {
          for (const [k, v] of Object.entries(update.$min)) {
            doc[k] = doc[k] === undefined ? v : Math.min(doc[k], v);
          }
        }
      }

      if (update.$set) {
        Object.assign(doc, update.$set);
      }
      if (update.$inc) {
        for (const [k, v] of Object.entries(update.$inc)) {
          doc[k] = Number(doc[k] || 0) + v;
        }
      }

      store.set(key, doc);
      return { ...doc };
    },
    find(query = {}) {
      let rows = Array.from(store.values()).filter((row) => {
        if (query.timeframe && row.timeframe !== query.timeframe) return false;
        if (query.symbol && row.symbol !== query.symbol) return false;
        if (query.bucketStart) {
          if (query.bucketStart.$gte && row.bucketStart < query.bucketStart.$gte) return false;
          if (query.bucketStart.$lte && row.bucketStart > query.bucketStart.$lte) return false;
        }
        return true;
      });
      return {
        sort(spec) {
          if (spec && spec.bucketStart === 1) {
            rows.sort((a, b) => a.bucketStart.localeCompare(b.bucketStart));
          } else if (spec && spec.bucketStart === -1) {
            rows.sort((a, b) => b.bucketStart.localeCompare(a.bucketStart));
          }
          return this;
        },
        limit(n) {
          rows = rows.slice(0, n);
          return this;
        },
        async lean() {
          return rows.map((r) => ({ ...r }));
        }
      };
    }
  };
}

describe("motilalOhlcCloudRecorder", () => {
  it("aligns timestamps to 15-minute UTC buckets", () => {
    assert.equal(getBucketStartIso("2026-12-30T03:52:41.123Z"), "2026-12-30T03:45:00.000Z");
    assert.equal(getBucketStartIso("2026-12-30T04:00:00.000Z"), "2026-12-30T04:00:00.000Z");
  });

  it("checks NSE market hours accurately in IST (Mon-Fri 09:15-15:30 IST)", () => {
    // 2026-12-30 is Wednesday
    assert.equal(isNseMarketHoursIst(new Date("2026-12-30T03:44:59.000Z")), false); // 09:14:59 IST
    assert.equal(isNseMarketHoursIst(new Date("2026-12-30T03:45:00.000Z")), true);  // 09:15:00 IST
    assert.equal(isNseMarketHoursIst(new Date("2026-12-30T06:30:00.000Z")), true);  // 12:00:00 IST
    assert.equal(isNseMarketHoursIst(new Date("2026-12-30T10:00:00.000Z")), true);  // 15:30:00 IST
    assert.equal(isNseMarketHoursIst(new Date("2026-12-30T10:01:00.000Z")), false); // 15:31:00 IST

    // Weekend: 2026-12-26 Sat, 2026-12-27 Sun
    assert.equal(isNseMarketHoursIst(new Date("2026-12-26T05:00:00.000Z")), false);
    assert.equal(isNseMarketHoursIst(new Date("2026-12-27T05:00:00.000Z")), false);
  });

  it("keeps cloud recorder strictly opt-in (default false)", () => {
    assert.equal(isCloudRecorderEnabled({}), false);
    assert.equal(isCloudRecorderEnabled({ ENABLE_MOTILAL_OHLC_CLOUD_RECORDER: "false" }), false);
    assert.equal(isCloudRecorderEnabled({ ENABLE_MOTILAL_OHLC_CLOUD_RECORDER: "1" }), false);
    assert.equal(isCloudRecorderEnabled({ ENABLE_MOTILAL_OHLC_CLOUD_RECORDER: "true" }), true);
    assert.equal(isCloudRecorderEnabled({ ENABLE_MOTILAL_OHLC_CLOUD_RECORDER: " TRUE " }), true);
  });

  it("normalizes storage modes and rejects invalid or empty values", () => {
    assert.equal(normalizeStorageMode(undefined), "jsonl");
    assert.equal(normalizeStorageMode(null), "jsonl");
    assert.equal(normalizeStorageMode("mongo"), "mongo");
    assert.equal(normalizeStorageMode("BOTH"), "both");
    assert.throws(() => normalizeStorageMode(""), /INVALID_STORAGE_MODE/);
    assert.throws(() => normalizeStorageMode("   "), /INVALID_STORAGE_MODE/);
    assert.throws(() => normalizeStorageMode("sqlite"), /INVALID_STORAGE_MODE/);
  });

  it("canonicalizes timestamps to UTC ISO strings and validates read-back date filters", async () => {
    assert.equal(normalizeIsoTimestamp("2026-12-30 04:01:00Z"), "2026-12-30T04:01:00.000Z");
    const epoch = Date.parse("2026-12-30T04:02:00.000Z");
    assert.equal(normalizeIsoTimestamp(epoch), "2026-12-30T04:02:00.000Z");

    const model = createMockOhlcModel();
    const res = await upsertOhlcBarMongo(
      { symbol: "NSE:INFY", price: 1850, timestamp: "2026-12-30 04:01:00Z" },
      { model, now: new Date("2026-12-30T04:01:00.000Z") }
    );
    assert.equal(res.bar.firstSampleTs, "2026-12-30T04:01:00.000Z");
    assert.equal(res.bar.lastSampleTs, "2026-12-30T04:01:00.000Z");

    await assert.rejects(
      () => readOhlcBarsMongo({ from: "not-a-date", model }),
      /INVALID_FROM_DATE/
    );
    await assert.rejects(
      () => readOhlcBarsMongo({ to: "still-not-a-date", model }),
      /INVALID_TO_DATE/
    );
  });

  it("has unique compound index without redundant single-field symbol index", () => {
    const Bar = require("../../models/MotilalOhlcBar");
    const indexes = Bar.schema.indexes();
    assert.equal(indexes.length, 1);
    assert.deepEqual(indexes[0][0], { symbol: 1, timeframe: 1, bucketStart: 1 });
    assert.equal(indexes[0][1].unique, true);
    assert.equal(indexes[0][1].name, "uniq_motilal_ohlc_bucket");
  });

  it("sanitizes MongoDB URIs and broker secrets from error messages", () => {
    const raw = "connect failed mongodb+srv://admin:supersecret@cluster0.xyz.mongodb.net/garuda Bearer eyJhbGciOiJIUzI1NiJ9";
    const safe = sanitizeErrorMessage(new Error(raw));
    assert.equal(safe.includes("supersecret"), false);
    assert.equal(safe.includes("eyJhbGciOiJIUzI1NiJ9"), false);
    assert.equal(safe.includes("[REDACTED]"), true);
  });

  it("upserts OHLC bars atomically: preserves open, updates high/low/close, increments samples", async () => {
    const model = createMockOhlcModel();

    const r1 = await upsertOhlcBarMongo(
      { symbol: "NSE:NIFTY50", price: 24000, timestamp: "2026-12-30T04:01:00.000Z", exchange: "NSE", token: "26000" },
      { model, now: new Date("2026-12-30T04:01:00.000Z") }
    );
    assert.equal(r1.action, "CREATED");
    assert.equal(r1.bar.timeframe, DEFAULT_TIMEFRAME);
    assert.equal(r1.bar.open, 24000);
    assert.equal(r1.bar.high, 24000);
    assert.equal(r1.bar.low, 24000);
    assert.equal(r1.bar.close, 24000);
    assert.equal(r1.bar.samples, 1);

    const r2 = await upsertOhlcBarMongo(
      { symbol: "NSE:NIFTY50", price: 24055.5, timestamp: "2026-12-30T04:05:00.000Z", exchange: "NSE", token: "26000" },
      { model, now: new Date("2026-12-30T04:05:00.000Z") }
    );
    assert.equal(r2.action, "UPDATED");
    assert.equal(r2.bar.open, 24000);
    assert.equal(r2.bar.high, 24055.5);
    assert.equal(r2.bar.low, 24000);
    assert.equal(r2.bar.close, 24055.5);
    assert.equal(r2.bar.samples, 2);
    assert.equal(r2.bar.updatedAt.toISOString(), "2026-12-30T04:05:00.000Z");

    const r3 = await upsertOhlcBarMongo(
      { symbol: "NSE:NIFTY50", price: 23980.25, timestamp: "2026-12-30T04:12:00.000Z", exchange: "NSE", token: "26000" },
      { model, now: new Date("2026-12-30T04:12:00.000Z") }
    );
    assert.equal(r3.action, "UPDATED");
    assert.equal(r3.bar.open, 24000);
    assert.equal(r3.bar.high, 24055.5);
    assert.equal(r3.bar.low, 23980.25);
    assert.equal(r3.bar.close, 23980.25);
    assert.equal(r3.bar.samples, 3);

    // Next 15m bucket creates a distinct bar
    const r4 = await upsertOhlcBarMongo(
      { symbol: "NSE:NIFTY50", price: 24010, timestamp: "2026-12-30T04:16:00.000Z", exchange: "NSE", token: "26000" },
      { model, now: new Date("2026-12-30T04:16:00.000Z") }
    );
    assert.equal(r4.action, "CREATED");
    assert.equal(r4.bucketStart, "2026-12-30T04:15:00.000Z");
    assert.equal(model._store.size, 2);

    // Read-back sorted chronologically
    const bars = await readOhlcBarsMongo({ symbol: "NSE:NIFTY50", model });
    assert.equal(bars.length, 2);
    assert.equal(bars[0].bucketStart, "2026-12-30T04:00:00.000Z");
    assert.equal(bars[1].bucketStart, "2026-12-30T04:15:00.000Z");
  });

  it("retries once on duplicate key (E11000) race condition", async () => {
    const model = createMockOhlcModel({ failFirstUpsertWith11000: true });
    const res = await upsertOhlcBarMongo(
      { symbol: "NSE:TCS", price: 4200, timestamp: "2026-12-30T04:00:00.000Z" },
      { model }
    );
    assert.equal(res.action, "CREATED");
    assert.equal(res.bar.open, 4200);
  });

  it("rejects invalid quote prices", async () => {
    const model = createMockOhlcModel();
    await assert.rejects(
      () => upsertOhlcBarMongo({ symbol: "NSE:INFY", price: 0, timestamp: "2026-12-30T04:00:00.000Z" }, { model }),
      /INVALID_QUOTE_PRICE/
    );
    await assert.rejects(
      () => upsertOhlcBarMongo({ symbol: "NSE:INFY", price: -10, timestamp: "2026-12-30T04:00:00.000Z" }, { model }),
      /INVALID_QUOTE_PRICE/
    );
    await assert.rejects(
      () => upsertOhlcBarMongo({ symbol: "NSE:INFY", price: "abc", timestamp: "2026-12-30T04:00:00.000Z" }, { model }),
      /INVALID_QUOTE_PRICE/
    );
  });

  it("cloud recorder handles market hours, off-hours sleep, errors, and clean stop()", async () => {
    const model = createMockOhlcModel();
    let marketNow = new Date("2026-12-30T02:00:00.000Z"); // 07:30 IST (off-hours)
    let pollCalls = 0;

    const connector = {
      async fetchLiveQuote(symbol) {
        pollCalls += 1;
        if (symbol === "NSE:FAIL") {
          throw new Error("Simulated broker timeout mongodb://user:pass@host/db");
        }
        return {
          ok: true,
          symbol,
          price: 1500,
          exchange: "NSE",
          token: "100",
          dataSource: "MOTILAL_MOAPI",
          isSynthetic: false,
          timestamp: marketNow.toISOString()
        };
      }
    };

    const quietLogger = { log() {}, warn() {} };
    const recorder = createMotilalOhlcCloudRecorder({
      symbols: ["NSE:RELIANCE", "NSE:FAIL"],
      model,
      connector,
      nowFn: () => marketNow,
      offHoursSleepMs: 25,
      logger: quietLogger
    });

    assert.equal(recorder.getStatus().intervalSec, DEFAULT_INTERVAL_SEC);
    assert.equal(recorder.getStatus().running, false);

    // Start during off-hours: should NOT poll
    recorder.start();
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(pollCalls, 0);
    recorder.stop();

    // Explicit poll during market hours: should record RELIANCE and swallow FAIL safely
    marketNow = new Date("2026-12-30T05:00:00.000Z"); // 10:30 IST
    const res = await recorder.pollOnce();
    assert.equal(res.ok, true);
    assert.equal(res.results[0].ok, true);
    assert.equal(res.results[1].ok, false);
    assert.equal(res.results[1].error.includes("pass@host"), false);
    assert.equal(recorder.getStatus().totalUpserts, 1);
    assert.equal(recorder.getStatus().totalErrors, 1);

    const bars = await readOhlcBarsMongo({ symbol: "NSE:RELIANCE", model });
    assert.equal(bars.length, 1);
    assert.equal(bars[0].close, 1500);
  });
});
