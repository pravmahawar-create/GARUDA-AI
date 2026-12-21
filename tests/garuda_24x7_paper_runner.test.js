const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  Garuda24x7PaperRunner,
  assertPaperModeOnly,
  getMarketSessionStatus
} = require('../scripts/quant/garuda-24x7-paper-runner');
const mumbaiPm2 = require('../ecosystem.quant.mumbai.config.cjs');

describe('GARUDA Unified 24x7 Paper Runner', () => {
  it('1. assertPaperModeOnly blocks any live flag and passes strictly in paper mode', () => {
    const ok = assertPaperModeOnly({
      LIVE_TRADING: 'false',
      MOTILAL_LIVE_ENABLED: 'false',
      DELTA_LIVE_ENABLED: 'false'
    });
    assert.equal(ok.paperOnly, true);
    assert.equal(ok.liveTrading, false);

    assert.throws(() => assertPaperModeOnly({ LIVE_TRADING: 'true' }), /PAPER_ONLY_GUARD_BLOCKED/);
    assert.throws(() => assertPaperModeOnly({ LIVE_TRADING: '1' }), /PAPER_ONLY_GUARD_BLOCKED/);
    assert.throws(() => assertPaperModeOnly({ MOTILAL_LIVE_ENABLED: 'TRUE' }), /PAPER_ONLY_GUARD_BLOCKED/);
    assert.throws(() => assertPaperModeOnly({ MOTILAL_LIVE_ENABLED: 'yes' }), /PAPER_ONLY_GUARD_BLOCKED/);
    assert.throws(() => assertPaperModeOnly({ DELTA_LIVE_ENABLED: 'True' }), /PAPER_ONLY_GUARD_BLOCKED/);
    assert.throws(() => assertPaperModeOnly({ DELTA_LIVE_ENABLED: 'on' }), /PAPER_ONLY_GUARD_BLOCKED/);
    assert.throws(() => assertPaperModeOnly({ DELTA_LIVE_ENABLED: 'maybe' }), /PAPER_ONLY_GUARD_BLOCKED/);
    assert.throws(
      () => new Garuda24x7PaperRunner({ env: { MOTILAL_LIVE_ENABLED: 'true' } }),
      /PAPER_ONLY_GUARD_BLOCKED/
    );
  });

  it('2. getMarketSessionStatus classifies IST sessions accurately while keeping crypto 24x7', () => {
    // 2026-04-20 is Monday
    const open = getMarketSessionStatus(Date.parse('2026-04-20T04:30:00Z')); // 10:00 IST
    assert.equal(open.india.isOpen, true);
    assert.equal(open.india.state, 'OPEN_REGULAR');
    assert.equal(open.crypto.isOpen, true);
    assert.equal(open.crypto.state, 'OPEN_24X7');

    const pre = getMarketSessionStatus(Date.parse('2026-04-20T03:30:00Z')); // 09:00 IST
    assert.equal(pre.india.isOpen, false);
    assert.equal(pre.india.state, 'CLOSED_PRE_OPEN');

    const after = getMarketSessionStatus(Date.parse('2026-04-20T10:30:00Z')); // 16:00 IST
    assert.equal(after.india.isOpen, false);
    assert.equal(after.india.state, 'CLOSED_AFTER_HOURS');

    // 2026-04-18 is Saturday
    const sat = getMarketSessionStatus(Date.parse('2026-04-18T06:30:00Z')); // 12:00 IST
    assert.equal(sat.india.isOpen, false);
    assert.equal(sat.india.state, 'CLOSED_WEEKEND');
    assert.equal(sat.crypto.isOpen, true);

    // 2026-01-26 is Republic Day NSE holiday (Monday)
    const hol = getMarketSessionStatus(Date.parse('2026-01-26T05:00:00Z')); // 10:30 IST
    assert.equal(hol.india.isOpen, false);
    assert.equal(hol.india.state, 'CLOSED_NSE_HOLIDAY');
  });

  it('3. skips Motilal outside NSE hours by default and still polls Delta 24x7', async () => {
    let motilalCalls = 0;
    const mockMotilal = {
      ensureAuthenticated: async () => ({ authenticated: true }),
      getQuote: async () => {
        motilalCalls++;
        return { data: { ltp: 254000 } };
      }
    };
    const mockDelta = {
      getQuote: async (sym) => ({
        symbol: sym,
        ltp: sym === 'BTCUSD' ? 47227.65 : 2500.5,
        markPrice: sym === 'BTCUSD' ? 47230 : 2501,
        spotPrice: sym === 'BTCUSD' ? 47220 : 2500
      })
    };

    const runner = new Garuda24x7PaperRunner({
      env: { MOTILAL_LIVE_ENABLED: 'false', DELTA_LIVE_ENABLED: 'false', LIVE_TRADING: 'false' },
      indiaSymbols: ['TCS.NS'],
      cryptoSymbols: ['BTCUSD', 'ETHUSD'],
      motilalAdapter: mockMotilal,
      deltaAdapter: mockDelta,
      dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-24x7-'))
    });

    const summary = await runner.runCycle({
      nowMs: Date.parse('2026-04-18T06:30:00Z'), // Saturday
      forceIndiaQuote: false,
      persist: true
    });

    assert.equal(motilalCalls, 0);
    assert.equal(summary.india.isOpen, false);
    assert.equal(summary.india.status, 'CLOSED_WEEKEND_SKIPPED');
    assert.equal(summary.india.quotes.length, 0);
    assert.equal(summary.crypto.status, 'LIVE_24X7_OK');
    assert.equal(summary.crypto.okCount, 2);
    assert.equal(summary.crypto.syntheticBarsUsed, false);
    assert.equal(fs.existsSync(runner.healthPath), true);
    assert.equal(fs.existsSync(runner.logPath), true);
    fs.rmSync(runner.dataDir, { recursive: true, force: true });
  });

  it('4. forceIndiaQuote probes Motilal off-hours with honest state and paise normalization', async () => {
    const mockMotilal = {
      ensureAuthenticated: async () => ({ authenticated: true }),
      getQuote: async () => ({ data: { ltp: 254000 } })
    };
    const mockDelta = {
      getQuote: async (sym) => ({ symbol: sym, ltp: 47227.65, markPrice: 47227.65, spotPrice: 47225 })
    };

    const runner = new Garuda24x7PaperRunner({
      env: { MOTILAL_LIVE_ENABLED: 'false', DELTA_LIVE_ENABLED: 'false', MOTILAL_LTP_UNIT: 'paise' },
      indiaSymbols: ['TCS.NS'],
      cryptoSymbols: ['BTCUSD'],
      motilalAdapter: mockMotilal,
      deltaAdapter: mockDelta,
      dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-24x7-'))
    });

    const summary = await runner.runCycle({
      nowMs: Date.parse('2026-04-20T12:00:00Z'), // Monday 17:30 IST (after hours)
      forceIndiaQuote: true,
      persist: false
    });

    assert.equal(summary.india.isOpen, false);
    assert.equal(summary.india.forcedProbe, true);
    assert.equal(summary.india.status, 'CLOSED_AFTER_HOURS_FORCED_PROBE_OK');
    assert.equal(summary.india.quotes[0].price, 2540);
    assert.equal(summary.india.quotes[0].rawLtp, 254000);
    assert.equal(summary.india.quotes[0].unit, 'paise');
    assert.equal(summary.india.quotes[0].dataSource, 'MOTILAL_MOAPI');
    fs.rmSync(runner.dataDir, { recursive: true, force: true });
  });

  it('5. fails closed with zero synthetic fallback on Motilal/Delta errors or bad LTP', async () => {
    const mockMotilal = {
      ensureAuthenticated: async () => ({ authenticated: true }),
      getQuote: async () => { throw new Error('ETIMEDOUT'); }
    };
    const mockDelta = {
      getQuote: async (sym) => {
        if (sym === 'BTCUSD') throw new Error('DELTA_503');
        return { symbol: sym, ltp: 0 };
      }
    };

    const runner = new Garuda24x7PaperRunner({
      env: { MOTILAL_LIVE_ENABLED: 'false', DELTA_LIVE_ENABLED: 'false' },
      indiaSymbols: ['TCS.NS'],
      cryptoSymbols: ['BTCUSD', 'ETHUSD'],
      motilalAdapter: mockMotilal,
      deltaAdapter: mockDelta,
      dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-24x7-'))
    });

    const summary = await runner.runCycle({
      nowMs: Date.parse('2026-04-20T05:00:00Z'), // Monday 10:30 IST (open)
      persist: false
    });

    assert.equal(summary.india.status, 'UNAVAILABLE_FAIL_CLOSED');
    assert.equal(summary.india.quotes[0].ok, false);
    assert.equal(summary.india.quotes[0].price, null);
    assert.equal(summary.india.quotes[0].syntheticFallback, false);

    assert.equal(summary.crypto.status, 'UNAVAILABLE_FAIL_CLOSED');
    assert.equal(summary.crypto.okCount, 0);
    assert.equal(summary.crypto.quotes[0].error, 'DELTA_503');
    assert.equal(summary.crypto.quotes[1].error, 'INVALID_OR_NON_POSITIVE_LTP');
    assert.equal(summary.crypto.syntheticBarsUsed, false);
    fs.rmSync(runner.dataDir, { recursive: true, force: true });
  });

  it('6. enforces single-writer PID lock and recovers stale lock cleanly', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-24x7-lock-'));
    try {
      const r1 = new Garuda24x7PaperRunner({ dataDir: dir, pid: process.pid });
      const r2 = new Garuda24x7PaperRunner({ dataDir: dir, pid: process.pid + 100000 });
      assert.equal(r1.acquireLock().acquired, true);
      const blocked = r2.acquireLock();
      assert.equal(blocked.acquired, false);
      assert.equal(blocked.reason, 'LOCK_HELD_BY_ACTIVE_RUNNER');
      assert.equal(r1.releaseLock(), true);

      // Write stale lock with impossible PID
      fs.writeFileSync(r1.lockPath, JSON.stringify({ pid: 99999999, startedAt: new Date().toISOString() }), 'utf8');
      const recovered = r2.acquireLock();
      assert.equal(recovered.acquired, true);
      assert.equal(recovered.recoveredStale, true);
      r2.releaseLock();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('7. Mumbai PM2 ecosystem config is paper-only, targets ap-south-1, and contains zero secrets', () => {
    assert.ok(Array.isArray(mumbaiPm2.apps));
    assert.equal(mumbaiPm2.apps.length, 2);
    const runnerApp = mumbaiPm2.apps.find((a) => a.name === 'garuda-24x7-paper-runner');
    assert.ok(runnerApp);
    assert.equal(runnerApp.env.AWS_REGION_TARGET, 'ap-south-1');
    assert.equal(runnerApp.env.TZ, 'Asia/Kolkata');
    assert.equal(runnerApp.env.LIVE_TRADING, 'false');
    assert.equal(runnerApp.env.MOTILAL_LIVE_ENABLED, 'false');
    assert.equal(runnerApp.env.DELTA_LIVE_ENABLED, 'false');
    assert.equal(runnerApp.env.MOTILAL_LTP_UNIT, 'paise');
    assert.equal(runnerApp.env.DELTA_BASE_URL, 'https://api.india.delta.exchange');

    const serialized = JSON.stringify(mumbaiPm2);
    assert.equal(serialized.includes('MOTILAL_PASSWORD'), false);
    assert.equal(serialized.includes('MOTILAL_TOTP_SECRET'), false);
    assert.equal(serialized.includes('DELTA_API_SECRET'), false);
    assert.equal(serialized.includes('HMPM0001'), false);
  });

  it('8. pollIndiaQuotes short-circuits remaining symbols after MOTILAL_AUTH_REQUIRED', async () => {
    let authCalls = 0;
    let quoteCalls = 0;
    const mockMotilal = {
      ensureAuthenticated: async () => {
        authCalls++;
        return { authenticated: false, reason: 'IP_NOT_WHITELISTED' };
      },
      getQuote: async () => {
        quoteCalls++;
        return { data: { ltp: 254000 } };
      }
    };
    const mockDelta = {
      getQuote: async (sym) => ({ symbol: sym, ltp: 47227.65, markPrice: 47227.65, spotPrice: 47225 })
    };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'garuda-24x7-auth-'));
    try {
      const runner = new Garuda24x7PaperRunner({
        env: { MOTILAL_LIVE_ENABLED: 'false', DELTA_LIVE_ENABLED: 'false', LIVE_TRADING: 'false' },
        indiaSymbols: ['TCS.NS', 'RELIANCE.NS', 'HDFCBANK.NS'],
        cryptoSymbols: ['BTCUSD'],
        motilalAdapter: mockMotilal,
        deltaAdapter: mockDelta,
        dataDir: dir
      });

      const summary = await runner.runCycle({
        nowMs: Date.parse('2026-04-20T05:00:00Z'), // Monday 10:30 IST (open)
        persist: true
      });

      assert.equal(authCalls, 1);
      assert.equal(quoteCalls, 0);
      assert.equal(summary.india.status, 'UNAVAILABLE_FAIL_CLOSED');
      assert.equal(summary.india.quotes.length, 3);
      assert.ok(summary.india.quotes.every((q) => q.dataSource === 'MOTILAL_AUTH_REQUIRED' && q.error === 'IP_NOT_WHITELISTED'));
      const leftoverTmp = fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'));
      assert.equal(leftoverTmp.length, 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
