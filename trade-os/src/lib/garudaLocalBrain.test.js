import test from 'node:test'
import assert from 'node:assert/strict'
import {
  queryGarudaLocalBrain,
  buildCompactDbContext,
  parseGarudaAction
} from './garudaLocalBrain.js'
import { buildSystemPrompt, askGarudaAi } from './garudaAiClient.js'

const sampleState = {
  today: '2026-12-23',
  activeCompany: {
    id: 'mmsr',
    name: 'MMSR Infra Trade Pvt Ltd',
    shortName: 'MMSR',
    shortCode: 'MMSR',
    gstin: '23ABCDE1234F1Z5',
    bankAccounts: [
      {
        id: 'b1',
        label: 'HDFC Current',
        bankHolder: 'MMSR Infra Trade Pvt Ltd',
        bankName: 'HDFC Bank',
        bankBranch: 'Bhopal Main',
        bankAccount: '50200012345678',
        bankIfsc: 'HDFC0001234',
        upiId: 'mmsr@hdfcbank',
        isDefault: true
      },
      {
        id: 'b2',
        label: 'SBI CC Account',
        bankHolder: 'MMSR Infra Trade Pvt Ltd',
        bankName: 'State Bank of India',
        bankBranch: 'MP Nagar',
        bankAccount: '30987654321',
        bankIfsc: 'SBIN0004321',
        upiId: '',
        isDefault: false
      }
    ]
  },
  parties: [
    { id: 'p1', name: 'Ramesh Steel Traders', mobile: '9800000001', gstin: '23AAAAA0000A1Z5', openingBalance: 10000 },
    { id: 'p2', name: 'Shree Satguru Traders', mobile: '9800000002', gstin: '', openingBalance: 0 }
  ],
  agents: [
    { id: 'a1', name: 'Mahesh Broker', phone: '9700000001' }
  ],
  invoices: [
    {
      id: 'i1',
      companyId: 'mmsr',
      billType: 'gst',
      invoiceNo: 'MMSR/26-27/001',
      date: '2026-12-10',
      partyId: 'p1',
      partyName: 'Ramesh Steel Traders',
      taxableValue: 100000,
      cgst: 9000,
      sgst: 9000,
      igst: 0,
      grandTotal: 118000,
      paidAmount: 50000,
      status: 'saved'
    },
    {
      id: 'i2',
      companyId: 'mmsr',
      billType: 'kaccha',
      invoiceNo: 'MMSR-K/26-27/001',
      date: '2026-12-23',
      partyId: 'p2',
      partyName: 'Shree Satguru Traders',
      taxableValue: 25000,
      cgst: 0,
      sgst: 0,
      igst: 0,
      grandTotal: 25000,
      paidAmount: 0,
      status: 'saved'
    },
    {
      id: 'i3',
      companyId: 'mmsr',
      billType: 'gst',
      invoiceNo: 'MMSR/26-27/002',
      date: '2026-11-15',
      partyId: 'p1',
      partyName: 'Ramesh Steel Traders',
      taxableValue: 50000,
      cgst: 4500,
      sgst: 4500,
      igst: 0,
      grandTotal: 59000,
      paidAmount: 59000,
      status: 'saved'
    }
  ],
  payments: [
    { id: 'pay1', companyId: 'mmsr', partyId: 'p1', invoiceId: null, date: '2026-12-12', amount: 8000, mode: 'UPI' }
  ],
  commissionEntries: [
    { id: 'c1', agentId: 'a1', agentName: 'Mahesh Broker', steelQtyKg: 2000, steelComm: 1000, cementQtyBags: 100, cementComm: 500, totalComm: 1500, status: 'pending' },
    { id: 'c2', agentId: 'a1', agentName: 'Mahesh Broker', steelQtyKg: 1000, steelComm: 500, cementQtyBags: 0, cementComm: 0, totalComm: 500, status: 'paid' }
  ],
  products: [
    { id: 'pr1', category: 'Sariya - Branded', brand: 'TATA Tiscon', variant: '12mm', unit: 'kg', stockQty: 4500, saleRate: 62 },
    { id: 'pr2', category: 'Cement', brand: 'UltraTech', variant: 'PPC', unit: 'bag', stockQty: 240, saleRate: 390 }
  ]
}

test('party bills/due/paid lookup with fuzzy name', () => {
  const res = queryGarudaLocalBrain('ramesh ke kitne bill hai', sampleState)
  assert.equal(res.handled, true)
  assert.equal(res.intent, 'party_summary')
  assert.equal(res.data.pInvoices.length, 2)
  assert.equal(res.data.billed, 177000)
  assert.equal(res.data.paid, 117000) // 50000 + 59000 + 8000 standalone
  assert.equal(res.data.due, 70000) // 10000 opening + 177000 - 117000
  assert.match(res.reply, /Ramesh Steel Traders/)
})

test('party multi-word fuzzy match (shree satguru traders)', () => {
  const res = queryGarudaLocalBrain('shree satguru traders ka hisab', sampleState)
  assert.equal(res.handled, true)
  assert.equal(res.intent, 'party_summary')
  assert.equal(res.data.due, 25000)
})

test('agent commission breakdown pending vs paid and steel/cement', () => {
  const res = queryGarudaLocalBrain('mahesh ka kitna commission ho gaya', sampleState)
  assert.equal(res.handled, true)
  assert.equal(res.intent, 'agent_commission')
  assert.equal(res.data.total, 2000)
  assert.equal(res.data.pending, 1500)
  assert.equal(res.data.paid, 500)
  assert.equal(res.data.steelComm, 1500)
  assert.equal(res.data.cementComm, 500)
})

test('bank details lookup (all & specific HDFC)', () => {
  const all = queryGarudaLocalBrain('bank details do', sampleState)
  assert.equal(all.handled, true)
  assert.equal(all.intent, 'bank_details')
  assert.equal(all.data.accounts.length, 2)

  const hdfc = queryGarudaLocalBrain('hdfc account', sampleState)
  assert.equal(hdfc.handled, true)
  assert.equal(hdfc.data.accounts.length, 1)
  assert.match(hdfc.reply, /50200012345678/)
  assert.match(hdfc.reply, /mmsr@hdfcbank/)
})

test('monthly GST summary & today sale & stock lookup', () => {
  const gst = queryGarudaLocalBrain('is mahine ka gst', sampleState)
  assert.equal(gst.handled, true)
  assert.equal(gst.intent, 'monthly_gst_summary')
  assert.equal(gst.data.gstCount, 1)
  assert.equal(gst.data.totalTax, 18000)

  const today = queryGarudaLocalBrain('today sale', sampleState)
  assert.equal(today.handled, true)
  assert.equal(today.intent, 'today_summary')
  assert.equal(today.data.kacchaSum, 25000)

  const baki = queryGarudaLocalBrain('total baki', sampleState)
  assert.equal(baki.handled, true)
  assert.equal(baki.intent, 'total_baki')
  assert.equal(baki.data.totalDue, 95000)

  const stock = queryGarudaLocalBrain('sariya kitna bacha', sampleState)
  assert.equal(stock.handled, true)
  assert.equal(stock.intent, 'stock_lookup')
  assert.match(stock.reply, /TATA Tiscon/)

  // Regression: "steel stock" must NOT be hijacked by party "Ramesh Steel Traders"
  const steelStock = queryGarudaLocalBrain('steel stock', sampleState)
  assert.equal(steelStock.handled, true)
  assert.equal(steelStock.intent, 'stock_lookup')
  assert.match(steelStock.reply, /TATA Tiscon/)

  const cementStock = queryGarudaLocalBrain('cement stock', {
    ...sampleState,
    parties: [...sampleState.parties, { id: 'p3', name: 'Agarwal Cement House', openingBalance: 0 }]
  })
  assert.equal(cementStock.handled, true)
  assert.equal(cementStock.intent, 'stock_lookup')
  assert.match(cementStock.reply, /UltraTech/)
})

test('buildCompactDbContext excludes raw secrets and parseGarudaAction extracts structured JSON', () => {
  const ctx = buildCompactDbContext(sampleState)
  assert.equal(ctx.totals.invoiceCount, 3)
  assert.equal(ctx.company.bankCount, 2)
  assert.equal('apiKey' in ctx, false)

  const aiReply = [
    'Maine bill padh liya hai.',
    '```garuda_action',
    JSON.stringify({
      type: 'load_quick_bill',
      partyName: 'Ramesh Steel Traders',
      vehicleNo: 'MP09AB1234',
      items: [{ name: 'TATA Tiscon 12mm', qty: 2, unit: 'MT', rate: 62000, gstRate: 18 }]
    }),
    '```'
  ].join('\n')
  const parsed = parseGarudaAction(aiReply)
  assert.equal(parsed.action?.type, 'load_quick_bill')
  assert.equal(parsed.action?.items.length, 1)
  assert.equal(parsed.cleanText, 'Maine bill padh liya hai.')
})

test('buildSystemPrompt brands GARUDA TradeOS, covers all 8 actions, has zero sample names and zero auto-save', () => {
  const prompt = buildSystemPrompt({ company: { name: 'MMSR' } })
  assert.match(prompt, /GARUDA TradeOS/)
  assert.doesNotMatch(prompt, /MMSR \/ AK Trade OS/)
  assert.doesNotMatch(prompt, /Ramesh|Sharma Steels|Shree Satguru|Mahesh/)
  for (const actionType of [
    'load_quick_bill',
    'add_new_party',
    'edit_party',
    'record_payment',
    'update_stock',
    'mark_commission_paid',
    'revoke_invoice',
    'delete_invoice'
  ]) {
    assert.match(prompt, new RegExp(actionType))
  }
  assert.match(prompt, /auto-save/i)
  assert.match(prompt, /Owner Confirm/i)
})

test('askGarudaAi preserves max_tokens 4096, sk-or- model default, and nvapi- CORS message', async () => {
  let seenUrl = ''
  let seenBody = null
  const res = await askGarudaAi({
    prompt: 'Ramesh ko 2 MT sariya 12mm @ 50000 ka pakka bill bana do',
    attachments: [],
    dbContext: { company: { name: 'MMSR' } },
    configOverride: { apiKey: 'sk-or-v1-dummytestkey123456', endpoint: '', model: '', format: 'auto' },
    fetchImpl: async (url, init) => {
      seenUrl = url
      seenBody = JSON.parse(init.body)
      return {
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: 'Bill draft ready hai.\n```garuda_action\n{"type":"load_quick_bill","billType":"gst","partyName":"Ramesh","items":[{"name":"Sariya 12mm","qty":2,"unit":"MT","rate":50000,"gstRate":18}]}\n```'
            }
          }]
        })
      }
    }
  })
  assert.equal(seenUrl, 'https://openrouter.ai/api/v1/chat/completions')
  assert.equal(seenBody.model, 'google/gemini-2.5-flash-lite')
  assert.equal(seenBody.max_tokens, 4096)
  assert.equal(res.ok, true)
  assert.equal(res.action?.type, 'load_quick_bill')
  assert.equal(res.action?.partyName, 'Ramesh')

  const nvRes = await askGarudaAi({
    prompt: 'hello',
    attachments: [],
    dbContext: {},
    configOverride: { apiKey: 'nvapi-dummytestkey123456', endpoint: '', model: '', format: 'auto' },
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch')
    }
  })
  assert.equal(nvRes.ok, false)
  assert.match(nvRes.reply, /CORS/)
})

test('queryGarudaLocalBrain lets text-to-bill and text-to-party pass through to AI even for existing parties', () => {
  const ctx = {
    activeCompany: { id: 'c1', name: 'Sample Traders' },
    parties: [
      { id: 'p1', name: 'Ramesh Traders', openingBalance: 0 },
      { id: 'p2', name: 'Sharma Steels', openingBalance: 0 }
    ],
    invoices: [],
    agents: [],
    commissionEntries: [],
    payments: [],
    products: [{ id: 'pr1', name: 'Sariya 12mm', stockQty: 10, unit: 'MT' }]
  }

  const billDraft = queryGarudaLocalBrain('Ramesh ko 2 MT sariya 12mm @ 50000 ka pakka bill bana do', ctx)
  assert.equal(billDraft.handled, false)
  assert.equal(billDraft.intent, 'ai_action')

  const partyAdd = queryGarudaLocalBrain('nayi party add karo Sharma Steels mobile 9876543210 GSTIN 23ABCDE1234F1Z5', ctx)
  assert.equal(partyAdd.handled, false)
  assert.equal(partyAdd.intent, 'ai_action')

  const kacchaDraft = queryGarudaLocalBrain('Ramesh ko 50 bag cement ka kaccha estimate banao', ctx)
  assert.equal(kacchaDraft.handled, false)
  assert.equal(kacchaDraft.intent, 'ai_action')

  // Existing lookups and how-to guides must still be handled offline
  const lookup = queryGarudaLocalBrain('Ramesh Traders ka hisab', ctx)
  assert.equal(lookup.handled, true)
  assert.equal(lookup.intent, 'party_summary')

  const guide = queryGarudaLocalBrain('pakka bill kaise banaye', ctx)
  assert.equal(guide.handled, true)
  assert.equal(guide.intent, 'app_guide')
})
