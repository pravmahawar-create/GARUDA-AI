import React, { useState, useEffect } from "react";
import { FiLayers, FiShield, FiCheckCircle, FiUsers, FiClock } from "react-icons/fi";
import { THEME, BADGE_STYLES } from "./tradingTheme";

export default function WorkspacesView() {
  const [workspaces, setWorkspaces] = useState([]);
  const [pilotPackages, setPilotPackages] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetch("/api/trading/workspaces");
        const data = await res.json();
        if (data.success) {
          setWorkspaces(data.workspaces || []);
        }
        const pkgRes = await fetch("/api/trading/pilot/packages");
        const pkgData = await pkgRes.json();
        if (pkgData.success) {
          setPilotPackages(pkgData.packages || []);
        }
      } catch (e) {
        console.warn("Workspaces fetch error:", e);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const STATIC_WORKSPACES = [
    {
      workspaceId: "tenant_alpha",
      name: "Alpha Capital Desk",
      tier: "PRO_STUDIO",
      assignedAgents: ["Alpha-India", "Positional-Swing"],
      status: "ACTIVE",
      equityPaise: 100000000,
      createdAt: "2026-11-20"
    },
    {
      workspaceId: "tenant_beta",
      name: "Beta Prop Desk",
      tier: "ENTERPRISE_AIRGAP",
      assignedAgents: ["Alpha-India", "Positional-Swing", "Crypto Agent", "Forex Agent", "RiskSentinel"],
      status: "ACTIVE",
      equityPaise: 125000000,
      createdAt: "2026-11-22"
    },
    {
      workspaceId: "tenant_acumen",
      name: "Acumen Pilot Pod",
      tier: "EVALUATION_PILOT",
      assignedAgents: ["Alpha-India", "RiskSentinel"],
      status: "EVALUATING",
      equityPaise: 50000000,
      createdAt: "2026-11-28"
    }
  ];

  const PILOT_TIERS = [
    {
      id: "evaluation_pilot",
      name: "Evaluation Pilot",
      duration: "30 Days",
      price: "₹49,000",
      description: "Single-desk deployment for prop evaluation & risk validation.",
      features: [
        "2 Trading Agents (Alpha-India + RiskSentinel)",
        "Paper Trading & Historical Replay Only",
        "Single Multi-Tenant Pod",
        "Zero Real Broker Routing",
        "Pre-revenue evaluation license"
      ]
    },
    {
      id: "professional_pilot",
      name: "Professional Pilot",
      duration: "60 Days",
      price: "₹99,000",
      description: "Full five-agent quantitative war room for dealing desks.",
      features: [
        "All 5 Quantitative Trading Agents",
        "Multi-Market Support (NSE, Crypto Spot, Domestic FX)",
        "3 Segregated Pod Workspaces",
        "Custom ATR & Strategy Tuning",
        "Client-hosted runbook included"
      ]
    },
    {
      id: "enterprise_airgap",
      name: "Enterprise Air-Gap Pilot",
      duration: "Custom / Annual",
      price: "₹2,49,000",
      description: "On-premise client-hosted air-gapped node for institutional funds.",
      features: [
        "Complete Client-Hosted Deployment",
        "Offline Ed25519 Cryptographic Licensing",
        "Hardware Fingerprint Node Locking",
        "Zero Cloud Phoning / Data Sovereign",
        "Direct Architecture Alignment Call"
      ]
    }
  ];

  const list = workspaces.length ? workspaces : STATIC_WORKSPACES;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* View Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 800, color: THEME.textPrimary, margin: "0 0 4px 0" }}>
            Client Workspaces &amp; Commercial Tiers
          </h1>
          <p style={{ fontSize: 12, color: THEME.textSecondary, margin: 0 }}>
            Multi-tenant pod isolation &bull; Server-derived RBAC &bull; Pilot package directory
          </p>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          <span style={{ ...BADGE_STYLES.synthetic, fontSize: 10, padding: "4px 8px", borderRadius: 4, fontWeight: 700 }}>
            CONFIGURABLE PACKAGES &bull; ZERO AUTOMATED BILLING
          </span>
        </div>
      </div>

      {/* Active Workspaces Directory */}
      <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 16 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: THEME.textPrimary, marginBottom: 12 }}>
          Active Desk Workspaces Directory
        </div>

        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr style={{ borderBottom: `1px solid ${THEME.borderSubtle}`, color: THEME.textMuted, textAlign: "left" }}>
                <th style={{ padding: "8px 10px" }}>Workspace ID</th>
                <th style={{ padding: "8px 10px" }}>Desk Name</th>
                <th style={{ padding: "8px 10px" }}>License Tier</th>
                <th style={{ padding: "8px 10px" }}>Assigned Agents</th>
                <th style={{ padding: "8px 10px" }}>Ledger Equity</th>
                <th style={{ padding: "8px 10px" }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {list.map((ws) => (
                <tr key={ws.workspaceId} style={{ borderBottom: `1px solid ${THEME.borderSubtle}` }}>
                  <td style={{ padding: "10px", fontFamily: THEME.fontMono, color: THEME.gold, fontWeight: 700 }}>
                    {ws.workspaceId}
                  </td>
                  <td style={{ padding: "10px", color: THEME.textPrimary, fontWeight: 600 }}>{ws.name || ws.tenantName}</td>
                  <td style={{ padding: "10px", color: THEME.textSecondary }}>{ws.tier || "PRO_STUDIO"}</td>
                  <td style={{ padding: "10px", color: THEME.textMuted, fontSize: 11 }}>
                    {Array.isArray(ws.assignedAgents) ? ws.assignedAgents.join(", ") : "Alpha-India, Positional-Swing"}
                  </td>
                  <td style={{ padding: "10px", fontFamily: THEME.fontMono, color: THEME.textPrimary }}>
                    ₹{((ws.equityPaise || 100000000) / 100).toLocaleString("en-IN")}
                  </td>
                  <td style={{ padding: "10px" }}>
                    <span
                      style={{
                        fontSize: 9.5,
                        fontWeight: 700,
                        padding: "2px 6px",
                        borderRadius: 3,
                        backgroundColor: THEME.positiveDim,
                        color: THEME.positive
                      }}
                    >
                      {ws.status || "ACTIVE"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Commercial Pilot Packages Showcase */}
      <div>
        <div style={{ fontSize: 14, fontWeight: 700, color: THEME.textPrimary, marginBottom: 4 }}>
          Standardized Commercial Pilot Packages
        </div>
        <div style={{ fontSize: 11, color: THEME.textMuted, marginBottom: 14 }}>
          Reconciled terms for institutional evaluations (valid for 30 days &bull; Q4 2026 – Q1 2027)
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 14 }}>
          {PILOT_TIERS.map((tier) => (
            <div
              key={tier.id}
              style={{
                backgroundColor: THEME.surfaceElevated,
                border: `1px solid ${tier.id === "professional_pilot" ? THEME.goldBorder : THEME.borderSubtle}`,
                borderRadius: 6,
                padding: 16,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: 12
              }}
            >
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ fontWeight: 800, fontSize: 15, color: THEME.textPrimary }}>{tier.name}</div>
                  <span style={{ fontSize: 10, color: THEME.textMuted }}>{tier.duration}</span>
                </div>

                <div style={{ fontSize: 22, fontWeight: 800, color: THEME.gold, fontFamily: THEME.fontMono, margin: "8px 0 4px 0" }}>
                  {tier.price}
                  <span style={{ fontSize: 10, color: THEME.textMuted, fontWeight: 400 }}> + GST</span>
                </div>

                <div style={{ fontSize: 11.5, color: THEME.textSecondary, marginBottom: 12 }}>
                  {tier.description}
                </div>

                <div style={{ borderTop: `1px solid ${THEME.borderSubtle}`, paddingTop: 10, display: "flex", flexDirection: "column", gap: 6 }}>
                  {tier.features.map((feat, idx) => (
                    <div key={idx} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: THEME.textSecondary }}>
                      <FiCheckCircle size={12} style={{ color: THEME.positive, flexShrink: 0 }} />
                      <span>{feat}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ paddingTop: 10, borderTop: `1px solid ${THEME.borderSubtle}`, fontSize: 10, color: THEME.textMuted, textAlign: "center" }}>
                Requires Founder Praveen Approval Before Dispatch
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
