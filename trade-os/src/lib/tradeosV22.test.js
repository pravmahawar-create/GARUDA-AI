import test from 'node:test'
import assert from 'node:assert/strict'
import { pushBackHandler, runTopBackHandler, clearBackHandlers } from './nativeMedia.js'
import { buildPdfFromJpegBytes } from './nativeShare.js'
import { getInwardItems, hasAnyMandiRate } from './mandiRates.js'
import { DEFAULT_PROXY_URL, sanitizeProxyUrl } from './garudaAiClient.js'

test('pushBackHandler / runTopBackHandler executes in strict LIFO order', () => {
  clearBackHandlers()
  const order = []
  const unsub1 = pushBackHandler(() => {
    order.push('modal1')
    return true
  })
  pushBackHandler(() => {
    order.push('confirm2')
    return true
  })
  assert.equal(runTopBackHandler(), true)
  assert.deepEqual(order, ['confirm2'])
  unsub1()
  clearBackHandlers()
})

test('buildPdfFromJpegBytes outputs a valid PDF-1.4 binary with A4 media box and embedded JPEG', () => {
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9])
  const pdf = buildPdfFromJpegBytes(fakeJpeg, 1240, 1754)
  const text = new TextDecoder('latin1').decode(pdf)
  assert.ok(text.startsWith('%PDF-1.4'))
  assert.ok(text.includes('/Subtype /Image'))
  assert.ok(text.includes('/Filter /DCTDecode'))
  assert.ok(text.includes('/MediaBox [0 0 595.28 841.89]'))
  assert.ok(text.includes('xref'))
  assert.ok(text.trimEnd().endsWith('%%EOF'))
})

test('getInwardItems handles multi-item mix trucks and legacy single-product entries', () => {
  const mix = {
    items: [
      { productId: 'c1', productName: 'ACC PPC', qty: 100, unit: 'bag' },
      { productId: 'c2', productName: 'UltraTech PPC', qty: 100, unit: 'bag' },
      { productId: 'c3', productName: 'Mycem PPC', qty: 100, unit: 'bag' }
    ]
  }
  assert.equal(getInwardItems(mix).length, 3)

  const legacy = { productId: 's1', productName: 'Kamal 12mm', kaantaWeight: 10, weightUnit: 'MT', kaantaKg: 10000 }
  const wrapped = getInwardItems(legacy)
  assert.equal(wrapped.length, 1)
  assert.equal(wrapped[0].productId, 's1')
  assert.equal(wrapped[0].qty, 10)
})

test('hasAnyMandiRate, DEFAULT_PROXY_URL, and sanitizeProxyUrl auto-heal worker.dev typo', () => {
  assert.equal(hasAnyMandiRate({ sariyaIsiMt: 0, sariyaBrandedMt: 0, cementPpcBag: 0, cementOpcBag: 0 }), false)
  assert.equal(hasAnyMandiRate({ sariyaIsiMt: 51500 }), true)
  assert.equal(DEFAULT_PROXY_URL, 'https://garuda-tradeos-ai-proxy.garudaos.workers.dev')
  assert.equal(
    sanitizeProxyUrl('https://garuda-tradeos-ai-proxy.garudaos.worker.dev/'),
    'https://garuda-tradeos-ai-proxy.garudaos.workers.dev'
  )
  assert.equal(sanitizeProxyUrl(''), 'https://garuda-tradeos-ai-proxy.garudaos.workers.dev')
})
