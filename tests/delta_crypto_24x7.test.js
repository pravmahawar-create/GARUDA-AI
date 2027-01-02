const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const express = require('express');
const http = require('http');

const { DeltaExchangeBrokerAdapter, DryRunBroker } = require('../src/services/alphaQuant/execution/brokerAdapter');
const { SafeExecutionEngine, selectDefaultBroker, isCryptoSymbol } = require('../src/services/alphaQuant/execution/executionEngine');
const { CryptoAgent } = require('../src/trading/agents/cryptoAgent');
const brokerRouter = require('../src/routes/brokerRoutes');

describe('Delta Exchange India 24x7 Crypto Leg', () => {
  it('1. getQuote works without API keys and normalizes ticker response', async () => {
    const prevKey = process.env.DELTA_API_KEY;
    const prevSecret = process.env.DELTA_API_SECRET;
    delete process.env.DELTA_API_KEY;
    delete process.env.DELTA_API_SECRET;

    let capturedUrl = null;
    const mockFetch = async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: {
            symbol: 'BTCUSD',
            close: '92500.5',
            mark_price: '92510.0',
            spot_price: '92490.0'
          }
        })
      };
    };

    try {
      const adapter = new DeltaExchangeBrokerAdapter({
        baseUrl: 'https://mock.delta.local',
        fetchImpl: mockFetch
      });

      const q = await adapter.getQuote('btcusd');
      assert.equal(capturedUrl, 'https://mock.delta.local/v2/tickers/BTCUSD');
      assert.equal(q.symbol, 'BTCUSD');
      assert.equal(q.ltp, 92500.5);
      assert.equal(q.markPrice, 92510);
      assert.equal(q.spotPrice, 92490);

      await assert.rejects(() => adapter.getQuote(''), /INVALID_SYMBOL/);
      await assert.rejects(() => adapter.getQuote(null), /INVALID_SYMBOL/);
    } finally {
      if (prevKey !== undefined) process.env.DELTA_API_KEY = prevKey;
      if (prevSecret !== undefined) process.env.DELTA_API_SECRET = prevSecret;
    }
  });

  it('2. Private methods sign requests with HMAC-SHA256 and normalize getFunds/getPositions', async () => {
    const adapterNoCreds = new DeltaExchangeBrokerAdapter({ baseUrl: 'https://mock.delta.local' });
    const prevKey = process.env.DELTA_API_KEY;
    const prevSecret = process.env.DELTA_API_SECRET;
    delete process.env.DELTA_API_KEY;
    delete process.env.DELTA_API_SECRET;

    try {
      await assert.rejects(() => adapterNoCreds.getFunds(), /MISSING_DELTA_CREDENTIALS/);
      await assert.rejects(() => adapterNoCreds.getPositions(), /MISSING_DELTA_CREDENTIALS/);
      await assert.rejects(() => adapterNoCreds.getOrderStatus('123'), /MISSING_DELTA_CREDENTIALS/);

      // Deterministic HMAC-SHA256 check
      const sig = adapterNoCreds._signRequest({
        method: 'GET',
        path: '/v2/wallet/balances',
        queryString: '',
        payload: '',
        apiSecret: 'secret_abc',
        timestamp: '1700000000'
      });
      const expectedSig = crypto.createHmac('sha256', 'secret_abc').update('GET1700000000/v2/wallet/balances').digest('hex');
      assert.equal(sig.timestamp, '1700000000');
      assert.equal(sig.signature, expectedSig);

      const requests = [];
      const mockFetch = async (url, init) => {
        requests.push({ url, method: init.method, headers: init.headers });
        if (url.includes('/v2/wallet/balances')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              result: [
                { asset_symbol: 'USD', available_balance: '1250.75', balance: '1300.00' },
                { asset_symbol: 'BTC', available_balance: '0.01', balance: '0.01' }
              ]
            })
          };
        }
        if (url.includes('/v2/positions/margined')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              success: true,
              result: [{ product_symbol: 'ETHUSD', size: 2 }]
            })
          };
        }
        if (url.includes('/v2/orders/ORD-77')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ success: true, result: { id: 'ORD-77', state: 'open' } })
          };
        }
        return { ok: false, status: 404, json: async () => ({ success: false, error: { message: 'Not found' } }) };
      };

      const adapter = new DeltaExchangeBrokerAdapter({
        baseUrl: 'https://mock.delta.local',
        apiKey: 'delta_key_123',
        apiSecret: 'delta_secret_456',
        fetchImpl: mockFetch
      });

      const funds = await adapter.getFunds();
      assert.equal(funds.availableBalance, 1250.75);
      assert.equal(funds.currency, 'USD');
      assert.equal(requests[0].headers['api-key'], 'delta_key_123');
      assert.match(requests[0].headers.signature, /^[a-f0-9]{64}$/);

      const positions = await adapter.getPositions();
      assert.equal(positions.data.length, 1);
      assert.equal(positions.data[0].product_symbol, 'ETHUSD');

      const orderStatus = await adapter.getOrderStatus('ORD-77');
      assert.equal(orderStatus.result.id, 'ORD-77');
      await assert.rejects(() => adapter.getOrderStatus(''), /INVALID_ORDER_ID/);
    } finally {
      if (prevKey !== undefined) process.env.DELTA_API_KEY = prevKey;
      if (prevSecret !== undefined) process.env.DELTA_API_SECRET = prevSecret;
    }
  });

  it('3. placeOrder and cancelOrder are strictly gated by DELTA_LIVE_ENABLED=true', async () => {
    const prevLive = process.env.DELTA_LIVE_ENABLED;
    process.env.DELTA_LIVE_ENABLED = 'false';

    let calls = 0;
    const mockFetch = async (url, init) => {
      calls++;
      return {
        ok: true,
        status: 200,
        json: async () => ({ success: true, result: { id: 999, url, method: init.method } })
      };
    };

    const adapter = new DeltaExchangeBrokerAdapter({
      baseUrl: 'https://mock.delta.local',
      apiKey: 'delta_key_123',
      apiSecret: 'delta_secret_456',
      fetchImpl: mockFetch
    });

    try {
      await assert.rejects(
        () => adapter.placeOrder({ symbol: 'BTCUSD', qty: 1, side: 'BUY' }),
        /DELTA_LIVE_ORDER_DISABLED/
      );
      await assert.rejects(
        () => adapter.cancelOrder('999'),
        /DELTA_LIVE_ORDER_DISABLED/
      );
      assert.equal(calls, 0);

      process.env.DELTA_LIVE_ENABLED = 'true';
      await assert.rejects(() => adapter.placeOrder({ symbol: 'BTCUSD', qty: 0 }), /INVALID_ORDER_PARAMS/);

      const placed = await adapter.placeOrder({ symbol: 'BTCUSD', qty: 2, side: 'BUY', orderType: 'MARKET' });
      assert.equal(placed.success, true);
      const cancelled = await adapter.cancelOrder('999');
      assert.equal(cancelled.success, true);
      assert.equal(calls, 2);
    } finally {
      if (prevLive === undefined) delete process.env.DELTA_LIVE_ENABLED;
      else process.env.DELTA_LIVE_ENABLED = prevLive;
    }
  });

  it('4. SafeExecutionEngine and selectDefaultBroker wire DeltaExchangeBrokerAdapter safely', async () => {
    assert.equal(isCryptoSymbol('BTCUSD'), true);
    assert.equal(isCryptoSymbol('BINANCE:ETHUSDT'), true);
    assert.equal(isCryptoSymbol('SOLUSD'), true);
    assert.equal(isCryptoSymbol('NSE:USDINR'), false);
    assert.equal(isCryptoSymbol('NSE:NIFTY50'), false);

    const deltaBroker = selectDefaultBroker({ brokerType: 'delta' });
    assert.ok(deltaBroker instanceof DeltaExchangeBrokerAdapter);

    const dryBroker = selectDefaultBroker({ brokerType: 'dry_run' });
    assert.ok(dryBroker instanceof DryRunBroker);

    const prevLive = process.env.DELTA_LIVE_ENABLED;
    process.env.DELTA_LIVE_ENABLED = 'false';
    try {
      const mockDelta = new DeltaExchangeBrokerAdapter({
        baseUrl: 'https://mock.delta.local',
        apiKey: 'k',
        apiSecret: 's',
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          json: async () => ({ success: true, result: [] })
        })
      });
      const engine = new SafeExecutionEngine({ broker: mockDelta });
      assert.equal(engine.isLiveMode, false);
      const recon = await engine.reconcileBrokerState();
      assert.equal(recon.matched, true);
    } finally {
      if (prevLive === undefined) delete process.env.DELTA_LIVE_ENABLED;
      else process.env.DELTA_LIVE_ENABLED = prevLive;
    }
  });

  it('5. CryptoAgent supports verifyLiveDeltaQuote and analyzeMarketWithLiveQuote without breaking analyzeMarket', async () => {
    const mockDelta = new DeltaExchangeBrokerAdapter({
      baseUrl: 'https://mock.delta.local',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: { symbol: 'BTCUSD', close: '91000', mark_price: '91005', spot_price: '90995' }
        })
      })
    });
    const agent = new CryptoAgent({ deltaBroker: mockDelta });
    assert.equal(agent.toDeltaSymbol('BINANCE:BTCUSDT'), 'BTCUSD');
    assert.equal(agent.toDeltaSymbol('BINANCE:ETHUSDT'), 'ETHUSD');
    assert.equal(agent.toDeltaSymbol('SOLUSD'), 'SOLUSD');

    const quoteRes = await agent.verifyLiveDeltaQuote('BINANCE:BTCUSDT');
    assert.equal(quoteRes.connected, true);
    assert.equal(quoteRes.symbol, 'BTCUSD');
    assert.equal(quoteRes.ltp, 91000);

    const offlineAgent = new CryptoAgent({
      deltaBroker: new DeltaExchangeBrokerAdapter({
        baseUrl: 'https://mock.delta.local',
        fetchImpl: async () => { throw new Error('NETWORK_DOWN'); }
      })
    });
    const offlineQuote = await offlineAgent.verifyLiveDeltaQuote('BINANCE:BTCUSDT');
    assert.equal(offlineQuote.connected, false);
    assert.match(offlineQuote.error, /NETWORK_DOWN/);
  });

  it('6. GET /api/broker/delta/status returns 200 and never leaks secrets', async () => {
    const prevKey = process.env.DELTA_API_KEY;
    const prevSecret = process.env.DELTA_API_SECRET;
    process.env.DELTA_API_KEY = 'super_secret_delta_key_xyz';
    process.env.DELTA_API_SECRET = 'super_secret_delta_secret_abc';

    const app = express();
    app.use('/api/broker', brokerRouter);
    const server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/broker/delta/status`);
      assert.equal(res.status, 200);
      const text = await res.text();
      assert.equal(text.includes('super_secret_delta_key_xyz'), false);
      assert.equal(text.includes('super_secret_delta_secret_abc'), false);
      const json = JSON.parse(text);
      assert.equal(json.success, true);
      assert.equal(json.broker, 'DELTA_EXCHANGE_INDIA');
      assert.equal(json.marketHours, '24x7');
      assert.equal(json.configured.apiKey, true);
      assert.equal(json.configured.apiSecret, true);
    } finally {
      if (prevKey === undefined) delete process.env.DELTA_API_KEY; else process.env.DELTA_API_KEY = prevKey;
      if (prevSecret === undefined) delete process.env.DELTA_API_SECRET; else process.env.DELTA_API_SECRET = prevSecret;
      await new Promise(resolve => server.close(resolve));
    }
  });

  it('7. CryptoAgent fails closed without generating synthetic bars when market data is missing or fails', async () => {
    let syntheticCalled = false;
    const { defaultMarketDataEngine } = require('../src/trading/shared/marketDataEngine');
    const spyEngine = Object.create(defaultMarketDataEngine);
    spyEngine.generateSyntheticBars = () => {
      syntheticCalled = true;
      throw new Error('SYNTHETIC_BARS_MUST_NOT_BE_CALLED');
    };

    const mockDelta = new DeltaExchangeBrokerAdapter({
      baseUrl: 'https://mock.delta.local',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          success: true,
          result: { symbol: 'BTCUSD', close: '91000', mark_price: '91005', spot_price: '90995' }
        })
      })
    });

    const failingHub = {
      fetchBars: async () => { throw new Error('HUB_TIMEOUT'); }
    };
    const agent = new CryptoAgent({
      marketDataEngine: spyEngine,
      marketDataHub: failingHub,
      deltaBroker: mockDelta
    });

    // Missing bars15m
    const resMissing = agent.analyzeMarket({ symbol: 'BINANCE:BTCUSDT' });
    assert.equal(resMissing.opportunity, null);
    assert.equal(resMissing.status, 'UNAVAILABLE');
    assert.equal(resMissing.reason, 'MARKET_DATA_UNAVAILABLE');
    assert.equal(syntheticCalled, false);

    // Empty bars15m
    const resEmpty = agent.analyzeMarket({ symbol: 'BINANCE:BTCUSDT', bars15m: [] });
    assert.equal(resEmpty.opportunity, null);
    assert.equal(resEmpty.status, 'UNAVAILABLE');
    assert.equal(resEmpty.reason, 'MARKET_DATA_UNAVAILABLE');
    assert.equal(syntheticCalled, false);

    // Short bars15m (< 30)
    const shortBars = Array.from({ length: 10 }, (_, i) => ({
      open: 90000 + i, high: 90100 + i, low: 89900 + i, close: 90050 + i, volume: 10, timestamp: 1700000000000 + i * 900000
    }));
    const resShort = agent.analyzeMarket({ symbol: 'BINANCE:BTCUSDT', bars15m: shortBars });
    assert.equal(resShort.opportunity, null);
    assert.equal(resShort.status, 'UNAVAILABLE');
    assert.equal(resShort.reason, 'INSUFFICIENT_BARS');
    assert.equal(syntheticCalled, false);

    // analyzeMarketWithLiveQuote when hub throws
    const resHubThrow = await agent.analyzeMarketWithLiveQuote({ symbol: 'BINANCE:BTCUSDT' });
    assert.equal(resHubThrow.opportunity, null);
    assert.equal(resHubThrow.status, 'UNAVAILABLE');
    assert.equal(resHubThrow.reason, 'MARKET_DATA_UNAVAILABLE');
    assert.equal(resHubThrow.error, 'HUB_TIMEOUT');
    assert.equal(resHubThrow.liveQuote.connected, true);
    assert.equal(syntheticCalled, false);

    // analyzeMarketWithLiveQuote when hub returns insufficient bars
    const shortHubAgent = new CryptoAgent({
      marketDataEngine: spyEngine,
      marketDataHub: { fetchBars: async () => ({ bars: shortBars }) },
      deltaBroker: mockDelta
    });
    const resHubShort = await shortHubAgent.analyzeMarketWithLiveQuote({ symbol: 'BINANCE:BTCUSDT' });
    assert.equal(resHubShort.opportunity, null);
    assert.equal(resHubShort.status, 'UNAVAILABLE');
    assert.equal(resHubShort.reason, 'INSUFFICIENT_BARS');
    assert.equal(syntheticCalled, false);

    // analyzeMarketWithLiveQuote when hub returns non-throwing error payload
    const errPayloadAgent = new CryptoAgent({
      marketDataEngine: spyEngine,
      marketDataHub: { fetchBars: async () => ({ bars: [], error: 'UPSTREAM_503' }) },
      deltaBroker: mockDelta
    });
    const resHubErrPayload = await errPayloadAgent.analyzeMarketWithLiveQuote({ symbol: 'BINANCE:BTCUSDT' });
    assert.equal(resHubErrPayload.opportunity, null);
    assert.equal(resHubErrPayload.status, 'UNAVAILABLE');
    assert.equal(resHubErrPayload.reason, 'MARKET_DATA_UNAVAILABLE');
    assert.equal(resHubErrPayload.error, 'UPSTREAM_503');
    assert.equal(syntheticCalled, false);

    // analyzeMarketWithLiveQuote when hub returns null
    const nullHubAgent = new CryptoAgent({
      marketDataEngine: spyEngine,
      marketDataHub: { fetchBars: async () => null },
      deltaBroker: mockDelta
    });
    const resHubNull = await nullHubAgent.analyzeMarketWithLiveQuote({ symbol: 'BINANCE:BTCUSDT' });
    assert.equal(resHubNull.opportunity, null);
    assert.equal(resHubNull.status, 'UNAVAILABLE');
    assert.equal(resHubNull.reason, 'MARKET_DATA_UNAVAILABLE');
    assert.equal(syntheticCalled, false);

    // analyzeMarketWithLiveQuote when hub returns valid >= 61 closed 1D bars (and verifies limit+count+closedOnly passed)
    let capturedTimeframe = null;
    let capturedOptions = null;
    const validBars = Array.from({ length: 65 }, (_, i) => ({
      open: 90000 + i * 10, high: 90100 + i * 10, low: 89950 + i * 10, close: 90080 + i * 10, volume: 15, timestamp: 1700000000000 + i * 86400000
    }));
    const validHubAgent = new CryptoAgent({
      marketDataEngine: spyEngine,
      marketDataHub: {
        fetchBars: async (_sym, tf, opts) => {
          capturedTimeframe = tf;
          capturedOptions = opts;
          return { bars: validBars };
        }
      },
      deltaBroker: mockDelta
    });
    const resHubValid = await validHubAgent.analyzeMarketWithLiveQuote({ symbol: 'BINANCE:BTCUSDT' });
    assert.equal(capturedTimeframe, '1D');
    assert.equal(capturedOptions.count, 65);
    assert.equal(capturedOptions.limit, 65);
    assert.equal(capturedOptions.closedOnly, true);
    assert.notEqual(resHubValid.status, 'UNAVAILABLE');
    assert.ok(resHubValid.opportunity);
    assert.equal(resHubValid.opportunity.side, 'BUY');
    assert.equal(resHubValid.liveQuote.connected, true);
    assert.equal(syntheticCalled, false);
  });
});
