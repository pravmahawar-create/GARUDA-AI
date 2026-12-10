/**
 * 🦅 GARUDA QUANT — GQ-COPILOT-001 Pre-Registered Setup Engine
 * Strictly implements ONLY the 3 setups from docs/preregistration-GQ-INTRADAY-001.md:
 *   1. ORB (09:15–09:30 IST Breakout)
 *   2. Pivot R1/S1 Reversal (previous closed day H/L/C)
 *   3. VWAP Pullback (cumulative session VWAP from 09:15 IST)
 * Zero strategy tuning. Options (NFO) -> NO_TRADE.
 */

const { DEFAULT_CONFIG, getIstClock } = require('./gqCopilotConfig');

function computeAtr14(bars) {
  if (!Array.isArray(bars) || bars.length < 2) return 0;
  const trs = [];
  for (let i = 1; i < bars.length; i++) {
    const curr = bars[i];
    const prev = bars[i - 1];
    const tr = Math.max(
      curr.high - curr.low,
      Math.abs(curr.high - prev.close),
      Math.abs(curr.low - prev.close)
    );
    trs.push(tr);
  }
  const slice = trs.slice(-14);
  if (!slice.length) return 0;
  return Number((slice.reduce((a, b) => a + b, 0) / slice.length).toFixed(2));
}

function splitSessionBars(bars, targetIstDate) {
  const todayBars = [];
  const prevDayMap = new Map();
  for (const b of bars || []) {
    const clk = getIstClock(b.timeMs);
    if (clk.istDate === targetIstDate) {
      if (clk.totalMinutes >= DEFAULT_CONFIG.intradayStartMinutesIst) {
        todayBars.push({ ...b, ...clk });
      }
    } else if (clk.istDate < targetIstDate) {
      if (!prevDayMap.has(clk.istDate)) prevDayMap.set(clk.istDate, []);
      prevDayMap.get(clk.istDate).push(b);
    }
  }
  const prevDates = Array.from(prevDayMap.keys()).sort();
  const prevBars = prevDates.length ? prevDayMap.get(prevDates[prevDates.length - 1]) : [];
  let prevHlc = null;
  if (prevBars.length) {
    prevHlc = {
      high: Math.max(...prevBars.map((b) => b.high)),
      low: Math.min(...prevBars.map((b) => b.low)),
      close: prevBars[prevBars.length - 1].close
    };
  }
  return { todayBars, prevHlc };
}

function formatValidTill(barTimeMs) {
  // Valid for 15 minutes from signal bar close (or until 15:15 IST square-off)
  const validMs = barTimeMs + 15 * 60 * 1000;
  const clk = getIstClock(validMs);
  return clk.istTime;
}

function buildAlertPayload({ symbol, setupType, bias, entryPrice, sl, t1, t2, invalidation, barTimeMs, atr14 }) {
  const spread = Number(Math.max(0.5, (atr14 || Math.abs(entryPrice - sl) * 0.1)).toFixed(2));
  const entryLow = Number((entryPrice - spread * 0.25).toFixed(2));
  const entryHigh = Number((entryPrice + spread * 0.25).toFixed(2));
  return {
    symbol,
    setupType,
    bias,
    entryPrice: Number(entryPrice.toFixed(2)),
    entryZone: `${entryLow} – ${entryHigh}`,
    sl: Number(sl.toFixed(2)),
    t1: Number(t1.toFixed(2)),
    t2: Number(t2.toFixed(2)),
    invalidation: Number(invalidation.toFixed(2)),
    validTillIst: formatValidTill(barTimeMs),
    label: 'UNVALIDATED PAPER IDEA'
  };
}

function evaluatePreRegisteredSetups({ symbol, bars, nowMs = Date.now(), isOption = false }) {
  if (isOption || /CE$|PE$|FUT$|NFO:/i.test(String(symbol || ''))) {
    return { status: 'NO_TRADE', reason: 'OPTIONS_NO_TRADE_POLICY', label: 'UNVALIDATED PAPER IDEA', setups: [] };
  }

  const nowClk = getIstClock(nowMs);
  const { todayBars, prevHlc } = splitSessionBars(bars, nowClk.istDate);
  if (todayBars.length < 4) {
    return { status: 'NO_SETUP', reason: 'INSUFFICIENT_TODAY_5M_BARS', setups: [] };
  }

  const atr14 = computeAtr14(bars);
  const curr = todayBars[todayBars.length - 1];
  const prev = todayBars[todayBars.length - 2];
  const setups = [];

  // 1. ORB (09:15–09:30 IST Breakout: first 3 five-minute bars)
  const orbBars = todayBars.filter((b) => b.totalMinutes >= 9 * 60 + 15 && b.totalMinutes <= 9 * 60 + 25);
  if (orbBars.length === 3 && curr.totalMinutes >= 9 * 60 + 30 && curr.close !== curr.open) {
    const orHigh = Math.max(...orbBars.map((b) => b.high));
    const orLow = Math.min(...orbBars.map((b) => b.low));
    const range = orHigh - orLow;
    if (range > 0) {
      if (curr.close > orHigh) {
        const entry = curr.close;
        setups.push(buildAlertPayload({
          symbol,
          setupType: 'ORB_BREAKOUT',
          bias: 'LONG',
          entryPrice: entry,
          sl: orLow,
          t1: entry + 1.0 * range,
          t2: entry + 1.5 * range,
          invalidation: orLow,
          barTimeMs: curr.timeMs,
          atr14
        }));
      } else if (curr.close < orLow) {
        const entry = curr.close;
        setups.push(buildAlertPayload({
          symbol,
          setupType: 'ORB_BREAKOUT',
          bias: 'SHORT',
          entryPrice: entry,
          sl: orHigh,
          t1: entry - 1.0 * range,
          t2: entry - 1.5 * range,
          invalidation: orHigh,
          barTimeMs: curr.timeMs,
          atr14
        }));
      }
    }
  }

  // 2. Pivot R1/S1 Reversal
  if (prevHlc && atr14 > 0) {
    const p = (prevHlc.high + prevHlc.low + prevHlc.close) / 3;
    const r1 = 2 * p - prevHlc.low;
    const s1 = 2 * p - prevHlc.high;
    if (curr.high >= r1 && curr.close < r1 && curr.close < curr.open) {
      const entry = curr.close;
      const sl = r1 + 0.5 * atr14;
      setups.push(buildAlertPayload({
        symbol,
        setupType: 'PIVOT_R1_REVERSAL',
        bias: 'SHORT',
        entryPrice: entry,
        sl,
        t1: (entry + p) / 2,
        t2: p,
        invalidation: sl,
        barTimeMs: curr.timeMs,
        atr14
      }));
    } else if (curr.low <= s1 && curr.close > s1 && curr.close > curr.open) {
      const entry = curr.close;
      const sl = s1 - 0.5 * atr14;
      setups.push(buildAlertPayload({
        symbol,
        setupType: 'PIVOT_S1_REVERSAL',
        bias: 'LONG',
        entryPrice: entry,
        sl,
        t1: (entry + p) / 2,
        t2: p,
        invalidation: sl,
        barTimeMs: curr.timeMs,
        atr14
      }));
    }
  }

  // 3. VWAP Pullback (cumulative from 09:15 IST) — DISABLED on index symbols (^NSEI, ^NSEBANK) due to missing volume
  const isIndexSymbol = String(symbol || '').startsWith('^') || ['NIFTY', 'BANKNIFTY', 'FINNIFTY'].includes(String(symbol || '').toUpperCase());
  if (atr14 > 0 && !isIndexSymbol) {
    let cumPv = 0;
    let cumVol = 0;
    let prevVwap = null;
    let currVwap = null;
    for (let i = 0; i < todayBars.length; i++) {
      const b = todayBars[i];
      const typical = (b.high + b.low + b.close) / 3;
      const vol = b.volume > 0 ? b.volume : 1;
      cumPv += typical * vol;
      cumVol += vol;
      const vwap = cumPv / cumVol;
      if (i === todayBars.length - 2) prevVwap = vwap;
      if (i === todayBars.length - 1) currVwap = vwap;
    }

    if (prevVwap !== null && currVwap !== null) {
      if (prev.close > prevVwap && curr.low <= currVwap && curr.close > currVwap && curr.close > curr.open) {
        const entry = curr.close;
        const sl = curr.low - 0.5 * atr14;
        const riskDist = Math.max(0.5, entry - sl);
        setups.push(buildAlertPayload({
          symbol,
          setupType: 'VWAP_PULLBACK',
          bias: 'LONG',
          entryPrice: entry,
          sl,
          t1: entry + 1.0 * riskDist,
          t2: entry + 1.5 * riskDist,
          invalidation: sl,
          barTimeMs: curr.timeMs,
          atr14
        }));
      } else if (prev.close < prevVwap && curr.high >= currVwap && curr.close < currVwap && curr.close < curr.open) {
        const entry = curr.close;
        const sl = curr.high + 0.5 * atr14;
        const riskDist = Math.max(0.5, sl - entry);
        setups.push(buildAlertPayload({
          symbol,
          setupType: 'VWAP_PULLBACK',
          bias: 'SHORT',
          entryPrice: entry,
          sl,
          t1: entry - 1.0 * riskDist,
          t2: entry - 1.5 * riskDist,
          invalidation: sl,
          barTimeMs: curr.timeMs,
          atr14
        }));
      }
    }
  }

  return {
    status: setups.length ? 'SETUP_FOUND' : 'NO_SETUP',
    reason: setups.length ? 'PREREGISTERED_RULE_MATCH' : 'NO_PREREGISTERED_MATCH',
    setups
  };
}

module.exports = {
  computeAtr14,
  splitSessionBars,
  evaluatePreRegisteredSetups
};
