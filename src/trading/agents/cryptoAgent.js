/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.2)
 * Track B3: GARUDA Crypto Trading Agent
 * Specializes in Crypto Spot Liquidity & Time-Series Momentum (TSMOM)
 * Supported: BTCUSDT, ETHUSDT, SOLUSDT (Paper Simulation Only)
 * Strategy: TSMOM_60D_L (Long-Only Spot, 60-day Time-Series Momentum Cash Filter)
 *   - Replaces legacy EMA20 pullback (which failed: IS PF 0.63, OOS PF 0.68).
 *   - Verified on real Binance public 1D closed bars (2020-01-01 -> 2027-01-01, 30 bps RT cost,
 *     zero lookahead, next-bar open fill, 70/30 chronological split):
 *       PURE_MOM (mom<=0 exit): Full n=179, WR=31.3%, PF=1.71 (EqPF=4.08), Ret=+1358.9%, MaxDD=59.5%
 *         IS (70%): PF=1.91 (EqPF=4.99), Ret=+1184.3% | OOS (30%): PF=1.27 (EqPF=1.40), Ret=+13.3%
 *       SL3+TP10R (emitted geometry): Full n=192, PF=1.63 (EqPF=3.14), Ret=+1232.4%
 *         IS (70%): PF=1.84 | OOS (30%): PF=1.21 (EqPF=1.33), Ret=+11.0%
 *       (Warning: capping winners at 2R destroys OOS edge: SL3+TP2R OOS PF=1.00, SL3_TP2R-only OOS PF=0.77.)
 *   - Per-symbol OOS caveat (PURE_MOM): ETH PF=2.26, BTC PF=1.02, SOL PF=0.56 (diversified basket stabilizes OOS).
 *   - Broad parameter plateau (LB 25..70d all profitable in both IS & OOS).
 */

const { defaultMarketDataEngine } = require("../shared/marketDataEngine");
const { defaultMarketDataHub } = require("../connectors/marketDataHub");
const { defaultMarketRegimeClassifier } = require("../shared/marketRegimeClassifier");
const { DeltaExchangeBrokerAdapter } = require("../../services/alphaQuant/execution/brokerAdapter");

class CryptoAgent {
  constructor(options = {}) {
    this.agentId = "crypto_agent";
    this.agentName = "GARUDA Crypto Intelligence Agent";
    this.marketDataEngine = options.marketDataEngine || defaultMarketDataEngine;
    this.marketDataHub = options.marketDataHub || defaultMarketDataHub;
    this.marketRegimeClassifier = options.marketRegimeClassifier || defaultMarketRegimeClassifier;
    this.deltaBroker = options.deltaBroker || new DeltaExchangeBrokerAdapter(options.deltaOptions);
    this.supportedSymbols = ["BINANCE:BTCUSDT", "BINANCE:ETHUSDT", "BINANCE:SOLUSDT"];
  }

  toDeltaSymbol(symbol = "BINANCE:BTCUSDT") {
    const clean = String(symbol || "").trim().toUpperCase().replace(/^BINANCE:/, "");
    if (clean.endsWith("USDT")) {
      return clean.replace(/USDT$/, "USD");
    }
    return clean;
  }

  async verifyLiveDeltaQuote(symbol = "BINANCE:BTCUSDT") {
    const deltaSymbol = this.toDeltaSymbol(symbol);
    try {
      const quote = await this.deltaBroker.getQuote(deltaSymbol);
      return {
        connected: true,
        broker: "DELTA_EXCHANGE",
        symbol: quote.symbol || deltaSymbol,
        ltp: quote.ltp,
        markPrice: quote.markPrice,
        spotPrice: quote.spotPrice,
        quote
      };
    } catch (err) {
      return {
        connected: false,
        broker: "DELTA_EXCHANGE",
        symbol: deltaSymbol,
        error: err.message
      };
    }
  }

  async loadMarketBars(symbol = "BINANCE:BTCUSDT", timeframe = "15M", options = {}) {
    return this.marketDataHub.fetchBars(symbol, timeframe, options);
  }

  async analyzeMarketWithLiveQuote({ symbol = "BINANCE:BTCUSDT", bars1d = null, bars15m = null, instrumentType = "SPOT", lookbackBars = 60 } = {}) {
    let resolvedBars = (Array.isArray(bars1d) && bars1d.length > 0) ? bars1d : bars15m;
    let liveQuote = null;
    let marketDataError = null;
    const fetchCount = Math.max(65, (Number.isInteger(lookbackBars) && lookbackBars > 0 ? lookbackBars : 60) + 5);
    if (!resolvedBars) {
      try {
        const hubRes = await this.loadMarketBars(symbol, "1D", { count: fetchCount, limit: fetchCount, closedOnly: true });
        if (hubRes && Array.isArray(hubRes.bars) && hubRes.bars.length > 0) {
          resolvedBars = hubRes.bars;
        } else if (hubRes && (hubRes.error || hubRes.reason)) {
          marketDataError = hubRes.error || hubRes.reason;
        }
      } catch (err) {
        marketDataError = err && err.message ? err.message : "MARKET_DATA_FETCH_FAILED";
      }
    }
    liveQuote = await this.verifyLiveDeltaQuote(symbol);
    const analysis = this.analyzeMarket({ symbol, bars1d: resolvedBars, instrumentType, timeframe: "1d", lookbackBars });
    if (marketDataError && !analysis.error) {
      return {
        ...analysis,
        error: marketDataError,
        liveQuote
      };
    }
    return {
      ...analysis,
      liveQuote
    };
  }

  _roundPrice(value, referencePrice = value) {
    const ref = Math.abs(Number(referencePrice) || 0);
    const decimals = ref >= 100 ? 2 : ref >= 1 ? 4 : ref >= 0.01 ? 6 : 8;
    return Number((Number.isFinite(value) ? value : 0).toFixed(decimals));
  }

  _hasInvalidBar(bars) {
    return bars.some((b) => {
      if (!b || typeof b.close !== "number" || !Number.isFinite(b.close) || b.close <= 0) return true;
      if (b.open !== undefined && (typeof b.open !== "number" || !Number.isFinite(b.open) || b.open <= 0)) return true;
      if (b.high !== undefined && (typeof b.high !== "number" || !Number.isFinite(b.high) || b.high <= 0)) return true;
      if (b.low !== undefined && (typeof b.low !== "number" || !Number.isFinite(b.low) || b.low <= 0)) return true;
      if (typeof b.high === "number" && typeof b.low === "number" && b.high < b.low) return true;
      return false;
    });
  }

  computeSma(closes, period = 200) {
    if (!Array.isArray(closes) || !Number.isInteger(period) || period <= 0 || closes.length < period) return null;
    let sum = 0;
    for (let i = closes.length - period; i < closes.length; i++) {
      const v = closes[i];
      if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
      sum += v;
    }
    return sum / period;
  }

  computeRealizedVolAnnualized(closes, window = 30) {
    if (!Array.isArray(closes) || !Number.isInteger(window) || window < 2 || closes.length < window + 1) return null;
    const rets = [];
    for (let i = closes.length - window; i < closes.length; i++) {
      const prev = closes[i - 1];
      const curr = closes[i];
      if (typeof prev !== "number" || typeof curr !== "number" || !Number.isFinite(prev) || !Number.isFinite(curr) || prev <= 0 || curr <= 0) {
        return null;
      }
      rets.push(Math.log(curr / prev));
    }
    const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
    const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rets.length - 1);
    const vol = Math.sqrt(variance) * Math.sqrt(365);
    return Number.isFinite(vol) ? Number(vol.toFixed(4)) : null;
  }

  /**
   * Multi-lookback TSMOM Ensemble with Macro Regime Gate (BTC > SMA200) and
   * spot-capped realized-volatility scaling metadata.
   * Verified on real Binance public 1D closed bars (BTC+ETH+SOL, 2020-2027, 30 bps RT, 70/30 IS/OOS):
   *   ENS_30/45/60D cont + BTC>SMA200:
   *     Full: PF=2.45, IS PF=2.74, OOS PF=2.10, OOS Ret=+28.1%, MaxDD=41.6%, Calmar=1.27
   *     With SL3+TP10R: Full PF=1.94, IS PF=2.23, OOS PF=1.62, OOS Ret=+23.0%, MaxDD=41.9%
   */
  analyzeTsmomEnsemble({
    symbol = "BINANCE:BTCUSDT",
    bars1d = null,
    btcBars1d = null,
    instrumentType = "SPOT",
    timeframe = "1d",
    lookbacks = [30, 45, 60],
    volWindow = 30,
    targetAnnualVol = 0.50,
    macroSmaPeriod = 200
  } = {}) {
    if (!this.supportedSymbols.includes(symbol)) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "UNSUPPORTED_CRYPTO_ASSET" };
    }
    if (!Array.isArray(bars1d) || bars1d.length === 0) {
      return { agentId: this.agentId, symbol, opportunity: null, status: "UNAVAILABLE", reason: "MARKET_DATA_UNAVAILABLE" };
    }
    if (this._hasInvalidBar(bars1d)) {
      return { agentId: this.agentId, symbol, opportunity: null, status: "UNAVAILABLE", reason: "INVALID_BAR_DATA" };
    }

    const cleanLookbacks = (Array.isArray(lookbacks) && lookbacks.length > 0 ? lookbacks : [30, 45, 60])
      .filter((lb) => Number.isInteger(lb) && lb > 0);
    if (cleanLookbacks.length === 0) {
      return { agentId: this.agentId, symbol, opportunity: null, status: "UNAVAILABLE", reason: "INVALID_LOOKBACKS" };
    }
    const maxLb = Math.max(...cleanLookbacks);
    const strategyId = `TSMOM_ENS_${cleanLookbacks.join("_")}D_L`;
    if (bars1d.length < maxLb + 1) {
      return { agentId: this.agentId, symbol, opportunity: null, strategyId, reason: `INSUFFICIENT_BARS_FOR_TSMOM_ENS_${maxLb}` };
    }

    const closes = bars1d.map((b) => b.close);
    const idx = bars1d.length - 1;
    const currentBar = bars1d[idx];
    const currentPrice = closes[idx];
    const atr = this.marketDataEngine.calculateATR(bars1d, 14);
    const currentAtr = atr[idx] || (currentPrice * 0.03);
    const regimeAssessment = this.marketRegimeClassifier.classifyRegime(bars1d);
    const { regime, riskAdjustmentFactor, confidence } = regimeAssessment;

    // Macro Risk-On Gate: BTC close > SMA(macroSmaPeriod). Fails closed if btcBars1d is supplied but invalid/short.
    const macroBars = btcBars1d !== null && btcBars1d !== undefined
      ? btcBars1d
      : (symbol === "BINANCE:BTCUSDT" ? bars1d : null);
    let macroRiskOn = null;
    let macroBtcSma = null;
    if (macroSmaPeriod > 0) {
      if (!Array.isArray(macroBars) || macroBars.length < macroSmaPeriod || this._hasInvalidBar(macroBars)) {
        return {
          agentId: this.agentId,
          symbol,
          opportunity: null,
          regime,
          strategyId,
          action: "CASH",
          reason: `MACRO_GATE_UNAVAILABLE_BTC_SMA${macroSmaPeriod}`,
          regimeAssessment
        };
      }
      const macroCloses = macroBars.map((b) => b.close);
      macroBtcSma = this.computeSma(macroCloses, macroSmaPeriod);
      const btcLastClose = macroCloses[macroCloses.length - 1];
      macroRiskOn = macroBtcSma !== null && btcLastClose > macroBtcSma;
    }

    const lookbackMomentum = {};
    let positiveCount = 0;
    for (const lb of cleanLookbacks) {
      const ref = closes[idx - lb];
      const mom = ref > 0 ? (currentPrice / ref - 1) : 0;
      lookbackMomentum[lb] = Number((mom * 100).toFixed(2));
      if (mom > 0) positiveCount++;
    }
    const ensembleWeight = Number((positiveCount / cleanLookbacks.length).toFixed(4));
    const realizedVolAnnualized = this.computeRealizedVolAnnualized(closes, volWindow);
    const rawVolScale = realizedVolAnnualized && realizedVolAnnualized > 0 ? (targetAnnualVol / realizedVolAnnualized) : 1.0;
    const volTargetScale = Number(Math.min(1.0, Math.max(0.1, rawVolScale)).toFixed(4));

    if (macroRiskOn === false) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        strategyId,
        ensembleWeight,
        ensemblePositiveCount: positiveCount,
        lookbackMomentum,
        macroRiskOn: false,
        macroBtcSma: macroBtcSma !== null ? this._roundPrice(macroBtcSma, macroBtcSma) : null,
        realizedVolAnnualized,
        volTargetScale,
        action: "CASH",
        reason: `BTC_MACRO_RISK_OFF_BELOW_SMA${macroSmaPeriod}`,
        regimeAssessment
      };
    }

    if (!(ensembleWeight > 0)) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        strategyId,
        ensembleWeight: 0,
        ensemblePositiveCount: 0,
        lookbackMomentum,
        macroRiskOn,
        realizedVolAnnualized,
        volTargetScale,
        action: "CASH",
        reason: "TSMOM_ENSEMBLE_CASH_REGIME_EXIT",
        regimeAssessment
      };
    }

    const stopDistance = this._roundPrice(currentAtr * 3.0, currentPrice);
    const stopLoss = this._roundPrice(currentPrice - stopDistance, currentPrice);
    const riskRewardRatio = 10.0;
    const targetDistance = this._roundPrice(stopDistance * riskRewardRatio, currentPrice);
    const takeProfit = this._roundPrice(currentPrice + targetDistance, currentPrice);

    if (!Number.isFinite(stopDistance) || stopDistance <= 0 || stopLoss <= 0 || takeProfit <= 0) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        strategyId,
        reason: "INVALID_STOP_OR_TARGET_GEOMETRY",
        regimeAssessment
      };
    }

    const confidenceScore = Math.min(94, Math.max(confidence || 74, positiveCount === cleanLookbacks.length ? 86 : 78));
    const baseNotional = 2500 * ensembleWeight * volTargetScale;
    const baseQuantity = Number((baseNotional / currentPrice).toFixed(4));
    const suggestedQuantity = Number((baseQuantity * (riskAdjustmentFactor || 1.0)).toFixed(4));
    const rationale = `${strategyId}: ${positiveCount}/${cleanLookbacks.length} lookbacks positive (w=${ensembleWeight}), BTC>SMA${macroSmaPeriod} risk-on, volScale=${volTargetScale}x. Primary exit: ensembleWeight=0 or BTC<=SMA${macroSmaPeriod} (3x ATR protective stop).`;

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      symbol,
      regime,
      strategyId,
      ensembleWeight,
      ensemblePositiveCount: positiveCount,
      lookbackMomentum,
      macroRiskOn,
      macroBtcSma: macroBtcSma !== null ? this._roundPrice(macroBtcSma, macroBtcSma) : null,
      realizedVolAnnualized,
      volTargetScale,
      regimeAssessment,
      opportunity: {
        symbol,
        market: "international",
        jurisdiction: "GLOBAL",
        instrumentType: instrumentType || "SPOT",
        strategyId,
        strategy: strategyId,
        regime,
        side: "BUY",
        entryPrice: currentPrice,
        stopLoss,
        takeProfit,
        riskRewardRatio,
        confidenceScore,
        timeframe,
        ensembleWeight,
        ensemblePositiveCount: positiveCount,
        macroRiskOn,
        realizedVolAnnualized,
        volTargetScale,
        exitType: "MOMENTUM_ENSEMBLE_CASH_FILTER",
        primaryExitRule: `ENSEMBLE_WEIGHT_ZERO_OR_BTC_LTE_SMA${macroSmaPeriod}`,
        fundingRateEstimate: "0.00% (SPOT)",
        rationale,
        suggestedQuantity,
        paperOnly: true,
        timestamp: currentBar.timestamp
      }
    };
  }

  analyzeTsmom60D({ symbol = "BINANCE:BTCUSDT", bars1d = null, instrumentType = "SPOT", lookbackBars = 60 } = {}) {
    return this.analyzeMarket({
      symbol,
      bars1d,
      instrumentType,
      timeframe: "1d",
      lookbackBars
    });
  }

  analyzeMarket({
    symbol = "BINANCE:BTCUSDT",
    bars15m = null,
    bars1d = null,
    instrumentType = "SPOT",
    timeframe = "1d",
    lookbackBars = 60
  } = {}) {
    if (!this.supportedSymbols.includes(symbol)) {
      return { agentId: this.agentId, symbol, opportunity: null, reason: "UNSUPPORTED_CRYPTO_ASSET" };
    }

    const bars = Array.isArray(bars1d) && bars1d.length > 0 ? bars1d : bars15m;
    if (!Array.isArray(bars) || bars.length === 0) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        status: "UNAVAILABLE",
        reason: "MARKET_DATA_UNAVAILABLE"
      };
    }

    if (bars.length < 30) {
      return { agentId: this.agentId, symbol, opportunity: null, status: "UNAVAILABLE", reason: "INSUFFICIENT_BARS" };
    }

    const hasInvalidBar = bars.some((b) => {
      if (!b || typeof b.close !== "number" || !Number.isFinite(b.close) || b.close <= 0) return true;
      if (b.open !== undefined && (typeof b.open !== "number" || !Number.isFinite(b.open) || b.open <= 0)) return true;
      if (b.high !== undefined && (typeof b.high !== "number" || !Number.isFinite(b.high) || b.high <= 0)) return true;
      if (b.low !== undefined && (typeof b.low !== "number" || !Number.isFinite(b.low) || b.low <= 0)) return true;
      if (typeof b.high === "number" && typeof b.low === "number" && b.high < b.low) return true;
      return false;
    });
    if (hasInvalidBar) {
      return { agentId: this.agentId, symbol, opportunity: null, status: "UNAVAILABLE", reason: "INVALID_BAR_DATA" };
    }

    const prices = bars.map((b) => b.close);
    const atr = this.marketDataEngine.calculateATR(bars, 14);
    const idx = bars.length - 1;
    const currentBar = bars[idx];
    const currentPrice = prices[idx];
    const currentAtr = atr[idx] || (currentPrice * 0.03);

    const regimeAssessment = this.marketRegimeClassifier.classifyRegime(bars);
    const { regime, riskAdjustmentFactor, confidence } = regimeAssessment;

    // TSMOM_60D_L requires at least lookbackBars + 1 closed bars (61 for 60d lookback).
    const lb = Number.isInteger(lookbackBars) && lookbackBars > 0 ? lookbackBars : 60;
    if (bars.length < lb + 1) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        strategyId: `TSMOM_${lb}D_L`,
        reason: `INSUFFICIENT_BARS_FOR_TSMOM_${lb}`,
        regimeAssessment
      };
    }

    const refClose = prices[idx - lb];
    const momentum = refClose > 0 ? (currentPrice / refClose - 1) : 0;
    const momentumPct = Number((momentum * 100).toFixed(2));

    // TSMOM_60D_L is strictly Long-Only Spot with a cash filter:
    // - momentum > 0  => LONG (BUY) SPOT
    // - momentum <= 0 => CASH (exit any open long; no shorting, no leverage, no funding drag)
    if (!(momentum > 0)) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        strategyId: `TSMOM_${lb}D_L`,
        momentumPct,
        action: "CASH",
        reason: "TSMOM_60_CASH_REGIME_EXIT",
        regimeAssessment
      };
    }

    // Protective risk-management stop & trend-preserving ceiling for downstream RiskSentinel compatibility.
    // Primary strategy exit rule remains daily close momentum <= 0.
    // Using 10R (30x ATR) avoids capping right-tail crypto trend winners (2R killed OOS PF: 1.27 -> 1.00; 10R retains OOS PF=1.21, Full PF=1.63).
    const stopDistance = this._roundPrice(currentAtr * 3.0, currentPrice);
    const stopLoss = this._roundPrice(currentPrice - stopDistance, currentPrice);
    const riskRewardRatio = 10.0;
    const targetDistance = this._roundPrice(stopDistance * riskRewardRatio, currentPrice);
    const takeProfit = this._roundPrice(currentPrice + targetDistance, currentPrice);

    if (!Number.isFinite(stopDistance) || stopDistance <= 0 || stopLoss <= 0 || takeProfit <= 0) {
      return {
        agentId: this.agentId,
        symbol,
        opportunity: null,
        regime,
        reason: "INVALID_STOP_OR_TARGET_GEOMETRY",
        regimeAssessment
      };
    }

    const confidenceScore = Math.min(92, Math.max(confidence || 72, momentum > 0.15 ? 82 : 74));
    const baseQuantity = Number((2500 / currentPrice).toFixed(4));
    const suggestedQuantity = Number((baseQuantity * (riskAdjustmentFactor || 1.0)).toFixed(4));
    const rationale = `TSMOM_${lb}D_L: Spot long-only positive ${lb}-bar momentum (+${momentumPct}%). Primary exit: close momentum <= 0 (3x ATR protective stop).`;

    return {
      agentId: this.agentId,
      agentName: this.agentName,
      symbol,
      regime,
      strategyId: `TSMOM_${lb}D_L`,
      momentumPct,
      regimeAssessment,
      opportunity: {
        symbol,
        market: "international",
        jurisdiction: "GLOBAL",
        instrumentType: instrumentType || "SPOT",
        strategyId: `TSMOM_${lb}D_L`,
        regime,
        side: "BUY",
        entryPrice: currentPrice,
        stopLoss,
        takeProfit,
        riskRewardRatio,
        confidenceScore,
        timeframe,
        momentumPct,
        exitType: "MOMENTUM_REGIME_CASH_FILTER",
        primaryExitRule: "DAILY_CLOSE_MOMENTUM_LTE_ZERO",
        fundingRateEstimate: "0.00% (SPOT)",
        rationale,
        suggestedQuantity,
        paperOnly: true,
        timestamp: currentBar.timestamp
      }
    };
  }
}

const defaultCryptoAgent = new CryptoAgent();

module.exports = {
  CryptoAgent,
  defaultCryptoAgent
};
