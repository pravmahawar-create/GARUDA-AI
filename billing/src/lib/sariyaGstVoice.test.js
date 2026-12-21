import { test } from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import { db } from '../db.js'
import { parseLocal, extractItems } from './voice.js'
import { ConversationManager } from './conversation.js'
import { executeCreateBill } from './voiceExecutor.js'

const COMPANY = { id: 'comp-sariya-test', name: 'Test Steel Co', gstRate: 18, state: 'Madhya Pradesh' }

test('sariya: parses exact multi-size command with decimal rates and kg units', () => {
  const cmd = 'shree satguru traders ka bill bana do 8mm 500 kg 52.5 , 10 mm 500 kg 50, 12 mm 500 kg 50'
  const parsed = parseLocal(cmd)
  assert.equal(parsed.intent, 'create_bill')
  assert.equal(parsed.customer.name.toLowerCase(), 'shree satguru traders')
  assert.equal(parsed.items.length, 3)
  assert.deepEqual(parsed.items[0], { name: '8mm TMT Steel', qty: 500, unit: 'kg', rate: 52.5 })
  assert.deepEqual(parsed.items[1], { name: '10mm TMT Steel', qty: 500, unit: 'kg', rate: 50 })
  assert.deepEqual(parsed.items[2], { name: '12mm TMT Steel', qty: 500, unit: 'kg', rate: 50 })
  assert.deepEqual(parsed.missing, [])
})

test('sariya: asks with GST / without GST and executes Non-GST bill cleanly', async () => {
  await db.invoices.clear()
  await db.customers.clear()
  const cm = new ConversationManager()
  const id = cm.newConversation()
  const ctx = { customers: [], stockItems: [], company: COMPANY }

  const cmd = 'shree satguru traders ka bill bana do 8mm 500 kg 52.5 , 10 mm 500 kg 50, 12 mm 500 kg 50'
  const t1 = await cm.processTurn(id, cmd, parseLocal(cmd), ctx)
  assert.equal(t1.status, 'needs_info')
  assert.deepEqual(t1.missing, ['billType'])
  assert.match(t1.message, /with gst.*without gst/i)

  const t2 = await cm.processTurn(id, 'without gst', parseLocal('without gst'), ctx)
  assert.equal(t2.status, 'needs_confirm')
  assert.equal(t2.renderDraft.billType, 'kaccha')
  assert.equal(t2.renderDraft.items.length, 3)
  assert.match(t2.message, /76250/)

  const t3 = await cm.processTurn(id, 'haan', parseLocal('haan'), ctx)
  assert.equal(t3.status, 'execute')
  const draft = cm.draftForExecution(id)
  const { invoice, totals } = await executeCreateBill(draft, COMPANY)
  assert.equal(invoice.billType, 'kaccha')
  assert.equal(invoice.items.length, 3)
  assert.equal(totals.grandTotal, 76250)
})

test('sariya: inline "without gst" and "with gst" in same turn does not drop items or misclassify', async () => {
  const cm = new ConversationManager()
  const id1 = cm.newConversation()
  const ctx = { customers: [], stockItems: [], company: COMPANY }
  const cmdWithout = 'shree satguru traders ka bill bana do 8mm 500 kg 52.5 , 10 mm 500 kg 50 without gst'
  const r1 = await cm.processTurn(id1, cmdWithout, parseLocal(cmdWithout), ctx)
  assert.equal(r1.status, 'needs_confirm')
  assert.equal(r1.renderDraft.billType, 'kaccha')
  assert.equal(r1.renderDraft.items.length, 2)

  const id2 = cm.newConversation()
  const cmdWith = 'shree satguru traders ka bill bana do 8mm 500 kg 52.5 , 10 mm 500 kg 50 with gst'
  const r2 = await cm.processTurn(id2, cmdWith, parseLocal(cmdWith), ctx)
  assert.equal(r2.status, 'needs_info')
  assert.deepEqual(r2.missing, ['gstin'])
})

test('sariya edge cases: next size or next item qty is never mistaken for rate', () => {
  const items1 = extractItems('8mm 500 kg 10mm 500 kg')
  assert.equal(items1.length, 2)
  assert.equal(items1[0].rate, 0)
  assert.equal(items1[1].rate, 0)

  const items2 = extractItems('8mm 500 kg 50 bag cement')
  assert.equal(items2.length, 2)
  assert.equal(items2[0].name, '8mm TMT Steel')
  assert.equal(items2[0].rate, 0)
  assert.equal(items2[1].name, 'Cement')
  assert.equal(items2[1].qty, 50)
})

test('sariya Devanagari Hindi: parses multi-size kg and decimal rate', () => {
  const parsed = parseLocal('श्री सतगुरु ट्रेडर्स का बिल बना दो 8 एमएम 500 किलो 52.5, 10 एमएम 500 किलो 50')
  assert.equal(parsed.intent, 'create_bill')
  assert.equal(parsed.items.length, 2)
  assert.equal(parsed.items[0].name, '8mm TMT Steel')
  assert.equal(parsed.items[0].qty, 500)
  assert.equal(parsed.items[0].unit, 'kg')
  assert.equal(parsed.items[0].rate, 52.5)
  assert.equal(parsed.items[1].name, '10mm TMT Steel')
  assert.equal(parsed.items[1].rate, 50)
})

test('mixed sariya + cement in same bill: parses both categories with rates and supports mixed GST rates', async () => {
  await db.invoices.clear()
  await db.customers.clear()
  await db.items.clear()
  await db.items.bulkPut([
    { id: 'it-s8', companyId: COMPANY.id, name: '8mm TMT Steel', unit: 'kg', qty: 1000, gstRate: 18, hsn: '7214' },
    { id: 'it-s10', companyId: COMPANY.id, name: '10mm TMT Steel', unit: 'kg', qty: 1000, gstRate: 18, hsn: '7214' },
    { id: 'it-cem', companyId: COMPANY.id, name: 'Cement', unit: 'bag', qty: 100, gstRate: 28, hsn: '2523' }
  ])

  const cmd = 'shree satguru traders ka bill bana do 8mm 500 kg 52.5, 10mm 500 kg 50, 10 bag cement 380'
  const parsed = parseLocal(cmd)
  assert.equal(parsed.intent, 'create_bill')
  assert.equal(parsed.customer.name.toLowerCase(), 'shree satguru traders')
  assert.equal(parsed.items.length, 3)
  assert.deepEqual(parsed.items[0], { name: '8mm TMT Steel', qty: 500, unit: 'kg', rate: 52.5 })
  assert.deepEqual(parsed.items[1], { name: '10mm TMT Steel', qty: 500, unit: 'kg', rate: 50 })
  assert.deepEqual(parsed.items[2], { name: 'Cement', qty: 10, unit: 'bag', rate: 380 })

  const cm = new ConversationManager()
  const id = cm.newConversation()
  const ctx = { customers: [], stockItems: [], company: COMPANY }
  const t1 = await cm.processTurn(id, cmd, parsed, ctx)
  assert.equal(t1.status, 'needs_info')
  assert.deepEqual(t1.missing, ['billType'])

  const t2 = await cm.processTurn(id, 'with gst', parseLocal('with gst'), ctx)
  assert.equal(t2.status, 'needs_info')
  assert.deepEqual(t2.missing, ['gstin'])

  const t3 = await cm.processTurn(id, '23AABCU9603R1ZM', parseLocal('23AABCU9603R1ZM'), ctx)
  assert.equal(t3.status, 'needs_confirm')
  assert.equal(t3.renderDraft.billType, 'gst')
  assert.equal(t3.renderDraft.items.length, 3)

  const t4 = await cm.processTurn(id, 'haan', parseLocal('haan'), ctx)
  assert.equal(t4.status, 'execute')
  const { invoice, totals } = await executeCreateBill(cm.draftForExecution(id), { ...COMPANY, gstin: '23AAAAA0000A1Z5' })
  assert.equal(invoice.billType, 'gst')
  assert.equal(invoice.items.length, 3)
  // Taxable: 26250 + 25000 + 3800 = 55050
  // GST: 18% of 51250 (= 9225) + 28% of 3800 (= 1064) = 10289 -> Grand total = 65339
  assert.equal(totals.taxable, 55050)
  assert.equal(totals.cgst + totals.sgst + totals.igst, 10289)
  assert.equal(totals.grandTotal, 65339)
})

test('mixed sariya + product-first cement ("cement 10 bag 380") parses all 3 items', () => {
  const cmd = 'shree satguru traders ka bill bana do 8mm 500 kg 52.5, 10mm 500 kg 50, cement 10 bag 380'
  const parsed = parseLocal(cmd)
  assert.equal(parsed.intent, 'create_bill')
  assert.equal(parsed.items.length, 3)
  assert.deepEqual(parsed.items[0], { name: '8mm TMT Steel', qty: 500, unit: 'kg', rate: 52.5 })
  assert.deepEqual(parsed.items[1], { name: '10mm TMT Steel', qty: 500, unit: 'kg', rate: 50 })
  assert.deepEqual(parsed.items[2], { name: 'Cement', qty: 10, unit: 'bag', rate: 380 })
})

test('party_details and navigate (full-app Ultron voice commands) parse cleanly without breaking stock_entry', () => {
  const p1 = parseLocal('shree satguru traders ki details batao')
  assert.equal(p1.intent, 'party_details')
  assert.equal(p1.customerName.toLowerCase(), 'shree satguru traders')

  const p2 = parseLocal('ramesh ka poora hisab dikhao', ['Ramesh'])
  assert.equal(p2.intent, 'party_details')
  assert.equal(p2.customerName.toLowerCase(), 'ramesh')

  assert.deepEqual(parseLocal('stock kholo'), { intent: 'navigate', route: '#/stock', label: 'Stock' })
  assert.deepEqual(parseLocal('invoices dikhao'), { intent: 'navigate', route: '#/invoices', label: 'Bills List' })
  assert.deepEqual(parseLocal('reports kholo'), { intent: 'navigate', route: '#/reports', label: 'Reports' })
  assert.deepEqual(parseLocal('naya bill kholo'), { intent: 'navigate', route: '#/bill', label: 'New Bill' })

  const st = parseLocal('50 bag ACC cement stock mein add karo')
  assert.equal(st.intent, 'stock_entry')
})

test('conversation renderDraft preserves per-item gstRate from stockItems for mixed Sariya + Cement preview', async () => {
  const cm = new ConversationManager()
  const id = cm.newConversation()
  const stockItems = [
    { id: 's8', name: '8mm TMT Steel', unit: 'kg', gstRate: 18, hsn: '7214' },
    { id: 'cem', name: 'Cement', unit: 'bag', gstRate: 28, hsn: '2523' }
  ]
  const ctx = {
    customers: [{ id: 'c1', name: 'Shree Satguru Traders', gstin: '23AABCU9603R1ZM', billType: 'gst' }],
    resolveCustomer: (nm) => ({ customer: { id: 'c1', name: 'Shree Satguru Traders', gstin: '23AABCU9603R1ZM', billType: 'gst' } }),
    stockItems,
    company: COMPANY
  }
  const cmd = 'shree satguru traders ka bill bana do 8mm 500 kg 52.5, 10 bag cement 380'
  const t = await cm.processTurn(id, cmd, parseLocal(cmd), ctx)
  assert.equal(t.status, 'needs_confirm')
  assert.equal(t.renderDraft.items[0].gstRate, 18)
  assert.equal(t.renderDraft.items[1].gstRate, 28)
})
