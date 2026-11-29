import React, { useState } from "react";
import { FiDownload, FiSearch, FiFilter, FiCheck, FiShield } from "react-icons/fi";
import { THEME, BADGE_STYLES } from "./tradingTheme";

export default function TradeJournalView({ trades = [] }) {
  const [filterAgent, setFilterAgent] = useState("all");
  const [filterSymbol, setFilterSymbol] = useState("");
  const [filterDecision, setFilterDecision] = useState("all");

  const sampleJournal = [
    {
      id: "jnl_7701",
      timestamp: "2026-11-29 14:28:10",
      agent: "Alpha-India",
      strategy: "NSE Momentum Breakout",
      symbol: "NSE:RELIANCE",
      signal: "BUY",
      quantity: 15,
      entry: 2942.50,
      exit: 3015.00,
      pnl: 1087.50,
      decision: "APPROVED",
      status: "CLOSED",
      provenanceHash: "7b4c91a082e6d9532bf64a78a2e1d09b68c92a6c8e31b40283f510a7b45037d8"
    },
    {
      id: "jnl_7702",
      timestamp: "2026-11-29 14:15:02",
      agent: "Crypto Agent",
      strategy: "Binance Bollinger Volatility",
      symbol: "BINANCE:BTCUSDT",
      signal: "BUY",
      quantity: 0.12,
      entry: 96420.00,
      exit: 98500.00,
      pnl: 249.60,
      decision: "APPROVED",
      status: "OPEN",
      provenanceHash: "d31a547b99c80f12ab74e610992c4f828a11b64303ec84a6217c093a620b7849"
    },
    {
      id: "jnl_7703",
      timestamp: "2026-11-29 13:58:44",
      agent: "Positional-Swing",
      strategy: "Multi-Day Pullback",
      symbol: "NSE:HDFCBANK",
      signal: "BUY",
      quantity: 25,
      entry: 1682.00,
      exit: 1745.00,
      pnl: 1575.00,
      decision: "APPROVED",
      status: "OPEN",
      provenanceHash: "2c8401e921d74fb019c836ea403817498c392fa98174bca09381745829103859"
    },
    {
      id: "jnl_7704",
      timestamp: "2026-11-29 13:42:19",
      agent: "Forex Agent",
      strategy: "Currency Mean Reversion",
      symbol: "NSE:USDINR",
      signal: "SELL",
      quantity: 50,
      entry: 84.84,
      exit: 84.60,
      pnl: 12.00,
      decision: "APPROVED",
      status: "CLOSED",
      provenanceHash: "f940821bca93817492c840192837498172938471928374918273948172938471"
    },
    {
      id: "jnl_7705",
      timestamp: "2026-11-29 13:20:05",
      agent: "Alpha-India",
      strategy: "NSE Momentum Breakout",
      symbol: "NSE:TATAMOTORS",
      signal: "BUY",
      quantity: 40,
      entry: 985.00,
      exit: 0,
      pnl: 0,
      decision: "REJECTED",
      status: "REJECTED",
      rejectionReason: "RISK_TO_REWARD_BELOW_THRESHOLD",
      provenanceHash: "9182739481729384719283749182739481729384719283749182739481729384"
    }
  ];

  const filtered = sampleJournal.filter((item) => {
    const matchesAgent = filterAgent === "all" || item.agent === filterAgent;
    const matchesSymbol = !filterSymbol || item.symbol.toLowerCase().includes(filterSymbol.toLowerCase());
    const matchesDecision = filterDecision === "all" || item.decision === filterDecision;
    return matchesAgent && matchesSymbol && matchesDecision;
  });

  const exportCSV = () => {
    const headers = ["ID", "Timestamp", "Agent", "Strategy", "Symbol", "Signal", "Quantity", "EntryPrice", "ExitPrice", "PnL", "Decision", "Status", "ProvenanceHash"];
    const rows = filtered.map((r) => [
      r.id,
      r.timestamp,
      `"${r.agent}"`,
      `"${r.strategy}"`,
      r.symbol,
      r.signal,
      r.quantity,
      r.entry,
      r.exit,
      r.pnl,
      r.decision,
      r.status,
      r.provenanceHash
    ]);

    const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `garuda_trade_journal_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* View Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 800, color: THEME.textPrimary, margin: "0 0 4px 0" }}>
            Institutional Trade Ledger &amp; Journal
          </h1>
          <p style={{ fontSize: 12, color: THEME.textSecondary, margin: 0 }}>
            Immutable trade records &bull; SHA-256 provenance chains &bull; Searchable compliance logs
          </p>
        </div>

        {/* CSV Export Button */}
        <button
          onClick={exportCSV}
          style={{
            padding: "6px 12px",
            borderRadius: 4,
            border: `1px solid ${THEME.goldBorder}`,
            backgroundColor: THEME.goldDim,
            color: THEME.gold,
            fontWeight: 700,
            fontSize: 12,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 6
          }}
        >
          <FiDownload size={13} />
          Export CSV Ledger
        </button>
      </div>

      {/* Filter Strip */}
      <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 12, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 11, color: THEME.textMuted }}>Agent:</span>
          <select
            value={filterAgent}
            onChange={(e) => setFilterAgent(e.target.value)}
            style={{
              padding: "4px 8px",
              backgroundColor: THEME.panelSecondary,
              border: `1px solid ${THEME.borderSubtle}`,
              borderRadius: 4,
              color: THEME.textPrimary,
              fontSize: 11
            }}
          >
            <option value="all">All Agents</option>
            <option value="Alpha-India">Alpha-India</option>
            <option value="Positional-Swing">Positional-Swing</option>
            <option value="Crypto Agent">Crypto Agent</option>
            <option value="Forex Agent">Forex Agent</option>
          </select>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 11, color: THEME.textMuted }}>Decision:</span>
          <select
            value={filterDecision}
            onChange={(e) => setFilterDecision(e.target.value)}
            style={{
              padding: "4px 8px",
              backgroundColor: THEME.panelSecondary,
              border: `1px solid ${THEME.borderSubtle}`,
              borderRadius: 4,
              color: THEME.textPrimary,
              fontSize: 11
            }}
          >
            <option value="all">All Decisions</option>
            <option value="APPROVED">Approved Only</option>
            <option value="REJECTED">Rejected Only</option>
          </select>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flex: 1, minWidth: 160 }}>
          <span style={{ fontSize: 11, color: THEME.textMuted }}>Symbol:</span>
          <input
            type="text"
            placeholder="Filter symbol (e.g. RELIANCE)..."
            value={filterSymbol}
            onChange={(e) => setFilterSymbol(e.target.value)}
            style={{
              flex: 1,
              padding: "4px 8px",
              backgroundColor: THEME.panelSecondary,
              border: `1px solid ${THEME.borderSubtle}`,
              borderRadius: 4,
              color: THEME.textPrimary,
              fontSize: 11
            }}
          />
        </div>

        <div style={{ fontSize: 11, color: THEME.textMuted }}>
          Showing <strong>{filtered.length}</strong> of {sampleJournal.length} entries
        </div>
      </div>

      {/* Trade Journal Table */}
      <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 16 }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${THEME.borderSubtle}`, color: THEME.textMuted, textAlign: "left" }}>
                <th style={{ padding: "8px" }}>Journal ID &amp; Time</th>
                <th style={{ padding: "8px" }}>Agent &amp; Strategy</th>
                <th style={{ padding: "8px" }}>Symbol</th>
                <th style={{ padding: "8px" }}>Signal</th>
                <th style={{ padding: "8px" }}>Entry / Exit</th>
                <th style={{ padding: "8px" }}>Paper P&amp;L</th>
                <th style={{ padding: "8px" }}>Risk Decision</th>
                <th style={{ padding: "8px" }}>Provenance SHA-256</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item.id} style={{ borderBottom: `1px solid ${THEME.borderSubtle}` }}>
                  <td style={{ padding: "8px", fontFamily: THEME.fontMono }}>
                    <div style={{ color: THEME.gold, fontWeight: 700 }}>{item.id}</div>
                    <div style={{ fontSize: 9.5, color: THEME.textMuted }}>{item.timestamp}</div>
                  </td>
                  <td style={{ padding: "8px" }}>
                    <div style={{ color: THEME.textPrimary, fontWeight: 600 }}>{item.agent}</div>
                    <div style={{ fontSize: 9.5, color: THEME.textMuted }}>{item.strategy}</div>
                  </td>
                  <td style={{ padding: "8px", fontWeight: 700, color: THEME.textPrimary, fontFamily: THEME.fontMono }}>
                    {item.symbol}
                  </td>
                  <td style={{ padding: "8px" }}>
                    <span
                      style={{
                        fontSize: 9.5,
                        fontWeight: 700,
                        padding: "2px 5px",
                        borderRadius: 3,
                        backgroundColor: item.signal === "BUY" ? THEME.positiveDim : THEME.negativeDim,
                        color: item.signal === "BUY" ? THEME.positive : THEME.negative
                      }}
                    >
                      {item.signal} ({item.quantity})
                    </span>
                  </td>
                  <td style={{ padding: "8px", fontFamily: THEME.fontMono }}>
                    <div style={{ color: THEME.textPrimary }}>₹{item.entry.toLocaleString()}</div>
                    <div style={{ fontSize: 9.5, color: THEME.textMuted }}>Exit: ₹{item.exit > 0 ? item.exit.toLocaleString() : "--"}</div>
                  </td>
                  <td style={{ padding: "8px", fontFamily: THEME.fontMono, fontWeight: 700, color: item.pnl > 0 ? THEME.positive : item.pnl < 0 ? THEME.negative : THEME.textMuted }}>
                    {item.pnl > 0 ? "+" : ""}₹{item.pnl.toLocaleString()}
                  </td>
                  <td style={{ padding: "8px" }}>
                    <span
                      style={{
                        fontSize: 9.5,
                        fontWeight: 700,
                        padding: "2px 6px",
                        borderRadius: 3,
                        backgroundColor: item.decision === "APPROVED" ? THEME.positiveDim : THEME.negativeDim,
                        color: item.decision === "APPROVED" ? THEME.positive : THEME.negative
                      }}
                    >
                      {item.decision}
                    </span>
                  </td>
                  <td style={{ padding: "8px", fontFamily: THEME.fontMono, fontSize: 9.5, color: THEME.textMuted }}>
                    {item.provenanceHash.slice(0, 16)}...
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
