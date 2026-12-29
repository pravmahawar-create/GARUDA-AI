/**
 * GARUDA Real-Data Multi-Strategy Crypto Benchmark (Zero Lookahead, Zero Yahoo, Zero Fake Data)
 * Fetches real closed candles from official Binance public REST API (api.binance.com/api/v3/klines).
 * Tests 4 clean, textbook, non-overfit strategies with realistic friction:
 *   - 7.5 bps/side fee (0.15% round-trip)
 *   - 5.0 bps/side slippage (0.10% round-trip)
 *   - Total friction: 0.25% round-trip
 * Strict chronological 70% In-Sample / 30% Out-of-Sample split.
 */

const fs = require("fs");
const path = require("path");

const SYMBOLS = ["BTCUSDT", "ETHUSDT", "SOLUSDT"];
const TIMEFRAMES = [
  { interval: "1h", limit: 1000 },
  { interval: "4h", limit: 1000 }
];
const NOTIONAL = 2500; // $2,500 per trade on $10,000 wallet
const FEE_BPS_SIDE = 7.5;
const SLIP_BPS_SIDE = 5.0;

async function fetchClosedBinanceBars(symbol, interval, limit = 1000) {
  const url = `https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Binance HTTP ${res.status} for ${symbol} ${interval}`);
  const raw = await res.json();
  if (!Array.isArray(raw)) throw new Error(`Invalid JSON for ${symbol} ${interval}`);
  const now = Date.now();
  return raw
    .filter((k) => Array.isArray(k) && Number(k[6]) <= now) // closed candles only!
    .map((k) => ({
      openTime: Number(k[0]),
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
      closeTime: Number(k[6])
    }))
    .filter((b) => b.open > 0 && b.high > 0 && b.low > 0 && b.close > 0 && b.high >= b.low);
}

function calcEMA(values, period) {
  const k = 2 / (period + 1);
  const out = new Array(values.length).fill(null);
  let ema = values[0];
  out[0] = ema;
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function calcATR(bars, period = 14) {
  const out = new Array(bars.length).fill(null);
  let prevClose = bars[0].close;
  const trs = [bars[0].high - bars[0].low];
  for (let i = 1; i < bars.length; i++) {
    const b = bars[i];
    trs.push(Math.max(b.high - b.low, Math.abs(b.high - prevClose), Math.abs(b.low - prevClose)));
    prevClose = b.close;
  }
  let sum = 0;
  for (let i = 0; i < trs.length; i++) {
    sum += trs[i];
    if (i >= period) sum -= trs[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function calcRSI(closes, period = 14) {
  const out = new Array(closes.length).fill(null);
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    if (i <= period) {
      avgGain += gain;
      avgLoss += loss;
      if (i === period) {
        avgGain /= period;
        avgLoss /= period;
        out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
      }
    } else {
      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
      out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
  }
  return out;
}

function calcSuperTrend(bars, period = 10, mult = 3.0) {
  const atr = calcATR(bars, period);
  const dir = new Array(bars.length).fill(0); // 1 = up, -1 = down
  const upper = new Array(bars.length).fill(0);
  const lower = new Array(bars.length).fill(0);
  for (let i = period; i < bars.length; i++) {
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const bu = hl2 + mult * atr[i];
    const bl = hl2 - mult * atr[i];
    if (i === period) {
      upper[i] = bu;
      lower[i] = bl;
      dir[i] = bars[i].close >= hl2 ? 1 : -1;
      continue;
    }
    upper[i] = bu < upper[i - 1] || bars[i - 1].close > upper[i - 1] ? bu : upper[i - 1];
    lower[i] = bl > lower[i - 1] || bars[i - 1].close < lower[i - 1] ? bl : lower[i - 1];
    if (dir[i - 1] === 1 && bars[i].close < lower[i]) dir[i] = -1;
    else if (dir[i - 1] === -1 && bars[i].close > upper[i]) dir[i] = 1;
    else dir[i] = dir[i - 1];
  }
  return dir;
}

function runStrategyOnBars(bars, strategyName) {
  const closes = bars.map((b) => b.close);
  const ema20 = calcEMA(closes, 20);
  const ema50 = calcEMA(closes, 50);
  const atr = calcATR(bars, 14);
  const rsi = calcRSI(closes, 14);
  const st = calcSuperTrend(bars, 10, 3.0);

  const trades = [];
  let pos = null; // { side: 1|-1, entryPrice, entryIdx, sl, trail }
  const splitIdx = Math.floor(bars.length * 0.7);
  const slip = SLIP_BPS_SIDE / 10000;
  const feeRate = FEE_BPS_SIDE / 10000;

  const closePos = (idx, rawExit, reason) => {
    const exitPrice = pos.side === 1 ? rawExit * (1 - slip) : rawExit * (1 + slip);
    const qty = NOTIONAL / pos.entryPrice;
    const gross = pos.side === 1 ? (exitPrice - pos.entryPrice) * qty : (pos.entryPrice - exitPrice) * qty;
    const fees = (pos.entryPrice * qty + exitPrice * qty) * feeRate;
    const net = gross - fees;
    trades.push({
      entryIdx: pos.entryIdx,
      exitIdx: idx,
      isOOS: pos.entryIdx >= splitIdx,
      side: pos.side === 1 ? "LONG" : "SHORT",
      entryPrice: pos.entryPrice,
      exitPrice,
      gross,
      fees,
      net,
      reason
    });
    pos = null;
  };

  for (let i = 55; i < bars.length - 1; i++) {
    const b = bars[i];
    const nextOpen = bars[i + 1].open;
    const a = atr[i] || b.close * 0.01;

    // Manage active position
    if (pos) {
      if (pos.sl !== null) {
        if (pos.side === 1 && b.low <= pos.sl) {
          closePos(i, pos.sl, "SL");
          continue;
        }
        if (pos.side === -1 && b.high >= pos.sl) {
          closePos(i, pos.sl, "SL");
          continue;
        }
      }

      if (strategyName === "EMA_TREND_TRAIL") {
        if (pos.side === 1) {
          pos.sl = Math.max(pos.sl, b.close - 2.5 * a);
          if (ema20[i] < ema50[i]) { closePos(i + 1, nextOpen, "CROSS_EXIT"); continue; }
        } else {
          pos.sl = Math.min(pos.sl, b.close + 2.5 * a);
          if (ema20[i] > ema50[i]) { closePos(i + 1, nextOpen, "CROSS_EXIT"); continue; }
        }
      } else if (strategyName === "DONCHIAN_BREAKOUT") {
        let low10 = Infinity, high10 = -Infinity;
        for (let k = i - 10; k < i; k++) { low10 = Math.min(low10, bars[k].low); high10 = Math.max(high10, bars[k].high); }
        if (pos.side === 1 && b.close < low10) { closePos(i + 1, nextOpen, "EXIT_CH"); continue; }
        if (pos.side === -1 && b.close > high10) { closePos(i + 1, nextOpen, "EXIT_CH"); continue; }
      } else if (strategyName === "RSI_MEAN_REVERSION") {
        if (pos.side === 1 && (rsi[i] >= 55 || b.high >= pos.tp)) { closePos(i, pos.tp && b.high >= pos.tp ? pos.tp : b.close, "RSI_TP"); continue; }
        if (pos.side === -1 && (rsi[i] <= 45 || b.low <= pos.tp)) { closePos(i, pos.tp && b.low <= pos.tp ? pos.tp : b.close, "RSI_TP"); continue; }
      } else if (strategyName === "SUPERTREND_FOLLOW") {
        if (pos.side === 1 && st[i] === -1) { closePos(i + 1, nextOpen, "ST_FLIP"); continue; }
        if (pos.side === -1 && st[i] === 1) { closePos(i + 1, nextOpen, "ST_FLIP"); continue; }
      }
      continue;
    }

    // Generate entry signal on bar i close, fill at bar i+1 open
    let signal = 0;
    let slDist = 2.0 * a;
    let tpDist = null;

    if (strategyName === "EMA_TREND_TRAIL") {
      if (ema20[i - 1] <= ema50[i - 1] && ema20[i] > ema50[i]) signal = 1;
      else if (ema20[i - 1] >= ema50[i - 1] && ema20[i] < ema50[i]) signal = -1;
      slDist = 2.5 * a;
    } else if (strategyName === "DONCHIAN_BREAKOUT") {
      let high20 = -Infinity, low20 = Infinity;
      for (let k = i - 20; k < i; k++) { high20 = Math.max(high20, bars[k].high); low20 = Math.min(low20, bars[k].low); }
      if (b.close > high20) signal = 1;
      else if (b.close < low20) signal = -1;
      slDist = 2.0 * a;
    } else if (strategyName === "RSI_MEAN_REVERSION") {
      if (rsi[i] !== null && rsi[i] < 28 && rsi[i] > rsi[i - 1]) { signal = 1; slDist = 2.0 * a; tpDist = 2.5 * a; }
      else if (rsi[i] !== null && rsi[i] > 72 && rsi[i] < rsi[i - 1]) { signal = -1; slDist = 2.0 * a; tpDist = 2.5 * a; }
    } else if (strategyName === "SUPERTREND_FOLLOW") {
      if (st[i - 1] === -1 && st[i] === 1) signal = 1;
      else if (st[i - 1] === 1 && st[i] === -1) signal = -1;
      slDist = 3.0 * a;
    }

    if (signal !== 0) {
      const fill = signal === 1 ? nextOpen * (1 + slip) : nextOpen * (1 - slip);
      pos = {
        side: signal,
        entryIdx: i + 1,
        entryPrice: fill,
        sl: signal === 1 ? fill - slDist : fill + slDist,
        tp: tpDist ? (signal === 1 ? fill + tpDist : fill - tpDist) : null
      };
    }
  }

  if (pos) closePos(bars.length - 1, bars[bars.length - 1].close, "EOD_CLOSE");
  return trades;
}

function summarize(trades) {
  let wins = 0, losses = 0, grossWin = 0, grossLoss = 0, netPnl = 0, peak = 0, eq = 0, maxDD = 0;
  for (const t of trades) {
    netPnl += t.net;
    eq += t.net;
    if (eq > peak) peak = eq;
    if (peak - eq > maxDD) maxDD = peak - eq;
    if (t.net > 0) { wins++; grossWin += t.net; }
    else { losses++; grossLoss += Math.abs(t.net); }
  }
  const n = trades.length;
  const winRate = n ? (wins / n) * 100 : 0;
  const pf = grossLoss > 0 ? grossWin / grossLoss : (grossWin > 0 ? 99 : 0);
  const exp = n ? netPnl / n : 0;
  return {
    trades: n, wins, losses,
    winRate: Number(winRate.toFixed(1)),
    pf: Number(pf.toFixed(2)),
    netPnl: Number(netPnl.toFixed(2)),
    maxDD: Number(maxDD.toFixed(2)),
    exp: Number(exp.toFixed(2))
  };
}

async function main() {
  console.log("=== GARUDA REAL-DATA 4-STRATEGY BENCHMARK (BINANCE_PUBLIC, $2,500/trade, 0.25% RT friction) ===\n");
  const allData = {};
  for (const tf of TIMEFRAMES) {
    allData[tf.interval] = {};
    for (const sym of SYMBOLS) {
      allData[tf.interval][sym] = await fetchClosedBinanceBars(sym, tf.interval, tf.limit);
      console.log(`Fetched ${sym} ${tf.interval}: ${allData[tf.interval][sym].length} closed candles`);
    }
  }

  const strategies = ["EMA_TREND_TRAIL", "DONCHIAN_BREAKOUT", "RSI_MEAN_REVERSION", "SUPERTREND_FOLLOW"];
  const report = [];

  console.log("\n--- RESULTS ---");
  for (const tf of TIMEFRAMES) {
    console.log(`\n[Timeframe: ${tf.interval.toUpperCase()}]`);
    console.log("Strategy            | ALL Tr | ALL WR | ALL PF | ALL Net($) | MaxDD  | OOS Tr | OOS PF | OOS Net($)");
    console.log("-".repeat(102));
    for (const s of strategies) {
      const merged = [];
      for (const sym of SYMBOLS) {
        merged.push(...runStrategyOnBars(allData[tf.interval][sym], s));
      }
      merged.sort((a, b) => a.exitIdx - b.exitIdx);
      const allSum = summarize(merged);
      const oosSum = summarize(merged.filter((t) => t.isOOS));
      report.push({ timeframe: tf.interval, strategy: s, all: allSum, oos: oosSum });
      console.log(
        `${s.padEnd(19)} | ${String(allSum.trades).padStart(6)} | ${String(allSum.winRate + "%").padStart(6)} | ${String(allSum.pf).padStart(6)} | ${String(allSum.netPnl).padStart(10)} | ${String(allSum.maxDD).padStart(6)} | ${String(oosSum.trades).padStart(6)} | ${String(oosSum.pf).padStart(6)} | ${String(oosSum.netPnl).padStart(10)}`
      );
    }
  }

  const outPath = "D:\\GARUDA-AI\\data\\trading\\crypto-strategy-benchmark.json";
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify({ generatedAt: new Date().toISOString(), source: "BINANCE_PUBLIC", notionalPerTrade: NOTIONAL, feeBpsPerSide: FEE_BPS_SIDE, slipBpsPerSide: SLIP_BPS_SIDE, report }, null, 2));
  console.log("\nSaved:", outPath);
}

main().catch((e) => { console.error(e); process.exit(1); });
