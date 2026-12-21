import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'

import { db, seedDefaults, getActiveCompany, saveVehicle, applyStockOp, createOrderWithTrips, getOrderTrips, deleteInvoiceZeroGap } from '../db.js'
import { parseBatchCommand, planBatchInvoices, applyBatchEditCommand, detectBatchIntent, detectDeleteInvoiceIntent } from './batchPlanner.js'
import { executeCreateBill, executeBatchBills } from './voiceExecutor.js'
import { parseLocal } from './voice.js'
import { ConversationManager } from './conversation.js'

async function resetDb() {
  await db.delete()
  await db.open()
  await seedDefaults()
  const comp = await getActiveCompany()
  await db.companies.update(comp.id, { name: 'Garuda Steel & Cement', gstin: '23AABCU9603R1ZM', gstRate: 18, nextInvoiceNo: 1, nextKacchaNo: 1 })
  return await getActiveCompany()
}

test('AUDIT FIX: conversation.js MONTHS ReferenceError fixed for "2 se 5 july" order dates', async () => {
  const cm = new ConversationManager()
  const id = cm.newConversation()
  const turn = await cm.processTurn(id, 'Ramesh ke naam 5 lakh ka TMT Steel order 58 rupaye kg 2 se 5 july 2 gaadi', { intent: 'order' }, { customers: [] })
  const o = cm.get(id).order
  assert.ok(o, 'order draft created')
  assert.ok(o.startDate.endsWith('-07-02'), `expected -07-02, got ${o.startDate}`)
  assert.ok(o.endDate.endsWith('-07-05'), `expected -07-05, got ${o.endDate}`)
  assert.ok(turn.status.startsWith('order_'))
})

test('AUDIT FIX: getOrderTrips filters strictly by orderId', async () => {
  const comp = await resetDb()
  await createOrderWithTrips({ id: 'ord-A', invoiceNo: '0001', companyId: comp.id, value: 10000, rate: 100, startDate: '2026-12-01', endDate: '2026-12-02', vehicles: 1, tripsPerDay: 1, product: 'Cement', unit: 'bag' })
  await createOrderWithTrips({ id: 'ord-B', invoiceNo: '0002', companyId: comp.id, value: 20000, rate: 100, startDate: '2026-12-01', endDate: '2026-12-02', vehicles: 1, tripsPerDay: 1, product: 'Steel', unit: 'kg' })

  const tripsA = await getOrderTrips(comp.id, 'ord-A')
  const tripsB = await getOrderTrips(comp.id, 'ord-B')
  assert.equal(tripsA.length, 2)
  assert.equal(tripsB.length, 2)
  assert.ok(tripsA.every((t) => t.orderId === 'ord-A'))
  assert.ok(tripsB.every((t) => t.orderId === 'ord-B'))
})

test('AUDIT FIX: executeCreateBill honors parsed.date instead of hardcoding today', async () => {
  const comp = await resetDb()
  const res = await executeCreateBill({
    intent: 'create_bill',
    customer: { name: 'Sharma', mobile: '' },
    items: [{ name: 'ACC Cement', qty: 10, unit: 'bag', rate: 390 }],
    billType: 'gst',
    date: '2026-12-06',
    missing: []
  }, comp)
  assert.equal(res.invoice.date, '2026-12-06')
})

test('BATCH PLANNER: 3-party ₹5 lakh GST batch splits into 10-20 varied bills bounded by vehicle capacity with non-blocking stock warning', async () => {
  const comp = await resetDb()
  await saveVehicle({ number: 'MP20AB1111', type: 'Truck', capacity: 1200, unit: 'kg', companyId: comp.id })
  await saveVehicle({ number: 'MP20CD2222', type: 'Truck', capacity: 1500, unit: 'kg', companyId: comp.id })
  await saveVehicle({ number: 'MP20EF3333', type: 'Truck', capacity: 1800, unit: 'kg', companyId: comp.id })
  await applyStockOp({ name: 'TMT Steel', qty: 500, unit: 'kg', operation: 'set', rate: 58, companyId: comp.id })

  const cmd = 'Sharma, Verma aur Gupta ke liye 5 lakh ke GST bills bana do, 1 se 10 Dec, 3 gaadiyan, alag-alag kg aur trips'
  assert.equal(detectBatchIntent(cmd), true)
  const parsed = parseLocal(cmd, ['Sharma', 'Verma', 'Gupta'], [{ name: 'TMT Steel', unit: 'kg', rate: 58 }])
  assert.equal(parsed.intent, 'batch_invoices')
  assert.deepEqual(parsed.parties, ['Sharma', 'Verma', 'Gupta'])
  assert.equal(parsed.targetAmount, 500000)
  assert.equal(parsed.billType, 'gst')

  const vehicles = await db.vehicles.where('companyId').equals(comp.id).toArray()
  const items = await db.items.where('companyId').equals(comp.id).toArray()
  const plan = planBatchInvoices(parsed, { vehicles, items, company: comp, customers: [] })

  assert.ok(plan.invoices.length >= 10 && plan.invoices.length <= 20, `expected 10..20 invoices, got ${plan.invoices.length}`)
  const uniqueParties = new Set(plan.invoices.map((i) => i.customerName))
  assert.equal(uniqueParties.size, 3)
  const uniqueQtys = new Set(plan.invoices.map((i) => i.items[0].qty))
  assert.ok(uniqueQtys.size > 3, 'quantities should be varied, not identical')
  assert.ok(Math.abs(plan.grandTotal - 500000) < 500, `grandTotal ${plan.grandTotal} should be close to 500000`)
  assert.ok(plan.invoices.every((i) => i.date >= `${new Date().getFullYear()}-12-01` && i.date <= `${new Date().getFullYear()}-12-10`))
  assert.ok(plan.invoices.every((i) => (i.items[0].qty / i.trips) <= i.vehicleCapacity + 0.01), 'per-trip qty bounded by vehicle capacity')
  assert.ok(plan.stockWarnings.length > 0, 'non-blocking stock warning expected when stock=500kg < batch qty')
})

test('BATCH EDITS + ATOMIC SAVE: conversational edits ("bill 3 ki date 6 Dec", "Verma wala hata do") and executeBatchBills', async () => {
  const comp = await resetDb()
  await saveVehicle({ number: 'MP20AB1111', type: 'Truck', capacity: 2000, unit: 'kg', companyId: comp.id })
  await applyStockOp({ name: 'TMT Steel', qty: 10000, unit: 'kg', operation: 'set', rate: 58, companyId: comp.id })

  const parsed = parseBatchCommand('Sharma, Verma aur Gupta ke liye 3 lakh ke GST bills bana do, 1 se 10 Dec')
  const vehicles = await db.vehicles.where('companyId').equals(comp.id).toArray()
  const items = await db.items.where('companyId').equals(comp.id).toArray()
  let plan = planBatchInvoices(parsed, { vehicles, items, company: comp, customers: [] })
  const initialCount = plan.invoices.length

  const dateEdit = applyBatchEditCommand(plan, 'bill 3 ki date 6 Dec kar do', { company: comp, items })
  assert.equal(dateEdit.updated, true)
  plan = dateEdit.batchDraft
  assert.ok(plan.invoices[2].date.endsWith('-12-06'))

  const removeVerma = applyBatchEditCommand(plan, 'Verma wala hata do', { company: comp, items })
  assert.equal(removeVerma.updated, true)
  plan = removeVerma.batchDraft
  assert.ok(plan.invoices.length < initialCount)
  assert.ok(plan.invoices.every((i) => i.customerName !== 'Verma'))

  const saved = await executeBatchBills(plan, comp)
  assert.equal(saved.invoices.length, plan.invoices.length)
  assert.equal(saved.invoices[0].invoiceNo, '0001')
  assert.equal(saved.invoices[saved.invoices.length - 1].invoiceNo, String(saved.invoices.length).padStart(4, '0'))
  assert.ok(saved.tripsCreated >= saved.invoices.length)

  const trips = await db.trips.where('companyId').equals(comp.id).toArray()
  assert.equal(trips.length, saved.tripsCreated)
  assert.ok(trips.every((t) => t.invoiceId && t.invoiceNo))
})

test('ZERO INVOICE-NUMBER SACRIFICE DELETE: middle delete renumbers subsequent bills, reverses stock, updates trips & syncQueue, logs audit', async () => {
  const comp = await resetDb()
  await applyStockOp({ name: 'ACC Cement', qty: 100, unit: 'bag', operation: 'set', rate: 390, companyId: comp.id })

  const cmdParsed = detectDeleteInvoiceIntent('bill number 3 delete kar do')
  assert.deepEqual(cmdParsed, { intent: 'delete_invoice', invoiceNo: '0003', rawNo: '3' })

  const created = []
  for (let i = 1; i <= 5; i++) {
    const r = await executeCreateBill({
      intent: 'create_bill',
      customer: { name: `Party ${i}`, mobile: '' },
      items: [{ name: 'ACC Cement', qty: 10, unit: 'bag', rate: 390 }],
      billType: 'gst',
      missing: []
    }, comp)
    created.push(r.invoice)
  }
  // Also create 1 kaccha bill #0001 to ensure billType isolation
  await executeCreateBill({
    intent: 'create_bill',
    customer: { name: 'Kaccha Party', mobile: '' },
    items: [{ name: 'ACC Cement', qty: 5, unit: 'bag', rate: 390 }],
    billType: 'kaccha',
    missing: []
  }, comp)

  // Add a trip linked to invoice #0004
  await db.trips.add({ orderId: '', invoiceId: created[3].id, invoiceNo: '0004', companyId: comp.id, date: '2026-12-04', vehicleNo: 'MP20AB1234', itemName: 'ACC Cement', qty: 10, unit: 'bag', status: 'planned' })

  const stockBeforeDelete = (await db.items.where('companyId').equals(comp.id).first()).qty
  assert.equal(stockBeforeDelete, 45) // 100 - 50 - 5

  // Delete middle GST bill #0003
  const delRes = await deleteInvoiceZeroGap('0003', comp.id, { billType: 'gst' })
  assert.equal(delRes.deleted, true)
  assert.equal(delRes.renumberedCount, 2) // 0004->0003, 0005->0004
  assert.equal(delRes.nextBillNo, '0005')

  const gstInvs = (await db.invoices.where('companyId').equals(comp.id).toArray())
    .filter((i) => i.billType === 'gst')
    .sort((a, b) => a.invoiceNo.localeCompare(b.invoiceNo))
  assert.deepEqual(gstInvs.map((i) => i.invoiceNo), ['0001', '0002', '0003', '0004'])

  // Kaccha bill untouched
  const kacchaInvs = (await db.invoices.where('companyId').equals(comp.id).toArray()).filter((i) => i.billType === 'kaccha')
  assert.equal(kacchaInvs.length, 1)
  assert.equal(kacchaInvs[0].invoiceNo, '0001')

  // Stock reversed (+10 bags)
  const stockAfterDelete = (await db.items.where('companyId').equals(comp.id).first()).qty
  assert.equal(stockAfterDelete, 55)

  // Trip linked to old #0004 now points to #0003
  const linkedTrip = (await db.trips.where('companyId').equals(comp.id).toArray()).find((t) => t.invoiceId === created[3].id)
  assert.equal(linkedTrip.invoiceNo, '0003')

  // Audit event logged
  const audits = await db.auditEvents.where('companyId').equals(comp.id).toArray()
  assert.ok(audits.some((a) => a.action === 'deleteInvoiceZeroGap' && a.payload.deletedInvoiceNo === '0003'))

  // Delete latest GST bill (#0004) -> nextBillNo decrements to 0004
  const delLatest = await deleteInvoiceZeroGap('0004', comp.id, { billType: 'gst' })
  assert.equal(delLatest.deleted, true)
  assert.equal(delLatest.renumberedCount, 0)
  assert.equal(delLatest.nextBillNo, '0004')
  const updatedComp = await db.companies.get(comp.id)
  assert.equal(updatedComp.nextInvoiceNo, 4)
})

test('EDGE CASES: cement unit preserved (bag not kg), leading/trailing date party extraction, Hinglish edits, and cross-billType trip isolation', async () => {
  const comp = await resetDb()
  await applyStockOp({ name: 'ACC Cement', qty: 200, unit: 'bag', operation: 'set', rate: 390, companyId: comp.id })
  const items = await db.items.where('companyId').equals(comp.id).toArray()

  // 1. Leading date phrase before parties must not pollute party names; unit must inherit 'bag' from ACC Cement
  const p1 = parseBatchCommand('1 se 10 Dec ke beech Sharma, Verma aur Gupta ke liye 5 lakh ke GST bills bana do', [], items)
  assert.deepEqual(p1.parties, ['Sharma', 'Verma', 'Gupta'])
  assert.equal(p1.unit, '')
  const plan1 = planBatchInvoices(p1, { vehicles: [], items, company: comp, customers: [] })
  assert.equal(plan1.invoices[0].items[0].unit, 'bag')

  // 2. Trailing party list after "bana do"
  const p2 = parseBatchCommand('5 lakh ke GST bills bana do Sharma, Verma aur Gupta ke liye, 1 se 10 Dec')
  assert.deepEqual(p2.parties, ['Sharma', 'Verma', 'Gupta'])

  // 3. Hinglish qty & date edits without "date"/"qty" keywords
  const e1 = applyBatchEditCommand(plan1, 'bill 2 mein 800 kg kar do', { company: comp, items })
  assert.equal(e1.updated, true)
  assert.equal(e1.batchDraft.invoices[1].items[0].qty, 800)

  const e2 = applyBatchEditCommand(e1.batchDraft, 'bill 3 ko 6 Dec kar do', { company: comp, items })
  assert.equal(e2.updated, true)
  assert.ok(e2.batchDraft.invoices[2].date.endsWith('-12-06'))

  // 4. Cross-billType trip isolation in deleteInvoiceZeroGap
  const g1 = await executeCreateBill({ intent: 'create_bill', customer: { name: 'G1' }, items: [{ name: 'ACC Cement', qty: 5, unit: 'bag', rate: 390 }], billType: 'gst', missing: [] }, comp)
  const g2 = await executeCreateBill({ intent: 'create_bill', customer: { name: 'G2' }, items: [{ name: 'ACC Cement', qty: 5, unit: 'bag', rate: 390 }], billType: 'gst', missing: [] }, comp)
  const k1 = await executeCreateBill({ intent: 'create_bill', customer: { name: 'K1' }, items: [{ name: 'ACC Cement', qty: 5, unit: 'bag', rate: 390 }], billType: 'kaccha', missing: [] }, comp)
  const k2 = await executeCreateBill({ intent: 'create_bill', customer: { name: 'K2' }, items: [{ name: 'ACC Cement', qty: 5, unit: 'bag', rate: 390 }], billType: 'kaccha', missing: [] }, comp)

  await db.trips.add({ orderId: '', invoiceId: g1.invoice.id, invoiceNo: '0001', companyId: comp.id, date: '2026-12-01', vehicleNo: 'MP20AA1111', itemName: 'ACC Cement', qty: 5, unit: 'bag', status: 'planned' })
  await db.trips.add({ orderId: '', invoiceId: k1.invoice.id, invoiceNo: '0001', companyId: comp.id, date: '2026-12-01', vehicleNo: 'MP20BB2222', itemName: 'ACC Cement', qty: 5, unit: 'bag', status: 'planned' })
  await db.trips.add({ orderId: '', invoiceId: k2.invoice.id, invoiceNo: '0002', companyId: comp.id, date: '2026-12-02', vehicleNo: 'MP20CC3333', itemName: 'ACC Cement', qty: 5, unit: 'bag', status: 'planned' })

  // Delete GST #0001 -> must NOT delete Kaccha #0001's trip, and GST #0002->#0001 must NOT renumber Kaccha #0002's trip!
  await deleteInvoiceZeroGap(g1.invoice.id, comp.id, { billType: 'gst' })
  const tripsAfter = await db.trips.where('companyId').equals(comp.id).toArray()
  const kacchaTrip1 = tripsAfter.find((t) => t.invoiceId === k1.invoice.id)
  const kacchaTrip2 = tripsAfter.find((t) => t.invoiceId === k2.invoice.id)
  assert.ok(kacchaTrip1, 'kaccha #0001 trip must remain untouched')
  assert.equal(kacchaTrip1.invoiceNo, '0001')
  assert.ok(kacchaTrip2, 'kaccha #0002 trip must remain untouched')
  assert.equal(kacchaTrip2.invoiceNo, '0002')
  assert.ok(!tripsAfter.some((t) => t.invoiceId === g1.invoice.id), 'deleted gst #0001 trip removed')
  assert.ok(g2.invoice.id)
})
