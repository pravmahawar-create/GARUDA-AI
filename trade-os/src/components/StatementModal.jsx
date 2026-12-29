import React, { useMemo, useState } from 'react'
import { X, Printer, Share2, MessageCircle, FileText } from 'lucide-react'
import {
  formatINR,
  formatDDMMYYYY,
  formatDinTareekh,
  todayIso,
  buildWhatsAppUrl
} from '../lib/format.js'
import { buildHsnSummary, getDefaultBankAccount, getStateFromGstin, resolveInvoiceDelivery } from '../lib/calc.js'
import { buildStandaloneHtmlDocument, saveAndShareTextFile } from '../lib/nativeShare.js'

function defaultMonthStart() {
  const t = todayIso()
  return `${t.slice(0, 8)}01`
}

function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function fmtNum(val, decimals = 2) {
  const n = Number(val)
  if (!Number.isFinite(n)) return (0).toFixed(decimals)
  const fixed = n.toFixed(decimals)
  const [intPart, decPart] = fixed.split('.')
  let formatted = intPart
  if (intPart.length > 3) {
    formatted = `${intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${intPart.slice(-3)}`
  }
  return decPart !== undefined ? `${formatted}.${decPart}` : formatted
}

export default function StatementModal({
  open,
  onClose,
  company,
  parties = [],
  invoices = [],
  payments = [],
  initialPartyId = 'all',
  showToast
}) {
  const [partyFilter, setPartyFilter] = useState(initialPartyId || 'all')
  const [fromDate, setFromDate] = useState(defaultMonthStart)
  const [toDate, setToDate] = useState(todayIso)
  const [billTypeFilter, setBillTypeFilter] = useState('all')
  const [includeBulkBills, setIncludeBulkBills] = useState(true)
  const [sharing, setSharing] = useState(false)

  // Keep synced when modal opened for a specific party
  React.useEffect(() => {
    if (open) {
      setPartyFilter(initialPartyId || 'all')
    }
  }, [open, initialPartyId])

  const selectedParty = useMemo(
    () => (partyFilter === 'all' ? null : parties.find((p) => p.id === partyFilter) || null),
    [parties, partyFilter]
  )

  const filteredInvoices = useMemo(() => {
    return invoices
      .filter((inv) => {
        if (inv.status === 'cancelled') return false
        if (partyFilter !== 'all' && inv.partyId !== partyFilter) return false
        if (billTypeFilter !== 'all' && inv.billType !== billTypeFilter) return false
        if (fromDate && (inv.date || '') < fromDate) return false
        if (toDate && (inv.date || '') > toDate) return false
        return true
      })
      .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.seqNo || 0) - (b.seqNo || 0))
  }, [invoices, partyFilter, billTypeFilter, fromDate, toDate])

  const filteredPayments = useMemo(() => {
    return payments
      .filter((pay) => {
        if (partyFilter !== 'all' && pay.partyId !== partyFilter) return false
        if (fromDate && (pay.date || '') < fromDate) return false
        if (toDate && (pay.date || '') > toDate) return false
        return true
      })
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
  }, [payments, partyFilter, fromDate, toDate])

  const kpis = useMemo(() => {
    const opening = selectedParty
      ? Number(selectedParty.openingBalance) || 0
      : parties.reduce((s, p) => s + (Number(p.openingBalance) || 0), 0)
    const totalBilled = filteredInvoices.reduce((s, inv) => s + (Number(inv.grandTotal) || 0), 0)
    const invPaid = filteredInvoices.reduce((s, inv) => s + (Number(inv.paidAmount) || 0), 0)
    const standalonePaid = filteredPayments
      .filter((p) => !p.invoiceId)
      .reduce((s, p) => s + (Number(p.amount) || 0), 0)
    const totalReceived = invPaid + standalonePaid
    const balanceDue = opening + totalBilled - totalReceived
    return { opening, totalBilled, invPaid, standalonePaid, totalReceived, balanceDue }
  }, [selectedParty, parties, filteredInvoices, filteredPayments])

  if (!open) return null

  const partyById = new Map(parties.map((p) => [p.id, p]))
  const defaultBank = getDefaultBankAccount(company)
  const periodLabel = `${formatDDMMYYYY(fromDate)} to ${formatDDMMYYYY(toDate)}`
  const targetLabel = selectedParty ? selectedParty.name : `All Parties (${company?.shortName || company?.name || 'Company'})`

  const buildShareText = () => {
    return [
      `*${company?.name || 'GARUDA TradeOS'} — Account Statement*`,
      `Party: ${targetLabel}`,
      `Period: ${periodLabel}`,
      `Bills: ${filteredInvoices.length}`,
      ...(kpis.opening > 0 ? [`Opening Balance: ${formatINR(kpis.opening)}`] : []),
      `Total Billed: ${formatINR(kpis.totalBilled)}`,
      `Total Received: ${formatINR(kpis.totalReceived)}`,
      `*Balance Due: ${formatINR(kpis.balanceDue)}*`,
      '',
      ...filteredInvoices.slice(0, 15).map(
        (inv, i) => `${i + 1}. ${inv.invoiceNo} (${formatDDMMYYYY(inv.date)}) — ${formatINR(inv.grandTotal)}`
      ),
      ...(filteredInvoices.length > 15 ? [`...and ${filteredInvoices.length - 15} more bills`] : [])
    ].join('\n')
  }

  const buildExportHtml = () => {
    const invRows = filteredInvoices
      .map((inv, idx) => {
        const due = Math.max(0, Math.round((Number(inv.grandTotal) || 0) - (Number(inv.paidAmount) || 0)))
        return `<tr>
          <td class="ctr">${idx + 1}</td>
          <td>${escapeHtml(formatDDMMYYYY(inv.date))}</td>
          <td>${escapeHtml(inv.invoiceNo)}</td>
          <td>${escapeHtml(inv.partyName || '')}</td>
          <td class="ctr">${inv.billType === 'gst' ? 'GST' : 'Kaccha'}</td>
          <td class="num">${fmtNum(inv.grandTotal, 2)}</td>
          <td class="num">${fmtNum(inv.paidAmount || 0, 2)}</td>
          <td class="num">${fmtNum(due, 2)}</td>
        </tr>`
      })
      .join('')

    const payRows = filteredPayments
      .filter((p) => !p.invoiceId)
      .map((p, idx) => {
        const pName = partyById.get(p.partyId)?.name || ''
        return `<tr>
          <td class="ctr">${idx + 1}</td>
          <td>${escapeHtml(formatDDMMYYYY(p.date))}</td>
          <td>${escapeHtml(pName)}</td>
          <td>${escapeHtml(p.mode || 'Cash')}</td>
          <td>${escapeHtml(p.note || 'Khata payment')}</td>
          <td class="num">${fmtNum(p.amount, 2)}</td>
        </tr>`
      })
      .join('')

    const bulkBillsHtml = includeBulkBills
      ? filteredInvoices
          .map((inv) => {
            const isGst = inv.billType === 'gst'
            const items = Array.isArray(inv.items) ? inv.items : []
            const p = partyById.get(inv.partyId)
            const billGstin = inv.partyGstin || p?.gstin || ''
            const { placeOfDelivery, deliveryDate, shipToAddress, billAddress: billAddr } = resolveInvoiceDelivery(inv, p)
            const bank = Object.prototype.hasOwnProperty.call(inv, 'bankDetails') ? inv.bankDetails : defaultBank
            const hsnRows = isGst ? buildHsnSummary(items) : []
            const buyerState = getStateFromGstin(billGstin)
            const place = placeOfDelivery || (buyerState ? `${buyerState.code}-${buyerState.name}` : '')
            return `<div class="vp-box page-break" style="padding:10px;">
              <div style="text-align:center;font-weight:800;font-size:13px;border-bottom:1px solid #000;padding-bottom:4px;margin-bottom:6px;">
                ${isGst ? 'TAX INVOICE' : 'ESTIMATE / KACCHA BILL'} — ${escapeHtml(company?.name || '')}
              </div>
              <table style="margin-bottom:6px;">
                <tr>
                  <td style="width:55%;">
                    <b>${escapeHtml(inv.partyName || '')}</b><br/>
                    ${billAddr ? `${escapeHtml(billAddr)}<br/>` : ''}
                    ${billGstin ? `GSTIN: ${escapeHtml(billGstin)}<br/>` : ''}
                    ${shipToAddress && shipToAddress !== billAddr ? `<b>Ship To:</b> ${escapeHtml(shipToAddress)}<br/>` : ''}
                    ${inv.vehicleNo ? `Vehicle: ${escapeHtml(inv.vehicleNo)}` : ''}
                  </td>
                  <td style="width:45%;">
                    <b>Invoice No:</b> ${escapeHtml(inv.invoiceNo)}<br/>
                    <b>Date:</b> ${escapeHtml(formatDDMMYYYY(inv.date))}<br/>
                    ${deliveryDate ? `<b>Delivery:</b> ${escapeHtml(formatDDMMYYYY(deliveryDate))}<br/>` : ''}
                    ${place ? `<b>Place of Supply:</b> ${escapeHtml(place)}` : ''}
                  </td>
                </tr>
              </table>
              <table>
                <thead>
                  <tr>
                    <th class="ctr" style="width:28px;">#</th>
                    <th>Item</th>
                    <th class="ctr">HSN</th>
                    <th class="num">Qty</th>
                    <th class="num">Rate</th>
                    ${isGst ? '<th class="num">GST%</th>' : ''}
                    <th class="num">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  ${items
                    .map(
                      (it, i) => `<tr>
                        <td class="ctr">${i + 1}</td>
                        <td>${escapeHtml(it.name || '')}</td>
                        <td class="ctr">${escapeHtml(it.hsn || '-')}</td>
                        <td class="num">${escapeHtml(`${it.qty} ${it.unit}`)}</td>
                        <td class="num">${fmtNum(it.rate, 2)}</td>
                        ${isGst ? `<td class="num">${Number(it.gstRate ?? 0)}%</td>` : ''}
                        <td class="num">${fmtNum(it.lineTotal ?? it.taxableValue ?? 0, 2)}</td>
                      </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
              ${hsnRows.length > 0 ? `<table style="margin-top:6px;">
                <thead><tr><th>HSN/SAC</th><th class="num">Taxable</th><th class="num">CGST</th><th class="num">SGST</th><th class="num">IGST</th><th class="num">Total Tax</th></tr></thead>
                <tbody>${hsnRows
                  .map(
                    (h) => `<tr>
                      <td>${escapeHtml(h.hsn)}</td>
                      <td class="num">${fmtNum(h.taxable, 2)}</td>
                      <td class="num">${fmtNum(h.cgst, 2)}</td>
                      <td class="num">${fmtNum(h.sgst, 2)}</td>
                      <td class="num">${fmtNum(h.igst, 2)}</td>
                      <td class="num">${fmtNum(h.totalTax, 2)}</td>
                    </tr>`
                  )
                  .join('')}</tbody>
              </table>` : ''}
              <div style="display:flex;justify-content:space-between;margin-top:8px;font-size:10px;">
                <div>${bank?.bankAccount ? `<b>Bank:</b> ${escapeHtml(bank.bankName || '')} | A/C: ${escapeHtml(bank.bankAccount)} | IFSC: ${escapeHtml(bank.bankIfsc || '')}` : ''}</div>
                <div style="text-align:right;">
                  <b>Grand Total: ₹${fmtNum(inv.grandTotal, 2)}</b><br/>
                  Paid: ₹${fmtNum(inv.paidAmount || 0, 2)}
                </div>
              </div>
            </div>`
          })
          .join('')
      : ''

    const bodyHtml = `
      <div class="vp-box" style="padding:10px;">
        <div style="text-align:center;border-bottom:1px solid #000;padding-bottom:6px;margin-bottom:8px;">
          <div style="font-size:15px;font-weight:800;">${escapeHtml(company?.name || 'GARUDA TradeOS')}</div>
          ${company?.address ? `<div style="font-size:10px;">${escapeHtml(company.address)}</div>` : ''}
          <div style="font-size:10px;">
            ${company?.gstin ? `GSTIN: ${escapeHtml(company.gstin)} ` : ''}
            ${company?.phone ? `| Ph: ${escapeHtml(company.phone)}` : ''}
          </div>
          <div style="font-size:12px;font-weight:700;margin-top:4px;letter-spacing:0.5px;">PARTY / ACCOUNT STATEMENT</div>
        </div>
        <div style="display:flex;justify-content:space-between;margin-bottom:8px;font-size:10.5px;">
          <div><b>Party:</b> ${escapeHtml(targetLabel)}${selectedParty?.gstin ? `<br/><b>GSTIN:</b> ${escapeHtml(selectedParty.gstin)}` : ''}</div>
          <div style="text-align:right;"><b>Period:</b> ${escapeHtml(periodLabel)}<br/><b>Total Bills:</b> ${filteredInvoices.length}</div>
        </div>
        <div class="kpi-grid">
          <div class="kpi-card"><div class="kpi-label">Total Billed</div><div class="kpi-val">₹${fmtNum(kpis.totalBilled, 2)}</div></div>
          <div class="kpi-card"><div class="kpi-label">Total Received</div><div class="kpi-val">₹${fmtNum(kpis.totalReceived, 2)}</div></div>
          <div class="kpi-card"><div class="kpi-label">Balance Due</div><div class="kpi-val">₹${fmtNum(kpis.balanceDue, 2)}</div></div>
        </div>
        ${kpis.opening > 0 ? `<div style="font-size:10px;color:#334155;margin-bottom:6px;text-align:right;">Opening Balance Included: <b>₹${fmtNum(kpis.opening, 2)}</b></div>` : ''}
        <table>
          <thead>
            <tr>
              <th class="ctr" style="width:28px;">#</th>
              <th>Date</th>
              <th>Invoice No</th>
              <th>Party</th>
              <th class="ctr">Type</th>
              <th class="num">Total</th>
              <th class="num">Paid</th>
              <th class="num">Due</th>
            </tr>
          </thead>
          <tbody>${invRows || '<tr><td colspan="8" class="ctr">Is date range mein koi bill nahi mila.</td></tr>'}</tbody>
        </table>
        ${payRows ? `<div style="font-weight:700;margin:10px 0 4px;">Direct Khata Payments</div>
          <table><thead><tr><th class="ctr">#</th><th>Date</th><th>Party</th><th>Mode</th><th>Note</th><th class="num">Amount</th></tr></thead><tbody>${payRows}</tbody></table>` : ''}
      </div>
      ${bulkBillsHtml}
    `
    return buildStandaloneHtmlDocument({
      title: `Statement_${targetLabel}_${fromDate}_${toDate}`,
      bodyHtml
    })
  }

  const handlePrint = () => {
    window.print()
  }

  const handleShareSave = async () => {
    try {
      setSharing(true)
      const html = buildExportHtml()
      const slug = selectedParty ? selectedParty.name.replace(/\s+/g, '_') : 'All_Parties'
      const filename = `Statement_${company?.shortCode || 'CO'}_${slug}_${fromDate}_to_${toDate}.html`
      const res = await saveAndShareTextFile({
        content: html,
        filename,
        mimeType: 'text/html;charset=utf-8',
        title: `Statement: ${targetLabel}`,
        text: buildShareText()
      })
      showToast(
        res.mode === 'native' ? 'Statement shared / saved' : 'Statement file downloaded (Print/Save PDF)',
        'success'
      )
    } catch (err) {
      showToast(err?.message || 'Share nahi ho paya', 'error')
    } finally {
      setSharing(false)
    }
  }

  const handleWhatsApp = () => {
    window.open(buildWhatsAppUrl(selectedParty?.mobile || '', buildShareText()), '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet full" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head no-print">
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
              <FileText size={16} className="gold" /> Date-Range PDF Statement
            </div>
            <div className="muted" style={{ fontSize: 11.5 }}>{company?.name} · {filteredInvoices.length} bills</div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close statement">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ padding: 12 }}>
          {/* Controls — hidden when printing */}
          <div className="card stack-sm no-print" style={{ padding: 12, marginBottom: 12 }}>
            <div className="field">
              <label>Party Filter</label>
              <select className="select" value={partyFilter} onChange={(e) => setPartyFilter(e.target.value)}>
                <option value="all">All Parties ({company?.shortName || 'Active Company'})</option>
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
              </select>
            </div>
            <div className="grid-2">
              <div className="field">
                <label>From Date</label>
                <input className="input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
              </div>
              <div className="field">
                <label>To Date</label>
                <input className="input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </div>
            </div>
            <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
              <div className="seg" style={{ minWidth: 190 }}>
                {[
                  { id: 'all', label: 'All' },
                  { id: 'gst', label: 'Pakka GST' },
                  { id: 'kaccha', label: 'Kaccha' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={`seg-btn ${billTypeFilter === opt.id ? 'active' : ''}`}
                    style={{ fontSize: 11.5, padding: '6px 8px' }}
                    onClick={() => setBillTypeFilter(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <label className="row" style={{ gap: 6, fontSize: 12, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={includeBulkBills}
                  onChange={(e) => setIncludeBulkBills(e.target.checked)}
                />
                <span>Include full Tax Invoices</span>
              </label>
            </div>
          </div>

          {/* Printable Vyapar-style A4 Statement Sheet */}
          <div className="print-sheet vp-invoice" style={{ padding: 10 }}>
            <div style={{ textAlign: 'center', borderBottom: '1px solid #000', paddingBottom: 6, marginBottom: 8 }}>
              <div style={{ fontSize: 15, fontWeight: 800, color: '#000' }}>{company?.name || 'GARUDA TradeOS'}</div>
              {company?.address && <div style={{ fontSize: 10, color: '#111' }}>{company.address}</div>}
              <div style={{ fontSize: 10, color: '#111' }}>
                {company?.gstin ? `GSTIN: ${company.gstin}` : ''}
                {company?.phone ? ` · Ph: ${company.phone}` : ''}
              </div>
              <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: 0.6, marginTop: 4, color: '#000' }}>
                ACCOUNT STATEMENT ({periodLabel})
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 10.5, marginBottom: 8, color: '#000' }}>
              <div>
                <b>Party:</b> {targetLabel}
                {selectedParty?.gstin && <div><b>GSTIN:</b> {selectedParty.gstin}</div>}
                {selectedParty?.address && <div><b>Address:</b> {selectedParty.address}</div>}
              </div>
              <div style={{ textAlign: 'right' }}>
                <div><b>Bills:</b> {filteredInvoices.length}</div>
                <div><b>Generated:</b> {formatDinTareekh(todayIso())}</div>
              </div>
            </div>

            {/* KPI Summary Row */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginBottom: 8 }}>
              <div style={{ border: '1px solid #000', padding: '6px 8px', background: '#F8FAFC' }}>
                <div style={{ fontSize: 9, fontWeight: 700, color: '#475569' }}>TOTAL BILLED</div>
                <div style={{ fontSize: 13, fontWeight: 800, color: '#000' }}>{formatINR(kpis.totalBilled)}</div>
              </div>
              <div style={{ border: '1px solid #000', padding: '6px 8px', background: '#F8FAFC' }}>
                <div style={{ fontSize: 9, fontWeight: 700, color: '#475569' }}>TOTAL RECEIVED</div>
                <div style={{ fontSize: 13, fontWeight: 800, color: '#15803D' }}>{formatINR(kpis.totalReceived)}</div>
              </div>
              <div style={{ border: '1px solid #000', padding: '6px 8px', background: '#F8FAFC' }}>
                <div style={{ fontSize: 9, fontWeight: 700, color: '#475569' }}>BALANCE DUE</div>
                <div style={{ fontSize: 13, fontWeight: 800, color: kpis.balanceDue > 0 ? '#B91C1C' : '#15803D' }}>
                  {formatINR(kpis.balanceDue)}
                </div>
              </div>
            </div>
            {kpis.opening > 0 && (
              <div style={{ fontSize: 10, color: '#334155', marginBottom: 8, textAlign: 'right' }}>
                Opening Balance Included: <b>{formatINR(kpis.opening)}</b>
              </div>
            )}

            {/* Invoice Summary Table */}
            <div style={{ overflowX: 'auto' }}>
              <table className="vp-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ width: 26, textAlign: 'center' }}>#</th>
                    <th>Date</th>
                    <th>Bill No</th>
                    <th>Party</th>
                    <th style={{ textAlign: 'center' }}>Type</th>
                    <th style={{ textAlign: 'right' }}>Total</th>
                    <th style={{ textAlign: 'right' }}>Due</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: 12, color: '#475569' }}>
                        Is date range mein koi bill nahi mila.
                      </td>
                    </tr>
                  ) : (
                    filteredInvoices.map((inv, idx) => {
                      const due = Math.max(0, Math.round((Number(inv.grandTotal) || 0) - (Number(inv.paidAmount) || 0)))
                      return (
                        <tr key={inv.id}>
                          <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{formatDDMMYYYY(inv.date)}</td>
                          <td style={{ whiteSpace: 'nowrap', fontWeight: 600 }}>{inv.invoiceNo}</td>
                          <td>{inv.partyName}</td>
                          <td style={{ textAlign: 'center' }}>{inv.billType === 'gst' ? 'GST' : 'K'}</td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtNum(inv.grandTotal, 0)}</td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtNum(due, 0)}</td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Direct Khata Payments Table (mirrored in both screen/print and HTML export) */}
            {filteredPayments.some((p) => !p.invoiceId) && (
              <div style={{ marginTop: 10 }}>
                <div style={{ fontSize: 10.5, fontWeight: 800, color: '#000', marginBottom: 4 }}>
                  Direct Khata Payments
                </div>
                <div style={{ overflowX: 'auto' }}>
                  <table className="vp-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead>
                      <tr>
                        <th style={{ width: 26, textAlign: 'center' }}>#</th>
                        <th>Date</th>
                        <th>Party</th>
                        <th>Mode</th>
                        <th>Note</th>
                        <th style={{ textAlign: 'right' }}>Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPayments
                        .filter((p) => !p.invoiceId)
                        .map((p, idx) => (
                          <tr key={p.id || idx}>
                            <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                            <td style={{ whiteSpace: 'nowrap' }}>{formatDDMMYYYY(p.date)}</td>
                            <td>{partyById.get(p.partyId)?.name || ''}</td>
                            <td>{p.mode || 'Cash'}</td>
                            <td>{p.note || 'Khata payment'}</td>
                            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtNum(p.amount, 2)}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Embedded Full Bills when enabled */}
            {includeBulkBills && filteredInvoices.length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 10.5, fontWeight: 800, color: '#000', borderTop: '1px dashed #64748B', paddingTop: 8, marginBottom: 8 }}>
                  EMBEDDED BILLS ({filteredInvoices.length})
                </div>
                {filteredInvoices.map((inv) => {
                  const isGst = inv.billType === 'gst'
                  const items = Array.isArray(inv.items) ? inv.items : []
                  const p = partyById.get(inv.partyId)
                  const billGstin = inv.partyGstin || p?.gstin || ''
                  const billAddr = inv.partyAddress || p?.address || ''
                  const bank = Object.prototype.hasOwnProperty.call(inv, 'bankDetails') ? inv.bankDetails : defaultBank
                  const hsnRows = isGst ? buildHsnSummary(items) : []
                  return (
                    <div
                      key={`bulk_${inv.id}`}
                      style={{
                        border: '1px solid #000',
                        padding: 8,
                        marginBottom: 10,
                        background: '#fff',
                        pageBreakBefore: 'always',
                        breakBefore: 'page'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #000', paddingBottom: 4, marginBottom: 6, fontSize: 10, color: '#000' }}>
                        <div>
                          <b>{isGst ? 'TAX INVOICE' : 'KACCHA BILL'}</b> · {inv.invoiceNo}
                          <div style={{ fontWeight: 700 }}>{inv.partyName}</div>
                          {billAddr && <div>{billAddr}</div>}
                          {billGstin && <div>GSTIN: {billGstin}</div>}
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <div><b>Date:</b> {formatDDMMYYYY(inv.date)}</div>
                          {inv.deliveryDate && <div><b>Delivery:</b> {formatDDMMYYYY(inv.deliveryDate)}</div>}
                          {inv.vehicleNo && <div><b>Vehicle:</b> {inv.vehicleNo}</div>}
                        </div>
                      </div>
                      <table className="vp-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <thead>
                          <tr>
                            <th style={{ width: 22, textAlign: 'center' }}>#</th>
                            <th>Item</th>
                            <th style={{ textAlign: 'right' }}>Qty</th>
                            <th style={{ textAlign: 'right' }}>Rate</th>
                            {isGst && <th style={{ textAlign: 'right' }}>GST%</th>}
                            <th style={{ textAlign: 'right' }}>Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {items.map((it, idx) => (
                            <tr key={`${inv.id}_it_${idx}`}>
                              <td style={{ textAlign: 'center' }}>{idx + 1}</td>
                              <td>{it.name}</td>
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{it.qty} {it.unit}</td>
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtNum(it.rate, 2)}</td>
                              {isGst && <td style={{ textAlign: 'right' }}>{Number(it.gstRate ?? 0)}%</td>}
                              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{fmtNum(it.lineTotal ?? it.taxableValue ?? 0, 2)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {hsnRows.length > 0 && (
                        <div style={{ fontSize: 9, marginTop: 4, color: '#334155' }}>
                          HSN Summary: {hsnRows.map((h) => `${h.hsn} (${h.gstRate}%): Tax ₹${fmtNum(h.totalTax, 2)}`).join(' · ')}
                        </div>
                      )}
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 9.5, color: '#000' }}>
                        <div>
                          {bank?.bankAccount && `Bank: ${bank.bankName || ''} A/C ${bank.bankAccount} IFSC ${bank.bankIfsc || ''}`}
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <b>Total: {formatINR(inv.grandTotal)}</b> · Paid: {formatINR(inv.paidAmount || 0)}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        <div className="modal-foot no-print" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
          <button type="button" className="btn btn-gold btn-sm" onClick={handlePrint}>
            <Printer size={14} /> Print / PDF
          </button>
          <button type="button" className="btn btn-surface btn-sm" onClick={handleShareSave} disabled={sharing}>
            <Share2 size={14} /> {sharing ? 'Wait...' : 'Save / Share'}
          </button>
          <button type="button" className="btn btn-emerald btn-sm" onClick={handleWhatsApp}>
            <MessageCircle size={14} /> WhatsApp
          </button>
        </div>
      </div>
    </div>
  )
}
