/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Market Data & Technical Analytics Engine
 * Provides normalized OHLCV bars, multi-timeframe aggregation, and indicators
 */

class MarketDataEngine {
  /**
   * Exponential Moving Average (EMA)
   */
  calculateEMA(prices, period) {
    if (!prices || prices.length < period) return [];
    const k = 2 / (period + 1);
    const emaArray = [];

    // First value is simple SMA
    let sum = 0;
    for (let i = 0; i < period; i++) {
      sum += prices[i];
    }
    let currentEMA = sum / period;
    emaArray[period - 1] = currentEMA;

    for (let i = period; i < prices.length; i++) {
      currentEMA = prices[i] * k + currentEMA * (1 - k);
      emaArray[i] = Number(currentEMA.toFixed(4));
    }
    return emaArray;
  }

  /**
   * Relative Strength Index (RSI - 14 standard)
   */
  calculateRSI(prices, period = 14) {
    if (!prices || prices.length <= period) return [];
    const rsiArray = new Array(prices.length).fill(null);

    let gains = 0;
    let losses = 0;

    for (let i = 1; i <= period; i++) {
      const diff = prices[i] - prices[i - 1];
      if (diff >= 0) gains += diff;
      else losses += Math.abs(diff);
    }

    let avgGain = gains / period;
    let avgLoss = losses / period;

    let rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    rsiArray[period] = Number((100 - 100 / (1 + rs)).toFixed(2));

    for (let i = period + 1; i < prices.length; i++) {
      const diff = prices[i] - prices[i - 1];
      const gain = diff > 0 ? diff : 0;
      const loss = diff < 0 ? Math.abs(diff) : 0;

      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;

      rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
      rsiArray[i] = Number((100 - 100 / (1 + rs)).toFixed(2));
    }

    return rsiArray;
  }

  /**
   * Average True Range (ATR)
   */
  calculateATR(bars, period = 14) {
    if (!bars || bars.length < period) return [];
    const tr = [bars[0].high - bars[0].low];

    for (let i = 1; i < bars.length; i++) {
      const h = bars[i].high;
      const l = bars[i].low;
      const pc = bars[i - 1].close;
      const currentTR = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc));
      tr.push(currentTR);
    }

    const atr = [];
    let initialSum = 0;
    for (let i = 0; i < period; i++) {
      initialSum += tr[i];
    }
    let currentATR = initialSum / period;
    atr[period - 1] = Number(currentATR.toFixed(4));

    for (let i = period; i < tr.length; i++) {
      currentATR = (currentATR * (period - 1) + tr[i]) / period;
      atr[i] = Number(currentATR.toFixed(4));
    }
    return atr;
  }

  /**
   * Volume Weighted Average Price (VWAP)
   */
  calculateVWAP(bars) {
    let cumulativeVolume = 0;
    let cumulativeTypicalVolume = 0;
    return bars.map((b) => {
      const typicalPrice = (b.high + b.low + b.close) / 3;
      cumulativeVolume += b.volume;
      cumulativeTypicalVolume += typicalPrice * b.volume;
      return cumulativeVolume > 0 ? Number((cumulativeTypicalVolume / cumulativeVolume).toFixed(4)) : typicalPrice;
    });
  }

  /**
   * Bollinger Bands (20 period, 2 std dev)
   */
  calculateBollingerBands(prices, period = 20, multiplier = 2) {
    if (!prices || prices.length < period) return [];
    const bands = [];

    for (let i = period - 1; i < prices.length; i++) {
      const slice = prices.slice(i - period + 1, i + 1);
      const mean = slice.reduce((a, b) => a + b, 0) / period;
      const variance = slice.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / period;
      const stdDev = Math.sqrt(variance);

      bands[i] = {
        upper: Number((mean + multiplier * stdDev).toFixed(4)),
        middle: Number(mean.toFixed(4)),
        lower: Number((mean - multiplier * stdDev).toFixed(4)),
        bandwidth: Number(((2 * multiplier * stdDev) / mean).toFixed(4))
      };
    }
    return bands;
  }

  /**
   * Donchian Channel (Highest High & Lowest Low of past `period` bars)
   */
  calculateDonchianChannel(bars, period = 20) {
    if (!bars || bars.length < period) return [];
    const channels = new Array(bars.length).fill(null);

    for (let i = period - 1; i < bars.length; i++) {
      // Historical window excluding or including bars up to bar i
      const slice = bars.slice(Math.max(0, i - period + 1), i + 1);
      const upper = Math.max(...slice.map((b) => b.high));
      const lower = Math.min(...slice.map((b) => b.low));
      const middle = Number(((upper + lower) / 2).toFixed(4));

      channels[i] = {
        upper: Number(upper.toFixed(2)),
        lower: Number(lower.toFixed(2)),
        middle
      };
    }
    return channels;
  }

  /**
   * Moving Average of Volume
   */
  calculateVolumeMA(bars, period = 20) {
    if (!bars || bars.length < period) return [];
    const vma = new Array(bars.length).fill(null);

    let sum = 0;
    for (let i = 0; i < period; i++) {
      sum += (bars[i].volume || 0);
    }
    vma[period - 1] = Number((sum / period).toFixed(2));

    for (let i = period; i < bars.length; i++) {
      sum += (bars[i].volume || 0) - (bars[i - period].volume || 0);
      vma[i] = Number((sum / period).toFixed(2));
    }
    return vma;
  }

  /**
   * Resamples 15m bars into 1h, 4h, or 1d bars
   */
  resampleBars(bars, multiplier) {
    if (multiplier <= 1) return bars;
    const resampled = [];

    for (let i = 0; i < bars.length; i += multiplier) {
      const chunk = bars.slice(i, i + multiplier);
      if (chunk.length === 0) continue;

      const open = chunk[0].open;
      const close = chunk[chunk.length - 1].close;
      const high = Math.max(...chunk.map((b) => b.high));
      const low = Math.min(...chunk.map((b) => b.low));
      const volume = chunk.reduce((sum, b) => sum + b.volume, 0);
      const timestamp = chunk[chunk.length - 1].timestamp;

      resampled.push({ open, high, low, close, volume, timestamp });
    }
    return resampled;
  }

  /**
   * Generates realistic synthetic market data bars with trend, volatility, and volume
   */
  generateSyntheticBars({
    symbol = "NSE:NIFTY50",
    startPrice = null,
    count = 100,
    intervalMinutes = 15,
    volatility = 0.008,
    trend = 0.0002
  } = {}) {
    let resolvedStart = startPrice;
    if (!resolvedStart) {
      const s = String(symbol || "").toUpperCase();
      if (s.includes("RELIANCE")) resolvedStart = 2965;
      else if (s.includes("TCS")) resolvedStart = 4150;
      else if (s.includes("HDFCBANK")) resolvedStart = 1750;
      else if (s.includes("BANKNIFTY")) resolvedStart = 51000;
      else if (s.includes("BTC")) resolvedStart = 59000;
      else if (s.includes("ETH")) resolvedStart = 3300;
      else if (s.includes("SOL")) resolvedStart = 175;
      else if (s.includes("USDINR")) resolvedStart = 84.5;
      else if (s.includes("EURUSD")) resolvedStart = 1.08;
      else resolvedStart = 24600;
    }
    const bars = [];
    let currentPrice = resolvedStart;
    let baseTime = new Date("2026-11-01T09:15:00.000Z").getTime();

    for (let i = 0; i < count; i++) {
      const shock = (Math.random() - 0.49) * volatility;
      const delta = currentPrice * (trend + shock);
      const open = Number(currentPrice.toFixed(2));
      const close = Number(Math.max(1, currentPrice + delta).toFixed(2));
      const high = Number((Math.max(open, close) + Math.abs(delta) * Math.random()).toFixed(2));
      const low = Number((Math.min(open, close) - Math.abs(delta) * Math.random()).toFixed(2));
      const volume = Math.floor(1000 + Math.random() * 5000);
      const timestamp = new Date(baseTime + i * intervalMinutes * 60 * 1000).toISOString();

      bars.push({ symbol, open, high, low, close, volume, timestamp });
      currentPrice = close;
    }

    return bars;
  }

  /**
   * Validates a single OHLCV candle for data integrity and physical sanity.
   */
  validateCandle(candle) {
    if (!candle || typeof candle !== "object") {
      return { valid: false, reason: "CANDLE_NULL_OR_INVALID_TYPE" };
    }
    const { open, high, low, close, volume, timestamp } = candle;
    if (typeof open !== "number" || typeof high !== "number" || typeof low !== "number" || typeof close !== "number") {
      return { valid: false, reason: "NON_NUMERIC_OHLC_VALUES" };
    }
    if (open <= 0 || high <= 0 || low <= 0 || close <= 0) {
      return { valid: false, reason: "NON_POSITIVE_PRICE_VALUE" };
    }
    if (high < low) {
      return { valid: false, reason: "HIGH_LESS_THAN_LOW" };
    }
    if (high < open || high < close) {
      return { valid: false, reason: "HIGH_LESS_THAN_OPEN_OR_CLOSE" };
    }
    if (low > open || low > close) {
      return { valid: false, reason: "LOW_GREATER_THAN_OPEN_OR_CLOSE" };
    }
    if (typeof volume === "number" && volume < 0) {
      return { valid: false, reason: "NEGATIVE_VOLUME" };
    }
    if (!timestamp || isNaN(new Date(timestamp).getTime())) {
      return { valid: false, reason: "INVALID_OR_MISSING_TIMESTAMP" };
    }
    return { valid: true, reason: null };
  }

  /**
   * Validates an entire bar series for integrity, chronological ordering, and duplicate timestamps.
   */
  validateBars(bars) {
    if (!Array.isArray(bars) || bars.length === 0) {
      return { valid: false, errors: ["EMPTY_OR_NON_ARRAY_BARS"], validCount: 0, duplicateCount: 0 };
    }

    const errors = [];
    const seenTimestamps = new Set();
    let duplicateCount = 0;
    let prevTime = 0;

    for (let i = 0; i < bars.length; i++) {
      const candle = bars[i];
      const candleVal = this.validateCandle(candle);
      if (!candleVal.valid) {
        errors.push(`Bar[${i}]: ${candleVal.reason}`);
      }

      if (candle && candle.timestamp) {
        const t = new Date(candle.timestamp).getTime();
        if (seenTimestamps.has(candle.timestamp)) {
          duplicateCount++;
          errors.push(`Bar[${i}]: DUPLICATE_TIMESTAMP_${candle.timestamp}`);
        } else {
          seenTimestamps.add(candle.timestamp);
        }

        if (i > 0 && t <= prevTime) {
          errors.push(`Bar[${i}]: OUT_OF_CHRONOLOGICAL_ORDER`);
        }
        prevTime = t;
      }
    }

    return {
      valid: errors.length === 0,
      errors,
      validCount: bars.length - errors.length,
      duplicateCount,
      totalBars: bars.length
    };
  }

  /**
   * Checks whether the last candle is stale compared to a reference wall-clock or session time.
   */
  checkDataFreshness(bars, maxAgeMinutes = 60, referenceTime = new Date()) {
    if (!bars || bars.length === 0) {
      return { isFresh: false, ageMinutes: Infinity, lastTimestamp: null, staleReason: "NO_BARS_AVAILABLE" };
    }
    const lastBar = bars[bars.length - 1];
    const lastTime = new Date(lastBar.timestamp).getTime();
    const refTime = new Date(referenceTime).getTime();
    const diffMinutes = Number(((refTime - lastTime) / (60 * 1000)).toFixed(2));

    if (diffMinutes < 0) {
      return { isFresh: false, ageMinutes: diffMinutes, lastTimestamp: lastBar.timestamp, staleReason: "FUTURE_TIMESTAMP_ANOMALY" };
    }

    if (diffMinutes > maxAgeMinutes) {
      return {
        isFresh: false,
        ageMinutes: diffMinutes,
        lastTimestamp: lastBar.timestamp,
        staleReason: `STALE_DATA_BREACH: Last bar is ${diffMinutes}m old (threshold: ${maxAgeMinutes}m)`
      };
    }

    return { isFresh: true, ageMinutes: diffMinutes, lastTimestamp: lastBar.timestamp, staleReason: null };
  }

  /**
   * Detects gaps or outages in market data series.
   */
  detectOutage(bars, expectedIntervalMinutes = 15) {
    if (!bars || bars.length < 2) {
      return { hasOutage: false, missingIntervalsCount: 0, maxGapMinutes: 0, gaps: [] };
    }

    const gaps = [];
    let maxGapMinutes = 0;
    let missingIntervalsCount = 0;

    for (let i = 1; i < bars.length; i++) {
      const prevT = new Date(bars[i - 1].timestamp).getTime();
      const currT = new Date(bars[i].timestamp).getTime();
      const diffMinutes = (currT - prevT) / (60 * 1000);

      // If gap exceeds 1.5x expected interval, consider it a data outage gap
      if (diffMinutes > expectedIntervalMinutes * 1.5) {
        const missing = Math.floor(diffMinutes / expectedIntervalMinutes) - 1;
        missingIntervalsCount += missing;
        if (diffMinutes > maxGapMinutes) maxGapMinutes = diffMinutes;
        gaps.push({
          from: bars[i - 1].timestamp,
          to: bars[i].timestamp,
          gapMinutes: diffMinutes,
          missingBars: missing
        });
      }
    }

    return {
      hasOutage: gaps.length > 0,
      missingIntervalsCount,
      maxGapMinutes,
      gaps
    };
  }

  /**
   * Labels the market data source explicitly to avoid synthetic/live ambiguity.
   */
  labelDataSource(sourceType = "TEST_FIXTURE_SYNTHETIC", metadata = {}) {
    const validSources = ["LIVE_MARKET_FEED", "HISTORICAL_STORE", "CACHED_STORE", "TEST_FIXTURE_SYNTHETIC", "LIVE_MARKET_FEED_BLOCKED"];
    const verifiedType = validSources.includes(sourceType) ? sourceType : "TEST_FIXTURE_SYNTHETIC";

    return {
      sourceType: verifiedType,
      isLiveMarket: verifiedType === "LIVE_MARKET_FEED",
      isFixture: verifiedType === "TEST_FIXTURE_SYNTHETIC",
      isBlocked: verifiedType === "LIVE_MARKET_FEED_BLOCKED",
      blockReason: verifiedType === "LIVE_MARKET_FEED_BLOCKED" ? "CREDENTIALS_AND_EXCHANGE_APPROVAL_REQUIRED" : null,
      labelledAt: new Date().toISOString(),
      metadata
    };
  }
}

const defaultMarketDataEngine = new MarketDataEngine();

module.exports = {
  MarketDataEngine,
  defaultMarketDataEngine
};
