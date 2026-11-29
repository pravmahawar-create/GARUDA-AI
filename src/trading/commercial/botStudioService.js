/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Track A1: GARUDA Bot Studio Service
 * Strategy development, backtesting, walk-forward testing, and client deployment packages
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { defaultBacktestEngine } = require("../shared/backtestEngine");
const { defaultMarketDataEngine } = require("../shared/marketDataEngine");

class BotStudioService {
  constructor(options = {}) {
    this.backtestEngine = options.backtestEngine || defaultBacktestEngine;
    this.marketDataEngine = options.marketDataEngine || defaultMarketDataEngine;
    this.strategies = new Map(); // strategyId -> strategyConfig

    // Pre-seed default commercial templates
    this.strategies.set("nifty_momentum_breakout", {
      strategyId: "nifty_momentum_breakout",
      name: "NSE NIFTY Momentum Breakout (15M / 1H)",
      symbol: "NSE:NIFTY50",
      strategyType: "DONCHIAN_BREAKOUT",
      parameters: {
        donchianPeriod: 20,
        volumeMultiplier: 1.5,
        rsiThreshold: 55,
        atrMultiplier: 2.0,
        riskRewardRatio: 2.5
      },
      riskBounds: { maxDrawdownPct: 5, stopLossPct: 1.5, emergencyKillSwitch: true }
    });
    this.strategies.set("nifty_mean_reversion_sniper", {
      strategyId: "nifty_mean_reversion_sniper",
      name: "NSE NIFTY High-Precision Reversion Sniper (15M)",
      symbol: "NSE:NIFTY50",
      strategyType: "REVERSION_SNIPER",
      parameters: {
        vwapDipPct: 0.003,
        rsiPeriod: 7,
        rsiOversold: 25,
        atrMultiplier: 1.5,
        targetAtrMultiplier: 2.5,
        riskRewardRatio: 1.6667
      },
      riskBounds: { maxDrawdownPct: 5, stopLossPct: 1.5, emergencyKillSwitch: true }
    });
    this.strategies.set("banknifty_mean_reversion", {
      strategyId: "banknifty_mean_reversion",
      name: "BANKNIFTY RSI Mean Reversion",
      symbol: "NSE:BANKNIFTY",
      strategyType: "RSI_MOMENTUM",
      parameters: { oversold: 30, overbought: 70 },
      riskBounds: { maxDrawdownPct: 6, stopLossPct: 2.0, emergencyKillSwitch: true }
    });
    this.strategies.set("crypto_volatility_expansion", {
      strategyId: "crypto_volatility_expansion",
      name: "Crypto Volatility Expansion (BTC/ETH)",
      symbol: "BINANCE:BTCUSDT",
      strategyType: "EMA_CROSSOVER",
      parameters: { fastPeriod: 12, slowPeriod: 26 },
      riskBounds: { maxDrawdownPct: 8, stopLossPct: 2.5, emergencyKillSwitch: true }
    });
  }

  /**
   * Registers a customer strategy configuration.
   */
  registerStrategy({
    tenantId,
    name,
    symbol = "NSE:NIFTY50",
    strategyType = "EMA_CROSSOVER",
    parameters = { fastPeriod: 9, slowPeriod: 21, rsiFilter: 50 },
    riskBounds = { maxDrawdownPct: 5, stopLossPct: 1.5, emergencyKillSwitch: true }
  }) {
    const strategyId = `strat_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const config = {
      strategyId,
      tenantId,
      name,
      symbol,
      strategyType,
      parameters,
      riskBounds,
      createdAt: new Date().toISOString()
    };
    this.strategies.set(strategyId, config);
    return config;
  }

  /**
   * Creates an executable strategy function from configuration parameters.
   */
  buildStrategyFunction(config) {
    const { strategyType, parameters } = config;

    return (i, bars, currentPosition) => {
      if (i < 30) return "HOLD";
      const prices = bars.slice(0, i + 1).map((b) => b.close);

      if (strategyType === "DONCHIAN_BREAKOUT") {
        const period = parameters.donchianPeriod || 20;
        const volMult = parameters.volumeMultiplier || 1.5;
        const rsiThresh = parameters.rsiThreshold || 55;
        const atrMult = parameters.atrMultiplier || 2.0;
        const rr = parameters.riskRewardRatio || 2.5;

        if (i < period + 1) return "HOLD";

        const donchian = this.marketDataEngine.calculateDonchianChannel(bars, period);
        const volumeMA = this.marketDataEngine.calculateVolumeMA(bars, period);
        const rsi = this.marketDataEngine.calculateRSI(prices, 14);
        const atr = this.marketDataEngine.calculateATR(bars, 14);

        // Prior bar metrics to strictly eliminate intra-bar look-ahead bias
        const priorDonchian = donchian[i - 1];
        const priorVolMA = volumeMA[i - 1];
        const currentAtr = atr[i] || (bars[i].close * 0.01);
        const currentRSI = rsi[i];

        if (priorDonchian && priorVolMA && currentRSI) {
          const isBreakout = bars[i].close > priorDonchian.upper;
          const isVolumeSurge = (bars[i].volume || 0) > (volMult * priorVolMA);
          const isRsiConfirmed = currentRSI > rsiThresh;

          // Entry Condition: Price breaks 20 Donchian High + Volume > 1.5x MA + RSI > 55
          if (isBreakout && isVolumeSurge && isRsiConfirmed && !currentPosition) {
            const stopLossDist = Number((currentAtr * atrMult).toFixed(2));
            const takeProfitDist = Number((stopLossDist * rr).toFixed(2));
            return {
              action: "BUY",
              stopLossDistance: stopLossDist,
              takeProfitDistance: takeProfitDist,
              trailingAtr: stopLossDist
            };
          }

          // Indicator Exit Condition: Lower channel breakdown
          if (currentPosition && bars[i].close < priorDonchian.lower) {
            return { action: "SELL", reason: "DONCHIAN_LOWER_BREAKDOWN" };
          }
        }
      } else if (strategyType === "EMA_CROSSOVER") {
        const fast = parameters.fastPeriod || 9;
        const slow = parameters.slowPeriod || 21;
        const fastEMA = this.marketDataEngine.calculateEMA(prices, fast);
        const slowEMA = this.marketDataEngine.calculateEMA(prices, slow);

        const currFast = fastEMA[i];
        const prevFast = fastEMA[i - 1];
        const currSlow = slowEMA[i];
        const prevSlow = slowEMA[i - 1];

        // Bullish Cross
        if (prevFast <= prevSlow && currFast > currSlow && !currentPosition) {
          return "BUY";
        }
        // Bearish Cross
        if (prevFast >= prevSlow && currFast < currSlow && currentPosition) {
          return "SELL";
        }
      } else if (strategyType === "RSI_MOMENTUM") {
        const rsi = this.marketDataEngine.calculateRSI(prices, 14);
        const currentRSI = rsi[i];
        const oversold = parameters.oversold || 30;
        const overbought = parameters.overbought || 70;

        if (currentRSI && currentRSI < oversold && !currentPosition) {
          return "BUY";
        }
        if (currentRSI && currentRSI > overbought && currentPosition) {
          return "SELL";
        }
      } else if (strategyType === "REVERSION_SNIPER") {
        const vwap = this.marketDataEngine.calculateVWAP(bars);
        const rsi7 = this.marketDataEngine.calculateRSI(prices, parameters.rsiPeriod || 7);
        const atr = this.marketDataEngine.calculateATR(bars, 14);
        const atrMult = parameters.atrMultiplier || 1.5;
        const rr = parameters.riskRewardRatio || 1.66;
        const vwapDip = parameters.vwapDipPct || 0.003;
        const rsiOversold = parameters.rsiOversold || 25;

        if (i < 20) return "HOLD";
        const curVwap = vwap[i - 1];
        const prevRsi = rsi7[i - 1];
        const pctBelow = curVwap ? (curVwap - bars[i - 1].low) / curVwap : 0;
        const isGreen = bars[i - 1].close > bars[i - 1].open;
        const atrVal = atr[i] || (bars[i].close * 0.01);

        const isVwapDip = pctBelow >= vwapDip && isGreen;
        const isRsiDip = prevRsi !== null && prevRsi < rsiOversold && isGreen;

        if (!currentPosition && (isVwapDip || isRsiDip)) {
          const targetAtrMult = parameters.targetAtrMultiplier || 2.5;
          const stopLossDist = Number((atrVal * atrMult).toFixed(2));
          const takeProfitDist = Number((atrVal * targetAtrMult).toFixed(2));
          return {
            action: "BUY",
            reason: isVwapDip ? "VWAP_DIP_RECOVERY" : "RSI_EXTREME_OVERSOLD",
            stopLossDistance: stopLossDist,
            takeProfitDistance: takeProfitDist,
            trailingAtr: null
          };
        }
      }
      return "HOLD";
    };
  }

  /**
   * Executes historical backtest and walk-forward verification on strategy.
   */
  async backtestStrategy({
    strategyId,
    bars = null,
    symbol = "NSE:NIFTY50",
    initialCapital = 1000000,
    days = 30,
    atrMultiplier = null,
    rrRatio = null
  }) {
    const config = this.strategies.get(strategyId) || {
      strategyId,
      name: "Custom Strategy",
      strategyType: "DONCHIAN_BREAKOUT",
      parameters: { donchianPeriod: 20, volumeMultiplier: 1.5, rsiThreshold: 55, atrMultiplier: 2.0, riskRewardRatio: 2.5 },
      riskBounds: { maxDrawdownPct: 5, stopLossPct: 1.5 }
    };

    let datasetProvenance = "SYNTHETIC_SIMULATION";
    let isSynthetic = true;
    let datasetHash = null;
    let targetBars = bars;

    if (!targetBars) {
      const snapshotPath = path.join(__dirname, "../../../data/trading/nse_nifty50_15m_snapshot.json");
      if (symbol.includes("NIFTY") && fs.existsSync(snapshotPath)) {
        try {
          const snapshot = JSON.parse(fs.readFileSync(snapshotPath, "utf8"));
          targetBars = snapshot.bars;
          datasetProvenance = snapshot.provenance || "HISTORICAL_REPLAY_SNAPSHOT";
          datasetHash = snapshot.sha256;
          isSynthetic = false;
        } catch (e) {
          targetBars = null;
        }
      }
    }

    if (!targetBars) {
      targetBars = this.marketDataEngine.generateSyntheticBars({ symbol, count: 200 });
      datasetProvenance = "SYNTHETIC_SIMULATION";
      isSynthetic = true;
    }

    // Filter by days horizon if requested (NSE sessions: 25 bars per day)
    if (days && days > 0 && targetBars.length > days * 25) {
      targetBars = targetBars.slice(0, days * 25);
    }

    // Dynamic Parameter Binding (Respect user ATR Multiplier and R:R Ratio)
    const activeParams = { ...config.parameters };
    if (atrMultiplier && !isNaN(Number(atrMultiplier))) {
      activeParams.atrMultiplier = Number(atrMultiplier);
    }
    if (rrRatio) {
      const parsedRR = parseFloat(String(rrRatio).replace("1:", ""));
      if (!isNaN(parsedRR) && parsedRR > 0) {
        activeParams.riskRewardRatio = parsedRR;
      }
    }

    const evaluatedConfig = { ...config, parameters: activeParams };
    const strategyFn = this.buildStrategyFunction(evaluatedConfig);

    const backtestReport = await this.backtestEngine.runBacktest({
      symbol,
      bars: targetBars,
      strategyFn,
      initialCapital
    });

    const walkForwardReport = await this.backtestEngine.runWalkForward({
      symbol,
      bars: targetBars,
      strategyFn
    });

    return {
      success: true,
      strategyId,
      symbol,
      config: evaluatedConfig,
      provenance: datasetProvenance,
      datasetHash,
      isSynthetic,
      isHistorical: !isSynthetic,
      backtest: backtestReport,
      walkForward: walkForwardReport,
      passedRiskBounds: backtestReport.maxDrawdownPct <= config.riskBounds.maxDrawdownPct,
      generatedAt: new Date().toISOString()
    };
  }

  /**
   * Validates a strategy configuration against risk parameters and logical integrity.
   */
  validateStrategyConfig(config) {
    const errors = [];
    if (!config) return { valid: false, errors: ["Configuration object is required."] };
    if (!config.name || typeof config.name !== "string") errors.push("Strategy name is required.");
    if (!config.symbol || typeof config.symbol !== "string") errors.push("Valid market symbol is required.");

    const allowedTypes = ["EMA_CROSSOVER", "RSI_MOMENTUM", "BOLLINGER_BREAKOUT", "PRICE_ACTION", "DONCHIAN_BREAKOUT", "REVERSION_SNIPER"];
    if (!allowedTypes.includes(config.strategyType)) {
      errors.push(`Invalid strategyType '${config.strategyType}'. Allowed: ${allowedTypes.join(", ")}`);
    }

    if (!config.riskBounds || typeof config.riskBounds !== "object") {
      errors.push("riskBounds object is required.");
    } else {
      if (typeof config.riskBounds.maxDrawdownPct !== "number" || config.riskBounds.maxDrawdownPct <= 0 || config.riskBounds.maxDrawdownPct > 30) {
        errors.push("riskBounds.maxDrawdownPct must be a positive number <= 30%.");
      }
      if (typeof config.riskBounds.stopLossPct !== "number" || config.riskBounds.stopLossPct <= 0 || config.riskBounds.stopLossPct > 15) {
        errors.push("riskBounds.stopLossPct must be a positive number <= 15%.");
      }
    }

    if (config.strategyType === "EMA_CROSSOVER" && config.parameters) {
      if (config.parameters.fastPeriod && config.parameters.slowPeriod) {
        if (config.parameters.fastPeriod >= config.parameters.slowPeriod) {
          errors.push("fastPeriod must be strictly less than slowPeriod.");
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * Exports a strategy as a verifiable, sealed .garudastrategy package.
   */
  exportStrategyPackage(strategyId) {
    const config = this.strategies.get(strategyId);
    if (!config) throw new Error(`STRATEGY_NOT_FOUND: Strategy ${strategyId} does not exist.`);

    const validation = this.validateStrategyConfig(config);
    if (!validation.valid) {
      throw new Error(`MALFORMED_STRATEGY: Cannot export invalid strategy: ${validation.errors.join("; ")}`);
    }

    const payload = {
      packageFormat: "GARUDA_STRATEGY_V1",
      exportedAt: new Date().toISOString(),
      strategyId: config.strategyId,
      name: config.name,
      symbol: config.symbol,
      strategyType: config.strategyType,
      parameters: config.parameters,
      riskBounds: config.riskBounds,
      invariants: {
        liveExecutionBlocked: true,
        paperSimulationOnly: true,
        coreIpProtected: true
      }
    };

    const checksum = crypto
      .createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex");

    return {
      filename: `${config.strategyId}.garudastrategy`,
      checksum,
      payload
    };
  }

  /**
   * Imports and validates a .garudastrategy package.
   * Rejects malformed or tampered packages.
   */
  importStrategyPackage(packageData, tenantId = "client_workspace") {
    if (!packageData || !packageData.payload) {
      throw new Error("MALFORMED_PACKAGE: Package must contain valid payload structure.");
    }

    const { checksum, payload } = packageData;
    const computedChecksum = crypto
      .createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex");

    if (checksum && checksum !== computedChecksum) {
      throw new Error("TAMPERED_PACKAGE: Package checksum mismatch. Integrity verification failed.");
    }

    if (payload.packageFormat !== "GARUDA_STRATEGY_V1") {
      throw new Error(`UNSUPPORTED_FORMAT: Format '${payload.packageFormat}' not recognized.`);
    }

    if (!payload.invariants || payload.invariants.liveExecutionBlocked !== true) {
      throw new Error("INVARIANT_VIOLATION: Strategy package missing mandatory live execution block.");
    }

    const validation = this.validateStrategyConfig(payload);
    if (!validation.valid) {
      throw new Error(`MALFORMED_STRATEGY_CONFIG: ${validation.errors.join("; ")}`);
    }

    const importedStrategyId = `strat_imp_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const importedConfig = {
      strategyId: importedStrategyId,
      originalStrategyId: payload.strategyId,
      tenantId,
      name: payload.name,
      symbol: payload.symbol,
      strategyType: payload.strategyType,
      parameters: payload.parameters,
      riskBounds: payload.riskBounds,
      importedAt: new Date().toISOString()
    };

    this.strategies.set(importedStrategyId, importedConfig);

    return {
      success: true,
      strategyId: importedStrategyId,
      config: importedConfig
    };
  }

  /**
   * Builds an exportable client deployment package.
   */
  generateDeploymentPackage(strategyId) {
    const config = this.strategies.get(strategyId);
    if (!config) throw new Error(`STRATEGY_NOT_FOUND: Strategy ${strategyId} does not exist.`);

    return {
      packageId: `pkg_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`,
      strategyId: config.strategyId,
      name: config.name,
      runtimeTarget: "GARUDA_BOT_STUDIO_RUNTIME",
      invariants: {
        liveExecutionBlocked: true,
        paperSimulationOnly: true,
        coreIpProtected: true
      },
      serializedConfig: JSON.stringify(config, null, 2),
      packagedAt: new Date().toISOString()
    };
  }
}

const defaultBotStudioService = new BotStudioService();

module.exports = {
  BotStudioService,
  defaultBotStudioService
};
