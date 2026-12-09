/**
 * 🦅 GARUDA QUANT — MISSED-RUN GUARD
 * Checks if a trading day (Mon-Fri, non-NSE-holiday) has a logged scanner run by 17:00 IST.
 * If missing, appends a `MISSED_RUN` record to data/aq003v2/missed-runs.log (idempotent per date).
 */

const fs = require('fs');
const path = require('path');
const { NSE_HOLIDAYS } = require('../../src/services/alphaQuant/dailyMarketAdvisor');

const DEFAULT_RUN_LOG = path.join(__dirname, '..', '..', 'data', 'aq003v2', 'scanner-runs.jsonl');
const DEFAULT_MISSED_LOG = path.join(__dirname, '..', '..', 'data', 'aq003v2', 'missed-runs.log');

function isTradingDay(dateKey, extraHolidays = []) {
  const d = new Date(`${dateKey}T00:00:00Z`);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  if (NSE_HOLIDAYS.has(dateKey) || extraHolidays.includes(dateKey)) return false;
  return true;
}

function readLoggedRunDates(runLogPath = DEFAULT_RUN_LOG) {
  const dates = new Set();
  if (!fs.existsSync(runLogPath)) return dates;
  const lines = fs.readFileSync(runLogPath, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
  for (const line of lines) {
    try {
      const rec = JSON.parse(line);
      if (rec.dateIst && rec.scanned === true) dates.add(rec.dateIst);
    } catch {
      // ignore
    }
  }
  return dates;
}

function readMissedRuns(missedLogPath = DEFAULT_MISSED_LOG) {
  const missed = new Map();
  if (!fs.existsSync(missedLogPath)) return missed;
  const lines = fs.readFileSync(missedLogPath, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
  for (const line of lines) {
    try {
      const rec = JSON.parse(line);
      if (rec.event === 'MISSED_RUN' && rec.dateIst) missed.set(rec.dateIst, rec);
    } catch {
      // ignore
    }
  }
  return missed;
}

function checkMissedRunForDate(options = {}) {
  const now = options.now || new Date();
  const ist = new Date(now.getTime() + 330 * 60000);
  const dateKey = options.dateKey || ist.toISOString().slice(0, 10);
  const totalMinutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();

  const runLogPath = options.runLogPath || DEFAULT_RUN_LOG;
  const missedLogPath = options.missedLogPath || DEFAULT_MISSED_LOG;
  const extraHolidays = options.extraHolidays || [];

  if (!isTradingDay(dateKey, extraHolidays)) {
    return { checked: true, dateKey, status: 'NON_TRADING_DAY', missedAdded: false };
  }

  // Only flag today as missed once IST >= 17:00 (1020 mins), or if checking a past date
  const todayIst = ist.toISOString().slice(0, 10);
  if (dateKey === todayIst && totalMinutes < 1020) {
    return { checked: true, dateKey, status: 'BEFORE_1700_IST', missedAdded: false };
  }

  const runDates = readLoggedRunDates(runLogPath);
  if (runDates.has(dateKey)) {
    return { checked: true, dateKey, status: 'RUN_PRESENT', missedAdded: false };
  }

  const existingMissed = readMissedRuns(missedLogPath);
  if (existingMissed.has(dateKey)) {
    return { checked: true, dateKey, status: 'ALREADY_LOGGED_MISSED', missedAdded: false };
  }

  const rec = {
    event: 'MISSED_RUN',
    dateIst: dateKey,
    reason: 'NO_POST_CLOSE_SCAN_BY_1700_IST',
    loggedAt: now.toISOString()
  };
  fs.mkdirSync(path.dirname(missedLogPath), { recursive: true });
  fs.appendFileSync(missedLogPath, JSON.stringify(rec) + '\n', 'utf8');
  return { checked: true, dateKey, status: 'MISSED_RUN_LOGGED', missedAdded: true, record: rec };
}

if (require.main === module) {
  console.log(JSON.stringify(checkMissedRunForDate(), null, 2));
}

module.exports = { checkMissedRunForDate, readMissedRuns, isTradingDay, DEFAULT_MISSED_LOG };
