import React, { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Building2, Download, Upload, Trash2, Edit3, Plus, AlertTriangle, Users, Landmark, Check, Sparkles, Eye, EyeOff, RotateCcw, Wifi, ChevronDown, ChevronUp } from 'lucide-react'
import { formatINR } from '../lib/format.js'
import { getCompanyBankAccounts } from '../lib/calc.js'
import { loadAiConfig, saveAiConfig, clearAiConfig, testAiConnection } from '../lib/garudaAiClient.js'
import { APP_NAME, APP_VERSION_LABEL } from '../config/appMeta.js'
import { DEFAULT_INDUSTRY_PACK_ID, getIndustryPackList, getIndustryPack } from '../config/industryPacks.js'
import AgentModal, { formatAgentRateSummary } from './AgentModal.jsx'

const EMPTY_BANK_FORM = {
  id: '',
  label: '',
  bankHolder: '',
  bankName: '',
  bankBranch: '',
  bankAccount: '',
  bankIfsc: '',
  upiId: '',
  isDefault: false
}

export default function SettingsView({
  companies,
  activeCompanyId,
  invoices,
  agents = [],
  parties = [],
  commissionEntries = [],
  auditLogs = [],
  onRevertAuditEntry,
  onSaveAgent,
  onDeleteAgent,
  onSaveCompany,
  onExportBackup,
  onRestoreBackup,
  onExportGstr1,
  onZeroGapDelete,
  showToast
}) {
  const fileRef = useRef(null)
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState({
    name: '', shortName: '', shortCode: '', industryPackId: DEFAULT_INDUSTRY_PACK_ID, gstin: '', address: '', phone: '', email: '', terms: '', bankAccounts: []
  })
  const [bankEditorOpen, setBankEditorOpen] = useState(false)
  const [bankForm, setBankForm] = useState(EMPTY_BANK_FORM)
  const [seriesFilter, setSeriesFilter] = useState('kaccha')
  const [adminConfirmInv, setAdminConfirmInv] = useState(null)
  const [confirmDeleteAgent, setConfirmDeleteAgent] = useState(null)
  const [agentModalOpen, setAgentModalOpen] = useState(false)
  const [editingAgent, setEditingAgent] = useState(null)
  const [aiCfg, setAiCfg] = useState(() => loadAiConfig())
  const [showAiKey, setShowAiKey] = useState(false)
  const [showProxyPin, setShowProxyPin] = useState(false)
  const [showByok, setShowByok] = useState(false)
  const [testingConn, setTestingConn] = useState(false)
  const [testResult, setTestResult] = useState(null)

  const handleSaveAiCfg = () => {
    saveAiConfig(aiCfg)
    const configured = Boolean(aiCfg.proxyUrl.trim() || aiCfg.apiKey.trim())
    showToast(configured ? 'AI Connection saved (local device only)' : 'AI Connection cleared', 'success')
  }

  const handleClearAiCfg = () => {
    clearAiConfig()
    setAiCfg({ mode: 'auto', proxyUrl: '', proxyPin: '', apiKey: '', endpoint: '', model: '', format: 'auto' })
    setTestResult(null)
    showToast('AI Connection cleared')
  }

  const handleTestConnection = async () => {
    setTestingConn(true)
    setTestResult(null)
    try {
      const res = await testAiConnection(aiCfg)
      setTestResult(res)
      showToast(res.ok ? 'Connection OK!' : 'Connection failed', res.ok ? 'success' : 'error')
    } finally {
      setTestingConn(false)
    }
  }

  const openEdit = (c) => {
    setEditing(c.id)
    setBankEditorOpen(false)
    setBankForm(EMPTY_BANK_FORM)
    setForm({
      name: c.name || '',
      shortName: c.shortName || '',
      shortCode: c.shortCode || '',
      industryPackId: c.industryPackId || DEFAULT_INDUSTRY_PACK_ID,
      gstin: c.gstin || '',
      address: c.address || '',
      phone: c.phone || '',
      email: c.email || '',
      terms: c.terms || '',
      bankAccounts: getCompanyBankAccounts(c).map((b) => ({ ...b }))
    })
  }

  const openNew = () => {
    setEditing('new')
    setBankEditorOpen(false)
    setBankForm(EMPTY_BANK_FORM)
    setForm({
      name: '', shortName: '', shortCode: '', industryPackId: DEFAULT_INDUSTRY_PACK_ID, gstin: '', address: '', phone: '', email: '', terms: 'Goods once sold will not be taken back.', bankAccounts: []
    })
  }

  const openAddBank = () => {
    setBankForm({
      ...EMPTY_BANK_FORM,
      isDefault: form.bankAccounts.length === 0
    })
    setBankEditorOpen(true)
  }

  const openEditBank = (b) => {
    setBankForm({ ...EMPTY_BANK_FORM, ...b })
    setBankEditorOpen(true)
  }

  const handleSaveBankToForm = () => {
    const cleanLabel = bankForm.label.trim()
    const cleanName = bankForm.bankName.trim()
    const cleanAcc = bankForm.bankAccount.trim()
    const cleanIfsc = bankForm.bankIfsc.trim().toUpperCase()
    const cleanUpi = bankForm.upiId.trim()
    if (!cleanLabel && !cleanName && !cleanAcc && !cleanUpi) {
      return showToast('Bank naam, Account No ya UPI ID daalein', 'error')
    }
    const id = bankForm.id || `bank_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
    const entry = {
      id,
      label: cleanLabel || cleanName || cleanUpi || 'Bank Account',
      bankHolder: bankForm.bankHolder.trim(),
      bankName: cleanName,
      bankBranch: bankForm.bankBranch.trim(),
      bankAccount: cleanAcc,
      bankIfsc: cleanIfsc,
      upiId: cleanUpi,
      isDefault: Boolean(bankForm.isDefault)
    }
    setForm((prev) => {
      const exists = prev.bankAccounts.some((x) => x.id === id)
      let next = exists
        ? prev.bankAccounts.map((x) => (x.id === id ? entry : x))
        : [...prev.bankAccounts, entry]
      if (entry.isDefault) {
        next = next.map((x) => ({ ...x, isDefault: x.id === id }))
      } else if (!next.some((x) => x.isDefault) && next.length > 0) {
        next = next.map((x, idx) => ({ ...x, isDefault: idx === 0 }))
      }
      return { ...prev, bankAccounts: next }
    })
    setBankEditorOpen(false)
    setBankForm(EMPTY_BANK_FORM)
  }

  const handleSetDefaultBank = (id) => {
    setForm((prev) => ({
      ...prev,
      bankAccounts: prev.bankAccounts.map((b) => ({ ...b, isDefault: b.id === id }))
    }))
  }

  const handleDeleteBank = (id) => {
    setForm((prev) => {
      const next = prev.bankAccounts.filter((b) => b.id !== id)
      if (next.length > 0 && !next.some((b) => b.isDefault)) {
        next[0] = { ...next[0], isDefault: true }
      }
      return { ...prev, bankAccounts: next }
    })
  }

  const handleSaveCompany = async () => {
    if (!form.name.trim() || !form.shortCode.trim()) {
      return showToast('Company name aur Short Code zaroori hai', 'error')
    }
    const accounts = form.bankAccounts
    const defaultAcc = accounts.find((b) => b.isDefault) || accounts[0] || null
    await onSaveCompany({
      id: editing === 'new' ? undefined : editing,
      name: form.name.trim(),
      shortName: form.shortName.trim() || form.name.trim().slice(0, 14),
      shortCode: form.shortCode.trim().toUpperCase(),
      industryPackId: form.industryPackId || DEFAULT_INDUSTRY_PACK_ID,
      gstin: form.gstin.trim().toUpperCase(),
      address: form.address.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      terms: form.terms,
      bankAccounts: accounts,
      // Keep legacy top-level fields synced with default account for backward compatibility
      bankHolder: defaultAcc?.bankHolder || '',
      bankName: defaultAcc?.bankName || '',
      bankBranch: defaultAcc?.bankBranch || '',
      bankAccount: defaultAcc?.bankAccount || '',
      bankIfsc: defaultAcc?.bankIfsc || '',
      upiId: defaultAcc?.upiId || '',
      isComplete: Boolean(form.gstin.trim() && (defaultAcc?.bankAccount || defaultAcc?.upiId))
    })
    setEditing(null)
  }

  const handleFileImport = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      const json = JSON.parse(text)
      await onRestoreBackup(json)
    } catch (err) {
      showToast(err?.message || 'Backup file valid nahi hai', 'error')
    }
  }

  const seriesInvoices = invoices
    .filter((i) => i.companyId === activeCompanyId && i.billType === seriesFilter)
    .sort((a, b) => (Number(a.seqNo) || 0) - (Number(b.seqNo) || 0))

  return (
    <div className="stack" style={{ gap: 12 }}>
      {/* App Version Banner */}
      <div className="row-between" style={{ padding: '2px 2px 0' }}>
        <div className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>
          {APP_NAME} · Offline Local Workspace
        </div>
        <span className="badge badge-gold" style={{ fontSize: 10.5 }}>{APP_VERSION_LABEL}</span>
      </div>

      {/* Companies Master */}
      <div className="row-between">
        <div className="section-title" style={{ margin: 0 }}>Companies Master</div>
        <button type="button" className="btn btn-gold btn-sm" onClick={openNew}>
          <Plus size={14} /> Add Company
        </button>
      </div>
      <div className="stack-sm">
        {companies.map((c) => {
          const pack = getIndustryPack(c)
          return (
            <div key={c.id} className="card" style={{ padding: 12, marginTop: 0 }}>
              <div className="row-between">
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <Building2 size={15} className="gold" />
                    <span style={{ fontSize: 14, fontWeight: 700 }}>{c.name}</span>
                  </div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>
                    Code: <b>{c.shortCode}</b> · {c.gstin ? `GSTIN: ${c.gstin}` : 'GSTIN not set (editable)'}
                  </div>
                  <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                    {c.id === activeCompanyId && <span className="badge badge-gold">Active</span>}
                    <span className="badge badge-muted">{pack.shortName}</span>
                    {c.gstin ? (
                      <span className="badge badge-emerald">Profile Ready</span>
                    ) : (
                      <span className="badge badge-coral">Incomplete — Edit karein</span>
                    )}
                  </div>
                </div>
                <button type="button" className="icon-btn" onClick={() => openEdit(c)} aria-label="Edit company">
                  <Edit3 size={15} />
                </button>
              </div>
            </div>
          )
        })}
      </div>

      {/* Commission Agents Master */}
      <div className="row-between">
        <div className="section-title" style={{ margin: 0 }}>Commission Agents ({agents.length})</div>
        <button
          type="button"
          className="btn btn-gold btn-sm"
          onClick={() => {
            setEditingAgent(null)
            setAgentModalOpen(true)
          }}
        >
          <Plus size={14} /> Add Agent
        </button>
      </div>
      {agents.length === 0 ? (
        <div className="card empty-state" style={{ marginTop: 0 }}>
          Koi agent added nahi hai. Unlimited agents add karein — Steel & Cement alag rate set karein.
        </div>
      ) : (
        <div className="stack-sm">
          {agents.map((a) => (
            <div key={a.id} className="card" style={{ padding: 12, marginTop: 0 }}>
              <div className="row-between">
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6 }}>
                    <Users size={14} className="emerald" />
                    <span style={{ fontSize: 14, fontWeight: 700 }}>{a.name}</span>
                    {a.active === false && <span className="badge badge-muted">Inactive</span>}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    {a.phone ? `${a.phone} · ` : ''}{formatAgentRateSummary(a)}
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 32, height: 32 }}
                    onClick={() => {
                      setEditingAgent(a)
                      setAgentModalOpen(true)
                    }}
                    aria-label="Edit agent"
                  >
                    <Edit3 size={14} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ width: 32, height: 32, color: '#F87171' }}
                    onClick={() => setConfirmDeleteAgent(a)}
                    aria-label="Delete agent"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* AI Connection — Option A (GARUDA Proxy) + BYOK Fallback */}
      <div className="section-title" style={{ marginBottom: 0 }}>AI Connection (GARUDA Proxy + Fallback)</div>
      <div className="card stack">
        <div className="row" style={{ gap: 6, fontSize: 12.5, fontWeight: 700, color: 'var(--gold)' }}>
          <Sparkles size={15} />
          <span>Option A: GARUDA Cloudflare Proxy (Recommended)</span>
        </div>
        <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.4 }}>
          Proxy URL aur Access PIN sirf is device ke localStorage mein save hote hain (Backup JSON mein export nahi hote). API keys server-side safe rehti hain.
        </div>

        <div className="field">
          <label>Default Execution Mode</label>
          <div className="seg">
            {[
              { id: 'auto', label: 'Auto' },
              { id: 'offline', label: 'Offline' },
              { id: 'online', label: 'Online' }
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`seg-btn ${aiCfg.mode === opt.id ? 'active' : ''}`}
                style={{ fontSize: 11.5, padding: '6px 8px' }}
                onClick={() => setAiCfg({ ...aiCfg, mode: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="field">
          <label>GARUDA Proxy URL</label>
          <input
            className="input mono"
            placeholder="https://garuda-tradeos-ai-proxy.your-name.workers.dev"
            value={aiCfg.proxyUrl}
            onChange={(e) => setAiCfg({ ...aiCfg, proxyUrl: e.target.value })}
            autoComplete="off"
          />
        </div>

        <div className="field">
          <label>Access PIN (Optional)</label>
          <div className="row" style={{ gap: 6 }}>
            <input
              className="input mono"
              style={{ flex: 1 }}
              type={showProxyPin ? 'text' : 'password'}
              placeholder="Optional X-Garuda-Pin"
              value={aiCfg.proxyPin}
              onChange={(e) => setAiCfg({ ...aiCfg, proxyPin: e.target.value })}
              autoComplete="off"
            />
            <button
              type="button"
              className="icon-btn"
              onClick={() => setShowProxyPin((v) => !v)}
              aria-label={showProxyPin ? 'Hide PIN' : 'Show PIN'}
            >
              {showProxyPin ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>

        {/* Collapsible BYOK Fallback */}
        <button
          type="button"
          className="btn btn-outline btn-sm row-between"
          style={{ width: '100%' }}
          onClick={() => setShowByok((v) => !v)}
        >
          <span>BYOK Fallback Key (Optional)</span>
          {showByok ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </button>

        {showByok && (
          <div className="stack-sm" style={{ padding: 10, background: '#0D1219', borderRadius: 10, border: '1px solid var(--border)' }}>
            <div className="muted" style={{ fontSize: 11 }}>
              Auto defaults: `AIza...` (gemini-2.5-flash) · `sk-or-...` (google/gemini-2.5-flash-lite) · `gsk_...` (qwen/qwen3.8-27b)
            </div>
            <div className="field">
              <label>API Key</label>
              <div className="row" style={{ gap: 6 }}>
                <input
                  className="input mono"
                  style={{ flex: 1 }}
                  type={showAiKey ? 'text' : 'password'}
                  placeholder="Optional fallback API key..."
                  value={aiCfg.apiKey}
                  onChange={(e) => setAiCfg({ ...aiCfg, apiKey: e.target.value })}
                  autoComplete="off"
                />
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setShowAiKey((v) => !v)}
                  aria-label={showAiKey ? 'Hide API key' : 'Show API key'}
                >
                  {showAiKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>
            <div className="field">
              <label>HTTPS Endpoint URL (Optional Override)</label>
              <input
                className="input mono"
                placeholder="https://your-endpoint.example/v1/chat/completions"
                value={aiCfg.endpoint}
                onChange={(e) => setAiCfg({ ...aiCfg, endpoint: e.target.value })}
              />
            </div>
            <div className="grid-2">
              <div className="field">
                <label>Model (Optional)</label>
                <input
                  className="input mono"
                  placeholder="Optional model id"
                  value={aiCfg.model}
                  onChange={(e) => setAiCfg({ ...aiCfg, model: e.target.value })}
                />
              </div>
              <div className="field">
                <label>Format</label>
                <select
                  className="select"
                  value={aiCfg.format}
                  onChange={(e) => setAiCfg({ ...aiCfg, format: e.target.value })}
                >
                  <option value="auto">Auto Detect</option>
                  <option value="standard">Standard Chat API</option>
                  <option value="direct_vision">Direct Vision API</option>
                </select>
              </div>
            </div>
          </div>
        )}

        {testResult && (
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              fontSize: 11.5,
              border: `1px solid ${testResult.ok ? 'rgba(16,185,129,0.5)' : 'rgba(239,68,68,0.5)'}`,
              background: testResult.ok ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
              color: testResult.ok ? '#6EE7B7' : '#FCA5A5'
            }}
          >
            {testResult.message}
          </div>
        )}

        <div className="grid-3">
          <button type="button" className="btn btn-gold btn-sm" onClick={handleSaveAiCfg}>
            <Check size={14} /> Save
          </button>
          <button type="button" className="btn btn-surface btn-sm" onClick={handleTestConnection} disabled={testingConn}>
            <Wifi size={14} /> {testingConn ? 'Testing...' : 'Test'}
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={handleClearAiCfg}>
            Clear
          </button>
        </div>
      </div>

      {/* Audit Log & 1-Tap Undo */}
      <div className="section-title" style={{ marginBottom: 0 }}>Audit Log & 1-Tap Undo ({auditLogs.length})</div>
      <div className="card stack-sm">
        {auditLogs.length === 0 ? (
          <div className="muted" style={{ fontSize: 12 }}>Abhi koi executed action log nahi hai.</div>
        ) : (
          auditLogs.slice(0, 12).map((log) => (
            <div
              key={log.id}
              className="row-between"
              style={{ padding: '8px 10px', background: '#0D1219', border: '1px solid var(--border)', borderRadius: 10, gap: 8 }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600, color: log.reverted ? 'var(--text-muted)' : 'var(--text)' }}>
                  {log.summary}
                </div>
                <div className="muted" style={{ fontSize: 10.5 }}>
                  {log.actionType} · {String(log.timestamp || '').replace('T', ' ').slice(0, 16)}
                  {log.reverted ? ' · Reverted' : ''}
                </div>
              </div>
              {!log.reverted && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  style={{ padding: '4px 8px', fontSize: 11, flexShrink: 0 }}
                  onClick={() => onRevertAuditEntry?.(log.id)}
                >
                  <RotateCcw size={12} /> Revert
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Backup, Restore & CA Export */}
      <div className="section-title" style={{ marginBottom: 0 }}>Data Safety & CA Export</div>
      <div className="card stack">
        <div className="muted" style={{ fontSize: 12 }}>
          Sabhi data aapke phone ke local IndexedDB mein ₹0 cost par saved rehta hai. Regular JSON backup phone/Drive mein rakhein.
        </div>
        <div className="grid-2">
          <button type="button" className="btn btn-gold" onClick={onExportBackup}>
            <Download size={15} /> Export JSON
          </button>
          <button type="button" className="btn btn-surface" onClick={() => fileRef.current?.click()}>
            <Upload size={15} /> Restore JSON
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={handleFileImport} />
        </div>
        <button type="button" className="btn btn-outline btn-block" onClick={onExportGstr1}>
          <Download size={15} /> Download CA-Ready GSTR-1 CSV
        </button>
      </div>

      {/* Invoice Series & Zero-Gap Delete / Re-sequence Tool */}
      <div className="section-title" style={{ marginBottom: 0 }}>Series & Zero-Gap Delete Tool</div>
      <div className="card stack">
        <div className="seg">
          <button
            type="button"
            className={`seg-btn ${seriesFilter === 'kaccha' ? 'active' : ''}`}
            onClick={() => setSeriesFilter('kaccha')}
          >
            Kaccha (Safe)
          </button>
          <button
            type="button"
            className={`seg-btn ${seriesFilter === 'gst' ? 'active-coral' : ''}`}
            onClick={() => setSeriesFilter('gst')}
          >
            Pakka GST
          </button>
        </div>

        {seriesFilter === 'gst' && (
          <div className="card card-coral" style={{ padding: 10, marginTop: 0 }}>
            <div className="row" style={{ alignItems: 'flex-start', fontSize: 12, color: '#FECACA' }}>
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                <b>GST Compliance Warning:</b> Issued Pakka GST invoice delete ya re-sequence karne se pehle apne CA se salah zaroor lein.
              </span>
            </div>
          </div>
        )}

        {seriesInvoices.length === 0 ? (
          <div className="empty-state" style={{ padding: 14 }}>Is series mein koi bill nahi hai.</div>
        ) : (
          <div className="stack-sm">
            {seriesInvoices.map((inv) => (
              <div key={inv.id} className="row-between" style={{ padding: '8px 10px', background: '#0D1219', border: '1px solid var(--border)', borderRadius: 10 }}>
                <div>
                  <div className="mono bold" style={{ fontSize: 13 }}>{inv.invoiceNo}</div>
                  <div className="muted" style={{ fontSize: 11 }}>{inv.partyName} · {inv.date} · {formatINR(inv.grandTotal)}</div>
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  style={{ width: 32, height: 32, color: '#F87171', borderColor: 'rgba(239,68,68,0.4)' }}
                  onClick={() => {
                    if (inv.billType === 'gst') {
                      setAdminConfirmInv(inv)
                    } else {
                      onZeroGapDelete(inv.id, false)
                    }
                  }}
                  aria-label="Delete and re-sequence"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Edit Company Modal (Portal escapes .app-body stacking context so FAB never overlaps) */}
      {editing && createPortal(
        <div className="modal-backdrop" onClick={() => setEditing(null)}>
          <div className="modal-sheet full" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div style={{ fontWeight: 700 }}>{editing === 'new' ? 'Add Company' : 'Edit Company Profile'}</div>
            </div>
            <div className="modal-body stack">
              <div className="field"><label>Legal Name</label><input className="input" placeholder="Apni firm ka naam" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div className="grid-2">
                <div className="field"><label>Short Tab Name</label><input className="input" placeholder="My Firm" value={form.shortName} onChange={(e) => setForm({ ...form, shortName: e.target.value })} /></div>
                <div className="field"><label>Invoice Code</label><input className="input" placeholder="MF" value={form.shortCode} onChange={(e) => setForm({ ...form, shortCode: e.target.value })} /></div>
              </div>
              <div className="field">
                <label>Business Type (Industry Pack)</label>
                <div className="stack-sm" style={{ gap: 6 }}>
                  {getIndustryPackList().map((pack) => {
                    const active = (form.industryPackId || DEFAULT_INDUSTRY_PACK_ID) === pack.id
                    return (
                      <button
                        key={pack.id}
                        type="button"
                        className={`card pressable ${active ? 'card-gold' : ''}`}
                        style={{
                          textAlign: 'left',
                          padding: '9px 11px',
                          marginTop: 0,
                          borderColor: active ? 'var(--gold)' : 'var(--border)'
                        }}
                        onClick={() => setForm({ ...form, industryPackId: pack.id })}
                      >
                        <div className="row-between">
                          <div>
                            <div style={{ fontSize: 13, fontWeight: 700, color: active ? 'var(--gold)' : 'var(--text-1)' }}>
                              {pack.name}
                            </div>
                            <div className="muted" style={{ fontSize: 11 }}>{pack.tagline}</div>
                          </div>
                          {active && <Check size={16} className="gold" />}
                        </div>
                      </button>
                    )
                  })}
                </div>
                <div className="muted" style={{ fontSize: 10.5, marginTop: 4 }}>
                  Active: {getIndustryPack(form.industryPackId).shortName} · Units: {getIndustryPack(form.industryPackId).units.join(', ')}
                </div>
              </div>
              <div className="grid-2">
                <div className="field"><label>GSTIN</label><input className="input mono" placeholder="23XXXXX..." value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value })} /></div>
                <div className="field"><label>Phone</label><input className="input" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
              </div>
              <div className="field"><label>Address</label><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></div>
              <div className="field"><label>Email</label><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>

              {/* Multi Bank Accounts Manager */}
              <div className="divider" style={{ margin: '4px 0' }} />
              <div className="row-between">
                <div className="row" style={{ gap: 6 }}>
                  <Landmark size={15} className="gold" />
                  <span style={{ fontSize: 13, fontWeight: 700 }}>Bank Accounts ({form.bankAccounts.length})</span>
                </div>
                <button type="button" className="btn btn-gold btn-sm" onClick={openAddBank}>
                  <Plus size={13} /> Add Bank
                </button>
              </div>

              {bankEditorOpen && (
                <div className="card card-gold stack-sm" style={{ padding: 11, marginTop: 0 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)' }}>
                    {bankForm.id ? 'Edit Bank Account' : 'New Bank Account'}
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label>Label / Nickname</label>
                      <input className="input" placeholder="e.g. HDFC Current" value={bankForm.label} onChange={(e) => setBankForm({ ...bankForm, label: e.target.value })} />
                    </div>
                    <div className="field">
                      <label>UPI ID</label>
                      <input className="input" placeholder="name@bank" value={bankForm.upiId} onChange={(e) => setBankForm({ ...bankForm, upiId: e.target.value })} />
                    </div>
                  </div>
                  <div className="field">
                    <label>Account Holder Name</label>
                    <input className="input" value={bankForm.bankHolder} onChange={(e) => setBankForm({ ...bankForm, bankHolder: e.target.value })} />
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label>Bank Name</label>
                      <input className="input" placeholder="SBI / HDFC / ICICI" value={bankForm.bankName} onChange={(e) => setBankForm({ ...bankForm, bankName: e.target.value })} />
                    </div>
                    <div className="field">
                      <label>Branch</label>
                      <input className="input" placeholder="Branch name" value={bankForm.bankBranch} onChange={(e) => setBankForm({ ...bankForm, bankBranch: e.target.value })} />
                    </div>
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label>Account Number</label>
                      <input className="input mono" value={bankForm.bankAccount} onChange={(e) => setBankForm({ ...bankForm, bankAccount: e.target.value })} />
                    </div>
                    <div className="field">
                      <label>IFSC Code</label>
                      <input className="input mono" value={bankForm.bankIfsc} onChange={(e) => setBankForm({ ...bankForm, bankIfsc: e.target.value.toUpperCase() })} />
                    </div>
                  </div>
                  <label className="row" style={{ gap: 8, fontSize: 12, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(bankForm.isDefault)}
                      onChange={(e) => setBankForm({ ...bankForm, isDefault: e.target.checked })}
                    />
                    <span>Set as Default Bank Account for invoices</span>
                  </label>
                  <div className="grid-2">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => setBankEditorOpen(false)}>Cancel</button>
                    <button type="button" className="btn btn-emerald btn-sm" onClick={handleSaveBankToForm}>Save Bank</button>
                  </div>
                </div>
              )}

              {form.bankAccounts.length === 0 && !bankEditorOpen ? (
                <div className="muted" style={{ fontSize: 11.5, padding: '8px 10px', background: '#0D1219', border: '1px dashed var(--border)', borderRadius: 10 }}>
                  Koi bank account added nahi hai. <b>+ Add Bank</b> dabakar 1, 2, 5 ya jitne chahein bank accounts manually add karein.
                </div>
              ) : (
                <div className="stack-sm">
                  {form.bankAccounts.map((b) => (
                    <div key={b.id} style={{ padding: 10, background: '#0D1219', border: `1px solid ${b.isDefault ? 'var(--gold)' : 'var(--border)'}`, borderRadius: 10 }}>
                      <div className="row-between">
                        <div style={{ minWidth: 0 }}>
                          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 13, fontWeight: 700 }}>{b.label || b.bankName || 'Bank Account'}</span>
                            {b.isDefault && <span className="badge badge-gold">Default</span>}
                          </div>
                          <div className="muted mono" style={{ fontSize: 11, marginTop: 2 }}>
                            {b.bankName}{b.bankBranch ? ` · ${b.bankBranch}` : ''}
                          </div>
                          {(b.bankAccount || b.bankIfsc) && (
                            <div className="muted mono" style={{ fontSize: 11 }}>
                              {b.bankAccount ? `A/C ${b.bankAccount}` : ''}{b.bankIfsc ? ` · ${b.bankIfsc}` : ''}
                            </div>
                          )}
                          {b.upiId && (
                            <div className="muted" style={{ fontSize: 10.5 }}>UPI: {b.upiId}</div>
                          )}
                        </div>
                        <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                          {!b.isDefault && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 30, height: 30, color: 'var(--gold)' }}
                              onClick={() => handleSetDefaultBank(b.id)}
                              title="Set Default"
                              aria-label="Set default bank"
                            >
                              <Check size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 30, height: 30 }}
                            onClick={() => openEditBank(b)}
                            aria-label="Edit bank"
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            style={{ width: 30, height: 30, color: '#F87171' }}
                            onClick={() => handleDeleteBank(b.id)}
                            aria-label="Delete bank"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="field"><label>Terms & Conditions</label><textarea className="textarea" value={form.terms} onChange={(e) => setForm({ ...form, terms: e.target.value })} /></div>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button>
              <button type="button" className="btn btn-gold" onClick={handleSaveCompany}>Save Company</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Admin Confirm Modal for Pakka GST Delete */}
      {adminConfirmInv && createPortal(
        <div className="modal-backdrop" onClick={() => setAdminConfirmInv(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="coral bold">Admin GST Override</div>
            </div>
            <div className="modal-body">
              <div style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--text-2)' }}>
                Aap Pakka GST invoice <b>{adminConfirmInv.invoiceNo}</b> delete karke baki bills re-sequence kar rahe hain.
                <br /><br />
                Agar yeh bill GSTR-1 mein ja chuka hai to CA se verify karein. Kya aap sure hain?
              </div>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setAdminConfirmInv(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-coral"
                onClick={async () => {
                  await onZeroGapDelete(adminConfirmInv.id, true)
                  setAdminConfirmInv(null)
                }}
              >
                Delete & Re-sequence
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      {confirmDeleteAgent && createPortal(
        <div className="modal-backdrop" onClick={() => setConfirmDeleteAgent(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="coral bold">Delete Agent Confirmation</div>
            </div>
            <div className="modal-body" style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--text-2)' }}>
              Kya aap agent <b>{confirmDeleteAgent.name}</b> ko delete karna chahte hain?
              <br /><br />
              Linked Parties: <b>{parties.filter((p) => p.agentId === confirmDeleteAgent.id).length}</b><br />
              Commission Entries: <b>{commissionEntries.filter((c) => c.agentId === confirmDeleteAgent.id).length}</b>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setConfirmDeleteAgent(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-coral"
                onClick={async () => {
                  await onDeleteAgent?.(confirmDeleteAgent.id)
                  setConfirmDeleteAgent(null)
                }}
              >
                Delete Agent
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
      <AgentModal
        open={agentModalOpen}
        initialAgent={editingAgent}
        companyId={activeCompanyId}
        onClose={() => {
          setAgentModalOpen(false)
          setEditingAgent(null)
        }}
        onSave={onSaveAgent}
        showToast={showToast}
      />
    </div>
  )
}
