const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const { DEFAULT_CONFIG, INTRADAY_SETUP_STATUS, canEnableIntradaySetup } = require('./gqCopilotConfig');
const { evaluatePreRegisteredSetups } = require('./setupEngine');
const { createPinAuthenticator, constantTimeCompare } = require('./copilotAuth');
const { appendAlert, verifyHashChain } = require('./alertLedger');
const { runCopilotCycle, runInfoOnlyBriefing, generateDailyScoreboard } = require('./copilotService');
const { migrateHashChainFiles, backupDataDir, restoreDataDirBackup } = require('./dataDirManager');
const { QuantCloudWorker } = require('../../../../scripts/quant/garuda-quant-worker');

function istMs(dateStr, hh, mm) {
  return Date.parse(`${dateStr}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00+05:30`);
}

function buildVwapPullbackBars(dateStr = '2026-12-10') {
  const prev = '2026-12-09';
  return [
    { timeMs: istMs(prev, 9, 15), open: 1000, high: 1020, low: 990, close: 1005, volume: 1000 },
    { timeMs: istMs(prev, 15, 10), open: 1005, high: 1015, low: 995, close: 1010, volume: 1000 },
    { timeMs: istMs(dateStr, 9, 15), open: 1010, high: 1012, low: 1008, close: 1011, volume: 1000 },
    { timeMs: istMs(dateStr, 9, 20), open: 1011, high: 1014, low: 1009, close: 1013, volume: 1000 },
    { timeMs: istMs(dateStr, 9, 25), open: 1013, high: 1016, low: 1011, close: 1015, volume: 1000 },
    // Prior bar closed above VWAP (~1012); current bar dips <= VWAP and closes > VWAP bullish
    { timeMs: istMs(dateStr, 9, 30), open: 1012, high: 1015, low: 1010, close: 1014, volume: 1500 }
  ];
}

describe('GQ-COPILOT-002 & GQ-CLOUD-WORKER-001', () => {
  it('disables VWAP setup on index (^NSEI, ^NSEBANK) and allows on stocks', () => {
    const bars = buildVwapPullbackBars('2026-12-10');
    const nowMs = istMs('2026-12-10', 9, 35);
    const idxRes = evaluatePreRegisteredSetups({ symbol: '^NSEI', bars, nowMs });
    assert.equal(idxRes.setups.some((s) => s.setupType === 'VWAP_PULLBACK'), false);

    const bankIdxRes = evaluatePreRegisteredSetups({ symbol: '^NSEBANK', bars, nowMs });
    assert.equal(bankIdxRes.setups.some((s) => s.setupType === 'VWAP_PULLBACK'), false);

    const stkRes = evaluatePreRegisteredSetups({ symbol: 'ICICIBANK.NS', bars, nowMs });
    assert.equal(stkRes.setups.some((s) => s.setupType === 'VWAP_PULLBACK'), true);
  });

  it('enforces config caps (virtualCapital 20000, maxLossPerTrade 100, maxDailyLoss 200, maxAlerts 4)', () => {
    assert.equal(DEFAULT_CONFIG.virtualCapitalINR, 20000);
    assert.equal(DEFAULT_CONFIG.maxLossPerTradeINR, 100);
    assert.equal(DEFAULT_CONFIG.maxDailyLossINR, 200);
    assert.equal(DEFAULT_CONFIG.maxAlertsPerDay, 4);
    assert.equal(DEFAULT_CONFIG.liveTrading, false);
    assert.equal(DEFAULT_CONFIG.optionsPolicy, 'NO_TRADE');
  });

  it('enforces constant-time PIN auth from env and 15-min lockout after 5 wrong attempts', () => {
    let clock = 1_000_000;
    const auth = createPinAuthenticator({ getExpectedPin: () => '987654', nowFn: () => clock });
    assert.equal(constantTimeCompare('987654', '987654'), true);
    assert.equal(constantTimeCompare('987654', '111111'), false);

    for (let i = 0; i < 4; i++) {
      const r = auth.verifyPin('000000', 'client1');
      assert.equal(r.ok, false);
      assert.equal(r.status, 401);
    }
    const fifth = auth.verifyPin('000000', 'client1');
    assert.equal(fifth.ok, false);
    assert.equal(fifth.status, 429);
    assert.equal(fifth.error, 'AUTH_LOCKED_15_MIN');

    // Correct PIN still locked during 15-min window
    const duringLock = auth.verifyPin('987654', 'client1');
    assert.equal(duringLock.ok, false);
    assert.equal(duringLock.status, 429);

    // Unlocks after 15 minutes
    clock += 15 * 60 * 1000 + 1;
    const afterUnlock = auth.verifyPin('987654', 'client1');
    assert.equal(afterUnlock.ok, true);
    assert.equal(afterUnlock.status, 200);
  });

  it('defaults to INFO_ONLY mode, blocks NEGATIVE_60D setups without new prereg + 30 forward trades, and emits R1-R3/S1-S3 briefing', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq002-cycle-'));
    const nowMs = istMs('2026-12-10', 9, 35);
    const bars = buildVwapPullbackBars('2026-12-10');
    let tgCalls = 0;

    assert.equal(DEFAULT_CONFIG.copilotMode, 'INFO_ONLY');
    assert.equal(INTRADAY_SETUP_STATUS.ORB_BREAKOUT, 'NEGATIVE_60D');
    assert.equal(INTRADAY_SETUP_STATUS.PIVOT_R1_S1, 'NEGATIVE_60D');
    assert.equal(INTRADAY_SETUP_STATUS.VWAP_PULLBACK, 'NEGATIVE_60D');

    // NEGATIVE_60D cannot be enabled without new prereg doc + >= 30 fresh forward trades
    const lockBlocked = canEnableIntradaySetup({ setupType: 'ORB_BREAKOUT', newPreregistrationDocPath: null, freshForwardClosedCount: 10 });
    assert.equal(lockBlocked.allowed, false);
    assert.equal(lockBlocked.reason, 'NEGATIVE_60D_LOCKED_REQUIRES_NEW_PREREG_AND_FRESH_DATA');

    const newPreregFile = path.join(tmpDir, 'preregistration-GQ-INTRADAY-002.md');
    fs.writeFileSync(newPreregFile, '# New Prereg\n', 'utf8');
    const lockAllowed = canEnableIntradaySetup({ setupType: 'ORB_BREAKOUT', newPreregistrationDocPath: newPreregFile, freshForwardClosedCount: 30 });
    assert.equal(lockAllowed.allowed, true);

    // Default runCopilotCycle is INFO_ONLY (no trade-idea alerts)
    const cycle = await runCopilotCycle({
      dryRun: true,
      symbols: ['ICICIBANK.NS'],
      nowMs,
      dataDir: tmpDir,
      fetcher: async (sym) => ({
        symbol: sym,
        price: 1014,
        prevClose: 1010,
        regularMarketTimeMs: nowMs - 10_000,
        bars
      }),
      telegramSender: async () => {
        tgCalls++;
        return { sent: true };
      }
    });

    assert.equal(tgCalls, 0);
    assert.equal(cycle.mode, 'INFO_ONLY');
    assert.equal(cycle.alerts.length, 0);
    assert.ok(cycle.text.includes('Market Regime:'));
    assert.ok(cycle.text.includes('R1 '));
    assert.ok(cycle.text.includes('R3 '));
    assert.ok(cycle.text.includes('S1 '));
    assert.ok(cycle.text.includes('S3 '));
    assert.ok(cycle.text.includes('aaj koi validated setup nahi'));
    assert.ok(cycle.text.includes('₹200'));

    // Even if mode='TRADE_IDEA' is forced, NEGATIVE_60D lock blocks ORB/Pivot/VWAP alerts
    const forced = await runCopilotCycle({
      mode: 'TRADE_IDEA',
      dryRun: true,
      symbols: ['ICICIBANK.NS'],
      nowMs,
      dataDir: tmpDir,
      fetcher: async (sym) => ({
        symbol: sym,
        price: 1014,
        prevClose: 1010,
        regularMarketTimeMs: nowMs - 10_000,
        bars
      })
    });
    assert.equal(forced.alerts.length, 0);

    const sb = await generateDailyScoreboard({
      dataDir: tmpDir,
      nowMs,
      fetcher: async () => ({ symbol: '^NSEI', price: 25880, prevClose: 25963.35 })
    });
    assert.equal(sb.alertsCount, 0);
    assert.equal(sb.hitRate.message, 'abhi data kam hai');
    assert.equal(sb.sameDayNiftyMove.points, -83.35);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('schedules worker in IST, skips weekends/holidays, sends heartbeat, missed-run alert, and handles 429 blocked feed', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-worker-'));
    const sent = [];
    const worker = new QuantCloudWorker({
      dataDir: tmpDir,
      dryRunCopilot: true,
      fetcher: async (sym) => ({
        symbol: sym,
        price: 1000,
        prevClose: 1000,
        regularMarketTimeMs: istMs('2026-12-10', 9, 14),
        bars: []
      }),
      sendTelegram: async (txt) => {
        sent.push(txt);
        return { sent: true };
      }
    });

    // Weekend skip (Saturday 2026-12-12)
    const sat = await worker.tick(istMs('2026-12-12', 10, 0));
    assert.equal(sat.skipped, true);
    assert.equal(sat.reason, 'WEEKEND');

    // NSE Holiday skip (2026-12-25)
    const hol = await worker.tick(istMs('2026-12-25', 10, 0));
    assert.equal(hol.skipped, true);
    assert.equal(hol.reason, 'NSE_HOLIDAY');

    // 09:10 IST Heartbeat on Thursday 2026-12-10
    const hb = await worker.tick(istMs('2026-12-10', 9, 10));
    assert.equal(hb.skipped, false);
    assert.ok(hb.actions.includes('HEARTBEAT_0910'));
    assert.ok(sent.some((m) => m.includes('Worker zinda hai, aaj ka session shuru.')));
    assert.equal(fs.existsSync(worker.healthPath), true);

    // Missed-run guard on a fresh day 2026-12-11 at 17:05 IST when earlier tasks didn't run
    const missed = await worker.tick(istMs('2026-12-11', 17, 5));
    assert.ok(missed.actions.some((a) => a.startsWith('MISSED_GUARD_ALERT')));
    assert.ok(sent.some((m) => m.includes('Missed-Run Guard')));

    // Yahoo HTTP 429 blocked handling
    const blockedWorker = new QuantCloudWorker({
      dataDir: tmpDir,
      fetcher: async () => {
        throw new Error('YAHOO_HTTP_429');
      },
      sendTelegram: async (txt) => {
        sent.push(txt);
        return { sent: true };
      }
    });
    const smoke = await blockedWorker.runYahooSmokeCheck(istMs('2026-12-10', 9, 14));
    assert.equal(smoke.feedBlocked, true);
    assert.ok(sent.some((m) => m.includes('Data feed blocked')));

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('migrates hash-chained files with verifyHashChain intact and creates/prunes compressed backups', () => {
    const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-src-'));
    const destDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-dest-'));
    const restoreDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-restore-'));

    const srcLog = path.join(srcDir, 'logs', 'telegram_sent.jsonl');
    appendAlert({
      symbol: 'ICICIBANK.NS',
      setupType: 'ORB_BREAKOUT',
      bias: 'LONG',
      entryPrice: 1665,
      entryZone: '1664-1666',
      sl: 1655,
      t1: 1675,
      t2: 1685,
      invalidation: 1655,
      validTillIst: '09:50 IST'
    }, { nowMs: istMs('2026-12-10', 9, 35), logPath: srcLog });

    const mig = migrateHashChainFiles(srcDir, destDir);
    assert.equal(mig.telegramChainVerification.valid, true);
    assert.equal(mig.telegramChainVerification.count, 1);

    // Create 16 backups -> keeps 14
    const backupDir = path.join(destDir, 'backups');
    let lastBackup;
    for (let i = 0; i < 16; i++) {
      lastBackup = backupDataDir(destDir, backupDir, 14, 1_700_000_000_000 + i * 1000);
    }
    assert.equal(lastBackup.retainedCount, 14);
    assert.equal(fs.readdirSync(backupDir).length, 14);

    // Restore latest backup
    const rest = restoreDataDirBackup(lastBackup.archivePath, restoreDir);
    assert.equal(rest.restored, true);
    assert.equal(verifyHashChain(path.join(restoreDir, 'logs', 'telegram_sent.jsonl')).valid, true);

    fs.rmSync(srcDir, { recursive: true, force: true });
    fs.rmSync(destDir, { recursive: true, force: true });
    fs.rmSync(restoreDir, { recursive: true, force: true });
  });

  it('persists checkpoint across mid-day restart (no duplicate scan, no false MISSED_RUN, hash chain intact)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-ckpt-'));
    const sent = [];
    const bars = buildVwapPullbackBars('2026-12-10');
    const tScan = istMs('2026-12-10', 9, 30);

    const w1 = new QuantCloudWorker({
      dataDir: tmpDir,
      dryRunCopilot: true,
      fetcher: async (sym) => ({
        symbol: sym,
        price: 1014,
        prevClose: 1010,
        regularMarketTimeMs: tScan - 10_000,
        bars
      }),
      sendTelegram: async (txt) => {
        sent.push(txt);
        return { sent: true };
      }
    });

    const tick1 = await w1.tick(tScan);
    assert.ok(tick1.actions.includes('HEARTBEAT_0910'));
    assert.ok(tick1.actions.includes('INFO_BRIEFING_0920'));
    assert.equal(fs.existsSync(w1.checkpointPath), true);
    const hbCountAfter1 = sent.filter((m) => m.includes('Worker zinda hai')).length;
    assert.equal(hbCountAfter1, 1);

    // Simulate mid-day crash/restart at 09:32 IST
    const w2 = new QuantCloudWorker({
      dataDir: tmpDir,
      dryRunCopilot: true,
      fetcher: async (sym) => ({
        symbol: sym,
        price: 1014,
        prevClose: 1010,
        regularMarketTimeMs: istMs('2026-12-10', 9, 32) - 10_000,
        bars
      }),
      sendTelegram: async (txt) => {
        sent.push(txt);
        return { sent: true };
      }
    });

    const tick2 = await w2.tick(istMs('2026-12-10', 9, 32));
    assert.equal(tick2.actions.includes('HEARTBEAT_0910'), false);
    assert.equal(tick2.actions.includes('INFO_BRIEFING_0920'), false);

    // Run 16:00, 16:10, and 17:05 on restarted worker -> NO false MISSED_RUN alert
    await w2.tick(istMs('2026-12-10', 16, 0));
    await w2.tick(istMs('2026-12-10', 16, 10));
    const tick1705 = await w2.tick(istMs('2026-12-10', 17, 5));
    assert.ok(tick1705.actions.includes('MISSED_GUARD_OK'));
    assert.equal(sent.some((m) => m.includes('Missed-Run Guard')), false);
    assert.equal(verifyHashChain(path.join(tmpDir, 'logs', 'telegram_sent.jsonl')).valid, true);

    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('enforces single-writer lock and alerts Telegram when a second worker attempts to start', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gq-lock-'));
    const alerts = [];

    const w1 = new QuantCloudWorker({
      dataDir: tmpDir,
      pid: process.pid,
      sendTelegram: async (txt) => { alerts.push(txt); return { sent: true }; }
    });
    const lock1 = await w1.acquireLock();
    assert.equal(lock1.acquired, true);

    const w2 = new QuantCloudWorker({
      dataDir: tmpDir,
      pid: process.pid + 99999,
      sendTelegram: async (txt) => { alerts.push(txt); return { sent: true }; }
    });
    const lock2 = await w2.acquireLock();
    assert.equal(lock2.acquired, false);
    assert.equal(lock2.reason, 'LOCK_HELD_BY_ACTIVE_WORKER');
    assert.ok(alerts.some((m) => m.includes('Single-Writer Guard')));

    assert.equal(w1.releaseLock(), true);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
