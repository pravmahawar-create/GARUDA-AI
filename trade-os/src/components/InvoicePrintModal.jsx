import React, { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { X, Printer, Copy, CheckCircle2, Wallet, Edit3, Ban, RotateCcw, Trash2, FileText, Image as ImageIcon } from 'lucide-react'
import {
  formatINR,
  formatDinTareekh,
  formatDDMMYYYY,
  amountInWordsINR,
  buildWhatsAppUrl
} from '../lib/format.js'
import { getDefaultBankAccount, getStateFromGstin, buildHsnSummary, resolveInvoiceDelivery } from '../lib/calc.js'
import {
  generateInvoicePdfBase64,
  generateInvoicePngBase64,
  saveAndShareBinaryFile,
  sanitizeFileName
} from '../lib/nativeShare.js'
import { pushBackHandler } from '../lib/nativeMedia.js'

function buildUpiUri({ upiId, payeeName, amount, note }) {
  if (!upiId) return ''
  const params = new URLSearchParams()
  params.set('pa', upiId.trim())
  params.set('pn', (payeeName || 'Payment').trim().slice(0, 50))
  if (Number(amount) > 0) params.set('am', Number(amount).toFixed(2))
  params.set('cu', 'INR')
  if (note) params.set('tn', String(note).slice(0, 40))
  return `upi://pay?${params.toString()}`
}

function fmtDateWithDay(iso) {
  if (!iso) return ''
  const d = formatDDMMYYYY(iso)
  const day = formatDinTareekh(iso).split(',')[0]
  return day ? `${d} (${day})` : d
}

function fmtPlainNum(val, decimals = 2) {
  const n = Number(val)
  if (!Number.isFinite(n)) return (0).toFixed(decimals)
  const fixed = n.toFixed(decimals)
  const [intPart, decPart] = fixed.split('.')
  let formatted = intPart
  if (intPart.length > 3) {
    const last3 = intPart.slice(-3)
    const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
    formatted = `${rest},${last3}`
  }
  return decPart !== undefined ? `${formatted}.${decPart}` : formatted
}

export default function InvoicePrintModal({
  invoice,
  company,
  party,
  onClose,
  onRecordPayment,
  onEditInvoice,
  onRevokeInvoice,
  onDeleteInvoice,
  showToast
}) {
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [payAmount, setPayAmount] = useState('')
  const [payMode, setPayMode] = useState('Cash')
  const [showPayForm, setShowPayForm] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [sharingFile, setSharingFile] = useState(false)

  useEffect(() => {
    if (!confirmDelete) return undefined
    return pushBackHandler(() => {
      setConfirmDelete(false)
      return true
    })
  }, [confirmDelete])

  useEffect(() => {
    if (!showPayForm) return undefined
    return pushBackHandler(() => {
      setShowPayForm(false)
      return true
    })
  }, [showPayForm])

  const balance = Math.max(0, Math.round((Number(invoice?.grandTotal) || 0) - (Number(invoice?.paidAmount) || 0)))
  const isGst = invoice?.billType === 'gst'
  const hasExplicitBankKey = Boolean(invoice && Object.prototype.hasOwnProperty.call(invoice, 'bankDetails'))
  const effectiveBank = hasExplicitBankKey ? invoice.bankDetails : getDefaultBankAccount(company)
  const effectiveUpiId = effectiveBank?.upiId || ''
  const upiUri = effectiveUpiId
    ? buildUpiUri({
        upiId: effectiveUpiId,
        payeeName: effectiveBank?.bankHolder || company?.name,
        amount: balance > 0 ? balance : invoice?.grandTotal,
        note: `Bill ${invoice?.invoiceNo}`
      })
    : ''

  useEffect(() => {
    let active = true
    if (!upiUri) {
      setQrDataUrl('')
      return
    }
    QRCode.toDataURL(upiUri, { width: 160, margin: 1, errorCorrectionLevel: 'M' })
      .then((url) => {
        if (active) setQrDataUrl(url)
      })
      .catch(() => {
        if (active) setQrDataUrl('')
      })
    return () => {
      active = false
    }
  }, [upiUri])

  if (!invoice) return null

  const billGstin = invoice.partyGstin || party?.gstin || ''
  const billMobile = invoice.partyMobile || party?.mobile || ''
  const { placeOfDelivery, deliveryDate, shipToAddress, billAddress } = resolveInvoiceDelivery(invoice, party)
  const sellerState = getStateFromGstin(company?.gstin)
  const buyerState = getStateFromGstin(billGstin)
  const placeOfSupplyDisplay =
    placeOfDelivery || (buyerState ? `${buyerState.code}-${buyerState.name}` : sellerState ? `${sellerState.code}-${sellerState.name}` : '')
  const hsnSummary = isGst ? buildHsnSummary(invoice.items || []) : []
  const invoiceItems = Array.isArray(invoice.items) ? invoice.items : []

  const totalQty = invoiceItems.reduce((s, it) => s + (Number(it.qty) || 0), 0)
  const totalGstAmt = invoiceItems.reduce(
    (s, it) => s + (Number(it.gstAmount ?? (Number(it.cgst || 0) + Number(it.sgst || 0) + Number(it.igst || 0))) || 0),
    0
  )
  const totalLineAmt = invoiceItems.reduce(
    (s, it) => s + (Number(it.lineTotal ?? ((Number(it.taxableValue ?? it.rawAmount) || 0) + (Number(it.gstAmount) || 0))) || 0),
    0
  )

  const hsnTotals = hsnSummary.reduce(
    (acc, h) => ({
      taxable: acc.taxable + (Number(h.taxable) || 0),
      cgst: acc.cgst + (Number(h.cgst) || 0),
      sgst: acc.sgst + (Number(h.sgst) || 0),
      igst: acc.igst + (Number(h.igst) || 0),
      totalTax: acc.totalTax + (Number(h.totalTax) || 0)
    }),
    { taxable: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0 }
  )

  const freightAmt = Number(invoice.freight) || 0
  const loadingAmt = Number(invoice.loading) || 0
  const unloadingAmt = Number(invoice.unloading) || 0
  const extraCharges = freightAmt + loadingAmt + unloadingAmt
  const roundOffAmt = Number(invoice.roundOff) || 0
  const discountAmt = Number(invoice.discount) || 0
  const subTotalDisplay =
    invoice.grossTaxable !== undefined
      ? Number(invoice.grossTaxable) || 0
      : (Number(invoice.taxableValue) || 0) + discountAmt

  const hasBankDetails = Boolean(
    effectiveBank &&
      (effectiveBank.bankHolder ||
        effectiveBank.bankName ||
        effectiveBank.bankBranch ||
        effectiveBank.bankAccount ||
        effectiveBank.bankIfsc ||
        effectiveBank.upiId)
  )
  const bankNameWithBranch = [effectiveBank?.bankName, effectiveBank?.bankBranch].filter(Boolean).join(', ')

  const bankSummaryLines = hasBankDetails
    ? [
        '',
        '*Bank Details:*',
        ...(effectiveBank.bankHolder ? [`Holder: ${effectiveBank.bankHolder}`] : []),
        ...(effectiveBank.bankName ? [`Bank: ${effectiveBank.bankName}`] : []),
        ...(effectiveBank.bankBranch ? [`Branch: ${effectiveBank.bankBranch}`] : []),
        ...(effectiveBank.bankAccount ? [`A/C: ${effectiveBank.bankAccount}`] : []),
        ...(effectiveBank.bankIfsc ? [`IFSC: ${effectiveBank.bankIfsc}`] : []),
        ...(effectiveBank.upiId ? [`UPI: ${effectiveBank.upiId}`] : [])
      ]
    : []

  const summaryText = [
    `*${company?.name || 'GARUDA TradeOS'}*`,
    `${isGst ? 'TAX INVOICE' : 'ESTIMATE / KACCHA BILL'}: ${invoice.invoiceNo}`,
    `Date: ${formatDinTareekh(invoice.date)}`,
    ...(deliveryDate ? [`Delivery: ${formatDinTareekh(deliveryDate)}`] : []),
    ...(placeOfDelivery ? [`Place of Delivery: ${placeOfDelivery}`] : []),
    ...(shipToAddress && shipToAddress !== placeOfDelivery && shipToAddress !== billAddress ? [`Delivery Site: ${shipToAddress}`] : []),
    `Party: ${invoice.partyName}`,
    ...(billGstin ? [`GSTIN: ${billGstin}`] : []),
    ...(billAddress ? [`Address: ${billAddress}`] : []),
    ...(invoice.vehicleNo ? [`Vehicle: ${invoice.vehicleNo}`] : []),
    ...(invoice.poNo ? [`PO No: ${invoice.poNo}`] : []),
    ...(invoice.ewayBillNo ? [`E-Way Bill: ${invoice.ewayBillNo}`] : []),
    ...(invoice.lrNo ? [`LR No: ${invoice.lrNo}`] : []),
    '',
    ...invoiceItems.map(
      (it, i) => `${i + 1}. ${it.name} — ${it.qty} ${it.unit} × ${formatINR(it.rate, 2)} = ${formatINR(it.taxableValue ?? it.lineTotal)}`
    ),
    '',
    ...(isGst
      ? [
          `Taxable: ${formatINR(invoice.taxableValue, 2)}`,
          invoice.mode === 'inter'
            ? `IGST: ${formatINR(invoice.igst, 2)}`
            : `CGST: ${formatINR(invoice.cgst, 2)} | SGST: ${formatINR(invoice.sgst, 2)}`
        ]
      : []),
    ...(freightAmt > 0 ? [`Freight: ${formatINR(freightAmt)}`] : []),
    ...(loadingAmt > 0 ? [`Loading: ${formatINR(loadingAmt)}`] : []),
    ...(unloadingAmt > 0 ? [`Unloading: ${formatINR(unloadingAmt)}`] : []),
    ...(roundOffAmt !== 0 ? [`Round Off: ${formatINR(roundOffAmt, 2)}`] : []),
    `*Grand Total: ${formatINR(invoice.grandTotal)}*`,
    balance > 0 ? `Baki (Due): ${formatINR(balance)}` : `Paid: ${formatINR(invoice.paidAmount)}`,
    ...bankSummaryLines
  ]
    .filter((l) => l !== undefined && l !== null)
    .join('\n')

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(summaryText)
      showToast('Bill summary copy ho gaya', 'success')
    } catch {
      showToast('Copy nahi ho paya', 'error')
    }
  }

  const handleSharePdf = async () => {
    if (sharingFile) return
    setSharingFile(true)
    try {
      const base64Pdf = await generateInvoicePdfBase64({ invoice, company, party, qrDataUrl })
      const safeNo = sanitizeFileName(invoice.invoiceNo || 'Invoice')
      await saveAndShareBinaryFile({
        base64Data: base64Pdf,
        filename: `${safeNo}.pdf`,
        mimeType: 'application/pdf',
        title: `Bill ${invoice.invoiceNo}`,
        text: `${company?.name || 'GARUDA TradeOS'} — ${isGst ? 'Tax Invoice' : 'Bill'} ${invoice.invoiceNo} (${formatINR(invoice.grandTotal)})`
      })
      showToast('PDF bill ready for share', 'success')
    } catch (err) {
      if (!String(err?.message || '').toLowerCase().includes('cancel')) {
        showToast(err?.message || 'PDF share nahi ho paya', 'error')
      }
    } finally {
      setSharingFile(false)
    }
  }

  const handleShareImage = async () => {
    if (sharingFile) return
    setSharingFile(true)
    try {
      const base64Png = await generateInvoicePngBase64({ invoice, company, party, qrDataUrl })
      const safeNo = sanitizeFileName(invoice.invoiceNo || 'Invoice')
      await saveAndShareBinaryFile({
        base64Data: base64Png,
        filename: `${safeNo}.png`,
        mimeType: 'image/png',
        title: `Bill ${invoice.invoiceNo}`,
        text: `${company?.name || 'GARUDA TradeOS'} — ${invoice.invoiceNo} (${formatINR(invoice.grandTotal)})`
      })
      showToast('Image bill ready for share', 'success')
    } catch (err) {
      if (!String(err?.message || '').toLowerCase().includes('cancel')) {
        showToast(err?.message || 'Image share nahi ho paya', 'error')
      }
    } finally {
      setSharingFile(false)
    }
  }

  const handleWhatsApp = () => {
    const url = buildWhatsAppUrl(billMobile, summaryText)
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const handleNativeShare = async () => {
    await handleSharePdf()
  }

  const handleSavePayment = async () => {
    const amt = Number(payAmount)
    if (!amt || amt <= 0) {
      showToast('Sahi amount daalein', 'error')
      return
    }
    await onRecordPayment(invoice, amt, payMode)
    setPayAmount('')
    setShowPayForm(false)
  }

  const isInter = invoice.mode === 'inter'
  const showDistinctDeliveryLoc =
    Boolean(placeOfDelivery) &&
    placeOfDelivery.trim().toLowerCase() !== (shipToAddress || '').trim().toLowerCase()
  const chargeBreakdownParts = [
    freightAmt > 0 ? 'Freight' : '',
    loadingAmt > 0 ? 'Loading' : '',
    unloadingAmt > 0 ? 'Unloading' : ''
  ].filter(Boolean)
  const extraChargesLabel =
    chargeBreakdownParts.length === 1
      ? chargeBreakdownParts[0]
      : 'Freight & Handling'
  const placeOfSupplyClean = buyerState
    ? `${buyerState.code}-${buyerState.name}`
    : placeOfDelivery || (sellerState ? `${sellerState.code}-${sellerState.name}` : '')
  const shipIsSameAsBill =
    Boolean(shipToAddress) &&
    Boolean(billAddress) &&
    shipToAddress.trim().toLowerCase() === billAddress.trim().toLowerCase()

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet full" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head no-print">
          <div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>
              {isGst ? 'Pakka GST Invoice' : 'Kaccha Bill'} · {invoice.invoiceNo}
            </div>
            <div className="muted" style={{ fontSize: 11.5 }}>
              {formatDinTareekh(invoice.date)}
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {invoice.status === 'cancelled' && (
            <div className="card card-coral no-print" style={{ marginBottom: 10, padding: '8px 12px' }}>
              <div className="row-between">
                <span className="coral bold" style={{ fontSize: 12.5 }}>CANCELLED / REVOKED BILL</span>
                <span className="muted" style={{ fontSize: 11 }}>Stock restored · Commission reversed</span>
              </div>
              {invoice.cancelReason && (
                <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>Reason: {invoice.cancelReason}</div>
              )}
            </div>
          )}
          {/* Quick payment form */}
          {showPayForm && (
            <div className="card card-gold no-print" style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>
                Payment Received (Baki: {formatINR(balance)})
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Amount (₹)</label>
                  <input
                    className="input"
                    type="number"
                    inputMode="decimal"
                    placeholder={String(balance)}
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Mode</label>
                  <select className="select" value={payMode} onChange={(e) => setPayMode(e.target.value)}>
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="Bank">Bank Transfer</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
              </div>
              <div className="grid-2" style={{ marginTop: 10 }}>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowPayForm(false)}>
                  Cancel
                </button>
                <button type="button" className="btn btn-emerald btn-sm" onClick={handleSavePayment}>
                  <CheckCircle2 size={15} /> Save Payment
                </button>
              </div>
            </div>
          )}

          {/* Clean Executive White A4 Tax Invoice */}
          <div className="print-scroll-hint no-print">
            <span>A4 Executive Preview</span>
            <span>Swipe left/right to inspect →</span>
          </div>
          <div className="print-scroll-wrap">
            <div className="print-sheet">
              <div className="print-title-bar">
                <div style={{ fontSize: 8.5, color: '#64748B', fontWeight: 700, letterSpacing: '0.04em' }}>
                  {company?.shortCode || ''}
                </div>
                <div className="print-title">
                  {isGst ? 'Tax Invoice' : 'Estimate / Kaccha Bill'}
                </div>
                <div className="print-copy-tag">
                  {isGst ? 'Original for Recipient' : 'Non-GST Bill'}
                </div>
              </div>

              <div className="print-outer">
                {/* 1. Seller Header */}
                <div style={{ padding: '10px 12px 9px', borderBottom: '1.5px solid #1E293B', background: '#FFFFFF' }}>
                  <div style={{ fontSize: 16.5, fontWeight: 800, color: '#0F172A', lineHeight: 1.2, letterSpacing: '-0.01em' }}>
                    {company?.name || 'Company Name'}
                  </div>
                  {company?.address && (
                    <div style={{ fontSize: 9.5, color: '#475569', marginTop: 3, maxWidth: '88%' }}>
                      {company.address}
                    </div>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '3px 16px', marginTop: 6, fontSize: 9.3, color: '#334155' }}>
                    <div>
                      {company?.phone && (
                        <div>Phone: <b style={{ color: '#0F172A' }}>{company.phone}</b></div>
                      )}
                      {isGst && company?.gstin && (
                        <div>GSTIN: <b style={{ color: '#0F172A', letterSpacing: '0.02em' }}>{company.gstin}</b></div>
                      )}
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      {company?.email && (
                        <div>Email: <b style={{ color: '#0F172A' }}>{company.email}</b></div>
                      )}
                      {sellerState && (
                        <div>State: <b style={{ color: '#0F172A' }}>{sellerState.code}-{sellerState.name}</b></div>
                      )}
                    </div>
                  </div>
                </div>

                {/* 2. Bill To | Invoice Details */}
                <table>
                  <tbody>
                    <tr>
                      <td style={{ width: '52%', padding: 0, borderTop: 'none', borderLeft: 'none' }}>
                        <div className="print-sec-label">Bill To</div>
                        <div style={{ padding: '7px 9px', minHeight: 68 }}>
                          <div style={{ fontSize: 11.2, fontWeight: 800, color: '#0F172A' }}>
                            {invoice.partyName || 'Cash Customer'}
                          </div>
                          {billAddress && (
                            <div style={{ fontSize: 9.3, color: '#334155', marginTop: 2, lineHeight: 1.38 }}>
                              {billAddress}
                            </div>
                          )}
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 14px', marginTop: 4, fontSize: 9.1, color: '#334155' }}>
                            {billMobile && (
                              <span>Phone: <b style={{ color: '#0F172A' }}>{billMobile}</b></span>
                            )}
                            {buyerState && (
                              <span>State: <b style={{ color: '#0F172A' }}>{buyerState.code}-{buyerState.name}</b></span>
                            )}
                            {billGstin && (
                              <span>GSTIN: <b style={{ color: '#0F172A', letterSpacing: '0.02em' }}>{billGstin}</b></span>
                            )}
                          </div>
                        </div>
                      </td>
                      <td style={{ width: '48%', padding: 0, borderTop: 'none', borderRight: 'none' }}>
                        <div className="print-sec-label">Invoice Details</div>
                        <div style={{ padding: '7px 9px' }}>
                          <div className="print-kv">
                            <span className="k">Invoice No</span>
                            <span className="v" style={{ fontVariantNumeric: 'tabular-nums' }}>{invoice.invoiceNo}</span>
                            <span className="k">Date</span>
                            <span className="v">{fmtDateWithDay(invoice.date)}</span>
                            {placeOfSupplyClean && (
                              <>
                                <span className="k">Place of Supply</span>
                                <span className="v">{placeOfSupplyClean}</span>
                              </>
                            )}
                            {invoice.poNo && (
                              <>
                                <span className="k">PO No.</span>
                                <span className="v">{invoice.poNo}</span>
                              </>
                            )}
                            {invoice.ewayBillNo && (
                              <>
                                <span className="k">E-Way Bill</span>
                                <span className="v" style={{ fontVariantNumeric: 'tabular-nums' }}>{invoice.ewayBillNo}</span>
                              </>
                            )}
                            {invoice.lrNo && (
                              <>
                                <span className="k">LR / GR No.</span>
                                <span className="v">{invoice.lrNo}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>

                {/* 3. Ship To | Dispatch / Transport Details */}
                <table>
                  <tbody>
                    <tr>
                      <td style={{ width: '52%', padding: 0, borderTop: 'none', borderLeft: 'none' }}>
                        <div className="print-sec-label">
                          Ship To / Delivery Address
                        </div>
                        <div style={{ padding: '6px 9px', minHeight: 42, fontSize: 9.3, color: '#0F172A', lineHeight: 1.38 }}>
                          {shipToAddress ? (
                            <>
                              <div style={{ fontWeight: 700 }}>{shipToAddress}</div>
                              {shipIsSameAsBill && (
                                <div style={{ fontSize: 8.2, color: '#64748B', marginTop: 2 }}>(Same as billing address)</div>
                              )}
                            </>
                          ) : (
                            <span style={{ color: '#64748B' }}>—</span>
                          )}
                        </div>
                      </td>
                      <td style={{ width: '48%', padding: 0, borderTop: 'none', borderRight: 'none' }}>
                        <div className="print-sec-label">Dispatch Details</div>
                        <div style={{ padding: '6px 9px' }}>
                          <div className="print-kv">
                            <span className="k">Vehicle No.</span>
                            <span className="v">{invoice.vehicleNo || '—'}</span>
                            <span className="k">Delivery Date</span>
                            <span className="v">{deliveryDate ? fmtDateWithDay(deliveryDate) : '—'}</span>
                            {showDistinctDeliveryLoc && (
                              <>
                                <span className="k">Delivery Loc.</span>
                                <span className="v">{placeOfDelivery}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>

                {/* 4. Items Table */}
                <table style={{ marginTop: 0 }}>
                  <thead>
                    <tr>
                      <th style={{ width: isGst ? '5%' : '5%', borderLeft: 'none' }} className="c">#</th>
                      <th style={{ width: isGst ? '29%' : '47%' }}>Item Description</th>
                      {isGst && <th style={{ width: '11%' }} className="c">HSN/SAC</th>}
                      <th style={{ width: isGst ? '9%' : '10%' }} className="r">Qty</th>
                      <th style={{ width: isGst ? '7%' : '8%' }} className="c">Unit</th>
                      <th style={{ width: isGst ? '13%' : '15%' }} className="r">Rate (₹)</th>
                      {isGst && <th style={{ width: '12%' }} className="r">GST (₹)</th>}
                      <th style={{ width: isGst ? '14%' : '15%', borderRight: 'none' }} className="r">Amount (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="print-zebra">
                    {invoiceItems.map((it, idx) => {
                      const lineGstAmt = Number(it.gstAmount ?? (Number(it.cgst || 0) + Number(it.sgst || 0) + Number(it.igst || 0))) || 0
                      const lineAmt = Number(it.lineTotal ?? ((Number(it.taxableValue ?? it.rawAmount) || 0) + lineGstAmt)) || 0
                      return (
                        <tr key={idx}>
                          <td className="c" style={{ borderLeft: 'none', color: '#64748B' }}>{idx + 1}</td>
                          <td>
                            <div style={{ fontWeight: 700, color: '#0F172A' }}>{it.name}</div>
                            {it.category && <div style={{ fontSize: 8.3, color: '#64748B', marginTop: 1 }}>{it.category}</div>}
                          </td>
                          {isGst && <td className="c" style={{ fontSize: 9, color: '#334155', fontVariantNumeric: 'tabular-nums' }}>{it.hsn || '—'}</td>}
                          <td className="num" style={{ fontWeight: 600 }}>{it.qty}</td>
                          <td className="c" style={{ fontSize: 9, color: '#475569' }}>{it.unit}</td>
                          <td className="num">₹ {fmtPlainNum(it.rate, 2)}</td>
                          {isGst && (
                            <td className="num">
                              <div>₹ {fmtPlainNum(lineGstAmt, 2)}</div>
                              <div style={{ fontSize: 8, color: '#64748B' }}>({it.gstRate || 0}%)</div>
                            </td>
                          )}
                          <td className="num" style={{ borderRight: 'none', fontWeight: 700, color: '#0F172A' }}>
                            ₹ {fmtPlainNum(lineAmt, 2)}
                          </td>
                        </tr>
                      )
                    })}
                    <tr className="print-total-row">
                      <td style={{ borderLeft: 'none' }} />
                      <td>Total</td>
                      {isGst && <td />}
                      <td className="num">{Number(totalQty.toFixed(4))}</td>
                      <td />
                      <td />
                      {isGst && <td className="num">₹ {fmtPlainNum(totalGstAmt, 2)}</td>}
                      <td className="num" style={{ borderRight: 'none' }}>₹ {fmtPlainNum(totalLineAmt, 2)}</td>
                    </tr>
                  </tbody>
                </table>

                {/* 5. Tax Summary (left) | Totals (right) */}
                <table>
                  <tbody>
                    <tr>
                      <td style={{ width: '62%', padding: 0, borderLeft: 'none', borderTop: 'none', verticalAlign: 'top' }}>
                        {isGst && hsnSummary.length > 0 ? (
                          <div>
                            <div className="print-sec-label">HSN / Tax Summary</div>
                            <table className="print-hsn-tbl">
                              <colgroup>
                                {isInter ? (
                                  <>
                                    <col style={{ width: '17%' }} />
                                    <col style={{ width: '25%' }} />
                                    <col style={{ width: '11%' }} />
                                    <col style={{ width: '23%' }} />
                                    <col style={{ width: '24%' }} />
                                  </>
                                ) : (
                                  <>
                                    <col style={{ width: '14%' }} />
                                    <col style={{ width: '20%' }} />
                                    <col style={{ width: '7.5%' }} />
                                    <col style={{ width: '16%' }} />
                                    <col style={{ width: '7.5%' }} />
                                    <col style={{ width: '16%' }} />
                                    <col style={{ width: '19%' }} />
                                  </>
                                )}
                              </colgroup>
                              <thead>
                                <tr>
                                  <th rowSpan={2} style={{ borderLeft: 'none', fontSize: 7.8 }}>HSN/SAC</th>
                                  <th rowSpan={2} className="r" style={{ fontSize: 7.8 }}>Taxable (₹)</th>
                                  {isInter ? (
                                    <th colSpan={2} className="c" style={{ fontSize: 7.8 }}>IGST</th>
                                  ) : (
                                    <>
                                      <th colSpan={2} className="c" style={{ fontSize: 7.8 }}>CGST</th>
                                      <th colSpan={2} className="c" style={{ fontSize: 7.8 }}>SGST</th>
                                    </>
                                  )}
                                  <th rowSpan={2} className="r" style={{ borderRight: 'none', fontSize: 7.8 }}>Tax (₹)</th>
                                </tr>
                                <tr>
                                  {isInter ? (
                                    <>
                                      <th className="r" style={{ fontSize: 7.4 }}>%</th>
                                      <th className="r" style={{ fontSize: 7.4 }}>Amt</th>
                                    </>
                                  ) : (
                                    <>
                                      <th className="r" style={{ fontSize: 7.4 }}>%</th>
                                      <th className="r" style={{ fontSize: 7.4 }}>Amt</th>
                                      <th className="r" style={{ fontSize: 7.4 }}>%</th>
                                      <th className="r" style={{ fontSize: 7.4 }}>Amt</th>
                                    </>
                                  )}
                                </tr>
                              </thead>
                              <tbody>
                                {hsnSummary.map((h) => (
                                  <tr key={`${h.hsn}_${h.gstRate}`}>
                                    <td style={{ borderLeft: 'none', fontSize: 8.1, fontVariantNumeric: 'tabular-nums' }}>{h.hsn}</td>
                                    <td className="num" style={{ fontSize: 8.1 }}>{fmtPlainNum(h.taxable, 2)}</td>
                                    {isInter ? (
                                      <>
                                        <td className="num" style={{ fontSize: 8.0 }}>{Number(h.gstRate).toFixed(1)}</td>
                                        <td className="num" style={{ fontSize: 8.1 }}>{fmtPlainNum(h.igst, 2)}</td>
                                      </>
                                    ) : (
                                      <>
                                        <td className="num" style={{ fontSize: 7.8 }}>{(Number(h.gstRate) / 2).toFixed(1)}</td>
                                        <td className="num" style={{ fontSize: 8.0 }}>{fmtPlainNum(h.cgst, 2)}</td>
                                        <td className="num" style={{ fontSize: 7.8 }}>{(Number(h.gstRate) / 2).toFixed(1)}</td>
                                        <td className="num" style={{ fontSize: 8.0 }}>{fmtPlainNum(h.sgst, 2)}</td>
                                      </>
                                    )}
                                    <td className="num" style={{ borderRight: 'none', fontSize: 8.1, fontWeight: 600 }}>
                                      {fmtPlainNum(h.totalTax, 2)}
                                    </td>
                                  </tr>
                                ))}
                                <tr className="print-total-row">
                                  <td style={{ borderLeft: 'none', fontSize: 8.0 }}>TOTAL</td>
                                  <td className="num" style={{ fontSize: 8.0 }}>{fmtPlainNum(hsnTotals.taxable, 2)}</td>
                                  {isInter ? (
                                    <>
                                      <td />
                                      <td className="num" style={{ fontSize: 8.0 }}>{fmtPlainNum(hsnTotals.igst, 2)}</td>
                                    </>
                                  ) : (
                                    <>
                                      <td />
                                      <td className="num" style={{ fontSize: 7.9 }}>{fmtPlainNum(hsnTotals.cgst, 2)}</td>
                                      <td />
                                      <td className="num" style={{ fontSize: 7.9 }}>{fmtPlainNum(hsnTotals.sgst, 2)}</td>
                                    </>
                                  )}
                                  <td className="num" style={{ borderRight: 'none', fontSize: 8.0 }}>
                                    {fmtPlainNum(hsnTotals.totalTax, 2)}
                                  </td>
                                </tr>
                              </tbody>
                            </table>
                          </div>
                        ) : (
                          <div style={{ padding: '8px 9px', fontSize: 9.3, color: '#475569' }}>
                            {invoice.notes ? (
                              <>
                                <b style={{ color: '#0F172A' }}>Note:</b> {invoice.notes}
                              </>
                            ) : (
                              <span>Estimate / Non-GST Bill</span>
                            )}
                          </div>
                        )}
                        {isGst && invoice.notes && (
                          <div style={{ padding: '6px 9px', fontSize: 8.8, color: '#334155', borderTop: '1px solid #E2E8F0' }}>
                            <b style={{ color: '#0F172A' }}>Note:</b> {invoice.notes}
                          </div>
                        )}
                      </td>

                      <td style={{ width: '38%', padding: 0, borderRight: 'none', borderTop: 'none', verticalAlign: 'top' }}>
                        <table className="print-totals-tbl">
                          <tbody>
                            {discountAmt > 0 ? (
                              <>
                                <tr>
                                  <td>Sub Total</td>
                                  <td className="num">{formatINR(subTotalDisplay, 2)}</td>
                                </tr>
                                <tr>
                                  <td>Discount</td>
                                  <td className="num" style={{ color: '#B91C1C' }}>-{formatINR(discountAmt, 2)}</td>
                                </tr>
                                {isGst && (
                                  <>
                                    <tr>
                                      <td>Taxable Value</td>
                                      <td className="num">{formatINR(invoice.taxableValue || 0, 2)}</td>
                                    </tr>
                                    <tr>
                                      <td>GST Total</td>
                                      <td className="num">{formatINR(totalGstAmt, 2)}</td>
                                    </tr>
                                  </>
                                )}
                              </>
                            ) : isGst ? (
                              <>
                                <tr>
                                  <td>Taxable Value</td>
                                  <td className="num">{formatINR(invoice.taxableValue || 0, 2)}</td>
                                </tr>
                                <tr>
                                  <td>GST Total</td>
                                  <td className="num">{formatINR(totalGstAmt, 2)}</td>
                                </tr>
                              </>
                            ) : (
                              <tr>
                                <td>Sub Total</td>
                                <td className="num">{formatINR(totalLineAmt, 2)}</td>
                              </tr>
                            )}
                            {extraCharges > 0 && (
                              <tr>
                                <td>{extraChargesLabel}</td>
                                <td className="num">{formatINR(extraCharges, 2)}</td>
                              </tr>
                            )}
                            {(isGst || roundOffAmt !== 0) && (
                              <tr>
                                <td>Round Off</td>
                                <td className="num">{formatINR(roundOffAmt, 2)}</td>
                              </tr>
                            )}
                            <tr className="print-grand-row">
                              <td>Grand Total</td>
                              <td className="num">{formatINR(invoice.grandTotal, 2)}</td>
                            </tr>
                            <tr>
                              <td>Received</td>
                              <td className="num" style={{ color: '#15803D', fontWeight: 600 }}>
                                {formatINR(invoice.paidAmount || 0, 2)}
                              </td>
                            </tr>
                            <tr>
                              <td style={{ borderBottom: 'none', fontWeight: 700, color: '#0F172A' }}>Balance Due</td>
                              <td
                                className="num"
                                style={{
                                  borderBottom: 'none',
                                  fontWeight: 800,
                                  color: balance > 0 ? '#B91C1C' : '#15803D'
                                }}
                              >
                                {formatINR(balance, 2)}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  </tbody>
                </table>

                {/* 5b. Amount in Words full-width band */}
                <div className="print-words-band">
                  <div style={{ fontSize: 8.2, fontWeight: 800, color: '#64748B', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Amount In Words
                  </div>
                  <div style={{ fontSize: 9.8, fontWeight: 700, color: '#0F172A', marginTop: 2 }}>
                    {amountInWordsINR(invoice.grandTotal)}
                  </div>
                </div>

                {/* 6. Terms And Conditions */}
                <div className="print-sec-label" style={{ borderTop: '1px solid #CBD5E1' }}>
                  Terms &amp; Conditions
                </div>
                <div style={{ padding: '6px 9px', fontSize: 9.1, color: '#334155', borderBottom: '1px solid #CBD5E1', minHeight: 26, lineHeight: 1.4 }}>
                  {company?.terms || 'Thank you for doing business with us.'}
                </div>

                {/* 7. Bank Details (QR + aligned KV) | Authorized Signatory */}
                <table>
                  <tbody>
                    <tr>
                      <td style={{ width: '56%', padding: 0, borderLeft: 'none', borderBottom: 'none', borderTop: 'none' }}>
                        <div className="print-sec-label">Bank Details</div>
                        <div style={{ padding: '8px 9px', minHeight: 92 }}>
                          {hasBankDetails ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                              {qrDataUrl && (
                                <div style={{ flexShrink: 0, textAlign: 'center', padding: 3, border: '1px solid #CBD5E1', borderRadius: 4, background: '#FFFFFF' }}>
                                  <img
                                    src={qrDataUrl}
                                    alt="UPI QR"
                                    style={{ width: 66, height: 66, display: 'block' }}
                                  />
                                  <div style={{ fontSize: 7.2, fontWeight: 800, color: '#0F172A', marginTop: 2, letterSpacing: '0.06em' }}>
                                    SCAN UPI
                                  </div>
                                </div>
                              )}
                              <div className="print-kv" style={{ gridTemplateColumns: '68px 1fr', fontSize: 9 }}>
                                {bankNameWithBranch && (
                                  <>
                                    <span className="k">Bank</span>
                                    <span className="v">{bankNameWithBranch}</span>
                                  </>
                                )}
                                {effectiveBank.bankAccount && (
                                  <>
                                    <span className="k">A/C No.</span>
                                    <span className="v" style={{ fontVariantNumeric: 'tabular-nums' }}>{effectiveBank.bankAccount}</span>
                                  </>
                                )}
                                {effectiveBank.bankIfsc && (
                                  <>
                                    <span className="k">IFSC</span>
                                    <span className="v" style={{ fontVariantNumeric: 'tabular-nums' }}>{effectiveBank.bankIfsc}</span>
                                  </>
                                )}
                                {effectiveBank.bankHolder && (
                                  <>
                                    <span className="k">Holder</span>
                                    <span className="v">{effectiveBank.bankHolder}</span>
                                  </>
                                )}
                                {effectiveBank.upiId && (
                                  <>
                                    <span className="k">UPI ID</span>
                                    <span className="v">{effectiveBank.upiId}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div style={{ fontSize: 9.2, color: '#64748B' }}>
                              {hasExplicitBankKey ? 'Hidden on invoice' : 'Settings mein bank details add karein'}
                            </div>
                          )}
                        </div>
                      </td>
                      <td style={{ width: '44%', padding: 0, borderRight: 'none', borderBottom: 'none', borderTop: 'none', verticalAlign: 'stretch' }}>
                        <div className="print-sec-label" style={{ textAlign: 'right' }}>
                          For {company?.name || company?.shortName || 'Company'}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center', minHeight: 92, padding: '8px 12px' }}>
                          <div className="print-sign-line" />
                          <div style={{ fontSize: 9.4, fontWeight: 700, color: '#0F172A' }}>
                            Authorized Signatory
                          </div>
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div style={{ textAlign: 'center', fontSize: 7.8, color: '#94A3B8', marginTop: 6, letterSpacing: '0.03em' }}>
                This is a computer-generated invoice.
              </div>
            </div>
          </div>
        </div>

        <div className="modal-foot no-print">
          <div className="grid-2" style={{ marginBottom: 8 }}>
            <button type="button" className="btn btn-gold" onClick={handleSharePdf} disabled={sharingFile}>
              <FileText size={16} /> {sharingFile ? 'Preparing...' : 'Share PDF Bill'}
            </button>
            <button type="button" className="btn btn-surface" onClick={handleShareImage} disabled={sharingFile}>
              <ImageIcon size={16} /> Share Image
            </button>
          </div>
          <div className="grid-3">
            <button type="button" className="btn btn-outline btn-sm" onClick={handleCopy}>
              <Copy size={14} /> Copy Text
            </button>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
              <Printer size={14} /> Print
            </button>
            <button
              type="button"
              className="btn btn-emerald btn-sm"
              disabled={balance <= 0 || invoice.status === 'cancelled'}
              onClick={() => {
                setPayAmount(String(balance))
                setShowPayForm((v) => !v)
              }}
            >
              <Wallet size={14} /> {balance > 0 ? 'Add Pay' : 'Paid'}
            </button>
          </div>
          {(onEditInvoice || onRevokeInvoice || onDeleteInvoice) && (
            <div className="grid-3" style={{ marginTop: 8 }}>
              {onEditInvoice && (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => onEditInvoice(invoice)}>
                  <Edit3 size={13} /> Edit
                </button>
              )}
              {onRevokeInvoice && (
                <button
                  type="button"
                  className={`btn btn-sm ${invoice.status === 'cancelled' ? 'btn-emerald' : 'btn-outline'}`}
                  style={invoice.status === 'cancelled' ? undefined : { color: '#FDE68A', borderColor: 'rgba(245,158,11,0.45)' }}
                  onClick={() => onRevokeInvoice(invoice.id)}
                >
                  {invoice.status === 'cancelled' ? <><RotateCcw size={13} /> Restore</> : <><Ban size={13} /> Revoke</>}
                </button>
              )}
              {onDeleteInvoice && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  style={{ color: '#F87171', borderColor: 'rgba(239,68,68,0.45)' }}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 size={13} /> Delete
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {confirmDelete && (
        <div className="modal-backdrop" onClick={() => setConfirmDelete(false)} style={{ zIndex: 110 }}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="coral bold">Delete Bill Confirmation</div>
            </div>
            <div className="modal-body" style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--text-2)' }}>
              Kya aap bill <b>{invoice.invoiceNo}</b> delete karna chahte hain?
              <br /><br />
              {invoice.status === 'cancelled'
                ? 'Yeh bill pehle se CANCELLED hai — stock dubara restore nahi hoga (double-restore guard active).'
                : 'Bill delete hone par stock wapas restore hoga aur baaki auto-numbered bills re-sequence honge.'}
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setConfirmDelete(false)}>Cancel</button>
              <button
                type="button"
                className="btn btn-coral"
                onClick={async () => {
                  setConfirmDelete(false)
                  await onDeleteInvoice(invoice)
                }}
              >
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
