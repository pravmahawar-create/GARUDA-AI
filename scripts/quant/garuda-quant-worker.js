/**
 * 🦅 GARUDA QUANT — GQ-CLOUD-WORKER-001 / GQ-WORKER-HARDEN-001 Headless Cloud Worker
 * Self-schedules in Asia/Kolkata timezone (independent of OS timezone or Windows schtasks).
 * SEND-ONLY Telegram (no getUpdates/polling).
 * Single-writer lock (DATA_DIR/worker.lock) + disk checkpoint (DATA_DIR/worker-checkpoint.json).
 * PAPER ONLY (LIVE_TRADING=false, OPTIONS=NO_TRADE).
 */

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { getDataDir, getDefaultLogPath, getIstClock, isNseTradingDay } = require('../../src/services/alphaQuant/copilot/gqCopilotConfig');
const { fetchGatedMarketData, defaultYahooFetcher } = require('../../src/services/alphaQuant/copilot/feedGate');
const { runCopilotCycle, generateDailyScoreboard } = require('../../src/services/alphaQuant/copilot/copilotService');
const { getMergedAlerts } = require('../../src/services/alphaQuant/copilot/alertLedger');
const { backupDataDir } = require('../../src/services/alphaQuant/copilot/dataDirManager');

const SMOKE_SYMBOLS = ['^NSEI', '^NSEBANK', 'ICICIBANK.NS', 'RELIANCE.NS', 'HDFCBANK.NS'];

async function defaultSendOwnerTelegram(text) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_FOUNDER_CHAT_ID;
  if (!token || !chatId) return { sent: false, reason: 'TELEGRAM_OWNER_CREDENTIALS_MISSING' };
  const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text })
  });
  const json = await res.json().catch(() => ({}));
  return { sent: Boolean(json && json.ok), messageId: json && json.result ? json.result.message_id : null, response: json };
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

class QuantCloudWorker {
  constructor({
    dataDir = getDataDir(),
    fetcher = defaultYahooFetcher,
    sendTelegram = defaultSendOwnerTelegram,
    holidays = undefined,
    dryRunCopilot = false,
    pid = process.pid
  } = {}) {
    this.dataDir = dataDir;
    this.fetcher = fetcher;
    this.sendTelegram = sendTelegram;
    this.holidays = holidays;
    this.dryRunCopilot = dryRunCopilot;
    this.pid = pid;
    this.feedBlocked = false;
    this.healthPath = path.join(this.dataDir, 'worker-health.json');
    this.checkpointPath = path.join(this.dataDir, 'worker-checkpoint.json');
    this.lockPath = path.join(this.dataDir, 'worker.lock');
    this.lockAcquired = false;
    this.stateByDate = new Map();
    this.loadCheckpoint();
  }

  loadCheckpoint() {
    if (!fs.existsSync(this.checkpointPath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.checkpointPath, 'utf8'));
      if (raw && raw.stateByDate && typeof raw.stateByDate === 'object') {
        for (const [dt, val] of Object.entries(raw.stateByDate)) {
          this.stateByDate.set(dt, val);
        }
      }
      if (typeof raw.feedBlocked === 'boolean') {
        this.feedBlocked = raw.feedBlocked;
      }
    } catch (_) {}
  }

  saveCheckpoint(nowMs = Date.now()) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const obj = {};
    for (const [dt, val] of this.stateByDate.entries()) {
      obj[dt] = val;
    }
    const payload = {
      updatedAt: new Date(nowMs).toISOString(),
      feedBlocked: this.feedBlocked,
      stateByDate: obj
    };
    const tmp = `${this.checkpointPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmp, this.checkpointPath);
  }

  async acquireLock() {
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
          await this.sendTelegram(`⚠️ Single-Writer Guard: Doosra GARUDA worker start block kiya gaya (PID ${existingPid} already active).`);
          return { acquired: false, reason: 'LOCK_HELD_BY_ACTIVE_WORKER', existingPid };
        }
        // Stale lock recovery
        try { fs.unlinkSync(this.lockPath); } catch (_) {}
        const fd2 = fs.openSync(this.lockPath, 'wx');
        fs.writeFileSync(fd2, JSON.stringify({ pid: this.pid, startedAt: new Date().toISOString() }), 'utf8');
        fs.closeSync(fd2);
        this.lockAcquired = true;
        return { acquired: true, pid: this.pid, lockPath: this.lockPath, recoveredStale: true };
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

  getDayState(istDate) {
    if (!this.stateByDate.has(istDate)) {
      this.stateByDate.set(istDate, {
        heartbeat0910: false,
        lastSmokeMin: null,
        lastCopilotMin: null,
        alertsCountToday: 0,
        scanner1600: false,
        archiver1610: false,
        missedGuard1705: false
      });
    }
    return this.stateByDate.get(istDate);
  }

  writeHealth(nowMs = Date.now(), extra = {}) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const clk = getIstClock(nowMs);
    const payload = {
      pid: this.pid,
      liveTrading: false,
      istDate: clk.istDate,
      istTime: clk.istTime,
      lastHeartbeatMs: nowMs,
      lastHeartbeatIso: new Date(nowMs).toISOString(),
      feedBlocked: this.feedBlocked,
      ...extra
    };
    fs.writeFileSync(this.healthPath, JSON.stringify(payload, null, 2), 'utf8');
    return payload;
  }

  async runYahooSmokeCheck(nowMs = Date.now()) {
    const results = [];
    let blockedError = null;
    for (const sym of SMOKE_SYMBOLS) {
      try {
        const { feed, gate } = await fetchGatedMarketData(sym, {
          mode: 'SCALP',
          interval: '1m',
          range: '1d',
          nowMs,
          fetcher: this.fetcher
        });
        results.push({ symbol: sym, price: feed.price, lastTickAgeMin: gate.lastTickAgeMin, allowed: gate.allowed });
      } catch (err) {
        const msg = String(err && err.message ? err.message : err);
        results.push({ symbol: sym, price: null, allowed: false, error: msg });
        if (/429|blocked|forbidden|403/i.test(msg)) {
          blockedError = msg;
        }
      }
    }

    if (blockedError) {
      this.feedBlocked = true;
      await this.sendTelegram(`🚨 Data feed blocked (${blockedError}). Scalp alerts band kar diye gaye hain.`);
    } else {
      this.feedBlocked = false;
    }

    return { feedBlocked: this.feedBlocked, results };
  }

  async tick(nowMs = Date.now()) {
    const clk = getIstClock(nowMs);
    const dayCheck = isNseTradingDay(nowMs, this.holidays);
    this.writeHealth(nowMs, { tradingDay: dayCheck.tradingDay, dayReason: dayCheck.reason });

    if (!dayCheck.tradingDay) {
      return { skipped: true, reason: dayCheck.reason, istDate: clk.istDate, istTime: clk.istTime };
    }

    const st = this.getDayState(clk.istDate);
    const actions = [];

    // 1. 09:10 IST Heartbeat
    if (clk.totalMinutes >= 9 * 60 + 10 && !st.heartbeat0910) {
      st.heartbeat0910 = true;
      await this.sendTelegram('Worker zinda hai, aaj ka session shuru.');
      actions.push('HEARTBEAT_0910');
    }

    // 2. 09:14 IST+ Smoke Probe (30 min interval)
    if (clk.totalMinutes >= 9 * 60 + 14 && clk.totalMinutes <= 15 * 60 + 30) {
      if (st.lastSmokeMin === null || clk.totalMinutes - st.lastSmokeMin >= 30) {
        st.lastSmokeMin = clk.totalMinutes;
        const smoke = await this.runYahooSmokeCheck(nowMs);
        actions.push(`SMOKE_PROBE(blocked=${smoke.feedBlocked})`);
      }
    }

    // 3. 09:20–14:45 IST Copilot Scan (5 min interval)
    if (clk.totalMinutes >= 9 * 60 + 20 && clk.totalMinutes <= 14 * 60 + 45) {
      if (st.lastCopilotMin === null || clk.totalMinutes - st.lastCopilotMin >= 5) {
        st.lastCopilotMin = clk.totalMinutes;
        await runCopilotCycle({
          dryRun: this.dryRunCopilot,
          nowMs,
          dataDir: this.dataDir,
          fetcher: this.fetcher,
          telegramSender: (txt) => this.sendTelegram(txt),
          feedBlocked: this.feedBlocked
        });
        const allAlerts = getMergedAlerts(getDefaultLogPath(this.dataDir));
        st.alertsCountToday = allAlerts.filter((a) => a.istDate === clk.istDate).length;
        actions.push('COPILOT_CYCLE');
      }
    }

    // 4. 16:00 IST Paper Scanner + Daily Scoreboard
    if (clk.totalMinutes >= 16 * 60 && !st.scanner1600) {
      st.scanner1600 = true;
      const scoreboard = await generateDailyScoreboard({ dataDir: this.dataDir, nowMs, fetcher: this.fetcher });
      await this.sendTelegram(scoreboard.summaryText);
      actions.push('SCANNER_SCOREBOARD_1600');
    }

    // 5. 16:10 IST Archiver & Backup (keep 14)
    if (clk.totalMinutes >= 16 * 60 + 10 && !st.archiver1610) {
      st.archiver1610 = true;
      const backup = backupDataDir(this.dataDir, path.join(this.dataDir, 'backups'), 14, nowMs);
      actions.push(`BACKUP_1610(${path.basename(backup.archivePath)})`);
    }

    // 6. 17:05 IST Missed-Run Guard
    if (clk.totalMinutes >= 17 * 60 + 5 && !st.missedGuard1705) {
      st.missedGuard1705 = true;
      const missed = [];
      if (!st.heartbeat0910) missed.push('09:10 Heartbeat');
      if (st.lastSmokeMin === null) missed.push('09:14 Smoke Probe');
      if (st.lastCopilotMin === null) missed.push('09:20-14:45 Copilot Scan');
      if (!st.scanner1600) missed.push('16:00 Paper Scanner');
      if (!st.archiver1610) missed.push('16:10 Archiver Backup');
      if (missed.length) {
        await this.sendTelegram(`⚠️ Missed-Run Guard (${clk.istDate}): ${missed.join(', ')} miss hua hai!`);
        actions.push(`MISSED_GUARD_ALERT(${missed.length})`);
      } else {
        actions.push('MISSED_GUARD_OK');
      }
    }

    this.saveCheckpoint(nowMs);
    this.writeHealth(nowMs, { tradingDay: true, actionsLastTick: actions, alertsCountToday: st.alertsCountToday });
    return { skipped: false, istDate: clk.istDate, istTime: clk.istTime, actions };
  }
}

async function main() {
  const worker = new QuantCloudWorker();
  const lockRes = await worker.acquireLock();
  if (!lockRes.acquired) {
    console.error('[GQ-CLOUD-WORKER] Exiting: duplicate worker lock active:', lockRes);
    process.exit(1);
  }

  const cleanup = () => {
    worker.releaseLock();
    process.exit(0);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);

  console.log(`[GQ-CLOUD-WORKER] Starting headless worker (DATA_DIR=${worker.dataDir}, LIVE_TRADING=false)`);
  const smoke = await worker.runYahooSmokeCheck(Date.now());
  console.log('[GQ-CLOUD-WORKER] Startup Yahoo Smoke:', JSON.stringify(smoke));
  await worker.tick(Date.now());
  setInterval(() => {
    worker.tick(Date.now()).catch((err) => {
      console.error('[GQ-CLOUD-WORKER] Tick error:', err.message);
    });
  }, 60 * 1000);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[GQ-CLOUD-WORKER] Fatal:', err);
    process.exit(1);
  });
}

module.exports = { QuantCloudWorker, SMOKE_SYMBOLS, defaultSendOwnerTelegram };
