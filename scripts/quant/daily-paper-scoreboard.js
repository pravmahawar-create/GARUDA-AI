/**
 * 🦅 GARUDA QUANT — DAILY PAPER SCOREBOARD (HINDI / PAPER ONLY)
 * - Reads data/aq003v2/gq-expectancy-forward-paper.jsonl and missed-runs.log.
 * - Sends to Telegram ONLY when a signal opened/closed today OR on Friday weekly summary
 *   (and ONLY when --send flag is explicitly passed).
 */

const fs = require('fs');
const path = require('path');
const { MarketDataFeed, BENCHMARK_SYMBOL } = require('../../src/services/alphaQuant/marketDataFeed');
const { readOpenPaperSignals, readPendingPaperSignals } = require('../../src/services/alphaQuant/paperScanScheduler');
const { readMissedRuns, DEFAULT_MISSED_LOG } = require('./check-missed-runs');
const { loadFrozenCaps, DEFAULT_KILL_SWITCH_PATH } = require('../../src/services/alphaQuant/execution/hardRiskCaps');

const DEFAULT_FWD_LOG = path.join(__dirname, '..', '..', 'data', 'aq003v2', 'gq-expectancy-forward-paper.jsonl');

function getIstDateKey(date = new Date()) {
  const ist = new Date(date.getTime() + 330 * 60000);
  return ist.toISOString().slice(0, 10);
}

function isIstFriday(date = new Date()) {
  const ist = new Date(date.getTime() + 330 * 60000);
  return ist.getUTCDay() === 5;
}

async function buildScoreboard(options = {}) {
  const now = options.now || new Date();
  const todayIst = getIstDateKey(now);
  const fwdLogPath = options.forwardLogPath || DEFAULT_FWD_LOG;
  const missedLogPath = options.missedLogPath || DEFAULT_MISSED_LOG;

  const opened = [];
  const closed = [];
  if (fs.existsSync(fwdLogPath)) {
    const lines = fs.readFileSync(fwdLogPath, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
    for (const line of lines) {
      try {
        const rec = JSON.parse(line);
        if (rec.event === 'PAPER_SIGNAL_OPENED') opened.push(rec);
        else if (rec.event === 'PAPER_TRADE_CLOSED') closed.push(rec);
      } catch {
        // skip malformed
      }
    }
  }

  const todayOpened = opened.filter(r => r.openedAt && getIstDateKey(new Date(r.openedAt)) === todayIst);
  const todayClosed = closed.filter(r => r.timestamp && getIstDateKey(new Date(r.timestamp)) === todayIst);
  const openCount = readOpenPaperSignals(fwdLogPath).length;
  const pendingCount = readPendingPaperSignals(fwdLogPath).length;
  const nClosed = closed.length;
  const missedDays = readMissedRuns(missedLogPath).size;

  let statsLine = 'bahut kam data (N < 10)';
  if (nClosed >= 10) {
    const netPnl = closed.reduce((s, t) => s + Number(t.netPnl || 0), 0);
    const exp = (netPnl / nClosed).toFixed(2);
    const gw = closed.filter(t => Number(t.netPnl || 0) > 0).reduce((s, t) => s + Number(t.netPnl || 0), 0);
    const gl = Math.abs(closed.filter(t => Number(t.netPnl || 0) <= 0).reduce((s, t) => s + Number(t.netPnl || 0), 0));
    const pf = gl > 0 ? (gw / gl).toFixed(2) : (gw > 0 ? '999' : '0.00');
    statsLine = `Expectancy: Rs ${exp}/trade | PF: ${pf} | Net PnL: Rs ${netPnl.toFixed(2)}`;
  }

  let niftyText = 'N/A (abhi forward period start nahi hua)';
  if (opened.length > 0 && options.fetchNifty !== false) {
    try {
      const feed = options.dataFeed || new MarketDataFeed();
      const bars = await feed.fetchCandles(BENCHMARK_SYMBOL, '1d', '6mo');
      const firstTs = Math.min(...opened.map(o => Number(o.entryBarTs || Infinity)).filter(Number.isFinite));
      const periodBars = bars.filter(b => b.timestamp >= firstTs);
      if (periodBars.length >= 2) {
        const startC = periodBars[0].close;
        const endC = periodBars[periodBars.length - 1].close;
        const ret = (((endC - startC) / startC) * 100).toFixed(2);
        niftyText = `${ret}% (${startC} -> ${endC})`;
      } else {
        niftyText = 'bahut kam data (same-day / <2 bars)';
      }
    } catch (err) {
      niftyText = `unavailable (${err.message})`;
    }
  }

  const isFriday = isIstFriday(now);
  const shouldSend = todayOpened.length > 0 || todayClosed.length > 0 || isFriday;

  const netPnlAll = closed.reduce((s, t) => s + Number(t.netPnl || 0), 0);
  const stratPnlOver100kPct = Number(((netPnlAll / 100000) * 100).toFixed(2));
  let eq = 100000, peak = 100000, stratMaxDdPct = 0;
  for (const t of closed) {
    eq += Number(t.netPnl || 0);
    if (eq > peak) peak = eq;
    const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0;
    if (dd > stratMaxDdPct) stratMaxDdPct = dd;
  }
  stratMaxDdPct = Number(stratMaxDdPct.toFixed(2));

  let niftyMaxDdText = 'N/A';
  if (opened.length > 0 && options.fetchNifty !== false && !niftyText.startsWith('unavailable') && !niftyText.startsWith('bahut kam')) {
    try {
      const feed = options.dataFeed || new MarketDataFeed();
      const bars = await feed.fetchCandles(BENCHMARK_SYMBOL, '1d', '6mo');
      const firstTs = Math.min(...opened.map(o => Number(o.entryBarTs || Infinity)).filter(Number.isFinite));
      const periodBars = bars.filter(b => b.timestamp >= firstTs);
      if (periodBars.length >= 2) {
        let nPeak = periodBars[0].close, nMaxDd = 0;
        for (const b of periodBars) {
          if (b.close > nPeak) nPeak = b.close;
          const dd = ((nPeak - b.close) / nPeak) * 100;
          if (dd > nMaxDd) nMaxDd = dd;
        }
        niftyMaxDdText = `${nMaxDd.toFixed(2)}%`;
      }
    } catch {
      niftyMaxDdText = 'unavailable';
    }
  }

  const caps = loadFrozenCaps();
  const dailyLossLimitInr = caps.maxLossPerDayInr;
  const todayClosedLossInr = Number(Math.abs(
    todayClosed.filter(t => Number(t.netPnl || 0) < 0).reduce((s, t) => s + Number(t.netPnl || 0), 0)
  ).toFixed(2));
  let killSwitchEngaged = false;
  const ksPath = options.killSwitchPath || DEFAULT_KILL_SWITCH_PATH;
  if (ksPath && fs.existsSync(ksPath)) {
    try {
      killSwitchEngaged = JSON.parse(fs.readFileSync(ksPath, 'utf8'))?.engaged === true;
    } catch {
      killSwitchEngaged = true;
    }
  }
  const dailyLimitHit = todayClosedLossInr >= dailyLossLimitInr || killSwitchEngaged;

  const message = [
    `📊 [PAPER ONLY] GARUDA QUANT DAILY SCOREBOARD (${todayIst})`,
    `• Aaj ke naye signals (opened): ${todayOpened.length} | Pending (t+1 open): ${pendingCount}`,
    `• Abhi open signals: ${openCount}`,
    `• Closed trades: ${nClosed}/60`,
    `• Missed days: ${missedDays}`,
    `• Aaj ka nuksan limit: Rs ${dailyLossLimitInr} (Aaj ka nuksan: Rs ${todayClosedLossInr})`,
    ...(dailyLimitHit ? ['🛑 aaj ke liye bas, kal dekhenge'] : []),
    `• Running Performance: ${statsLine}`,
    `• Strategy P&L/100k: ${stratPnlOver100kPct}% | Max DD: ${stratMaxDdPct}%`,
    `• Same-Period NIFTY Buy & Hold: ${niftyText} | Max DD: ${niftyMaxDdText}`,
    `⚠️ Sirf PAPER tracking hai — koi live order ya prediction nahi.`
  ].join('\n');

  return {
    todayIst,
    todayOpenedCount: todayOpened.length,
    todayClosedCount: todayClosed.length,
    openCount,
    pendingCount,
    closedCount: nClosed,
    missedDays,
    dailyLossLimitInr,
    todayClosedLossInr,
    dailyLimitHit,
    shouldSend,
    isFriday,
    statsLine,
    stratPnlOver100kPct,
    stratMaxDdPct,
    niftyText,
    niftyMaxDdText,
    message
  };
}

async function main() {
  const send = process.argv.includes('--send');
  const res = await buildScoreboard();
  console.log('=== DAILY SCOREBOARD DRY-RUN ===');
  console.log(`shouldSend: ${res.shouldSend} (opened=${res.todayOpenedCount}, closed=${res.todayClosedCount}, friday=${res.isFriday})`);
  console.log(res.message);
  if (send && res.shouldSend) {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    const chatId = process.env.TELEGRAM_CHAT_ID || process.env.FOUNDER_TELEGRAM_ID;
    if (!token || !chatId) {
      console.error('Telegram env missing (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID) — not sent.');
      process.exit(1);
    }
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text: res.message })
    });
    console.log('Telegram HTTP:', resp.status);
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error('Scoreboard failed:', err);
    process.exit(1);
  });
}

module.exports = { buildScoreboard };
