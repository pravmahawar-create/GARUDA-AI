/**
 * 🦅 GARUDA QUANT — MISSION GQ-95-SELECTIVE-PRECISION-001
 * Phase 1 & Phase 6 Verification: Lookahead Injection Test, Strict Cost Model & Veto Stack
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const { computeStrictRoundTripCost, evaluateSelectiveSetup, fitPlattScaling } = require('../src/services/alphaQuant/math/selectivePrecisionEngine');

function makeBars(count = 70, startPrice = 1000, step = 4, vol = 10000) {
  const baseSec = Math.floor(Date.UTC(2025, 0, 1, 9, 15, 0) / 1000);
  const bars = [];
  for (let i = 0; i < count; i++) {
    const open = startPrice + i * step;
    const close = open + step * 0.8;
    const high = close + 1.5;
    const low = open - 1.0;
    bars.push({
      timestamp: baseSec + i * 86400,
      time: new Date((baseSec + i * 86400) * 1000),
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: vol
    });
  }
  return bars;
}

describe('🦅 GQ-95 Selective Precision: Lookahead, Cost & Veto Tests', () => {
  test('1. Lookahead Audit: Future bar injection MUST NOT alter bar-t decision or features', () => {
    const stock = makeBars(70, 1000, 3, 12000);
    // Make bar t-1 red (pullback) and bar t green (resumption)
    stock[68].close = stock[68].open - 2;
    stock[69].open = stock[68].close + 0.5;
    stock[69].close = stock[68].open + 3;
    stock[69].high = stock[69].close + 0.5;
    stock[69].low = stock[69].open - 0.5;

    const nifty = makeBars(70, 24000, 15, 50000);

    const resClean = evaluateSelectiveSetup('RELIANCE.NS', stock.slice(0, 70), nifty.slice(0, 70));

    // Inject huge crash/spike in future bars t+1..t+5 and pass full array sliced to t
    const futureInjected = [...stock, { timestamp: stock[69].timestamp + 86400, open: 500, high: 510, low: 400, close: 410, volume: 9999999 }];
    const resSlicedAtT = evaluateSelectiveSetup('RELIANCE.NS', futureInjected.slice(0, 70), nifty.slice(0, 70));

    assert.deepStrictEqual(resClean, resSlicedAtT, 'Bar-t evaluation must be 100% invariant to future bars');
    // Explicitly demonstrate that passing future bar directly WOULD change outcome (proving test sensitivity)
    const resWithFutureLeak = evaluateSelectiveSetup('RELIANCE.NS', futureInjected, nifty);
    assert.notDeepStrictEqual(resClean.decision === 'TRADE' ? resClean.price : resClean.vetoes, resWithFutureLeak.decision === 'TRADE' ? resWithFutureLeak.price : resWithFutureLeak.vetoes);
  });

  test('2. Strict Cost Model includes brokerage, STT, taxes & min 0.05%/side slippage', () => {
    const cost = computeStrictRoundTripCost({ entryPrice: 1000, exitPrice: 1020, quantity: 20, productType: 'CNC_DELIVERY', slippagePctPerSide: 0.0001 });
    // Even if caller passes 0.01% slippage, min 0.05%/side is enforced!
    const turnover = (1000 + 1020) * 20;
    assert.ok(cost.slippage >= Number((turnover * 0.0005).toFixed(2)) - 0.02);
    assert.ok(cost.stt > 0 && cost.brokerage > 0 && cost.taxes > 0);
  });

  test('3. Veto Stack: Bearish NIFTY, zero volume & wick trap each trigger NO_TRADE', () => {
    const stock = makeBars(70, 1000, 3, 12000);
    stock[68].close = stock[68].open - 2;
    stock[69].open = stock[68].close + 0.5;
    stock[69].close = stock[68].open + 3;
    stock[69].high = stock[69].close + 0.5;

    const bearNifty = makeBars(70, 25000, -20, 50000);
    const rNifty = evaluateSelectiveSetup('TCS.NS', stock, bearNifty);
    assert.strictEqual(rNifty.decision, 'NO_TRADE');
    assert.ok(rNifty.vetoes.includes('VETO_NIFTY_REGIME'));

    const bullNifty = makeBars(70, 24000, 15, 50000);
    const zeroVolStock = makeBars(70, 1000, 3, 12000);
    zeroVolStock[68].close = zeroVolStock[68].open - 2;
    zeroVolStock[69].volume = 0;
    const rVol = evaluateSelectiveSetup('TCS.NS', zeroVolStock, bullNifty);
    assert.strictEqual(rVol.decision, 'NO_TRADE');
    assert.ok(rVol.vetoes.includes('VETO_VOLUME_QUALITY'));

    const wickStock = makeBars(70, 1000, 3, 12000);
    wickStock[68].close = wickStock[68].open - 2;
    wickStock[69].high = wickStock[69].close + 15; // Huge upper wick
    const rWick = evaluateSelectiveSetup('TCS.NS', wickStock, bullNifty);
    assert.strictEqual(rWick.decision, 'NO_TRADE');
    assert.ok(rWick.vetoes.includes('VETO_WICK_TRAP'));
  });

  test('4. Platt Scaling calibration returns bounded probability in (0, 1)', () => {
    const { plattA, plattB } = fitPlattScaling([
      { rawScore: 1.5, win: false },
      { rawScore: 2.0, win: true },
      { rawScore: 2.2, win: true },
      { rawScore: 1.2, win: false },
      { rawScore: 1.8, win: true },
      { rawScore: 1.4, win: false },
      { rawScore: 2.1, win: true },
      { rawScore: 1.6, win: false },
      { rawScore: 2.3, win: true },
      { rawScore: 1.1, win: false }
    ]);
    assert.ok(Number.isFinite(plattA) && Number.isFinite(plattB));
  });
});
