import { DEFAULT_INDUSTRY_PACK_ID, INDUSTRY_PACKS } from '../config/industryPacks.js'

/**
 * Derive a short uppercase invoice code (2-6 chars) from a firm name.
 * Pure helper — no hardcoded company names.
 */
export function suggestShortCode(name = '') {
  const cleaned = String(name || '')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .trim()
  if (!cleaned) return ''
  const words = cleaned.split(/\s+/).filter(Boolean)
  if (words.length >= 2) {
    const initials = words.map((w) => w[0]).join('').slice(0, 6)
    return initials.length >= 2 ? initials : cleaned.replace(/\s+/g, '').slice(0, 4)
  }
  return words[0].slice(0, 4)
}

/**
 * Normalize and validate first-boot onboarding input.
 */
export function normalizeOnboardingFirm({
  name = '',
  shortName = '',
  shortCode = '',
  industryPackId = DEFAULT_INDUSTRY_PACK_ID,
  seedStarterCatalog = true
} = {}) {
  const cleanName = String(name || '').trim()
  const cleanCode = String(shortCode || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8)
  const cleanShortName = String(shortName || '').trim() || cleanName.slice(0, 14)
  const packId = INDUSTRY_PACKS[industryPackId] ? industryPackId : DEFAULT_INDUSTRY_PACK_ID

  if (!cleanName) {
    return { valid: false, error: 'Firm / Business name daalna zaroori hai.' }
  }
  if (!cleanCode || cleanCode.length < 2) {
    return { valid: false, error: 'Invoice Short Code kam se kam 2 letters/digits ka hona chahiye.' }
  }

  return {
    valid: true,
    company: {
      name: cleanName,
      shortName: cleanShortName,
      shortCode: cleanCode,
      industryPackId: packId,
      gstin: '',
      address: '',
      phone: '',
      email: '',
      upiId: '',
      bankHolder: cleanName,
      bankName: '',
      bankBranch: '',
      bankAccount: '',
      bankIfsc: '',
      bankAccounts: [],
      terms: 'Goods once sold will not be taken back.',
      isComplete: false
    },
    seedStarterCatalog: Boolean(seedStarterCatalog)
  }
}
