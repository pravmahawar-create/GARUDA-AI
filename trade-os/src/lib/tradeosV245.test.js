import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { askGarudaAi } from './garudaAiClient.js'
import { scoreNameMatch, extractTokens } from './garudaLocalBrain.js'
import { handleProxyRequest } from '../../worker/src/index.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

test('callGarudaProxy sends single-copy attachment payload (base64 only, no duplicate dataUrl)', async () => {
  let capturedBody = null
  const mockFetch = async (_url, opts) => {
    capturedBody = JSON.parse(opts.body)
    return new Response(
      JSON.stringify({ reply: 'OK draft', provider: 'garuda-primary' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )
  }

  const fakeBase64 = 'aGVsbG8='
  const res = await askGarudaAi({
    prompt: 'Bill read karo',
    attachments: [
      {
        name: 'bill.jpg',
        mimeType: 'image/jpeg',
        kind: 'image',
        base64: fakeBase64,
        dataUrl: `data:image/jpeg;base64,${fakeBase64}`
      },
      {
        name: 'fallback.png',
        mimeType: 'image/png',
        kind: 'image',
        dataUrl: `data:image/png;base64,${fakeBase64}`
      }
    ],
    dbContext: {},
    history: [],
    fetchImpl: mockFetch,
    configOverride: { proxyUrl: 'https://proxy.example.com', mode: 'online' }
  })

  assert.equal(res.ok, true)
  assert.ok(capturedBody && Array.isArray(capturedBody.attachments))
  assert.equal(capturedBody.attachments.length, 2)
  assert.equal(capturedBody.attachments[0].base64, fakeBase64)
  assert.equal('dataUrl' in capturedBody.attachments[0], false)
  assert.equal(capturedBody.attachments[1].base64, fakeBase64)
  assert.equal('dataUrl' in capturedBody.attachments[1], false)
})

test('worker handleProxyRequest still works cleanly with base64-only attachment (OpenAI-compatible fallback)', async () => {
  let openRouterBody = null
  const mockFetch = async (url, opts) => {
    if (String(url).includes('openrouter.ai')) {
      openRouterBody = JSON.parse(opts.body)
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'OK fallback' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    }
    return new Response('nope', { status: 500 })
  }

  const res = await handleProxyRequest(
    new Request('https://proxy.example.com/v1/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: 'Analyze',
        attachments: [{ name: 'b.jpg', mimeType: 'image/jpeg', kind: 'image', base64: 'YWJj' }]
      })
    }),
    { OPENROUTER_API_KEY: 'sk-or-test-key' },
    mockFetch
  )

  assert.equal(res.status, 200)
  const json = await res.json()
  assert.equal(json.reply, 'OK fallback')
  const imgPart = openRouterBody.messages.at(-1).content.find((p) => p.type === 'image_url')
  assert.equal(imgPart.image_url.url, 'data:image/jpeg;base64,YWJj')
})

test('scoreNameMatch and extractTokens support fuzzy party/product matching while rejecting generic-only words', () => {
  const tokens1 = extractTokens('Shree Mahalaxmi Trdr')
  assert.ok(scoreNameMatch('Mahalaxmi Traders', 'Shree Mahalaxmi Trdr', tokens1) >= 20)

  const tokens2 = extractTokens('Kamdhenu 12mm')
  assert.ok(scoreNameMatch('Kamdhenu 12mm Sariya - Branded', 'Kamdhenu 12mm', tokens2) >= 20)

  const genericTokens = extractTokens('Steel Traders')
  assert.equal(scoreNameMatch('Mahalaxmi Steel Traders', 'Steel Traders', genericTokens), 0)
})

test('MainActivity uses 60s read timeout for native proxy requests', () => {
  const javaSrc = fs.readFileSync(
    path.join(__dirname, '../../android/app/src/main/java/in/garudaos/tradeos/MainActivity.java'),
    'utf8'
  )
  assert.ok(javaSrc.includes('conn.setReadTimeout(60000);'))
  assert.ok(!javaSrc.includes('conn.setReadTimeout(25000);'))
})

test('mark_commission_paid in App.jsx is idempotent paid while preserving manual UI toggle', () => {
  const appSrc = fs.readFileSync(path.join(__dirname, '../App.jsx'), 'utf8')
  assert.ok(appSrc.includes('const handleMarkCommissionPaid = async (id, forcePaid = false) =>'))
  assert.ok(appSrc.includes("if (forcePaid && prev.status === 'paid')"))
  assert.ok(appSrc.includes("const nextStatus = forcePaid ? 'paid' : (prev.status === 'paid' ? 'pending' : 'paid')"))
  assert.ok(appSrc.includes('await handleMarkCommissionPaid(entry.id, true)'))
})

test('QuickBillView wires fuzzy matching, missing draft fields, non-destructive merge, and unmatched warnings', () => {
  const qbSrc = fs.readFileSync(path.join(__dirname, '../components/QuickBillView.jsx'), 'utf8')
  assert.match(qbSrc, /import\s*\{[^}]*\bscoreNameMatch\b[^}]*\bextractTokens\b[^}]*\}\s*from\s*'\.\.\/lib\/garudaLocalBrain\.js'/)
  for (const field of [
    'pendingBillDraft.date',
    'pendingBillDraft.mode',
    'pendingBillDraft.taxMode',
    'pendingBillDraft.discount',
    'pendingBillDraft.freight',
    'pendingBillDraft.loading',
    'pendingBillDraft.unloading',
    'pendingBillDraft.ewayBillNo',
    'pendingBillDraft.lrNo',
    'pendingBillDraft.paidAmount',
    'pendingBillDraft.partyMobile',
    'pendingBillDraft.invoiceNo',
    'pendingBillDraft.placeOfDelivery',
    'pendingBillDraft.deliveryLocation',
    'pendingBillDraft.site'
  ]) {
    assert.ok(qbSrc.includes(field), `Missing field handling: ${field}`)
  }
  assert.ok(qbSrc.includes('draftConflictItems'))
  assert.ok(qbSrc.includes('Append ('))
  assert.ok(qbSrc.includes('Replace'))
  assert.ok(qbSrc.includes('draftWarnings'))
  assert.ok(qbSrc.includes('Draft Verify Notice'))
  assert.ok(qbSrc.includes('pendingBillDraft.partyId && p.id === pendingBillDraft.partyId'))
  assert.ok(qbSrc.includes('setSite(String(pendingBillDraft.site).trim())'))
  assert.match(qbSrc, /setPartyId\(nextId\)\s*setDraftPartyMobile\(''\)/)
})

test('GarudaAssistantModal confirm cards show preview, product selector, and invoice party/total', () => {
  const modalSrc = fs.readFileSync(path.join(__dirname, '../components/GarudaAssistantModal.jsx'), 'utf8')
  // load_quick_bill preview
  assert.ok(modalSrc.includes('confirmDraft.placeOfDelivery || confirmDraft.deliveryLocation || confirmDraft.site'))
  assert.ok(modalSrc.includes('Disc:'))
  assert.ok(modalSrc.includes('Freight:'))
  assert.ok(modalSrc.includes('Loading:'))
  assert.ok(modalSrc.includes('Unloading:'))
  // update_stock product selector
  assert.ok(modalSrc.includes('value={confirmDraft.productId || \'\'}'))
  assert.ok(modalSrc.includes('products.map((p) => ('))
  assert.match(modalSrc, /productId:\s*'',\s*productName:\s*'',\s*currentStock:\s*0/)
  // revoke/delete invoice context
  assert.ok(modalSrc.includes('targetInv?.invoiceNo'))
  assert.ok(modalSrc.includes('targetInv.partyName'))
  assert.ok(modalSrc.includes('targetInv.grandTotal'))
})

test('version bumped to 2.5.1 and versionCode 18', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../../package.json'), 'utf8'))
  assert.equal(pkg.version, '2.5.1')
  const gradle = fs.readFileSync(path.join(__dirname, '../../android/app/build.gradle'), 'utf8')
  assert.ok(gradle.includes('versionCode 18'))
  assert.ok(gradle.includes('versionName "2.5.1"'))
})

test('Android hardening: allowBackup false, isolated callbacks, strict host allowlist without .workers.dev wildcard', () => {
  const manifest = fs.readFileSync(path.join(__dirname, '../../android/app/src/main/AndroidManifest.xml'), 'utf8')
  assert.ok(manifest.includes('android:allowBackup="false"'))
  const javaSrc = fs.readFileSync(
    path.join(__dirname, '../../android/app/src/main/java/in/garudaos/tradeos/MainActivity.java'),
    'utf8'
  )
  assert.ok(javaSrc.includes('pendingCameraCallbackId'))
  assert.ok(javaSrc.includes('pendingPickerCallbackId'))
  assert.ok(javaSrc.includes('MAX_HTTP_RESPONSE_BYTES'))
  assert.ok(javaSrc.includes('conn.setInstanceFollowRedirects(false);'))
  assert.ok(javaSrc.includes('try (InputStream stream = is)'))
  assert.ok(!javaSrc.includes('.endsWith(".workers.dev")'))
})
