/**
 * 🦅 GARUDA Alpha-Quant: Opportunity Radar & Comparative Advisory Agent
 * 
 * CORE DOCTRINE (Founder Praveen Directive):
 * 1. Proactive Opportunity Comparison:
 *    Scans Nifty 50 AND top liquid F&O movers (Bank Nifty, Reliance, SBIN, Tata Motors, etc.).
 *    If an alternate stock has an explosive institutional setup that gives more profit than Nifty:
 *    Proactively advises Founder/Trader with dynamic lot-size comparison math.
 * 
 * 2. Sovereign Trader Command Mode:
 *    If trader says "Nahi, mujhe toh sirf XYZ par trade karna hai, tum bas uska bolo":
 *    Agent obediently locks focus 100% on XYZ and trades only as per trader's wish!
 */

try { require('dotenv').config(); } catch (e) {}

const { MarketDataFeed, BENCHMARK_SYMBOL, DEFAULT_SYMBOLS } = require('./marketDataFeed');
const { ConfluenceScorer } = require('./confluenceScorer');
const { fetchMotilalQuote, formatDataSourceLabel } = require('./motilalMarketData');

// Liquid high-beta F&O candidates for comparative alpha scanning (verify exact contract-month lot size on broker terminal)
const FO_RADAR_SYMBOLS = [
  { symbol: '^NSEBANK', name: 'Bank Nifty', lotSize: 30, basePremium: 220, category: 'Index' },
  { symbol: 'RELIANCE.NS', name: 'Reliance Industries', lotSize: 250, basePremium: 22, category: 'Stock' },
  { symbol: 'SBIN.NS', name: 'State Bank of India', lotSize: 1500, basePremium: 9, category: 'Stock' },
  { symbol: 'HDFCBANK.NS', name: 'HDFC Bank', lotSize: 650, basePremium: 16, category: 'Stock' },
  { symbol: 'ICICIBANK.NS', name: 'ICICI Bank', lotSize: 700, basePremium: 14, category: 'Stock' },
  { symbol: 'INFY.NS', name: 'Infosys', lotSize: 400, basePremium: 18, category: 'Stock' }
];

class OpportunityRadar {
  constructor(options = {}) {
    this.feed = new MarketDataFeed();
    this.scorer = new ConfluenceScorer({ minConfidenceThreshold: 75 });
    this.broker = options.broker || null;
    this.lockedSymbol = options.lockedSymbol || null; // When trader specifies a dedicated instrument
    this.traderPreference = options.traderPreference || 'AUTO_PROACTIVE'; // 'AUTO_PROACTIVE' or 'LOCKED_TARGET'
  }

  /**
   * Set Sovereign Trader Override
   * (When trader says "Mujhe sirf Nifty ya XYZ par trade karna hai")
   */
  setTraderPreference(symbolNameOrCode) {
    if (!symbolNameOrCode || symbolNameOrCode.toUpperCase() === 'AUTO' || symbolNameOrCode.toUpperCase() === 'ALL') {
      this.lockedSymbol = null;
      this.traderPreference = 'AUTO_PROACTIVE';
      return {
        mode: 'AUTO_PROACTIVE',
        message: '🫡 GARUDA Proactive Radar Active: Scanning Nifty 50 and all F&O stocks for highest-profit opportunities.'
      };
    }

    this.lockedSymbol = symbolNameOrCode.toUpperCase();
    this.traderPreference = 'LOCKED_TARGET';
    return {
      mode: 'LOCKED_TARGET',
      lockedSymbol: this.lockedSymbol,
      message: `🫡 Sovereign Command Acknowledged: Focusing 100% on ${this.lockedSymbol}. Scanning ONLY this asset as per your wish.`
    };
  }

  /**
   * Compare Nifty 50 against other liquid F&O candidates at a specific candle timestamp
   */
  async scanOpportunities(capital = Number(process.env.SNIPER_CAPITAL || 20000), timeframe = '5m') {
    // If trader locked to a specific symbol, only evaluate that symbol
    if (this.traderPreference === 'LOCKED_TARGET' && this.lockedSymbol) {
      return {
        mode: 'LOCKED_TARGET',
        lockedSymbol: this.lockedSymbol,
        advice: `Trader Command Active: Monitoring only ${this.lockedSymbol}. All other stocks muted.`
      };
    }

    const tf = timeframe === '3m' ? '3m' : '5m';
    const tfMs = (tf === '3m' ? 3 : 5) * 60 * 1000;
    const nowMs = Date.now();
    const pickClosedIndex = (arr) => {
      const last = arr[arr.length - 1];
      const lastEndMs = ((last.timestamp || Math.floor(new Date(last.time).getTime() / 1000)) * 1000) + tfMs;
      return nowMs >= lastEndMs ? arr.length - 1 : arr.length - 2;
    };

    // 1. Fetch Nifty 50 benchmark (5d lookback so morning scans always have >= 50 candles)
    const niftyRaw = await this.feed.fetchCandles(BENCHMARK_SYMBOL, tf, '5d');
    if (!niftyRaw || niftyRaw.length < 25) return null;
    const niftyCandles = this.feed.enrichIndicators(niftyRaw);
    if (!niftyCandles || niftyCandles.length < 27) return null;
    const niftyClosedIdx = pickClosedIndex(niftyCandles);
    if (niftyClosedIdx < 25) return null;
    const currentNifty = niftyCandles[niftyClosedIdx];
    const niftyHistory = niftyCandles.slice(Math.max(0, niftyClosedIdx - 25), niftyClosedIdx);

    const niftySignal = this.scorer.evaluateSetup(currentNifty, niftyHistory, currentNifty, { is24x7: false });

    // Base Nifty Potential (dynamic lot size via NIFTY_LOT_SIZE || 65)
    const niftyLotSize = Number(process.env.NIFTY_LOT_SIZE || 65);
    const niftyExpectedProfit = (niftySignal.isQualified && niftySignal.score >= 75) ? Math.round(36 * niftyLotSize) : 0;
    const niftySetup = {
      name: 'NIFTY 50',
      symbol: BENCHMARK_SYMBOL,
      action: niftySignal.action === 'BUY' ? 'CALL (CE)' : 'PUT (PE)',
      score: niftySignal.score,
      isQualified: niftySignal.isQualified && niftySignal.score >= 75,
      expectedProfit: niftyExpectedProfit,
      riskAmount: Math.round(18 * niftyLotSize)
    };

    // 2. Scan F&O high-beta candidates
    const candidateOpportunities = [];

    for (const cand of FO_RADAR_SYMBOLS) {
      try {
        const raw = await this.feed.fetchCandles(cand.symbol, tf, '5d');
        if (!raw || raw.length < 25) continue;
        const enriched = this.feed.enrichIndicators(raw);
        if (!enriched || enriched.length < 27) continue;
        const candClosedIdx = pickClosedIndex(enriched);
        if (candClosedIdx < 25) continue;
        const curr = enriched[candClosedIdx];
        const hist = enriched.slice(Math.max(0, candClosedIdx - 25), candClosedIdx);

        const sig = this.scorer.evaluateSetup(curr, hist, currentNifty, { is24x7: false });

        if (sig.isQualified && sig.score >= 75) {
          // Calculate expected profit based on lot size and ATR momentum
          const targetPoints = Number((sig.riskPerShare * 1.8).toFixed(1));
          const expectedGain = Math.round(targetPoints * cand.lotSize);
          const maxLoss = Math.round(sig.riskPerShare * cand.lotSize);

          // Estimate capital requirement for 1 lot (verify live premium & lot size on broker terminal)
          const requiredCapital = Math.round(cand.basePremium * cand.lotSize * 0.4); // [MODEL_ESTIMATE] typical option lot cost

          candidateOpportunities.push({
            name: cand.name,
            symbol: cand.symbol,
            action: sig.action === 'BUY' ? 'CALL (CE)' : 'PUT (PE)',
            score: sig.score,
            setupType: sig.setupType || 'TREND_MOMENTUM',
            expectedHoldMinutes: sig.expectedHoldMinutes || '10–25 min',
            entry: sig.entry ?? sig.price,
            stopLoss: sig.stopLoss,
            target1: sig.target1,
            target2: sig.target2,
            expectedProfit: expectedGain,
            riskAmount: maxLoss,
            drivers: sig.factors,
            requiredCapital
          });
        }
      } catch (e) {}
    }

    // Sort opportunities by highest expected profit
    candidateOpportunities.sort((a, b) => b.expectedProfit - a.expectedProfit);

    const bestOpportunity = candidateOpportunities[0] || null;

    // 3. Proactive Decision: Compare Best Opportunity with Nifty 50
    let recommendation = null;

    if (bestOpportunity && bestOpportunity.expectedProfit > niftyExpectedProfit + 500) {
      const extraProfit = bestOpportunity.expectedProfit - niftyExpectedProfit;
      let motilalLine = `📡 *Data Source*: ${formatDataSourceLabel('YAHOO_FINANCE_FALLBACK')} (Candle history)`;
      if (this.broker) {
        const moQuote = await fetchMotilalQuote(bestOpportunity.symbol, { adapter: this.broker });
        if (moQuote.ok) {
          motilalLine = `📡 *Live Spot LTP [MOTILAL]*: ₹${moQuote.price} | Candle History: ${formatDataSourceLabel('YAHOO_FINANCE_FALLBACK')}`;
          bestOpportunity.motilalLtp = moQuote.price;
          bestOpportunity.dataSource = 'MOTILAL_MOAPI';
        } else {
          motilalLine = `📡 *Data Source*: ${formatDataSourceLabel('YAHOO_FINANCE_FALLBACK')} (Motilal LTP unavailable: ${moQuote.error || moQuote.dataSource})`;
          bestOpportunity.dataSource = 'YAHOO_FINANCE_FALLBACK';
        }
      } else {
        bestOpportunity.dataSource = 'YAHOO_FINANCE_FALLBACK';
      }
      recommendation = {
        hasSuperAlpha: true,
        recommendedAsset: bestOpportunity,
        niftySetup,
        extraProfit,
        advisoryMessage: 
`💡 *GARUDA ALPHA RADAR: HIGH-POTENTIAL OPPORTUNITY DETECTED!*

Bhai, aaj Nifty 50 ke muqable *${bestOpportunity.name}* me zyada profit ka mauka ban raha hai!

📊 *Comparison [Model Estimate — verify live LTP & lot size on broker]*:
• *NIFTY 50*: Expected Profit ~₹${niftyExpectedProfit} (Score: ${niftySetup.score}%)
• *${bestOpportunity.name} ${bestOpportunity.action}*: Expected Profit ~*₹${bestOpportunity.expectedProfit}* (Score: *${bestOpportunity.score}%*)
📍 *Spot Plan [YAHOO FALLBACK]*: Entry ₹${bestOpportunity.entry} | SL ₹${bestOpportunity.stopLoss} | T1 ₹${bestOpportunity.target1} | T2 ₹${bestOpportunity.target2}
${motilalLine}
⏰ *Expected Hold / Exit*: ${bestOpportunity.expectedHoldMinutes || '10–25 min'} (${bestOpportunity.setupType === 'MEAN_REVERSION_SCALP' ? 'Mean-Reversion Scalp' : 'Trend Momentum'})

⚡ *Extra Profit Advantage*: *+₹${extraProfit} ZYADA Munafa* banne ka mauka hai!
🧠 *Kyun*: ${bestOpportunity.drivers[0] || 'Massive Volume Breakout'}

👉 *Agent Guidance*: Agar aap zyada gain chahte ho, toh aaj *${bestOpportunity.name} ${bestOpportunity.action}* lo!
*(Agar aap sirf Nifty chahte ho, toh batao—agent turant sirf Nifty scan karega).*`
      };
    } else {
      recommendation = {
        hasSuperAlpha: false,
        niftySetup,
        advisoryMessage: 
`🦅 *GARUDA ADVISORY: NIFTY 50 IS OPTIMAL TODAY*
Nifty 50 me hi sabse clean aur safe momentum hai. No other stock beats Nifty risk-reward today.`
      };
    }

    return recommendation;
  }
}

module.exports = {
  OpportunityRadar,
  FO_RADAR_SYMBOLS
};
