/**
 * 🦅 GARUDA QUANT — MISSION GQ-ACCURACY-AND-DAILY-ADVISOR-001
 * Verification Suite: Signal Intelligence, Accuracy Filters, Daily Hindi Advisor & Intraday Alerts
 */

const { test, describe } = require('node:test');
const assert = require('node:assert');

const { toMs, estimateRoundTripCost, analyzeMarketContext } = require('../src/services/alphaQuant/math/signalIntelligenceFilter');
const { AlphaIndiaAgent } = require('../src/services/alphaQuant/agents/alphaIndiaAgent');
const { AlphaPositionalSwingAgent } = require('../src/services/alphaQuant/agents/alphaPositionalSwingAgent');
const { DailyMarketAdvisor } = require('../src/services/alphaQuant/dailyMarketAdvisor');
const { TelegramQuantNotifier } = require('../src/services/alphaQuant/telegramQuantNotifier');
const { detectCommand } = require('../src/services/garudaCommandRouter');

function makeTrendingCandles(count = 60, startPrice = 1000, step = 4, volume = 10000) {
  const baseSec = Math.floor(Date.UTC(2026, 11, 7, 5, 0, 0) / 1000); // 10:30 IST
  const candles = [];
  for (let i = 0; i < count; i++) {
    const open = startPrice + i * step;
    const close = open + step * 0.85;
    const high = close + 1.5;
    const low = open - 1.0;
    candles.push({
      timestamp: baseSec + i * 3600,
      time: new Date((baseSec + i * 3600) * 1000),
      open: Number(open.toFixed(2)),
      high: Number(high.toFixed(2)),
      low: Number(low.toFixed(2)),
      close: Number(close.toFixed(2)),
      volume: i === count - 1 ? volume * 1.6 : volume
    });
  }
  return candles;
}

describe('🦅 GARUDA QUANT: Accuracy & Daily Hindi Advisor Suite', () => {
  test('1. Timestamp normalization handles Yahoo epoch seconds & ms without 1970 bug', () => {
    const sec = Math.floor(Date.UTC(2026, 11, 8, 5, 30, 0) / 1000); // 11:00 IST
    assert.strictEqual(toMs(sec), sec * 1000);
    assert.strictEqual(toMs(sec * 1000), sec * 1000);

    const agent = new AlphaIndiaAgent();
    assert.strictEqual(agent.isWithinEntrySession(sec, 'BULLISH'), true, '11:00 IST in epoch seconds must be allowed');
  });

  test('2. False-breakout wick trap & cost-aware R:R gates protect capital', () => {
    const candles = makeTrendingCandles(60, 1000, 3, 10000);
    // Inject huge upper wick (bull trap) on last candle
    const last = candles[candles.length - 1];
    last.high = last.close + 8;
    const ctx = analyzeMarketContext(candles);
    assert.strictEqual(ctx.valid, true);
    assert.strictEqual(ctx.bullTrapRisk, true, 'Huge upper wick must trigger bullTrapRisk');

    const agent = new AlphaIndiaAgent();
    const res = agent.evaluateSetup('RELIANCE.NS', candles, { bypassSessionCheck: true });
    assert.strictEqual(res.shouldTrade, false);
    assert.strictEqual(res.code, 'FALSE_BREAKOUT_TRAP_VETO');

    const cost = estimateRoundTripCost({ entryPrice: 1000, exitPrice: 1020, quantity: 10, productType: 'MIS' });
    assert.ok(cost.totalCost > 0 && cost.label === 'ASSUMPTION_PENDING_BROKER_CERTIFICATION');
  });

  test('3. AlphaPositionalSwingAgent enforces Long-Only CNC, positive R:R & rejects trap setups', () => {
    const candles = makeTrendingCandles(60, 1500, 5, 20000);
    const last = candles[candles.length - 1];
    last.high = last.close + 60; // Trap wick
    const swing = new AlphaPositionalSwingAgent();
    const res = swing.evaluateSetup('TCS.NS', candles);
    assert.strictEqual(res.shouldTrade, false);

    // Bearish NIFTY benchmark must veto long swing setups
    const bearishNifty = makeTrendingCandles(60, 25000, -15, 50000);
    const resVeto = swing.evaluateSetup('TCS.NS', makeTrendingCandles(60, 1500, 5, 20000), { benchmarkCandles: bearishNifty });
    assert.strictEqual(resVeto.shouldTrade, false);
    assert.strictEqual(resVeto.code, 'BENCHMARK_MACRO_VETO');
  });

  test('4. DailyMarketAdvisor produces simple Hindi plan with all mandatory sections', async () => {
    const mockCandles = makeTrendingCandles(60, 24000, 15, 50000);
    const mockFeed = {
      fetchCandles: async () => mockCandles,
      fetchIndiaVix: async () => ({ vix: 13.8, regime: 'NORMAL' })
    };
    const advisor = new DailyMarketAdvisor({ dataFeed: mockFeed, universe: [{ symbol: 'RELIANCE.NS', name: 'Reliance Industries', sector: 'Energy' }] });
    const { plan, message } = await advisor.generateDailyPlan({ now: new Date(mockCandles[mockCandles.length - 1].timestamp * 1000 + 600000) });

    assert.ok(['TRADE', 'WAIT', 'NO_TRADE'].includes(plan.decision));
    assert.ok(message.includes('GARUDA QUANT — AAJ KA MARKET PLAN'));
    assert.ok(message.includes('1. Aaj market ka mood'));
    assert.ok(message.includes('2. Aaj kya karna hai?'));
    assert.ok(message.includes('3. Aaj kya NAHI karna hai?'));
    assert.ok(message.includes('4. GARUDA ka final decision'));
    assert.ok(message.includes('5. Simple instructions'));
    assert.ok(message.includes('AQ-004 Paper Advisory Only'));
  });

  test('5. TelegramQuantNotifier sends simple Hindi intraday update & deduplicates repeats', async () => {
    const notifier = new TelegramQuantNotifier();
    notifier.botToken = null; // Ensure offline simulation mode
    const sig = {
      action: 'BUY',
      direction: 'BULLISH',
      price: 1450,
      stopLoss: 1425,
      target1: 1485,
      target2: 1520,
      riskPerShare: 25,
      factors: ['SuperTrend Bullish', 'Volume 1.6x']
    };
    const r1 = await notifier.notifyIntradayDecisionChange(sig, 'RELIANCE.NS', 'Reliance Industries', 40);
    assert.strictEqual(r1.reason, 'Tokens not set');
    const r2 = await notifier.notifyIntradayDecisionChange(sig, 'RELIANCE.NS', 'Reliance Industries', 40);
    assert.strictEqual(r2.skipped, true);
    assert.strictEqual(r2.reason, 'DEDUP_NO_MEANINGFUL_CHANGE');
  });

  test('6. garudaCommandRouter routes /plan, /aaj and /pulse to market_plan', () => {
    assert.strictEqual(detectCommand('/plan').command, 'market_plan');
    assert.strictEqual(detectCommand('/aaj').command, 'market_plan');
    assert.strictEqual(detectCommand('/pulse').command, 'market_plan');
    assert.strictEqual(detectCommand('aaj kya karna hai').command, 'market_plan');
  });
});
