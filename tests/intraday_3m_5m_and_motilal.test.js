const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const { MarketDataFeed } = require('../src/services/alphaQuant/marketDataFeed');
const { ConfluenceScorer } = require('../src/services/alphaQuant/confluenceScorer');
const { NiftyOptionsSniperDaemon } = require('../scripts/daemons/nifty-options-sniper-daemon');
const { isIntradayAgentActive, INTRADAY_AGENT_EXECUTION_CONFIG } = require('../src/services/alphaQuant/copilot/gqCopilotConfig');
const { MotilalOswalBrokerAdapter } = require('../src/services/alphaQuant/execution/brokerAdapter');

describe('Intraday 3m/5m Strengthening & Motilal moAPI Adapter', () => {
  it('1. Intraday agents are unblocked and preregistration-GQ-INTRADAY-002.md exists', () => {
    assert.equal(isIntradayAgentActive(), true);
    assert.equal(INTRADAY_AGENT_EXECUTION_CONFIG.maxTradesPerDay, 3);
    assert.deepEqual(INTRADAY_AGENT_EXECUTION_CONFIG.supportedTimeframes, ['3m', '5m']);
    assert.equal(fs.existsSync(path.join(__dirname, '..', 'docs', 'preregistration-GQ-INTRADAY-002.md')), true);
  });

  it('2. MarketDataFeed resamples 1m candles to 3m and computes SRWAP/rangeRatio on zero-volume index', () => {
    const feed = new MarketDataFeed();
    const baseTs = 1765944000; // aligned 3m boundary
    const oneMin = [];
    for (let i = 0; i < 6; i++) {
      oneMin.push({
        time: new Date((baseTs + i * 60) * 1000),
        timestamp: baseTs + i * 60,
        open: 24000 + i,
        high: 24010 + i * 2,
        low: 23990 + i,
        close: 24005 + i,
        volume: 0
      });
    }
    const threeMin = feed.resampleCandles(oneMin, 3);
    assert.equal(threeMin.length, 2);
    assert.equal(threeMin[0].open, 24000);
    assert.equal(threeMin[0].close, 24007);

    // 60 zero-volume index candles
    const idxCandles = [];
    for (let i = 0; i < 60; i++) {
      const p = 24000 + i * 3;
      idxCandles.push({
        time: new Date((baseTs + i * 300) * 1000),
        timestamp: baseTs + i * 300,
        open: p - 2,
        high: p + (i === 59 ? 25 : 4),
        low: p - 4,
        close: p,
        volume: 0
      });
    }
    const enriched = feed.enrichIndicators(idxCandles);
    const last = enriched[enriched.length - 1];
    assert.equal(last.isIndexRangeProxy, true);
    assert.ok(last.vwap < last.close, 'SRWAP should trail below rising closes instead of equaling close');
    assert.ok(last.volumeRatio > 1.5, 'Range expansion candle should produce volumeRatio > 1.5');
  });

  it('3. ConfluenceScorer enforces RSI exhaustion veto (RSI > 75 blocks Call, RSI < 25 blocks Put)', () => {
    const scorer = new ConfluenceScorer({ minConfidenceThreshold: 75 });
    const t = new Date('2026-12-17T04:45:00.000Z'); // 10:15 AM IST
    const history = Array.from({ length: 25 }, (_, i) => ({
      open: 24040 + i,
      high: 24100,
      low: 24020,
      close: 24045 + i,
      macdHist: 2
    }));

    const overboughtCandle = {
      time: t,
      open: 24050,
      high: 24120,
      low: 24045,
      close: 24115,
      ema9: 24080,
      ema21: 24040,
      ema50: 24000,
      ema200: 23900,
      rsi: 79,
      macd: 12,
      macdSignal: 8,
      macdHist: 4,
      volume: 10000,
      volumeRatio: 1.0,
      vwap: 24030,
      atr: 40,
      adx: 30,
      adxCanTrade: true
    };
    const resBull = scorer.evaluateSetup(overboughtCandle, history, overboughtCandle, { is24x7: false });
    assert.equal(resBull.isQualified, false);
    assert.equal(resBull.score, 0);
    assert.ok(resBull.factors.some(f => f.includes('RSI Overbought Exhaustion')));

    const oversoldCandle = {
      ...overboughtCandle,
      open: 24115,
      high: 24120,
      low: 24000,
      close: 24005,
      ema9: 24020,
      ema21: 24060,
      ema50: 24100,
      ema200: 24200,
      rsi: 21,
      macd: -12,
      macdSignal: -8,
      macdHist: -4,
      vwap: 24090
    };
    const resBear = scorer.evaluateSetup(oversoldCandle, history, oversoldCandle, { is24x7: false });
    assert.equal(resBear.isQualified, false);
    assert.equal(resBear.score, 0);
  });

  it('4. NiftyOptionsSniperDaemon enforces 75% confidence, max 3 trades/day, and ₹900 daily loss limit', () => {
    const daemon = new NiftyOptionsSniperDaemon();
    assert.equal(daemon.minConfidenceThreshold, 75);
    assert.equal(daemon.maxTradesPerDay, 3);
    assert.equal(daemon.maxDailyLoss, 900);
    assert.equal(daemon.timeframe, '5m');

    const daemon3m = new NiftyOptionsSniperDaemon({ timeframe: '3m' });
    assert.equal(daemon3m.timeframe, '3m');
  });

  it('5. MotilalOswalBrokerAdapter validates env credentials and brokerRoutes handles callback', async () => {
    MotilalOswalBrokerAdapter._sharedRuntimeAuthToken = null;
    const adapter = new MotilalOswalBrokerAdapter();
    assert.throws(() => adapter._requireCredentials(), /MISSING_MOTILAL_CREDENTIALS/);

    adapter.setAuthToken('test_tok');
    assert.equal(adapter._runtimeAuthToken, 'test_tok');

    // Second instance inherits shared callback token
    const adapter2 = new MotilalOswalBrokerAdapter();
    assert.equal(MotilalOswalBrokerAdapter._sharedRuntimeAuthToken, 'test_tok');
    process.env.MOTILAL_API_KEY = 'dummy_key';
    process.env.MOTILAL_CLIENT_CODE = 'dummy_client';
    try {
      const creds = adapter2._requireCredentials();
      assert.equal(creds.authToken, 'test_tok');
    } finally {
      delete process.env.MOTILAL_API_KEY;
      delete process.env.MOTILAL_CLIENT_CODE;
      MotilalOswalBrokerAdapter._sharedRuntimeAuthToken = null;
    }

    const brokerRouter = require('../src/routes/brokerRoutes');
    assert.equal(typeof brokerRouter, 'function');
  });

  it('6. MotilalOswalBrokerAdapter generates RFC 6238 TOTP and authenticates via loginWithTotp without leaking secrets', async () => {
    const crypto = require('crypto');
    // RFC 6238 SHA-1 test secret ("12345678901234567890") at t=59s -> 94287082 (8 digits) / 287082 (6 digits)
    const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    assert.equal(MotilalOswalBrokerAdapter.generateTotp(rfcSecret, { timestampMs: 59000, digits: 8 }), '94287082');
    assert.equal(MotilalOswalBrokerAdapter.generateTotp(rfcSecret, { timestampMs: 59000, digits: 6 }), '287082');
    assert.throws(() => MotilalOswalBrokerAdapter.generateTotp('INVALID!@#'), /INVALID_TOTP_SECRET/);

    const adapter = new MotilalOswalBrokerAdapter({ baseUrl: 'https://mock.motilal.local' });
    await assert.rejects(() => adapter.loginWithTotp({}), /MISSING_MOTILAL_LOGIN_CREDENTIALS/);

    let capturedRequest = null;
    const mockFetch = async (url, init) => {
      capturedRequest = { url, headers: init.headers, body: JSON.parse(init.body) };
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: 'SUCCESS', message: 'Login OK', AuthToken: 'mock_session_jwt_123' })
      };
    };

    try {
      const result = await adapter.loginWithTotp({
        apiKey: 'dummy_api_key',
        clientCode: 'DUMMY01',
        password: 'dummy_password',
        twoFactor: '01/01/1990',
        totpSecret: rfcSecret,
        timestampMs: 59000,
        fetchImpl: mockFetch
      });

      assert.equal(capturedRequest.url, 'https://mock.motilal.local/rest/login/v7/authdirectapi');
      assert.equal(capturedRequest.headers.ApiKey, 'dummy_api_key');
      assert.equal(capturedRequest.headers.Authorization, undefined);
      assert.equal(capturedRequest.body.userid, 'DUMMY01');
      assert.equal(
        capturedRequest.body.password,
        crypto.createHash('sha256').update('dummy_passworddummy_api_key').digest('hex')
      );
      assert.equal(capturedRequest.body['2FA'], '01/01/1990');
      assert.equal(capturedRequest.body.totp, '287082');

      assert.equal(result.success, true);
      assert.equal(result.tokenSet, true);
      assert.equal(result.AuthToken, undefined);
      assert.equal(result.authToken, undefined);
      assert.equal(adapter._runtimeAuthToken, 'mock_session_jwt_123');
      assert.equal(MotilalOswalBrokerAdapter._sharedRuntimeAuthToken, 'mock_session_jwt_123');
    } finally {
      MotilalOswalBrokerAdapter._sharedRuntimeAuthToken = null;
    }
  });

  it('7. brokerRoutes blocks unauthorized callback token poisoning and generateTotp validates bounds', async () => {
    const rfcSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    assert.throws(() => MotilalOswalBrokerAdapter.generateTotp(rfcSecret, { step: 0 }), /INVALID_TOTP_PARAMS/);
    assert.throws(() => MotilalOswalBrokerAdapter.generateTotp(rfcSecret, { digits: 12 }), /INVALID_TOTP_PARAMS/);
    assert.throws(() => MotilalOswalBrokerAdapter.generateTotp(rfcSecret, { timestampMs: -1000 }), /INVALID_TOTP_PARAMS/);

    const express = require('express');
    const http = require('http');
    const brokerRouter = require('../src/routes/brokerRoutes');
    const app = express();
    app.use(express.json());
    app.use('/api/broker', brokerRouter);

    const server = http.createServer(app);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;

    const prevSecret = process.env.MOTILAL_CALLBACK_SECRET;
    process.env.MOTILAL_CALLBACK_SECRET = 'dummy_callback_secret_for_test';
    MotilalOswalBrokerAdapter._sharedRuntimeAuthToken = null;

    try {
      // 1. Ping without authToken succeeds with 200
      const pingRes = await fetch(`http://127.0.0.1:${port}/api/broker/motilal/callback?format=json`);
      assert.equal(pingRes.status, 200);
      const pingJson = await pingRes.json();
      assert.equal(pingJson.status, 'CALLBACK_PING_OK');

      // 2. Unauthenticated token mutation is rejected with 401
      const evilRes = await fetch(`http://127.0.0.1:${port}/api/broker/motilal/callback?authToken=attacker_tok`);
      assert.equal(evilRes.status, 401);
      assert.equal(MotilalOswalBrokerAdapter._sharedRuntimeAuthToken, null);

      // 3. Authorized token mutation succeeds with 200 and does not leak token
      const okRes = await fetch(`http://127.0.0.1:${port}/api/broker/motilal/callback?authToken=valid_tok_xyz`, {
        headers: { 'x-callback-secret': 'dummy_callback_secret_for_test' }
      });
      assert.equal(okRes.status, 200);
      const okText = await okRes.text();
      assert.equal(okText.includes('valid_tok_xyz'), false);
      assert.equal(MotilalOswalBrokerAdapter._sharedRuntimeAuthToken, 'valid_tok_xyz');
    } finally {
      if (prevSecret === undefined) delete process.env.MOTILAL_CALLBACK_SECRET;
      else process.env.MOTILAL_CALLBACK_SECRET = prevSecret;
      MotilalOswalBrokerAdapter._sharedRuntimeAuthToken = null;
      await new Promise(resolve => server.close(resolve));
    }
  });

  it('8. MotilalOswalBrokerAdapter blocks placeOrder/cancelOrder when MOTILAL_LIVE_ENABLED=false but allows read-only calls', async () => {
    const prevKey = process.env.MOTILAL_API_KEY;
    const prevClient = process.env.MOTILAL_CLIENT_CODE;
    const prevLive = process.env.MOTILAL_LIVE_ENABLED;
    const prevFetch = global.fetch;

    process.env.MOTILAL_API_KEY = 'dummy_key';
    process.env.MOTILAL_CLIENT_CODE = 'DUMMY01';
    process.env.MOTILAL_LIVE_ENABLED = 'false';

    const calledEndpoints = [];
    global.fetch = async (url) => {
      calledEndpoints.push(url);
      return {
        ok: true,
        status: 200,
        json: async () => ({ status: 'SUCCESS', data: [] })
      };
    };

    const adapter = new MotilalOswalBrokerAdapter({ baseUrl: 'https://mock.motilal.local', authToken: 'dummy_tok' });
    try {
      await assert.rejects(
        () => adapter.placeOrder({ symbol: 'NIFTY', qty: 1 }),
        /MOTILAL_LIVE_ORDER_DISABLED/
      );
      await assert.rejects(
        () => adapter.cancelOrder('ORD-123'),
        /MOTILAL_LIVE_ORDER_DISABLED/
      );
      assert.equal(calledEndpoints.length, 0);

      await adapter.getFunds();
      await adapter.getPositions();
      await adapter.getQuote({ exchange: 'NSE', token: '11536' });
      await adapter.getQuote({ exchange: 'NSE', symbolToken: ' 11536 ' });
      await assert.rejects(() => adapter.getQuote({}), /INVALID_SYMBOL/);
      await assert.rejects(() => adapter.getOrderStatus(''), /INVALID_ORDER_ID/);
      await adapter.getOrderStatus('ORD-123');
      await adapter.getOrderBook();
      assert.equal(calledEndpoints.length, 6);
      assert.ok(calledEndpoints.some(u => u.endsWith('/rest/book/v4/getorderdetailbyuniqueorderid')));
      assert.ok(calledEndpoints.some(u => u.endsWith('/rest/book/v4/getorderbook')));
    } finally {
      global.fetch = prevFetch;
      if (prevKey === undefined) delete process.env.MOTILAL_API_KEY; else process.env.MOTILAL_API_KEY = prevKey;
      if (prevClient === undefined) delete process.env.MOTILAL_CLIENT_CODE; else process.env.MOTILAL_CLIENT_CODE = prevClient;
      if (prevLive === undefined) delete process.env.MOTILAL_LIVE_ENABLED; else process.env.MOTILAL_LIVE_ENABLED = prevLive;
      MotilalOswalBrokerAdapter._sharedRuntimeAuthToken = null;
    }
  });

  it('9. ensureAuthenticated deduplicates TOTP login, getFunds normalizes availableBalance, and SafeExecutionEngine/SniperDaemon wire Motilal safely', async () => {
    const { SafeExecutionEngine, selectDefaultBroker } = require('../src/services/alphaQuant/execution/executionEngine');
    const { DryRunBroker } = require('../src/services/alphaQuant/execution/brokerAdapter');
    const prevEnv = {
      MOTILAL_API_KEY: process.env.MOTILAL_API_KEY,
      MOTILAL_CLIENT_CODE: process.env.MOTILAL_CLIENT_CODE,
      MOTILAL_PASSWORD: process.env.MOTILAL_PASSWORD,
      MOTILAL_2FA_DOB_OR_PAN: process.env.MOTILAL_2FA_DOB_OR_PAN,
      MOTILAL_TOTP_SECRET: process.env.MOTILAL_TOTP_SECRET,
      MOTILAL_AUTH_TOKEN: process.env.MOTILAL_AUTH_TOKEN,
      MOTILAL_LIVE_ENABLED: process.env.MOTILAL_LIVE_ENABLED
    };
    const prevFetch = global.fetch;
    MotilalOswalBrokerAdapter._sharedRuntimeAuthToken = null;
    MotilalOswalBrokerAdapter._loginInFlight = null;

    try {
      delete process.env.MOTILAL_API_KEY;
      delete process.env.MOTILAL_CLIENT_CODE;
      delete process.env.MOTILAL_AUTH_TOKEN;
      process.env.MOTILAL_LIVE_ENABLED = 'false';

      // Without Motilal env -> DryRunBroker
      assert.ok(selectDefaultBroker() instanceof DryRunBroker);
      const adapterNoCreds = new MotilalOswalBrokerAdapter();
      const missRes = await adapterNoCreds.ensureAuthenticated();
      assert.equal(missRes.authenticated, false);
      assert.equal(missRes.reason, 'MISSING_MOTILAL_CREDENTIALS');

      // With Motilal env -> SafeExecutionEngine & NiftyOptionsSniperDaemon wire MotilalOswalBrokerAdapter
      process.env.MOTILAL_API_KEY = 'dummy_key';
      process.env.MOTILAL_CLIENT_CODE = 'DUMMY01';
      process.env.MOTILAL_PASSWORD = 'dummy_password';
      process.env.MOTILAL_2FA_DOB_OR_PAN = '01/01/1990';
      process.env.MOTILAL_TOTP_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

      let loginCalls = 0;
      global.fetch = async (url) => {
        if (url.includes('/rest/login/v7/authdirectapi')) {
          loginCalls++;
          return {
            ok: true,
            status: 200,
            json: async () => ({ status: 'SUCCESS', message: 'Login OK', AuthToken: 'auto_tok_999' })
          };
        }
        if (url.includes('/rest/report/v3/getreportmarginsummary')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              status: 'SUCCESS',
              data: [
                { srno: 102, particulars: 'Total Available Margin for Cash', amount: 1500 },
                { srno: 103, particulars: 'Total Available Margin for FNO', amount: 25000 }
              ]
            })
          };
        }
        if (url.includes('/rest/report/v3/getltpdata')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ status: 'SUCCESS', data: { exchange: 'NSE', scripcode: 11536, ltp: 395000 } })
          };
        }
        return { ok: true, status: 200, json: async () => ({ status: 'SUCCESS', data: null }) };
      };

      const adapter = new MotilalOswalBrokerAdapter({ baseUrl: 'https://mock.motilal.local' });
      const [r1, r2] = await Promise.all([
        adapter.ensureAuthenticated({ retries: 0 }),
        adapter.ensureAuthenticated({ retries: 0 })
      ]);
      assert.equal(r1.authenticated, true);
      assert.equal(r2.authenticated, true);
      assert.equal(loginCalls, 1);

      const funds = await adapter.getFunds();
      assert.equal(funds.availableBalance, 25000);
      assert.equal(funds.fnoAvailableBalance, 25000);
      assert.equal(funds.cashAvailableBalance, 1500);

      const engine = new SafeExecutionEngine();
      assert.ok(engine.broker instanceof MotilalOswalBrokerAdapter);
      assert.equal(engine.isLiveMode, false);

      const sniper = new NiftyOptionsSniperDaemon();
      assert.ok(sniper.broker instanceof MotilalOswalBrokerAdapter);
      assert.equal(sniper.motilalLiveEnabled, false);
      sniper.tradesToday = 2;
      sniper.resetDailySession();
      assert.equal(sniper.tradesToday, 0);
      assert.ok(sniper.broker instanceof MotilalOswalBrokerAdapter);
      const quoteVerify = await sniper.verifyMotilalBrokerQuote({ exchange: 'NSE', token: '11536' });
      assert.equal(quoteVerify.connected, true);
      assert.equal(quoteVerify.liveOrdersEnabled, false);
      assert.equal(quoteVerify.quote.data.ltp, 395000);

      // Verify reconcileBrokerState handles Motilal { status: 'SUCCESS', data: [...] }
      const recon = await engine.reconcileBrokerState();
      assert.equal(recon.matched, true);

      // Verify _request auto-refreshes token once on Invalid Token
      let posCalls = 0;
      const prevGlobalFetch = global.fetch;
      global.fetch = async (url) => {
        if (url.includes('/rest/book/v4/getposition')) {
          posCalls++;
          if (posCalls === 1) {
            return { ok: true, status: 200, json: async () => ({ status: 'ERROR', message: 'Invalid Token' }) };
          }
          return { ok: true, status: 200, json: async () => ({ status: 'SUCCESS', data: [] }) };
        }
        return prevGlobalFetch(url);
      };
      const refreshedPositions = await adapter.getPositions();
      assert.equal(refreshedPositions.status, 'SUCCESS');
      assert.equal(posCalls, 2);
      assert.equal(loginCalls, 2);
    } finally {
      global.fetch = prevFetch;
      MotilalOswalBrokerAdapter._sharedRuntimeAuthToken = null;
      MotilalOswalBrokerAdapter._loginInFlight = null;
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it('10. NiftyOptionsSniperDaemon persists daily ledger atomically, restores same-day IST state, handles corrupt/missing files, and preserves closedTrades on new-day reset', () => {
    const os = require('os');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-sniper-ledger-'));
    const ledgerPath = path.join(tmpDir, 'ledger.json');

    try {
      // 1. Missing ledger file with restoreLedger: true does not crash
      const missingDaemon = new NiftyOptionsSniperDaemon({ ledgerPath, restoreLedger: true });
      assert.equal(missingDaemon.tradesToday, 0);
      assert.equal(missingDaemon.dailyPnl, 0);
      assert.equal(missingDaemon.currentPosition, null);

      // 2. Corrupt ledger file with restoreLedger: true does not crash
      fs.writeFileSync(ledgerPath, '{corrupt-json!!!', 'utf8');
      const corruptDaemon = new NiftyOptionsSniperDaemon({ ledgerPath, restoreLedger: true });
      assert.equal(corruptDaemon.tradesToday, 0);
      assert.equal(corruptDaemon.currentPosition, null);
      fs.unlinkSync(ledgerPath);

      // 3. Build deterministic bullish setup inside morning window (10:15 AM IST) for today's IST date
      const todayIst = NiftyOptionsSniperDaemon.getIstDateString();
      const entryTime = new Date(`${todayIst}T04:45:00.000Z`); // 10:15 AM IST
      const history = Array.from({ length: 25 }, (_, i) => ({
        open: 24000 + i * 2,
        high: 24020 + i * 2,
        low: 23990 + i * 2,
        close: 24010 + i * 2,
        macdHist: 1.5
      }));

      const entryCandle = {
        time: entryTime,
        timestamp: Math.floor(entryTime.getTime() / 1000),
        open: 24080,
        high: 24130,
        low: 24075,
        close: 24120,
        ema9: 24090,
        ema21: 24050,
        ema50: 24000,
        ema200: 23900,
        rsi: 62,
        macd: 15,
        macdSignal: 10,
        macdHist: 5,
        volume: 25000,
        volumeRatio: 2.1,
        vwap: 24060,
        atr: 35,
        adx: 32,
        adxCanTrade: true
      };

      const daemon1 = new NiftyOptionsSniperDaemon({
        ledgerPath,
        restoreLedger: true,
        minConfidenceThreshold: 50
      });
      const entryRes = daemon1.evaluateCandle(entryCandle, history, [], {
        vixData: { vix: 14 },
        liveOptionLtp: 120
      });
      assert.equal(entryRes.action, 'ENTRY_TRIGGERED');
      assert.equal(daemon1.tradesToday, 1);
      assert.ok(daemon1.currentPosition);

      const persistedAfterEntry = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
      assert.equal(persistedAfterEntry.dateIst, todayIst);
      assert.equal(persistedAfterEntry.tradesToday, 1);
      assert.equal(persistedAfterEntry.currentPosition.contract, entryRes.position.contract);
      assert.ok(persistedAfterEntry.updatedAt);

      // 4. Simulate PM2 restart on same IST day -> restores open position & tradesToday
      const daemon2 = new NiftyOptionsSniperDaemon({
        ledgerPath,
        restoreLedger: true,
        minConfidenceThreshold: 50
      });
      assert.equal(daemon2.dateIst, todayIst);
      assert.equal(daemon2.tradesToday, 1);
      assert.ok(daemon2.currentPosition);
      assert.equal(daemon2.currentPosition.contract, entryRes.position.contract);

      // 4b. Trigger Profit Ratchet Stage 1 (Target 1 hit) and verify trailing SL persists across restart
      const spotMoveForT1 = (daemon2.currentPosition.target1Premium - daemon2.currentPosition.entryPremium) / Math.abs(daemon2.currentPosition.delta || 0.5) + 5;
      const t1Candle = {
        ...entryCandle,
        time: new Date(entryTime.getTime() + 5 * 60 * 1000),
        timestamp: Math.floor((entryTime.getTime() + 5 * 60 * 1000) / 1000),
        high: entryCandle.close + spotMoveForT1,
        close: entryCandle.close + spotMoveForT1 * 0.8,
        low: entryCandle.close + 2,
        adx: 18
      };
      const holdRes = daemon2.evaluateCandle(t1Candle, history, [], {});
      assert.equal(holdRes.action, 'HOLDING');
      assert.equal(daemon2.currentPosition.ratchetStage, 1);
      assert.equal(daemon2.currentPosition.isTrailing, true);

      const daemon2Restarted = new NiftyOptionsSniperDaemon({
        ledgerPath,
        restoreLedger: true,
        minConfidenceThreshold: 50
      });
      assert.equal(daemon2Restarted.currentPosition.ratchetStage, 1);
      assert.equal(daemon2Restarted.currentPosition.isTrailing, true);
      assert.equal(daemon2Restarted.currentPosition.stopLossPremium, daemon2.currentPosition.stopLossPremium);

      // 5. Trigger EXIT_TRIGGERED via Target 2 hit (with adx < 24 so Target 2 closes cleanly)
      const exitTime = new Date(entryTime.getTime() + 10 * 60 * 1000);
      const exitCandle = {
        ...entryCandle,
        time: exitTime,
        timestamp: Math.floor(exitTime.getTime() / 1000),
        high: entryCandle.close + 300,
        close: entryCandle.close + 250,
        low: entryCandle.close + 10,
        adx: 18
      };
      const exitRes = daemon2Restarted.evaluateCandle(exitCandle, history, [], {});
      assert.equal(exitRes.action, 'EXIT_TRIGGERED');
      assert.equal(daemon2Restarted.currentPosition, null);
      assert.ok(daemon2Restarted.dailyPnl > 0);

      const persistedAfterExit = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
      assert.equal(persistedAfterExit.currentPosition, null);
      assert.equal(persistedAfterExit.tradesToday, 1);
      assert.equal(persistedAfterExit.dailyPnl, daemon2Restarted.dailyPnl);
      assert.equal(persistedAfterExit.closedTrades.length, 1);
      assert.equal(persistedAfterExit.totalTrades, 1);
      assert.equal(persistedAfterExit.wins, 1);
      assert.equal(persistedAfterExit.losses, 0);
      assert.equal(persistedAfterExit.totalPnl, daemon2Restarted.dailyPnl);

      // 6. Restart again same day -> restores dailyPnl, tradesToday, and closedTrades
      const daemon3 = new NiftyOptionsSniperDaemon({ ledgerPath, restoreLedger: true });
      assert.equal(daemon3.tradesToday, 1);
      assert.equal(daemon3.dailyPnl, daemon2Restarted.dailyPnl);
      assert.equal(daemon3.currentPosition, null);
      assert.equal(daemon3.closedTrades.length, 1);

      // 7. New-day reset preserves historical closedTrades & summary stats
      daemon3.resetDailySession('2099-01-01');
      assert.equal(daemon3.tradesToday, 0);
      assert.equal(daemon3.dailyPnl, 0);
      assert.equal(daemon3.isLockedToday, false);
      assert.equal(daemon3.currentPosition, null);
      assert.equal(daemon3.closedTrades.length, 1);

      const persistedAfterReset = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
      assert.equal(persistedAfterReset.dateIst, '2099-01-01');
      assert.equal(persistedAfterReset.tradesToday, 0);
      assert.equal(persistedAfterReset.dailyPnl, 0);
      assert.equal(persistedAfterReset.closedTrades.length, 1);
      assert.equal(persistedAfterReset.totalTrades, 1);
      assert.equal(persistedAfterReset.totalPnl, daemon2Restarted.dailyPnl);

      // 8. Startup on a new IST day when ledger has stale dateIst resets daily counters but preserves closedTrades
      const stalePayload = {
        ...persistedAfterExit,
        dateIst: '2020-01-01',
        tradesToday: 3,
        dailyPnl: 1800,
        isLockedToday: true,
        lockReason: 'STALE_LOCK'
      };
      fs.writeFileSync(ledgerPath, JSON.stringify(stalePayload, null, 2), 'utf8');
      const daemonNewDay = new NiftyOptionsSniperDaemon({ ledgerPath, restoreLedger: true });
      assert.equal(daemonNewDay.dateIst, todayIst);
      assert.equal(daemonNewDay.tradesToday, 0);
      assert.equal(daemonNewDay.dailyPnl, 0);
      assert.equal(daemonNewDay.isLockedToday, false);
      assert.equal(daemonNewDay.currentPosition, null);
      assert.equal(daemonNewDay.closedTrades.length, 1);
      assert.equal(daemonNewDay.ledgerStats.totalTrades, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('11. ConfluenceScorer supports two-way 15-50pt scalps, 0.07% risk floor, weighted macro/PCR/breadth, and mean-reversion under low ADX', async () => {
    const scorer = new ConfluenceScorer({ minConfidenceThreshold: 75 });
    const t = new Date('2026-12-17T08:45:00.000Z'); // 14:15 IST (Afternoon window)

    // 1. Oversold mean-reversion bounce under ADX < 22 with 20pt risk (~0.078% on 25600)
    const bounceHistory = Array.from({ length: 25 }, (_, i) => ({
      open: 25620 - i,
      high: 25625,
      low: 25582,
      close: 25615 - i,
      rsi: i === 24 ? 31 : 35,
      macdHist: -2
    }));
    const bounceCandle = {
      time: t,
      open: 25588,
      high: 25612,
      low: 25584,
      close: 25610,
      ema9: 25595,
      ema21: 25608,
      ema50: 25630,
      ema200: 25680,
      rsi: 34.5, // Turning up from 31 (< 35)
      macd: -4,
      macdSignal: -5,
      macdHist: 1,
      volume: 10000,
      volumeRatio: 1.35,
      vwap: 25606,
      supertrend: 25586,
      atr: 14,
      adx: 16, // Low ADX chop where trend pauses, but reversal scalp is valid
      adxCanTrade: false
    };

    const bounceRes = scorer.evaluateSetup(bounceCandle, bounceHistory, bounceCandle, {
      is24x7: false,
      macro15m: { macroTrend: 'BEARISH' },
      marketBreadth: { breadth: 'STRONG_BEARISH', advancePercent: 33 },
      optionChain: { pcr: 1.50 }
    });
    // Weighted adjustments (-10 -10 -10) should NOT zero out the score, and 20-30pt risk is accepted
    assert.ok(bounceRes.score > 0, `Expected positive score instead of 0, got ${bounceRes.score}`);
    assert.equal(bounceRes.action, 'BUY');
    assert.equal(bounceRes.entry, 25610);
    assert.ok(bounceRes.stopLoss < bounceRes.entry);
    assert.ok(bounceRes.target1 > bounceRes.entry);
    assert.ok(bounceRes.target2 > bounceRes.target1);
    assert.ok(typeof bounceRes.expectedHoldMinutes === 'string' && bounceRes.expectedHoldMinutes.includes('min'));

    // 2. Same setup WITHOUT opposing macro/breadth/PCR should qualify >= 75 and emit MEAN_REVERSION_SCALP
    const cleanBounceRes = scorer.evaluateSetup(bounceCandle, bounceHistory, bounceCandle, { is24x7: false });
    assert.equal(cleanBounceRes.isQualified, true);
    assert.equal(cleanBounceRes.setupType, 'MEAN_REVERSION_SCALP');
    assert.ok(cleanBounceRes.factors[0].includes('Oversold Mean-Reversion Bounce'));
    assert.equal(cleanBounceRes.factors.some(f => f.includes('CHOP GUARD') || f.includes('Short-term Bullish')), false);

    // 3. Overbought rejection (Bearish PE scalp) under ADX 19
    const rejHistory = Array.from({ length: 25 }, (_, i) => ({
      open: 25600 + i,
      high: 25645,
      low: 25595,
      close: 25605 + i,
      rsi: i === 24 ? 68 : 64,
      macdHist: 2
    }));
    const rejCandle = {
      time: t,
      open: 25640,
      high: 25644,
      low: 25612,
      close: 25615,
      ema9: 25625,
      ema21: 25616,
      ema50: 25590,
      ema200: 25540,
      rsi: 63.5, // Turning down from 68 (> 65)
      macd: 4,
      macdSignal: 5,
      macdHist: -1,
      volume: 10000,
      volumeRatio: 1.4,
      vwap: 25618,
      supertrend: 25642,
      atr: 14,
      adx: 19,
      adxCanTrade: true
    };
    const rejRes = scorer.evaluateSetup(rejCandle, rejHistory, rejCandle, { is24x7: false });
    assert.equal(rejRes.isQualified, true);
    assert.equal(rejRes.action, 'SELL');
    assert.equal(rejRes.setupType, 'MEAN_REVERSION_SCALP');
    assert.ok(rejRes.target1 < rejRes.entry);
    assert.ok(rejRes.stopLoss > rejRes.entry);

    // 4. Tight noise (< 0.07% of spot, e.g. 10 pts on 25600) is still rejected
    const tightHistory = Array.from({ length: 25 }, () => ({
      open: 25608, high: 25612, low: 25605, close: 25609, rsi: 31, macdHist: -1
    }));
    const tightCandle = { ...bounceCandle, low: 25605, atr: 6 };
    const tightRes = scorer.evaluateSetup(tightCandle, tightHistory, tightCandle, { is24x7: false });
    assert.equal(tightRes.isQualified, false);
    assert.equal(tightRes.reason, 'Risk amount outside safe parameters');

    // 5. NiftyOptionsSniperDaemon.scanBankNiftySetup returns afternoon BANKNIFTY entry with Spot SL/T1/T2 & hold window
    const daemon = new NiftyOptionsSniperDaemon();
    assert.equal(typeof daemon.scanBankNiftySetup, 'function');

    const bnfTime = new Date('2026-12-17T08:45:00.000Z'); // 14:15 IST (Afternoon window)
    const bnfBaseTs = Math.floor(bnfTime.getTime() / 1000) - 300;
    const bnfCandles = Array.from({ length: 28 }, (_, i) => ({
      time: new Date((bnfBaseTs - (27 - i) * 300) * 1000),
      timestamp: bnfBaseTs - (27 - i) * 300,
      open: 63580 + i * 2,
      high: 63680 + i * 2,
      low: 63550 + i * 2,
      close: 63610 + i * 2,
      ema9: 63630,
      ema21: 63600,
      ema50: 63540,
      ema200: 63400,
      rsi: 60,
      macd: 18,
      macdSignal: 10,
      macdHist: 8,
      volume: 50000,
      volumeRatio: 1.9,
      vwap: 63595,
      atr: 55,
      adx: 27
    }));
    bnfCandles[27] = {
      ...bnfCandles[27],
      time: bnfTime,
      timestamp: Math.floor(bnfTime.getTime() / 1000) - 300,
      open: 63620,
      high: 63720,
      low: 63615,
      close: 63710,
      volumeRatio: 2.0
    };
    daemon.feed.fetchCandles = async () => bnfCandles;
    daemon.feed.enrichIndicators = (arr) => arr;

    const bnfRes = await daemon.scanBankNiftySetup('5m', bnfCandles[27], {
      vixData: { vix: 14.2 },
      macro15m: { macroTrend: 'BULLISH' },
      marketBreadth: { breadth: 'STRONG_BULLISH', advancePercent: 100 }
    });
    assert.equal(bnfRes.action, 'ENTRY_TRIGGERED');
    assert.ok(bnfRes.contract.startsWith('BANKNIFTY '));
    assert.equal(bnfRes.spotEntry, 63710);
    assert.ok(bnfRes.spotStopLoss < bnfRes.spotEntry);
    assert.ok(bnfRes.spotTarget1 > bnfRes.spotEntry);
    assert.ok(bnfRes.spotTarget2 > bnfRes.spotTarget1);
    assert.ok(typeof bnfRes.expectedHoldMinutes === 'string' && bnfRes.expectedHoldMinutes.includes('min'));
    assert.ok(bnfRes.timingPlan && bnfRes.timingPlan.sessionLabel.includes('Afternoon'));
  });
});
