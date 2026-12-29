import test from 'node:test'
import assert from 'node:assert/strict'
import {
  zeroGapDeleteAndResequence,
  computeInvoiceEditStockDeltas,
  computePaymentAdjustedPaidAmount
} from './calc.js'
import { parseOfflineActionDraft, parseGarudaAction, GARUDA_ACTION_TYPES, queryGarudaLocalBrain, buildCompactDbContext } from './garudaLocalBrain.js'
import { resolveAutoConfig, testAiConnection, askGarudaAi } from './garudaAiClient.js'
import { handleProxyRequest } from '../../worker/src/index.js'

const SAMPLE_DB = {
  parties: [
    { id: 'p1', name: 'Alpha Iron Works', mobile: '9876500001', gstin: '23ABCDE1234F1Z5', address: 'Indore' }
  ],
  agents: [
    { id: 'a1', name: 'Broker One', active: true }
  ],
  products: [
    { id: 'pr1', category: 'Sariya - Branded', brand: 'Kamal', variant: '12mm', unit: 'kg', stockQty: 2000 },
    { id: 'pr2', category: 'Cement', brand: 'UltraTech', variant: 'PPC', unit: 'bag', stockQty: 100 }
  ],
  invoices: [
    { id: 'i1', invoiceNo: 'MMSR/26-27/001', billType: 'gst', partyId: 'p1', partyName: 'Alpha Iron Works', status: 'saved' },
    { id: 'i2', invoiceNo: 'K-001', billType: 'kaccha', partyId: 'p1', partyName: 'Alpha Iron Works', status: 'saved' }
  ],
  commissionEntries: [
    { id: 'c1', agentId: 'a1', agentName: 'Broker One', invoiceId: 'i1', invoiceNo: 'MMSR/26-27/001', totalComm: 1500, status: 'pending' }
  ]
}

test('offline action draft parser produces structured drafts for all 8 action types', () => {
  const bill = parseOfflineActionDraft('Alpha Iron Works ko 2 MT sariya 12mm @ 52000 ka pakka bill bana do', SAMPLE_DB)
  assert.equal(bill?.action?.type, 'load_quick_bill')
  assert.equal(bill?.action?.billType, 'gst')
  assert.equal(bill?.action?.partyName, 'Alpha Iron Works')
  assert.equal(bill?.action?.items[0].qty, 2)
  assert.equal(bill?.action?.items[0].rate, 52000)

  const addParty = parseOfflineActionDraft('nayi party add karo Zenith Traders mobile 9811223344 GSTIN 23AABCU9603R1ZM', SAMPLE_DB)
  assert.equal(addParty?.action?.type, 'add_new_party')
  assert.equal(addParty?.action?.mobile, '9811223344')
  assert.equal(addParty?.action?.gstin, '23AABCU9603R1ZM')

  const editParty = parseOfflineActionDraft('edit party Alpha Iron Works mobile 9988776655', SAMPLE_DB)
  assert.equal(editParty?.action?.type, 'edit_party')
  assert.equal(editParty?.action?.partyId, 'p1')
  assert.equal(editParty?.action?.mobile, '9988776655')

  const pay = parseOfflineActionDraft('Alpha Iron Works se 25000 UPI payment aya', SAMPLE_DB)
  assert.equal(pay?.action?.type, 'record_payment')
  assert.equal(pay?.action?.partyId, 'p1')
  assert.equal(pay?.action?.amount, 25000)
  assert.equal(pay?.action?.mode, 'UPI')

  const stock = parseOfflineActionDraft('UltraTech PPC stock set 180 bag', SAMPLE_DB)
  assert.equal(stock?.action?.type, 'update_stock')
  assert.equal(stock?.action?.productId, 'pr2')
  assert.equal(stock?.action?.newStockQty, 180)

  const comm = parseOfflineActionDraft('Broker One ka commission paid mark karo', SAMPLE_DB)
  assert.equal(comm?.action?.type, 'mark_commission_paid')
  assert.equal(comm?.action?.entryId, 'c1')

  const revoke = parseOfflineActionDraft('bill MMSR/26-27/001 cancel karo', SAMPLE_DB)
  assert.equal(revoke?.action?.type, 'revoke_invoice')
  assert.equal(revoke?.action?.invoiceId, 'i1')
  assert.equal(revoke?.action?.mode, 'revoke')

  const del = parseOfflineActionDraft('bill K-001 delete karo', SAMPLE_DB)
  assert.equal(del?.action?.type, 'delete_invoice')
  assert.equal(del?.action?.invoiceId, 'i2')
  assert.equal(del?.action?.allowPakkaOverride, false)
})

test('parseGarudaAction accepts all 8 unified action types', () => {
  for (const type of GARUDA_ACTION_TYPES) {
    const raw = `Draft ready.\n\`\`\`garuda_action\n${JSON.stringify({ type, test: true })}\n\`\`\``
    const res = parseGarudaAction(raw)
    assert.equal(res.action?.type, type)
    assert.equal(res.cleanText, 'Draft ready.')
  }
})

test('zeroGapDeleteAndResequence preserves manualInvoiceNo custom numbers without overwriting', () => {
  const invoices = [
    { id: '1', companyId: 'mmsr', billType: 'gst', fy: '26-27', seqNo: 1, invoiceNo: 'MMSR/26-27/001', date: '2026-04-01' },
    { id: '2', companyId: 'mmsr', billType: 'gst', fy: '26-27', seqNo: 2, invoiceNo: 'CUSTOM-99', manualInvoiceNo: true, date: '2026-04-02' },
    { id: '3', companyId: 'mmsr', billType: 'gst', fy: '26-27', seqNo: 3, invoiceNo: 'MMSR/26-27/002', manualInvoiceNo: true, date: '2026-04-03' },
    { id: '4', companyId: 'mmsr', billType: 'gst', fy: '26-27', seqNo: 4, invoiceNo: 'MMSR/26-27/004', date: '2026-04-04' }
  ]
  const res = zeroGapDeleteAndResequence({
    invoices,
    deleteId: '1',
    companyId: 'mmsr',
    shortCode: 'MMSR',
    allowPakkaOverride: true
  })
  assert.equal(res.ok, true)
  const custom = res.remaining.find((x) => x.id === '2')
  const customColliding = res.remaining.find((x) => x.id === '3')
  const auto = res.remaining.find((x) => x.id === '4')
  assert.equal(custom.invoiceNo, 'CUSTOM-99')
  assert.equal(customColliding.invoiceNo, 'MMSR/26-27/002')
  // Auto bill #4 must become 001 (not overwrite custom 002)
  assert.equal(auto.invoiceNo, 'MMSR/26-27/001')
})

test('computeInvoiceEditStockDeltas handles steel MT/kg and cement bags accurately', () => {
  const prodMap = new Map([
    ['steel1', { id: 'steel1', category: 'Sariya - Branded' }],
    ['cem1', { id: 'cem1', category: 'Cement' }]
  ])
  const oldItems = [
    { productId: 'steel1', qty: 2, unit: 'MT' }, // 2000 kg
    { productId: 'cem1', qty: 50, unit: 'bag' } // 50 bags
  ]
  const newItems = [
    { productId: 'steel1', qty: 2.5, unit: 'MT' }, // 2500 kg (+500 to subtract)
    { productId: 'cem1', qty: 30, unit: 'bag' } // 30 bags (-20 to restore)
  ]
  const deltas = computeInvoiceEditStockDeltas(oldItems, newItems, prodMap)
  assert.equal(deltas.get('steel1'), 500)
  assert.equal(deltas.get('cem1'), -20)
})

test('computePaymentAdjustedPaidAmount adjusts invoice paidAmount on edit and delete', () => {
  assert.equal(computePaymentAdjustedPaidAmount(5000, 10000, 2000, 3500), 6500)
  assert.equal(computePaymentAdjustedPaidAmount(5000, 10000, 2000, 0), 3000)
  assert.equal(computePaymentAdjustedPaidAmount(9000, 10000, 1000, 5000), 10000)
  assert.equal(computePaymentAdjustedPaidAmount(1000, 10000, 2000, 0), 0)
})

test('garudaAiClient uses qwen/qwen3.8-27b for Groq and removes EOL nvapi- default', () => {
  const groq = resolveAutoConfig({ apiKey: 'gsk_testkey123456' })
  assert.equal(groq.model, 'qwen/qwen3.8-27b')
  assert.equal(groq.endpoint, 'https://api.groq.com/openai/v1/chat/completions')

  const nv = resolveAutoConfig({ apiKey: 'nvapi-testkey123456' })
  assert.equal(nv.endpoint, '')
  assert.equal(nv.model, '')
})

test('Cloudflare Worker proxy failover: Gemini -> OpenRouter -> Groq, PIN auth, CORS, redaction', async () => {
  const env = {
    GEMINI_API_KEY: 'AIza_SECRET_GEMINI_1111',
    OPENROUTER_API_KEY: 'sk-or-SECRET_OR_2222',
    GROQ_API_KEY: 'gsk_SECRET_GROQ_3333',
    ACCESS_PIN: '7788'
  }

  // CORS preflight
  const optRes = await handleProxyRequest(
    new Request('https://proxy.example/v1/chat', { method: 'OPTIONS' }),
    env,
    async () => { throw new Error('should not fetch') }
  )
  assert.equal(optRes.status, 204)
  assert.equal(optRes.headers.get('Access-Control-Allow-Origin'), '*')

  // Missing PIN => 401
  const unauthRes = await handleProxyRequest(
    new Request('https://proxy.example/v1/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'hi' })
    }),
    env,
    async () => { throw new Error('should not fetch') }
  )
  assert.equal(unauthRes.status, 401)

  // Failover: Gemini 429 -> OpenRouter 500 -> Groq 200
  const calledUrls = []
  const okRes = await handleProxyRequest(
    new Request('https://proxy.example/v1/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Garuda-Pin': '7788' },
      body: JSON.stringify({ prompt: 'hello' })
    }),
    env,
    async (url) => {
      calledUrls.push(String(url))
      if (String(url).includes('generativelanguage')) {
        return new Response(`quota exceeded for ${env.GEMINI_API_KEY}`, { status: 429 })
      }
      if (String(url).includes('openrouter.ai')) {
        return new Response('upstream error', { status: 500 })
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'Namaste from fallback 2' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }
  )
  assert.equal(okRes.status, 200)
  const payload = await okRes.json()
  assert.equal(payload.ok, true)
  assert.equal(payload.provider, 'garuda-fallback-2')
  assert.equal(payload.model, 'qwen/qwen3.8-27b')
  assert.equal(calledUrls.length, 3)
  // Secret must be redacted from attempts log
  assert.doesNotMatch(JSON.stringify(payload), /AIza_SECRET_GEMINI_1111/)
  assert.match(payload.attempts[0].error, /\[REDACTED\]/)

  // testAiConnection against /health
  const conn = await testAiConnection(
    { proxyUrl: 'https://proxy.example', proxyPin: '7788' },
    (url, init) => handleProxyRequest(new Request(url, init), env, async () => { throw new Error('no upstream') })
  )
  assert.equal(conn.ok, true)
  assert.match(conn.message, /3 failover providers ready/)

  // askGarudaAi uses Proxy first
  const clientRes = await askGarudaAi({
    prompt: 'hi',
    configOverride: { proxyUrl: 'https://proxy.example', proxyPin: '7788' },
    fetchImpl: (url, init) =>
      handleProxyRequest(new Request(url, init), env, async () =>
        new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'Hello from primary' }] } }] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
  })
  assert.equal(clientRes.ok, true)
  assert.equal(clientRes.provider, 'garuda-primary')

  // Wrong PIN on /health must not leak providers list
  const badHealth = await handleProxyRequest(
    new Request('https://proxy.example/health', { method: 'GET', headers: { 'X-Garuda-Pin': '0000' } }),
    env,
    async () => { throw new Error('no upstream') }
  )
  const badHealthJson = await badHealth.json()
  assert.equal(badHealthJson.pinRequired, true)
  assert.equal(badHealthJson.pinValid, false)
  assert.equal(badHealthJson.providerCount, 0)
  assert.deepEqual(badHealthJson.providers, [])
})

test('cancelled commission entries are excluded from totals, context, and offline mark_commission_paid drafts', () => {
  const dbWithCancelled = {
    ...SAMPLE_DB,
    commissionEntries: [
      { id: 'c_active', agentId: 'a1', agentName: 'Broker One', invoiceId: 'i1', invoiceNo: 'MMSR/26-27/001', totalComm: 1500, steelComm: 1500, cementComm: 0, status: 'pending' },
      { id: 'c_cancelled', agentId: 'a1', agentName: 'Broker One', invoiceId: 'i9', invoiceNo: 'MMSR/26-27/009', totalComm: 9999, steelComm: 9999, cementComm: 0, status: 'cancelled' }
    ]
  }
  const q = queryGarudaLocalBrain('Broker One commission kitna hua', dbWithCancelled)
  assert.equal(q.handled, true)
  assert.equal(q.data.pending, 1500)
  assert.equal(q.data.total, 1500)
  assert.equal(q.data.entriesCount, 1)

  const ctx = buildCompactDbContext(dbWithCancelled)
  assert.equal(ctx.totals.pendingCommission, 1500)

  const draft = parseOfflineActionDraft('bill MMSR/26-27/009 commission paid mark karo', dbWithCancelled)
  assert.equal(draft?.action?.entryId, '')
})
