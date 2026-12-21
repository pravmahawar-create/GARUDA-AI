import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'

import { db, recordStockOutForInvoice, saveCompany } from '../db.js'
import { exportAll, importAll, COLLECTIONS } from './backup.js'
import { computeGstr1, computeGstr2, computeGstr3B } from './gstReports.js'
import { buildGstr1DetailedCsv, buildGstr2Csv, buildGstr3BCsv } from './csv.js'
import { parseInvoiceText } from './ocr.js'
import { calcBill } from './money.js'
import { syncNow } from './sync.js'
import { speak, isTtsMuted, setTtsMuted } from './tts.js'

test('BACKUP: exportAll & importAll cover all 14 Dexie tables and JSON string parsing', async () => {
  assert.equal(COLLECTIONS.length, 14)
  await db.open()
  await db.companies.put({ id: 'comp-b1', name: 'Test Steel Co', gstin: '23AAAAA0000A1Z5', gstRate: 18, nextInvoiceNo: 1, nextKacchaNo: 1 })
  await db.vehicles.put({ id: 'veh-b1', number: 'MP20AB1234', type: 'Truck', capacity: 10000, unit: 'kg', companyId: 'comp-b1', active: true })
  await db.suppliers.put({ id: 'sup-b1', name: 'UltraTech Depot', gstin: '23BBBBB1111B1Z6', phone: '9876543210', address: 'Jabalpur', companyId: 'comp-b1' })

  const exported = await exportAll()
  for (const name of COLLECTIONS) {
    assert.ok(Array.isArray(exported[name]), `Missing collection ${name} in exportAll`)
  }
  const jsonStr = JSON.stringify(exported)

  await db.vehicles.clear()
  await db.suppliers.clear()
  const res = await importAll(jsonStr)
  assert.equal(res.restored, true)
  assert.equal((await db.vehicles.toArray()).length, 1)
  assert.equal((await db.suppliers.toArray()).length, 1)

  await assert.rejects(() => importAll('not-valid-json{{{'), /parse/i)
  await assert.rejects(() => importAll({ _meta: { app: 'other' } }), /sahi backup/i)
})

test('MONEY: calcBill supports per-item GST% and tax-inclusive rates', () => {
  const res = calcBill(
    [
      { name: 'Cement', qty: 10, unit: 'bag', rate: 354, gstRate: 18, priceIncludesTax: true },
      { name: 'Bricks', qty: 100, unit: 'piece', rate: 10, gstRate: 5, priceIncludesTax: false }
    ],
    { billType: 'gst', mode: 'intra' }
  )
  assert.equal(res.lines.length, 2)
  // 10 * 354 = 3540 inclusive of 18% -> taxable = 3000, gst = 540
  assert.equal(res.lines[0].taxableAmount, 3000)
  assert.equal(res.lines[0].gst, 540)
  // 100 * 10 = 1000 exclusive of 5% -> taxable = 1000, gst = 50
  assert.equal(res.lines[1].taxableAmount, 1000)
  assert.equal(res.lines[1].gst, 50)
  assert.equal(res.taxable, 4000)
  assert.equal(res.gst, 590)
  assert.equal(res.cgst, 295)
  assert.equal(res.sgst, 295)
  assert.equal(res.grandTotal, 4590)
})

test('GST: GSTR-1, GSTR-2, GSTR-3B and CSV exports', () => {
  const company = { id: 'c1', name: 'Garuda Traders', gstin: '23AAAAA0000A1Z5', gstRate: 18 }
  const customersById = {
    custB2B: { id: 'custB2B', name: 'Ramesh Infra', gstin: '23CCCCC2222C1Z7' },
    custB2CS: { id: 'custB2CS', name: 'Suresh', gstin: '' }
  }
  const invoices = [
    // B2B Outward
    {
      id: 'i1', invoiceNo: '0001', date: '2026-08-10', direction: 'sale', billType: 'gst', status: 'saved',
      customerId: 'custB2B', customerName: 'Ramesh Infra', customerGstin: '23CCCCC2222C1Z7',
      items: [{ name: 'Cement', qty: 100, unit: 'bag', rate: 300, hsn: '2523', taxableAmount: 30000, cgst: 2700, sgst: 2700, igst: 0 }],
      totals: { taxable: 30000, cgst: 2700, sgst: 2700, igst: 0, grandTotal: 35400, mode: 'intra' }
    },
    // B2C Large Outward (> 2.5L inter-state)
    {
      id: 'i2', invoiceNo: '0002', date: '2026-08-11', direction: 'sale', billType: 'gst', status: 'saved',
      customerId: 'custB2CS', customerName: 'Big Buyer', customerGstin: '',
      items: [{ name: 'TMT Steel', qty: 5000, unit: 'kg', rate: 60, hsn: '7214', taxableAmount: 300000, cgst: 0, sgst: 0, igst: 54000 }],
      totals: { taxable: 300000, cgst: 0, sgst: 0, igst: 54000, grandTotal: 354000, mode: 'inter' }
    },
    // Kaccha (must be excluded from GSTR-1)
    {
      id: 'i3', invoiceNo: '0001', date: '2026-08-12', direction: 'sale', billType: 'kaccha', status: 'saved',
      customerId: 'custB2CS', customerName: 'Cash',
      items: [], totals: { taxable: 5000, cgst: 0, sgst: 0, igst: 0, grandTotal: 5000 }
    },
    // Purchase Bill (GSTR-2)
    {
      id: 'p1', invoiceNo: 'SUP-99', date: '2026-08-05', direction: 'purchase', billType: 'gst', status: 'saved',
      customerName: 'ACC Depot', customerGstin: '23DDDDD3333D1Z8',
      items: [{ name: 'Cement', qty: 100, unit: 'bag', rate: 250, hsn: '2523' }],
      totals: { taxable: 25000, cgst: 2250, sgst: 2250, igst: 0, grandTotal: 29500 }
    }
  ]

  const stockTxs = [
    // Linked to p1 -> must NOT be double counted in GSTR-2
    { id: 1, movementType: 'stock_in', gstStatus: 'gst', referenceId: 'p1', date: '2026-08-05', quantity: 100, rate: 250 },
    // Unlinked GST inward -> MUST be included in GSTR-2
    { id: 2, movementType: 'stock_in', gstStatus: 'gst', supplierName: 'Tata Steel', invoiceNo: 'TS-12', date: '2026-08-06', quantity: 100, rate: 100 }
  ]

  const g1 = computeGstr1(invoices, company, customersById, '2026-08')
  assert.equal(g1.count, 2)
  assert.equal(g1.b2b.length, 1)
  assert.equal(g1.b2cl.length, 1)
  assert.equal(g1.b2cs.length, 0)
  assert.equal(g1.taxable, 330000)
  assert.equal(g1.cgst, 2700)
  assert.equal(g1.sgst, 2700)
  assert.equal(g1.igst, 54000)
  assert.equal(g1.hsnSummary.length, 2)

  const g2 = computeGstr2(invoices, stockTxs, company, '2026-08')
  assert.equal(g2.count, 2) // p1 + unlinked tx id=2
  assert.equal(g2.taxable, 35000) // 25000 + 10000
  assert.equal(g2.cgst, 3150) // 2250 + 900
  assert.equal(g2.sgst, 3150) // 2250 + 900

  const g3b = computeGstr3B(g1, g2)
  assert.equal(g3b.outward.totalTax, 59400)
  assert.equal(g3b.itc.totalItc, 6300)
  assert.equal(g3b.payable.cgst, 0) // 2700 - 3150 clamped to 0
  assert.equal(g3b.payable.sgst, 0)
  assert.equal(g3b.payable.igst, 54000)

  assert.match(buildGstr1DetailedCsv(g1, company), /B2B/)
  assert.match(buildGstr1DetailedCsv(g1, company), /HSN/)
  assert.match(buildGstr2Csv(g2, company), /ACC Depot/)
  assert.match(buildGstr3BCsv(g3b, '2026-08', company), /Net Tax Payable/)
})

test('OCR: parseInvoiceText extracts GSTIN, invoiceNo, date, party, items, totals', () => {
  const sample = [
    'TAX INVOICE',
    'Party: Sharma Builders',
    'GSTIN: 23AAAAA0000A1Z5',
    'Invoice No: INV-2026-07',
    'Date: 15/08/2026',
    'Mobile: 9876543210',
    'ACC Cement 50 bag @ 390 = 19500',
    'TMT Steel 12mm 100 kg @ 60 = 6000',
    'CGST 2295',
    'SGST 2295',
    'Grand Total: 30090',
    'Vehicle: MP20AB1234'
  ].join('\n')

  const parsed = parseInvoiceText(sample)
  assert.equal(parsed.invoice.invoiceNo, 'INV-2026-07')
  assert.equal(parsed.invoice.date, '2026-08-15')
  assert.equal(parsed.invoice.sellerGstin, '23AAAAA0000A1Z5')
  assert.equal(parsed.items.length, 2)
  assert.equal(parsed.items[0].qty, 50)
  assert.equal(parsed.items[0].unit, 'bag')
  assert.equal(parsed.items[0].rate, 390)
  assert.equal(parsed.tax.cgst, 2295)
  assert.equal(parsed.tax.grandTotal, 30090)
  assert.equal(parsed.transport.vehicleNo, 'MP20AB1234')
  assert.ok(parsed.confidence >= 0.7)

  // Empty input must never throw
  const empty = parseInvoiceText('')
  assert.equal(empty.items.length, 0)
  assert.equal(empty.confidence, 0)
})

test('STOCK DEDUCTION: recordStockOutForInvoice deducts qty & logs transaction', async () => {
  await db.open()
  const comp = await saveCompany({ id: 'comp-stk-1', name: 'Stock Test Co' })
  await db.items.put({ id: 'itm-s1', name: 'UltraTech Cement', unit: 'bag', rate: 390, category: 'cement', qty: 40, companyId: comp.id })

  await recordStockOutForInvoice(
    comp.id,
    { id: 'inv-s1', invoiceNo: '0010', date: '2026-08-15', billType: 'gst' },
    [{ name: 'UltraTech Cement', qty: 15, unit: 'bag', rate: 390 }]
  )
  const updated = await db.items.get('itm-s1')
  assert.equal(updated.qty, 25)
  const txs = await db.stockTransactions.where('itemId').equals('itm-s1').toArray()
  assert.ok(txs.some((t) => t.movementType === 'stock_out' && t.quantity === 15))
})

test('SYNC & TTS: syncNow returns numeric queued & tts mute state works safely', async () => {
  const s = await syncNow()
  assert.equal(typeof s.queued, 'number')
  setTtsMuted(true)
  assert.equal(isTtsMuted(), true)
  const spoke = await speak('Test')
  assert.equal(spoke, false)
  setTtsMuted(false)
})
