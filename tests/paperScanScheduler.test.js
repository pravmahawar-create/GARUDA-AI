/**
 * 🦅 GARUDA QUANT — PAPER-SCAN SCHEDULER TEST SUITE
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { PaperScanScheduler, readOpenPaperSignals } = require('../src/services/alphaQuant/paperScanScheduler');
const { verifyHashChain } = require('../src/services/alphaQuant/math/hashChainedLog');

function makePullbackBounceCandles(lastTsSec, count = 65, basePrice = 1400) {
  const bars = [];
  let price = basePrice;
  const unit = basePrice * 0.01;
  for (let i = 0; i < count; i++) {
    const ts = lastTsSec - (count - 1 - i) * 86400;
    let open = price;
    let close, high, low, volume = 100000;
    if (i < count - 7) {
      close = open + (i % 3 === 2 ? -unit * 0.5 : unit * 0.9);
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
    bars.push({ timestamp: ts, open, high, low, close, volume });
  }
  return bars;
}

function makeBullNiftyCandles(lastTsSec, count = 65) {
  const bars = [];
  for (let i = 0; i < count; i++) {
    const ts = lastTsSec - (count - 1 - i) * 86400;
    const o = 24000 + i * 25;
    const c = o + 18;
    bars.push({ timestamp: ts, open: o, high: c + 5, low: o - 5, close: c, volume: 200000 });
  }
  return bars;
}

describe('PaperScanScheduler (Paper Only)', () => {
  test('Scans during market hours, avoids duplicates, tracks SL/Target outcome & writes daily hash anchor', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-pscan-'));
    const fwdLog = path.join(tmpDir, 'gq-expectancy-forward-paper.jsonl');
    const tradeLog = path.join(tmpDir, 'trade-command-log.jsonl');
    const anchorPath = path.join(tmpDir, 'hash-anchors.log');

    const day1Now = new Date('2026-12-09T05:30:00Z'); // 11:00 IST (Market hours)
    const day1Sec = Math.floor(day1Now.getTime() / 1000) - 60;
    const stockBarsDay1 = makePullbackBounceCandles(day1Sec, 65, 1400);
    const niftyBarsDay1 = makeBullNiftyCandles(day1Sec, 65);

    let currentStockBars = stockBarsDay1;
    let currentNiftyBars = niftyBarsDay1;

    const scheduler = new PaperScanScheduler({
      universe: [{ symbol: 'RELIANCE.NS', name: 'Reliance', sector: 'Energy' }],
      forwardLogPath: fwdLog,
      tradeLogPath: tradeLog,
      anchorPath,
      dataFeed: {
        fetchCandles: async (sym) => sym === '^NSEI' ? currentNiftyBars : currentStockBars
      }
    });

    // Cycle 1: Opens 1 paper signal & writes hash anchor
    const c1 = await scheduler.runDailyCycle({ now: day1Now });
    assert.strictEqual(c1.mode, 'PAPER_ONLY');
    assert.strictEqual(c1.scanned, true);
    assert.strictEqual(c1.openedCount, 1);
    assert.strictEqual(c1.closedCount, 0);
    assert.strictEqual(c1.anchor.written, true);
    assert.strictEqual(readOpenPaperSignals(fwdLog).length, 1);

    // Cycle 2 (same day, same bars): Must NOT duplicate open signal
    const c2 = await scheduler.runDailyCycle({ now: new Date('2026-12-09T06:00:00Z') });
    assert.strictEqual(c2.openedCount, 0);
    assert.strictEqual(readOpenPaperSignals(fwdLog).length, 1);

    // Cycle 3 (Next day, bar hits target): Must close signal with PAPER_TRADE_CLOSED
    const openSig = readOpenPaperSignals(fwdLog)[0];
    const day2Now = new Date('2026-12-10T05:30:00Z');
    const day2Bar = {
      timestamp: day1Sec + 86400,
      open: openSig.entry + 2,
      high: openSig.target + 10,
      low: openSig.entry - 2,
      close: openSig.target + 5,
      volume: 150000
    };
    currentStockBars = [...stockBarsDay1, day2Bar];
    currentNiftyBars = [...niftyBarsDay1, { timestamp: day1Sec + 86400, open: 25600, high: 25700, low: 25580, close: 25680, volume: 210000 }];

    const c3 = await scheduler.runDailyCycle({ now: day2Now });
    assert.strictEqual(c3.closedCount, 1);
    assert.strictEqual(c3.closedOutcomes[0].outcome, 'TARGET_HIT');
    assert.strictEqual(readOpenPaperSignals(fwdLog).length, 0);
    assert.strictEqual(verifyHashChain(fwdLog).valid, true);
    assert.strictEqual(fs.readFileSync(anchorPath, 'utf8').trim().split('\n').length, 2);
  });

  test('Skips scanning outside market hours (weekend/post-market)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-pscan-closed-'));
    const scheduler = new PaperScanScheduler({
      universe: [{ symbol: 'RELIANCE.NS', name: 'Reliance', sector: 'Energy' }],
      forwardLogPath: path.join(tmpDir, 'fwd.jsonl'),
      tradeLogPath: path.join(tmpDir, 'trade.jsonl'),
      anchorPath: path.join(tmpDir, 'hash-anchors.log'),
      dataFeed: { fetchCandles: async () => { throw new Error('Should not scan when closed'); } }
    });

    const sunday = new Date('2026-12-06T06:00:00Z');
    const res = await scheduler.runDailyCycle({ now: sunday });
    assert.strictEqual(res.scanned, false);
    assert.strictEqual(res.openedCount, 0);
    assert.strictEqual(res.session, 'CLOSED_WEEKEND_HOLIDAY');
  });
});
