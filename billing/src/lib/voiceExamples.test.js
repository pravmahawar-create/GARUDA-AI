import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseVoice } from './voice.js'
import { ConversationManager } from './conversation.js'

const knownCustomers = ['Sharma Traders', 'Verma Cement', 'Gupta Hardware']
const stockItems = [
  { id: '1', name: 'ACC Cement', unit: 'bag', rate: 390, gstRate: 28 },
  { id: '2', name: 'TMT Steel 8mm', unit: 'kg', rate: 65, gstRate: 18 },
  { id: '3', name: 'Chawal', unit: 'kg', rate: 60, gstRate: 0 },
  { id: '4', name: 'Chini', unit: 'kg', rate: 45, gstRate: 5 },
  { id: '5', name: 'Pen', unit: 'dozen', rate: 150, gstRate: 12 }
]
const ctx = {
  customers: knownCustomers.map((n, i) => ({ id: 'c' + i, name: n, mobile: '', gstin: i === 0 ? '23AABCS1234F1Z5' : '' })),
  stockItems,
  company: { id: 'comp1', name: 'Test Co', gstRate: 18 },
  resolveCustomer: async (name) => {
    const f = knownCustomers.find((k) => k.toLowerCase() === name.toLowerCase())
    return f ? { customer: { id: 'c0', name: f } } : { customer: null }
  }
}

const EXAMPLES_72 = [
  // --- 42 Original Examples ---
  { id: '1', q: 'Ramesh ke naam bill banao, 5 kilo chawal 60 rupaye kilo', check: (r, c) => /ramesh/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 5 && c?.items?.[0]?.rate === 60 },
  { id: '2', q: 'Sharma ji ko do dozen pen, dedh sau ka ek', check: (r, c) => /sharma/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 2 && c?.items?.[0]?.unit === 'dozen' && c?.items?.[0]?.rate === 150 },
  { id: '3', q: 'Ambuja Traders, GSTIN 23AABCS1234F1Z5, cement 10 bori 380 wali', check: (r, c) => /ambuja/i.test(c?.customer?.name || '') && c?.gstin === '23AABCS1234F1Z5' && c?.items?.[0]?.qty === 10 && c?.items?.[0]?.rate === 380 },
  { id: '4', q: 'रमेश के नाम पर बिल बनाओ, दो किलो चीनी', check: (r, c) => /(रमेश|ramesh)/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 2 },
  { id: '5', q: 'Ankit ke naam 50 bag ACC cement 390 ke bill banao', check: (r, c) => /ankit/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 50 && c?.items?.[0]?.rate === 390 },
  { id: '6', q: 'Suresh ko 100 kilo 8mm sariya 65 ke rate se kaccha bill bana do', check: (r, c) => /suresh/i.test(c?.customer?.name || '') && c?.billType === 'kaccha' && c?.items?.[0]?.qty === 100 && c?.items?.[0]?.rate === 65 },
  { id: '7', q: 'शर्मा ट्रेडर्स को 20 बोरी सीमेंट 400 रुपये का पक्का बिल बनाओ', check: (r, c) => /(शर्मा|sharma)/i.test(c?.customer?.name || '') && c?.billType === 'gst' && c?.items?.[0]?.qty === 20 && c?.items?.[0]?.rate === 400 },
  { id: '8', q: 'Mohan Builders ke naam 10 ton sariya 62000 rate gst bill', check: (r, c) => /mohan/i.test(c?.customer?.name || '') && c?.billType === 'gst' && c?.items?.[0]?.qty === 10 && c?.items?.[0]?.rate === 62000 },
  { id: '9', q: 'Ramesh ke naam dedh kilo chawal 60 ke rate se bill banao', check: (r, c) => c?.items?.[0]?.qty === 1.5 },
  { id: '10', q: 'Ramesh ke naam dhai bag cement 400 ke bill banao', check: (r, c) => c?.items?.[0]?.qty === 2.5 },
  { id: '11', q: 'Ramesh ke naam 5 bag cement sawa sau ke rate se bill banao', check: (r, c) => c?.items?.[0]?.rate === 125 },
  { id: '12', q: 'Ramesh ke naam 5 bag cement paune do sau ke rate se bill banao', check: (r, c) => c?.items?.[0]?.rate === 175 },
  { id: '13', q: 'Ramesh ke naam pachas bag cement sau rupaye ke rate se bill banao', check: (r, c) => c?.items?.[0]?.qty === 50 && c?.items?.[0]?.rate === 100 },
  { id: '14', q: 'Ramesh ke naam sadhe teen kilo chini 45 rupaye kilo bill banao', check: (r, c) => c?.items?.[0]?.qty === 3.5 && c?.items?.[0]?.rate === 45 },
  { id: '15', q: 'Ramesh ke naam paanch sau kilo sariya 65 ke rate bill banao', check: (r, c) => c?.items?.[0]?.qty === 500 && c?.items?.[0]?.rate === 65 },
  { id: '16', q: 'रमेश के नाम पचास बोरी सीमेंट तीन सौ अस्सी के रेट से बिल बनाओ', check: (r, c) => c?.items?.[0]?.qty === 50 && c?.items?.[0]?.rate === 380 },
  { id: '17', setup: ['50 bag ACC cement 390 ke bill banao'], q: 'Ramesh', check: (r, c) => /ramesh/i.test(c?.customer?.name || '') },
  { id: '18', setup: ['50 bag ACC cement 390 ke bill banao'], q: 'Ramesh ke naam', check: (r, c) => /ramesh/i.test(c?.customer?.name || '') },
  { id: '19', setup: ['50 bag ACC cement 390 ke bill banao'], q: 'Sharma ji', check: (r, c) => /sharma/i.test(c?.customer?.name || '') },
  { id: '20', setup: ['50 bag ACC cement 390 ke bill banao'], q: 'customer ka naam Verma hai', check: (r, c) => /verma/i.test(c?.customer?.name || '') },
  { id: '21', setup: ['50 bag ACC cement 390 ke bill banao'], q: 'रमेश', check: (r, c) => /रमेश/.test(c?.customer?.name || '') },
  { id: '22', setup: ['50 bag ACC cement 390 ke bill banao'], q: 'Ambuja Traders', check: (r, c) => /ambuja/i.test(c?.customer?.name || '') },
  { id: '23', setup: ['50 bag ACC cement 390 ke bill banao', '23AABCS1234F1Z5'], q: 'Ramesh', check: (r, c) => /ramesh/i.test(c?.customer?.name || '') },
  { id: '24', setup: ['50 bag ACC cement 390 ke bill banao'], q: 'Shri Ganesh Building Material', check: (r, c) => /ganesh/i.test(c?.customer?.name || '') },
  { id: '25', setup: ['Ramesh ke naam bill banao'], q: '50 bag ACC cement', check: (r, c) => c?.items?.[0]?.qty === 50 },
  { id: '26', setup: ['Ramesh ke naam 50 bag ACC cement ka bill banao'], q: '390', check: (r, c) => c?.items?.[0]?.rate === 390 },
  { id: '27', setup: ['Ramesh ke naam 50 bag ACC cement 390 ke bill banao'], q: 'nahi Ramesh nahi, Suresh', check: (r, c) => /suresh/i.test(c?.customer?.name || '') },
  { id: '28', setup: ['Ramesh ke naam 50 bag ACC cement 390 ke bill banao', 'isme 100 kilo sariya 65 ke add karo'], q: 'last item hata do', check: (r, c) => c?.items?.length === 1 && /cement/i.test(c?.items?.[0]?.name || '') },
  { id: '29', setup: ['Ramesh ke naam 50 bag ACC cement 390 ke bill banao'], q: 'quantity teen kar do', check: (r, c) => c?.items?.[0]?.qty === 3 },
  { id: '30', setup: ['Ramesh ke naam 50 bag ACC cement 390 ke bill banao'], q: 'rate 410 kar do', check: (r, c) => c?.items?.[0]?.rate === 410 },
  { id: '31', setup: ['Ramesh ke naam 50 bag ACC cement 390 ke bill banao'], q: 'isme 100 kilo sariya 65 ke aur jod do', check: (r, c) => c?.items?.length === 2 },
  { id: '32', setup: ['Ramesh ke naam 50 bag ACC cement 390 ke bill banao'], q: 'kya bola tha', check: (r) => /ramesh|cement/i.test(r?.message || '') },
  { id: '33', q: 'Ramesh ke naam 50 bag cement 400 ke rate se 500 rupaye discount deke bill banao', check: (r, c, p) => Number(p?.discount || c?.discount || 0) === 500 },
  { id: '34', setup: ['Ramesh ke naam 50 bag ACC cement 390 ke kaccha bill banao'], q: 'haan save karo', check: (r) => r?.status === 'execute' },
  { id: '35', setup: ['Ramesh ke naam 50 bag ACC cement 390 ke bill banao'], q: 'cancel', check: (r, c) => r?.status === 'none' && (!c || !c.items?.length) },
  { id: '36', setup: ['Ramesh ke naam 50 bag ACC cement 390 ke bill banao'], q: 'ruk jao', check: (r) => r?.status !== 'execute' },
  { id: '37', setup: ['Ramesh ke naam 50 bag ACC cement 390 ke kaccha bill banao'], q: 'haan bana do', check: (r) => r?.status === 'execute' },
  { id: '38', q: 'aaj ki sale kitni hai', check: (r, c, p) => ['sales_summary', 'summary_query'].includes(p?.intent) },
  { id: '39', q: 'Sharma ka baaki kitna hai', check: (r, c, p) => ['query_outstanding', 'khata_query'].includes(p?.intent) && /sharma/i.test(p?.customerName || '') },
  { id: '40', q: 'Sharma se 5000 cash payment aaya', check: (r) => r?.status?.startsWith('payment') },
  { id: '41', q: 'bill number 0005 dikhao', check: (r, c, p) => p?.intent === 'view_invoice' && p?.invoiceNo === '0005' },
  { id: '42', q: 'Ramesh ko WhatsApp pe bill bhejo', check: (r, c, p) => p?.intent === 'share_invoice' },

  // --- 30 New Unseen Examples ---
  { id: 'N1', q: 'Kiran Enterprises ke naam 25 bag Dalmia cement 375 ke bill banao', check: (r, c) => /kiran/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 25 && c?.items?.[0]?.rate === 375 },
  { id: 'N2', q: 'Bhola Kirana ko 15 litre tel 140 ke rate se kaccha bill bana do', check: (r, c) => /bhola/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 15 && c?.items?.[0]?.unit === 'litre' && c?.items?.[0]?.rate === 140 },
  { id: 'N3', q: 'Patel Hardware ke naam 40 meter wire 25 rupaye meter bill banao', check: (r, c) => /patel/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 40 && c?.items?.[0]?.unit === 'meter' && c?.items?.[0]?.rate === 25 },
  { id: 'N4', q: 'Mahesh ke naam 12 box tile 650 ke rate se bill banao', check: (r, c) => /mahesh/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 12 && c?.items?.[0]?.unit === 'box' && c?.items?.[0]?.rate === 650 },
  { id: 'N5', q: 'Deepak ko 8 packet atta 320 ke rate se bill bana do', check: (r, c) => /deepak/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 8 && c?.items?.[0]?.unit === 'packet' && c?.items?.[0]?.rate === 320 },
  { id: 'N6', q: 'Pawan ke naam sawa sau kilo dal 110 ke rate se bill banao', check: (r, c) => /pawan/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 125 && c?.items?.[0]?.rate === 110 },
  { id: 'N7', q: 'Arjun ke naam dhai sau kilo sariya 62 ke rate se bill banao', check: (r, c) => /arjun/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 250 && c?.items?.[0]?.rate === 62 },
  { id: 'N8', q: 'Gaurav ke naam sadhe char bag putty 700 ke rate se bill banao', check: (r, c) => /gaurav/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 4.5 && c?.items?.[0]?.rate === 700 },
  { id: 'N9', q: 'Raju ko paune teen sau rupaye ke rate se 10 kg chai ka bill banao', check: (r, c) => /raju/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 10 },
  { id: 'N10', q: 'विजय के नाम 10 बोरी अल्ट्राटेक सीमेंट 410 के रेट से बिल बनाओ', check: (r, c) => /(विजय|vijay)/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 10 && c?.items?.[0]?.rate === 410 },
  { id: 'N11', q: 'संजय को 50 किलो 12 एमएम सरिया 64 रुपये किलो का कच्चा बिल बना दो', check: (r, c) => /(संजय|sanjay)/i.test(c?.customer?.name || '') && c?.billType === 'kaccha' && c?.items?.[0]?.qty === 50 && c?.items?.[0]?.rate === 64 },
  { id: 'N12', q: 'सुनील के नाम 2 दर्जन पेन 120 के रेट से बिल बनाओ', check: (r, c) => /(सुनील|sunil)/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 2 && c?.items?.[0]?.unit === 'dozen' && c?.items?.[0]?.rate === 120 },
  { id: 'N13', setup: ['30 bag UltraTech cement 415 ke bill banao'], q: 'Nitin Builders', check: (r, c) => /nitin builders/i.test(c?.customer?.name || '') },
  { id: 'N14', setup: ['30 bag UltraTech cement 415 ke bill banao'], q: 'party ka naam Maheshwari Store hai', check: (r, c) => /maheshwari store/i.test(c?.customer?.name || '') },
  { id: 'N15', setup: ['30 bag UltraTech cement 415 ke bill banao'], q: 'नाम है राजेश', check: (r, c) => /राजेश/.test(c?.customer?.name || '') },
  { id: 'N16', setup: ['30 bag UltraTech cement 415 ke bill banao', '23AABCS1234F1Z5'], q: 'Kailash Agencies', check: (r, c) => /kailash agencies/i.test(c?.customer?.name || '') },
  { id: 'N17', setup: ['Raju ke naam 10 bag cement 400 ke bill banao'], q: 'rate 425 rakh do', check: (r, c) => c?.items?.[0]?.rate === 425 },
  { id: 'N18', setup: ['Raju ke naam 10 bag cement 400 ke bill banao'], q: 'quantity 15 kar do', check: (r, c) => c?.items?.[0]?.qty === 15 },
  { id: 'N19', setup: ['Raju ke naam 10 bag cement 400 ke bill banao'], q: 'bhi 5 litre paint 350 ke jod do', check: (r, c) => c?.items?.length === 2 },
  { id: 'N20', setup: ['Raju ke naam 10 bag cement 400 ke bill banao'], q: 'rehne do', check: (r, c) => r?.status === 'none' && (!c || !c.items?.length) },
  { id: 'N21', q: 'mahine ki sale batao', check: (r, c, p) => ['sales_summary', 'query_report'].includes(p?.intent) },
  { id: 'N22', q: 'Verma Cement ka baaki kitna hai', check: (r, c, p) => p?.intent === 'query_outstanding' && /verma/i.test(p?.customerName || '') },
  { id: 'N23', q: 'Gupta Hardware se 12000 UPI payment aaya', check: (r) => r?.status?.startsWith('payment') },
  { id: 'N24', q: 'last bill dikhao', check: (r, c, p) => p?.intent === 'view_invoice' && p?.invoiceNo === 'last' },
  { id: 'N25', q: 'bill 12 share karo', check: (r, c, p) => p?.intent === 'share_invoice' && p?.invoiceNo === '12' },
  { id: 'N26', q: 'bill number 7 delete karo', check: (r, c, p) => p?.intent === 'delete_invoice' && p?.risky === true },
  { id: 'N27', q: 'stock kholo', check: (r, c, p) => p?.intent === 'navigate' && p?.route === '#/stock' },
  { id: 'N28', q: 'GST report dikhao', check: (r, c, p) => p?.intent === 'gst_report' },
  { id: 'N29', q: 'Ramesh ke naam 5 feet pipe 90 ke rate se bill banao', check: (r, c) => c?.items?.[0]?.qty === 5 && c?.items?.[0]?.unit === 'feet' && c?.items?.[0]?.rate === 90 },
  { id: 'N30', q: 'Mohan ke naam 200 gram masala 80 ke rate se bill banao', check: (r, c) => c?.items?.[0]?.qty === 200 && c?.items?.[0]?.unit === 'gram' && c?.items?.[0]?.rate === 80 }
]

for (const tc of EXAMPLES_72) {
  test(`VOICE_72 [${tc.id}]: ${tc.q}`, async () => {
    const cm = new ConversationManager()
    const id = 'ex_' + tc.id
    if (tc.setup) {
      for (const s of tc.setup) {
        const p = await parseVoice(s, knownCustomers, '', stockItems)
        await cm.processTurn(id, s, p, ctx)
      }
    }
    const p = await parseVoice(tc.q, knownCustomers, '', stockItems)
    const res = await cm.processTurn(id, tc.q, p, ctx)
    const c = cm.get(id)
    assert.ok(tc.check(res, c, p), `Failed [${tc.id}]: cust=${c?.customer?.name}, items=${JSON.stringify(c?.items)}, intent=${p?.intent}, status=${res?.status}`)
  })
}

test('A1-v2 [3a/3b/3c]: Read bill before save on haan only, never guess missing rate/qty, and refund/delete flagged risky', async () => {
  // 3b: missing rate asks short question, never guesses
  const cm = new ConversationManager()
  const id = cm.newConversation()
  const r1 = await cm.processTurn(id, 'Ramesh ke naam 10 bag ACC cement kaccha bill banao', await parseVoice('Ramesh ke naam 10 bag ACC cement kaccha bill banao', knownCustomers, '', stockItems), ctx)
  assert.equal(r1.status, 'needs_info')
  assert.ok(r1.missing.includes('rate'))
  assert.equal(cm.get(id).items[0].rate, 0)

  // 3a: once rate given, returns needs_confirm (reads bill summary) and saves ONLY on haan
  const r2 = await cm.processTurn(id, '390', await parseVoice('390', knownCustomers, '', stockItems), ctx)
  assert.equal(r2.status, 'needs_confirm')
  assert.ok(/390/.test(r2.message))
  const r3 = await cm.processTurn(id, 'haan', await parseVoice('haan', knownCustomers, '', stockItems), ctx)
  assert.equal(r3.status, 'execute')

  // 3c: delete and refund flagged risky
  const del = await parseVoice('bill number 5 delete karo', knownCustomers, '', stockItems)
  assert.equal(del.intent, 'delete_invoice')
  assert.equal(del.risky, true)
  const ref = await parseVoice('Ramesh ka refund karo', knownCustomers, '', stockItems)
  assert.equal(ref.intent, 'refund_request')
  assert.equal(ref.risky, true)
})

const NOISY_40 = [
  { id: 'S1', q: 'ramesh k naam 50 bag siment 390 k rate s bill bnao', check: (r, c) => /ramesh/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 50 && c?.items?.[0]?.rate === 390 },
  { id: 'S2', q: 'sharma g ko 20 bori ciment 400 rupay ka kacha bil bna do', check: (r, c) => /sharma/i.test(c?.customer?.name || '') && c?.billType === 'kaccha' && c?.items?.[0]?.qty === 20 && c?.items?.[0]?.rate === 400 },
  { id: 'S3', q: 'suresh k nam 100 kg 8 mm saria 65 k ret se bill bna', check: (r, c) => /suresh/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 100 && c?.items?.[0]?.rate === 65 },
  { id: 'S4', q: 'umesh ko 15 bag acc siment 385 wali bill', check: (r, c) => /umesh/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 15 && c?.items?.[0]?.rate === 385 },
  { id: 'S5', q: 'mohan k naam paka bil 10 ton saria 61000', check: (r, c) => /mohan/i.test(c?.customer?.name || '') && c?.billType === 'gst' && c?.items?.[0]?.qty === 10 && c?.items?.[0]?.rate === 61000 },
  { id: 'S6', q: 'haan ek minute ankit k naam 30 bag cement 395 bill', check: (r, c) => /ankit/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 30 && c?.items?.[0]?.rate === 395 },
  { id: 'S7', q: 'arey suno verma cement ko 10 borri 380 ka bil', check: (r, c) => /verma/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 10 && c?.items?.[0]?.rate === 380 },
  { id: 'S8', q: 'ramesh... 5 kilo chaval 60 rupay', check: (r, c) => c?.items?.[0]?.qty === 5 && c?.items?.[0]?.rate === 60 },
  { id: 'S9', q: '50 bag cement 390', check: (r, c) => c?.items?.[0]?.qty === 50 && c?.items?.[0]?.rate === 390 },
  { id: 'S10', setup: ['50 bag cement 390 ke bill banao'], q: 'ramesh k naam', check: (r, c) => /ramesh/i.test(c?.customer?.name || '') },
  { id: 'S11', setup: ['50 bag cement 390 ke bill banao'], q: 'wo ramesh bhai', check: (r, c) => /ramesh/i.test(c?.customer?.name || '') },
  { id: 'S12', setup: ['50 bag cement 390 ke bill banao'], q: 'naam h rajesh kumar', check: (r, c) => /rajesh/i.test(c?.customer?.name || '') },
  { id: 'S13', setup: ['50 bag cement 390 ke bill banao'], q: 'party name gupta hardware', check: (r, c) => /gupta/i.test(c?.customer?.name || '') },
  { id: 'S14', setup: ['50 bag cement 390 ke bill banao'], q: 'sharma ji k naam kr do', check: (r, c) => /sharma/i.test(c?.customer?.name || '') },
  { id: 'S15', q: 'kiran k nam ded kilo chini 45 k hisab se bill', check: (r, c) => /kiran/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 1.5 && c?.items?.[0]?.rate === 45 },
  { id: 'S16', q: 'raju ko dai bag siment 400 k bill', check: (r, c) => /raju/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 2.5 && c?.items?.[0]?.rate === 400 },
  { id: 'S17', q: 'deepak k nam 5 bag cement sava so k rate', check: (r, c) => /deepak/i.test(c?.customer?.name || '') && c?.items?.[0]?.rate === 125 },
  { id: 'S18', q: 'pawan ko 5 bag cement pone do so k rate', check: (r, c) => /pawan/i.test(c?.customer?.name || '') && c?.items?.[0]?.rate === 175 },
  { id: 'S19', q: 'arjun k naam pachas bori siment so rupay', check: (r, c) => /arjun/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 50 && c?.items?.[0]?.rate === 100 },
  { id: 'S20', q: 'रमेश क नाम 10 बोरी सीमंट 390 बिल बना', check: (r, c) => /(रमेश|ramesh)/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 10 && c?.items?.[0]?.rate === 390 },
  { id: 'S21', q: 'शर्मा जी कों 5 किलो चीनि 45 बिल', check: (r, c) => /(शर्मा|sharma)/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 5 && c?.items?.[0]?.rate === 45 },
  { id: 'S22', q: 'सुनील के नाम दो दर्जन पेन डेढ़ सौ का एक बिल', check: (r, c) => /(सुनील|sunil)/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 2 && c?.items?.[0]?.rate === 150 },
  { id: 'S23', setup: ['ramesh ke naam 50 bag cement 390 ke bill banao'], q: 'ret 410 kr do', check: (r, c) => c?.items?.[0]?.rate === 410 },
  { id: 'S24', setup: ['ramesh ke naam 50 bag cement 390 ke bill banao'], q: 'kwantity 40 kr do', check: (r, c) => c?.items?.[0]?.qty === 40 },
  { id: 'S25', setup: ['ramesh ke naam 50 bag cement 390 ke bill banao'], q: 'pichla aitem hta do', check: (r, c) => c?.items?.length === 0 },
  { id: 'S26', setup: ['ramesh ke naam 50 bag cement 390 ke bill banao'], q: 'nhi ramesh nhi suresh kr do', check: (r, c) => /suresh/i.test(c?.customer?.name || '') },
  { id: 'S27', setup: ['ramesh ke naam 50 bag cement 390 ke kaccha bill banao'], q: 'ha sev kr do', check: (r) => r?.status === 'execute' },
  { id: 'S28', setup: ['ramesh ke naam 50 bag cement 390 ke kaccha bill banao'], q: 'ok bna do', check: (r) => r?.status === 'execute' },
  { id: 'S29', setup: ['ramesh ke naam 50 bag cement 390 ke bill banao'], q: 'kensal kr do', check: (r, c) => r?.status === 'none' && (!c || !c.items?.length) },
  { id: 'S30', q: 'aaj ki sel kitni h', check: (r, c, p) => ['sales_summary', 'summary_query'].includes(p?.intent) },
  { id: 'S31', q: 'sharma ka baki kitna h', check: (r, c, p) => ['query_outstanding', 'khata_query'].includes(p?.intent) && /sharma/i.test(p?.customerName || '') },
  { id: 'S32', q: 'bil nmbr 5 dikha', check: (r, c, p) => p?.intent === 'view_invoice' },
  { id: 'S33', q: 'last bil watsapp kr do', check: (r, c, p) => p?.intent === 'share_invoice' },
  { id: 'S34', q: 'gupta hardware s 5000 kash pement aaya', check: (r) => r?.status?.startsWith('payment') },
  { id: 'S35', q: '10 bag siment aur 50 kg saria ramesh k naam bill', check: (r, c) => /ramesh/i.test(c?.customer?.name || '') && c?.items?.length === 2 },
  { id: 'S36', q: 'vijay k naam 3 bandal tar 250 k rate bill', check: (r, c) => /vijay/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 3 && c?.items?.[0]?.unit === 'bundle' && c?.items?.[0]?.rate === 250 },
  { id: 'S37', q: 'kailash ko 4 set nal 600 k rate bill', check: (r, c) => /kailash/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 4 && c?.items?.[0]?.unit === 'set' && c?.items?.[0]?.rate === 600 },
  { id: 'S38', q: 'mahesh k naam 2 rol pipe 1200 k rate bill', check: (r, c) => /mahesh/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 2 && c?.items?.[0]?.unit === 'roll' && c?.items?.[0]?.rate === 1200 },
  { id: 'S39', q: 'stok khol do', check: (r, c, p) => p?.intent === 'navigate' && p?.route === '#/stock' },
  { id: 'S40', q: 'bil 7 dilit kro', check: (r, c, p) => p?.intent === 'delete_invoice' }
]

for (const tc of NOISY_40) {
  test(`NOISY_40 [${tc.id}]: ${tc.q}`, async () => {
    const cm = new ConversationManager()
    const id = 'noisy_' + tc.id
    if (tc.setup) {
      for (const s of tc.setup) {
        const p = await parseVoice(s, knownCustomers, '', stockItems)
        await cm.processTurn(id, s, p, ctx)
      }
    }
    const p = await parseVoice(tc.q, knownCustomers, '', stockItems)
    const res = await cm.processTurn(id, tc.q, p, ctx)
    const c = cm.get(id)
    assert.ok(tc.check(res, c, p), `Failed [${tc.id}]: cust=${c?.customer?.name}, items=${JSON.stringify(c?.items)}, intent=${p?.intent}, status=${res?.status}`)
  })
}

const NOISY_NEW_30 = [
  { id: 'V1', q: 'mehta steels k nam 12 bag altratek siment 410 k ret bil', check: (r, c) => /mehta/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 12 && c?.items?.[0]?.rate === 410 },
  { id: 'V2', q: 'bansal cement ko 3 tan 10 mm saria 61000 k hisab s paka bil', check: (r, c) => /bansal/i.test(c?.customer?.name || '') && c?.billType === 'gst' && c?.items?.[0]?.qty === 3 && c?.items?.[0]?.rate === 61000 },
  { id: 'V3', q: 'khandelwal traders k naam 80 kilo tar 95 rupay kacha bil', check: (r, c) => /khandelwal/i.test(c?.customer?.name || '') && c?.billType === 'kaccha' && c?.items?.[0]?.qty === 80 && c?.items?.[0]?.rate === 95 },
  { id: 'V4', q: 'lokesh k naam 6 peti sabun 240 k rate bil', check: (r, c) => /lokesh/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 6 && c?.items?.[0]?.unit === 'box' && c?.items?.[0]?.rate === 240 },
  { id: 'V5', q: 'manish ko 25 litar tel 135 k rate bil', check: (r, c) => /manish/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 25 && c?.items?.[0]?.unit === 'litre' && c?.items?.[0]?.rate === 135 },
  { id: 'V6', q: 'harish k nam 18 fit paip 70 rupay fit bil', check: (r, c) => /harish/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 18 && c?.items?.[0]?.unit === 'feet' && c?.items?.[0]?.rate === 70 },
  { id: 'V7', q: 'naresh k naam 30 mitar kebal 45 k ret bil', check: (r, c) => /naresh/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 30 && c?.items?.[0]?.unit === 'meter' && c?.items?.[0]?.rate === 45 },
  { id: 'V8', q: 'dinesh ko 7 kartan biskit 180 wali bil', check: (r, c) => /dinesh/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 7 && c?.items?.[0]?.unit === 'box' && c?.items?.[0]?.rate === 180 },
  { id: 'V9', q: 'rakesh k nam sadhe 4 kilo namak 22 k rate bil', check: (r, c) => /rakesh/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 4.5 && c?.items?.[0]?.rate === 22 },
  { id: 'V10', q: 'prakash ko 4 bag putti sava 7 so k rate bil', check: (r, c) => /prakash/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 4 && c?.items?.[0]?.rate === 725 },
  { id: 'V11', q: 'दिनेश क नाम 15 बोरि सीमंट 395 क रेट बिल', check: (r, c) => /(दिनेश|dinesh)/i.test(c?.customer?.name || '') && c?.items?.[0]?.qty === 15 && c?.items?.[0]?.rate === 395 },
  { id: 'V12', q: 'मनीष को 10 किलो आटा 38 रुपये किलो कच्चा बिल', check: (r, c) => /(मनीष|manish)/i.test(c?.customer?.name || '') && c?.billType === 'kaccha' && c?.items?.[0]?.qty === 10 && c?.items?.[0]?.rate === 38 },
  { id: 'V13', setup: ['20 bag UltraTech cement 410 ke bill banao'], q: 'bhai mehta steels likh do', check: (r, c) => /mehta steels/i.test(c?.customer?.name || '') },
  { id: 'V14', setup: ['20 bag UltraTech cement 410 ke bill banao'], q: 'khandelwal traders kr de', check: (r, c) => /khandelwal traders/i.test(c?.customer?.name || '') },
  { id: 'V15', setup: ['20 bag UltraTech cement 410 ke bill banao'], q: 'grahak ka nam govind h', check: (r, c) => /govind/i.test(c?.customer?.name || '') },
  { id: 'V16', setup: ['20 bag UltraTech cement 410 ke bill banao'], q: 'नाम लोकेश है', check: (r, c) => /लोकेश/.test(c?.customer?.name || '') },
  { id: 'V17', setup: ['Govind ke naam 20 bag cement 410 ke bill banao'], q: 'bhav 405 kr do', check: (r, c) => c?.items?.[0]?.rate === 405 },
  { id: 'V18', setup: ['Govind ke naam 20 bag cement 410 ke bill banao'], q: 'matra 25 kr do', check: (r, c) => c?.items?.[0]?.qty === 25 },
  { id: 'V19', setup: ['Govind ke naam 20 bag cement 410 ke bill banao'], q: 'akri aitem nikal do', check: (r, c) => c?.items?.length === 0 },
  { id: 'V20', setup: ['Govind ke naam 20 bag cement 410 ke bill banao'], q: 'band kro draft', check: (r, c) => r?.status === 'none' && (!c || !c.items?.length) },
  { id: 'V21', q: 'is mahine ki sel kitni hui', check: (r, c, p) => ['sales_summary', 'query_report'].includes(p?.intent) },
  { id: 'V22', q: 'mehta steels ka kitna lena h', check: (r, c, p) => p?.intent === 'query_outstanding' && /mehta/i.test(p?.customerName || '') },
  { id: 'V23', q: 'bansal cement s 25000 chek pement aaya', check: (r) => r?.status?.startsWith('payment') },
  { id: 'V24', q: 'pichla bil khol do', check: (r, c, p) => p?.intent === 'view_invoice' },
  { id: 'V25', q: 'bil 9 watsapp bhej do', check: (r, c, p) => p?.intent === 'share_invoice' },
  { id: 'V26', q: 'bil nmbr 14 htao', check: (r, c, p) => p?.intent === 'delete_invoice' },
  { id: 'V27', q: 'kasmars list kholo', check: (r, c, p) => p?.intent === 'navigate' && p?.route === '#/customers' },
  { id: 'V28', q: 'gstr report dikha', check: (r, c, p) => p?.intent === 'gst_report' },
  { id: 'V29', q: 'govind k naam 500 gm chai 300 k rate bil', check: (r, c) => c?.items?.[0]?.qty === 500 && c?.items?.[0]?.unit === 'gram' && c?.items?.[0]?.rate === 300 },
  { id: 'V30', q: 'lokesh ko 2 kuintal chaval 4500 k rate bil', check: (r, c) => c?.items?.[0]?.qty === 2 && c?.items?.[0]?.unit === 'quintal' && c?.items?.[0]?.rate === 4500 }
]

for (const tc of NOISY_NEW_30) {
  test(`NOISY_NEW_30 [${tc.id}]: ${tc.q}`, async () => {
    const cm = new ConversationManager()
    const id = 'v2_' + tc.id
    if (tc.setup) {
      for (const s of tc.setup) {
        const p = await parseVoice(s, knownCustomers, '', stockItems)
        await cm.processTurn(id, s, p, ctx)
      }
    }
    const p = await parseVoice(tc.q, knownCustomers, '', stockItems)
    const res = await cm.processTurn(id, tc.q, p, ctx)
    const c = cm.get(id)
    assert.ok(tc.check(res, c, p), `Failed [${tc.id}]: cust=${c?.customer?.name}, items=${JSON.stringify(c?.items)}, intent=${p?.intent}, status=${res?.status}`)
  })
}

test('LIVE_REPRO: 3-size Sariya draft + update_draft with qty=0 merges 8mm/10mm/12mm quantities while preserving rates', async () => {
  const cm = new ConversationManager()
  const id = cm.newConversation()
  const turn1Ai = {
    source: 'ai',
    intent: 'create_bill',
    customer: { name: 'श्री सतगुरु ट्रेडर्स', mobile: '' },
    items: [
      { name: '8mm TMT Steel', qty: 0, unit: 'kg', rate: 62 },
      { name: '10mm TMT Steel', qty: 0, unit: 'kg', rate: 60 },
      { name: '12mm TMT Steel', qty: 0, unit: 'kg', rate: 61 }
    ],
    billType: 'kaccha'
  }
  const r1 = await cm.processTurn(id, 'श्री सतगुरु ट्रेडर्स के नाम पर सरिया का बिल बना दो 8 म 10 म 12 म विदाउट जीएसटी', turn1Ai, ctx)
  assert.equal(r1.status, 'needs_info')

  const turn2Ai = { source: 'ai', intent: 'update_draft', customer: { name: 'श्री सतगुरु ट्रेडर्स' }, rate: 0, qty: 0, billType: 'kaccha' }
  const r2 = await cm.processTurn(id, '8 mm 500 kilo 10 mm 520 kilo 12 mm 534 kilo', turn2Ai, ctx)
  assert.equal(r2.status, 'needs_confirm')
  const items = cm.get(id).items
  assert.equal(items[0].qty, 500)
  assert.equal(items[0].rate, 62)
  assert.equal(items[1].qty, 520)
  assert.equal(items[1].rate, 60)
  assert.equal(items[2].qty, 534)
  assert.equal(items[2].rate, 61)
})

test('LIVE_REPRO_2: "naam traders nahi shri satguru traders hai" updates customer name cleanly', async () => {
  const cm = new ConversationManager()
  const id = cm.newConversation()
  await cm.processTurn(id, 'Traders ke naam 50 bag cement 390 ke bill banao', await parseVoice('Traders ke naam 50 bag cement 390 ke bill banao', knownCustomers, '', stockItems), ctx)
  const r2 = await cm.processTurn(id, 'naam traders nahi shri satguru traders hai', await parseVoice('naam traders nahi shri satguru traders hai', knownCustomers, '', stockItems), ctx)
  assert.match(cm.get(id).customer.name, /shri satguru traders/i)
  assert.notEqual(r2.status, 'none')
})
