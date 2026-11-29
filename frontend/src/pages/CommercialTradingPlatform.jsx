import React, { useState, useEffect } from "react";
import {
  FiShield,
  FiCpu,
  FiActivity,
  FiZap,
  FiServer,
  FiGlobe,
  FiCheckCircle,
  FiAlertTriangle,
  FiLock,
  FiDownload,
  FiClipboard,
  FiLayers,
  FiUserCheck,
  FiFileText,
  FiArrowRight,
  FiRefreshCw,
  FiFilter,
  FiCheck,
  FiPlay,
  FiTrendingUp,
  FiCrosshair,
  FiDollarSign,
  FiSliders,
  FiBarChart2,
  FiBriefcase,
  FiList,
  FiSettings,
  FiPieChart,
  FiClock,
  FiPause,
  FiSquare
} from "react-icons/fi";

import TerminalSidebar from "../components/trading/TerminalSidebar";
import TerminalHeader from "../components/trading/TerminalHeader";
import OverviewView from "../components/trading/OverviewView";
import AgentCommandView from "../components/trading/AgentCommandView";
import MarketIntelView from "../components/trading/MarketIntelView";
import StrategyLabView from "../components/trading/StrategyLabView";
import PaperTradingView from "../components/trading/PaperTradingView";
import PortfolioView from "../components/trading/PortfolioView";
import RiskCommandView from "../components/trading/RiskCommandView";
import TradeJournalView from "../components/trading/TradeJournalView";
import DataSourcesView from "../components/trading/DataSourcesView";
import WorkspacesView from "../components/trading/WorkspacesView";
import LicensingView from "../components/trading/LicensingView";
import SystemHealthView from "../components/trading/SystemHealthView";
import TradeAssistView from "../components/trading/TradeAssistView";
import { THEME } from "../components/trading/tradingTheme";

const API_BASE = "/api/trading";

export default function CommercialTradingPlatform() {
  const [activeTab, setActiveTab] = useState("overview"); // "overview" | "market_monitor" | "fleet" | "bot_studio" | "signal_intel" | "auto_execute" | "portfolio" | "risk_compliance" | "trade_history" | "reports_analytics" | "workspace_licensing" | "settings" | "intake" | "admin"
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [selectedWorkspace, setSelectedWorkspace] = useState("tenant_alpha");
  const [catalogue, setCatalogue] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [submissionReceipt, setSubmissionReceipt] = useState(null);

  // Intake Form State
  const [selectedProduct, setSelectedProduct] = useState("bot_studio");
  const [selectedMarket, setSelectedMarket] = useState("india");
  const [selectedAssetClasses, setSelectedAssetClasses] = useState(["equities"]);
  const [selectedExchange, setSelectedExchange] = useState("NSE");
  const [selectedBroker, setSelectedBroker] = useState("Zerodha");
  const [selectedDeployment, setSelectedDeployment] = useState("saas");
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerOrg, setCustomerOrg] = useState("");
  const [customerCountry, setCustomerCountry] = useState("India");
  const [customerType, setCustomerType] = useState("individual");
  const [strategyDesc, setStrategyDesc] = useState("");
  const [indicators, setIndicators] = useState("EMA Cross, RSI, VWAP");
  const [timeframes, setTimeframes] = useState(["15m", "1h"]);
  const [maxDrawdown, setMaxDrawdown] = useState(5);
  const [dailyStopLoss, setDailyStopLoss] = useState(2);
  const [emergencyStop, setEmergencyStop] = useState(true);
  const [expectedUsers, setExpectedUsers] = useState(1);
  const [consentAccepted, setConsentAccepted] = useState(true);

  // Admin Cockpit State
  const [adminRequests, setAdminRequests] = useState([]);
  const [selectedRequestId, setSelectedRequestId] = useState(null);
  const [selectedRequestData, setSelectedRequestData] = useState(null);
  const [founderKey, setFounderKey] = useState("");
  const [adminFilterProduct, setAdminFilterProduct] = useState("");
  const [adminFilterMarket, setAdminFilterMarket] = useState("");
  const [adminNotes, setAdminNotes] = useState("");
  const [proposalPricing, setProposalPricing] = useState({ setupFee: 125000, recurringFee: 25000 });
  const [auditEvents, setAuditEvents] = useState([]);

  // ── TRACK A: COMMERCIAL TRADING STUDIO STATE ──
  const [studioSubTab, setStudioSubTab] = useState("bot_studio"); // "bot_studio" | "signal_intel" | "auto_execute"
  const [backtestStrategy, setBacktestStrategy] = useState("nifty_momentum_breakout");
  const [backtestCapital, setBacktestCapital] = useState(500000);
  const [backtestDays, setBacktestDays] = useState(30);
  const [backtestResult, setBacktestResult] = useState(null);
  const [backtestRunning, setBacktestRunning] = useState(false);
  const [intelSymbol, setIntelSymbol] = useState("NSE:NIFTY50");
  const [intelFeed, setIntelFeed] = useState(null);
  const [intelLoading, setIntelLoading] = useState(false);
  const [brokerAdapters, setBrokerAdapters] = useState([]);
  const [paperOrderSymbol, setPaperOrderSymbol] = useState("NSE:RELIANCE");
  const [paperOrderDirection, setPaperOrderDirection] = useState("BUY");
  const [paperOrderQty, setPaperOrderQty] = useState(10);
  const [paperOrderReceipt, setPaperOrderReceipt] = useState(null);
  const [paperOrderLoading, setPaperOrderLoading] = useState(false);

  // ── TRACK B: AUTONOMOUS AGENTS WAR ROOM STATE ──
  const [agentRadar, setAgentRadar] = useState(null);
  const [agentCycleLoading, setAgentCycleLoading] = useState(false);
  const [cycleResult, setCycleResult] = useState(null);
  const [killSwitchLoading, setKillSwitchLoading] = useState(false);
  const [killSwitchEngaged, setKillSwitchEngaged] = useState(false);

  // ── CTP-03: FIVE-AGENT FLEET & COMMERCIAL TRADING STUDIO STATE ──
  const [fleetHealth, setFleetHealth] = useState(null);
  const [marketConnectors, setMarketConnectors] = useState([]);
  const [selectedMonitorSymbol, setSelectedMonitorSymbol] = useState("NSE:NIFTY50");
  const [selectedMonitorTf, setSelectedMonitorTf] = useState("15M");
  const [monitorBars, setMonitorBars] = useState([]);
  const [monitorLoading, setMonitorLoading] = useState(false);
  const [portfolioData, setPortfolioData] = useState(null);
  const [tradeHistory, setTradeHistory] = useState([]);
  const [tradeFilterAgent, setTradeFilterAgent] = useState("");
  const [tradeFilterSymbol, setTradeFilterSymbol] = useState("");
  const [riskData, setRiskData] = useState(null);
  const [agentActionLoading, setAgentActionLoading] = useState(null);
  const [daemonRunning, setDaemonRunning] = useState(false);
  const [daemonLoading, setDaemonLoading] = useState(false);
  const [pollInterval, setPollInterval] = useState(15);
  const [enforceMarketHours, setEnforceMarketHours] = useState(false);

  const fetchFleetHealth = async () => {
    try {
      const res = await fetch(`${API_BASE}/agents/fleet/status`);
      const data = await res.json();
      if (data.success) {
        setFleetHealth(data.fleetHealth);
        setMarketConnectors(data.connectors || []);
        setDaemonRunning(data.fleetHealth?.daemonRunning || false);
      }
    } catch (e) {
      console.warn("Fleet health fetch error:", e);
    }
  };

  const fetchMonitorBars = async (sym = selectedMonitorSymbol, tf = selectedMonitorTf) => {
    setMonitorLoading(true);
    try {
      const res = await fetch(`${API_BASE}/market-data/bars?symbol=${encodeURIComponent(sym)}&timeframe=${tf}&count=20`);
      const data = await res.json();
      if (data.success && data.bars) {
        setMonitorBars(data.bars);
      }
    } catch (e) {
      console.warn("Monitor bars error:", e);
    } finally {
      setMonitorLoading(false);
    }
  };

  const fetchPortfolioData = async () => {
    try {
      const res = await fetch(`${API_BASE}/portfolio`);
      const data = await res.json();
      if (data.success && data.summary) {
        setPortfolioData(data.summary);
      }
    } catch (e) {
      console.warn("Portfolio fetch error:", e);
    }
  };

  const fetchTradeHistoryData = async () => {
    try {
      let url = `${API_BASE}/trade-history`;
      const q = [];
      if (tradeFilterAgent) q.push(`agent=${encodeURIComponent(tradeFilterAgent)}`);
      if (tradeFilterSymbol) q.push(`symbol=${encodeURIComponent(tradeFilterSymbol)}`);
      if (q.length) url += `?${q.join("&")}`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.success) {
        setTradeHistory(data.trades || []);
      }
    } catch (e) {
      console.warn("Trade history fetch error:", e);
    }
  };

  const fetchRiskData = async () => {
    try {
      const res = await fetch(`${API_BASE}/risk-sentinel/status`);
      const data = await res.json();
      if (data.success) {
        setRiskData(data);
        if (data.killSwitchEngaged !== undefined) {
          setKillSwitchEngaged(data.killSwitchEngaged);
        }
      }
    } catch (e) {
      console.warn("Risk status fetch error:", e);
    }
  };

  const controlAgentAction = async (agentId, action) => {
    setAgentActionLoading(agentId + "_" + action);
    try {
      const res = await fetch(`${API_BASE}/agents/${agentId}/control`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action })
      });
      const data = await res.json();
      if (data.success) {
        await fetchFleetHealth();
        await fetchAgentRadar();
      } else {
        alert(`Agent control error: ${data.error}`);
      }
    } catch (e) {
      alert(`Agent control network error: ${e.message}`);
    } finally {
      setAgentActionLoading(null);
    }
  };

  const toggleDaemonAction = async () => {
    setDaemonLoading(true);
    try {
      const res = await fetch(`${API_BASE}/agents/fleet/daemon`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ start: !daemonRunning, intervalMs: pollInterval * 1000, enforceSessionHours: enforceMarketHours })
      });
      const data = await res.json();
      if (data.success) {
        setDaemonRunning(data.daemonStarted === true || data.daemonRunning === true);
        await fetchFleetHealth();
      }
    } catch (e) {
      alert(`Daemon toggle error: ${e.message}`);
    } finally {
      setDaemonLoading(false);
    }
  };

  // Fetch initial data on load
  useEffect(() => {
    fetchCatalogue();
    fetchAdapters();
    fetchSignalIntel("NSE:NIFTY50");
    fetchAgentRadar();
    fetchFleetHealth();
    fetchPortfolioData();
    fetchTradeHistoryData();
    fetchRiskData();
    fetchMonitorBars("NSE:NIFTY50", "15M");
  }, []);

  const [backtestError, setBacktestError] = useState(null);

  const runBacktest = async (params = {}) => {
    setBacktestRunning(true);
    setBacktestResult(null);
    setBacktestError(null);
    try {
      const strat = params?.strategyId || backtestStrategy;
      const cap = Number(params?.capital || backtestCapital);
      const dy = Number(params?.days || backtestDays);
      const atr = Number(params?.atrMultiplier || 2.0);
      const rr = params?.rrRatio || "1:2.5";

      const res = await fetch(`${API_BASE}/bot-studio/backtest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          strategyId: strat,
          initialCapital: cap,
          days: dy,
          atrMultiplier: atr,
          rrRatio: rr,
          tenantId: selectedWorkspace,
          runWalkForward: true
        })
      });
      const data = await res.json();
      if (data.success) {
        setBacktestResult(data);
      } else {
        setBacktestError(data.error || "Execution failed on server");
      }
    } catch (e) {
      setBacktestError(e.message || "Network error during backtest");
    } finally {
      setBacktestRunning(false);
    }
  };

  const fetchSignalIntel = async (sym) => {
    const s = sym || intelSymbol;
    setIntelLoading(true);
    try {
      const res = await fetch(`${API_BASE}/signal-intel/feed?symbol=${encodeURIComponent(s)}`);
      const data = await res.json();
      if (data.success) {
        setIntelFeed(data.feed);
      }
    } catch (e) {
      console.warn("Signal intel fetch error:", e);
    } finally {
      setIntelLoading(false);
    }
  };

  const fetchAdapters = async () => {
    try {
      const res = await fetch(`${API_BASE}/auto-execute/adapters`);
      const data = await res.json();
      if (data.success) {
        setBrokerAdapters(data.adapters);
      }
    } catch (e) {
      console.warn("Broker adapters fetch error:", e);
    }
  };

  const handlePaperOrder = async (e) => {
    e.preventDefault();
    setPaperOrderLoading(true);
    setPaperOrderReceipt(null);
    try {
      const res = await fetch(`${API_BASE}/auto-execute/order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          broker: "zerodha",
          symbol: paperOrderSymbol,
          orderType: "MARKET",
          direction: paperOrderDirection,
          quantity: Number(paperOrderQty)
        })
      });
      const data = await res.json();
      if (data.success) {
        setPaperOrderReceipt(data);
      } else {
        alert(`Paper execution error: ${data.error}`);
      }
    } catch (e) {
      alert(`Order error: ${e.message}`);
    } finally {
      setPaperOrderLoading(false);
    }
  };

  const fetchAgentRadar = async () => {
    try {
      const res = await fetch(`${API_BASE}/agents/radar`);
      const data = await res.json();
      if (data.success) {
        setAgentRadar(data.data);
        setKillSwitchEngaged(data.data?.riskSentinel?.killSwitchEngaged || false);
      }
    } catch (e) {
      console.warn("Agent radar error:", e);
    }
  };

  const runAgentCycle = async () => {
    setAgentCycleLoading(true);
    setCycleResult(null);
    try {
      const res = await fetch(`${API_BASE}/agents/run-cycle`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientJurisdiction: "IN" })
      });
      const data = await res.json();
      if (data.success) {
        setCycleResult(data);
        fetchAgentRadar();
      } else {
        alert(`Cycle error: ${data.error}`);
      }
    } catch (e) {
      alert(`Cycle failed: ${e.message}`);
    } finally {
      setAgentCycleLoading(false);
    }
  };

  const toggleEmergencyKillSwitch = async () => {
    setKillSwitchLoading(true);
    try {
      const nextState = !killSwitchEngaged;
      const res = await fetch(`${API_BASE}/risk-sentinel/kill-switch`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-founder-key": founderKey
        },
        body: JSON.stringify({
          engage: nextState,
          reason: nextState ? "Founder manual risk halt" : "Founder resumed operations"
        })
      });
      const data = await res.json();
      if (data.success) {
        setKillSwitchEngaged(nextState);
        alert(`RiskSentinel Kill Switch ${nextState ? "ENGAGED 🛑" : "DISENGAGED 🟢"}`);
        fetchAgentRadar();
      } else {
        alert(`Kill Switch toggle error: ${data.error}`);
      }
    } catch (e) {
      alert(`Kill switch error: ${e.message}`);
    } finally {
      setKillSwitchLoading(false);
    }
  };

  const fetchCatalogue = async () => {
    try {
      const res = await fetch(`${API_BASE}/catalogue`);
      const data = await res.json();
      if (data.success) {
        setCatalogue(data);
      }
    } catch (err) {
      console.warn("Failed to load trading catalogue:", err);
    }
  };

  const handleAssetToggle = (assetId) => {
    setSelectedAssetClasses((prev) =>
      prev.includes(assetId) ? prev.filter((a) => a !== assetId) : [...prev, assetId]
    );
  };

  const handleTimeframeToggle = (tf) => {
    setTimeframes((prev) =>
      prev.includes(tf) ? prev.filter((t) => t !== tf) : [...prev, tf]
    );
  };

  const handleSubmitIntake = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSubmissionReceipt(null);

    try {
      const payload = {
        customer: {
          name: customerName,
          email: customerEmail,
          organization: customerOrg || "Independent Trader",
          country: customerCountry,
          customerType
        },
        productType: selectedProduct,
        market: selectedMarket,
        assetClasses: selectedAssetClasses,
        exchange: selectedExchange,
        broker: selectedBroker,
        deploymentMode: selectedDeployment,
        jurisdiction: customerCountry,
        requirements: {
          strategyDescription: strategyDesc,
          rulesAndIndicators: indicators.split(",").map((s) => s.trim()).filter(Boolean),
          timeframes,
          riskControls: {
            maxDrawdownPct: Number(maxDrawdown),
            dailyStopLossPct: Number(dailyStopLoss),
            emergencyKillSwitch: emergencyStop
          },
          backtestingRequired: true,
          paperTradingRequired: true
        },
        deploymentPreferences: {
          hostingMode: selectedDeployment,
          preferredEnvironment: selectedDeployment === "saas" ? "garuda_cloud" : "on_premise",
          expectedUsers: Number(expectedUsers)
        }
      };

      const res = await fetch(`${API_BASE}/intake`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Intake submission failed");
      }

      setSubmissionReceipt(json.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Fetch admin requests
  const fetchAdminRequests = async () => {
    setLoading(true);
    try {
      const queryParams = new URLSearchParams();
      if (adminFilterProduct) queryParams.append("productType", adminFilterProduct);
      if (adminFilterMarket) queryParams.append("market", adminFilterMarket);

      const headers = {};
      if (founderKey) headers["x-founder-key"] = founderKey;

      const res = await fetch(`${API_BASE}/requests?${queryParams.toString()}`, { headers });
      const json = await res.json();
      if (json.success) {
        setAdminRequests(json.data);
      }
    } catch (err) {
      console.warn("Failed to load requests:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectAdminRequest = async (reqId) => {
    setSelectedRequestId(reqId);
    setLoading(true);
    try {
      const headers = {};
      if (founderKey) headers["x-founder-key"] = founderKey;

      const res = await fetch(`${API_BASE}/requests/${reqId}`, { headers });
      const json = await res.json();
      if (json.success) {
        setSelectedRequestData(json.data);
      }
    } catch (err) {
      console.warn("Failed to inspect request:", err);
    } finally {
      setLoading(false);
    }
  };

  const handleMarkFeasibility = async (status) => {
    if (!selectedRequestId) return;
    try {
      const res = await fetch(`${API_BASE}/requests/${selectedRequestId}/feasibility`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-founder-key": founderKey
        },
        body: JSON.stringify({ feasibilityStatus: status, notes: adminNotes })
      });
      const json = await res.json();
      if (json.success) {
        alert(`Feasibility marked: ${status}`);
        handleSelectAdminRequest(selectedRequestId);
        fetchAdminRequests();
      } else {
        alert(`Error: ${json.error}`);
      }
    } catch (e) {
      alert(e.message);
    }
  };

  const handleDraftProposal = async () => {
    if (!selectedRequestId) return;
    try {
      const res = await fetch(`${API_BASE}/requests/${selectedRequestId}/proposal`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-founder-key": founderKey
        },
        body: JSON.stringify({
          pricing: proposalPricing,
          scope: `Commercial development and deployment of ${selectedRequestData.request.productType} runtime.`
        })
      });
      const json = await res.json();
      if (json.success) {
        alert("Proposal draft generated!");
        handleSelectAdminRequest(selectedRequestId);
        fetchAdminRequests();
      } else {
        alert(`Error: ${json.error}`);
      }
    } catch (e) {
      alert(e.message);
    }
  };

  const handleApproveProposal = async (proposalId) => {
    try {
      const res = await fetch(`${API_BASE}/proposals/${proposalId}/approve`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-founder-key": founderKey
        },
        body: JSON.stringify({ founderNotes: adminNotes || "Approved by Founder Praveen Mahawar." })
      });
      const json = await res.json();
      if (json.success) {
        alert("🎉 Proposal approved by Founder! Workflow advanced to APPROVED_FOR_CONTRACT.");
        handleSelectAdminRequest(selectedRequestId);
        fetchAdminRequests();
      } else {
        alert(`Approval Error: ${json.error}`);
      }
    } catch (e) {
      alert(e.message);
    }
  };

  const handleExportJson = async (reqId) => {
    try {
      const headers = {};
      if (founderKey) headers["x-founder-key"] = founderKey;
      const res = await fetch(`${API_BASE}/requests/${reqId}/export`, { headers });
      const json = await res.json();
      if (json.success) {
        const blob = new Blob([JSON.stringify(json.exportRecord, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `GARUDA_CTP01_REQUIREMENTS_${reqId}.json`;
        a.click();
      } else {
        alert(`Export failed: ${json.error}`);
      }
    } catch (e) {
      alert(e.message);
    }
  };

  const fetchAuditEvents = async () => {
    try {
      const headers = {};
      if (founderKey) headers["x-founder-key"] = founderKey;
      const res = await fetch(`${API_BASE}/audit-events`, { headers });
      const json = await res.json();
      if (json.success) {
        setAuditEvents(json.data);
      }
    } catch (e) {
      console.warn("Failed to fetch audit events:", e);
    }
  };


  const handleSelectTab = (tabId) => {
    setActiveTab(tabId);
    if (tabId === "market_monitor" || tabId === "market_intel") fetchMonitorBars(selectedMonitorSymbol, selectedMonitorTf);
    if (tabId === "portfolio") fetchPortfolioData();
    if (tabId === "trade_history" || tabId === "trade_journal") fetchTradeHistoryData();
    if (tabId === "risk_compliance" || tabId === "risk") fetchRiskData();
    if (tabId === "fleet" || tabId === "overview") fetchFleetHealth();
    if (tabId === "admin") {
      fetchAdminRequests();
      fetchAuditEvents();
    }
  };

  const handleSelectSymbol = (sym) => {
    setSelectedMonitorSymbol(sym);
    fetchMonitorBars(sym, selectedMonitorTf);
  };

  const handleSelectTf = (tf) => {
    setSelectedMonitorTf(tf);
    fetchMonitorBars(selectedMonitorSymbol, tf);
  };

  const submitPaperOrder = async (orderPayload) => {
    setPaperOrderLoading(true);
    setPaperOrderReceipt(null);
    try {
      const res = await fetch(`${API_BASE}/auto-execute/order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(orderPayload)
      });
      const data = await res.json();
      if (data.success) {
        setPaperOrderReceipt(data.receipt || data);
        await fetchPortfolioData();
        await fetchTradeHistoryData();
      } else {
        alert(`Paper order error: ${data.error}`);
      }
    } catch (e) {
      alert(`Paper order failed: ${e.message}`);
    } finally {
      setPaperOrderLoading(false);
    }
  };

  return (
    <div style={{ display: "flex", minHeight: "100vh", backgroundColor: THEME.bgMain, color: THEME.textPrimary, fontFamily: THEME.fontSans }}>
      {/* 🦅 Institutional Left Terminal Sidebar (13 Navigation Destinations) */}
      <TerminalSidebar
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
      />

      {/* Main Studio Shell */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, overflowX: "hidden" }}>
        {/* Top Institutional Header Shell */}
        <TerminalHeader
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          activeWorkspace={selectedWorkspace}
          onSelectWorkspace={setSelectedWorkspace}
        />

        {/* Dynamic Studio Workspace Views */}
        <main style={{ flex: 1, padding: "20px 24px", overflowY: "auto", maxWidth: 1440, width: "100%", margin: "0 auto" }}>
          {/* TAB 1: OVERVIEW DASHBOARD */}
          {activeTab === "overview" && (
            <OverviewView
              portfolioData={portfolioData}
              fleetHealth={fleetHealth}
              riskData={riskData}
              tradeHistory={tradeHistory}
              onNavigateTab={handleSelectTab}
            />
          )}

          {/* TAB 1.5: TRADE INTELLIGENCE & EXECUTION ASSIST */}
          {activeTab === "trade_assist" && (
            <TradeAssistView apiBase={API_BASE} />
          )}

          {/* TAB 2: FIVE-AGENT COMMAND CENTER */}
          {(activeTab === "fleet" || activeTab === "agents") && (
            <AgentCommandView
              fleetHealth={fleetHealth}
              onControlAgent={controlAgentAction}
              onRunCycle={runAgentCycle}
              onToggleDaemon={toggleDaemonAction}
              daemonRunning={daemonRunning}
              cycleLoading={agentCycleLoading}
              actionLoading={agentActionLoading}
            />
          )}

          {/* TAB 3: MARKET INTELLIGENCE & MONITOR */}
          {(activeTab === "market_intel" || activeTab === "market_monitor") && (
            <MarketIntelView
              monitorBars={monitorBars}
              marketConnectors={marketConnectors}
              selectedSymbol={selectedMonitorSymbol}
              selectedTf={selectedMonitorTf}
              onSelectSymbol={handleSelectSymbol}
              onSelectTf={handleSelectTf}
              onRefresh={() => fetchMonitorBars(selectedMonitorSymbol, selectedMonitorTf)}
              loading={monitorLoading}
            />
          )}

          {/* TAB 4: STRATEGY LAB */}
          {(activeTab === "strategy_lab" || activeTab === "bot_studio") && (
            <StrategyLabView
              onRunBacktest={runBacktest}
              backtestResult={backtestResult}
              running={backtestRunning}
              backtestError={backtestError}
            />
          )}

          {/* TAB 5: PAPER TRADING TERMINAL */}
          {(activeTab === "paper_trading" || activeTab === "auto_execute") && (
            <PaperTradingView
              proposals={cycleResult?.opportunities || []}
              onSubmitPaperOrder={submitPaperOrder}
              orderLoading={paperOrderLoading}
              orderReceipt={paperOrderReceipt}
            />
          )}

          {/* TAB 6: PORTFOLIO */}
          {activeTab === "portfolio" && (
            <PortfolioView portfolioData={portfolioData} />
          )}

          {/* TAB 7: RISK COMMAND */}
          {(activeTab === "risk" || activeTab === "risk_compliance") && (
            <RiskCommandView
              riskData={riskData}
              onToggleKillSwitch={toggleEmergencyKillSwitch}
              killSwitchEngaged={killSwitchEngaged}
              killSwitchLoading={killSwitchLoading}
            />
          )}

          {/* TAB 8: TRADE JOURNAL & FORENSIC AUDIT */}
          {(activeTab === "trade_journal" || activeTab === "trade_history") && (
            <TradeJournalView trades={tradeHistory} />
          )}

          {/* TAB 9: BACKTESTING ENGINE */}
          {activeTab === "backtesting" && (
            <StrategyLabView
              onRunBacktest={runBacktest}
              backtestResult={backtestResult}
              running={backtestRunning}
            />
          )}

          {/* TAB 10: DATA SOURCES & PROVIDERS */}
          {activeTab === "data_sources" && (
            <DataSourcesView />
          )}

          {/* TAB 11: CLIENT WORKSPACES */}
          {activeTab === "workspaces" && (
            <WorkspacesView />
          )}

          {/* TAB 12: LICENSING & DIGITAL SOVEREIGNTY */}
          {(activeTab === "licensing" || activeTab === "workspace_licensing") && (
            <LicensingView />
          )}

          {/* TAB 13: SYSTEM HEALTH & TELEMETRY */}
          {activeTab === "system_health" && (
            <SystemHealthView />
          )}

          {/* PRESERVED: CLIENT INTAKE & DISCOVERY FORM */}
          
        {/* ─── TAB 1: CLIENT INTAKE & DISCOVERY ─── */}
        {activeTab === "intake" && (
          <div>
            {/* Header Hero */}
            <div style={{ textAlign: "center", marginBottom: 36 }}>
              <h1 style={{ fontSize: 32, fontWeight: 800, margin: "0 0 8px 0", color: "#f8fafc" }}>
                Commercial Trading Platform &mdash; Client Intake
              </h1>
              <p style={{ fontSize: 15, color: "#94a3b8", maxWidth: 700, margin: "0 auto" }}>
                Enterprise strategy development, quantitative market intelligence, and institutional order automation architecture for India and Global jurisdictions.
              </p>
            </div>

            {/* Product Vertical Selector */}
            <div style={{ marginBottom: 32 }}>
              <label style={{ display: "block", fontSize: 14, fontWeight: 700, color: "#cbd5e1", marginBottom: 12 }}>
                1. SELECT PRODUCT VERTICAL
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 16 }}>
                {/* Bot Studio */}
                <div
                  onClick={() => setSelectedProduct("bot_studio")}
                  style={{
                    backgroundColor: selectedProduct === "bot_studio" ? "#1e293b" : "#0f172a",
                    border: `2px solid ${selectedProduct === "bot_studio" ? "#38bdf8" : "#1e293b"}`,
                    borderRadius: 8,
                    padding: 20,
                    cursor: "pointer",
                    transition: "all 0.2s ease"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                    <FiCpu style={{ color: "#38bdf8", fontSize: 22 }} />
                    <span style={{ fontWeight: 800, fontSize: 17, color: "#f8fafc" }}>GARUDA Bot Studio</span>
                  </div>
                  <p style={{ fontSize: 13, color: "#94a3b8", marginBottom: 12 }}>
                    Custom strategy rules, indicator systems, historical backtesting, paper simulation & risk bounds.
                  </p>
                  <span style={{ fontSize: 11, backgroundColor: "#0284c7", color: "#f0f9ff", padding: "3px 8px", borderRadius: 4, fontWeight: 600 }}>
                    Software & Tooling
                  </span>
                </div>

                {/* Signal Intelligence */}
                <div
                  onClick={() => setSelectedProduct("signal_intelligence")}
                  style={{
                    backgroundColor: selectedProduct === "signal_intelligence" ? "#1e293b" : "#0f172a",
                    border: `2px solid ${selectedProduct === "signal_intelligence" ? "#38bdf8" : "#1e293b"}`,
                    borderRadius: 8,
                    padding: 20,
                    cursor: "pointer",
                    transition: "all 0.2s ease"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                    <FiActivity style={{ color: "#a855f7", fontSize: 22 }} />
                    <span style={{ fontWeight: 800, fontSize: 17, color: "#f8fafc" }}>GARUDA Signal Intelligence</span>
                  </div>
                  <p style={{ fontSize: 13, color: "#94a3b8", marginBottom: 12 }}>
                    Systematic market telemetry, multi-timeframe analytics & algorithmic research signal delivery.
                  </p>
                  <span style={{ fontSize: 11, backgroundColor: "#9333ea", color: "#faf5ff", padding: "3px 8px", borderRadius: 4, fontWeight: 600 }}>
                    Research & Telemetry
                  </span>
                </div>

                {/* Auto Execute */}
                <div
                  onClick={() => setSelectedProduct("auto_execute")}
                  style={{
                    backgroundColor: selectedProduct === "auto_execute" ? "#1e293b" : "#0f172a",
                    border: `2px solid ${selectedProduct === "auto_execute" ? "#38bdf8" : "#1e293b"}`,
                    borderRadius: 8,
                    padding: 20,
                    cursor: "pointer",
                    transition: "all 0.2s ease"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                    <FiZap style={{ color: "#f59e0b", fontSize: 22 }} />
                    <span style={{ fontWeight: 800, fontSize: 17, color: "#f8fafc" }}>GARUDA Auto Execute</span>
                  </div>
                  <p style={{ fontSize: 13, color: "#94a3b8", marginBottom: 12 }}>
                    Institutional order routing harness & emergency stop gates. (Live execution disabled in CTP-01).
                  </p>
                  <span style={{ fontSize: 11, backgroundColor: "#d97706", color: "#fffbeb", padding: "3px 8px", borderRadius: 4, fontWeight: 600 }}>
                    Paper-Gated Harness
                  </span>
                </div>
              </div>
            </div>

            {/* Submission Form */}
            <form onSubmit={handleSubmitIntake} style={{ backgroundColor: "#0f172a", borderRadius: 8, border: "1px solid #1e293b", padding: 28 }}>
              {/* Market & Delivery Selection */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 20, marginBottom: 24 }}>
                <div>
                  <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#cbd5e1", marginBottom: 6 }}>
                    Market Jurisdiction:
                  </label>
                  <select
                    value={selectedMarket}
                    onChange={(e) => {
                      setSelectedMarket(e.target.value);
                      if (e.target.value === "india") {
                        setSelectedExchange("NSE");
                        setSelectedBroker("Zerodha");
                        setSelectedAssetClasses(["equities"]);
                      } else {
                        setSelectedExchange("NASDAQ");
                        setSelectedBroker("Interactive Brokers");
                        setSelectedAssetClasses(["international_equities"]);
                      }
                    }}
                    style={{ width: "100%", padding: 10, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                  >
                    <option value="india">India (NSE / BSE / MCX)</option>
                    <option value="international">International / Global Markets</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#cbd5e1", marginBottom: 6 }}>
                    Delivery Architecture:
                  </label>
                  <select
                    value={selectedDeployment}
                    onChange={(e) => setSelectedDeployment(e.target.value)}
                    style={{ width: "100%", padding: 10, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                  >
                    <option value="saas">SaaS (GARUDA-Hosted & Managed Cloud)</option>
                    <option value="client_hosted">Client-Hosted (Licensed Software / Self-Managed)</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#cbd5e1", marginBottom: 6 }}>
                    Primary Exchange / Venue:
                  </label>
                  <input
                    type="text"
                    value={selectedExchange}
                    onChange={(e) => setSelectedExchange(e.target.value)}
                    placeholder="e.g. NSE, BSE, NASDAQ, CME, BINANCE"
                    style={{ width: "100%", padding: 10, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                    required
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#cbd5e1", marginBottom: 6 }}>
                    Broker / API Gateway:
                  </label>
                  <input
                    type="text"
                    value={selectedBroker}
                    onChange={(e) => setSelectedBroker(e.target.value)}
                    placeholder="e.g. Zerodha, AngelOne, Interactive Brokers"
                    style={{ width: "100%", padding: 10, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                    required
                  />
                </div>
              </div>

              {/* Asset Classes Selection */}
              <div style={{ marginBottom: 24 }}>
                <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#cbd5e1", marginBottom: 8 }}>
                  Target Asset Classes:
                </label>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                  {[
                    { id: "equities", label: "Equities / Cash Market" },
                    { id: "derivatives", label: "Exchange-Traded Derivatives (F&O)" },
                    { id: "permitted_etfs", label: "Permitted ETFs / Index Funds" },
                    { id: "international_equities", label: "International Equities" },
                    { id: "regulated_derivatives", label: "Global Regulated Futures" },
                    { id: "crypto_spot", label: "Crypto Spot" },
                    { id: "crypto_derivatives", label: "Crypto Derivatives (Subject to Law)" },
                    { id: "forex_metals", label: "Forex & Precious Metals" }
                  ].map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => handleAssetToggle(asset.id)}
                      style={{
                        padding: "6px 12px",
                        borderRadius: 6,
                        border: "1px solid #334155",
                        backgroundColor: selectedAssetClasses.includes(asset.id) ? "#0284c7" : "#1e293b",
                        color: selectedAssetClasses.includes(asset.id) ? "#ffffff" : "#94a3b8",
                        cursor: "pointer",
                        fontSize: 12,
                        fontWeight: 600
                      }}
                    >
                      {selectedAssetClasses.includes(asset.id) && <FiCheck style={{ marginRight: 4 }} />}
                      {asset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Technical Strategy Requirements */}
              <div style={{ marginBottom: 24 }}>
                <label style={{ display: "block", fontSize: 13, fontWeight: 700, color: "#cbd5e1", marginBottom: 6 }}>
                  Technical Strategy Overview / Rules:
                </label>
                <textarea
                  rows={3}
                  value={strategyDesc}
                  onChange={(e) => setStrategyDesc(e.target.value)}
                  placeholder="Describe strategy logic, signal triggers, regime filters, entry/exit criteria..."
                  style={{ width: "100%", padding: 10, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                />
              </div>

              {/* Indicators & Risk Bounds */}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16, marginBottom: 24 }}>
                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#cbd5e1", marginBottom: 6 }}>
                    Indicators / Rules (comma-separated):
                  </label>
                  <input
                    type="text"
                    value={indicators}
                    onChange={(e) => setIndicators(e.target.value)}
                    style={{ width: "100%", padding: 8, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#cbd5e1", marginBottom: 6 }}>
                    Max Strategy Drawdown (%):
                  </label>
                  <input
                    type="number"
                    value={maxDrawdown}
                    onChange={(e) => setMaxDrawdown(e.target.value)}
                    style={{ width: "100%", padding: 8, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                  />
                </div>

                <div>
                  <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#cbd5e1", marginBottom: 6 }}>
                    Daily Stop-Loss Cap (%):
                  </label>
                  <input
                    type="number"
                    value={dailyStopLoss}
                    onChange={(e) => setDailyStopLoss(e.target.value)}
                    style={{ width: "100%", padding: 8, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                  />
                </div>

                <div style={{ display: "flex", alignItems: "center", gap: 8, paddingTop: 20 }}>
                  <input
                    type="checkbox"
                    id="killSwitch"
                    checked={emergencyStop}
                    onChange={(e) => setEmergencyStop(e.target.checked)}
                  />
                  <label htmlFor="killSwitch" style={{ fontSize: 12, color: "#f8fafc" }}>
                    Enable Automated Kill-Switch Guard
                  </label>
                </div>
              </div>

              {/* Customer Contact & Jurisdiction Information */}
              <div style={{ borderTop: "1px solid #1e293b", paddingTop: 20, marginBottom: 20 }}>
                <h3 style={{ fontSize: 15, fontWeight: 700, color: "#f8fafc", margin: "0 0 16px 0" }}>
                  Customer & Organization Profile
                </h3>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 16 }}>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "#cbd5e1", marginBottom: 4 }}>Full Name *</label>
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      required
                      placeholder="e.g. Ramesh Sharma"
                      style={{ width: "100%", padding: 8, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "#cbd5e1", marginBottom: 4 }}>Business Email *</label>
                    <input
                      type="email"
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      required
                      placeholder="e.g. ramesh@fintech.com"
                      style={{ width: "100%", padding: 8, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "#cbd5e1", marginBottom: 4 }}>Country / Jurisdiction *</label>
                    <input
                      type="text"
                      value={customerCountry}
                      onChange={(e) => setCustomerCountry(e.target.value)}
                      required
                      placeholder="e.g. India, United States, UAE"
                      style={{ width: "100%", padding: 8, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "#cbd5e1", marginBottom: 4 }}>Organization / Entity</label>
                    <input
                      type="text"
                      value={customerOrg}
                      onChange={(e) => setCustomerOrg(e.target.value)}
                      placeholder="e.g. Apex Alpha Fund"
                      style={{ width: "100%", padding: 8, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                    />
                  </div>
                  <div>
                    <label style={{ display: "block", fontSize: 12, color: "#cbd5e1", marginBottom: 4 }}>Customer Type</label>
                    <select
                      value={customerType}
                      onChange={(e) => setCustomerType(e.target.value)}
                      style={{ width: "100%", padding: 8, borderRadius: 6, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc" }}
                    >
                      <option value="individual">Individual Prop Trader</option>
                      <option value="prop_firm">Prop Trading Desk</option>
                      <option value="fund">Hedge Fund / Family Office</option>
                      <option value="broker_fintech">Fintech Broker / Platform</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Legal & Compliance Consent */}
              <div style={{ backgroundColor: "#1e293b", padding: 14, borderRadius: 6, marginBottom: 24, fontSize: 12, color: "#94a3b8" }}>
                <label style={{ display: "flex", gap: 10, alignItems: "flex-start", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={consentAccepted}
                    onChange={(e) => setConsentAccepted(e.target.checked)}
                    required
                  />
                  <span>
                    I understand that GARUDA OS provides algorithmic technology, backtesting, and systematic software. 
                    GARUDA does not provide personalized investment advice, guaranteed investment returns, or live order routing 
                    without regulatory qualification. All live trading execution remains disabled.
                  </span>
                </label>
              </div>

              {error && (
                <div style={{ backgroundColor: "#450a0a", border: "1px solid #991b1b", color: "#fca5a5", padding: 12, borderRadius: 6, marginBottom: 20 }}>
                  <FiAlertTriangle style={{ marginRight: 6 }} /> {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                style={{
                  backgroundColor: "#0284c7",
                  color: "#ffffff",
                  border: "none",
                  padding: "12px 24px",
                  borderRadius: 6,
                  fontWeight: 700,
                  fontSize: 15,
                  cursor: "pointer",
                  display: "flex",
                  alignItems: "center",
                  gap: 8
                }}
              >
                {loading ? <FiRefreshCw className="spin" /> : <FiArrowRight />} Submit Commercial Requirement
              </button>
            </form>

            {/* Submission Receipt Display */}
            {submissionReceipt && (
              <div style={{ marginTop: 32, backgroundColor: "#0f172a", border: "1px solid #10b981", borderRadius: 8, padding: 24 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
                  <FiCheckCircle style={{ color: "#10b981", fontSize: 24 }} />
                  <h3 style={{ margin: 0, color: "#10b981", fontSize: 18, fontWeight: 800 }}>
                    Commercial Intake Requirement Record Created
                  </h3>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 16, marginBottom: 16 }}>
                  <div>
                    <span style={{ fontSize: 11, color: "#94a3b8" }}>REQUEST ID:</span>
                    <div style={{ fontSize: 14, fontWeight: 700, color: "#38bdf8", fontFamily: "monospace" }}>
                      {submissionReceipt.requestId}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: "#94a3b8" }}>WORKFLOW STATUS:</span>
                    <div style={{ fontSize: 14, fontWeight: 700, color: "#facc15" }}>
                      {submissionReceipt.workflowStatus}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: "#94a3b8" }}>JURISDICTION:</span>
                    <div style={{ fontSize: 14, fontWeight: 700, color: "#f8fafc" }}>
                      {submissionReceipt.jurisdictionStatus}
                    </div>
                  </div>
                  <div>
                    <span style={{ fontSize: 11, color: "#94a3b8" }}>LIVE EXECUTION:</span>
                    <div style={{ fontSize: 14, fontWeight: 700, color: "#ef4444" }}>
                      STRICTLY DISABLED
                    </div>
                  </div>
                </div>

                {/* Regulatory Gates Breakdown */}
                <div style={{ borderTop: "1px solid #1e293b", paddingTop: 16, marginBottom: 16 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "#cbd5e1", display: "block", marginBottom: 8 }}>
                    Regulatory Classification Gates Status:
                  </span>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 8 }}>
                    {Object.entries(submissionReceipt.gates || {}).map(([k, v]) => (
                      <div key={k} style={{ fontSize: 12, backgroundColor: "#1e293b", padding: "6px 10px", borderRadius: 4, display: "flex", justifyContent: "space-between" }}>
                        <span style={{ color: "#94a3b8" }}>{k}:</span>
                        <span style={{
                          fontWeight: 700,
                          color: v === "VERIFIED" ? "#10b981" : v === "PARTIAL" ? "#f59e0b" : v === "BLOCKED" ? "#ef4444" : "#38bdf8"
                        }}>
                          {v}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={{ display: "flex", gap: 12 }}>
                  <button
                    onClick={() => handleExportJson(submissionReceipt.requestId)}
                    style={{
                      backgroundColor: "#1e293b",
                      border: "1px solid #334155",
                      color: "#cbd5e1",
                      padding: "8px 16px",
                      borderRadius: 6,
                      fontSize: 13,
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      gap: 6
                    }}
                  >
                    <FiDownload /> Download Requirement Dossier (.json)
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

          {/* PRESERVED: FOUNDER ADMIN COCKPIT */}
          
        {/* ─── TAB 2: FOUNDER ADMIN COCKPIT ─── */}
        {activeTab === "admin" && (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
              <div>
                <h2 style={{ fontSize: 22, fontWeight: 800, margin: 0, color: "#f8fafc" }}>
                  Commercial Intake Qualification Cockpit
                </h2>
                <span style={{ fontSize: 13, color: "#94a3b8" }}>
                  Founder Authority: Praveen Mahawar &bull; Regulated Capability & Proposal Release
                </span>
              </div>

              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                <input
                  type="password"
                  placeholder="Founder Access Key"
                  value={founderKey}
                  onChange={(e) => setFounderKey(e.target.value)}
                  style={{ padding: "6px 12px", borderRadius: 6, backgroundColor: "#0f172a", border: "1px solid #334155", color: "#f8fafc", fontSize: 13 }}
                />
                <button
                  onClick={() => {
                    fetchAdminRequests();
                    fetchAuditEvents();
                  }}
                  style={{
                    backgroundColor: "#0284c7",
                    color: "#ffffff",
                    border: "none",
                    padding: "6px 14px",
                    borderRadius: 6,
                    cursor: "pointer",
                    fontSize: 13,
                    fontWeight: 600,
                    display: "flex",
                    alignItems: "center",
                    gap: 6
                  }}
                >
                  <FiRefreshCw /> Refresh
                </button>
              </div>
            </div>

            {/* Requests Table & Inspector Layout */}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 20 }}>
              {/* Requests List */}
              <div style={{ backgroundColor: "#0f172a", borderRadius: 8, border: "1px solid #1e293b", padding: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                  <h3 style={{ fontSize: 15, fontWeight: 700, margin: 0, color: "#cbd5e1" }}>
                    Intake Requests ({adminRequests.length})
                  </h3>
                  <div style={{ display: "flex", gap: 6 }}>
                    <select
                      value={adminFilterProduct}
                      onChange={(e) => setAdminFilterProduct(e.target.value)}
                      style={{ fontSize: 11, backgroundColor: "#1e293b", color: "#f8fafc", border: "1px solid #334155", borderRadius: 4, padding: "2px 6px" }}
                    >
                      <option value="">All Products</option>
                      <option value="bot_studio">Bot Studio</option>
                      <option value="signal_intelligence">Signal Intel</option>
                      <option value="auto_execute">Auto Execute</option>
                    </select>
                  </div>
                </div>

                <div style={{ maxHeight: 500, overflowY: "auto" }}>
                  {adminRequests.length === 0 ? (
                    <div style={{ padding: 24, textAlign: "center", color: "#64748b", fontSize: 13 }}>
                      No commercial requests recorded yet.
                    </div>
                  ) : (
                    adminRequests.map((r) => (
                      <div
                        key={r.requestId}
                        onClick={() => handleSelectAdminRequest(r.requestId)}
                        style={{
                          backgroundColor: selectedRequestId === r.requestId ? "#1e293b" : "#0b0f19",
                          border: `1px solid ${selectedRequestId === r.requestId ? "#38bdf8" : "#1e293b"}`,
                          borderRadius: 6,
                          padding: 12,
                          marginBottom: 8,
                          cursor: "pointer"
                        }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                          <span style={{ fontSize: 12, fontWeight: 700, color: "#38bdf8" }}>{r.requestId}</span>
                          <span style={{ fontSize: 11, color: "#facc15", fontWeight: 600 }}>{r.complianceStatus}</span>
                        </div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: "#f8fafc", marginBottom: 2 }}>
                          {r.productType?.toUpperCase()} &bull; {r.market?.toUpperCase()} [{r.exchange}]
                        </div>
                        <div style={{ fontSize: 11, color: "#94a3b8" }}>
                          Mode: {r.deploymentMode} &bull; Jurisdiction: {r.jurisdiction}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Detail Inspector & Qualification Panel */}
              <div style={{ backgroundColor: "#0f172a", borderRadius: 8, border: "1px solid #1e293b", padding: 16 }}>
                <h3 style={{ fontSize: 15, fontWeight: 700, margin: "0 0 12px 0", color: "#cbd5e1" }}>
                  Requirement Qualification & Review
                </h3>

                {selectedRequestData ? (
                  <div style={{ maxHeight: 520, overflowY: "auto", fontSize: 13 }}>
                    {/* Basic Meta */}
                    <div style={{ backgroundColor: "#1e293b", padding: 12, borderRadius: 6, marginBottom: 14 }}>
                      <div style={{ fontWeight: 700, color: "#f8fafc", marginBottom: 4 }}>
                        Customer: {selectedRequestData.customer?.name} ({selectedRequestData.customer?.organization})
                      </div>
                      <div style={{ color: "#94a3b8", fontSize: 12 }}>
                        Email: {selectedRequestData.customer?.email} &bull; Tenant: {selectedRequestData.request?.tenantId}
                      </div>
                    </div>

                    {/* Technical Strategy */}
                    <div style={{ marginBottom: 14 }}>
                      <strong style={{ color: "#38bdf8" }}>Strategy Requirements:</strong>
                      <div style={{ color: "#cbd5e1", marginTop: 4, backgroundColor: "#0b0f19", padding: 8, borderRadius: 4 }}>
                        {selectedRequestData.request?.requirements?.strategyDescription || "No custom description provided."}
                      </div>
                      <div style={{ marginTop: 4, color: "#94a3b8", fontSize: 11 }}>
                        Indicators: {selectedRequestData.request?.requirements?.rulesAndIndicators?.join(", ") || "None"}
                      </div>
                    </div>

                    {/* Regulatory Gates Breakdown */}
                    <div style={{ marginBottom: 14 }}>
                      <strong style={{ color: "#38bdf8" }}>Compliance Gates:</strong>
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6, marginTop: 6 }}>
                        {Object.entries(selectedRequestData.complianceReview?.gates || {}).map(([k, v]) => (
                          <div key={k} style={{ fontSize: 11, backgroundColor: "#0b0f19", padding: "4px 8px", borderRadius: 4, display: "flex", justifyContent: "space-between" }}>
                            <span style={{ color: "#94a3b8" }}>{k}:</span>
                            <span style={{
                              fontWeight: 700,
                              color: v === "VERIFIED" ? "#10b981" : v === "PARTIAL" ? "#f59e0b" : v === "BLOCKED" ? "#ef4444" : "#38bdf8"
                            }}>{v}</span>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Feasibility & Proposal Actions */}
                    <div style={{ borderTop: "1px solid #1e293b", paddingTop: 14, marginBottom: 14 }}>
                      <label style={{ display: "block", fontSize: 12, fontWeight: 700, color: "#cbd5e1", marginBottom: 4 }}>
                        Founder Qualification Notes:
                      </label>
                      <textarea
                        rows={2}
                        value={adminNotes}
                        onChange={(e) => setAdminNotes(e.target.value)}
                        placeholder="Technical evaluation notes, architecture remarks..."
                        style={{ width: "100%", padding: 6, borderRadius: 4, backgroundColor: "#1e293b", border: "1px solid #334155", color: "#f8fafc", marginBottom: 8 }}
                      />

                      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                        <button
                          onClick={() => handleMarkFeasibility("FEASIBLE")}
                          style={{ backgroundColor: "#059669", color: "#ffffff", border: "none", padding: "6px 12px", borderRadius: 4, fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                        >
                          Mark Feasible
                        </button>
                        <button
                          onClick={() => handleMarkFeasibility("TECHNICAL_REVIEW")}
                          style={{ backgroundColor: "#d97706", color: "#ffffff", border: "none", padding: "6px 12px", borderRadius: 4, fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                        >
                          Request Tech Review
                        </button>
                        <button
                          onClick={handleDraftProposal}
                          style={{ backgroundColor: "#2563eb", color: "#ffffff", border: "none", padding: "6px 12px", borderRadius: 4, fontSize: 12, fontWeight: 600, cursor: "pointer" }}
                        >
                          Generate Proposal Draft
                        </button>
                      </div>
                    </div>

                    {/* Proposal Details if Exists */}
                    {selectedRequestData.proposal && (
                      <div style={{ backgroundColor: "#1e293b", padding: 12, borderRadius: 6, border: "1px solid #334155" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                          <strong style={{ color: "#f8fafc" }}>Commercial Proposal Draft:</strong>
                          <span style={{
                            color: selectedRequestData.proposal.approvalStatus === "APPROVED_BY_FOUNDER" ? "#10b981" : "#facc15",
                            fontWeight: 700,
                            fontSize: 11
                          }}>
                            {selectedRequestData.proposal.approvalStatus}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: "#94a3b8", marginBottom: 8 }}>
                          Setup Fee: {selectedRequestData.proposal.pricing?.currency} {selectedRequestData.proposal.pricing?.setupFee} &bull; Recurring: {selectedRequestData.proposal.pricing?.recurringFee}/mo
                        </div>

                        {selectedRequestData.proposal.approvalStatus !== "APPROVED_BY_FOUNDER" ? (
                          <button
                            onClick={() => handleApproveProposal(selectedRequestData.proposal.proposalId)}
                            style={{
                              backgroundColor: "#16a34a",
                              color: "#ffffff",
                              border: "none",
                              padding: "8px 16px",
                              borderRadius: 4,
                              fontSize: 12,
                              fontWeight: 700,
                              cursor: "pointer",
                              display: "flex",
                              alignItems: "center",
                              gap: 6
                            }}
                          >
                            <FiUserCheck /> Founder Approval (Sign & Activate)
                          </button>
                        ) : (
                          <div style={{ color: "#10b981", fontSize: 12, fontWeight: 600 }}>
                            ✔ Approved by Founder Praveen Mahawar. Ready for commercial contract.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div style={{ padding: 40, textAlign: "center", color: "#64748b" }}>
                    Select an intake request from the left list to inspect details.
                  </div>
                )}
              </div>
            </div>

            {/* Audit Trail Timeline */}
            <div style={{ marginTop: 24, backgroundColor: "#0f172a", borderRadius: 8, border: "1px solid #1e293b", padding: 16 }}>
              <h3 style={{ fontSize: 15, fontWeight: 700, margin: "0 0 10px 0", color: "#cbd5e1" }}>
                Cryptographic Audit Trail (SHA-256 Chained)
              </h3>
              <div style={{ maxHeight: 200, overflowY: "auto", fontSize: 11, fontFamily: "monospace" }}>
                {auditEvents.length === 0 ? (
                  <div style={{ color: "#64748b" }}>No audit events logged yet.</div>
                ) : (
                  auditEvents.map((ev) => (
                    <div key={ev.eventId} style={{ borderBottom: "1px solid #1e293b", padding: "6px 0", display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "#38bdf8" }}>[{new Date(ev.timestamp).toLocaleTimeString()}]</span>
                      <span style={{ color: "#f8fafc", fontWeight: 600 }}>{ev.action}</span>
                      <span style={{ color: "#94a3b8" }}>{ev.actor} ({ev.actorType})</span>
                      <span style={{ color: "#a855f7" }}>{ev.entityType}:{ev.entityId}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
        </main>
      </div>
    </div>
  );
}
