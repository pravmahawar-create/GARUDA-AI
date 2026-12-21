#!/usr/bin/env node
/**
 * 🦅 GARUDA QUANT — Unified 24x7 Paper-Only Dual-Leg Runner
 *
 * Strictly paper-only (`LIVE_TRADING=false`, `MOTILAL_LIVE_ENABLED=false`, `DELTA_LIVE_ENABLED=false`).
 * Legs:
 *   1. Indian Equities (NSE) — Motilal Oswal moAPI (`MOTILAL_LTP_UNIT=paise` default)
 *      Active Mon-Fri 09:15-15:30 IST (excluding NSE holidays).
 *      Outside NSE hours, honestly reports closed/off-hours state (no fake ticks).
 *   2. Crypto (24x7/365) — Delta Exchange India public ticker feed
 *      (`https://api.india.delta.exchange/v2/tickers/{symbol}`).
 *      No API keys required for public quotes. Fails closed on error — zero synthetic bars.
 *
 * Usage:
 *   node scripts/quant/garuda-24x7-paper-runner.js --once
 *   node scripts/quant/garuda-24x7-paper-runner.js --once --force-india
 *   node scripts/quant/garuda-24x7-paper-runner.js --daemon --interval 60
 */

require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const {
  getDataDir,
  getIstClock,
  isNseTradingDay,
  NSE_HOLIDAYS_2026
} = require('../../src/services/alphaQuant/copilot/gqCopilotConfig');
const { fetchMotilalQuote, hasMotilalConfig } = require('../../src/services/alphaQuant/motilalMarketData');
const {
  MotilalOswalBrokerAdapter,
  DeltaExchangeBrokerAdapter
} = require('../../src/services/alphaQuant/execution/brokerAdapter');

const DEFAULT_INDIA_SYMBOLS = Object.freeze(['TCS.NS', 'RELIANCE.NS', 'HDFCBANK.NS', 'ICICIBANK.NS']);
const DEFAULT_CRYPTO_SYMBOLS = Object.freeze(['BTCUSD', 'ETHUSD', 'SOLUSD']);
const NSE_OPEN_MINUTES_IST = 9 * 60 + 15;   // 09:15 IST (555)
const NSE_CLOSE_MINUTES_IST = 15 * 60 + 30; // 15:30 IST (930)

const EXPLICIT_FALSE_VALUES = new Set(['', 'false', '0', 'no', 'off']);

function isUnsafeLiveFlag(value) {
  if (value === undefined || value === null) return false;
  return !EXPLICIT_FALSE_VALUES.has(String(value).trim().toLowerCase());
}

function assertPaperModeOnly(env = process.env) {
  const violations = [];
  if (isUnsafeLiveFlag(env.LIVE_TRADING)) violations.push(`LIVE_TRADING=${env.LIVE_TRADING}`);
  if (isUnsafeLiveFlag(env.MOTILAL_LIVE_ENABLED)) violations.push(`MOTILAL_LIVE_ENABLED=${env.MOTILAL_LIVE_ENABLED}`);
  if (isUnsafeLiveFlag(env.DELTA_LIVE_ENABLED)) violations.push(`DELTA_LIVE_ENABLED=${env.DELTA_LIVE_ENABLED}`);

  if (violations.length > 0) {
    throw new Error(`PAPER_ONLY_GUARD_BLOCKED: Refusing to start with non-paper flag(s): ${violations.join(', ')}`);
  }

  return {
    paperOnly: true,
    liveTrading: false,
    motilalLiveEnabled: false,
    deltaLiveEnabled: false
  };
}

function parseSymbolList(raw, fallback) {
  if (!raw || !String(raw).trim()) return [...fallback];
  const parsed = String(raw)
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : [...fallback];
}

function getMarketSessionStatus(nowMs = Date.now(), holidays = NSE_HOLIDAYS_2026) {
  const clk = getIstClock(nowMs);
  const dayInfo = isNseTradingDay(nowMs, holidays);

  let indiaState = 'CLOSED_OFF_HOURS';
  let indiaOpen = false;
  if (!dayInfo.tradingDay) {
    indiaState = dayInfo.reason === 'WEEKEND' ? 'CLOSED_WEEKEND' : 'CLOSED_NSE_HOLIDAY';
  } else if (clk.totalMinutes < NSE_OPEN_MINUTES_IST) {
    indiaState = 'CLOSED_PRE_OPEN';
  } else if (clk.totalMinutes > NSE_CLOSE_MINUTES_IST) {
    indiaState = 'CLOSED_AFTER_HOURS';
  } else {
    indiaState = 'OPEN_REGULAR';
    indiaOpen = true;
  }

  return {
    timestamp: new Date(nowMs).toISOString(),
    istDate: clk.istDate,
    istTime: clk.istTime,
    india: {
      isOpen: indiaOpen,
      state: indiaState,
      hoursIst: 'Mon-Fri 09:15-15:30 IST'
    },
    crypto: {
      isOpen: true,
      state: 'OPEN_24X7',
      provider: 'DELTA_EXCHANGE_INDIA_PUBLIC'
    }
  };
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

class Garuda24x7PaperRunner {
  constructor(options = {}) {
    this.env = options.env || process.env;
    // Fail closed immediately if any live trading flag is enabled.
    this.mode = assertPaperModeOnly(this.env);

    this.dataDir = options.dataDir || getDataDir();
    this.pollIntervalSeconds = Math.max(10, Number(options.pollIntervalSeconds || this.env.RUNNER_24X7_INTERVAL_SEC || 60));
    this.indiaSymbols = options.indiaSymbols || parseSymbolList(this.env.INDIA_WATCH_SYMBOLS, DEFAULT_INDIA_SYMBOLS);
    this.cryptoSymbols = options.cryptoSymbols || parseSymbolList(this.env.DELTA_CRYPTO_SYMBOLS, DEFAULT_CRYPTO_SYMBOLS);
    this.motilalUnit = String(options.motilalUnit || this.env.MOTILAL_LTP_UNIT || 'paise').toLowerCase() === 'rupees' ? 'rupees' : 'paise';
    this.deltaBaseUrl = (options.deltaBaseUrl || this.env.DELTA_BASE_URL || 'https://api.india.delta.exchange').replace(/\/+$/, '');
    this.holidays = options.holidays !== undefined ? options.holidays : NSE_HOLIDAYS_2026;
    this.pid = options.pid || process.pid;

    this.motilalAdapter = options.motilalAdapter !== undefined
      ? options.motilalAdapter
      : (hasMotilalConfig(this.env) ? new MotilalOswalBrokerAdapter() : null);

    this.deltaAdapter = options.deltaAdapter || new DeltaExchangeBrokerAdapter({
      baseUrl: this.deltaBaseUrl
    });

    this.lockPath = path.join(this.dataDir, 'runner-24x7.lock');
    this.healthPath = path.join(this.dataDir, 'runner-24x7-health.json');
    this.logPath = path.join(this.dataDir, 'logs', 'runner-24x7.jsonl');

    this.lockAcquired = false;
    this.isRunning = false;
    this.timer = null;
    this.cycleCount = 0;
  }

  acquireLock() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    try {
      const fd = fs.openSync(this.lockPath, 'wx');
      fs.writeFileSync(fd, JSON.stringify({ pid: this.pid, startedAt: new Date().toISOString() }), 'utf8');
      fs.closeSync(fd);
      this.lockAcquired = true;
      return { acquired: true, pid: this.pid, lockPath: this.lockPath };
    } catch (err) {
      if (err && err.code === 'EEXIST') {
        let existing = null;
        try {
          existing = JSON.parse(fs.readFileSync(this.lockPath, 'utf8'));
        } catch (_) {}
        const existingPid = existing && existing.pid;
        if (existingPid && isPidAlive(existingPid)) {
          return { acquired: false, reason: 'LOCK_HELD_BY_ACTIVE_RUNNER', existingPid };
        }
        try { fs.unlinkSync(this.lockPath); } catch (_) {}
        try {
          const fd2 = fs.openSync(this.lockPath, 'wx');
          fs.writeFileSync(fd2, JSON.stringify({ pid: this.pid, startedAt: new Date().toISOString() }), 'utf8');
          fs.closeSync(fd2);
          this.lockAcquired = true;
          return { acquired: true, pid: this.pid, lockPath: this.lockPath, recoveredStale: true };
        } catch (raceErr) {
          if (raceErr && raceErr.code === 'EEXIST') {
            let winnerPid = null;
            try { winnerPid = JSON.parse(fs.readFileSync(this.lockPath, 'utf8')).pid || null; } catch (_) {}
            return { acquired: false, reason: 'LOCK_HELD_BY_ACTIVE_RUNNER', existingPid: winnerPid };
          }
          throw raceErr;
        }
      }
      throw err;
    }
  }

  releaseLock() {
    if (!this.lockAcquired || !fs.existsSync(this.lockPath)) return false;
    try {
      const existing = JSON.parse(fs.readFileSync(this.lockPath, 'utf8'));
      if (existing && existing.pid === this.pid) {
        fs.unlinkSync(this.lockPath);
        this.lockAcquired = false;
        return true;
      }
    } catch (_) {}
    return false;
  }

  async pollIndiaQuotes(symbols = this.indiaSymbols) {
    if (!this.motilalAdapter) {
      return symbols.map((symbol) => ({
        symbol,
        ok: false,
        price: null,
        dataSource: 'MOTILAL_NOT_CONFIGURED',
        isBrokerLive: false,
        syntheticFallback: false,
        error: 'MISSING_MOTILAL_CONFIG'
      }));
    }

    const results = [];
    let authFailedError = null;
    for (const symbol of symbols) {
      if (authFailedError) {
        results.push({
          symbol,
          ok: false,
          price: null,
          dataSource: 'MOTILAL_AUTH_REQUIRED',
          isBrokerLive: false,
          syntheticFallback: false,
          error: authFailedError
        });
        continue;
      }
      try {
        const res = await fetchMotilalQuote(symbol, {
          adapter: this.motilalAdapter,
          ensureAuth: true,
          unit: this.motilalUnit,
          env: this.env
        });
        if (res.ok) {
          results.push({
            symbol,
            ok: true,
            price: res.price,
            rawLtp: res.rawLtp,
            unit: res.unit,
            exchange: res.exchange,
            token: res.token,
            dataSource: res.dataSource,
            isBrokerLive: true,
            syntheticFallback: false
          });
        } else {
          if (res.dataSource === 'MOTILAL_AUTH_REQUIRED') {
            authFailedError = res.error || 'MOTILAL_AUTH_REQUIRED';
          }
          results.push({
            symbol,
            ok: false,
            price: null,
            dataSource: res.dataSource || 'MOTILAL_ERROR',
            isBrokerLive: false,
            syntheticFallback: false,
            error: res.error || 'MOTILAL_QUOTE_FAILED'
          });
        }
      } catch (err) {
        results.push({
          symbol,
          ok: false,
          price: null,
          dataSource: 'MOTILAL_ERROR',
          isBrokerLive: false,
          syntheticFallback: false,
          error: err && err.message ? err.message : String(err)
        });
      }
    }
    return results;
  }

  async pollCryptoQuotes(symbols = this.cryptoSymbols) {
    const results = [];
    for (const symbol of symbols) {
      try {
        const quote = await this.deltaAdapter.getQuote(symbol);
        const ltp = Number(quote && quote.ltp);
        if (!Number.isFinite(ltp) || ltp <= 0) {
          results.push({
            symbol,
            ok: false,
            ltp: null,
            markPrice: null,
            spotPrice: null,
            dataSource: 'DELTA_EXCHANGE_INDIA_PUBLIC',
            status: 'UNAVAILABLE',
            syntheticFallback: false,
            error: 'INVALID_OR_NON_POSITIVE_LTP'
          });
          continue;
        }
        results.push({
          symbol: quote.symbol || symbol,
          ok: true,
          ltp,
          markPrice: Number.isFinite(Number(quote.markPrice)) ? Number(quote.markPrice) : null,
          spotPrice: Number.isFinite(Number(quote.spotPrice)) ? Number(quote.spotPrice) : null,
          dataSource: 'DELTA_EXCHANGE_INDIA_PUBLIC',
          status: 'LIVE',
          syntheticFallback: false
        });
      } catch (err) {
        results.push({
          symbol,
          ok: false,
          ltp: null,
          markPrice: null,
          spotPrice: null,
          dataSource: 'DELTA_EXCHANGE_INDIA_PUBLIC',
          status: 'UNAVAILABLE',
          syntheticFallback: false,
          error: err && err.message ? err.message : String(err)
        });
      }
    }
    return results;
  }

  writeHealthAndLog(summary) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(path.dirname(this.logPath), { recursive: true });

    const tmp = `${this.healthPath}.${this.pid}.${Date.now()}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(summary, null, 2), 'utf8');
      fs.renameSync(tmp, this.healthPath);
    } catch (err) {
      try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
      throw err;
    }

    fs.appendFileSync(this.logPath, `${JSON.stringify(summary)}\n`, 'utf8');
  }

  async runCycle({ nowMs = Date.now(), forceIndiaQuote = false, persist = true } = {}) {
    // Re-check paper guard every cycle in case env mutated at runtime.
    assertPaperModeOnly(this.env);

    this.cycleCount += 1;
    const session = getMarketSessionStatus(nowMs, this.holidays);

    let indiaQuotes = [];
    let indiaStatus = session.india.state;
    if (session.india.isOpen || forceIndiaQuote) {
      indiaQuotes = await this.pollIndiaQuotes(this.indiaSymbols);
      const okCount = indiaQuotes.filter((q) => q.ok).length;
      if (session.india.isOpen) {
        indiaStatus = okCount > 0 ? 'LIVE_NSE_OPEN' : 'UNAVAILABLE_FAIL_CLOSED';
      } else {
        indiaStatus = okCount > 0
          ? `${session.india.state}_FORCED_PROBE_OK`
          : `${session.india.state}_FORCED_PROBE_UNAVAILABLE`;
      }
    } else {
      indiaStatus = `${session.india.state}_SKIPPED`;
    }

    const cryptoQuotes = await this.pollCryptoQuotes(this.cryptoSymbols);
    const cryptoOkCount = cryptoQuotes.filter((q) => q.ok).length;
    const cryptoStatus = cryptoOkCount === cryptoQuotes.length
      ? 'LIVE_24X7_OK'
      : (cryptoOkCount > 0 ? 'PARTIAL_24X7' : 'UNAVAILABLE_FAIL_CLOSED');

    const summary = {
      cycle: this.cycleCount,
      timestamp: session.timestamp,
      istDate: session.istDate,
      istTime: session.istTime,
      mode: this.mode,
      session,
      india: {
        status: indiaStatus,
        isOpen: session.india.isOpen,
        forcedProbe: Boolean(forceIndiaQuote && !session.india.isOpen),
        unit: this.motilalUnit,
        okCount: indiaQuotes.filter((q) => q.ok).length,
        totalRequested: session.india.isOpen || forceIndiaQuote ? this.indiaSymbols.length : 0,
        quotes: indiaQuotes
      },
      crypto: {
        status: cryptoStatus,
        baseUrl: this.deltaBaseUrl,
        okCount: cryptoOkCount,
        totalRequested: this.cryptoSymbols.length,
        syntheticBarsUsed: false,
        quotes: cryptoQuotes
      }
    };

    if (persist) {
      this.writeHealthAndLog(summary);
    }

    return summary;
  }

  start({ forceIndiaQuote = false } = {}) {
    if (this.isRunning) return;
    this.isRunning = true;
    console.log(`[GARUDA-24X7-PAPER] Starting daemon (interval=${this.pollIntervalSeconds}s, paperOnly=true, unit=${this.motilalUnit}, delta=${this.deltaBaseUrl})`);

    const loop = async () => {
      if (!this.isRunning) return;
      try {
        const res = await this.runCycle({ forceIndiaQuote });
        console.log(
          `[GARUDA-24X7-PAPER] Cycle #${res.cycle} | ${res.istDate} ${res.istTime} | ` +
          `India=${res.india.status} (${res.india.okCount}/${res.india.totalRequested}) | ` +
          `Crypto=${res.crypto.status} (${res.crypto.okCount}/${res.crypto.totalRequested})`
        );
      } catch (err) {
        console.error('[GARUDA-24X7-PAPER] Cycle error:', err && err.message ? err.message : err);
      }
      if (this.isRunning) {
        this.timer = setTimeout(loop, this.pollIntervalSeconds * 1000);
      }
    };

    loop();
  }

  stop() {
    this.isRunning = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.releaseLock();
    console.log('[GARUDA-24X7-PAPER] Stopped cleanly.');
  }
}

async function main() {
  const args = process.argv.slice(2);
  const isOnce = args.includes('--once');
  const forceIndia = args.includes('--force-india');
  let interval = Number(process.env.RUNNER_24X7_INTERVAL_SEC || 60);
  const intIdx = args.indexOf('--interval');
  if (intIdx !== -1 && args[intIdx + 1]) {
    interval = parseInt(args[intIdx + 1], 10) || 60;
  }

  const runner = new Garuda24x7PaperRunner({ pollIntervalSeconds: interval });

  if (isOnce) {
    const summary = await runner.runCycle({ forceIndiaQuote: forceIndia, persist: true });
    console.log(JSON.stringify(summary, null, 2));
    const indiaFailed = summary.india.totalRequested > 0 && summary.india.okCount === 0;
    const cryptoFailed = summary.crypto.totalRequested > 0 && summary.crypto.okCount === 0;
    process.exit(indiaFailed || cryptoFailed ? 1 : 0);
  }

  const lock = runner.acquireLock();
  if (!lock.acquired) {
    console.error('[GARUDA-24X7-PAPER] Exiting: lock held by active runner:', lock);
    process.exit(1);
  }

  const cleanup = () => {
    runner.stop();
    process.exit(0);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  runner.start({ forceIndiaQuote: false });
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[GARUDA-24X7-PAPER] Fatal:', err && err.message ? err.message : err);
    process.exit(1);
  });
}

module.exports = {
  Garuda24x7PaperRunner,
  DEFAULT_INDIA_SYMBOLS,
  DEFAULT_CRYPTO_SYMBOLS,
  assertPaperModeOnly,
  parseSymbolList,
  getMarketSessionStatus
};
