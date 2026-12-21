import { test } from 'node:test'
import assert from 'node:assert/strict'
import { calcBill, inr, amountInWords } from './money.js'

test('calcBill: cement + steel with 18% GST', () => {
  const items = [
    { name: 'Cement', qty: 50, rate: 390, unit: 'bag' },
    { name: 'TMT', qty: 2, rate: 58000, unit: 'ton' }
  ]
  const t = calcBill(items, { gstRate: 18 })
  assert.equal(t.subtotal, 135500)
  assert.equal(t.gst, 24390)
  assert.equal(t.cgst, 12195)
  assert.equal(t.sgst, 12195)
  assert.equal(t.igst, 0)
  assert.equal(t.grandTotal, 159890)
})

test('calcBill: IGST for inter-state (50/50 nahi, full IGST)', () => {
  const t = calcBill([{ name: 'Cement', qty: 50, rate: 390 }], { gstRate: 18, mode: 'inter' })
  assert.equal(t.cgst, 0)
  assert.equal(t.sgst, 0)
  assert.equal(t.igst, 3510)
  assert.equal(t.grandTotal, 23010)
})

test('calcBill: kaccha bill = 0% GST, transport on top', () => {
  const t = calcBill([{ name: 'Cement', qty: 50, rate: 390 }], {
    billType: 'kaccha',
    gstRate: 18,
    transport: { freight: 2500 }
  })
  assert.equal(t.gst, 0)
  assert.equal(t.cgst, 0)
  assert.equal(t.sgst, 0)
  assert.equal(t.igst, 0)
  assert.equal(t.grandTotal, 19500 + 2500)
})

test('calcBill: zero qty lines ignored', () => {
  const items = [
    { name: 'A', qty: 0, rate: 100 },
    { name: 'B', qty: 3, rate: 10 }
  ]
  const t = calcBill(items, { gstRate: 18 })
  assert.equal(t.subtotal, 30)
  assert.equal(t.grandTotal, 35.4)
})

test('calcBill: transport charges added on top', () => {
  const t = calcBill([{ name: 'A', qty: 1, rate: 100 }], {
    gstRate: 18,
    transport: { freight: 2500, loading: 200, unloading: 100 }
  })
  assert.equal(t.subtotal, 100)
  assert.equal(t.grandTotal, 100 + 18 + 2500 + 200 + 100)
})

test('calcBill: discount reduces taxable', () => {
  const t = calcBill([{ name: 'A', qty: 10, rate: 100 }], { gstRate: 18, discount: 50 })
  assert.equal(t.subtotal, 1000)
  assert.equal(t.taxable, 950)
  assert.equal(t.grandTotal, 1121)
})

test('inr: Indian grouping', () => {
  assert.equal(inr(159890), '1,59,890')
  assert.equal(inr(1000000), '10,00,000')
})

test('amountInWords', () => {
  assert.equal(amountInWords(0), 'Zero Rupees Only')
  assert.equal(amountInWords(135500), 'One Lakh Thirty Five Thousand Five Hundred Rupees Only')
  assert.equal(amountInWords(35.4), 'Thirty Five Rupees and Forty Paise Only')
  assert.equal(amountInWords(1888), 'One Thousand Eight Hundred Eighty Eight Rupees Only')
  assert.equal(amountInWords(24960), 'Twenty Four Thousand Nine Hundred Sixty Rupees Only')
  assert.equal(amountInWords(233595), 'Two Lakh Thirty Three Thousand Five Hundred Ninety Five Rupees Only')
  assert.equal(amountInWords(57997200), 'Five Crore Seventy Nine Lakh Ninety Seven Thousand Two Hundred Rupees Only')
  assert.equal(amountInWords(60144800), 'Six Crore One Lakh Forty Four Thousand Eight Hundred Rupees Only')
})

// ============================================================================
// CANONICAL INVOICE ENGINE TEST SUITE (ChatGPT Mission Scenarios)
// ============================================================================

test('calcBill [Mission 1]: Multi-product heterogeneous GST rates (28%, 18%, 12%, 5%)', () => {
  const items = [
    { name: 'TMT Steel 12mm', qty: 2500, rate: 58, unit: 'kg', gstRate: 18 },
    { name: 'ACC Gold Cement', qty: 200, rate: 390, unit: 'bag', gstRate: 28 },
    { name: 'River Sand', qty: 1, rate: 18500, unit: 'truck', gstRate: 5 },
    { name: 'Red Bricks', qty: 3000, rate: 7.5, unit: 'piece', gstRate: 12 }
  ]
  const t = calcBill(items, { transport: { freight: 3500 }, mode: 'intra' })
  assert.equal(t.subtotal, 264000)
  assert.equal(t.taxable, 264000)
  // Tax: 145000*0.18 (26100) + 78000*0.28 (21840) + 18500*0.05 (925) + 22500*0.12 (2700) = 51565
  assert.equal(t.gst, 51565)
  assert.equal(t.cgst, 25782.5)
  assert.equal(t.sgst, 25782.5)
  assert.equal(t.igst, 0)
  assert.equal(t.freight, 3500)
  assert.equal(t.grandTotal, 264000 + 51565 + 3500) // 3,19,065.00 exact match to our loved invoice!
})

test('calcBill [Mission 2]: GST-inclusive rate extraction (Mandi gross pricing)', () => {
  // If merchant quotes ₹390 per bag inclusive of 28% GST
  const items = [
    { name: 'ACC Cement', qty: 100, rate: 390, unit: 'bag', gstRate: 28, priceIncludesTax: true }
  ]
  const t = calcBill(items)
  // Gross = 39,000. Taxable = 39000 / 1.28 = 30468.75. GST = 8531.25.
  assert.equal(t.lines[0].taxableAmount, 30468.75)
  assert.equal(t.lines[0].gst, 8531.25)
  assert.equal(t.lines[0].totalAmount, 39000)
  assert.equal(t.grandTotal, 39000)
})

test('calcBill [Mission 3]: Decimal quantities (Weighbridge kanta slip weights)', () => {
  // 14.85 metric tonnes of steel @ ₹58,200 per tonne
  const items = [
    { name: 'TMT Sariya Truckload', qty: 14.85, rate: 58200, unit: 'ton', gstRate: 18 }
  ]
  const t = calcBill(items, { mode: 'intra' })
  assert.equal(t.subtotal, 864270)
  assert.equal(t.gst, 155568.6)
  assert.equal(t.cgst, 77784.3)
  assert.equal(t.sgst, 77784.3)
  assert.equal(t.grandTotal, 1019838.6)
})

test('calcBill [Mission 4]: Inter-state IGST calculation across different states', () => {
  const items = [
    { name: 'Steel Billets', qty: 10, rate: 45000, unit: 'ton', gstRate: 18 }
  ]
  const t = calcBill(items, { mode: 'inter' })
  assert.equal(t.subtotal, 450000)
  assert.equal(t.cgst, 0)
  assert.equal(t.sgst, 0)
  assert.equal(t.igst, 81000)
  assert.equal(t.grandTotal, 531000)
})

test('calcBill [Mission 5]: Rounding adjustment (roundOff field)', () => {
  const items = [
    { name: 'Odd Price Item', qty: 3, rate: 33.33, unit: 'piece', gstRate: 18 }
  ]
  // Taxable: 99.99, GST 18%: 18.00. Raw total: 117.99
  const t = calcBill(items, { roundToRupee: true })
  assert.equal(t.rawGrandTotal, 117.99)
  assert.equal(t.roundOff, 0.01)
  assert.equal(t.grandTotal, 118)
})

test('calcBill [Mission 6]: Discount proportionally applied to heterogeneous tax items', () => {
  const items = [
    { name: 'Item 18%', qty: 1, rate: 1000, gstRate: 18 },
    { name: 'Item 28%', qty: 1, rate: 1000, gstRate: 28 }
  ]
  // Subtotal = 2000. Discount = 200 (10% discount).
  // Taxable = 1800. Discounted Item 1: 900 @ 18% = 162. Discounted Item 2: 900 @ 28% = 252.
  // Total GST = 414.
  const t = calcBill(items, { discount: 200, mode: 'intra' })
  assert.equal(t.subtotal, 2000)
  assert.equal(t.taxable, 1800)
  assert.equal(t.gst, 414)
  assert.equal(t.grandTotal, 1800 + 414)
})
