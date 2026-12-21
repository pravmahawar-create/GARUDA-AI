const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { ConfluenceScorer } = require('../src/services/alphaQuant/confluenceScorer');
const { NiftyOptionsSniperDaemon } = require('../scripts/daemons/nifty-options-sniper-daemon');

function buildBullHistory(len = 25) {
  return Array.from({ length: len }, (_, i) => ({
    open: 25500 + i * 2,
    high: 25520 + i * 2,
    low: 25490 + i * 2,
    close: 25510 + i * 2,
    rsi: 55,
    macdHist: 1.5
  }));
}

function buildBullCandle(overrides = {}) {
  const t = new Date('2026-12-17T04:45:00.000Z'); // 10:15 AM IST
  return {
    time: t,
    timestamp: Math.floor(t.getTime() / 1000),
    open: 25560,
    high: 25615,
    low: 25555,
    close: 25605,
    ema9: 25575,
    ema21: 25540,
    ema50: 25500,
    ema200: 25400,
    rsi: 60,
    macd: 14,
    macdSignal: 9,
    macdHist: 5,
    volume: 20000,
    volumeRatio: 2.0,
    vwap: 25545,
    atr: 25,
    adx: 26,
    ...overrides
  };
}

describe('NiftyOptionsSniperDaemon GQ-INTRADAY-002 Profitability Guards', () => {
  it('1. Enforces doc-aligned defaults: minAdx=22, allowMeanReversion=false, requireMacroAligned=true, cooldownMinutesAfterSl=30', () => {
    const d = new NiftyOptionsSniperDaemon({ persistLedger: false });
    assert.equal(d.minAdx, 22);
    assert.equal(d.allowMeanReversion, false);
    assert.equal(d.requireMacroAligned, true);
    assert.equal(d.cooldownMinutesAfterSl, 30);
  });

  it('2. Blocks ADX < 22 setups (including mean-reversion reversals) when minAdx=22 & allowMeanReversion=false', () => {
    const scorer = new ConfluenceScorer({ minConfidenceThreshold: 75 });
    const history = Array.from({ length: 25 }, (_, i) => ({
      open: 25620 - i,
      high: 25625,
      low: 25582,
      close: 25615 - i,
      rsi: i === 24 ? 31 : 35,
      macdHist: -2
    }));
    const revCandle = buildBullCandle({
      open: 25588,
      high: 25612,
      low: 25584,
      close: 25610,
      ema9: 25595,
      ema21: 25608,
      ema50: 25630,
      ema200: 25680,
      rsi: 34.5,
      macd: -4,
      macdSignal: -5,
      macdHist: 1,
      volumeRatio: 1.35,
      vwap: 25606,
      supertrend: 25586,
      atr: 14,
      adx: 19
    });

    const res = scorer.evaluateSetup(revCandle, history, revCandle, {
      minAdx: 22,
      allowMeanReversion: false,
      requireMacroAligned: true,
      macro15m: { macroTrend: 'BULLISH' }
    });
    assert.equal(res.isQualified, false);
    assert.equal(res.score, 0);
    assert.ok(res.factors.some(f => f.includes('ADX: 19 < 22')));
  });

  it('3. Blocks counter-trend or SIDEWAYS 15m macro entries when requireMacroAligned=true', () => {
    const d = new NiftyOptionsSniperDaemon({ persistLedger: false });
    const history = buildBullHistory();
    const candle = buildBullCandle({ adx: 28 });

    const sidewaysRes = d.evaluateCandle(candle, history, [], {
      vixData: { vix: 14 },
      macro15m: { macroTrend: 'SIDEWAYS' }
    });
    assert.equal(sidewaysRes.action, 'NO_SETUP');

    const bearMacroRes = d.evaluateCandle(candle, history, [], {
      vixData: { vix: 14 },
      macro15m: { macroTrend: 'BEARISH' }
    });
    assert.equal(bearMacroRes.action, 'NO_SETUP');

    const bullMacroRes = d.evaluateCandle(candle, history, [], {
      vixData: { vix: 14 },
      macro15m: { macroTrend: 'BULLISH' }
    });
    assert.equal(bullMacroRes.action, 'ENTRY_TRIGGERED');
    assert.equal(bullMacroRes.position.setupType, 'TREND_MOMENTUM');
  });

  it('4. Enforces 30m post-SL cooldown and resets cleanly on resetDailySession()', () => {
    const d = new NiftyOptionsSniperDaemon({
      persistLedger: false,
      cooldownMinutesAfterSl: 30,
      maxDailyRiskPercent: 0.25 // allow second trade after SL in unit test
    });
    const history = buildBullHistory();
    const entryCandle = buildBullCandle({ adx: 28 });
    const ctx = { vixData: { vix: 14 }, macro15m: { macroTrend: 'BULLISH' } };

    const e1 = d.evaluateCandle(entryCandle, history, [], ctx);
    assert.equal(e1.action, 'ENTRY_TRIGGERED');

    // Force SL hit 5 minutes later (10:20 IST)
    const slTime = new Date(entryCandle.time.getTime() + 5 * 60 * 1000);
    const slCandle = buildBullCandle({
      time: slTime,
      timestamp: Math.floor(slTime.getTime() / 1000),
      low: entryCandle.close - 200,
      close: entryCandle.close - 150,
      adx: 28
    });
    const exitEv = d.evaluateCandle(slCandle, history, [], ctx);
    assert.equal(exitEv.action, 'EXIT_TRIGGERED');
    assert.ok(exitEv.trade.exitReason.includes('STOP_LOSS_HIT'));
    assert.equal(d.lastExitWasSl, true);

    // 10 minutes after SL (10:30 IST) -> blocked by cooldown
    const tooSoonTime = new Date(slTime.getTime() + 10 * 60 * 1000);
    const tooSoonRes = d.evaluateCandle(
      buildBullCandle({ time: tooSoonTime, timestamp: Math.floor(tooSoonTime.getTime() / 1000), adx: 28 }),
      history, [], ctx
    );
    assert.equal(tooSoonRes.action, 'COOLDOWN_AFTER_SL');
    assert.equal(tooSoonRes.remainingMinutes, 20);

    // 30 minutes after SL (10:50 IST) -> allowed again
    const afterCooldownTime = new Date(slTime.getTime() + 30 * 60 * 1000);
    const allowedRes = d.evaluateCandle(
      buildBullCandle({ time: afterCooldownTime, timestamp: Math.floor(afterCooldownTime.getTime() / 1000), adx: 28 }),
      history, [], ctx
    );
    assert.equal(allowedRes.action, 'ENTRY_TRIGGERED');

    // Daily reset clears cooldown state
    d.resetDailySession('2026-12-18');
    assert.equal(d.lastExitMinute, null);
    assert.equal(d.lastExitWasSl, false);
  });

  it('5. Persists lastExitMinute & lastExitWasSl across same-day ledger restarts and clears them on new-day reset', () => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-sniper-cool-'));
    const ledgerPath = path.join(tmpDir, 'ledger.json');
    try {
      const d1 = new NiftyOptionsSniperDaemon({
        ledgerPath,
        persistLedger: true,
        restoreLedger: false,
        cooldownMinutesAfterSl: 30
      });
      const todayIst = NiftyOptionsSniperDaemon.getIstDateString();
      d1.dateIst = todayIst;
      d1.lastExitMinute = 620; // 10:20 IST
      d1.lastExitWasSl = true;
      assert.equal(d1.saveLedgerState(), true);

      // Simulate PM2 restart on the same IST day
      const d2 = new NiftyOptionsSniperDaemon({
        ledgerPath,
        persistLedger: true,
        restoreLedger: true,
        cooldownMinutesAfterSl: 30
      });
      assert.equal(d2.lastExitMinute, 620);
      assert.equal(d2.lastExitWasSl, true);

      // Simulate next-day ledger load
      const raw = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
      raw.dateIst = '2020-01-01';
      fs.writeFileSync(ledgerPath, JSON.stringify(raw, null, 2), 'utf8');

      const d3 = new NiftyOptionsSniperDaemon({
        ledgerPath,
        persistLedger: true,
        restoreLedger: true,
        cooldownMinutesAfterSl: 30
      });
      assert.equal(d3.lastExitMinute, null);
      assert.equal(d3.lastExitWasSl, false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('6. Applies overextension penalty symmetrically before ADX bonus for both bullish and bearish setups', () => {
    const scorer = new ConfluenceScorer({ minConfidenceThreshold: 75 });
    // History close to 25000 so riskAmount is within safe [0.07%, 2.5%] band
    const nearHistory = Array.from({ length: 25 }, (_, i) => ({
      open: 25010 + i,
      high: 25040 + i,
      low: 24980 + i,
      close: 25005 + i,
      rsi: 50,
      macdHist: -1
    }));
    const t = new Date('2026-12-17T04:45:00.000Z'); // 10:15 AM IST
    // Bull base = 5 (close>ema200) -> -20 overext = -15 -> no ADX boost
    // Bear base = 20 (12 below vwap + 8 red benchmark) -> -20 overext = 0 -> no ADX boost
    // Old asymmetric code gave Bear +15 ADX boost BEFORE -20 penalty (final 15 with ADX factor!).
    const lowBaseBear = {
      time: t,
      timestamp: Math.floor(t.getTime() / 1000),
      open: 25000,
      high: 25050,
      low: 24980,
      close: 25010,
      ema9: 25500,
      ema21: 25500, // >1.2% away -> isOverExtended=true
      ema50: 25600,
      ema200: 24900, // close > ema200 (+5 bull, 0 bear)
      rsi: 50,
      macd: 0,
      macdSignal: 0,
      macdHist: -1,
      volume: 10000,
      volumeRatio: 1.0,
      vwap: 25450, // close < vwap (+12 bear)
      atr: 30,
      adx: 30
    };
    const lowRes = scorer.evaluateSetup(lowBaseBear, nearHistory, {
      ema9: 25500, ema21: 25500, close: 25400, open: 25450, vwap: 25450 // +8 red territory only
    }, {
      minAdx: 22,
      allowMeanReversion: false
    });
    assert.equal(lowRes.isQualified, false);
    assert.equal(lowRes.score, 0);
    assert.ok(Array.isArray(lowRes.factors));
    assert.equal(lowRes.factors.some(f => f.includes('Strong Directional Trend (ADX: 30')), false);
  });
});
