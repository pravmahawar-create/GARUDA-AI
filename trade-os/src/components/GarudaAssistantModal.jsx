import React, { useEffect, useRef, useState } from 'react'
import {
  X,
  Send,
  Paperclip,
  Camera,
  FileText,
  Sparkles,
  Receipt,
  UserPlus,
  Settings as SettingsIcon,
  ShieldCheck,
  AlertTriangle,
  History,
  RotateCcw
} from 'lucide-react'
import {
  queryGarudaLocalBrain,
  parseOfflineActionDraft,
  buildCompactDbContext
} from '../lib/garudaLocalBrain.js'
import {
  askGarudaAi,
  prepareAttachment,
  hasAiConfig,
  loadAiConfig,
  saveAiConfig
} from '../lib/garudaAiClient.js'
import { captureNativePhoto, pickNativeFiles, pushBackHandler } from '../lib/nativeMedia.js'

const QUICK_PROMPTS = [
  'Aaj ki sale',
  'Total baki',
  'Bank details do',
  'Is mahine ka GST',
  'Sariya stock'
]

const ACTION_META = {
  load_quick_bill: { title: 'Draft Quick Bill', warning: 'Bill auto-save nahi hoga — Quick Bill screen mein review karke Save karein.' },
  add_new_party: { title: 'Add New Party', warning: 'Confirm karne par nayi party Khata mein add hogi (1-tap Revert available).' },
  edit_party: { title: 'Edit Party Details', warning: 'Confirm karne par party details update hongi (Before → After audit log saved).' },
  record_payment: { title: 'Record Payment', warning: 'Confirm karne par payment entry add hogi aur baki balance update hoga.' },
  update_stock: { title: 'Update Stock', warning: 'Confirm karne par product stock quantity update hogi.' },
  mark_commission_paid: { title: 'Mark Commission Paid', warning: 'Confirm karne par commission entry Paid mark hogi.' },
  revoke_invoice: { title: 'Cancel / Restore Bill', warning: 'Bill cancel karne par stock wapas restore hoga aur commission reverse hogi.' },
  delete_invoice: { title: 'Delete Bill (Zero-Gap)', warning: 'CAUTION: Bill delete hoga, stock restore hoga (agar cancelled nahi tha), aur baaki auto bills re-sequence honge.' }
}

function makeWelcomeMessage() {
  return {
    id: 'welcome',
    role: 'assistant',
    text:
      'Namaste! Mai GARUDA hoon.\n' +
      'Rule: **Agent = Draft Boss, Owner = Final Lock.** Koi bhi badlaav aapki confirmation ke bina save nahi hota.\n\n' +
      'Party hisab, Agent commission, GST summary, Stock ya Bank details bina internet poochhein. Bill photo, Visiting card ya PDF attach karke draft banwayein.',
    attachments: [],
    action: null
  }
}

function renderInlineBold(text) {
  const parts = String(text || '').split(/(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`)/g)
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return <strong key={idx} style={{ color: '#F8FAFC' }}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={idx} style={{ fontStyle: 'italic', color: '#E2E8F0' }}>{part.slice(1, -1)}</em>
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code
          key={idx}
          style={{
            background: 'rgba(229,184,92,0.16)',
            color: '#FDE68A',
            padding: '1px 4px',
            borderRadius: 4,
            fontSize: 12
          }}
        >
          {part.slice(1, -1)}
        </code>
      )
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>
  })
}

export default function GarudaAssistantModal({
  open,
  onClose,
  activeCompany,
  invoices = [],
  parties = [],
  agents = [],
  commissionEntries = [],
  payments = [],
  products = [],
  auditLogs = [],
  onRevertAuditEntry,
  onExecuteAction,
  onLoadQuickBill,
  onSaveParty,
  onOpenSettings,
  showToast
}) {
  const [messages, setMessages] = useState([makeWelcomeMessage()])
  const [input, setInput] = useState('')
  const [attachments, setAttachments] = useState([])
  const [sending, setSending] = useState(false)
  const [confirmDraft, setConfirmDraft] = useState(null)
  const [mode, setMode] = useState(() => loadAiConfig().mode || 'auto')
  const [showAudit, setShowAudit] = useState(false)
  const fileRef = useRef(null)
  const camRef = useRef(null)
  const endRef = useRef(null)

  useEffect(() => {
    if (open) {
      setMode(loadAiConfig().mode || 'auto')
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 80)
    }
  }, [open, messages.length])

  // Nested back-button handlers for confirmDraft & audit drawer
  useEffect(() => {
    if (!open || !confirmDraft) return undefined
    return pushBackHandler(() => {
      setConfirmDraft(null)
      return true
    })
  }, [open, confirmDraft])

  useEffect(() => {
    if (!open || !showAudit) return undefined
    return pushBackHandler(() => {
      setShowAudit(false)
      return true
    })
  }, [open, showAudit])

  if (!open) return null

  const handleModeChange = (nextMode) => {
    setMode(nextMode)
    const cur = loadAiConfig()
    saveAiConfig({ ...cur, mode: nextMode })
    showToast?.(`GARUDA Mode: ${nextMode.toUpperCase()}`, 'success')
  }

  const processSelectedFiles = async (files) => {
    if (!files || files.length === 0) return
    const next = []
    for (const file of files) {
      try {
        const prepared = await prepareAttachment(file)
        if (prepared.sizeWarning) showToast?.(prepared.sizeWarning, 'error')
        next.push(prepared)
      } catch (err) {
        showToast?.(err?.message || 'File attach nahi ho payi', 'error')
      }
    }
    if (next.length > 0) setAttachments((prev) => [...prev, ...next])
  }

  const handleAttachFiles = async (e) => {
    const files = Array.from(e.target.files || [])
    e.target.value = ''
    await processSelectedFiles(files)
  }

  const handleOpenFilePicker = async () => {
    try {
      const files = await pickNativeFiles({
        mimeSpec: 'image/*,application/pdf',
        multiple: true,
        fallbackInputRef: fileRef
      })
      if (files.length > 0) await processSelectedFiles(files)
    } catch (err) {
      showToast?.(err?.message || 'File picker open nahi ho paya', 'error')
    }
  }

  const handleOpenCamera = async () => {
    try {
      const files = await captureNativePhoto(camRef)
      if (files.length > 0) await processSelectedFiles(files)
    } catch (err) {
      showToast?.(err?.message || 'Camera open nahi ho paya', 'error')
    }
  }

  const removeAttachment = (id) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id))
  }

  const handleSend = async (forcedText) => {
    const prompt = String(forcedText !== undefined ? forcedText : input).trim()
    const currentAttachments = [...attachments]
    if (!prompt && currentAttachments.length === 0) return
    if (sending) return

    const userMsg = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: prompt || `(${currentAttachments.length} attachment${currentAttachments.length > 1 ? 's' : ''})`,
      attachments: currentAttachments.map((a) => ({
        id: a.id,
        name: a.name,
        kind: a.kind,
        dataUrl: a.kind === 'image' ? a.dataUrl : ''
      }))
    }
    setMessages((prev) => [...prev, userMsg])
    setInput('')
    setAttachments([])
    setSending(true)

    const dbState = {
      activeCompany,
      invoices,
      parties,
      agents,
      commissionEntries,
      payments,
      products
    }

    try {
      // Step 1: Fast deterministic local lookup when no files attached and not forced Online
      if (currentAttachments.length === 0 && mode !== 'online') {
        const local = queryGarudaLocalBrain(prompt, dbState)
        if (local.handled) {
          setMessages((prev) => [
            ...prev,
            {
              id: `a_${Date.now()}`,
              role: 'assistant',
              text: local.reply,
              badge: 'Live DB (Offline Ready)',
              action: null
            }
          ])
          return
        }
      }

      // Step 2: Explicit OFFLINE mode → run offline action draft parser only
      if (mode === 'offline') {
        if (currentAttachments.length > 0) {
          setMessages((prev) => [
            ...prev,
            {
              id: `a_${Date.now()}`,
              role: 'assistant',
              text: 'Aap abhi **Offline** mode mein hain. Photo/PDF read karne ke liye upar mode **Auto** ya **Online** karein.',
              badge: 'Offline Mode',
              action: null
            }
          ])
          return
        }
        const draft = parseOfflineActionDraft(prompt, dbState)
        if (draft) {
          setMessages((prev) => [
            ...prev,
            {
              id: `a_${Date.now()}`,
              role: 'assistant',
              text: draft.reply,
              badge: 'Offline Draft',
              action: draft.action
            }
          ])
        } else {
          setMessages((prev) => [
            ...prev,
            {
              id: `a_${Date.now()}`,
              role: 'assistant',
              text: 'Offline mode mein yeh command samajh nahi aayi. Party hisab, GST, stock, bank ya clear action (bill banao, party add, payment received, stock update, commission paid, bill cancel/delete) likhein, ya **Auto/Online** mode chunein.',
              badge: 'Offline Mode',
              action: null
            }
          ])
        }
        return
      }

      // Step 3: Auto / Online → call GARUDA Proxy / BYOK AI
      const dbContext = buildCompactDbContext(dbState)
      const res = await askGarudaAi({
        prompt,
        attachments: currentAttachments,
        dbContext,
        history: messages.slice(-6)
      })

      if (res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: res.reply,
            badge: res.provider === 'garuda-primary' ? 'GARUDA Online' : 'Online Draft',
            action: res.action || null
          }
        ])
        return
      }

      // Auto mode fallback: if AI failed or offline, try offline action draft parser
      if (mode === 'auto' && currentAttachments.length === 0) {
        const draft = parseOfflineActionDraft(prompt, dbState)
        if (draft) {
          setMessages((prev) => [
            ...prev,
            {
              id: `a_${Date.now()}`,
              role: 'assistant',
              text: `${draft.reply}\n\n*(Online AI unavailable tha — offline draft engine se banaya gaya.)*`,
              badge: 'Offline Fallback Draft',
              action: draft.action
            }
          ])
          return
        }
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          action: null,
          needsKey: Boolean(res.needsKey),
          offline: Boolean(res.offline)
        }
      ])
    } finally {
      setSending(false)
    }
  }

  const openConfirmCard = (action) => {
    setConfirmDraft({ ...action })
  }

  const handleConfirmExecute = async () => {
    if (!confirmDraft) return
    if (confirmDraft.type === 'load_quick_bill') {
      if (onExecuteAction) {
        await onExecuteAction(confirmDraft)
      } else {
        onLoadQuickBill?.(confirmDraft)
      }
      setConfirmDraft(null)
      onClose()
      return
    }
    if (onExecuteAction) {
      const ok = await onExecuteAction(confirmDraft)
      if (ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: `a_${Date.now()}`,
            role: 'assistant',
            text: `Owner confirmed & executed: **${ACTION_META[confirmDraft.type]?.title || confirmDraft.type}**.`,
            badge: 'Executed (Audit Logged)',
            action: null
          }
        ])
        setConfirmDraft(null)
      }
      return
    }
    if (confirmDraft.type === 'add_new_party') {
      if (!confirmDraft.name?.trim()) {
        showToast?.('Party naam zaroori hai', 'error')
        return
      }
      await onSaveParty?.({
        companyId: activeCompany?.id,
        name: confirmDraft.name.trim(),
        mobile: String(confirmDraft.mobile || '').trim(),
        gstin: String(confirmDraft.gstin || '').trim().toUpperCase(),
        address: String(confirmDraft.address || '').trim(),
        agentId: null,
        creditLimit: 0,
        openingBalance: 0
      })
      setConfirmDraft(null)
    }
  }

  const keyReady = hasAiConfig()
  const activeMeta = confirmDraft ? (ACTION_META[confirmDraft.type] || { title: confirmDraft.type, warning: 'Confirm karke execute karein.' }) : null

  return (
    <div className="modal-backdrop no-print" onClick={onClose} style={{ zIndex: 90 }}>
      <div
        className="modal-sheet full"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 500,
          width: '100%',
          height: '100dvh',
          maxHeight: '100dvh',
          borderRadius: 0,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          background: 'var(--bg)'
        }}
      >
        {/* Sovereign Header — ZERO third-party vendor marketing */}
        <div
          className="modal-head"
          style={{
            flexShrink: 0,
            background: 'rgba(15, 20, 27, 0.96)',
            borderBottom: '1px solid var(--gold-border)',
            padding: '10px 12px'
          }}
        >
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>🟢 GARUDA IS LIVE</span>
            </div>
            <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>
              {activeCompany?.shortName || 'GARUDA TradeOS'} · {keyReady ? 'Proxy/AI Ready' : 'Offline Ready'} · Draft Mode
            </div>
          </div>
          <div className="row" style={{ gap: 5, flexShrink: 0 }}>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 34, height: 34, color: showAudit ? 'var(--gold)' : undefined }}
              onClick={() => setShowAudit((v) => !v)}
              title="Audit Log & Undo"
              aria-label="Audit Log & Undo"
            >
              <History size={15} />
            </button>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 34, height: 34 }}
              onClick={() => {
                onClose()
                onOpenSettings?.()
              }}
              title="AI Connection Settings"
              aria-label="AI Connection Settings"
            >
              <SettingsIcon size={15} />
            </button>
            <button type="button" className="icon-btn" style={{ width: 34, height: 34 }} onClick={onClose} aria-label="Close GARUDA">
              <X size={17} />
            </button>
          </div>
        </div>

        {/* Mode Selector (Auto / Offline / Online) */}
        <div
          style={{
            flexShrink: 0,
            padding: '6px 10px',
            background: '#0B1016',
            borderBottom: '1px solid var(--border)'
          }}
        >
          <div className="seg" style={{ padding: 2 }}>
            {[
              { id: 'auto', label: 'Auto' },
              { id: 'offline', label: 'Offline' },
              { id: 'online', label: 'Online' }
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`seg-btn ${mode === opt.id ? 'active' : ''}`}
                style={{ padding: '5px 8px', fontSize: 11.5 }}
                onClick={() => handleModeChange(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Optional Audit Log / 1-Tap Undo Drawer */}
        {showAudit && (
          <div
            style={{
              flexShrink: 0,
              maxHeight: 210,
              overflowY: 'auto',
              padding: '8px 12px',
              background: '#0F151D',
              borderBottom: '1px solid var(--gold-border)'
            }}
          >
            <div className="row-between" style={{ marginBottom: 6 }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gold)' }}>
                Recent Actions & 1-Tap Undo ({auditLogs.length})
              </span>
              <button type="button" className="btn btn-outline btn-sm" style={{ padding: '2px 8px', fontSize: 10.5 }} onClick={() => setShowAudit(false)}>
                Hide
              </button>
            </div>
            {auditLogs.length === 0 ? (
              <div className="muted" style={{ fontSize: 11.5 }}>Abhi koi executed action log nahi hai.</div>
            ) : (
              <div className="stack-sm">
                {auditLogs.slice(0, 8).map((log) => (
                  <div
                    key={log.id}
                    className="row-between"
                    style={{
                      padding: '6px 8px',
                      background: '#090D12',
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      gap: 6
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11.5, fontWeight: 600, color: log.reverted ? 'var(--text-muted)' : 'var(--text)' }}>
                        {log.summary}
                      </div>
                      <div className="muted" style={{ fontSize: 10 }}>
                        {log.actionType} · {String(log.timestamp || '').slice(11, 16)}
                        {log.reverted ? ' · Reverted' : ''}
                      </div>
                    </div>
                    {!log.reverted && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        style={{ padding: '3px 7px', fontSize: 10.5, flexShrink: 0 }}
                        onClick={() => onRevertAuditEntry?.(log.id)}
                      >
                        <RotateCcw size={11} /> Undo
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Quick Chips */}
        <div className="h-scroll" style={{ flexShrink: 0, padding: '7px 10px', borderBottom: '1px solid var(--border)', background: '#0B1016' }}>
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              className="chip"
              style={{ fontSize: 11.5, padding: '4px 9px', whiteSpace: 'nowrap' }}
              onClick={() => handleSend(q)}
            >
              {q}
            </button>
          ))}
        </div>

        {/* Messages Body */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            overflowX: 'hidden',
            padding: '12px 12px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10
          }}
        >
          {messages.map((m) => {
            const isUser = m.role === 'user'
            return (
              <div
                key={m.id}
                style={{
                  alignSelf: isUser ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                  background: isUser ? 'var(--gold)' : 'var(--card)',
                  color: isUser ? '#11161D' : 'var(--text)',
                  border: isUser ? 'none' : '1px solid var(--border)',
                  borderRadius: isUser ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                  padding: '9px 12px',
                  fontSize: 13,
                  lineHeight: 1.45,
                  wordBreak: 'break-word',
                  whiteSpace: 'pre-wrap'
                }}
              >
                {m.badge && (
                  <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--emerald)', marginBottom: 4 }}>
                    ⚡ {m.badge}
                  </div>
                )}

                {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                    {m.attachments.map((att) =>
                      att.kind === 'image' && att.dataUrl ? (
                        <img
                          key={att.id}
                          src={att.dataUrl}
                          alt={att.name}
                          style={{ width: 92, height: 92, objectFit: 'cover', borderRadius: 8, border: '1px solid rgba(0,0,0,0.2)' }}
                        />
                      ) : (
                        <div
                          key={att.id}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '4px 8px',
                            borderRadius: 6,
                            background: 'rgba(0,0,0,0.18)',
                            fontSize: 11,
                            fontWeight: 600
                          }}
                        >
                          <FileText size={13} /> {att.name}
                        </div>
                      )
                    )}
                  </div>
                )}

                <div>{isUser ? m.text : renderInlineBold(m.text)}</div>

                {m.needsKey && (
                  <button
                    type="button"
                    className="btn btn-gold btn-sm"
                    style={{ marginTop: 8 }}
                    onClick={() => {
                      onClose()
                      onOpenSettings?.()
                    }}
                  >
                    <SettingsIcon size={13} /> Open AI Connection Settings
                  </button>
                )}

                {m.action?.type && (
                  <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px solid var(--border)' }}>
                    <div className="muted" style={{ fontSize: 11, marginBottom: 6 }}>
                      Draft: <b>{ACTION_META[m.action.type]?.title || m.action.type}</b>
                      {m.action.partyName ? ` · ${m.action.partyName}` : ''}
                      {m.action.invoiceNo ? ` · ${m.action.invoiceNo}` : ''}
                      {m.action.productName ? ` · ${m.action.productName}` : ''}
                      {m.action.name ? ` · ${m.action.name}` : ''}
                    </div>
                    <button
                      type="button"
                      className={`btn btn-sm btn-block ${m.action.type === 'delete_invoice' || m.action.type === 'revoke_invoice' ? 'btn-coral' : 'btn-gold'}`}
                      onClick={() => openConfirmCard(m.action)}
                    >
                      {m.action.type === 'load_quick_bill' ? (
                        <><Receipt size={14} /> Review & Load Quick Bill</>
                      ) : m.action.type === 'add_new_party' ? (
                        <><UserPlus size={14} /> Review & Confirm Party</>
                      ) : (
                        <><ShieldCheck size={14} /> Review & Owner Confirm</>
                      )}
                    </button>
                  </div>
                )}
              </div>
            )
          })}

          {sending && (
            <div
              style={{
                alignSelf: 'flex-start',
                background: 'var(--card)',
                border: '1px solid var(--border)',
                borderRadius: '14px 14px 14px 4px',
                padding: '9px 12px',
                fontSize: 12.5,
                color: 'var(--gold)'
              }}
            >
              GARUDA draft bana raha hai...
            </div>
          )}

          {/* Unified Owner Confirmation Card (Agent = Draft Boss, Owner = Final Lock) */}
          {confirmDraft && activeMeta && (
            <div className="card card-gold stack-sm" style={{ padding: 12 }}>
              <div className="row" style={{ gap: 6, color: 'var(--gold)', fontWeight: 800, fontSize: 13 }}>
                <ShieldCheck size={16} />
                <span>Owner Confirmation: {activeMeta.title}</span>
              </div>

              <div
                className="row"
                style={{
                  gap: 6,
                  padding: '6px 8px',
                  borderRadius: 8,
                  background: confirmDraft.type === 'delete_invoice' ? 'rgba(239,68,68,0.14)' : 'rgba(229,184,92,0.1)',
                  fontSize: 11,
                  color: confirmDraft.type === 'delete_invoice' ? '#FCA5A5' : '#FDE68A',
                  alignItems: 'flex-start'
                }}
              >
                <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                <span>{activeMeta.warning}</span>
              </div>

              {/* Editable fields by action type */}
              {(confirmDraft.type === 'add_new_party' || confirmDraft.type === 'edit_party') && (
                <>
                  {confirmDraft.before && (
                    <div className="muted" style={{ fontSize: 11, background: '#0D1219', padding: '6px 8px', borderRadius: 6 }}>
                      Before: <b>{confirmDraft.before.name}</b> · {confirmDraft.before.mobile || '-'} · {confirmDraft.before.gstin || '-'}
                    </div>
                  )}
                  <div className="field">
                    <label>Party Name</label>
                    <input className="input" value={confirmDraft.name || ''} onChange={(e) => setConfirmDraft({ ...confirmDraft, name: e.target.value })} />
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label>Mobile</label>
                      <input className="input" value={confirmDraft.mobile || ''} onChange={(e) => setConfirmDraft({ ...confirmDraft, mobile: e.target.value })} />
                    </div>
                    <div className="field">
                      <label>GSTIN</label>
                      <input className="input mono" value={confirmDraft.gstin || ''} onChange={(e) => setConfirmDraft({ ...confirmDraft, gstin: e.target.value.toUpperCase() })} />
                    </div>
                  </div>
                  <div className="field">
                    <label>Address</label>
                    <input className="input" value={confirmDraft.address || ''} onChange={(e) => setConfirmDraft({ ...confirmDraft, address: e.target.value })} />
                  </div>
                </>
              )}

              {confirmDraft.type === 'record_payment' && (
                <>
                  <div className="field">
                    <label>Party / Bill</label>
                    <select
                      className="select"
                      value={confirmDraft.partyId || ''}
                      onChange={(e) => {
                        const p = parties.find((x) => x.id === e.target.value)
                        setConfirmDraft({ ...confirmDraft, partyId: p?.id || '', partyName: p?.name || '' })
                      }}
                    >
                      <option value="">Select party (optional if invoice set)</option>
                      {parties.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="grid-2">
                    <div className="field">
                      <label>Amount (₹)</label>
                      <input className="input mono" type="number" value={confirmDraft.amount ?? ''} onChange={(e) => setConfirmDraft({ ...confirmDraft, amount: Number(e.target.value) || 0 })} />
                    </div>
                    <div className="field">
                      <label>Mode</label>
                      <select className="select" value={confirmDraft.mode || 'Cash'} onChange={(e) => setConfirmDraft({ ...confirmDraft, mode: e.target.value })}>
                        <option value="Cash">Cash</option>
                        <option value="UPI">UPI</option>
                        <option value="Bank">Bank</option>
                        <option value="Cheque">Cheque</option>
                      </select>
                    </div>
                  </div>
                  {confirmDraft.invoiceNo && (
                    <div className="muted" style={{ fontSize: 11 }}>Linked Bill: <b>{confirmDraft.invoiceNo}</b></div>
                  )}
                </>
              )}

              {confirmDraft.type === 'update_stock' && (
                <>
                  <div className="field">
                    <label>Product</label>
                    <select
                      className="select"
                      value={confirmDraft.productId || ''}
                      onChange={(e) => {
                        const prod = products.find((p) => p.id === e.target.value)
                        if (prod) {
                          setConfirmDraft({
                            ...confirmDraft,
                            productId: prod.id,
                            productName: `${prod.brand} ${prod.variant}`.trim(),
                            currentStock: Number(prod.stockQty) || 0,
                            unit: prod.stockUnit || prod.unit || confirmDraft.unit || 'kg'
                          })
                        } else {
                          setConfirmDraft({
                            ...confirmDraft,
                            productId: '',
                            productName: '',
                            currentStock: 0
                          })
                        }
                      }}
                    >
                      <option value="">Select product...</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.brand} {p.variant} ({p.stockQty || 0} {p.stockUnit || p.unit})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="muted" style={{ fontSize: 11.5, background: '#0D1219', padding: '6px 8px', borderRadius: 6 }}>
                    {confirmDraft.productName || 'Product'}: Before <b>{confirmDraft.currentStock ?? 0}</b> → After <b>{confirmDraft.newStockQty ?? 0}</b> {confirmDraft.unit}
                  </div>
                  <div className="field">
                    <label>New Stock Qty ({confirmDraft.unit})</label>
                    <input
                      className="input mono"
                      type="number"
                      value={confirmDraft.newStockQty ?? 0}
                      onChange={(e) => setConfirmDraft({ ...confirmDraft, newStockQty: Number(e.target.value) || 0 })}
                    />
                  </div>
                </>
              )}

              {confirmDraft.type === 'mark_commission_paid' && (
                <div className="muted" style={{ fontSize: 12, background: '#0D1219', padding: '8px', borderRadius: 6 }}>
                  Agent: <b>{confirmDraft.agentName || '-'}</b><br />
                  Bill: <b>{confirmDraft.invoiceNo || '-'}</b> · Amount: <b>₹{Number(confirmDraft.amount || 0).toLocaleString('en-IN')}</b><br />
                  Status: Pending → <b>Paid</b>
                </div>
              )}

              {(confirmDraft.type === 'revoke_invoice' || confirmDraft.type === 'delete_invoice') && (() => {
                const targetInv =
                  (confirmDraft.invoiceId && invoices.find((i) => i.id === confirmDraft.invoiceId)) ||
                  (confirmDraft.invoiceNo && invoices.find((i) => String(i.invoiceNo || '').toUpperCase() === String(confirmDraft.invoiceNo).toUpperCase())) ||
                  null
                return (
                  <>
                    <div className="muted" style={{ fontSize: 12, background: '#0D1219', padding: '8px', borderRadius: 6, lineHeight: 1.5 }}>
                      <div>Invoice No: <b className="mono">{targetInv?.invoiceNo || confirmDraft.invoiceNo || confirmDraft.invoiceId}</b></div>
                      {targetInv && (
                        <>
                          <div>Party: <b>{targetInv.partyName || 'Cash Customer'}</b></div>
                          <div>Grand Total: <b className="mono">₹{Number(targetInv.grandTotal || 0).toLocaleString('en-IN')}</b></div>
                        </>
                      )}
                    </div>
                    {confirmDraft.type === 'revoke_invoice' && (
                      <div className="field">
                        <label>Reason (Optional)</label>
                        <input
                          className="input"
                          placeholder="Reason for cancel/revoke"
                          value={confirmDraft.reason || ''}
                          onChange={(e) => setConfirmDraft({ ...confirmDraft, reason: e.target.value })}
                        />
                      </div>
                    )}
                  </>
                )
              })()}

              {confirmDraft.type === 'load_quick_bill' && (() => {
                const draftItems = Array.isArray(confirmDraft.items) ? confirmDraft.items : []
                const deliveryLoc = confirmDraft.placeOfDelivery || confirmDraft.deliveryLocation || confirmDraft.site || ''
                const discountAmt = Number(confirmDraft.discount) || 0
                const freightAmt = Number(confirmDraft.freight) || 0
                const loadingAmt = Number(confirmDraft.loading) || 0
                const unloadingAmt = Number(confirmDraft.unloading) || 0
                const hasSummary =
                  confirmDraft.billType !== 'kaccha' ||
                  discountAmt > 0 ||
                  freightAmt > 0 ||
                  loadingAmt > 0 ||
                  unloadingAmt > 0
                return (
                  <>
                    <div className="grid-2">
                      <div className="field">
                        <label>Party Name</label>
                        <input className="input" value={confirmDraft.partyName || ''} onChange={(e) => setConfirmDraft({ ...confirmDraft, partyName: e.target.value })} />
                      </div>
                      <div className="field">
                        <label>Bill Type</label>
                        <select className="select" value={confirmDraft.billType || 'gst'} onChange={(e) => setConfirmDraft({ ...confirmDraft, billType: e.target.value })}>
                          <option value="gst">Pakka GST</option>
                          <option value="kaccha">Kaccha</option>
                        </select>
                      </div>
                    </div>
                    {deliveryLoc && (
                      <div className="muted" style={{ fontSize: 11 }}>
                        Delivery: <b>{deliveryLoc}</b>
                      </div>
                    )}
                    {draftItems.length > 0 && (
                      <div style={{ background: '#0D1219', borderRadius: 6, padding: '6px 8px', fontSize: 11, display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {draftItems.slice(0, 6).map((it, idx) => (
                          <div key={idx} className="row-between" style={{ gap: 6 }}>
                            <span style={{ color: '#E2E8F0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {it.name || 'Item'}
                            </span>
                            <span className="mono muted" style={{ flexShrink: 0 }}>
                              {it.qty ?? 1} {it.unit || 'MT'}{Number(it.rate) > 0 ? ` @ ₹${Number(it.rate).toLocaleString('en-IN')}` : ''}
                            </span>
                          </div>
                        ))}
                        {draftItems.length > 6 && (
                          <div className="muted" style={{ fontSize: 10 }}>+{draftItems.length - 6} more item(s)</div>
                        )}
                      </div>
                    )}
                    {hasSummary && (
                      <div className="muted" style={{ fontSize: 11, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                        {confirmDraft.billType !== 'kaccha' && (
                          <span>
                            Mode: <b>{confirmDraft.mode === 'inter' ? 'IGST' : 'CGST+SGST'}{confirmDraft.taxMode === 'inclusive' ? ' (Incl.)' : ''}</b>
                          </span>
                        )}
                        {discountAmt > 0 && <span>Disc: <b>₹{discountAmt.toLocaleString('en-IN')}</b></span>}
                        {freightAmt > 0 && <span>Freight: <b>₹{freightAmt.toLocaleString('en-IN')}</b></span>}
                        {loadingAmt > 0 && <span>Loading: <b>₹{loadingAmt.toLocaleString('en-IN')}</b></span>}
                        {unloadingAmt > 0 && <span>Unloading: <b>₹{unloadingAmt.toLocaleString('en-IN')}</b></span>}
                      </div>
                    )}
                    <div className="muted" style={{ fontSize: 10.5 }}>
                      Items: {draftItems.length} line(s) — Quick Bill mein review karke Save karein.
                    </div>
                  </>
                )
              })()}

              <div className="grid-2">
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setConfirmDraft(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${confirmDraft.type === 'delete_invoice' || confirmDraft.type === 'revoke_invoice' ? 'btn-coral' : 'btn-emerald'}`}
                  onClick={handleConfirmExecute}
                >
                  {confirmDraft.type === 'load_quick_bill' ? 'Load into Quick Bill' : 'Owner Confirm & Execute'}
                </button>
              </div>
            </div>
          )}

          <div ref={endRef} />
        </div>

        {/* Attachment Preview Chips */}
        {attachments.length > 0 && (
          <div
            className="h-scroll"
            style={{
              flexShrink: 0,
              padding: '8px 12px 2px',
              background: '#0D1219',
              borderTop: '1px solid var(--border)'
            }}
          >
            {attachments.map((att) => (
              <div
                key={att.id}
                style={{
                  position: 'relative',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 8px',
                  borderRadius: 10,
                  background: 'var(--card)',
                  border: '1px solid var(--gold-border)',
                  flexShrink: 0
                }}
              >
                {att.kind === 'image' ? (
                  <img src={att.dataUrl} alt={att.name} style={{ width: 32, height: 32, objectFit: 'cover', borderRadius: 6 }} />
                ) : (
                  <FileText size={20} className="gold" />
                )}
                <span style={{ fontSize: 11, maxWidth: 110, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {att.name}
                </span>
                <button
                  type="button"
                  onClick={() => removeAttachment(att.id)}
                  aria-label="Remove attachment"
                  style={{
                    border: 'none',
                    background: 'rgba(239,68,68,0.2)',
                    color: '#FCA5A5',
                    borderRadius: 999,
                    width: 20,
                    height: 20,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer'
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Composer */}
        <div
          style={{
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 10px calc(10px + env(safe-area-inset-bottom, 0px))',
            background: '#0D1219',
            borderTop: '1px solid var(--border)'
          }}
        >
          <input
            ref={fileRef}
            type="file"
            accept="image/*,application/pdf,.pdf"
            multiple
            style={{ display: 'none' }}
            onChange={handleAttachFiles}
          />
          <input
            ref={camRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: 'none' }}
            onChange={handleAttachFiles}
          />
          <button
            type="button"
            className="icon-btn"
            style={{ width: 38, height: 38, flexShrink: 0 }}
            onClick={handleOpenFilePicker}
            title="Attach Image or PDF"
            aria-label="Attach Image or PDF"
          >
            <Paperclip size={17} />
          </button>
          <button
            type="button"
            className="icon-btn"
            style={{ width: 38, height: 38, flexShrink: 0 }}
            onClick={handleOpenCamera}
            title="Take Photo"
            aria-label="Take Photo"
          >
            <Camera size={17} />
          </button>
          <input
            className="input"
            style={{ flex: 1, minWidth: 0, padding: '9px 11px', fontSize: 13 }}
            placeholder="Poochhein ya bill/PDF bhejein..."
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                handleSend()
              }
            }}
          />
          <button
            type="button"
            className="btn btn-gold"
            style={{ width: 42, height: 38, padding: 0, flexShrink: 0 }}
            onClick={() => handleSend()}
            disabled={sending}
            aria-label="Send message"
          >
            <Send size={16} />
          </button>
        </div>
      </div>
    </div>
  )
}

export function GarudaFab({ onClick }) {
  return (
    <button
      type="button"
      className="no-print"
      onClick={onClick}
      aria-label="Open GARUDA Assistant"
      style={{
        position: 'fixed',
        right: 'max(14px, calc((100vw - 500px) / 2 + 14px))',
        bottom: 'calc(76px + env(safe-area-inset-bottom, 0px))',
        zIndex: 55,
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '10px 14px',
        borderRadius: 999,
        border: '1px solid rgba(229,184,92,0.75)',
        background: 'linear-gradient(135deg, #1F2937 0%, #0F172A 100%)',
        color: '#E5B85C',
        fontWeight: 800,
        fontSize: 12.5,
        letterSpacing: 0.4,
        boxShadow: '0 8px 22px rgba(0,0,0,0.45)',
        cursor: 'pointer'
      }}
    >
      <Sparkles size={15} />
      <span>GARUDA</span>
    </button>
  )
}
