import React, { useEffect, useState } from 'react'
import { db, getSetting, getInvoices, deleteInvoiceZeroGap } from '../db'
import { inrFull } from '../lib/money'
import { navigate } from '../App'
import useCompanyScope from '../lib/useCompanyScope'
import CompanyScopeBar from '../components/CompanyScopeBar'
import { Icon } from '../components/Icon'

export default function InvoicesScreen() {
  const [invoices, setInvoices] = useState([])
  const [q, setQ] = useState('')
  const [kacchaMode, setKacchaMode] = useState(true)
  const [showCancelled, setShowCancelled] = useState(false)
  const [confirmDeleteInv, setConfirmDeleteInv] = useState(null)
  const [statusMsg, setStatusMsg] = useState('')
  const { scope, setScope, companies, activeId, matches } = useCompanyScope()

  const reloadInvoices = async () => {
    if (!activeId && scope !== 'all') return
    const list = scope === 'all'
      ? await db.invoices.orderBy('createdAt').reverse().toArray()
      : await getInvoices(activeId)
    setInvoices(list)
  }

  useEffect(() => {
    let cancelled = false
    setInvoices([]) // INSTANT SYNCHRONOUS CLEAR TO PREVENT FLASHING OLD COMPANY DATA
    ;(async () => {
      if (!activeId && scope !== 'all') return
      const list = scope === 'all'
        ? await db.invoices.orderBy('createdAt').reverse().toArray()
        : await getInvoices(activeId)
      if (!cancelled) setInvoices(list)
      const stored = await getSetting('kacchaMode', null)
      if (!cancelled) setKacchaMode(stored === null ? true : Boolean(stored))
    })()
    return () => { cancelled = true }
  }, [activeId, scope])

  const handleConfirmDelete = async () => {
    const target = confirmDeleteInv
    setConfirmDeleteInv(null)
    if (!target) return
    const res = await deleteInvoiceZeroGap(target.id, target.companyId || activeId)
    if (res && res.deleted) {
      setStatusMsg(`Bill #${res.deletedInvoiceNo} delete ho gaya (${res.renumberedCount} baad ke bills re-number, stock reverse).`)
      await reloadInvoices()
    }
  }

  const shown = invoices
    .filter(matches)
    .filter((i) => kacchaMode || i.billType !== 'kaccha')
    .filter((i) => showCancelled || i.status !== 'cancelled')
    .filter((i) => {
      const s = q.trim().toLowerCase()
      if (!s) return true
      return String(i.invoiceNo).toLowerCase().includes(s) || (i.customerName || '').toLowerCase().includes(s)
    })

  const payStatus = (i) => {
    if (i.status === 'cancelled') return { label: 'CANCELLED', cls: 'cancelled' }
    const paid = Number(i.paidAmount || 0)
    const total = Number(i.totals?.grandTotal || 0)
    if (total > 0 && paid >= total) return { label: 'PAID', cls: 'paid' }
    if (paid > 0) return { label: 'PARTIAL', cls: 'partial' }
    return { label: 'PENDING', cls: 'pending' }
  }

  return (
    <div className="screen">
      <header className="topbar backbar">
        <button className="back" onClick={() => navigate('#/')}>‹</button>
        <div className="top-title">Bills</div>
      </header>
      <CompanyScopeBar scope={scope} setScope={setScope} activeName={companies.find((c) => c.id === activeId)?.name} companies={companies} />
      <div className="scope-bar">
        <button className={`chip ${kacchaMode ? 'chip-active' : 'chip-other'}`} onClick={() => setKacchaMode((k) => !k)}>Non-GST {kacchaMode ? 'ON' : 'OFF'}</button>
        <button className={`chip ${showCancelled ? 'chip-active' : 'chip-other'}`} onClick={() => setShowCancelled((s) => !s)}>Cancelled</button>
      </div>
      <input className="input search-input" placeholder="Bill no / customer se dhundo" value={q} onChange={(e) => setQ(e.target.value)} />
      {shown.length === 0 && (
        <div className="empty">
          <div className="empty-sigil"><Icon name="list" size={44} /></div>
          <div className="empty-title">No bills found</div>
          <div className="empty-sub">{!kacchaMode && invoices.some((i) => matches(i) && i.billType === 'kaccha') ? 'Non-GST bills hidden — turn "Non-GST ON" above.' : 'Create your first bill to see it here.'}</div>
        </div>
      )}
      {statusMsg && <div className="status" style={{ marginBottom: 8 }}>{statusMsg}</div>}
      {shown.map((i) => {
        const st = payStatus(i)
        return (
          <div className="card invoice-row" key={i.id} style={{ cursor: 'pointer' }} onClick={() => navigate('#/invoice?id=' + i.id)}>
            <div>
              <div className="cust-name">
                #{i.invoiceNo} — {i.customerName}
                {i.billType === 'kaccha' && <span className="billtype-badge bt-kaccha" style={{ marginLeft: 6 }}>NON-GST</span>}
              </div>
              <div className="ip-muted" style={{ marginTop: 4 }}>{i.date}{scope === 'all' && i.companyName ? ' · ' + i.companyName : ''}</div>
              <span className={`status-badge ${st.cls}`} style={{ marginTop: 6 }}>{st.label}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div className={`cust-bal ${i.status === 'cancelled' ? 'muted' : ''}`}>{inrFull(i.totals.grandTotal)}</div>
              {i.status !== 'cancelled' && (
                <button
                  type="button"
                  className="del"
                  title={`Delete #${i.invoiceNo}`}
                  onClick={(e) => { e.stopPropagation(); setConfirmDeleteInv(i) }}
                >
                  <Icon name="trash" size={15} />
                </button>
              )}
            </div>
          </div>
        )
      })}
      {confirmDeleteInv && (
        <div className="modal-mask" onClick={() => setConfirmDeleteInv(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-title">Bill #{confirmDeleteInv.invoiceNo} delete karein?</div>
            <div className="ip-muted" style={{ marginBottom: 12 }}>
              {confirmDeleteInv.customerName} — {inrFull(confirmDeleteInv.totals?.grandTotal || 0)}. Baad ke bills automatically re-number honge (zero number gap) aur stock wapas add hoga.
            </div>
            <div className="row-actions">
              <button className="btn btn-danger" onClick={handleConfirmDelete}><Icon name="trash" size={14} /> Haan, Delete karo</button>
              <button className="btn btn-ghost" onClick={() => setConfirmDeleteInv(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}