/**
 * 🦅 REGRESSION TEST: signalId propagation + same-cycle duplicate-open guard
 * Verifies that:
 * 1) trackSignalOutcome persists signalId on PAPER_TRADE_CLOSED so readOpenPaperSignals()
 *    accurately removes the closed signal.
 * 2) PaperScanScheduler does not re-open the same symbol in the exact cycle it just closed.
 */

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { trackSignalOutcome } = require('../src/services/alphaQuant/tradeCommandService');
const { PaperScanScheduler, readOpenPaperSignals } = require('../src/services/alphaQuant/paperScanScheduler');
const { appendHashChainedEntry } = require('../src/services/alphaQuant/math/hashChainedLog');

function makePullbackBounceCandles(lastTsSec, count = 65, basePrice = 1000) {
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
    const close = p + 25;
    bars.push({ timestamp: ts, open, high: close + 20, low: open - 15, close, volume: 200000 });
    p = close;
  }
  return bars;
}

test('Regression: PAPER_TRADE_CLOSED carries signalId & same-cycle close prevents immediate re-open', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-reg-sigid-'));
  const fwdLog = path.join(tmpDir, 'fwd.jsonl');
  const tradeLog = path.join(tmpDir, 'trade.jsonl');
  const anchorPath = path.join(tmpDir, 'anchors.log');

  const opened = appendHashChainedEntry(fwdLog, {
    event: 'PAPER_SIGNAL_OPENED',
    mode: 'PAPER_ONLY',
    signalId: 'SIG-REG-001',
    symbol: 'RELIANCE.NS',
    instrument: 'RELIANCE',
    action: 'BUY',
    entry: 1000,
    stopLoss: 980,
    target: 1030,
    size: 10,
    entryBarTs: Math.floor(new Date('2026-12-09T05:30:00Z').getTime() / 1000) - 86400
  });
  assert.strictEqual(readOpenPaperSignals(fwdLog).length, 1);

  const closedRes = trackSignalOutcome(
    opened,
    [{ timestamp: opened.entryBarTs + 86400, open: 1005, high: 1035, low: 1000, close: 1032 }],
    { forwardLogPath: fwdLog }
  );
  assert.strictEqual(closedRes.closed, true);
  assert.strictEqual(closedRes.record.signalId, 'SIG-REG-001');
  assert.strictEqual(readOpenPaperSignals(fwdLog).length, 0);

  // Now test scheduler same-cycle close -> must NOT re-open same symbol in same cycle
  const day1Now = new Date('2026-12-09T10:30:00Z'); // 16:00 IST POST_MARKET
  const day1Sec = Math.floor(new Date('2026-12-09T09:59:00Z').getTime() / 1000);
  const stockBarsDay1 = makePullbackBounceCandles(day1Sec, 65, 1400);
  const niftyBarsDay1 = makeBullNiftyCandles(day1Sec, 65);
  let stockFeed = stockBarsDay1;
  let niftyFeed = niftyBarsDay1;

  const scheduler = new PaperScanScheduler({
    universe: [{ symbol: 'RELIANCE.NS', name: 'Reliance', sector: 'Energy' }],
    forwardLogPath: fwdLog,
    tradeLogPath: tradeLog,
    anchorPath,
    runLogPath: path.join(tmpDir, 'runs.jsonl'),
    dataFeed: { fetchCandles: async (sym) => sym === '^NSEI' ? niftyFeed : stockFeed }
  });

  await scheduler.runDailyCycle({ now: day1Now }); // creates PENDING
  stockFeed = [...stockBarsDay1, { timestamp: day1Sec + 86400, open: 1450, high: 1465, low: 1445, close: 1460, volume: 150000 }];
  niftyFeed = [...niftyBarsDay1, { timestamp: day1Sec + 86400, open: 25600, high: 25700, low: 25580, close: 25680, volume: 210000 }];
  await scheduler.runDailyCycle({ now: new Date('2026-12-10T04:00:00Z') }); // fills OPENED

  const openSig = readOpenPaperSignals(fwdLog)[0];
  stockFeed = [...stockFeed, { timestamp: day1Sec + 2 * 86400, open: openSig.entry + 2, high: openSig.target + 10, low: openSig.entry - 2, close: openSig.target + 5, volume: 150000 }];
  niftyFeed = [...niftyFeed, { timestamp: day1Sec + 2 * 86400, open: 25700, high: 25800, low: 25680, close: 25780, volume: 210000 }];

  const c2 = await scheduler.runDailyCycle({ now: new Date('2026-12-11T10:30:00Z') });
  assert.strictEqual(c2.closedCount, 1);
  assert.strictEqual(c2.pendingCount, 0);
  assert.strictEqual(readOpenPaperSignals(fwdLog).length, 0);
});
