import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  toKg,
  kgToUnit,
  toCementBags,
  sariyaBarWeightKg,
  calculateSariyaBundleWeight,
  calculateInvoiceTotals,
  calculateCommission,
  calculateInwardWeight,
  formatInvoiceNo,
  getNextSeqNo,
  zeroGapDeleteAndResequence,
  scopeByCompany,
  validateBackupJson,
  buildGstr1Csv,
  getCompanyBankAccounts,
  getDefaultBankAccount,
  getStateFromGstin,
  buildHsnSummary
} from './calc.js'
import {
  formatDinTareekh,
  formatINR,
  getFinancialYear,
  amountInWordsINR,
  buildWhatsAppUrl
} from './format.js'

test('unit conversions: bag/quintal/MT/kg', () => {
  assert.equal(toKg(100, 'bag'), 5000)
  assert.equal(toKg(2.5, 'MT'), 2500)
  assert.equal(toKg(3, 'quintal'), 300)
  assert.equal(kgToUnit(2500, 'MT'), 2.5)
  assert.equal(toCementBags(5, 'MT'), 100)
  assert.equal(toCementBags(75, 'bag'), 75)
})

test('sariya theoretical weight formula (8mm-32mm)', () => {
  const w12 = sariyaBarWeightKg(12, 12)
  // 144 / 162.2 * 12 = 10.6535 -> 10.65 kg
  assert.equal(w12, 10.65)
  const bundle = calculateSariyaBundleWeight(12, 5, 10, 12)
  assert.equal(bundle.totalBars, 50)
  assert.equal(bundle.totalKg, 532.5)
  assert.equal(bundle.totalMT, 0.53)
})

test('mixed-GST exact math: 18% steel + 28% cement (exclusive, intra-state)', () => {
  const result = calculateInvoiceTotals({
    billType: 'gst',
    mode: 'intra',
    taxMode: 'exclusive',
    roundToRupee: false,
    items: [
      { name: 'Fortune TMT 12mm', category: 'Sariya - Branded', qty: 1000, unit: 'kg', rate: 60, gstRate: 18 },
      { name: 'UltraTech Cement', category: 'Cement', qty: 100, unit: 'bag', rate: 380, gstRate: 28 }
    ]
  })
  // Steel: taxable 60,000, GST 18% = 10,800 (CGST 5400, SGST 5400)
  // Cement: taxable 38,000, GST 28% = 10,640 (CGST 5320, SGST 5320)
  assert.equal(result.taxableValue, 98000)
  assert.equal(result.cgst, 10720)
  assert.equal(result.sgst, 10720)
  assert.equal(result.igst, 0)
  assert.equal(result.gstTotal, 21440)
  assert.equal(result.grandTotal, 119440)
  assert.equal(result.gstBreakdown.length, 2)
  assert.equal(result.gstBreakdown[0].gstRate, 18)
  assert.equal(result.gstBreakdown[0].totalTax, 10800)
  assert.equal(result.gstBreakdown[1].gstRate, 28)
  assert.equal(result.gstBreakdown[1].totalTax, 10640)
})

test('mixed-GST with inter-state IGST, discount, freight, loading, round-off', () => {
  const result = calculateInvoiceTotals({
    billType: 'gst',
    mode: 'inter',
    taxMode: 'exclusive',
    discount: 1000,
    freight: 2500,
    loading: 500,
    roundToRupee: true,
    items: [
      { name: 'Raipur ISI 10mm', category: 'Sariya - ISI (Raipur)', qty: 1, unit: 'MT', rate: 50000, gstRate: 18 },
      { name: 'ACC Cement', category: 'Cement', qty: 100, unit: 'bag', rate: 400, gstRate: 28 }
    ]
  })
  assert.equal(result.discount, 1000)
  assert.equal(result.taxableValue, 89000)
  assert.equal(result.cgst, 0)
  assert.equal(result.sgst, 0)
  assert.ok(result.igst > 0)
  assert.equal(result.freight, 2500)
  assert.equal(result.loading, 500)
  assert.equal(Number.isInteger(result.grandTotal), true)
  assert.ok(Math.abs(result.roundOff) <= 0.5)
})

test('GST inclusive mode extracts exact taxable and tax', () => {
  const result = calculateInvoiceTotals({
    billType: 'gst',
    mode: 'intra',
    taxMode: 'inclusive',
    roundToRupee: true,
    items: [
      { name: 'Steel 12mm', category: 'Sariya - Branded', qty: 1, unit: 'kg', rate: 118, gstRate: 18 }
    ]
  })
  assert.equal(result.taxableValue, 100)
  assert.equal(result.cgst, 9)
  assert.equal(result.sgst, 9)
  assert.equal(result.grandTotal, 118)
})

test('Kaccha bill applies zero GST', () => {
  const result = calculateInvoiceTotals({
    billType: 'kaccha',
    items: [
      { name: 'Steel', qty: 100, unit: 'kg', rate: 55, gstRate: 18 },
      { name: 'Cement', qty: 20, unit: 'bag', rate: 370, gstRate: 28 }
    ]
  })
  assert.equal(result.gstTotal, 0)
  assert.equal(result.cgst, 0)
  assert.equal(result.sgst, 0)
  assert.equal(result.grandTotal, 12900)
})

test('dynamic multi-agent commission: steel ₹/kg + cement ₹/bag', () => {
  const agent = {
    id: 'ag1',
    name: 'Agent Alpha',
    active: true,
    steelRate: 0.3,
    steelRateType: 'kg',
    cementRate: 5,
    cementRateType: 'bag'
  }
  const items = [
    { name: 'Fortune TMT 12mm', category: 'Sariya - Branded', qty: 2.5, unit: 'MT', rate: 55000, taxableValue: 137500 },
    { name: 'UltraTech Cement', category: 'Cement', qty: 100, unit: 'bag', rate: 380, taxableValue: 38000 }
  ]
  const comm = calculateCommission(items, agent)
  assert.equal(comm.steelQtyKg, 2500)
  assert.equal(comm.steelComm, 750)
  assert.equal(comm.cementQtyBags, 100)
  assert.equal(comm.cementComm, 500)
  assert.equal(comm.totalComm, 1250)
})

test('dynamic multi-agent commission: steel ₹/MT + cement %', () => {
  const agent = {
    id: 'ag2',
    name: 'Agent Beta',
    active: true,
    steelRate: 400,
    steelRateType: 'mt',
    cementRate: 2,
    cementRateType: 'pct'
  }
  const items = [
    { name: 'Raipur ISI 16mm', category: 'Sariya - ISI (Raipur)', qty: 3000, unit: 'kg', rate: 52, taxableValue: 156000 },
    { name: 'Ambuja Cement', category: 'Cement', qty: 50, unit: 'bag', rate: 400, taxableValue: 20000 }
  ]
  const comm = calculateCommission(items, agent)
  assert.equal(comm.steelComm, 1200) // 3 MT * 400
  assert.equal(comm.cementComm, 400) // 2% of 20000
  assert.equal(comm.totalComm, 1600)
})

test('dynamic multi-agent commission: steel % + direct party = ₹0', () => {
  const pctAgent = {
    id: 'ag3',
    active: true,
    steelRate: 1.5,
    steelRateType: 'pct',
    cementRate: 0,
    cementRateType: 'bag'
  }
  const items = [
    { name: 'Angle', category: 'Structural Steel', qty: 1000, unit: 'kg', rate: 60, taxableValue: 60000 }
  ]
  assert.equal(calculateCommission(items, pctAgent).steelComm, 900)
  // Direct party (null agent) = ₹0
  assert.equal(calculateCommission(items, null).totalComm, 0)
  // Inactive agent = ₹0
  assert.equal(calculateCommission(items, { ...pctAgent, active: false }).totalComm, 0)
})

test('underweight challan vs kaanta weight math', () => {
  const under = calculateInwardWeight({
    challanWeight: 25,
    kaantaWeight: 24.72,
    weightUnit: 'MT',
    ratePerKg: 54
  })
  assert.equal(under.challanKg, 25000)
  assert.equal(under.kaantaKg, 24720)
  assert.equal(under.diffKg, -280)
  assert.equal(under.status, 'underweight')
  assert.equal(under.claimAmount, 15120) // 280 * 54

  const ok = calculateInwardWeight({
    challanWeight: 100,
    kaantaWeight: 100,
    weightUnit: 'bag',
    ratePerKg: 8
  })
  assert.equal(ok.diffKg, 0)
  assert.equal(ok.status, 'ok')
  assert.equal(ok.claimAmount, 0)

  const excess = calculateInwardWeight({
    challanWeight: 10,
    kaantaWeight: 10.05,
    weightUnit: 'MT'
  })
  assert.equal(excess.diffKg, 50)
  assert.equal(excess.status, 'excess')
  assert.equal(excess.claimAmount, 0)
})

test('strict companyId isolation and FY invoice numbering', () => {
  assert.equal(getFinancialYear('2026-12-23'), '26-27')
  assert.equal(getFinancialYear('2026-02-15'), '25-26')
  assert.equal(formatInvoiceNo({ shortCode: 'MMSR', billType: 'gst', dateIso: '2026-12-23', seqNo: 1 }), 'MMSR/26-27/001')
  assert.equal(formatInvoiceNo({ shortCode: 'AK', billType: 'gst', dateIso: '2026-12-23', seqNo: 7 }), 'AK/26-27/007')
  assert.equal(formatInvoiceNo({ shortCode: 'MMSR', billType: 'kaccha', dateIso: '2026-12-23', seqNo: 3 }), 'K-003')

  const records = [
    { id: '1', companyId: 'mmsr', billType: 'gst', fy: '26-27', seqNo: 1 },
    { id: '2', companyId: 'mmsr', billType: 'gst', fy: '26-27', seqNo: 2 },
    { id: '3', companyId: 'ak', billType: 'gst', fy: '26-27', seqNo: 1 }
  ]
  assert.equal(scopeByCompany(records, 'mmsr').length, 2)
  assert.equal(scopeByCompany(records, 'ak').length, 1)
  assert.equal(scopeByCompany(records, '').length, 0)
  assert.equal(getNextSeqNo(records, 'mmsr', 'gst', '2026-12-23'), 3)
  assert.equal(getNextSeqNo(records, 'ak', 'gst', '2026-12-23'), 2)
})

test('zero-gap delete & re-sequence protects Pakka GST unless overridden', () => {
  const list = [
    { id: 'k1', companyId: 'mmsr', billType: 'kaccha', seqNo: 1, invoiceNo: 'K-001', date: '2026-12-01' },
    { id: 'k2', companyId: 'mmsr', billType: 'kaccha', seqNo: 2, invoiceNo: 'K-002', date: '2026-12-02' },
    { id: 'k3', companyId: 'mmsr', billType: 'kaccha', seqNo: 3, invoiceNo: 'K-003', date: '2026-12-03' },
    { id: 'g1', companyId: 'mmsr', billType: 'gst', fy: '26-27', seqNo: 1, invoiceNo: 'MMSR/26-27/001', date: '2026-12-01' },
    { id: 'g2', companyId: 'mmsr', billType: 'gst', fy: '26-27', seqNo: 2, invoiceNo: 'MMSR/26-27/002', date: '2026-12-02' }
  ]

  // Kaccha safe delete + zero-gap re-sequence
  const kacchaRes = zeroGapDeleteAndResequence({
    invoices: list,
    deleteId: 'k2',
    companyId: 'mmsr',
    shortCode: 'MMSR'
  })
  assert.equal(kacchaRes.ok, true)
  assert.deepEqual(
    kacchaRes.resequenced.map((x) => x.invoiceNo),
    ['K-001', 'K-002']
  )

  // Pakka GST blocked without override
  const gstBlocked = zeroGapDeleteAndResequence({
    invoices: list,
    deleteId: 'g1',
    companyId: 'mmsr',
    shortCode: 'MMSR',
    allowPakkaOverride: false
  })
  assert.equal(gstBlocked.ok, false)

  // Pakka GST allowed with explicit admin override
  const gstForced = zeroGapDeleteAndResequence({
    invoices: list,
    deleteId: 'g1',
    companyId: 'mmsr',
    shortCode: 'MMSR',
    allowPakkaOverride: true
  })
  assert.equal(gstForced.ok, true)
  assert.deepEqual(
    gstForced.resequenced.map((x) => x.invoiceNo),
    ['MMSR/26-27/001']
  )
})

test('Din + Tareekh, INR format, amount in words, WhatsApp URL', () => {
  assert.equal(formatDinTareekh('2026-12-23'), 'Budhwaar, 23-12-2026')
  assert.equal(formatINR(245800), '₹2,45,800')
  assert.equal(formatINR(-280), '-₹280')
  assert.equal(amountInWordsINR(218450), 'Two Lakh Eighteen Thousand Four Hundred Fifty Rupees Only')
  assert.ok(buildWhatsAppUrl('9876543210', 'Hello ₹100').startsWith('https://wa.me/919876543210?text='))
})

test('backup JSON validation & GSTR-1 CSV export', () => {
  assert.equal(validateBackupJson(null).valid, false)
  assert.equal(validateBackupJson({ app: 'other' }).valid, false)
  assert.equal(
    validateBackupJson({
      app: 'mmsr-ak-trade-os',
      tables: { companies: [{ id: 'mmsr' }], invoices: [] }
    }).valid,
    true
  )
  assert.equal(
    validateBackupJson({
      app: 'mmsr-ak-trade-os',
      tables: { companies: [], invoices: [] }
    }).valid,
    false
  )

  const csv = buildGstr1Csv(
    [
      {
        invoiceNo: 'MMSR/26-27/001',
        date: '2026-12-23',
        billType: 'gst',
        mode: 'intra',
        partyId: 'p1',
        partyName: 'Ganesh Traders',
        grandTotal: 11800,
        status: 'saved',
        items: [{ hsn: '7214', name: 'Sariya 12mm', qty: 200, unit: 'kg', taxableValue: 10000, gstRate: 18, cgst: 900, sgst: 900, igst: 0 }]
      },
      {
        invoiceNo: 'K-001',
        date: '2026-12-23',
        billType: 'kaccha',
        items: []
      }
    ],
    new Map([['p1', { gstin: '23ABCDE1234F1Z5' }]])
  )
  const lines = csv.split('\n')
  assert.equal(lines.length, 2) // header + 1 GST row (kaccha excluded)
  assert.ok(lines[1].includes('MMSR/26-27/001'))
  assert.ok(lines[1].includes('23ABCDE1234F1Z5'))
})

test('calculateCommission: explicit category takes precedence over name heuristic', () => {
  const agent = {
    id: 'ag_cat',
    active: true,
    steelRate: 1,
    steelRateType: 'kg',
    cementRate: 10,
    cementRateType: 'bag'
  }
  const items = [
    // Steel item whose name happens to contain "cement" must still be counted as Steel
    { name: 'Cement Coated Steel Rod', category: 'Sariya - Branded', qty: 100, unit: 'kg', rate: 60, taxableValue: 6000 },
    // Cement item whose name happens to contain "steel" must still be counted as Cement
    { name: 'Steel Grade Cement', category: 'Cement', qty: 20, unit: 'bag', rate: 400, taxableValue: 8000 }
  ]
  const comm = calculateCommission(items, agent)
  assert.equal(comm.steelQtyKg, 100)
  assert.equal(comm.steelComm, 100)
  assert.equal(comm.cementQtyBags, 20)
  assert.equal(comm.cementComm, 200)
  assert.equal(comm.totalComm, 300)
})

test('dynamic multi-agent commission: steel ₹/MT + cement ₹/MT', () => {
  const agent = {
    id: 'ag_mt',
    name: 'Agent Gamma',
    active: true,
    steelRate: 500,
    steelRateType: 'mt',
    cementRate: 120,
    cementRateType: 'mt'
  }
  const items = [
    { name: 'TMT 12mm', category: 'Sariya - Branded', qty: 2, unit: 'MT', rate: 55000, taxableValue: 110000 },
    { name: 'UltraTech Cement', category: 'Cement', qty: 100, unit: 'bag', rate: 380, taxableValue: 38000 }
  ]
  const comm = calculateCommission(items, agent)
  assert.equal(comm.steelQtyKg, 2000)
  assert.equal(comm.steelComm, 1000) // 2 MT * 500
  assert.equal(comm.cementQtyBags, 100)
  assert.equal(comm.cementComm, 600) // 100 bags = 5000 kg = 5 MT * 120
  assert.equal(comm.totalComm, 1600)
})

test('getFinancialYear fallback uses valid local FY format', () => {
  const fy = getFinancialYear(undefined)
  assert.match(fy, /^\d{2}-\d{2}$/)
  const now = new Date()
  const expectedStart = now.getMonth() + 1 >= 4 ? now.getFullYear() : now.getFullYear() - 1
  assert.equal(fy, `${String(expectedStart).slice(-2)}-${String(expectedStart + 1).slice(-2)}`)
})

test('buildGstr1Csv prefers invoice partyGstin snapshot and includes placeOfDelivery', () => {
  const csv = buildGstr1Csv(
    [
      {
        invoiceNo: 'MMSR/26-27/005',
        date: '2026-12-24',
        billType: 'gst',
        mode: 'inter',
        partyId: 'p1',
        partyName: 'Shree Balaji Steels',
        partyGstin: '27NEWGS9999F1Z8',
        placeOfDelivery: 'Nagpur, Maharashtra',
        grandTotal: 11800,
        status: 'saved',
        items: [{ hsn: '7214', name: 'TMT 12mm', qty: 200, unit: 'kg', taxableValue: 10000, gstRate: 18, cgst: 0, sgst: 0, igst: 1800 }]
      }
    ],
    new Map([['p1', { gstin: '23OLDGS1111F1Z1' }]])
  )
  const lines = csv.split('\n')
  assert.equal(lines.length, 2)
  assert.ok(lines[0].includes('Place of Delivery / Supply'))
  assert.ok(lines[1].includes('27NEWGS9999F1Z8'))
  assert.ok(!lines[1].includes('23OLDGS1111F1Z1'))
  assert.ok(lines[1].includes('Nagpur, Maharashtra'))
})

test('multi-bank accounts: array, default selection, explicit empty, legacy fallback', () => {
  assert.deepEqual(getCompanyBankAccounts(null), [])
  assert.equal(getDefaultBankAccount(null), null)

  // Explicit empty array stays empty (does NOT resurrect legacy fields)
  assert.deepEqual(
    getCompanyBankAccounts({ bankName: 'Old Bank', bankAccount: '123', bankAccounts: [] }),
    []
  )

  // Legacy single fields migrate automatically when bankAccounts is undefined
  const legacy = getCompanyBankAccounts({
    bankHolder: 'MMSR',
    bankName: 'SBI Main',
    bankAccount: '11112222',
    bankIfsc: 'SBIN0001234',
    upiId: 'mmsr@sbi'
  })
  assert.equal(legacy.length, 1)
  assert.equal(legacy[0].bankName, 'SBI Main')
  assert.equal(legacy[0].isDefault, true)

  // Multiple bank accounts return default one
  const multiCompany = {
    bankAccounts: [
      { id: 'b1', label: 'SBI CC', bankAccount: '111', isDefault: false },
      { id: 'b2', label: 'HDFC Current', bankAccount: '222', isDefault: true },
      { id: 'b3', label: 'ICICI OD', bankAccount: '333', isDefault: false }
    ]
  }
  assert.equal(getCompanyBankAccounts(multiCompany).length, 3)
  assert.equal(getDefaultBankAccount(multiCompany).id, 'b2')
})

test('getStateFromGstin & buildHsnSummary', () => {
  assert.deepEqual(getStateFromGstin('23ABCDE1234F1Z5'), { code: '23', name: 'Madhya Pradesh' })
  assert.deepEqual(getStateFromGstin('27XYZAB1234C1Z2'), { code: '27', name: 'Maharashtra' })
  assert.equal(getStateFromGstin(''), null)
  assert.equal(getStateFromGstin('99INVALID'), null)

  const summary = buildHsnSummary([
    { hsn: '7214', gstRate: 18, qty: 1000, taxableValue: 50000, cgst: 4500, sgst: 4500, igst: 0 },
    { hsn: '7214', gstRate: 18, qty: 500, taxableValue: 25000, cgst: 2250, sgst: 2250, igst: 0 },
    { hsn: '2523', gstRate: 28, qty: 100, taxableValue: 38000, cgst: 5320, sgst: 5320, igst: 0 }
  ])
  assert.equal(summary.length, 2)
  assert.equal(summary[0].hsn, '2523')
  assert.equal(summary[0].totalTax, 10640)
  assert.equal(summary[1].hsn, '7214')
  assert.equal(summary[1].qty, 1500)
  assert.equal(summary[1].taxable, 75000)
  assert.equal(summary[1].totalTax, 13500)
})
