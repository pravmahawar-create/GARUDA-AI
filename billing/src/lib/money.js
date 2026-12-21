export function inr(n) {
  return new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2
  }).format(Number(n || 0))
}

export function inrFull(n) {
  return '₹' + inr(n)
}

export function calcBill(items, opts = {}) {
  const {
    gstRate = 18,
    discount = 0,
    transport = {},
    billType = 'gst',
    mode = 'intra',
    priceIncludesTax = false,
    roundToRupee = false
  } = opts

  const isKaccha = billType === 'kaccha'
  const inter = mode === 'inter'
  const defaultRate = isKaccha ? 0 : Number(gstRate) || 0

  const validItems = (items || []).filter((i) => i && Number(i.qty) > 0)

  // 1. Process line items with per-item GST rates and inclusive/exclusive price handling
  const lines = validItems.map((i) => {
    const qty = Number(i.qty) || 0
    const rawRate = Number(i.rate) || 0
    const itemGstRate = isKaccha ? 0 : (i.gstRate !== undefined && i.gstRate !== null ? Number(i.gstRate) : defaultRate)
    const isInclusive = Boolean(i.priceIncludesTax ?? priceIncludesTax)

    let unitRate = rawRate
    let taxableAmount = 0
    let lineGst = 0

    if (isInclusive && itemGstRate > 0) {
      // Taxable value backed out from inclusive rate: Amount / (1 + rate/100)
      const grossAmount = qty * rawRate
      taxableAmount = Math.round((grossAmount / (1 + itemGstRate / 100)) * 100) / 100
      lineGst = Math.round((grossAmount - taxableAmount) * 100) / 100
      unitRate = Math.round((taxableAmount / qty) * 10000) / 10000
    } else {
      taxableAmount = Math.round(qty * rawRate * 100) / 100
      lineGst = isKaccha ? 0 : Math.round((taxableAmount * (itemGstRate / 100)) * 100) / 100
    }

    const halfTax = Math.round((lineGst / 2) * 100) / 100
    const lineCgst = isKaccha || inter ? 0 : halfTax
    const lineSgst = isKaccha || inter ? 0 : Math.round((lineGst - halfTax) * 100) / 100
    const lineIgst = isKaccha || !inter ? 0 : lineGst
    const totalAmount = Math.round((taxableAmount + lineGst) * 100) / 100

    return {
      ...i,
      qty,
      rate: rawRate,
      unitRate,
      taxableAmount,
      amount: taxableAmount, // standard field used across existing templates
      gstRate: itemGstRate,
      priceIncludesTax: isInclusive,
      gst: lineGst,
      cgst: lineCgst,
      sgst: lineSgst,
      igst: lineIgst,
      totalAmount
    }
  })

  const subtotal = Math.round(lines.reduce((s, l) => s + l.taxableAmount, 0) * 100) / 100
  const totalDiscount = Math.round((Number(discount) || 0) * 100) / 100
  const taxable = Math.max(0, Math.round((subtotal - totalDiscount) * 100) / 100)

  // 2. Tax calculation (accounting for bill-level discount proportionally if present)
  let totalGst = 0
  let totalCgst = 0
  let totalSgst = 0
  let totalIgst = 0

  if (totalDiscount > 0 && subtotal > 0 && !isKaccha) {
    // Discount ratio to reduce taxable base per item
    const ratio = taxable / subtotal
    lines.forEach((l) => {
      const discountedTaxable = l.taxableAmount * ratio
      const g = Math.round((discountedTaxable * (l.gstRate / 100)) * 100) / 100
      totalGst += g
      if (inter) {
        totalIgst += g
      } else {
        const half = Math.round((g / 2) * 100) / 100
        totalCgst += half
        totalSgst += Math.round((g - half) * 100) / 100
      }
    })
    totalGst = Math.round(totalGst * 100) / 100
    totalCgst = Math.round(totalCgst * 100) / 100
    totalSgst = Math.round(totalSgst * 100) / 100
    totalIgst = Math.round(totalIgst * 100) / 100
  } else {
    totalGst = Math.round(lines.reduce((s, l) => s + l.gst, 0) * 100) / 100
    totalCgst = Math.round(lines.reduce((s, l) => s + l.cgst, 0) * 100) / 100
    totalSgst = Math.round(lines.reduce((s, l) => s + l.sgst, 0) * 100) / 100
    totalIgst = Math.round(lines.reduce((s, l) => s + l.igst, 0) * 100) / 100
  }

  const freight = Number(transport.freight) || 0
  const loading = Number(transport.loading) || 0
  const unloading = Number(transport.unloading) || 0
  const additionalCharges = freight + loading + unloading

  const rawGrandTotal = Math.round((taxable + totalGst + additionalCharges) * 100) / 100
  const roundedGrandTotal = Math.round(rawGrandTotal)
  const roundOff = Math.round((roundedGrandTotal - rawGrandTotal) * 100) / 100
  const finalGrandTotal = roundToRupee ? roundedGrandTotal : rawGrandTotal

  return {
    lines,
    subtotal,
    taxable,
    gst: totalGst,
    gstRate: defaultRate,
    billType,
    mode: isKaccha ? 'intra' : inter ? 'inter' : 'intra',
    cgst: isKaccha ? 0 : totalCgst,
    sgst: isKaccha ? 0 : totalSgst,
    igst: isKaccha ? 0 : totalIgst,
    discount: totalDiscount,
    freight,
    loading,
    unloading,
    rawGrandTotal,
    roundOff,
    grandTotal: finalGrandTotal
  }
}

export function amountInWords(amount) {
  const num = Number(amount)
  if (isNaN(num) || num === 0) return 'Zero Rupees Only'

  const units = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
  const teens = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

  const convertTwo = (n) => {
    if (n < 10) return units[n]
    if (n < 20) return teens[n - 10]
    return tens[Math.floor(n / 10)] + (n % 10 ? ' ' + units[n % 10] : '')
  }

  const convertThree = (n) => {
    let s = ''
    const h = Math.floor(n / 100)
    const rest = n % 100
    if (h) s += units[h] + ' Hundred '
    if (rest) s += convertTwo(rest)
    return s.trim()
  }

  let n = Math.floor(Math.abs(num))
  let words = ''

  const crore = Math.floor(n / 10000000)
  n %= 10000000

  const lakh = Math.floor(n / 100000)
  n %= 100000

  const thousand = Math.floor(n / 1000)
  n %= 1000

  const hundred = Math.floor(n / 100)
  const rest = n % 100

  if (crore) {
    words += (crore < 100 ? convertTwo(crore) : convertThree(crore)) + ' Crore '
  }
  if (lakh) {
    words += convertTwo(lakh) + ' Lakh '
  }
  if (thousand) {
    words += convertTwo(thousand) + ' Thousand '
  }
  if (hundred) {
    words += units[hundred] + ' Hundred '
  }
  if (rest) {
    words += convertTwo(rest) + ' '
  }

  let out = words.trim()
  if (!out) out = 'Zero'
  out += ' Rupees'

  const paise = Math.round((Math.abs(num) - Math.floor(Math.abs(num))) * 100)
  if (paise > 0) {
    out += ' and ' + convertTwo(paise) + ' Paise'
  }

  return out + ' Only'
}

export function summarizeTaxesByHsn(lines = [], billType = 'gst', mode = 'intra', defaultRate = 18) {
  const isKaccha = billType === 'kaccha'
  const inter = mode === 'inter'
  const map = new Map()
  for (const l of (lines || [])) {
    const hsn = String(l.hsn || '—').trim() || '—'
    const gstRate = isKaccha ? 0 : Number(l.gstRate ?? defaultRate ?? 18)
    const taxable = Number(l.taxableAmount ?? l.amount ?? 0)
    const gst = isKaccha ? 0 : Number(l.gst ?? Math.round(taxable * (gstRate / 100) * 100) / 100)
    const cgst = isKaccha || inter ? 0 : Number(l.cgst ?? Math.round((gst / 2) * 100) / 100)
    const sgst = isKaccha || inter ? 0 : Number(l.sgst ?? Math.round((gst - cgst) * 100) / 100)
    const igst = isKaccha || !inter ? 0 : Number(l.igst ?? gst)
    const key = `${hsn}|${gstRate}`
    if (!map.has(key)) {
      map.set(key, { hsn, gstRate, halfRate: gstRate / 2, taxableAmount: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0 })
    }
    const row = map.get(key)
    row.taxableAmount = Math.round((row.taxableAmount + taxable) * 100) / 100
    row.cgst = Math.round((row.cgst + cgst) * 100) / 100
    row.sgst = Math.round((row.sgst + sgst) * 100) / 100
    row.igst = Math.round((row.igst + igst) * 100) / 100
    row.totalTax = Math.round((row.totalTax + gst) * 100) / 100
  }
  const rows = [...map.values()]
  const totals = rows.reduce((acc, r) => ({
    taxableAmount: Math.round((acc.taxableAmount + r.taxableAmount) * 100) / 100,
    cgst: Math.round((acc.cgst + r.cgst) * 100) / 100,
    sgst: Math.round((acc.sgst + r.sgst) * 100) / 100,
    igst: Math.round((acc.igst + r.igst) * 100) / 100,
    totalTax: Math.round((acc.totalTax + r.totalTax) * 100) / 100
  }), { taxableAmount: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0 })
  return { rows, totals, inter, isKaccha }
}

const GST_STATES = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan',
  '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh',
  '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura',
  '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand',
  '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra & Nagar Haveli', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman & Nicobar', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh'
}

export function gstStateLabel(gstin, explicitState) {
  if (explicitState) return String(explicitState)
  const code = String(gstin || '').trim().slice(0, 2)
  if (GST_STATES[code]) return `${code}-${GST_STATES[code]}`
  return ''
}

export function formatInvoiceDate(d) {
  const s = String(d || '').trim()
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) return `${m[3]}-${m[2]}-${m[1]}`
  return s
}