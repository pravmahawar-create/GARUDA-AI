import React, { useEffect, useState } from "react";

export default function MarketingOsDashboard() {
  const [tenantId, setTenantId] = useState("default");
  const [summary, setSummary] = useState(null);
  const [campaigns, setCampaigns] = useState([]);
  const [leads, setLeads] = useState([]);
  const [selectedRecipients, setSelectedRecipients] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [activeAnalytics, setActiveAnalytics] = useState(null);
  const [pilotResult, setPilotResult] = useState(null);
  const [salesMetrics, setSalesMetrics] = useState(null);
  const [prospects, setProspects] = useState([]);
  const [statusMsg, setStatusMsg] = useState("");
  const [form, setForm] = useState({ name: "", objective: "", channel: "whatsapp", universe: "Campaign Management" });
  const [leadInput, setLeadInput] = useState({ name: "", contactKey: "", channel: "whatsapp", consentGranted: true, consentSource: "web_optin" });

  async function refreshAll(tId = tenantId) {
    try {
      const headers = { "x-tenant-id": tId };
      const [dRes, cRes, lRes, jRes, sRes] = await Promise.all([
        fetch(`/api/marketing-os/dashboard?tenantId=${encodeURIComponent(tId)}`, { headers }),
        fetch(`/api/marketing-os/campaigns?tenantId=${encodeURIComponent(tId)}`, { headers }),
        fetch(`/api/marketing-os/leads?tenantId=${encodeURIComponent(tId)}`, { headers }),
        fetch(`/api/marketing-os/jobs?tenantId=${encodeURIComponent(tId)}`, { headers }),
        fetch(`/api/marketing-os/sales-cockpit?tenantId=${encodeURIComponent(tId)}`, { headers })
      ]);
      const [d, c, l, j, s] = await Promise.all([dRes.json(), cRes.json(), lRes.json(), jRes.json(), sRes.json()]);
      if (d.success) setSummary(d);
      if (c.success) setCampaigns(c.campaigns || []);
      if (l.success) setLeads(l.leads || []);
      if (j.success) setJobs(j.jobs || []);
      if (s.success) { setSalesMetrics(s.metrics); setProspects(s.prospects || []); }
    } catch (err) {
      setStatusMsg(`Load error: ${err.message}`);
    }
  }

  useEffect(() => {
    refreshAll(tenantId);
  }, [tenantId]);

  async function handleImportLead(e) {
    e.preventDefault();
    const res = await fetch("/api/marketing-os/leads/import", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tenant-id": tenantId },
      body: JSON.stringify({ tenantId, leads: [leadInput] })
    });
    const data = await res.json();
    setStatusMsg(data.success ? `Imported lead ${leadInput.contactKey}` : `Error: ${data.error}`);
    if (data.success) {
      setLeadInput({ ...leadInput, name: "", contactKey: "" });
      refreshAll();
    }
  }

  async function handleCreateCampaign(e) {
    e.preventDefault();
    const res = await fetch("/api/marketing-os/campaigns", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tenant-id": tenantId },
      body: JSON.stringify({ ...form, tenantId, dryRun: true })
    });
    const data = await res.json();
    setStatusMsg(data.success ? `Created ${data.campaign.campaignId} (DRY_RUN)` : `Error: ${data.error}`);
    if (data.success) {
      setForm({ ...form, name: "", objective: "" });
      refreshAll();
    }
  }

  async function handleTransition(campaignId, nextStatus) {
    const res = await fetch(`/api/marketing-os/campaigns/${campaignId}/transition`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tenant-id": tenantId },
      body: JSON.stringify({ tenantId, nextStatus })
    });
    const data = await res.json();
    setStatusMsg(data.success ? `${campaignId} -> ${nextStatus}` : `Error: ${data.error}`);
    refreshAll();
  }

  async function handleScheduleSelected(camp) {
    const recipients = selectedRecipients.length > 0
      ? selectedRecipients
      : leads.filter(l => l.channel === camp.channel).map(l => l.contactKey);
    const res = await fetch(`/api/marketing-os/campaigns/${camp.campaignId}/schedule`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tenant-id": tenantId },
      body: JSON.stringify({ tenantId, recipients, templateName: "garuda_welcome", message: `GARUDA OS update for ${camp.name}` })
    });
    const data = await res.json();
    setStatusMsg(data.success ? `Scheduled ${data.queuedCount} jobs for ${camp.campaignId}` : `Error: ${data.error}`);
    refreshAll();
  }

  async function handleRunEndToEnd(campaignId) {
    const res = await fetch(`/api/marketing-os/campaigns/${campaignId}/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tenant-id": tenantId },
      body: JSON.stringify({ tenantId })
    });
    const data = await res.json();
    if (data.success) {
      setActiveAnalytics(data.analytics);
      setStatusMsg(`Executed ${data.processedCount} jobs for ${campaignId} (${data.campaign.status})`);
    } else {
      setStatusMsg(`Error: ${data.error}`);
    }
    refreshAll();
  }

  async function handleLoadAnalytics(campaignId) {
    const res = await fetch(`/api/marketing-os/campaigns/${campaignId}/analytics?tenantId=${encodeURIComponent(tenantId)}`);
    const data = await res.json();
    if (data.success) setActiveAnalytics(data.analytics);
  }

  async function handleRetryJob(jobId) {
    const res = await fetch(`/api/marketing-os/queue/${jobId}/retry`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tenant-id": tenantId },
      body: JSON.stringify({ tenantId })
    });
    const data = await res.json();
    setStatusMsg(data.success ? `Retry scheduled for ${jobId}` : `Error: ${data.error}`);
    refreshAll();
  }

  async function handleRun10ContactPilot() {
    const res = await fetch("/api/marketing-os/pilot/10-contact-dry-run", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tenant-id": tenantId },
      body: JSON.stringify({ tenantId })
    });
    const data = await res.json();
    if (data.success) {
      setPilotResult(data);
      setActiveAnalytics(data.analytics);
      setStatusMsg(`10-Contact Pilot DRY_RUN Complete (${data.campaignId})`);
      refreshAll();
    } else {
      setStatusMsg(`Pilot Error: ${data.error}`);
    }
  }

  async function handleDiscoverProspects() {
    const res = await fetch("/api/marketing-os/sales-cockpit/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tenant-id": tenantId },
      body: JSON.stringify({ tenantId })
    });
    const data = await res.json();
    if (data.success) {
      setProspects(data.prospects || []);
      setSalesMetrics(data.metrics);
      setStatusMsg(`Discovered & scored ${data.prospects?.length || 0} real prospects`);
    }
  }

  async function handleGenerateProposal(prospectId) {
    const res = await fetch(`/api/marketing-os/sales-cockpit/${prospectId}/proposal`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tenant-id": tenantId },
      body: JSON.stringify({ tenantId })
    });
    const data = await res.json();
    setStatusMsg(data.success ? `Proposal Draft ready for ${data.prospect.company}` : `Error: ${data.error}`);
    refreshAll();
  }

  async function handleApproveIndividual(prospectId) {
    const token = window.prompt("Enter Founder Approval Token (FOUNDER-SALE-XXXXXX):");
    if (!token) return;
    const res = await fetch(`/api/marketing-os/sales-cockpit/${prospectId}/approve`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tenant-id": tenantId },
      body: JSON.stringify({ tenantId, founderApprovalToken: token.trim() })
    });
    const data = await res.json();
    setStatusMsg(data.success ? `Approved ${data.prospect.company}` : `Approval blocked: ${data.error}`);
    refreshAll();
  }

  async function handleRejectIndividual(prospectId) {
    const res = await fetch(`/api/marketing-os/sales-cockpit/${prospectId}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tenant-id": tenantId },
      body: JSON.stringify({ tenantId, reason: "FOUNDER_REJECTED_IN_COCKPIT" })
    });
    const data = await res.json();
    setStatusMsg(data.success ? `Rejected ${data.prospect.company}` : `Error: ${data.error}`);
    refreshAll();
  }

  async function handleDispatchApproved(prospectId) {
    const res = await fetch(`/api/marketing-os/sales-cockpit/${prospectId}/dispatch`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-tenant-id": tenantId },
      body: JSON.stringify({ tenantId, dryRun: true })
    });
    const data = await res.json();
    setStatusMsg(data.success ? `Outreach (${data.prospect.outreachStatus}) for ${data.prospect.company}` : `Error: ${data.error}`);
    refreshAll();
  }

  function toggleRecipient(contactKey) {
    setSelectedRecipients(prev =>
      prev.includes(contactKey) ? prev.filter(x => x !== contactKey) : [...prev, contactKey]
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: "#070b14", color: "#e2e8f0", padding: "24px", fontFamily: "system-ui, sans-serif" }}>
      <div style={{ maxWidth: 1140, margin: "0 auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 24, color: "#38bdf8" }}>GARUDA Marketing OS — End-to-End Campaigns</h1>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#94a3b8" }}>
              10 Universes • DRY_RUN=true Enforced • Consent-First & Idempotent Queue
            </p>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <label style={{ fontSize: 13 }}>Tenant:</label>
            <input
              value={tenantId}
              onChange={(e) => setTenantId(e.target.value || "default")}
              style={{ background: "#0f172a", border: "1px solid #334155", color: "#fff", padding: "6px 10px", borderRadius: 6 }}
            />
          </div>
        </div>

        {statusMsg && (
          <div style={{ marginTop: 12, padding: "10px 14px", background: "#0f172a", borderLeft: "4px solid #38bdf8", borderRadius: 6, fontSize: 13 }}>
            {statusMsg}
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12, marginTop: 16 }}>
          <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>STORAGE & RECOVERY</div>
            <div style={{ fontSize: 15, fontWeight: 700, marginTop: 4 }}>{summary?.storageMode || "jsonl_fallback"}</div>
            <div style={{ fontSize: 12, color: "#34d399" }}>Startup Recovery: {String(summary?.startupRecoveryDone ?? false)}</div>
          </div>
          <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>ACTUAL COLLECTED REVENUE</div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4, color: "#34d399" }}>Rs {summary?.revenue?.actualCollectedRevenueInr ?? 0}</div>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Paid: {summary?.revenue?.paidCount ?? 0} | Retention: {summary?.revenue?.retentionEnrolledCount ?? 0}</div>
          </div>
          <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, padding: 12 }}>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>SIMULATED / PIPELINE REVENUE</div>
            <div style={{ fontSize: 18, fontWeight: 700, marginTop: 4, color: "#fbbf24" }}>Rs {summary?.revenue?.simulatedPipelineRevenueInr ?? 0}</div>
            <div style={{ fontSize: 12, color: "#94a3b8" }}>Paid Ads: {summary?.readiness?.paidAds?.status || "DISABLED"}</div>
          </div>
          <div style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 8, padding: 12, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
            <div style={{ fontSize: 11, color: "#94a3b8" }}>GM-007 PILOT (DRY_RUN)</div>
            <button onClick={handleRun10ContactPilot} style={{ marginTop: 8, background: "#0284c7", color: "#fff", border: 0, padding: "8px 12px", borderRadius: 6, cursor: "pointer", fontWeight: 600 }}>
              Run 10-Contact Pilot (DRY_RUN)
            </button>
          </div>
        </div>

        {pilotResult && (
          <div style={{ marginTop: 14, background: "#0f172a", border: "1px solid #34d399", borderRadius: 8, padding: 12, fontSize: 12 }}>
            <strong>Pilot {pilotResult.campaignId} ({pilotResult.campaignStatus})</strong> — Live Send Blocked: {String(pilotResult.liveSendBlocked)}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 6, marginTop: 8 }}>
              {(pilotResult.perContactReport || []).map((r) => (
                <div key={r.recipient} style={{ background: "#070b14", padding: 6, borderRadius: 4 }}>
                  {r.recipient}: <strong>{r.status}</strong> ({r.reason})
                </div>
              ))}
            </div>
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 16, marginTop: 20 }}>
          <form onSubmit={handleImportLead} style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 10, padding: 16 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>1. Import Lead & Consent</h3>
            <input
              placeholder="Lead name"
              value={leadInput.name}
              onChange={(e) => setLeadInput({ ...leadInput, name: e.target.value })}
              style={{ width: "100%", marginBottom: 8, padding: 8, background: "#070b14", border: "1px solid #334155", color: "#fff", borderRadius: 6 }}
            />
            <input
              placeholder="Email or Phone (9198...)"
              value={leadInput.contactKey}
              onChange={(e) => setLeadInput({ ...leadInput, contactKey: e.target.value })}
              required
              style={{ width: "100%", marginBottom: 8, padding: 8, background: "#070b14", border: "1px solid #334155", color: "#fff", borderRadius: 6 }}
            />
            <select
              value={leadInput.channel}
              onChange={(e) => setLeadInput({ ...leadInput, channel: e.target.value })}
              style={{ width: "100%", marginBottom: 8, padding: 8, background: "#070b14", border: "1px solid #334155", color: "#fff", borderRadius: 6 }}
            >
              <option value="whatsapp">WhatsApp (Cloud API)</option>
              <option value="email">Email (Zoho SMTP)</option>
            </select>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, marginBottom: 10 }}>
              <input
                type="checkbox"
                checked={leadInput.consentGranted}
                onChange={(e) => setLeadInput({ ...leadInput, consentGranted: e.target.checked })}
              />
              Explicit Opt-In Consent Granted ({leadInput.consentSource})
            </label>
            <button type="submit" style={{ background: "#059669", color: "#fff", border: 0, padding: "8px 14px", borderRadius: 6, cursor: "pointer" }}>
              Import Lead
            </button>
          </form>

          <form onSubmit={handleCreateCampaign} style={{ background: "#0f172a", border: "1px solid #1e293b", borderRadius: 10, padding: 16 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>2. Create Campaign (DRY_RUN)</h3>
            <input
              placeholder="Campaign name"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
              style={{ width: "100%", marginBottom: 8, padding: 8, background: "#070b14", border: "1px solid #334155", color: "#fff", borderRadius: 6 }}
            />
            <input
              placeholder="Objective"
              value={form.objective}
              onChange={(e) => setForm({ ...form, objective: e.target.value })}
              required
              style={{ width: "100%", marginBottom: 8, padding: 8, background: "#070b14", border: "1px solid #334155", color: "#fff", borderRadius: 6 }}
            />
            <select
              value={form.channel}
              onChange={(e) => setForm({ ...form, channel: e.target.value })}
              style={{ width: "100%", marginBottom: 10, padding: 8, background: "#070b14", border: "1px solid #334155", color: "#fff", borderRadius: 6 }}
            >
              <option value="whatsapp">WhatsApp (Official Cloud API)</option>
              <option value="email">Email (Zoho SMTP)</option>
              <option value="social">Social (Meta Graph)</option>
            </select>
            <button type="submit" style={{ background: "#0284c7", color: "#fff", border: 0, padding: "8px 14px", borderRadius: 6, cursor: "pointer" }}>
              Create Draft
            </button>
          </form>
        </div>

        <div style={{ marginTop: 20, background: "#0f172a", border: "1px solid #1e293b", borderRadius: 10, padding: 16 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Leads ({leads.length}) — Select Recipients</h3>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {leads.map((l) => (
              <label key={l.leadId} style={{ background: "#070b14", padding: "6px 10px", borderRadius: 6, fontSize: 12, border: "1px solid #1e293b" }}>
                <input
                  type="checkbox"
                  checked={selectedRecipients.includes(l.contactKey)}
                  onChange={() => toggleRecipient(l.contactKey)}
                  style={{ marginRight: 6 }}
                />
                {l.name} ({l.channel}) — <span style={{ color: l.eligible ? "#34d399" : "#f87171" }}>{l.eligible ? "ELIGIBLE" : l.eligibilityReason}</span>
              </label>
            ))}
          </div>
        </div>

        <div style={{ marginTop: 20, background: "#0f172a", border: "1px solid #1e293b", borderRadius: 10, padding: 16 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>3. Campaign Lifecycle & Execution ({campaigns.length})</h3>
          {campaigns.map((c) => (
            <div key={c.campaignId} style={{ marginTop: 10, padding: 10, background: "#070b14", borderRadius: 6, display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div>
                <strong>{c.name}</strong> <span style={{ fontSize: 12, color: "#38bdf8" }}>[{c.status}]</span>
                <div style={{ fontSize: 12, color: "#94a3b8" }}>{c.campaignId} • {c.channel} • dryRun={String(c.dryRun)}</div>
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {c.status === "Draft" && <button onClick={() => handleTransition(c.campaignId, "Approval")}>Approve</button>}
                {c.status === "Approval" && <button onClick={() => handleTransition(c.campaignId, "Scheduled")}>Schedule</button>}
                {(c.status === "Scheduled" || c.status === "Executing") && (
                  <>
                    <button onClick={() => handleScheduleSelected(c)}>Queue Leads</button>
                    <button onClick={() => handleRunEndToEnd(c.campaignId)} style={{ background: "#7c3aed", color: "#fff", border: 0, padding: "4px 10px", borderRadius: 4 }}>Run Queue (DRY_RUN)</button>
                  </>
                )}
                <button onClick={() => handleLoadAnalytics(c.campaignId)}>Analytics</button>
              </div>
            </div>
          ))}
        </div>

        {activeAnalytics && (
          <div style={{ marginTop: 20, background: "#0f172a", border: "1px solid #38bdf8", borderRadius: 10, padding: 16 }}>
            <h3 style={{ marginTop: 0, fontSize: 15 }}>Campaign Analytics: {activeAnalytics.campaignId} ({activeAnalytics.status})</h3>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13 }}>
              <span>Eligible: <strong>{activeAnalytics.eligible}</strong></span>
              <span>Suppressed: <strong>{activeAnalytics.suppressed}</strong></span>
              <span>Queued: <strong>{activeAnalytics.queued}</strong></span>
              <span>Simulated (DRY_RUN): <strong>{activeAnalytics.simulated}</strong></span>
              <span>Failed: <strong>{activeAnalytics.failed}</strong></span>
              <span>Retried: <strong>{activeAnalytics.retried}</strong></span>
            </div>
          </div>
        )}

        <div style={{ marginTop: 20, background: "#0f172a", border: "1px solid #1e293b", borderRadius: 10, padding: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>Founder Sales Cockpit — Real Revenue & Prospect Pipeline</h3>
            <button onClick={handleDiscoverProspects} style={{ background: "#059669", color: "#fff", border: 0, padding: "6px 12px", borderRadius: 6, cursor: "pointer" }}>
              Discover & Score Real Prospects
            </button>
          </div>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 12, marginTop: 10, color: "#cbd5e1" }}>
            <span>Qualified: <strong>{salesMetrics?.prospectsQualified ?? 0}</strong></span>
            <span>Legally Eligible: <strong style={{ color: "#fbbf24" }}>{salesMetrics?.legallyEligibleContacts ?? 0}</strong></span>
            <span>Founder Approved: <strong>{salesMetrics?.founderApprovedProposals ?? 0}</strong></span>
            <span>Proposals Drafted: <strong>{salesMetrics?.proposalsGenerated ?? 0}</strong></span>
            <span>Actually Sent: <strong>{salesMetrics?.messagesActuallySent ?? 0}</strong></span>
            <span>Replies: <strong>{salesMetrics?.repliesReceived ?? 0}</strong></span>
            <span>Acceptances: <strong>{salesMetrics?.customerAcceptances ?? 0}</strong></span>
            <span>Invoices: <strong>{salesMetrics?.invoicesIssued ?? 0}</strong></span>
            <span>Verified Payments: <strong>{salesMetrics?.paymentsVerified ?? 0}</strong></span>
            <span style={{ color: "#34d399" }}>Actual Collected: <strong>Rs {salesMetrics?.actualCollectedRevenueInr ?? 0}</strong></span>
          </div>
          {prospects.map((p) => (
            <div key={p.prospectId} style={{ marginTop: 8, padding: 10, background: "#070b14", borderRadius: 6, fontSize: 12, border: "1px solid #1e293b" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <div>
                  <strong>{p.company}</strong> {p.city ? `(${p.city} • ${p.compliance?.jurisdiction || p.jurisdiction || "UNKNOWN"})` : ""} • Score: <strong>{p.score}</strong> • <span style={{ color: "#38bdf8" }}>{p.stage}</span> • Channel: <strong>{p.bestChannel}</strong> ({p.publishedEmail || "none"})
                  <div style={{ color: p.compliance?.legallyEligible ? "#34d399" : "#f87171", marginTop: 2 }}>
                    Compliance: {p.compliance?.legallyEligible ? "ELIGIBLE" : `BLOCKED (${(p.compliance?.blockers || []).join(", ")})`}
                  </div>
                  <div style={{ color: "#94a3b8", marginTop: 2 }}>Offer: {p.recommendedOffer?.name} (Rs {p.recommendedOffer?.priceInr}) | Approval: {p.approvalStatus}</div>
                  <div style={{ color: "#94a3b8" }}>{(p.qualificationEvidence || []).join(" | ")}</div>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {p.stage === "Qualified" && <button onClick={() => handleGenerateProposal(p.prospectId)}>Prepare Proposal</button>}
                  {p.stage === "Proposal_Draft" && (
                    <>
                      <button onClick={() => handleApproveIndividual(p.prospectId)} style={{ background: "#059669", color: "#fff", border: 0, padding: "4px 8px", borderRadius: 4 }}>Approve</button>
                      <button onClick={() => handleRejectIndividual(p.prospectId)} style={{ background: "#dc2626", color: "#fff", border: 0, padding: "4px 8px", borderRadius: 4 }}>Reject</button>
                    </>
                  )}
                  {p.stage === "Founder_Approval" && (
                    <button onClick={() => handleDispatchApproved(p.prospectId)} style={{ background: "#7c3aed", color: "#fff", border: 0, padding: "4px 8px", borderRadius: 4 }}>Dispatch (DRY_RUN)</button>
                  )}
                </div>
              </div>
              {p.proposal?.emailDraft && (
                <div style={{ marginTop: 6, padding: 6, background: "#0f172a", borderRadius: 4, color: "#cbd5e1", whiteSpace: "pre-wrap" }}>
                  <strong>Subject:</strong> {p.proposal.emailDraft.subject}{"\n"}
                  {p.proposal.emailDraft.body}
                </div>
              )}
            </div>
          ))}
        </div>

        <div style={{ marginTop: 20, background: "#0f172a", border: "1px solid #1e293b", borderRadius: 10, padding: 16 }}>
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Job Queue & Retry Controls ({jobs.length})</h3>
          {jobs.map((j) => (
            <div key={j.jobId} style={{ fontSize: 12, padding: "6px 0", borderBottom: "1px solid #1e293b", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>{j.jobId} • {j.channel} • {j.recipient} • <strong>{j.status}</strong> (retries: {j.retryCount || 0})</span>
              {j.status === "FAILED" && <button onClick={() => handleRetryJob(j.jobId)}>Retry</button>}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
