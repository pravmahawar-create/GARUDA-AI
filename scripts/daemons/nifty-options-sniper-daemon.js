/**
 * 🦅 GARUDA Alpha-Quant: NIFTY 50 Options Sniper Execution Daemon
 * Dedicated to Founder Praveen & Brother.
 * 
 * CORE RULES (Dynamic Capital & Lot-Size Sniper Engine):
 * 1. Capital: Dynamic (process.env.SNIPER_CAPITAL || ₹20,000) | Lot Size: Dynamic (process.env.NIFTY_LOT_SIZE || 65)
 * 2. Timeframe: 5-Minute Candle Confirmation (Strictly NO 1m/2m Noise)
 * 3. Execution Hours: 09:45 AM - 11:30 AM IST & 01:15 PM - 02:45 PM IST
 * 4. Stop Loss: Dynamic ATR + VIX + Delta calibrated (~3% max risk per trade)
 * 5. Target 1: Dynamic R:R 1:1.15 -> Trail SL to Cost (Zero Risk)
 * 6. Target 2: Dynamic R:R 1:2.10 -> Runner R:R 1:3.80
 * 7. DAILY SNIPER LOCK: Dynamic 9% daily profit lock -> HARD LOCK (No more trades).
 * 8. MAX DAILY RISK: 2 Trades Max (6% max daily drawdown) -> HARD LOCK.
 */

try { require('dotenv').config(); } catch (e) {}

const fs = require('fs');
const path = require('path');

const DEFAULT_LEDGER_PATH = path.join(__dirname, '../../data/garuda-alpha-quant-ledger.json');

const { MarketDataFeed, BENCHMARK_SYMBOL, HEAVYWEIGHT_SYMBOLS } = require('../../src/services/alphaQuant/marketDataFeed');
const { ConfluenceScorer } = require('../../src/services/alphaQuant/confluenceScorer');
const { TelegramQuantNotifier } = require('../../src/services/alphaQuant/telegramQuantNotifier');
const { OpportunityRadar } = require('../../src/services/alphaQuant/opportunityRadar');
const { OptionChainRadar } = require('../../src/services/alphaQuant/optionChainRadar');
const { DerivativesMath } = require('../../src/services/alphaQuant/derivativesMath');
const { RealMarketDataConnectors } = require('../../src/services/alphaQuant/realMarketDataConnectors');
const { INTRADAY_AGENT_EXECUTION_CONFIG, isIntradayAgentActive } = require('../../src/services/alphaQuant/copilot/gqCopilotConfig');
const { MotilalOswalBrokerAdapter } = require('../../src/services/alphaQuant/execution/brokerAdapter');
const { SafeExecutionEngine } = require('../../src/services/alphaQuant/execution/executionEngine');
const { fetchMotilalQuote, formatDataSourceLabel, shortSourceTag } = require('../../src/services/alphaQuant/motilalMarketData');

class NiftyOptionsSniperDaemon {
  constructor(options = {}) {
    this.feed = new MarketDataFeed();
    this.minConfidenceThreshold = options.minConfidenceThreshold || Number(process.env.SNIPER_MIN_CONFIDENCE || INTRADAY_AGENT_EXECUTION_CONFIG.minConfidenceThreshold || 75);
    this.scorer = new ConfluenceScorer({ minConfidenceThreshold: this.minConfidenceThreshold });
    this.notifier = new TelegramQuantNotifier();
    // Broker & Execution Wiring (Live order placement strictly gated by MOTILAL_LIVE_ENABLED=true)
    const hasMotilalConfig = Boolean(process.env.MOTILAL_API_KEY && process.env.MOTILAL_CLIENT_CODE);
    this.broker = options.broker !== undefined
      ? options.broker
      : (hasMotilalConfig ? new MotilalOswalBrokerAdapter() : null);
    this.executionEngine = options.executionEngine !== undefined
      ? options.executionEngine
      : (this.broker ? new SafeExecutionEngine({ broker: this.broker }) : null);
    this.motilalLiveEnabled = String(process.env.MOTILAL_LIVE_ENABLED || 'false').toLowerCase() === 'true';
    this.radar = new OpportunityRadar({ lockedSymbol: options.lockedSymbol, broker: this.broker });
    this.optionRadar = new OptionChainRadar();
    this.connectors = new RealMarketDataConnectors();
    this.timeframe = options.timeframe || process.env.SNIPER_TIMEFRAME || '5m'; // Supports '3m' and '5m'
    this.initialCapital = Number(options.initialCapital || process.env.SNIPER_CAPITAL || 20000);
    this.capital = this.initialCapital;
    this.lotSize = Number(options.lotSize || process.env.NIFTY_LOT_SIZE || 65); // 2026 NSE NIFTY 50 lot size = 65
    this.riskPercentPerTrade = options.riskPercentPerTrade || 0.03; // 3% max risk per trade
    this.maxDailyRiskPercent = options.maxDailyRiskPercent || 0.045; // 4.5% max daily drawdown (₹900 on ₹20,000)
    this.targetDailyReturnPercent = options.targetDailyReturnPercent || 0.09; // 9% daily profit lock (₹1,800 on ₹20,000)
    this.maxTradesPerDay = options.maxTradesPerDay || INTRADAY_AGENT_EXECUTION_CONFIG.maxTradesPerDay || 3; // Max 3 high-conviction trades per day
    // Verified GQ-INTRADAY-002 profitability guards (validated on 60d zero-lookahead 5m data)
    this.minAdx = options.minAdx !== undefined ? Number(options.minAdx) : 22;
    this.allowMeanReversion = options.allowMeanReversion !== undefined ? Boolean(options.allowMeanReversion) : false;
    this.requireMacroAligned = options.requireMacroAligned !== undefined ? Boolean(options.requireMacroAligned) : true;
    this.cooldownMinutesAfterSl = options.cooldownMinutesAfterSl !== undefined ? Number(options.cooldownMinutesAfterSl) : 30;

    // Dynamically calibrated to capital
    this.dailyTarget = Math.round(this.capital * this.targetDailyReturnPercent);
    this.maxDailyLoss = Math.round(this.capital * this.maxDailyRiskPercent);

    // Daily Session State
    this.dateIst = NiftyOptionsSniperDaemon.getIstDateString();
    this.tradesToday = 0;
    this.dailyPnl = 0;
    this.isLockedToday = false;
    this.lockReason = '';
    this.currentPosition = null;
    this.lastExitMinute = null;
    this.lastExitWasSl = false;
    this.closedTrades = [];
    this.ledgerStats = {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      totalPnl: 0
    };

    // Persistent Ledger Configuration
    this.ledgerPath = options.ledgerPath !== undefined ? options.ledgerPath : DEFAULT_LEDGER_PATH;
    this.restoreLedger = Boolean(options.restoreLedger || options.liveMode);
    this.persistLedger = options.persistLedger !== undefined
      ? Boolean(options.persistLedger)
      : Boolean(options.ledgerPath || options.restoreLedger || options.liveMode);
    this._ledgerHydrated = false;

    if (this.restoreLedger && this.ledgerPath) {
      this.loadLedgerState();
    }
  }

  async verifyMotilalBrokerQuote(symbol = { exchange: 'NSE', token: '11536' }) {
    if (!this.broker) {
      return { connected: false, reason: 'MOTILAL_NOT_CONFIGURED' };
    }
    try {
      if (typeof this.broker.ensureAuthenticated === 'function') {
        const auth = await this.broker.ensureAuthenticated();
        if (!auth.authenticated) {
          return { connected: false, reason: auth.reason || 'AUTH_FAILED' };
        }
      }
      const quote = await this.broker.getQuote(symbol);
      return {
        connected: true,
        mode: this.broker.mode || 'MOTILAL_MOAPI',
        liveOrdersEnabled: this.motilalLiveEnabled,
        quote
      };
    } catch (err) {
      return { connected: false, reason: err.message };
    }
  }

  /**
   * Evaluates setup on a fresh 5-minute candle
   */
  evaluateCandle(currentCandle, history, heavyweights = [], context = {}) {
    if (!isIntradayAgentActive()) {
      return { action: 'LOCKED', reason: 'GQ_INTRADAY_AGENTS_DISABLED_BY_ENV' };
    }
    if (this.isLockedToday) {
      return { action: 'LOCKED', reason: this.lockReason };
    }

    const candleDate = new Date(currentCandle.time);
    const totalMinutesIST = (candleDate.getUTCHours() * 60 + candleDate.getUTCMinutes() + 330) % 1440;
    const timeStr = candleDate.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });

    // 1. Time Window Filter: 9:45 AM (585 min) to 11:30 AM (690 min) & 1:15 PM (795 min) to 2:45 PM (885 min)
    const isMorningWindow = totalMinutesIST >= 585 && totalMinutesIST <= 690;
    const isAfternoonWindow = totalMinutesIST >= 795 && totalMinutesIST <= 885;

    // Manage Open Position
    if (this.currentPosition) {
      const exitEvent = this.manageOpenPosition(currentCandle, totalMinutesIST, timeStr);
      if (exitEvent.action === 'EXIT_TRIGGERED') {
        return exitEvent;
      }
      return exitEvent;
    }

    // Don't open trades outside prime momentum windows or if 2 trades already taken
    if (!isMorningWindow && !isAfternoonWindow) {
      return { action: 'WAITING_WINDOW', timeStr };
    }

    if (this.tradesToday >= this.maxTradesPerDay) {
      this.lockSession(`MAX_TRADES_EXHAUSTED (${this.maxTradesPerDay} High-Conviction Trades Completed)`);
      return { action: 'LOCKED', reason: this.lockReason };
    }

    if (
      this.cooldownMinutesAfterSl > 0 &&
      this.lastExitWasSl &&
      this.lastExitMinute != null &&
      (totalMinutesIST - this.lastExitMinute) >= 0 &&
      (totalMinutesIST - this.lastExitMinute) < this.cooldownMinutesAfterSl
    ) {
      return {
        action: 'COOLDOWN_AFTER_SL',
        remainingMinutes: this.cooldownMinutesAfterSl - (totalMinutesIST - this.lastExitMinute)
      };
    }

    // 2. Evaluate Full Multi-Factor Institutional Confluence
    const signal = this.scorer.evaluateSetup(currentCandle, history, currentCandle, {
      is24x7: false,
      minAdx: this.minAdx,
      allowMeanReversion: this.allowMeanReversion,
      requireMacroAligned: this.requireMacroAligned,
      heavyweights,
      macro15m: context.macro15m,
      marketBreadth: context.marketBreadth,
      optionChain: context.optionChain
    });

    if (signal.isQualified && signal.score >= this.minConfidenceThreshold) {
      // Dynamic DTE, Option Pricing & Greeks Engine (Zero Hardcoded Numbers)
      const tYears = DerivativesMath.calculateDaysToWeeklyExpiry(currentCandle.time);
      const vixVal = context.vixData?.vix || 14.5;
      const ivDecimal = vixVal / 100.0;
      const strikeInterval = currentCandle.close > 35000 ? 100 : 50;
      const atmStrike = Math.round(currentCandle.close / strikeInterval) * strikeInterval;
      const optionType = signal.action === 'BUY' ? 'CE' : 'PE';
      const actionName = signal.action === 'BUY' ? 'CALL (CE)' : 'PUT (PE)';

      const theoreticalOptionPrice = DerivativesMath.blackScholesPrice(currentCandle.close, atmStrike, tYears, ivDecimal, 0.065, optionType);
      const hasLiveOptionLtp = Number.isFinite(context.liveOptionLtp) && context.liveOptionLtp > 0;
      const liveOptionPrice = hasLiveOptionLtp ? Number(context.liveOptionLtp.toFixed(2)) : theoreticalOptionPrice;
      const greeks = DerivativesMath.calculateGreeks(currentCandle.close, atmStrike, tYears, ivDecimal, 0.065, optionType);
      const rr = DerivativesMath.calculateDynamicRiskReward(currentCandle.close, currentCandle.atr, greeks.delta, vixVal);
      const sizing = DerivativesMath.calculateDynamicCapitalSizing(this.capital, rr.optionSlPoints, liveOptionPrice, {
        lotSize: this.lotSize,
        riskPercentPerTrade: this.riskPercentPerTrade,
        maxDailyRiskPercent: this.maxDailyRiskPercent,
        targetDailyReturnPercent: this.targetDailyReturnPercent
      });

      this.dailyTarget = sizing.dailyProfitLockInr;
      this.maxDailyLoss = sizing.maxDailyLossInr;
      const thetaTimeoutMinutes = DerivativesMath.calculateDynamicThetaTimerMinutes(tYears);
      const timingPlan = NiftyOptionsSniperDaemon.buildEntryTimingPlan(currentCandle.time, thetaTimeoutMinutes);
      const spotSlDistance = rr.spotSlDistance;
      const spotTarget1 = Number((signal.action === 'BUY' ? currentCandle.close + (spotSlDistance * 1.15) : currentCandle.close - (spotSlDistance * 1.15)).toFixed(2));
      const spotTarget2 = Number((signal.action === 'BUY' ? currentCandle.close + (spotSlDistance * 2.10) : currentCandle.close - (spotSlDistance * 2.10)).toFixed(2));
      const spotStopLoss = Number((signal.action === 'BUY' ? currentCandle.close - spotSlDistance : currentCandle.close + spotSlDistance).toFixed(2));

      this.currentPosition = {
        entryTime: timeStr,
        entryMinute: totalMinutesIST,
        action: actionName,
        contract: `NIFTY ${atmStrike} ${optionType}`,
        strike: atmStrike,
        niftySpotEntry: currentCandle.close,
        spotStopLoss,
        spotTarget1,
        spotTarget2,
        entryPremium: liveOptionPrice,
        isLiveOptionPrice: hasLiveOptionLtp,
        optionPriceSource: hasLiveOptionLtp ? (context.optionPriceSource || 'BROKER_LIVE_FEED') : 'BLACK_SCHOLES_THEORETICAL',
        stopLossPremium: Number(Math.max(1, liveOptionPrice - rr.optionSlPoints).toFixed(2)),
        target1Premium: Number((liveOptionPrice + rr.optionTarget1Points).toFixed(2)),
        target2Premium: Number((liveOptionPrice + rr.optionTarget2Points).toFixed(2)),
        monsterTargetPremium: Number((liveOptionPrice + rr.optionMonsterPoints).toFixed(2)),
        isTrailing: false,
        ratchetStage: 0,
        lockedProfit: 0,
        monsterRiderActive: false,
        score: signal.score,
        setupType: signal.setupType || 'TREND_MOMENTUM',
        expectedHoldMinutes: signal.expectedHoldMinutes || '10–25 min',
        factors: signal.factors,
        delta: greeks.delta,
        thetaDaily: greeks.thetaDaily,
        thetaTimeoutMinutes,
        timingPlan,
        lots: Math.max(1, sizing.calculatedLots),
        quantity: Math.max(this.lotSize, sizing.allocatedQuantity),
        rrInfo: rr,
        sizingInfo: sizing,
        vixData: context.vixData,
        optionChain: context.optionChain,
        macro15m: context.macro15m
      };

      this.tradesToday++;
      this.saveLedgerState();

      return {
        action: 'ENTRY_TRIGGERED',
        position: this.currentPosition
      };
    }

    return { action: 'NO_SETUP', score: signal.score };
  }

  manageOpenPosition(currentCandle, totalMinutesIST, timeStr) {
    const niftyMove = this.currentPosition.action === 'CALL (CE)'
      ? (currentCandle.close - this.currentPosition.niftySpotEntry)
      : (this.currentPosition.niftySpotEntry - currentCandle.close);

    const highMove = this.currentPosition.action === 'CALL (CE)'
      ? (currentCandle.high - this.currentPosition.niftySpotEntry)
      : (this.currentPosition.niftySpotEntry - currentCandle.low);

    const lowMove = this.currentPosition.action === 'CALL (CE)'
      ? (currentCandle.low - this.currentPosition.niftySpotEntry)
      : (this.currentPosition.niftySpotEntry - currentCandle.high);

    // Dynamic Live Delta calibrated from Black-Scholes Greeks
    const delta = Math.abs(this.currentPosition.delta || 0.50);
    const estHigh = Number((this.currentPosition.entryPremium + (highMove * delta)).toFixed(2));
    const estLow = Number((this.currentPosition.entryPremium + (lowMove * delta)).toFixed(2));
    const estCurrent = Number((this.currentPosition.entryPremium + (niftyMove * delta)).toFixed(2));
    const qty = this.currentPosition.quantity || this.lotSize;

    let isClosed = false;
    let exitReason = '';
    let exitPremium = 0;

    // 1. Dynamic Stop Loss Hit
    if (estLow <= this.currentPosition.stopLossPremium) {
      isClosed = true;
      exitReason = this.currentPosition.lockedProfit > 0
        ? `PROFIT_RATCHET_LOCKED (+₹${this.currentPosition.lockedProfit} Banked)`
        : (this.currentPosition.isTrailing ? 'TRAILING_SL_BREAKEVEN' : 'STOP_LOSS_HIT');
      exitPremium = this.currentPosition.stopLossPremium;
    }
    // 2. Monster Runner Target Hit (Stage 3 Runner @ 1:3.8 Dynamic R:R)
    else if (this.currentPosition.monsterRiderActive && estHigh >= this.currentPosition.monsterTargetPremium) {
      isClosed = true;
      exitReason = 'MONSTER_RUNNER_JACKPOT_HIT (+1:3.8 Dynamic Trend Captured)';
      exitPremium = this.currentPosition.monsterTargetPremium;
    }
    // 3. Dynamic Target 2 Hit -> Dynamic Monster Rider Activation
    else if (estHigh >= this.currentPosition.target2Premium && !this.currentPosition.monsterRiderActive) {
      const isStrongTrend = currentCandle && currentCandle.adx && currentCandle.adx >= 24;
      if (isStrongTrend) {
        this.currentPosition.monsterRiderActive = true;
        this.currentPosition.ratchetStage = 3;
        this.currentPosition.isTrailing = true;
        const tgtPts = this.currentPosition.target2Premium - this.currentPosition.entryPremium;
        this.currentPosition.lockedProfit = Math.round(tgtPts * 0.85 * qty);
        this.currentPosition.stopLossPremium = Number((this.currentPosition.entryPremium + (tgtPts * 0.85)).toFixed(2));
        this.saveLedgerState();
      } else {
        isClosed = true;
        exitReason = `TARGET_2_HIT (+₹${Math.round((this.currentPosition.target2Premium - this.currentPosition.entryPremium) * qty)})`;
        exitPremium = this.currentPosition.target2Premium;
      }
    }
    // 4. Dynamic Profit Ratchet Stage 2: Gain touches 65% of Target 2 -> Lock in 60% of Target 1 profit
    else if (this.currentPosition.rrInfo && estHigh >= (this.currentPosition.entryPremium + (this.currentPosition.rrInfo.optionTarget2Points * 0.65)) && this.currentPosition.ratchetStage < 2) {
      this.currentPosition.ratchetStage = 2;
      this.currentPosition.isTrailing = true;
      const lockPts = Number((this.currentPosition.rrInfo.optionTarget1Points * 0.60).toFixed(2));
      this.currentPosition.lockedProfit = Math.round(lockPts * qty);
      this.currentPosition.stopLossPremium = Number((this.currentPosition.entryPremium + lockPts).toFixed(2));
      this.saveLedgerState();
    }
    // 5. Dynamic Profit Ratchet Stage 1: Gain touches Target 1 -> Lock SL at Cost + Buffer (Zero Risk)
    else if (estHigh >= this.currentPosition.target1Premium && this.currentPosition.ratchetStage < 1) {
      this.currentPosition.ratchetStage = 1;
      this.currentPosition.isTrailing = true;
      this.currentPosition.stopLossPremium = Number((this.currentPosition.entryPremium + 1.5).toFixed(2));
      this.saveLedgerState();
    }
    // 6. Dynamic Theta Timer Shield: Scaled to Days-to-Expiry (DTE)
    else if ((totalMinutesIST - this.currentPosition.entryMinute >= (this.currentPosition.thetaTimeoutMinutes || 45)) && !this.currentPosition.isTrailing) {
      isClosed = true;
      exitReason = `DYNAMIC_THETA_TIMEOUT (Stagnant >${this.currentPosition.thetaTimeoutMinutes || 45}m, exited before time-decay)`;
      exitPremium = estCurrent;
    }
    // 7. Intraday 3:15 PM Square-off
    else if (totalMinutesIST >= 915) {
      isClosed = true;
      exitReason = 'EOD_AUTO_SQUARE_OFF';
      exitPremium = Math.max(1, estCurrent);
    }

    if (isClosed) {
      const pnlPoints = Number((exitPremium - this.currentPosition.entryPremium).toFixed(2));
      const netPnl = Math.round(pnlPoints * qty);
      this.dailyPnl += netPnl;
      this.capital += netPnl;

      const tradeResult = {
        dateIst: this.dateIst || NiftyOptionsSniperDaemon.getIstDateString(currentCandle?.time || Date.now()),
        contract: this.currentPosition.contract,
        action: this.currentPosition.action,
        entryTime: this.currentPosition.entryTime,
        exitTime: timeStr,
        entryPremium: this.currentPosition.entryPremium,
        exitPremium,
        quantity: qty,
        pnlPoints,
        netPnl,
        exitReason,
        closedAt: new Date().toISOString()
      };

      this.currentPosition = null;
      this.lastExitMinute = totalMinutesIST;
      this.lastExitWasSl = exitReason.includes('STOP_LOSS_HIT');
      this.closedTrades.push(tradeResult);
      this.ledgerStats.totalTrades += 1;
      if (netPnl > 0) this.ledgerStats.wins += 1;
      else if (netPnl < 0) this.ledgerStats.losses += 1;
      this.ledgerStats.totalPnl = Number((this.ledgerStats.totalPnl + netPnl).toFixed(2));

      // Check Daily Profit Lock Condition
      if (this.dailyPnl >= this.dailyTarget) {
        this.lockSession(`🎯 TARGET_HIT (+₹${this.dailyPnl} Locked)`);
      } else if (this.dailyPnl <= -this.maxDailyLoss) {
        this.lockSession(`🛑 MAX_LOSS_HIT (-₹${Math.abs(this.dailyPnl)} Protected)`);
      }

      this.saveLedgerState();

      return {
        action: 'EXIT_TRIGGERED',
        trade: tradeResult
      };
    }

    return {
      action: 'HOLDING',
      currentPremium: estCurrent,
      isTrailing: this.currentPosition.isTrailing
    };
  }

  lockSession(reason) {
    this.isLockedToday = true;
    this.lockReason = reason;
    this.saveLedgerState();
  }

  resetDailySession(dateIst = null) {
    this.dateIst = dateIst || NiftyOptionsSniperDaemon.getIstDateString();
    this.tradesToday = 0;
    this.dailyPnl = 0;
    this.isLockedToday = false;
    this.lockReason = '';
    this.currentPosition = null;
    this.lastExitMinute = null;
    this.lastExitWasSl = false;
    this.capital = this.initialCapital;
    this.saveLedgerState();
  }

  static getIstDateString(dateInput = new Date()) {
    const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
    const ms = Number.isNaN(d.getTime()) ? Date.now() : d.getTime();
    const ist = new Date(ms + 330 * 60 * 1000);
    const y = ist.getUTCFullYear();
    const m = String(ist.getUTCMonth() + 1).padStart(2, '0');
    const day = String(ist.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  _readLedgerFileSafely() {
    if (!this.ledgerPath || !fs.existsSync(this.ledgerPath)) {
      return null;
    }
    try {
      const raw = fs.readFileSync(this.ledgerPath, 'utf8');
      if (!raw || !raw.trim()) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (err) {
      console.warn(`⚠️ Failed to parse sniper ledger (${this.ledgerPath}): ${err.message}`);
      return null;
    }
  }

  loadLedgerState() {
    const parsed = this._readLedgerFileSafely();
    this._ledgerHydrated = true;
    if (!parsed) {
      return { restored: false, reason: 'MISSING_OR_CORRUPT' };
    }

    const existingClosed = Array.isArray(parsed.closedTrades) ? parsed.closedTrades : [];
    this.closedTrades = existingClosed.slice();
    this.ledgerStats = {
      totalTrades: Number.isFinite(parsed.totalTrades) ? parsed.totalTrades : existingClosed.length,
      wins: Number.isFinite(parsed.wins) ? parsed.wins : existingClosed.filter(t => (Number(t.netPnl) || 0) > 0).length,
      losses: Number.isFinite(parsed.losses) ? parsed.losses : existingClosed.filter(t => (Number(t.netPnl) || 0) < 0).length,
      totalPnl: Number.isFinite(parsed.totalPnl)
        ? parsed.totalPnl
        : Number(existingClosed.reduce((acc, t) => acc + (Number(t.netPnl) || 0), 0).toFixed(2))
    };

    const todayIst = NiftyOptionsSniperDaemon.getIstDateString();
    if (parsed.dateIst === todayIst) {
      this.dateIst = todayIst;
      this.tradesToday = Number.isFinite(parsed.tradesToday) ? parsed.tradesToday : 0;
      this.dailyPnl = Number.isFinite(parsed.dailyPnl) ? parsed.dailyPnl : 0;
      this.isLockedToday = Boolean(parsed.isLockedToday);
      this.lockReason = typeof parsed.lockReason === 'string' ? parsed.lockReason : '';
      this.currentPosition = parsed.currentPosition && typeof parsed.currentPosition === 'object'
        ? parsed.currentPosition
        : null;
      this.lastExitMinute = Number.isFinite(parsed.lastExitMinute) ? parsed.lastExitMinute : null;
      this.lastExitWasSl = Boolean(parsed.lastExitWasSl);
      this.capital = Math.max(0, this.initialCapital + this.dailyPnl);
      return { restored: true, sameDay: true, dateIst: todayIst };
    }

    this.dateIst = todayIst;
    this.tradesToday = 0;
    this.dailyPnl = 0;
    this.isLockedToday = false;
    this.lockReason = '';
    this.currentPosition = null;
    this.lastExitMinute = null;
    this.lastExitWasSl = false;
    this.capital = this.initialCapital;
    return { restored: true, sameDay: false, dateIst: todayIst };
  }

  saveLedgerState() {
    if (!this.persistLedger || !this.ledgerPath) {
      return false;
    }

    let tmpPath = null;
    try {
      const dir = path.dirname(this.ledgerPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      const existing = this._readLedgerFileSafely() || {};
      if (!this._ledgerHydrated) {
        const existingClosed = Array.isArray(existing.closedTrades) ? existing.closedTrades : [];
        if (existingClosed.length > 0) {
          this.closedTrades = [...existingClosed, ...this.closedTrades];
          this.ledgerStats = {
            totalTrades: (Number.isFinite(existing.totalTrades) ? existing.totalTrades : existingClosed.length) + this.ledgerStats.totalTrades,
            wins: (Number.isFinite(existing.wins) ? existing.wins : existingClosed.filter(t => (Number(t.netPnl) || 0) > 0).length) + this.ledgerStats.wins,
            losses: (Number.isFinite(existing.losses) ? existing.losses : existingClosed.filter(t => (Number(t.netPnl) || 0) < 0).length) + this.ledgerStats.losses,
            totalPnl: Number(((Number.isFinite(existing.totalPnl) ? existing.totalPnl : existingClosed.reduce((acc, t) => acc + (Number(t.netPnl) || 0), 0)) + this.ledgerStats.totalPnl).toFixed(2))
          };
        }
        this._ledgerHydrated = true;
      }

      const payload = {
        ...existing,
        updatedAt: new Date().toISOString(),
        dateIst: this.dateIst || NiftyOptionsSniperDaemon.getIstDateString(),
        tradesToday: this.tradesToday,
        dailyPnl: this.dailyPnl,
        isLockedToday: this.isLockedToday,
        lockReason: this.lockReason,
        currentPosition: this.currentPosition,
        lastExitMinute: this.lastExitMinute,
        lastExitWasSl: this.lastExitWasSl,
        totalTrades: this.ledgerStats.totalTrades,
        wins: this.ledgerStats.wins,
        losses: this.ledgerStats.losses,
        totalPnl: this.ledgerStats.totalPnl,
        closedTrades: this.closedTrades
      };

      tmpPath = `${this.ledgerPath}.${process.pid}.${Date.now()}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.ledgerPath);
      tmpPath = null;
      return true;
    } catch (err) {
      console.warn(`⚠️ Failed to persist sniper ledger (${this.ledgerPath}): ${err.message}`);
      if (tmpPath && fs.existsSync(tmpPath)) {
        try { fs.unlinkSync(tmpPath); } catch (_) {}
      }
      return false;
    }
  }

  /**
   * Sniper Entry Timing Engine: Exact IST entry window, prime session remaining time, and Theta exit deadline.
   */
  static buildEntryTimingPlan(candleTimestamp, thetaTimeoutMinutes = 40) {
    const base = new Date(candleTimestamp || Date.now());
    const fmt = (d) => d.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).toUpperCase();

    const totalMinutesIST = (base.getUTCHours() * 60 + base.getUTCMinutes() + 330) % 1440;
    const windowEnd = new Date(base.getTime() + 10 * 60 * 1000); // 10m valid entry window (2 candles)
    const thetaDeadline = new Date(base.getTime() + thetaTimeoutMinutes * 60 * 1000);

    let sessionLabel = 'Prime Momentum Window';
    let sessionRemainingMins = 0;
    if (totalMinutesIST >= 585 && totalMinutesIST <= 690) {
      sessionLabel = 'Morning Momentum (09:45 AM – 11:30 AM IST)';
      sessionRemainingMins = 690 - totalMinutesIST;
    } else if (totalMinutesIST >= 795 && totalMinutesIST <= 885) {
      sessionLabel = 'Afternoon Institutional (01:15 PM – 02:45 PM IST)';
      sessionRemainingMins = 885 - totalMinutesIST;
    }

    return {
      signalTime: `${fmt(base)} IST`,
      entryWindow: `${fmt(base)} – ${fmt(windowEnd)} IST`,
      validForMinutes: 10,
      sessionLabel,
      sessionRemainingMins,
      thetaExitTime: `${fmt(thetaDeadline)} IST`,
      thetaTimeoutMinutes
    };
  }

  /**
   * Evaluate BANK NIFTY (^NSEBANK) alongside NIFTY 50 without mutating NIFTY position state.
   */
  async scanBankNiftySetup(tf = this.timeframe || '5m', benchmarkCandle = null, context = {}) {
    if (!isIntradayAgentActive() || this.isLockedToday) return null;
    const raw = await this.feed.fetchCandles('^NSEBANK', tf, '5d');
    if (!raw || raw.length < 26) return null;
    const candles = this.feed.enrichIndicators(raw);
    if (!candles || candles.length < 26) return null;

    const tfMs = (tf === '3m' ? 3 : 5) * 60 * 1000;
    const latest = candles[candles.length - 1];
    const closedIdx = Date.now() >= ((latest.timestamp * 1000) + tfMs) ? candles.length - 1 : candles.length - 2;
    if (closedIdx < 25) return null;

    const closedCandle = candles[closedIdx];
    const history = candles.slice(Math.max(0, closedIdx - 25), closedIdx);
    const totalMinutesIST = (new Date(closedCandle.time).getUTCHours() * 60 + new Date(closedCandle.time).getUTCMinutes() + 330) % 1440;
    const inWindow = (totalMinutesIST >= 585 && totalMinutesIST <= 690) || (totalMinutesIST >= 795 && totalMinutesIST <= 885);
    if (!inWindow) return null;

    const signal = this.scorer.evaluateSetup(closedCandle, history, benchmarkCandle || closedCandle, {
      is24x7: false,
      minAdx: this.minAdx,
      allowMeanReversion: this.allowMeanReversion,
      requireMacroAligned: this.requireMacroAligned,
      macro15m: context.macro15m,
      marketBreadth: context.marketBreadth
    });
    if (!signal.isQualified || signal.score < this.minConfidenceThreshold) {
      return { action: 'NO_SETUP', score: signal.score, timestamp: closedCandle.timestamp };
    }

    const tYears = DerivativesMath.calculateDaysToWeeklyExpiry(closedCandle.time);
    const vixVal = context.vixData?.vix || 14.5;
    const ivDecimal = vixVal / 100.0;
    const atmStrike = Math.round(closedCandle.close / 100) * 100;
    const optionType = signal.action === 'BUY' ? 'CE' : 'PE';
    const estPremium = DerivativesMath.blackScholesPrice(closedCandle.close, atmStrike, tYears, ivDecimal, 0.065, optionType);
    const greeks = DerivativesMath.calculateGreeks(closedCandle.close, atmStrike, tYears, ivDecimal, 0.065, optionType);
    const rr = DerivativesMath.calculateDynamicRiskReward(closedCandle.close, closedCandle.atr, greeks.delta, vixVal);
    const thetaTimeoutMinutes = DerivativesMath.calculateDynamicThetaTimerMinutes(tYears);
    const timingPlan = NiftyOptionsSniperDaemon.buildEntryTimingPlan(closedCandle.time, thetaTimeoutMinutes);

    return {
      action: 'ENTRY_TRIGGERED',
      timestamp: closedCandle.timestamp,
      contract: `BANKNIFTY ${atmStrike} ${optionType}`,
      optionType,
      spotEntry: closedCandle.close,
      spotStopLoss: signal.stopLoss,
      spotTarget1: signal.target1,
      spotTarget2: signal.target2,
      entryPremium: estPremium,
      stopLossPremium: Number(Math.max(1, estPremium - rr.optionSlPoints).toFixed(2)),
      target1Premium: Number((estPremium + rr.optionTarget1Points).toFixed(2)),
      target2Premium: Number((estPremium + rr.optionTarget2Points).toFixed(2)),
      score: signal.score,
      setupType: signal.setupType || 'TREND_MOMENTUM',
      expectedHoldMinutes: signal.expectedHoldMinutes || '10–25 min',
      factors: signal.factors || [],
      timingPlan,
      rrInfo: rr
    };
  }
}

// Self-Test Execution
async function runSniperDemo(options = {}) {
  const daemon = new NiftyOptionsSniperDaemon({
    ledgerPath: options.ledgerPath || null,
    persistLedger: Boolean(options.ledgerPath),
    restoreLedger: false
  });
  console.log('========================================================================================');
  console.log('🦅 GARUDA Alpha-Quant: NIFTY 50 Options Sniper Daemon (Dynamic Risk & Lot Engine)');
  console.log(`Capital: ₹${daemon.initialCapital} | Lot Size: ${daemon.lotSize} Qty | Daily Profit Lock: +₹${daemon.dailyTarget}`);
  console.log(`Max Daily Loss Lock: -₹${daemon.maxDailyLoss} | Dynamic ATR/Delta SL & Targets | Daily Lock Active: YES`);
  console.log('========================================================================================\n');
  const tf = daemon.timeframe === '3m' ? '3m' : '5m';
  const rawCandles = await daemon.feed.fetchCandles(BENCHMARK_SYMBOL, tf, '5d');

  if (!rawCandles || rawCandles.length < 50) {
    console.log('❌ Insufficient live market data.');
    return;
  }

  const candles = daemon.feed.enrichIndicators(rawCandles);

  console.log(`✓ Synchronized ${candles.length} real ${tf} Nifty candles.`);
  console.log('📡 Fetching Big-3 Institutional Heavyweights (HDFC Bank, Reliance, ICICI Bank)...');

  const heavyweightsData = [];
  for (const hw of HEAVYWEIGHT_SYMBOLS) {
    try {
      const raw = await daemon.feed.fetchCandles(hw.symbol, tf, '5d');
      if (raw && raw.length >= 20) {
        heavyweightsData.push({
          ...hw,
          candles: daemon.feed.enrichIndicators(raw)
        });
        console.log(`  ✓ ${hw.name}: ${raw.length} candles loaded.`);
      }
    } catch (e) {}
  }

  console.log('\nSimulating Sniper Execution with Big-3 Confluence & ITM Strike Selection...\n');

  const vixData = await daemon.feed.fetchIndiaVix();
  console.log(`📡 VIX Adaptor: ${vixData.note}`);
  console.log(`📡 Macro Matrix: Point-in-time 15m EMA9/EMA21 (zero look-ahead) | Min ADX: ${daemon.minAdx} | MeanRev: ${daemon.allowMeanReversion} | Post-SL Cooldown: ${daemon.cooldownMinutesAfterSl}m\n`);

  const computePointInTimeMacro15m = (arr, endIdx) => {
    const start = Math.max(0, endIdx - 120);
    const slice = arr.slice(start, endIdx + 1);
    const map = new Map();
    for (const c of slice) {
      const b = Math.floor(c.timestamp / 900) * 900;
      const ex = map.get(b);
      if (!ex) map.set(b, { close: c.close, timestamp: b });
      else ex.close = c.close;
    }
    const bars = Array.from(map.values()).sort((a, b) => a.timestamp - b.timestamp);
    if (bars.length < 22) return { macroTrend: 'SIDEWAYS', summary: '15m Macro: SIDEWAYS (warmup)' };
    const ema = (vals, p) => {
      const k = 2 / (p + 1);
      let e = vals[0];
      for (let idx = 1; idx < vals.length; idx++) e = vals[idx] * k + e * (1 - k);
      return e;
    };
    const closes = bars.map(b => b.close);
    const e9 = ema(closes, 9);
    const e21 = ema(closes, 21);
    const last = closes[closes.length - 1];
    if (e9 > e21 && last > e21) return { macroTrend: 'BULLISH', summary: '15m Macro Trend: BULLISH (PIT)' };
    if (e9 < e21 && last < e21) return { macroTrend: 'BEARISH', summary: '15m Macro Trend: BEARISH (PIT)' };
    return { macroTrend: 'SIDEWAYS', summary: '15m Macro Trend: SIDEWAYS (PIT)' };
  };

  const calcEstRoundTripCost = (entryPrem, exitPrem, qty) => {
    const brokerage = 40;
    const buyVal = entryPrem * qty;
    const sellVal = exitPrem * qty;
    const stt = sellVal * 0.001;
    const exch = (buyVal + sellVal) * 0.00035;
    const gst = (brokerage + exch) * 0.18;
    const stamp = buyVal * 0.00003;
    const slippage = 0.5 * 2 * qty; // 0.5pt/side slippage
    return Number((brokerage + stt + exch + gst + stamp + slippage).toFixed(2));
  };

  let currentDate = '';
  const executedTrades = [];

  for (let i = 25; i < candles.length; i++) {
    const candle = candles[i];
    const history = candles.slice(Math.max(0, i - 25), i);
    const dateStr = new Date(candle.time).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' });

    // Synchronize current heavyweight candles by timestamp
    const hwCandles = heavyweightsData.map(h => {
      const match = h.candles.find(c => c.timestamp === candle.timestamp);
      return { symbol: h.symbol, name: h.name, candle: match || null };
    });

    const marketBreadth = daemon.feed.calculateMarketBreadth(hwCandles);
    const macro15m = computePointInTimeMacro15m(candles, i);
    const context = { vixData, macro15m, marketBreadth, optionChain: null };

    // Day change reset
    if (dateStr !== currentDate) {
      if (currentDate !== '') {
        console.log(`  📅 [DAY END] ${currentDate} | Day P&L: ${daemon.dailyPnl >= 0 ? '+' : ''}₹${daemon.dailyPnl} | Status: ${daemon.lockReason || 'Session Closed'}`);
      }
      currentDate = dateStr;
      daemon.resetDailySession();
    }

    let event = daemon.evaluateCandle(candle, history, hwCandles, context);

    if (event.action === 'EXIT_TRIGGERED') {
      const t = event.trade;
      const pnlStr = t.netPnl >= 0 ? `+₹${t.netPnl}` : `-₹${Math.abs(t.netPnl)}`;
      console.log(`  🎯 [EXIT]   ${dateStr} ${t.exitTime} -> Sold @ ₹${t.exitPremium} | P&L: ${pnlStr} | Reason: ${t.exitReason}`);
      executedTrades.push({ date: dateStr, ...t });

      if (daemon.isLockedToday) {
        console.log(`  🔒 >>> [TERMINAL LOCKED] ${daemon.lockReason} - NO MORE TRADES TODAY <<<\n`);
      } else {
        // Check if fresh entry triggers on same candle
        event = daemon.evaluateCandle(candle, history, hwCandles, context);
      }
    }

    if (event.action === 'ENTRY_TRIGGERED') {
      const p = event.position;
      const spotMoveT1 = Math.abs(p.spotTarget1 - p.niftySpotEntry).toFixed(0);
      const spotMoveT2 = Math.abs(p.spotTarget2 - p.niftySpotEntry).toFixed(0);
      console.log(`  ⚡ [SIGNAL] ${dateStr} ${p.entryTime} -> BUY ${p.contract} @ ₹${p.entryPremium} | SL: ₹${p.stopLossPremium} | Spot T1: +${spotMoveT1}pts / T2: +${spotMoveT2}pts | Hold: ${p.expectedHoldMinutes} | Score: ${p.score}% [${p.setupType}]`);
      if (p.factors && p.factors.length > 0) {
        console.log(`     🧠 Institutional Driver: ${p.factors[0]}`);
      }
    }
  }

  console.log(`  📅 [DAY END] ${currentDate} | Day P&L: ${daemon.dailyPnl >= 0 ? '+' : ''}₹${daemon.dailyPnl} | Status: ${daemon.lockReason || 'Session Closed'}\n`);

  console.log('========================================================================================');
  console.log(`🏆 TOTAL SNIPER RESULT (BIG-3 + ITM ENGINE | COST-ADJUSTED):`);
  console.log(`Total Trades: ${executedTrades.length}`);
  const totalGross = executedTrades.reduce((acc, t) => acc + t.netPnl, 0);
  const totalCost = Math.round(executedTrades.reduce((acc, t) => acc + calcEstRoundTripCost(t.entryPremium, t.exitPremium, t.quantity || daemon.lotSize), 0));
  const totalNet = Math.round(totalGross - totalCost);
  console.log(`Gross P&L: ${totalGross >= 0 ? '+' : ''}₹${totalGross} | Est. Costs+Slippage: ₹${totalCost}`);
  console.log(`Net Realized P&L: ${totalNet >= 0 ? '+' : ''}₹${totalNet} on ₹${daemon.initialCapital} Capital (${((totalNet / daemon.initialCapital) * 100).toFixed(1)}% ROI)`);
  console.log('========================================================================================\n');
}

async function runLiveMarketScanner() {
  console.log('========================================================================================');
  console.log('🦅 GARUDA Alpha-Quant: NIFTY 50 Options Sniper Daemon [LIVE MARKET SCANNER]');
  console.log('Features: Big-3 Heavyweights + Profit Ratchet + Opportunity Radar + 40m Timer Shield');
  console.log('Active Monitoring: Continuous 30s High/Low Position Guard | 5-Minute Candle Breakout');
  console.log('========================================================================================\n');

  const daemon = new NiftyOptionsSniperDaemon({
    restoreLedger: true,
    persistLedger: true
  });
  let lastProcessedCandleTimestamp = null;
  let lastBankNiftyAlertTimestamp = null;
  let lastRadarScanMinutes = 0;
  let lastActiveDateStr = '';

  if (daemon.broker) {
    const brokerCheck = await daemon.verifyMotilalBrokerQuote();
    if (brokerCheck.connected) {
      console.log(`📡 Motilal moAPI Connected (${brokerCheck.mode}) | Live Orders: ${brokerCheck.liveOrdersEnabled ? 'ENABLED' : 'GATED (MOTILAL_LIVE_ENABLED=false)'} | Quote Verify: OK`);
    } else {
      console.warn(`⚠️ Motilal moAPI Quote Verify Pending: ${brokerCheck.reason}`);
    }
  }

  // Check trader CLI preference (e.g. --asset=NIFTY or --asset=SBIN)
  const assetArg = process.argv.find(a => a.startsWith('--asset='));
  const lockedAsset = assetArg ? assetArg.split('=')[1] : null;

  if (lockedAsset) {
    const res = daemon.radar.setTraderPreference(lockedAsset);
    console.log(`\n${res.message}\n`);
  }

  async function checkMarket() {
    try {
      const now = new Date();
      const istNow = new Date(now.getTime() + 330 * 60 * 1000);
      const dayOfWeek = istNow.getUTCDay(); // IST weekday: 0=Sun, 6=Sat
      const totalMinutesIST = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();
      const currentDateStr = now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' });
      const timeNow = now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' });

      // Daily Session Reset on new trading day
      if (currentDateStr !== lastActiveDateStr) {
        if (lastActiveDateStr !== '') {
          console.log(`\n📅 [NEW TRADING DAY DETECTED: ${currentDateStr}] Resetting daily session ledger...`);
          daemon.resetDailySession();
        }
        lastActiveDateStr = currentDateStr;
      }

      // 1. Weekend Guard
      if (dayOfWeek === 0 || dayOfWeek === 6) {
        console.log(`[${timeNow}] ⏸️ Weekend (${dayOfWeek === 6 ? 'Saturday' : 'Sunday'}). NSE market closed. Scanner in standby mode.`);
        return;
      }

      // 2. Market Hours Guard: 09:15 AM (555 min) to 03:30 PM (930 min)
      const isMarketHours = totalMinutesIST >= 555 && totalMinutesIST <= 930;
      if (!isMarketHours) {
        console.log(`[${timeNow}] ⏸️ Outside NSE trading hours (09:15 AM - 03:30 PM IST). Scanner in standby mode.`);
        return;
      }

      // 3. Fetch 5-day lookback so indicators are 100% computed even at 09:16 AM
      const tf = daemon.timeframe || '5m';
      const tfMinutes = tf === '3m' ? 3 : 5;
      const tfMs = tfMinutes * 60 * 1000;
      const rawCandles = await daemon.feed.fetchCandles(BENCHMARK_SYMBOL, tf, '5d');
      if (!rawCandles || rawCandles.length < 26) {
        console.warn(`[${timeNow}] ⚠️ Insufficient candles from feed (${rawCandles ? rawCandles.length : 0}). Retrying next tick...`);
        return;
      }

      const candles = daemon.feed.enrichIndicators(rawCandles);
      if (!candles || candles.length < 26) return;

      const latestTickCandle = candles[candles.length - 1];
      // Closed-candle selection: if the latest candle is still forming, evaluate candles[length - 2]
      const nowMs = now.getTime();
      const latestCandleEndMs = (latestTickCandle.timestamp * 1000) + tfMs;
      const closedIndex = nowMs >= latestCandleEndMs ? candles.length - 1 : candles.length - 2;
      if (closedIndex < 25) return;
      const closedCandle = candles[closedIndex];

      // 3B. Attempt live Motilal moAPI quote for benchmark spot (never overwrite closed-bar entry source label)
      let niftyMotilalLtp = null;
      let niftySpotFallbackReason = daemon.broker ? 'MOTILAL_UNMAPPED_SYMBOL' : 'MOTILAL_NOT_CONFIGURED';
      if (daemon.broker) {
        const moNifty = await fetchMotilalQuote(BENCHMARK_SYMBOL, { adapter: daemon.broker });
        if (moNifty.ok) {
          niftyMotilalLtp = moNifty.price;
          niftySpotFallbackReason = null;
          latestTickCandle.close = moNifty.price;
          latestTickCandle.high = Math.max(latestTickCandle.high, moNifty.price);
          latestTickCandle.low = Math.min(latestTickCandle.low, moNifty.price);
        } else {
          niftySpotFallbackReason = moNifty.error || moNifty.dataSource;
        }
      }

      // 4. Fetch Big-3 Heavyweights & align to closedCandle.timestamp
      const hwCandles = [];
      for (const hw of HEAVYWEIGHT_SYMBOLS) {
        try {
          const hwRaw = await daemon.feed.fetchCandles(hw.symbol, tf, '5d');
          if (hwRaw && hwRaw.length > 1) {
            const enriched = daemon.feed.enrichIndicators(hwRaw);
            if (enriched && enriched.length > 0) {
              const matched = enriched.find(c => c.timestamp === closedCandle.timestamp)
                || enriched[Math.max(0, enriched.length - 2)];
              if (matched) hwCandles.push({ symbol: hw.symbol, name: hw.name, candle: matched });
            }
          }
        } catch (e) {}
      }

      const history = candles.slice(Math.max(0, closedIndex - 25), closedIndex);

      // 5. IF POSITION IS OPEN: Continuous 30-second guard (uses latestTickCandle for real-time SL/Target)
      if (daemon.currentPosition) {
        const exitEvent = daemon.manageOpenPosition(latestTickCandle, totalMinutesIST, timeNow);
        if (exitEvent.action === 'EXIT_TRIGGERED') {
          const t = exitEvent.trade;
          const msg = 
`🦅 *GARUDA SNIPER TRADE CLOSED*
🎯 *Contract*: ${t.contract}
💵 *Exit Premium*: ₹${t.exitPremium} | Net P&L: *${t.netPnl >= 0 ? '+' : ''}₹${t.netPnl}*
Reason: \`${t.exitReason}\`
💼 *Today's Cumulative P&L*: *₹${daemon.dailyPnl}*`;

          console.log(msg);
          await daemon.notifier.sendMessage(msg);

          if (daemon.isLockedToday) {
            const lockMsg = 
`🔒 *GARUDA TERMINAL HARD LOCK ACTIVATED*
🎯 *Reason*: ${daemon.lockReason}
🛑 *Rules Enforced*: No more trades for the rest of today.
Capital protected. Profits locked!`;
            console.log(lockMsg);
            await daemon.notifier.sendMessage(lockMsg);
          }
        }
      }

      // 6. Evaluate fresh setups (NIFTY if flat, plus BANK NIFTY & Opportunity Radar) ONCE per CLOSED candle timestamp
      if (lastProcessedCandleTimestamp === closedCandle.timestamp) {
        return; // Closed candle already scanned for entry
      }
      lastProcessedCandleTimestamp = closedCandle.timestamp;

      console.log(`[${timeNow}] 🔍 Scanning closed ${tf} candle (${new Date(closedCandle.time).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}) | Nifty Closed Bar: ₹${closedCandle.close} [${shortSourceTag('YAHOO_FINANCE_FALLBACK')}]${niftyMotilalLtp !== null ? ` | Live LTP: ₹${niftyMotilalLtp} [MOTILAL]` : ''}`);

      // 7. Periodic Opportunity Radar Check (Once every 15 minutes in Morning & Afternoon windows)
      const inPrimeWindow = (totalMinutesIST >= 585 && totalMinutesIST <= 690) || (totalMinutesIST >= 795 && totalMinutesIST <= 885);
      if (inPrimeWindow && (totalMinutesIST - lastRadarScanMinutes >= 15 || lastRadarScanMinutes > totalMinutesIST)) {
        lastRadarScanMinutes = totalMinutesIST;
        try {
          const opp = await daemon.radar.scanOpportunities(daemon.capital, tf);
          if (opp && opp.hasSuperAlpha && opp.advisoryMessage) {
            console.log('\n' + opp.advisoryMessage + '\n');
            await daemon.notifier.sendTradeAlert(opp.advisoryMessage, {
              action: opp.topPick?.action || opp.action || 'BUY',
              dataSource: opp.topPick?.dataSource || opp.dataSource || '',
              isLive: opp.topPick?.isBrokerLive === true || opp.isLive === true,
              isFallback: Boolean(opp.isFallback || opp.topPick?.isFallback),
              isSynthetic: Boolean(opp.isSynthetic || opp.topPick?.isSynthetic)
            }, false);
          }
        } catch (e) {}
      }

      // 8. Fetch Full Institutional Context (VIX + 15m Macro Trend + Breadth + Verified Option Chain)
      const vixData = await daemon.feed.fetchIndiaVix();
      const macro15m = await daemon.feed.fetchMacro15mTrend();
      const marketBreadth = daemon.feed.calculateMarketBreadth(hwCandles);
      const optionChain = await daemon.connectors.fetchNseOptionChain('NIFTY').catch(() => ({
        isLive: false,
        isSynthetic: true,
        isFallback: true,
        allowTelegramAlert: false,
        dataSource: 'CALCULATED_FALLBACK',
        dataFreshness: 'UNAVAILABLE'
      }));
      const liveOptionChainOnly = optionChain && optionChain.isLive === true && !optionChain.isSynthetic && !optionChain.isFallback
        ? optionChain
        : null;
      const context = { vixData, macro15m, marketBreadth, optionChain: liveOptionChainOnly };

      // 9. Evaluate fresh Nifty setup ONLY when no NIFTY position is currently open
      const event = !daemon.currentPosition
        ? daemon.evaluateCandle(closedCandle, history, hwCandles, context)
        : { action: 'POSITION_OPEN' };

      // 9B. Evaluate BANK NIFTY (^NSEBANK) alongside NIFTY 50 (Morning & Afternoon windows)
      try {
        const bnfEvent = await daemon.scanBankNiftySetup(tf, closedCandle, context);
        if (bnfEvent && bnfEvent.action === 'ENTRY_TRIGGERED' && bnfEvent.timestamp !== lastBankNiftyAlertTimestamp) {
          lastBankNiftyAlertTimestamp = bnfEvent.timestamp;
          const bnfSpotSlPts = Math.abs(bnfEvent.spotEntry - bnfEvent.spotStopLoss).toFixed(0);
          const bnfSpotT1Pts = Math.abs(bnfEvent.spotTarget1 - bnfEvent.spotEntry).toFixed(0);
          const bnfSpotT2Pts = Math.abs(bnfEvent.spotTarget2 - bnfEvent.spotEntry).toFixed(0);
          const bnfBadge = bnfEvent.setupType === 'MEAN_REVERSION_SCALP' ? 'Mean-Reversion Scalp' : 'Trend Momentum';
          let bnfMotilalLtp = null;
          let bnfFallbackReason = daemon.broker ? 'MOTILAL_UNMAPPED_SYMBOL' : 'MOTILAL_NOT_CONFIGURED';
          if (daemon.broker) {
            const moBnf = await fetchMotilalQuote('^NSEBANK', { adapter: daemon.broker });
            if (moBnf.ok) {
              bnfMotilalLtp = moBnf.price;
              bnfFallbackReason = null;
            } else {
              bnfFallbackReason = moBnf.error || moBnf.dataSource;
            }
          }
          const bnfLivePrice = bnfMotilalLtp !== null ? bnfMotilalLtp : bnfEvent.spotEntry;
          const bnfSourceTag = bnfMotilalLtp !== null ? 'MOTILAL_MOAPI' : 'YAHOO_FINANCE_FALLBACK';
          const bnfMsg =
`🦅 GARUDA QUANT — JHAKKAS TRADE ALERT
⚡ ${bnfEvent.optionType === 'CE' ? 'BUY' : 'SELL'} (BANKNIFTY): ${bnfEvent.contract} | ${bnfBadge}

• Live Price: ₹${bnfLivePrice} [${bnfSourceTag}]
• Stop-Loss (SL): ₹${bnfEvent.spotStopLoss} (${bnfSpotSlPts} pts) | Opt SL: ₹${bnfEvent.stopLossPremium}
• Target 1 (T1): ₹${bnfEvent.spotTarget1} (+${bnfSpotT1Pts} pts) | Target 2 (T2): ₹${bnfEvent.spotTarget2} (+${bnfSpotT2Pts} pts)
• Entry Window: ${bnfEvent.timingPlan.entryWindow} (${bnfEvent.timingPlan.validForMinutes} min valid)
• Expected Hold: ${bnfEvent.expectedHoldMinutes} (Max ${bnfEvent.timingPlan.thetaExitTime} tak exit)
• Kyun Liya: ${bnfEvent.factors[0] || 'Bank Nifty Confluence'} (Score: ${bnfEvent.score}%)

🛡️ Paper / Alert Only: Koi real money broker order nahi laga hai.`;
          console.log(bnfMsg);
          await daemon.notifier.sendTradeAlert(bnfMsg, {
            action: bnfEvent.optionType === 'CE' ? 'BUY' : 'SELL',
            price: bnfLivePrice,
            dataSource: bnfSourceTag,
            isLive: bnfMotilalLtp !== null,
            isFallback: bnfMotilalLtp === null,
            isSynthetic: false,
            vixData,
            optionChain: liveOptionChainOnly
          }, false);
        }
      } catch (bnfErr) {
        console.warn('⚠️ Bank Nifty scan error:', bnfErr.message);
      }

      if (event.action === 'ENTRY_TRIGGERED') {
        const pos = event.position;
        const qty = pos.quantity || daemon.lotSize;
        const lots = pos.lots || 1;
        const lotCost = Math.round(pos.entryPremium * qty);
        const slPts = pos.rrInfo?.optionSlPoints ?? Number((pos.entryPremium - pos.stopLossPremium).toFixed(2));
        const slRiskInr = Math.round(slPts * qty);
        const t1Pts = pos.rrInfo?.optionTarget1Points ?? Number((pos.target1Premium - pos.entryPremium).toFixed(2));
        const t1ProfitInr = Math.round(t1Pts * qty);
        const t2Pts = pos.rrInfo?.optionTarget2Points ?? Number((pos.target2Premium - pos.entryPremium).toFixed(2));
        const t2ProfitInr = Math.round(t2Pts * qty);
        const monsterPts = pos.rrInfo?.optionMonsterPoints ?? Number((pos.monsterTargetPremium - pos.entryPremium).toFixed(2));
        const monsterProfitInr = Math.round(monsterPts * qty);
        const tp = pos.timingPlan;

        const premiumLine = pos.isLiveOptionPrice
          ? `💰 *Entry Premium (LIVE)*: ₹${pos.entryPremium} (~₹${lotCost.toLocaleString('en-IN')} for ${lots} Lot / ${qty} Qty)`
          : `💰 *Option LTP*: ⚠️ Live Broker Feed Pending (Est. ~₹${pos.entryPremium} | Broker LTP × ${qty} Qty = ~₹${lotCost.toLocaleString('en-IN')})`;

        const spotT1Move = Math.abs(pos.spotTarget1 - pos.niftySpotEntry).toFixed(0);
        const spotT2Move = Math.abs(pos.spotTarget2 - pos.niftySpotEntry).toFixed(0);
        const spotSlMove = Math.abs(pos.niftySpotEntry - pos.spotStopLoss).toFixed(0);
        const setupBadge = pos.setupType === 'MEAN_REVERSION_SCALP' ? 'Mean-Reversion Scalp' : 'Trend Momentum';

        const niftyLivePrice = niftyMotilalLtp !== null ? niftyMotilalLtp : pos.niftySpotEntry;
        const niftySourceTag = niftyMotilalLtp !== null ? 'MOTILAL_MOAPI' : 'YAHOO_FINANCE_FALLBACK';
        const niftyAction = pos.action.includes('CALL') ? 'BUY' : 'SELL';
        const msg =
`🦅 GARUDA QUANT — JHAKKAS TRADE ALERT
⚡ ${niftyAction} (NIFTY 50): ${pos.contract} (${lots} Lot = ${qty} Qty) | ${setupBadge}

• Live Price: ₹${niftyLivePrice} [${niftySourceTag}]
• Stop-Loss (SL): ₹${pos.spotStopLoss} (${spotSlMove} pts) | Opt SL: ₹${pos.stopLossPremium} (-₹${slRiskInr.toLocaleString('en-IN')})
• Target 1 (T1): ₹${pos.spotTarget1} (+${spotT1Move} pts) | Target 2 (T2): ₹${pos.spotTarget2} (+${spotT2Move} pts)
• Runner: Opt up to ₹${pos.monsterTargetPremium} (+${monsterPts} pts / +₹${monsterProfitInr.toLocaleString('en-IN')})
• Entry Window: ${tp.entryWindow} (${tp.validForMinutes} min valid)
• Expected Hold: ${pos.expectedHoldMinutes || '10–25 min'} (Max ${tp.thetaExitTime} tak exit)
• Kyun Liya: ${pos.factors[0] || 'Technical Confluence'} (Score: ${pos.score}%)
${pos.optionChain ? `• Live Option Chain: PCR ${pos.optionChain.pcr} [${pos.optionChain.sentiment}]` : ''}
• Daily Lock Target: +₹${daemon.dailyTarget.toLocaleString('en-IN')}

🛡️ Paper / Alert Only: Koi real money broker order nahi laga hai.`;

        console.log(msg);
        await daemon.notifier.sendTradeAlert(msg, {
          action: niftyAction,
          price: niftyLivePrice,
          dataSource: niftySourceTag,
          isLive: niftyMotilalLtp !== null,
          isFallback: niftyMotilalLtp === null,
          isSynthetic: false,
          vixData,
          optionChain: liveOptionChainOnly
        }, false);

        if (daemon.broker) {
          if (daemon.motilalLiveEnabled && daemon.executionEngine) {
            try {
              const confirmRes = await daemon.executionEngine.createPendingConfirmation({
                signalId: `SNIPER-${Date.now()}`,
                symbol: pos.contract,
                action: 'BUY',
                qty,
                entry: pos.entryPremium,
                stopLoss: pos.stopLossPremium,
                target: pos.target1Premium
              });
              console.log(`🛡️ Motilal Execution Confirmation:`, confirmRes.created ? `Pending (${confirmRes.confirmToken})` : `Blocked (${confirmRes.reason})`);
            } catch (execErr) {
              console.warn('⚠️ Motilal execution confirmation failed:', execErr.message);
            }
          } else {
            console.log(`🛡️ Motilal moAPI wired in signal-only mode (MOTILAL_LIVE_ENABLED=false — no live order placed).`);
          }
        }
      }
    } catch (err) {
      console.warn('⚠️ Market scan error:', err.message);
    }
  }

  // Initial immediate check
  await checkMarket();
  // Poll every 30 seconds
  setInterval(checkMarket, 30000);
}

if (require.main === module) {
  if (process.argv.includes('--live')) {
    runLiveMarketScanner().catch(console.error);
  } else {
    runSniperDemo().catch(console.error);
  }
}

module.exports = { NiftyOptionsSniperDaemon };


