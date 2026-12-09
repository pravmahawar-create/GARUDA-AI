/**
 * 🦅 MISSION GQ-INTRADAY-RESEARCH-001 TEST SUITE
 * 1. MIS intraday cost hand-verified calculation
 * 2. NIFTY & BANKNIFTY pivots strictly from previous closed daily bar (invariant to today's bar)
 * 3. Simple Hindi /plan & /trade format + funds-based / paper-mode footer
 * 4. Scoreboard daily loss limit & "aaj ke liye bas, kal dekhenge"
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { computeIntradayMisCost } = require('../src/services/alphaQuant/math/intradayCostModel');
const { DailyMarketAdvisor, computePreviousClosedDailyPivots, resolveMaxLossFooter } = require('../src/services/alphaQuant/dailyMarketAdvisor');
const { evaluateTradeCommand } = require('../src/services/alphaQuant/tradeCommandService');
const { buildScoreboard } = require('../scripts/quant/daily-paper-scoreboard');
const { appendHashChainedEntry } = require('../src/services/alphaQuant/math/hashChainedLog');

describe('🦅 MISSION: GQ-INTRADAY-RESEARCH-001', () => {
  test('1. Intraday MIS cost matches hand-calculated example (sell-side STT + 0.05% slippage/side)', () => {
    // entry=1000, exit=1010, qty=100 => buyVal=100000, sellVal=101000, turnover=201000
    // brokerage = 20 + 20 = 40
    // stt = 101000 * 0.00025 = 25.25
    // exchange = 201000 * 0.0000325 = 6.5325
    // sebi = 201000 * 0.000001 = 0.201
    // stamp = 100000 * 0.00003 = 3.00
    // gst = (40 + 6.5325 + 0.201) * 0.18 = 8.41203
    // slippage = 201000 * 0.0005 = 100.50
    // total = 183.89553 => 183.90
    const res = computeIntradayMisCost({ entryPrice: 1000, exitPrice: 1010, quantity: 100, side: 'BUY' });
    assert.strictEqual(res.brokerage, 40);
    assert.strictEqual(res.stt, 25.25);
    assert.strictEqual(res.stamp, 3);
    assert.strictEqual(res.slippage, 100.5);
    assert.strictEqual(res.totalCost, 183.9);
  });

  test('2. NIFTY & BANKNIFTY pivots ignore today incomplete bar and stay identical', () => {
    const yesterdayTs = Math.floor(new Date('2026-12-09T09:30:00Z').getTime() / 1000); // 2026-12-09 15:00 IST
    const todayTs = Math.floor(new Date('2026-12-10T04:30:00Z').getTime() / 1000); // 2026-12-10 10:00 IST

    const barsA = [
      { timestamp: yesterdayTs, open: 24500, high: 24700, low: 24400, close: 24600, volume: 100000 },
      { timestamp: todayTs, open: 24610, high: 24650, low: 24580, close: 24620, volume: 20000 }
    ];
    const barsB = [
      { timestamp: yesterdayTs, open: 24500, high: 24700, low: 24400, close: 24600, volume: 100000 },
      { timestamp: todayTs, open: 24610, high: 25999, low: 23000, close: 25500, volume: 90000 }
    ];

    const pA = computePreviousClosedDailyPivots(barsA, '2026-12-10');
    const pB = computePreviousClosedDailyPivots(barsB, '2026-12-10');
    assert.deepStrictEqual(pA, pB);
    assert.strictEqual(pA.dateKey, '2026-12-09');
    assert.ok(pA.R1 > pA.P && pA.R2 > pA.R1 && pA.R3 > pA.R2);
    assert.ok(pA.S1 < pA.P && pA.S2 < pA.S1 && pA.S3 < pA.S2);
  });

  test('3. Simple Hindi /plan & /trade format includes pivots, decision, and funds-based/paper footer', async () => {
    const f1 = await resolveMaxLossFooter({ broker: { getFunds: async () => ({ availableBalance: 100000 }) } });
    assert.strictEqual(f1, 'Aaj ka max nuksan: Rs 1000');
    const f2 = await resolveMaxLossFooter({ broker: { getFunds: async () => { throw new Error('NO_FUNDS'); } } });
    assert.strictEqual(f2, 'Aaj ka max nuksan: limit: paper mode');

    const now = new Date('2026-12-10T05:30:00Z'); // 11:00 IST
    const yestTs = Math.floor(new Date('2026-12-09T09:30:00Z').getTime() / 1000);
    const mockBars = [];
    for (let i = 0; i < 35; i++) {
      mockBars.push({ timestamp: yestTs - (34 - i) * 86400, open: 24500, high: 24700, low: 24400, close: 24600, volume: 100000 });
    }
    mockBars.push({ timestamp: Math.floor(now.getTime() / 1000) - 120, open: 24610, high: 24660, low: 24590, close: 24640, volume: 50000 });

    const advisor = new DailyMarketAdvisor({
      universe: [{ symbol: 'RELIANCE.NS', name: 'Reliance', sector: 'Energy' }],
      dataFeed: {
        fetchCandles: async () => mockBars,
        fetchIndiaVix: async () => ({ vix: 13.5, regime: 'NORMAL' })
      }
    });
    const planRes = await advisor.generateDailyPlan({ now, broker: { getFunds: async () => ({ availableBalance: 100000 }) } });
    assert.ok(planRes.message.includes('Upar rukawat:'));
    assert.ok(planRes.message.includes('Neeche sahara:'));
    assert.ok(planRes.message.includes('Aaj ka faisla:'));
    assert.ok(planRes.message.includes('Aaj ka max nuksan: Rs 1000'));
    assert.ok(!planRes.message.toLowerCase().includes('profit pakka'));

    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-tcmd-'));
    const tradeRes = await evaluateTradeCommand('', {
      now: new Date('2026-12-10T03:00:00Z'), // PRE_MARKET
      tradeLogPath: path.join(tmp, 'trade.jsonl'),
      dataFeed: { fetchCandles: async () => mockBars }
    });
    assert.ok(tradeRes.message.includes('Aaj ka faisla: WAIT'));
    assert.ok(tradeRes.message.includes('Aaj ka max nuksan: limit: paper mode'));
  });

  test('4. Scoreboard displays daily loss limit and triggers "aaj ke liye bas, kal dekhenge" when hit', async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-sb-'));
    const fwdLog = path.join(tmp, 'fwd.jsonl');
    const missedLog = path.join(tmp, 'missed.log');
    const ksPath = path.join(tmp, 'ks.json');
    const now = new Date('2026-12-10T11:00:00Z'); // 16:30 IST

    appendHashChainedEntry(fwdLog, {
      event: 'PAPER_TRADE_CLOSED',
      signalId: 'SIG-LOSS-1',
      netPnl: -3200,
      timestamp: now.toISOString()
    });

    const sb = await buildScoreboard({
      now,
      forwardLogPath: fwdLog,
      missedLogPath: missedLog,
      killSwitchPath: ksPath,
      fetchNifty: false
    });
    assert.strictEqual(sb.dailyLimitHit, true);
    assert.ok(sb.message.includes('Aaj ka nuksan limit: Rs 3000'));
    assert.ok(sb.message.includes('aaj ke liye bas, kal dekhenge'));
  });
});
