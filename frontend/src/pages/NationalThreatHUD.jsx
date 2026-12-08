import React, { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";

const GOLD = "#d4af37";
const GOLD_BRIGHT = "#fef08a";
const BG = "#030712";
const PANEL = "rgba(10, 15, 28, 0.86)";
const BORDER = "rgba(212, 175, 55, 0.24)";
const MUTED = "#94a3b8";
const RED = "#ef4444";
const GREEN = "#10b981";
const CYAN = "#38bdf8";
const SECTORS = ["DEFENSE", "TELECOM", "POWER", "FINTECH", "GOV", "ENTERPRISE"];

const SECTOR_COORDS = {
  DEFENSE: { x: 180, y: 58, label: "DEFENSE" },
  TELECOM: { x: 295, y: 112, label: "TELECOM" },
  POWER: { x: 280, y: 215, label: "POWER" },
  FINTECH: { x: 180, y: 256, label: "FINTECH" },
  GOV: { x: 80, y: 215, label: "GOV" },
  ENTERPRISE: { x: 65, y: 112, label: "ENTERPRISE" }
};

async function api(path, method = "GET", body) {
  const localKey = typeof window !== "undefined" ? (window.localStorage.getItem("garuda_founder_key") || "") : "";
  const headers = { "Content-Type": "application/json" };
  if (localKey) headers["x-founder-key"] = localKey;
  const r = await fetch("/api/gci/defense" + path, {
    method,
    credentials: "include",
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) {
    const err = new Error(j.error || `Request failed (${r.status})`);
    err.status = r.status;
    throw err;
  }
  return j.data;
}

const css = `
.gsh-root {
  min-height: 100vh;
  background:
    radial-gradient(circle at 50% 0%, rgba(212,175,55,0.12), transparent 45%),
    radial-gradient(circle at 85% 80%, rgba(239,68,68,0.08), transparent 40%),
    linear-gradient(rgba(212,175,55,0.03) 1px, transparent 1px),
    linear-gradient(90deg, rgba(212,175,55,0.03) 1px, transparent 1px),
    ${BG};
  background-size: 100% 100%, 100% 100%, 36px 36px, 36px 36px, 100% 100%;
  color: #f1f5f9;
  font-family: "Inter", "Segoe UI", system-ui, sans-serif;
  padding: 18px 22px 48px;
  box-sizing: border-box;
}
.gsh-root * { box-sizing: border-box; }
.gsh-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.gsh-topbar {
  display: flex; align-items: center; justify-content: space-between; gap: 14px; flex-wrap: wrap;
  padding: 14px 18px; border-radius: 12px; background: ${PANEL}; border: 1px solid ${BORDER};
  backdrop-filter: blur(16px); box-shadow: 0 12px 40px rgba(0,0,0,0.55);
}
.gsh-brand { display: flex; align-items: center; gap: 12px; }
.gsh-emblem {
  width: 40px; height: 40px; border-radius: 10px; display: grid; place-items: center;
  background: linear-gradient(135deg, rgba(212,175,55,0.25), rgba(212,175,55,0.04));
  border: 1px solid ${GOLD}; color: ${GOLD_BRIGHT}; font-weight: 800; font-size: 16px;
  box-shadow: 0 0 20px rgba(212,175,55,0.22);
}
.gsh-title { font-size: 18px; font-weight: 700; letter-spacing: 0.08em; color: ${GOLD_BRIGHT}; margin: 0; }
.gsh-sub { font-size: 11px; letter-spacing: 0.14em; color: ${MUTED}; text-transform: uppercase; margin-top: 2px; }
.gsh-chips { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.gsh-chip {
  font-size: 11px; padding: 5px 10px; border-radius: 999px;
  background: rgba(15, 23, 42, 0.9); border: 1px solid ${BORDER}; color: #cbd5e1;
  display: inline-flex; align-items: center; gap: 6px;
}
.gsh-dot { width: 7px; height: 7px; border-radius: 50%; display: inline-block; }
.gsh-banner {
  margin-top: 14px; padding: 14px 18px; border-radius: 12px;
  background: linear-gradient(90deg, rgba(212,175,55,0.14), rgba(15,23,42,0.9));
  border: 1px solid ${GOLD}; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;
}
.gsh-hero {
  display: grid; grid-template-columns: 340px minmax(320px, 1fr) 370px; gap: 16px; margin-top: 16px;
}
@media (max-width: 1180px) { .gsh-hero { grid-template-columns: 1fr; } }
.gsh-panel {
  background: ${PANEL}; border: 1px solid ${BORDER}; border-radius: 14px; padding: 16px;
  backdrop-filter: blur(14px); box-shadow: 0 10px 30px rgba(0,0,0,0.45); position: relative;
}
.gsh-panel h2 {
  margin: 0 0 12px; font-size: 12px; letter-spacing: 0.14em; text-transform: uppercase;
  color: ${GOLD}; display: flex; align-items: center; justify-content: space-between;
}
.gsh-reactor-wrap { display: flex; flex-direction: column; align-items: center; padding: 8px 0 12px; }
.gsh-hold {
  width: 176px; height: 176px; border-radius: 50%; border: 2px solid rgba(212,175,55,0.35);
  cursor: pointer; display: grid; place-items: center; color: #fff; font-weight: 700; font-size: 13px;
  letter-spacing: 0.06em; text-transform: uppercase; padding: 0; position: relative;
  background: conic-gradient(${RED} calc(var(--p) * 1%), rgba(212,175,55,0.14) 0);
  box-shadow: 0 0 32px rgba(239,68,68,0.18), inset 0 0 24px rgba(0,0,0,0.8);
  touch-action: none; user-select: none; transition: transform 0.15s ease;
}
.gsh-hold:active:not(:disabled) { transform: scale(0.97); }
.gsh-hold:disabled { opacity: 0.45; cursor: not-allowed; }
.gsh-hold::after {
  content: ""; position: absolute; inset: 12px; border-radius: 50%;
  background: radial-gradient(circle at 50% 35%, #172033, #060a14);
  border: 1px solid rgba(212,175,55,0.35); z-index: 0;
}
.gsh-hold span { position: relative; z-index: 1; padding: 0 20px; text-align: center; line-height: 1.35; }
.gsh-input, .gsh-select, .gsh-textarea {
  width: 100%; background: rgba(4, 8, 18, 0.95); color: #f1f5f9;
  border: 1px solid rgba(212,175,55,0.22); border-radius: 8px; padding: 9px 11px;
  font: inherit; font-size: 13px; margin-bottom: 9px; outline: none;
}
.gsh-input:focus, .gsh-select:focus, .gsh-textarea:focus { border-color: ${GOLD}; }
.gsh-btn {
  background: rgba(212,175,55,0.1); color: ${GOLD_BRIGHT}; border: 1px solid ${GOLD};
  border-radius: 8px; padding: 7px 13px; font-size: 12px; font-weight: 600;
  letter-spacing: 0.04em; cursor: pointer; transition: all 0.15s ease;
}
.gsh-btn:hover:not(:disabled) { background: rgba(212,175,55,0.22); box-shadow: 0 0 14px rgba(212,175,55,0.25); }
.gsh-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.gsh-btn-red { border-color: ${RED}; color: #fecaca; background: rgba(239,68,68,0.12); }
.gsh-sector-pills { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.gsh-pill {
  font-size: 11px; padding: 4px 9px; border-radius: 6px; cursor: pointer;
  border: 1px solid rgba(148,163,184,0.25); background: rgba(15,23,42,0.7); color: ${MUTED};
}
.gsh-pill.active { border-color: ${GOLD}; color: ${GOLD_BRIGHT}; background: rgba(212,175,55,0.16); }
.gsh-kpi-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-top: 12px; }
@media (max-width: 640px) { .gsh-kpi-row { grid-template-columns: repeat(2, 1fr); } }
.gsh-kpi {
  background: rgba(5, 9, 20, 0.85); border: 1px solid rgba(212,175,55,0.18);
  border-radius: 10px; padding: 10px; text-align: center;
}
.gsh-kpi b { display: block; font-size: 20px; color: ${GOLD_BRIGHT}; margin-top: 2px; }
.gsh-kpi span { font-size: 10px; text-transform: uppercase; letter-spacing: 0.1em; color: ${MUTED}; }
.gsh-tabs { display: flex; gap: 8px; flex-wrap: wrap; margin: 18px 0 12px; }
.gsh-tab {
  padding: 8px 14px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer;
  background: rgba(10,15,28,0.8); border: 1px solid rgba(148,163,184,0.2); color: ${MUTED};
}
.gsh-tab.active { border-color: ${GOLD}; color: ${GOLD_BRIGHT}; background: rgba(212,175,55,0.14); }
.gsh-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.gsh-table th { color: ${MUTED}; font-weight: 600; text-align: left; padding: 8px 6px; border-bottom: 1px solid ${BORDER}; font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; }
.gsh-table td { padding: 9px 6px; border-bottom: 1px solid rgba(255,255,255,0.06); vertical-align: middle; }
.gsh-radar-spin { transform-origin: 180px 155px; animation: gshSpin 7s linear infinite; }
@keyframes gshSpin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
`;

function HoldToEngage({ disabled, onEngage }) {
  const [p, setP] = useState(0);
  const raf = useRef(0);
  const t0 = useRef(0);
  const HOLD = 1400;
  const stop = () => { cancelAnimationFrame(raf.current); t0.current = 0; setP(0); };
  const tick = () => {
    const pct = Math.min(100, ((performance.now() - t0.current) / HOLD) * 100);
    setP(pct);
    if (pct >= 100) { stop(); onEngage(); } else raf.current = requestAnimationFrame(tick);
  };
  const start = () => { if (disabled || t0.current) return; t0.current = performance.now(); raf.current = requestAnimationFrame(tick); };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return (
    <button
      type="button"
      className="gsh-hold"
      style={{ "--p": p }}
      aria-label="Hold 1.4s to engage Defense Mode"
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={stop}
      onPointerLeave={stop}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); start(); } }}
      onKeyUp={stop}
    >
      <span>{p > 0 ? `ARMING ${Math.round(p)}%` : "HOLD TO ENGAGE\nDEFENSE MODE"}</span>
    </button>
  );
}

export default function NationalThreatHUD() {
  const navigate = useNavigate();
  const [status, setStatus] = useState(null);
  const [assets, setAssets] = useState([]);
  const [orders, setOrders] = useState([]);
  const [cases, setCases] = useState([]);
  const [incidents, setIncidents] = useState([]);
  const [canaries, setCanaries] = useState([]);
  const [tab, setTab] = useState("ORDERS");

  const [tier, setTier] = useState("SANDBOX");
  const [sectors, setSectors] = useState([]);
  const [ids, setIds] = useState("LOCAL_HOST");
  const [reason, setReason] = useState("");

  const [iocInput, setIocInput] = useState("");
  const [iocResult, setIocResult] = useState(null);
  const [analystBrief, setAnalystBrief] = useState(null);
  const [nodePosture, setNodePosture] = useState(null);
  const [dossierPreview, setDossierPreview] = useState(null);

  const [msg, setMsg] = useState(null);
  const [err, setErr] = useState(null);
  const [istClock, setIstClock] = useState("");

  useEffect(() => {
    const updateClock = () => setIstClock(new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour12: false }) + " IST");
    updateClock();
    const id = setInterval(updateClock, 1000);
    return () => clearInterval(id);
  }, []);

  const load = useCallback(async () => {
    try {
      const s = await api("/status");
      setStatus(s);
      if (!s.role) {
        setErr(null);
        return;
      }
      const [a, o, c, i, cn] = await Promise.all([
        api("/assets"),
        api("/orders"),
        api("/takedowns"),
        api("/incidents"),
        api("/deception/canaries")
      ]);
      setAssets(a);
      setOrders(o);
      setCases(c);
      setIncidents(i);
      setCanaries(cn);
      setErr(null);
    } catch (e) {
      setErr(e.message);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [load]);

  const act = async (fn, okText) => {
    try {
      setMsg(null);
      setErr(null);
      await fn();
      setMsg(okText);
      await load();
    } catch (e) {
      setErr(e.message);
    }
  };

  const toggleSector = (s) => setSectors((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  const isLiveConsent = (a) => a.consent && a.consent.consentStatus === "ACTIVE";
  const activeDefenseCount = orders.filter((o) => o.approval && o.approval.status === "ACTIVE_DEFENSE").length;
  const isolatedCount = assets.filter((a) => a.posture && a.posture.isolationState === "ISOLATED").length;
  const isAuthenticated = Boolean(status && status.role);

  return (
    <div className="gsh-root">
      <style>{css}</style>

      {/* TOP SOVEREIGN COMMAND BAR */}
      <header className="gsh-topbar">
        <div className="gsh-brand">
          <div className="gsh-emblem">G</div>
          <div>
            <h1 className="gsh-title">GARUDA SHIELD // GCI-001</h1>
            <div className="gsh-sub">National Defense-Grade Cyber Intelligence Cockpit (Defensive-Only)</div>
          </div>
        </div>
        <div className="gsh-chips gsh-mono">
          <span className="gsh-chip"><span className="gsh-dot" style={{ background: activeDefenseCount > 0 ? RED : GREEN }} />{activeDefenseCount > 0 ? "DEFENSE ACTIVE" : "STANDBY GUARD"}</span>
          <span className="gsh-chip">ROLE: {status ? (status.role || "LOCKED") : "..."}</span>
          <span className="gsh-chip">DB: {status ? status.storage.toUpperCase() : "..."}</span>
          <span className="gsh-chip" style={{ color: CYAN }}>DISPATCH: {status ? status.dispatcher : "..."}</span>
          <span className="gsh-chip">{istClock}</span>
          <button className="gsh-btn" onClick={() => navigate("/cybershield")}>CyberShield</button>
        </div>
      </header>

      {/* CLEAN FOUNDER / COMMANDER SIGN-IN GATE WHEN ROLE IS NULL */}
      {status && !isAuthenticated && (
        <div className="gsh-banner">
          <div>
            <strong style={{ color: GOLD_BRIGHT, fontSize: 14 }}>Sovereign Command Clearance Required</strong>
            <div style={{ fontSize: 12.5, color: "#cbd5e1", marginTop: 3 }}>
              Aap abhi public/guest session par hain (`role: null`). Defense Mode, Asset Registry, aur Live Host Snapshot chalane ke liye Founder ya Defense Commander session se sign-in karein.
            </div>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="gsh-btn" onClick={() => navigate("/founder")}>Founder Sign-In</button>
            <button className="gsh-btn" onClick={() => navigate("/login")}>Operator Login</button>
          </div>
        </div>
      )}

      {err && <div className="gsh-banner" style={{ borderColor: RED, background: "rgba(239,68,68,0.12)" }}><span style={{ color: "#fecaca", fontSize: 13 }}>{err}</span></div>}
      {msg && <div className="gsh-banner" style={{ borderColor: GREEN, background: "rgba(16,185,129,0.12)" }}><span style={{ color: "#a7f3d0", fontSize: 13 }}>{msg}</span></div>}

      {/* HERO 3-COLUMN TACTICAL GRID */}
      <div className="gsh-hero">
        {/* COL 1: ONE-CLICK DEFENSE MODE REACTOR */}
        <section className="gsh-panel">
          <h2><span>One-Click Defense Mode</span><span className="gsh-mono" style={{ fontSize: 10 }}>2-PERSON GATE</span></h2>
          <div className="gsh-reactor-wrap">
            <HoldToEngage
              disabled={!isAuthenticated || reason.trim().length < 5}
              onEngage={() => act(
                () => api("/orders", "POST", {
                  scope: { tier, sectors, targetAssetIds: ids.split(",").map((x) => x.trim()).filter(Boolean) },
                  actions: { lockdownProfile: "STRICT_DEFENSE", networkIsolation: true, threatFeedPush: true, forensicSnapshot: true, declareIncident: true },
                  reason
                }),
                tier === "SANDBOX" ? "Sandbox drill executed on consented assets." : "DefenseOrder armed — awaiting 2nd Commander approval."
              )}
            />
          </div>
          <select className="gsh-select" value={tier} onChange={(e) => setTier(e.target.value)}>
            <option value="SANDBOX">SANDBOX DRILL (Chosen Assets • 1 Approver)</option>
            <option value="SECTOR">SECTOR DEFENSE (Two-Person Approval)</option>
            <option value="NATIONAL">NATIONAL SHIELD (All Enrolled • Two-Person)</option>
          </select>
          {tier === "SECTOR" && (
            <div className="gsh-sector-pills">
              {SECTORS.map((s) => (
                <button key={s} type="button" className={`gsh-pill ${sectors.includes(s) ? "active" : ""}`} onClick={() => toggleSector(s)}>{s}</button>
              ))}
            </div>
          )}
          {tier !== "NATIONAL" && (
            <input className="gsh-input gsh-mono" placeholder="Asset IDs (e.g. LOCAL_HOST, SRV-01)" value={ids} onChange={(e) => setIds(e.target.value)} />
          )}
          <textarea className="gsh-textarea" rows={2} placeholder="Authorization reason (min 5 chars required)..." value={reason} onChange={(e) => setReason(e.target.value)} />
          <div style={{ fontSize: 11.5, color: MUTED, lineHeight: 1.4 }}>
            Hard Limit: Sirf active signed consent wale assets target honge. Unconsented systems skip &amp; log honge.
          </div>
        </section>

        {/* COL 2: CYBERNETIC THREAT RADAR & SECTOR CONSTELLATION */}
        <section className="gsh-panel" style={{ display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
          <h2><span>National Sector Threat Radar</span><span className="gsh-mono" style={{ fontSize: 10 }}>INDIA-SOVEREIGN TOPOLOGY</span></h2>
          <div style={{ display: "grid", placeItems: "center", padding: "4px 0" }}>
            <svg viewBox="0 0 360 310" style={{ width: "100%", maxWidth: 420, height: "auto" }} aria-label="National Sector Threat Radar">
              <defs>
                <radialGradient id="gshRadarGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="rgba(212,175,55,0.22)" />
                  <stop offset="100%" stopColor="rgba(3,7,18,0)" />
                </radialGradient>
              </defs>
              <circle cx="180" cy="155" r="130" fill="url(#gshRadarGlow)" />
              {[42, 84, 126].map((r) => (
                <circle key={r} cx="180" cy="155" r={r} fill="none" stroke="rgba(212,175,55,0.18)" strokeDasharray="4 4" />
              ))}
              <line x1="50" y1="155" x2="310" y2="155" stroke="rgba(212,175,55,0.12)" />
              <line x1="180" y1="25" x2="180" y2="285" stroke="rgba(212,175,55,0.12)" />
              <g className="gsh-radar-spin">
                <path d="M180,155 L180,29 A126,126 0 0,1 278,76 Z" fill="rgba(212,175,55,0.14)" />
                <line x1="180" y1="155" x2="180" y2="29" stroke={GOLD} strokeWidth="1.5" />
              </g>
              {SECTORS.map((s) => {
                const c = SECTOR_COORDS[s];
                const secAssets = assets.filter((a) => a.sector === s);
                const iso = secAssets.filter((a) => a.posture && a.posture.isolationState === "ISOLATED").length;
                const active = secAssets.filter(isLiveConsent).length;
                const nodeColor = iso > 0 ? RED : active > 0 ? GREEN : GOLD;
                return (
                  <g key={s}>
                    <line x1="180" y1="155" x2={c.x} y2={c.y} stroke="rgba(212,175,55,0.24)" strokeWidth="1" />
                    <circle cx={c.x} cy={c.y} r="14" fill="rgba(10,15,28,0.95)" stroke={nodeColor} strokeWidth="1.8" />
                    <circle cx={c.x} cy={c.y} r="4" fill={nodeColor} />
                    <text x={c.x} y={c.y + 26} textAnchor="middle" fill="#cbd5e1" fontSize="9.5" fontFamily="monospace">{s} ({active}/{iso})</text>
                  </g>
                );
              })}
              <circle cx="180" cy="155" r="20" fill="#060b16" stroke={GOLD} strokeWidth="2" />
              <text x="180" y="158" textAnchor="middle" fill={GOLD_BRIGHT} fontSize="9.5" fontWeight="700" fontFamily="monospace">GARUDA</text>
            </svg>
          </div>
          <div className="gsh-kpi-row gsh-mono">
            <div className="gsh-kpi"><span>Enrolled</span><b>{assets.filter(isLiveConsent).length}</b></div>
            <div className="gsh-kpi"><span>Isolated</span><b style={{ color: isolatedCount > 0 ? RED : GREEN }}>{isolatedCount}</b></div>
            <div className="gsh-kpi"><span>Incidents</span><b style={{ color: incidents.length > 0 ? RED : GOLD_BRIGHT }}>{incidents.length}</b></div>
            <div className="gsh-kpi"><span>Canaries</span><b>{canaries.length}</b></div>
          </div>
        </section>

        {/* COL 3: LIVE HOST POSTURE + IOC RECON + AI CYBER ANALYST */}
        <section className="gsh-panel">
          <h2><span>Live IOC Recon &amp; Host Forensic</span><span className="gsh-mono" style={{ fontSize: 10 }}>SHA-256 VERIFIED</span></h2>
          <input className="gsh-input gsh-mono" placeholder="Inspect URL, domain or IP..." value={iocInput} onChange={(e) => setIocInput(e.target.value)} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
            <button
              className="gsh-btn"
              disabled={!isAuthenticated || !iocInput.trim()}
              onClick={() => act(async () => {
                const res = await api("/intel/inspect-ioc", "POST", { target: iocInput });
                setIocResult(res);
                const brief = await api("/analyst/brief", "POST", { subjectType: "IOC_RECON", payload: res, lang: "hinglish" });
                setAnalystBrief(brief);
              }, "Live IOC recon & AI Analyst briefing ready.")}
            >Inspect IOC + AI Brief</button>
            <button
              className="gsh-btn"
              disabled={!isAuthenticated}
              onClick={() => act(async () => {
                const p = await api("/node/posture");
                setNodePosture(p);
              }, "Live LOCAL_HOST SHA-256 posture captured.")}
            >Local Host Snapshot</button>
          </div>

          {iocResult && (
            <div style={{ padding: 10, borderRadius: 8, background: "rgba(4,8,18,0.9)", border: `1px solid ${iocResult.riskScore >= 40 ? RED : GREEN}`, marginBottom: 10 }}>
              <div className="gsh-mono" style={{ fontSize: 12.5, fontWeight: 700, color: iocResult.riskScore >= 40 ? RED : GREEN }}>
                RISK: {iocResult.riskBand} ({iocResult.riskScore}/100)
              </div>
              <div style={{ fontSize: 11.5, color: MUTED, marginTop: 4 }}>
                Signals: {iocResult.citedSignals.map((s) => s.signal).join(", ") || "No threat markers"}
              </div>
            </div>
          )}

          {analystBrief && (
            <pre className="gsh-mono" style={{ whiteSpace: "pre-wrap", fontSize: 11.5, lineHeight: 1.45, color: "#e2e8f0", background: "rgba(4,8,18,0.95)", border: `1px solid ${BORDER}`, padding: 10, borderRadius: 8, maxHeight: 165, overflowY: "auto", margin: "0 0 10px" }}>
              {analystBrief.brief}
            </pre>
          )}

          {nodePosture ? (
            <div className="gsh-mono" style={{ fontSize: 11.5, color: "#cbd5e1", background: "rgba(4,8,18,0.9)", border: `1px solid ${BORDER}`, padding: 10, borderRadius: 8 }}>
              <div>HOST: <strong style={{ color: GOLD_BRIGHT }}>{nodePosture.hostname}</strong> ({nodePosture.platform}/{nodePosture.arch})</div>
              <div>RAM USED: {nodePosture.memoryUsedPct}% • TCP LISTEN: {nodePosture.listeningPorts.listeningCount}</div>
              <div style={{ color: GREEN, marginTop: 3 }}>SHA-256: {nodePosture.snapshotSha256.slice(0, 24)}...</div>
            </div>
          ) : (
            <div style={{ fontSize: 12, color: MUTED }}>
              {isAuthenticated
                ? "Click 'Local Host Snapshot' to capture real OS, port & SHA-256 forensic telemetry."
                : "Sign in as Founder/Commander to unlock live IOC DNS recon & host telemetry."}
            </div>
          )}
        </section>
      </div>

      {/* BOTTOM TACTICAL COMMAND DECKS */}
      <div className="gsh-tabs">
        {[
          ["ORDERS", `Defense Orders (${orders.length})`],
          ["ASSETS", `Enrolled Assets (${assets.length})`],
          ["DECEPTION", `Deception Grid (${canaries.length})`],
          ["TAKEDOWNS", `Takedown & CERT-In (${cases.length})`]
        ].map(([k, label]) => (
          <button key={k} className={`gsh-tab ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      <section className="gsh-panel">
        {tab === "ORDERS" && (
          !orders.length ? <div style={{ color: MUTED, fontSize: 13 }}>No Defense Orders yet. Engage a Sandbox drill above to verify the full audit chain.</div> :
          <table className="gsh-table">
            <thead><tr><th>Order ID</th><th>Scope</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {[...orders].reverse().map((o) => (
                <tr key={o.orderId}>
                  <td className="gsh-mono">{o.orderId}<div style={{ color: MUTED, fontSize: 11 }}>{o.reason}</div></td>
                  <td>{o.scope.tier}</td>
                  <td className="gsh-mono" style={{ color: o.approval.status === "ACTIVE_DEFENSE" ? RED : GOLD_BRIGHT }}>{o.approval.status}</td>
                  <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {o.approval.status === "PENDING_SECOND_APPROVAL" && <button className="gsh-btn" onClick={() => act(() => api(`/orders/${o.orderId}/approve`, "POST"), "2nd Commander approval granted & executed.")}>Approve</button>}
                    {o.approval.status === "ACTIVE_DEFENSE" && <button className="gsh-btn gsh-btn-red" onClick={() => act(() => api(`/orders/${o.orderId}/stand-down`, "POST"), "Stand-down initiated.")}>Stand Down</button>}
                    <button className="gsh-btn" onClick={() => act(async () => { const v = await api(`/orders/${o.orderId}/audit`); if (!v.valid) throw new Error(`Audit chain tampered at #${v.brokenAt}`); }, "SHA-256 audit chain verified intact.")}>Verify Audit</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === "ASSETS" && (
          !assets.length ? <div style={{ color: MUTED, fontSize: 13 }}>No assets enrolled. Only explicitly consented systems appear here.</div> :
          <table className="gsh-table">
            <thead><tr><th>Asset ID</th><th>Type / Sector</th><th>Consent</th><th>Posture</th><th>Control</th></tr></thead>
            <tbody>
              {assets.map((a) => (
                <tr key={a.assetId}>
                  <td className="gsh-mono">{a.assetId}</td>
                  <td>{a.assetType} / {a.sector}</td>
                  <td style={{ color: isLiveConsent(a) ? GREEN : RED }}>{a.consent.consentStatus}</td>
                  <td className="gsh-mono">{a.posture.isolationState}</td>
                  <td>{isLiveConsent(a) && <button className="gsh-btn gsh-btn-red" onClick={() => act(() => api(`/assets/${a.assetId}/revoke`, "POST"), "Consent revoked immediately.")}>Revoke</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === "DECEPTION" && (
          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
              <span style={{ fontSize: 12.5, color: MUTED }}>Canary URLs &amp; decoy tokens silently record intruder IP/UA on hit and return HTTP 404.</span>
              <button className="gsh-btn" disabled={!isAuthenticated} onClick={() => act(() => api("/deception/canaries", "POST", { kind: "API_KEY", label: `decoy-${Date.now().toString().slice(-4)}` }), "New Deception Canary deployed.")}>+ Deploy Canary</button>
            </div>
            {!canaries.length ? <div style={{ color: MUTED, fontSize: 13 }}>No active canaries deployed yet.</div> :
              <table className="gsh-table">
                <thead><tr><th>Token</th><th>Kind / Label</th><th>Hits</th><th>Live Trap Endpoint</th></tr></thead>
                <tbody>
                  {canaries.map((c) => (
                    <tr key={c.token}>
                      <td className="gsh-mono">{c.token.slice(0, 14)}...</td>
                      <td>{c.kind} • {c.label}</td>
                      <td style={{ color: c.hits > 0 ? RED : GREEN }}>{c.hits}</td>
                      <td className="gsh-mono" style={{ fontSize: 11, color: CYAN }}>/api/gci/defense/trap/{c.token}</td>
                    </tr>
                  ))}
                </tbody>
              </table>}
          </div>
        )}

        {tab === "TAKEDOWNS" && (
          <div>
            {!cases.length ? <div style={{ color: MUTED, fontSize: 13 }}>No takedown cases in queue.</div> :
              <table className="gsh-table">
                <thead><tr><th>Case ID</th><th>Target</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  {cases.map((c) => (
                    <tr key={c.caseId}>
                      <td className="gsh-mono">{c.caseId}<div style={{ color: MUTED, fontSize: 11 }}>SHA: {c.evidencePack.packSha256.slice(0, 14)}...</div></td>
                      <td>{c.target.targetType}: {c.target.value}</td>
                      <td className="gsh-mono">{c.status}</td>
                      <td style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {c.status === "READY_FOR_APPROVAL" && <button className="gsh-btn" onClick={() => act(() => api(`/takedowns/${c.caseId}/approve`, "POST"), "Takedown approved.")}>Approve</button>}
                        {c.status === "APPROVED" && <button className="gsh-btn" onClick={() => act(() => api(`/takedowns/${c.caseId}/dispatch`, "POST"), "Dispatched to outbox.")}>Dispatch</button>}
                        <button className="gsh-btn" onClick={() => act(async () => { const d = await api(`/takedowns/${c.caseId}/export`); setDossierPreview(d); }, "CERT-In dossier exported.")}>Export Dossier</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>}
            {dossierPreview && (
              <pre className="gsh-mono" style={{ marginTop: 12, whiteSpace: "pre-wrap", fontSize: 11.5, background: "#050914", border: `1px solid ${GOLD}`, padding: 12, borderRadius: 8 }}>
                {dossierPreview.markdown}
              </pre>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
