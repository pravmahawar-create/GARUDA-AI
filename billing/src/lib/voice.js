import { resolveProfile, unitsFor } from './domainProfiles.js'
import { geminiAvailable, aiUnderstand, aiToParsed } from './voiceAI.js'
import { transliterateDevanagariToHinglish } from './transliterateHindi.js'
import { getBillingAuthHeaders } from './sync.js'
import { detectBatchIntent, detectDeleteInvoiceIntent, parseBatchCommand } from './batchPlanner.js'

const UNITS = {
  bag: 'bag', bori: 'bag', bags: 'bag',
  kg: 'kg', kilo: 'kg', kgg: 'kg', gram: 'gram', gm: 'gram',
  quintal: 'quintal', qtl: 'quintal', ton: 'ton', tonne: 'ton',
  piece: 'piece', pieces: 'piece', pcs: 'piece',
  dozen: 'dozen', darjan: 'dozen',
  litre: 'litre', liter: 'litre', ltr: 'litre',
  packet: 'packet', pkt: 'packet', box: 'box', carton: 'box', peti: 'box',
  meter: 'meter', mtr: 'meter', feet: 'feet', ft: 'feet',
  bundle: 'bundle', set: 'set', roll: 'roll',
  truck: 'truck', gadi: 'truck'
}
const ALL_UNITS_RE = new RegExp(`\\b(${Object.keys(UNITS).join('|')})\\b`, 'i')

const NUMS = {
  ek: 1, do: 2, teen: 3, char: 4, paanch: 5, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10,
  gyara: 11, barah: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16, satrah: 17, atharah: 18, unnis: 19, bis: 20,
  tees: 30, chalis: 40, pachaas: 50, saath_: 60,
  hazar: 1000, hazaar: 1000, hajar: 1000, lakh: 100000, lac: 100000, lakhs: 100000
}

const MULTS = { hazaar: 1000, hajar: 1000, lakh: 100000, lac: 100000 }

const UNIT_FAMILY = { ...UNITS }

const HINDI_UNITS_RE = '(?:bag|bori|bags|kg|kilo|kgg|gram|gm|quintal|qtl|ton|tonne|piece|pieces|pcs|dozen|darjan|litre|liter|ltr|packet|pkt|box|carton|peti|meter|mtr|feet|ft|truck|gadi|sau|hazaar|hajar|lakh|lac)'

export function normalizeHindiNumbers(text) {
  let s = String(text || '')
  // Compound Hindi fractions & hundreds (including noisy STT variants)
  s = s.replace(/\b(?:paune|pone)\s+do\s+(?:sau|so)\b/gi, '175')
    .replace(/\b(?:paune|pone)\s+teen\s+(?:sau|so)\b/gi, '275')
    .replace(/\b(?:sawa|sava)\s+(\d+)\s+(?:sau|so)\b/gi, (_, n) => String((Number(n) + 0.25) * 100))
    .replace(/\b(?:paune|pone)\s+(\d+)\s+(?:sau|so)\b/gi, (_, n) => String((Number(n) - 0.25) * 100))
    .replace(/\b(?:sawa|sava)\s+(?:sau|so)\b/gi, '125')
    .replace(/\b(?:dedh|ded|1\.5)\s+(?:sau|so)\b/gi, '150')
    .replace(/\b(?:dhai|dai|2\.5)\s+(?:sau|so)\b/gi, '250')
    .replace(/\bsadhe\s+teen\s+(?:sau|so)\b/gi, '350')
    .replace(/\bsadhe\s+(?:ek|1)\b/gi, '1.5')
    .replace(/\bsadhe\s+(?:do|2)\b/gi, '2.5')
    .replace(/\bsadhe\s+(?:teen|3)\b/gi, '3.5')
    .replace(/\bsadhe\s+(?:char|4)\b/gi, '4.5')
    .replace(/\bsadhe\s+(?:paanch|panch|5)\b/gi, '5.5')
    .replace(/\b(?:dedh|ded)\b/gi, '1.5')
    .replace(/\b(?:dhai|dai)\b/gi, '2.5')

  const smallMap = {
    ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5,
    chhe: 6, cheh: 6, saat: 7, aath: 8, ath: 8, nau: 9, das: 10,
    gyara: 11, gyarah: 11, barah: 12, terah: 13, chaudah: 14, pandrah: 15,
    solah: 16, satrah: 17, atharah: 18, unnis: 19, bis: 20, bees: 20,
    pachchis: 25, tees: 30, chalis: 40, chaalis: 40, pachas: 50, pachaas: 50,
    saath: 60, sattar: 70, assi: 80, nabbe: 90
  }
  const smallKeys = Object.keys(smallMap).join('|')
  // "teen sau assi" -> 380, "paanch sau" -> 500, and digit form "3 sau 80" -> 380
  s = s.replace(new RegExp(`\\b(${smallKeys})\\s+sau(?:\\s+(${smallKeys}|\\d{1,2}))?\\b`, 'gi'), (_, h, r) => {
    const hv = smallMap[h.toLowerCase()] || 0
    const rv = r ? (/^\d+$/.test(r) ? Number(r) : (smallMap[r.toLowerCase()] || 0)) : 0
    return String(hv * 100 + rv)
  })
  s = s.replace(/\b(\d{1,2})\s+sau(?:\s+(\d{1,2}))?\b/gi, (_, h, r) => String(Number(h) * 100 + (r ? Number(r) : 0)))
  // Bare "sau" -> 100 (when near rupaye/ke/rate/unit)
  s = s.replace(/\bsau\b(?=\s*(?:rupaye|rupay|rs|ke|ka|ki|rate|bhav|bag|bori|kg|kilo|ton|piece|dozen|darjan|litre|packet|box))/gi, '100')
  // "do" only before units/multipliers (never "bana do" / "hata do")
  s = s.replace(new RegExp(`\\bdo\\b(?=\\s*${HINDI_UNITS_RE}\\b)`, 'gi'), '2')
  // Other unambiguous number words (excluding "do" and "ek" when standalone)
  const safeNumWords = { ...smallMap }
  delete safeNumWords.do
  delete safeNumWords.ek
  const safeRe = new RegExp(`\\b(${Object.keys(safeNumWords).join('|')})\\b`, 'gi')
  s = s.replace(safeRe, (m) => String(safeNumWords[m.toLowerCase()]))
  // "ek <unit>" -> "1 <unit>"
  s = s.replace(new RegExp(`\\bek\\b(?=\\s*${HINDI_UNITS_RE}\\b)`, 'gi'), '1')
  return s
}

export function normalizeNoisyStt(text) {
  return String(text || '')
    .replace(/\b(?:ke|k)\s+(?:naam|nam)\b/gi, 'ke naam')
    .replace(/\bka\s+nam\b/gi, 'ka naam')
    .replace(/\bk\s+(?:rate|ret)\b/gi, 'ke rate')
    .replace(/\bke\s+ret\b/gi, 'ke rate')
    .replace(/\bret\s+(?=\d)/gi, 'rate ')
    .replace(/\bk\s+hisab\b/gi, 'ke hisab')
    .replace(/\bk\s+(?:bil|bill)\b/gi, 'ke bill')
    .replace(/\b([a-z]+)\s+g\s+(?=ko|ke|ka|ki|bill)/gi, '$1 ji ')
    .replace(/\bs\s+(?=(?:bill|bnao|bna|bana|\d))/gi, 'se ')
    .replace(/\bbil\b/gi, 'bill')
    .replace(/\bbna\b/gi, 'bana')
    .replace(/\bbnao\b/gi, 'banao')
    .replace(/\bnmbr\b/gi, 'number')
    .replace(/\b(?:siment|ciment)\b/gi, 'cement')
    .replace(/\baltratek\b/gi, 'ultratech')
    .replace(/\bborri\b/gi, 'bori')
    .replace(/\bsaria\b/gi, 'sariya')
    .replace(/\bchaval\b/gi, 'chawal')
    .replace(/\bbandal\b/gi, 'bundle')
    .replace(/\brol\b/gi, 'roll')
    .replace(/\blitar\b/gi, 'litre')
    .replace(/\bfit\b/gi, 'feet')
    .replace(/\bmitar\b/gi, 'meter')
    .replace(/\bkartan\b/gi, 'carton')
    .replace(/\bkuintal\b/gi, 'quintal')
    .replace(/\bpaip\b/gi, 'pipe')
    .replace(/\bkebal\b/gi, 'cable')
    .replace(/\bbiskit\b/gi, 'biscuit')
    .replace(/\bputti\b/gi, 'putty')
    .replace(/\bkasmars\b/gi, 'customers')
    .replace(/\baitem\b/gi, 'item')
    .replace(/\bakri\b/gi, 'aakhri')
    .replace(/\bhta\s+do\b/gi, 'hata do')
    .replace(/\bhtao\b/gi, 'hatao')
    .replace(/\bsev\b/gi, 'save')
    .replace(/\bkr\s+do\b/gi, 'kar do')
    .replace(/\bkr\s+de\b/gi, 'kar de')
    .replace(/\bkro\b/gi, 'karo')
    .replace(/\bkensal\b/gi, 'cancel')
    .replace(/\bwatsapp\b/gi, 'whatsapp')
    .replace(/\bdilit\b/gi, 'delete')
    .replace(/\bkash\b/gi, 'cash')
    .replace(/\bpement\b/gi, 'payment')
    .replace(/\bstok\b/gi, 'stock')
    .replace(/\bsel\b/gi, 'sale')
    .replace(/\bkwantity\b/gi, 'quantity')
    .replace(/\bnhi\b/gi, 'nahi')
    .replace(/\bha\b(?=\s+(?:save|sev|kar|bana|bna|haan))/gi, 'haan')
    .replace(/\bh\b(?=\s*$)/gi, 'hai')
    .replace(/\bkacha\b/gi, 'kaccha')
    .replace(/\bpaka\b/gi, 'pakka')
    .replace(/\bso\s+(?=rupay|rupaye|rs|k\b|ke\b)/gi, 'sau ')
    .replace(/\brupay\b/gi, 'rupaye')
    .replace(/\s+/g, ' ')
    .trim()
}

export function numberFromHindi(text) {
  const t = String(text || '').toLowerCase().trim()
  if (/^\d+$/.test(t)) return parseInt(t, 10)
  let total = 0
  let cur = 0
  for (const w of t.split(/[\s-]+/).filter(Boolean)) {
    if (/^\d+(\.\d+)?$/.test(w)) cur += parseFloat(w)
    else if (MULTS[w]) {
      total += cur === 0 ? MULTS[w] : cur * MULTS[w]
      cur = 0
    } else if (NUMS[w]) cur += NUMS[w]
  }
  return total + cur
}

const PRODUCT_ALIAS = {
  cement: 'Cement', semento: 'Cement', siment: 'Cement',
  sariya: 'TMT Steel', sariyaa: 'TMT Steel', rod: 'TMT Steel', tmt: 'TMT Steel', steel: 'TMT Steel',
  sand: 'Sand', ret: 'Sand', bricks: 'Bricks', eent: 'Bricks', int: 'Bricks',
  chawal: 'Chawal', rice: 'Rice', chini: 'Chini', cheeni: 'Chini',
  atta: 'Atta', aata: 'Atta', tel: 'Tel', dal: 'Dal',
  pen: 'Pen', copy: 'Copy', notebook: 'Notebook',
  pipe: 'Pipe', paint: 'Paint', putty: 'Putty', tile: 'Tile', tiles: 'Tiles',
  tar: 'Tar', nal: 'Nal',
  ply: 'Plywood', plywood: 'Plywood', wire: 'Wire', cable: 'Cable',
  bulb: 'Bulb', soap: 'Soap', sabun: 'Sabun', biscuit: 'Biscuit', chai: 'Chai', tea: 'Tea',
  doodh: 'Doodh', milk: 'Milk', masala: 'Masala', namak: 'Namak', salt: 'Salt'
}

const BRAND_CASE = { acc: 'ACC', tmt: 'TMT', tata: 'Tata', ultratech: 'UltraTech', ambuja: 'Ambuja', shree: 'Shree', jk: 'JK', dalmia: 'Dalmia', bangur: 'Bangur', birla: 'Birla', fortune: 'Fortune', gk: 'GK', kamdhenu: 'Kamdhenu', isi: 'ISI', raipur: 'Raipur', laxmi: 'Laxmi', jklaxmi: 'JK Laxmi', wonder: 'Wonder', prism: 'Prism', ramco: 'Ramco', mycem: 'MyCem' }

function titleCase(w) {
  if (BRAND_CASE[w.toLowerCase()]) return BRAND_CASE[w.toLowerCase()]
  return w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : ''
}

const STOP_WORDS = new Set(['ke', 'ka', 'ki', 'ko', 'aur', 'and', 'rate', 'se', 'bana', 'banao', 'banaw', 'kar', 'karo', 'daal', 'do', 'dena', 'chahiye', 'bill', 'aaya', 'aaye', 'gaya', 'gaye', 'hai', 'hain', 'raha', 'rahe', 'stock', 'stok', 'mein', 'add', 'badh', 'jod', 'kitna', 'kya', 'hai', 'per', 'par', 'rupaye', 'rupay', 'rs', 'minus', 'mines', 'mine', 'kam', 'ghatao', 'nikalo', 'nikal', 'nikaal', 'hatao', 'becha', 'bechi', 'bech', 'wali', 'vali', 'wala', 'vala'])

export function cleanProductWords(words) {
  return words.filter((w) => (!/^\d+$/.test(w) || /^\d+mm$/.test(w)) && !STOP_WORDS.has(String(w).toLowerCase()))
}

export function buildItemName(words) {
  while (words.length > 0 && STOP_WORDS.has(words[words.length - 1])) words.pop()
  if (!words.length) return ''
  const sizeIdx = words.findIndex((w) => /^\d+mm$/.test(w))
  const sizeWord = sizeIdx >= 0 ? words[sizeIdx] : ''
  const productWords = sizeWord ? words.filter((w) => w !== sizeWord) : words
  const baseKey = [...productWords].reverse().find((w) => PRODUCT_ALIAS[w])
  const baseName = baseKey ? PRODUCT_ALIAS[baseKey] : null
  let name
  if (!baseName) name = productWords.map((w) => BRAND_CASE[w] || titleCase(w)).join(' ')
  else if (productWords.length === 1) name = baseName
  else {
    const firstAlias = PRODUCT_ALIAS[productWords[0]]
    if (firstAlias && firstAlias === baseName) name = baseName
    else if (firstAlias && firstAlias !== baseName) name = firstAlias
    else {
      const idx = productWords.indexOf(baseKey)
      const prefix = productWords.slice(0, idx)
      name = prefix.length ? prefix.map((w) => BRAND_CASE[w] || titleCase(w)).join(' ') + ' ' + baseName : baseName
    }
  }
  return sizeWord ? sizeWord + ' ' + name : name
}

export function extractItems(text, domain) {
  const U = unitsFor(resolveProfile(domain))
  const unitWord = '(' + Object.keys(U).join('|') + ')'
  const items = []
  const seen = new Map()
  const usedRanges = []
  const overlaps = (start, end) => usedRanges.some(([s, e]) => start < e && end > s)
  const push = (qty, unit, name, pos, rate = 0, end = pos) => {
    if (!qty || !unit || !name) return
    usedRanges.push([pos, end])
    const key = name + '|' + unit + '|' + qty
    if (seen.has(key)) {
      const existing = seen.get(key)
      if (!existing.rate && rate > 0) existing.rate = rate
      return
    }
    const entry = { name, qty, unit, rate: rate || 0, pos }
    seen.set(key, entry)
    items.push(entry)
  }
  // Order 0: Size-first steel/sariya items: "8mm 500 kg 52.5", "10 mm sariya 500 kg 50", "12mm Tata TMT 2 ton 52000"
  const dom = resolveProfile(domain)
  const steelBrandsAndAliases = [...new Set([...Object.keys(dom.brandCase || {}), ...Object.keys(dom.productAliases || {})])].join('|')
  const rateSuffix = '(?:\\s*(?:,|ke|ka)?\\s*(?:@|at|rate|bhav|rs|rupaye|rupay|₹)?\\s*(\\d+(?:\\.\\d+)?)\\b(?![\\d.]|\\s*(?:mm|' + Object.keys(U).join('|') + ')\\b)\\s*(hazaar|hajar|lakh|lac)?(?:\\s*(?:ke|ka|per|prati|ek|wali|wala|vali|vala|rupaye|rupay|rs)?(?:\\s*(?:rate|bhav))?(?:\\s*(?:se|ek|wali|wala|vali|vala))?)?)?'
  const reSize = new RegExp(
    '(\\d+)\\s*mm\\s*(?:(?:wali|vali)\\s+)?((?:(?:' + steelBrandsAndAliases + ')\\s+){0,2})(\\d+(?:\\.\\d+)?)\\s*(hazaar|hajar|lakh|lac)?\\s*' +
    unitWord +
    rateSuffix,
    'gi'
  )
  let m
  while ((m = reSize.exec(text)) !== null) {
    const qty = Number(m[3]) * (MULTS[(m[4] || '').toLowerCase()] || 1)
    const unit = UNITS[m[5].toLowerCase()] || U[m[5].toLowerCase()]
    const extraWords = cleanProductWords((m[2] || '').trim().toLowerCase().split(/\s+/).filter(Boolean))
    const words = [m[1] + 'mm', ...(extraWords.length && hasProductToken(extraWords, dom) ? extraWords : ['sariya'])]
    const name = buildItemName(words)
    const rate = m[6] ? Number(m[6]) * (MULTS[(m[7] || '').toLowerCase()] || 1) : 0
    push(qty, unit, name, m.index, rate, m.index + m[0].length)
  }
  // Order 1: "50 bag ACC cement", "50 bag cement 380", "50 kg Fortune TMT 12mm", "50 piece 8mm TMT" (size preserved)
  const re1 = new RegExp(
    '(\\d+(?:\\.\\d+)?)\\s*(hazaar|hajar|lakh|lac)?\\s*' +
    unitWord +
    '\\s+((?:[a-z]+|\\d+\\s*mm)(?:\\s+(?:[a-z]+|\\d+\\s*mm)){0,2})(?:\\s+(\\d+)\\s*mm)?' +
    rateSuffix,
    'gi'
  )
  while ((m = re1.exec(text)) !== null) {
    if (overlaps(m.index, m.index + m[0].length)) continue
    const qty = Number(m[1]) * (MULTS[(m[2] || '').toLowerCase()] || 1)
    const unit = UNITS[m[3].toLowerCase()]
    const words = cleanProductWords(m[4].toLowerCase().split(/\s+/))
    if (!words.length || !hasProductToken(words, domain)) continue
    let name = buildItemName(words)
    if (m[5]) name = (name + ' ' + m[5] + 'mm').trim()
    const rate = m[6] ? Number(m[6]) * (MULTS[(m[7] || '').toLowerCase()] || 1) : 0
    push(qty, unit, name, m.index, rate, m.index + m[0].length)
  }
  // Order 2 (legacy): "50 cement ke bag" / "50 cement ke bori"
  const re2 = new RegExp('(\\d+(?:\\.\\d+)?)\\s*(hazaar|hajar|lakh|lac)?\\s*([a-z]{2,20})\\s+ke\\s*' + unitWord, 'gi')
  while ((m = re2.exec(text)) !== null) {
    if (overlaps(m.index, m.index + m[0].length)) continue
    const qty = Number(m[1]) * (MULTS[(m[2] || '').toLowerCase()] || 1)
    const prodWord = m[3].toLowerCase()
    const unit = UNITS[m[4].toLowerCase()]
    const baseName = PRODUCT_ALIAS[prodWord] || titleCase(prodWord)
    push(qty, unit, baseName, m.index, 0, m.index + m[0].length)
  }
  // Order 3 (product-first): "cement 10 bag 380", "ACC cement 10 bag 380", "8 mm wali sariya ke 100 piece"
  const bareRateSuffix = '(?:\\s*(?:@|at)?\\s*(\\d+(?:\\.\\d+)?)(?![\\d.]|\\s*(?:mm|' + Object.keys(U).join('|') + '|rupaye|rupay|rs)\\b)(?:\\s*(?:wali|wala|vali|vala))?)?'
  const reProductFirst = new RegExp(
    '((?:\\d+\\s*mm\\s*(?:(?:wali|vali)\\s+)?)?(?:[a-z]+)(?:\\s+[a-z]+){0,2})\\s+(\\d+(?:\\.\\d+)?)\\s*(hazaar|hajar|lakh|lac)?\\s*' +
    unitWord +
    bareRateSuffix,
    'gi'
  )
  while ((m = reProductFirst.exec(text)) !== null) {
    if (overlaps(m.index, m.index + m[0].length)) continue
    const words = cleanProductWords(m[1].replace(/(\d+)\s*mm/gi, '$1mm').toLowerCase().split(/\s+/))
    if (!words.length || !hasProductToken(words, dom)) continue
    const name = buildItemName(words)
    const qty = Number(m[2]) * (MULTS[(m[3] || '').toLowerCase()] || 1)
    const unit = UNITS[m[4].toLowerCase()] || U[m[4].toLowerCase()]
    const rate = m[5] ? Number(m[5]) : 0
    push(qty, unit, name, m.index, rate, m.index + m[0].length)
  }
  items.sort((a, b) => a.pos - b.pos)
  for (const it of items) delete it.pos
  const unique = []
  const seenKey = new Set()
  for (const it of items) {
    const key = it.name + '|' + it.unit + '|' + it.qty
    if (seenKey.has(key)) continue
    seenKey.add(key)
    unique.push(it)
  }
  const deduped = []
  for (const it of unique) {
    const hasLonger = unique.some((o) => o !== it && o.unit === it.unit && o.qty === it.qty && o.name.length > it.name.length && o.name.toLowerCase().includes(it.name.toLowerCase()))
    if (!hasLonger) deduped.push(it)
  }
  return deduped
}

// Rates appear as "390 ke", "420 ke rate se", "58 hazaar ke", "57 rupaye kilo ke", "₹230 ke bhav se", paired to items in order.
export function collectRates(text) {
  const out = []
  const re = /(?:₹\s*)?(\d+(?:\.\d+)?)\s*(hazaar|hajar|lakh|lac)?\s*(?:rupaye|rupay|rs)?\s*(?:kilo|kg|quintal|qtl|ton|tonne|piece|pieces|truck|bag|bori|bags)?\s*(?:ke|ka)\b/gi
  let m
  while ((m = re.exec(text)) !== null) out.push(Number(m[1]) * (MULTS[(m[2] || '').toLowerCase()] || 1))
  return out
}

const CUSTOMER_STOP_TOKENS = new Set([
  'bag', 'bags', 'bori', 'kg', 'kilo', 'ton', 'tonne', 'tan', 'piece', 'pieces', 'pcs',
  'truck', 'quintal', 'qtl', 'stock', 'stok', 'bill', 'bana', 'banao', 'karo', 'add',
  'minus', 'mines', 'mine', 'substract', 'subtract', 'set', 'update', 'batao', 'dikhao',
  'kholo', 'ledger', 'khata', 'hisab', 'hisaab', 'detail', 'details', 'kitna', 'kitni'
])
const CUSTOMER_PURE_PRODUCT = new Set([
  'cement', 'siment', 'semento', 'sariya', 'sariyaa', 'steel', 'tmt', 'rod', 'sand',
  'ret', 'bricks', 'eent', 'int', 'acc', 'ultratech', 'ambuja', 'tata', 'jk', 'dalmia',
  'kamdhenu', 'birla', 'bangur', 'wonder', 'prism', 'ramco', 'mycem', 'shree', 'laxmi'
])

function isBogusCustomerCandidate(candidate) {
  const toks = String(candidate || '').toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (!toks.length) return true
  if (toks.some((t) => CUSTOMER_STOP_TOKENS.has(t))) return true
  if (toks.every((t) => CUSTOMER_PURE_PRODUCT.has(t))) return true
  return false
}

function matchWholeWordName(text, name) {
  const clean = String(name || '').trim()
  if (!clean || clean.length < 2) return false
  const esc = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp('(?:^|\\b)' + esc + '(?:\\b|$)', 'i').test(String(text || ''))
}

function findCustomer(text, knownNames) {
  const cleanedText = String(text || '').replace(/^(?:haan|ha|arey|accha|achha|sun|suno|ek\s+minute|bhai)\s+(?:ek\s+minute\s+|suno\s+)?/i, '').trim()
  const patterns = [
    /(?:customer|client|user|party)\s+ka\s+naam\s+(?:hai|hain|he|ho)?\s*([a-z][a-z\s.]{1,24}?)(?:\s|$)/i,
    /(?:customer|client|user|party)\s+ke\s+naam\s+(?:se|par)\s+([a-z][a-z\s.]{1,35}?)(?:\s|$)/i,
    /(?:iske|uske|is|us)\s+naam\s+(?:se|par)\s+([a-z][a-z\s.]{1,35}?)(?:\s|$)/i,
    /^([a-z][a-z\s.]{1,40}?)\s*,\s*(?:gstin|gst)\b/i,
    /^([a-z][a-z\s.]{1,30}?)\s*(?:\.\.\.+|,)\s*\d/i,
    /(?:^|\d+\s*[a-z]+\s+|aur\s+)([a-z\u0900-\u097F][a-z\u0900-\u097F\s.]{1,35}?)\s+ke\s+(?:naam|name)/i,
    /([a-z\u0900-\u097F][a-z\u0900-\u097F\s.]{1,40}?)\s+ke\s+(?:naam|name)/i,
    /([a-z][a-z\s.]{1,40}?)\s+ka\s+(?:\d|[a-z]*\s*(?:bag|kg|ton|piece|dozen|litre|packet|box|truck)|bill)/i,
    /([\u0900-\u097F][\u0900-\u097F\s.]{1,30}?)\s+के\s+(?:नाम|नाम से|नाम पर)/i,
    /([a-z\u0900-\u097F][a-z\u0900-\u097F\s.]{1,35}?)\s+ko\s+(?:\d|[a-z\u0900-\u097F]*\s*(?:bag|bori|kg|kilo|ton|piece|dozen|darjan|litre|packet|box|feet|meter|bundle|set|roll|truck)|bill)/i,
    /([a-z][a-z\s.]{1,35}?)\s+ke\s+liye/i,
    /([\u0900-\u097F][\u0900-\u097F\s.]{1,30}?)\s+के\s+लिए/i,
    /(?:customer|client|user|party)\s+का\s+नाम\s+(?:है|हैं|हे|हो)?\s*([\u0900-\u097F][\u0900-\u097F\s.]{1,30}?)(?:\s|$)/i,
    /(?:customer|client|user|party)\s+के\s+नाम\s+(?:से|पर)\s+([\u0900-\u097F][\u0900-\u097F\s.]{1,30}?)(?:\s|$)/i,
    /([\u0900-\u097F][\u0900-\u097F\s.]{1,30}?)\s+का\s+(?:\d|[\u0900-\u097F]*\s*(?:bag|kg|ton|piece|dozen|litre|packet|box|truck)|bill)/i
  ]
  const isBusinessName = (cand) => /\b(traders|builders|enterprises|hardware|store|mart|agency|industries)\b/i.test(cand) && cand.split(/\s+/).length >= 2
  for (const re of patterns) {
    const m = cleanedText.match(re)
    if (m) {
      const candidate = m[1].trim().replace(/\s+(?:hai|hain|he|ho)$/i, '').trim()
      if (candidate && candidate.length > 1 && !/\d/.test(candidate) && (!isBogusCustomerCandidate(candidate) || isBusinessName(candidate))) return candidate
    }
  }
  const sortedNames = [...(knownNames || [])].sort((a, b) => String(b || '').length - String(a || '').length)
  for (const n of sortedNames) {
    if (matchWholeWordName(cleanedText, n)) return n
  }
  return ''
}

const STOCK_HINT = /(stock|stok|aaya|aayi|aaye|aaya hai|aayi hai|aa gaya|aa gayi|aagaya|aagayi|pahunch|pahonch|add karo|add kar do|daal do|dalo|jod|jodo|jod do|badh|badha|minus|mines|mine|substract|subtract|kam karo|ghata|nikal|nikaal|hatao|becha|bech diya|bech diye|gaadi|gadi|vehicle|inward|history|last\s*(?:incoming|entry)|kis\s*gaadi|kitna\s*aaya|kitna\s*aayi|kitni\s*aaya|kitni\s*aayi|(cement|sariya|steel|tmt|sand|bricks|eent).*(kitna|kitni|kitne)|(kitna|kitni|kitne|total).*(cement|sariya|steel|tmt|bori|stock)|kitni\s*bori|padi\s*hai|pada\s*hai)/i

const CATEGORY_TOKENS = { cement: 'cement', siment: 'cement', semento: 'cement', steel: 'steel', sariya: 'steel', sariyaa: 'steel', rod: 'steel', tmt: 'steel', sand: 'other', ret: 'other', bricks: 'other', eent: 'other', int: 'other' }

function categoryFromText(text, domain) {
  const toks = String(text || '').toLowerCase().split(/[^a-z]+/)
  const cats = resolveProfile(domain).categoryTokens || CATEGORY_TOKENS
  for (const tok of toks) {
    if (cats[tok]) return cats[tok]
  }
  return null
}

function hasBrandToken(text, domain) {
  const low = String(text || '').toLowerCase()
  const brand = resolveProfile(domain).brandCase || BRAND_CASE
  return Object.keys(brand).some((b) => new RegExp('(^|[^a-z])' + b + '([^a-z]|$)', 'i').test(low))
}

function isAggregateAsk(text) {
  return /(total|sab|all|kitna|kitni|kitne|kya|padi|pada|bori|bora|bag)/i.test(text)
}

function extractProductPhrase(text) {
  const s = String(text || '')
  const m = s.match(/([a-z0-9][a-z0-9\s]{1,40}?)\s+(?:ka|ke|ki|का|की|के)\s+(?:last|aakhri|akhir|stock|inward|entry|aaya|aayi)/i) ||
            s.match(/(?:last|aakhri|akhir)\s+([a-z0-9][a-z0-9\s]{1,30}?)\s+(?:kab|ka|ke|ki|aaya|aayi|entry|inward)/i)
  if (!m) return ''
  const phrase = m[1].trim()
  if (/^(material|maal|saman|stock|stok|item|items|incoming|entry)$/i.test(phrase)) return ''
  return phrase
}

// Multi-trip order command: "10 lakh ka bill, 2-5 july, 3 gaadi, 4 trip/day"
export function detectOrderIntent(text) {
  const t = String(text || '').toLowerCase()
  const hasLakh = /(lakh|lac)/.test(t)
  const hasTrips = /(\d+\s*trip|\d+\s*(gaadi|gadi|vehicle|truck))/.test(t)
  const hasDate = /\b(july|jul|august|aug|september|sep|october|oct|november|nov|december|dec|january|jan|february|feb|march|mar|april|apr|june|jun|may)\b/.test(t)
  return /bill|bana/i.test(t) && (hasLakh || hasTrips || hasDate)
}

export function hasProductToken(words, domain) {
  const alias = (domain && domain.productAliases) || PRODUCT_ALIAS
  const brand = (domain && domain.brandCase) || BRAND_CASE
  return words.some((w) => alias[String(w).toLowerCase()] || brand[String(w).toLowerCase()])
}

function tokenize(s) {
  return String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
}

function canonicalKey(s) {
  return tokenize(s).sort().join('')
}

function resolveQueryItem(text, stockItems) {
  if (!stockItems || !stockItems.length) return null
  const qWords = new Set(tokenize(text))
  const size = (String(text).match(/\d+mm/) || [])[0]
  let pool = stockItems
  if (size) {
    const sized = stockItems.filter((it) => (String(it.name).match(/\d+mm/) || [])[0] === size)
    if (sized.length) pool = sized
  }
  const groups = new Map()
  for (const it of pool) {
    const toks = tokenize(it.name)
    if (!toks.length) continue
    const hit = toks.filter((tk) => qWords.has(tk))
    if (hit.length === 0) continue
    const key = canonicalKey(it.name)
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push({ it, score: hit.length / toks.length })
  }
  if (groups.size === 0) return null
  const ranked = [...groups.entries()].map(([key, arr]) => ({ key, arr, score: Math.max(...arr.map((a) => a.score)) }))
  ranked.sort((a, b) => b.score - a.score)
  const top = ranked[0]
  const tie = ranked.filter((g) => g.score === top.score)
  const pick = (arr) => arr.reduce((best, c) => (c.it.name.length < best.it.name.length ? c : best), arr[0]).it
  if (top.score === 1 && tie.length === 1) return { item: pick(top.arr) }
  if (tie.length > 1) return { ambiguous: tie.flatMap((g) => g.arr.map((a) => a.it.name)) }
  if (ranked.length === 1) return { item: pick(top.arr) }
  return { ambiguous: ranked.slice(0, 4).flatMap((g) => g.arr.map((a) => a.it.name)) }
}

function extractStockQtyUnit(text) {
  const m = text.match(/(\d+(?:\.\d+)?)\s*(hazaar|hajar|lakh|lac)?\s*(bag|bori|bags|kg|kilo|kgg|quintal|qtl|ton|tonne|piece|pieces|truck)/i)
  if (!m) return null
  return { qty: Number(m[1]) * (MULTS[(m[2] || '').toLowerCase()] || 1), unit: UNITS[m[3].toLowerCase()] || 'bag' }
}

const STOCK_ACTION_SPLIT = /\s*(?:,|;|aur|and|tatha)\s+|\s*(?:add karo|add kar do|jod do|jodo|daal do|dalo|minus karo|nikaal do|nikal do|nikalo|kam karo|ghata do|hata do|bech diya|bech diye)\s*/i

function splitStockCommands(text) {
  return String(text || '').split(STOCK_ACTION_SPLIT).map((s) => s.trim()).filter(Boolean)
}

// Parse ONE stock clause (no action verb) into a single item, or null when ambiguous/incomplete.
function parseStockSegment(seg) {
  let items = extractItems(seg)
  if (!items.length) {
    const preQty = seg.match(/^([a-z0-9][a-z0-9\s]{1,40}?)\s+(\d+(?:\.\d+)?)\s*(bag|bori|kg|kilo|quintal|qtl|ton|tonne|piece|truck)s?/i)
    if (preQty) {
      const rawWords = cleanProductWords(preQty[1].trim().toLowerCase().split(/\s+/))
      if (hasProductToken(rawWords)) {
        const name = buildItemName(rawWords)
        const qty = Number(preQty[2])
        const unit = UNITS[preQty[3].toLowerCase()] || 'bag'
        if (name && qty > 0) items.push({ name, qty, unit })
      }
    }
  }
  if (!items.length) {
    const m = seg.match(/^(\d+\s*mm)(?:\s+(?:wali|vali))?\s+(\d+(?:\.\d+)?)\s*(bag|bori|kg|kilo|quintal|qtl|ton|tonne|piece|truck)s?\s+([a-z0-9][a-z0-9\s]{1,30}?)$/i)
    if (m) {
      const rawWords = cleanProductWords([m[1].replace(/\s+/g, ''), ...m[4].trim().toLowerCase().split(/\s+/)])
      if (hasProductToken(rawWords)) {
        const name = buildItemName(rawWords)
        const qty = Number(m[2])
        const unit = UNITS[m[3].toLowerCase()] || 'bag'
        if (name && qty > 0) items.push({ name, qty, unit })
      }
    }
  }
  if (items.length === 1) return items[0]
  return null
}

function parseStock(text, numberFromHindiFn, stockItems = [], domain) {
  text = String(text || '').trim()
  const t = text.toLowerCase()
  const vehM = text.match(/([A-Za-z]{2}\s?\d{2}\s?[A-Za-z]{1,3}\s?\d{3,4})/) || String(text).replace(/\s+/g, '').match(/([A-Za-z]{2}\d{2}[A-Za-z]{1,3}\d{3,4})/)
  const vehicleNo = (vehM ? vehM[1] : '').replace(/\s+/g, '').toUpperCase()
  const driverM = text.match(/driver(?:\s+(?:ka\s+)?(?:naam|name|नाम))?\s+([a-z\u0900-\u097F]+)/i)
  const driver = (driverM && !/^(mobile|phone|number|no|ka|ke|ki)$/i.test(driverM[1])) ? driverM[1] : ''

  const wantsSet = /(set\s?karo|set\s?kar|update\s?kar|rakh\s?do|barabar\s?kar|ho\s?jaye\s?aisa)/i.test(t)
  const wantsAdd = /(add|badh|jod|jama|aaya|aayi|aaye|aa gaya|aa gayi|aagaya|aagayi|pahunch|pahonch|daal|dalo|dale)/i.test(t)
  const wantsSubtract = /(minus|mines|mine|substract|subtract|kam karo|kam kar|ghatao|ghata|ghata do|nikal|nikalo|nikaal|hatao|hata do|becha|bech diya|bech diye|kam)/i.test(t)
  const wantsQuery = /(kitna|kitni|kya hai|kya bacha|check|batao)/i.test(t)

  // Multi-item mutation: "8mm TMT 50 piece add karo aur 10mm TMT 30 piece minus karo" → per-item operations
  const segments = splitStockCommands(text)
  if (segments.length > 1 && !wantsQuery && (wantsAdd || wantsSubtract)) {
    const defaultOp = wantsSubtract && !wantsAdd ? 'subtract' : 'add'
    const multi = []
    for (const seg of segments) {
      const item = parseStockSegment(seg)
      if (!item) {
        return { intent: 'clarify', message: 'Multiple items hain — ek ek karke saaf bolo, jaise "8mm TMT 50 piece add karo aur 10mm TMT 30 piece add karo".' }
      }
      const segLow = seg.toLowerCase()
      const segSub = /(minus|mines|mine|substract|subtract|kam karo|kam kar|ghatao|ghata|ghata do|nikal|nikalo|nikaal|hatao|hata do|becha|bech diya|bech diye)/i.test(segLow)
      const segAdd = /(add|badh|jod|jama|aaya|aayi|aaye|daal|dalo|dale)/i.test(segLow)
      const segOp = segSub ? 'subtract' : (segAdd ? 'add' : defaultOp)
      multi.push({ ...item, operation: segOp })
    }
    return { intent: 'stock_entry', operation: defaultOp, items: multi, vehicleNo, driver, source: 'voice' }
  }

  // Size qty unit product: "12mm 50 kilo Sariya" (most specific — run before generic qty-unit)
  let items = []
  const sizeM = text.match(/^(\d+\s*mm)(?:\s+(?:wali|vali))?\s+(\d+(?:\.\d+)?)\s*(bag|bori|kg|kilo|quintal|qtl|ton|tonne|piece|truck)s?\s+([a-z0-9][a-z0-9\s]{1,30}?)$/i)
  if (sizeM) {
    const rawWords = cleanProductWords([sizeM[1].replace(/\s+/g, ''), ...sizeM[4].trim().toLowerCase().split(/\s+/)])
    if (hasProductToken(rawWords)) {
      const candidateName = buildItemName(rawWords)
      const qty = Number(sizeM[2])
      const unit = UNITS[sizeM[3].toLowerCase()] || 'bag'
      if (candidateName && qty > 0) items.push({ name: candidateName, qty, unit })
    }
  }
  if (!items.length) items = extractItems(text)
  // Fallback: product name BEFORE qty/unit — "ACC cement 50 bag", "ACC Cement mein 20 bori", "8mm sariya mein 100 piece"
  if (items.length === 0) {
    const preQty = text.match(/^([a-z0-9][a-z0-9\s]{1,40}?)\s+(\d+(?:\.\d+)?)\s*(bag|bori|kg|kilo|quintal|qtl|ton|tonne|piece|truck)s?/i)
    if (preQty) {
      const rawWords = cleanProductWords(preQty[1].trim().toLowerCase().split(/\s+/))
      if (hasProductToken(rawWords)) {
        const candidateName = buildItemName(rawWords)
        const qty = Number(preQty[2])
        const unit = UNITS[preQty[3].toLowerCase()] || 'bag'
        if (candidateName && qty > 0) items.push({ name: candidateName, qty, unit })
      }
    }
  }
  // Query (no qty present): route to ledger-history, category aggregate, or specific item
  if (items.length === 0) {
    // --- LEDGER / inward-history queries (checked before add/subtract misfires on "aaya"/"aayi") ---
    const isLedgerAsk = /(aaya|aayi|aaye)\s*(tha|thi|the|hai)?|aagaya|aagayi|inward|last\s*(?:incoming|entry)|kis\s*gaadi|kaunsi\s*gaadi|history|kitna\s*(?:aaya|aayi)|kitni\s*(?:aaya|aayi)/i.test(text)
    if (isLedgerAsk) {
      const cat = categoryFromText(text)
      const itemPhrase = extractProductPhrase(text)
      if (vehicleNo) {
        return { intent: 'stock_ledger_query', scope: 'vehicle', vehicleNo, category: cat, itemName: '', driver, source: 'voice' }
      }
      if (/aaj|aaj\s*ka|aaj\s*ki|today/i.test(text)) {
        return { intent: 'stock_ledger_query', scope: 'today', category: cat, itemName: '', vehicleNo: '', driver, source: 'voice' }
      }
      if (/kis\s*gaadi|kaunsi\s*gaadi/i.test(text)) {
        return { intent: 'stock_ledger_query', scope: 'last_vehicle', category: cat, itemName: '', vehicleNo: '', driver, source: 'voice' }
      }
      if (/last|aakhri|akhir/i.test(text)) {
        return { intent: 'stock_ledger_query', scope: 'last_incoming', category: cat, itemName: itemPhrase, vehicleNo: '', driver, source: 'voice' }
      }
      return { intent: 'stock_ledger_query', scope: 'inward', category: cat, itemName: itemPhrase, vehicleNo: '', driver, source: 'voice' }
    }
  }
  if (items.length === 0 && wantsQuery) {
    const cat = categoryFromText(text, domain)
    // --- CATEGORY aggregate (skip when a specific size/variant is named) ---
    if (cat && !hasBrandToken(text, domain) && !/\d+\s*mm/i.test(text) && isAggregateAsk(text)) {
      return { intent: 'stock_query', operation: 'query_category', category: cat, vehicleNo: '', driver, stated: null, source: 'voice' }
    }
    // --- specific item resolution ---
    const qName = text.match(/^([a-z0-9][a-z0-9\s]{1,40}?)\s+(?:ka|ke|ki|का|की|के)\s*(?:stock|stok)\s*(?:kitna|kitni|kya|check|batao|hai|hain|raha|कितना|कितनी)/i) ||
                  text.match(/(?:kitna|kitni|kya|check|batao)\s+(?:stock|stok)\s+(?:hai|hain|bacha)?\s*([a-z0-9][a-z0-9\s]{1,40}?)\s*(?:ka|ke|ki|$)/i)
    if (qName) {
      const rawWords = cleanProductWords(qName[1].trim().toLowerCase().split(/\s+/))
      if (hasProductToken(rawWords)) {
        const candidateName = buildItemName(rawWords)
        if (candidateName) items.push({ name: candidateName, qty: 0, unit: 'bag' })
      }
    }
    if (items.length === 0) {
      const resolved = resolveQueryItem(text, stockItems)
      if (resolved) {
        if (resolved.item) items.push({ name: resolved.item.name, qty: 0, unit: resolved.item.unit || 'bag' })
        else if (resolved.ambiguous) {
          const names = [...new Set(resolved.ambiguous)].slice(0, 6).join(', ')
          return { intent: 'clarify', message: 'Kaunsa item? ' + names + ' — thoda aur saaf bolo.' }
        }
      }
    }
  }
  // "ACC cement ka stock 120 bag hai" — stated qty without mutation verb
  let stated = null
  const statedM = text.match(/(\d+(?:\.\d+)?)\s*(bag|kg|kilo|quintal|qtl|ton|tonne|piece|truck)s?\s*(?:ka\s*)?(?:stock|stok)?\s*(?:hai|hain|raha)?\.?$/i)

  if (wantsQuery && !wantsAdd && !wantsSet) {
    const parsedItems = items.length ? items : []
    const m2 = parsedItems[0] || null
    return { intent: 'stock_query', operation: 'query', items: parsedItems.map(({ name }) => ({ name })), vehicleNo, driver, stated: null, source: 'voice' }
  }

  if (items.length > 0 && (wantsAdd || wantsSet || wantsSubtract)) {
    let op = 'add'
    if (wantsSet) op = 'set'
    else if (wantsSubtract) op = 'subtract'
    return {
      intent: 'stock_entry',
      operation: op,
      items,
      vehicleNo,
      driver,
      source: 'voice'
    }
  }

  if (items.length === 0 && (wantsAdd || wantsSet || wantsSubtract)) {
    let op = 'add'
    if (wantsSet) op = 'set'
    else if (wantsSubtract) op = 'subtract'
    const qu = extractStockQtyUnit(text)
    if (!qu) {
      return { intent: 'clarify', message: 'Kitna add ya minus karna hai? Jaise "300 bori ACC cement minus karo".' }
    }
    if (stockItems && stockItems.length) {
      const family = UNIT_FAMILY[qu.unit] || qu.unit
      const candidates = stockItems.filter((it) => (UNIT_FAMILY[it.unit] || it.unit) === family)
      if (candidates.length === 1) {
        return { intent: 'stock_entry', operation: op, items: [{ name: candidates[0].name, qty: qu.qty, unit: qu.unit }], vehicleNo, driver, source: 'voice' }
      }
      if (candidates.length > 1) {
        const list = candidates.slice(0, 8).map((c) => c.name).join(', ')
        return { intent: 'clarify', message: 'Kaunsa item? ' + list + ' — bolo jaise "' + candidates[0].name + ' ' + qu.qty + ' bori ' + (wantsSubtract ? 'minus' : 'add') + ' karo".' }
      }
      return { intent: 'clarify', message: 'Stock mein koi ' + qu.unit + ' item nahi mila — item ka naam batao.' }
    }
    return { intent: 'clarify', message: 'Item ka naam batao — jaise "50 bag ACC cement add karo".' }
  }

  // Statement form: "<item> ka stock <n> <unit> hai" → report only; UI offers explicit Set.
  if (statedM) {
    return { intent: 'stock_query', operation: 'query', items: [], stated: { qty: Number(statedM[1]), unit: UNITS[statedM[2].toLowerCase()] || 'bag' }, vehicleNo, driver, source: 'voice' }
  }

  void numberFromHindiFn
  return { intent: 'stock_query', operation: 'query', items: [], vehicleNo, driver, stated: null, source: 'voice' }
}

const DEVANAGARI_RTO_LETTER_NAMES = [
  ['डब्ल्यू', 'W'], ['एक्स', 'X'], ['वाई', 'Y'], ['क्यू', 'Q'],
  ['ज़ेड', 'Z'], ['जेड', 'Z'], ['एच', 'H'], ['एफ', 'F'],
  ['एल', 'L'], ['एम', 'M'], ['एन', 'N'], ['आर', 'R'],
  ['एस', 'S'], ['आई', 'I'], ['ए', 'A'], ['बी', 'B'],
  ['सी', 'C'], ['डी', 'D'], ['ई', 'E'], ['जी', 'G'],
  ['जे', 'J'], ['के', 'K'], ['ओ', 'O'], ['पी', 'P'],
  ['टी', 'T'], ['यू', 'U'], ['वी', 'V'], ['भी', 'V']
]

function normalizeDevanagariRtoSeries(seriesRaw) {
  const raw = String(seriesRaw || '').trim()
  if (!raw) return ''
  if (!/[\u0900-\u097F]/.test(raw)) return raw.replace(/\s+/g, '').toUpperCase()
  const compact = raw.replace(/\s+/g, '')
  let idx = 0
  let letters = ''
  while (idx < compact.length) {
    if (/[A-Za-z]/.test(compact[idx])) {
      letters += compact[idx].toUpperCase()
      idx += 1
      continue
    }
    const hit = DEVANAGARI_RTO_LETTER_NAMES.find(([dev]) => compact.startsWith(dev, idx))
    if (hit) {
      letters += hit[1]
      idx += hit[0].length
    } else {
      letters = ''
      break
    }
  }
  if (letters && letters.length <= 3) return letters
  const translit = transliterateDevanagariToHinglish(raw).replace(/[^A-Za-z]/g, '').toUpperCase()
  return translit.slice(0, 3)
}

const DEVANAGARI_STATE_CODES = {
  'एमपी': 'MP', 'सीजी': 'CG', 'यूपी': 'UP', 'एमएच': 'MH', 'आरजे': 'RJ',
  'डीएल': 'DL', 'एचआर': 'HR', 'बीआर': 'BR', 'जीजे': 'GJ', 'केए': 'KA',
  'टीएन': 'TN', 'पीबी': 'PB', 'यूके': 'UK', 'डब्ल्यूबी': 'WB', 'ओडी': 'OD',
  'जेएच': 'JH', 'एपी': 'AP', 'टीएस': 'TS', 'केएल': 'KL', 'एएस': 'AS',
  'एचपी': 'HP', 'जेके': 'JK', 'जीए': 'GA', 'सीएच': 'CH'
}

export function normalizeDevanagari(text) {
  let out = String(text || '')
    .replace(/०/g, '0').replace(/१/g, '1').replace(/२/g, '2').replace(/३/g, '3').replace(/४/g, '4')
    .replace(/५/g, '5').replace(/६/g, '6').replace(/७/g, '7').replace(/८/g, '8').replace(/९/g, '9')
    .replace(/(^|\s)(एम\s*पी|सी\s*जी|यू\s*पी|एम\s*एच|आर\s*जे|डी\s*एल|एच\s*आर|बी\s*आर|जी\s*जे|के\s*ए|टी\s*एन|पी\s*बी|यू\s*के|डब्ल्यू\s*बी|ओ\s*डी|जे\s*एच|ए\s*पी|टी\s*एस|के\s*एल|ए\s*एस|एच\s*पी|जे\s*के|जी\s*ए|सी\s*एच)(?=\s*\d{2}\b|\s|$)/g, (_, pre, code) => {
      const mapped = DEVANAGARI_STATE_CODES[code.replace(/\s+/g, '')]
      return mapped ? `${pre}${mapped} ` : `${pre}${code}`
    })
    .replace(/जेड/g, ' Z ')
    .replace(/नंबर/g, ' number ')
    .replace(/गाड़ी|गाडी/g, ' gaadi ')
    .replace(/ड्राइवर/g, ' driver ')
    .replace(/मोबाइल|फ़ोन|फोन/g, ' mobile ')
    .replace(/साइट/g, ' site ')
    .replace(/भाड़ा|भाडा/g, ' bhada ')
    .replace(/लोडिंग/g, ' loading ')
    .replace(/अनलोडिंग/g, ' unloading ')
    .replace(/ऐड करो/g, ' add karo ')
    .replace(/ऐड/g, ' add ')
    .replace(/(?:^|\s)आया(?=\s|$)/g, ' aaya ')
    .replace(/(?:^|\s)आई(?=\s|$)/g, ' aayi ')
    .replace(/(?:^|\s)आये(?=\s|$)/g, ' aaye ')
    .replace(/एमएम/g, ' mm ')
    .replace(/एम एम/g, ' mm ')
    .replace(/बोरियों|बोरियां|बोरी|बोरि|बोरा|बैग/g, ' bag ')
    .replace(/किलोग्राम|किलो/g, ' kg ')
    .replace(/टन/g, ' ton ')
    .replace(/क्विंटल/g, ' quintal ')
    .replace(/दर्जन/g, ' dozen ')
    .replace(/लीटर/g, ' litre ')
    .replace(/पैकेट/g, ' packet ')
    .replace(/डब्बा|बॉक्स/g, ' box ')
    .replace(/पीस|नग/g, ' piece ')
    .replace(/सीमंट|सीमेंट|सिमेंट/g, ' cement ')
    .replace(/एसीसी/g, ' ACC ')
    .replace(/अल्ट्राटेक/g, ' ultratech ')
    .replace(/सरिया|सरीया/g, ' sariya ')
    .replace(/टीएमटी/g, ' tmt ')
    .replace(/स्टील/g, ' steel ')
    .replace(/चावल/g, ' chawal ')
    .replace(/चीनि|चीनी|शक्कर/g, ' chini ')
    .replace(/आटा/g, ' atta ')
    .replace(/तेल/g, ' tel ')
    .replace(/पेन/g, ' pen ')
    .replace(/ट्रेडर्स/g, ' traders ')
    .replace(/बिल्डर्स/g, ' builders ')
    .replace(/पक्के|पक्का|पक्की/g, ' pakka ')
    .replace(/कच्चे|कच्चा|कच्ची/g, ' kaccha ')
    .replace(/कों/g, ' ko ')
    .replace(/क\s+नाम/g, ' ke naam ')
    .replace(/के नाम पर/g, ' ke naam ')
    .replace(/के नाम से/g, ' ke naam ')
    .replace(/के नाम/g, ' ke naam ')
    .replace(/के भाव से/g, ' ke bhav se ')
    .replace(/के भाव/g, ' ke bhav ')
    .replace(/के हिसाब से/g, ' ke hisab se ')
    .replace(/के हिसाब/g, ' ke hisab ')
    .replace(/के रेट से/g, ' ke rate se ')
    .replace(/के रेट/g, ' ke rate ')
    .replace(/बिल बना दो|बिल बनाओ/g, ' bill bana do ')
    .replace(/बिल/g, ' bill ')
    .replace(/बनाना|बनाइए|बनाओ/g, ' bana ')
    .replace(/स्टॉक में|स्टॉक/g, ' stock ')
    .replace(/रुपए|रुपये|रूपये/g, ' rupaye ')
    .replace(/का/g, ' ka ')
    .replace(/की/g, ' ki ')
    .replace(/को/g, ' ko ')
    .replace(/में/g, ' mein ')
    .replace(/कितना|कितनी|कितने/g, ' kitna ')
    .replace(/माइनस|घटा|घटाओ/g, ' minus ')
    .replace(/जोड़ो|जोडो|जोड़ दो/g, ' jodo ')
    .replace(/डेढ़/g, ' 1.5 ').replace(/ढाई/g, ' 2.5 ').replace(/सवा/g, ' sawa ').replace(/पौने/g, ' paune ').replace(/साढ़े/g, ' sadhe ')
    .replace(/सौ/g, ' sau ').replace(/हज़ार|हजार/g, ' hazaar ').replace(/लाख/g, ' lakh ')
    .replace(/ग्यारह/g, ' 11 ').replace(/बारह/g, ' 12 ').replace(/पंद्रह/g, ' 15 ')
    .replace(/पच्चीस/g, ' 25 ').replace(/तीस/g, ' 30 ').replace(/चालीस/g, ' 40 ').replace(/पचास/g, ' 50 ')
    .replace(/साठ/g, ' 60 ').replace(/सत्तर/g, ' 70 ').replace(/अस्सी/g, ' 80 ').replace(/नब्बे/g, ' 90 ')
    .replace(/एक/g, ' 1 ').replace(/दो(?=\s)/g, ' 2 ').replace(/तीन/g, ' 3 ').replace(/चार/g, ' 4 ').replace(/पांच|पाँच/g, ' 5 ').replace(/छह|छः/g, ' 6 ').replace(/सात/g, ' 7 ').replace(/आठ/g, ' 8 ').replace(/नौ/g, ' 9 ').replace(/दस/g, ' 10 ').replace(/बीस/g, ' 20 ')
    .replace(/(\d)\s*mm/g, '$1mm')
    .replace(/करो/g, ' karo ')
    .replace(/है|हैं/g, ' hai ')
    .replace(/\bbil\b/gi, 'bill')
    .replace(/\b([A-Z]{2})\s*(\d{2})\s*([\u0900-\u097FA-Za-z]{1,10}(?:\s+[\u0900-\u097FA-Za-z]{1,10}){0,2})\s*(\d{3,4})\b/g, (full, st, rto, ser, num) => {
      const latinSer = normalizeDevanagariRtoSeries(ser)
      return latinSer ? `${st} ${rto} ${latinSer} ${num}` : full
    })
  return out.replace(/\s+/g, ' ').trim()
}

function detectPartyDetailsIntent(text, knownNames = []) {
  const t = String(text || '').trim()
  const low = t.toLowerCase()
  if (/\b(bill|bana|banao|banaw|bna|bnao)\b/i.test(low) || /\bke\s+hisab\s+se\b/i.test(low)) return null
  if (/\d+\s*(bag|bori|kg|kilo|ton|tonne|piece|mm|quintal|qtl)\b/i.test(low)) return null
  const isLedgerAsk = /\b(ledger|khata)\b/i.test(low) &&
    /(batao|bata|dikhao|dikha|nikal|nikalo|kya hai|show|fetch|check|poora|pura|sab)/i.test(low)
  if (isLedgerAsk) {
    const lPatterns = [
      /(?:party|customer|client|firm)\s+(?:ka|ki|ke)?\s*(?:ledger|khata)\s+(?:batao|dikhao|nikalo)?\s*[:\-]?\s*([a-z][a-z\s.]{1,40})$/i,
      /([a-z][a-z\s.]{1,40}?)\s+(?:firm\s+)?(?:ki|ke|ka)\s+(?:poora\s+|pura\s+)?(?:ledger|khata)/i
    ]
    for (const re of lPatterns) {
      const m = t.match(re)
      if (m && m[1]) {
        const candidate = m[1].trim()
        if (candidate.length > 1 && !/\d/.test(candidate) && !isBogusCustomerCandidate(candidate)) {
          return { intent: 'khata_query', customerName: candidate }
        }
      }
    }
    const sortedNames = [...(knownNames || [])].sort((a, b) => String(b || '').length - String(a || '').length)
    for (const n of sortedNames) {
      if (matchWholeWordName(t, n)) return { intent: 'khata_query', customerName: n }
    }
    const fb = findCustomer(t, knownNames)
    return { intent: 'khata_query', customerName: fb || '' }
  }
  const isDetailAsk = /\b(detail|details|info|information|hisab|hisaab|profile|gstin|phone|mobile|number|address|bills?|payments?)\b/i.test(low) &&
    /(batao|bata|dikhao|dikha|nikal|nikalo|kya hai|kaun|show|fetch|check|poora|pura|sab)/i.test(low)
  if (!isDetailAsk) return null
  if (/(kitna\s*baki|kitna\s*lena|kitna\s*dena|outstanding)/i.test(low) && !/(detail|hisab|hisaab|poora|pura|phone|gstin|profile)/i.test(low)) return null
  const patterns = [
    /(?:party|customer|client|firm)\s+(?:ki\s+)?(?:details?|info|hisab|hisaab)\s+(?:batao|dikhao|nikalo)?\s*[:\-]?\s*([a-z][a-z\s.]{1,40})$/i,
    /([a-z][a-z\s.]{1,40}?)\s+(?:ki|ke|ka)\s+(?:poora\s+|pura\s+)?(?:detail|details|info|information|hisab|hisaab|profile|gstin|phone|mobile|number|address|bills?|payments?)/i,
    /([a-z][a-z\s.]{1,40}?)\s+(?:ki|ke|ka)\s+(?:poora|pura)\b/i
  ]
  for (const re of patterns) {
    const m = t.match(re)
    if (m && m[1]) {
      const candidate = m[1].trim()
      if (candidate.length > 1 && !/\d/.test(candidate) && !isBogusCustomerCandidate(candidate)) return { intent: 'party_details', customerName: candidate }
    }
  }
  const sortedNames = [...(knownNames || [])].sort((a, b) => String(b || '').length - String(a || '').length)
  for (const n of sortedNames) {
    if (matchWholeWordName(t, n)) return { intent: 'party_details', customerName: n }
  }
  const fallback = findCustomer(t, knownNames)
  if (fallback) return { intent: 'party_details', customerName: fallback }
  return { intent: 'party_details', customerName: '' }
}

const NAV_ROUTES = [
  { re: /\b(home|dashboard|main\s*screen|ghar)\b/i, route: '#/', label: 'Home' },
  { re: /\b(naya\s*bill|new\s*bill|bill\s*screen|manual\s*bill)\b/i, route: '#/bill', label: 'New Bill' },
  { re: /\b(invoices?|bills?\s*list|purane\s*bills?|sabhi\s*bills?|all\s*bills?)\b/i, route: '#/invoices', label: 'Bills List' },
  { re: /\b(customers?|parties|party\s*list|customer\s*list)\b/i, route: '#/customers', label: 'Customers' },
  { re: /\b(payments?|payment\s*list|jama\s*list)\b/i, route: '#/payments', label: 'Payments' },
  { re: /\b(stock|godown)\b/i, route: '#/stock', label: 'Stock' },
  { re: /\b(inventory)\b/i, route: '#/inventory', label: 'Inventory' },
  { re: /\b(orders?|order\s*list)\b/i, route: '#/orders', label: 'Orders' },
  { re: /\b(vehicles?|gaadi\s*list|gadi\s*list|trucks?)\b/i, route: '#/vehicles', label: 'Vehicles' },
  { re: /\b(transport|trips?)\b/i, route: '#/transport', label: 'Transport' },
  { re: /\b(reports?|gst\s*report|gstr)\b/i, route: '#/reports', label: 'Reports' },
  { re: /\b(settings?|setting)\b/i, route: '#/settings', label: 'Settings' },
  { re: /\b(compan(?:y|ies)|company\s*switch|company\s*list)\b/i, route: '#/companies', label: 'Companies' },
  { re: /\b(import)\b/i, route: '#/import', label: 'Import' },
  { re: /\b(business\s*card|visiting\s*card)\b/i, route: '#/business-card', label: 'Business Card' }
]

function detectNavigateIntent(text) {
  const t = String(text || '').toLowerCase().trim()
  const hasNavVerb = /(kholo|khol\s*do|dikhao|dikha\s*do|jao|le\s*chalo|open|show|page|screen|chalo)/i.test(t)
  if (!hasNavVerb) return null
  if (/\d+\s*(bag|bori|kg|kilo|ton|tonne|piece|mm|quintal|qtl|lakh|hazaar|hajar)/i.test(t)) return null
  if (/(add|minus|ghata|nikal|batao|kitna|kitni|bana|banao|payment|jama|delete|hatao)/i.test(t) && !/page|screen|kholo|khol\s*do|open|jao|le\s*chalo/i.test(t)) return null
  for (const r of NAV_ROUTES) {
    if (r.re.test(t)) return { intent: 'navigate', route: r.route, label: r.label }
  }
  return null
}

function detectGreetingOrHelp(t) {
  const clean = String(t || '').toLowerCase().trim()
  if (!clean) return null
  if (/\d|bill\s*bana|stock\s*(?:add|minus|check)|cement\s*\d|sariya\s*\d|khata\s*(?:batao|dikhao)|ledger|payment\s*(?:kar|jama)|kholo/i.test(clean)) return null
  if (/^(?:namaste|namaskar|hello|hi|hey|swara|garuda|hi swara|hello swara|namaste swara|ji swara|hi garuda|hello garuda|namaste garuda|kya haal|kaise ho|kaisi ho|good morning|good afternoon|good evening|suprabhat|ram ram|pranam)\b/i.test(clean) && !/(kya\s*(?:kar|karti|karta|hai|options|features)|khasiyat|madad|help)/i.test(clean)) {
    const msg = 'Namaste ji! Main GARUDA Swara hoon. Bataiye, kya kaam hai?'
    return {
      intent: 'clarify',
      isGreeting: true,
      message: msg,
      reply: msg
    }
  }
  if (/(kya\s*(?:kar\s*sak|karti|karta|kya\s*hai|kya\s*options|kya\s*features|kya\s*hota)|(?:app|garuda|tum|tu|aap)\s*(?:kya\s*hai|kaun\s*(?:hai|ho))|who\s*are\s*you|khasiyat|features|options|capabilities|kaise\s*use|help|madad|commands\s*batao|apne\s*bare\s*mein|intro)/i.test(clean)) {
    const msg = 'Main GARUDA hoon — aapka poora autonomous billing aur logistics manager! Dekhiye main kya-kya kar sakti hoon: 1) Bolte-bolte Pakka GST aur Kaccha Non-GST bills banana, 2) Baat karte-karte bill, rate, quantity, party ya date turant edit aur sahi karna, 3) Inventory aur stock (gaadi inward, weight, bags) manage karna, 4) Logistics — gaadiyan, multi-trip orders, bhada aur delivery settle karna, 5) Party khata, baaki hisaab, payment entry aur instant UPI QR banana, aur 6) GSTR-1/2/3B reports, bill OCR scan aur Executive PDF WhatsApp par bhejna. Bas aise hi baat karke koi bhi kaam bol dijiye!'
    return {
      intent: 'clarify',
      isHelp: true,
      message: msg,
      reply: msg
    }
  }
  return null
}

function detectQuickBusinessCalc(normalizedRaw, domain) {
  const t = String(normalizedRaw || '').toLowerCase()
  if (!/(kitna hoga|kitne ka hoga|kitna hua|kitne ka hua|hisab batao|hisab lagao|calculate|kitna banega|kitne banenge)/i.test(t)) return null
  if (/bill|bana|banao|baki|lena|dena|bikri|khata|ledger/i.test(t)) return null
  const items = extractItems(normalizedRaw, domain)
  const rates = collectRates(normalizedRaw)
  if (!items.length) return null
  const it = items[0]
  const rate = Number(it.rate || rates[0] || 0)
  if (!it.qty || !rate) return null
  let effectiveQty = Number(it.qty)
  let calcNote = `${it.qty} ${it.unit}`
  // Smart Sariya ton/quintal vs per-kg rate awareness
  if (it.unit === 'ton' && rate > 0 && rate < 1000) {
    effectiveQty = it.qty * 1000
    calcNote = `${it.qty} ton (${effectiveQty.toLocaleString('en-IN')} kilo)`
  } else if (it.unit === 'quintal' && rate > 0 && rate < 1000) {
    effectiveQty = it.qty * 100
    calcNote = `${it.qty} quintal (${effectiveQty.toLocaleString('en-IN')} kilo)`
  }
  const total = Math.round(effectiveQty * rate)
  return {
    intent: 'business_qa',
    reply: `${it.name}: ${calcNote} × ₹${rate.toLocaleString('en-IN')} = ₹${total.toLocaleString('en-IN')} hoga. Kya iska bill banana hai?`
  }
}

export function parseLocal(text, knownNames = [], stockItems = [], domain) {
  const profileOf = (d) => (d && d.stockHint ? d : resolveProfile(d))
  const dom = profileOf(domain)
  const stockHint = dom.stockHint || STOCK_HINT
  const raw = String(text || '').trim()
  if (!raw) return { intent: 'clarify', message: 'Kuch sunai nahi diya ji. Dobara boliye, jaise kisi party ka bill ya stock check.' }
  // Normalize noisy STT + Devanagari Hindi + Hindi number words to Hinglish/digits for parsing
  let normalizedRaw = normalizeNoisyStt(normalizeDevanagari(raw))
  normalizedRaw = normalizeHindiNumbers(normalizedRaw)
  normalizedRaw = normalizedRaw.replace(/\bper\b/gi, 'ke')
  const t = normalizedRaw.toLowerCase()

  // -1) Warm Greeting / Help / Quick Sariya-Cement Calculation
  const greet = detectGreetingOrHelp(t)
  if (greet) return greet

  const quickCalc = detectQuickBusinessCalc(normalizedRaw, dom)
  if (quickCalc) return quickCalc

  if (/(abhi tak kya|draft dikhao|bill summary|abhi kitna bana|kya kya add hua)/i.test(t) && !/stock/i.test(t)) {
    return { intent: 'summary_query' }
  }

  if (/(aaj ki bikri|aaj ki sale|today\s*sale|aaj kitna becha|aaj kitne ka|kul kitna baki|total kitna baki|total outstanding|business summary|is mahine ki bikri|mahine ki bikri|mahine ki sale)/i.test(t)) {
    return { intent: 'sales_summary', scope: /aaj|today/i.test(t) ? 'today' : /mahine|month/i.test(t) ? 'month' : 'all' }
  }

  if (/(gst\s*report|gstr|kitna\s*gst|mahine\s*ka\s*gst|total\s*gst|tax\s*report)/i.test(t)) {
    return { intent: 'gst_report', scope: /aaj|today/i.test(t) ? 'today' : /mahine|month/i.test(t) ? 'month' : 'all' }
  }

  if (/(company\s*(?:switch|badlo|change|select)|(?:trading|mmsr)\s*company\s*(?:kholo|select|lagao|on))/i.test(t)) {
    const cm = t.match(/([a-z0-9\s.&]{2,30}?)\s*(?:company|firm)\s*(?:kholo|select|lagao|switch|on|karo)/i)
    return { intent: 'switch_company', companyName: cm ? cm[1].trim() : '' }
  }

  const shareInvM = t.match(/(?:bill|invoice)\s*(?:number|no|#)?\s*(\d+|last|pichla|aakhri)\s*(?:ko\s*)?(?:share|whatsapp|bhejo|send)/i) ||
    t.match(/(?:last|pichla|aakhri)\s*(?:bill|invoice)\s*(?:share|whatsapp|bhejo|send)/i) ||
    (t.includes('whatsapp') && /(?:bill|invoice)\s*(?:bhejo|send|share|karo)/i.test(t) ? [t, 'last'] : null)
  if (shareInvM) {
    return { intent: 'share_invoice', invoiceNo: shareInvM[1] || 'last', customerName: findCustomer(normalizedRaw, knownNames) || '' }
  }

  const editInvM = t.match(/(?:bill|invoice)\s*(?:number|no|#)?\s*(\d+|last|pichla|aakhri)\s*(?:ko\s*)?(?:edit|badlo|badalna|change|update|sudhar|sahi)/i) ||
    t.match(/(?:last|pichla|aakhri)\s*(?:bill|invoice)\s*(?:ko\s*)?(?:edit|badlo|badalna|change|update|sudhar|sahi)/i)
  if (editInvM) {
    return { intent: 'edit_invoice', invoiceNo: editInvM[1] || 'last', customerName: findCustomer(normalizedRaw, knownNames) || '' }
  }
  const editCustInvM = t.match(/([a-z][a-z\s.]{1,35}?)\s+(?:ka|ke)\s+(?:bill|invoice)\s*(?:number|no|#)?\s*(\d+)?\s*(?:edit|badlo|badalna|change|update|sudhar|sahi)/i)
  if (editCustInvM && !isBogusCustomerCandidate(editCustInvM[1])) {
    return { intent: 'edit_invoice', invoiceNo: editCustInvM[2] || '', customerName: findCustomer(normalizedRaw, knownNames) || editCustInvM[1].trim() }
  }

  const viewInvM = t.match(/(?:bill|invoice)\s*(?:number|no|#)?\s*(\d+|last|pichla|aakhri)\s*(?:dikhao|dikha|kholo|khol|open|show|dekhna)/i) ||
    t.match(/(?:last|pichla|aakhri)\s*(?:bill|invoice)\s*(?:dikhao|dikha|kholo|khol|open|show)/i)
  if (viewInvM) {
    return { intent: 'view_invoice', invoiceNo: viewInvM[1] || 'last', customerName: '' }
  }

  if (/(kitne\s*orders|orders?\s*(?:batao|dikhao|status|list))/i.test(t) && !/order\s*add|naya\s*order/i.test(t)) {
    return { intent: 'order_query' }
  }

  if (/(kitni\s*gaadi|gaadi\s*kitni|vehicles?\s*(?:batao|kitni|list))/i.test(t) && !/add|naya/i.test(t)) {
    return { intent: 'vehicle_query' }
  }

  // 0) Full-app screen navigation ("stock kholo", "invoices dikhao", "reports kholo")
  const nav = detectNavigateIntent(normalizedRaw)
  if (nav) return nav

  // 0.5) Full party details lookup ("shree satguru traders ki details batao", "ramesh ka poora hisab")
  const partyDet = detectPartyDetailsIntent(normalizedRaw, knownNames)
  if (partyDet) return partyDet

  // 1) Outstanding/balance query
  if (/kitna baki|ka baaki|ka baki|baaki kitna|baki kitna|kitna lena|kitna dena|balance|outstanding|baki hai/i.test(t)) {
    const name = findCustomer(normalizedRaw, knownNames) || ((normalizedRaw.match(/^([a-z][a-z\s.]{1,30}?)\s+ka\s+(?:baaki|baki|balance|kitna)/i) || [])[1] || '').trim()
    return { intent: 'query_outstanding', customerName: name }
  }

  // 2) Sales report
  if (/bikri|sales|kitna becha|report|kitna hua/i.test(t) && !stockHint.test(t)) {
    return { intent: 'query_report', query: normalizedRaw }
  }

  // 2.2) Delete saved invoice (zero invoice-number sacrifice)
  const delInv = detectDeleteInvoiceIntent(normalizedRaw)
  if (delInv) {
    return { ...delInv, risky: true }
  }

  // 2.3) Refund request (risky — requires double confirm + owner approval)
  if (/\brefund\b/i.test(t)) {
    return { intent: 'refund_request', risky: true, query: normalizedRaw }
  }

  // 2.4) Multi-party complex batch billing
  if (detectBatchIntent(normalizedRaw)) {
    return parseBatchCommand(normalizedRaw, knownNames, stockItems, dom)
  }

  // 2.5) Commercial multi-trip order intent — checked BEFORE stockHint so "10 lakh ka bill... 3 gadi" never becomes stock
  if (detectOrderIntent(normalizedRaw)) {
    return { intent: 'order', raw: normalizedRaw }
  }

  // 3) STOCK commands — checked BEFORE bill so "stock mein add karo" never becomes a bill,
  //    but a bill command with transport ("gaadi MP20AB1234 ... bill bana do") stays create_bill.
  const isBillWithTransport = /\b(bill|bana|banao|laga)\b/i.test(t) && !/\b(stock|stok|godown|inward|aaya|aayi|aaye|add|minus|ghata|nikal|kitna|kitni|kis|kaunsi)\b/i.test(t)
  if (stockHint.test(t) && !isBillWithTransport) {
    return parseStock(normalizedRaw, numberFromHindi, stockItems, domain)
  }

  // 4) Dispatch/delivery query (only when not creating a bill with driver/transport details)
  if (/bhej|bhejo|dispatch|delivery|driver/i.test(t) && !/bill|bana|laga/i.test(t) && !ALL_UNITS_RE.test(t)) {
    return { intent: 'query_delivery', query: normalizedRaw }
  }

  // 4.5) Bare material name query ("Acc cement", "8mm sariya") without bill/mutation verbs or qty
  if (!/bill|bana|laga|add|minus|mines|substract|subtract|ghata|nikal|set|update/i.test(t) &&
      !new RegExp(`\\b\\d+(?:\\.\\d+)?\\s*(?:${Object.keys(UNITS).join('|')}|rupaye|rs)\\b`, 'i').test(t)) {
    const resolved = resolveQueryItem(normalizedRaw, stockItems)
    if (resolved && resolved.item) {
      return { intent: 'stock_query', operation: 'query', bareMaterial: true, items: [{ name: resolved.item.name, qty: 0, unit: resolved.item.unit || 'bag' }], source: 'voice' }
    }
    const rawWords = cleanProductWords(t.split(/\s+/), dom)
    if (rawWords.length && hasProductToken(rawWords, dom)) {
      const candidateName = buildItemName(rawWords, dom)
      if (candidateName) {
        return { intent: 'stock_query', operation: 'query', bareMaterial: true, items: [{ name: candidateName, qty: 0, unit: 'bag' }], source: 'voice' }
      }
    }
  }

  // 5) Create bill
  if (/bill|bana|laga/i.test(t) || ALL_UNITS_RE.test(t) || /cement|sariya|steel|tmt/i.test(t) || hasProductToken(cleanProductWords(t.split(/\s+/)), domain)) {
    const customer = { name: findCustomer(normalizedRaw, knownNames), mobile: '' }
    const items = extractItems(normalizedRaw, domain)
    const discMatch = normalizedRaw.match(/(\d+(?:\.\d+)?)\s*(?:rupaye|rupay|rs|₹)?\s*discount/i) || normalizedRaw.match(/discount\s*(?:of|:)?\s*(\d+(?:\.\d+)?)/i)
    const discount = discMatch ? Number(discMatch[1]) || 0 : 0
    let missing = []
    if (!customer.name) missing.push('customer ka naam')
    if (items.length === 0) {
      const fallbackItems = extractItems(normalizedRaw, domain)
      if (fallbackItems.length > 0) {
        items.push(...fallbackItems)
      }
    }
    if (items.length === 0) {
      const msg = customer.name
        ? customer.name + ' ka bill banane ke liye item batao — jaise "50 bag cement 390 ke".'
        : 'Item samajh nahi aaya. Jaise bolo: "50 bag cement 390 ke aur 2 ton sariya 58000 ke."'
      return { intent: 'clarify', message: msg }
    }
    const rates = collectRates(normalizedRaw)
    items.forEach((it, i) => { if (!it.rate) it.rate = rates[i] || 0 })
    const vehMatch = normalizedRaw.match(/([A-Za-z]{2}\s?\d{2}\s?[A-Za-z]{1,3}\s?\d{3,4})/) || normalizedRaw.match(/([A-Za-z]{2}\d{2}[A-Za-z]{0,3}\d{3,4})/)
    const vehicleNo = (vehMatch ? vehMatch[1] : '').replace(/\s+/g, '')
    const driverMatch = normalizedRaw.match(/driver(?:\s+(?:ka\s+)?(?:naam|name|नाम))?\s+([a-z\u0900-\u097F]+)/i)
    const driver = (driverMatch && !/^(mobile|phone|number|no|ka|ke|ki)$/i.test(driverMatch[1])) ? driverMatch[1] : ''
    const mobMatch = normalizedRaw.match(/(?:driver\s*(?:mobile|phone)?\s*(?:number|no)?|(?:mobile|phone)(?:\s*(?:number|no))?)\s*[:\-]?\s*(\d{5}\s*\d{5}|\d{4}\s*\d{3}\s*\d{3}|\d{3}\s*\d{3}\s*\d{4}|\d{10})\b/i)
    const driverMobile = mobMatch ? mobMatch[1].replace(/\s+/g, '') : ''
    const frMatch = normalizedRaw.match(/(?:transport|bhada|freight)\s+(\d+(?:\.\d+)?)\s*(hazaar|hajar|lakh|lac)?/i)
    const freight = frMatch ? Number(frMatch[1]) * (MULTS[(frMatch[2] || '').toLowerCase()] || 1) : 0
    const loadMatch = normalizedRaw.match(/loading\s+(\d+(?:\.\d+)?)/i)
    const unloadMatch = normalizedRaw.match(/unloading\s+(\d+(?:\.\d+)?)/i)
    const loading = loadMatch ? Number(loadMatch[1]) || 0 : 0
    const unloading = unloadMatch ? Number(unloadMatch[1]) || 0 : 0
    const siteMatch = normalizedRaw.match(/(?:site|location|jagah)\s+([a-z\u0900-\u097F]+)/i)
    const site = (siteMatch && !/^(ka|ke|ki|par|pe|mein)$/i.test(siteMatch[1])) ? siteMatch[1] : ''
    let billType = ''
    if (/\b(kaccha|non[\s-]?gst|bina\s+gst|without\s+gst|no\s+gst)\b/i.test(normalizedRaw)) billType = 'kaccha'
    else if (/\b(pakka|with\s+gst|gst\s+bill|gst\s+wala)\b/i.test(normalizedRaw)) billType = 'gst'
    if (items.some((it) => !it.rate)) missing.push('har item ka rate')
    return {
      intent: 'create_bill',
      customer,
      items,
      discount,
      ...(billType ? { billType } : {}),
      missing,
      transport: { vehicleNo: vehicleNo ? vehicleNo.toUpperCase() : '', driverName: driver, driverMobile, site, freight, loading, unloading }
    }
  }

  return { intent: 'clarify', message: 'Samajh nahi aaya. Bol sakte ho: "Party ke naam 50 bag cement 390 ke bill bana do" ya "50 bag ACC cement stock mein add karo".' }
}

export async function parseVoice(text, knownNames = [], apiBase = '', stockItems = [], domain = null, context = {}) {
  const local = parseLocal(text, knownNames, stockItems, domain)

  // Pronoun resolution from session context ("unka khata", "uska kitna baki hai")
  if (context && context.lastCustomer && !local.customerName && /\b(unka|unke|unki|uska|uske|uski|inhi|isi)\b/i.test(String(text || ''))) {
    if (['query_outstanding', 'party_details', 'khata_query'].includes(local.intent)) {
      local.customerName = context.lastCustomer
    }
  }

  const cleanLow = String(text || '').trim().toLowerCase()

  // Fast-path active invoice edit turns (rate/amount/qty/gst/confirm/cancel) in <5ms
  if (context && context.editingInvoice) {
    const isComplexEdit = /\b(date|tarikh|taarikh|discount|chhoot|chut|bhada|freight|vehicle|gaadi|gadi|driver|site|mobile)\b/i.test(cleanLow)
    const isEditControl = /^(haan|han|ha|yes|ok|confirm|save|sev|kar\s*do|theek(\s*hai)?|nahi|nahin|no|cancel|mat\s*karo|band\s*karo|chhodo)\b/i.test(cleanLow)
    const isEditValue = !isComplexEdit && (/\d/.test(cleanLow) || /\b(kaccha|pakka|with\s*gst|without\s*gst|bina\s*gst|rate|bhav|qty|quantity|amount)\b/i.test(cleanLow))
    if (isEditControl || isEditValue) {
      return {
        source: 'local',
        intent: 'edit_invoice',
        invoiceNo: context.editingInvoice.invoiceNo || '',
        customerName: context.editingInvoice.customerName || ''
      }
    }
  }

  // Fast-path <5ms whenever local NLU resolved a concrete intent, greeting/help, or trivial draft turn
  const isTrivialDraftTurn = Boolean(context && context.activeDraft) &&
    (/^(haan|han|ha|yes|ok|confirm|done|bas|ho\s*gaya|ho\s*gya|complete|finish|nahi|no|cancel|mat\s*karo|undo|with\s*gst|without\s*gst|bina\s*gst|kaccha|pakka)$/i.test(cleanLow) ||
     /^\d{2}[a-z]{5}\d{4}[a-z][a-z0-9]z[a-z0-9]$/i.test(cleanLow))

  if (local.intent !== 'clarify' || local.isGreeting || local.isHelp || isTrivialDraftTurn) {
    return { source: 'local', ...local }
  }

  // Gemini LLM Brain ONLY for clarify, complex natural Hindi sentences, or Q&A
  if (geminiAvailable(apiBase)) {
    try {
      const aiRaw = await aiUnderstand(text, domain, apiBase, context)
      if (aiRaw) {
        const aiParsed = aiToParsed(aiRaw, domain)
        if (aiParsed && aiParsed.intent) {
          if (local.intent === 'create_bill' && aiParsed.intent === 'create_bill') {
            return {
              source: 'ai',
              ...aiParsed,
              customer: (aiParsed.customer && aiParsed.customer.name) ? aiParsed.customer : local.customer,
              items: (aiParsed.items && aiParsed.items.length >= (local.items ? local.items.length : 0)) ? aiParsed.items : local.items
            }
          }
          // If AI said clarify but local extracted a concrete action, prefer local
          if (aiParsed.intent === 'clarify' && local.intent !== 'clarify') {
            return { source: 'local', ...local }
          }
          // If AI returned update_draft with empty items/qty/rate, enrich from local extractItems
          if (aiParsed.intent === 'update_draft' && (!aiParsed.items || !aiParsed.items.length) && !aiParsed.qty && !aiParsed.rate) {
            const localItems = extractItems(normalizeNoisyStt(normalizeDevanagari(text)), domain)
            if (localItems.length) aiParsed.items = localItems
          }
          return { source: 'ai', ...aiParsed }
        }
      }
    } catch (e) { /* fall through to local */ }
  }

  if (local.intent === 'clarify' && context && context.activeDraft && context.activeDraft.intent === 'create_bill') {
    const d = context.activeDraft
    const cust = (d.customer && d.customer.name) ? d.customer.name + ' ka ' : ''
    return {
      source: 'local',
      intent: 'clarify',
      message: `Abhi ${cust}bill chal raha hai. Aap item add kar sakte hain (jaise "50 bag cement 390"), rate/quantity badal sakte hain, ya "bas" bolkar bill final kar sakte hain.`
    }
  }
  return { source: 'local', ...local }
}
