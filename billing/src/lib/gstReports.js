import { gstTypeFor } from './gst.js'

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100

export function filterByPeriod(rows, period) {
  if (!period || period === 'all') return rows || []
  return (rows || []).filter((r) => String(r.date || '').slice(0, 7) === period)
}

export function availableMonths(invoices = [], stockTransactions = []) {
  const set = new Set()
  for (const inv of invoices) {
    const m = String(inv.date || '').slice(0, 7)
    if (/^\d{4}-\d{2}$/.test(m)) set.add(m)
  }
  for (const tx of stockTransactions) {
    const m = String(tx.date || '').slice(0, 7)
    if (/^\d{4}-\d{2}$/.test(m)) set.add(m)
  }
  return Array.from(set).sort().reverse()
}

export function computeGstr1(invoices = [], company = {}, customersById = {}, period = 'all') {
  const scoped = filterByPeriod(invoices, period).filter(
    (i) => i && i.status !== 'cancelled' && i.billType !== 'kaccha' && i.direction !== 'purchase'
  )

  const b2b = []
  const b2cl = [] // B2C Large: unregistered inter-state > 2,50,000
  const b2cs = [] // B2C Small: all other unregistered
  const hsnMap = new Map()

  let taxable = 0
  let cgst = 0
  let sgst = 0
  let igst = 0
  let grandTotal = 0

  for (const inv of scoped) {
    const t = inv.totals || {}
    const cust = customersById[inv.customerId] || {}
    const custGstin = String(inv.customerGstin || cust.gstin || '').trim().toUpperCase()
    const invTaxable = round2(t.taxable || 0)
    const invCgst = round2(t.cgst || 0)
    const invSgst = round2(t.sgst || 0)
    const invIgst = round2(t.igst || 0)
    const invTotal = round2(t.grandTotal || 0)
    const mode = t.mode || gstTypeFor(company?.gstin, custGstin)

    const entry = {
      id: inv.id,
      invoiceNo: inv.invoiceNo,
      date: inv.date,
      customerName: inv.customerName || cust.name || 'Customer',
      customerGstin: custGstin,
      mode,
      taxable: invTaxable,
      cgst: invCgst,
      sgst: invSgst,
      igst: invIgst,
      totalTax: round2(invCgst + invSgst + invIgst),
      grandTotal: invTotal
    }

    if (custGstin && custGstin.length >= 15) {
      b2b.push(entry)
    } else if (mode === 'inter' && invTotal > 250000) {
      b2cl.push(entry)
    } else {
      b2cs.push(entry)
    }

    taxable = round2(taxable + invTaxable)
    cgst = round2(cgst + invCgst)
    sgst = round2(sgst + invSgst)
    igst = round2(igst + invIgst)
    grandTotal = round2(grandTotal + invTotal)

    for (const line of inv.items || []) {
      const hsn = String(line.hsn || 'UNSPECIFIED').trim() || 'UNSPECIFIED'
      const unit = String(line.unit || 'bag')
      const key = hsn + '|' + unit
      if (!hsnMap.has(key)) {
        hsnMap.set(key, {
          hsn,
          description: line.name || '',
          unit,
          qty: 0,
          taxable: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          totalTax: 0,
          totalValue: 0
        })
      }
      const h = hsnMap.get(key)
      const lineTaxable = round2(line.taxableAmount ?? line.amount ?? (Number(line.qty || 0) * Number(line.rate || 0)))
      const lineCgst = round2(line.cgst || 0)
      const lineSgst = round2(line.sgst || 0)
      const lineIgst = round2(line.igst || 0)
      const lineTax = round2(lineCgst + lineSgst + lineIgst || line.gst || 0)
      h.qty = round2(h.qty + Number(line.qty || 0))
      h.taxable = round2(h.taxable + lineTaxable)
      h.cgst = round2(h.cgst + lineCgst)
      h.sgst = round2(h.sgst + lineSgst)
      h.igst = round2(h.igst + lineIgst)
      h.totalTax = round2(h.totalTax + lineTax)
      h.totalValue = round2(h.totalValue + lineTaxable + lineTax)
    }
  }

  return {
    period,
    count: scoped.length,
    b2b,
    b2cl,
    b2cs,
    hsnSummary: Array.from(hsnMap.values()).sort((a, b) => b.totalValue - a.totalValue),
    taxable,
    cgst,
    sgst,
    igst,
    totalTax: round2(cgst + sgst + igst),
    grandTotal
  }
}

export function computeGstr2(invoices = [], stockTransactions = [], company = {}, period = 'all') {
  const purchaseInvoices = filterByPeriod(invoices, period).filter(
    (i) => i && i.status !== 'cancelled' && i.billType !== 'kaccha' && i.direction === 'purchase'
  )
  const linkedInvoiceIds = new Set(purchaseInvoices.map((i) => i.id))

  const entries = []
  let taxable = 0
  let cgst = 0
  let sgst = 0
  let igst = 0
  let grandTotal = 0

  for (const inv of purchaseInvoices) {
    const t = inv.totals || {}
    const invTaxable = round2(t.taxable || 0)
    const invCgst = round2(t.cgst || 0)
    const invSgst = round2(t.sgst || 0)
    const invIgst = round2(t.igst || 0)
    const invTotal = round2(t.grandTotal || invTaxable + invCgst + invSgst + invIgst)
    entries.push({
      id: inv.id,
      source: 'purchase_bill',
      invoiceNo: inv.invoiceNo || '',
      date: inv.date || '',
      supplierName: inv.customerName || 'Supplier',
      supplierGstin: String(inv.customerGstin || '').toUpperCase(),
      taxable: invTaxable,
      cgst: invCgst,
      sgst: invSgst,
      igst: invIgst,
      totalItc: round2(invCgst + invSgst + invIgst),
      grandTotal: invTotal
    })
    taxable = round2(taxable + invTaxable)
    cgst = round2(cgst + invCgst)
    sgst = round2(sgst + invSgst)
    igst = round2(igst + invIgst)
    grandTotal = round2(grandTotal + invTotal)
  }

  // Also include GST-billed stock_in transactions not already linked to a purchase invoice
  const gstTxs = filterByPeriod(stockTransactions, period).filter(
    (tx) =>
      tx &&
      tx.movementType === 'stock_in' &&
      tx.gstStatus === 'gst' &&
      (!tx.referenceId || !linkedInvoiceIds.has(tx.referenceId))
  )

  const defaultGstRate = Number(company?.gstRate ?? 18)
  for (const tx of gstTxs) {
    const txTaxable = round2(Number(tx.quantity || 0) * Number(tx.rate || 0))
    const txGstRate = tx.gstRate !== undefined ? Number(tx.gstRate) : defaultGstRate
    const txTax = round2((txTaxable * txGstRate) / 100)
    const half = round2(txTax / 2)
    const txCgst = half
    const txSgst = round2(txTax - half)
    const txIgst = 0
    const txTotal = round2(txTaxable + txTax)
    entries.push({
      id: 'tx_' + (tx.id || Math.random()),
      source: 'stock_in',
      invoiceNo: tx.invoiceNo || '',
      date: tx.date || '',
      supplierName: tx.supplierName || tx.itemName || 'Supplier',
      supplierGstin: String(tx.supplierGstin || '').toUpperCase(),
      taxable: txTaxable,
      cgst: txCgst,
      sgst: txSgst,
      igst: txIgst,
      totalItc: txTax,
      grandTotal: txTotal
    })
    taxable = round2(taxable + txTaxable)
    cgst = round2(cgst + txCgst)
    sgst = round2(sgst + txSgst)
    igst = round2(igst + txIgst)
    grandTotal = round2(grandTotal + txTotal)
  }

  return {
    period,
    count: entries.length,
    entries: entries.sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))),
    taxable,
    cgst,
    sgst,
    igst,
    totalItc: round2(cgst + sgst + igst),
    grandTotal
  }
}

export function computeGstr3B(gstr1, gstr2) {
  const outTaxable = round2(gstr1?.taxable || 0)
  const outCgst = round2(gstr1?.cgst || 0)
  const outSgst = round2(gstr1?.sgst || 0)
  const outIgst = round2(gstr1?.igst || 0)
  const outTotalTax = round2(outCgst + outSgst + outIgst)

  const itcTaxable = round2(gstr2?.taxable || 0)
  const itcCgst = round2(gstr2?.cgst || 0)
  const itcSgst = round2(gstr2?.sgst || 0)
  const itcIgst = round2(gstr2?.igst || 0)
  const itcTotal = round2(itcCgst + itcSgst + itcIgst)

  const netCgst = round2(Math.max(0, outCgst - itcCgst))
  const netSgst = round2(Math.max(0, outSgst - itcSgst))
  const netIgst = round2(Math.max(0, outIgst - itcIgst))
  const netPayable = round2(netCgst + netSgst + netIgst)
  const itcCarryForward = round2(Math.max(0, itcTotal - outTotalTax))

  return {
    outward: { taxable: outTaxable, cgst: outCgst, sgst: outSgst, igst: outIgst, totalTax: outTotalTax },
    itc: { taxable: itcTaxable, cgst: itcCgst, sgst: itcSgst, igst: itcIgst, totalItc: itcTotal },
    payable: { cgst: netCgst, sgst: netSgst, igst: netIgst, netPayable, itcCarryForward }
  }
}
