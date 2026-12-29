#!/usr/bin/env node
/**
 * 🦅 GARUDA OS — ZERO-LOOKAHEAD REAL MARKET PAPER EXAM & WALK-FORWARD REPLAY
 *
 * STRICT GOVERNANCE & ANTI-FABRICATION LAW:
 * - ZERO Yahoo Finance endpoints anywhere.
 * - ZERO silent synthetic fallback disguised as live data.
 * - Indian Equities (alpha_india, positional_swing): Official Motilal Oswal MOAPI (read-only LTP quotes).
 *   Because MOAPI exposes LTP quotes only (no historical OHLC endpoint), walk-forward candle replay
 *   truthfully reports DATA_UNAVAILABLE until a licensed historical OHLC archive is wired.
 * - Crypto (crypto_agent): Official Binance Public REST API (fallback: Delta Exchange India Public REST).
 * - Forex (forex_agent): FEMA/RBI compliant; reports DATA_UNAVAILABLE when no licensed FX feed is configured.
 * - Live order execution is NEVER enabled.
 */

const fs = require("fs");
const path = require("path");

// Lightweight .env loader (never logs secret values)
function loadDotEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv(path.join(__dirname, "..", ".env"));

const { CryptoMarketDataConnector } = require("../src/trading/connectors/cryptoConnector");
const { IndianEquityMarketDataConnector } = require("../src/trading/connectors/indianEquityConnector");
const { IndianCurrencyForexMarketDataConnector } = require("../src/trading/connectors/forexConnector");
const { CryptoAgent } = require("../src/trading/agents/cryptoAgent");
const { ExecutionSimulator } = require("../src/trading/shared/executionSimulator");

const simulator = new ExecutionSimulator();

function round2(n) {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function round4(n) {
  return Number((Number.isFinite(n) ? n : 0).toFixed(4));
}

/**
 * Strict zero-lookahead walk-forward replay on real OHLCV candles.
 * - Signal generated strictly on close of bar `i` using only bars[0..i]
 * - Filled on open of bar `i + 1`
 * - Evaluated on subsequent bars' high/low with conservative SL-first on same-bar tie
 * - Round-trip fees deducted via ExecutionSimulator.calculateTransactionCosts
 */
function runWalkForward({
  agent,
  symbol,
  timeframe,
  bars,
  market,
  warmup = 55,
  maxHoldBars = 48,
  slippageBpsPerSide = 5,
  inSampleRatio = 0.7,
  analyzeFn
}) {
  const trades = [];
  if (!Array.isArray(bars) || bars.length < warmup + 3) {
    return { trades, barsAnalyzed: Array.isArray(bars) ? bars.length : 0 };
  }

  const splitIdx = Math.floor(bars.length * inSampleRatio);
  const slipMult = Math.max(0, Number(slippageBpsPerSide) || 0) / 10000;

  let i = warmup;
  while (i < bars.length - 2) {
    const windowBars = bars.slice(0, i + 1);
    const analysis = analyzeFn(agent, symbol, windowBars);
    const opp = analysis && analysis.opportunity;

    if (!opp || !Number.isFinite(opp.entryPrice) || !Number.isFinite(opp.stopLoss) || !Number.isFinite(opp.takeProfit)) {
      i++;
      continue;
    }

    const side = opp.side;
    const slDist = Math.abs(opp.entryPrice - opp.stopLoss);
    const tpDist = Math.abs(opp.takeProfit - opp.entryPrice);
    const qty = Number(opp.suggestedQuantity);
    if (slDist <= 0 || tpDist <= 0 || !Number.isFinite(qty) || qty <= 0) {
      i++;
      continue;
    }

    const entryBarIdx = i + 1;
    const entryBar = bars[entryBarIdx];
    const fillPrice = side === "BUY"
      ? entryBar.open * (1 + slipMult)
      : entryBar.open * (1 - slipMult);
    const stopLoss = side === "BUY" ? fillPrice - slDist : fillPrice + slDist;
    const takeProfit = side === "BUY" ? fillPrice + tpDist : fillPrice - tpDist;
    if (stopLoss <= 0 || takeProfit <= 0) {
      i++;
      continue;
    }

    let exitIdx = Math.min(bars.length - 1, entryBarIdx + maxHoldBars);
    let rawExitPrice = bars[exitIdx].close;
    let outcomeType = "EXPIRED";

    for (let j = entryBarIdx; j <= Math.min(bars.length - 1, entryBarIdx + maxHoldBars); j++) {
      const b = bars[j];
      if (side === "BUY") {
        // Conservative SL-first tie-breaker
        if (b.low <= stopLoss) {
          exitIdx = j;
          rawExitPrice = stopLoss;
          outcomeType = "STOP_LOSS_HIT";
          break;
        }
        if (b.high >= takeProfit) {
          exitIdx = j;
          rawExitPrice = takeProfit;
          outcomeType = "TARGET_1_HIT";
          break;
        }
      } else {
        if (b.high >= stopLoss) {
          exitIdx = j;
          rawExitPrice = stopLoss;
          outcomeType = "STOP_LOSS_HIT";
          break;
        }
        if (b.low <= takeProfit) {
          exitIdx = j;
          rawExitPrice = takeProfit;
          outcomeType = "TARGET_1_HIT";
          break;
        }
      }
    }

    const exitPrice = side === "BUY"
      ? rawExitPrice * (1 - slipMult)
      : rawExitPrice * (1 + slipMult);

    const entryCosts = simulator.calculateTransactionCosts({
      symbol,
      side,
      quantity: qty,
      price: fillPrice,
      market
    });
    const exitSide = side === "BUY" ? "SELL" : "BUY";
    const exitCosts = simulator.calculateTransactionCosts({
      symbol,
      side: exitSide,
      quantity: qty,
      price: exitPrice,
      market
    });

    const totalFees = Number((entryCosts.totalCost + exitCosts.totalCost).toFixed(4));
    const grossPnl = side === "BUY"
      ? (exitPrice - fillPrice) * qty
      : (fillPrice - exitPrice) * qty;
    const netPnl = grossPnl - totalFees;

    trades.push({
      symbol,
      timeframe,
      side,
      regime: opp.regime || null,
      isOutOfSample: entryBarIdx >= splitIdx,
      signalTime: bars[i].timestamp,
      entryTime: entryBar.timestamp,
      exitTime: bars[exitIdx].timestamp,
      barsHeld: exitIdx - entryBarIdx + 1,
      quantity: qty,
      fillPrice: round4(fillPrice),
      stopLoss: round4(stopLoss),
      takeProfit: round4(takeProfit),
      exitPrice: round4(exitPrice),
      slippageBpsPerSide,
      outcomeType,
      grossPnl: round4(grossPnl),
      fees: round4(totalFees),
      netPnl: round4(netPnl),
      currency: entryCosts.currency
    });

    // Advance strictly past exit bar (non-overlapping per symbol/timeframe)
    i = exitIdx + 1;
  }

  return { trades, barsAnalyzed: bars.length };
}

function summarizeTrades({ agentId, dataSource, currency, bars, trades, reason = null }) {
  if (!bars || bars === 0) {
    return {
      agentId,
      dataSource,
      currency,
      bars: 0,
      trades: 0,
      wins: 0,
      losses: 0,
      expired: 0,
      winRatePct: 0,
      profitFactor: 0,
      netPnl: 0,
      maxDrawdown: 0,
      expectancy: 0,
      verdict: "DATA_UNAVAILABLE",
      reason
    };
  }

  const count = trades.length;
  const wins = trades.filter((t) => t.netPnl > 0).length;
  const losses = trades.filter((t) => t.netPnl <= 0).length;
  const expired = trades.filter((t) => t.outcomeType === "EXPIRED").length;
  const grossWins = trades.filter((t) => t.netPnl > 0).reduce((s, t) => s + t.netPnl, 0);
  const grossLossesAbs = Math.abs(trades.filter((t) => t.netPnl < 0).reduce((s, t) => s + t.netPnl, 0));
  const netPnl = trades.reduce((s, t) => s + t.netPnl, 0);

  let equity = 0;
  let peak = 0;
  let maxDrawdown = 0;
  for (const t of trades) {
    equity += t.netPnl;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdown) maxDrawdown = dd;
  }

  const winRatePct = count > 0 ? (wins / count) * 100 : 0;
  const profitFactor = grossLossesAbs > 0 ? grossWins / grossLossesAbs : (grossWins > 0 ? 99.99 : 0);
  const expectancy = count > 0 ? netPnl / count : 0;

  let verdict = "INSUFFICIENT_SAMPLE";
  if (count >= 10) {
    verdict = profitFactor >= 1.2 && netPnl > 0 ? "EDGE_PROMISING" : "NEEDS_TUNING";
  }

  return {
    agentId,
    dataSource,
    currency,
    bars,
    trades: count,
    wins,
    losses,
    expired,
    winRatePct: round2(winRatePct),
    profitFactor: round2(profitFactor),
    netPnl: round2(netPnl),
    maxDrawdown: round2(maxDrawdown),
    expectancy: round4(expectancy),
    verdict,
    reason
  };
}

function pad(val, len) {
  const s = String(val);
  return s.length >= len ? s.slice(0, len) : s + " ".repeat(len - s.length);
}

async function main() {
  const startedAt = new Date().toISOString();
  console.log("\n=========================================================================================================");
  console.log("🦅 GARUDA OS — ZERO-LOOKAHEAD REAL MARKET PAPER EXAM (NO YAHOO / NO FAKE / NO SYNTHETIC)");
  console.log(`   Started: ${startedAt}`);
  console.log("=========================================================================================================\n");

  const cryptoConnector = new CryptoMarketDataConnector();
  const equityConnector = new IndianEquityMarketDataConnector();
  const forexConnector = new IndianCurrencyForexMarketDataConnector();
  const cryptoAgent = new CryptoAgent({ marketDataHub: cryptoConnector });

  // 1. Official Motilal Oswal MOAPI Read-Only Live Quote Probe (India)
  const indiaSymbols = ["NSE:NIFTY50", "NSE:BANKNIFTY", "NSE:RELIANCE", "NSE:TCS", "NSE:HDFCBANK", "NSE:INFY"];
  const motilalQuotes = [];
  console.log("📡 [1/3] Probing Official Motilal Oswal MOAPI live quotes (read-only)...");
  for (const sym of indiaSymbols) {
    const q = await equityConnector.fetchLiveQuote(sym);
    motilalQuotes.push(q);
    if (q.ok) {
      console.log(`   ✔ ${pad(sym, 14)} ₹${pad(q.price, 10)} | source=${q.dataSource} | isBrokerLive=${q.isBrokerLive} | ts=${q.timestamp}`);
    } else {
      console.log(`   ⚠ ${pad(sym, 14)} UNAVAILABLE  | source=${q.dataSource} | err=${q.error}`);
    }
  }

  // Verify India connector returns honest LIVE_DATA_UNAVAILABLE for historical bars
  const indiaBarsProbe = await equityConnector.fetchBars("NSE:RELIANCE", "15M", { count: 100 });

  // 2. Official Exchange Public OHLCV Candles for Crypto Agent (Binance Public / Delta India Public)
  console.log("\n📡 [2/3] Fetching Official Public OHLCV Candles for Crypto (Binance Public / Delta India Public)...");
  const cryptoRuns = [
    { symbol: "BINANCE:BTCUSDT", timeframe: "15M", count: 500, maxHoldBars: 48 },
    { symbol: "BINANCE:ETHUSDT", timeframe: "15M", count: 500, maxHoldBars: 48 },
    { symbol: "BINANCE:SOLUSDT", timeframe: "15M", count: 500, maxHoldBars: 48 },
    { symbol: "BINANCE:BTCUSDT", timeframe: "1H", count: 500, maxHoldBars: 36 },
    { symbol: "BINANCE:ETHUSDT", timeframe: "1H", count: 500, maxHoldBars: 36 },
    { symbol: "BINANCE:SOLUSDT", timeframe: "1H", count: 500, maxHoldBars: 36 }
  ];

  let totalCryptoBars = 0;
  let totalInSampleBars = 0;
  let totalOutOfSampleBars = 0;
  const cryptoSources = new Set();
  const cryptoTrades = [];
  const cryptoBreakdown = [];

  for (const cfg of cryptoRuns) {
    const res = await cryptoConnector.fetchBars(cfg.symbol, cfg.timeframe, { count: cfg.count, closedOnly: true });
    if (res.bars && res.bars.length > 0 && res.isSynthetic === false) {
      cryptoSources.add(res.dataSource);
      const splitIdx = Math.floor(res.bars.length * 0.7);
      totalCryptoBars += res.bars.length;
      totalInSampleBars += splitIdx;
      totalOutOfSampleBars += res.bars.length - splitIdx;
      const wf = runWalkForward({
        agent: cryptoAgent,
        symbol: cfg.symbol,
        timeframe: cfg.timeframe,
        bars: res.bars,
        market: "crypto",
        warmup: 55,
        maxHoldBars: cfg.maxHoldBars,
        slippageBpsPerSide: 5,
        inSampleRatio: 0.7,
        analyzeFn: (ag, sym, slice) => ag.analyzeMarket({ symbol: sym, bars15m: slice, instrumentType: "SPOT", timeframe: cfg.timeframe })
      });
      cryptoTrades.push(...wf.trades);
      const subSummary = summarizeTrades({
        agentId: `${cfg.symbol} (${cfg.timeframe})`,
        dataSource: res.dataSource,
        currency: "USDT",
        bars: res.bars.length,
        trades: wf.trades
      });
      cryptoBreakdown.push(subSummary);
      console.log(
        `   ✔ ${pad(cfg.symbol, 16)} ${pad(cfg.timeframe, 4)} bars=${pad(res.bars.length, 4)} src=${pad(res.dataSource, 18)} trades=${pad(subSummary.trades, 3)} W=${subSummary.wins} L=${subSummary.losses} net=${subSummary.netPnl} USDT`
      );
    } else {
      console.log(`   ✖ ${pad(cfg.symbol, 16)} ${pad(cfg.timeframe, 4)} LIVE_DATA_UNAVAILABLE (${res.error || res.sourceType})`);
    }
  }

  // 3. Forex Connector Probe (strict FEMA/RBI, no Yahoo)
  console.log("\n📡 [3/3] Checking Official Forex Feed (FEMA/RBI compliant, zero Yahoo)...");
  const forexProbe = await forexConnector.fetchBars("NSE:USDINR", "15M", { count: 100 });
  console.log(`   ⚠ NSE:USDINR       ${forexProbe.sourceType} | dataSource=${forexProbe.dataSource} | compliance=${forexProbe.regulatoryCompliance}`);

  // Build Master Scoreboard
  const motilalOkCount = motilalQuotes.filter((q) => q.ok).length;
  const scoreboard = [
    summarizeTrades({
      agentId: "alpha_india",
      dataSource: motilalOkCount > 0 ? "MOTILAL_MOAPI_LTP_ONLY" : indiaBarsProbe.dataSource,
      currency: "INR",
      bars: 0,
      trades: [],
      reason: `MOTILAL_QUOTE_ONLY_NO_HISTORICAL_CANDLES (liveQuotesOk=${motilalOkCount}/${indiaSymbols.length})`
    }),
    summarizeTrades({
      agentId: "positional_swing",
      dataSource: motilalOkCount > 0 ? "MOTILAL_MOAPI_LTP_ONLY" : indiaBarsProbe.dataSource,
      currency: "INR",
      bars: 0,
      trades: [],
      reason: `MOTILAL_QUOTE_ONLY_NO_HISTORICAL_CANDLES (liveQuotesOk=${motilalOkCount}/${indiaSymbols.length})`
    }),
    summarizeTrades({
      agentId: "crypto_agent",
      dataSource: cryptoSources.size > 0 ? Array.from(cryptoSources).join("+") : "LIVE_DATA_UNAVAILABLE",
      currency: "USDT",
      bars: totalCryptoBars,
      trades: cryptoTrades,
      reason: totalCryptoBars === 0 ? "BINANCE_AND_DELTA_PUBLIC_UNAVAILABLE" : null
    }),
    summarizeTrades({
      agentId: "forex_agent",
      dataSource: forexProbe.dataSource,
      currency: "INR",
      bars: 0,
      trades: [],
      reason: forexProbe.governanceNotice
    })
  ];

  // Print Crisp Scoreboard Table
  const cryptoInSample = summarizeTrades({
    agentId: "crypto_IS_70%",
    dataSource: cryptoSources.size > 0 ? Array.from(cryptoSources).join("+") : "LIVE_DATA_UNAVAILABLE",
    currency: "USDT",
    bars: totalInSampleBars,
    trades: cryptoTrades.filter((t) => !t.isOutOfSample)
  });
  const cryptoOutOfSample = summarizeTrades({
    agentId: "crypto_OOS_30%",
    dataSource: cryptoSources.size > 0 ? Array.from(cryptoSources).join("+") : "LIVE_DATA_UNAVAILABLE",
    currency: "USDT",
    bars: totalOutOfSampleBars,
    trades: cryptoTrades.filter((t) => t.isOutOfSample)
  });

  console.log("\n=========================================================================================================");
  console.log("📊 MASTER PAPER-EXAM SCOREBOARD (ZERO-LOOKAHEAD, SL-FIRST, ROUND-TRIP FEES + 5 BPS/SIDE SLIPPAGE)");
  console.log("=========================================================================================================");
  console.log(
    [
      pad("Agent", 17),
      pad("DataSource", 24),
      pad("Bars", 6),
      pad("Trd", 4),
      pad("W", 3),
      pad("L", 3),
      pad("Exp", 4),
      pad("Win%", 7),
      pad("PF", 6),
      pad("NetPnL", 11),
      pad("MaxDD", 9),
      pad("Expect", 9),
      "Verdict"
    ].join(" | ")
  );
  console.log("-".repeat(142));
  for (const row of [...scoreboard, cryptoInSample, cryptoOutOfSample]) {
    console.log(
      [
        pad(row.agentId, 17),
        pad(row.dataSource, 24),
        pad(row.bars, 6),
        pad(row.trades, 4),
        pad(row.wins, 3),
        pad(row.losses, 3),
        pad(row.expired, 4),
        pad(`${row.winRatePct}%`, 7),
        pad(row.profitFactor, 6),
        pad(`${row.netPnl}`, 11),
        pad(`${row.maxDrawdown}`, 9),
        pad(`${row.expectancy}`, 9),
        row.verdict
      ].join(" | ")
    );
  }
  console.log("=========================================================================================================\n");

  const report = {
    version: "GARUDA-PAPER-EXAM-V2",
    generatedAt: new Date().toISOString(),
    governance: {
      yahooFinanceUsed: false,
      syntheticDataUsed: false,
      liveOrdersEnabled: false,
      lookaheadBias: false,
      tieBreaker: "CONSERVATIVE_SL_FIRST",
      feesDeducted: "ROUND_TRIP_EXECUTION_SIMULATOR",
      slippageBpsPerSide: 5,
      outOfSampleSplit: "70%_TRAIN_30%_TEST_CHRONOLOGICAL"
    },
    scoreboard,
    cryptoSplit: {
      inSample70: cryptoInSample,
      outOfSample30: cryptoOutOfSample
    },
    motilalLiveQuotes: motilalQuotes,
    cryptoBreakdown,
    cryptoTradeSample: cryptoTrades.slice(-20)
  };

  const outPath = path.join(__dirname, "..", "data", "trading", "paper-exam-latest.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), "utf8");
  console.log(`💾 Saved honest report to: ${outPath}\n`);
}

main().catch((err) => {
  console.error("FATAL PAPER EXAM ERROR:", err);
  process.exit(1);
});
