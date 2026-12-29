import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveInvoiceDelivery, buildGstr1Csv } from './calc.js'
import { parseMandiAsOfDate, getMandiRateStatus, todayIstIso } from './mandiRates.js'
import { handleProxyRequest } from '../../worker/src/index.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

test('resolveInvoiceDelivery handles placeOfDelivery, deliveryLocation, placeOfSupply, site, and party fallback', () => {
  const fromPlace = resolveInvoiceDelivery(
    { placeOfDelivery: 'Raipur', site: 'Bhilai Plant Gate 2', partyAddress: 'Indore', deliveryDate: '2026-12-24' },
    { address: 'Party HQ' }
  )
  assert.equal(fromPlace.placeOfDelivery, 'Raipur')
  assert.equal(fromPlace.shipToAddress, 'Bhilai Plant Gate 2')
  assert.equal(fromPlace.deliveryDate, '2026-12-24')
  assert.equal(fromPlace.billAddress, 'Indore')

  const fromDeliveryLoc = resolveInvoiceDelivery(
    { deliveryLocation: 'Bilaspur Bypass', partyAddress: '  ' },
    { address: 'Jabalpur' }
  )
  assert.equal(fromDeliveryLoc.placeOfDelivery, 'Bilaspur Bypass')
  assert.equal(fromDeliveryLoc.shipToAddress, 'Bilaspur Bypass')
  assert.equal(fromDeliveryLoc.billAddress, 'Jabalpur')

  const fromSiteOnly = resolveInvoiceDelivery({ site: 'Durg Site 4' }, { address: 'Nagpur' })
  assert.equal(fromSiteOnly.placeOfDelivery, 'Durg Site 4')
  assert.equal(fromSiteOnly.shipToAddress, 'Durg Site 4')

  const empty = resolveInvoiceDelivery({ placeOfDelivery: '   ', site: '' }, { address: 'Default Addr' })
  assert.equal(empty.placeOfDelivery, '')
  assert.equal(empty.shipToAddress, 'Default Addr')
  assert.equal(empty.deliveryDate, '')
})

test('buildGstr1Csv falls back to deliveryLocation when placeOfDelivery is absent', () => {
  const csv = buildGstr1Csv(
    [
      {
        invoiceNo: 'MMSR/26-27/G-01',
        date: '2026-12-24',
        billType: 'gst',
        mode: 'inter',
        partyName: 'Test Traders',
        partyGstin: '22ABCDE1234F1Z5',
        deliveryLocation: 'Korba Industrial Area',
        grandTotal: 118000,
        items: [{ name: 'TMT 12mm', qty: 2, unit: 'MT', hsn: '72142090', taxableValue: 100000, gstRate: 18, igst: 18000 }]
      }
    ],
    new Map()
  )
  assert.ok(csv.includes('Korba Industrial Area'))
})

test('parseMandiAsOfDate parses common feed formats and rejects invalid input', () => {
  assert.equal(parseMandiAsOfDate('23 Dec 2026')?.iso, '2026-12-23')
  assert.equal(parseMandiAsOfDate('23 Dec 2026')?.shortLabel, '23 Dec')
  assert.equal(parseMandiAsOfDate('2026-12-23')?.iso, '2026-12-23')
  assert.equal(parseMandiAsOfDate('23-12-2026')?.iso, '2026-12-23')
  assert.equal(parseMandiAsOfDate('23/12/2026')?.iso, '2026-12-23')
  assert.equal(parseMandiAsOfDate('Dec 23, 2026')?.iso, '2026-12-23')
  assert.equal(parseMandiAsOfDate('not-a-date'), null)
  assert.equal(parseMandiAsOfDate(''), null)
  assert.match(todayIstIso(new Date('2026-12-23T20:00:00Z')), /^2026-12-24$/)
})

test('getMandiRateStatus shows LIVE only when updated today without error, else amber stale badge', () => {
  const baseRates = { source: 'live', sariyaIsiMt: 52500, raigarhMt: 52000 }

  const live = getMandiRateStatus(
    { ...baseRates, asOfDate: '24 Dec 2026' },
    { todayIsoStr: '2026-12-24', rateError: '' }
  )
  assert.equal(live.isLive, true)
  assert.equal(live.isStale, false)
  assert.equal(live.label, 'LIVE')
  assert.equal(live.tone, 'emerald')

  const tMinus1 = getMandiRateStatus(
    { ...baseRates, asOfDate: '23 Dec 2026' },
    { todayIsoStr: '2026-12-24', rateError: '' }
  )
  assert.equal(tMinus1.isLive, false)
  assert.equal(tMinus1.isStale, true)
  assert.equal(tMinus1.label, 'T-1 · 23 Dec')
  assert.equal(tMinus1.tone, 'amber')

  const tMinus3 = getMandiRateStatus(
    { ...baseRates, asOfDate: '21-12-2026' },
    { todayIsoStr: '2026-12-24', rateError: '' }
  )
  assert.equal(tMinus3.label, 'T-3 · 21 Dec')

  const errored = getMandiRateStatus(
    { ...baseRates, asOfDate: '24 Dec 2026' },
    { todayIsoStr: '2026-12-24', rateError: 'Network error' }
  )
  assert.equal(errored.isLive, false)
  assert.equal(errored.isStale, true)
  assert.equal(errored.label, 'STALE · 24 Dec')

  const noData = getMandiRateStatus(
    { source: 'none', sariyaIsiMt: 0, raigarhMt: 0, asOfDate: '24 Dec 2026' },
    { todayIsoStr: '2026-12-24', rateError: '' }
  )
  assert.equal(noData.isLive, false)
  assert.equal(noData.isStale, false)
  assert.equal(noData.label, '')
})

test('worker /v1/rates endpoint is detached (410 Gone) while /health stays active', async () => {
  const ratesRes = await handleProxyRequest(new Request('https://proxy.example.com/v1/rates', { method: 'GET' }), {})
  assert.equal(ratesRes.status, 410)
  const ratesJson = await ratesRes.json()
  assert.equal(ratesJson.ok, false)

  const healthRes = await handleProxyRequest(new Request('https://proxy.example.com/health', { method: 'GET' }), {})
  assert.equal(healthRes.status, 200)
  const healthJson = await healthRes.json()
  assert.equal(healthJson.ok, true)
  assert.equal(healthJson.service, 'garuda-tradeos-ai-proxy')
})

test('HomeView imports getInwardItems and has mandi-rate auto-fetch removed; StatementModal uses resolveInvoiceDelivery', () => {
  const homeSrc = fs.readFileSync(path.join(__dirname, '../components/HomeView.jsx'), 'utf8')
  assert.match(homeSrc, /import\s*\{[^}]*\bgetInwardItems\b[^}]*\}\s*from\s*['"]\.\.\/lib\/mandiRates\.js['"]/)
  assert.ok(!homeSrc.includes('fetchLiveMandiRates'))
  assert.ok(!homeSrc.includes('Raipur Mandi Bhav'))
  assert.ok(!homeSrc.includes('Ayron Mart'))

  const stmtSrc = fs.readFileSync(path.join(__dirname, '../components/StatementModal.jsx'), 'utf8')
  assert.match(stmtSrc, /import\s*\{[^}]*\bresolveInvoiceDelivery\b[^}]*\}\s*from\s*['"]\.\.\/lib\/calc\.js['"]/)
  assert.ok(stmtSrc.includes('resolveInvoiceDelivery(inv, p)'))

  const qbSrc = fs.readFileSync(path.join(__dirname, '../components/QuickBillView.jsx'), 'utf8')
  assert.ok(qbSrc.includes('prev === prevPartyAddr'))
})

test('InvoicePrintModal and renderInvoiceToCanvas keep HSN colgroup, consistent discount totals, and dynamic canvas height', () => {
  const modalSrc = fs.readFileSync(path.join(__dirname, '../components/InvoicePrintModal.jsx'), 'utf8')
  assert.ok(modalSrc.includes('print-hsn-tbl'))
  assert.ok(modalSrc.includes('<colgroup>'))
  assert.ok(modalSrc.includes('Taxable Value'))
  assert.ok(modalSrc.includes('GST Total'))

  const shareSrc = fs.readFileSync(path.join(__dirname, './nativeShare.js'), 'utf8')
  assert.ok(shareSrc.includes('subTotalBeforeDiscount'))
  assert.ok(!shareSrc.includes('const maxRows = Math.min(items.length, 22)'))
  assert.ok(shareSrc.includes('fmtNum(h.taxable, 2)'))
  assert.ok(shareSrc.includes('bankValMaxW'))
})
