export function csvEscape(v) {
  const s = String(v === undefined || v === null ? '' : v)
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'
  return s
}

export function toCsv(header, rows) {
  const all = [header, ...rows]
  return all.map((r) => r.map(csvEscape).join(',')).join('\n')
}

export function buildGstr1Csv(invoices, company) {
  const gstInvoices = (invoices || []).filter((i) => i.billType !== 'kaccha')
  const header = ['GSTIN', 'Trade Name', 'Invoice No', 'Date', 'Place of Supply', 'Invoice Type', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Cess', 'Total']
  const rows = gstInvoices.map((i) => {
    const t = i.totals || {}
    return [
      company?.gstin || '',
      company?.name || '',
      i.invoiceNo,
      i.date,
      t.mode === 'inter' ? '16' : '23',
      'R',
      Number(t.taxable || 0).toFixed(2),
      Number(t.cgst || 0).toFixed(2),
      Number(t.sgst || 0).toFixed(2),
      Number(t.igst || 0).toFixed(2),
      '0.00',
      Number(t.grandTotal || 0).toFixed(2)
    ]
  })
  return toCsv(header, rows)
}

export function downloadCsv(filename, csv) {
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function buildGstSummaryCsv(months) {
  const header = ['Month', 'Bills', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total GST', 'Change %']
  const rows = months.map((m) => [
    m.month,
    m.count,
    Number(m.taxable).toFixed(2),
    Number(m.cgst).toFixed(2),
    Number(m.sgst).toFixed(2),
    Number(m.igst).toFixed(2),
    Number(m.total).toFixed(2),
    m.change === null ? '' : Number(m.change).toFixed(1)
  ])
  return toCsv(header, rows)
}

export function buildGstr1DetailedCsv(gstr1, company) {
  const header = ['Section', 'Company GSTIN', 'Invoice No', 'Date', 'Party Name', 'Party GSTIN', 'Supply Mode', 'Taxable', 'CGST', 'SGST', 'IGST', 'Grand Total']
  const rows = []
  const pushSection = (section, list) => {
    for (const r of list || []) {
      rows.push([
        section,
        company?.gstin || '',
        r.invoiceNo,
        r.date,
        r.customerName,
        r.customerGstin || '',
        r.mode === 'inter' ? 'Inter-State' : 'Intra-State',
        Number(r.taxable || 0).toFixed(2),
        Number(r.cgst || 0).toFixed(2),
        Number(r.sgst || 0).toFixed(2),
        Number(r.igst || 0).toFixed(2),
        Number(r.grandTotal || 0).toFixed(2)
      ])
    }
  }
  pushSection('B2B', gstr1?.b2b)
  pushSection('B2CL', gstr1?.b2cl)
  pushSection('B2CS', gstr1?.b2cs)
  for (const h of gstr1?.hsnSummary || []) {
    rows.push([
      'HSN',
      company?.gstin || '',
      h.hsn,
      gstr1?.period || 'all',
      h.description || '',
      '',
      `${h.qty} ${h.unit}`,
      Number(h.taxable || 0).toFixed(2),
      Number(h.cgst || 0).toFixed(2),
      Number(h.sgst || 0).toFixed(2),
      Number(h.igst || 0).toFixed(2),
      Number(h.totalValue || 0).toFixed(2)
    ])
  }
  return toCsv(header, rows)
}

export function buildGstr2Csv(gstr2, company) {
  const header = ['Company GSTIN', 'Source', 'Invoice No', 'Date', 'Supplier Name', 'Supplier GSTIN', 'Taxable', 'CGST ITC', 'SGST ITC', 'IGST ITC', 'Total ITC', 'Total Value']
  const rows = (gstr2?.entries || []).map((e) => [
    company?.gstin || '',
    e.source,
    e.invoiceNo,
    e.date,
    e.supplierName,
    e.supplierGstin || '',
    Number(e.taxable || 0).toFixed(2),
    Number(e.cgst || 0).toFixed(2),
    Number(e.sgst || 0).toFixed(2),
    Number(e.igst || 0).toFixed(2),
    Number(e.totalItc || 0).toFixed(2),
    Number(e.grandTotal || 0).toFixed(2)
  ])
  return toCsv(header, rows)
}

export function buildGstr3BCsv(gstr3b, period = 'all', company = {}) {
  const header = ['Company GSTIN', 'Period', 'Table', 'Description', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total']
  const o = gstr3b?.outward || {}
  const i = gstr3b?.itc || {}
  const p = gstr3b?.payable || {}
  const rows = [
    [company?.gstin || '', period, '3.1', 'Outward Taxable Supplies', Number(o.taxable || 0).toFixed(2), Number(o.cgst || 0).toFixed(2), Number(o.sgst || 0).toFixed(2), Number(o.igst || 0).toFixed(2), Number(o.totalTax || 0).toFixed(2)],
    [company?.gstin || '', period, '4', 'Eligible Input Tax Credit (ITC)', Number(i.taxable || 0).toFixed(2), Number(i.cgst || 0).toFixed(2), Number(i.sgst || 0).toFixed(2), Number(i.igst || 0).toFixed(2), Number(i.totalItc || 0).toFixed(2)],
    [company?.gstin || '', period, '6.1', 'Net Tax Payable', '0.00', Number(p.cgst || 0).toFixed(2), Number(p.sgst || 0).toFixed(2), Number(p.igst || 0).toFixed(2), Number(p.netPayable || 0).toFixed(2)],
    [company?.gstin || '', period, 'ITC-CF', 'ITC Credit Carry Forward', '0.00', '0.00', '0.00', '0.00', Number(p.itcCarryForward || 0).toFixed(2)]
  ]
  return toCsv(header, rows)
}