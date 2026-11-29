import React from "react";
import { FiShield, FiAlertTriangle, FiLock, FiCheckCircle, FiPower } from "react-icons/fi";
import { THEME, BADGE_STYLES } from "./tradingTheme";

export default function RiskCommandView({
  riskData = null,
  onToggleKillSwitch,
  killSwitchEngaged = false,
  killSwitchLoading = false
}) {
  const rejectedProposals = [
    {
      id: "veto_102",
      timestamp: "14:12:08",
      agent: "Alpha-India",
      symbol: "NSE:TATAMOTORS",
      proposedRisk: "2.10%",
      ceiling: "1.50%",
      reason: "RISK_LIMIT_EXCEEDED: Proposed risk exceeds 1.5% maximum allowable ceiling per trade"
    },
    {
      id: "veto_101",
      timestamp: "13:45:22",
      agent: "Forex Agent",
      symbol: "FX:EURUSD",
      proposedRisk: "0.85%",
      ceiling: "N/A",
      reason: "OFFSHORE_JURISDICTION_PROHIBITED: FEMA / RBI guidelines prohibit retail & prop offshore FX without IFSC license"
    },
    {
      id: "veto_100",
      timestamp: "12:30:15",
      agent: "Alpha-India",
      symbol: "NSE:RELIANCE",
      proposedRisk: "1.20%",
      ceiling: "1.50%",
      reason: "DUPLICATE_PROPOSAL_SUPPRESSED: Identical active trade proposal already in progress for symbol within same timeframe"
    },
    {
      id: "veto_099",
      timestamp: "11:10:40",
      agent: "Crypto Agent",
      symbol: "BINANCE:DOGEUSDT",
      proposedRisk: "1.80%",
      ceiling: "1.50%",
      reason: "UNSUPPORTED_ASSET: Asset outside whitelist of approved spot pairs (BTC, ETH, SOL)"
    }
  ];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* View Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 800, color: THEME.textPrimary, margin: "0 0 4px 0" }}>
            RiskSentinel Central Governor
          </h1>
          <p style={{ fontSize: 12, color: THEME.textSecondary, margin: 0 }}>
            Automated proposal gating &bull; Exposure limits &bull; Emergency Kill Switch circuit breaker
          </p>
        </div>

        {/* Emergency Kill Switch Button */}
        <button
          onClick={onToggleKillSwitch}
          disabled={killSwitchLoading}
          style={{
            padding: "8px 14px",
            borderRadius: 6,
            border: "none",
            backgroundColor: killSwitchEngaged ? THEME.positive : THEME.negative,
            color: "#fff",
            fontWeight: 800,
            fontSize: 12,
            cursor: killSwitchLoading ? "not-allowed" : "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
            boxShadow: "0 2px 8px rgba(0,0,0,0.3)"
          }}
        >
          <FiPower size={14} />
          {killSwitchLoading
            ? "Toggling Sovereign Gate..."
            : killSwitchEngaged
            ? "DISENGAGE EMERGENCY KILL SWITCH"
            : "ENGAGE EMERGENCY KILL SWITCH"}
        </button>
      </div>

      {/* Kill Switch Banner if Engaged */}
      {killSwitchEngaged && (
        <div style={{ backgroundColor: "rgba(220, 38, 38, 0.2)", border: `1px solid ${THEME.negative}`, borderRadius: 6, padding: 14 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: THEME.negative, fontWeight: 800 }}>
            <FiAlertTriangle size={18} /> EMERGENCY KILL SWITCH ACTIVATED — ALL FLEET PROPOSALS FROZEN
          </div>
          <div style={{ fontSize: 11, color: THEME.textPrimary, marginTop: 4 }}>
            RiskSentinel has locked autonomous execution across all 5 agents. No new orders may be proposed or filled.
          </div>
        </div>
      )}

      {/* 4 Core Risk Policy Parameters Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
        <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 16 }}>
          <div style={{ fontSize: 10.5, color: THEME.textMuted, textTransform: "uppercase" }}>Max Risk Per Trade</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: THEME.gold, fontFamily: THEME.fontMono, marginTop: 4 }}>
            1.50%
          </div>
          <div style={{ fontSize: 10.5, color: THEME.textSecondary, marginTop: 4 }}>
            Hard ceiling on single-order capital risk
          </div>
        </div>

        <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 16 }}>
          <div style={{ fontSize: 10.5, color: THEME.textMuted, textTransform: "uppercase" }}>Daily Loss Circuit Breaker</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: THEME.warning, fontFamily: THEME.fontMono, marginTop: 4 }}>
            2.00%
          </div>
          <div style={{ fontSize: 10.5, color: THEME.textSecondary, marginTop: 4 }}>
            Automated shutdown on daily drawdown
          </div>
        </div>

        <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 16 }}>
          <div style={{ fontSize: 10.5, color: THEME.textMuted, textTransform: "uppercase" }}>Max Portfolio Drawdown</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: THEME.negative, fontFamily: THEME.fontMono, marginTop: 4 }}>
            5.00%
          </div>
          <div style={{ fontSize: 10.5, color: THEME.textSecondary, marginTop: 4 }}>
            Hard floor on cumulative peak-to-trough
          </div>
        </div>

        <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 16 }}>
          <div style={{ fontSize: 10.5, color: THEME.textMuted, textTransform: "uppercase" }}>Duplicate Suppression</div>
          <div style={{ fontSize: 22, fontWeight: 800, color: THEME.positive, fontFamily: THEME.fontMono, marginTop: 4 }}>
            ACTIVE
          </div>
          <div style={{ fontSize: 10.5, color: THEME.textSecondary, marginTop: 4 }}>
            Suppresses overlapping agent orders
          </div>
        </div>
      </div>

      {/* Rejected Trade Proposals Log */}
      <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 16 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 700, color: THEME.textPrimary }}>
              Rejected Trade Proposals &amp; Governance Vetoes
            </div>
            <div style={{ fontSize: 11, color: THEME.textMuted }}>
              Forensic audit log of orders prevented by RiskSentinel policies
            </div>
          </div>
          <span style={{ fontSize: 10, color: THEME.negative, fontWeight: 700 }}>4 Vetoes Recorded</span>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 11.5 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${THEME.borderSubtle}`, color: THEME.textMuted, textAlign: "left" }}>
                <th style={{ padding: "8px 10px" }}>Veto ID &amp; Time</th>
                <th style={{ padding: "8px 10px" }}>Proposing Agent</th>
                <th style={{ padding: "8px 10px" }}>Symbol</th>
                <th style={{ padding: "8px 10px" }}>Proposed Risk</th>
                <th style={{ padding: "8px 10px" }}>Risk Reason &amp; Mitigation Policy</th>
              </tr>
            </thead>
            <tbody>
              {rejectedProposals.map((veto) => (
                <tr key={veto.id} style={{ borderBottom: `1px solid ${THEME.borderSubtle}` }}>
                  <td style={{ padding: "10px", fontFamily: THEME.fontMono }}>
                    <div style={{ color: THEME.negative, fontWeight: 700 }}>{veto.id}</div>
                    <div style={{ fontSize: 9.5, color: THEME.textMuted }}>{veto.timestamp}</div>
                  </td>
                  <td style={{ padding: "10px", color: THEME.textSecondary }}>{veto.agent}</td>
                  <td style={{ padding: "10px", fontWeight: 700, color: THEME.textPrimary, fontFamily: THEME.fontMono }}>
                    {veto.symbol}
                  </td>
                  <td style={{ padding: "10px", fontFamily: THEME.fontMono, color: THEME.warning, fontWeight: 700 }}>
                    {veto.proposedRisk}
                  </td>
                  <td style={{ padding: "10px", color: THEME.textSecondary }}>
                    {veto.reason}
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
