"use strict";

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");

const {
  TIMEFRAME_MS,
  IST_OFFSET_MS,
  validateAndNormalizeBars,
  getBucketBounds,
  resampleBars,
  resampleMultiTimeframe
} = require("../src/trading/services/timeframeResampler");

const {
  calculateRoundTripCost,
  evaluateIntradaySetup,
  evaluateHoldingSetup,
  evaluateCandidateTrade
} = require("../src/trading/services/multiTimeframeEngine");

const {
  THEORETICAL_LABEL,
  VERIFIED_LIVE_LABEL,
  computeBlackScholesGreeks,
  computeIvPercentileRegime,
  analyzeOptionChain,
  evaluateOptionsIntradaySetup
} = require("../src/trading/services/optionsIntradayEngine");

const {
  REGIMES,
  classifyMarketRegime,
  routeCapitalByRegime
} = require("../src/trading/services/masterRegimeRouter");

// Helper: generate IST 09:15-based 1m bars
function makeIst1mBars(count, opts = {}) {
  const {
    startPrice = 1000,
    driftPerBar = 0.5,
    spread = 1.0,
    volume = 100,
    dateStr = "2026-06-01",
    startHourIst = 9,
    startMinIst = 15
  } = opts;

  const utcBase = Date.parse(`${dateStr}T00:00:00.000Z`) - IST_OFFSET_MS;
  const startMs = utcBase + (startHourIst * 60 + startMinIst) * 60 * 1000;
  const bars = [];
  let price = startPrice;
  for (let i = 0; i < count; i += 1) {
    const open = price;
    const close = price + driftPerBar;
    const high = Math.max(open, close) + spread;
    const low = Math.min(open, close) - spread;
    bars.push({
      timestamp: startMs + i * 60 * 1000,
      open,
      high,
      low,
      close,
      volume
    });
    price = close;
  }
  return bars;
}

// Helper: generate deterministic OHLCV series for regime/holding tests
function makeSeries(count, generator) {
  const startMs = Date.parse("2026-01-01T03:45:00.000Z"); // 09:15 IST
  const bars = [];
  for (let i = 0; i < count; i += 1) {
    const { open, high, low, close, volume = 1000 } = generator(i);
    bars.push({
      timestamp: startMs + i * TIMEFRAME_MS["1D"],
      open,
      high,
      low,
      close,
      volume
    });
  }
  return bars;
}

// Helper: make valid live option chain around spot
function makeOptionChain(spot = 24000, step = 100, opts = {}) {
  const { callOiMult = 1, putOiMult = 1, iv = 0.16 } = opts;
  const strikes = [
    spot - 2 * step,
    spot - step,
    spot,
    spot + step,
    spot + 2 * step
  ];
  return strikes.map((strike, idx) => ({
    strike,
    callOI: (idx >= 2 ? 150000 + idx * 50000 : 40000) * callOiMult,
    putOI: (idx <= 2 ? 150000 + (4 - idx) * 50000 : 40000) * putOiMult,
    callVolume: 20000 + idx * 2000,
    putVolume: 22000 + (4 - idx) * 2000,
    callIV: iv,
    putIV: iv + 0.005,
    callLtp: Math.max(20, 200 + (spot - strike) * 0.5),
    putLtp: Math.max(20, 200 + (strike - spot) * 0.5)
  }));
}

describe("1. Unified Bar Resampler (timeframeResampler.js)", () => {
  it("losslessly aggregates 1m IST bars into 5m, 10m, 15m, 1H, 1D closed candles", () => {
    // Full NSE session = 375 minutes (09:15 to 15:30 IST)
    const bars1m = makeIst1mBars(375, { startPrice: 100, driftPerBar: 0.1, spread: 0.5, volume: 10 });
    const asOfMs = bars1m[bars1m.length - 1].timestamp + 60 * 1000;

    const multi = resampleMultiTimeframe(bars1m, ["1m", "5m", "10m", "15m", "1H", "1D"], {
      session: "IST",
      baseTimeframe: "1m",
      asOfMs
    });

    assert.equal(multi["1m"].bars.length, 375);
    assert.equal(multi["5m"].bars.length, 75);
    assert.equal(multi["10m"].bars.length, 38); // 37*10 + 5 min tail clipped to 15:30 IST
    assert.equal(multi["15m"].bars.length, 25);
    assert.equal(multi["1H"].bars.length, 7); // 09:15-10:15 ... 14:15-15:15, 15:15-15:30
    assert.equal(multi["1D"].bars.length, 1);

    // Exact OHLCV conservation check on first 5m bar
    const first5m = multi["5m"].bars[0];
    assert.equal(first5m.open, bars1m[0].open);
    assert.equal(first5m.close, bars1m[4].close);
    assert.equal(first5m.high, Math.max(...bars1m.slice(0, 5).map((b) => b.high)));
    assert.equal(first5m.low, Math.min(...bars1m.slice(0, 5).map((b) => b.low)));
    assert.equal(first5m.volume, 50);

    // Exact volume conservation on 1D bar
    assert.equal(multi["1D"].bars[0].volume, 3750);
    assert.equal(multi["1D"].bars[0].open, bars1m[0].open);
    assert.equal(multi["1D"].bars[0].close, bars1m[374].close);
  });

  it("strictly excludes still-forming bars (zero lookahead)", () => {
    const bars1m = makeIst1mBars(18); // 09:15 .. 09:32 IST (1 full 15m + 1 forming 15m)
    const asOfMs = bars1m[17].timestamp + 60 * 1000; // 09:33 IST -> 09:30-09:45 is STILL forming

    const res = resampleBars(bars1m, "15m", { session: "IST", asOfMs, closedOnly: true });
    assert.equal(res.status, "OK");
    assert.equal(res.bars.length, 1);
    assert.equal(res.excludedFormingCount, 1);
    assert.equal(res.bars[0].isClosed, true);
    assert.ok(res.bars[0].closeTime <= asOfMs);
  });

  it("aligns UTC 24x7 crypto bars to epoch boundaries", () => {
    const t0 = Date.parse("2026-06-01T10:00:00.000Z");
    const bounds = getBucketBounds(t0 + 7 * 60 * 1000, "15m", { session: "UTC" });
    assert.equal(bounds.session, "UTC");
    assert.equal(bounds.bucketStartMs, t0);
    assert.equal(bounds.bucketEndMs, t0 + 15 * 60 * 1000);
  });

  it("rejects NaN, non-positive OHLC, negative volume, inverted OHLC, duplicate & out-of-order timestamps", () => {
    const t0 = Date.parse("2026-06-01T03:45:00.000Z");
    const dirty = [
      { timestamp: t0, open: 100, high: 105, low: 95, close: 102, volume: 10 }, // valid
      { timestamp: t0, open: 100, high: 105, low: 95, close: 102, volume: 10 }, // duplicate
      { timestamp: t0 + 60000, open: NaN, high: 105, low: 95, close: 102, volume: 10 }, // NaN
      { timestamp: t0 + 120000, open: 100, high: 90, low: 95, close: 100, volume: 10 }, // inverted OHLC
      { timestamp: t0 + 180000, open: 100, high: 105, low: 95, close: 102, volume: -5 }, // negative vol
      { timestamp: "not-a-date", open: 100, high: 105, low: 95, close: 102, volume: 10 }, // bad ts
      { timestamp: t0 + 300000, open: 102, high: 106, low: 101, close: 104, volume: 20 }, // valid (gap!)
      { timestamp: t0 + 240000, open: 101, high: 105, low: 100, close: 103, volume: 15 } // inverted order
    ];

    const res = validateAndNormalizeBars(dirty, { strictOrder: true, expectedStepMs: 60000 });
    assert.equal(res.bars.length, 2);
    assert.equal(res.rejectedCount, 6);
    assert.equal(res.rejectionReasons.DUPLICATE_TIMESTAMP, 1);
    assert.equal(res.rejectionReasons.INVALID_OHLC_VALUE, 1);
    assert.equal(res.rejectionReasons.INVERTED_OHLC, 1);
    assert.equal(res.rejectionReasons.INVALID_VOLUME, 1);
    assert.equal(res.rejectionReasons.INVALID_TIMESTAMP, 1);
    assert.equal(res.rejectionReasons.INVERTED_TIMESTAMP_ORDER, 1);
    // Gap reported truthfully without synthetic bars
    assert.equal(res.gapCount, 1);
    assert.equal(res.gaps[0].missingBars, 4);
  });

  it("refuses invalid downsampling (15m -> 1m)", () => {
    const startMs = Date.parse("2026-06-01T03:45:00.000Z");
    const bars15m = [0, 1, 2, 3].map((i) => ({
      timestamp: startMs + i * TIMEFRAME_MS["15m"],
      open: 100 + i,
      high: 102 + i,
      low: 99 + i,
      close: 101 + i,
      volume: 100
    }));
    const res = resampleBars(bars15m, "1m", { session: "IST", asOfMs: startMs + 10 * TIMEFRAME_MS["15m"] });
    assert.equal(res.status, "CANNOT_DOWNSAMPLE");
    assert.equal(res.bars.length, 0);
  });

  it("rejects boolean OHLC values and counts explicit isClosed=false bars in excludedFormingCount", () => {
    const t0 = Date.parse("2026-06-01T03:45:00.000Z");
    const boolCheck = validateAndNormalizeBars([
      { timestamp: t0, open: true, high: 10, low: 1, close: 2, volume: 5 }
    ]);
    assert.equal(boolCheck.bars.length, 0);
    assert.equal(boolCheck.rejectedCount, 1);
    assert.equal(boolCheck.rejectionReasons.INVALID_OHLC_VALUE, 1);

    const formingCheck = resampleBars(
      [{ timestamp: t0, open: 100, high: 102, low: 99, close: 101, volume: 10, isClosed: false }],
      "1m",
      { session: "IST", asOfMs: t0 + 120000, closedOnly: true }
    );
    assert.equal(formingCheck.status, "DATA_UNAVAILABLE");
    assert.equal(formingCheck.excludedFormingCount, 1);
  });
});

describe("2. Multi-Timeframe Fee-Aware Intraday & Holding Engine (multiTimeframeEngine.js)", () => {
  it("calculates exact itemized India round-trip costs including brokerage, STT, GST, stamp, SEBI & slippage", () => {
    const cost = calculateRoundTripCost({
      market: "india",
      segment: "equity_intraday",
      entryPrice: 1000,
      exitPrice: 1020,
      quantity: 100,
      side: "LONG",
      slippageBps: 5
    });
    assert.equal(cost.valid, true);
    assert.equal(cost.currency, "INR");
    assert.ok(cost.brokerage > 0);
    assert.ok(cost.stt > 0);
    assert.ok(cost.gst > 0);
    assert.ok(cost.stampDuty > 0);
    assert.ok(cost.sebiCharges > 0);
    assert.ok(cost.slippageCost > 0);
    assert.ok(cost.totalRoundTripCost > cost.totalStatutoryAndBrokerage);
  });

  it("calculates Crypto maker vs taker fees with maker strictly cheaper than taker", () => {
    const taker = calculateRoundTripCost({
      market: "crypto",
      entryPrice: 60000,
      exitPrice: 61000,
      quantity: 0.1,
      cryptoFeeTier: "taker",
      slippageBps: 0
    });
    const maker = calculateRoundTripCost({
      market: "crypto",
      entryPrice: 60000,
      exitPrice: 61000,
      quantity: 0.1,
      cryptoFeeTier: "maker",
      slippageBps: 0
    });
    assert.equal(taker.currency, "USDT");
    assert.equal(maker.currency, "USDT");
    assert.ok(maker.totalRoundTripCost < taker.totalRoundTripCost);
  });

  it("detects intraday breakout/momentum setups across 1m, 5m, 10m, 15m and rejects insufficient data", () => {
    const uptrend = makeIst1mBars(40, { startPrice: 1000, driftPerBar: 2.0, spread: 0.5 });
    for (const tf of ["1m", "5m", "10m", "15m"]) {
      const setup = evaluateIntradaySetup(uptrend, tf);
      assert.equal(setup.status, "SIGNAL", `Expected SIGNAL for ${tf}`);
      assert.equal(setup.side, "LONG");
      assert.ok(setup.stopLossPrice < setup.entryPrice);
      assert.ok(setup.targetPrice > setup.entryPrice);
    }

    const tooFew = evaluateIntradaySetup(uptrend.slice(0, 5), "5m");
    assert.equal(tooFew.status, "DATA_UNAVAILABLE");
    assert.equal(tooFew.mode, "NO_TRADE");

    // Directly passed unclosed bar (isClosed: false) must be excluded (anti-lookahead)
    const withUnclosed = uptrend.map((b, i) => (i === uptrend.length - 1 ? { ...b, close: b.close + 999, high: b.high + 999, isClosed: false } : { ...b, isClosed: true }));
    const cleanSetup = evaluateIntradaySetup(withUnclosed, "1m");
    assert.equal(cleanSetup.entryPrice, uptrend[uptrend.length - 2].close);
  });

  it("evaluates 1D/1H TSMOM holding mode: LONG above SMA, CASH filter below SMA", () => {
    const bullDaily = makeSeries(80, (i) => {
      const c = 100 + i * 1.5;
      return { open: c - 0.5, high: c + 1.5, low: c - 1.5, close: c };
    });
    const bullRes = evaluateHoldingSetup(bullDaily, "1D", { market: "india" });
    assert.equal(bullRes.status, "SIGNAL");
    assert.equal(bullRes.side, "LONG");
    assert.equal(bullRes.tsmomScore, 1);
    assert.ok(bullRes.targetWeight > 0);

    const bearDaily = makeSeries(80, (i) => {
      const c = 300 - i * 1.5;
      return { open: c + 0.5, high: c + 1.5, low: c - 1.5, close: c };
    });
    const bearRes = evaluateHoldingSetup(bearDaily, "1D", { market: "india" });
    assert.equal(bearRes.status, "CASH_FILTER");
    assert.equal(bearRes.side, "CASH");
    assert.equal(bearRes.targetWeight, 0);
  });

  it("gates candidate trades through institutionalMathEngine, drift band, and live-lock", () => {
    const bars1m = makeIst1mBars(600, { startPrice: 1000, driftPerBar: 0.4, spread: 0.6 });
    const asOfMs = bars1m[bars1m.length - 1].timestamp + 60 * 1000;

    // 1. Live execution blocked when MOTILAL_LIVE_ENABLED != 'true'
    const liveAttempt = evaluateCandidateTrade({
      symbol: "NSE:RELIANCE",
      market: "india",
      timeframe: "15m",
      baseBars: bars1m,
      asOfMs,
      equity: 100000,
      peakEquity: 100000,
      winRate: 0.55,
      avgWin: 20,
      avgLoss: 10,
      isLive: true
    });
    assert.equal(liveAttempt.approved, false);
    assert.equal(liveAttempt.executionMode, "PAPER_ONLY");
    assert.equal(liveAttempt.reason, "LIVE_EXECUTION_LOCKED_MOTILAL_LIVE_DISABLED");

    // 2. Approved paper trade with resampling from 1m -> 15m
    const ok = evaluateCandidateTrade({
      symbol: "NSE:RELIANCE",
      market: "india",
      timeframe: "15m",
      baseBars: bars1m,
      asOfMs,
      equity: 100000,
      peakEquity: 100000,
      winRate: 0.55,
      avgWin: 20,
      avgLoss: 10,
      slippageBps: 5,
      currentWeight: 0,
      minDrift: 0.05
    });
    assert.equal(ok.approved, true);
    assert.equal(ok.executionMode, "PAPER_ONLY");
    assert.ok(ok.quantity > 0);
    assert.ok(ok.costs.totalRoundTripCost > 0);

    // 3. Rejected on non-positive fee-adjusted expectancy
    const negExp = evaluateCandidateTrade({
      symbol: "NSE:RELIANCE",
      market: "india",
      timeframe: "15m",
      baseBars: bars1m,
      asOfMs,
      equity: 100000,
      peakEquity: 100000,
      winRate: 0.30,
      avgWin: 10,
      avgLoss: 10
    });
    assert.equal(negExp.approved, false);
    assert.equal(negExp.reason, "NON_POSITIVE_EXPECTANCY");

    // 4. Rejected on DD >= 20% hard halt
    const ddHalt = evaluateCandidateTrade({
      symbol: "NSE:RELIANCE",
      market: "india",
      timeframe: "15m",
      baseBars: bars1m,
      asOfMs,
      equity: 79000,
      peakEquity: 100000,
      winRate: 0.60,
      avgWin: 20,
      avgLoss: 10
    });
    assert.equal(ddHalt.approved, false);
    assert.equal(ddHalt.reason, "MAX_DRAWDOWN_CIRCUIT_BREAKER");

    // 5. Rejected when inside drift band
    const churn = evaluateCandidateTrade({
      symbol: "NSE:RELIANCE",
      market: "india",
      timeframe: "15m",
      baseBars: bars1m,
      asOfMs,
      equity: 100000,
      peakEquity: 100000,
      winRate: 0.55,
      avgWin: 20,
      avgLoss: 10,
      currentWeight: ok.notional / 100000,
      minDrift: 0.05
    });
    assert.equal(churn.approved, false);
    assert.equal(churn.action, "HOLD_WITHIN_DRIFT_BAND");

    // 6. Full exit to cash allowed on holding mode below SMA
    const bearDaily = makeSeries(80, (i) => {
      const c = 300 - i * 1.5;
      return { open: c + 0.5, high: c + 1.5, low: c - 1.5, close: c };
    });
    const exitRes = evaluateCandidateTrade({
      symbol: "BTCUSDT",
      market: "crypto",
      timeframe: "1D",
      bars: bearDaily,
      equity: 100000,
      peakEquity: 100000,
      winRate: 0.55,
      avgWin: 20,
      avgLoss: 10,
      currentWeight: 0.25
    });
    assert.equal(exitRes.approved, false);
    assert.equal(exitRes.action, "EXIT_TO_CASH");
    assert.equal(exitRes.rebalance.reason, "FULL_EXIT_TO_CASH");
  });
});

describe("3. Options Intraday Intelligence Engine (optionsIntradayEngine.js)", () => {
  it("labels Black-Scholes Greeks strictly as [THEORETICAL_MODEL] and satisfies Put-Call parity", () => {
    const S = 24000;
    const K = 24000;
    const T = 7 / 365;
    const r = 0.065;
    const iv = 0.18;

    const call = computeBlackScholesGreeks({ spotPrice: S, strikePrice: K, timeToExpiryYears: T, riskFreeRate: r, impliedVol: iv, optionType: "CE" });
    const put = computeBlackScholesGreeks({ spotPrice: S, strikePrice: K, timeToExpiryYears: T, riskFreeRate: r, impliedVol: iv, optionType: "PE" });

    assert.equal(call.valid, true);
    assert.equal(call.priceLabel, THEORETICAL_LABEL);
    assert.equal(call.isLiveLtp, false);
    assert.equal(put.priceLabel, THEORETICAL_LABEL);
    assert.ok(call.delta > 0 && call.delta < 1);
    assert.ok(put.delta < 0 && put.delta > -1);
    assert.ok(call.gamma > 0);
    assert.ok(call.thetaPerDay < 0);
    assert.ok(call.vegaPer1Pct > 0);

    // Put-Call Parity: C - P ≈ S - K * exp(-rT)
    const lhs = call.theoreticalPrice - put.theoreticalPrice;
    const rhs = S - K * Math.exp(-r * T);
    assert.ok(Math.abs(lhs - rhs) < 0.05, `Parity mismatch: ${lhs} vs ${rhs}`);
  });

  it("fails closed with DATA_UNAVAILABLE when live option chain is missing, unverified, or stale", () => {
    const now = Date.now();
    const chain = makeOptionChain(24000, 100);

    assert.equal(analyzeOptionChain({ symbol: "NIFTY" }).status, "DATA_UNAVAILABLE");
    assert.equal(analyzeOptionChain({ symbol: "NIFTY", spotPrice: 24000, chain, isVerifiedLive: false, timestampMs: now, nowMs: now }).status, "DATA_UNAVAILABLE");
    assert.equal(analyzeOptionChain({ symbol: "NIFTY", spotPrice: 24000, chain, isVerifiedLive: true, timestampMs: now - 10 * 60 * 1000, nowMs: now, maxAgeMs: 5 * 60 * 1000 }).status, "DATA_UNAVAILABLE");
  });

  it("fails closed with MISSING_LOT_SIZE when lotSize is absent (zero hardcoded defaults)", () => {
    const now = Date.now();
    const res = evaluateOptionsIntradaySetup({
      symbol: "NIFTY",
      spotPrice: 24000,
      chain: makeOptionChain(24000, 100),
      isVerifiedLive: true,
      timestampMs: now,
      nowMs: now,
      marketBias: "BULLISH",
      dteDays: 4
    });
    assert.equal(res.status, "MISSING_LOT_SIZE");
    assert.equal(res.approved, false);
    assert.equal(res.executionMode, "PAPER_ONLY");
  });

  it("computes PCR, OI walls, Max Pain, and IV percentile regime accurately", () => {
    const now = Date.now();
    const chain = makeOptionChain(24000, 100, { callOiMult: 1, putOiMult: 1.5, iv: 0.24 });
    const ivHistory = [0.10, 0.12, 0.14, 0.15, 0.16, 0.18, 0.19, 0.20, 0.22, 0.23];

    const res = analyzeOptionChain({
      symbol: "NIFTY",
      spotPrice: 24000,
      chain,
      ivHistory,
      isVerifiedLive: true,
      timestampMs: now,
      nowMs: now
    });
    assert.equal(res.status, "OK");
    assert.equal(res.quoteLabel, VERIFIED_LIVE_LABEL);
    assert.equal(res.atmStrike, 24000);
    assert.ok(res.pcrOI > 1);
    assert.equal(res.maxCallOIWall.strike, 24200);
    assert.equal(res.maxPutOIWall.strike, 23800);
    assert.ok(Number.isFinite(res.maxPainStrike));
    assert.equal(res.ivRegime, "EXTREME_IV");
  });

  it("selects defined-risk debit spread in high IV, blocks low DTE theta burn, and respects range-bound NO_TRADE", () => {
    const now = Date.now();
    const chain = makeOptionChain(24000, 100, { iv: 0.26 });
    const ivHistory = [0.12, 0.13, 0.14, 0.15, 0.16, 0.17, 0.18, 0.19, 0.20, 0.22];

    // High IV bullish with default 45% winRate -> truthfully rejected after full 2-leg spread costs
    const spreadNegExp = evaluateOptionsIntradaySetup({
      symbol: "NIFTY",
      spotPrice: 24000,
      chain,
      ivHistory,
      lotSize: 25,
      isVerifiedLive: true,
      timestampMs: now,
      nowMs: now,
      marketBias: "BULLISH",
      dteDays: 4,
      equity: 500000,
      peakEquity: 500000
    });
    assert.equal(spreadNegExp.status, "NO_TRADE");
    assert.equal(spreadNegExp.reason, "NON_POSITIVE_EXPECTANCY");
    assert.equal(spreadNegExp.costs.legsCount, 2);

    // High IV bullish with positive fee-adjusted edge -> BULL_CALL_DEBIT_SPREAD
    const spread = evaluateOptionsIntradaySetup({
      symbol: "NIFTY",
      spotPrice: 24000,
      chain,
      ivHistory,
      lotSize: 25,
      isVerifiedLive: true,
      timestampMs: now,
      nowMs: now,
      marketBias: "BULLISH",
      dteDays: 4,
      equity: 500000,
      peakEquity: 500000,
      winRate: 0.55
    });
    assert.equal(spread.status, "SETUP_READY");
    assert.equal(spread.setup.strategy, "BULL_CALL_DEBIT_SPREAD");
    assert.equal(spread.setup.definedRisk, true);
    assert.equal(spread.setup.legs.length, 2);
    assert.equal(spread.priceLabel, THEORETICAL_LABEL);
    assert.equal(spread.executionMode, "PAPER_ONLY");

    // Low DTE theta block
    const lowDte = evaluateOptionsIntradaySetup({
      symbol: "NIFTY",
      spotPrice: 24000,
      chain,
      lotSize: 25,
      isVerifiedLive: true,
      timestampMs: now,
      nowMs: now,
      marketBias: "BULLISH",
      dteDays: 0.2,
      minDteDays: 0.5
    });
    assert.equal(lowDte.status, "NO_TRADE");
    assert.equal(lowDte.reason, "THETA_DECAY_BLOCK_DTE_TOO_LOW");

    // Range-bound NO_TRADE
    const flat = evaluateOptionsIntradaySetup({
      symbol: "NIFTY",
      spotPrice: 24000,
      chain,
      lotSize: 25,
      isVerifiedLive: true,
      timestampMs: now,
      nowMs: now,
      marketBias: "RANGE_BOUND",
      dteDays: 4
    });
    assert.equal(flat.status, "NO_TRADE");
    assert.equal(flat.setup.strategy, "NO_TRADE_CASH");

    // IV regime standalone helper check
    const unknownIv = computeIvPercentileRegime(0.18, [0.15, 0.16]);
    assert.equal(unknownIv.ivRegime, "UNKNOWN");

    // Reject accidental percentage IV (e.g. 16 instead of 0.16)
    const pctIv = computeBlackScholesGreeks({
      spotPrice: 24000, strikePrice: 24000, timeToExpiryYears: 7 / 365, impliedVol: 16, optionType: "CE"
    });
    assert.equal(pctIv.valid, false);
    assert.equal(pctIv.reason, "INVALID_IMPLIED_VOL_EXPECTED_DECIMAL");

    // Spread enforces maxLossPerLot risk cap and integer lot sizing + 2-leg costs + live shortLeg label
    assert.equal(spread.costs.legsCount, 2);
    assert.equal(spread.setup.legs[1].priceLabel, VERIFIED_LIVE_LABEL);
    assert.equal(spread.sizing.quantity % 25, 0);
    assert.ok(spread.sizing.lots >= 1);

    const spreadOverCap = evaluateOptionsIntradaySetup({
      symbol: "NIFTY",
      spotPrice: 24000,
      chain,
      ivHistory,
      lotSize: 75,
      isVerifiedLive: true,
      timestampMs: now,
      nowMs: now,
      marketBias: "BULLISH",
      dteDays: 4,
      equity: 100000,
      peakEquity: 100000
    });
    assert.equal(spreadOverCap.status, "NO_TRADE");
    assert.equal(spreadOverCap.reason, "MAX_LOSS_PER_LOT_EXCEEDS_RISK_CAP");

    // Crossed/inverted live spread quotes must be rejected, not clamped to 0.01
    const crossedChain = chain.map((r) => ({ ...r, callLtp: r.strike === 24100 ? 250 : r.callLtp }));
    const crossedRes = evaluateOptionsIntradaySetup({
      symbol: "NIFTY",
      spotPrice: 24000,
      chain: crossedChain,
      ivHistory,
      lotSize: 25,
      isVerifiedLive: true,
      timestampMs: now,
      nowMs: now,
      marketBias: "BULLISH",
      dteDays: 4
    });
    assert.equal(crossedRes.status, "NO_TRADE");
    assert.equal(crossedRes.reason, "CROSSED_OR_INVERTED_SPREAD_QUOTES");

    // Zero Call OI must return null maxCallOIWall (not misleading strike with oi: 0)
    const zeroCallChain = chain.map((r) => ({ ...r, callOI: 0 }));
    const zeroCallRes = analyzeOptionChain({
      symbol: "NIFTY", spotPrice: 24000, chain: zeroCallChain, isVerifiedLive: true, timestampMs: now, nowMs: now
    });
    assert.equal(zeroCallRes.status, "OK");
    assert.equal(zeroCallRes.maxCallOIWall, null);
    assert.ok(zeroCallRes.maxPutOIWall !== null);
  });
});

describe("4. Master Regime Router (masterRegimeRouter.js)", () => {
  const trendUpBars = makeSeries(70, (i) => {
    const c = 100 + i * 2.0;
    return { open: c - 0.8, high: c + 1.2, low: c - 1.2, close: c };
  });

  const trendDownBars = makeSeries(70, (i) => {
    const c = 300 - i * 2.0;
    return { open: c + 0.8, high: c + 1.2, low: c - 1.2, close: c };
  });

  const rangeBars = makeSeries(70, (i) => {
    const c = 100 + Math.sin(i * 0.6) * 1.2;
    return { open: c - 0.2, high: c + 0.8, low: c - 0.8, close: c };
  });

  const chopBars = makeSeries(70, (i) => {
    const swing = i % 2 === 0 ? 12 : -12;
    const c = 100 + (i >= 50 ? swing : (i % 2 === 0 ? 0.5 : -0.5));
    return { open: 100, high: Math.max(100, c) + (i >= 50 ? 6 : 0.8), low: Math.min(100, c) - (i >= 50 ? 6 : 0.8), close: c };
  });

  it("classifies all 5 regimes deterministically", () => {
    assert.equal(classifyMarketRegime(trendUpBars).regime, REGIMES.TRENDING_UP);
    assert.equal(classifyMarketRegime(trendDownBars).regime, REGIMES.TRENDING_DOWN);
    assert.equal(classifyMarketRegime(rangeBars).regime, REGIMES.RANGE_BOUND);
    assert.equal(classifyMarketRegime(chopBars).regime, REGIMES.HIGH_VOL_CHOP);
    assert.equal(classifyMarketRegime(trendUpBars.slice(0, 10)).regime, REGIMES.DATA_UNAVAILABLE);
  });

  it("routes TRENDING_UP to holding + 15m, and enables options ONLY when live chain is verified", () => {
    const noChain = routeCapitalByRegime({
      symbol: "NIFTY",
      bars: trendUpBars,
      peakEquity: 100000,
      currentEquity: 100000
    });
    assert.equal(noChain.regime, REGIMES.TRENDING_UP);
    assert.equal(noChain.approved, true);
    assert.equal(noChain.optionsAllowed, false);
    assert.deepEqual(noChain.allowedRoutes, ["HOLDING_SWING", "INTRADAY_15M"]);

    const now = Date.now();
    const withLiveChain = routeCapitalByRegime({
      symbol: "NIFTY",
      bars: trendUpBars,
      peakEquity: 100000,
      currentEquity: 100000,
      optionsLotSize: 25,
      optionChain: {
        spotPrice: 24000,
        chain: makeOptionChain(24000, 100),
        isVerifiedLive: true,
        timestampMs: now,
        nowMs: now
      }
    });
    assert.equal(withLiveChain.optionsAllowed, true);
    assert.ok(withLiveChain.allowedRoutes.includes("OPTIONS_DIRECTIONAL_DEFINED_RISK"));
  });

  it("routes RANGE_BOUND to CASH unless fee-adjusted expectancy > 0", () => {
    const cash = routeCapitalByRegime({
      symbol: "NIFTY",
      bars: rangeBars,
      peakEquity: 100000,
      currentEquity: 100000
    });
    assert.equal(cash.action, "CASH");
    assert.equal(cash.approved, false);

    const negMR = routeCapitalByRegime({
      symbol: "NIFTY",
      bars: rangeBars,
      peakEquity: 100000,
      currentEquity: 100000,
      meanReversionStats: { winRate: 0.4, avgWin: 10, avgLoss: 10, roundTripCost: 2 }
    });
    assert.equal(negMR.action, "CASH");
    assert.equal(negMR.approved, false);

    const posMR = routeCapitalByRegime({
      symbol: "NIFTY",
      bars: rangeBars,
      peakEquity: 100000,
      currentEquity: 100000,
      meanReversionStats: { winRate: 0.65, avgWin: 12, avgLoss: 10, roundTripCost: 1 }
    });
    assert.equal(posMR.action, "ROUTE_ACTIVE");
    assert.equal(posMR.approved, true);
    assert.deepEqual(posMR.allowedRoutes, ["SELECTIVE_MEAN_REVERSION"]);
  });

  it("routes HIGH_VOL_CHOP and DATA_UNAVAILABLE to CASH (0% risk)", () => {
    const chop = routeCapitalByRegime({ symbol: "BTCUSDT", bars: chopBars, peakEquity: 100000, currentEquity: 100000 });
    assert.equal(chop.action, "CASH");
    assert.equal(chop.riskMultiplier, 0);

    const missing = routeCapitalByRegime({ symbol: "BTCUSDT", bars: [], peakEquity: 100000, currentEquity: 100000 });
    assert.equal(missing.action, "CASH");
    assert.equal(missing.regime, REGIMES.DATA_UNAVAILABLE);
    assert.equal(missing.riskMultiplier, 0);
  });

  it("enforces global CPPI drawdown throttle across the entire router", () => {
    const defensive = routeCapitalByRegime({
      symbol: "NIFTY",
      bars: trendUpBars,
      peakEquity: 100000,
      currentEquity: 88000 // 12% DD
    });
    assert.equal(defensive.drawdown.regime, "DEFENSIVE");
    assert.equal(defensive.riskMultiplier, 0.5);

    const halted = routeCapitalByRegime({
      symbol: "NIFTY",
      bars: trendUpBars,
      peakEquity: 100000,
      currentEquity: 79000 // 21% DD
    });
    assert.equal(halted.drawdown.regime, "HALTED");
    assert.equal(halted.action, "CASH");
    assert.equal(halted.approved, false);
    assert.equal(halted.riskMultiplier, 0);
    assert.equal(halted.reason, "GLOBAL_CPPI_DRAWDOWN_HALT");
  });
});
