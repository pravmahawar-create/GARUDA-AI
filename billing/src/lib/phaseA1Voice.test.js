import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseVoice, normalizeHindiNumbers } from './voice.js'
import { ConversationManager } from './conversation.js'
import { getTtsStatus } from './tts.js'

const knownCustomers = ['Sharma Traders', 'Verma Cement']
const stockItems = [
  { id: '1', name: 'ACC Cement', unit: 'bag', rate: 390, gstRate: 28 },
  { id: '2', name: 'TMT Steel 8mm', unit: 'kg', rate: 65, gstRate: 18 }
]
const ctx = {
  customers: knownCustomers.map((n, i) => ({ id: 'c' + i, name: n, mobile: '', gstin: '' })),
  stockItems,
  company: { id: 'comp1', name: 'Test Co', gstRate: 18 },
  resolveCustomer: async (name) => {
    const f = knownCustomers.find((k) => k.toLowerCase() === name.toLowerCase())
    return f ? { customer: { id: 'c0', name: f } } : { customer: null }
  }
}

test('A1: Hindi number normalization converts dedh, dhai, sawa sau, paune do sau, teen sau assi', () => {
  assert.equal(normalizeHindiNumbers('dedh kilo'), '1.5 kilo')
  assert.equal(normalizeHindiNumbers('dhai bag'), '2.5 bag')
  assert.equal(normalizeHindiNumbers('sawa sau ke rate'), '125 ke rate')
  assert.equal(normalizeHindiNumbers('paune do sau ke rate'), '175 ke rate')
  assert.equal(normalizeHindiNumbers('teen sau assi ke rate'), '380 ke rate')
})

test('A1: Customer name capture works with wrappers, business names, Devanagari, and after GSTIN', async () => {
  for (const ans of ['Ramesh ke naam', 'customer ka naam Verma hai', 'Ambuja Traders', 'रमेश']) {
    const cm = new ConversationManager()
    const id = cm.newConversation()
    await cm.processTurn(id, '50 bag ACC cement 390 ke bill banao', await parseVoice('50 bag ACC cement 390 ke bill banao', knownCustomers, '', stockItems), ctx)
    await cm.processTurn(id, ans, await parseVoice(ans, knownCustomers, '', stockItems), ctx)
    const c = cm.get(id)
    assert.ok(c.customer && c.customer.name, `Failed to capture customer for: ${ans}`)
  }

  // Customer after GSTIN
  const cm2 = new ConversationManager()
  const id2 = cm2.newConversation()
  await cm2.processTurn(id2, '50 bag ACC cement 390 ke bill banao', await parseVoice('50 bag ACC cement 390 ke bill banao', knownCustomers, '', stockItems), ctx)
  await cm2.processTurn(id2, '23AABCS1234F1Z5', await parseVoice('23AABCS1234F1Z5', knownCustomers, '', stockItems), ctx)
  await cm2.processTurn(id2, 'Ramesh', await parseVoice('Ramesh', knownCustomers, '', stockItems), ctx)
  assert.equal(cm2.get(id2).customer.name, 'Ramesh')
})

test('A1: General corrections (qty, rate, append, cancel, pause) work outside continuous mode', async () => {
  const cm = new ConversationManager()
  const id = cm.newConversation()
  await cm.processTurn(id, 'Ramesh ke naam 50 bag ACC cement 390 ke bill banao', await parseVoice('Ramesh ke naam 50 bag ACC cement 390 ke bill banao', knownCustomers, '', stockItems), ctx)
  await cm.processTurn(id, 'quantity teen kar do', await parseVoice('quantity teen kar do', knownCustomers, '', stockItems), ctx)
  assert.equal(cm.get(id).items[0].qty, 3)

  await cm.processTurn(id, 'rate 410 kar do', await parseVoice('rate 410 kar do', knownCustomers, '', stockItems), ctx)
  assert.equal(cm.get(id).items[0].rate, 410)

  await cm.processTurn(id, 'isme 100 kilo sariya 65 ke aur jod do', await parseVoice('isme 100 kilo sariya 65 ke aur jod do', knownCustomers, '', stockItems), ctx)
  assert.equal(cm.get(id).items.length, 2)

  const pauseRes = await cm.processTurn(id, 'ruk jao', await parseVoice('ruk jao', knownCustomers, '', stockItems), ctx)
  assert.notEqual(pauseRes.status, 'execute')

  const cancelRes = await cm.processTurn(id, 'cancel', await parseVoice('cancel', knownCustomers, '', stockItems), ctx)
  assert.equal(cancelRes.status, 'none')
})

test('A1: Intent routing separates view, share, sales_summary, and outstanding from create_bill', async () => {
  assert.equal((await parseVoice('aaj ki sale kitni hai', knownCustomers, '', stockItems)).intent, 'sales_summary')
  assert.equal((await parseVoice('Sharma ka baaki kitna hai', knownCustomers, '', stockItems)).intent, 'query_outstanding')
  assert.equal((await parseVoice('bill number 0005 dikhao', knownCustomers, '', stockItems)).intent, 'view_invoice')
  assert.equal((await parseVoice('Ramesh ko WhatsApp pe bill bhejo', knownCustomers, '', stockItems)).intent, 'share_invoice')
})

test('A1: TTS status reports fallback state accurately', () => {
  const st = getTtsStatus()
  assert.equal(typeof st.engine, 'string')
  assert.equal(typeof st.isFallback, 'boolean')
})
