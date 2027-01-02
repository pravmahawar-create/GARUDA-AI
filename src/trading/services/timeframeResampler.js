/**
 * GARUDA OS — Unified Multi-Timeframe Bar Resampler
 *
 * Losslessly aggregates official base OHLCV bars (e.g. 1m or 15m) into
 * IST-session-aligned (or UTC 24/7) closed candles for:
 *   1m, 5m, 10m, 15m, 1H, 1D
 *
 * Hard Guarantees (Section 18 / Zero-Lookahead):
 *   - Rejects NaN, null, non-finite, non-positive OHLC, negative volume
 *   - Rejects inverted OHLC (high < low, high < open/close, low > open/close)
 *   - Rejects invalid or duplicate timestamps (zero silent dedupe corruption)
 *   - Strictly excludes still-forming bars (bucketEndMs > asOfMs)
 *   - Zero synthetic gap-filling bars (gaps are reported truthfully)
 */

"use strict";

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000; // +05:30
const NSE_SESSION_START_MINUTES = 9 * 60 + 15; // 09:15 IST (555)
const NSE_SESSION_END_MINUTES = 15 * 60 + 30; // 15:30 IST (930)
const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const TIMEFRAME_MS = Object.freeze({
  "1m": 1 * MINUTE_MS,
  "5m": 5 * MINUTE_MS,
  "10m": 10 * MINUTE_MS,
  "15m": 15 * MINUTE_MS,
  "1H": 60 * MINUTE_MS,
  "1D": DAY_MS
});

const SUPPORTED_TIMEFRAMES = Object.freeze(Object.keys(TIMEFRAME_MS));

function normalizeTimeframe(tf) {
  if (typeof tf !== "string") return null;
  const trimmed = tf.trim();
  if (TIMEFRAME_MS[trimmed]) return trimmed;
  const upper = trimmed.toUpperCase();
  if (upper === "1M" || upper === "1MIN") return "1m";
  if (upper === "5M" || upper === "5MIN") return "5m";
  if (upper === "10M" || upper === "10MIN") return "10m";
  if (upper === "15M" || upper === "15MIN") return "15m";
  if (upper === "1H" || upper === "60M" || upper === "60MIN") return "1H";
  if (upper === "1D" || upper === "D" || upper === "DAY") return "1D";
  return null;
}

function parseTimestampMs(raw) {
  if (raw === null || raw === undefined) return NaN;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return NaN;
    // Heuristic: seconds vs milliseconds
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return NaN;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const n = Number(trimmed);
      if (!Number.isFinite(n) || n <= 0) return NaN;
      return n < 1e12 ? n * 1000 : n;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : NaN;
  }
  if (raw instanceof Date) {
    const ms = raw.getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : NaN;
  }
  return NaN;
}

function isFinitePositive(n) {
  return typeof n === "number" && Number.isFinite(n) && n > 0;
}

function toStrictNumber(raw) {
  if (typeof raw === "number") return raw;
  if (typeof raw === "string" && raw.trim() !== "") return Number(raw);
  return NaN;
}

function extractBarTimestamp(bar) {
  if (!bar || typeof bar !== "object") return NaN;
  return parseTimestampMs(bar.timestamp ?? bar.time ?? bar.openTime ?? bar.t ?? bar.ts);
}

/**
 * Validates a single OHLCV bar strictly.
 * Returns { valid: true, bar } or { valid: false, reason }.
 */
function validateBar(raw) {
  if (!raw || typeof raw !== "object") {
    return { valid: false, reason: "MALFORMED_BAR" };
  }

  const timestamp = extractBarTimestamp(raw);
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return { valid: false, reason: "INVALID_TIMESTAMP" };
  }

  const open = toStrictNumber(raw.open ?? raw.o);
  const high = toStrictNumber(raw.high ?? raw.h);
  const low = toStrictNumber(raw.low ?? raw.l);
  const close = toStrictNumber(raw.close ?? raw.c);
  const rawVol = raw.volume ?? raw.v;
  const volume = rawVol === undefined || rawVol === null ? 0 : toStrictNumber(rawVol);

  if (!isFinitePositive(open) || !isFinitePositive(high) || !isFinitePositive(low) || !isFinitePositive(close)) {
    return { valid: false, reason: "INVALID_OHLC_VALUE" };
  }

  if (typeof volume !== "number" || !Number.isFinite(volume) || volume < 0) {
    return { valid: false, reason: "INVALID_VOLUME" };
  }

  if (high < low || high < Math.max(open, close) || low > Math.min(open, close)) {
    return { valid: false, reason: "INVERTED_OHLC" };
  }

  const normalized = {
    timestamp,
    open,
    high,
    low,
    close,
    volume
  };
  if (raw.source) normalized.source = raw.source;
  if (typeof raw.isClosed === "boolean") normalized.isClosed = raw.isClosed;

  return { valid: true, bar: normalized };
}

function isValidOhlcvBar(bar) {
  return validateBar(bar).valid;
}

/**
 * Validates, deduplicates (rejecting duplicates), and sorts ascending a list of base bars.
 * Rejects timestamps that are strictly descending when strictOrder === true.
 */
function validateAndNormalizeBars(bars, options = {}) {
  const {
    strictOrder = false,
    expectedStepMs = null
  } = options;

  if (!Array.isArray(bars)) {
    return {
      bars: [],
      rejectedCount: 0,
      rejectionReasons: { NOT_AN_ARRAY: 1 },
      gapCount: 0,
      gaps: []
    };
  }

  const seenTimestamps = new Set();
  const validBars = [];
  const rejectionReasons = {};
  let rejectedCount = 0;
  let lastAcceptedTs = -Infinity;

  const recordRejection = (reason) => {
    rejectedCount += 1;
    rejectionReasons[reason] = (rejectionReasons[reason] || 0) + 1;
  };

  for (let i = 0; i < bars.length; i += 1) {
    const check = validateBar(bars[i]);
    if (!check.valid) {
      recordRejection(check.reason);
      continue;
    }

    const { bar } = check;
    if (seenTimestamps.has(bar.timestamp)) {
      recordRejection("DUPLICATE_TIMESTAMP");
      continue;
    }

    if (strictOrder && bar.timestamp < lastAcceptedTs) {
      recordRejection("INVERTED_TIMESTAMP_ORDER");
      continue;
    }

    seenTimestamps.add(bar.timestamp);
    validBars.push(bar);
    if (bar.timestamp > lastAcceptedTs) {
      lastAcceptedTs = bar.timestamp;
    }
  }

  validBars.sort((a, b) => a.timestamp - b.timestamp);

  // Detect gaps truthfully without filling them with synthetic bars
  const gaps = [];
  if (isFinitePositive(expectedStepMs) && validBars.length > 1) {
    for (let i = 1; i < validBars.length; i += 1) {
      const diff = validBars[i].timestamp - validBars[i - 1].timestamp;
      if (diff > expectedStepMs) {
        gaps.push({
          fromTimestamp: validBars[i - 1].timestamp,
          toTimestamp: validBars[i].timestamp,
          gapMs: diff,
          missingBars: Math.max(1, Math.round(diff / expectedStepMs) - 1)
        });
      }
    }
  }

  return {
    bars: validBars,
    rejectedCount,
    rejectionReasons,
    gapCount: gaps.length,
    gaps
  };
}

/**
 * Computes session-aligned bucket bounds { bucketStartMs, bucketEndMs, sessionDate }
 *
 * When session === 'IST' (default for Indian markets):
 *   - 1D aligns to 09:15 IST -> 15:30 IST (or IST day anchor for bars outside regular session)
 *   - intraday (1m/5m/10m/15m/1H) aligns relative to 09:15 IST anchor
 * When session === 'UTC' (default for Crypto / 24x7):
 *   - Aligns strictly to UTC epoch multiples of timeframeMs
 */
function getBucketBounds(timestampMs, targetTf, options = {}) {
  const tf = normalizeTimeframe(targetTf);
  if (!tf) {
    throw new Error(`UNSUPPORTED_TIMEFRAME: ${targetTf}`);
  }
  const tfMs = TIMEFRAME_MS[tf];
  const session = String(options.session || "IST").toUpperCase();

  if (session === "UTC" || session === "CRYPTO" || session === "24X7") {
    const bucketStartMs = Math.floor(timestampMs / tfMs) * tfMs;
    return {
      bucketStartMs,
      bucketEndMs: bucketStartMs + tfMs,
      sessionDate: new Date(bucketStartMs).toISOString().slice(0, 10),
      session: "UTC"
    };
  }

  // IST session alignment (UTC+05:30)
  const istMs = timestampMs + IST_OFFSET_MS;
  const istDayStartUtcMs = Math.floor(istMs / DAY_MS) * DAY_MS - IST_OFFSET_MS;
  const sessionDate = new Date(istMs).toISOString().slice(0, 10);
  const minutesSinceIstMidnight = (timestampMs - istDayStartUtcMs) / MINUTE_MS;

  const sessionStartUtcMs = istDayStartUtcMs + NSE_SESSION_START_MINUTES * MINUTE_MS;
  const sessionEndUtcMs = istDayStartUtcMs + NSE_SESSION_END_MINUTES * MINUTE_MS;

  if (tf === "1D") {
    return {
      bucketStartMs: sessionStartUtcMs,
      bucketEndMs: sessionEndUtcMs,
      sessionDate,
      session: "IST"
    };
  }

  // Intraday IST alignment anchored at 09:15 IST
  const offsetFromAnchorMs = timestampMs - sessionStartUtcMs;
  const bucketIndex = Math.floor(offsetFromAnchorMs / tfMs);
  const bucketStartMs = sessionStartUtcMs + bucketIndex * tfMs;
  let bucketEndMs = bucketStartMs + tfMs;

  // Cap regular-session candle end at 15:30 IST (e.g. 1H last bucket 15:15-15:30)
  const inRegularSession =
    minutesSinceIstMidnight >= NSE_SESSION_START_MINUTES &&
    minutesSinceIstMidnight < NSE_SESSION_END_MINUTES;
  if (inRegularSession && bucketEndMs > sessionEndUtcMs && options.clipToSessionEnd !== false) {
    bucketEndMs = sessionEndUtcMs;
  }

  return {
    bucketStartMs,
    bucketEndMs,
    sessionDate,
    session: "IST"
  };
}

function inferBaseTimeframeMs(bars) {
  if (!Array.isArray(bars) || bars.length < 2) return null;
  let minDiff = Infinity;
  for (let i = 1; i < bars.length; i += 1) {
    const diff = bars[i].timestamp - bars[i - 1].timestamp;
    if (diff > 0 && diff < minDiff) {
      minDiff = diff;
    }
  }
  return Number.isFinite(minDiff) ? minDiff : null;
}

/**
 * Aggregates base OHLCV bars into target timeframe closed candles.
 *
 * Options:
 *   - session: 'IST' (default) | 'UTC'
 *   - baseTimeframe: '1m' | '5m' | '15m' (optional; auto-inferred if omitted)
 *   - closedOnly: true (default) — excludes still-forming bars
 *   - asOfMs: cutoff timestamp in ms (defaults to max bar close time when closedOnly && explicitAsOf not set? NO: defaults to Date.now() when omitted to guarantee anti-lookahead; callers in backtest/tests pass explicit asOfMs)
 *   - strictOrder: false (default) — if true, rejects out-of-order timestamps instead of sorting
 *   - filterRegularSession: false (default) — when true and session==='IST', drops bars outside 09:15-15:30 IST
 *   - minBarsPerBucket: 1 (default) — require at least N base bars to emit a bucket
 */
function resampleBars(rawBars, targetTf, options = {}) {
  const tf = normalizeTimeframe(targetTf);
  if (!tf) {
    return {
      status: "INVALID_TIMEFRAME",
      timeframe: targetTf,
      session: String(options.session || "IST").toUpperCase(),
      bars: [],
      excludedFormingCount: 0,
      excludedOutOfSessionCount: 0,
      rejectedCount: 0,
      rejectionReasons: { UNSUPPORTED_TIMEFRAME: 1 },
      gapCount: 0,
      gaps: []
    };
  }

  const tfMs = TIMEFRAME_MS[tf];
  const session = String(options.session || "IST").toUpperCase();
  const isIst = session !== "UTC" && session !== "CRYPTO" && session !== "24X7";
  const closedOnly = options.closedOnly !== false;
  const hasExplicitAsOf = typeof options.asOfMs === "number" && Number.isFinite(options.asOfMs);
  const asOfMs = hasExplicitAsOf ? options.asOfMs : Date.now();
  const filterRegularSession = Boolean(options.filterRegularSession);
  const minBarsPerBucket = Number.isInteger(options.minBarsPerBucket) && options.minBarsPerBucket > 0
    ? options.minBarsPerBucket
    : 1;

  const explicitBaseTf = options.baseTimeframe ? normalizeTimeframe(options.baseTimeframe) : null;
  const explicitBaseMs = explicitBaseTf ? TIMEFRAME_MS[explicitBaseTf] : null;

  const normalized = validateAndNormalizeBars(rawBars, {
    strictOrder: Boolean(options.strictOrder),
    expectedStepMs: explicitBaseMs
  });

  if (normalized.bars.length === 0) {
    return {
      status: "DATA_UNAVAILABLE",
      timeframe: tf,
      session: isIst ? "IST" : "UTC",
      bars: [],
      excludedFormingCount: 0,
      excludedOutOfSessionCount: 0,
      rejectedCount: normalized.rejectedCount,
      rejectionReasons: normalized.rejectionReasons,
      gapCount: normalized.gapCount,
      gaps: normalized.gaps
    };
  }

  const inferredBaseMs = explicitBaseMs || inferBaseTimeframeMs(normalized.bars);

  // Prevent invalid downsampling (e.g. trying to fabricate 1m bars from 15m bars)
  if (inferredBaseMs && inferredBaseMs > tfMs) {
    return {
      status: "CANNOT_DOWNSAMPLE",
      timeframe: tf,
      session: isIst ? "IST" : "UTC",
      bars: [],
      baseTimeframeMs: inferredBaseMs,
      targetTimeframeMs: tfMs,
      excludedFormingCount: 0,
      excludedOutOfSessionCount: 0,
      rejectedCount: normalized.rejectedCount,
      rejectionReasons: normalized.rejectionReasons,
      gapCount: normalized.gapCount,
      gaps: normalized.gaps
    };
  }

  const buckets = new Map();
  let excludedOutOfSessionCount = 0;
  let excludedFormingCount = 0;

  for (let i = 0; i < normalized.bars.length; i += 1) {
    const bar = normalized.bars[i];

    // Drop bars flagged explicitly as unclosed when closedOnly is enabled
    if (closedOnly && bar.isClosed === false) {
      excludedFormingCount += 1;
      continue;
    }

    if (isIst && filterRegularSession) {
      const istMs = bar.timestamp + IST_OFFSET_MS;
      const istDayStartUtcMs = Math.floor(istMs / DAY_MS) * DAY_MS - IST_OFFSET_MS;
      const minutes = (bar.timestamp - istDayStartUtcMs) / MINUTE_MS;
      if (minutes < NSE_SESSION_START_MINUTES || minutes >= NSE_SESSION_END_MINUTES) {
        excludedOutOfSessionCount += 1;
        continue;
      }
    }

    const bounds = getBucketBounds(bar.timestamp, tf, {
      session: isIst ? "IST" : "UTC",
      clipToSessionEnd: options.clipToSessionEnd !== false
    });
    const key = bounds.bucketStartMs;

    if (!buckets.has(key)) {
      buckets.set(key, {
        timestamp: bounds.bucketStartMs,
        openTime: bounds.bucketStartMs,
        closeTime: bounds.bucketEndMs,
        sessionDate: bounds.sessionDate,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
        barCount: 1,
        isClosed: true
      });
    } else {
      const b = buckets.get(key);
      if (bar.high > b.high) b.high = bar.high;
      if (bar.low < b.low) b.low = bar.low;
      b.close = bar.close;
      b.volume += bar.volume;
      b.barCount += 1;
    }
  }

  const sortedKeys = Array.from(buckets.keys()).sort((a, b) => a - b);
  const outputBars = [];

  for (let i = 0; i < sortedKeys.length; i += 1) {
    const bucket = buckets.get(sortedKeys[i]);
    const isBucketComplete = bucket.closeTime <= asOfMs;
    if (closedOnly && !isBucketComplete) {
      excludedFormingCount += 1;
      continue;
    }
    if (bucket.barCount < minBarsPerBucket) {
      excludedFormingCount += 1;
      continue;
    }
    outputBars.push({
      ...bucket,
      isClosed: isBucketComplete
    });
  }

  return {
    status: outputBars.length > 0 ? "OK" : "DATA_UNAVAILABLE",
    timeframe: tf,
    session: isIst ? "IST" : "UTC",
    bars: outputBars,
    baseTimeframeMs: inferredBaseMs,
    targetTimeframeMs: tfMs,
    excludedFormingCount,
    excludedOutOfSessionCount,
    rejectedCount: normalized.rejectedCount,
    rejectionReasons: normalized.rejectionReasons,
    gapCount: normalized.gapCount,
    gaps: normalized.gaps
  };
}

/**
 * Convenience helper to produce multiple timeframes in one lossless pass.
 */
function resampleMultiTimeframe(rawBars, timeframes = SUPPORTED_TIMEFRAMES, options = {}) {
  const results = {};
  for (const tf of timeframes) {
    const normalizedTf = normalizeTimeframe(tf) || tf;
    results[normalizedTf] = resampleBars(rawBars, normalizedTf, options);
  }
  return results;
}

module.exports = {
  TIMEFRAME_MS,
  SUPPORTED_TIMEFRAMES,
  IST_OFFSET_MS,
  NSE_SESSION_START_MINUTES,
  NSE_SESSION_END_MINUTES,
  normalizeTimeframe,
  parseTimestampMs,
  validateBar,
  isValidOhlcvBar,
  validateAndNormalizeBars,
  getBucketBounds,
  resampleBars,
  resampleMultiTimeframe
};
