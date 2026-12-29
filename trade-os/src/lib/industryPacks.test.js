import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_INDUSTRY_PACK_ID,
  INDUSTRY_PACKS,
  getIndustryPack,
  getIndustryPackList
} from '../config/industryPacks.js'
import { buildCompactDbContext } from './garudaLocalBrain.js'
import { buildSystemPrompt } from './garudaAiClient.js'

test('all 5 industry packs are defined with required keys', () => {
  const list = getIndustryPackList()
  assert.equal(list.length, 5)
  for (const id of [
    'building_materials',
    'fmcg_kirana',
    'hardware_electrical',
    'textiles_garments',
    'general_trading'
  ]) {
    const pack = INDUSTRY_PACKS[id]
    assert.ok(pack, `Missing pack ${id}`)
    assert.ok(Array.isArray(pack.units) && pack.units.length >= 4)
    assert.ok(Array.isArray(pack.gstPresets) && pack.gstPresets.length >= 3)
    assert.ok(Array.isArray(pack.categories) && pack.categories.length >= 3)
    assert.ok(pack.labels?.navMaal && pack.labels?.inward && pack.labels?.photoCount)
    assert.ok(typeof pack.aiPromptHint === 'string' && pack.aiPromptHint.length > 20)
  }
})

test('getIndustryPack falls back safely to building_materials for legacy firms', () => {
  assert.equal(getIndustryPack(null).id, DEFAULT_INDUSTRY_PACK_ID)
  assert.equal(getIndustryPack({}).id, 'building_materials')
  assert.equal(getIndustryPack('unknown_pack').id, 'building_materials')
  assert.equal(getIndustryPack({ industryPackId: 'fmcg_kirana' }).id, 'fmcg_kirana')
  assert.equal(getIndustryPack({ industryPackId: 'textiles_garments' }).labels.inward, 'Lot Aaya')
})

test('buildCompactDbContext and buildSystemPrompt adapt dynamically per firm industryPack', () => {
  const kiranaCtx = buildCompactDbContext({
    activeCompany: { id: 'k1', name: 'Sharma Kirana', shortName: 'Sharma', shortCode: 'SK', industryPackId: 'fmcg_kirana' }
  })
  assert.equal(kiranaCtx.industryPack.id, 'fmcg_kirana')
  assert.ok(kiranaCtx.industryPack.units.includes('carton'))

  const prompt = buildSystemPrompt(kiranaCtx)
  assert.ok(prompt.includes('FMCG & Kirana Wholesale'))
  assert.ok(prompt.includes('Business default GST rate: 12%'))
  assert.ok(!prompt.includes('Steel/Sariya default gstRate 18'))

  const steelCtx = buildCompactDbContext({
    activeCompany: { id: 'c1', name: 'Sample Traders', shortName: 'ST', shortCode: 'ST' }
  })
  const steelPrompt = buildSystemPrompt(steelCtx)
  assert.equal(steelCtx.industryPack.id, 'building_materials')
  assert.ok(steelPrompt.includes('Steel/Sariya default gstRate 18'))
})
