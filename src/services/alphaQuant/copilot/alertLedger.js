/**
 * 🦅 GARUDA QUANT — GQ-COPILOT-001 Hash-Chained Alert & Outcome Ledger
 * Append-only SHA-256 hash-chained JSONL at data/logs/telegram_sent.jsonl.
 * Tracks ALERT events and OUTCOME events (SL / T1 / T2 / EXPIRY) with MIS costs.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DEFAULT_CONFIG, getDefaultLogPath, getIstClock } = require('./gqCopilotConfig');
const { computeIntradayMisCost } = require('../math/intradayCostModel');

const GENESIS_HASH = '0'.repeat(64);

function resolveLogPath(logPath) {
  return logPath || getDefaultLogPath();
}

function canonicalString(obj) {
  const keys = Object.keys(obj).sort();
  const sorted = {};
  for (const k of keys) sorted[k] = obj[k];
  return JSON.stringify(sorted);
}

function computeRecordHash(payloadWithoutHash, prevHash) {
  return crypto
    .createHash('sha256')
    .update(`${prevHash}|${canonicalString(payloadWithoutHash)}`)
    .digest('hex');
}

function readRawLedger(logPath = DEFAULT_CONFIG.defaultLogPath) {
  if (!fs.existsSync(logPath)) return [];
  const raw = fs.readFileSync(logPath, 'utf8').trim();
  if (!raw) return [];
  return raw.split(/\r?\n/).filter(Boolean).map((line, idx) => {
    try {
      return JSON.parse(line);
    } catch (err) {
      throw new Error(`CORRUPT_JSONL_LINE_${idx + 1}: ${err.message}`);
    }
  });
}

function appendHashChainedEvent(eventPayload, logPath = DEFAULT_CONFIG.defaultLogPath) {
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  const existing = readRawLedger(logPath);
  const last = existing.length ? existing[existing.length - 1] : null;
  const prevHash = last ? last.hash : GENESIS_HASH;
  const seq = existing.length + 1;
  const base = { ...eventPayload, seq, prevHash };
  const hash = computeRecordHash(base, prevHash);
  const fullRecord = { ...base, hash };
  fs.appendFileSync(logPath, `${JSON.stringify(fullRecord)}\n`, 'utf8');
  return fullRecord;
}

function verifyHashChain(logPath = DEFAULT_CONFIG.defaultLogPath) {
  if (!fs.existsSync(logPath)) {
    return { valid: true, count: 0, brokenIndex: null, reason: 'EMPTY_OR_NEW_LEDGER' };
  }
  const raw = fs.readFileSync(logPath, 'utf8').trim();
  if (!raw) return { valid: true, count: 0, brokenIndex: null, reason: 'EMPTY_LEDGER' };
  const lines = raw.split(/\r?\n/).filter(Boolean);
  let expectedPrev = GENESIS_HASH;
  for (let i = 0; i < lines.length; i++) {
    let rec;
    try {
      rec = JSON.parse(lines[i]);
    } catch (e) {
      return { valid: false, count: lines.length, brokenIndex: i, reason: `JSON_PARSE_ERROR_LINE_${i + 1}` };
    }
    if (rec.prevHash !== expectedPrev) {
      return { valid: false, count: lines.length, brokenIndex: i, reason: `PREV_HASH_MISMATCH_LINE_${i + 1}` };
    }
    const { hash, ...rest } = rec;
    const expectedHash = computeRecordHash(rest, expectedPrev);
    if (hash !== expectedHash) {
      return { valid: false, count: lines.length, brokenIndex: i, reason: `SHA256_TAMPER_DETECTED_LINE_${i + 1}` };
    }
    expectedPrev = hash;
  }
  return { valid: true, count: lines.length, brokenIndex: null, reason: 'CHAIN_VERIFIED' };
}

function appendAlert(alert, {
  nowMs = Date.now(),
  logPath = getDefaultLogPath(),
  virtualCapitalINR = DEFAULT_CONFIG.virtualCapitalINR,
  maxLossPerTradeINR = DEFAULT_CONFIG.maxLossPerTradeINR
} = {}) {
  const clk = getIstClock(nowMs);
  const id = alert.id || `GQ-${clk.istDate.replace(/-/g, '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const entry = Number(alert.entryPrice);
  const sl = Number(alert.sl);
  const riskPerShare = Math.max(0.25, Math.abs(entry - sl));
  const maxNotionalQty = Math.max(1, Math.floor((virtualCapitalINR * 0.5) / Math.max(1, entry)));
  const riskCappedQty = Math.max(1, Math.floor(maxLossPerTradeINR / riskPerShare));
  const qty = alert.quantity || Math.min(maxNotionalQty, riskCappedQty);
  return appendHashChainedEvent({
    recordType: 'ALERT',
    id,
    timestamp: new Date(nowMs).toISOString(),
    timestampMs: nowMs,
    istDate: clk.istDate,
    istTime: clk.istTime,
    symbol: alert.symbol,
    setupType: alert.setupType,
    bias: alert.bias,
    entryPrice: entry,
    entryZone: alert.entryZone,
    sl: Number(alert.sl),
    t1: Number(alert.t1),
    t2: Number(alert.t2),
    invalidation: Number(alert.invalidation),
    validTillIst: alert.validTillIst,
    label: alert.label || 'UNVALIDATED PAPER IDEA',
    quantity: qty,
    dryRunMessage: alert.dryRunMessage || ''
  }, logPath);
}

function getMergedAlerts(logPath = DEFAULT_CONFIG.defaultLogPath) {
  const rows = readRawLedger(logPath);
  const alertsMap = new Map();
  for (const r of rows) {
    if (r.recordType === 'ALERT') {
      alertsMap.set(r.id, {
        ...r,
        status: 'OPEN',
        outcome: null,
        exitPrice: null,
        grossPnl: 0,
        misCost: 0,
        netPnl: 0,
        closedAtIst: null
      });
    } else if (r.recordType === 'OUTCOME' && alertsMap.has(r.alertId)) {
      const target = alertsMap.get(r.alertId);
      target.status = 'CLOSED';
      target.outcome = r.outcome;
      target.exitPrice = r.exitPrice;
      target.grossPnl = r.grossPnl;
      target.misCost = r.misCost;
      target.netPnl = r.netPnl;
      target.closedAtIst = r.closedAtIst;
      target.outcomeTimeMs = r.outcomeTimeMs;
    }
  }
  return Array.from(alertsMap.values());
}

function resolveAlertOutcomeFromBars(alert, bars5m) {
  const futureBars = (bars5m || []).filter((b) => b.timeMs > alert.timestampMs);
  if (!futureBars.length) return null;

  const entryBar = futureBars[0];
  const entry = Number(entryBar.open || alert.entryPrice);
  const qty = Number(alert.quantity || 1);
  const side = alert.bias === 'SHORT' ? 'SELL' : 'BUY';

  let outcome = null;
  let exitPrice = null;
  let exitBar = null;

  for (let i = 0; i < futureBars.length; i++) {
    const b = futureBars[i];
    const clk = getIstClock(b.timeMs);
    if (clk.istDate !== alert.istDate) break;

    if (alert.bias === 'LONG') {
      const hitSl = b.low <= alert.sl;
      const hitT2 = b.high >= alert.t2;
      const hitT1 = b.high >= alert.t1;
      // Same-bar conservative tie-breaker: SL first
      if (hitSl) {
        outcome = 'SL';
        exitPrice = alert.sl;
        exitBar = b;
        break;
      }
      if (hitT2) {
        outcome = 'T2';
        exitPrice = alert.t2;
        exitBar = b;
        break;
      }
      if (hitT1) {
        outcome = 'T1';
        exitPrice = alert.t1;
        exitBar = b;
        break;
      }
    } else {
      const hitSl = b.high >= alert.sl;
      const hitT2 = b.low <= alert.t2;
      const hitT1 = b.low <= alert.t1;
      if (hitSl) {
        outcome = 'SL';
        exitPrice = alert.sl;
        exitBar = b;
        break;
      }
      if (hitT2) {
        outcome = 'T2';
        exitPrice = alert.t2;
        exitBar = b;
        break;
      }
      if (hitT1) {
        outcome = 'T1';
        exitPrice = alert.t1;
        exitBar = b;
        break;
      }
    }

    if (clk.totalMinutes >= DEFAULT_CONFIG.squareOffMinutesIst) {
      outcome = 'EXPIRY';
      exitPrice = b.close;
      exitBar = b;
      break;
    }
  }

  if (!outcome || !exitBar) return null;

  const rawGross = alert.bias === 'LONG'
    ? (exitPrice - entry) * qty
    : (entry - exitPrice) * qty;
  const grossPnl = Number(rawGross.toFixed(2));
  const costBreakdown = computeIntradayMisCost({
    entryPrice: entry,
    exitPrice,
    quantity: qty,
    side
  });
  const netPnl = Number((grossPnl - costBreakdown.totalCost).toFixed(2));
  const exitClk = getIstClock(exitBar.timeMs);

  return {
    alertId: alert.id,
    symbol: alert.symbol,
    outcome,
    entryPriceFilled: Number(entry.toFixed(2)),
    exitPrice: Number(exitPrice.toFixed(2)),
    grossPnl,
    misCost: costBreakdown.totalCost,
    netPnl,
    closedAtIst: exitClk.istTime,
    outcomeTimeMs: exitBar.timeMs
  };
}

function evaluateOpenAlerts(barsBySymbol, logPath = DEFAULT_CONFIG.defaultLogPath) {
  const merged = getMergedAlerts(logPath);
  const settled = [];
  for (const alert of merged) {
    if (alert.status !== 'OPEN') continue;
    const bars = barsBySymbol[alert.symbol] || [];
    const res = resolveAlertOutcomeFromBars(alert, bars);
    if (res) {
      const ev = appendHashChainedEvent({
        recordType: 'OUTCOME',
        ...res,
        istDate: alert.istDate
      }, logPath);
      settled.push(ev);
    }
  }
  return settled;
}

function computeHitRateStats(mergedAlerts) {
  const closed = (mergedAlerts || []).filter((a) => a.status === 'CLOSED');
  const n = closed.length;
  if (n < DEFAULT_CONFIG.minHitRateSample) {
    return {
      sufficient: false,
      closedCount: n,
      minRequired: DEFAULT_CONFIG.minHitRateSample,
      hitRatePct: null,
      message: 'abhi data kam hai'
    };
  }
  const wins = closed.filter((a) => a.outcome === 'T1' || a.outcome === 'T2').length;
  return {
    sufficient: true,
    closedCount: n,
    minRequired: DEFAULT_CONFIG.minHitRateSample,
    wins,
    hitRatePct: Number(((wins / n) * 100).toFixed(2)),
    message: `${wins}/${n} (${((wins / n) * 100).toFixed(2)}%)`
  };
}

module.exports = {
  GENESIS_HASH,
  appendAlert,
  appendHashChainedEvent,
  readRawLedger,
  verifyHashChain,
  getMergedAlerts,
  resolveAlertOutcomeFromBars,
  evaluateOpenAlerts,
  computeHitRateStats
};
