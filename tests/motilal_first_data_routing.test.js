const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const {
  resolveMotilalSymbol,
  parseMotilalLtp,
  fetchMotilalQuote,
  formatDataSourceLabel,
  shortSourceTag
} = require('../src/services/alphaQuant/motilalMarketData');
const { createMotilalFirstFetcher, fetchGatedMarketData } = require('../src/services/alphaQuant/copilot/feedGate');
const { runInfoOnlyBriefing, generateDailyScoreboard, answerChatMemory } = require('../src/services/alphaQuant/copilot/copilotService');
const { appendAlert } = require('../src/services/alphaQuant/copilot/alertLedger');
const { RealMarketDataConnectors } = require('../src/services/alphaQuant/realMarketDataConnectors');

describe('Motilal-First Market Data Routing & Honest Source Labeling', () => {
  it('1. resolveMotilalSymbol maps verified NSE equities and never guesses unmapped index tokens', () => {
    assert.deepEqual(resolveMotilalSymbol('RELIANCE.NS', {}), { exchange: 'NSE', token: '2885' });
    assert.deepEqual(resolveMotilalSymbol('TCS', {}), { exchange: 'NSE', token: '11536' });
    assert.deepEqual(resolveMotilalSymbol({ exchange: 'NSE', token: '4963' }, {}), { exchange: 'NSE', token: '4963' });
    assert.equal(resolveMotilalSymbol('^NSEI', {}), null);
    assert.equal(resolveMotilalSymbol('^NSEBANK', {}), null);
    assert.equal(resolveMotilalSymbol('UNKNOWN_FOO.NS', {}), null);
    assert.deepEqual(
      resolveMotilalSymbol('^NSEI', { MOTILAL_NIFTY_TOKEN: '26000' }),
      { exchange: 'NSE', token: '26000' }
    );
  });

  it('2. parseMotilalLtp handles rupees default, explicit paise conversion, and invalid payloads', () => {
    assert.deepEqual(
      parseMotilalLtp({ status: 'SUCCESS', data: { ltp: 3950.25 } }),
      { ok: true, price: 3950.25, rawLtp: 3950.25, unit: 'rupees' }
    );
    assert.deepEqual(
      parseMotilalLtp({ status: 'SUCCESS', data: { ltp: 395000 } }, { unit: 'paise' }),
      { ok: true, price: 3950, rawLtp: 395000, unit: 'paise' }
    );
    assert.equal(parseMotilalLtp({ status: 'SUCCESS', data: { ltp: 0 } }).ok, false);
    assert.equal(parseMotilalLtp({ status: 'SUCCESS', data: { ltp: -10 } }).ok, false);
    assert.equal(parseMotilalLtp({ status: 'SUCCESS', data: {} }).ok, false);
    assert.equal(parseMotilalLtp(null).ok, false);
  });

  it('3. createMotilalFirstFetcher uses Motilal LTP as primary, labels Yahoo fallback honestly, and fails closed in strict mode', async () => {
    const fakeAdapter = {
      ensureAuthenticated: async () => ({ authenticated: true, source: 'MOCK' }),
      getQuote: async (sym) => ({ status: 'SUCCESS', data: { scripcode: sym.token, ltp: 2885.5 } })
    };
    const fakeFallback = async (symbol) => ({
      symbol,
      price: 2800.0,
      prevClose: 2790.0,
      regularMarketTimeMs: Date.now() - 60000,
      bars: [{ timeMs: Date.now() - 300000, open: 2795, high: 2805, low: 2790, close: 2800, volume: 100 }]
    });

    // Primary Motilal success with Yahoo chart history honestly labeled
    const motilalFetcher = createMotilalFirstFetcher({
      adapter: fakeAdapter,
      fallbackFetcher: fakeFallback,
      strictBrokerOnly: false,
      env: {}
    });
    const res1 = await motilalFetcher('RELIANCE.NS', '5m', '5d');
    assert.equal(res1.price, 2885.5);
    assert.equal(res1.dataSource, 'MOTILAL_MOAPI');
    assert.equal(res1.priceSource, 'MOTILAL_MOAPI');
    assert.equal(res1.barsSource, 'YAHOO_HISTORY_FALLBACK');
    assert.equal(res1.isBrokerLive, true);

    // Fallback when Motilal fails (non-strict mode)
    const failingAdapter = {
      ensureAuthenticated: async () => ({ authenticated: false, reason: 'MISSING_MOTILAL_CREDENTIALS' }),
      getQuote: async () => { throw new Error('SHOULD_NOT_CALL'); }
    };
    const fallbackOnlyFetcher = createMotilalFirstFetcher({
      adapter: failingAdapter,
      fallbackFetcher: fakeFallback,
      strictBrokerOnly: false,
      env: {}
    });
    const res2 = await fallbackOnlyFetcher('RELIANCE.NS', '5m', '5d');
    assert.equal(res2.price, 2800.0);
    assert.equal(res2.dataSource, 'YAHOO_FINANCE_FALLBACK');
    assert.equal(res2.isBrokerLive, false);
    assert.equal(res2.motilalFallbackReason, 'MISSING_MOTILAL_CREDENTIALS');

    // Strict mode fails closed — never calls Yahoo fallback
    let fallbackCalled = false;
    const strictFetcher = createMotilalFirstFetcher({
      adapter: failingAdapter,
      fallbackFetcher: async () => { fallbackCalled = true; return {}; },
      strictBrokerOnly: true,
      env: {}
    });
    await assert.rejects(
      () => strictFetcher('RELIANCE.NS', '5m', '5d'),
      /MOTILAL_FEED_REQUIRED/
    );
    assert.equal(fallbackCalled, false);

    // fetchGatedMarketData propagates source metadata
    const gated = await fetchGatedMarketData('RELIANCE.NS', {
      mode: 'SCALP',
      nowMs: Date.now(),
      fetcher: motilalFetcher
    });
    assert.equal(gated.gate.dataSource, 'MOTILAL_MOAPI');
    assert.equal(gated.gate.isBrokerLive, true);
  });

  it('4. fetchMotilalQuote returns explicit error codes when adapter missing or auth fails', async () => {
    const r1 = await fetchMotilalQuote('RELIANCE.NS', { adapter: null });
    assert.equal(r1.ok, false);
    assert.equal(r1.dataSource, 'MOTILAL_NOT_CONFIGURED');

    const r2 = await fetchMotilalQuote('^NSEI', {
      adapter: { getQuote: async () => ({}) },
      env: {}
    });
    assert.equal(r2.ok, false);
    assert.equal(r2.dataSource, 'MOTILAL_UNMAPPED_SYMBOL');

    assert.equal(formatDataSourceLabel('MOTILAL_MOAPI'), 'Motilal Oswal moAPI (LIVE)');
    assert.equal(formatDataSourceLabel('YAHOO_FINANCE_FALLBACK'), 'Yahoo Finance FALLBACK (Not Motilal)');
    assert.equal(shortSourceTag('MOTILAL_MOAPI'), 'MOTILAL');
    assert.equal(shortSourceTag('YAHOO_FINANCE_FALLBACK'), 'YAHOO FALLBACK');
  });

  it('5. copilotService briefing, scoreboard, and chat memory display real data source tags', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-src-label-'));
    const nowMs = Date.parse('2026-12-10T09:35:00+05:30');
    const logPath = path.join(tmpDir, 'logs', 'telegram_sent.jsonl');

    appendAlert({
      symbol: 'RELIANCE.NS',
      setupType: 'ORB_BREAKOUT',
      bias: 'LONG',
      entryPrice: 2800,
      entryZone: '2798-2802',
      sl: 2790,
      t1: 2820,
      t2: 2840,
      invalidation: 2790,
      validTillIst: '10:00 IST'
    }, { nowMs, logPath });

    const motilalBrief = await runInfoOnlyBriefing({
      dryRun: true,
      nowMs,
      fetcher: async (sym) => ({
        symbol: sym,
        price: 25000,
        prevClose: 24900,
        regularMarketTimeMs: nowMs - 5000,
        bars: [],
        dataSource: 'MOTILAL_MOAPI',
        isBrokerLive: true
      })
    });
    assert.ok(motilalBrief.text.includes('Data Source: Motilal Oswal moAPI (LIVE)'));
    assert.ok(motilalBrief.text.includes('[MOTILAL]'));

    const yahooBrief = await runInfoOnlyBriefing({
      dryRun: true,
      nowMs,
      fetcher: async (sym) => ({
        symbol: sym,
        price: 25000,
        prevClose: 24900,
        regularMarketTimeMs: nowMs - 5000,
        bars: [],
        dataSource: 'YAHOO_FINANCE_FALLBACK',
        isBrokerLive: false
      })
    });
    assert.ok(yahooBrief.text.includes('Yahoo Finance FALLBACK (Not Motilal)'));
    assert.ok(yahooBrief.text.includes('[YAHOO FALLBACK]'));

    const sb = await generateDailyScoreboard({
      dataDir: tmpDir,
      nowMs,
      fetcher: async () => ({ symbol: '^NSEI', price: 25050, prevClose: 25000, dataSource: 'YAHOO_FINANCE_FALLBACK' })
    });
    assert.ok(sb.summaryText.includes('[YAHOO FALLBACK]'));

    const mem = await answerChatMemory('last trade', {
      logPath,
      nowMs,
      fetcher: async () => ({
        symbol: 'RELIANCE.NS',
        price: 2815,
        prevClose: 2800,
        regularMarketTimeMs: nowMs - 5000,
        bars: [],
        dataSource: 'MOTILAL_MOAPI',
        isBrokerLive: true
      })
    });
    assert.equal(mem.found, true);
    assert.ok(mem.answer.includes('[MOTILAL]'));

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('6. RealMarketDataConnectors.fetchNseQuote prefers Motilal and never mislabels Yahoo as NSE_EQUITIES_FEED', async () => {
    const prevFetch = global.fetch;
    const prevStrict = process.env.MARKET_DATA_STRICT_BROKER;
    try {
      // Case A: Motilal succeeds
      const connMotilal = new RealMarketDataConnectors({
        motilalAdapter: {
          ensureAuthenticated: async () => ({ authenticated: true }),
          getQuote: async () => ({ status: 'SUCCESS', data: { ltp: 1450.75 } })
        }
      });
      const q1 = await connMotilal.fetchNseQuote('RELIANCE.NS');
      assert.equal(q1.dataSource, 'MOTILAL_MOAPI');
      assert.equal(q1.isBrokerLive, true);
      assert.equal(q1.price, 1450.75);

      // Case B: Motilal fails -> honest Yahoo fallback label
      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          chart: {
            result: [{
              meta: { regularMarketPrice: 1445.0, chartPreviousClose: 1440.0 },
              indicators: { quote: [{ close: [1445.0] }] }
            }]
          }
        })
      });
      delete process.env.MARKET_DATA_STRICT_BROKER;
      const connFallback = new RealMarketDataConnectors({
        motilalAdapter: {
          ensureAuthenticated: async () => ({ authenticated: false, reason: 'NO_TOKEN' }),
          getQuote: async () => { throw new Error('NO'); }
        }
      });
      const q2 = await connFallback.fetchNseQuote('RELIANCE.NS');
      assert.equal(q2.dataSource, 'YAHOO_FINANCE_FALLBACK');
      assert.equal(q2.isBrokerLive, false);
      assert.ok(q2.provider.includes('Not Motilal'));
      assert.equal(q2.motilalFallbackReason, 'NO_TOKEN');

      // Case C: Strict mode -> fails closed with null price
      process.env.MARKET_DATA_STRICT_BROKER = 'true';
      const q3 = await connFallback.fetchNseQuote('RELIANCE.NS');
      assert.equal(q3.price, null);
      assert.equal(q3.dataSource, 'MOTILAL_UNAVAILABLE');
      assert.equal(q3.isLive, false);
    } finally {
      global.fetch = prevFetch;
      if (prevStrict === undefined) delete process.env.MARKET_DATA_STRICT_BROKER;
      else process.env.MARKET_DATA_STRICT_BROKER = prevStrict;
    }
  });

  it('7. Motilal fetcher never fabricates freshness from Date.now() when history timestamp is stale', async () => {
    const nowMs = Date.now();
    const staleMs = nowMs - 3 * 60 * 60 * 1000; // 3 hours stale (closed market)
    const fakeAdapter = {
      ensureAuthenticated: async () => ({ authenticated: true, source: 'MOCK' }),
      getQuote: async (sym) => ({ status: 'SUCCESS', data: { scripcode: sym.token, ltp: 2885.5 } })
    };
    const staleFallback = async (symbol) => ({
      symbol,
      price: 2800.0,
      prevClose: 2790.0,
      regularMarketTimeMs: staleMs,
      bars: [{ timeMs: staleMs, open: 2795, high: 2805, low: 2790, close: 2800, volume: 100 }]
    });

    const fetcher = createMotilalFirstFetcher({
      adapter: fakeAdapter,
      fallbackFetcher: staleFallback,
      strictBrokerOnly: false,
      env: {}
    });
    const gated = await fetchGatedMarketData('RELIANCE.NS', { mode: 'SCALP', nowMs, fetcher });
    assert.equal(gated.feed.price, 2885.5);
    assert.equal(gated.feed.exchangeTimestampMs, null);
    assert.equal(gated.gate.dataSource, 'MOTILAL_MOAPI');
    assert.equal(gated.gate.barsSource, 'YAHOO_HISTORY_FALLBACK');
    assert.equal(gated.gate.allowed, false);
    assert.ok(gated.gate.lastTickAgeMin >= 179);

    // Real exchange timestamp from Motilal IS honored
    const freshAdapter = {
      ensureAuthenticated: async () => ({ authenticated: true, source: 'MOCK' }),
      getQuote: async (sym) => ({ status: 'SUCCESS', data: { scripcode: sym.token, ltp: 2885.5, exchFeedTime: nowMs - 30000 } })
    };
    const freshFetcher = createMotilalFirstFetcher({
      adapter: freshAdapter,
      fallbackFetcher: staleFallback,
      strictBrokerOnly: false,
      env: {}
    });
    const gatedFresh = await fetchGatedMarketData('RELIANCE.NS', { mode: 'SCALP', nowMs, fetcher: freshFetcher });
    assert.equal(gatedFresh.gate.allowed, true);
    assert.ok(gatedFresh.gate.lastTickAgeMin < 1);
  });

  it('8. formatSimpleHindiAlert prints Data Source and barsSource cleanly when mixed', () => {
    const { formatSimpleHindiAlert } = require('../src/services/alphaQuant/copilot/copilotService');
    const txt = formatSimpleHindiAlert({
      label: 'UNVALIDATED PAPER IDEA',
      symbol: 'RELIANCE.NS',
      setupType: 'ORB',
      bias: 'LONG',
      entryZone: '2880-2885',
      invalidation: 2860,
      sl: 2860,
      t1: 2910,
      t2: 2930,
      validTillIst: '14:45 IST'
    }, {
      guardState: { tradesToday: 0, maxAlertsPerDay: 4, dailyPnlINR: 0, maxDailyLossINR: 200 },
      hitRate: { message: 'insufficient sample (0/30)' },
      dataSource: 'MOTILAL_MOAPI',
      barsSource: 'YAHOO_HISTORY_FALLBACK'
    });
    assert.ok(txt.includes('Data Source: Motilal Oswal moAPI (LIVE) (bars: YAHOO_HISTORY_FALLBACK)'));
  });
});
