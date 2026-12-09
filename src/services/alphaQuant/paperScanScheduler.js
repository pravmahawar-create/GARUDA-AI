/**
 * 🦅 GARUDA QUANT — DAILY PAPER-SCAN & OUTCOME TRACKER SCHEDULER
 *
 * Scope: STRICTLY PAPER ONLY (AQ-004). Zero live broker orders.
 * - During NSE market hours, scans stock-swing setups with `evaluateSelectiveSetup`.
 * - Logs new signals (`PAPER_SIGNAL_OPENED`) into `gq-expectancy-forward-paper.jsonl`.
 * - Tracks open signals against subsequent daily bars via `trackSignalOutcome` (SL/Target/15-bar Expiry).
 * - Writes daily SHA-256 hash anchor line to `data/aq003v2/hash-anchors.log`.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { MarketDataFeed, BENCHMARK_SYMBOL } = require('./marketDataFeed');
const { ADVISOR_STOCK_UNIVERSE, getMarketSessionStatus } = require('./dailyMarketAdvisor');
const { evaluateSelectiveSetup } = require('./math/selectivePrecisionEngine');
const { analyzeMarketContext } = require('./math/signalIntelligenceFilter');
const { appendHashChainedEntry, writeDailyHashAnchor } = require('./math/hashChainedLog');
const { trackSignalOutcome } = require('./tradeCommandService');

const DEFAULT_FORWARD_LOG_PATH = path.join(__dirname, '..', '..', '..', 'data', 'aq003v2', 'gq-expectancy-forward-paper.jsonl');
const DEFAULT_TRADE_LOG_PATH = path.join(__dirname, '..', '..', '..', 'data', 'aq003v2', 'trade-command-log.jsonl');
const DEFAULT_ANCHOR_PATH = path.join(__dirname, '..', '..', '..', 'data', 'aq003v2', 'hash-anchors.log');

function readOpenPaperSignals(forwardLogPath) {
  if (!fs.existsSync(forwardLogPath)) return [];
  const lines = fs.readFileSync(forwardLogPath, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
  const opened = new Map();
  const closedIds = new Set();

  for (const line of lines) {
    try {
      const rec = JSON.parse(line);
      if (rec.event === 'PAPER_SIGNAL_OPENED' && rec.signalId) {
        opened.set(rec.signalId, rec);
      } else if (rec.event === 'PAPER_TRADE_CLOSED' && rec.signalId) {
        closedIds.add(rec.signalId);
      }
    } catch {
      // ignore malformed line
    }
  }

  const openList = [];
  for (const [id, sig] of opened.entries()) {
    if (!closedIds.has(id)) openList.push(sig);
  }
  return openList;
}

class PaperScanScheduler {
  constructor(options = {}) {
    this.dataFeed = options.dataFeed || new MarketDataFeed();
    this.universe = options.universe || ADVISOR_STOCK_UNIVERSE;
    this.forwardLogPath = options.forwardLogPath || DEFAULT_FORWARD_LOG_PATH;
    this.tradeLogPath = options.tradeLogPath || DEFAULT_TRADE_LOG_PATH;
    this.anchorPath = options.anchorPath || DEFAULT_ANCHOR_PATH;
    this.pollIntervalMs = options.pollIntervalMs || 15 * 60 * 1000;
    this.minCalibratedProb = options.minCalibratedProb ?? 0;
    this.timer = null;
    this.isRunning = false;
  }

  async runDailyCycle(options = {}) {
    const now = options.now || new Date();
    const sessionStatus = getMarketSessionStatus(now, options.extraHolidays || []);
    const openedSignals = [];
    const closedOutcomes = [];
    const closedSymbolsThisCycle = new Set();

    // 1. Track outcomes of any existing open paper signals first
    const openSignals = readOpenPaperSignals(this.forwardLogPath);
    for (const sig of openSignals) {
      let bars = [];
      try {
        bars = await this.dataFeed.fetchCandles(sig.symbol, '1d', '1mo');
      } catch {
        bars = [];
      }
      const subsequentBars = bars.filter(b => b.timestamp > sig.entryBarTs);
      if (subsequentBars.length > 0) {
        const res = trackSignalOutcome(sig, subsequentBars, { forwardLogPath: this.forwardLogPath });
        if (res.closed) {
          closedSymbolsThisCycle.add(sig.symbol);
          closedOutcomes.push({ signalId: sig.signalId, instrument: sig.instrument, outcome: res.record.outcome, netPnl: res.record.netPnl });
        }
      }
    }

    // 2. Only scan for new stock-swing setups during live market hours
    if (sessionStatus.isMarketHours) {
      let niftyBars = [];
      try {
        niftyBars = await this.dataFeed.fetchCandles(BENCHMARK_SYMBOL, '1d', '6mo');
      } catch {
        niftyBars = [];
      }

      const stillOpenSymbols = new Set(
        readOpenPaperSignals(this.forwardLogPath).map(s => s.symbol)
      );

      if (niftyBars.length >= 30) {
        for (const item of this.universe) {
          if (stillOpenSymbols.has(item.symbol) || closedSymbolsThisCycle.has(item.symbol)) continue;
          let stockBars = [];
          try {
            stockBars = await this.dataFeed.fetchCandles(item.symbol, '1d', '6mo');
          } catch {
            continue;
          }
          if (!stockBars || stockBars.length < 30) continue;

          const lastBar = stockBars[stockBars.length - 1];
          const causalNifty = niftyBars.filter(b => b.timestamp <= lastBar.timestamp);
          if (causalNifty.length < 30) continue;

          const evalRes = evaluateSelectiveSetup(item.symbol, stockBars, causalNifty, {
            minCalibratedProb: this.minCalibratedProb
          });
          if (evalRes.decision === 'TRADE') {
            const nCtx = analyzeMarketContext(causalNifty.slice(-65), { adxThreshold: 22 });
            const niftyAdx14 = nCtx.valid && Number.isFinite(nCtx.adx) ? Number(nCtx.adx.toFixed(2)) : null;
            const adxGe22 = niftyAdx14 !== null ? niftyAdx14 >= 22 : false;
            const signalId = `SIG-${item.symbol.replace('.NS', '')}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
            const record = appendHashChainedEntry(this.forwardLogPath, {
              event: 'PAPER_SIGNAL_OPENED',
              mode: 'PAPER_ONLY',
              signalId,
              symbol: item.symbol,
              instrument: item.symbol.replace('.NS', ''),
              action: evalRes.action,
              entry: evalRes.price,
              stopLoss: evalRes.stopLoss,
              target: evalRes.target1,
              size: evalRes.qty,
              entryBarTs: lastBar.timestamp,
              calibratedProb: evalRes.calibratedProb,
              niftyAdx14,
              adx_ge_22: adxGe22,
              openedAt: now.toISOString()
            });
            openedSignals.push(record);
            stillOpenSymbols.add(item.symbol);
          }
        }
      }
    }

    // 3. Write daily SHA-256 hash anchor line for both JSONL logs
    const anchor = writeDailyHashAnchor({
      anchorPath: this.anchorPath,
      tradeLogPath: this.tradeLogPath,
      forwardLogPath: this.forwardLogPath,
      now
    });

    return {
      mode: 'PAPER_ONLY',
      session: sessionStatus.session,
      scanned: sessionStatus.isMarketHours,
      openedCount: openedSignals.length,
      closedCount: closedOutcomes.length,
      openedSignals,
      closedOutcomes,
      anchor
    };
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.timer = setInterval(() => {
      this.runDailyCycle().catch(() => {});
    }, this.pollIntervalMs);
    if (this.timer.unref) this.timer.unref();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.isRunning = false;
  }
}

module.exports = {
  PaperScanScheduler,
  readOpenPaperSignals
};
