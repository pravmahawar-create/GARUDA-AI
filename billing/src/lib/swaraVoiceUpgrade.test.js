import test from 'node:test'
import assert from 'node:assert/strict'
import { normalizeForSpeech, isTtsMuted, setTtsMuted, getTtsMode, setTtsMode, speak, stopSpeaking } from './tts.js'
import { parseLocal, parseVoice } from './voice.js'
import { aiToParsed } from './voiceAI.js'
import { ConversationManager } from './conversation.js'
import { previewUpdatedInvoice } from './voiceExecutor.js'

test('SWARA TTS: normalizeForSpeech converts currency, units, mm, and strips symbols', () => {
  const out = normalizeForSpeech('10mm TMT Steel — 50 kg × ₹58,000 • GSTIN & UPI QR')
  assert.ok(out.includes('10 mm'))
  assert.ok(out.includes('50 kilo'))
  assert.ok(out.includes('58000 rupaye'))
  assert.ok(out.includes('G S T I N'))
  assert.ok(out.includes('U P I'))
  assert.ok(out.includes('Q R'))
  assert.ok(!out.includes('₹'))
})

test('SWARA TTS: mode toggle & offline/muted speak safety', async () => {
  setTtsMode('device')
  assert.equal(getTtsMode(), 'device')
  setTtsMode('swara')
  assert.equal(getTtsMode(), 'swara')

  setTtsMuted(true)
  assert.equal(isTtsMuted(), true)
  const resMuted = await speak('Namaste ji')
  assert.equal(resMuted, false)

  setTtsMuted(false)
  await stopSpeaking()
})

test('SWARA NLU: warm greeting, Sariya-Cement calculation, sales summary, and draft summary', () => {
  const g = parseLocal('namaste swara')
  assert.equal(g.intent, 'clarify')
  assert.equal(g.isGreeting, true)
  assert.match(g.message, /Swara/i)

  const calc = parseLocal('2 ton 12mm sariya 58 ke bhav kitna hoga')
  assert.equal(calc.intent, 'business_qa')
  assert.ok(calc.reply.includes('1,16,000'))

  const sales = parseLocal('aaj ki bikri kitni hui')
  assert.equal(sales.intent, 'sales_summary')
  assert.equal(sales.scope, 'today')

  const sum = parseLocal('abhi tak kya add hua')
  assert.equal(sum.intent, 'summary_query')
})

test('SWARA CONTEXT: pronoun resolution uses lastCustomer from session context', async () => {
  const res = await parseVoice('unka khata dikhao', ['Sharma Traders'], '', [], null, { lastCustomer: 'Sharma Traders' })
  assert.equal(res.intent, 'khata_query')
  assert.equal(res.customerName, 'Sharma Traders')
})

test('SWARA CONVERSATION: context-aware prompts, add_item, update_draft, and history tracking', async () => {
  const cm = new ConversationManager()
  const id = cm.newConversation()

  // Turn 1: item without customer -> acknowledges item in prompt
  const p1 = parseLocal('50 bag ACC cement 390 ke bill bana do', [])
  const t1 = await cm.processTurn(id, '50 bag ACC cement 390 ke bill bana do', p1, { customers: [] })
  assert.equal(t1.status, 'needs_info')
  assert.match(t1.message, /ACC Cement/i)
  assert.match(t1.message, /Customer ka naam batao/i)

  // Turn 2: add_item via AI shape appends without wiping existing item
  const t2 = await cm.processTurn(id, 'isme 2 ton 12mm sariya 58000 ke bhi jod do', {
    intent: 'add_item',
    items: [{ name: '12mm TMT Steel', qty: 2, unit: 'ton', rate: 58000 }]
  }, { customers: [] })
  assert.equal(t2.status, 'needs_info')
  assert.equal(cm.get(id).items.length, 2)

  // Turn 3: update_draft sets customer and billType
  const t3 = await cm.processTurn(id, 'Sharma Traders kaccha bill', {
    intent: 'update_draft',
    customer: { name: 'Sharma Traders' },
    billType: 'kaccha'
  }, { customers: [] })
  assert.equal(t3.status, 'needs_confirm')
  assert.equal(cm.get(id).customer.name, 'Sharma Traders')

  cm.pushTurn(id, 'user', 'Sharma Traders kaccha bill')
  const snap = cm.getContextSnapshot(id)
  assert.equal(snap.lastCustomer, 'Sharma Traders')
  assert.equal(snap.activeDraft.items.length, 2)
  assert.equal(snap.recentTurns.length, 1)
})

test('SWARA CONVERSATION: steel item without qty gives steel unit hint', async () => {
  const cm = new ConversationManager()
  const id = cm.newConversation()
  const t = await cm.processTurn(id, '10mm sariya', {
    intent: 'create_bill',
    customer: { name: 'Verma Traders' },
    billType: 'kaccha',
    items: [{ name: '10mm TMT Steel', qty: 0, unit: 'kg', rate: 0 }]
  }, { customers: [] })
  assert.equal(t.status, 'needs_info')
  assert.match(t.message, /Quantity batao/i)
  assert.match(t.message, /kilo.*ton/i)
})

test('SWARA AI MAPPER: aiToParsed maps new conversational intents', () => {
  assert.deepEqual(aiToParsed({ intent: 'greeting', reply: 'Namaste!' }), { intent: 'greeting', reply: 'Namaste!' })
  assert.deepEqual(aiToParsed({ intent: 'sales_summary', scope: 'today' }), { intent: 'sales_summary', scope: 'today', spokenReply: '' })
  assert.deepEqual(aiToParsed({ intent: 'summary_query' }), { intent: 'summary_query', spokenReply: '' })
  const add = aiToParsed({ intent: 'add_item', items: [{ name: 'ACC Cement', qty: 10, unit: 'bag', rate: 390 }] })
  assert.equal(add.intent, 'add_item')
  assert.equal(add.items[0].qty, 10)
  assert.equal(aiToParsed({ intent: 'switch_company', companyName: 'Trading' }).companyName, 'Trading')
  assert.equal(aiToParsed({ intent: 'view_invoice', invoiceNo: '5' }).invoiceNo, '5')
  assert.equal(aiToParsed({ intent: 'share_invoice', invoiceNo: 'last' }).intent, 'share_invoice')
  assert.equal(aiToParsed({ intent: 'payment', customer: { name: 'Sharma' }, amount: 5000, method: 'UPI' }).amount, 5000)
  assert.equal(aiToParsed({ intent: 'add_customer', customer: { name: 'Verma', mobile: '9999999999' } }).customer.name, 'Verma')
  assert.equal(aiToParsed({ intent: 'gst_report', scope: 'month' }).scope, 'month')
  assert.equal(aiToParsed({ intent: 'order_query' }).intent, 'order_query')
  assert.equal(aiToParsed({ intent: 'vehicle_query' }).intent, 'vehicle_query')
})

test('SWARA FULL-APP NLU: local offline patterns cover company switch, invoice view/share, GST report, orders, vehicles', () => {
  assert.equal(parseLocal('Trading company kholo').intent, 'switch_company')
  assert.equal(parseLocal('bill number 5 dikhao').intent, 'view_invoice')
  assert.equal(parseLocal('last bill share karo').intent, 'share_invoice')
  assert.equal(parseLocal('is mahine ka gst report batao').intent, 'gst_report')
  assert.equal(parseLocal('kitne orders hain').intent, 'order_query')
  assert.equal(parseLocal('kitni gaadi hain').intent, 'vehicle_query')
})

test('SWARA CONVERSATION: undo_item, confirm_action, and cancel_action', async () => {
  const cm = new ConversationManager()
  const id = cm.newConversation()
  await cm.processTurn(id, 'Sharma Traders ke naam 50 bag ACC cement 390 ke kaccha bill', parseLocal('Sharma Traders ke naam 50 bag ACC cement 390 ke kaccha bill'), { customers: [] })
  await cm.processTurn(id, 'aur 10 bag', { intent: 'add_item', items: [{ name: 'UltraTech Cement', qty: 10, unit: 'bag', rate: 400 }] }, { customers: [] })
  assert.equal(cm.get(id).items.length, 2)
  const undo = await cm.processTurn(id, 'undo', { intent: 'undo_item' }, { customers: [] })
  assert.equal(undo.status, 'needs_info')
  assert.equal(cm.get(id).items.length, 1)
  const conf = await cm.processTurn(id, 'haan', { intent: 'confirm_action' }, { customers: [] })
  assert.equal(conf.status, 'execute')
  const canc = await cm.processTurn(id, 'cancel', { intent: 'cancel_action' }, { customers: [] })
  assert.equal(canc.status, 'none')
})

test('GARUDA AUTONOMOUS: self-explaining capability queries cover all features & options', () => {
  for (const q of ['tum kya-kya kar sakte ho?', 'apni khasiyat aur features batao', 'ismein options kya kya hai']) {
    const res = parseLocal(q)
    assert.equal(res.isHelp, true)
    assert.match(res.message, /GARUDA/i)
    assert.match(res.message, /GST/i)
    assert.match(res.message, /Logistics/i)
    assert.match(res.message, /UPI QR/i)
  }
})

test('GARUDA REAL-TIME EDITING: aiToParsed + ConversationManager handle transport, date, removeItem, and payment settlement', async () => {
  const upd = aiToParsed({
    intent: 'update_draft',
    items: [{ name: '8mm TMT Steel', qty: 600, unit: 'kg', rate: 53 }],
    transport: { vehicleNo: 'CG04AB1234', freight: 1500, site: 'Raipur' },
    date: '2026-12-15',
    removeItem: 'Cement'
  })
  assert.equal(upd.items.length, 1)
  assert.equal(upd.transport.vehicleNo, 'CG04AB1234')
  assert.equal(upd.date, '2026-12-15')
  assert.equal(upd.removeItem, 'Cement')

  const cm = new ConversationManager()
  const id = cm.newConversation()
  await cm.processTurn(id, 'Verma Traders ke naam 50 bag ACC cement 390 ke kaccha bill', parseLocal('Verma Traders ke naam 50 bag ACC cement 390 ke kaccha bill'), { customers: [] })
  await cm.processTurn(id, 'aur 500 kg 8mm sariya 52', { intent: 'add_item', items: [{ name: '8mm TMT Steel', qty: 500, unit: 'kg', rate: 52 }] }, { customers: [] })
  assert.equal(cm.get(id).items.length, 2)

  const afterUpd = await cm.processTurn(id, 'cement hatao aur gaadi CG04AB1234 bhada 1500 lagao', upd, { customers: [] })
  assert.equal(afterUpd.status, 'needs_confirm')
  assert.equal(cm.get(id).items.length, 1)
  assert.equal(cm.get(id).items[0].qty, 600)
  assert.equal(cm.get(id).transport.vehicleNo, 'CG04AB1234')
  assert.equal(cm.get(id).transport.freight, 1500)
  assert.equal(cm.draftForExecution(id).date, '2026-12-15')

  const pay = aiToParsed({ intent: 'payment', customer: { name: 'Verma Traders' }, amount: 15000, method: 'UPI', invoiceNo: '0005', fullSettlement: true })
  assert.equal(pay.invoiceNo, '0005')
  assert.equal(pay.fullSettlement, true)
})

test('GARUDA AUTONOMOUS: identity queries + invoice fullSettlement + edit_invoice date/discount', async () => {
  for (const q of ['ye app kya hai', 'tu kaun hai', 'who are you']) {
    const res = parseLocal(q)
    assert.equal(res.isHelp, true)
    assert.match(res.message, /GARUDA/i)
  }

  const cm = new ConversationManager()
  const id = cm.newConversation()
  const settleTurn = await cm.processTurn(
    id,
    'bill 5 ka payment settle kar do',
    { intent: 'payment', customerName: '', amount: 0, method: 'UPI', invoiceNo: '0005', fullSettlement: true },
    {
      customers: [{ id: 'c1', name: 'Verma Traders' }],
      invoices: [{ id: 'inv5', invoiceNo: '0005', customerId: 'c1', customerName: 'Verma Traders', status: 'saved', totals: { grandTotal: 25000 }, paidAmount: 5000 }]
    }
  )
  assert.equal(settleTurn.status, 'payment_confirm')
  assert.equal(settleTurn.renderFinance.amount, 20000)
  assert.equal(settleTurn.renderFinance.customer.name, 'Verma Traders')

  const editParsed = aiToParsed({ intent: 'edit_invoice', invoiceNo: '0005', date: '2026-12-16', discount: 500 })
  assert.equal(editParsed.date, '2026-12-16')
  assert.equal(editParsed.discount, 500)
})

test('20S BLUEPRINT E2E: crisp 1-shot bill, <5ms local fast-path, editingInvoice fast-path, transport merge', async () => {
  // 1. Crisp greeting vs explicit help
  const g = parseLocal('namaste')
  assert.equal(g.isGreeting, true)
  assert.ok(g.message.length < 80, `Expected crisp greeting, got: ${g.message}`)
  const h = parseLocal('tu kya karti hai')
  assert.equal(h.isHelp, true)
  assert.ok(h.message.length > 150)

  // 2. <5ms local fast-path even when apiBase is set (never waits for network on clear billing turns)
  const t0 = Date.now()
  const fastBill = await parseVoice('Ramesh ke naam 50 bag cement 390 ke bill bana do', ['Ramesh'], 'http://127.0.0.1:59999', [], null, {})
  const fastEditOpen = await parseVoice('bill 5 edit karo', ['Ramesh'], 'http://127.0.0.1:59999', [], null, {})
  const fastEditing = await parseVoice('8mm 52.5 aur 10mm 50', ['Ramesh'], 'http://127.0.0.1:59999', [], null, {
    editingInvoice: { invoiceNo: '0005', customerName: 'Ramesh', billType: 'kaccha', total: 25000, items: [] }
  })
  const fastEditConfirm = await parseVoice('haan', ['Ramesh'], 'http://127.0.0.1:59999', [], null, {
    editingInvoice: { invoiceNo: '0005', customerName: 'Ramesh', billType: 'kaccha', total: 25000, items: [] }
  })
  const elapsed = Date.now() - t0
  assert.equal(fastBill.source, 'local')
  assert.equal(fastBill.intent, 'create_bill')
  assert.equal(fastEditOpen.source, 'local')
  assert.equal(fastEditOpen.intent, 'edit_invoice')
  assert.equal(fastEditing.source, 'local')
  assert.equal(fastEditing.intent, 'edit_invoice')
  assert.equal(fastEditConfirm.source, 'local')
  assert.equal(fastEditConfirm.intent, 'edit_invoice')
  assert.ok(elapsed < 200, `Expected fast-path <200ms, got ${elapsed}ms`)

  // 3. Crisp 1-shot bill creation + transport merge even when extra.length === 0
  const cm = new ConversationManager()
  const id = cm.newConversation()
  const ctx = { customers: [{ id: 'c1', name: 'Ramesh', billType: 'kaccha' }], stockItems: [] }
  const t1 = await cm.processTurn(id, 'Ramesh ke naam 50 bag cement 390 ke bill bana do', fastBill, ctx)
  assert.equal(t1.status, 'needs_confirm')
  assert.ok(!t1.message.includes('\n'), `Expected single-line crisp summary, got: ${t1.message}`)
  assert.match(t1.message, /Ramesh ka Non-GST bill, 50 bag Cement ₹390, Total ₹19500\. Bill bana doon\?/i)

  // Merge transport with driverMobile, loading, unloading when extra.length === 0
  const t2 = await cm.processTurn(
    id,
    'gaadi MP20AB1234 driver Raju mobile 9876543210 loading 500 unloading 300',
    {
      intent: 'create_bill',
      customer: { name: '' },
      items: [],
      transport: { vehicleNo: 'mp20ab1234', driverName: 'Raju', driverMobile: '9876543210', site: 'Raipur', freight: 1500, loading: 500, unloading: 300 }
    },
    ctx
  )
  assert.equal(t2.status, 'needs_confirm')
  assert.match(t2.message, /Vehicle MP20AB1234/)
  assert.match(t2.message, /Bhada ₹1500/)
  const draft = cm.draftForExecution(id)
  assert.equal(draft.transport.vehicleNo, 'MP20AB1234')
  assert.equal(draft.transport.driverName, 'Raju')
  assert.equal(draft.transport.driverMobile, '9876543210')
  assert.equal(draft.transport.site, 'Raipur')
  assert.equal(draft.transport.freight, 1500)
  assert.equal(draft.transport.loading, 500)
  assert.equal(draft.transport.unloading, 300)

  const t3 = await cm.processTurn(id, 'haan', { intent: 'confirm_action' }, ctx)
  assert.equal(t3.status, 'execute')

  // 4. Multi-size edit_invoice preview (8mm 52.5, 10mm 50, 12mm 50)
  const existingInv = {
    id: 'inv-ms-1',
    invoiceNo: '0012',
    customerName: 'Ramesh',
    billType: 'kaccha',
    items: [
      { name: '8mm TMT Steel', qty: 100, unit: 'kg', rate: 50 },
      { name: '10mm TMT Steel', qty: 200, unit: 'kg', rate: 48 },
      { name: '12mm TMT Steel', qty: 300, unit: 'kg', rate: 48 }
    ],
    totals: { grandTotal: 29000, mode: 'intra' }
  }
  const preview = previewUpdatedInvoice(existingInv, {
    itemEdits: [
      { match: '8mm', rate: 52.5 },
      { match: '10mm', rate: 50 },
      { match: '12mm', rate: 50 }
    ]
  })
  assert.equal(preview.items[0].rate, 52.5)
  assert.equal(preview.items[1].rate, 50)
  assert.equal(preview.items[2].rate, 50)
  assert.equal(preview.totals.grandTotal, 100 * 52.5 + 200 * 50 + 300 * 50)

  // 5. Spaced STT vehicleNo & driverMobile capture in create_bill
  const spacedTr = parseLocal('Ramesh ke naam 50 bag cement 390 ke MP 20 AB 1234 driver Raju mobile 98765 43210 bill bana do', ['Ramesh'])
  assert.equal(spacedTr.intent, 'create_bill')
  assert.equal(spacedTr.transport.vehicleNo, 'MP20AB1234')
  assert.equal(spacedTr.transport.driverMobile, '9876543210')

  // 6. Exact Android hi-IN Devanagari STT regression (Bill #15 logcat): transport + billType
  const devStt = 'रमेश के नाम 50 बैग सीमेंट 390 के रेट से एमपी 20 अब 1234 ड्राइवर राजू मोबाइल 9876543210 कच्चे का बिल बना दो'
  const devParsed = parseLocal(devStt, [])
  assert.equal(devParsed.intent, 'create_bill')
  assert.equal(devParsed.customer.name, 'रमेश')
  assert.equal(devParsed.items.length, 1)
  assert.equal(devParsed.items[0].name, 'Cement')
  assert.equal(devParsed.items[0].qty, 50)
  assert.equal(devParsed.items[0].unit, 'bag')
  assert.equal(devParsed.items[0].rate, 390)
  assert.equal(devParsed.billType, 'kaccha')
  assert.equal(devParsed.transport.vehicleNo, 'MP20AB1234')
  assert.equal(devParsed.transport.driverName, 'राजू')
  assert.equal(devParsed.transport.driverMobile, '9876543210')

  const cmDev = new ConversationManager()
  const devId = cmDev.newConversation()
  const devTurn = await cmDev.processTurn(devId, devStt, devParsed, { customers: [] })
  assert.equal(devTurn.status, 'needs_confirm')
  const devDraft = cmDev.draftForExecution(devId)
  assert.equal(devDraft.billType, 'kaccha')
  assert.equal(devDraft.transport.vehicleNo, 'MP20AB1234')
  assert.equal(devDraft.transport.driverName, 'राजू')
  assert.equal(devDraft.transport.driverMobile, '9876543210')

  // Additional Devanagari RTO & transport variants (CG/UP/pakka/site/bhada/phone/gaadi/mobile number/driver ka naam)
  const cgVar = parseLocal('वर्मा के नाम 20 बोरी सीमेंट 400 के रेट से गाड़ी सीजी 04 सी डी 5678 ड्राइवर का नाम सोनू फोन नंबर 9123456789 साइट रायपुर भाड़ा 1200 पक्के का बिल बना दो', [])
  assert.equal(cgVar.intent, 'create_bill')
  assert.equal(cgVar.billType, 'gst')
  assert.equal(cgVar.transport.vehicleNo, 'CG04CD5678')
  assert.equal(cgVar.transport.driverName, 'सोनू')
  assert.equal(cgVar.transport.driverMobile, '9123456789')
  assert.equal(cgVar.transport.site, 'रायपुर')
  assert.equal(cgVar.transport.freight, 1200)

  const rtoHk = parseLocal('रमेश के नाम 50 बैग सीमेंट 390 के रेट से सीजी 04 एच के 4567 कच्चे का बिल बना दो', [])
  assert.equal(rtoHk.transport.vehicleNo, 'CG04HK4567')
  const rtoZ = parseLocal('रमेश के नाम 50 बैग सीमेंट 390 के रेट से यूपी 32 जेड 9012 कच्चे का बिल बना दो', [])
  assert.equal(rtoZ.transport.vehicleNo, 'UP32Z9012')
  const rtoCs = parseLocal('रमेश के नाम 50 बैग सीमेंट 390 के रेट से एमपी 20 सीएस 1234 कच्चे का बिल बना दो', [])
  assert.equal(rtoCs.transport.vehicleNo, 'MP20CS1234')
})
