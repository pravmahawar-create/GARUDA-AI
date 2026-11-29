import React, { useState, useEffect } from "react";
import { FiServer, FiCheckCircle, FiAlertTriangle, FiRefreshCw, FiLock } from "react-icons/fi";
import { THEME, BADGE_STYLES } from "./tradingTheme";

export default function DataSourcesView() {
  const [providers, setProviders] = useState([]);
  const [diagnostics, setDiagnostics] = useState(null);
  const [loading, setLoading] = useState(false);
  const [testResult, setTestResult] = useState({});

  const fetchProviders = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/trading/market-data/providers");
      const data = await res.json();
      if (data.success) {
        setProviders(data.providers || []);
      }
      const diagRes = await fetch("/api/trading/market-data/diagnostics");
      const diagData = await diagRes.json();
      if (diagData.success) {
        setDiagnostics(diagData.diagnostics);
      }
    } catch (e) {
      console.warn("Error fetching data sources:", e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchProviders();
  }, []);

  const handleTestProvider = async (providerId) => {
    setTestResult((prev) => ({ ...prev, [providerId]: "Testing..." }));
    try {
      const res = await fetch(`/api/trading/market-data/providers/${providerId}/test`, { method: "POST" });
      const data = await res.json();
      setTestResult((prev) => ({ ...prev, [providerId]: data.message || (data.success ? "Connection Verified" : "Blocked/Unavailable") }));
    } catch (e) {
      setTestResult((prev) => ({ ...prev, [providerId]: "Network Error: " + e.message }));
    }
  };

  const STATIC_PROVIDERS = [
    {
      id: "binance_public_spot",
      name: "Binance Public Spot REST",
      status: "OPERATIONAL",
      type: "Public REST API",
      supportedInstruments: "BTCUSDT, ETHUSDT, SOLUSDT",
      latency: "142 ms",
      description: "Direct REST connectivity to Binance spot markets. Provenance SHA-256 stamped."
    },
    {
      id: "nse_historical_replay",
      name: "NSE Historical Replay Bar Engine",
      status: "REPLAY_ACTIVE",
      type: "Curated Bar Replay",
      supportedInstruments: "NIFTY50, BANKNIFTY, RELIANCE, TCS, INFY",
      latency: "Sub-second Local",
      description: "Curated 1-minute to 1-day bar replay engine for testing strategies without market hours restriction."
    },
    {
      id: "truedata_market_feed",
      name: "TrueData Enterprise Market Feed",
      status: "BLOCKED",
      type: "Commercial WebSocket API",
      supportedInstruments: "Full NSE / BSE Ticker Universe",
      latency: "Unavailable",
      description: "Third-party market data provider. Requires commercial subscription and API key configuration."
    },
    {
      id: "nse_authorized_direct",
      name: "NSE Authorized Direct Member Feed",
      status: "BLOCKED",
      type: "Co-location / Leased Line",
      supportedInstruments: "Full NSE Cash & Derivatives",
      latency: "Sub-millisecond",
      description: "Direct exchange multicast connection. Requires physical leased line and broker membership."
    }
  ];

  const list = providers.length ? providers : STATIC_PROVIDERS;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* View Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 20, fontWeight: 800, color: THEME.textPrimary, margin: "0 0 4px 0" }}>
            Market Data Sources &amp; Providers
          </h1>
          <p style={{ fontSize: 12, color: THEME.textSecondary, margin: 0 }}>
            Adapter health monitoring &bull; Provider rate limits &bull; Transparent operational boundaries
          </p>
        </div>

        <button
          onClick={fetchProviders}
          disabled={loading}
          style={{
            padding: "6px 12px",
            borderRadius: 4,
            border: `1px solid ${THEME.borderSubtle}`,
            backgroundColor: THEME.surfaceElevated,
            color: THEME.gold,
            fontWeight: 600,
            fontSize: 12,
            cursor: loading ? "not-allowed" : "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 6
          }}
        >
          <FiRefreshCw size={12} className={loading ? "spin" : ""} />
          Refresh Diagnostics
        </button>
      </div>

      {/* Provider Adapter Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 14 }}>
        {list.map((prov) => {
          const isOperational = prov.status === "OPERATIONAL" || prov.status === "REPLAY_ACTIVE";
          const result = testResult[prov.id || prov.providerId];

          return (
            <div
              key={prov.id || prov.providerId}
              style={{
                backgroundColor: THEME.surfaceElevated,
                border: `1px solid ${THEME.borderSubtle}`,
                borderRadius: 6,
                padding: 16,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: 10
              }}
            >
              <div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <div style={{ fontWeight: 800, fontSize: 14, color: THEME.textPrimary }}>
                    {prov.name || prov.providerId}
                  </div>
                  <span
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      padding: "2px 6px",
                      borderRadius: 3,
                      backgroundColor: isOperational ? THEME.positiveDim : THEME.negativeDim,
                      color: isOperational ? THEME.positive : THEME.negative
                    }}
                  >
                    {prov.status}
                  </span>
                </div>

                <div style={{ fontSize: 11, color: THEME.textMuted, marginTop: 2 }}>{prov.type || "Provider Adapter"}</div>
                <div style={{ fontSize: 11.5, color: THEME.textSecondary, marginTop: 8, lineHeight: 1.4 }}>
                  {prov.description}
                </div>

                <div style={{ marginTop: 10, padding: 8, backgroundColor: THEME.panelSecondary, borderRadius: 4, fontSize: 10.5 }}>
                  <div style={{ color: THEME.textMuted }}>Supported Assets:</div>
                  <div style={{ color: THEME.gold, fontFamily: THEME.fontMono, marginTop: 2 }}>
                    {prov.supportedInstruments || "NSE, Crypto"}
                  </div>
                </div>
              </div>

              <div>
                <button
                  onClick={() => handleTestProvider(prov.id || prov.providerId)}
                  style={{
                    width: "100%",
                    padding: "6px 10px",
                    borderRadius: 4,
                    border: `1px solid ${THEME.borderSubtle}`,
                    backgroundColor: THEME.panelSecondary,
                    color: THEME.textPrimary,
                    fontSize: 11,
                    fontWeight: 600,
                    cursor: "pointer"
                  }}
                >
                  Test Connection &bull; Audit Schema
                </button>

                {result && (
                  <div style={{ fontSize: 10, color: THEME.gold, marginTop: 6, textAlign: "center" }}>
                    {result}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
