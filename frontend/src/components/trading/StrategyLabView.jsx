import React, { useState } from "react";
import { FiPlay, FiSliders, FiClock, FiCheckCircle, FiShield, FiAlertTriangle, FiRefreshCw, FiList } from "react-icons/fi";
import { THEME, BADGE_STYLES } from "./tradingTheme";

export default function StrategyLabView({
  onRunBacktest,
  backtestResult = null,
  running = false,
  backtestError = null
}) {
  const [selectedStrategy, setSelectedStrategy] = useState("nifty_momentum_breakout");
  const [capital, setCapital] = useState(500000);
  const [days, setDays] = useState(30);
  const [atrMultiplier, setAtrMultiplier] = useState(2.0);
  const [rrRatio, setRrRatio] = useState("1:2.5");

  const STRATEGIES = [
    {
      id: "nifty_momentum_breakout",
      name: "Nifty Momentum Breakout",
      agent: "Alpha-India (Baseline)",
      market: "NSE Equities & Indices",
      timeframe: "15M / 1H",
      entry: "Price breaks 20-period Donchian high + Volume > 1.5x 20-MA + RSI > 55",
      exit: "Trailing ATR Stop Loss or Target hit (1:2.5 R:R)",
      stopLoss: "2.0x ATR below entry bar low",
      expectedSharpe: "Evaluated Live",
      winRate: "Evaluated Live"
    },
    {
      id: "nifty_mean_reversion_sniper",
      name: "Nifty High-Precision Reversion Sniper",
      agent: "Alpha-India (Optimized Research)",
      market: "NSE NIFTY 50 (15M)",
      timeframe: "15M",
      entry: "VWAP Dip >= 0.3% OR RSI(7) < 25 Extreme Oversold + Green Confirmation Bar",
      exit: "1:1.66 R:R Target (1.5x ATR Stop vs 2.5x ATR Target)",
      stopLoss: "1.5x ATR below entry",
      expectedSharpe: "Evaluated Live",
      winRate: "Evaluated Live"
    },
    {
      id: "positional_swing_pullback",
      name: "Positional Swing Pullback",
      agent: "Positional-Swing",
      market: "NSE Large-Cap Equities",
      timeframe: "1D / 4H",
      entry: "Stock in primary 200-SMA uptrend pulls back to 50-EMA support with bullish engulfing",
      exit: "1:2.5 R:R target or 20-EMA breakdown",
      stopLoss: "Swing low - 1.5x ATR",
      expectedSharpe: "Evaluated Live",
      winRate: "Evaluated Live"
    },
    {
      id: "crypto_bollinger_volatility",
      name: "Crypto Bollinger Volatility",
      agent: "Crypto Agent",
      market: "Binance Spot BTC/ETH",
      timeframe: "15M",
      entry: "Bollinger Band squeeze followed by upper band breakout with volume expansion",
      exit: "Middle band mean reversion or 1:2 R:R",
      stopLoss: "Opposite band or 2.5% max risk",
      expectedSharpe: "Evaluated Live",
      winRate: "Evaluated Live"
    },
    {
      id: "currency_range_reversion",
      name: "Currency Range Mean Reversion",
      agent: "Forex Agent",
      market: "NSE USDINR Domestic",
      timeframe: "15M",
      entry: "RSI > 75 at weekly resistance or RSI < 25 at weekly support",
      exit: "50-SMA mean target",
      stopLoss: "12 paise hard stop (Risk < 1.0%)",
      expectedSharpe: "Evaluated Live",
      winRate: "Evaluated Live"
    }
  ];

  const currentStrat = STRATEGIES.find((s) => s.id === selectedStrategy) || STRATEGIES[0];

  const handleExecute = () => {
    if (onRunBacktest) {
      onRunBacktest({
        strategyId: selectedStrategy,
        capital: Number(capital),
        days: Number(days),
        atrMultiplier: Number(atrMultiplier),
        rrRatio
      });
    }
  };

  // Safe data extraction: NO HARDCODED FALLBACKS
  const backtestData = backtestResult?.backtest || backtestResult?.summary || null;
  const walkForwardData = backtestResult?.walkForward || null;
  const provenance = backtestResult?.provenance || (backtestResult?.isSynthetic ? "SYNTHETIC_SIMULATION" : "HISTORICAL_REPLAY");
  const isSynthetic = backtestResult?.isSynthetic ?? (provenance.includes("SYNTHETIC") || !backtestResult?.isHistorical);
  const netPnl = backtestData ? (backtestData.netProfit ?? (backtestData.finalEquity - backtestData.initialCapital)) : 0;
  const hasValidData = backtestData && typeof backtestData.totalTrades === "number";

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* View Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 800, color: THEME.textPrimary, margin: "0 0 4px 0" }}>
            Strategy Lab &amp; Quantitative Engine
          </h1>
          <p style={{ fontSize: 12, color: THEME.textSecondary, margin: 0 }}>
            Algorithmic catalogue &bull; Agent-to-strategy binding &bull; Walk-forward backtesting
          </p>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <span style={{ ...BADGE_STYLES.historical, fontSize: 10, padding: "4px 8px", borderRadius: 4, fontWeight: 700 }}>
            WALK-FORWARD PAPER VALIDATION
          </span>
        </div>
      </div>

      {/* Main Grid: Strategy Selector on Left, Parameter Tuning & Backtest on Right */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 16 }}>
        {/* Strategy Catalogue List */}
        <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: THEME.textPrimary, marginBottom: 10 }}>
            STRATEGY CATALOGUE
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {STRATEGIES.map((strat) => {
              const isSelected = strat.id === selectedStrategy;
              return (
                <div
                  key={strat.id}
                  onClick={() => setSelectedStrategy(strat.id)}
                  style={{
                    padding: 10,
                    borderRadius: 4,
                    border: `1px solid ${isSelected ? THEME.gold : THEME.borderSubtle}`,
                    backgroundColor: isSelected ? THEME.goldDim : THEME.panelSecondary,
                    cursor: "pointer",
                    transition: "all 0.15s ease"
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: isSelected ? THEME.gold : THEME.textPrimary }}>
                      {strat.name}
                    </span>
                    <span style={{ fontSize: 9.5, padding: "2px 6px", borderRadius: 3, backgroundColor: THEME.surfaceElevated, color: THEME.textSecondary }}>
                      {strat.agent}
                    </span>
                  </div>
                  <div style={{ fontSize: 10.5, color: THEME.textSecondary, marginTop: 4 }}>
                    {strat.market} &bull; {strat.timeframe}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Strategy Configuration & Backtest Execution Shell */}
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          {/* Active Strategy Detail Card */}
          <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <div style={{ fontWeight: 800, fontSize: 14, color: THEME.textPrimary }}>
                {currentStrat.name} <span style={{ fontSize: 11, color: THEME.gold }}>({currentStrat.agent})</span>
              </div>
              <span style={{ fontSize: 10, padding: "2px 6px", borderRadius: 4, backgroundColor: THEME.goldDim, color: THEME.gold, border: `1px solid ${THEME.goldBorder}` }}>
                {currentStrat.timeframe}
              </span>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, fontSize: 11, backgroundColor: THEME.panelSecondary, padding: 10, borderRadius: 4, border: `1px solid ${THEME.borderSubtle}` }}>
              <div>
                <span style={{ color: THEME.textMuted, fontSize: 10 }}>ENTRY RULE</span>
                <div style={{ color: THEME.textPrimary, marginTop: 2 }}>{currentStrat.entry}</div>
              </div>
              <div>
                <span style={{ color: THEME.textMuted, fontSize: 10 }}>EXIT RULE</span>
                <div style={{ color: THEME.textPrimary, marginTop: 2 }}>{currentStrat.exit}</div>
              </div>
              <div>
                <span style={{ color: THEME.textMuted, fontSize: 10 }}>INITIAL STOP LOSS</span>
                <div style={{ color: THEME.warning, marginTop: 2 }}>{currentStrat.stopLoss}</div>
              </div>
              <div>
                <span style={{ color: THEME.textMuted, fontSize: 10 }}>TARGET REWARD-RISK</span>
                <div style={{ color: THEME.gold, marginTop: 2 }}>{rrRatio} (Risk Bound Protected)</div>
              </div>
            </div>

            {/* Backtest Parameters Form */}
            <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10 }}>
              <div>
                <label style={{ fontSize: 10.5, color: THEME.textMuted, display: "block", marginBottom: 3 }}>Initial Capital (₹)</label>
                <input
                  type="number"
                  value={capital}
                  onChange={(e) => setCapital(Number(e.target.value))}
                  style={{
                    width: "100%",
                    padding: "5px 8px",
                    backgroundColor: THEME.surfaceElevated,
                    border: `1px solid ${THEME.borderSubtle}`,
                    borderRadius: 4,
                    color: THEME.textPrimary,
                    fontSize: 12,
                    fontFamily: THEME.fontMono
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: 10.5, color: THEME.textMuted, display: "block", marginBottom: 3 }}>Days Horizon</label>
                <input
                  type="number"
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                  style={{
                    width: "100%",
                    padding: "5px 8px",
                    backgroundColor: THEME.surfaceElevated,
                    border: `1px solid ${THEME.borderSubtle}`,
                    borderRadius: 4,
                    color: THEME.textPrimary,
                    fontSize: 12,
                    fontFamily: THEME.fontMono
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: 10.5, color: THEME.textMuted, display: "block", marginBottom: 3 }}>ATR Multiplier</label>
                <input
                  type="number"
                  step="0.1"
                  value={atrMultiplier}
                  onChange={(e) => setAtrMultiplier(Number(e.target.value))}
                  style={{
                    width: "100%",
                    padding: "5px 8px",
                    backgroundColor: THEME.surfaceElevated,
                    border: `1px solid ${THEME.borderSubtle}`,
                    borderRadius: 4,
                    color: THEME.textPrimary,
                    fontSize: 12,
                    fontFamily: THEME.fontMono
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: 10.5, color: THEME.textMuted, display: "block", marginBottom: 3 }}>Target R:R</label>
                <input
                  type="text"
                  value={rrRatio}
                  disabled
                  style={{
                    width: "100%",
                    padding: "5px 8px",
                    backgroundColor: THEME.surfaceElevated,
                    border: `1px solid ${THEME.borderSubtle}`,
                    borderRadius: 4,
                    color: THEME.textGold,
                    fontSize: 12,
                    fontFamily: THEME.fontMono
                  }}
                />
              </div>
            </div>

            <button
              onClick={handleExecute}
              disabled={running}
              style={{
                marginTop: 14,
                width: "100%",
                padding: "9px 12px",
                borderRadius: 4,
                border: "none",
                backgroundColor: running ? THEME.textMuted : THEME.gold,
                color: "#000",
                fontWeight: 700,
                fontSize: 12.5,
                cursor: running ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8
              }}
            >
              {running ? (
                <>
                  <FiRefreshCw size={13} className="spin" />
                  Executing Quantitative Backtest &amp; Walk-Forward Engine...
                </>
              ) : (
                <>
                  <FiPlay size={13} />
                  Execute Walk-Forward Backtest
                </>
              )}
            </button>
          </div>

          {/* Error Banner */}
          {backtestError && (
            <div style={{ backgroundColor: "rgba(239, 68, 68, 0.1)", border: `1px solid ${THEME.negative}`, padding: 12, borderRadius: 6, color: THEME.negative, fontSize: 12, display: "flex", alignItems: "center", gap: 8 }}>
              <FiAlertTriangle size={16} />
              <span><strong>BACKTEST DATA UNAVAILABLE:</strong> {backtestError}</span>
            </div>
          )}

          {/* Empty / Unexecuted State */}
          {!backtestResult && !running && !backtestError && (
            <div style={{ backgroundColor: THEME.panelSecondary, border: `1px dashed ${THEME.borderSubtle}`, borderRadius: 6, padding: 24, textAlign: "center" }}>
              <FiSliders size={28} style={{ color: THEME.textMuted, margin: "0 auto 8px auto", display: "block" }} />
              <div style={{ fontSize: 13, fontWeight: 600, color: THEME.textSecondary }}>
                No Active Backtest Evaluation
              </div>
              <div style={{ fontSize: 11, color: THEME.textMuted, marginTop: 4 }}>
                Configure parameters and click "Execute Walk-Forward Backtest" to run deterministic historical simulation.
              </div>
            </div>
          )}

          {/* Genuine Backtest Result Summary (100% Derived from Real Engine Output) */}
          {backtestResult && (
            <div style={{ backgroundColor: THEME.panelSecondary, padding: 14, borderRadius: 6, border: `1px solid ${hasValidData ? THEME.goldBorder : THEME.warning}` }}>
              {/* Header Line with Provenance Badging */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: hasValidData ? THEME.positive : THEME.warning }}>
                    {hasValidData ? (
                      `✔ Quantitative Backtest Executed (${backtestData.totalTrades} Real Trades)`
                    ) : (
                      "BACKTEST DATA UNAVAILABLE"
                    )}
                  </span>
                </div>

                {/* Explicit Provenance Badge (Anti-Fabrication Requirement) */}
                <span
                  style={{
                    fontSize: 9.5,
                    fontWeight: 700,
                    padding: "3px 8px",
                    borderRadius: 4,
                    border: isSynthetic ? "1px solid rgba(245, 158, 11, 0.4)" : "1px solid rgba(16, 185, 129, 0.4)",
                    backgroundColor: isSynthetic ? "rgba(245, 158, 11, 0.12)" : "rgba(16, 185, 129, 0.12)",
                    color: isSynthetic ? THEME.warning : THEME.positive,
                    letterSpacing: "0.3px"
                  }}
                >
                  {isSynthetic ? "SYNTHETIC SIMULATION — NOT MARKET VALIDATION" : "HISTORICAL REPLAY — NIFTY50 15M (VERIFIED SNAPSHOT)"}
                </span>
              </div>

              {!hasValidData ? (
                <div style={{ padding: 12, backgroundColor: THEME.surfaceElevated, borderRadius: 4, color: THEME.warning, fontSize: 12 }}>
                  <FiAlertTriangle style={{ marginRight: 6 }} />
                  BACKTEST DATA UNAVAILABLE: Malformed or missing quantitative trade record payload.
                </div>
              ) : backtestData.totalTrades === 0 ? (
                <div style={{ padding: 12, backgroundColor: THEME.surfaceElevated, borderRadius: 4, color: THEME.textMuted, fontSize: 12, textAlign: "center" }}>
                  0 Trades Executed — No trade signal breached Donchian High, Volume MA, and RSI thresholds during this window.
                </div>
              ) : (
                <>
                  {/* Financial Metrics Grid */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 10, fontSize: 11 }}>
                    <div style={{ backgroundColor: THEME.surfaceElevated, padding: 8, borderRadius: 4, border: `1px solid ${THEME.borderSubtle}` }}>
                      <span style={{ color: THEME.textMuted, fontSize: 10 }}>Net P&amp;L</span>
                      <div
                        style={{
                          fontWeight: 800,
                          fontSize: 13,
                          color: netPnl >= 0 ? THEME.positive : THEME.negative,
                          fontFamily: THEME.fontMono,
                          marginTop: 2
                        }}
                      >
                        {netPnl >= 0 ? "+" : ""}₹{Number(netPnl.toFixed(2)).toLocaleString()}
                      </div>
                      <div style={{ fontSize: 9.5, color: THEME.textMuted, marginTop: 2 }}>
                        Return: {backtestData.totalReturnPct >= 0 ? "+" : ""}{backtestData.totalReturnPct}%
                      </div>
                    </div>

                    <div style={{ backgroundColor: THEME.surfaceElevated, padding: 8, borderRadius: 4, border: `1px solid ${THEME.borderSubtle}` }}>
                      <span style={{ color: THEME.textMuted, fontSize: 10 }}>Win Rate</span>
                      <div style={{ fontWeight: 800, fontSize: 13, color: THEME.textPrimary, fontFamily: THEME.fontMono, marginTop: 2 }}>
                        {backtestData.winRatePct}%
                      </div>
                      <div style={{ fontSize: 9.5, color: THEME.textMuted, marginTop: 2 }}>
                        Wins: {backtestData.winningTradesCount ?? 0} / Losses: {backtestData.losingTradesCount ?? 0}
                      </div>
                    </div>

                    <div style={{ backgroundColor: THEME.surfaceElevated, padding: 8, borderRadius: 4, border: `1px solid ${THEME.borderSubtle}` }}>
                      <span style={{ color: THEME.textMuted, fontSize: 10 }}>Max Drawdown</span>
                      <div style={{ fontWeight: 800, fontSize: 13, color: THEME.textPrimary, fontFamily: THEME.fontMono, marginTop: 2 }}>
                        {backtestData.maxDrawdownPct}%
                      </div>
                      <div style={{ fontSize: 9.5, color: THEME.textMuted, marginTop: 2 }}>
                        Peak Capital: ₹{Number((backtestData.highWaterMark || backtestData.finalEquity).toFixed(2)).toLocaleString()}
                      </div>
                    </div>

                    <div style={{ backgroundColor: THEME.surfaceElevated, padding: 8, borderRadius: 4, border: `1px solid ${THEME.borderSubtle}` }}>
                      <span style={{ color: THEME.textMuted, fontSize: 10 }}>Sharpe Ratio</span>
                      <div style={{ fontWeight: 800, fontSize: 13, color: THEME.gold, fontFamily: THEME.fontMono, marginTop: 2 }}>
                        {backtestData.sharpeRatio}
                      </div>
                      <div style={{ fontSize: 9.5, color: THEME.textMuted, marginTop: 2 }}>
                        Profit Factor: {backtestData.profitFactor ?? "N/A"}
                      </div>
                    </div>
                  </div>

                  {/* Walk-Forward Out-of-Sample Telemetry */}
                  {walkForwardData && (
                    <div style={{ marginTop: 10, padding: 8, backgroundColor: THEME.surfaceElevated, borderRadius: 4, fontSize: 10.5, border: `1px solid ${THEME.borderSubtle}`, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                      <span>
                        Walk-Forward Separation: <strong>70% In-Sample / 30% Out-of-Sample</strong>
                      </span>
                      <span>
                        Out-of-Sample Return: <strong style={{ color: walkForwardData.outOfSample?.totalReturnPct >= 0 ? THEME.positive : THEME.negative }}>{walkForwardData.outOfSample?.totalReturnPct ?? 0}%</strong>
                      </span>
                      <span>
                        Status: <strong style={{ color: walkForwardData.passesWalkForward ? THEME.positive : THEME.warning }}>{walkForwardData.passesWalkForward ? "VALIDATED (PASS)" : "OVERFITTING DETECTED (FAIL)"}</strong>
                      </span>
                    </div>
                  )}

                  {/* Trade Breakdown Sample */}
                  {Array.isArray(backtestData.trades) && backtestData.trades.length > 0 && (
                    <div style={{ marginTop: 10 }}>
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: THEME.textMuted, marginBottom: 4, display: "flex", alignItems: "center", gap: 4 }}>
                        <FiList size={11} /> ACTUAL EXECUTED TRADE RECORDS ({backtestData.trades.length} TRADES)
                      </div>
                      <div style={{ maxHeight: 130, overflowY: "auto", border: `1px solid ${THEME.borderSubtle}`, borderRadius: 4 }}>
                        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 10, fontFamily: THEME.fontMono }}>
                          <thead>
                            <tr style={{ backgroundColor: THEME.surfaceElevated, color: THEME.textMuted, textAlign: "left" }}>
                              <th style={{ padding: "4px 6px" }}>#</th>
                              <th style={{ padding: "4px 6px" }}>Side</th>
                              <th style={{ padding: "4px 6px" }}>Qty</th>
                              <th style={{ padding: "4px 6px" }}>Entry</th>
                              <th style={{ padding: "4px 6px" }}>Exit</th>
                              <th style={{ padding: "4px 6px" }}>Holding</th>
                              <th style={{ padding: "4px 6px" }}>Net P&amp;L</th>
                              <th style={{ padding: "4px 6px" }}>Exit Reason</th>
                            </tr>
                          </thead>
                          <tbody>
                            {backtestData.trades.map((t, idx) => (
                              <tr key={idx} style={{ borderBottom: `1px solid ${THEME.borderSubtle}`, backgroundColor: idx % 2 === 0 ? "transparent" : "rgba(255,255,255,0.02)" }}>
                                <td style={{ padding: "3px 6px" }}>{t.tradeNumber || idx + 1}</td>
                                <td style={{ padding: "3px 6px", color: t.side === "BUY" ? THEME.positive : THEME.negative, fontWeight: 700 }}>{t.side}</td>
                                <td style={{ padding: "3px 6px" }}>{t.quantity}</td>
                                <td style={{ padding: "3px 6px" }}>₹{t.entryPrice?.toFixed(2)}</td>
                                <td style={{ padding: "3px 6px" }}>₹{t.exitPrice?.toFixed(2)}</td>
                                <td style={{ padding: "3px 6px" }}>{t.holdingBars} bars</td>
                                <td style={{ padding: "3px 6px", color: t.netPnl >= 0 ? THEME.positive : THEME.negative, fontWeight: 700 }}>
                                  {t.netPnl >= 0 ? "+" : ""}₹{t.netPnl?.toFixed(2)}
                                </td>
                                <td style={{ padding: "3px 6px", color: THEME.textMuted }}>{t.exitReason || (t.forcedExit ? "Period Close" : "Indicator Signal")}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
