/**
 * 🦅 GARUDA QUANT — DAILY HINDI/HINGLISH MARKET ADVISOR
 * Mission GQ-ACCURACY-AND-DAILY-ADVISOR-001
 *
 * Generates a crystal-clear, jargon-free daily market plan in simple Hindi/Hinglish:
 * "Bhaiya, aaj market mein kya karna hai aur kya nahi karna hai."
 *
 * Governance:
 * - AQ-004 PAPER ONLY permanently enforced (zero live broker orders).
 * - Uses genuine, timestamped market data with explicit VERIFIED / PARTIAL / UNKNOWN labels.
 * - Never fabricates prices, signals, fills, or profit guarantees.
 * - Tracks every signal & NO-TRADE decision in daily-advisor-history.jsonl.
 */

const fs = require('fs');
const path = require('path');
const { MarketDataFeed, BENCHMARK_SYMBOL } = require('./marketDataFeed');
const { analyzeMarketContext, estimateRoundTripCost } = require('./math/signalIntelligenceFilter');
const { AlphaIndiaAgent } = require('./agents/alphaIndiaAgent');
const { AlphaPositionalSwingAgent } = require('./agents/alphaPositionalSwingAgent');

const BANKNIFTY_SYMBOL = '^NSEBANK';
const SP500_SYMBOL = '^GSPC';
const GOLD_SYMBOL = 'GC=F';
const USDINR_SYMBOL = 'USDINR=X';

// Clean, high-liquidity NSE universe (verified Yahoo Finance tickers, zero 404s)
const ADVISOR_STOCK_UNIVERSE = [
  { symbol: 'RELIANCE.NS', name: 'Reliance Industries', sector: 'Energy' },
  { symbol: 'HDFCBANK.NS', name: 'HDFC Bank', sector: 'Banking' },
  { symbol: 'ICICIBANK.NS', name: 'ICICI Bank', sector: 'Banking' },
  { symbol: 'SBIN.NS', name: 'SBI', sector: 'Banking' },
  { symbol: 'AXISBANK.NS', name: 'Axis Bank', sector: 'Banking' },
  { symbol: 'KOTAKBANK.NS', name: 'Kotak Mahindra Bank', sector: 'Banking' },
  { symbol: 'BAJFINANCE.NS', name: 'Bajaj Finance', sector: 'Finance' },
  { symbol: 'TCS.NS', name: 'TCS', sector: 'IT' },
  { symbol: 'INFY.NS', name: 'Infosys', sector: 'IT' },
  { symbol: 'LT.NS', name: 'Larsen & Toubro', sector: 'Infra' },
  { symbol: 'BHARTIARTL.NS', name: 'Bharti Airtel', sector: 'Telecom' },
  { symbol: 'SUNPHARMA.NS', name: 'Sun Pharma', sector: 'Pharma' },
  { symbol: 'MARUTI.NS', name: 'Maruti Suzuki', sector: 'Auto' },
  { symbol: 'M&M.NS', name: 'Mahindra & Mahindra', sector: 'Auto' },
  { symbol: 'TITAN.NS', name: 'Titan', sector: 'Consumer' },
  { symbol: 'ITC.NS', name: 'ITC', sector: 'Consumer' },
  { symbol: 'TATASTEEL.NS', name: 'Tata Steel', sector: 'Metals' },
  { symbol: 'ADANIPORTS.NS', name: 'Adani Ports', sector: 'Infra' }
];

const HISTORY_LOG_PATH = path.join(__dirname, '..', '..', '..', 'data', 'aq003v2', 'daily-advisor-history.jsonl');
const MAX_STALE_MINUTES = 10;

function toIstDateKey(tsSec) {
  return new Date((tsSec + 330 * 60) * 1000).toISOString().slice(0, 10);
}

function computePreviousClosedDailyPivots(bars = [], todayIstDateKey) {
  if (!Array.isArray(bars) || bars.length === 0) return null;
  const closed = bars.filter(b => b && Number.isFinite(b.timestamp) && toIstDateKey(b.timestamp) < todayIstDateKey);
  if (closed.length === 0) return null;

  const prevDate = toIstDateKey(closed[closed.length - 1].timestamp);
  const prevDayBars = closed.filter(b => toIstDateKey(b.timestamp) === prevDate);
  const high = Math.max(...prevDayBars.map(b => b.high));
  const low = Math.min(...prevDayBars.map(b => b.low));
  const close = prevDayBars[prevDayBars.length - 1].close;
  const p = (high + low + close) / 3;

  return {
    dateKey: prevDate,
    P: Number(p.toFixed(2)),
    R1: Number((2 * p - low).toFixed(2)),
    R2: Number((p + (high - low)).toFixed(2)),
    R3: Number((high + 2 * (p - low)).toFixed(2)),
    S1: Number((2 * p - high).toFixed(2)),
    S2: Number((p - (high - low)).toFixed(2)),
    S3: Number((low - 2 * (high - p)).toFixed(2))
  };
}

async function resolveMaxLossFooter(options = {}) {
  try {
    if (options.broker && typeof options.broker.getFunds === 'function') {
      const funds = await options.broker.getFunds();
      const bal = Number(funds?.availableBalance);
      if (Number.isFinite(bal) && bal > 0) {
        const { loadFrozenCaps } = require('./execution/hardRiskCaps');
        const caps = loadFrozenCaps();
        const effective = Math.min(caps.maxLossPerDayInr, bal * 0.01);
        return `Aaj ka max nuksan: Rs ${Number(effective.toFixed(2))}`;
      }
    }
  } catch {
    // fallback to paper mode label
  }
  return 'Aaj ka max nuksan: limit: paper mode';
}

const HOLIDAYS_CONFIG_PATH = path.join(__dirname, '..', '..', 'config', 'nseHolidays.json');

function loadNseHolidays(configPath = HOLIDAYS_CONFIG_PATH) {
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    const all = [];
    if (raw && raw.holidays && typeof raw.holidays === 'object') {
      for (const yearList of Object.values(raw.holidays)) {
        if (Array.isArray(yearList)) all.push(...yearList);
      }
    }
    return new Set(all);
  } catch {
    return new Set();
  }
}

// Loaded from src/config/nseHolidays.json (2026-2027 NSE trading holidays, IST YYYY-MM-DD)
const NSE_HOLIDAYS = loadNseHolidays();

function getMarketSessionStatus(now = new Date(), extraHolidays = []) {
  const ist = new Date(now.getTime() + 330 * 60000);
  const day = ist.getUTCDay(); // 0 = Sun, 6 = Sat
  const dateKey = ist.toISOString().slice(0, 10);
  const totalMinutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const isWeekend = day === 0 || day === 6;
  const isHoliday = NSE_HOLIDAYS.has(dateKey) || extraHolidays.includes(dateKey);

  if (isWeekend || isHoliday) {
    return {
      session: 'CLOSED_WEEKEND_HOLIDAY',
      dateKey,
      isMarketHours: false,
      isPreMarket: false,
      isClosed: true,
      label: isWeekend ? 'MARKET CLOSED (Weekend)' : 'MARKET CLOSED (Holiday)'
    };
  }
  if (totalMinutes < 555) { // Before 09:15 IST
    return {
      session: 'PRE_MARKET',
      dateKey,
      isMarketHours: false,
      isPreMarket: true,
      isClosed: false,
      label: 'PRE-MARKET (pichhla close)'
    };
  }
  if (totalMinutes <= 930) { // 09:15 - 15:30 IST
    return {
      session: 'MARKET_HOURS',
      dateKey,
      isMarketHours: true,
      isPreMarket: false,
      isClosed: false,
      label: 'LIVE MARKET HOURS'
    };
  }
  return {
    session: 'POST_MARKET',
    dateKey,
    isMarketHours: false,
    isPreMarket: false,
    isClosed: true,
    label: 'POST-MARKET (aaj ka close)'
  };
}

function formatIstDate(date = new Date()) {
  const ist = new Date(date.getTime() + 330 * 60000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  const mmm = months[ist.getUTCMonth()];
  const yyyy = ist.getUTCFullYear();
  const dayName = days[ist.getUTCDay()];
  const hh = String(ist.getUTCHours()).padStart(2, '0');
  const min = String(ist.getUTCMinutes()).padStart(2, '0');
  return `${dd} ${mmm} ${yyyy} (${dayName}), ${hh}:${min} IST`;
}

function classifyMoodHindi(niftyCtx, vixVal) {
  if (!niftyCtx || !niftyCtx.valid) {
    return {
      moodLine: 'Market data abhi poori tarah clear nahi hai — savdhani rakhein.',
      trendBias: 'SIDEWAYS'
    };
  }
  if (vixVal >= 20) {
    return {
      moodLine: `Market mein tez utar-chadhav (High Volatility, VIX ${vixVal}) hai — bada risk lena khatarnak hai.`,
      trendBias: 'HIGH_VOLATILITY'
    };
  }
  if (niftyCtx.adx < 22) {
    return {
      moodLine: 'Market abhi SIDEWAYS (ek range mein ghoom raha hai, ADX kamzor hai) — bina clear breakout ke fasne ka risk hai.',
      trendBias: 'SIDEWAYS'
    };
  }
  if (niftyCtx.superTrendDirection === 'BULLISH' && niftyCtx.plusDI > niftyCtx.minusDI) {
    return {
      moodLine: 'Market mein UPAR jaane (Bullish) ke signals hain — lekin sirf confirmation par hi kaam karein.',
      trendBias: 'BULLISH'
    };
  }
  if (niftyCtx.superTrendDirection === 'BEARISH' && niftyCtx.minusDI > niftyCtx.plusDI) {
    return {
      moodLine: 'Market mein NEECHE jaane (Bearish) ka dabav hai — jaldi kharidari karne se bachein.',
      trendBias: 'BEARISH'
    };
  }
  return {
    moodLine: 'Market abhi mixed / sideways signals de raha hai — wait karna behtar hai.',
    trendBias: 'SIDEWAYS'
  };
}

class DailyMarketAdvisor {
  constructor(options = {}) {
    this.dataFeed = options.dataFeed || new MarketDataFeed();
    this.indiaAgent = options.indiaAgent || new AlphaIndiaAgent({ productionThreshold: 76 });
    this.swingAgent = options.swingAgent || new AlphaPositionalSwingAgent({ productionThreshold: 76 });
    this.capitalInr = options.capitalInr || 100000;
    this.maxRiskPerTradeInr = options.maxRiskPerTradeInr || 1000; // 1% strict RiskSentinel cap
    this.universe = options.universe || ADVISOR_STOCK_UNIVERSE;
  }

  async _safeFetch(symbol, interval, range) {
    try {
      const candles = await this.dataFeed.fetchCandles(symbol, interval, range);
      return Array.isArray(candles) ? candles : [];
    } catch (e) {
      return [];
    }
  }

  async generateDailyPlan(options = {}) {
    const now = options.now ? new Date(options.now) : new Date();
    const dateStr = formatIstDate(now);
    const sessionStatus = getMarketSessionStatus(now, options.holidays || []);

    // 1. Fetch Index, VIX & Global Cues in parallel
    const [nifty1h, bankNifty1h, vixData, sp500, gold, usdinr] = await Promise.all([
      this._safeFetch(BENCHMARK_SYMBOL, '1h', '1mo'),
      this._safeFetch(BANKNIFTY_SYMBOL, '1h', '1mo'),
      this.dataFeed.fetchIndiaVix().catch(() => ({ vix: null, regime: 'UNKNOWN' })),
      this._safeFetch(SP500_SYMBOL, '1d', '1mo'),
      this._safeFetch(GOLD_SYMBOL, '1d', '1mo'),
      this._safeFetch(USDINR_SYMBOL, '1d', '1mo')
    ]);

    const niftyCtx = nifty1h.length >= 30 ? analyzeMarketContext(nifty1h, { adxThreshold: 22 }) : { valid: false };
    const bankCtx = bankNifty1h.length >= 30 ? analyzeMarketContext(bankNifty1h, { adxThreshold: 22 }) : { valid: false };

    const vixVal = vixData && typeof vixData.vix === 'number' ? Number(vixData.vix.toFixed(2)) : null;
    const vixIsFallback = Boolean(!vixData || vixData.isFallback === true || vixData.isLive === false || vixVal === null);
    const moodInfo = classifyMoodHindi(niftyCtx, vixVal || 14);

    // Data freshness check: 10-min stale rule applies ONLY during market hours (09:15-15:30 IST, trading days)
    let freshnessLabel = 'UNKNOWN';
    let lastTickAgeMin = null;
    if (niftyCtx.valid && niftyCtx.timestampMs) {
      lastTickAgeMin = Math.max(0, Math.round((now.getTime() - niftyCtx.timestampMs) / 60000));
    }

    if (sessionStatus.isMarketHours) {
      if (lastTickAgeMin !== null && lastTickAgeMin <= MAX_STALE_MINUTES) {
        freshnessLabel = 'VERIFIED';
      } else {
        freshnessLabel = 'STALE';
      }
    } else if (sessionStatus.isPreMarket) {
      freshnessLabel = 'PRE-MARKET (pichhla close)';
    } else {
      freshnessLabel = sessionStatus.label;
    }

    // Global cues summary
    const spLast = sp500.length >= 2 ? ((sp500[sp500.length - 1].close - sp500[sp500.length - 2].close) / sp500[sp500.length - 2].close * 100).toFixed(2) : null;
    const goldLast = gold.length >= 1 ? gold[gold.length - 1].close : null;
    const usdInrLast = usdinr.length >= 1 ? usdinr[usdinr.length - 1].close : null;

    // 2. Scan Stock Universe (Concurrency 6)
    const buyOpportunities = [];
    const sellOpportunities = [];
    const watchlist = [];
    const avoidList = [];

    for (let i = 0; i < this.universe.length; i += 6) {
      const batch = this.universe.slice(i, i + 6);
      const results = await Promise.all(batch.map(async (item) => {
        const candles = await this._safeFetch(item.symbol, '1h', '1mo');
        if (!candles || candles.length < 35) return { item, status: 'NO_DATA' };

        const ctx = analyzeMarketContext(candles, {
          adxThreshold: 24,
          benchmarkTrend: moodInfo.trendBias === 'BULLISH' || moodInfo.trendBias === 'BEARISH' ? moodInfo.trendBias : null
        });
        const sig = this.indiaAgent.evaluateSetup(item.symbol, candles, {
          bypassSessionCheck: true,
          benchmarkTrend: moodInfo.trendBias === 'BULLISH' || moodInfo.trendBias === 'BEARISH' ? moodInfo.trendBias : null,
          riskBudgetInr: this.maxRiskPerTradeInr
        });
        const swingSig = (!sig || !sig.shouldTrade) ? this.swingAgent.evaluateSetup(item.symbol, candles, {
          benchmarkCandles: nifty1h,
          riskBudgetInr: this.maxRiskPerTradeInr
        }) : null;
        const chosenSig = (sig && sig.shouldTrade) ? sig : (swingSig && swingSig.shouldTrade ? swingSig : sig);

        return { item, candles, ctx, sig: chosenSig };
      }));

      for (const r of results) {
        if (!r || r.status === 'NO_DATA' || !r.ctx || !r.ctx.valid) continue;

        if (r.sig && r.sig.shouldTrade) {
          const slDist = Math.abs(r.sig.price - r.sig.stopLoss);
          const qty = Math.max(1, Math.min(
            Math.floor(this.maxRiskPerTradeInr / Math.max(0.01, slDist)),
            Math.floor((this.capitalInr * 0.25) / r.sig.price)
          ));
          const rupeeRisk = Math.round(qty * slDist + (r.sig.estimatedCostInr || 45));
          const opp = {
            symbol: r.item.symbol.replace('.NS', ''),
            name: r.item.name,
            sector: r.item.sector,
            action: r.sig.action,
            direction: r.sig.direction,
            price: r.sig.price,
            stopLoss: r.sig.stopLoss,
            target1: r.sig.target1,
            target2: r.sig.target2,
            qty,
            rupeeRisk,
            score: r.sig.score,
            riskReward: r.sig.riskRewardT1,
            reasonSimple: r.sig.direction === 'BULLISH'
              ? `Upar ka trend strong hai (ADX ${r.ctx.adx}), volume ${r.ctx.volumeRatio}x hai aur VWAP ke upar trade kar raha hai.`
              : `Neeche ka dabav strong hai (ADX ${r.ctx.adx}), volume ${r.ctx.volumeRatio}x hai aur VWAP ke neeche hai.`
          };
          if (opp.action === 'BUY') buyOpportunities.push(opp);
          else sellOpportunities.push(opp);
        } else if (r.ctx.bullTrapRisk || r.ctx.bearTrapRisk) {
          avoidList.push({
            symbol: r.item.symbol.replace('.NS', ''),
            name: r.item.name,
            reason: r.ctx.bullTrapRisk
              ? `False breakout / thakan ka risk (RSI ${r.ctx.rsi}, resistance ₹${r.ctx.resistance20} ke paas)`
              : `False breakdown / bounce ka risk (RSI ${r.ctx.rsi}, support ₹${r.ctx.support20} ke paas)`
          });
        } else if (r.ctx.adx < 22) {
          avoidList.push({
            symbol: r.item.symbol.replace('.NS', ''),
            name: r.item.name,
            reason: `Sideways chop (ADX ${r.ctx.adx}) — yahan SL hit hone ka chance zyada hai`
          });
        } else if (Math.max(r.ctx.bullEval.score, r.ctx.bearEval.score) >= 62) {
          watchlist.push({
            symbol: r.item.symbol.replace('.NS', ''),
            name: r.item.name,
            price: r.ctx.price,
            triggerLevel: r.ctx.superTrendDirection === 'BULLISH' ? r.ctx.resistance20 : r.ctx.support20,
            bias: r.ctx.superTrendDirection
          });
        }
      }
    }

    buyOpportunities.sort((a, b) => b.score - a.score);
    sellOpportunities.sort((a, b) => b.score - a.score);

    // 3. Final Decision: TRADE / WAIT / NO_TRADE
    let decision = 'NO_TRADE';
    let decisionLine = '🔴 NO TRADE — Aaj capital protect karo.';
    let summarySentence = 'Aaj aapko sirf market dekhna hai aur apna paisa bachana hai. Bina confirmation ke koi bhi trade bilkul nahi karna hai.';

    if (sessionStatus.isPreMarket) {
      buyOpportunities.length = 0;
      sellOpportunities.length = 0;
      decision = 'WAIT';
      decisionLine = '🟡 WAIT — PRE-MARKET (pichhla close): 09:15 IST opening ke baad confirmation dekhein.';
      summarySentence = 'Market abhi khula nahi hai (PRE-MARKET pichhla close data). 09:15 IST ke baad fresh ticks aur confirmation par hi nirnay lein.';
    } else if (sessionStatus.isClosed) {
      buyOpportunities.length = 0;
      sellOpportunities.length = 0;
      decision = 'NO_TRADE';
      decisionLine = `🔴 NO TRADE — ${sessionStatus.label}: Market band hai.`;
      summarySentence = 'Market abhi band hai (weekend/holiday/post-market). Naya trade agle trading session mein fresh data par hi dekhein.';
    } else if (freshnessLabel === 'STALE' || freshnessLabel === 'UNKNOWN') {
      buyOpportunities.length = 0;
      sellOpportunities.length = 0;
      decision = 'NO_TRADE';
      decisionLine = '🔴 DATA STALE - NO TRADE';
      summarySentence = `Market data 10 minute se zyada purana hai (${lastTickAgeMin != null ? lastTickAgeMin + 'm' : 'unavailable'}). DATA STALE - NO TRADE: andaze se koi trade bilkul nahi karna hai.`;
    } else if (vixVal && vixVal >= 22) {
      buyOpportunities.length = 0;
      sellOpportunities.length = 0;
      decision = 'NO_TRADE';
      decisionLine = '🔴 NO TRADE — Volatility bahut zyada hai, aaj capital protect karo.';
      summarySentence = 'Aaj aapko bazaar se door rehna hai aur capital safe rakhna hai. High volatility mein jaldbazi bilkul nahi karna hai.';
    } else if (buyOpportunities.length > 0 || sellOpportunities.length > 0) {
      decision = 'TRADE';
      decisionLine = '🟢 TRADE — Valid opportunity available (strict stop-loss ke saath).';
      const topPick = buyOpportunities[0] || sellOpportunities[0];
      summarySentence = `Aaj aapko sirf ${topPick.name} (${topPick.action}) jaise clear setup par chhote risk (max ₹${topPick.rupeeRisk}) ke saath kaam karna hai. Sideways shares aur subah 10:15 se pehle jaldbazi mein entry bilkul nahi karna hai.`;
    } else if (watchlist.length > 0 && moodInfo.trendBias !== 'SIDEWAYS') {
      decision = 'WAIT';
      decisionLine = '🟡 WAIT — Abhi confirmation ka wait karo.';
      summarySentence = 'Aaj aapko watchlist ke levels tootne ka wait karna hai. Jab tak volume ke saath confirmation na aaye, entry bilkul nahi karna hai.';
    }

    const niftyLevel = niftyCtx.valid ? {
      price: niftyCtx.price,
      support: niftyCtx.support20,
      resistance: niftyCtx.resistance20,
      adx: niftyCtx.adx,
      rsi: niftyCtx.rsi,
      direction: niftyCtx.superTrendDirection,
      pivots: computePreviousClosedDailyPivots(nifty1h, sessionStatus.dateKey)
    } : { pivots: computePreviousClosedDailyPivots(nifty1h, sessionStatus.dateKey) };

    const bankNiftyLevel = bankCtx.valid ? {
      price: bankCtx.price,
      support: bankCtx.support20,
      resistance: bankCtx.resistance20,
      direction: bankCtx.superTrendDirection,
      pivots: computePreviousClosedDailyPivots(bankNifty1h, sessionStatus.dateKey)
    } : { pivots: computePreviousClosedDailyPivots(bankNifty1h, sessionStatus.dateKey) };

    const maxLossFooter = await resolveMaxLossFooter(options);

    const isVerifiedLivePlan = freshnessLabel === 'VERIFIED' && !vixIsFallback && niftyCtx.valid === true;
    const allowTelegramAlert = isVerifiedLivePlan && decision === 'TRADE';

    const plan = {
      dateStr,
      sessionStatus,
      freshnessLabel,
      lastTickAgeMin,
      regime: moodInfo.trendBias,
      levels: {
        nifty: niftyLevel,
        bankNifty: bankNiftyLevel
      },
      decision,
      decisionLine,
      maxLossFooter,
      moodInfo,
      nifty: niftyLevel,
      bankNifty: bankNiftyLevel,
      vixVal,
      vixIsFallback,
      dataSource: isVerifiedLivePlan ? 'YAHOO_REALTIME' : 'MARKET_DATA_FALLBACK_OR_NON_LIVE',
      isLive: isVerifiedLivePlan,
      isFallback: !isVerifiedLivePlan,
      isSynthetic: false,
      allowTelegramAlert,
      globalCues: { sp500Pct: spLast, goldUsd: goldLast, usdInr: usdInrLast },
      buyOpportunities: buyOpportunities.slice(0, 2),
      sellOpportunities: sellOpportunities.slice(0, 2),
      watchlist: watchlist.slice(0, 3),
      avoidList: avoidList.slice(0, 4),
      summarySentence
    };

    const message = this.formatSimpleHindiMessage(plan);
    this._logAdvisorHistory(plan);

    return { plan, message };
  }

  formatSimpleHindiMessage(plan) {
    const volText = plan.vixVal != null
      ? (plan.vixVal < 13 ? `Kam (Low Volatility, VIX ${plan.vixVal})` : plan.vixVal <= 18 ? `Normal (VIX ${plan.vixVal})` : `Tez / High Risk (VIX ${plan.vixVal})`)
      : 'Data check ho raha hai';

    const niftyLine = plan.nifty && plan.nifty.price != null
      ? `• NIFTY 50: ₹${plan.nifty.price} (Support: ₹${plan.nifty.support} | Resistance: ₹${plan.nifty.resistance})`
      : '• NIFTY 50: Live levels abhi unavailable';
    const niftyPivotLine = plan.nifty?.pivots
      ? `  NIFTY Pivot (${plan.nifty.pivots.dateKey}): Upar rukawat: ${plan.nifty.pivots.R1}, ${plan.nifty.pivots.R2}, ${plan.nifty.pivots.R3}. Neeche sahara: ${plan.nifty.pivots.S1}, ${plan.nifty.pivots.S2}, ${plan.nifty.pivots.S3}.`
      : '  NIFTY Pivot: pichhla closed bar unavailable.';

    const bankLine = plan.bankNifty && plan.bankNifty.price != null
      ? `• BANKNIFTY: ₹${plan.bankNifty.price} (Support: ₹${plan.bankNifty.support} | Resistance: ₹${plan.bankNifty.resistance})`
      : '• BANKNIFTY: Live levels abhi unavailable';
    const bankPivotLine = plan.bankNifty?.pivots
      ? `  BANKNIFTY Pivot (${plan.bankNifty.pivots.dateKey}): Upar rukawat: ${plan.bankNifty.pivots.R1}, ${plan.bankNifty.pivots.R2}, ${plan.bankNifty.pivots.R3}. Neeche sahara: ${plan.bankNifty.pivots.S1}, ${plan.bankNifty.pivots.S2}, ${plan.bankNifty.pivots.S3}.`
      : '  BANKNIFTY Pivot: pichhla closed bar unavailable.';

    const globalParts = [];
    if (plan.globalCues.sp500Pct != null) globalParts.push(`US Market (S&P 500): ${Number(plan.globalCues.sp500Pct) >= 0 ? '+' : ''}${plan.globalCues.sp500Pct}%`);
    if (plan.globalCues.goldUsd != null) globalParts.push(`Gold: $${plan.globalCues.goldUsd}`);
    if (plan.globalCues.usdInr != null) globalParts.push(`USD/INR: ₹${plan.globalCues.usdInr}`);
    const globalLine = globalParts.length > 0 ? `• Global Sanket: ${globalParts.join(' | ')}` : '';

    let msg = `🦅 GARUDA QUANT — AAJ KA MARKET PLAN\n\n`;
    msg += `📅 Date: ${plan.dateStr}\n`;
    msg += `🔎 Data Status: ${plan.freshnessLabel} (Yahoo Finance NSE${plan.lastTickAgeMin != null ? `, ${plan.lastTickAgeMin}m purana` : ''})\n\n`;

    msg += `1. Aaj market ka mood\n`;
    msg += `• ${plan.moodInfo.moodLine}\n`;
    msg += `${niftyLine}\n`;
    msg += `${niftyPivotLine}\n`;
    msg += `${bankLine}\n`;
    msg += `${bankPivotLine}\n`;
    msg += `• Aaj Volatility: ${volText}\n`;
    if (globalLine) msg += `${globalLine}\n`;
    msg += `\n`;

    msg += `2. Aaj kya karna hai?\n`;
    if (plan.buyOpportunities.length === 0 && plan.sellOpportunities.length === 0) {
      msg += `• BUY Opportunity: Abhi koi pakka BUY setup nahi hai.\n`;
      msg += `• SELL Opportunity: Abhi koi pakka SELL setup nahi hai.\n`;
    } else {
      for (const op of plan.buyOpportunities) {
        msg += `• BUY (Kharid): ${op.name} (${op.symbol})\n`;
        msg += `  - Entry: ₹${op.price} ke aas-paas (10:15 AM ke baad confirmation par)\n`;
        msg += `  - Stop-Loss: ₹${op.stopLoss} | Target: ₹${op.target1} (aur ₹${op.target2})\n`;
        msg += `  - Quantity: ${op.qty} shares | Max Risk: ~₹${op.rupeeRisk}\n`;
        msg += `  - Kyun: ${op.reasonSimple}\n`;
      }
      for (const op of plan.sellOpportunities) {
        msg += `• SELL (Intraday): ${op.name} (${op.symbol})\n`;
        msg += `  - Entry: ₹${op.price} ke neeche confirmation par\n`;
        msg += `  - Stop-Loss: ₹${op.stopLoss} | Target: ₹${op.target1} (aur ₹${op.target2})\n`;
        msg += `  - Quantity: ${op.qty} shares | Max Risk: ~₹${op.rupeeRisk}\n`;
        msg += `  - Kyun: ${op.reasonSimple}\n`;
      }
    }

    if (plan.watchlist.length > 0) {
      const wlText = plan.watchlist.map(w => `${w.name} (₹${w.price}, level ₹${w.triggerLevel})`).join(', ');
      msg += `• Watchlist (Nazar rakhein): ${wlText}\n`;
    } else {
      msg += `• Watchlist: Abhi koi clear watchlist share nahi hai.\n`;
    }
    msg += `\n`;

    msg += `3. Aaj kya NAHI karna hai?\n`;
    if (plan.avoidList.length > 0) {
      for (const av of plan.avoidList) {
        msg += `• ${av.name} se door rahein — ${av.reason}\n`;
      }
    } else {
      msg += `• Sideways ya kam volume wale shares mein bilkul haath na daalein.\n`;
    }
    msg += `• Subah 9:15 se 10:15 ke beech jaldbazi mein BUY entry aur dopahar 2:45 ke baad koi naya intraday trade bilkul na lein.\n`;
    msg += `• Bina Stop-Loss ke koi bhi position open na chhodein.\n\n`;

    msg += `4. GARUDA ka final decision\n\n`;
    msg += `Aaj ka faisla: ${plan.decision} (${plan.decisionLine})\n\n`;

    msg += `5. Simple instructions\n\n`;
    msg += `"${plan.summarySentence}"\n\n`;

    msg += `🛡️ AQ-004 Paper Advisory Only: Yeh sirf paper plan hai.\n`;
    msg += `${plan.maxLossFooter || 'Aaj ka max nuksan: limit: paper mode'}`;

    return msg;
  }

  _logAdvisorHistory(plan) {
    try {
      const dir = path.dirname(HISTORY_LOG_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const entry = {
        timestamp: new Date().toISOString(),
        dateStr: plan.dateStr,
        freshnessLabel: plan.freshnessLabel,
        decision: plan.decision,
        mood: plan.moodInfo.trendBias,
        niftyPrice: plan.nifty ? plan.nifty.price : null,
        vix: plan.vixVal,
        buyCount: plan.buyOpportunities.length,
        sellCount: plan.sellOpportunities.length,
        watchlistCount: plan.watchlist.length,
        avoidCount: plan.avoidList.length,
        picks: [...plan.buyOpportunities, ...plan.sellOpportunities].map(p => ({
          symbol: p.symbol,
          action: p.action,
          price: p.price,
          stopLoss: p.stopLoss,
          target1: p.target1,
          qty: p.qty,
          rupeeRisk: p.rupeeRisk
        }))
      };
      fs.appendFileSync(HISTORY_LOG_PATH, JSON.stringify(entry) + '\n', 'utf8');
    } catch (e) {
      // Best-effort audit logging
    }
  }
}

module.exports = {
  DailyMarketAdvisor,
  ADVISOR_STOCK_UNIVERSE,
  MAX_STALE_MINUTES,
  NSE_HOLIDAYS,
  getMarketSessionStatus,
  computePreviousClosedDailyPivots,
  resolveMaxLossFooter,
  formatIstDate,
  classifyMoodHindi
};
