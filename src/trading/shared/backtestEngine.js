/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02.2)
 * Track Q2: High-Performance Bi-Directional Backtest & Walk-Forward Engine
 * 
 * Capabilities:
 * 1. Fully Bi-Directional: Supports both Long (BUY) and Short (SELL) position entries.
 * 2. Next-Bar Execution: Eliminates look-ahead bias with queued fills.
 * 3. Intra-Bar High/Low Stop-Loss and Take-Profit evaluation.
 * 4. Microstructure Metrics: Net Expectancy, Net Profit Factor, Max Consecutive Losses,
 *    Exposure Utilization, Long vs Short distribution, and Regime-Wise Performance.
 * 5. Walk-Forward Testing: Chronological In-Sample / Out-of-Sample evaluation with zero data leakage.
 */

const { defaultExecutionSimulator } = require("./executionSimulator");
const { defaultMarketRegimeClassifier } = require("./marketRegimeClassifier");

class BacktestEngine {
  constructor(options = {}) {
    this.simulator = options.simulator || defaultExecutionSimulator;
    this.marketRegimeClassifier = options.marketRegimeClassifier || defaultMarketRegimeClassifier;
  }

  /**
   * Runs a rigorous bi-directional backtest over an array of OHLCV bars.
   * Strategy function signature: (barIndex, bars, currentPosition) =>
   *   "BUY" | "SELL" | "HOLD" | { action: "BUY"|"SELL"|"CLOSE", stopLossDistance, takeProfitDistance, trailingAtr, reason }
   */
  async runBacktest({
    symbol = "NSE:NIFTY50",
    bars = [],
    strategyFn,
    initialCapital = 1000000,
    allocationPct = 0.5,
    slippageBps = 5,
    market = "india"
  }) {
    if (!bars || bars.length < 20) {
      throw new Error("BACKTEST_DATA_ERROR: Minimum 20 bars required for statistical significance.");
    }

    let cash = initialCapital;
    let position = null; // { side: "BUY"|"SELL", quantity, entryPrice, entryBar, stopLoss, takeProfit, trailingAtr, extremePrice, entryCosts, entryTime }
    let pendingEntry = null; // { side, stopLossDistance, takeProfitDistance, trailingAtr, reason }
    const trades = [];
    const equityCurve = [];
    let highWaterMark = initialCapital;
    let maxDrawdownPct = 0;
    let totalTransactionCosts = 0;
    let barsInPosition = 0;

    // Pre-classify regime for each bar (using sliding window of past bars to prevent look-ahead bias)
    const barRegimes = [];
    for (let i = 0; i < bars.length; i++) {
      if (i < 30) {
        barRegimes.push("SIDEWAYS");
      } else {
        const windowBars = bars.slice(Math.max(0, i - 50), i + 1);
        const classification = this.marketRegimeClassifier.classifyRegime(windowBars);
        barRegimes.push(classification.regime);
      }
    }

    for (let i = 0; i < bars.length; i++) {
      const currentBar = bars[i];
      const currentRegime = barRegimes[i];

      // 1. Execute Pending Entry from Prior Bar (Next-Bar Open Execution)
      if (pendingEntry && !position) {
        const fillPrice = currentBar.open;
        const tradeCapital = cash * allocationPct;
        const quantity = Math.max(1, Math.floor(tradeCapital / fillPrice));

        if (quantity > 0) {
          const entrySide = pendingEntry.side; // "BUY" or "SELL"
          const costs = this.simulator.calculateTransactionCosts({
            symbol,
            side: entrySide,
            quantity,
            price: fillPrice,
            market
          });

          cash -= costs.totalCost;
          totalTransactionCosts += costs.totalCost;

          let stopLoss = null;
          let takeProfit = null;

          if (entrySide === "BUY") {
            stopLoss = pendingEntry.stopLossDistance
              ? Number((fillPrice - pendingEntry.stopLossDistance).toFixed(2))
              : null;
            takeProfit = pendingEntry.takeProfitDistance
              ? Number((fillPrice + pendingEntry.takeProfitDistance).toFixed(2))
              : null;
          } else {
            // SHORT position: StopLoss is ABOVE entry, TakeProfit is BELOW entry
            stopLoss = pendingEntry.stopLossDistance
              ? Number((fillPrice + pendingEntry.stopLossDistance).toFixed(2))
              : null;
            takeProfit = pendingEntry.takeProfitDistance
              ? Number((fillPrice - pendingEntry.takeProfitDistance).toFixed(2))
              : null;
          }

          position = {
            side: entrySide,
            quantity,
            entryPrice: fillPrice,
            entryBar: i,
            entryCosts: costs.totalCost,
            entryTime: currentBar.timestamp,
            stopLoss,
            takeProfit,
            trailingAtr: pendingEntry.trailingAtr || null,
            extremePrice: fillPrice, // highest high for BUY, lowest low for SELL
            entryRegime: currentRegime
          };
        }
        pendingEntry = null;
      }

      // 2. Intra-Bar Stop-Loss and Take-Profit Evaluation (If Position Active)
      if (position) {
        barsInPosition++;
        let intraExit = null;

        if (position.side === "BUY") {
          // LONG: SL if low <= stopLoss, TP if high >= takeProfit
          if (position.stopLoss !== null && currentBar.low <= position.stopLoss) {
            const exitPrice = Math.min(position.stopLoss, currentBar.open);
            intraExit = { price: exitPrice, reason: "STOP_LOSS_HIT" };
          } else if (position.takeProfit !== null && currentBar.high >= position.takeProfit) {
            const exitPrice = Math.max(position.takeProfit, currentBar.open);
            intraExit = { price: exitPrice, reason: "TAKE_PROFIT_HIT" };
          }
        } else {
          // SHORT: SL if high >= stopLoss, TP if low <= takeProfit
          if (position.stopLoss !== null && currentBar.high >= position.stopLoss) {
            const exitPrice = Math.max(position.stopLoss, currentBar.open);
            intraExit = { price: exitPrice, reason: "STOP_LOSS_HIT" };
          } else if (position.takeProfit !== null && currentBar.low <= position.takeProfit) {
            const exitPrice = Math.min(position.takeProfit, currentBar.open);
            intraExit = { price: exitPrice, reason: "TAKE_PROFIT_HIT" };
          }
        }

        if (intraExit) {
          const exitSide = position.side === "BUY" ? "SELL" : "BUY";
          const costs = this.simulator.calculateTransactionCosts({
            symbol,
            side: exitSide,
            quantity: position.quantity,
            price: intraExit.price,
            market
          });

          const priceDiff = position.side === "BUY"
            ? (intraExit.price - position.entryPrice)
            : (position.entryPrice - intraExit.price);

          const grossPnl = priceDiff * position.quantity;
          const netPnl = grossPnl - (position.entryCosts + costs.totalCost);
          totalTransactionCosts += costs.totalCost;
          cash += netPnl;

          trades.push({
            tradeNumber: trades.length + 1,
            symbol,
            side: position.side,
            quantity: position.quantity,
            entryPrice: position.entryPrice,
            exitPrice: intraExit.price,
            grossPnl: Number(grossPnl.toFixed(2)),
            netPnl: Number(netPnl.toFixed(2)),
            transactionCosts: Number((position.entryCosts + costs.totalCost).toFixed(2)),
            returnPct: Number(((priceDiff / position.entryPrice) * 100).toFixed(2)),
            holdingBars: i - position.entryBar,
            entryTime: position.entryTime,
            exitTime: currentBar.timestamp,
            exitReason: intraExit.reason,
            regime: position.entryRegime || currentRegime
          });

          position = null;
        } else {
          // Trailing ATR Adjustment
          if (position.trailingAtr) {
            if (position.side === "BUY" && currentBar.high > position.extremePrice) {
              position.extremePrice = currentBar.high;
              const updatedStop = Number((currentBar.high - position.trailingAtr).toFixed(2));
              if (position.stopLoss === null || updatedStop > position.stopLoss) {
                position.stopLoss = updatedStop;
              }
            } else if (position.side === "SELL" && currentBar.low < position.extremePrice) {
              position.extremePrice = currentBar.low;
              const updatedStop = Number((currentBar.low + position.trailingAtr).toFixed(2));
              if (position.stopLoss === null || updatedStop < position.stopLoss) {
                position.stopLoss = updatedStop;
              }
            }
          }
        }
      }

      // 3. Process Position Valuation & Equity Mark
      if (position) {
        const markPrice = currentBar.close;
        const unrealizedDiff = position.side === "BUY"
          ? (markPrice - position.entryPrice)
          : (position.entryPrice - markPrice);
        const unrealizedPnl = unrealizedDiff * position.quantity;
        const totalEquity = cash + unrealizedPnl;

        if (totalEquity > highWaterMark) highWaterMark = totalEquity;
        const dd = ((highWaterMark - totalEquity) / highWaterMark) * 100;
        if (dd > maxDrawdownPct) maxDrawdownPct = dd;

        equityCurve.push({ bar: i, timestamp: currentBar.timestamp, equity: Number(totalEquity.toFixed(2)) });
      } else {
        if (cash > highWaterMark) highWaterMark = cash;
        const dd = ((highWaterMark - cash) / highWaterMark) * 100;
        if (dd > maxDrawdownPct) maxDrawdownPct = dd;

        equityCurve.push({ bar: i, timestamp: currentBar.timestamp, equity: Number(cash.toFixed(2)) });
      }

      // 4. Evaluate Strategy Signal for Current Bar Close
      const decision = strategyFn(i, bars, position, currentRegime);
      const action = typeof decision === "object" ? decision?.action : decision;

      // Signal for New Entry: "BUY" or "SELL" when flat
      if ((action === "BUY" || action === "SELL") && !position && !pendingEntry) {
        if (i < bars.length - 1) {
          // Queue next-bar open fill (Zero Look-Ahead Bias)
          pendingEntry = {
            side: action,
            stopLossDistance: typeof decision === "object" ? decision.stopLossDistance : null,
            takeProfitDistance: typeof decision === "object" ? decision.takeProfitDistance : null,
            trailingAtr: typeof decision === "object" ? decision.trailingAtr : null,
            reason: typeof decision === "object" ? decision.reason : "SIGNAL_ENTRY"
          };
        }
      }
      // Signal for Manual/Strategy Close of Active Position
      else if ((action === "CLOSE" || (position && action !== "HOLD" && action !== position.side)) && position) {
        const exitPrice = currentBar.close;
        const exitSide = position.side === "BUY" ? "SELL" : "BUY";
        const costs = this.simulator.calculateTransactionCosts({
          symbol,
          side: exitSide,
          quantity: position.quantity,
          price: exitPrice,
          market
        });

        const priceDiff = position.side === "BUY"
          ? (exitPrice - position.entryPrice)
          : (position.entryPrice - exitPrice);

        const grossPnl = priceDiff * position.quantity;
        const netPnl = grossPnl - (position.entryCosts + costs.totalCost);
        totalTransactionCosts += costs.totalCost;
        cash += netPnl;

        trades.push({
          tradeNumber: trades.length + 1,
          symbol,
          side: position.side,
          quantity: position.quantity,
          entryPrice: position.entryPrice,
          exitPrice,
          grossPnl: Number(grossPnl.toFixed(2)),
          netPnl: Number(netPnl.toFixed(2)),
          transactionCosts: Number((position.entryCosts + costs.totalCost).toFixed(2)),
          returnPct: Number(((priceDiff / position.entryPrice) * 100).toFixed(2)),
          holdingBars: i - position.entryBar,
          entryTime: position.entryTime,
          exitTime: currentBar.timestamp,
          exitReason: typeof decision === "object" && decision?.reason ? decision.reason : "STRATEGY_EXIT_SIGNAL",
          regime: position.entryRegime || currentRegime
        });

        position = null;
      }
    }

    // Force close open position at final bar
    if (position) {
      const lastBar = bars[bars.length - 1];
      const exitPrice = lastBar.close;
      const exitSide = position.side === "BUY" ? "SELL" : "BUY";
      const costs = this.simulator.calculateTransactionCosts({
        symbol,
        side: exitSide,
        quantity: position.quantity,
        price: exitPrice,
        market
      });
      const priceDiff = position.side === "BUY"
        ? (exitPrice - position.entryPrice)
        : (position.entryPrice - exitPrice);

      const grossPnl = priceDiff * position.quantity;
      const netPnl = grossPnl - (position.entryCosts + costs.totalCost);
      totalTransactionCosts += costs.totalCost;
      cash += netPnl;

      trades.push({
        tradeNumber: trades.length + 1,
        symbol,
        side: position.side,
        quantity: position.quantity,
        entryPrice: position.entryPrice,
        exitPrice,
        grossPnl: Number(grossPnl.toFixed(2)),
        netPnl: Number(netPnl.toFixed(2)),
        transactionCosts: Number((position.entryCosts + costs.totalCost).toFixed(2)),
        returnPct: Number(((priceDiff / position.entryPrice) * 100).toFixed(2)),
        holdingBars: bars.length - position.entryBar,
        exitTime: lastBar.timestamp,
        forcedExit: true,
        exitReason: "PERIOD_CLOSE",
        regime: position.entryRegime || "PERIOD_CLOSE"
      });
    }

    // --- COMPUTE ADVANCED STATISTICAL QUANT METRICS ---
    const winningTrades = trades.filter((t) => t.netPnl > 0);
    const losingTrades = trades.filter((t) => t.netPnl <= 0);
    const winRatePct = trades.length > 0 ? Number(((winningTrades.length / trades.length) * 100).toFixed(2)) : 0;

    const totalProfit = winningTrades.reduce((s, t) => s + t.netPnl, 0);
    const totalLoss = Math.abs(losingTrades.reduce((s, t) => s + t.netPnl, 0));
    const profitFactor = totalLoss === 0 ? (totalProfit > 0 ? 999 : 0) : Number((totalProfit / totalLoss).toFixed(2));

    const averageWin = winningTrades.length > 0 ? Number((totalProfit / winningTrades.length).toFixed(2)) : 0;
    const averageLoss = losingTrades.length > 0 ? Number((totalLoss / losingTrades.length).toFixed(2)) : 0;

    // Net Expectancy per Trade: (winRate * avgWin) - (lossRate * avgLoss)
    const winRateDecimal = winRatePct / 100;
    const lossRateDecimal = 1 - winRateDecimal;
    const netExpectancyPerTrade = Number((winRateDecimal * averageWin - lossRateDecimal * averageLoss).toFixed(2));

    // Maximum Consecutive Losses
    let maxConsecutiveLosses = 0;
    let currentConsecutiveLosses = 0;
    for (const t of trades) {
      if (t.netPnl <= 0) {
        currentConsecutiveLosses++;
        if (currentConsecutiveLosses > maxConsecutiveLosses) {
          maxConsecutiveLosses = currentConsecutiveLosses;
        }
      } else {
        currentConsecutiveLosses = 0;
      }
    }

    // Long vs Short Distribution
    const longTrades = trades.filter((t) => t.side === "BUY");
    const shortTrades = trades.filter((t) => t.side === "SELL");

    const longStats = {
      count: longTrades.length,
      winRatePct: longTrades.length > 0 ? Number(((longTrades.filter((t) => t.netPnl > 0).length / longTrades.length) * 100).toFixed(2)) : 0,
      netPnl: Number(longTrades.reduce((s, t) => s + t.netPnl, 0).toFixed(2))
    };

    const shortStats = {
      count: shortTrades.length,
      winRatePct: shortTrades.length > 0 ? Number(((shortTrades.filter((t) => t.netPnl > 0).length / shortTrades.length) * 100).toFixed(2)) : 0,
      netPnl: Number(shortTrades.reduce((s, t) => s + t.netPnl, 0).toFixed(2))
    };

    // Regime-Wise Performance
    const regimeStats = {};
    for (const reg of ["BULLISH", "BEARISH", "SIDEWAYS", "HIGH_VOLATILITY_UNCERTAIN"]) {
      const regTrades = trades.filter((t) => t.regime === reg);
      regimeStats[reg] = {
        tradesCount: regTrades.length,
        winRatePct: regTrades.length > 0 ? Number(((regTrades.filter((t) => t.netPnl > 0).length / regTrades.length) * 100).toFixed(2)) : 0,
        netPnl: Number(regTrades.reduce((s, t) => s + t.netPnl, 0).toFixed(2))
      };
    }

    const finalEquity = cash;
    const netProfit = Number((finalEquity - initialCapital).toFixed(2));
    const totalReturnPct = Number((((finalEquity - initialCapital) / initialCapital) * 100).toFixed(2));
    const capitalExposurePct = bars.length > 0 ? Number(((barsInPosition / bars.length) * 100).toFixed(2)) : 0;

    // Approximate Annualized Sharpe Ratio
    const returns = trades.map((t) => t.returnPct);
    let sharpeRatio = 0;
    if (returns.length > 1) {
      const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
      const variance = returns.reduce((sum, r) => sum + Math.pow(r - mean, 2), 0) / (returns.length - 1);
      const stdDev = Math.sqrt(variance);
      sharpeRatio = stdDev === 0 ? 0 : Number(((mean / stdDev) * Math.sqrt(252)).toFixed(2));
    }

    return {
      symbol,
      initialCapital,
      finalEquity: Number(finalEquity.toFixed(2)),
      netProfit,
      totalReturnPct,
      maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
      highWaterMark: Number(highWaterMark.toFixed(2)),
      totalTrades: trades.length,
      winningTradesCount: winningTrades.length,
      losingTradesCount: losingTrades.length,
      winRatePct,
      profitFactor,
      averageWin,
      averageLoss,
      netExpectancyPerTrade,
      maxConsecutiveLosses,
      capitalExposurePct,
      longStats,
      shortStats,
      regimeStats,
      totalTransactionCosts: Number(totalTransactionCosts.toFixed(2)),
      sharpeRatio,
      trades: trades.slice(-100),
      equityCurveSample: equityCurve.filter((_, idx) => idx % Math.max(1, Math.floor(equityCurve.length / 50)) === 0)
    };
  }

  /**
   * Walk-Forward Evaluator with zero look-ahead bias and chronological split.
   */
  async runWalkForward({
    symbol,
    bars,
    strategyFn,
    splitRatio = 0.7 // 70% In-Sample, 30% Out-of-Sample
  }) {
    const splitIndex = Math.floor(bars.length * splitRatio);
    const inSampleBars = bars.slice(0, splitIndex);
    const outOfSampleBars = bars.slice(splitIndex);

    const inSample = await this.runBacktest({ symbol, bars: inSampleBars, strategyFn });
    const outOfSample = await this.runBacktest({ symbol, bars: outOfSampleBars, strategyFn });

    const robustnessRatio = inSample.totalReturnPct === 0
      ? 1.0
      : Number((outOfSample.totalReturnPct / inSample.totalReturnPct).toFixed(2));

    const passesWalkForward = outOfSample.totalReturnPct > 0 &&
      outOfSample.netExpectancyPerTrade > 0 &&
      outOfSample.maxDrawdownPct <= inSample.maxDrawdownPct * 1.6;

    return {
      inSample,
      outOfSample,
      robustnessRatio,
      passesWalkForward
    };
  }
}

const defaultBacktestEngine = new BacktestEngine();

module.exports = {
  BacktestEngine,
  defaultBacktestEngine
};
