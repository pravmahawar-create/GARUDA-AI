/**
 * 🦅 TESTS: Causal Regime Tag (no future leakage) + One-Shot Scanner Runner (holiday skip & idempotency)
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { PaperScanScheduler, readOpenPaperSignals } = require('../src/services/alphaQuant/paperScanScheduler');
const { runOnce } = require('../scripts/quant/run-paper-scan-once');

function makePullbackBounceCandles(lastTsSec, count = 65, basePrice = 1400) {
  const bars = [];
  let price = basePrice;
  const unit = basePrice * 0.01;
  for (let i = 0; i < count; i++) {
    const ts = lastTsSec - (count - 1 - i) * 86400;
    const open = price;
    let close, high, low, volume = 100000;
    if (i < count - 7) {
      const step = (i % 3 === 2) ? -unit * 0.5 : unit * 0.9;
      close = open + step;
      high = Math.max(open, close) + unit * 0.5;
      low = Math.min(open, close) - unit * 0.5;
    } else if (i < count - 1) {
      close = open - unit * 0.9;
      high = open + unit * 0.2;
      low = close - unit * 0.3;
    } else {
      close = open + unit * 1.1;
      high = close + unit * 0.1;
      low = open - unit * 0.15;
      volume = 180000;
    }
    price = close;
    bars.push({ timestamp: ts, open: Number(open.toFixed(2)), high: Number(high.toFixed(2)), low: Number(low.toFixed(2)), close: Number(close.toFixed(2)), volume });
  }
  return bars;
}

function makeBullNiftyCandles(lastTsSec, count = 65) {
  const bars = [];
  let p = 24000;
  for (let i = 0; i < count; i++) {
    const ts = lastTsSec - (count - 1 - i) * 86400;
    const open = p;
    const close = p + 30;
    bars.push({ timestamp: ts, open, high: close + 20, low: open - 10, close, volume: 200000 });
    p = close;
  }
  return bars;
}

test('Causal regime tag (niftyAdx14, adx_ge_22) is invariant to injected future NIFTY bars', async () => {
  const now = new Date('2026-12-09T10:30:00Z'); // 16:00 IST POST_MARKET
  const lastSec = Math.floor(new Date('2026-12-09T09:59:00Z').getTime() / 1000);
  const stockBars = makePullbackBounceCandles(lastSec, 65, 1400);
  const baseNifty = makeBullNiftyCandles(lastSec, 65);

  const tmp1 = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-causal1-'));
  const s1 = new PaperScanScheduler({
    universe: [{ symbol: 'RELIANCE.NS', name: 'Reliance', sector: 'Energy' }],
    forwardLogPath: path.join(tmp1, 'fwd.jsonl'),
    tradeLogPath: path.join(tmp1, 'trade.jsonl'),
    anchorPath: path.join(tmp1, 'anchors.log'),
    runLogPath: path.join(tmp1, 'runs.jsonl'),
    dataFeed: { fetchCandles: async (sym) => sym === '^NSEI' ? baseNifty : stockBars }
  });
  const r1 = await s1.runDailyCycle({ now });
  assert.strictEqual(r1.pendingCount, 1);
  const tag1 = { niftyAdx14: r1.pendingSignals[0].niftyAdx14, adx_ge_22: r1.pendingSignals[0].adx_ge_22 };
  assert.strictEqual(typeof tag1.niftyAdx14, 'number');
  assert.strictEqual(typeof tag1.adx_ge_22, 'boolean');

  // Inject 10 volatile future NIFTY bars AFTER lastSec
  const futureNifty = [...baseNifty];
  for (let k = 1; k <= 10; k++) {
    const ts = lastSec + k * 86400;
    const p = 20000 - k * 400;
    futureNifty.push({ timestamp: ts, open: p, high: p + 50, low: p - 300, close: p - 250, volume: 300000 });
  }
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-causal2-'));
  const s2 = new PaperScanScheduler({
    universe: [{ symbol: 'RELIANCE.NS', name: 'Reliance', sector: 'Energy' }],
    forwardLogPath: path.join(tmp2, 'fwd.jsonl'),
    tradeLogPath: path.join(tmp2, 'trade.jsonl'),
    anchorPath: path.join(tmp2, 'anchors.log'),
    runLogPath: path.join(tmp2, 'runs.jsonl'),
    dataFeed: { fetchCandles: async (sym) => sym === '^NSEI' ? futureNifty : stockBars }
  });
  const r2 = await s2.runDailyCycle({ now });
  assert.strictEqual(r2.pendingCount, 1);
  assert.strictEqual(r2.pendingSignals[0].niftyAdx14, tag1.niftyAdx14);
  assert.strictEqual(r2.pendingSignals[0].adx_ge_22, tag1.adx_ge_22);
});

test('run-paper-scan-once skips holiday/weekend and prevents duplicate pending on 2nd run', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-runner-'));
  const fwdLog = path.join(tmp, 'fwd.jsonl');
  const tradeLog = path.join(tmp, 'trade.jsonl');
  const anchorPath = path.join(tmp, 'anchors.log');
  const now = new Date('2026-12-09T10:30:00Z'); // 16:00 IST POST_MARKET
  const lastSec = Math.floor(new Date('2026-12-09T09:59:00Z').getTime() / 1000);
  const stockBars = makePullbackBounceCandles(lastSec, 65, 1400);
  const niftyBars = makeBullNiftyCandles(lastSec, 65);

  const scheduler = new PaperScanScheduler({
    universe: [{ symbol: 'RELIANCE.NS', name: 'Reliance', sector: 'Energy' }],
    forwardLogPath: fwdLog,
    tradeLogPath: tradeLog,
    anchorPath,
    runLogPath: path.join(tmp, 'runs.jsonl'),
    dataFeed: { fetchCandles: async (sym) => sym === '^NSEI' ? niftyBars : stockBars }
  });

  // Run 1 (16:00 IST post-close): creates 1 PENDING
  const run1 = await runOnce({ scheduler, now });
  assert.strictEqual(run1.cycle.pendingCount, 1);
  assert.strictEqual(run1.hashChain.valid, true);

  // Run 2 (same day): 0 duplicates
  const run2 = await runOnce({ scheduler, now: new Date('2026-12-09T11:00:00Z') });
  assert.strictEqual(run2.cycle.pendingCount, 0);

  // Run 3 (holiday/weekend): skipped
  const runHoliday = await runOnce({ scheduler, now: new Date('2026-12-06T06:00:00Z') });
  assert.strictEqual(runHoliday.cycle.scanned, false);
  assert.strictEqual(runHoliday.cycle.session, 'CLOSED_WEEKEND_HOLIDAY');
});
