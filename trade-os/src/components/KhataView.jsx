import React, { useMemo, useState } from 'react'
import {
  Plus,
  Edit3,
  Trash2,
  MessageCircle,
  CheckCircle2,
  Download,
  Wallet,
  FileText,
  Ban,
  RotateCcw,
  Archive
} from 'lucide-react'
import { formatDinTareekh, formatINR, todayIso, buildWhatsAppUrl } from '../lib/format.js'
import AgentModal, { formatAgentRateSummary } from './AgentModal.jsx'

export default function KhataView({
  company,
  subTab,
  onSubTabChange,
  invoices,
  payments,
  parties,
  agents,
  commissionEntries,
  inwards,
  vehicles,
  vehicleTrips,
  labourers,
  labourAttendance,
  labourPayments,
  onOpenInvoice,
  onEditInvoice,
  onRevokeInvoice,
  onDeleteInvoice,
  onSaveParty,
  onArchiveParty,
  onDeleteParty,
  onAddPartyPayment,
  onEditPayment,
  onDeletePayment,
  onSaveAgent,
  onDeleteAgent,
  onMarkCommissionPaid,
  onEditCommissionEntry,
  onDeleteCommissionEntry,
  onSaveVehicle,
  onDeleteVehicle,
  onSaveTrip,
  onSettleTrip,
  onSaveLabourer,
  onDeleteLabourer,
  onMarkAttendance,
  onAddLabourPayment,
  onExportGstr1,
  onOpenStatement,
  showToast
}) {
  const activeSub = subTab || 'daybook'
  const [selectedDate, setSelectedDate] = useState(todayIso())
  const [showCancelled, setShowCancelled] = useState(false)
  const [showArchivedParties, setShowArchivedParties] = useState(false)
  const [confirmDeleteParty, setConfirmDeleteParty] = useState(null)
  const [confirmDeleteAgent, setConfirmDeleteAgent] = useState(null)
  const [editingPayment, setEditingPayment] = useState(null)
  const [editingComm, setEditingComm] = useState(null)
  const [confirmDeleteInvoice, setConfirmDeleteInvoice] = useState(null)

  // Party modal
  const [partyModal, setPartyModal] = useState(null)
  const [partyForm, setPartyForm] = useState({ name: '', mobile: '', address: '', gstin: '', agentId: '', creditLimit: '', openingBalance: '' })
  const [payModalParty, setPayModalParty] = useState(null)
  const [payAmt, setPayAmt] = useState('')
  const [payMode, setPayMode] = useState('Cash')

  // Agent modal
  const [agentModal, setAgentModal] = useState(null)
  const [editingAgent, setEditingAgent] = useState(null)
  const [linkSavedAgentToParty, setLinkSavedAgentToParty] = useState(false)

  // Fleet modal
  const [vehModal, setVehModal] = useState(false)
  const [vehForm, setVehForm] = useState({ regNo: '', ownerType: 'own', driverName: '', driverPhone: '' })
  const [tripModal, setTripModal] = useState(false)
  const [tripForm, setTripForm] = useState({ vehicleId: '', date: todayIso(), description: '', freight: '', advance: '' })

  // Labour modal
  const [labModal, setLabModal] = useState(false)
  const [labForm, setLabForm] = useState({ name: '', phone: '', type: 'regular', dailyRate: '' })
  const [labPayModal, setLabPayModal] = useState(null)
  const [labPayAmt, setLabPayAmt] = useState('')
  const [labPayType, setLabPayType] = useState('advance')
  const [attDate, setAttDate] = useState(todayIso())

  // Daybook totals (active bills only)
  const dayInvoices = useMemo(
    () => invoices.filter((i) => i.date === selectedDate && i.status !== 'cancelled'),
    [invoices, selectedDate]
  )
  const dayVisibleInvoices = useMemo(
    () => invoices.filter((i) => i.date === selectedDate && (showCancelled || i.status !== 'cancelled')),
    [invoices, selectedDate, showCancelled]
  )
  const dayCancelledCount = useMemo(
    () => invoices.filter((i) => i.date === selectedDate && i.status === 'cancelled').length,
    [invoices, selectedDate]
  )
  const dayGstTotal = dayInvoices.filter((i) => i.billType === 'gst').reduce((s, i) => s + (Number(i.grandTotal) || 0), 0)
  const dayKacchaTotal = dayInvoices.filter((i) => i.billType === 'kaccha').reduce((s, i) => s + (Number(i.grandTotal) || 0), 0)
  const dayInwardUtai = inwards.filter((w) => w.date === selectedDate).reduce((s, w) => s + (Number(w.utaiLabour) || 0), 0)
  const dayComm = commissionEntries.filter((c) => c.date === selectedDate && c.status !== 'cancelled').reduce((s, c) => s + (Number(c.totalComm) || 0), 0)
  const dayLabEarned = labourAttendance.filter((a) => a.date === selectedDate).reduce((s, a) => s + (Number(a.earned) || 0), 0)
  const dayExpenses = dayInwardUtai + dayComm + dayLabEarned
  const dayNetSnapshot = dayGstTotal + dayKacchaTotal - dayExpenses

  // Party live balance helper
  const partyBalances = useMemo(() => {
    const map = new Map()
    for (const p of parties) {
      const opening = Number(p.openingBalance) || 0
      const billed = invoices
        .filter((inv) => inv.partyId === p.id && inv.status !== 'cancelled')
        .reduce((s, inv) => s + (Number(inv.grandTotal) || 0), 0)
      const invPaid = invoices
        .filter((inv) => inv.partyId === p.id && inv.status !== 'cancelled')
        .reduce((s, inv) => s + (Number(inv.paidAmount) || 0), 0)
      const extraPaid = payments
        .filter((pay) => pay.partyId === p.id && !pay.invoiceId)
        .reduce((s, pay) => s + (Number(pay.amount) || 0), 0)
      map.set(p.id, opening + billed - invPaid - extraPaid)
    }
    return map
  }, [parties, invoices, payments])

  const openAddParty = () => {
    setPartyModal('new')
    setPartyForm({ name: '', mobile: '', address: '', gstin: '', agentId: '', creditLimit: '', openingBalance: '' })
  }
  const openEditParty = (p) => {
    setPartyModal(p.id)
    setPartyForm({
      name: p.name || '',
      mobile: p.mobile || '',
      address: p.address || '',
      gstin: p.gstin || '',
      agentId: p.agentId || '',
      creditLimit: p.creditLimit ?? '',
      openingBalance: p.openingBalance ?? ''
    })
  }
  const handleSaveParty = async () => {
    if (!partyForm.name.trim()) return showToast('Party naam daalein', 'error')
    await onSaveParty({
      id: partyModal === 'new' ? undefined : partyModal,
      companyId: company.id,
      name: partyForm.name.trim(),
      mobile: partyForm.mobile.trim(),
      address: partyForm.address.trim(),
      gstin: partyForm.gstin.trim().toUpperCase(),
      agentId: partyForm.agentId || null,
      creditLimit: Number(partyForm.creditLimit) || 0,
      openingBalance: Number(partyForm.openingBalance) || 0
    })
    setPartyModal(null)
  }

  const openAddAgent = () => {
    setEditingAgent(null)
    setAgentModal('new')
  }
  const openEditAgent = (a) => {
    setEditingAgent(a)
    setAgentModal(a.id)
  }

  const sendPartyReminder = (p, bal) => {
    const text = `Namaste ${p.name} ji,\n\n${company?.name} ke khate mein aapka baki balance *${formatINR(bal)}* hai.\nKripya jaldi payment karein.\n${company?.upiId ? `UPI: ${company.upiId}\n` : ''}Dhanyavaad.`
    window.open(buildWhatsAppUrl(p.mobile, text), '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="h-scroll">
        {[
          { id: 'daybook', label: 'Daybook' },
          { id: 'parties', label: 'Parties' },
          { id: 'agents', label: 'Agents' },
          { id: 'fleet', label: 'Fleet' },
          { id: 'labour', label: 'Labour' }
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            className={`chip ${activeSub === t.id ? 'active' : ''}`}
            onClick={() => onSubTabChange(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. DAYBOOK & PROFIT SNAPSHOT */}
      {activeSub === 'daybook' && (
        <div className="stack">
          <div className="card">
            <div className="row-between" style={{ marginBottom: 8 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 700 }}>{formatDinTareekh(selectedDate)}</div>
                <div className="muted" style={{ fontSize: 11 }}>{dayInvoices.length} bills saved</div>
              </div>
              <input
                className="input"
                type="date"
                style={{ width: 148, padding: '6px 8px', fontSize: 12.5 }}
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
              />
            </div>

            <div className="grid-2" style={{ marginTop: 8 }}>
              <div style={{ background: '#0D1219', border: '1px solid var(--border)', borderRadius: 10, padding: 10 }}>
                <div className="muted" style={{ fontSize: 11 }}>Pakka GST</div>
                <div className="gold mono bold" style={{ fontSize: 17 }}>{formatINR(dayGstTotal)}</div>
              </div>
              <div style={{ background: '#0D1219', border: '1px solid var(--border)', borderRadius: 10, padding: 10 }}>
                <div className="muted" style={{ fontSize: 11 }}>Kaccha</div>
                <div className="mono bold" style={{ fontSize: 17 }}>{formatINR(dayKacchaTotal)}</div>
              </div>
            </div>

            <div className="divider" />
            <div className="row-between" style={{ fontSize: 12.5 }}>
              <span className="muted">Expenses (Utai + Labour + Comm.)</span>
              <span className="coral mono bold">-{formatINR(dayExpenses)}</span>
            </div>
            <div className="row-between" style={{ marginTop: 6 }}>
              <span style={{ fontSize: 13.5, fontWeight: 700 }}>Owner Net Flow Snapshot</span>
              <span className="emerald mono" style={{ fontSize: 17, fontWeight: 800 }}>
                {formatINR(dayNetSnapshot)}
              </span>
            </div>
          </div>

          <div className="grid-2">
            <button
              type="button"
              className="btn btn-gold btn-sm"
              onClick={() => onOpenStatement?.('all')}
            >
              <FileText size={14} /> Date-Range PDF
            </button>
            <button type="button" className="btn btn-surface btn-sm" onClick={onExportGstr1}>
              <Download size={14} /> GSTR-1 CSV ({company?.shortCode})
            </button>
          </div>

          {dayCancelledCount > 0 && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ alignSelf: 'flex-start' }}
              onClick={() => setShowCancelled((v) => !v)}
            >
              {showCancelled ? 'Hide' : 'Show'} Cancelled Bills ({dayCancelledCount})
            </button>
          )}

          <div className="stack-sm">
            {dayVisibleInvoices.map((inv) => {
              const isCancelled = inv.status === 'cancelled'
              return (
                <div
                  key={inv.id}
                  className="card"
                  style={{ padding: 12, marginTop: 0, opacity: isCancelled ? 0.65 : 1 }}
                >
                  <button
                    type="button"
                    className="pressable"
                    style={{ width: '100%', textAlign: 'left', background: 'none', border: 'none', padding: 0, color: 'inherit' }}
                    onClick={() => onOpenInvoice(inv)}
                  >
                    <div className="row-between">
                      <div>
                        <div className="row" style={{ gap: 6 }}>
                          <span style={{ fontSize: 14, fontWeight: 700 }}>{inv.partyName}</span>
                          {isCancelled && <span className="badge badge-coral">Cancelled</span>}
                        </div>
                        <div className="muted" style={{ fontSize: 11.5 }}>{inv.invoiceNo} · {inv.billType === 'gst' ? 'Pakka GST' : 'Kaccha'}</div>
                      </div>
                      <div className="mono bold" style={{ fontSize: 15, textDecoration: isCancelled ? 'line-through' : 'none' }}>
                        {formatINR(inv.grandTotal)}
                      </div>
                    </div>
                  </button>
                  <div className="row" style={{ gap: 6, marginTop: 8, justifyContent: 'flex-end' }}>
                    {onEditInvoice && (
                      <button type="button" className="btn btn-outline btn-sm" style={{ padding: '4px 8px', fontSize: 11 }} onClick={() => onEditInvoice(inv)}>
                        <Edit3 size={12} /> Edit
                      </button>
                    )}
                    {onRevokeInvoice && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        style={{ padding: '4px 8px', fontSize: 11, color: isCancelled ? '#6EE7B7' : '#FDE68A' }}
                        onClick={() => onRevokeInvoice(inv.id)}
                      >
                        {isCancelled ? <><RotateCcw size={12} /> Restore</> : <><Ban size={12} /> Revoke</>}
                      </button>
                    )}
                    {onDeleteInvoice && (
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 30, height: 30, color: '#F87171' }}
                        onClick={() => setConfirmDeleteInvoice(inv)}
                        aria-label="Delete invoice"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
            {dayVisibleInvoices.length === 0 && (
              <div className="card empty-state">Is tareekh ka koi bill nahi hai.</div>
            )}
          </div>
        </div>
      )}

      {/* 2. PARTIES KHATA */}
      {activeSub === 'parties' && (
        <div className="stack">
          <div className="row-between">
            <div className="section-title" style={{ margin: 0 }}>Parties ({parties.filter((p) => showArchivedParties || !p.archived).length})</div>
            <div className="row" style={{ gap: 6 }}>
              {parties.some((p) => p.archived) && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setShowArchivedParties((v) => !v)}
                >
                  {showArchivedParties ? 'Hide Archived' : 'Archived'}
                </button>
              )}
              <button type="button" className="btn btn-gold btn-sm" onClick={openAddParty}>
                <Plus size={14} /> Add Party
              </button>
            </div>
          </div>

          {parties.filter((p) => showArchivedParties || !p.archived).length === 0 ? (
            <div className="card empty-state">Koi party nahi hai. <b>Add Party</b> dabakar add karein.</div>
          ) : (
            <div className="stack-sm">
              {parties.filter((p) => showArchivedParties || !p.archived).map((p) => {
                const bal = partyBalances.get(p.id) || 0
                const ag = agents.find((a) => a.id === p.agentId)
                const overLimit = Number(p.creditLimit) > 0 && bal > Number(p.creditLimit)
                return (
                  <div key={p.id} className="card" style={{ padding: 12, marginTop: 0, opacity: p.archived ? 0.65 : 1 }}>
                    <div className="row-between">
                      <div style={{ minWidth: 0 }}>
                        <div className="row" style={{ gap: 6 }}>
                          <span style={{ fontSize: 14.5, fontWeight: 700 }}>{p.name}</span>
                          {p.archived && <span className="badge badge-muted">Archived</span>}
                        </div>
                        <div className="muted" style={{ fontSize: 11.5 }}>
                          {p.mobile || 'No phone'}{p.gstin ? ` · ${p.gstin}` : ''}
                        </div>
                        {p.address && (
                          <div className="muted" style={{ fontSize: 11, marginTop: 1 }}>{p.address}</div>
                        )}
                        <div className="row" style={{ gap: 5, marginTop: 6, flexWrap: 'wrap' }}>
                          {ag ? (
                            <span className="badge badge-emerald">{ag.name}</span>
                          ) : (
                            <span className="badge badge-muted">Direct (₹0 Comm)</span>
                          )}
                          {overLimit && <span className="badge badge-coral">Limit Exceeded</span>}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div className={`mono bold ${bal > 0 ? 'coral' : 'emerald'}`} style={{ fontSize: 16 }}>
                          {formatINR(bal)}
                        </div>
                        <div className="muted" style={{ fontSize: 10.5 }}>Baki</div>
                      </div>
                    </div>
                    <div className="row" style={{ marginTop: 10, gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-emerald btn-sm"
                        style={{ flex: 1 }}
                        onClick={() => {
                          setPayModalParty(p)
                          setPayAmt(bal > 0 ? String(Math.round(bal)) : '')
                        }}
                      >
                        <Wallet size={13} /> Payment
                      </button>
                      <button
                        type="button"
                        className="btn btn-surface btn-sm"
                        onClick={() => onOpenStatement?.(p.id)}
                        title="Party Date-Range PDF Statement"
                      >
                        <FileText size={13} /> PDF
                      </button>
                      <button
                        type="button"
                        className="btn btn-surface btn-sm"
                        onClick={() => sendPartyReminder(p, bal)}
                      >
                        <MessageCircle size={13} /> Remind
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 32, height: 32 }}
                        onClick={() => onArchiveParty?.(p.id, !p.archived)}
                        title={p.archived ? 'Restore party' : 'Archive party'}
                        aria-label={p.archived ? 'Restore party' : 'Archive party'}
                      >
                        {p.archived ? <RotateCcw size={13} /> : <Archive size={13} />}
                      </button>
                      <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => openEditParty(p)}>
                        <Edit3 size={14} />
                      </button>
                      <button type="button" className="icon-btn" style={{ width: 32, height: 32, color: '#F87171' }} onClick={() => setConfirmDeleteParty(p)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Payment History with Edit / Delete */}
          {payments.length > 0 && (
            <>
              <div className="section-title" style={{ marginBottom: 0 }}>Payment History ({payments.length})</div>
              <div className="stack-sm">
                {payments.slice(0, 30).map((pay) => {
                  const pName = parties.find((x) => x.id === pay.partyId)?.name || 'Walk-in / Party'
                  return (
                    <div key={pay.id} className="card" style={{ padding: 10, marginTop: 0 }}>
                      <div className="row-between">
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 700 }}>{pName} · <span className="emerald">{formatINR(pay.amount)}</span></div>
                          <div className="muted" style={{ fontSize: 11 }}>
                            {pay.date} · {pay.mode}{pay.note ? ` · ${pay.note}` : ''}
                          </div>
                        </div>
                        <div className="row" style={{ gap: 5, flexShrink: 0 }}>
                          {onEditPayment && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 30, height: 30 }}
                              onClick={() => setEditingPayment({ ...pay })}
                              aria-label="Edit payment"
                            >
                              <Edit3 size={13} />
                            </button>
                          )}
                          {onDeletePayment && (
                            <button
                              type="button"
                              className="icon-btn"
                              style={{ width: 30, height: 30, color: '#F87171' }}
                              onClick={() => onDeletePayment(pay.id)}
                              aria-label="Delete payment"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* 3. DYNAMIC COMMISSION AGENTS */}
      {activeSub === 'agents' && (
        <div className="stack">
          <div className="row-between">
            <div className="section-title" style={{ margin: 0 }}>Commission Agents ({agents.length})</div>
            <button type="button" className="btn btn-gold btn-sm" onClick={openAddAgent}>
              <Plus size={14} /> Add Agent
            </button>
          </div>

          {agents.length === 0 ? (
            <div className="card empty-state">
              Koi agent added nahi hai. Unlimited agents add karein — har agent ka alag Steel & Cement commission rate set karein.
            </div>
          ) : (
            <div className="stack-sm">
              {agents.map((a) => {
                const pendingEntries = commissionEntries.filter((c) => c.agentId === a.id && c.status !== 'paid' && c.status !== 'cancelled')
                const pendingTotal = pendingEntries.reduce((s, c) => s + (Number(c.totalComm) || 0), 0)
                return (
                  <div key={a.id} className="card" style={{ padding: 12, marginTop: 0 }}>
                    <div className="row-between">
                      <div>
                        <div className="row" style={{ gap: 6 }}>
                          <span style={{ fontSize: 14.5, fontWeight: 700 }}>{a.name}</span>
                          {a.active === false && <span className="badge badge-muted">Inactive</span>}
                        </div>
                        <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                          {formatAgentRateSummary(a)}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div className="gold mono bold" style={{ fontSize: 15 }}>{formatINR(pendingTotal)}</div>
                        <div className="muted" style={{ fontSize: 10.5 }}>Pending</div>
                      </div>
                    </div>
                    <div className="row" style={{ marginTop: 8, gap: 6, justifyContent: 'flex-end' }}>
                      <button type="button" className="icon-btn" style={{ width: 32, height: 32 }} onClick={() => openEditAgent(a)}>
                        <Edit3 size={14} />
                      </button>
                      <button type="button" className="icon-btn" style={{ width: 32, height: 32, color: '#F87171' }} onClick={() => setConfirmDeleteAgent(a)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {commissionEntries.length > 0 && (
            <>
              <div className="section-title" style={{ marginBottom: 0 }}>Commission Ledger ({commissionEntries.length})</div>
              <div className="stack-sm">
                {commissionEntries.map((c) => (
                  <div key={c.id} className="card" style={{ padding: 11, marginTop: 0 }}>
                    <div className="row-between">
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 700 }}>{c.agentName} → {c.partyName}</div>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {c.invoiceNo} · {c.date}
                          {c.steelComm > 0 ? ` · Steel ${formatINR(c.steelComm)}` : ''}
                          {c.cementComm > 0 ? ` · Cement ${formatINR(c.cementComm)}` : ''}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div className="mono bold" style={{ fontSize: 14 }}>{formatINR(c.totalComm)}</div>
                        <div className="row" style={{ gap: 4, marginTop: 4, justifyContent: 'flex-end' }}>
                          {c.status === 'cancelled' ? (
                            <span className="badge badge-coral">Cancelled</span>
                          ) : (
                            <button
                              type="button"
                              className={`btn btn-sm ${c.status === 'paid' ? 'btn-emerald' : 'btn-gold'}`}
                              style={{ padding: '3px 8px', fontSize: 10.5 }}
                              onClick={() => onMarkCommissionPaid(c.id)}
                            >
                              {c.status === 'paid' ? <><RotateCcw size={11} /> Paid</> : <><CheckCircle2 size={11} /> Pay</>}
                            </button>
                          )}
                          {onEditCommissionEntry && (
                            <button type="button" className="icon-btn" style={{ width: 26, height: 26 }} onClick={() => setEditingComm({ ...c })} aria-label="Edit commission">
                              <Edit3 size={12} />
                            </button>
                          )}
                          {onDeleteCommissionEntry && (
                            <button type="button" className="icon-btn" style={{ width: 26, height: 26, color: '#F87171' }} onClick={() => onDeleteCommissionEntry(c.id)} aria-label="Delete commission">
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* 4. FLEET (Dukaan ki vs Bazaar ki) */}
      {activeSub === 'fleet' && (
        <div className="stack">
          <div className="row-between">
            <div className="section-title" style={{ margin: 0 }}>Vehicles ({vehicles.length})</div>
            <div className="row" style={{ gap: 6 }}>
              <button type="button" className="btn btn-surface btn-sm" onClick={() => setTripModal(true)} disabled={vehicles.length === 0}>
                + Trip
              </button>
              <button type="button" className="btn btn-gold btn-sm" onClick={() => setVehModal(true)}>
                <Plus size={14} /> Vehicle
              </button>
            </div>
          </div>

          {vehicles.length === 0 ? (
            <div className="card empty-state">Apni (Dukaan ki) ya Bazaar ki gaadi add karein.</div>
          ) : (
            <div className="stack-sm">
              {vehicles.map((v) => (
                <div key={v.id} className="card" style={{ padding: 12, marginTop: 0 }}>
                  <div className="row-between">
                    <div>
                      <div className="row" style={{ gap: 6 }}>
                        <span style={{ fontSize: 14.5, fontWeight: 700 }}>{v.regNo}</span>
                        <span className={`badge ${v.ownerType === 'own' ? 'badge-emerald' : 'badge-gold'}`}>
                          {v.ownerType === 'own' ? 'Dukaan ki' : 'Bazaar ki'}
                        </span>
                      </div>
                      <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                        Driver: {v.driverName || '-'} {v.driverPhone ? `· ${v.driverPhone}` : ''}
                      </div>
                    </div>
                    <button type="button" className="icon-btn" style={{ width: 32, height: 32, color: '#F87171' }} onClick={() => onDeleteVehicle(v.id)}>
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {vehicleTrips.length > 0 && (
            <>
              <div className="section-title" style={{ marginBottom: 0 }}>Trips & Freight ({vehicleTrips.length})</div>
              <div className="stack-sm">
                {vehicleTrips.map((t) => (
                  <div key={t.id} className="card" style={{ padding: 11, marginTop: 0 }}>
                    <div className="row-between">
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 700 }}>{t.vehicleNo} · {t.description || 'Trip'}</div>
                        <div className="muted" style={{ fontSize: 11 }}>
                          {t.date} · Freight {formatINR(t.freight)} · Adv {formatINR(t.advance)}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div className="mono bold" style={{ fontSize: 13.5 }}>Baki {formatINR(t.balance)}</div>
                        {t.status === 'settled' ? (
                          <span className="badge badge-emerald">Settled</span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-gold btn-sm"
                            style={{ padding: '3px 8px', fontSize: 11, marginTop: 3 }}
                            onClick={() => onSettleTrip(t.id)}
                          >
                            Settle
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* 5. LABOUR (Regular + Bazaar) */}
      {activeSub === 'labour' && (
        <div className="stack">
          <div className="row-between">
            <input
              className="input"
              type="date"
              style={{ width: 148, padding: '6px 8px', fontSize: 12.5 }}
              value={attDate}
              onChange={(e) => setAttDate(e.target.value)}
            />
            <button type="button" className="btn btn-gold btn-sm" onClick={() => setLabModal(true)}>
              <Plus size={14} /> Add Labour
            </button>
          </div>

          {labourers.length === 0 ? (
            <div className="card empty-state">Regular ya Bazaar labour add karein aur 1-tap attendance lagayein.</div>
          ) : (
            <div className="stack-sm">
              {labourers.map((l) => {
                const earned = labourAttendance.filter((a) => a.labourerId === l.id).reduce((s, a) => s + (Number(a.earned) || 0), 0)
                const paid = labourPayments.filter((p) => p.labourerId === l.id).reduce((s, p) => s + (Number(p.amount) || 0), 0)
                const baki = earned - paid
                const todayAtt = labourAttendance.find((a) => a.labourerId === l.id && a.date === attDate)
                return (
                  <div key={l.id} className="card" style={{ padding: 12, marginTop: 0 }}>
                    <div className="row-between">
                      <div>
                        <div className="row" style={{ gap: 6 }}>
                          <span style={{ fontSize: 14, fontWeight: 700 }}>{l.name}</span>
                          <span className={`badge ${l.type === 'regular' ? 'badge-emerald' : 'badge-gold'}`}>
                            {l.type === 'regular' ? 'Regular' : 'Bazaar'}
                          </span>
                        </div>
                        <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                          Rate: {formatINR(l.dailyRate)}/day · Earned {formatINR(earned)} · Paid {formatINR(paid)}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div className={`mono bold ${baki > 0 ? 'gold' : 'emerald'}`} style={{ fontSize: 15 }}>
                          {formatINR(baki)}
                        </div>
                        <div className="muted" style={{ fontSize: 10 }}>Baki</div>
                      </div>
                    </div>

                    <div className="row-between" style={{ marginTop: 10 }}>
                      <div className="row" style={{ gap: 5 }}>
                        {[1, 0.5, 0].map((u) => (
                          <button
                            key={u}
                            type="button"
                            className={`btn btn-sm ${todayAtt?.units === u ? 'btn-gold' : 'btn-outline'}`}
                            style={{ minWidth: 44, padding: '6px 8px' }}
                            onClick={() => onMarkAttendance(l, attDate, u)}
                          >
                            {u === 1 ? '1' : u === 0.5 ? '½' : '0'}
                          </button>
                        ))}
                      </div>
                      <div className="row" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-surface btn-sm"
                          onClick={() => {
                            setLabPayModal(l)
                            setLabPayAmt('')
                          }}
                        >
                          Pay / Adv
                        </button>
                        <button type="button" className="icon-btn" style={{ width: 32, height: 32, color: '#F87171' }} onClick={() => onDeleteLabourer(l.id)}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* MODALS */}
      {partyModal && (
        <div className="modal-backdrop" onClick={() => setPartyModal(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div style={{ fontWeight: 700 }}>{partyModal === 'new' ? 'Add Party' : 'Edit Party'}</div></div>
            <div className="modal-body stack">
              <div className="field"><label>Party Name</label><input className="input" value={partyForm.name} onChange={(e) => setPartyForm({ ...partyForm, name: e.target.value })} /></div>
              <div className="grid-2">
                <div className="field"><label>Mobile</label><input className="input" type="tel" value={partyForm.mobile} onChange={(e) => setPartyForm({ ...partyForm, mobile: e.target.value })} /></div>
                <div className="field"><label>GSTIN</label><input className="input" value={partyForm.gstin} onChange={(e) => setPartyForm({ ...partyForm, gstin: e.target.value })} /></div>
              </div>
              <div className="field"><label>Address</label><input className="input" value={partyForm.address} onChange={(e) => setPartyForm({ ...partyForm, address: e.target.value })} /></div>
              <div className="field">
                <label>Commission Agent (optional)</label>
                <div className="row" style={{ gap: 6 }}>
                  <select className="select" style={{ flex: 1 }} value={partyForm.agentId} onChange={(e) => setPartyForm({ ...partyForm, agentId: e.target.value })}>
                    <option value="">Direct Party (₹0 Commission)</option>
                    {agents
                      .filter((a) => a.active !== false || a.id === partyForm.agentId)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}{a.active === false ? ' (Inactive)' : ` (${formatAgentRateSummary(a)})`}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-surface btn-sm"
                    style={{ flexShrink: 0, padding: '8px 10px' }}
                    onClick={() => {
                      setEditingAgent(null)
                      setLinkSavedAgentToParty(true)
                      setAgentModal('new')
                    }}
                    aria-label="Add new agent"
                  >
                    <Plus size={14} /> Agent
                  </button>
                </div>
              </div>
              <div className="grid-2">
                <div className="field"><label>Opening Baki (₹)</label><input className="input" type="number" inputMode="decimal" value={partyForm.openingBalance} onChange={(e) => setPartyForm({ ...partyForm, openingBalance: e.target.value })} /></div>
                <div className="field"><label>Credit Limit (₹)</label><input className="input" type="number" inputMode="decimal" value={partyForm.creditLimit} onChange={(e) => setPartyForm({ ...partyForm, creditLimit: e.target.value })} /></div>
              </div>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setPartyModal(null)}>Cancel</button>
              <button type="button" className="btn btn-gold" onClick={handleSaveParty}>Save Party</button>
            </div>
          </div>
        </div>
      )}

      {payModalParty && (
        <div className="modal-backdrop" onClick={() => setPayModalParty(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div style={{ fontWeight: 700 }}>Receive Payment · {payModalParty.name}</div></div>
            <div className="modal-body grid-2">
              <div className="field"><label>Amount (₹)</label><input className="input" type="number" inputMode="decimal" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} /></div>
              <div className="field">
                <label>Mode</label>
                <select className="select" value={payMode} onChange={(e) => setPayMode(e.target.value)}>
                  <option value="Cash">Cash</option><option value="UPI">UPI</option><option value="Bank">Bank</option><option value="Cheque">Cheque</option>
                </select>
              </div>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setPayModalParty(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-emerald"
                onClick={async () => {
                  const amt = Number(payAmt)
                  if (!amt || amt <= 0) return showToast('Sahi amount daalein', 'error')
                  await onAddPartyPayment(payModalParty, amt, payMode)
                  setPayModalParty(null)
                }}
              >
                Save Payment
              </button>
            </div>
          </div>
        </div>
      )}

      <AgentModal
        open={Boolean(agentModal)}
        initialAgent={editingAgent}
        companyId={company?.id}
        onClose={(saved) => {
          if (linkSavedAgentToParty && saved?.id && saved.active !== false) {
            setPartyForm((prev) => ({ ...prev, agentId: saved.id }))
          }
          setLinkSavedAgentToParty(false)
          setAgentModal(null)
          setEditingAgent(null)
        }}
        onSave={onSaveAgent}
        showToast={showToast}
      />

      {vehModal && (
        <div className="modal-backdrop" onClick={() => setVehModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div style={{ fontWeight: 700 }}>Add Vehicle</div></div>
            <div className="modal-body stack">
              <div className="field"><label>Vehicle No</label><input className="input" placeholder="MP 20 AB 1234" value={vehForm.regNo} onChange={(e) => setVehForm({ ...vehForm, regNo: e.target.value })} /></div>
              <div className="seg">
                <button type="button" className={`seg-btn ${vehForm.ownerType === 'own' ? 'active-emerald' : ''}`} onClick={() => setVehForm({ ...vehForm, ownerType: 'own' })}>Dukaan ki</button>
                <button type="button" className={`seg-btn ${vehForm.ownerType === 'bazaar' ? 'active' : ''}`} onClick={() => setVehForm({ ...vehForm, ownerType: 'bazaar' })}>Bazaar ki</button>
              </div>
              <div className="grid-2">
                <div className="field"><label>Driver Name</label><input className="input" value={vehForm.driverName} onChange={(e) => setVehForm({ ...vehForm, driverName: e.target.value })} /></div>
                <div className="field"><label>Driver Phone</label><input className="input" type="tel" value={vehForm.driverPhone} onChange={(e) => setVehForm({ ...vehForm, driverPhone: e.target.value })} /></div>
              </div>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setVehModal(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-gold"
                onClick={async () => {
                  if (!vehForm.regNo.trim()) return showToast('Vehicle number daalein', 'error')
                  await onSaveVehicle({ companyId: company.id, ...vehForm, regNo: vehForm.regNo.trim().toUpperCase(), active: true })
                  setVehForm({ regNo: '', ownerType: 'own', driverName: '', driverPhone: '' })
                  setVehModal(false)
                }}
              >
                Save Vehicle
              </button>
            </div>
          </div>
        </div>
      )}

      {tripModal && (
        <div className="modal-backdrop" onClick={() => setTripModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div style={{ fontWeight: 700 }}>Add Trip / Freight</div></div>
            <div className="modal-body stack">
              <div className="field">
                <label>Vehicle</label>
                <select className="select" value={tripForm.vehicleId} onChange={(e) => setTripForm({ ...tripForm, vehicleId: e.target.value })}>
                  <option value="">Select vehicle</option>
                  {vehicles.map((v) => <option key={v.id} value={v.id}>{v.regNo}</option>)}
                </select>
              </div>
              <div className="grid-2">
                <div className="field"><label>Date</label><input className="input" type="date" value={tripForm.date} onChange={(e) => setTripForm({ ...tripForm, date: e.target.value })} /></div>
                <div className="field"><label>Route / Note</label><input className="input" value={tripForm.description} onChange={(e) => setTripForm({ ...tripForm, description: e.target.value })} /></div>
              </div>
              <div className="grid-2">
                <div className="field"><label>Freight (₹)</label><input className="input" type="number" inputMode="decimal" value={tripForm.freight} onChange={(e) => setTripForm({ ...tripForm, freight: e.target.value })} /></div>
                <div className="field"><label>Advance (₹)</label><input className="input" type="number" inputMode="decimal" value={tripForm.advance} onChange={(e) => setTripForm({ ...tripForm, advance: e.target.value })} /></div>
              </div>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setTripModal(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-gold"
                onClick={async () => {
                  const v = vehicles.find((x) => x.id === tripForm.vehicleId)
                  if (!v) return showToast('Vehicle chunein', 'error')
                  const fr = Number(tripForm.freight) || 0
                  const adv = Number(tripForm.advance) || 0
                  await onSaveTrip({
                    companyId: company.id,
                    vehicleId: v.id,
                    vehicleNo: v.regNo,
                    date: tripForm.date,
                    description: tripForm.description.trim(),
                    freight: fr,
                    advance: adv,
                    balance: Math.max(0, fr - adv),
                    status: fr - adv <= 0 ? 'settled' : 'pending'
                  })
                  setTripForm({ vehicleId: '', date: todayIso(), description: '', freight: '', advance: '' })
                  setTripModal(false)
                }}
              >
                Save Trip
              </button>
            </div>
          </div>
        </div>
      )}

      {labModal && (
        <div className="modal-backdrop" onClick={() => setLabModal(false)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div style={{ fontWeight: 700 }}>Add Labour</div></div>
            <div className="modal-body stack">
              <div className="field"><label>Name</label><input className="input" value={labForm.name} onChange={(e) => setLabForm({ ...labForm, name: e.target.value })} /></div>
              <div className="seg">
                <button type="button" className={`seg-btn ${labForm.type === 'regular' ? 'active-emerald' : ''}`} onClick={() => setLabForm({ ...labForm, type: 'regular' })}>Regular (Per-Day)</button>
                <button type="button" className={`seg-btn ${labForm.type === 'bazaar' ? 'active' : ''}`} onClick={() => setLabForm({ ...labForm, type: 'bazaar' })}>Bazaar (Daily)</button>
              </div>
              <div className="grid-2">
                <div className="field"><label>Phone</label><input className="input" type="tel" value={labForm.phone} onChange={(e) => setLabForm({ ...labForm, phone: e.target.value })} /></div>
                <div className="field"><label>Daily Rate (₹)</label><input className="input" type="number" inputMode="decimal" value={labForm.dailyRate} onChange={(e) => setLabForm({ ...labForm, dailyRate: e.target.value })} /></div>
              </div>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setLabModal(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-gold"
                onClick={async () => {
                  if (!labForm.name.trim()) return showToast('Naam daalein', 'error')
                  await onSaveLabourer({ companyId: company.id, name: labForm.name.trim(), phone: labForm.phone.trim(), type: labForm.type, dailyRate: Number(labForm.dailyRate) || 0, active: true })
                  setLabForm({ name: '', phone: '', type: 'regular', dailyRate: '' })
                  setLabModal(false)
                }}
              >
                Save Labour
              </button>
            </div>
          </div>
        </div>
      )}

      {labPayModal && (
        <div className="modal-backdrop" onClick={() => setLabPayModal(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div style={{ fontWeight: 700 }}>Pay / Advance · {labPayModal.name}</div></div>
            <div className="modal-body grid-2">
              <div className="field"><label>Amount (₹)</label><input className="input" type="number" inputMode="decimal" value={labPayAmt} onChange={(e) => setLabPayAmt(e.target.value)} /></div>
              <div className="field">
                <label>Type</label>
                <select className="select" value={labPayType} onChange={(e) => setLabPayType(e.target.value)}>
                  <option value="advance">Advance</option>
                  <option value="settlement">Settlement</option>
                </select>
              </div>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setLabPayModal(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-emerald"
                onClick={async () => {
                  const amt = Number(labPayAmt)
                  if (!amt || amt <= 0) return showToast('Sahi amount daalein', 'error')
                  await onAddLabourPayment(labPayModal, amt, labPayType)
                  setLabPayModal(null)
                }}
              >
                Save Payment
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteParty && (
        <div className="modal-backdrop" onClick={() => setConfirmDeleteParty(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div className="coral bold">Delete Party Confirmation</div></div>
            <div className="modal-body" style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--text-2)' }}>
              Kya aap party <b>{confirmDeleteParty.name}</b> delete karna chahte hain?
              <br /><br />
              Linked Bills: <b>{invoices.filter((i) => i.partyId === confirmDeleteParty.id).length}</b><br />
              Linked Payments: <b>{payments.filter((p) => p.partyId === confirmDeleteParty.id).length}</b><br />
              Tip: Historical records safe rakhne ke liye <b>Archive</b> option bhi available hai.
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setConfirmDeleteParty(null)}>Cancel</button>
              <button type="button" className="btn btn-coral" onClick={async () => { await onDeleteParty(confirmDeleteParty.id); setConfirmDeleteParty(null) }}>Delete Party</button>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteAgent && (
        <div className="modal-backdrop" onClick={() => setConfirmDeleteAgent(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div className="coral bold">Delete Agent Confirmation</div></div>
            <div className="modal-body" style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--text-2)' }}>
              Kya aap agent <b>{confirmDeleteAgent.name}</b> delete karna chahte hain?
              <br /><br />
              Linked Parties: <b>{parties.filter((p) => p.agentId === confirmDeleteAgent.id).length}</b><br />
              Commission Entries: <b>{commissionEntries.filter((c) => c.agentId === confirmDeleteAgent.id).length}</b>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setConfirmDeleteAgent(null)}>Cancel</button>
              <button type="button" className="btn btn-coral" onClick={async () => { await onDeleteAgent(confirmDeleteAgent.id); setConfirmDeleteAgent(null) }}>Delete Agent</button>
            </div>
          </div>
        </div>
      )}

      {confirmDeleteInvoice && (
        <div className="modal-backdrop" onClick={() => setConfirmDeleteInvoice(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div className="coral bold">Delete Bill Confirmation</div></div>
            <div className="modal-body" style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--text-2)' }}>
              Kya aap bill <b>{confirmDeleteInvoice.invoiceNo}</b> delete karna chahte hain?
              <br /><br />
              {confirmDeleteInvoice.status === 'cancelled'
                ? 'Yeh bill pehle se CANCELLED hai — stock dubara restore nahi hoga.'
                : 'Bill delete hone par stock restore hoga aur baaki auto bills re-sequence honge.'}
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setConfirmDeleteInvoice(null)}>Cancel</button>
              <button type="button" className="btn btn-coral" onClick={async () => { await onDeleteInvoice(confirmDeleteInvoice); setConfirmDeleteInvoice(null) }}>Confirm Delete</button>
            </div>
          </div>
        </div>
      )}

      {editingPayment && (
        <div className="modal-backdrop" onClick={() => setEditingPayment(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div style={{ fontWeight: 700 }}>Edit Payment Entry</div></div>
            <div className="modal-body stack">
              <div className="grid-2">
                <div className="field"><label>Amount (₹)</label><input className="input mono" type="number" inputMode="decimal" value={editingPayment.amount} onChange={(e) => setEditingPayment({ ...editingPayment, amount: e.target.value })} /></div>
                <div className="field">
                  <label>Mode</label>
                  <select className="select" value={editingPayment.mode || 'Cash'} onChange={(e) => setEditingPayment({ ...editingPayment, mode: e.target.value })}>
                    <option value="Cash">Cash</option><option value="UPI">UPI</option><option value="Bank">Bank</option><option value="Cheque">Cheque</option>
                  </select>
                </div>
              </div>
              <div className="grid-2">
                <div className="field"><label>Date</label><input className="input" type="date" value={editingPayment.date || todayIso()} onChange={(e) => setEditingPayment({ ...editingPayment, date: e.target.value })} /></div>
                <div className="field"><label>Note</label><input className="input" value={editingPayment.note || ''} onChange={(e) => setEditingPayment({ ...editingPayment, note: e.target.value })} /></div>
              </div>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setEditingPayment(null)}>Cancel</button>
              <button type="button" className="btn btn-emerald" onClick={async () => { await onEditPayment(editingPayment.id, editingPayment); setEditingPayment(null) }}>Save Payment</button>
            </div>
          </div>
        </div>
      )}

      {editingComm && (
        <div className="modal-backdrop" onClick={() => setEditingComm(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><div style={{ fontWeight: 700 }}>Edit Commission · {editingComm.invoiceNo}</div></div>
            <div className="modal-body stack">
              <div className="grid-2">
                <div className="field"><label>Steel Comm (₹)</label><input className="input mono" type="number" inputMode="decimal" value={editingComm.steelComm ?? 0} onChange={(e) => setEditingComm({ ...editingComm, steelComm: e.target.value })} /></div>
                <div className="field"><label>Cement Comm (₹)</label><input className="input mono" type="number" inputMode="decimal" value={editingComm.cementComm ?? 0} onChange={(e) => setEditingComm({ ...editingComm, cementComm: e.target.value })} /></div>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Status</label>
                  <select className="select" value={editingComm.status || 'pending'} onChange={(e) => setEditingComm({ ...editingComm, status: e.target.value })}>
                    <option value="pending">Pending</option>
                    <option value="paid">Paid</option>
                  </select>
                </div>
                <div className="field"><label>Note</label><input className="input" value={editingComm.note || ''} onChange={(e) => setEditingComm({ ...editingComm, note: e.target.value })} /></div>
              </div>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setEditingComm(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-gold"
                onClick={async () => {
                  await onEditCommissionEntry(editingComm.id, {
                    steelComm: Number(editingComm.steelComm) || 0,
                    cementComm: Number(editingComm.cementComm) || 0,
                    status: editingComm.status,
                    note: editingComm.note
                  })
                  setEditingComm(null)
                }}
              >
                Save Commission
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
