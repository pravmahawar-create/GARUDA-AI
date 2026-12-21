import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import { db, applyStockOp, getStockQty, recordStockOutForInvoice } from '../db.js'
import { parseLocal } from './voice.js'
import { aiToParsed } from './voiceAI.js'
import { ConversationManager } from './conversation.js'
import { normalizeForSpeech } from './tts.js'

test('ULTRON: bogus customer names like "bag ACC cement" or "bori cement" are never captured', () => {
  const p1 = parseLocal('50 bag ACC cement ka bill bana do', [])
  assert.equal(p1.intent, 'create_bill')
  assert.equal(p1.customer.name, '')

  const p2 = parseLocal('20 bori cement ka bill banao', [])
  assert.equal(p2.customer.name, '')

  // Word-boundary check: "Ram" must not match "gram"
  const p3 = parseLocal('50 kg gram steel ka bill bana do', ['Ram'])
  assert.equal(p3.intent, 'create_bill')
  assert.equal(p3.customer.name, '')
})

test('ULTRON: applyStockOp rejects bogus command/stopword item names', async () => {
  await db.items.clear()
  for (const bad of ['Stock', 'Add', 'Mines', 'Item', 'Substract']) {
    await assert.rejects(
      () => applyStockOp({ name: bad, qty: 10, unit: 'bag', operation: 'add' }),
      /Invalid stock entry/
    )
  }
})

test('ULTRON: firm ledger lookup ("xyz firm ka ledger batao") routes to khata_query', () => {
  const p = parseLocal('ABC Traders firm ka ledger batao', ['ABC Traders'])
  assert.equal(p.intent, 'khata_query')
  assert.equal(p.customerName, 'ABC Traders')

  const ai = aiToParsed({ intent: 'khata_query', customer: { name: 'ABC Traders' } })
  assert.equal(ai.intent, 'khata_query')
  assert.equal(ai.customerName, 'ABC Traders')
})

test('ULTRON: stock query handles "kitna stock hai xyz material ka", bare name, and canonical duplicate sum', async () => {
  await db.items.clear()
  await db.items.put({ id: 'dup1', name: 'ACC Cement', unit: 'bag', rate: 390, category: 'cement', qty: 30, companyId: 'c1' })
  await db.items.put({ id: 'dup2', name: 'Cement - ACC', unit: 'bag', rate: 390, category: 'cement', qty: 20, companyId: 'c1' })

  const qty = await getStockQty('ACC cement', 'c1')
  assert.equal(qty, 50)

  const q1 = parseLocal('kitna stock hai ACC cement ka', [], [{ name: 'ACC Cement', unit: 'bag' }])
  assert.equal(q1.intent, 'stock_query')
  assert.equal(q1.items[0].name, 'ACC Cement')

  const q2 = parseLocal('Acc cement', [], [{ name: 'ACC Cement', unit: 'bag' }])
  assert.equal(q2.intent, 'stock_query')
  assert.equal(q2.bareMaterial, true)
  assert.equal(q2.items[0].name, 'ACC Cement')
})

test('ULTRON: last material inward query ("last material kab aaya tha")', () => {
  const p = parseLocal('last material kab aaya tha', [])
  assert.equal(p.intent, 'stock_ledger_query')
  assert.equal(p.scope, 'last_incoming')
  assert.equal(p.itemName, '')
})

test('ULTRON: mixed add + substract in one command works', () => {
  const p = parseLocal('50 bag ACC cement add karo aur 20 piece 8mm sariya substract karo', [])
  assert.equal(p.intent, 'stock_entry')
  assert.equal(p.items.length, 2)
  assert.equal(p.items[0].operation, 'add')
  assert.equal(p.items[1].operation, 'subtract')
})

test('ULTRON: completion phrases ("ho gaya", "complete", "finish") execute bill directly and transport.vehicleNo is preserved', async () => {
  const cm = new ConversationManager()
  const id = cm.newConversation()
  const ctx = { customers: [], stockItems: [], domain: null }
  await cm.processTurn(id, 'ABC Traders ke naam bill bana do items bolta jaunga', parseLocal('ABC Traders ke naam bill bana do items bolta jaunga', []), ctx)
  await cm.processTurn(id, '50 bag ACC cement 390 ke rate se MP20AB1234', parseLocal('50 bag ACC cement 390 ke rate se MP20AB1234', []), ctx)
  await cm.processTurn(id, 'without gst', parseLocal('without gst', []), ctx)
  const done = await cm.processTurn(id, 'ho gaya', parseLocal('ho gaya', []), ctx)
  assert.equal(done.status, 'execute')
  const draft = cm.draftForExecution(id)
  assert.equal(draft.transport.vehicleNo, 'MP20AB1234')
})

test('ULTRON: applyStockOp and recordStockOutForInvoice persist vehicleNo, weight, and bags', async () => {
  await db.items.clear()
  await db.stockTransactions.clear()
  await db.items.put({ id: 'it-wb', name: 'ACC Cement', unit: 'bag', bagWeight: 50, rate: 390, category: 'cement', qty: 100, companyId: 'c1' })

  await applyStockOp({ name: 'ACC Cement', qty: 10, unit: 'bag', operation: 'add', vehicleNo: 'MP20AB1234', companyId: 'c1' })
  await recordStockOutForInvoice('c1', { id: 'inv-wb', invoiceNo: '0001', billType: 'kaccha', transport: { vehicleNo: 'MP20CD5678' }, date: '2026-12-15' }, [{ name: 'ACC Cement', qty: 4, unit: 'bag', rate: 390 }])

  const txs = await db.stockTransactions.toArray()
  assert.equal(txs.length, 2)
  assert.equal(txs[0].vehicleNo, 'MP20AB1234')
  assert.equal(txs[0].bags, 10)
  assert.equal(txs[0].weight, 500)
  assert.equal(txs[1].vehicleNo, 'MP20CD5678')
  assert.equal(txs[1].bags, 4)
  assert.equal(txs[1].weight, 200)
})

test('ULTRON: TTS symbol normalization converts ₹, #, kg for Indian speech', () => {
  const s = normalizeForSpeech('Bill #0048 total ₹19500 for 500 kg')
  assert.match(s, /number 0048/)
  assert.match(s, /19500 rupaye/)
  assert.match(s, /500 kilo/)
})
