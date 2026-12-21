import React from 'react'
import {
  inr,
  inrFull,
  amountInWords,
  summarizeTaxesByHsn,
  gstStateLabel,
  formatInvoiceDate
} from '../../lib/money'
import { QrImg, CancelledStamp } from './shared'

export default function PremiumTemplate({ invoice, company = {}, customer = {} }) {
  const t = invoice.totals || {}
  const isKaccha = invoice.billType === 'kaccha'
  const tr = invoice.transport || {}
  const comp = company || {}
  const cust = customer || {}
  const items = invoice.items || []

  const compState = gstStateLabel(comp.gstin, comp.state)
  const custState = gstStateLabel(cust.gstin, cust.state)
  const placeOfSupply = cust.placeOfSupply || custState || compState || '—'
  const invDate = formatInvoiceDate(invoice.date || new Date().toISOString().slice(0, 10))
  const deliveryDate = formatInvoiceDate(tr.deliveryDate || invoice.date || new Date().toISOString().slice(0, 10))
  const shipAddress = tr.site || cust.shippingAddress || cust.address || '—'
  const deliveryLoc = tr.site || cust.city || cust.address || '—'

  // Canonical line-level computations
  const defaultGstRate = isKaccha ? 0 : Number(t.gstRate ?? comp.gstRate ?? 18)
  const computedLines = items.map((l) => {
    const qty = Number(l.qty) || 0
    const rate = Number(l.unitRate ?? l.rate) || 0
    const itemGstRate = isKaccha ? 0 : Number(l.gstRate ?? defaultGstRate)
    const taxable = l.taxableAmount !== undefined
      ? Number(l.taxableAmount)
      : (l.amount !== undefined ? Number(l.amount) : Math.round(qty * rate * 100) / 100)
    const lineGst = isKaccha
      ? 0
      : (l.gst !== undefined ? Number(l.gst) : Math.round(taxable * (itemGstRate / 100) * 100) / 100)
    const lineTotal = l.totalAmount !== undefined
      ? Number(l.totalAmount)
      : Math.round((taxable + lineGst) * 100) / 100
    return { ...l, qty, rate, itemGstRate, taxable, lineGst, lineTotal }
  })

  const totalQty = Math.round(computedLines.reduce((s, l) => s + l.qty, 0) * 10000) / 10000
  const totalItemsGst = Math.round(computedLines.reduce((s, l) => s + l.lineGst, 0) * 100) / 100
  const totalItemsAmt = Math.round(computedLines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100

  const mode = t.mode || invoice.mode || 'intra'
  const taxSummary = summarizeTaxesByHsn(computedLines, invoice.billType || 'gst', mode, defaultGstRate)

  const grandTotal = Number(t.grandTotal ?? totalItemsAmt)
  const rawGrandTotal = Number(t.rawGrandTotal ?? grandTotal)
  const discount = Number(t.discount || 0)
  const freight = Number(t.freight || 0)
  const loading = Number(t.loading || 0)
  const unloading = Number(t.unloading || 0)
  const subTotal = Math.round((rawGrandTotal - freight - loading - unloading + discount) * 100) / 100
  const roundOff = Math.round((grandTotal - rawGrandTotal) * 100) / 100
  const received = Number(invoice.paidAmount || 0)
  const balance = Math.max(0, Math.round((grandTotal - received) * 100) / 100)

  return (
    <div className="tp tp-premium tp-taxinv-root">
      <CancelledStamp status={invoice.status} />

      {/* Centered Header */}
      <div className="tp-taxinv-title">
        {isKaccha ? 'Non-GST Bill' : 'Tax Invoice'}
      </div>

      {/* Main Outer Box */}
      <div className="tp-taxinv-box">
        {/* 1. Top Boxed Seller Block */}
        <div className="tp-taxinv-seller">
          <div className="tp-taxinv-company">{comp.name || 'Company Name'}</div>
          {comp.address && <div className="tp-taxinv-addr">{comp.address}</div>}
          <div className="tp-taxinv-seller-grid">
            <div>
              {comp.phone && <div>Phone: <strong>{comp.phone}</strong></div>}
              {!isKaccha && comp.gstin && <div>GSTIN: <strong>{comp.gstin}</strong></div>}
            </div>
            <div>
              {comp.email && <div>Email: <strong>{comp.email}</strong></div>}
              {!isKaccha && compState && <div>State: <strong>{compState}</strong></div>}
            </div>
          </div>
        </div>

        {/* 2. Bill To | Invoice Details */}
        <div className="tp-taxinv-2col tp-taxinv-row-border">
          <div className="tp-taxinv-col tp-taxinv-col-left">
            <div className="tp-taxinv-sec-hdr">Bill To:</div>
            <div className="tp-taxinv-sec-body">
              <div className="tp-taxinv-bold">{invoice.customerName || cust.name || 'Cash Customer'}</div>
              {cust.address && <div className="tp-taxinv-addr">{cust.address}</div>}
              <div className="tp-taxinv-billto-meta">
                {!isKaccha && custState && (
                  <span>State: <strong>{custState}</strong></span>
                )}
                {!isKaccha && cust.gstin ? (
                  <span>GSTIN Number: <strong>{cust.gstin}</strong></span>
                ) : (
                  cust.mobile ? <span>Mobile: <strong>{cust.mobile}</strong></span> : null
                )}
              </div>
            </div>
          </div>

          <div className="tp-taxinv-col">
            <div className="tp-taxinv-sec-hdr">Invoice Details:</div>
            <div className="tp-taxinv-sec-body">
              <div>No: <strong>{invoice.invoiceNo}</strong></div>
              <div>Date: <strong>{invDate}</strong></div>
              {!isKaccha && <div>Place of Supply: <strong>{placeOfSupply}</strong></div>}
            </div>
          </div>
        </div>

        {/* 3. Ship To | Transportation Details */}
        <div className="tp-taxinv-2col tp-taxinv-row-border">
          <div className="tp-taxinv-col tp-taxinv-col-left">
            <div className="tp-taxinv-sec-hdr">Ship To:</div>
            <div className="tp-taxinv-sec-body">
              <div>{shipAddress}</div>
            </div>
          </div>

          <div className="tp-taxinv-col">
            <div className="tp-taxinv-sec-hdr">Transportation Details:</div>
            <div className="tp-taxinv-transport-split">
              <div className="tp-taxinv-sec-body tp-taxinv-col-left">
                <div>Vehicle Number: <strong>{tr.vehicleNo || '—'}</strong></div>
                <div>Delivery location: <strong>{deliveryLoc}</strong></div>
                {tr.driverName && (
                  <div>Driver: <strong>{tr.driverName}{tr.driverMobile ? ` (${tr.driverMobile})` : ''}</strong></div>
                )}
                {tr.lrNo && <div>LR / E-Way: <strong>{tr.lrNo}</strong></div>}
              </div>
              <div className="tp-taxinv-sec-body">
                <div>Delivery Date: <strong>{deliveryDate}</strong></div>
              </div>
            </div>
          </div>
        </div>

        {/* 4. Itemized Table */}
        <div className="tp-taxinv-scroll-x">
          <table className="tp-taxinv-table tp-taxinv-items">
            <thead>
              <tr>
                <th className="c-center">#</th>
                <th>Item Name</th>
                <th>HSN/ SAC</th>
                <th className="c-right">Quantity</th>
                <th className="c-center">Unit</th>
                <th className="c-right">Price/ Unit (₹)</th>
                <th className="c-right">GST(₹)</th>
                <th className="c-right">Amount(₹)</th>
              </tr>
            </thead>
            <tbody>
              {computedLines.map((l, idx) => (
                <tr key={idx}>
                  <td className="c-center">{idx + 1}</td>
                  <td>
                    <div className="tp-taxinv-bold">{l.name || '—'}</div>
                    {l.notes && <div className="tp-taxinv-note">{l.notes}</div>}
                  </td>
                  <td>{isKaccha ? '—' : (l.hsn || '—')}</td>
                  <td className="c-right">{l.qty}</td>
                  <td className="c-center">{l.unit || '—'}</td>
                  <td className="c-right">{inrFull(l.rate)}</td>
                  <td className="c-right">
                    <div>{inrFull(l.lineGst)}</div>
                    <div className="tp-taxinv-subpct">({l.itemGstRate.toFixed(1)}%)</div>
                  </td>
                  <td className="c-right tp-taxinv-bold">{inrFull(l.lineTotal)}</td>
                </tr>
              ))}
              <tr className="tp-taxinv-total-row">
                <td />
                <td className="tp-taxinv-bold">Total</td>
                <td />
                <td className="c-right tp-taxinv-bold">{totalQty}</td>
                <td />
                <td />
                <td className="c-right tp-taxinv-bold">{inrFull(totalItemsGst)}</td>
                <td className="c-right tp-taxinv-bold">{inrFull(totalItemsAmt)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* 5. Bottom 2-Column Split: Tax Summary (Left) | Totals & Words (Right) */}
        <div className="tp-taxinv-bottom-split tp-taxinv-row-border">
          <div className="tp-taxinv-tax-pane tp-taxinv-col-left">
            <div className="tp-taxinv-sec-hdr-plain">Tax Summary:</div>
            <div className="tp-taxinv-scroll-x">
              <table className="tp-taxinv-table tp-taxinv-tax-tbl">
                <thead>
                  {taxSummary.inter ? (
                    <>
                      <tr>
                        <th rowSpan={2}>HSN/ SAC</th>
                        <th rowSpan={2} className="c-right">Taxable Amount (₹)</th>
                        <th colSpan={2} className="c-center">IGST</th>
                        <th rowSpan={2} className="c-right">Total Tax(₹)</th>
                      </tr>
                      <tr>
                        <th className="c-right">Rate (%)</th>
                        <th className="c-right">Amt (₹)</th>
                      </tr>
                    </>
                  ) : (
                    <>
                      <tr>
                        <th rowSpan={2}>HSN/ SAC</th>
                        <th rowSpan={2} className="c-right">Taxable Amount (₹)</th>
                        <th colSpan={2} className="c-center">CGST</th>
                        <th colSpan={2} className="c-center">SGST</th>
                        <th rowSpan={2} className="c-right">Total Tax(₹)</th>
                      </tr>
                      <tr>
                        <th className="c-right">Rate (%)</th>
                        <th className="c-right">Amt (₹)</th>
                        <th className="c-right">Rate (%)</th>
                        <th className="c-right">Amt (₹)</th>
                      </tr>
                    </>
                  )}
                </thead>
                <tbody>
                  {taxSummary.rows.map((r, idx) => (
                    <tr key={idx}>
                      <td>{isKaccha ? '—' : r.hsn}</td>
                      <td className="c-right">{inr(r.taxableAmount)}</td>
                      {taxSummary.inter ? (
                        <>
                          <td className="c-right">{r.gstRate.toFixed(1)}</td>
                          <td className="c-right">{inr(r.igst)}</td>
                        </>
                      ) : (
                        <>
                          <td className="c-right">{r.halfRate.toFixed(1)}</td>
                          <td className="c-right">{inr(r.cgst)}</td>
                          <td className="c-right">{r.halfRate.toFixed(1)}</td>
                          <td className="c-right">{inr(r.sgst)}</td>
                        </>
                      )}
                      <td className="c-right">{inr(r.totalTax)}</td>
                    </tr>
                  ))}
                  <tr className="tp-taxinv-total-row">
                    <td className="c-center tp-taxinv-bold">TOTAL</td>
                    <td className="c-right tp-taxinv-bold">{inr(taxSummary.totals.taxableAmount)}</td>
                    {taxSummary.inter ? (
                      <>
                        <td />
                        <td className="c-right tp-taxinv-bold">{inr(taxSummary.totals.igst)}</td>
                      </>
                    ) : (
                      <>
                        <td />
                        <td className="c-right tp-taxinv-bold">{inr(taxSummary.totals.cgst)}</td>
                        <td />
                        <td className="c-right tp-taxinv-bold">{inr(taxSummary.totals.sgst)}</td>
                      </>
                    )}
                    <td className="c-right tp-taxinv-bold">{inr(taxSummary.totals.totalTax)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="tp-taxinv-totals-pane">
            <div className="tp-taxinv-kv">
              <span>Sub Total</span>
              <span>:</span>
              <span className="c-right">{inrFull(subTotal)}</span>
            </div>
            {t.discount > 0 && (
              <div className="tp-taxinv-kv">
                <span>Discount</span>
                <span>:</span>
                <span className="c-right">- {inrFull(t.discount)}</span>
              </div>
            )}
            {t.freight > 0 && (
              <div className="tp-taxinv-kv">
                <span>Freight</span>
                <span>:</span>
                <span className="c-right">{inrFull(t.freight)}</span>
              </div>
            )}
            {t.loading > 0 && (
              <div className="tp-taxinv-kv">
                <span>Loading</span>
                <span>:</span>
                <span className="c-right">{inrFull(t.loading)}</span>
              </div>
            )}
            {t.unloading > 0 && (
              <div className="tp-taxinv-kv">
                <span>Unloading</span>
                <span>:</span>
                <span className="c-right">{inrFull(t.unloading)}</span>
              </div>
            )}
            <div className="tp-taxinv-kv">
              <span>Round off</span>
              <span>:</span>
              <span className="c-right">
                {roundOff < 0 ? `- ${inrFull(Math.abs(roundOff))}` : inrFull(roundOff)}
              </span>
            </div>
            <div className="tp-taxinv-kv tp-taxinv-grand-row">
              <span>Total</span>
              <span>:</span>
              <span className="c-right">{inrFull(grandTotal)}</span>
            </div>
            <div className="tp-taxinv-sec-hdr tp-taxinv-words-hdr">Invoice Amount In Words :</div>
            <div className="tp-taxinv-words-body">{amountInWords(grandTotal)}</div>
            <div className="tp-taxinv-kv tp-taxinv-rec-row">
              <span>Received</span>
              <span>:</span>
              <span className="c-right">{inrFull(received)}</span>
            </div>
            <div className="tp-taxinv-kv">
              <span>Balance</span>
              <span>:</span>
              <span className="c-right">{inrFull(balance)}</span>
            </div>
          </div>
        </div>

        {/* 6. Terms And Conditions */}
        <div className="tp-taxinv-row-border">
          <div className="tp-taxinv-sec-hdr">Terms And Conditions:</div>
          <div className="tp-taxinv-sec-body">
            {comp.terms || 'Thank you for doing business with us.'}
          </div>
        </div>

        {/* 7. Footer: Bank Details | For Company Authorized Signatory */}
        <div className="tp-taxinv-2col tp-taxinv-row-border">
          <div className="tp-taxinv-col tp-taxinv-col-left">
            <div className="tp-taxinv-sec-hdr">Bank Details:</div>
            <div className="tp-taxinv-bank-body">
              {comp.upiId && (
                <div className="tp-taxinv-qr-col">
                  <div className="tp-taxinv-qr-wrap">
                    <QrImg company={comp} amount={grandTotal} note={`INV-${invoice.invoiceNo}`} />
                  </div>
                  <div className="tp-taxinv-upi-badge">
                    <span className="upi-tag">UPI</span>
                    <span className="pay-tag">CLICK TO PAY</span>
                  </div>
                </div>
              )}
              <div className="tp-taxinv-bank-lines">
                {comp.bankName && <div>Name: <strong>{comp.bankName}</strong></div>}
                {comp.bankAccount && <div>Account No.: <strong>{comp.bankAccount}</strong></div>}
                {comp.bankIfsc && <div>IFSC code: <strong>{comp.bankIfsc}</strong></div>}
                {comp.bankHolder && <div>Account Holder&apos;s Name: <strong>{comp.bankHolder}</strong></div>}
                {!comp.bankName && !comp.bankAccount && !comp.bankIfsc && !comp.bankHolder && !comp.upiId && (
                  <div style={{ color: '#6b7280' }}>Bank / UPI details not configured</div>
                )}
              </div>
            </div>
          </div>

          <div className="tp-taxinv-col tp-taxinv-sign-col">
            <div className="tp-taxinv-sec-hdr">For {comp.name || 'Company'}:</div>
            <div className="tp-taxinv-sign-body">
              <div className="tp-taxinv-sign-space" />
              <div className="tp-taxinv-sign-label">Authorized Signatory</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
