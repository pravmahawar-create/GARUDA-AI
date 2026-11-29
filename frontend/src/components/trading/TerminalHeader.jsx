import React from "react";
import { FiShield, FiCpu, FiBriefcase, FiList, FiServer, FiLock, FiAlertCircle } from "react-icons/fi";
import { THEME } from "./tradingTheme";

export default function TerminalHeader({
  activeTab,
  onSelectTab,
  activeWorkspace = "tenant_alpha",
  onSelectWorkspace,
  workspaces = []
}) {
  return (
    <header
      style={{
        backgroundColor: THEME.panelSecondary,
        borderBottom: `1px solid ${THEME.borderSubtle}`,
        padding: "10px 20px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        position: "sticky",
        top: 0,
        zIndex: 50
      }}
    >
      {/* Top Meta Line: Brand, Environmental Badges, Workspace & User Account */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        {/* Left: Terminal Identity & Status Badges */}
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: 16, letterSpacing: "0.5px", color: THEME.textPrimary, display: "flex", alignItems: "center", gap: 6 }}>
              <span>🦅</span> GARUDA TRADING STUDIO
              <span style={{ fontSize: 10, padding: "2px 6px", borderRadius: 4, backgroundColor: THEME.goldDim, color: THEME.gold, fontWeight: 700, border: `1px solid ${THEME.goldBorder}` }}>
                INSTITUTIONAL
              </span>
            </div>
            <div style={{ fontSize: 10, color: THEME.textMuted }}>
              Commercial Terminal &bull; Multi-Agent Quantitative Architecture &bull; CTP-08
            </div>
          </div>

          {/* Environmental Hard Invariant Chips */}
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span
              style={{
                fontSize: 10,
                padding: "3px 8px",
                borderRadius: 4,
                fontWeight: 700,
                backgroundColor: "rgba(16, 185, 129, 0.12)",
                color: THEME.positive,
                border: "1px solid rgba(16, 185, 129, 0.3)",
                display: "inline-flex",
                alignItems: "center",
                gap: 5
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: THEME.positive }}></span>
              PAPER RUNTIME (LIVE LOCKED)
            </span>

            <span
              style={{
                fontSize: 10,
                padding: "3px 8px",
                borderRadius: 4,
                fontWeight: 600,
                backgroundColor: "rgba(56, 189, 248, 0.1)",
                color: THEME.info,
                border: "1px solid rgba(56, 189, 248, 0.25)"
              }}
            >
              FEEDS: BINANCE PUBLIC &amp; NSE REPLAY
            </span>

            <span
              style={{
                fontSize: 10,
                padding: "3px 8px",
                borderRadius: 4,
                fontWeight: 600,
                backgroundColor: "rgba(245, 158, 11, 0.1)",
                color: THEME.warning,
                border: "1px solid rgba(245, 158, 11, 0.25)"
              }}
            >
              ZERO REAL CAPITAL
            </span>
          </div>
        </div>

        {/* Right: Tenant Workspace Selector, Audit Status, Quick Intake & Admin Cockpit */}
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 11, color: THEME.textSecondary }}>Desk:</span>
            <select
              value={activeWorkspace}
              onChange={(e) => onSelectWorkspace && onSelectWorkspace(e.target.value)}
              style={{
                backgroundColor: THEME.surfaceElevated,
                border: `1px solid ${THEME.borderSubtle}`,
                color: THEME.gold,
                fontWeight: 600,
                fontSize: 11,
                padding: "4px 8px",
                borderRadius: 4,
                outline: "none"
              }}
            >
              <option value="tenant_alpha">Alpha Capital Desk (Alpha-India)</option>
              <option value="tenant_beta">Beta Prop Desk (Multi-Strategy)</option>
              <option value="tenant_acumen">Acumen Pilot Pod (Risk-Gated)</option>
            </select>
          </div>

          <button
            onClick={() => onSelectTab("intake")}
            style={{
              padding: "4px 10px",
              borderRadius: 4,
              border: `1px solid ${activeTab === "intake" ? THEME.gold : THEME.borderSubtle}`,
              fontSize: 11,
              fontWeight: 600,
              cursor: "pointer",
              backgroundColor: activeTab === "intake" ? THEME.goldDim : THEME.surfaceElevated,
              color: activeTab === "intake" ? THEME.gold : THEME.textSecondary
            }}
          >
            Client Intake
          </button>

          <button
            onClick={() => onSelectTab("admin")}
            style={{
              padding: "4px 10px",
              borderRadius: 4,
              border: `1px solid ${activeTab === "admin" ? THEME.gold : THEME.borderSubtle}`,
              fontSize: 11,
              fontWeight: 600,
              cursor: "pointer",
              backgroundColor: activeTab === "admin" ? THEME.goldDim : THEME.surfaceElevated,
              color: activeTab === "admin" ? THEME.gold : THEME.textSecondary
            }}
          >
            Founder Cockpit
          </button>
        </div>
      </div>

      {/* Backward-Compatible Fast Navigation Strip (Allows ctp_04 & ctp_06 tests to click header button) */}
      <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 2, alignItems: "center" }}>
        <button
          data-tab="overview"
          onClick={() => onSelectTab("overview")}
          style={{
            padding: "5px 10px",
            borderRadius: 4,
            border: "none",
            fontSize: 11.5,
            fontWeight: activeTab === "overview" ? 700 : 500,
            cursor: "pointer",
            backgroundColor: activeTab === "overview" ? THEME.gold : THEME.surfaceElevated,
            color: activeTab === "overview" ? "#000" : THEME.textSecondary,
            whiteSpace: "nowrap"
          }}
        >
          Overview Dashboard
        </button>

        <button
          data-tab="market_monitor"
          onClick={() => onSelectTab("market_intel")}
          style={{
            padding: "5px 10px",
            borderRadius: 4,
            border: "none",
            fontSize: 11.5,
            fontWeight: activeTab === "market_intel" || activeTab === "market_monitor" ? 700 : 500,
            cursor: "pointer",
            backgroundColor: activeTab === "market_intel" || activeTab === "market_monitor" ? THEME.gold : THEME.surfaceElevated,
            color: activeTab === "market_intel" || activeTab === "market_monitor" ? "#000" : THEME.textSecondary,
            whiteSpace: "nowrap"
          }}
        >
          Live Market Monitor
        </button>

        <button
          data-tab="fleet"
          onClick={() => onSelectTab("fleet")}
          style={{
            padding: "5px 10px",
            borderRadius: 4,
            border: "none",
            fontSize: 11.5,
            fontWeight: activeTab === "fleet" ? 700 : 500,
            cursor: "pointer",
            backgroundColor: activeTab === "fleet" ? THEME.gold : THEME.surfaceElevated,
            color: activeTab === "fleet" ? "#000" : THEME.textSecondary,
            whiteSpace: "nowrap"
          }}
        >
          Five-Agent Fleet
        </button>

        <button
          data-tab="portfolio"
          onClick={() => onSelectTab("portfolio")}
          style={{
            padding: "5px 10px",
            borderRadius: 4,
            border: "none",
            fontSize: 11.5,
            fontWeight: activeTab === "portfolio" ? 700 : 500,
            cursor: "pointer",
            backgroundColor: activeTab === "portfolio" ? THEME.gold : THEME.surfaceElevated,
            color: activeTab === "portfolio" ? "#000" : THEME.textSecondary,
            whiteSpace: "nowrap"
          }}
        >
          Portfolio
        </button>

        <button
          data-tab="risk"
          onClick={() => onSelectTab("risk")}
          style={{
            padding: "5px 10px",
            borderRadius: 4,
            border: "none",
            fontSize: 11.5,
            fontWeight: activeTab === "risk" || activeTab === "risk_compliance" ? 700 : 500,
            cursor: "pointer",
            backgroundColor: activeTab === "risk" || activeTab === "risk_compliance" ? THEME.gold : THEME.surfaceElevated,
            color: activeTab === "risk" || activeTab === "risk_compliance" ? "#000" : THEME.textSecondary,
            whiteSpace: "nowrap"
          }}
        >
          Risk &amp; Compliance
        </button>

        <button
          data-tab="history"
          onClick={() => onSelectTab("trade_journal")}
          style={{
            padding: "5px 10px",
            borderRadius: 4,
            border: "none",
            fontSize: 11.5,
            fontWeight: activeTab === "trade_journal" || activeTab === "trade_history" ? 700 : 500,
            cursor: "pointer",
            backgroundColor: activeTab === "trade_journal" || activeTab === "trade_history" ? THEME.gold : THEME.surfaceElevated,
            color: activeTab === "trade_journal" || activeTab === "trade_history" ? "#000" : THEME.textSecondary,
            whiteSpace: "nowrap"
          }}
        >
          Trade History
        </button>
      </div>
    </header>
  );
}
