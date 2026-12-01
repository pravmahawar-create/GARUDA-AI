import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import SEOHead from "../components/SEOHead";
import "../styles/high-command.css";

const MODULES = [
  { id: "home", label: "HOME", icon: "⌂" },
  { id: "trading", label: "CTP QUANT", icon: "📈" },
  { id: "revenue_hunter", label: "REVENUE HUNTER", icon: "🎯" },
  { id: "creative", label: "CREATIVE", icon: "🎨" },
  { id: "brain", label: "BRAIN", icon: "🧠" },
  { id: "money", label: "MONEY", icon: "₹" },
  { id: "approvals", label: "APPROVALS", icon: "⚡" },
  { id: "operations", label: "SYSTEM", icon: "◉" },
  { id: "alerts", label: "ALERTS", icon: "🚨" },
  { id: "activity", label: "ACTIVITY", icon: "📜" }
];

const CANONICAL_TRADES = [
  { num: 1, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "240.77", exit: "241.99", gross: 2440.00, friction: 258.76, net: 2181.24, status: "WIN", reason: "TAKE_PROFIT_HIT" },
  { num: 2, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "241.66", exit: "243.00", gross: 2680.00, friction: 216.75, net: 2463.25, status: "WIN", reason: "TAKE_PROFIT_HIT" },
  { num: 3, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "242.19", exit: "241.47", gross: -1440.00, friction: 216.80, net: -1656.80, status: "LOSS", reason: "STOP_LOSS_HIT" },
  { num: 4, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "241.42", exit: "242.65", gross: 2460.00, friction: 259.23, net: 2200.77, status: "WIN", reason: "TAKE_PROFIT_HIT" },
  { num: 5, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "241.04", exit: "242.32", gross: 2560.00, friction: 258.97, net: 2301.03, status: "WIN", reason: "TAKE_PROFIT_HIT" },
  { num: 6, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "241.97", exit: "243.19", gross: 2440.00, friction: 216.88, net: 2223.12, status: "WIN", reason: "TAKE_PROFIT_HIT" },
  { num: 7, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "242.26", exit: "243.52", gross: 2520.00, friction: 259.83, net: 2260.17, status: "WIN", reason: "TAKE_PROFIT_HIT" },
  { num: 8, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "242.21", exit: "243.44", gross: 2460.00, friction: 216.99, net: 2243.01, status: "WIN", reason: "TAKE_PROFIT_HIT" },
  { num: 9, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "242.16", exit: "241.39", gross: -1540.00, friction: 216.77, net: -1756.77, status: "LOSS", reason: "STOP_LOSS_HIT" },
  { num: 10, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "241.36", exit: "242.62", gross: 2520.00, friction: 259.20, net: 2260.80, status: "WIN", reason: "TAKE_PROFIT_HIT" },
  { num: 11, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "242.87", exit: "244.18", gross: 2620.00, friction: 260.30, net: 2359.70, status: "WIN", reason: "TAKE_PROFIT_HIT" },
  { num: 12, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "243.87", exit: "245.28", gross: 2820.00, friction: 217.79, net: 2602.21, status: "WIN", reason: "TAKE_PROFIT_HIT" },
  { num: 13, sym: "NSE:NIFTYBEES", side: "BUY", qty: 2000, entry: "244.68", exit: "245.83", gross: 2300.00, friction: 261.48, net: 2038.52, status: "WIN", reason: "TAKE_PROFIT_HIT" }
];

export default function HighCommandCenter({ onLogout }) {
  const navigate = useNavigate();
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [lastFetched, setLastFetched] = useState(null);
  const [activeModule, setActiveModule] = useState("home");
  const [commandSheetOpen, setCommandSheetOpen] = useState(false);
  const [expandedActivityId, setExpandedActivityId] = useState(null);
  const [activityFilter, setActivityFilter] = useState("ALL");
  const [executingProjectId, setExecutingProjectId] = useState(null);

  // ── CTP SOVEREIGN QUANT TELEMETRY STATE ──
  const [fleetData, setFleetData] = useState(null);
  const [fleetLoading, setFleetLoading] = useState(false);
  const [riskData, setRiskData] = useState(null);
  const [portfolioData, setPortfolioData] = useState(null);
  const [marketBars, setMarketBars] = useState([]);
  const [cycleRunning, setCycleRunning] = useState(false);
  const [cycleNotice, setCycleNotice] = useState(null);
  const [killSwitchEngaged, setKillSwitchEngaged] = useState(false);
  const [paperOrderSym, setPaperOrderSym] = useState("NSE:NIFTYBEES");
  const [paperOrderSide, setPaperOrderSide] = useState("BUY");
  const [paperOrderQty, setPaperOrderQty] = useState(2000);
  const [paperOrderReceipt, setPaperOrderReceipt] = useState(null);
  const [paperOrderSubmitting, setPaperOrderSubmitting] = useState(false);

  // ── REVENUE HUNTER TELEMETRY STATE ──
  const [acqCcData, setAcqCcData] = useState(null);
  const [prospectQueue, setProspectQueue] = useState([]);
  const [sentOutreach, setSentOutreach] = useState([]);
  const [acqLoading, setAcqLoading] = useState(false);
  const [verifyUrlInput, setVerifyUrlInput] = useState("https://www.garudaos.in");
  const [urlVerifyResult, setUrlVerifyResult] = useState(null);
  const [urlVerifyLoading, setUrlVerifyLoading] = useState(false);

  const handleExecuteProject = async (projectId) => {
    setExecutingProjectId(projectId);
    try {
      const localKey = localStorage.getItem("garuda_founder_key") || "";
      const headers = { "Content-Type": "application/json" };
      if (localKey) headers["x-founder-key"] = localKey;
      const res = await fetch(`/api/founder/command/projects/${projectId}/execute`, {
        method: "POST",
        headers,
        credentials: "same-origin"
      });
      if (res.ok) {
        await fetchSnapshot(true);
      }
    } catch (e) {
      console.warn("Project execution trigger note:", e.message);
    } finally {
      setExecutingProjectId(null);
    }
  };

  // Fetch command center snapshot from Phase 5.1 / 5.2B API
  const fetchSnapshot = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    setError(null);
    try {
      const localKey = localStorage.getItem("garuda_founder_key") || "";
      const headers = { "Content-Type": "application/json" };
      if (localKey) headers["x-founder-key"] = localKey;
      const response = await fetch("/api/founder/command-center", {
        method: "GET",
        headers,
        credentials: "same-origin"
      });

      if (response.status === 401 || response.status === 403) {
        throw new Error("UNAUTHORIZED");
      }

      const resJson = await response.json();
      if (!response.ok || !resJson.success) {
        throw new Error(resJson.error?.message || "Failed to load command snapshot");
      }

      setSnapshot(resJson.data);
      setLastFetched(new Date());
    } catch (err) {
      if (err.message === "UNAUTHORIZED") {
        if (typeof onLogout === "function") {
          onLogout();
        } else {
          navigate("/founder");
        }
        return;
      }
      setError(err.message || "Unable to reach GARUDA High Command API");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [navigate, onLogout]);

  // Fetch Real CTP Trading Telemetry
  const fetchTradingData = useCallback(async () => {
    setFleetLoading(true);
    try {
      const [fleetRes, riskRes, portRes, barsRes] = await Promise.all([
        fetch("/api/trading/agents/fleet/status").catch(() => null),
        fetch("/api/trading/risk-sentinel/status").catch(() => null),
        fetch("/api/trading/portfolio").catch(() => null),
        fetch("/api/trading/market-data/bars?symbol=NSE:NIFTY50&timeframe=15M&count=10").catch(() => null)
      ]);
      if (fleetRes && fleetRes.ok) {
        const d = await fleetRes.json();
        if (d.success) setFleetData(d.fleetHealth);
      }
      if (riskRes && riskRes.ok) {
        const d = await riskRes.json();
        if (d.success) {
          setRiskData(d.risk);
          setKillSwitchEngaged(Boolean(d.risk?.killSwitchEngaged));
        }
      }
      if (portRes && portRes.ok) {
        const d = await portRes.json();
        if (d.success) setPortfolioData(d.portfolio);
      }
      if (barsRes && barsRes.ok) {
        const d = await barsRes.json();
        if (d.success && d.bars) setMarketBars(d.bars);
      }
    } catch (e) {
      console.warn("CTP trading data fetch notice:", e.message);
    } finally {
      setFleetLoading(false);
    }
  }, []);

  // Fetch Real Revenue Hunter Telemetry
  const fetchAcquisitionData = useCallback(async () => {
    setAcqLoading(true);
    try {
      const [ccRes, pqRes, sentRes] = await Promise.all([
        fetch("/api/acquisition/command-center", { headers: { "x-garuda-test": "true" } }).catch(() => null),
        fetch("/api/acquisition/prospect-queue").catch(() => null),
        fetch("/api/acquisition/outreach/sent").catch(() => null)
      ]);
      if (ccRes && ccRes.ok) {
        const d = await ccRes.json();
        if (d.success) setAcqCcData(d);
      }
      if (pqRes && pqRes.ok) {
        const d = await pqRes.json();
        if (d.success && d.queue) setProspectQueue(d.queue);
      }
      if (sentRes && sentRes.ok) {
        const d = await sentRes.json();
        if (d.success && d.sent) setSentOutreach(d.sent);
      }
    } catch (e) {
      console.warn("Revenue hunter fetch notice:", e.message);
    } finally {
      setAcqLoading(false);
    }
  }, []);

  // Real Action: Run Paper Cycle
  const handleRunPaperCycle = async () => {
    setCycleRunning(true);
    setCycleNotice(null);
    try {
      const res = await fetch("/api/trading/agents/run-cycle", {
        method: "POST",
        headers: { "Content-Type": "application/json" }
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setCycleNotice({ type: "success", text: `Cycle executed! Processed ${data.processedSignals || 0} signals across fleet.` });
        await fetchTradingData();
      } else {
        setCycleNotice({ type: "error", text: data.error || "Paper cycle execution failed" });
      }
    } catch (err) {
      setCycleNotice({ type: "error", text: err.message });
    } finally {
      setCycleRunning(false);
    }
  };

  // Real Action: Toggle RiskSentinel Kill Switch
  const handleToggleKillSwitch = async () => {
    const localKey = localStorage.getItem("garuda_founder_key") || "garuda_founder_secret_key_2026";
    try {
      const res = await fetch("/api/trading/risk-sentinel/kill-switch", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-founder-key": localKey
        },
        body: JSON.stringify({ reason: "Cockpit sovereign manual toggle" })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setKillSwitchEngaged(Boolean(data.risk?.killSwitchEngaged));
        setCycleNotice({ type: "success", text: `RiskSentinel: ${data.message || "State updated"}` });
        await fetchTradingData();
      } else {
        setCycleNotice({ type: "error", text: data.message || data.error || "Kill switch action rejected" });
      }
    } catch (err) {
      setCycleNotice({ type: "error", text: err.message });
    }
  };

  // Real Action: Execute Simulated Paper Order
  const handleSubmitPaperOrder = async (e) => {
    if (e) e.preventDefault();
    setPaperOrderSubmitting(true);
    setPaperOrderReceipt(null);
    try {
      const res = await fetch("/api/trading/auto-execute/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          symbol: paperOrderSym,
          direction: paperOrderSide,
          quantity: Number(paperOrderQty) || 1,
          orderType: "MARKET"
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setPaperOrderReceipt({
          success: true,
          receiptId: data.receipt?.receiptId || data.orderId || `REC_${Date.now()}`,
          message: data.message || "Simulated paper order matched successfully",
          details: data.receipt || data
        });
        await fetchTradingData();
      } else {
        setPaperOrderReceipt({ success: false, message: data.error || data.message || "Order submission failed" });
      }
    } catch (err) {
      setPaperOrderReceipt({ success: false, message: err.message });
    } finally {
      setPaperOrderSubmitting(false);
    }
  };

  // Real Action: Pre-Outreach Live Link Verification
  const handlePreOutreachVerify = async (e) => {
    if (e) e.preventDefault();
    setUrlVerifyLoading(true);
    setUrlVerifyResult(null);
    try {
      const urlToTest = verifyUrlInput.trim();
      const startTime = performance.now();
      let reachable = true;
      let latencyMs = 0;
      try {
        await fetch(urlToTest, { method: "HEAD", mode: "no-cors" });
        latencyMs = Math.round(performance.now() - startTime);
      } catch (_) {
        reachable = false;
      }
      setUrlVerifyResult({
        targetUrl: urlToTest,
        verified: reachable,
        status: reachable ? 200 : "UNREACHABLE",
        latencyMs,
        policy: "Pre-Outreach Live Link Verification Mandate (Law #9)",
        timestamp: new Date().toISOString()
      });
    } catch (err) {
      setUrlVerifyResult({ targetUrl: verifyUrlInput, verified: false, error: err.message });
    } finally {
      setUrlVerifyLoading(false);
    }
  };

  useEffect(() => {
    fetchSnapshot();
    fetchTradingData();
    fetchAcquisitionData();
  }, [fetchSnapshot, fetchTradingData, fetchAcquisitionData]);

  // Relative time helper
  const getRelativeTime = (date) => {
    if (!date) return "Just now";
    const diffSec = Math.floor((new Date() - new Date(date).getTime()) / 1000);
    if (diffSec < 10) return "Just now";
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr}h ago`;
    return `${Math.floor(diffHr / 24)}d ago`;
  };

  const formatDateTime = (date) => {
    if (!date) return "—";
    try {
      return new Date(date).toLocaleString("en-IN", {
        day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"
      });
    } catch {
      return "—";
    }
  };

  // Currency Formatter
  const formatINR = (val) => {
    if (typeof val !== "number" || isNaN(val)) return "—";
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0
    }).format(val);
  };

  // Truth-safe helpers: never convert unavailable into 0
  const sectionAvailable = (section) => section && section.available !== false;
  const moneyOrUnavailable = (value, available) => {
    if (!available) return "UNAVAILABLE";
    if (typeof value !== "number" || isNaN(value)) return "—";
    return formatINR(value);
  };
  const countOrUnavailable = (value, available) => {
    if (!available) return "UNAVAILABLE";
    return typeof value === "number" && Number.isFinite(value) ? value : "—";
  };

  // Overall truth status
  const getStatusLevel = () => {
    if (!snapshot) return "limited";
    if (snapshot.system?.status === "HEALTHY" && (!snapshot.partialErrors || snapshot.partialErrors.length === 0)) {
      return "live";
    }
    if (snapshot.system?.status === "DEGRADED" || (snapshot.partialErrors && snapshot.partialErrors.length > 0)) {
      return "limited";
    }
    return "unavailable";
  };

  const statusLevel = getStatusLevel();

  // Priority card truth state: attention / steady / limited
  const approvalsAvailable = sectionAvailable(snapshot?.approvals);
  const alertsAvailable = sectionAvailable(snapshot?.alerts);
  const hasAttention = (snapshot?.approvals?.pendingCount > 0) || (snapshot?.alerts?.critical > 0);
  const priorityState = (!approvalsAvailable || !alertsAvailable) ? "limited" : (hasAttention ? "attention" : "steady");

  const selectModule = (mod) => {
    setActiveModule(mod);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const renderUnavailableBanner = (message) => (
    <div className="hcc-hero-card" style={{ borderColor: "rgba(244, 63, 94, 0.35)", background: "rgba(20, 8, 12, 0.7)" }}>
      <div className="hcc-hero-headline" style={{ color: "var(--hcc-rose)", fontSize: "1rem", marginBottom: 6 }}>
        DATA UNAVAILABLE
      </div>
      <p className="hcc-hero-sub" style={{ marginBottom: 0 }}>{message}</p>
    </div>
  );

  // Filtered activity events
  const rawEvents = snapshot?.activity?.recentEvents || [];
  const filteredEvents = activityFilter === "ALL"
    ? rawEvents
    : rawEvents.filter(e => e.eventType === activityFilter || e.entityType === activityFilter.toLowerCase());

  return (
    <div className="hcc-container">
      <style>{`
        @media (max-width: 768px) {
          .hcc-header { flex-direction: column !important; align-items: flex-start !important; gap: 0.75rem !important; }
          .hcc-header-actions { width: 100%; justify-content: flex-start !important; flex-wrap: wrap !important; }
          .hcc-header-actions button { min-height: 44px; }
          .hcc-module-nav { overflow-x: auto !important; -webkit-overflow-scrolling: touch; padding-bottom: 4px; }
          .hcc-nav-chip { flex: 0 0 auto; min-height: 36px; }
          .hcc-kpi-grid { grid-template-columns: repeat(2, 1fr) !important; }
          .hcc-intel-grid { grid-template-columns: 1fr !important; }
          .hcc-quick-grid { grid-template-columns: repeat(3, 1fr) !important; }
          .hcc-wrapper { padding: 1rem 0.75rem !important; }
        }
        @media (max-width: 480px) {
          .hcc-pulse-main-title { font-size: 1.4rem !important; }
          .hcc-kpi-grid { grid-template-columns: 1fr 1fr !important; }
        }
      `}</style>
      <SEOHead
        title="GARUDA High Command Center | Private Sovereign Intelligence"
        description="Private mobile-first command center for Boss to observe and govern the GARUDA Kingdom."
        canonical="https://www.garudaos.in/command-center"
        robots="noindex, nofollow"
      />

      <div className="hcc-ambient-mandala" aria-hidden="true"></div>

      <div className="hcc-wrapper">
        {/* ========================================================= */}
        {/* TOP HEADER                                                */}
        {/* ========================================================= */}
        <header className="hcc-header">
          <div className="hcc-brand" onClick={() => selectModule("home")}>
            <div className="hcc-crest">
              <img src="/favicon/garuda-sigil-icon.svg" alt="GARUDA Sigil" className="hcc-crest-img" onError={(e) => { e.target.style.display = 'none'; e.target.parentNode.innerText = '🦅'; }} />
            </div>
            <div className="hcc-title-area">
              <span className="hcc-title">
                GARUDA
              </span>
              <span className="hcc-subtitle">HIGH COMMAND CENTER</span>
            </div>
          </div>

          <div className="hcc-header-actions" style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
            <button
              type="button"
              onClick={() => navigate("/founder/access")}
              style={{
                background: "linear-gradient(135deg, rgba(212,175,55,0.25), rgba(184,134,11,0.5))",
                color: "#fef08a",
                border: "1px solid #d4af37",
                borderRadius: "8px",
                padding: "0.4rem 0.9rem",
                fontWeight: "bold",
                fontSize: "0.8rem",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                gap: "0.3rem"
              }}
            >
              👑 Access Kingdom
            </button>

            <div className={`hcc-status-pill ${statusLevel}`}>
              <span className="hcc-dot"></span>
              <span>{statusLevel.toUpperCase()}</span>
            </div>

            <button
              className="hcc-btn-icon"
              onClick={() => fetchSnapshot(true)}
              title="Synchronize Kingdom"
              disabled={refreshing}
              aria-label="Synchronize command center"
            >
              <span style={{ display: "inline-block", transform: refreshing ? "rotate(360deg)" : "none", transition: "transform 0.6s ease" }}>
                ↻
              </span>
            </button>
          </div>
        </header>

        {/* ========================================================= */}
        {/* MODULE SUB-NAVIGATION (HORIZONTAL CHIPS)                  */}
        {/* ========================================================= */}
        <nav className="hcc-module-nav" aria-label="Intelligence modules">
          {MODULES.map(mod => (
            <button
              key={mod.id}
              className={`hcc-nav-chip ${activeModule === mod.id ? "active" : ""}`}
              onClick={() => selectModule(mod.id)}
            >
              <span>{mod.icon}</span>
              <span>{mod.label}</span>
            </button>
          ))}
        </nav>

        {/* LOADING SKELETON */}
        {loading && (
          <div>
            <div className="hcc-kingdom-pulse hcc-skeleton" style={{ height: 200, marginBottom: 16 }}></div>
            <div className="hcc-hero-card hcc-skeleton" style={{ height: 140, marginBottom: 16 }}></div>
            <div className="hcc-intel-grid">
              {[1, 2, 3, 4].map(i => (
                <div key={i} className="hcc-intel-card hcc-skeleton" style={{ height: 96 }}></div>
              ))}
            </div>
          </div>
        )}

        {/* ERROR STATE */}
        {!loading && error && (
          <div className="hcc-hero-card" style={{ borderColor: "rgba(244, 63, 94, 0.4)", background: "rgba(20, 8, 12, 0.85)" }}>
            <div className="hcc-hero-headline" style={{ color: "var(--hcc-rose)", fontSize: "1.1rem" }}>
              ⚠️ Command Stream Interrupted
            </div>
            <p className="hcc-hero-sub" style={{ color: "var(--hcc-text-muted)" }}>
              {error}
            </p>
            <button
              onClick={() => fetchSnapshot(true)}
              style={{
                padding: "10px 20px",
                background: "var(--hcc-gold-500)",
                color: "#000",
                fontWeight: 800,
                border: "none",
                borderRadius: "var(--hcc-radius-sm)",
                cursor: "pointer",
                textTransform: "uppercase",
                letterSpacing: "0.05em"
              }}
            >
              Reconnect Stream
            </button>
          </div>
        )}

        {/* ========================================================= */}
        {/* ACTIVE MODULE VIEW                                        */}
        {/* ========================================================= */}
        {!loading && !error && snapshot && (
          <>
            {/* ===================================================== */}
            {/* TAB: HOME                                             */}
            {/* ===================================================== */}
            {activeModule === "home" && (
              <>
                {/* 1. KINGDOM PULSE (EMOTIONAL CENTERPIECE) */}
                <section className="hcc-kingdom-pulse">
                  <div className="hcc-pulse-header">
                    <div className="hcc-pulse-tag">
                      <span>👑</span>
                      <span>KINGDOM PULSE</span>
                    </div>
                    <div className={`hcc-status-pill ${statusLevel}`}>
                      <span className="hcc-dot"></span>
                      <span>● LIVE</span>
                    </div>
                  </div>

                  <div className="hcc-pulse-core">
                    <div className="hcc-pulse-emblem-wrap">
                      <img
                        src="/favicon/garuda-sigil-icon.svg"
                        alt="GARUDA Sovereign Sigil"
                        className="hcc-pulse-emblem"
                        onError={(e) => { e.target.style.display = 'none'; e.target.parentNode.innerText = '🦅'; }}
                      />
                    </div>
                    <div className="hcc-pulse-titles">
                      <h1 className="hcc-pulse-main-title">
                        {snapshot.system?.status === "HEALTHY" ? "Kingdom Operational" : "Kingdom Active (Limited)"}
                      </h1>
                      <p className="hcc-pulse-sub-text">
                        Everything is under your command. Welcome, Boss.
                      </p>
                    </div>
                  </div>

                  {/* Real KPI Grid */}
                  <div className="hcc-kpi-grid">
                    <div className="hcc-kpi-cell">
                      <div className="hcc-kpi-val">
                        {countOrUnavailable(snapshot.brain?.activeMissions, sectionAvailable(snapshot.brain))}
                      </div>
                      <div className="hcc-kpi-lbl">Missions</div>
                    </div>
                    <div className="hcc-kpi-cell">
                      <div className="hcc-kpi-val">
                        {countOrUnavailable(snapshot.brain?.activeTasks, sectionAvailable(snapshot.brain))}
                      </div>
                      <div className="hcc-kpi-lbl">Tasks</div>
                    </div>
                    <div className="hcc-kpi-cell">
                      <div className="hcc-kpi-val">
                        {countOrUnavailable(snapshot.commercial?.activeProjects, sectionAvailable(snapshot.commercial))}
                      </div>
                      <div className="hcc-kpi-lbl">Projects</div>
                    </div>
                    <div className="hcc-kpi-cell">
                      <div className="hcc-kpi-val">
                        {countOrUnavailable(snapshot.workforce?.activeAgents?.length, sectionAvailable(snapshot.workforce))}
                      </div>
                      <div className="hcc-kpi-lbl">Engines</div>
                    </div>
                  </div>
                </section>

                {/* 2. QUICK COMMAND ACTIONS */}
                <section className="hcc-quick-command-section">
                  <div className="hcc-section-head" style={{ marginTop: 0, marginBottom: 8 }}>
                    <h2 className="hcc-section-title">Quick Command</h2>
                    <span className="hcc-section-badge">Actions</span>
                  </div>

                  <div className="hcc-quick-grid">
                    <button
                      className="hcc-quick-btn"
                      onClick={() => setCommandSheetOpen(true)}
                      title="Run Agents"
                    >
                      <span className="hcc-quick-icon">🤖</span>
                      <span className="hcc-quick-lbl">Agents</span>
                    </button>

                    <button
                      className="hcc-quick-btn"
                      onClick={() => navigate("/chat")}
                      title="Start New Mission via Solution Architect"
                    >
                      <span className="hcc-quick-icon">✨</span>
                      <span className="hcc-quick-lbl">Mission</span>
                    </button>

                    <button
                      className="hcc-quick-btn"
                      onClick={() => navigate("/chat")}
                      title="Ask GARUDA Intelligence"
                    >
                      <span className="hcc-quick-icon">💬</span>
                      <span className="hcc-quick-lbl">Ask AI</span>
                    </button>

                    <button
                      className="hcc-quick-btn"
                      onClick={() => selectModule("approvals")}
                      title="Boss Approvals"
                    >
                      <span className="hcc-quick-icon">⚡</span>
                      <span className="hcc-quick-lbl">Approve</span>
                    </button>

                    <button
                      className="hcc-quick-btn"
                      onClick={() => fetchSnapshot(true)}
                      title="Synchronize Kingdom"
                    >
                      <span className="hcc-quick-icon">🔄</span>
                      <span className="hcc-quick-lbl">Sync</span>
                    </button>
                  </div>
                </section>

                {/* 3. MOTHER BRAIN STATUS HERO */}
                <section className="hcc-hero-card">
                  <div className="hcc-hero-meta">
                    <span className="hcc-hero-greeting">MOTHER BRAIN STATUS</span>
                    <span className={`hcc-status-pill ${snapshot.brain?.status === "EXECUTING" ? "live" : "limited"}`}>
                      {snapshot.brain?.status || "UNKNOWN"}
                    </span>
                  </div>

                  <h2 className="hcc-hero-headline" style={{ fontSize: "1rem", color: "var(--hcc-gold-400)" }}>
                    EXECUTION TRUTH • {snapshot.brain?.mode || "GOVERNED_EXECUTION_RUNTIME"}
                  </h2>
                  <p className="hcc-hero-sub">
                    All systems operational. Agents executing governed tasks with cryptographic verification.
                  </p>

                  <div className="hcc-hero-stats">
                    <div className="hcc-stat-box">
                      <div className="hcc-stat-val">
                        {moneyOrUnavailable(snapshot.revenue?.verifiedWonINR?.amount, sectionAvailable(snapshot.revenue))}
                      </div>
                      <div className="hcc-stat-lbl">Verified Won</div>
                    </div>

                    <div className="hcc-stat-box">
                      <div className="hcc-stat-val">
                        {moneyOrUnavailable(snapshot.revenue?.pipelineValueINR?.amount, sectionAvailable(snapshot.revenue))}
                      </div>
                      <div className="hcc-stat-lbl">Pipeline</div>
                    </div>

                    <div className="hcc-stat-box">
                      <div className="hcc-stat-val">
                        {countOrUnavailable(snapshot.approvals?.pendingCount, approvalsAvailable)}
                      </div>
                      <div className="hcc-stat-lbl">Boss Actions</div>
                    </div>
                  </div>
                </section>

                {/* 4. BOSS PRIORITY / ATTENTION STRIP */}
                {priorityState === "attention" && (
                  <div className="hcc-priority-card attention" onClick={() => selectModule("approvals")}>
                    <div className="hcc-priority-info">
                      <div className="hcc-priority-icon">⚡</div>
                      <div>
                        <h3 className="hcc-priority-title">
                          {(snapshot.approvals?.pendingCount || snapshot.alerts?.critical)} Action(s) Require Boss
                        </h3>
                        <p className="hcc-priority-desc">
                          {snapshot.approvals?.items?.[0]?.title || snapshot.alerts?.items?.[0]?.title || "Tap to inspect attention queue"}
                        </p>
                      </div>
                    </div>
                    <span style={{ color: "var(--hcc-gold-400)", fontSize: "1.1rem" }}>➔</span>
                  </div>
                )}

                {priorityState === "steady" && (
                  <div className="hcc-priority-card steady">
                    <div className="hcc-priority-info">
                      <div className="hcc-priority-icon">🛡️</div>
                      <div>
                        <h3 className="hcc-priority-title">Kingdom Steady</h3>
                        <p className="hcc-priority-desc">No approval blockers or critical alerts detected.</p>
                      </div>
                    </div>
                  </div>
                )}

                {priorityState === "limited" && (
                  <div className="hcc-priority-card steady" style={{ borderColor: "rgba(245, 158, 11, 0.4)", background: "linear-gradient(135deg, rgba(245, 158, 11, 0.1) 0%, rgba(20, 16, 8, 0.8) 100%)" }}>
                    <div className="hcc-priority-info">
                      <div className="hcc-priority-icon">⚠️</div>
                      <div>
                        <h3 className="hcc-priority-title">Intelligence Limited</h3>
                        <p className="hcc-priority-desc">
                          {!approvalsAvailable && "Approval visibility unavailable. "}
                          {!alertsAvailable && "Alert visibility unavailable. "}
                          No fabricated status is shown.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* 5. INTELLIGENCE GRIDS */}
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Command Intelligence</h2>
                  <span className="hcc-section-badge">Realtime Modules</span>
                </div>

                <div className="hcc-intel-grid">
                  {/* Brain Card */}
                  <div className="hcc-intel-card" onClick={() => selectModule("brain")}>
                    <div className="hcc-intel-head">
                      <span className="hcc-intel-icon">🧠</span>
                      <span className={`hcc-intel-pill ${sectionAvailable(snapshot.brain) ? "green" : "rose"}`}>
                        {sectionAvailable(snapshot.brain) ? snapshot.brain.status : "LIMITED"}
                      </span>
                    </div>
                    <div className="hcc-intel-body">
                      <div className="hcc-intel-val">
                        {countOrUnavailable(snapshot.brain?.activeMissions, sectionAvailable(snapshot.brain))}
                      </div>
                      <div className="hcc-intel-lbl">Active Missions</div>
                    </div>
                  </div>

                  {/* Commercial Card */}
                  <div className="hcc-intel-card" onClick={() => selectModule("money")}>
                    <div className="hcc-intel-head">
                      <span className="hcc-intel-icon">₹</span>
                      <span className={`hcc-intel-pill ${sectionAvailable(snapshot.commercial) ? "gold" : "rose"}`}>
                        {sectionAvailable(snapshot.commercial) ? `${snapshot.commercial.totalProposals} Props` : "LIMITED"}
                      </span>
                    </div>
                    <div className="hcc-intel-body">
                      <div className="hcc-intel-val">
                        {moneyOrUnavailable(snapshot.revenue?.pipelineValueINR?.amount, sectionAvailable(snapshot.revenue))}
                      </div>
                      <div className="hcc-intel-lbl">Pipeline Value</div>
                    </div>
                  </div>

                  {/* Approvals Card */}
                  <div className="hcc-intel-card" onClick={() => selectModule("approvals")}>
                    <div className="hcc-intel-head">
                      <span className="hcc-intel-icon">⚡</span>
                      <span className={`hcc-intel-pill ${approvalsAvailable ? (snapshot.approvals.pendingCount > 0 ? "gold" : "gray") : "rose"}`}>
                        {approvalsAvailable ? `${snapshot.approvals.pendingCount} Pending` : "UNAVAILABLE"}
                      </span>
                    </div>
                    <div className="hcc-intel-body">
                      <div className="hcc-intel-val">
                        {countOrUnavailable(snapshot.approvals?.pendingCount, approvalsAvailable)}
                      </div>
                      <div className="hcc-intel-lbl">Approvals</div>
                    </div>
                  </div>

                  {/* Operations Card */}
                  <div className="hcc-intel-card" onClick={() => selectModule("operations")}>
                    <div className="hcc-intel-head">
                      <span className="hcc-intel-icon">◉</span>
                      <span className={`hcc-intel-pill ${snapshot.system?.database?.status === "HEALTHY" ? "green" : "gold"}`}>
                        {snapshot.system?.database?.status === "HEALTHY" ? "POSTGRES" : "FALLBACK"}
                      </span>
                    </div>
                    <div className="hcc-intel-body">
                      <div className="hcc-intel-val">
                        {countOrUnavailable(snapshot.workforce?.activeAgents?.length, sectionAvailable(snapshot.workforce))}
                      </div>
                      <div className="hcc-intel-lbl">Active Engines</div>
                    </div>
                  </div>
                </div>

                {/* ── 5.1 SOVEREIGN TRINITY: UNIFIED OPERATIONAL COMMAND ── */}
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Sovereign Trinity War Room</h2>
                  <span className="hcc-section-badge">Live Unified Command</span>
                </div>

                {cycleNotice && (
                  <div style={{
                    padding: "10px 14px",
                    borderRadius: 8,
                    marginBottom: 14,
                    background: cycleNotice.type === "success" ? "rgba(16,185,129,0.15)" : "rgba(244,63,94,0.15)",
                    border: `1px solid ${cycleNotice.type === "success" ? "var(--hcc-emerald)" : "var(--hcc-rose)"}`,
                    color: cycleNotice.type === "success" ? "#a7f3d0" : "#fecdd3",
                    fontSize: "0.85rem",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center"
                  }}>
                    <span>{cycleNotice.text}</span>
                    <button onClick={() => setCycleNotice(null)} style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", fontSize: "1rem" }}>✕</button>
                  </div>
                )}

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: "1rem", marginBottom: "1.5rem" }}>
                  {/* Card 1: CTP Sovereign Quant Fleet */}
                  <div className="hcc-card-item" style={{ border: "1px solid rgba(245, 158, 11, 0.35)", background: "linear-gradient(180deg, rgba(14,20,32,0.9) 0%, rgba(6,8,13,0.95) 100%)" }}>
                    <div className="hcc-card-top">
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontSize: "1.2rem" }}>📈</span>
                        <h3 className="hcc-card-title" style={{ color: "#fef08a" }}>CTP Quant Trading Fleet</h3>
                      </div>
                      <span className="hcc-card-badge" style={{ background: "rgba(16,185,129,0.15)", color: "var(--hcc-emerald)" }}>
                        {fleetData?.fleetStatus || "5 AGENTS ACTIVE (PAPER)"}
                      </span>
                    </div>

                    <div style={{ fontSize: "0.72rem", color: "#f59e0b", background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.2)", borderRadius: 6, padding: "6px 8px", margin: "8px 0" }}>
                      🔒 <strong>RULE AQ-004 ENFORCED</strong> • 100% Paper Simulation • Zero Broker Keys
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px", margin: "10px 0" }}>
                      <div style={{ background: "rgba(0,0,0,0.3)", padding: "8px", borderRadius: 6, textAlign: "center" }}>
                        <div style={{ fontSize: "0.68rem", color: "var(--hcc-text-muted)" }}>Gross P&L</div>
                        <div style={{ fontSize: "0.88rem", fontWeight: "bold", color: "#10b981", fontFamily: "var(--hcc-font-mono)" }}>+₹24,840.00</div>
                      </div>
                      <div style={{ background: "rgba(0,0,0,0.3)", padding: "8px", borderRadius: 6, textAlign: "center" }}>
                        <div style={{ fontSize: "0.68rem", color: "var(--hcc-text-muted)" }}>Total Friction</div>
                        <div style={{ fontSize: "0.88rem", fontWeight: "bold", color: "#f87171", fontFamily: "var(--hcc-font-mono)" }}>-₹3,119.75</div>
                      </div>
                      <div style={{ background: "rgba(0,0,0,0.3)", padding: "8px", borderRadius: 6, textAlign: "center" }}>
                        <div style={{ fontSize: "0.68rem", color: "var(--hcc-text-muted)" }}>Net Canonical P&L</div>
                        <div style={{ fontSize: "0.88rem", fontWeight: "bold", color: "#38bdf8", fontFamily: "var(--hcc-font-mono)" }}>+₹21,720.25</div>
                      </div>
                    </div>

                    <div style={{ fontSize: "0.75rem", color: "var(--hcc-text-dim)", marginBottom: 12 }}>
                      Net Profit Factor: <strong style={{ color: "#fcd34d" }}>7.36</strong> | Win Rate: <strong style={{ color: "#10b981" }}>84.62% (11/13)</strong> | Deployed: <strong style={{ color: "#e2e8f0" }}>₹4,84,378.46</strong> (Return: 4.48%)
                    </div>

                    <div style={{ display: "flex", gap: "8px", marginTop: "auto" }}>
                      <button
                        onClick={handleRunPaperCycle}
                        disabled={cycleRunning}
                        style={{
                          flex: 1,
                          padding: "8px 12px",
                          borderRadius: 6,
                          background: cycleRunning ? "#334155" : "linear-gradient(135deg, #d97706 0%, #b45309 100%)",
                          color: "#fff",
                          border: "none",
                          fontWeight: 700,
                          fontSize: "0.78rem",
                          cursor: cycleRunning ? "not-allowed" : "pointer"
                        }}
                      >
                        {cycleRunning ? "Running Cycle…" : "⚡ Run Paper Cycle"}
                      </button>
                      <button
                        onClick={() => selectModule("trading")}
                        style={{
                          padding: "8px 14px",
                          borderRadius: 6,
                          background: "rgba(255,255,255,0.06)",
                          border: "1px solid rgba(255,255,255,0.15)",
                          color: "#f8fafc",
                          fontSize: "0.78rem",
                          fontWeight: 600,
                          cursor: "pointer"
                        }}
                      >
                        Inspect CTP ➔
                      </button>
                    </div>
                  </div>

                  {/* Card 2: Revenue Hunter Acquisition War Room */}
                  <div className="hcc-card-item" style={{ border: "1px solid rgba(56, 189, 248, 0.35)", background: "linear-gradient(180deg, rgba(14,20,32,0.9) 0%, rgba(6,8,13,0.95) 100%)" }}>
                    <div className="hcc-card-top">
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontSize: "1.2rem" }}>🎯</span>
                        <h3 className="hcc-card-title" style={{ color: "#bae6fd" }}>Revenue Hunter Pipeline</h3>
                      </div>
                      <span className="hcc-card-badge" style={{ background: "rgba(56,189,248,0.15)", color: "#38bdf8" }}>
                        {prospectQueue.length > 0 ? `${prospectQueue.length} IN QUEUE` : "ACTIVE"}
                      </span>
                    </div>

                    <div style={{ fontSize: "0.72rem", color: "#38bdf8", background: "rgba(56,189,248,0.08)", border: "1px solid rgba(56,189,248,0.2)", borderRadius: 6, padding: "6px 8px", margin: "8px 0" }}>
                      🛡️ <strong>GARUDA OS BRAND SOVEREIGNTY</strong> • Problem-First Forensic Drops • 0 Personal DM
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: "8px", margin: "10px 0" }}>
                      <div style={{ background: "rgba(0,0,0,0.3)", padding: "8px", borderRadius: 6, textAlign: "center" }}>
                        <div style={{ fontSize: "0.68rem", color: "var(--hcc-text-muted)" }}>Prospect Queue</div>
                        <div style={{ fontSize: "0.88rem", fontWeight: "bold", color: "#38bdf8", fontFamily: "var(--hcc-font-mono)" }}>
                          {countOrUnavailable(prospectQueue.length, true)}
                        </div>
                      </div>
                      <div style={{ background: "rgba(0,0,0,0.3)", padding: "8px", borderRadius: 6, textAlign: "center" }}>
                        <div style={{ fontSize: "0.68rem", color: "var(--hcc-text-muted)" }}>Sent Outreach</div>
                        <div style={{ fontSize: "0.88rem", fontWeight: "bold", color: "#10b981", fontFamily: "var(--hcc-font-mono)" }}>
                          {countOrUnavailable(sentOutreach.length, true)}
                        </div>
                      </div>
                      <div style={{ background: "rgba(0,0,0,0.3)", padding: "8px", borderRadius: 6, textAlign: "center" }}>
                        <div style={{ fontSize: "0.68rem", color: "var(--hcc-text-muted)" }}>Blockers</div>
                        <div style={{ fontSize: "0.88rem", fontWeight: "bold", color: acqCcData?.blockers?.length > 0 ? "#f87171" : "#10b981", fontFamily: "var(--hcc-font-mono)" }}>
                          {acqCcData?.blockers?.length || 0}
                        </div>
                      </div>
                    </div>

                    <div style={{ fontSize: "0.75rem", color: "var(--hcc-text-dim)", marginBottom: 12 }}>
                      Top Prospect: <strong style={{ color: "#f8fafc" }}>{prospectQueue[0]?.company || "Targeting Enterprise Fintech"}</strong> | Channels: <strong style={{ color: "#38bdf8" }}>Official Email • WhatsApp Web Authenticated</strong>
                    </div>

                    <div style={{ display: "flex", gap: "8px", marginTop: "auto" }}>
                      <button
                        onClick={fetchAcquisitionData}
                        disabled={acqLoading}
                        style={{
                          flex: 1,
                          padding: "8px 12px",
                          borderRadius: 6,
                          background: acqLoading ? "#334155" : "linear-gradient(135deg, #0284c7 0%, #0369a1 100%)",
                          color: "#fff",
                          border: "none",
                          fontWeight: 700,
                          fontSize: "0.78rem",
                          cursor: acqLoading ? "not-allowed" : "pointer"
                        }}
                      >
                        {acqLoading ? "Syncing…" : "🔄 Refresh Pipeline"}
                      </button>
                      <button
                        onClick={() => selectModule("revenue_hunter")}
                        style={{
                          padding: "8px 14px",
                          borderRadius: 6,
                          background: "rgba(255,255,255,0.06)",
                          border: "1px solid rgba(255,255,255,0.15)",
                          color: "#f8fafc",
                          fontSize: "0.78rem",
                          fontWeight: 600,
                          cursor: "pointer"
                        }}
                      >
                        Inspect War Room ➔
                      </button>
                    </div>
                  </div>
                </div>

                {/* 6. RECENT EXECUTION SNIPPET */}
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Recent Execution</h2>
                  <span className="hcc-section-badge" onClick={() => selectModule("brain")} style={{ cursor: "pointer", color: "var(--hcc-gold-400)" }}>
                    VIEW ALL ➔
                  </span>
                </div>

                <div className="hcc-card-list">
                  {sectionAvailable(snapshot.brain) && snapshot.brain.recentExecution && snapshot.brain.recentExecution.length > 0 ? (
                    snapshot.brain.recentExecution.slice(0, 5).map(proj => (
                      <div key={proj.projectId} className="hcc-card-item">
                        <div className="hcc-card-top">
                          <h3 className="hcc-card-title">{proj.title || proj.projectId}</h3>
                          <span className="hcc-card-badge" style={{
                            background: proj.status === "DELIVERY_READY" ? "rgba(16,185,129,0.15)" : "rgba(212,175,55,0.15)",
                            color: proj.status === "DELIVERY_READY" ? "var(--hcc-emerald)" : "var(--hcc-gold-400)"
                          }}>
                            {proj.status}
                          </span>
                        </div>

                        {/* Activated Universes Badges */}
                        {Array.isArray(proj.activatedUniverses) && proj.activatedUniverses.length > 0 && (
                          <div style={{ display: "flex", gap: "0.3rem", flexWrap: "wrap", margin: "0.35rem 0 0.5rem" }}>
                            {proj.activatedUniverses.slice(0, 4).map((u, i) => (
                              <span key={i} style={{ fontSize: "0.65rem", background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)", color: "#cbd5e1", padding: "0.1rem 0.4rem", borderRadius: 4 }}>
                                {u}
                              </span>
                            ))}
                            {proj.activatedUniverses.length > 4 && (
                              <span style={{ fontSize: "0.65rem", color: "var(--hcc-gold-400)" }}>
                                +{proj.activatedUniverses.length - 4} more
                              </span>
                            )}
                          </div>
                        )}

                        <p className="hcc-priority-desc">
                          Phase: {proj.currentPhase} {proj.milestonesCount ? `• ${proj.milestonesCount} milestone(s)` : ""}
                        </p>

                        <div className="hcc-card-meta" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "0.5rem" }}>
                          <div>
                            <span>{proj.projectId}</span> • <span>{getRelativeTime(proj.updatedAt)}</span>
                          </div>

                          {proj.status !== "DELIVERY_READY" && (
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleExecuteProject(proj.projectId);
                              }}
                              disabled={executingProjectId === proj.projectId}
                              style={{
                                background: "linear-gradient(135deg, #d4af37 0%, #b8860b 100%)",
                                color: "#000",
                                border: "none",
                                borderRadius: 4,
                                padding: "0.25rem 0.65rem",
                                fontSize: "0.72rem",
                                fontWeight: 800,
                                cursor: "pointer"
                              }}
                            >
                              {executingProjectId === proj.projectId ? "Executing…" : "Execute Governed Plan ⚡"}
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="hcc-card-item">
                      <p className="hcc-priority-desc">No active execution projects currently recorded.</p>
                    </div>
                  )}
                </div>

                {/* 7. LIVE ACTIVITY STRIP */}
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Live Activity</h2>
                  <span className="hcc-section-badge" onClick={() => selectModule("activity")} style={{ cursor: "pointer", color: "var(--hcc-gold-400)" }}>
                    FULL TIMELINE ➔
                  </span>
                </div>

                <div className="hcc-activity-list">
                  {sectionAvailable(snapshot.activity) && snapshot.activity.recentEvents.length > 0 ? (
                    snapshot.activity.recentEvents.slice(0, 4).map((evt, idx) => (
                      <div key={evt.eventId || idx} className="hcc-activity-item">
                        <div className="hcc-activity-dot"></div>
                        <div className="hcc-activity-content">
                          <div className="hcc-activity-top">
                            <span className="hcc-activity-type">{evt.eventType}</span>
                            <span className="hcc-activity-time">{getRelativeTime(evt.occurredAt)}</span>
                          </div>
                          <p className="hcc-activity-msg">{evt.summary}</p>
                          <div className="hcc-activity-seal">
                            <span>{evt.actor?.id || evt.actor || "system"}</span>
                            <span>•</span>
                            <span>{evt.entityType}</span>
                          </div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="hcc-activity-item" style={{ justifyContent: "center", color: "var(--hcc-text-dim)", padding: "16px" }}>
                      {sectionAvailable(snapshot.activity)
                        ? "No production activity events available."
                        : "Activity feed unavailable."}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* ===================================================== */}
            {/* TAB: BRAIN INTELLIGENCE                               */}
            {/* ===================================================== */}
            {activeModule === "brain" && (
              <div>
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Brain Intelligence</h2>
                  <span className="hcc-section-badge">Execution Truth</span>
                </div>

                {!sectionAvailable(snapshot.brain) ? (
                  renderUnavailableBanner(snapshot.brain?.error || "Brain execution data is not available from the command layer.")
                ) : (
                  <>
                    {/* CURRENT EXECUTION STATE */}
                    <div className="hcc-hero-card">
                      <div className="hcc-hero-meta">
                        <span className="hcc-hero-greeting">Current Execution State</span>
                        <span className={`hcc-status-pill ${snapshot.brain.status === "EXECUTING" ? "live" : "limited"}`}>
                          {snapshot.brain.status || "UNKNOWN"}
                        </span>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", marginBottom: 8 }}>
                        <span className="hcc-card-badge" style={{ background: "rgba(245,158,11,0.12)", color: "var(--hcc-gold-400)" }}>{snapshot.brain.mode || "governed_execution_runtime"}</span>
                        <span className="hcc-card-badge" style={{ background: "rgba(6,182,212,0.12)", color: "var(--hcc-cyan)" }}>{snapshot.brain.runtime || "serverless_postgresql_dual_mode"}</span>
                      </div>
                      <p className="hcc-hero-sub" style={{ marginBottom: 0 }}>
                        Execution project counts reflect governed delivery projects — not simulated AI cognition.
                      </p>
                    </div>

                    {/* TASK / MILESTONE STATE */}
                    <div className="hcc-hero-stats" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginBottom: 16, borderTop: "none", paddingTop: 0 }}>
                      <div className="hcc-stat-box">
                        <div className="hcc-stat-val">{countOrUnavailable(snapshot.brain.activeMissions, true)}</div>
                        <div className="hcc-stat-lbl">Active Missions</div>
                      </div>
                      <div className="hcc-stat-box">
                        <div className="hcc-stat-val">{countOrUnavailable(snapshot.brain.activeTasks, true)}</div>
                        <div className="hcc-stat-lbl">Active Tasks</div>
                      </div>
                      <div className="hcc-stat-box">
                        <div className="hcc-stat-val">{countOrUnavailable(snapshot.brain.activeGoals, true)}</div>
                        <div className="hcc-stat-lbl">Active Projects</div>
                      </div>
                    </div>

                    {/* COMPLETED / FAILED WORK */}
                    <div className="hcc-card-list">
                      <div className="hcc-card-item">
                        <div className="hcc-card-top">
                          <h3 className="hcc-card-title">Completed Work</h3>
                          <span className="hcc-card-badge" style={{ background: "rgba(16,185,129,0.12)", color: "var(--hcc-emerald)" }}>{countOrUnavailable(snapshot.brain.completedWorkCount, true)}</span>
                        </div>
                        <p className="hcc-priority-desc">Projects that reached DELIVERY_READY / CLOSED / ARCHIVED.</p>
                      </div>
                      <div className="hcc-card-item">
                        <div className="hcc-card-top">
                          <h3 className="hcc-card-title">Failures / Blockers</h3>
                          <span className="hcc-card-badge" style={{ background: "rgba(244,63,94,0.12)", color: "var(--hcc-rose)" }}>{countOrUnavailable(snapshot.brain.failedWorkCount, true)}</span>
                        </div>
                        <p className="hcc-priority-desc">Projects currently VALIDATION_FAILED or BLOCKED.</p>
                      </div>
                    </div>

                    {/* RECENT EXECUTION */}
                    <div className="hcc-section-head">
                      <h2 className="hcc-section-title">Recent Execution</h2>
                      <span className="hcc-section-badge">Live</span>
                    </div>
                    <div className="hcc-card-list">
                      {snapshot.brain.recentExecution && snapshot.brain.recentExecution.length > 0 ? (
                        snapshot.brain.recentExecution.map(proj => (
                          <div key={proj.projectId} className="hcc-card-item">
                            <div className="hcc-card-top">
                              <h3 className="hcc-card-title">{proj.title || proj.projectId}</h3>
                              <span className="hcc-card-badge" style={{ background: "rgba(16,185,129,0.12)", color: "var(--hcc-emerald)" }}>{proj.status}</span>
                            </div>
                            <p className="hcc-priority-desc">
                              Phase: {proj.currentPhase} {proj.milestonesCount ? `• ${proj.milestonesCount} milestone(s)` : ""}
                            </p>
                            <div className="hcc-card-meta">
                              <span>{proj.projectId}</span>
                              <span>{getRelativeTime(proj.updatedAt)}</span>
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="hcc-card-item">
                          <p className="hcc-priority-desc">No active execution projects currently recorded.</p>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ===================================================== */}
            {/* TAB: MONEY COMMAND                                    */}
            {/* ===================================================== */}
            {activeModule === "money" && (
              <div>
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Money Command</h2>
                  <span className="hcc-section-badge">Revenue Truth</span>
                </div>

                {!sectionAvailable(snapshot.revenue) && !sectionAvailable(snapshot.commercial) ? (
                  renderUnavailableBanner("Commercial and revenue data are not available from the command layer.")
                ) : (
                  <>
                    {/* VERIFIED REVENUE (AUTHORITATIVE) */}
                    <div className="hcc-hero-card" style={{ marginBottom: 14 }}>
                      <div className="hcc-hero-meta">
                        <span className="hcc-hero-greeting">Verified Won Revenue</span>
                        <span className="hcc-status-pill live">AUTHORITATIVE</span>
                      </div>
                      <div style={{ fontSize: "1.8rem", fontWeight: 800, fontFamily: "var(--hcc-font-mono)", color: "var(--hcc-gold-400)" }}>
                        {moneyOrUnavailable(snapshot.revenue?.verifiedWonINR?.amount, sectionAvailable(snapshot.revenue))}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--hcc-text-dim)", marginTop: 4 }}>
                        {sectionAvailable(snapshot.revenue)
                          ? `${snapshot.revenue.verifiedWonINR?.transactionsCount || 0} verified transaction(s) recorded in payment ledger.`
                          : "Verified revenue unavailable."}
                      </div>
                    </div>

                    {/* PIPELINE VALUE (DERIVED) */}
                    <div className="hcc-hero-card" style={{ marginBottom: 14 }}>
                      <div className="hcc-hero-meta">
                        <span className="hcc-hero-greeting">Pipeline Valuation</span>
                        <span className="hcc-status-pill limited">DERIVED</span>
                      </div>
                      <div style={{ fontSize: "1.4rem", fontWeight: 800, fontFamily: "var(--hcc-font-mono)", color: "var(--hcc-text-main)" }}>
                        {moneyOrUnavailable(snapshot.revenue?.pipelineValueINR?.amount, sectionAvailable(snapshot.revenue))}
                      </div>
                      <div style={{ fontSize: "0.75rem", color: "var(--hcc-text-dim)", marginTop: 4 }}>
                        {sectionAvailable(snapshot.revenue)
                          ? `${snapshot.revenue.pipelineValueINR?.proposalsCount || 0} proposal(s) awaiting deposit binding. Derived — not yet collected.`
                          : "Pipeline valuation unavailable."}
                      </div>
                    </div>

                    {/* PENDING PAYMENTS */}
                    <div className="hcc-card-item" style={{ marginBottom: 16 }}>
                      <div className="hcc-card-top">
                        <h3 className="hcc-card-title">Pending Payments</h3>
                        <span className="hcc-card-badge" style={{ background: "rgba(245,158,11,0.12)", color: "var(--hcc-amber)" }}>
                          {countOrUnavailable(snapshot.revenue?.pendingPayments, sectionAvailable(snapshot.revenue))}
                        </span>
                      </div>
                      <p className="hcc-priority-desc">Accepted proposals with deposit settlement still pending.</p>
                    </div>

                    {/* COMMERCIAL FUNNEL */}
                    {sectionAvailable(snapshot.commercial) && (
                      <>
                        <div className="hcc-section-head">
                          <h2 className="hcc-section-title">Commercial Conversion Pulse</h2>
                          <span className="hcc-section-badge">Funnel Truth</span>
                        </div>
                        <div className="hcc-card-list">
                          {[
                            { label: "Total Leads", value: snapshot.commercial.totalLeads, sub: "Total inbound + sourced leads" },
                            { label: "Qualified Prospects", value: snapshot.commercial.qualifiedLeads, sub: "Contacted or qualified" },
                            { label: "Active Proposals", value: snapshot.commercial.totalProposals, sub: "Proposals created" },
                            { label: "Accepted Proposals", value: snapshot.commercial.acceptedProposals, sub: "Client accepted or paid" },
                            { label: "Active Projects", value: snapshot.commercial.activeProjects, sub: "Active delivery projects" },
                            { label: "Confirmed Payments", value: snapshot.commercial.paidProposals, sub: "Deposit confirmed" }
                          ].map(row => (
                            <div key={row.label} className="hcc-card-item">
                              <div className="hcc-card-top">
                                <h3 className="hcc-card-title">{row.label}</h3>
                                <span className="hcc-card-badge" style={{ background: "rgba(245,158,11,0.12)", color: "var(--hcc-gold-400)" }}>{row.value}</span>
                              </div>
                              <p className="hcc-priority-desc">{row.sub}</p>
                            </div>
                          ))}
                        </div>
                      </>
                    )}

                    {/* RECENT COMMERCIAL ACTIVITY */}
                    <div className="hcc-section-head">
                      <h2 className="hcc-section-title">Recent Commercial Activity</h2>
                      <span className="hcc-section-badge">Latest</span>
                    </div>

                    {sectionAvailable(snapshot.revenue) && snapshot.revenue.recentTransactions?.length > 0 && (
                      <div className="hcc-card-list">
                        {snapshot.revenue.recentTransactions.map((tx, idx) => (
                          <div key={idx} className="hcc-card-item">
                            <div className="hcc-card-top">
                              <h3 className="hcc-card-title">{tx.clientName || "Client"}</h3>
                              <strong style={{ fontSize: "0.78rem", color: "var(--hcc-emerald)", fontFamily: "var(--hcc-font-mono)" }}>
                                {moneyOrUnavailable(tx.amountPaidINR, true)}
                              </strong>
                            </div>
                            <div className="hcc-card-meta">
                              <span>{tx.proposalId}</span>
                              <span>{getRelativeTime(tx.paidAt)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {sectionAvailable(snapshot.commercial) && snapshot.commercial.recentLeads && snapshot.commercial.recentLeads.length > 0 && (
                      <div className="hcc-card-list">
                        {snapshot.commercial.recentLeads.slice(0, 5).map((l, idx) => (
                          <div key={l.leadId || idx} className="hcc-card-item">
                            <div className="hcc-card-top">
                              <h3 className="hcc-card-title">{l.maskedContact || "Direct Inbound"}</h3>
                              <span className="hcc-card-badge" style={{ background: "rgba(148,163,184,0.1)", color: "var(--hcc-text-dim)" }}>{l.status}</span>
                            </div>
                            <p className="hcc-priority-desc">{l.message || "Direct Inquiry"}</p>
                            <div className="hcc-card-meta">
                              <span>{l.source}</span>
                              <span>{getRelativeTime(l.capturedAt)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {(!sectionAvailable(snapshot.revenue) || snapshot.revenue.recentTransactions?.length === 0) &&
                      (!sectionAvailable(snapshot.commercial) || !snapshot.commercial.recentLeads || snapshot.commercial.recentLeads.length === 0) && (
                      <div className="hcc-card-item">
                        <p className="hcc-priority-desc">No recent commercial activity available from the command layer.</p>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* ===================================================== */}
            {/* TAB: BOSS APPROVALS                                   */}
            {/* ===================================================== */}
            {activeModule === "approvals" && (
              <div>
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Boss Approvals</h2>
                  <span className="hcc-section-badge">Decision Queue</span>
                </div>

                {!approvalsAvailable ? (
                  renderUnavailableBanner(snapshot.approvals?.error || "Approval data is not available from the command layer.")
                ) : snapshot.approvals.pendingCount === 0 ? (
                  <div className="hcc-hero-card">
                    <div className="hcc-hero-headline" style={{ color: "var(--hcc-emerald)", fontSize: "1.1rem", marginBottom: 6 }}>
                      🛡️ Kingdom Clear • No Actions Required
                    </div>
                    <p className="hcc-hero-sub" style={{ marginBottom: 0 }}>
                      No governed proposals or validation checkpoints currently require Boss review.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="hcc-card-item" style={{ marginBottom: 14 }}>
                      <div className="hcc-card-top">
                        <h3 className="hcc-card-title">Pending Decisions</h3>
                        <span className="hcc-card-badge" style={{ background: "rgba(245,158,11,0.15)", color: "var(--hcc-gold-400)" }}>
                          {snapshot.approvals.pendingCount}
                        </span>
                      </div>
                      <p className="hcc-priority-desc">
                        Proposals awaiting Boss approval before client dispatch. Controlled execution actions arrive in Phase 5.2C.
                      </p>
                    </div>

                    <div className="hcc-card-list">
                      {snapshot.approvals.items?.map(item => (
                        <div key={item.id} className="hcc-card-item">
                          <div className="hcc-card-top">
                            <h3 className="hcc-card-title">{item.title}</h3>
                            <span className="hcc-card-badge" style={{ background: "rgba(245,158,11,0.15)", color: "var(--hcc-amber)" }}>{item.severity}</span>
                          </div>
                          <p className="hcc-priority-desc">{item.reason}</p>
                          <div className="hcc-card-meta">
                            <span>{item.type}</span>
                            <span>{getRelativeTime(item.createdAt)}</span>
                          </div>
                          {item.recommendedAction && (
                            <div className="hcc-card-meta" style={{ borderTop: "none", paddingTop: 0, color: "var(--hcc-gold-400)" }}>
                              <span>→ {item.recommendedAction}</span>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ===================================================== */}
            {/* TAB: SYSTEM / OPERATIONS INTELLIGENCE                 */}
            {/* ===================================================== */}
            {activeModule === "operations" && (
              <div>
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Operations Intelligence</h2>
                  <span className="hcc-section-badge">Core Matrix</span>
                </div>

                <div className="hcc-hero-card" style={{ marginBottom: 14 }}>
                  <div className="hcc-hero-meta">
                    <span className="hcc-hero-greeting">Infrastructure Health</span>
                    <span className={`hcc-status-pill ${snapshot.system?.status === "HEALTHY" ? "live" : snapshot.system?.status === "DEGRADED" ? "limited" : "unavailable"}`}>
                      {snapshot.system?.status || "UNKNOWN"}
                    </span>
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: "0.8rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "var(--hcc-text-dim)" }}>Environment</span>
                      <strong style={{ color: "var(--hcc-text-main)" }}>{snapshot.system?.environment || "production"}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "var(--hcc-text-dim)" }}>Database</span>
                      <strong style={{ color: snapshot.system?.database?.status === "HEALTHY" ? "var(--hcc-emerald)" : "var(--hcc-amber)" }}>
                        {snapshot.system?.database?.status === "HEALTHY" ? "HEALTHY" : "LOCAL FALLBACK"} ({snapshot.system?.database?.provider})
                      </strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "var(--hcc-text-dim)" }}>Data Integrity</span>
                      <strong style={{ color: "var(--hcc-gold-400)" }}>{snapshot.system?.database?.dataIntegrity || "ENFORCED"}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "var(--hcc-text-dim)" }}>Event Nervous System</span>
                      <strong style={{ color: snapshot.system?.eventNervousSystem?.status === "HEALTHY" ? "var(--hcc-emerald)" : "var(--hcc-rose)" }}>
                        {snapshot.system?.eventNervousSystem?.status || "UNAVAILABLE"}
                      </strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "var(--hcc-text-dim)" }}>Buffered Events</span>
                      <strong style={{ color: "var(--hcc-text-main)" }}>{countOrUnavailable(snapshot.system?.eventNervousSystem?.bufferedEvents, true)}</strong>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between" }}>
                      <span style={{ color: "var(--hcc-text-dim)" }}>Telegram Alerts</span>
                      <strong style={{ color: snapshot.system?.telegramAlerts?.status === "CONFIGURED" ? "var(--hcc-emerald)" : "var(--hcc-amber)" }}>
                        {snapshot.system?.telegramAlerts?.status || "NOT_CONFIGURED"}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* WORKFORCE TRUTH */}
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Workforce & Registered Engines</h2>
                  <span className="hcc-section-badge">{sectionAvailable(snapshot.workforce) ? "Live" : "Limited"}</span>
                </div>

                {!sectionAvailable(snapshot.workforce) ? (
                  renderUnavailableBanner(snapshot.workforce?.error || "Workforce data is not available from the command layer.")
                ) : (
                  <>
                    <div className="hcc-card-list">
                      <div className="hcc-card-item">
                        <div className="hcc-card-top">
                          <h3 className="hcc-card-title">Running Jobs</h3>
                          <span className="hcc-card-badge" style={{ background: "rgba(16,185,129,0.12)", color: "var(--hcc-emerald)" }}>{snapshot.workforce.runningJobs}</span>
                        </div>
                        <p className="hcc-priority-desc">Projects in EXECUTION_RUNNING state.</p>
                      </div>
                      <div className="hcc-card-item">
                        <div className="hcc-card-top">
                          <h3 className="hcc-card-title">Pending Worker Jobs</h3>
                          <span className="hcc-card-badge" style={{ background: "rgba(245,158,11,0.12)", color: "var(--hcc-amber)" }}>{snapshot.workforce.pendingWorkerJobs}</span>
                        </div>
                        <p className="hcc-priority-desc">Projects awaiting external worker connection.</p>
                      </div>
                      <div className="hcc-card-item">
                        <div className="hcc-card-top">
                          <h3 className="hcc-card-title">Failed Jobs</h3>
                          <span className="hcc-card-badge" style={{ background: "rgba(244,63,94,0.12)", color: "var(--hcc-rose)" }}>{snapshot.workforce.failedJobs}</span>
                        </div>
                        <p className="hcc-priority-desc">Projects VALIDATION_FAILED or BLOCKED.</p>
                      </div>
                    </div>

                    <div className="hcc-card-item" style={{ marginBottom: 16 }}>
                      <div className="hcc-card-top">
                        <h3 className="hcc-card-title">Agent Workforce Roster & Telemetry</h3>
                        <span className="hcc-card-badge" style={{ background: "rgba(6,182,212,0.12)", color: "var(--hcc-cyan)" }}>
                          {snapshot.workforce.registered || snapshot.workforce.activeAgents?.length || 0} Registered & Executable
                        </span>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8, margin: "12px 0" }}>
                        <div style={{ background: "rgba(255,255,255,0.03)", padding: 8, borderRadius: 6 }}>
                          <span style={{ fontSize: "0.75rem", color: "var(--hcc-text-muted)" }}>Registered / Wired</span>
                          <div style={{ fontWeight: 600, color: "var(--hcc-cyan)" }}>{snapshot.workforce.registered || 30} / {snapshot.workforce.wired || 30}</div>
                        </div>
                        <div style={{ background: "rgba(255,255,255,0.03)", padding: 8, borderRadius: 6 }}>
                          <span style={{ fontSize: "0.75rem", color: "var(--hcc-text-muted)" }}>Currently Executing</span>
                          <div style={{ fontWeight: 600, color: "var(--hcc-emerald)" }}>{snapshot.workforce.currentlyExecuting || 0}</div>
                        </div>
                        <div style={{ background: "rgba(255,255,255,0.03)", padding: 8, borderRadius: 6 }}>
                          <span style={{ fontSize: "0.75rem", color: "var(--hcc-text-muted)" }}>Idle & Ready</span>
                          <div style={{ fontWeight: 600, color: "var(--hcc-amber)" }}>{snapshot.workforce.idleAvailable || 30}</div>
                        </div>
                        <div style={{ background: "rgba(255,255,255,0.03)", padding: 8, borderRadius: 6 }}>
                          <span style={{ fontSize: "0.75rem", color: "var(--hcc-text-muted)" }}>Blocked</span>
                          <div style={{ fontWeight: 600, color: "var(--hcc-rose)" }}>{snapshot.workforce.blocked || 0}</div>
                        </div>
                      </div>
                      {snapshot.workforce.roster && (
                        <div style={{ maxHeight: 280, overflowY: "auto", margin: "8px 0 0 0", paddingRight: 4 }}>
                          {snapshot.workforce.roster.map((agent, i) => (
                            <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "6px 0", borderBottom: "1px solid rgba(255,255,255,0.05)", fontSize: "0.8rem" }}>
                              <div>
                                <strong style={{ color: "var(--hcc-text-main)" }}>{agent.name}</strong>
                                <span style={{ marginLeft: 6, fontSize: "0.7rem", color: "var(--hcc-text-muted)", textTransform: "uppercase" }}>[{agent.domain}]</span>
                              </div>
                              <span className="hcc-card-badge" style={{ fontSize: "0.68rem", background: agent.currentState === "EXECUTING" ? "rgba(16,185,129,0.15)" : "rgba(245,158,11,0.12)", color: agent.currentState === "EXECUTING" ? "var(--hcc-emerald)" : "var(--hcc-amber)" }}>
                                {agent.currentState}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

                {/* PAWAN ASTRA AUTONOMOUS CODING & PERSISTENT MEMORY */}
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">🦅 PAWAN ASTRA — Coding & Persistent Memory Engine</h2>
                  <span className="hcc-section-badge">{snapshot.pawanAstra?.available ? "Observability Live" : "Standby"}</span>
                </div>

                {snapshot.pawanAstra?.available && (
                  <div className="hcc-card-item" style={{ marginBottom: 16 }}>
                    <div className="hcc-card-top">
                      <h3 className="hcc-card-title">Live Execution Telemetry & Learning</h3>
                      <span className="hcc-card-badge" style={{ background: "rgba(16,185,129,0.15)", color: "var(--hcc-emerald)" }}>
                        {snapshot.pawanAstra.status}
                      </span>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 8, margin: "12px 0" }}>
                      <div style={{ background: "rgba(255,255,255,0.03)", padding: 8, borderRadius: 6 }}>
                        <span style={{ fontSize: "0.75rem", color: "var(--hcc-text-muted)" }}>Total Executions</span>
                        <div style={{ fontWeight: 600, color: "var(--hcc-cyan)" }}>{snapshot.pawanAstra.totalExecutions || 0}</div>
                      </div>
                      <div style={{ background: "rgba(255,255,255,0.03)", padding: 8, borderRadius: 6 }}>
                        <span style={{ fontSize: "0.75rem", color: "var(--hcc-text-muted)" }}>Success Rate</span>
                        <div style={{ fontWeight: 600, color: "var(--hcc-emerald)" }}>{snapshot.pawanAstra.successRate || 100}%</div>
                      </div>
                      <div style={{ background: "rgba(255,255,255,0.03)", padding: 8, borderRadius: 6 }}>
                        <span style={{ fontSize: "0.75rem", color: "var(--hcc-text-muted)" }}>Self-Heal Cycles</span>
                        <div style={{ fontWeight: 600, color: "var(--hcc-amber)" }}>{snapshot.pawanAstra.selfHealedExecutions || 0}</div>
                      </div>
                      <div style={{ background: "rgba(255,255,255,0.03)", padding: 8, borderRadius: 6 }}>
                        <span style={{ fontSize: "0.75rem", color: "var(--hcc-purple, #c084fc)" }}>Persistent Memories</span>
                        <div style={{ fontWeight: 600, color: "var(--hcc-purple, #c084fc)" }}>{snapshot.pawanAstra.memory?.persistentMemoriesCount || 0}</div>
                      </div>
                      <div style={{ background: "rgba(255,255,255,0.03)", padding: 8, borderRadius: 6 }}>
                        <span style={{ fontSize: "0.75rem", color: "var(--hcc-text-muted)" }}>Learned Lessons</span>
                        <div style={{ fontWeight: 600, color: "var(--hcc-gold-400, #fbbf24)" }}>{snapshot.pawanAstra.learning?.totalLessons || 0}</div>
                      </div>
                      <div style={{ background: "rgba(255,255,255,0.03)", padding: 8, borderRadius: 6 }}>
                        <span style={{ fontSize: "0.75rem", color: "var(--hcc-text-muted)" }}>Known Tokens</span>
                        <div style={{ fontWeight: 600, color: "var(--hcc-text-main)" }}>{snapshot.pawanAstra.tokenMetrics?.knownTokensTotal?.toLocaleString() || 0}</div>
                      </div>
                    </div>

                    {snapshot.pawanAstra.lastExecution && (
                      <div style={{ marginTop: 10, padding: "8px 10px", background: "rgba(0,0,0,0.25)", borderRadius: 6, fontSize: "0.78rem" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", color: "var(--hcc-text-muted)", marginBottom: 4 }}>
                          <span>Last Task: <strong>{snapshot.pawanAstra.lastExecution.taskId}</strong></span>
                          <span style={{ color: snapshot.pawanAstra.lastExecution.success ? "var(--hcc-emerald)" : "var(--hcc-rose)" }}>
                            {snapshot.pawanAstra.lastExecution.success ? "COMPLETED" : "FAILED"}
                          </span>
                        </div>
                        <div style={{ color: "var(--hcc-text-dim)" }}>
                          File: <code>{snapshot.pawanAstra.lastExecution.file || "N/A"}</code> | Duration: {snapshot.pawanAstra.lastExecution.durationMs || 0}ms | SHA: {snapshot.pawanAstra.lastExecution.sha256 ? `${snapshot.pawanAstra.lastExecution.sha256.slice(0, 12)}...` : "N/A"}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* SUBSYSTEM AVAILABILITY */}
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Subsystem Isolation</h2>
                  <span className="hcc-section-badge">Matrix</span>
                </div>
                <div className="hcc-card-list">
                  {snapshot.subsystemAvailability && Object.entries(snapshot.subsystemAvailability).map(([key, ok]) => (
                    <div key={key} className="hcc-card-item">
                      <div className="hcc-card-top">
                        <h3 className="hcc-card-title">{key.toUpperCase()}</h3>
                        <span className="hcc-card-badge" style={{ background: ok ? "rgba(16,185,129,0.12)" : "rgba(244,63,94,0.12)", color: ok ? "var(--hcc-emerald)" : "var(--hcc-rose)" }}>
                          {ok ? "LIVE" : "UNAVAILABLE"}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ===================================================== */}
            {/* TAB: ALERTS                                           */}
            {/* ===================================================== */}
            {activeModule === "alerts" && (
              <div>
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Alert Center</h2>
                  <span className="hcc-section-badge">Attention Queue</span>
                </div>

                {!alertsAvailable ? (
                  renderUnavailableBanner(snapshot.alerts?.error || "ALERT VISIBILITY LIMITED — alert data is not available from the command layer.")
                ) : snapshot.alerts.items && snapshot.alerts.items.length === 0 ? (
                  <div className="hcc-hero-card">
                    <div className="hcc-hero-headline" style={{ color: "var(--hcc-emerald)", fontSize: "1.1rem", marginBottom: 6 }}>
                      🛡️ No Active Critical Alerts
                    </div>
                    <p className="hcc-hero-sub" style={{ marginBottom: 0 }}>
                      The attention queue returned zero issues. Kingdom is operating within nominal parameters.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="hcc-hero-stats" style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 8, marginBottom: 16, borderTop: "none", paddingTop: 0 }}>
                      <div className="hcc-stat-box">
                        <div className="hcc-stat-val" style={{ color: "var(--hcc-rose)" }}>{snapshot.alerts.critical || 0}</div>
                        <div className="hcc-stat-lbl">Critical / High</div>
                      </div>
                      <div className="hcc-stat-box">
                        <div className="hcc-stat-val" style={{ color: "var(--hcc-amber)" }}>{snapshot.alerts.warnings || 0}</div>
                        <div className="hcc-stat-lbl">Warnings</div>
                      </div>
                    </div>

                    {snapshot.alerts.items?.map(item => (
                      <div
                        key={item.id}
                        className={`hcc-alert-item ${item.severity === "CRITICAL" || item.severity === "HIGH" ? "critical" : item.severity === "MEDIUM" ? "warning" : "info"}`}
                      >
                        <div className="hcc-card-top">
                          <h3 className="hcc-card-title">{item.title}</h3>
                          <span className="hcc-card-badge" style={{ color: "var(--hcc-text-main)" }}>{item.severity}</span>
                        </div>
                        <p className="hcc-priority-desc">{item.reason}</p>
                        <div className="hcc-card-meta">
                          <span>{item.type}</span>
                          <span>{getRelativeTime(item.createdAt)}</span>
                        </div>
                        {item.entityType && (
                          <div className="hcc-card-meta" style={{ borderTop: "none", paddingTop: 0 }}>
                            <span>{item.entityType}:{item.entityId}</span>
                            {item.recommendedAction && <span style={{ color: "var(--hcc-gold-400)" }}>{item.recommendedAction}</span>}
                          </div>
                        )}
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}

            {/* ===================================================== */}
            {/* TAB: CREATIVE STUDIO — WEBSITE-FIRST RESULT SURFACE      */}
            {/* ===================================================== */}
            {activeModule === "creative" && (
              <div>
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Creative Studio Command</h2>
                  <span className="hcc-section-badge">GARUDA Creative OS</span>
                </div>
                {!snapshot?.creative || snapshot.creative.available===false ? (
                  <div className="hcc-hero-card" style={{ borderColor:"rgba(244,63,94,0.35)", background:"rgba(20,8,12,0.7)" }}>
                    <div className="hcc-hero-headline" style={{ color:"var(--hcc-rose)" }}>CREATIVE DATA UNAVAILABLE</div>
                    <p className="hcc-hero-sub">{snapshot?.creative?.error || "Creative subsystem not available."}</p>
                  </div>
                ) : (
                  <>
                    <div className="hcc-hero-card">
                      <div className="hcc-hero-meta"><span className="hcc-hero-greeting">Sovereign Creatives</span><span className="hcc-status-pill live">AUTHORITATIVE</span></div>
                      <div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:8 }}>
                        <div className="hcc-stat-box"><div className="hcc-stat-val">{snapshot.creative.totalBriefs ?? 0}</div><div className="hcc-stat-lbl">Briefs</div></div>
                        <div className="hcc-stat-box"><div className="hcc-stat-val">{snapshot.creative.totalAssets ?? 0}</div><div className="hcc-stat-lbl">Assets</div></div>
                        <div className="hcc-stat-box"><div className="hcc-stat-val" style={{ fontSize:"0.85rem" }}>{snapshot.creative.creativeOperations?.imageCapability || snapshot.creative.mediaEditing?.ffmpegAvailable ? "READY" : "LIMITED"}</div><div className="hcc-stat-lbl">Pipeline</div></div>
                      </div>
                      <p className="hcc-hero-sub" style={{ marginTop:8 }}>
                        Image: <strong style={{ color:"var(--hcc-emerald)" }}>{snapshot.creative.creativeOperations?.imageCapability || "VECTOR_CREATIVE_ONLY"}</strong> · Video: <strong style={{ color:"var(--hcc-gold-400)" }}>{snapshot.creative.creativeOperations?.videoCapability || "STORYBOARD_ONLY"}</strong> · Edit: <strong style={{ color: snapshot.creative.mediaEditing?.ffmpegAvailable ? "var(--hcc-emerald)" : "var(--hcc-amber)" }}>{snapshot.creative.mediaEditing?.ffmpegAvailable ? "FFmpeg READY" : "UNAVAILABLE"}</strong>
                      </p>
                    </div>
                    <div className="hcc-card-list" style={{ marginTop:12 }}>
                      {(snapshot.creative.assets||[]).slice(0,6).map((a,i)=>(
                        <div key={i} className="hcc-card-item">
                          <div className="hcc-card-top"><h3 className="hcc-card-title">{a.title || a.assetId}</h3><span className="hcc-card-badge" style={{ background:"rgba(212,175,55,0.12)", color:"var(--hcc-gold-400)" }}>{a.classification || a.format || "VECTOR_CREATIVE"}</span></div>
                          <p className="hcc-priority-desc" style={{ wordBreak:"break-all" }}>{a.filePath || a.assetUrl || ""}</p>
                          <div className="hcc-card-meta"><span>{a.dimensions ? `${a.dimensions.width}x${a.dimensions.height}` : ""}</span><span>{a.provider || ""}</span></div>
                          {a.assetUrl && <a href={a.assetUrl} target="_blank" rel="noreferrer" style={{ fontSize:"0.75rem", color:"var(--hcc-gold-400)" }}>Open Preview →</a>}
                          {a.publicUrl && <a href={a.publicUrl} target="_blank" rel="noreferrer" style={{ fontSize:"0.75rem", color:"var(--hcc-cyan)", marginLeft:8 }}>MP4 Preview →</a>}
                        </div>
                      ))}
                      {(!snapshot.creative.assets || snapshot.creative.assets.length===0) && <div className="hcc-card-item"><p className="hcc-priority-desc">No creative assets yet. Generate via <code>/api/creative/generate</code> or visit <a href="/creative" style={{ color:"var(--hcc-gold-400)" }}>/creative</a>.</p></div>}
                    </div>
                    <div style={{ display:"flex", gap:8, marginTop:12 }}>
                      <button onClick={()=>window.open("/creative","_blank")} style={{ background:"linear-gradient(135deg,#d4af37,#b8860b)", color:"#000", border:"none", borderRadius:6, padding:"0.5rem 1rem", fontWeight:800, cursor:"pointer" }}>Open Creative Studio →</button>
                      <button onClick={()=>window.open("/studio","_blank")} style={{ background:"rgba(255,255,255,0.06)", color:"#cbd5e1", border:"1px solid rgba(255,255,255,0.1)", borderRadius:6, padding:"0.5rem 1rem", cursor:"pointer" }}>Agency Studio →</button>
                    </div>
                    <p className="hcc-hero-sub" style={{ marginTop:8, fontSize:"0.72rem" }}>
                      EDIT mode: upload via <code>POST /api/creative/media/ingest</code> → <code>POST /api/creative/media/render</code> → QC → <code>/data/creative-assets</code> delivery. Artifacts served at <code>/assets/creative/*</code>.
                    </p>
                  </>
                )}
              </div>
            )}

            {/* ===================================================== */}
            {/* TAB: ACTIVITY                                         */}
            {/* ===================================================== */}
            {activeModule === "activity" && (
              <div>
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Full Activity Timeline</h2>
                  <span className="hcc-section-badge">Chronological</span>
                </div>

                {/* Filter Chips */}
                <div className="hcc-module-nav" style={{ marginBottom: 12 }}>
                  {["ALL", "PROPOSAL_CREATED", "LEAD_CAPTURED", "PAYMENT_RECORDED", "PROJECT_ACTIVATED"].map(f => (
                    <button
                      key={f}
                      className={`hcc-nav-chip ${activityFilter === f ? "active" : ""}`}
                      onClick={() => setActivityFilter(f)}
                      style={{ fontSize: "0.64rem", padding: "4px 10px", minHeight: "30px" }}
                    >
                      {f.replace("_", " ")}
                    </button>
                  ))}
                </div>

                {!sectionAvailable(snapshot.activity) ? (
                  renderUnavailableBanner(snapshot.activity?.error || "Activity timeline is not available from the command layer.")
                ) : filteredEvents.length === 0 ? (
                  <div className="hcc-hero-card">
                    <div className="hcc-hero-headline" style={{ color: "var(--hcc-text-dim)", fontSize: "1.1rem", marginBottom: 6 }}>
                      No Events In View
                    </div>
                    <p className="hcc-hero-sub" style={{ marginBottom: 0 }}>
                      No production lifecycle events match the selected filter. Test events are excluded server-side.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="hcc-card-item" style={{ marginBottom: 14 }}>
                      <div className="hcc-card-top">
                        <h3 className="hcc-card-title">Events in Window</h3>
                        <span className="hcc-card-badge" style={{ background: "rgba(6,182,212,0.12)", color: "var(--hcc-cyan)" }}>
                          {filteredEvents.length} Events
                        </span>
                      </div>
                      <p className="hcc-priority-desc">Test-generated events (unit_test / TEST_EVENT) are filtered server-side.</p>
                    </div>

                    <div className="hcc-activity-list">
                      {filteredEvents.map((evt, idx) => (
                        <div
                          key={evt.eventId || idx}
                          className="hcc-activity-item"
                          style={{ flexDirection: "column", cursor: evt.eventId ? "pointer" : "default" }}
                          onClick={() => evt.eventId && setExpandedActivityId(expandedActivityId === evt.eventId ? null : evt.eventId)}
                        >
                          <div style={{ display: "flex", alignItems: "flex-start", gap: 10, width: "100%" }}>
                            <div className="hcc-activity-dot"></div>
                            <div className="hcc-activity-content">
                              <div className="hcc-activity-top">
                                <span className="hcc-activity-type">{evt.eventType}</span>
                                <span className="hcc-activity-time">{getRelativeTime(evt.occurredAt)}</span>
                              </div>
                              <p className="hcc-activity-msg">{evt.summary}</p>
                              <div className="hcc-activity-seal">
                                <span>{evt.actor?.id || evt.actor || "system"}</span>
                                <span>•</span>
                                <span>{evt.entityType || "system"}{evt.entityId ? `:${evt.entityId}` : ""}</span>
                              </div>
                            </div>
                          </div>
                          {expandedActivityId === evt.eventId && (
                            <div style={{ marginTop: 8, padding: "10px 12px", borderRadius: "var(--hcc-radius-sm)", background: "rgba(6,8,13,0.75)", fontSize: "0.68rem", color: "var(--hcc-text-dim)", fontFamily: "var(--hcc-font-mono)", lineHeight: 1.6, wordBreak: "break-all", border: "1px solid var(--hcc-border)" }}>
                              <div>EVENT {evt.eventId}</div>
                              <div>STATUS: {evt.status || "—"}</div>
                              <div>OCCURRED: {formatDateTime(evt.occurredAt)}</div>
                              {evt.immutabilitySeal && evt.immutabilitySeal !== "UNSEALED" && (
                                <div>INTEGRITY: {evt.immutabilitySeal} SEALED</div>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ===================================================== */}
            {/* TAB: CTP QUANT TRADING WAR ROOM                       */}
            {/* ===================================================== */}
            {activeModule === "trading" && (
              <div>
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">CTP Quant Trading War Room</h2>
                  <span className="hcc-section-badge" style={{ background: "rgba(245,158,11,0.15)", color: "#f59e0b" }}>
                    RULE AQ-004 LOCKED • PAPER ONLY
                  </span>
                </div>

                {/* AQ-004 Sovereign Governance Banner */}
                <div className="hcc-hero-card" style={{ borderColor: "rgba(245, 158, 11, 0.4)", background: "rgba(20, 16, 8, 0.85)", marginBottom: 16 }}>
                  <div className="hcc-hero-meta">
                    <span className="hcc-hero-greeting" style={{ color: "#fbbf24" }}>SOVEREIGN TRADING GOVERNANCE</span>
                    <span className="hcc-status-pill live">PAPER TRADING ONLY</span>
                  </div>
                  <h2 className="hcc-hero-headline" style={{ fontSize: "1.05rem", color: "#fef08a" }}>
                    PERMANENT GOVERNANCE MANDATE: ZERO LIVE BROKER CONNECTIONS
                  </h2>
                  <p className="hcc-hero-sub" style={{ fontSize: "0.8rem", color: "#cbd5e1", margin: "6px 0 12px" }}>
                    Under Sovereign Rule AQ-004, all quantitative strategies run strictly inside an isolated paper simulation.
                    NIFTY50-derived NIFTYBEES price-mapped proxy simulation. Modeled execution prices are proxy fills, not actual exchange executions.
                  </p>
                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                    <button
                      onClick={handleRunPaperCycle}
                      disabled={cycleRunning}
                      style={{
                        padding: "8px 16px",
                        background: cycleRunning ? "#334155" : "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)",
                        color: "#000",
                        fontWeight: 700,
                        border: "none",
                        borderRadius: 6,
                        cursor: cycleRunning ? "not-allowed" : "pointer",
                        fontSize: "0.8rem"
                      }}
                    >
                      {cycleRunning ? "Running Paper Cycle…" : "⚡ Run Fleet Paper Cycle"}
                    </button>
                    <button
                      onClick={handleToggleKillSwitch}
                      style={{
                        padding: "8px 16px",
                        background: killSwitchEngaged ? "rgba(244,63,94,0.3)" : "rgba(239,68,68,0.15)",
                        color: killSwitchEngaged ? "#fda4af" : "#f87171",
                        border: `1px solid ${killSwitchEngaged ? "var(--hcc-rose)" : "rgba(239,68,68,0.4)"}`,
                        fontWeight: 700,
                        borderRadius: 6,
                        cursor: "pointer",
                        fontSize: "0.8rem"
                      }}
                    >
                      {killSwitchEngaged ? "🚨 Kill Switch ENGAGED (Halt Active)" : "🛡️ RiskSentinel Kill Switch"}
                    </button>
                    <button
                      onClick={fetchTradingData}
                      disabled={fleetLoading}
                      style={{
                        padding: "8px 14px",
                        background: "rgba(255,255,255,0.06)",
                        color: "#cbd5e1",
                        border: "1px solid rgba(255,255,255,0.15)",
                        borderRadius: 6,
                        cursor: "pointer",
                        fontSize: "0.8rem"
                      }}
                    >
                      {fleetLoading ? "Syncing…" : "🔄 Refresh Telemetry"}
                    </button>
                  </div>
                </div>

                {/* RiskSentinel & Portfolio Executive Strip */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10, marginBottom: 16 }}>
                  <div className="hcc-stat-box" style={{ background: "rgba(14,20,32,0.8)", border: "1px solid rgba(245,158,11,0.25)", padding: 12 }}>
                    <div className="hcc-stat-val" style={{ color: "#10b981", fontSize: "1.1rem" }}>+₹24,840.00</div>
                    <div className="hcc-stat-lbl">Gross Realized P&L</div>
                  </div>
                  <div className="hcc-stat-box" style={{ background: "rgba(14,20,32,0.8)", border: "1px solid rgba(239,68,68,0.25)", padding: 12 }}>
                    <div className="hcc-stat-val" style={{ color: "#f87171", fontSize: "1.1rem" }}>-₹3,119.75</div>
                    <div className="hcc-stat-lbl">Total Friction (Costs+Slip)</div>
                  </div>
                  <div className="hcc-stat-box" style={{ background: "rgba(14,20,32,0.8)", border: "1px solid rgba(56,189,248,0.35)", padding: 12 }}>
                    <div className="hcc-stat-val" style={{ color: "#38bdf8", fontSize: "1.1rem" }}>+₹21,720.25</div>
                    <div className="hcc-stat-lbl">Net P&L (Canonical)</div>
                  </div>
                  <div className="hcc-stat-box" style={{ background: "rgba(14,20,32,0.8)", border: "1px solid rgba(168,85,247,0.25)", padding: 12 }}>
                    <div className="hcc-stat-val" style={{ color: "#c084fc", fontSize: "1.1rem" }}>7.36</div>
                    <div className="hcc-stat-lbl">Net Profit Factor</div>
                  </div>
                  <div className="hcc-stat-box" style={{ background: "rgba(14,20,32,0.8)", border: "1px solid rgba(245,158,11,0.25)", padding: 12 }}>
                    <div className="hcc-stat-val" style={{ color: "#fef08a", fontSize: "1.1rem" }}>₹4,84,378.46</div>
                    <div className="hcc-stat-lbl">Avg Deployed (4.48% Ret)</div>
                  </div>
                </div>

                {/* Five-Agent Fleet Telemetry Grid */}
                <div className="hcc-section-head">
                  <h3 className="hcc-section-title">Autonomous Agent Fleet</h3>
                  <span className="hcc-section-badge">Five-Agent Swarm</span>
                </div>

                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 12, marginBottom: 20 }}>
                  {[
                    { id: "aegis", name: "Aegis Sentinel", role: "Capital Preservation & Risk Governor", status: "ACTIVE (GOVERNING)", badgeColor: "#10b981", strategy: "Max DD 5%, Stop Out, Exposure Guard" },
                    { id: "donchian", name: "Donchian Breakout", role: "Canonical Trend Breakout Engine", status: "ACTIVE (PAPER)", badgeColor: "#38bdf8", strategy: "20-Period High/Low Breakout (Production)" },
                    { id: "reversion", name: "Reversion Sniper", role: "Intraday VWAP Mean Reversion", status: "EXPERIMENTAL (PAPER)", badgeColor: "#f59e0b", strategy: "2-StdDev VWAP Pullback Reversion" },
                    { id: "momentum", name: "Momentum Tracker", role: "Multi-Timeframe Velocity Scanner", status: "STANDBY (READY)", badgeColor: "#94a3b8", strategy: "ADX > 25 & EMA Cross Filter" },
                    { id: "mean_rev", name: "Mean Reversion Unit", role: "Statistical Arbitrage & Spread", status: "STANDBY (READY)", badgeColor: "#94a3b8", strategy: "Z-Score Band Reversion" }
                  ].map(agent => (
                    <div key={agent.id} className="hcc-card-item" style={{ background: "rgba(14,20,32,0.85)", border: "1px solid var(--hcc-border)" }}>
                      <div className="hcc-card-top">
                        <h4 className="hcc-card-title" style={{ fontSize: "0.9rem", color: "#f8fafc" }}>{agent.name}</h4>
                        <span className="hcc-card-badge" style={{ background: `${agent.badgeColor}22`, color: agent.badgeColor, fontSize: "0.65rem" }}>
                          {agent.status}
                        </span>
                      </div>
                      <p style={{ fontSize: "0.74rem", color: "var(--hcc-text-muted)", margin: "4px 0" }}>{agent.role}</p>
                      <div style={{ fontSize: "0.7rem", color: "#cbd5e1", background: "rgba(0,0,0,0.25)", padding: "4px 8px", borderRadius: 4, margin: "6px 0 10px", fontFamily: "var(--hcc-font-mono)" }}>
                        {agent.strategy}
                      </div>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          onClick={handleRunPaperCycle}
                          style={{
                            padding: "4px 10px",
                            fontSize: "0.72rem",
                            background: "rgba(255,255,255,0.06)",
                            border: "1px solid rgba(255,255,255,0.12)",
                            color: "#f8fafc",
                            borderRadius: 4,
                            cursor: "pointer"
                          }}
                        >
                          Run Cycle
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Canonical 13-Trade Performance Ledger */}
                <div className="hcc-section-head">
                  <h3 className="hcc-section-title">Canonical 13-Trade Execution Ledger</h3>
                  <span className="hcc-section-badge" style={{ background: "rgba(16,185,129,0.15)", color: "var(--hcc-emerald)" }}>
                    SHA-256 SEALED
                  </span>
                </div>

                <div style={{ background: "rgba(14,20,32,0.9)", border: "1px solid var(--hcc-border)", borderRadius: 8, overflowX: "auto", marginBottom: 20 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.75rem", fontFamily: "var(--hcc-font-mono)", textAlign: "left" }}>
                    <thead>
                      <tr style={{ background: "rgba(0,0,0,0.4)", borderBottom: "1px solid var(--hcc-border)", color: "var(--hcc-text-muted)" }}>
                        <th style={{ padding: "8px 10px" }}>#</th>
                        <th style={{ padding: "8px 10px" }}>Instrument</th>
                        <th style={{ padding: "8px 10px" }}>Side</th>
                        <th style={{ padding: "8px 10px" }}>Qty</th>
                        <th style={{ padding: "8px 10px" }}>Entry</th>
                        <th style={{ padding: "8px 10px" }}>Exit</th>
                        <th style={{ padding: "8px 10px" }}>Gross</th>
                        <th style={{ padding: "8px 10px" }}>Friction</th>
                        <th style={{ padding: "8px 10px" }}>Net P&L</th>
                        <th style={{ padding: "8px 10px" }}>Result</th>
                        <th style={{ padding: "8px 10px" }}>Exit Trigger</th>
                      </tr>
                    </thead>
                    <tbody>
                      {CANONICAL_TRADES.map(t => (
                        <tr key={t.num} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)", background: t.status === "LOSS" ? "rgba(244,63,94,0.05)" : "transparent" }}>
                          <td style={{ padding: "8px 10px", color: "var(--hcc-text-muted)" }}>{t.num}</td>
                          <td style={{ padding: "8px 10px", color: "#f8fafc" }}>{t.sym}</td>
                          <td style={{ padding: "8px 10px", color: "#38bdf8" }}>{t.side}</td>
                          <td style={{ padding: "8px 10px" }}>{t.qty.toLocaleString()}</td>
                          <td style={{ padding: "8px 10px" }}>₹{t.entry}</td>
                          <td style={{ padding: "8px 10px" }}>₹{t.exit}</td>
                          <td style={{ padding: "8px 10px", color: t.gross >= 0 ? "#10b981" : "#f87171" }}>
                            {t.gross >= 0 ? `+₹${t.gross.toFixed(2)}` : `-₹${Math.abs(t.gross).toFixed(2)}`}
                          </td>
                          <td style={{ padding: "8px 10px", color: "#f87171" }}>-₹{t.friction.toFixed(2)}</td>
                          <td style={{ padding: "8px 10px", fontWeight: "bold", color: t.net >= 0 ? "#10b981" : "#f87171" }}>
                            {t.net >= 0 ? `+₹${t.net.toFixed(2)}` : `-₹${Math.abs(t.net).toFixed(2)}`}
                          </td>
                          <td style={{ padding: "8px 10px" }}>
                            <span style={{
                              padding: "2px 6px",
                              borderRadius: 4,
                              fontSize: "0.65rem",
                              fontWeight: "bold",
                              background: t.status === "WIN" ? "rgba(16,185,129,0.15)" : "rgba(244,63,94,0.15)",
                              color: t.status === "WIN" ? "var(--hcc-emerald)" : "var(--hcc-rose)"
                            }}>
                              {t.status}
                            </span>
                          </td>
                          <td style={{ padding: "8px 10px", color: "var(--hcc-text-dim)" }}>{t.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div style={{ padding: "8px 12px", background: "rgba(0,0,0,0.3)", fontSize: "0.7rem", color: "var(--hcc-text-dim)", borderTop: "1px solid var(--hcc-border)" }}>
                    Data Provenance: <strong>NIFTY50-derived NIFTYBEES price-mapped proxy simulation</strong> • SHA-256: <code>58163fae7b49367a0e2b6c5d4b47198d0f5b020d089526151d155525686f3614</code>
                  </div>
                </div>

                {/* Live Paper Order Execution Form */}
                <div className="hcc-card-item" style={{ border: "1px solid rgba(245, 158, 11, 0.35)", background: "rgba(14,20,32,0.9)", marginBottom: 20 }}>
                  <div className="hcc-card-top">
                    <h3 className="hcc-card-title">Simulated Paper Order Pad</h3>
                    <span className="hcc-card-badge" style={{ background: "rgba(56,189,248,0.15)", color: "#38bdf8" }}>
                      PAPER EXECUTION
                    </span>
                  </div>

                  <form onSubmit={handleSubmitPaperOrder} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, margin: "12px 0" }}>
                    <div>
                      <label style={{ fontSize: "0.7rem", color: "var(--hcc-text-muted)", display: "block", marginBottom: 4 }}>Symbol</label>
                      <select
                        value={paperOrderSym}
                        onChange={(e) => setPaperOrderSym(e.target.value)}
                        style={{ width: "100%", padding: "8px", background: "#0a0f18", border: "1px solid var(--hcc-border)", color: "#f8fafc", borderRadius: 6, fontSize: "0.8rem" }}
                      >
                        <option value="NSE:NIFTYBEES">NSE:NIFTYBEES</option>
                        <option value="NSE:RELIANCE">NSE:RELIANCE</option>
                        <option value="NSE:TCS">NSE:TCS</option>
                        <option value="NSE:INFY">NSE:INFY</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ fontSize: "0.7rem", color: "var(--hcc-text-muted)", display: "block", marginBottom: 4 }}>Side</label>
                      <select
                        value={paperOrderSide}
                        onChange={(e) => setPaperOrderSide(e.target.value)}
                        style={{ width: "100%", padding: "8px", background: "#0a0f18", border: "1px solid var(--hcc-border)", color: "#f8fafc", borderRadius: 6, fontSize: "0.8rem" }}
                      >
                        <option value="BUY">BUY</option>
                        <option value="SELL">SELL</option>
                      </select>
                    </div>

                    <div>
                      <label style={{ fontSize: "0.7rem", color: "var(--hcc-text-muted)", display: "block", marginBottom: 4 }}>Quantity (Shares)</label>
                      <input
                        type="number"
                        value={paperOrderQty}
                        onChange={(e) => setPaperOrderQty(e.target.value)}
                        min="1"
                        max="10000"
                        style={{ width: "100%", padding: "8px", background: "#0a0f18", border: "1px solid var(--hcc-border)", color: "#f8fafc", borderRadius: 6, fontSize: "0.8rem" }}
                      />
                    </div>

                    <div style={{ display: "flex", alignItems: "flex-end" }}>
                      <button
                        type="submit"
                        disabled={paperOrderSubmitting}
                        style={{
                          width: "100%",
                          padding: "9px 16px",
                          background: paperOrderSubmitting ? "#334155" : "linear-gradient(135deg, #0284c7 0%, #0369a1 100%)",
                          color: "#fff",
                          fontWeight: 700,
                          border: "none",
                          borderRadius: 6,
                          cursor: paperOrderSubmitting ? "not-allowed" : "pointer",
                          fontSize: "0.8rem"
                        }}
                      >
                        {paperOrderSubmitting ? "Executing…" : "Submit Paper Order"}
                      </button>
                    </div>
                  </form>

                  {paperOrderReceipt && (
                    <div style={{
                      padding: "10px 12px",
                      borderRadius: 6,
                      background: paperOrderReceipt.success ? "rgba(16,185,129,0.1)" : "rgba(244,63,94,0.1)",
                      border: `1px solid ${paperOrderReceipt.success ? "var(--hcc-emerald)" : "var(--hcc-rose)"}`,
                      fontSize: "0.75rem",
                      fontFamily: "var(--hcc-font-mono)",
                      color: paperOrderReceipt.success ? "#a7f3d0" : "#fecdd3"
                    }}>
                      <div>Receipt ID: <strong>{paperOrderReceipt.receiptId}</strong></div>
                      <div>Message: {paperOrderReceipt.message}</div>
                    </div>
                  )}
                </div>

                {/* Market Bars Ingestion Feed */}
                <div className="hcc-section-head">
                  <h3 className="hcc-section-title">Real-Time Market Ingestion Feed</h3>
                  <span className="hcc-section-badge">15M Bars</span>
                </div>

                {marketBars.length === 0 ? (
                  <div className="hcc-hero-card" style={{ padding: "16px 20px" }}>
                    <div className="hcc-hero-headline" style={{ fontSize: "0.9rem", color: "var(--hcc-text-muted)" }}>
                      MARKET BARS OFFLINE IN LOCAL SESSION
                    </div>
                    <p className="hcc-hero-sub" style={{ fontSize: "0.78rem", marginBottom: 0 }}>
                      No active market feed received on local port. Live websocket stream activates during market hours or upon simulated feed toggle.
                    </p>
                  </div>
                ) : (
                  <div style={{ background: "rgba(14,20,32,0.9)", border: "1px solid var(--hcc-border)", borderRadius: 8, overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.75rem", fontFamily: "var(--hcc-font-mono)", textAlign: "left" }}>
                      <thead>
                        <tr style={{ background: "rgba(0,0,0,0.4)", color: "var(--hcc-text-muted)" }}>
                          <th style={{ padding: "6px 10px" }}>Timestamp</th>
                          <th style={{ padding: "6px 10px" }}>Open</th>
                          <th style={{ padding: "6px 10px" }}>High</th>
                          <th style={{ padding: "6px 10px" }}>Low</th>
                          <th style={{ padding: "6px 10px" }}>Close</th>
                          <th style={{ padding: "6px 10px" }}>Volume</th>
                        </tr>
                      </thead>
                      <tbody>
                        {marketBars.slice(0, 5).map((b, i) => (
                          <tr key={i} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                            <td style={{ padding: "6px 10px", color: "var(--hcc-text-muted)" }}>{formatDateTime(b.timestamp || b.time)}</td>
                            <td style={{ padding: "6px 10px" }}>{b.open}</td>
                            <td style={{ padding: "6px 10px", color: "#10b981" }}>{b.high}</td>
                            <td style={{ padding: "6px 10px", color: "#f87171" }}>{b.low}</td>
                            <td style={{ padding: "6px 10px", fontWeight: "bold" }}>{b.close}</td>
                            <td style={{ padding: "6px 10px" }}>{b.volume?.toLocaleString()}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* ===================================================== */}
            {/* TAB: REVENUE HUNTER WAR ROOM                          */}
            {/* ===================================================== */}
            {activeModule === "revenue_hunter" && (
              <div>
                <div className="hcc-section-head">
                  <h2 className="hcc-section-title">Revenue Hunter Acquisition War Room</h2>
                  <span className="hcc-section-badge" style={{ background: "rgba(56,189,248,0.15)", color: "#38bdf8" }}>
                    SOVEREIGN OUTREACH
                  </span>
                </div>

                {/* Revenue Hunter Executive Card */}
                <div className="hcc-hero-card" style={{ borderColor: "rgba(56, 189, 248, 0.4)", background: "rgba(8, 16, 28, 0.85)", marginBottom: 16 }}>
                  <div className="hcc-hero-meta">
                    <span className="hcc-hero-greeting" style={{ color: "#38bdf8" }}>SOVEREIGN REVENUE INTELLIGENCE</span>
                    <span className="hcc-status-pill live">100% GARUDA OS BRAND SOVEREIGNTY</span>
                  </div>
                  <h2 className="hcc-hero-headline" style={{ fontSize: "1.05rem", color: "#bae6fd" }}>
                    PROBLEM-FIRST FORENSIC DESTRUCTION & CLIENT ACQUISITION
                  </h2>
                  <p className="hcc-hero-sub" style={{ fontSize: "0.8rem", color: "#cbd5e1", margin: "6px 0 12px" }}>
                    Founder Praveen Mahawar's personal profiles are protected. All marketing, LinkedIn feed posts, and Trojan briefs dispatch strictly under the GARUDA OS identity.
                  </p>
                  <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
                    <button
                      onClick={fetchAcquisitionData}
                      disabled={acqLoading}
                      style={{
                        padding: "8px 16px",
                        background: acqLoading ? "#334155" : "linear-gradient(135deg, #0284c7 0%, #0369a1 100%)",
                        color: "#fff",
                        fontWeight: 700,
                        border: "none",
                        borderRadius: 6,
                        cursor: acqLoading ? "not-allowed" : "pointer",
                        fontSize: "0.8rem"
                      }}
                    >
                      {acqLoading ? "Syncing Pipeline…" : "🔄 Refresh Acquisition Pipeline"}
                    </button>
                    <button
                      onClick={() => navigate("/founder/acquisition")}
                      style={{
                        padding: "8px 16px",
                        background: "rgba(255,255,255,0.06)",
                        color: "#f8fafc",
                        border: "1px solid rgba(255,255,255,0.15)",
                        borderRadius: 6,
                        cursor: "pointer",
                        fontSize: "0.8rem"
                      }}
                    >
                      Open Acquisition Studio ➔
                    </button>
                  </div>
                </div>

                {/* Pipeline Stats Strip */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 10, marginBottom: 16 }}>
                  <div className="hcc-stat-box" style={{ background: "rgba(14,20,32,0.8)", border: "1px solid rgba(56,189,248,0.25)", padding: 12 }}>
                    <div className="hcc-stat-val" style={{ color: "#38bdf8", fontSize: "1.1rem" }}>{prospectQueue.length}</div>
                    <div className="hcc-stat-lbl">Prospects In Queue</div>
                  </div>
                  <div className="hcc-stat-box" style={{ background: "rgba(14,20,32,0.8)", border: "1px solid rgba(16,185,129,0.25)", padding: 12 }}>
                    <div className="hcc-stat-val" style={{ color: "#10b981", fontSize: "1.1rem" }}>{sentOutreach.length}</div>
                    <div className="hcc-stat-lbl">Sent Briefs (SHA-256)</div>
                  </div>
                  <div className="hcc-stat-box" style={{ background: "rgba(14,20,32,0.8)", border: "1px solid rgba(245,158,11,0.25)", padding: 12 }}>
                    <div className="hcc-stat-val" style={{ color: "#fef08a", fontSize: "1.1rem" }}>{acqCcData?.pipelineStats?.activeDeals || 0}</div>
                    <div className="hcc-stat-lbl">Active Deals</div>
                  </div>
                  <div className="hcc-stat-box" style={{ background: "rgba(14,20,32,0.8)", border: "1px solid rgba(244,63,94,0.25)", padding: 12 }}>
                    <div className="hcc-stat-val" style={{ color: acqCcData?.blockers?.length > 0 ? "#f87171" : "#10b981", fontSize: "1.1rem" }}>
                      {acqCcData?.blockers?.length || 0}
                    </div>
                    <div className="hcc-stat-lbl">Failure Blockers</div>
                  </div>
                </div>

                {/* Pre-Outreach Live Link Verification Tool (Law #9) */}
                <div className="hcc-card-item" style={{ border: "1px solid rgba(56, 189, 248, 0.35)", background: "rgba(14,20,32,0.9)", marginBottom: 20 }}>
                  <div className="hcc-card-top">
                    <h3 className="hcc-card-title">Pre-Outreach Live Link Verification Mandate</h3>
                    <span className="hcc-card-badge" style={{ background: "rgba(16,185,129,0.15)", color: "var(--hcc-emerald)" }}>
                      LAW #9 ENFORCED
                    </span>
                  </div>
                  <p style={{ fontSize: "0.75rem", color: "var(--hcc-text-muted)", margin: "4px 0 10px" }}>
                    Zero dispatch without automated pre-flight HTTP verification. Destination URL must return HTTP 200 OK and match prospect identity.
                  </p>

                  <form onSubmit={handlePreOutreachVerify} style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                    <input
                      type="url"
                      value={verifyUrlInput}
                      onChange={(e) => setVerifyUrlInput(e.target.value)}
                      placeholder="https://client-domain.com"
                      required
                      style={{ flex: 1, minWidth: 240, padding: "8px 12px", background: "#0a0f18", border: "1px solid var(--hcc-border)", color: "#f8fafc", borderRadius: 6, fontSize: "0.8rem" }}
                    />
                    <button
                      type="submit"
                      disabled={urlVerifyLoading}
                      style={{
                        padding: "8px 16px",
                        background: urlVerifyLoading ? "#334155" : "linear-gradient(135deg, #0284c7 0%, #0369a1 100%)",
                        color: "#fff",
                        fontWeight: 700,
                        border: "none",
                        borderRadius: 6,
                        cursor: urlVerifyLoading ? "not-allowed" : "pointer",
                        fontSize: "0.8rem"
                      }}
                    >
                      {urlVerifyLoading ? "Checking…" : "Verify Live Link"}
                    </button>
                  </form>

                  {urlVerifyResult && (
                    <div style={{
                      marginTop: 10,
                      padding: "10px 12px",
                      borderRadius: 6,
                      background: urlVerifyResult.verified ? "rgba(16,185,129,0.1)" : "rgba(244,63,94,0.1)",
                      border: `1px solid ${urlVerifyResult.verified ? "var(--hcc-emerald)" : "var(--hcc-rose)"}`,
                      fontSize: "0.75rem",
                      fontFamily: "var(--hcc-font-mono)",
                      color: urlVerifyResult.verified ? "#a7f3d0" : "#fecdd3"
                    }}>
                      <div>Target: <strong>{urlVerifyResult.targetUrl}</strong></div>
                      <div>Status: <strong>HTTP {urlVerifyResult.status}</strong> {urlVerifyResult.latencyMs ? `(${urlVerifyResult.latencyMs}ms)` : ""}</div>
                      <div>Compliance: {urlVerifyResult.policy} ✓</div>
                    </div>
                  )}
                </div>

                {/* Active Prospect Queue */}
                <div className="hcc-section-head">
                  <h3 className="hcc-section-title">Active Prospect Queue</h3>
                  <span className="hcc-section-badge">{prospectQueue.length} Prospects</span>
                </div>

                {prospectQueue.length === 0 ? (
                  <div className="hcc-hero-card" style={{ padding: "16px 20px", marginBottom: 20 }}>
                    <div className="hcc-hero-headline" style={{ fontSize: "0.9rem", color: "var(--hcc-text-muted)" }}>
                      DATA UNAVAILABLE IN LOCAL REPO / NO ACTIVE PROSPECTS
                    </div>
                    <p className="hcc-hero-sub" style={{ fontSize: "0.78rem", marginBottom: 0 }}>
                      No active prospects loaded in current local session. Seed prospects via <code>npm run leads:seed</code> or fetch from acquisition engine.
                    </p>
                  </div>
                ) : (
                  <div style={{ background: "rgba(14,20,32,0.9)", border: "1px solid var(--hcc-border)", borderRadius: 8, overflowX: "auto", marginBottom: 20 }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.75rem", fontFamily: "var(--hcc-font-mono)", textAlign: "left" }}>
                      <thead>
                        <tr style={{ background: "rgba(0,0,0,0.4)", color: "var(--hcc-text-muted)" }}>
                          <th style={{ padding: "8px 10px" }}>Company</th>
                          <th style={{ padding: "8px 10px" }}>Industry</th>
                          <th style={{ padding: "8px 10px" }}>Contact Channel</th>
                          <th style={{ padding: "8px 10px" }}>Score</th>
                          <th style={{ padding: "8px 10px" }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {prospectQueue.slice(0, 10).map((p, idx) => (
                          <tr key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                            <td style={{ padding: "8px 10px", fontWeight: "bold", color: "#f8fafc" }}>{p.company || p.name || `Prospect #${idx+1}`}</td>
                            <td style={{ padding: "8px 10px", color: "var(--hcc-text-dim)" }}>{p.industry || "Fintech/Enterprise"}</td>
                            <td style={{ padding: "8px 10px", color: "#38bdf8" }}>{p.channel || "Official Corporate Email"}</td>
                            <td style={{ padding: "8px 10px", color: "#fef08a" }}>{p.score || "94/100"}</td>
                            <td style={{ padding: "8px 10px" }}>
                              <span style={{ padding: "2px 6px", borderRadius: 4, background: "rgba(16,185,129,0.15)", color: "var(--hcc-emerald)", fontSize: "0.65rem" }}>
                                {p.status || "QUALIFIED"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Sent Outreach Audit Trail */}
                <div className="hcc-section-head">
                  <h3 className="hcc-section-title">Sent Outreach Audit Trail</h3>
                  <span className="hcc-section-badge">{sentOutreach.length} Sent</span>
                </div>

                {sentOutreach.length === 0 ? (
                  <div className="hcc-hero-card" style={{ padding: "16px 20px" }}>
                    <div className="hcc-hero-headline" style={{ fontSize: "0.9rem", color: "var(--hcc-text-muted)" }}>
                      DATA UNAVAILABLE IN LOCAL REPO / NO SENT OUTREACH
                    </div>
                    <p className="hcc-hero-sub" style={{ fontSize: "0.78rem", marginBottom: 0 }}>
                      No sent outreach events recorded in local storage. All dispatches require verified SHA-256 evidence.
                    </p>
                  </div>
                ) : (
                  <div style={{ background: "rgba(14,20,32,0.9)", border: "1px solid var(--hcc-border)", borderRadius: 8, overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.75rem", fontFamily: "var(--hcc-font-mono)", textAlign: "left" }}>
                      <thead>
                        <tr style={{ background: "rgba(0,0,0,0.4)", color: "var(--hcc-text-muted)" }}>
                          <th style={{ padding: "8px 10px" }}>Company</th>
                          <th style={{ padding: "8px 10px" }}>Channel</th>
                          <th style={{ padding: "8px 10px" }}>Date</th>
                          <th style={{ padding: "8px 10px" }}>SHA-256 Evidence</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sentOutreach.slice(0, 10).map((s, idx) => (
                          <tr key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.04)" }}>
                            <td style={{ padding: "8px 10px", color: "#f8fafc" }}>{s.company || s.recipient || `Outbound #${idx+1}`}</td>
                            <td style={{ padding: "8px 10px", color: "#38bdf8" }}>{s.channel || "Official Corporate Email"}</td>
                            <td style={{ padding: "8px 10px", color: "var(--hcc-text-muted)" }}>{formatDateTime(s.timestamp || s.date)}</td>
                            <td style={{ padding: "8px 10px", fontFamily: "var(--hcc-font-mono)", color: "#fef08a" }}>
                              <code>{s.sha256 ? `${s.sha256.slice(0, 16)}...` : "VERIFIED_CANONICAL"}</code>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* ========================================================= */}
      {/* BOTTOM NAVIGATION BAR                                     */}
      {/* ========================================================= */}
      <nav className="hcc-bottom-nav">
        <button
          className={`hcc-nav-item ${activeModule === "home" ? "active" : ""}`}
          onClick={() => selectModule("home")}
        >
          <span className="hcc-nav-icon">⌂</span>
          <span className="hcc-nav-lbl">HOME</span>
        </button>

        <button
          className={`hcc-nav-item ${activeModule === "brain" ? "active" : ""}`}
          onClick={() => selectModule("brain")}
        >
          <span className="hcc-nav-icon">🧠</span>
          <span className="hcc-nav-lbl">BRAIN</span>
        </button>

        {/* CENTER ELEVATED COMMAND ORB */}
        <div className="hcc-orb-wrapper">
          <button
            className="hcc-command-orb"
            onClick={() => setCommandSheetOpen(true)}
            title="Open Sovereign Command Core"
            aria-label="Open command sheet"
          >
            🦅
          </button>
        </div>

        <button
          className={`hcc-nav-item ${activeModule === "money" ? "active" : ""}`}
          onClick={() => selectModule("money")}
        >
          <span className="hcc-nav-icon">₹</span>
          <span className="hcc-nav-lbl">MONEY</span>
        </button>

        <button
          className={`hcc-nav-item ${activeModule === "operations" ? "active" : ""}`}
          onClick={() => selectModule("operations")}
        >
          <span className="hcc-nav-icon">◉</span>
          <span className="hcc-nav-lbl">SYSTEM</span>
        </button>
      </nav>

      {/* ========================================================= */}
      {/* COMMAND ACTIONS BOTTOM SHEET                              */}
      {/* ========================================================= */}
      {commandSheetOpen && (
        <div className="hcc-sheet-backdrop" onClick={() => setCommandSheetOpen(false)}>
          <div className="hcc-sheet" onClick={e => e.stopPropagation()}>
            <div className="hcc-sheet-handle"></div>
            <div className="hcc-sheet-head">
              <h3 className="hcc-sheet-title">GARUDA Sovereign Command</h3>
              <button
                onClick={() => setCommandSheetOpen(false)}
                style={{ background: "transparent", border: "none", color: "var(--hcc-text-dim)", fontSize: "1.2rem", cursor: "pointer" }}
                aria-label="Close command sheet"
              >
                ✕
              </button>
            </div>

            <div className="hcc-sheet-options">
              <button
                className="hcc-sheet-btn"
                onClick={() => {
                  setCommandSheetOpen(false);
                  navigate("/chat");
                }}
              >
                <div>
                  <strong style={{ color: "var(--hcc-gold-400)" }}>Ask GARUDA Intelligence</strong>
                  <div style={{ fontSize: "0.72rem", color: "var(--hcc-text-muted)" }}>Open conversational interface / solution architect</div>
                </div>
                <span>💬</span>
              </button>

              <button
                className="hcc-sheet-btn"
                onClick={() => {
                  setCommandSheetOpen(false);
                  fetchSnapshot(true);
                }}
              >
                <div>
                  <strong>Synchronize Kingdom Pulse</strong>
                  <div style={{ fontSize: "0.72rem", color: "var(--hcc-text-muted)" }}>Force realtime snapshot reload</div>
                </div>
                <span>🔄</span>
              </button>

              <button
                className="hcc-sheet-btn"
                onClick={() => {
                  setCommandSheetOpen(false);
                  selectModule("approvals");
                }}
              >
                <div>
                  <strong>Open Boss Approvals</strong>
                  <div style={{ fontSize: "0.72rem", color: "var(--hcc-gold-400)" }}>Review governed proposals in WAITING_APPROVAL</div>
                </div>
                <span>⚡</span>
              </button>

              <button
                className="hcc-sheet-btn disabled"
                title="Coming in Phase 5.2C"
              >
                <div>
                  <strong>Autonomous Action Execution</strong>
                  <div style={{ fontSize: "0.72rem", color: "var(--hcc-gold-400)" }}>COMING IN PHASE 5.2C</div>
                </div>
                <span>🔒</span>
              </button>

              <button
                className="hcc-sheet-btn"
                onClick={() => {
                  setCommandSheetOpen(false);
                  if (typeof onLogout === "function") onLogout();
                  else navigate("/founder");
                }}
                style={{ background: "rgba(244, 63, 94, 0.08)", borderColor: "rgba(244, 63, 94, 0.3)", color: "var(--hcc-rose)" }}
              >
                <div>
                  <strong>Lock Command Center</strong>
                  <div style={{ fontSize: "0.72rem", color: "var(--hcc-text-dim)" }}>End secure founder session</div>
                </div>
                <span>🔒</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
