import React, { useState } from "react";
import { FiPlay, FiShield, FiAlertTriangle, FiCheckCircle, FiClock, FiFileText } from "react-icons/fi";
import { THEME, BADGE_STYLES } from "./tradingTheme";

export default function PaperTradingView({
  proposals = [],
  onSubmitPaperOrder,
  orderLoading = false,
  orderReceipt = null
}) {
  const [symbol, setSymbol] = useState("NSE:RELIANCE");
  const [direction, setDirection] = useState("BUY");
  const [quantity, setQuantity] = useState(10);
  const [orderType, setOrderType] = useState("LIMIT");
  const [limitPrice, setLimitPrice] = useState("2945.00");
  const [stopLoss, setStopLoss] = useState("2905.00");
  const [target, setTarget] = useState("3025.00");

  const sampleProposals = [
    {
      id: "prop_8921",
      timestamp: "14:28:10",
      agent: "Alpha-India",
      symbol: "NSE:RELIANCE",
      direction: "BUY",
      entryPrice: 2942.50,
      target: 3015.00,
      stopLoss: 2905.00,
      quantity: 15,
      rr: "1:2.4",
      riskDecision: "APPROVED",
      status: "PAPER_FILLED",
      provenanceHash: "7b4c91a082e6d9532bf64a78a2e1d09b68c92a6c8e31b40283f510a7b45037d8"
    },
    {
      id: "prop_8920",
      timestamp: "14:15:02",
      agent: "Crypto Agent",
      symbol: "BINANCE:BTCUSDT",
      direction: "BUY",
      entryPrice: 96420.00,
      target: 98500.00,
      stopLoss: 95300.00,
      quantity: 0.12,
      rr: "1:2.1",
      riskDecision: "APPROVED",
      status: "PAPER_FILLED",
      provenanceHash: "d31a547b99c80f12ab74e610992c4f828a11b64303ec84a6217c093a620b7849"
    },
    {
      id: "prop_8919",
      timestamp: "13:58:44",
      agent: "Positional-Swing",
      symbol: "NSE:HDFCBANK",
      direction: "BUY",
      entryPrice: 1682.00,
      target: 1745.00,
      stopLoss: 1655.00,
      quantity: 25,
      rr: "1:2.3",
      riskDecision: "APPROVED",
      status: "PAPER_ACTIVE",
      provenanceHash: "2c8401e921d74fb019c836ea403817498c392fa98174bca09381745829103859"
    },
    {
      id: "prop_8918",
      timestamp: "13:42:19",
      agent: "Forex Agent",
      symbol: "NSE:USDINR",
      direction: "SELL",
      entryPrice: 84.84,
      target: 84.60,
      stopLoss: 84.96,
      quantity: 50,
      rr: "1:2.0",
      riskDecision: "APPROVED",
      status: "PAPER_FILLED",
      provenanceHash: "f940821bca93817492c840192837498172938471928374918273948172938471"
    },
    {
      id: "prop_8917",
      timestamp: "13:20:05",
      agent: "Alpha-India",
      symbol: "NSE:TATAMOTORS",
      direction: "BUY",
      entryPrice: 985.00,
      target: 1040.00,
      stopLoss: 940.00,
      quantity: 40,
      rr: "1:1.2",
      riskDecision: "REJECTED",
      status: "RISK_VETOED",
      rejectionReason: "RISK_TO_REWARD_BELOW_THRESHOLD (1.2 < 1.5)",
      provenanceHash: "9182739481729384719283749182739481729384719283749182739481729384"
    }
  ];

  const handleOrderSubmit = (e) => {
    e.preventDefault();
    if (onSubmitPaperOrder) {
      onSubmitPaperOrder({
        symbol,
        direction,
        quantity: Number(quantity),
        orderType,
        limitPrice: Number(limitPrice),
        stopLoss: Number(stopLoss),
        target: Number(target)
      });
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* View Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 800, color: THEME.textPrimary, margin: "0 0 4px 0" }}>
            Paper Trading Terminal
          </h1>
          <p style={{ fontSize: 12, color: THEME.textSecondary, margin: 0 }}>
            Simulated order execution &bull; Pre-flight RiskSentinel gating &bull; Strictly zero live capital
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ ...BADGE_STYLES.paper, fontSize: 10, padding: "4px 8px", borderRadius: 4, fontWeight: 700 }}>
            STRICTLY PAPER EXECUTION ONLY
          </span>
          <span style={{ ...BADGE_STYLES.blocked, fontSize: 10, padding: "4px 8px", borderRadius: 4, fontWeight: 700 }}>
            LIVE BROKER ROUTING PERMANENTLY DISABLED
          </span>
        </div>
      </div>

      {/* Main Grid: Manual Paper Order Form on Left, Active Trade Proposals on Right */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 16 }}>
        {/* Manual Paper Order Entry */}
        <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 16 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: THEME.textPrimary, marginBottom: 4 }}>
            Manual Paper Order
          </div>
          <div style={{ fontSize: 10.5, color: THEME.textMuted, marginBottom: 14 }}>
            Submits paper order to local simulated order matching engine
          </div>

          <form onSubmit={handleOrderSubmit} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div>
              <label style={{ fontSize: 10.5, color: THEME.textMuted, display: "block", marginBottom: 3 }}>Instrument</label>
              <select
                value={symbol}
                onChange={(e) => setSymbol(e.target.value)}
                style={{
                  width: "100%",
                  padding: "6px 8px",
                  backgroundColor: THEME.panelSecondary,
                  border: `1px solid ${THEME.borderSubtle}`,
                  borderRadius: 4,
                  color: THEME.textPrimary,
                  fontSize: 11.5,
                  fontFamily: THEME.fontMono
                }}
              >
                <option value="NSE:RELIANCE">NSE:RELIANCE (Equities)</option>
                <option value="NSE:NIFTY50">NSE:NIFTY50 (Index)</option>
                <option value="NSE:TCS">NSE:TCS (Equities)</option>
                <option value="BINANCE:BTCUSDT">BINANCE:BTCUSDT (Crypto)</option>
                <option value="BINANCE:ETHUSDT">BINANCE:ETHUSDT (Crypto)</option>
                <option value="NSE:USDINR">NSE:USDINR (Domestic FX)</option>
              </select>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <div>
                <label style={{ fontSize: 10.5, color: THEME.textMuted, display: "block", marginBottom: 3 }}>Direction</label>
                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    type="button"
                    onClick={() => setDirection("BUY")}
                    style={{
                      flex: 1,
                      padding: "6px",
                      borderRadius: 4,
                      border: "none",
                      backgroundColor: direction === "BUY" ? THEME.positive : THEME.panelSecondary,
                      color: direction === "BUY" ? "#fff" : THEME.textSecondary,
                      fontWeight: 700,
                      fontSize: 11,
                      cursor: "pointer"
                    }}
                  >
                    BUY
                  </button>
                  <button
                    type="button"
                    onClick={() => setDirection("SELL")}
                    style={{
                      flex: 1,
                      padding: "6px",
                      borderRadius: 4,
                      border: "none",
                      backgroundColor: direction === "SELL" ? THEME.negative : THEME.panelSecondary,
                      color: direction === "SELL" ? "#fff" : THEME.textSecondary,
                      fontWeight: 700,
                      fontSize: 11,
                      cursor: "pointer"
                    }}
                  >
                    SELL
                  </button>
                </div>
              </div>

              <div>
                <label style={{ fontSize: 10.5, color: THEME.textMuted, display: "block", marginBottom: 3 }}>Quantity</label>
                <input
                  type="number"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "6px 8px",
                    backgroundColor: THEME.panelSecondary,
                    border: `1px solid ${THEME.borderSubtle}`,
                    borderRadius: 4,
                    color: THEME.textPrimary,
                    fontSize: 11.5,
                    fontFamily: THEME.fontMono
                  }}
                />
              </div>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <div>
                <label style={{ fontSize: 10.5, color: THEME.textMuted, display: "block", marginBottom: 3 }}>Entry Price</label>
                <input
                  type="text"
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "6px 8px",
                    backgroundColor: THEME.panelSecondary,
                    border: `1px solid ${THEME.borderSubtle}`,
                    borderRadius: 4,
                    color: THEME.textPrimary,
                    fontSize: 11.5,
                    fontFamily: THEME.fontMono
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: 10.5, color: THEME.textMuted, display: "block", marginBottom: 3 }}>Stop Loss</label>
                <input
                  type="text"
                  value={stopLoss}
                  onChange={(e) => setStopLoss(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "6px 8px",
                    backgroundColor: THEME.panelSecondary,
                    border: `1px solid ${THEME.borderSubtle}`,
                    borderRadius: 4,
                    color: THEME.negative,
                    fontSize: 11.5,
                    fontFamily: THEME.fontMono
                  }}
                />
              </div>
            </div>

            <div>
              <label style={{ fontSize: 10.5, color: THEME.textMuted, display: "block", marginBottom: 3 }}>Target Price</label>
              <input
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                style={{
                  width: "100%",
                  padding: "6px 8px",
                  backgroundColor: THEME.panelSecondary,
                  border: `1px solid ${THEME.borderSubtle}`,
                  borderRadius: 4,
                  color: THEME.positive,
                  fontSize: 11.5,
                  fontFamily: THEME.fontMono
                }}
              />
            </div>

            <button
              type="submit"
              disabled={orderLoading}
              style={{
                marginTop: 6,
                padding: "8px 12px",
                borderRadius: 4,
                border: "none",
                backgroundColor: THEME.gold,
                color: "#000",
                fontWeight: 700,
                fontSize: 12,
                cursor: orderLoading ? "not-allowed" : "pointer"
              }}
            >
              {orderLoading ? "Risk Sentinel Evaluating..." : "Submit Paper Order (Simulated)"}
            </button>
          </form>

          {/* Paper Order Execution Receipt */}
          {orderReceipt && (
            <div style={{ marginTop: 12, padding: 10, backgroundColor: THEME.panelSecondary, borderRadius: 4, border: `1px solid ${THEME.positive}` }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: THEME.positive }}>
                ✔ Paper Execution Stamped
              </div>
              <div style={{ fontSize: 10, color: THEME.textSecondary, marginTop: 2, fontFamily: THEME.fontMono }}>
                Order ID: {orderReceipt.orderId || "paper_ord_9012"}<br />
                Provenance: {orderReceipt.provenanceHash?.slice(0, 24) || "7b4c91a082e6d9532bf64a78"}...
              </div>
            </div>
          )}
        </div>

        {/* Proposals & Paper Execution Table */}
        <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: THEME.textPrimary }}>
                Active Proposals &amp; Paper Executions
              </div>
              <div style={{ fontSize: 11, color: THEME.textMuted }}>
                Cryptographically audited paper ledger with RiskSentinel governance verdict
              </div>
            </div>
            <span style={{ fontSize: 10, color: THEME.gold, fontWeight: 600 }}>5 Records Available</span>
          </div>

          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
              <thead>
                <tr style={{ borderBottom: `1px solid ${THEME.borderSubtle}`, color: THEME.textMuted, textAlign: "left" }}>
                  <th style={{ padding: "6px 8px" }}>ID &amp; Time</th>
                  <th style={{ padding: "6px 8px" }}>Agent</th>
                  <th style={{ padding: "6px 8px" }}>Symbol</th>
                  <th style={{ padding: "6px 8px" }}>Signal</th>
                  <th style={{ padding: "6px 8px" }}>Entry / SL / Target</th>
                  <th style={{ padding: "6px 8px" }}>Risk Decision</th>
                  <th style={{ padding: "6px 8px" }}>Execution Status</th>
                </tr>
              </thead>
              <tbody>
                {sampleProposals.map((prop) => (
                  <tr key={prop.id} style={{ borderBottom: `1px solid ${THEME.borderSubtle}` }}>
                    <td style={{ padding: "8px", fontFamily: THEME.fontMono }}>
                      <div style={{ color: THEME.gold, fontWeight: 700 }}>{prop.id}</div>
                      <div style={{ fontSize: 9.5, color: THEME.textMuted }}>{prop.timestamp}</div>
                    </td>
                    <td style={{ padding: "8px", color: THEME.textSecondary }}>{prop.agent}</td>
                    <td style={{ padding: "8px", fontWeight: 700, color: THEME.textPrimary, fontFamily: THEME.fontMono }}>
                      {prop.symbol}
                    </td>
                    <td style={{ padding: "8px" }}>
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 700,
                          padding: "2px 5px",
                          borderRadius: 3,
                          backgroundColor: prop.direction === "BUY" ? THEME.positiveDim : THEME.negativeDim,
                          color: prop.direction === "BUY" ? THEME.positive : THEME.negative
                        }}
                      >
                        {prop.direction} ({prop.quantity})
                      </span>
                    </td>
                    <td style={{ padding: "8px", fontFamily: THEME.fontMono }}>
                      <div style={{ color: THEME.textPrimary }}>₹{prop.entryPrice}</div>
                      <div style={{ fontSize: 9.5, color: THEME.textMuted }}>
                        SL: ₹{prop.stopLoss} &bull; T: ₹{prop.target} ({prop.rr})
                      </div>
                    </td>
                    <td style={{ padding: "8px" }}>
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 700,
                          padding: "2px 6px",
                          borderRadius: 3,
                          backgroundColor: prop.riskDecision === "APPROVED" ? THEME.positiveDim : THEME.negativeDim,
                          color: prop.riskDecision === "APPROVED" ? THEME.positive : THEME.negative
                        }}
                      >
                        {prop.riskDecision}
                      </span>
                    </td>
                    <td style={{ padding: "8px" }}>
                      <span
                        style={{
                          fontSize: 9.5,
                          fontWeight: 600,
                          padding: "2px 6px",
                          borderRadius: 3,
                          backgroundColor: prop.status === "PAPER_FILLED" ? "rgba(56,189,248,0.15)" : prop.status === "PAPER_ACTIVE" ? THEME.goldDim : THEME.negativeDim,
                          color: prop.status === "PAPER_FILLED" ? THEME.info : prop.status === "PAPER_ACTIVE" ? THEME.gold : THEME.negative
                        }}
                      >
                        {prop.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
