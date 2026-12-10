/**
 * 🦅 GARUDA QUANT — GQ-COPILOT-001 Configuration & Safety Constants
 * Paper-only intraday copilot. LIVE_TRADING is permanently false here.
 */

const path = require('path');

const DEFAULT_CONFIG = Object.freeze({
  missionId: 'GQ-COPILOT-001',
  liveTrading: false,
  optionsPolicy: 'NO_TRADE',
  virtualCapitalINR: Number(process.env.GQ_COPILOT_VIRTUAL_CAPITAL_INR || 20000),
  maxDailyLossINR: Number(process.env.GQ_COPILOT_MAX_DAILY_LOSS_INR || 1000),
  maxTradesPerDay: 2,
  maxConsecutiveLosses: 2,
  intradayStartMinutesIst: 9 * 60 + 15,
  intradayCutoffMinutesIst: 14 * 60 + 45,
  squareOffMinutesIst: 15 * 60 + 15,
  scalpMaxTickAgeMin: 2,
  swingMaxTickAgeMin: 10,
  minHitRateSample: 30,
  defaultLogPath: path.join(__dirname, '..', '..', '..', '..', 'data', 'logs', 'telegram_sent.jsonl')
});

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
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  return {
    istDate: `${year}-${month}-${day}`,
    istTime: `${hh}:${mm} IST`,
    hours,
    minutes,
    totalMinutes: hours * 60 + minutes
  };
}

module.exports = {
  DEFAULT_CONFIG,
  FORBIDDEN_PROMISE_PATTERNS,
  containsPromiseWords,
  getIstClock
};
