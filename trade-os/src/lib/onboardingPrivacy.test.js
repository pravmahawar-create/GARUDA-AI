import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { suggestShortCode, normalizeOnboardingFirm } from './onboarding.js'
import { buildStarterProducts } from '../db/seed.js'
import { getIndustryPackList } from '../config/industryPacks.js'
import { APP_VERSION } from '../config/appMeta.js'
import { validateBackupJson } from './calc.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const srcDir = path.resolve(__dirname, '..')

const decodeB64 = (s) => Buffer.from(s, 'base64').toString('utf8')

const FORBIDDEN_PRIVATE_PATTERNS = [
  /MMSR\s*Tradecom/i,
  new RegExp(decodeB64('MjNBQVRDTTU4MzRBMVpK'), 'i'),
  new RegExp(decodeB64('OTc1MzQzNTEzNQ==')),
  new RegExp(decodeB64('bW9uaWthZ3VwdGEwMjEyQGdtYWlsLmNvbQ=='), 'i'),
  new RegExp(decodeB64('bW1zckB1Ym9p'), 'i'),
  new RegExp(decodeB64('NTcxNzAxMDEwMDUwNDU3')),
  new RegExp(decodeB64('VUJJTjA1NTcxNzA='), 'i'),
  /A\.K\s*Trading\s*Company/i,
  /AWADHPURI\s*GATE/i,
  /Shakti\s*Bahvan/i
]

function walkProductionSourceFiles(dir) {
  const results = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...walkProductionSourceFiles(full))
    } else if (/\.(js|jsx|css|html)$/.test(entry.name) && !/\.test\.js$/.test(entry.name)) {
      results.push(full)
    }
  }
  return results
}

test('zero private company details leaked in src/ production files', () => {
  const files = walkProductionSourceFiles(srcDir)
  assert.ok(files.length > 5, 'Expected production source files to scan')
  const leaks = []
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8')
    for (const pattern of FORBIDDEN_PRIVATE_PATTERNS) {
      if (pattern.test(content)) {
        leaks.push(`${path.relative(srcDir, file)} matched ${pattern}`)
      }
    }
  }
  assert.deepEqual(leaks, [], `Private data leak detected:\n${leaks.join('\n')}`)
})

test('seed.js has no DEFAULT_COMPANIES export and no hardcoded phone/GSTIN', () => {
  const seedText = fs.readFileSync(path.join(srcDir, 'db', 'seed.js'), 'utf8')
  assert.equal(/export\s+const\s+DEFAULT_COMPANIES/.test(seedText), false)
  assert.equal(/needsOnboarding\s*:\s*true/.test(seedText), true)
})

test('suggestShortCode derives clean invoice codes from arbitrary firm names', () => {
  assert.equal(suggestShortCode(''), '')
  assert.equal(suggestShortCode('Shree Ganesh Traders'), 'SGT')
  assert.equal(suggestShortCode('Verma Hardware'), 'VH')
  assert.equal(suggestShortCode('Apex'), 'APEX')
  assert.equal(suggestShortCode('R.K. Enterprises & Co'), 'RKEC')
})

test('normalizeOnboardingFirm validates required fields and builds clean company record', () => {
  const empty = normalizeOnboardingFirm({ name: '   ', shortCode: '' })
  assert.equal(empty.valid, false)

  const shortCodeFail = normalizeOnboardingFirm({ name: 'Demo Firm', shortCode: 'D' })
  assert.equal(shortCodeFail.valid, false)

  const ok = normalizeOnboardingFirm({
    name: 'Shree Kirana Store',
    shortName: 'Shree Kirana',
    shortCode: 'sks-1',
    industryPackId: 'fmcg_kirana',
    seedStarterCatalog: false
  })
  assert.equal(ok.valid, true)
  assert.equal(ok.company.name, 'Shree Kirana Store')
  assert.equal(ok.company.shortName, 'Shree Kirana')
  assert.equal(ok.company.shortCode, 'SKS1')
  assert.equal(ok.company.industryPackId, 'fmcg_kirana')
  assert.equal(ok.company.gstin, '')
  assert.equal(ok.company.phone, '')
  assert.equal(ok.company.bankAccount, '')
  assert.equal(ok.company.isComplete, false)
  assert.equal(ok.seedStarterCatalog, false)

  // Unknown pack falls back safely
  const fallback = normalizeOnboardingFirm({
    name: 'Test Co',
    shortCode: 'TC',
    industryPackId: 'non_existent_pack'
  })
  assert.equal(fallback.valid, true)
  assert.equal(fallback.company.industryPackId, 'building_materials')
  assert.equal(fallback.seedStarterCatalog, true)
})

test('buildStarterProducts generates zero-rate, zero-stock items for all 5 industry packs', () => {
  const packs = getIndustryPackList()
  assert.equal(packs.length, 5)
  for (const pack of packs) {
    const items = buildStarterProducts('co_test_1', pack.id)
    assert.ok(items.length >= 3, `Expected starter items for pack ${pack.id}`)
    const ids = new Set(items.map((x) => x.id))
    assert.equal(ids.size, items.length, `Duplicate IDs in pack ${pack.id}`)
    for (const item of items) {
      assert.equal(item.companyId, 'co_test_1')
      assert.equal(item.purchaseRate, 0)
      assert.equal(item.saleRate, 0)
      assert.equal(item.stockQty, 0)
    }
  }
})

test('APP_VERSION matches v2.5.1 and validateBackupJson supports legacy + new app id', () => {
  assert.equal(APP_VERSION, '2.5.1')
  assert.equal(
    validateBackupJson({ app: 'mmsr-ak-trade-os', tables: { companies: [{ id: 'c1' }] } }).valid,
    true
  )
  assert.equal(
    validateBackupJson({ app: 'garuda-trade-os', tables: { companies: [{ id: 'c1' }] } }).valid,
    true
  )
})

test('exportFullBackupJson emits garuda-trade-os, AgentModal uses createPortal, onboarding is atomic', () => {
  const dbText = fs.readFileSync(path.join(srcDir, 'db', 'db.js'), 'utf8')
  assert.equal(/app:\s*'garuda-trade-os'/.test(dbText), true)
  assert.equal(/app:\s*'mmsr-ak-trade-os'/.test(dbText), false)

  const agentModalText = fs.readFileSync(path.join(srcDir, 'components', 'AgentModal.jsx'), 'utf8')
  assert.equal(/createPortal\(/.test(agentModalText), true)

  const appText = fs.readFileSync(path.join(srcDir, 'App.jsx'), 'utf8')
  assert.equal(/db\.transaction\('rw',\s*db\.companies,\s*db\.settings,\s*db\.products/.test(appText), true)
})
