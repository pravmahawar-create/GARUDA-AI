/**
 * 🦅 GARUDA QUANT — GQ-COPILOT-001/002 Configuration & Safety Constants
 * Paper-only intraday copilot. LIVE_TRADING is permanently false here.
 */

const fs = require('fs');
const path = require('path');

function getDataDir(overrideDir) {
  return overrideDir || process.env.GQ_DATA_DIR || process.env.DATA_DIR || path.join(__dirname, '..', '..', '..', '..', 'data');
}

function getDefaultLogPath(dataDirOverride) {
  return path.join(getDataDir(dataDirOverride), 'logs', 'telegram_sent.jsonl');
}

const INTRADAY_SETUP_STATUS = Object.freeze({
  ORB_BREAKOUT: 'NEGATIVE_60D',
  PIVOT_R1_S1: 'NEGATIVE_60D',
  PIVOT_R1_REVERSAL: 'NEGATIVE_60D',
  PIVOT_S1_REVERSAL: 'NEGATIVE_60D',
  VWAP_PULLBACK: 'NEGATIVE_60D'
});

function canEnableIntradaySetup({ setupType, newPreregistrationDocPath, freshForwardClosedCount = 0 } = {}) {
  const status = INTRADAY_SETUP_STATUS[setupType];
  if (status !== 'NEGATIVE_60D') return { allowed: true, status: status || 'ACTIVE' };
  const hasNewDoc = Boolean(
    newPreregistrationDocPath &&
    !String(newPreregistrationDocPath).endsWith('preregistration-GQ-INTRADAY-001.md') &&
    fs.existsSync(newPreregistrationDocPath)
  );
  const hasFreshData = Number(freshForwardClosedCount) >= 30;
  if (hasNewDoc && hasFreshData) {
    return { allowed: true, status: 'RE_ENABLED_WITH_NEW_PREREG' };
  }
  return {
    allowed: false,
    status: 'NEGATIVE_60D',
    reason: 'NEGATIVE_60D_LOCKED_REQUIRES_NEW_PREREG_AND_FRESH_DATA'
  };
}

const DEFAULT_CONFIG = Object.freeze({
  missionId: 'GQ-INTRADAY-DIAGNOSE-001',
  copilotMode: 'INFO_ONLY',
  liveTrading: false,
  optionsPolicy: 'NO_TRADE',
  virtualCapitalINR: Number(process.env.GQ_COPILOT_VIRTUAL_CAPITAL_INR || 20000),
  maxLossPerTradeINR: Number(process.env.GQ_COPILOT_MAX_LOSS_PER_TRADE_INR || 100),
  maxDailyLossINR: Number(process.env.GQ_COPILOT_MAX_DAILY_LOSS_INR || 200),
  maxTradesPerDay: 2,
  maxAlertsPerDay: 4,
  maxConsecutiveLosses: 2,
  intradayStartMinutesIst: 9 * 60 + 15,
  copilotScanStartMinutesIst: 9 * 60 + 20,
  intradayCutoffMinutesIst: 14 * 60 + 45,
  squareOffMinutesIst: 15 * 60 + 15,
  scalpMaxTickAgeMin: 2,
  swingMaxTickAgeMin: 10,
  minHitRateSample: 30,
  defaultLogPath: getDefaultLogPath()
});

const NSE_HOLIDAYS_2026 = new Set([
  '2026-01-26',
  '2026-03-03',
  '2026-03-26',
  '2026-03-31',
  '2026-04-03',
  '2026-04-14',
  '2026-05-01',
  '2026-05-28',
  '2026-06-26',
  '2026-09-14',
  '2026-10-02',
  '2026-10-20',
  '2026-11-10',
  '2026-11-24',
  '2026-12-25'
]);

const FORBIDDEN_PROMISE_PATTERNS = [
  /\bguarantee[d]?\b/gi,
  /\bpakka\s+profit\b/gi,
  /\bsure\s+shot\b/gi,
  /\b100%\s*(?:profit|win|sure)\b/gi,
  /\bprobabilit(?:y|ies)\b/gi,
  /\bwin\s*rate\s*guaranteed\b/gi
];

function containsPromiseWords(text) {
  const s = String(text || '');
  return FORBIDDEN_PROMISE_PATTERNS.some((re) => {
    re.lastIndex = 0;
    return re.test(s);
  });
}

function getIstClock(dateInput = new Date()) {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const utcMs = d.getTime();
  const istOffsetMs = 330 * 60 * 1000;
  const istDateObj = new Date(utcMs + istOffsetMs);
  const year = istDateObj.getUTCFullYear();
  const month = String(istDateObj.getUTCMonth() + 1).padStart(2, '0');
  const day = String(istDateObj.getUTCDate()).padStart(2, '0');
  const hours = istDateObj.getUTCHours();
  const minutes = istDateObj.getUTCMinutes();
  const weekday = istDateObj.getUTCDay(); // 0=Sun, 6=Sat
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  return {
    istDate: `${year}-${month}-${day}`,
    istTime: `${hh}:${mm} IST`,
    hhmm: `${hh}:${mm}`,
    hours,
    minutes,
    weekday,
    totalMinutes: hours * 60 + minutes
  };
}

function isNseTradingDay(dateInput = new Date(), holidaysSet = NSE_HOLIDAYS_2026) {
  const clk = getIstClock(dateInput);
  if (clk.weekday === 0 || clk.weekday === 6) {
    return { tradingDay: false, reason: 'WEEKEND', istDate: clk.istDate };
  }
  if (holidaysSet && holidaysSet.has(clk.istDate)) {
    return { tradingDay: false, reason: 'NSE_HOLIDAY', istDate: clk.istDate };
  }
  return { tradingDay: true, reason: 'MARKET_DAY', istDate: clk.istDate };
}

const INTRADAY_AGENT_EXECUTION_CONFIG = Object.freeze({
  missionId: 'GQ-INTRADAY-002',
  intradayAgentsEnabled: String(process.env.GQ_INTRADAY_AGENTS_ENABLED || 'true').toLowerCase() !== 'false',
  supportedTimeframes: ['3m', '5m'],
  maxTradesPerDay: 3,
  minConfidenceThreshold: 75,
  preregistrationDoc: 'docs/preregistration-GQ-INTRADAY-002.md'
});

function isIntradayAgentActive() {
  return INTRADAY_AGENT_EXECUTION_CONFIG.intradayAgentsEnabled;
}

module.exports = {
  DEFAULT_CONFIG,
  INTRADAY_SETUP_STATUS,
  INTRADAY_AGENT_EXECUTION_CONFIG,
  isIntradayAgentActive,
  canEnableIntradaySetup,
  NSE_HOLIDAYS_2026,
  FORBIDDEN_PROMISE_PATTERNS,
  getDataDir,
  getDefaultLogPath,
  containsPromiseWords,
  getIstClock,
  isNseTradingDay
};
