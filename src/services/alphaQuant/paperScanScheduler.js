/**
 * 🦅 GARUDA QUANT — DAILY PAPER-SCAN & OUTCOME TRACKER SCHEDULER
 *
 * Scope: STRICTLY PAPER ONLY (AQ-004). Zero live broker orders.
 * Backtest-matched execution convention:
 * - Scans POST_MARKET (16:00 IST) on today's closed daily bar `t` -> logs `PAPER_SIGNAL_PENDING`.
 * - On the next trading day's run when bar `t+1` (`timestamp > signalBarTs`) exists -> fills at
 *   `t+1` ASLI `open` and logs `PAPER_SIGNAL_OPENED` (never enters at signal-bar close).
 * - Tracks open `PAPER_SIGNAL_OPENED` signals on subsequent bars (`timestamp > entryBarTs`).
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
const DEFAULT_RUN_LOG_PATH = path.join(__dirname, '..', '..', '..', 'data', 'aq003v2', 'scanner-runs.jsonl');

function readForwardSignalStates(forwardLogPath) {
  if (!fs.existsSync(forwardLogPath)) return { pending: [], open: [] };
  const lines = fs.readFileSync(forwardLogPath, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
  const pendingMap = new Map();
  const openedMap = new Map();
  const closedIds = new Set();

  for (const line of lines) {
    try {
      const rec = JSON.parse(line);
      if (rec.event === 'PAPER_SIGNAL_PENDING' && rec.signalId) {
        pendingMap.set(rec.signalId, rec);
      } else if (rec.event === 'PAPER_SIGNAL_OPENED' && rec.signalId) {
        pendingMap.delete(rec.signalId);
        openedMap.set(rec.signalId, rec);
      } else if (rec.event === 'PAPER_TRADE_CLOSED' && rec.signalId) {
        pendingMap.delete(rec.signalId);
        closedIds.add(rec.signalId);
      }
    } catch {
      // ignore malformed line
    }
  }

  const open = [];
  for (const [id, sig] of openedMap.entries()) {
    if (!closedIds.has(id)) open.push(sig);
  }
  return { pending: Array.from(pendingMap.values()), open };
}

function readOpenPaperSignals(forwardLogPath) {
  return readForwardSignalStates(forwardLogPath).open;
}

function readPendingPaperSignals(forwardLogPath) {
  return readForwardSignalStates(forwardLogPath).pending;
}

function toIstDateKey(tsSec) {
  return new Date((tsSec + 330 * 60) * 1000).toISOString().slice(0, 10);
}

function readLastScannedBarDateIst(runLogPath) {
  if (!runLogPath || !fs.existsSync(runLogPath)) return null;
  const lines = fs.readFileSync(runLogPath, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
  let last = null;
  for (const line of lines) {
    try {
      const rec = JSON.parse(line);
      if (rec.scanned === true) {
        const d = rec.scannedBarDateIst !== undefined ? rec.scannedBarDateIst : rec.dateIst;
        if (d && (!last || d > last)) last = d;
      }
    } catch {
      // ignore malformed line
    }
  }
  return last;
}

class PaperScanScheduler {
  constructor(options = {}) {
    this.dataFeed = options.dataFeed || new MarketDataFeed();
    this.universe = options.universe || ADVISOR_STOCK_UNIVERSE;
    this.forwardLogPath = options.forwardLogPath || DEFAULT_FORWARD_LOG_PATH;
    this.tradeLogPath = options.tradeLogPath || DEFAULT_TRADE_LOG_PATH;
    this.anchorPath = options.anchorPath || DEFAULT_ANCHOR_PATH;
    this.runLogPath = options.runLogPath || DEFAULT_RUN_LOG_PATH;
    this.pollIntervalMs = options.pollIntervalMs || 15 * 60 * 1000;
    this.minCalibratedProb = options.minCalibratedProb ?? 0;
    this.timer = null;
    this.isRunning = false;
  }

  async runDailyCycle(options = {}) {
    const now = options.now || new Date();
    const sessionStatus = getMarketSessionStatus(now, options.extraHolidays || []);
    const pendingSignals = [];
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
        const res = trackSignalOutcome(sig, subsequentBars, { forwardLogPath: this.forwardLogPath, now });
        if (res.closed) {
          closedSymbolsThisCycle.add(sig.symbol);
          closedOutcomes.push({ signalId: sig.signalId, instrument: sig.instrument, outcome: res.record.outcome, netPnl: res.record.netPnl });
        }
      }
    }

    // 2. Fill any pending signals using next trading day's ASLI open (t+1 bar)
    const pendingList = readPendingPaperSignals(this.forwardLogPath);
    for (const pSig of pendingList) {
      let bars = [];
      try {
        bars = await this.dataFeed.fetchCandles(pSig.symbol, '1d', '1mo');
      } catch {
        bars = [];
      }
      const nextBars = bars.filter(b => b.timestamp > pSig.signalBarTs).sort((a, b) => a.timestamp - b.timestamp);
      if (nextBars.length > 0 && Number.isFinite(nextBars[0].open) && nextBars[0].open > 0) {
        const entryBar = nextBars[0];
        const entry = Number(entryBar.open.toFixed(2));
        const slDist = Number(pSig.slDist || (pSig.signalClose - pSig.stopLoss));
        const tpDist = Number(pSig.tpDist || (pSig.target - pSig.signalClose));
        const stopLoss = Number((entry - slDist).toFixed(2));
        const target = Number((entry + tpDist).toFixed(2));
        const openedRec = appendHashChainedEntry(this.forwardLogPath, {
          event: 'PAPER_SIGNAL_OPENED',
          mode: 'PAPER_ONLY',
          signalId: pSig.signalId,
          symbol: pSig.symbol,
          instrument: pSig.instrument,
          action: pSig.action,
          entry,
          stopLoss,
          target,
          size: pSig.size,
          signalBarTs: pSig.signalBarTs,
          entryBarTs: entryBar.timestamp,
          calibratedProb: pSig.calibratedProb,
          niftyAdx14: pSig.niftyAdx14,
          adx_ge_22: pSig.adx_ge_22,
          openedAt: now.toISOString()
        });
        openedSignals.push(openedRec);
      }
    }

    // 3. Scan for NEW setups on the latest strictly CLOSED daily bar `t`
    //    - POST_MARKET: today's daily bar (barDateIst <= sessionStatus.dateKey) is closed.
    //    - PRE_MARKET / MARKET_HOURS / CLOSED_WEEKEND_HOLIDAY (catch-up): only allow catch-up scan
    //      on strictly closed daily bars (barDateIst < sessionStatus.dateKey during active trading days)
    //      if that bar date has not already been scanned (prevents look-ahead bias & duplicate scans).
    const allowCatchUp = options.catchUp !== false;
    const isPostMarket = sessionStatus.session === 'POST_MARKET';
    const lastScannedBarDateIst = readLastScannedBarDateIst(this.runLogPath);

    let niftyBars = [];
    let closedNiftyBars = [];
    let lastClosedBarDateIst = null;
    let isCatchUp = false;
    let shouldScan = isPostMarket;

    if (isPostMarket || allowCatchUp) {
      try {
        niftyBars = await this.dataFeed.fetchCandles(BENCHMARK_SYMBOL, '1d', '6mo');
      } catch {
        niftyBars = [];
      }

      const mustBeStrictlyBeforeToday = sessionStatus.session === 'PRE_MARKET' || sessionStatus.session === 'MARKET_HOURS';
      closedNiftyBars = niftyBars.filter(b => {
        if (!b || !Number.isFinite(b.timestamp)) return false;
        const barDateIst = toIstDateKey(b.timestamp);
        return mustBeStrictlyBeforeToday ? barDateIst < sessionStatus.dateKey : barDateIst <= sessionStatus.dateKey;
      });

      if (closedNiftyBars.length > 0) {
        lastClosedBarDateIst = toIstDateKey(closedNiftyBars[closedNiftyBars.length - 1].timestamp);
      }

      if (!isPostMarket && allowCatchUp && lastClosedBarDateIst) {
        if (!lastScannedBarDateIst || lastClosedBarDateIst > lastScannedBarDateIst) {
          shouldScan = true;
          isCatchUp = true;
        }
      }
    }

    let didScan = false;
    if (shouldScan) {
      const activeStates = readForwardSignalStates(this.forwardLogPath);
      const occupiedSymbols = new Set([
        ...activeStates.open.map(s => s.symbol),
        ...activeStates.pending.map(s => s.symbol)
      ]);

      const mustBeStrictlyBeforeToday = sessionStatus.session === 'PRE_MARKET' || sessionStatus.session === 'MARKET_HOURS';

      if (closedNiftyBars.length >= 30) {
        didScan = true;
        for (const item of this.universe) {
          if (occupiedSymbols.has(item.symbol) || closedSymbolsThisCycle.has(item.symbol)) continue;
          let rawStockBars = [];
          try {
            rawStockBars = await this.dataFeed.fetchCandles(item.symbol, '1d', '6mo');
          } catch {
            continue;
          }
          const stockBars = rawStockBars.filter(b => {
            if (!b || !Number.isFinite(b.timestamp)) return false;
            const barDateIst = toIstDateKey(b.timestamp);
            return mustBeStrictlyBeforeToday ? barDateIst < sessionStatus.dateKey : barDateIst <= sessionStatus.dateKey;
          });
          if (stockBars.length < 30) continue;

          const lastBar = stockBars[stockBars.length - 1];
          const causalNifty = closedNiftyBars.filter(b => b.timestamp <= lastBar.timestamp);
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
              event: 'PAPER_SIGNAL_PENDING',
              mode: 'PAPER_ONLY',
              signalId,
              symbol: item.symbol,
              instrument: item.symbol.replace('.NS', ''),
              action: evalRes.action,
              signalClose: evalRes.price,
              slDist: evalRes.slDist,
              tpDist: evalRes.tpDist,
              stopLoss: evalRes.stopLoss,
              target: evalRes.target1,
              size: evalRes.qty,
              signalBarTs: lastBar.timestamp,
              calibratedProb: evalRes.calibratedProb,
              niftyAdx14,
              adx_ge_22: adxGe22,
              isCatchUp,
              createdAt: now.toISOString()
            });
            pendingSignals.push(record);
            occupiedSymbols.add(item.symbol);
          }
        }
      }
    }

    // 4. Write daily SHA-256 hash anchor line & record scanner run
    const anchor = writeDailyHashAnchor({
      anchorPath: this.anchorPath,
      tradeLogPath: this.tradeLogPath,
      forwardLogPath: this.forwardLogPath,
      now
    });

    if (this.runLogPath && (!sessionStatus.isClosed || didScan)) {
      fs.mkdirSync(path.dirname(this.runLogPath), { recursive: true });
      fs.appendFileSync(this.runLogPath, JSON.stringify({
        dateIst: sessionStatus.dateKey,
        scannedBarDateIst: didScan ? lastClosedBarDateIst : null,
        session: sessionStatus.session,
        scanned: didScan,
        isCatchUp: didScan ? isCatchUp : false,
        pendingCount: pendingSignals.length,
        openedCount: openedSignals.length,
        closedCount: closedOutcomes.length,
        ranAt: now.toISOString()
      }) + '\n', 'utf8');
    }

    return {
      mode: 'PAPER_ONLY',
      session: sessionStatus.session,
      scanned: didScan,
      isCatchUp: didScan ? isCatchUp : false,
      scannedBarDateIst: didScan ? lastClosedBarDateIst : null,
      pendingCount: pendingSignals.length,
      openedCount: openedSignals.length,
      closedCount: closedOutcomes.length,
      pendingSignals,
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
  readOpenPaperSignals,
  readPendingPaperSignals,
  readForwardSignalStates
};
