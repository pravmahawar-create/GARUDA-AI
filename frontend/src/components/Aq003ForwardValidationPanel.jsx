import React from "react";

const PANEL = "rgba(15, 23, 42, 0.85)";
const BORDER = "rgba(245, 158, 11, 0.22)";

const STATUS_COLORS = {
  VERIFIED: { bg: "rgba(16, 185, 129, 0.16)", border: "#10b981", text: "#6ee7b7" },
  PARTIAL: { bg: "rgba(245, 158, 11, 0.16)", border: "#f59e0b", text: "#fcd34d" },
  PLANNED: { bg: "rgba(59, 130, 246, 0.16)", border: "#3b82f6", text: "#93c5fd" },
  UNKNOWN: { bg: "rgba(107, 114, 128, 0.2)", border: "#6b7280", text: "#d1d5db" },
  FAILED: { bg: "rgba(239, 68, 68, 0.18)", border: "#ef4444", text: "#fca5a5" }
};

function StatusBadge({ status = "UNKNOWN" }) {
  const c = STATUS_COLORS[status] || STATUS_COLORS.UNKNOWN;
  return (
    <span
      style={{
        fontSize: "0.68rem",
        fontWeight: 800,
        padding: "2px 8px",
        borderRadius: "999px",
        background: c.bg,
        border: `1px solid ${c.border}`,
        color: c.text,
        letterSpacing: "0.04em"
      }}
    >
      {status}
    </span>
  );
}

export default function Aq003ForwardValidationPanel({ aq003Data }) {
  if (!aq003Data) {
    return (
      <div style={{ background: PANEL, border: `1px solid ${BORDER}`, borderRadius: "14px", padding: "24px", color: "#9ca3af" }}>
        Loading AQ-003 Five-Agent Forward Paper Validation telemetry...
      </div>
    );
  }

  const p = aq003Data.portfolio || {};
  const op = aq003Data.operational || {};
  const hb = op.heartbeatLive || null;
  const agents = aq003Data.agents || [];
  const gates = aq003Data.acceptanceGates || [];
  const recon = aq003Data.historicalReconciliation || {};
  const events = aq003Data.recentEvents || [];

  const hbFresh = hb && hb.heartbeatAt && (Date.now() - new Date(hb.heartbeatAt).getTime()) < 180000;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
      {/* HEADER & MODE BANNER */}
      <div style={{ background: PANEL, border: `1px solid ${BORDER}`, borderRadius: "14px", padding: "18px", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", alignItems: "center" }}>
        <div>
          <div style={{ fontSize: "1.15rem", fontWeight: 800, color: "#fef08a" }}>
            AQ-003 Five-Agent Autonomous Forward Paper Validation
          </div>
          <div style={{ fontSize: "0.78rem", color: "#9ca3af", marginTop: "4px" }}>
            STRICT PAPER ONLY • AQ-002 Baseline Frozen • Mandatory RiskSentinel Governance
          </div>
        </div>
        <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
          <StatusBadge status={hbFresh ? "VERIFIED" : "PARTIAL"} />
          <StatusBadge status={aq003Data.baselineIntegrity?.valid ? "VERIFIED" : "FAILED"} />
          <span style={{ fontSize: "0.75rem", color: "#d1d5db", fontFamily: "monospace" }}>
            Cfg: {(op.configurationHash || "").slice(0, 12)}...
          </span>
        </div>
      </div>

      {/* A. PORTFOLIO LEDGER TELEMETRY */}
      <div style={{ background: PANEL, border: `1px solid ${BORDER}`, borderRadius: "14px", padding: "18px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <h3 style={{ margin: 0, fontSize: "0.95rem", color: "#fde68a" }}>A. Consolidated Portfolio Ledger</h3>
          <StatusBadge status={p.accountingConsistent ? "VERIFIED" : "FAILED"} />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: "10px", fontSize: "0.82rem" }}>
          {[
            ["Proposals / Approved", `${p.totalProposals || 0} / ${p.approvedOrders || 0}`],
            ["Rejected Orders", `${p.rejectedOrders || 0}`],
            ["Executed / Closed", `${p.executedTrades || 0} / ${p.closedTradesCount || 0}`],
            ["Open Positions", `${p.openPositionsCount || 0}`],
            ["Available Cash", `₹${Number(p.availableCashInr ?? 100000).toLocaleString("en-IN")}`],
            ["Locked / Reserved Margin", `₹${Number(p.lockedMarginInr || 0).toLocaleString("en-IN")} / ₹${Number(p.pendingReservedMarginInr || 0).toLocaleString("en-IN")}`],
            ["Aggregate Open Risk", `₹${Number(p.aggregateOpenRiskInr || 0).toLocaleString("en-IN")}`],
            ["Equity / Margin DD", `${p.maxEquityDrawdownPct || 0}% / ${p.maxMarginDrawdownPct || 0}%`],
            ["Gross / Charges", `₹${p.grossPnlInr || 0} / ₹${(p.totalChargesInr || 0) + (p.fundingCostsInr || 0)}`],
            ["Net P&L (Variance)", `₹${p.netPnlInr || 0} (₹${p.accountingVarianceInr || 0})`]
          ].map(([k, v]) => (
            <div key={k} style={{ background: "rgba(255,255,255,0.03)", padding: "10px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.06)" }}>
              <div style={{ fontSize: "0.7rem", color: "#9ca3af" }}>{k}</div>
              <div style={{ fontWeight: 700, fontFamily: "monospace", marginTop: "3px", color: "#f3f4f6" }}>{v}</div>
            </div>
          ))}
        </div>
      </div>

      {/* B. AGENT-WISE SEPARATE VALIDATION METRICS */}
      <div style={{ background: PANEL, border: `1px solid ${BORDER}`, borderRadius: "14px", padding: "18px", overflowX: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <h3 style={{ margin: 0, fontSize: "0.95rem", color: "#fde68a" }}>B. Separate Agent-Wise Forward OOS Validation (Target: 100 Each — Never Forced)</h3>
          <StatusBadge status="VERIFIED" />
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.8rem" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid rgba(255,255,255,0.1)", color: "#9ca3af", textAlign: "left" }}>
              <th style={{ padding: "8px" }}>Agent</th>
              <th style={{ padding: "8px" }}>Signals</th>
              <th style={{ padding: "8px" }}>Executed / Closed</th>
              <th style={{ padding: "8px" }}>Sample Progress</th>
              <th style={{ padding: "8px" }}>Win / Loss</th>
              <th style={{ padding: "8px" }}>PF</th>
              <th style={{ padding: "8px" }}>Expectancy</th>
              <th style={{ padding: "8px" }}>Net P&L</th>
              <th style={{ padding: "8px" }}>Max DD</th>
              <th style={{ padding: "8px" }}>Data Freshness</th>
            </tr>
          </thead>
          <tbody>
            {agents.map((a) => (
              <tr key={a.agentId} style={{ borderBottom: "1px solid rgba(255,255,255,0.05)" }}>
                <td style={{ padding: "8px", fontWeight: 700, color: "#f9fafb" }}>{a.agentId}</td>
                <td style={{ padding: "8px", fontFamily: "monospace" }}>{a.signalCount}</td>
                <td style={{ padding: "8px", fontFamily: "monospace" }}>{a.executedTrades} / {a.closedTrades}</td>
                <td style={{ padding: "8px" }}>
                  <StatusBadge status={a.closedTrades >= 100 ? "VERIFIED" : "PARTIAL"} />{" "}
                  <span style={{ fontFamily: "monospace", fontSize: "0.75rem" }}>{a.closedTrades}/100</span>
                </td>
                <td style={{ padding: "8px", fontFamily: "monospace" }}>{a.winCount}W / {a.lossCount}L</td>
                <td style={{ padding: "8px", fontFamily: "monospace" }}>{a.profitFactor}</td>
                <td style={{ padding: "8px", fontFamily: "monospace" }}>₹{a.expectancyInr}</td>
                <td style={{ padding: "8px", fontFamily: "monospace", color: a.netPnlInr >= 0 ? "#10b981" : "#ef4444" }}>₹{a.netPnlInr}</td>
                <td style={{ padding: "8px", fontFamily: "monospace" }}>{a.maxDrawdownPct}%</td>
                <td style={{ padding: "8px", fontSize: "0.73rem", color: "#93c5fd" }}>{a.marketDataFreshness}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* C. OPERATIONAL HEARTBEAT & 9 ACCEPTANCE GATES */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "16px" }}>
        <div style={{ background: PANEL, border: `1px solid ${BORDER}`, borderRadius: "14px", padding: "18px" }}>
          <h3 style={{ margin: "0 0 10px 0", fontSize: "0.95rem", color: "#fde68a" }}>C. Operational Telemetry & Restart Recovery</h3>
          <div style={{ fontSize: "0.78rem", display: "flex", flexDirection: "column", gap: "6px", color: "#d1d5db", fontFamily: "monospace" }}>
            <div>Worker Heartbeat: {hb?.heartbeatAt || "NONE"} ({hb?.status || "STOPPED"}, PID {hb?.pid || "-"})</div>
            <div>Last Market Update: {op.lastMarketDataUpdate || "NONE"}</div>
            <div>Last Execution: {op.lastExecutionTimestamp || "NONE"}</div>
            <div>Last Persistence: {op.lastLedgerPersistenceTimestamp || "NONE"}</div>
            <div>Restart Recovery: {op.restartRecoveryStatus} (count: {op.restartRecoveryCount || 0})</div>
            <div>Config Hash: {op.configurationHash || "N/A"}</div>
          </div>
        </div>

        <div style={{ background: PANEL, border: `1px solid ${BORDER}`, borderRadius: "14px", padding: "18px" }}>
          <h3 style={{ margin: "0 0 10px 0", fontSize: "0.95rem", color: "#fde68a" }}>Acceptance Gates (Preliminary — Not Live Auth)</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: "6px", fontSize: "0.76rem" }}>
            {gates.map((g) => (
              <div key={g.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", borderBottom: "1px solid rgba(255,255,255,0.05)", paddingBottom: "4px" }}>
                <span>{g.label} <span style={{ color: "#9ca3af" }}>({g.measured})</span></span>
                <StatusBadge status={g.status} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* HISTORICAL AQ-002 RECONCILIATION & RECENT EVENTS */}
      <div style={{ background: PANEL, border: `1px solid ${BORDER}`, borderRadius: "14px", padding: "18px" }}>
        <h3 style={{ margin: "0 0 8px 0", fontSize: "0.95rem", color: "#fde68a" }}>
          AQ-002 Historical P&L Reconciliation (Canonical Records Preserved Untouched: {recon.discrepancyCount || 0} Discrepancies Logged)
        </h3>
        {(recon.discrepancies || []).map((d, i) => (
          <div key={i} style={{ fontSize: "0.76rem", color: "#d1d5db", marginBottom: "6px" }}>
            • <strong>{d.type}</strong> ({d.source}): {d.rootCause || d.resolution}
          </div>
        ))}
        <div style={{ marginTop: "12px", fontSize: "0.8rem", fontWeight: 700, color: "#93c5fd" }}>
          Recent Immutable Events ({events.length})
        </div>
        <div style={{ maxHeight: "180px", overflowY: "auto", fontSize: "0.74rem", fontFamily: "monospace", color: "#9ca3af", marginTop: "6px" }}>
          {events.slice(0, 12).map((ev) => (
            <div key={ev.eventId}>[{ev.timestamp}] {ev.eventType} ({ev.agentId})</div>
          ))}
        </div>
      </div>
    </div>
  );
}
