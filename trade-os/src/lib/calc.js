// Core pure business math for GARUDA TradeOS (zero browser deps)
import { getFinancialYear, round2, csvEscape } from './format.js'

// Unit conversion constants
export const UNIT_TO_KG = {
  kg: 1,
  bag: 50,
  quintal: 100,
  qtl: 100,
  mt: 1000,
  ton: 1000
}

export function toKg(qty, unit = 'kg') {
  const q = Number(qty) || 0
  const key = String(unit || 'kg').trim().toLowerCase()
  const factor = UNIT_TO_KG[key]
  return factor ? round2(q * factor) : round2(q)
}

export function kgToUnit(kg, unit = 'kg') {
  const k = Number(kg) || 0
  const key = String(unit || 'kg').trim().toLowerCase()
  const factor = UNIT_TO_KG[key]
  return factor ? round2(k / factor) : round2(k)
}

export function toCementBags(qty, unit = 'bag') {
  const q = Number(qty) || 0
  const key = String(unit || 'bag').trim().toLowerCase()
  if (key === 'bag' || key === 'bags') return round2(q)
  return round2(toKg(q, key) / 50)
}

// Standard steel bar theoretical weight: d^2 / 162.2 kg per meter
// Standard length = 12m per bar
export const SARIYA_SIZES_MM = [8, 10, 12, 16, 20, 25, 28, 32]

export function sariyaBarWeightKg(diameterMm, lengthM = 12) {
  const d = Number(diameterMm) || 0
  const l = Number(lengthM) || 12
  if (d <= 0 || l <= 0) return 0
  return round2(((d * d) / 162.2) * l)
}

export function calculateSariyaBundleWeight(diameterMm, bundles, barsPerBundle, lengthM = 12) {
  const totalBars = Math.max(0, Number(bundles) || 0) * Math.max(0, Number(barsPerBundle) || 0)
  const perBar = sariyaBarWeightKg(diameterMm, lengthM)
  const totalKg = round2(totalBars * perBar)
  return {
    totalBars,
    perBarKg: perBar,
    totalKg,
    totalMT: round2(totalKg / 1000)
  }
}

export function isSteelCategory(category) {
  const c = String(category || '').toLowerCase()
  return (
    c.includes('sariya') ||
    c.includes('steel') ||
    c.includes('tmt') ||
    c.includes('structural') ||
    c.includes('angle') ||
    c.includes('channel') ||
    c.includes('beam') ||
    c.includes('iron') ||
    c.includes('loha')
  )
}

export function isCementCategory(category) {
  const c = String(category || '').toLowerCase()
  return c.includes('cement')
}

/**
 * Exact mixed-GST invoice calculator.
 * Supports:
 * - billType: 'gst' | 'kaccha'
 * - mode: 'intra' (CGST+SGST) | 'inter' (IGST)
 * - taxMode: 'exclusive' | 'inclusive'
 * - per-item gstRate (e.g. 18% steel, 28% cement)
 * - flat discount distributed proportionally across taxable lines
 * - optional freight, loading, unloading charges (non-taxable extra charges by default)
 * - optional roundToRupee
 */
export function calculateInvoiceTotals({
  items = [],
  billType = 'gst',
  mode = 'intra',
  taxMode = 'exclusive',
  discount = 0,
  freight = 0,
  loading = 0,
  unloading = 0,
  roundToRupee = true
} = {}) {
  const isGst = billType === 'gst'
  const safeDiscount = Math.max(0, Number(discount) || 0)
  const safeFreight = Math.max(0, Number(freight) || 0)
  const safeLoading = Math.max(0, Number(loading) || 0)
  const safeUnloading = Math.max(0, Number(unloading) || 0)

  const computedItems = items.map((item) => {
    const qty = Math.max(0, Number(item.qty) || 0)
    const rate = Math.max(0, Number(item.rate) || 0)
    const gstRate = isGst ? Math.max(0, Number(item.gstRate ?? 0) || 0) : 0
    const rawAmount = round2(qty * rate)

    let taxableBeforeDisc = rawAmount
    let taxIncluded = 0
    if (isGst && taxMode === 'inclusive' && gstRate > 0) {
      taxableBeforeDisc = round2(rawAmount / (1 + gstRate / 100))
      taxIncluded = round2(rawAmount - taxableBeforeDisc)
    }

    return {
      ...item,
      qty,
      rate,
      gstRate,
      rawAmount,
      taxableBeforeDisc,
      taxIncluded
    }
  })

  const grossTaxable = round2(computedItems.reduce((s, it) => s + it.taxableBeforeDisc, 0))
  const appliedDiscount = Math.min(safeDiscount, grossTaxable)

  // Proportional discount allocation across items so mixed-GST tax stays exact
  let allocatedDiscSum = 0
  const breakdownMap = new Map()

  const lineResults = computedItems.map((it, idx) => {
    let lineDisc = 0
    if (appliedDiscount > 0 && grossTaxable > 0) {
      if (idx === computedItems.length - 1) {
        lineDisc = round2(appliedDiscount - allocatedDiscSum)
      } else {
        lineDisc = round2((it.taxableBeforeDisc / grossTaxable) * appliedDiscount)
        allocatedDiscSum = round2(allocatedDiscSum + lineDisc)
      }
    }

    const taxableValue = round2(Math.max(0, it.taxableBeforeDisc - lineDisc))
    let lineGst = 0
    let cgst = 0
    let sgst = 0
    let igst = 0

    if (isGst && it.gstRate > 0) {
      lineGst = round2((taxableValue * it.gstRate) / 100)
      if (mode === 'inter') {
        igst = lineGst
      } else {
        cgst = round2(lineGst / 2)
        sgst = round2(lineGst - cgst)
      }
    }

    const lineTotal = round2(taxableValue + lineGst)

    if (isGst) {
      const rateKey = it.gstRate
      const prev = breakdownMap.get(rateKey) || {
        gstRate: rateKey,
        taxable: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        totalTax: 0
      }
      prev.taxable = round2(prev.taxable + taxableValue)
      prev.cgst = round2(prev.cgst + cgst)
      prev.sgst = round2(prev.sgst + sgst)
      prev.igst = round2(prev.igst + igst)
      prev.totalTax = round2(prev.totalTax + lineGst)
      breakdownMap.set(rateKey, prev)
    }

    return {
      ...it,
      discount: lineDisc,
      taxableValue,
      cgst,
      sgst,
      igst,
      gstAmount: lineGst,
      lineTotal
    }
  })

  const taxableValue = round2(lineResults.reduce((s, it) => s + it.taxableValue, 0))
  const cgst = round2(lineResults.reduce((s, it) => s + it.cgst, 0))
  const sgst = round2(lineResults.reduce((s, it) => s + it.sgst, 0))
  const igst = round2(lineResults.reduce((s, it) => s + it.igst, 0))
  const gstTotal = round2(cgst + sgst + igst)

  const preRoundTotal = round2(taxableValue + gstTotal + safeFreight + safeLoading + safeUnloading)
  const grandTotal = roundToRupee ? Math.round(preRoundTotal) : preRoundTotal
  const roundOff = round2(grandTotal - preRoundTotal)

  const gstBreakdown = Array.from(breakdownMap.values()).sort((a, b) => a.gstRate - b.gstRate)

  return {
    items: lineResults,
    subtotal: round2(computedItems.reduce((s, it) => s + it.rawAmount, 0)),
    grossTaxable,
    discount: appliedDiscount,
    taxableValue,
    cgst,
    sgst,
    igst,
    gstTotal,
    freight: safeFreight,
    loading: safeLoading,
    unloading: safeUnloading,
    preRoundTotal,
    roundOff,
    grandTotal,
    gstBreakdown,
    billType,
    mode,
    taxMode
  }
}

/**
 * Dynamic multi-agent commission calculator.
 * - If agent is null/undefined/inactive => ₹0 commission.
 * - Steel items: supports 'kg' (₹/kg), 'mt' (₹/MT), or 'pct' (% of taxable value).
 * - Cement items: supports 'bag' (₹/bag) or 'pct' (% of taxable value).
 */
export function calculateCommission(items = [], agent = null) {
  if (!agent || agent.active === false) {
    return {
      hasCommission: false,
      steelQtyKg: 0,
      steelValue: 0,
      steelComm: 0,
      cementQtyBags: 0,
      cementValue: 0,
      cementComm: 0,
      totalComm: 0
    }
  }

  let steelQtyKg = 0
  let steelValue = 0
  let cementQtyBags = 0
  let cementValue = 0

  for (const item of items) {
    const qty = Math.max(0, Number(item.qty) || 0)
    const unit = item.unit || 'kg'
    const lineValue =
      item.taxableValue !== undefined
        ? Math.max(0, Number(item.taxableValue) || 0)
        : round2(qty * Math.max(0, Number(item.rate) || 0))

    // Explicit category takes precedence over heuristic name matching
    const catIsCement = isCementCategory(item.category)
    const catIsSteel = isSteelCategory(item.category)
    if (catIsCement || (!catIsSteel && isCementCategory(item.name))) {
      cementQtyBags = round2(cementQtyBags + toCementBags(qty, unit))
      cementValue = round2(cementValue + lineValue)
    } else if (catIsSteel || (!catIsCement && isSteelCategory(item.name))) {
      steelQtyKg = round2(steelQtyKg + toKg(qty, unit))
      steelValue = round2(steelValue + lineValue)
    }
  }

  const steelRate = Math.max(0, Number(agent.steelRate) || 0)
  const steelType = agent.steelRateType || 'kg'
  let steelComm = 0
  if (steelType === 'kg') {
    steelComm = round2(steelQtyKg * steelRate)
  } else if (steelType === 'mt') {
    steelComm = round2((steelQtyKg / 1000) * steelRate)
  } else if (steelType === 'pct') {
    steelComm = round2((steelValue * steelRate) / 100)
  }

  const cementRate = Math.max(0, Number(agent.cementRate) || 0)
  const cementType = agent.cementRateType || 'bag'
  let cementComm = 0
  if (cementType === 'bag') {
    cementComm = round2(cementQtyBags * cementRate)
  } else if (cementType === 'mt') {
    cementComm = round2(((cementQtyBags * 50) / 1000) * cementRate)
  } else if (cementType === 'pct') {
    cementComm = round2((cementValue * cementRate) / 100)
  }

  const totalComm = round2(steelComm + cementComm)
  return {
    hasCommission: totalComm > 0,
    steelQtyKg,
    steelValue,
    steelComm,
    cementQtyBags,
    cementValue,
    cementComm,
    totalComm
  }
}

/**
 * Challan vs Kaanta inward truck weight calculation.
 * diffKg = kaantaKg - challanKg
 * negative => 'underweight' (claimable deduction)
 * positive => 'excess'
 * zero (within toleranceKg) => 'ok'
 */
export function calculateInwardWeight({
  challanWeight = 0,
  kaantaWeight = 0,
  weightUnit = 'MT',
  ratePerKg = 0,
  toleranceKg = 0
} = {}) {
  const challanKg = toKg(Math.max(0, Number(challanWeight) || 0), weightUnit)
  const kaantaKg = toKg(Math.max(0, Number(kaantaWeight) || 0), weightUnit)
  const diffKg = round2(kaantaKg - challanKg)
  const absTol = Math.max(0, Number(toleranceKg) || 0)

  let status = 'ok'
  if (diffKg < -absTol) {
    status = 'underweight'
  } else if (diffKg > absTol) {
    status = 'excess'
  }

  const safeRatePerKg = Math.max(0, Number(ratePerKg) || 0)
  const claimAmount = status === 'underweight' ? round2(Math.abs(diffKg) * safeRatePerKg) : 0

  return {
    challanKg,
    kaantaKg,
    diffKg,
    diffMT: round2(diffKg / 1000),
    status,
    claimAmount
  }
}

/**
 * Format invoice number cleanly by company, billType, FY, and sequence number.
 * Pakka GST: FIRM/26-27/001, CO/26-27/001
 * Kaccha: K-001
 */
export function formatInvoiceNo({ shortCode = 'INV', billType = 'gst', dateIso, seqNo = 1 } = {}) {
  const cleanSeq = Math.max(1, Math.floor(Number(seqNo) || 1))
  const padded = String(cleanSeq).padStart(3, '0')
  if (billType === 'kaccha') {
    return `K-${padded}`
  }
  const fy = getFinancialYear(dateIso)
  const code = String(shortCode || 'INV').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'INV'
  return `${code}/${fy}/${padded}`
}

export function getNextSeqNo(invoices = [], companyId, billType = 'gst', dateIso = null) {
  const targetFy = billType === 'gst' ? getFinancialYear(dateIso) : null
  const matching = invoices.filter((inv) => {
    if (inv.companyId !== companyId) return false
    if (inv.billType !== billType) return false
    if (billType === 'gst' && targetFy && inv.fy !== targetFy) return false
    return true
  })
  if (matching.length === 0) return 1
  const maxSeq = Math.max(...matching.map((inv) => Number(inv.seqNo) || 0))
  return maxSeq + 1
}

/**
 * Zero-gap delete & re-sequence tool.
 * Blocks Pakka GST delete unless allowPakkaOverride === true.
 * Returns { ok, error, remaining, resequenced }
 */
export function zeroGapDeleteAndResequence({
  invoices = [],
  deleteId,
  companyId,
  shortCode = 'INV',
  allowPakkaOverride = false
}) {
  const target = invoices.find((inv) => inv.id === deleteId && inv.companyId === companyId)
  if (!target) {
    return { ok: false, error: 'Bill nahi mila.' }
  }
  if (target.billType === 'gst' && !allowPakkaOverride) {
    return {
      ok: false,
      error: 'Pakka GST bill delete karne ke liye Admin Confirmation zaroori hai (GST compliance risk).'
    }
  }

  const sameSeries = invoices
    .filter(
      (inv) =>
        inv.companyId === companyId &&
        inv.id !== deleteId &&
        inv.billType === target.billType &&
        (target.billType !== 'gst' || inv.fy === target.fy)
    )
    .sort((a, b) => (Number(a.seqNo) || 0) - (Number(b.seqNo) || 0))

  // Preserve manually assigned custom invoice numbers (manualInvoiceNo === true)
  const manualNoSet = new Set(
    sameSeries
      .filter((inv) => inv.manualInvoiceNo === true && inv.invoiceNo)
      .map((inv) => String(inv.invoiceNo).trim().toUpperCase())
  )

  let nextSeq = 1
  const resequenced = []
  for (const inv of sameSeries) {
    if (inv.manualInvoiceNo === true) {
      continue
    }
    let candidateNo = formatInvoiceNo({
      shortCode,
      billType: inv.billType,
      dateIso: inv.date,
      seqNo: nextSeq
    })
    while (manualNoSet.has(candidateNo.toUpperCase())) {
      nextSeq += 1
      candidateNo = formatInvoiceNo({
        shortCode,
        billType: inv.billType,
        dateIso: inv.date,
        seqNo: nextSeq
      })
    }
    resequenced.push({
      ...inv,
      seqNo: nextSeq,
      invoiceNo: candidateNo
    })
    nextSeq += 1
  }

  const manualPreserved = sameSeries.filter((inv) => inv.manualInvoiceNo === true)

  const others = invoices.filter(
    (inv) =>
      inv.id !== deleteId &&
      !(
        inv.companyId === companyId &&
        inv.billType === target.billType &&
        (target.billType !== 'gst' || inv.fy === target.fy)
      )
  )

  return {
    ok: true,
    deleted: target,
    resequenced,
    manualPreserved,
    remaining: [...others, ...manualPreserved, ...resequenced]
  }
}

/**
 * Pure helper: compute net stock delta per productId when editing an invoice.
 * Positive delta means subtract from stockQty; negative delta means restore to stockQty.
 */
export function computeInvoiceEditStockDeltas(oldItems = [], newItems = [], productsById = new Map()) {
  const getQtyForProd = (item, prod) => {
    const isCem = isCementCategory(prod?.category || item?.category)
    return isCem ? toCementBags(item.qty, item.unit) : toKg(item.qty, item.unit)
  }

  const oldMap = new Map()
  for (const it of oldItems || []) {
    if (!it?.productId) continue
    const prod = productsById.get(it.productId)
    const qty = getQtyForProd(it, prod)
    oldMap.set(it.productId, round2((oldMap.get(it.productId) || 0) + qty))
  }

  const newMap = new Map()
  for (const it of newItems || []) {
    if (!it?.productId) continue
    const prod = productsById.get(it.productId)
    const qty = getQtyForProd(it, prod)
    newMap.set(it.productId, round2((newMap.get(it.productId) || 0) + qty))
  }

  const deltas = new Map()
  const allIds = new Set([...oldMap.keys(), ...newMap.keys()])
  for (const pid of allIds) {
    const diff = round2((newMap.get(pid) || 0) - (oldMap.get(pid) || 0))
    if (diff !== 0) {
      deltas.set(pid, diff)
    }
  }
  return deltas
}

/**
 * Pure helper: adjust invoice.paidAmount when a linked payment is edited or deleted.
 * For delete, pass newPaymentAmount = 0.
 */
export function computePaymentAdjustedPaidAmount(currentPaidAmount, grandTotal, oldPaymentAmount, newPaymentAmount = 0) {
  const cur = Math.max(0, Number(currentPaidAmount) || 0)
  const total = Math.max(0, Number(grandTotal) || 0)
  const oldAmt = Math.max(0, Number(oldPaymentAmount) || 0)
  const newAmt = Math.max(0, Number(newPaymentAmount) || 0)
  const next = round2(cur - oldAmt + newAmt)
  return Math.max(0, Math.min(total > 0 ? total : next, next))
}

/**
 * Strict companyId isolation helper.
 */
export function scopeByCompany(records = [], companyId) {
  if (!companyId) return []
  return records.filter((r) => r && r.companyId === companyId)
}

/**
 * Backup JSON validation.
 */
export const BACKUP_TABLES = [
  'companies',
  'agents',
  'parties',
  'products',
  'invoices',
  'payments',
  'commissionEntries',
  'inwards',
  'vehicles',
  'vehicleTrips',
  'labourers',
  'labourAttendance',
  'labourPayments',
  'settings'
]

export function validateBackupJson(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { valid: false, error: 'Invalid backup file: root object expected.' }
  }
  if (data.app !== 'mmsr-ak-trade-os' && data.app !== 'garuda-trade-os') {
    return { valid: false, error: 'Invalid backup file: unrecognized app identifier.' }
  }
  if (!data.tables || typeof data.tables !== 'object') {
    return { valid: false, error: 'Invalid backup file: missing tables section.' }
  }
  const summary = {}
  for (const table of BACKUP_TABLES) {
    const rows = data.tables[table]
    if (rows !== undefined && !Array.isArray(rows)) {
      return { valid: false, error: `Invalid backup file: table "${table}" must be an array.` }
    }
    summary[table] = Array.isArray(rows) ? rows.length : 0
  }
  if ((summary.companies || 0) === 0) {
    return { valid: false, error: 'Invalid backup file: at least 1 company is required.' }
  }
  return { valid: true, summary }
}

export const GST_STATE_CODES = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '25': 'Daman & Diu',
  '26': 'Dadra & Nagar Haveli',
  '27': 'Maharashtra',
  '28': 'Andhra Pradesh (Old)',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh'
}

export function getStateFromGstin(gstin) {
  const s = String(gstin || '').trim().toUpperCase()
  if (s.length < 2) return null
  const code = s.slice(0, 2)
  const name = GST_STATE_CODES[code]
  return name ? { code, name } : null
}

/**
 * Group GST invoice line items into an HSN-wise tax summary.
 */
export function buildHsnSummary(items = []) {
  const map = new Map()
  for (const it of items) {
    const hsn = String(it.hsn || '-').trim() || '-'
    const gstRate = Number(it.gstRate) || 0
    const key = `${hsn}__${gstRate}`
    const prev = map.get(key) || {
      hsn,
      gstRate,
      qty: 0,
      taxable: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      totalTax: 0
    }
    const cgst = round2(it.cgst || 0)
    const sgst = round2(it.sgst || 0)
    const igst = round2(it.igst || 0)
    prev.qty = round2(prev.qty + (Number(it.qty) || 0))
    prev.taxable = round2(prev.taxable + (Number(it.taxableValue ?? it.rawAmount) || 0))
    prev.cgst = round2(prev.cgst + cgst)
    prev.sgst = round2(prev.sgst + sgst)
    prev.igst = round2(prev.igst + igst)
    prev.totalTax = round2(prev.cgst + prev.sgst + prev.igst)
    map.set(key, prev)
  }
  return Array.from(map.values()).sort((a, b) => a.hsn.localeCompare(b.hsn) || a.gstRate - b.gstRate)
}

/**
 * Multi-bank-account helpers (backward-compatible with legacy single bank fields).
 * If company.bankAccounts is explicitly an array (even empty), respect it.
 * Only synthesize from legacy top-level fields when bankAccounts is undefined.
 */
export function getCompanyBankAccounts(company) {
  if (!company) return []
  if (Array.isArray(company.bankAccounts)) {
    return company.bankAccounts
  }
  if (
    company.bankHolder ||
    company.bankName ||
    company.bankAccount ||
    company.bankIfsc ||
    company.bankBranch ||
    company.upiId
  ) {
    return [
      {
        id: 'legacy_default',
        label: company.bankName || 'Primary Account',
        bankHolder: company.bankHolder || '',
        bankName: company.bankName || '',
        bankBranch: company.bankBranch || '',
        bankAccount: company.bankAccount || '',
        bankIfsc: company.bankIfsc || '',
        upiId: company.upiId || '',
        isDefault: true
      }
    ]
  }
  return []
}

export function getDefaultBankAccount(company) {
  const list = getCompanyBankAccounts(company)
  if (list.length === 0) return null
  return list.find((b) => b.isDefault) || list[0]
}

/**
 * CA-ready GSTR-1 CSV exporter (Pakka GST invoices only, for selected company).
 */
export function buildGstr1Csv(invoices = [], partiesById = new Map()) {
  const headers = [
    'Invoice No',
    'Date',
    'Party Name',
    'Party GSTIN',
    'Place of Delivery / Supply',
    'Supply Type',
    'HSN',
    'Item Name',
    'Qty',
    'Unit',
    'Taxable Value',
    'GST Rate %',
    'CGST',
    'SGST',
    'IGST',
    'Total Tax',
    'Invoice Grand Total',
    'Status'
  ]

  const lines = [headers.map(csvEscape).join(',')]
  const gstInvoices = invoices
    .filter((inv) => inv.billType === 'gst')
    .sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.seqNo || 0) - (b.seqNo || 0))

  for (const inv of gstInvoices) {
    const party = partiesById.get(inv.partyId) || {}
    const gstin = inv.partyGstin || party.gstin || ''
    const { placeOfDelivery } = resolveInvoiceDelivery(inv, party)
    const supplyType = inv.mode === 'inter' ? 'Inter-State (IGST)' : 'Intra-State (CGST+SGST)'
    const items = Array.isArray(inv.items) && inv.items.length > 0 ? inv.items : [{}]

    for (const item of items) {
      const cgst = round2(item.cgst || 0)
      const sgst = round2(item.sgst || 0)
      const igst = round2(item.igst || 0)
      const row = [
        inv.invoiceNo || '',
        inv.date || '',
        inv.partyName || party.name || '',
        gstin,
        placeOfDelivery,
        supplyType,
        item.hsn || '',
        item.name || '',
        item.qty ?? 0,
        item.unit || '',
        round2(item.taxableValue ?? 0),
        item.gstRate ?? 0,
        cgst,
        sgst,
        igst,
        round2(cgst + sgst + igst),
        round2(inv.grandTotal || 0),
        inv.status || 'saved'
      ]
      lines.push(row.map(csvEscape).join(','))
    }
  }

  return lines.join('\n')
}

/**
 * Resolves delivery location / ship-to / delivery date consistently across
 * invoice form, preview, print, PDF/PNG share, and GSTR-1 export.
 */
export function resolveInvoiceDelivery(invoice, party = null) {
  const clean = (v) => (v === undefined || v === null ? '' : String(v).trim())
  const placeOfDelivery =
    clean(invoice?.placeOfDelivery) ||
    clean(invoice?.deliveryLocation) ||
    clean(invoice?.placeOfSupply) ||
    clean(invoice?.site) ||
    ''
  const billAddress = clean(invoice?.partyAddress) || clean(party?.address) || ''
  const shipToAddress =
    clean(invoice?.site) ||
    clean(invoice?.deliveryLocation) ||
    placeOfDelivery ||
    billAddress ||
    ''
  const deliveryDate = clean(invoice?.deliveryDate)
  return { placeOfDelivery, shipToAddress, deliveryDate, billAddress }
}
