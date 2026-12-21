import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildInvoicePdf, buildKhataPdf } from './pdf.js'
import { TEMPLATES } from './templates.js'
import { gstStateLabel, formatInvoiceDate } from './money.js'

const base = {
  invoiceNo: '0001',
  date: '2026-08-20',
  customerName: 'Ramesh',
  templateId: 'classic',
  billType: 'gst',
  status: 'saved',
  items: [{ name: 'Cement', hsn: '2523', qty: 50, unit: 'bag', rate: 390, amount: 19500 }],
  totals: { subtotal: 19500, discount: 0, gstRate: 18, cgst: 1755, sgst: 1755, igst: 0, freight: 0, loading: 0, unloading: 0, grandTotal: 23010, billType: 'gst', mode: 'intra' },
  transport: {}
}
const company = { name: 'A.K TRADING COMPANY', gstin: '23AABCA0000A1Z5', address: 'Bhopal', phone: '', upiId: 'aktrading@upi', bankHolder: 'A.K Trading', bankName: 'SBI', bankAccount: '123456', bankIfsc: 'SBIN000' }
const customer = { name: 'Ramesh', mobile: '9826000000' }

test('buildInvoicePdf produces a valid PDF (classic)', async () => {
  const bytes = await buildInvoicePdf(base, company, customer, 'classic')
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-')
})

test('all 5 templates produce valid PDFs (GST mode)', async () => {
  for (const t of TEMPLATES) {
    const bytes = await buildInvoicePdf(base, company, customer, t.id)
    assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-', t.id + ' failed')
  }
})

test('all 5 templates produce valid PDFs (kaccha mode, with UPI QR)', async () => {
  for (const t of TEMPLATES) {
    const inv = { ...base, billType: 'kaccha', invoiceNo: '0001', totals: { ...base.totals, gstRate: 0, cgst: 0, sgst: 0, igst: 0, gst: 0, grandTotal: 19500, billType: 'kaccha' } }
    const bytes = await buildInvoicePdf(inv, company, customer, t.id)
    assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-', t.id + ' kaccha failed')
  }
})

test('cancelled invoice renders a watermark page', async () => {
  const bytes = await buildInvoicePdf({ ...base, status: 'cancelled' }, company, customer, 'classic')
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-')
})

test('multi-page invoice works across templates', async () => {
  const items = []
  for (let i = 0; i < 40; i++) items.push({ name: 'Item ' + i, hsn: '7214', qty: 1, unit: 'kg', rate: 10, amount: 10 })
  const inv = { ...base, items, totals: { ...base.totals, subtotal: 400, grandTotal: 472, cgst: 36, sgst: 36, igst: 0 } }
  for (const t of TEMPLATES) {
    const bytes = await buildInvoicePdf(inv, company, customer, t.id)
    assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-', t.id + ' multi failed')
  }
})

test('buildKhataPdf ledger renders', async () => {
  const invoices = [
    { id: 'a', invoiceNo: '0001', date: '2026-08-01', billType: 'gst', totals: { grandTotal: 1000 } },
    { id: 'b', invoiceNo: '0001', date: '2026-08-05', billType: 'kaccha', totals: { grandTotal: 500 } }
  ]
  const payments = [{ id: 'p', date: '2026-08-06', mode: 'UPI', amount: 600 }]
  const bytes = await buildKhataPdf(customer, invoices, payments, company)
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-')
})

test('premium boxed GST Tax Invoice renders with full target fields, inter-state, and empty edge cases', async () => {
  const mmsrCompany = {
    name: 'MMSR Tradecom Opc Private Limited',
    address: 'C/O SAURABH KUMAR OPPOSITE,AWADHPURI GATE Jabalpur',
    phone: '9753435135',
    email: 'monikagupta0212@gmail.com',
    gstin: '23AATCM5834A1ZJ',
    upiId: 'mmsr@uboi',
    bankName: 'Union Bank Of India, Shakti Bahvan Road,jabalpur',
    bankAccount: '571701010050457',
    bankIfsc: 'UBIN0557170',
    bankHolder: 'MMSR Tradecom OPC Private Limited'
  }
  const mmsrCustomer = {
    name: 'Shri balaji exteriors Pvt Ltd',
    address: 'Anil Jain Law Chamber Dubey Traders 22 Railway Station Road Vidisha bhim nagar',
    gstin: '23AAMCS2970A1ZL'
  }
  const inv = {
    invoiceNo: '30',
    date: '2026-02-01',
    customerName: 'Shri balaji exteriors Pvt Ltd',
    templateId: 'premium',
    billType: 'gst',
    paidAmount: 0,
    roundToRupee: true,
    items: [{ name: 'Sariya', hsn: '72142090', qty: 0.1508, unit: 'MT', rate: 47669.492, gstRate: 18 }],
    transport: { vehicleNo: 'mp 20 ZZ 7052', site: 'bhim nagar jabalpur', deliveryDate: '2026-02-01' }
  }
  const bytesIntra = await buildInvoicePdf(inv, mmsrCompany, mmsrCustomer, 'premium')
  assert.equal(Buffer.from(bytesIntra).subarray(0, 5).toString(), '%PDF-')

  const bytesInter = await buildInvoicePdf({ ...inv, mode: 'inter' }, mmsrCompany, mmsrCustomer, 'premium')
  assert.equal(Buffer.from(bytesInter).subarray(0, 5).toString(), '%PDF-')

  const bytesMinimal = await buildInvoicePdf({ invoiceNo: '1', date: '', items: [], totals: {} }, {}, {}, 'premium')
  assert.equal(Buffer.from(bytesMinimal).subarray(0, 5).toString(), '%PDF-')

  assert.equal(gstStateLabel('23AATCM5834A1ZJ'), '23-Madhya Pradesh')
  assert.equal(formatInvoiceDate('2026-02-01'), '01-02-2026')
})

test('premium boxed GST Tax Invoice handles multi-HSN, discount, freight, loading, and long names', async () => {
  const longCompany = {
    name: 'GARUDA BUILDING MATERIALS & INFRASTRUCTURE PRIVATE LIMITED',
    address: 'Plot 48, National Highway Bypass, Bilhari, Jabalpur (M.P.) - 482020',
    phone: '9826012345',
    email: 'billing@garuda.in',
    gstin: '23AABCG1234F1Z5',
    upiId: 'garuda@sbi',
    bankName: 'State Bank of India',
    bankAccount: '398201928374001',
    bankIfsc: 'SBIN0001234',
    bankHolder: 'GARUDA Building Materials Pvt Ltd',
    terms: 'Goods once sold will not be taken back.'
  }
  const longCustomer = {
    name: 'Apex Infrastructure & Commercial Builders Private Limited',
    address: 'Tower-B, Smart City Commercial Enclave, Vijay Nagar, Indore',
    gstin: '27AABCA9876C1Z2'
  }
  const multiInv = {
    invoiceNo: 'INV-2026-0842',
    date: '2026-11-14',
    customerName: longCustomer.name,
    templateId: 'premium',
    billType: 'gst',
    mode: 'inter',
    paidAmount: 50000,
    roundToRupee: true,
    discount: 1000,
    items: [
      { name: 'TMT Steel Sariya 12mm Fe-550D', hsn: '72142090', qty: 2500, unit: 'KG', rate: 58, gstRate: 18 },
      { name: 'ACC Gold Cement', hsn: '25232910', qty: 200, unit: 'Bag', rate: 390, gstRate: 28 },
      { name: 'Narmada Reti', hsn: '25051011', qty: 1, unit: 'Truck', rate: 18500, gstRate: 5 },
      { name: 'Red Clay Bricks', hsn: '69010010', qty: 3000, unit: 'Pcs', rate: 7.5, gstRate: 12 },
      { name: 'PVC Pipe', hsn: '39172310', qty: 150, unit: 'Pcs', rate: 85, gstRate: 18 }
    ],
    transport: { vehicleNo: 'MP 20 AB 1234', driverName: 'Ramu', lrNo: 'LR-4518', site: 'Indore', deliveryDate: '2026-11-15', freight: 3500, loading: 500 }
  }
  const bytes = await buildInvoicePdf(multiInv, longCompany, longCustomer, 'premium')
  assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-')
  assert.ok(bytes.length > 5000)
})

test('Devanagari customer/item names and ₹ symbols render cleanly across all 5 templates and Khata PDF', async () => {
  const hindiCompany = {
    name: 'श्री बालाजी ट्रेडर्स',
    address: 'मंडी रोड, जबलपुर',
    terms: 'भरोसे का नाम • ₹100% शुद्ध'
  }
  const hindiCustomer = {
    name: 'श्री सद्गुरु ट्रेडर्स',
    address: 'स्टेशन रोड, विदिशा',
    mobile: '9826000001'
  }
  const hindiInv = {
    invoiceNo: '0014',
    date: '2026-12-15',
    customerName: 'श्री सद्गुरु ट्रेडर्स',
    billType: 'kaccha',
    items: [
      { name: '8mm सरिया TMT', qty: 500, unit: 'kg', rate: 52.5, amount: 26250 },
      { name: 'सीमेंट ACC ₹390', qty: 10, unit: 'bag', rate: 390, amount: 3900 }
    ],
    transport: { driverName: 'रामू', site: 'सिहोरा रोड' }
  }
  for (const t of TEMPLATES) {
    const bytes = await buildInvoicePdf(hindiInv, hindiCompany, hindiCustomer, t.id)
    assert.equal(Buffer.from(bytes).subarray(0, 5).toString(), '%PDF-', t.id + ' hindi failed')
  }
  const khataBytes = await buildKhataPdf(hindiCustomer, [hindiInv], [{ date: '2026-12-15', mode: 'Cash ₹', amount: 5000 }], hindiCompany)
  assert.equal(Buffer.from(khataBytes).subarray(0, 5).toString(), '%PDF-')
})