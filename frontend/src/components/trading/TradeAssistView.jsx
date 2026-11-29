import React, { useState, useEffect } from "react";
import {
  FiZap,
  FiTrendingUp,
  FiTrendingDown,
  FiShield,
  FiClock,
  FiAlertTriangle,
  FiCheckCircle,
  FiCopy,
  FiCheck,
  FiXCircle,
  FiRefreshCw,
  FiInfo
} from "react-icons/fi";
import { THEME, BADGE_STYLES } from "./tradingTheme";

export default function TradeAssistView({ apiBase = "/api/trading" }) {
  const [activeSignals, setActiveSignals] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState(null);
  const [confirmModalSignal, setConfirmModalSignal] = useState(null);
  const [fillPrice, setFillPrice] = useState("");
  const [fillQty, setFillQty] = useState("");

  const fetchSignalsData = async () => {
    setLoading(true);
    try {
      const [signalsRes, analyticsRes] = await Promise.all([
        fetch(`${apiBase}/signals/active`).then((r) => r.json()).catch(() => ({ signals: [] })),
        fetch(`${apiBase}/signals/analytics`).then((r) => r.json()).catch(() => ({ analytics: null }))
      ]);

      if (signalsRes.success) setActiveSignals(signalsRes.signals || []);
      if (analyticsRes.success) setAnalytics(analyticsRes.analytics || null);
    } catch (err) {
      console.warn("Failed to load trade assist data:", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSignalsData();
    const interval = setInterval(fetchSignalsData, 15000); // 15s live polling
    return () => clearInterval(interval);
  }, []);

  const copyToClipboard = (text, id) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  const handleConfirmManual = async () => {
    if (!confirmModalSignal) return;
    try {
      const res = await fetch(`${apiBase}/signals/${confirmModalSignal.signalId}/manual-confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filledPrice: parseFloat(fillPrice) || confirmModalSignal.entryPrice,
          filledQuantity: parseFloat(fillQty) || confirmModalSignal.suggestedQuantity
        })
      });
      const data = await res.json();
      if (data.success) {
        setConfirmModalSignal(null);
        await fetchSignalsData();
      } else {
        alert(`Confirmation error: ${data.error}`);
      }
    } catch (e) {
      alert(`Network error: ${e.message}`);
    }
  };

  const handleCancelSignal = async (signalId) => {
    if (!confirm("Are you sure you want to cancel this trade assist signal?")) return;
    try {
      const res = await fetch(`${apiBase}/signals/${signalId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "User manual cancellation via Cockpit" })
      });
      const data = await res.json();
      if (data.success) {
        await fetchSignalsData();
      }
    } catch (e) {
      alert(`Cancel error: ${e.message}`);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      {/* Header Banner */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 12 }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <h1 style={{ fontSize: 20, fontWeight: 800, color: THEME.textPrimary, margin: 0, letterSpacing: "0.4px" }}>
              Universal Trade Intelligence &amp; Execution Assist
            </h1>
            <span style={{ backgroundColor: "rgba(234, 179, 8, 0.15)", color: "#eab308", border: "1px solid rgba(234, 179, 8, 0.3)", padding: "2px 8px", borderRadius: 4, fontSize: 10, fontWeight: 800 }}>
              MODE B: TRADE ASSIST
            </span>
          </div>
          <p style={{ fontSize: 12, color: THEME.textSecondary, margin: "4px 0 0 0" }}>
            Broker-independent trade instructions &bull; RiskSentinel verified &bull; Manual execution via your preferred broker app
          </p>
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ backgroundColor: "rgba(239, 68, 68, 0.12)", color: "#ef4444", border: "1px solid rgba(239, 68, 68, 0.25)", fontSize: 10, padding: "4px 8px", borderRadius: 4, fontWeight: 700 }}>
            BROKER GATEWAY: UNAVAILABLE (AQ-004 SAFEGUARD)
          </span>
          <button
            onClick={fetchSignalsData}
            style={{
              backgroundColor: THEME.surfaceElevated,
              border: `1px solid ${THEME.borderSubtle}`,
              color: THEME.textPrimary,
              padding: "6px 12px",
              borderRadius: 4,
              cursor: "pointer",
              fontSize: 11,
              display: "flex",
              alignItems: "center",
              gap: 6
            }}
          >
            <FiRefreshCw size={12} className={loading ? "animate-spin" : ""} /> Refresh
          </button>
        </div>
      </div>

      {/* Analytics Strip */}
      {analytics && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12 }}>
          <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 12 }}>
            <div style={{ fontSize: 11, color: THEME.textMuted }}>Active Signals</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: THEME.gold, marginTop: 4 }}>
              {analytics.activeSignalsCount || 0}
            </div>
            <div style={{ fontSize: 10, color: THEME.textSecondary, marginTop: 2 }}>
              Total Gen: {analytics.totalSignalsGenerated || 0}
            </div>
          </div>

          <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 12 }}>
            <div style={{ fontSize: 11, color: THEME.textMuted }}>RiskSentinel Gates</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: THEME.positive, marginTop: 4 }}>
              {analytics.approvedSignalsCount || 0} <span style={{ fontSize: 12, color: THEME.negative }}>/ {analytics.rejectedSignalsCount || 0} Rej</span>
            </div>
            <div style={{ fontSize: 10, color: THEME.textSecondary, marginTop: 2 }}>
              Zero Live Leakage
            </div>
          </div>

          <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 12 }}>
            <div style={{ fontSize: 11, color: THEME.textMuted }}>Win Rate</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: analytics.winRatePct >= 50 ? THEME.positive : THEME.textPrimary, marginTop: 4 }}>
              {analytics.winRatePct || 0}%
            </div>
            <div style={{ fontSize: 10, color: THEME.textSecondary, marginTop: 2 }}>
              Profit Factor: {analytics.profitFactor || 0}
            </div>
          </div>

          <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 12 }}>
            <div style={{ fontSize: 11, color: THEME.textMuted }}>Net Expectancy</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: THEME.textGold, marginTop: 4 }}>
              ₹{analytics.netExpectancy || 0}
            </div>
            <div style={{ fontSize: 10, color: THEME.textSecondary, marginTop: 2 }}>
              Per Signal Outcome
            </div>
          </div>

          <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 6, padding: 12 }}>
            <div style={{ fontSize: 11, color: THEME.textMuted }}>Direction Bias</div>
            <div style={{ fontSize: 14, fontWeight: 700, color: THEME.textPrimary, marginTop: 6 }}>
              🟢 {analytics.longSignalsCount || 0} Long | 🔴 {analytics.shortSignalsCount || 0} Short
            </div>
            <div style={{ fontSize: 10, color: THEME.textSecondary, marginTop: 4 }}>
              Bi-Directional Fleet
            </div>
          </div>
        </div>
      )}

      {/* Active Signals List */}
      <div>
        <h2 style={{ fontSize: 14, fontWeight: 700, color: THEME.textPrimary, margin: "0 0 12px 0", letterSpacing: "0.3px" }}>
          Active Trade Instructions ({activeSignals.length})
        </h2>

        {activeSignals.length === 0 ? (
          <div style={{ backgroundColor: THEME.surfaceElevated, border: `1px dashed ${THEME.borderSubtle}`, borderRadius: 8, padding: 32, textAlign: "center" }}>
            <FiClock size={28} style={{ color: THEME.textMuted, marginBottom: 8 }} />
            <div style={{ fontSize: 14, fontWeight: 700, color: THEME.textPrimary }}>No Active Signals Right Now</div>
            <div style={{ fontSize: 12, color: THEME.textSecondary, marginTop: 4, maxWidth: 440, margin: "4px auto 0 auto" }}>
              Agents continuously scan markets during open sessions. When verified technical criteria match across regimes, actionable trade alerts populate here automatically.
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            {activeSignals.map((sig) => {
              const isLong = sig.direction === "LONG";
              return (
                <div
                  key={sig.signalId}
                  style={{
                    backgroundColor: THEME.surfaceElevated,
                    border: `1px solid ${isLong ? "rgba(34, 197, 94, 0.3)" : "rgba(239, 68, 68, 0.3)"}`,
                    borderRadius: 8,
                    padding: 18,
                    display: "flex",
                    flexDirection: "column",
                    gap: 14
                  }}
                >
                  {/* Signal Card Header */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", flexWrap: "wrap", gap: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <span
                        style={{
                          backgroundColor: isLong ? "rgba(34, 197, 94, 0.15)" : "rgba(239, 68, 68, 0.15)",
                          color: isLong ? "#22c55e" : "#ef4444",
                          padding: "4px 10px",
                          borderRadius: 4,
                          fontWeight: 800,
                          fontSize: 12
                        }}
                      >
                        {isLong ? "🟢 LONG (BUY)" : "🔴 SHORT (SELL)"}
                      </span>
                      <div>
                        <div style={{ fontSize: 16, fontWeight: 800, color: THEME.textPrimary }}>
                          {sig.instrument}
                        </div>
                        <div style={{ fontSize: 11, color: THEME.textMuted }}>
                          {sig.exchange} &bull; {sig.assetClass} &bull; {sig.timeframe} &bull; {sig.agentId}
                        </div>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                      <span style={{ fontSize: 11, color: THEME.gold, fontWeight: 700, backgroundColor: "rgba(217, 119, 6, 0.12)", padding: "3px 8px", borderRadius: 4 }}>
                        Confidence: {sig.confidenceScore}%
                      </span>
                      <span style={{ fontSize: 11, color: THEME.textSecondary, backgroundColor: THEME.surface, padding: "3px 8px", borderRadius: 4 }}>
                        Regime: {sig.regime}
                      </span>
                    </div>
                  </div>

                  {/* Pricing & Levels Grid */}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))", gap: 10, backgroundColor: THEME.surface, padding: 12, borderRadius: 6 }}>
                    <div>
                      <div style={{ fontSize: 10, color: THEME.textMuted }}>ENTRY RANGE</div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: THEME.textPrimary }}>
                        ₹{sig.entryRange?.min} – ₹{sig.entryRange?.max}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 10, color: THEME.textMuted }}>STOP LOSS</div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: THEME.negative }}>
                        ₹{sig.stopLoss}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 10, color: THEME.textMuted }}>TARGET 1 (50%)</div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: THEME.positive }}>
                        ₹{sig.target1}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 10, color: THEME.textMuted }}>TARGET 2 (RUNNER)</div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: THEME.positive }}>
                        ₹{sig.target2}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 10, color: THEME.textMuted }}>SUGGESTED QTY</div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: THEME.textPrimary }}>
                        {sig.suggestedQuantity} units
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 10, color: THEME.textMuted }}>MAX RISK</div>
                      <div style={{ fontSize: 14, fontWeight: 800, color: THEME.negative }}>
                        ₹{sig.maxRupeeRisk} ({sig.riskPctOfEquity}%)
                      </div>
                    </div>
                  </div>

                  {/* Trade Setup Description & Invalidation */}
                  <div style={{ fontSize: 12, color: THEME.textSecondary, lineHeight: 1.5 }}>
                    <div><strong>Trigger Condition:</strong> {sig.entryTrigger}</div>
                    <div><strong>Confirmation Rule:</strong> {sig.confirmationCondition}</div>
                    <div><strong>Invalidation Rule:</strong> {sig.invalidationCriteria}</div>
                    <div><strong>Holding Period:</strong> {sig.expectedHoldingPeriod} &bull; <strong>Time Exit:</strong> {sig.timeExitInstruction}</div>
                  </div>

                  {/* Action Bar */}
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, paddingTop: 6, borderTop: `1px solid ${THEME.borderSubtle}` }}>
                    <div style={{ fontSize: 11, color: THEME.textMuted }}>
                      Status: <strong style={{ color: sig.manualConfirmationStatus === "CONFIRMED_BY_USER" ? "#22c55e" : "#f59e0b" }}>{sig.executionStatus} ({sig.manualConfirmationStatus})</strong>
                    </div>

                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        onClick={() => copyToClipboard(sig.formattedAlert, sig.signalId)}
                        style={{
                          backgroundColor: THEME.surface,
                          border: `1px solid ${THEME.borderSubtle}`,
                          color: THEME.textPrimary,
                          padding: "6px 12px",
                          borderRadius: 4,
                          fontSize: 11,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: 6
                        }}
                      >
                        {copiedId === sig.signalId ? <FiCheck color="#22c55e" /> : <FiCopy />}
                        {copiedId === sig.signalId ? "Alert Copied!" : "Copy Order Text"}
                      </button>

                      <button
                        onClick={() => {
                          setConfirmModalSignal(sig);
                          setFillPrice(sig.entryPrice);
                          setFillQty(sig.suggestedQuantity);
                        }}
                        style={{
                          backgroundColor: "#15803d",
                          border: "none",
                          color: "#ffffff",
                          padding: "6px 14px",
                          borderRadius: 4,
                          fontSize: 11,
                          fontWeight: 700,
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          gap: 6
                        }}
                      >
                        <FiCheckCircle /> Confirm Manual Execution
                      </button>

                      <button
                        onClick={() => handleCancelSignal(sig.signalId)}
                        style={{
                          backgroundColor: "transparent",
                          border: `1px solid ${THEME.negative}`,
                          color: THEME.negative,
                          padding: "6px 10px",
                          borderRadius: 4,
                          fontSize: 11,
                          cursor: "pointer"
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Manual Confirmation Modal */}
      {confirmModalSignal && (
        <div style={{ position: "fixed", inset: 0, backgroundColor: "rgba(0,0,0,0.75)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 999 }}>
          <div style={{ backgroundColor: THEME.panel, border: `1px solid ${THEME.borderSubtle}`, borderRadius: 8, padding: 24, maxWidth: 440, width: "90%", display: "flex", flexDirection: "column", gap: 16 }}>
            <h3 style={{ fontSize: 16, fontWeight: 800, color: THEME.textPrimary, margin: 0 }}>
              Confirm Manual Broker Execution
            </h3>
            <p style={{ fontSize: 12, color: THEME.textSecondary, margin: 0 }}>
              Confirm that you have manually placed the order for <strong>{confirmModalSignal.instrument}</strong> via your broker application.
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div>
                <label style={{ fontSize: 11, color: THEME.textMuted, display: "block", marginBottom: 4 }}>Filled Price (₹)</label>
                <input
                  type="number"
                  value={fillPrice}
                  onChange={(e) => setFillPrice(e.target.value)}
                  style={{ width: "100%", padding: "8px 10px", backgroundColor: THEME.surface, border: `1px solid ${THEME.borderSubtle}`, color: THEME.textPrimary, borderRadius: 4 }}
                />
              </div>

              <div>
                <label style={{ fontSize: 11, color: THEME.textMuted, display: "block", marginBottom: 4 }}>Filled Quantity</label>
                <input
                  type="number"
                  value={fillQty}
                  onChange={(e) => setFillQty(e.target.value)}
                  style={{ width: "100%", padding: "8px 10px", backgroundColor: THEME.surface, border: `1px solid ${THEME.borderSubtle}`, color: THEME.textPrimary, borderRadius: 4 }}
                />
              </div>
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 8 }}>
              <button
                onClick={() => setConfirmModalSignal(null)}
                style={{ backgroundColor: "transparent", border: `1px solid ${THEME.borderSubtle}`, color: THEME.textSecondary, padding: "8px 14px", borderRadius: 4, cursor: "pointer" }}
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmManual}
                style={{ backgroundColor: "#15803d", border: "none", color: "#ffffff", padding: "8px 16px", borderRadius: 4, fontWeight: 700, cursor: "pointer" }}
              >
                Save Confirmation
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
