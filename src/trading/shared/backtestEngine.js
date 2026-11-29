/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * High-Performance Historical Backtest & Walk-Forward Evaluator
 * Computes CAGR, Sharpe, Drawdown, Win Rate, and Out-of-Sample metrics
 */

const { defaultExecutionSimulator } = require("./executionSimulator");

class BacktestEngine {
  constructor(options = {}) {
    this.simulator = options.simulator || defaultExecutionSimulator;
  }

  /**
   * Runs a historical backtest of a strategy rule over an array of OHLCV bars.
   * Strategy function signature: (barIndex, bars, currentPosition) => "BUY" | "SELL" | "HOLD"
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
    let position = null; // { side, quantity, entryPrice, entryBar, stopLoss, takeProfit, trailingAtr, highestHigh }
    let pendingEntry = null; // Queued entry from prior bar's signal to eliminate look-ahead bias
    const trades = [];
    const equityCurve = [];
    let highWaterMark = initialCapital;
    let maxDrawdownPct = 0;
    let totalTransactionCosts = 0;

    for (let i = 0; i < bars.length; i++) {
      const currentBar = bars[i];

      // 1. Execute Pending Entry from Prior Bar (Next-Bar Open Execution)
      if (pendingEntry && !position) {
        const fillPrice = currentBar.open;
        const tradeCapital = cash * allocationPct;
        const quantity = Math.floor(tradeCapital / fillPrice);

        if (quantity > 0) {
          const costs = this.simulator.calculateTransactionCosts({
            symbol,
            side: "BUY",
            quantity,
            price: fillPrice,
            market
          });

          cash -= (quantity * fillPrice + costs.totalCost);
          totalTransactionCosts += costs.totalCost;

          const stopLoss = pendingEntry.stopLossDistance
            ? Number((fillPrice - pendingEntry.stopLossDistance).toFixed(2))
            : null;
          const takeProfit = pendingEntry.takeProfitDistance
            ? Number((fillPrice + pendingEntry.takeProfitDistance).toFixed(2))
            : null;

          position = {
            side: "BUY",
            quantity,
            entryPrice: fillPrice,
            entryBar: i,
            entryCosts: costs.totalCost,
            entryTime: currentBar.timestamp,
            stopLoss,
            takeProfit,
            trailingAtr: pendingEntry.trailingAtr || null,
            highestHigh: currentBar.high
          };
        }
        pendingEntry = null;
      }

      // 2. Intra-Bar Stop-Loss and Take-Profit Evaluation (If Position Active)
      if (position) {
        let intraExit = null;

        // Check Stop-Loss Breach (Low pierced stop-loss level)
        if (position.stopLoss !== null && currentBar.low <= position.stopLoss) {
          const exitPrice = Math.min(position.stopLoss, currentBar.open);
          intraExit = { price: exitPrice, reason: "STOP_LOSS_HIT" };
        }
        // Check Take-Profit Breach (High pierced target level)
        else if (position.takeProfit !== null && currentBar.high >= position.takeProfit) {
          const exitPrice = Math.max(position.takeProfit, currentBar.open);
          intraExit = { price: exitPrice, reason: "TAKE_PROFIT_HIT" };
        }

        if (intraExit) {
          const costs = this.simulator.calculateTransactionCosts({
            symbol,
            side: "SELL",
            quantity: position.quantity,
            price: intraExit.price,
            market
          });

          const grossPnl = (intraExit.price - position.entryPrice) * position.quantity;
          const netPnl = grossPnl - (position.entryCosts + costs.totalCost);
          totalTransactionCosts += costs.totalCost;
          cash += (position.quantity * intraExit.price - costs.totalCost);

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
            returnPct: Number(((intraExit.price - position.entryPrice) / position.entryPrice * 100).toFixed(2)),
            holdingBars: i - position.entryBar,
            entryTime: position.entryTime,
            exitTime: currentBar.timestamp,
            exitReason: intraExit.reason
          });

          position = null;
        } else {
          // Trailing ATR Adjustment (If new high formed, trail stop up)
          if (position.trailingAtr && currentBar.high > position.highestHigh) {
            position.highestHigh = currentBar.high;
            const updatedStop = Number((currentBar.high - position.trailingAtr).toFixed(2));
            if (position.stopLoss === null || updatedStop > position.stopLoss) {
              position.stopLoss = updatedStop;
            }
          }
        }
      }

      // 3. Process Position Valuation & Equity Mark
      if (position) {
        const markPrice = currentBar.close;
        const currentPositionVal = position.quantity * markPrice;
        const totalEquity = cash + currentPositionVal;

        if (totalEquity > highWaterMark) highWaterMark = totalEquity;
        const dd = ((highWaterMark - totalEquity) / highWaterMark) * 100;
        if (dd > maxDrawdownPct) maxDrawdownPct = dd;

        equityCurve.push({ bar: i, timestamp: currentBar.timestamp, equity: Number(totalEquity.toFixed(2)) });
      } else {
        equityCurve.push({ bar: i, timestamp: currentBar.timestamp, equity: Number(cash.toFixed(2)) });
      }

      // 4. Evaluate Strategy Signal for Current Bar Close
      const decision = strategyFn(i, bars, position);
      const action = typeof decision === "object" ? decision?.action : decision;

      if (action === "BUY" && !position && !pendingEntry) {
        if (i < bars.length - 1) {
          // Queue next-bar open execution
          pendingEntry = {
            stopLossDistance: typeof decision === "object" ? decision.stopLossDistance : null,
            takeProfitDistance: typeof decision === "object" ? decision.takeProfitDistance : null,
            trailingAtr: typeof decision === "object" ? decision.trailingAtr : null
          };
        } else {
          // Fallback if at the very last bar
          const price = currentBar.close;
          const tradeCapital = cash * allocationPct;
          const quantity = Math.floor(tradeCapital / price);
          if (quantity > 0) {
            const costs = this.simulator.calculateTransactionCosts({ symbol, side: "BUY", quantity, price, market });
            cash -= (quantity * price + costs.totalCost);
            totalTransactionCosts += costs.totalCost;
            position = {
              side: "BUY",
              quantity,
              entryPrice: price,
              entryBar: i,
              entryCosts: costs.totalCost,
              entryTime: currentBar.timestamp,
              stopLoss: null,
              takeProfit: null,
              trailingAtr: null,
              highestHigh: currentBar.high
            };
          }
        }
      } else if (action === "SELL" && position) {
        const price = currentBar.close;
        const costs = this.simulator.calculateTransactionCosts({
          symbol,
          side: "SELL",
          quantity: position.quantity,
          price,
          market
        });

        const grossPnl = (price - position.entryPrice) * position.quantity;
        const netPnl = grossPnl - (position.entryCosts + costs.totalCost);
        totalTransactionCosts += costs.totalCost;
        cash += (position.quantity * price - costs.totalCost);

        trades.push({
          tradeNumber: trades.length + 1,
          symbol,
          side: position.side,
          quantity: position.quantity,
          entryPrice: position.entryPrice,
          exitPrice: price,
          grossPnl: Number(grossPnl.toFixed(2)),
          netPnl: Number(netPnl.toFixed(2)),
          transactionCosts: Number((position.entryCosts + costs.totalCost).toFixed(2)),
          returnPct: Number(((price - position.entryPrice) / position.entryPrice * 100).toFixed(2)),
          holdingBars: i - position.entryBar,
          entryTime: position.entryTime,
          exitTime: currentBar.timestamp,
          exitReason: typeof decision === "object" && decision?.reason ? decision.reason : "INDICATOR_SIGNAL"
        });

        position = null;
      }
    }

    // Force close open position at final bar
    if (position) {
      const lastBar = bars[bars.length - 1];
      const price = lastBar.close;
      const costs = this.simulator.calculateTransactionCosts({
        symbol,
        side: "SELL",
        quantity: position.quantity,
        price,
        market
      });
      const grossPnl = (price - position.entryPrice) * position.quantity;
      const netPnl = grossPnl - (position.entryCosts + costs.totalCost);
      totalTransactionCosts += costs.totalCost;
      cash += (position.quantity * price - costs.totalCost);
      trades.push({
        tradeNumber: trades.length + 1,
        symbol,
        side: position.side,
        quantity: position.quantity,
        entryPrice: position.entryPrice,
        exitPrice: price,
        grossPnl: Number(grossPnl.toFixed(2)),
        netPnl: Number(netPnl.toFixed(2)),
        transactionCosts: Number((position.entryCosts + costs.totalCost).toFixed(2)),
        returnPct: Number(((price - position.entryPrice) / position.entryPrice * 100).toFixed(2)),
        holdingBars: bars.length - position.entryBar,
        exitTime: lastBar.timestamp,
        forcedExit: true,
        exitReason: "PERIOD_CLOSE"
      });
    }

    // Calculate Statistical Metrics
    const winningTrades = trades.filter((t) => t.netPnl > 0);
    const losingTrades = trades.filter((t) => t.netPnl <= 0);
    const winRatePct = trades.length > 0 ? Number(((winningTrades.length / trades.length) * 100).toFixed(2)) : 0;

    const totalProfit = winningTrades.reduce((s, t) => s + t.netPnl, 0);
    const totalLoss = Math.abs(losingTrades.reduce((s, t) => s + t.netPnl, 0));
    const profitFactor = totalLoss === 0 ? (totalProfit > 0 ? 999 : 0) : Number((totalProfit / totalLoss).toFixed(2));

    const averageWin = winningTrades.length > 0 ? Number((totalProfit / winningTrades.length).toFixed(2)) : 0;
    const averageLoss = losingTrades.length > 0 ? Number((totalLoss / losingTrades.length).toFixed(2)) : 0;

    const finalEquity = cash;
    const netProfit = Number((finalEquity - initialCapital).toFixed(2));
    const totalReturnPct = Number((((finalEquity - initialCapital) / initialCapital) * 100).toFixed(2));

    // Approximate Sharpe Ratio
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
      totalTransactionCosts: Number(totalTransactionCosts.toFixed(2)),
      sharpeRatio,
      trades: trades.slice(-100), // last 100 for summary
      equityCurveSample: equityCurve.filter((_, idx) => idx % Math.max(1, Math.floor(equityCurve.length / 50)) === 0)
    };
  }

  /**
   * Walk-Forward Evaluator (splits into In-Sample and Out-of-Sample)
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

    const inSampleResult = await this.runBacktest({ symbol, bars: inSampleBars, strategyFn });
    const outOfSampleResult = await this.runBacktest({ symbol, bars: outOfSampleBars, strategyFn });

    // Robustness score: out-of-sample return compared to in-sample return
    const degradation = inSampleResult.totalReturnPct === 0
      ? 1.0
      : outOfSampleResult.totalReturnPct / inSampleResult.totalReturnPct;

    return {
      inSample: inSampleResult,
      outOfSample: outOfSampleResult,
      robustnessRatio: Number(degradation.toFixed(2)),
      passesWalkForward: outOfSampleResult.totalReturnPct > 0 && outOfSampleResult.maxDrawdownPct <= inSampleResult.maxDrawdownPct * 1.5
    };
  }
}

const defaultBacktestEngine = new BacktestEngine();

module.exports = {
  BacktestEngine,
  defaultBacktestEngine
};
