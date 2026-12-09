/**
 * 🦅 MISSION GQ-FORWARD-HARDEN-001 TEST SUITE
 * Covers:
 * - Item 2: 16:00 IST POST_MARKET scan -> PAPER_SIGNAL_PENDING -> next-day t+1 ASLI open -> PAPER_SIGNAL_OPENED,
 *           future NIFTY bar invariance, and duplicate-run idempotency.
 * - Item 3: Missed-run guard (17:00 IST check, holiday skip, idempotency).
 * - Item 4: Intraday archiver (POST_MARKET only, bar IST date filename, timestamp dedupe).
 * - Item 5: Smoke monitor lifecycle (09:14 wait, 09:15 probe, 15:30 probe, 15:31 stop).
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { PaperScanScheduler, readOpenPaperSignals, readPendingPaperSignals } = require('../src/services/alphaQuant/paperScanScheduler');
const { verifyHashChain } = require('../src/services/alphaQuant/math/hashChainedLog');
const { checkMissedRunForDate, readMissedRuns } = require('../scripts/quant/check-missed-runs');
const { archiveIntradayEod, barTimestampToIstDate } = require('../scripts/quant/archive-intraday-eod');
const { getMonitorState } = require('../scripts/quant/smoke-market-hours-monitor');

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

describe('🦅 MISSION: GQ-FORWARD-HARDEN-001', () => {
  test('Item 2: 16:00 IST scan logs PENDING -> next-day ASLI open logs OPENED -> causal & no duplicates', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-harden2-'));
    const fwdLog = path.join(tmp, 'fwd.jsonl');
    const tradeLog = path.join(tmp, 'trade.jsonl');
    const anchorPath = path.join(tmp, 'anchors.log');
    const runLogPath = path.join(tmp, 'runs.jsonl');

    // Day 1: 16:00 IST (10:30 UTC) on 2026-12-09
    const day1PostClose = new Date('2026-12-09T10:30:00Z');
    const day1BarTs = Math.floor(new Date('2026-12-09T09:59:00Z').getTime() / 1000);
    const stockDay1 = makePullbackBounceCandles(day1BarTs, 65, 1400);
    const niftyDay1 = makeBullNiftyCandles(day1BarTs, 65);

    let stockFeed = stockDay1;
    let niftyFeed = niftyDay1;

    const scheduler = new PaperScanScheduler({
      universe: [{ symbol: 'RELIANCE.NS', name: 'Reliance', sector: 'Energy' }],
      forwardLogPath: fwdLog,
      tradeLogPath: tradeLog,
      anchorPath,
      runLogPath,
      dataFeed: { fetchCandles: async (sym) => sym === '^NSEI' ? niftyFeed : stockFeed }
    });

    // (a) 16:00 IST scan creates PAPER_SIGNAL_PENDING (not OPENED!)
    const r1 = await scheduler.runDailyCycle({ now: day1PostClose });
    assert.strictEqual(r1.session, 'POST_MARKET');
    assert.strictEqual(r1.scanned, true);
    assert.strictEqual(r1.pendingCount, 1);
    assert.strictEqual(r1.openedCount, 0);
    assert.strictEqual(readPendingPaperSignals(fwdLog).length, 1);
    assert.strictEqual(readOpenPaperSignals(fwdLog).length, 0);
    const pendingTag = { niftyAdx14: r1.pendingSignals[0].niftyAdx14, adx_ge_22: r1.pendingSignals[0].adx_ge_22 };

    // (d) 2nd run same day produces 0 duplicates
    const r1Dup = await scheduler.runDailyCycle({ now: new Date('2026-12-09T11:00:00Z') });
    assert.strictEqual(r1Dup.pendingCount, 0);
    assert.strictEqual(readPendingPaperSignals(fwdLog).length, 1);

    // (b) Day 2: next trading day's bar arrives with ASLI open = 1488.50 (different from signal close!)
    const day2BarTs = day1BarTs + 86400;
    const nextOpenPrice = 1488.50;
    stockFeed = [...stockDay1, { timestamp: day2BarTs, open: nextOpenPrice, high: 1495, low: 1480, close: 1490, volume: 120000 }];
    niftyFeed = [...niftyDay1, { timestamp: day2BarTs, open: 25600, high: 25650, low: 25550, close: 25620, volume: 210000 }];

    const r2 = await scheduler.runDailyCycle({ now: new Date('2026-12-10T04:00:00Z') }); // 09:30 IST
    assert.strictEqual(r2.openedCount, 1);
    assert.strictEqual(r2.openedSignals[0].entry, nextOpenPrice);
    assert.strictEqual(r2.openedSignals[0].entryBarTs, day2BarTs);
    assert.strictEqual(r2.openedSignals[0].niftyAdx14, pendingTag.niftyAdx14);
    assert.strictEqual(readPendingPaperSignals(fwdLog).length, 0);
    assert.strictEqual(readOpenPaperSignals(fwdLog).length, 1);
    assert.strictEqual(verifyHashChain(fwdLog).valid, true);
  });

  test('Item 3: Missed-run guard logs MISSED_RUN after 17:00 IST, skips holidays, and is idempotent', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-missed-'));
    const runLogPath = path.join(tmp, 'runs.jsonl');
    const missedLogPath = path.join(tmp, 'missed.log');

    // Wednesday 2026-12-09 17:05 IST (11:35 UTC) with no run -> MISSED_RUN_LOGGED
    const wed1705 = new Date('2026-12-09T11:35:00Z');
    const m1 = checkMissedRunForDate({ now: wed1705, runLogPath, missedLogPath });
    assert.strictEqual(m1.status, 'MISSED_RUN_LOGGED');
    assert.strictEqual(m1.missedAdded, true);

    // Re-run same day -> idempotent
    const m2 = checkMissedRunForDate({ now: wed1705, runLogPath, missedLogPath });
    assert.strictEqual(m2.status, 'ALREADY_LOGGED_MISSED');
    assert.strictEqual(readMissedRuns(missedLogPath).size, 1);

    // Sunday 2026-12-06 -> NON_TRADING_DAY
    const sun = new Date('2026-12-06T12:00:00Z');
    const mSun = checkMissedRunForDate({ now: sun, runLogPath, missedLogPath });
    assert.strictEqual(mSun.status, 'NON_TRADING_DAY');
  });

  test('Item 4: Intraday archiver runs POST_MARKET only, uses bar IST date, and dedupes timestamps', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-arch-'));
    const barTs1 = Math.floor(new Date('2026-12-09T09:55:00Z').getTime() / 1000); // 2026-12-09 15:25 IST
    const barTs2 = Math.floor(new Date('2026-12-09T10:00:00Z').getTime() / 1000); // 2026-12-09 15:30 IST
    assert.strictEqual(barTimestampToIstDate(barTs2), '2026-12-09');

    const mockFeed = {
      fetchCandles: async () => [
        { timestamp: barTs1, open: 100, high: 101, low: 99, close: 100.5, volume: 1000 },
        { timestamp: barTs2, open: 100.5, high: 102, low: 100, close: 101, volume: 1200 }
      ]
    };

    // During market hours -> skipped
    const skipRes = await archiveIntradayEod({
      now: new Date('2026-12-09T05:30:00Z'), // 11:00 IST
      archiveDir: tmp,
      dataFeed: mockFeed,
      skipOptionChain: true
    });
    assert.strictEqual(skipRes.skipped, true);
    assert.strictEqual(skipRes.reason, 'NOT_POST_CLOSE');

    // Post-close -> saves 2026-12-09.json, and 2nd run dedupes cleanly
    const postNow = new Date('2026-12-09T10:40:00Z'); // 16:10 IST
    const ok1 = await archiveIntradayEod({ now: postNow, archiveDir: tmp, dataFeed: mockFeed, skipOptionChain: true });
    assert.strictEqual(ok1.skipped, false);
    assert.strictEqual(ok1.barDateKey, '2026-12-09');

    const ok2 = await archiveIntradayEod({ now: postNow, archiveDir: tmp, dataFeed: mockFeed, skipOptionChain: true });
    const saved = JSON.parse(fs.readFileSync(ok2.outPath, 'utf8'));
    assert.strictEqual(saved.bars5m['^NSEI'].length, 2);
  });

  test('Item 5: Smoke monitor waits at 09:14, probes at 09:15:00 and 15:30:00, stops at 15:31:00 IST', () => {
    // 09:14 IST = 03:44 UTC
    assert.strictEqual(getMonitorState(new Date('2026-12-09T03:44:00Z')).action, 'WAIT_FOR_OPEN');
    // 09:15:00 IST = 03:45:00 UTC
    assert.strictEqual(getMonitorState(new Date('2026-12-09T03:45:00Z')).action, 'PROBE');
    // 15:30:00 IST = 10:00:00 UTC
    assert.strictEqual(getMonitorState(new Date('2026-12-09T10:00:00Z')).action, 'PROBE');
    // 15:31:00 IST = 10:01:00 UTC
    assert.strictEqual(getMonitorState(new Date('2026-12-09T10:01:00Z')).action, 'STOP');
  });
});
