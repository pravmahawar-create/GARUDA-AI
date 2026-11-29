import React from "react";
import {
  FiActivity,
  FiZap,
  FiCpu,
  FiBarChart2,
  FiSliders,
  FiPlay,
  FiBriefcase,
  FiShield,
  FiList,
  FiClock,
  FiServer,
  FiLayers,
  FiLock,
  FiCheckCircle,
  FiChevronLeft,
  FiChevronRight
} from "react-icons/fi";
import { THEME } from "./tradingTheme";

export const NAV_ITEMS = [
  { id: "overview", label: "Overview", icon: FiActivity, badge: "CORE" },
  { id: "trade_assist", label: "Trade Intelligence", icon: FiZap, badge: "ASSIST" },
  { id: "fleet", label: "Agent Command", icon: FiCpu, badge: "5 LIVE" },
  { id: "market_intel", label: "Market Intelligence", icon: FiBarChart2 },
  { id: "strategy_lab", label: "Strategy Lab", icon: FiSliders },
  { id: "paper_trading", label: "Paper Trading", icon: FiPlay, badge: "SAFE" },
  { id: "portfolio", label: "Portfolio", icon: FiBriefcase },
  { id: "risk", label: "Risk Command", icon: FiShield, badge: "GATE" },
  { id: "trade_journal", label: "Trade Journal", icon: FiList },
  { id: "backtesting", label: "Backtesting", icon: FiClock },
  { id: "data_sources", label: "Data Sources", icon: FiServer },
  { id: "workspaces", label: "Client Workspaces", icon: FiLayers },
  { id: "licensing", label: "Licensing", icon: FiLock },
  { id: "system_health", label: "System Health", icon: FiCheckCircle, badge: "100%" }
];

export default function TerminalSidebar({ activeTab, onSelectTab, collapsed, onToggleCollapse }) {
  return (
    <aside
      style={{
        width: collapsed ? 68 : 250,
        backgroundColor: THEME.panelSecondary,
        borderRight: `1px solid ${THEME.borderSubtle}`,
        display: "flex",
        flexDirection: "column",
        transition: "width 0.2s ease",
        zIndex: 40,
        flexShrink: 0
      }}
    >
      {/* Studio Header Brand */}
      <div
        style={{
          padding: collapsed ? "16px 8px" : "18px 20px",
          borderBottom: `1px solid ${THEME.borderSubtle}`,
          display: "flex",
          alignItems: "center",
          justifyContent: collapsed ? "center" : "space-between"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ fontSize: 22 }}>🦅</span>
          {!collapsed && (
            <div>
              <div style={{ fontWeight: 800, fontSize: 14, letterSpacing: "0.5px", color: THEME.textPrimary }}>
                GARUDA <span style={{ color: THEME.gold }}>STUDIO</span>
              </div>
              <div style={{ fontSize: 9.5, color: THEME.textMuted, letterSpacing: "0.4px" }}>
                INSTITUTIONAL QUANT CTP-08
              </div>
            </div>
          )}
        </div>
        <button
          onClick={onToggleCollapse}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          style={{
            background: "transparent",
            border: `1px solid ${THEME.borderSubtle}`,
            color: THEME.textSecondary,
            padding: "4px 6px",
            borderRadius: 4,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center"
          }}
        >
          {collapsed ? <FiChevronRight size={14} /> : <FiChevronLeft size={14} />}
        </button>
      </div>

      {/* Navigation List */}
      <nav style={{ flex: 1, overflowY: "auto", padding: "12px 8px", display: "flex", flexDirection: "column", gap: 3 }}>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            activeTab === item.id ||
            (item.id === "market_intel" && activeTab === "market_monitor") ||
            (item.id === "strategy_lab" && activeTab === "bot_studio") ||
            (item.id === "paper_trading" && activeTab === "auto_execute") ||
            (item.id === "risk" && activeTab === "risk_compliance") ||
            (item.id === "trade_journal" && activeTab === "trade_history") ||
            (item.id === "licensing" && activeTab === "workspace_licensing");

          return (
            <button
              key={item.id}
              data-tab={item.id}
              onClick={() => onSelectTab(item.id)}
              title={item.label}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: collapsed ? "10px 0" : "9px 12px",
                justifyContent: collapsed ? "center" : "flex-start",
                borderRadius: 6,
                border: "none",
                backgroundColor: isActive ? THEME.surfaceElevated : "transparent",
                color: isActive ? THEME.textPrimary : THEME.textSecondary,
                cursor: "pointer",
                textAlign: "left",
                fontSize: 12.5,
                fontWeight: isActive ? 600 : 400,
                borderLeft: isActive ? `3px solid ${THEME.gold}` : "3px solid transparent",
                transition: "all 0.15s ease",
                position: "relative"
              }}
            >
              <Icon size={16} style={{ color: isActive ? THEME.gold : THEME.textSecondary, flexShrink: 0 }} />
              {!collapsed && (
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%" }}>
                  <span>{item.label}</span>
                  {item.badge && (
                    <span
                      style={{
                        fontSize: 9,
                        padding: "2px 6px",
                        borderRadius: 4,
                        fontWeight: 700,
                        backgroundColor: isActive ? THEME.goldDim : "rgba(255,255,255,0.05)",
                        color: isActive ? THEME.gold : THEME.textMuted
                      }}
                    >
                      {item.badge}
                    </span>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </nav>

      {/* Sidebar Footer — Paper Invariant Status */}
      {!collapsed && (
        <div style={{ padding: 14, borderTop: `1px solid ${THEME.borderSubtle}`, backgroundColor: "#0e1115" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", backgroundColor: THEME.positive }}></span>
            <span style={{ fontSize: 10, fontWeight: 700, color: THEME.positive, letterSpacing: "0.4px" }}>
              GOVERNOR: ISOLATED
            </span>
          </div>
          <div style={{ fontSize: 9.5, color: THEME.textMuted, lineHeight: 1.3 }}>
            AQ-004 Core 100% Unreachable &bull; Paper Orders Only &bull; 0 Live Broker Capital
          </div>
        </div>
      )}
    </aside>
  );
}
