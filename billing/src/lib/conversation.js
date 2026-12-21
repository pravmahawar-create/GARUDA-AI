import { extractItems, collectRates, buildItemName, cleanProductWords, hasProductToken, normalizeDevanagari, normalizeHindiNumbers, normalizeNoisyStt, detectOrderIntent } from './voice.js'
import { resolveProfile } from './domainProfiles.js'
import { saveConversationSession, getConversationSession, deleteConversationSession } from '../db.js'
import { processV3NluTurn } from './v3NluEngine.js'

function domOf(ctx) { return (ctx && ctx.domain) || resolveProfile() }

const OPT_IN = /(items\s*(bolta|bolti|bolungi|bolu)?\s*(jaunga|jaungi|jaaunga)|bulk|continuous|lagataar|bolte jao|bolta jaunga|items add karne hain)/i

const MESSAGES = {
  customer: 'Customer ka naam batao.',
  billType: 'With GST ya Without GST? (Pakka GST bill ya bina GST wala bill?)',
  gstin: 'GSTIN batao.',
  item: 'Material ka naam batao.',
  quantity: 'Quantity batao.',
  rate: 'Rate batao.',
  size: 'Kaunsa size? 8mm, 10mm, ya 12mm Sariya?'
}

function isSteelLike(name) {
  return /sariya|tmt|steel|rod|\d+mm/i.test(String(name || ''))
}

function buildContextualPrompt(field, c, reask) {
  const custName = c && c.customer && c.customer.name ? c.customer.name : ''
  const items = (c && c.items) || []
  const itemsLabel = items.length
    ? items.map((it) => `${it.qty ? it.qty + ' ' + (it.unit || '') + ' ' : ''}${it.name}${it.rate ? ' ₹' + it.rate : ''}`.trim()).join(', ')
    : ''
  const billLabel = c && c.billType === 'gst' ? 'Pakka GST bill' : c && c.billType === 'kaccha' ? 'Non-GST kaccha bill' : 'bill'
  const prefix = reask ? 'Ek baar phir boliye — ' : ''

  if (field === 'customer') {
    if (itemsLabel) return `${prefix}${itemsLabel} note kar liya hai. Customer ka naam batao — kis party ke naam bill banana hai?`
    return `${prefix}Ji zaroor! Customer ka naam batao — kis party ke naam bill banana hai?`
  }
  if (field === 'billType') {
    const who = custName ? `${custName} ke liye ` : ''
    const what = itemsLabel ? `${itemsLabel} note hai. ` : ''
    return `${prefix}${who}${what}With GST ya Without GST? (Pakka GST bill ya bina GST wala bill?)`
  }
  if (field === 'gstin') {
    const who = custName ? `${custName} ke ` : ''
    return `${prefix}${who}pakke GST bill ke liye 15-digit GSTIN batao (ya "kaccha kar do" bol sakte ho).`
  }
  if (field === 'item') {
    const who = custName ? `${custName} ka ${billLabel} ban raha hai. ` : ''
    return `${prefix}${who}Material ka naam batao — jaise Cement (ACC/UltraTech) ya Sariya (8mm/10mm/12mm)?`
  }
  if (field === 'quantity') {
    const pending = items.find((it) => !Number(it.qty)) || items[items.length - 1]
    const hint = pending && isSteelLike(pending.name) ? 'kitna kilo, quintal ya ton' : 'kitni bori / bag'
    const itemLabel = pending && pending.name ? `${pending.name} add ho gaya — ` : ''
    return `${prefix}${itemLabel}Quantity batao (${hint} dalna hai)?`
  }
  if (field === 'rate') {
    const pending = items.find((it) => !Number(it.rate)) || items[items.length - 1]
    const itemLabel = pending && pending.name ? `${pending.name}${pending.qty ? ' (' + pending.qty + ' ' + (pending.unit || '') + ')' : ''} ka ` : ''
    const unitHint = pending && pending.unit ? ` per ${pending.unit}` : ''
    return `${prefix}${itemLabel}Rate batao — kitne rupaye${unitHint} lagana hai?`
  }
  return (reask ? 'Phir bolo — ' : '') + (MESSAGES[field] || 'Details batao.')
}

const UNIT_LOOKUP = { bag: 'bag', bori: 'bag', bags: 'bag', kg: 'kg', kilo: 'kg', kgg: 'kg', quintal: 'quintal', qtl: 'quintal', ton: 'ton', tonne: 'ton', piece: 'piece', pieces: 'piece', truck: 'truck' }
const MONTHS = {
  january: 1, jan: 1,
  february: 2, feb: 2,
  march: 3, mar: 3,
  april: 4, apr: 4,
  may: 5,
  june: 6, jun: 6,
  july: 7, jul: 7,
  august: 8, aug: 8,
  september: 9, sep: 9, sept: 9,
  october: 10, oct: 10,
  november: 11, nov: 11,
  december: 12, dec: 12
}
const NON_BILL_INTENTS = ['stock_entry', 'stock_query', 'stock_ledger_query', 'query_outstanding', 'party_details', 'navigate', 'query_report', 'query_delivery']

function key(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '') }

function productFirstItems(text, domain) {
  const m = String(text || '').match(/^([a-z0-9][a-z0-9\s]{1,40}?)\s+(\d+(?:\.\d+)?)\s*(bag|bori|bags|kg|kilo|kgg|quintal|qtl|ton|tonne|piece|pieces|truck)s?/i)
  if (!m) return null
  const words = cleanProductWords(m[1].trim().toLowerCase().split(/\s+/))
  if (!hasProductToken(words, domain)) return null
  const name = buildItemName(words, domain)
  if (!name) return null
  return [{ name, qty: Number(m[2]), unit: UNIT_LOOKUP[m[3].toLowerCase()] || 'bag', rate: 0 }]
}

const LOOSE_UNITS = { ...UNIT_LOOKUP, litre: 'litre', liters: 'litre', liter: 'litre', ltr: 'litre' }
const LOOSE_FILLERS = new Set(['ke', 'ka', 'ki', 'ko', 'se', 'per', 'par', 'aur', 'and', 'rate', 'bhav', 'rupaye', 'rupay', 'rs', 'hazaar', 'hajar', 'lakh', 'lac', 'wala', 'wali', 'kar', 'karo', 'do', 'karke', 'ke rate', 'ke bhav'])
function looseClean(words) {
  return words.filter((w) => !/^\d+$/.test(w) && !LOOSE_FILLERS.has(w))
}
function looseName(words) {
  const w = words.filter(Boolean)
  return w.length ? w.map((x) => x.charAt(0).toUpperCase() + x.slice(1)).join(' ') : ''
}
function looseItems(text) {
  const out = []
  const re = /(\d+(?:\.\d+)?)\s*(hazaar|hajar|lakh|lac)?\s*(bag|bori|bags|kg|kilo|kgg|quintal|qtl|ton|tonne|piece|pieces|truck|litre|liters|liter|ltr)\s+([a-z0-9]+(?:\s+[a-z0-9]+){0,3})/gi
  let m
  while ((m = re.exec(text)) !== null) {
    const name = looseName(looseClean(m[4].toLowerCase().split(/\s+/)))
    if (!name) continue
    const mult = (m[2] || '').toLowerCase()
    const qty = Number(m[1]) * (mult === 'lakh' || mult === 'lac' ? 100000 : mult ? 1000 : 1)
    out.push({ name, qty, unit: LOOSE_UNITS[m[3].toLowerCase()] || 'bag', rate: 0 })
  }
  return out
}

function productFirstItemsLoose(text) {
  const m = String(text || '').match(/^([a-z0-9][a-z0-9\s]{1,40}?)\s+(\d+(?:\.\d+)?)\s*(bag|bori|bags|kg|kilo|kgg|quintal|qtl|ton|tonne|piece|pieces|truck|litre|liters|liter|ltr)s?/i)
  if (!m) return null
  const name = looseName(looseClean(m[1].trim().toLowerCase().split(/\s+/)))
  if (!name) return null
  return [{ name, qty: Number(m[2]), unit: LOOSE_UNITS[m[3].toLowerCase()] || 'bag', rate: 0 }]
}

function bareProductToken(text, domain) {
  const dom = domain || resolveProfile()
  const aliases = Object.keys(dom.productAliases || {}).sort((a, b) => b.length - a.length)
  const brands = Object.keys(dom.brandCase || {})
  const words = [...aliases, ...brands]
  if (!words.length) return ''
  const re = new RegExp('\\b(' + words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')\\b', 'i')
  const m = String(text || '').match(re)
  return m ? m[0] : ''
}

function bareProductItems(text, domain) {
  const tok = bareProductToken(text, domain)
  if (!tok) return null
  const words = cleanProductWords(tok.toLowerCase().split(/\s+/))
  if (!hasProductToken(words, domain)) return null
  const name = buildItemName(words, domain)
  if (!name) return null
  return [{ name, qty: 0, rate: 0, unit: '' }]
}

function cleanName(s) { return String(s || '').trim().split(/\s+/).map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : '')).join(' ') }

const STOP_NAME = new Set([
  'ka', 'ke', 'ki', 'ko', 'se', 'per', 'par', 'mein', 'me', 'hai', 'hain', 'the', 'tha',
  'de', 'ne', 'lakh', 'lac', 'hazaar', 'hajar', 'rupaye', 'rupay', 'rs', 'rupe',
  'bag', 'bags', 'bori', 'kg', 'kilo', 'ton', 'tonne', 'tan', 'piece', 'pieces', 'pcs',
  'truck', 'quintal', 'qtl', 'cement', 'sariya', 'steel', 'tmt', 'acc', 'ultratech',
  'ambuja', 'stock', 'stok', 'bill', 'bana', 'banao', 'karo', 'add', 'minus', 'mines',
  'substract', 'subtract', 'bas', 'cancel', 'haan', 'han', 'ha', 'nahi', 'no', 'gst',
  'kaccha', 'pakka', 'ledger', 'khata', 'hisab', 'hisaab', 'detail', 'details', 'batao',
  'dikhao', 'kholo', 'complete', 'finish'
])

const BUSINESS_SUFFIX_RE = /\b(traders|builders|enterprises|hardware|store|mart|agency|industries)\b/i

function isBogusCustomerToken(candidate) {
  const toks = String(candidate || '').toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (!toks.length) return true
  if (toks.length >= 2 && BUSINESS_SUFFIX_RE.test(candidate) && !toks.some((w) => ['bill', 'banao', 'bana', 'karo', 'stock', 'khata', 'ledger'].includes(w))) {
    return false
  }
  return toks.some((w) => STOP_NAME.has(w))
}

function stripCustomerWrappers(text) {
  return normalizeNoisyStt(normalizeDevanagari(String(text || '')))
    .replace(/^(?:wo|arey|haan|ha|accha|sun|suno|bhai)\s+/i, '')
    .replace(/^(?:customer|client|party|grahak)\s+(?:ka|ke|ki)?\s*(?:naam|name)\s+(?:hai\s+)?/i, '')
    .replace(/^(?:naam\s+hai|naam|name)\s+/i, '')
    .replace(/\s+(?:ke\s+naam\s+par|ke\s+naam\s+se|ke\s+naam|ka\s+naam)(?:\s+kar\s+do)?\s*$/i, '')
    .replace(/\s+(?:hai|hain|he|ho|bhai|kar\s+do|kar\s+de|rakh\s+do|likh\s+do)\s*$/i, '')
    .trim()
}

function matchWholeWordCustomer(text, name) {
  const clean = String(name || '').trim()
  if (!clean || clean.length < 2) return false
  const esc = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp('(?:^|\\b)' + esc + '(?:\\b|$)', 'i').test(String(text || ''))
}

function extractCustomerName(text, knownNames) {
  const norm = normalizeDevanagari(String(text || ''))
  const mG = norm.match(/^([a-z][a-z\s.]{1,40}?)\s*,\s*(?:gstin|gst)\b/i)
  if (mG) { const c = cleanName(mG[1]); if (c.length > 1 && !isBogusCustomerToken(c)) return c }
  const m = norm.match(/([a-z][a-z\s.]{1,35}?)\s+(?:ka|ke|ko|ki)\s+(?:bill|naam|name|khata|ledger)/i)
  if (m) { const c = cleanName(m[1]); if (c.length > 1 && !isBogusCustomerToken(c)) return c }
  const m2 = norm.match(/(?:customer|client|party)\s+ka\s+naam\s+(?:hai\s+)?([a-z][a-z\s.]{1,35}?)(?:\s+(?:hai|hain)\b|\s*$)/i)
  if (m2) { const c = cleanName(m2[1]); if (c.length > 1 && !isBogusCustomerToken(c)) return c }
  const ne = norm.match(/([a-z][a-z\s.]{1,35}?)\s+ne\s+(?:\d|payment|rupaye|rupay|hazaar|hajar|lakh|lac|diye|diya|dii)/i)
  if (ne) { const c = cleanName(ne[1]); if (c.length > 1 && !isBogusCustomerToken(c)) return c }
  const sortedNames = [...(knownNames || [])].sort((a, b) => String(b || '').length - String(a || '').length)
  for (const n of sortedNames) if (matchWholeWordCustomer(norm, n)) return n
  return ''
}

function customerNames(ctx) { return ((ctx && ctx.customers) || []).map((c) => String(c.name || '')) }

function detectBillIntent(text) { return /bill|bana|laga/i.test(String(text || '')) }

function detectBillType(text) {
  const t = String(text || '').toLowerCase()
  if (/(^|\s)(kaccha|kaccha bill|non-gst|bina gst|without gst|no gst)(\s|$)/.test(t) || /kaccha wala/.test(t) || /non gst|bina gst|without gst|no gst/.test(t)) return 'kaccha'
  if (/(^|\s)(with gst|gst|pakka|pakka bill)(\s|$)/.test(t) || /gst wala|pakka wala|with gst/.test(t)) return 'gst'
  return null
}

function detectGstin(text) {
  const m = String(text || '').match(/\b\d{2}[A-Za-z]{5}\d{4}[A-Za-z][A-Za-z0-9]Z[A-Za-z0-9]\b/)
  return m ? m[0].toUpperCase() : ''
}

function isConfirm(text) {
  const t = String(text || '').trim().toLowerCase()
  return t === 'haan' || t === 'han' || t === 'ha' || t === 'yes' || t === 'confirm' || t === 'done' || t === 'ok' ||
    t === 'bas' || t === 'ho gaya' || t === 'ho gya' || t === 'complete' || t === 'finish' ||
    /^theek hai/.test(t) || /^bilkul/.test(t) || /^bana do/.test(t) || /^kar do/.test(t) ||
    /^bill bana do/.test(t) || /^bas bana do/.test(t) || /^bas kar do/.test(t) ||
    /^(?:haan|han|yes|ok)\s+(?:ji|bana\s*do|banao|kar\s*do|karo|save(?:\s*kar\s*do|\s*karo)?|bilkul|confirm|delete|theek\s*hai)\b/.test(t)
}

function isReject(text) { return /^nahi|^no|^na\b|^mat karo|^cancel/.test(String(text || '').toLowerCase().trim()) }

function financeFresh() {
  return { customer: null, customerId: null, amount: 0, method: 'Cash', invoiceId: '', invoiceRef: '', note: '', qrRequested: false, confirmed: false, executed: false }
}

function vehicleFresh() {
  return { number: '', type: '', capacity: 0, unit: 'kg', executed: false }
}

function orderFresh() {
  return { customer: null, customerId: null, value: 0, startDate: '', endDate: '', vehicles: 1, tripsPerDay: 1, vehicleNos: [], product: '', rate: 0, unit: 'kg', capacity: 0, capacityUnit: 'kg', executed: false }
}

function orderSummary(o) {
  const parts = []
  if (o.customer && o.customer.name) parts.push('Customer: ' + o.customer.name)
  if (o.value) parts.push('Value: ₹' + o.value)
  if (o.product) parts.push(o.product)
  if (o.rate) parts.push('Rate: ₹' + o.rate + '/' + (o.unit || 'kg'))
  if (o.startDate && o.endDate) parts.push(o.startDate + ' → ' + o.endDate)
  if (o.vehicles && o.tripsPerDay) parts.push(o.vehicles + ' gaadi × ' + o.tripsPerDay + ' trip/day')
  if (o.capacity) parts.push('Capacity: ' + o.capacity + ' ' + (o.capacityUnit || 'kg'))
  if (o.vehicleNos && o.vehicleNos.length) parts.push('Vehicles: ' + o.vehicleNos.join(', '))
  return parts.join(' | ')
}

function orderMissing(o) {
  const m = []
  if (!o.customer || !o.customer.name) m.push('customer')
  if (!o.value) m.push('amount')
  if (!o.product) m.push('product')
  if (!o.rate) m.push('rate')
  if (!o.startDate || !o.endDate) m.push('date')
  if (!o.vehicles) m.push('vehicles')
  else if (!o.vehicleNos || o.vehicleNos.length < o.vehicles) m.push('vehicles')
  if (o.vehicleNos && o.vehicleNos.length && (!o.capacity || o.capacity === 0)) m.push('capacity')
  return m
}

// Map Hindi/Hinglish number words to digits (for order context)
const HINDI_NUMS = { ek: 1, do: 2, teen: 3, char: 4, panch: 5, che: 6, chhe: 6, saat: 7, aath: 8, nau: 9, das: 10, dus: 10, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 }

function hindiNum(text) {
  const m = String(text || '').match(/\b(ek|do|teen|char|panch|che|chhe|saat|aath|nau|das|dus|one|two|three|four|five|six|seven|eight|nine|ten)\b/i)
  if (m) return HINDI_NUMS[m[1].toLowerCase()] || 0
  return 0
}

function parseOrderFields(text, o, ctx) {
  // Rate first (e.g. "58 rupaye kg", "58 per kg", "58 rupaye kilo", "58 rupaye", "bhav 58")
  const rateM = String(text).match(/(\d+(?:\.\d+)?)\s*(?:rupaye|rupay|rs|rupe)\s*(?:per|prati|ke)?\s*(kg|kilo|ton|tan|bag|quintal|qtl|piece|bori)\b/i) ||
                String(text).match(/(\d+(?:\.\d+)?)\s*(?:per|prati|ke)\s*(kg|kilo|ton|tan|bag|quintal|qtl|piece|bori)\b/i) ||
                String(text).match(/(?:rate|bhav)\s*(\d+(?:\.\d+)?)/i) ||
                String(text).match(/(\d+(?:\.\d+)?)\s*(?:rupaye|rupay|rs|rupe)\b/i) ||
                (o.rate === 0 && !/lakh|lac|tareekh|date|kg|ton|bag|gaadi|gadi/i.test(text) && /^\d+(\.\d+)?$/.test(String(text).trim()) ? String(text).trim().match(/^(\d+(\.\d+)?)$/) : null)
  if (rateM) {
    o.rate = Number(rateM[1])
    if (rateM[2]) {
      o.unit = { kg: 'kg', kilo: 'kg', ton: 'ton', tan: 'ton', bag: 'bag', bori: 'bag', quintal: 'quintal', qtl: 'quintal', piece: 'piece' }[rateM[2].toLowerCase()] || o.unit
    }
  }
  // Value: amount with lakh/hazaar (don't overwrite a bigger value with a small rate-like number)
  const valM = String(text).match(/(\d+(?:\.\d+)?)\s*(lakh|lac|hazaar|hajar)\s*(?:rupaye|rupay|rs|rupe)?/i)
  if (valM && Number(valM[1]) > 0) {
    let n = Number(valM[1])
    const mult = (valM[2] || '').toLowerCase()
    if (mult === 'lakh' || mult === 'lac') n *= 100000
    else if (mult) n *= 1000
    if (o.value === 0 || n > o.value) o.value = n
  }
  // product
  const prod = productFirstItemsLoose(text)
  if (prod && prod.length) { o.product = prod[0].name; o.unit = prod[0].unit || o.unit }
  if (!o.product) {
    const bp = bareProductItems(text, domOf(ctx))
    if (bp && bp.length) { o.product = bp[0].name; if (bp[0].unit) o.unit = bp[0].unit }
  }
  // vehicle count (digit or Hindi word)
  const vehDigit = String(text).match(/(\d+)\s*(?:gaadi|gadi|vehicle|truck)/i)
  if (vehDigit) {
    o.vehicles = Number(vehDigit[1]) || 1
  } else {
    const hn = hindiNum(text)
    if (hn > 0 && /(gaadi|gadi|vehicle|truck)/i.test(text)) o.vehicles = hn
  }
  // vehicle numbers — support spaced format "MP 20 AB 1234" and contiguous "MP20AB1234"
  const vehNos = [...String(text).matchAll(/([A-Za-z]{2})\s?(\d{2})\s?([A-Za-z]{1,3})\s?(\d{3,4})/gi)]
    .map((m) => (m[1] + m[2] + m[3] + m[4]).toUpperCase())
    .filter((v) => /^[A-Z]{2}\d{2}[A-Z]{1,3}\d{3,4}$/.test(v))
  if (vehNos.length) o.vehicleNos = [...new Set([...(o.vehicleNos || []), ...vehNos])]
  // trip count
  const tripDigit = String(text).match(/(\d+)\s*trip/i)
  if (tripDigit) {
    o.tripsPerDay = Number(tripDigit[1]) || 1
  } else {
    const hn = hindiNum(text)
    if (hn > 0 && /\btrip\b/i.test(text)) o.tripsPerDay = hn
  }
  // Date with month name: "2 se 5 july", "2-5 july"
  const dM = String(text).match(/(\d{1,2})\s*(?:se|to|tak|-)?\s*(\d{1,2})\s*(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sep|october|oct|november|nov|december|dec)/i)
  if (dM) {
    const year = new Date().getFullYear()
    const month = MONTHS[dM[3].toLowerCase()] || 1
    o.startDate = String(year) + '-' + String(month).padStart(2, '0') + '-' + String(Number(dM[1])).padStart(2, '0')
    o.endDate = String(year) + '-' + String(month).padStart(2, '0') + '-' + String(Number(dM[2])).padStart(2, '0')
  } else {
    // Bare date without month: "2 se 6 tareekh" — use current month
    const dBare = String(text).match(/(\d{1,2})\s*(?:se|to|tak)\s*(\d{1,2})\s*(?:tareekh|date|disember|disember|ko)?/i)
    if (dBare && !/lakh|hazaar|rupee|rupaye|rupay|rs/i.test(text)) {
      const today = new Date()
      const year = today.getFullYear()
      const month = today.getMonth() + 1
      const s = String(year) + '-' + String(month).padStart(2, '0') + '-' + String(Number(dBare[1])).padStart(2, '0')
      const e = String(year) + '-' + String(month).padStart(2, '0') + '-' + String(Number(dBare[2])).padStart(2, '0')
      if (!o.startDate) o.startDate = s
      if (!o.endDate) o.endDate = e
    }
  }
  // capacity: "1500 kg", "1500 kilo", "capacity 1500", or bare "1500"
  const capM = String(text).match(/(?:capacity\s*)?(\d+(?:\.\d+)?)\s*(kg|kilo|ton|tonne|quintal|qtl|bag|bori)\b/i) ||
               (o.capacity === 0 && !/lakh|lac|rupaye|rs|rate|bhav|tareekh|date/i.test(text) ? String(text).match(/(\d+(?:\.\d+)?)/) : null)
  if (capM) {
    const val = Number(capM[1]) || 0
    if (val > 0) {
      o.capacity = val
      if (capM[2]) {
        o.capacityUnit = { kg: 'kg', kilo: 'kg', ton: 'ton', tonne: 'ton', quintal: 'quintal', qtl: 'quintal', bag: 'bag', bori: 'bag' }[capM[2].toLowerCase()] || 'kg'
      }
    }
  }
  // customer (strip amount phrases so "10 lakh ka bill" does not become customer "Lakh")
  const cleanT = String(text).replace(/\d+\s*(lakh|lac|hazaar|hajar)?/gi, ' ')
  const nm = extractCustomerName(cleanT, customerNames(ctx))
  if (nm) o.customer = { name: nm }
}

function vehicleSummary(v) {
  const parts = []
  if (v.number) parts.push('Vehicle: ' + v.number)
  if (v.type) parts.push(v.type)
  if (v.capacity) parts.push('Capacity: ' + v.capacity + ' ' + v.unit)
  return parts.join(' | ')
}

function detectVehicleIntent(text) {
  const t = String(text || '').toLowerCase()
  if (/^(?:ek\s+)?(?:gaadi|gadi|vehicle|truck)\s*(?:number\s+)?(?:add|register|entry|save|record|banao|bana do|daalo|daal do)\b/.test(t)) return 'add'
  if (/(gaadi|gadi|vehicle|truck)\s*(add karo|register karo|entry karo|save karo|record karo)/i.test(t)) return 'add'
  if (/(gaadi|gadi|vehicle)\s*(kitni|kitne|kaunsi|dikhao|list)/i.test(t)) return 'query'
  return null
}

function financeMissing(f) {
  const missing = []
  if (!f.customer || !f.customer.name) missing.push('customer')
  if (!f.amount || f.amount <= 0) missing.push('amount')
  return missing
}

function financeSummary(f) {
  const parts = []
  if (f.customer && f.customer.name) parts.push('Customer: ' + f.customer.name)
  if (f.amount) parts.push('Payment: ₹' + f.amount)
  if (f.method) parts.push(f.method)
  if (f.invoiceRef) parts.push('Bill ' + f.invoiceRef)
  return parts.join(' | ')
}

function askForFinance(field) {
  return field === 'customer' ? 'Customer ka naam batao.' : 'Kitna payment? Bolo jaise "50 hazaar".'
}

function detectPaymentMethod(text) {
  const t = String(text || '').toLowerCase()
  if (/\bcash\b|naqad/.test(t)) return 'Cash'
  if (/\bupi\b|phone pe|phonepe|gpay|google pay|paytm/.test(t)) return 'UPI'
  if (/bank transfer|bank|transfer|neft|imps/.test(t)) return 'Bank Transfer'
  if (/cheque|check/.test(t)) return 'Cheque'
  return null
}

function extractAmount(text) {
  const t = String(text || '')
  const tokens = []
  const re = /₹?\s*(\d+(?:[.,]\d+)?)\s*(hazaar|hajar|lakh|lac)?\s*(rupaye|rupay|rs|rupe)?/gi
  let m
  while ((m = re.exec(t)) !== null) {
    let n = parseFloat(m[1].replace(/,/g, ''))
    const mult = (m[2] || '').toLowerCase()
    if (mult === 'lakh' || mult === 'lac') n *= 100000
    else if (mult) n *= 1000
    if (n > 0) tokens.push(n)
  }
  return tokens.length ? Math.max(...tokens) : 0
}

function extractInvoiceRef(text) {
  const m = String(text || '').match(/(?:bill|invoice)\s*#?\s*(\d{3,4})/i)
  return m ? m[1] : ''
}

function detectFinanceIntent(text) {
  const t = String(text || '').toLowerCase()
  if (/khata|ledger/.test(t) && /dikhao|dikha|show|batao|bata|check|nikal|nikalo|ka khata|ka ledger/.test(t)) return { kind: 'khata' }
  if (/last\s*(payment|rupaye)|aakhri\s*(payment|rupaye)|akhir\s*(payment|rupaye)/.test(t)) return { kind: 'last_payment' }
  if (/kitna\s*(payment|rupaye)\s*(diya|dii|aaye)|kitne\s*(payment|rupaye)|total\s*(payment|rupaye)|payment\s*total/.test(t)) return { kind: 'total_paid' }
  if (/\bqr\b|upi\s*(dikhao|bana|dikha)|payment ke liye (qr|upi)/.test(t)) return { kind: 'upi_qr' }
  if (/(payment|jama|bhar\s*(diye|diya|dii|kar)|de\s*diye|diye|diya|dii|rupaye\s*(diye|diya|dii))/.test(t) && !/kitna|kitni|baki|kaun|khata|last/.test(t)) return { kind: 'record' }
  return null
}

function computeMissing(c) {
  const missing = []
  if (!c.customer || !c.customer.name) missing.push('customer')
  if (!c.billType) missing.push('billType')
  if (c.billType === 'gst' && !c.gstin) missing.push('gstin')
  if (!c.items || c.items.length === 0) missing.push('item')
  else {
    if (c.items.some((it) => !Number(it.qty))) missing.push('quantity')
    if (c.items.some((it) => !Number(it.rate))) missing.push('rate')
  }
  return missing
}

function summaryText(c) {
  const name = (c.customer && c.customer.name) || 'Customer'
  const type = c.billType === 'gst' ? 'GST bill' : c.billType === 'kaccha' ? 'Non-GST bill' : 'bill'
  let total = 0
  const itemParts = (c.items || []).map((it) => {
    const q = Number(it.qty) || 0
    const r = Number(it.rate) || 0
    total += q * r
    return `${q} ${it.unit || ''} ${it.name} ₹${r}`.replace(/\s+/g, ' ').trim()
  })
  const parts = [`${name} ka ${type}`, itemParts.join(', ')]
  if (c.transport) {
    if (c.transport.vehicleNo) parts.push('Vehicle ' + c.transport.vehicleNo)
    if (Number(c.transport.freight) > 0) parts.push('Bhada ₹' + c.transport.freight)
  }
  parts.push('Total ₹' + total)
  return parts.filter(Boolean).join(', ') + '. Bill bana doon?'
}

function mergeTransport(c, tr) {
  if (!tr || typeof tr !== 'object') return false
  const hasAny = Boolean(
    tr.vehicleNo ||
    tr.driverName ||
    tr.driverMobile ||
    tr.site ||
    Number(tr.freight) > 0 ||
    Number(tr.loading) > 0 ||
    Number(tr.unloading) > 0
  )
  if (!hasAny) return false
  c.transport = {
    ...(c.transport || {}),
    ...(tr.vehicleNo ? { vehicleNo: String(tr.vehicleNo).toUpperCase() } : {}),
    ...(tr.driverName ? { driverName: String(tr.driverName).trim() } : {}),
    ...(tr.driverMobile ? { driverMobile: String(tr.driverMobile).trim() } : {}),
    ...(tr.site ? { site: String(tr.site).trim() } : {}),
    ...(Number(tr.freight) > 0 ? { freight: Number(tr.freight) } : {}),
    ...(Number(tr.loading) > 0 ? { loading: Number(tr.loading) } : {}),
    ...(Number(tr.unloading) > 0 ? { unloading: Number(tr.unloading) } : {})
  }
  return true
}

function partialSummary(c) {
  const parts = []
  if (c.customer && c.customer.name) parts.push('Customer: ' + c.customer.name)
  if (c.billType) parts.push(c.billType === 'gst' ? 'GST bill' : 'Non-GST bill')
  if (c.items && c.items.length) parts.push(c.items.map((it) => it.name + ' ' + it.qty + ' ' + (it.unit || '')).join(', '))
  return parts.join(' | ')
}

function inventorySummary(inv) {
  const items = (inv && inv.items) || []
  return items.length ? items.map((it) => it.name + ' ' + it.qty + ' ' + (it.unit || '')).join('\n') : ''
}

function renderDraft(c) {
  return { intent: 'create_bill', customer: c.customer || { name: '' }, items: (c.items || []).map((it) => ({ name: it.name, qty: Number(it.qty), unit: it.unit || 'bag', rate: Number(it.rate) || 0, hsn: it.hsn || '', ...(it.gstRate !== undefined && it.gstRate !== null ? { gstRate: Number(it.gstRate) } : {}) })), transport: c.transport || {}, billType: c.billType, customerGstin: c.gstin || '', missing: [] }
}

export class ConversationManager {
  constructor() { this.convos = new Map() }

  fresh(id) {
    return { id, createdAt: Date.now(), lastActivity: Date.now(), intent: null, customer: null, customerId: null, lastCustomer: '', items: [], billType: null, gstin: null, transport: null, asked: new Set(), confirmed: false, executed: false, result: null, pendingSuggestion: null, noSuggest: new Set(), finance: null, continuousEntry: null, inventory: null, vehicle: null, lastUserMessage: '', lastAssistantMessage: '', lastSummaryNote: '', history: [] }
  }

  pushTurn(id, role, text, intent = '') {
    const c = this.convos.get(id)
    if (!c || !text) return
    if (!Array.isArray(c.history)) c.history = []
    c.history.push({ role, text: String(text).slice(0, 220), intent, ts: Date.now() })
    if (c.history.length > 12) c.history = c.history.slice(-12)
  }

  getContextSnapshot(id) {
    const c = this.convos.get(id)
    if (!c) return {}
    return {
      activeDraft: (c.intent && !c.executed) ? { intent: c.intent, customer: c.customer, billType: c.billType, gstin: c.gstin, items: c.items, continuousEntry: c.continuousEntry } : null,
      recentTurns: Array.isArray(c.history) ? c.history.slice(-6) : [],
      lastCustomer: c.lastCustomer || (c.customer && c.customer.name) || ''
    }
  }

  newConversation() { const id = 'convo-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6); this.convos.set(id, this.fresh(id)); return id }
  endConversation(id) {
    const c = this.convos.get(id)
    if (c && typeof deleteConversationSession === 'function') {
      deleteConversationSession(id).catch(() => {})
    }
    this.convos.delete(id)
  }
  get(id) { return this.convos.get(id) }
  discard(id) {
    const c = this.convos.get(id)
    if (c) {
      this.convos.set(id, this.fresh(id))
      if (typeof deleteConversationSession === 'function') deleteConversationSession(id).catch(() => {})
    }
  }
  hasActiveBill(id) { const c = this.convos.get(id); return !!c && c.intent === 'create_bill' && !c.executed && (!!c.customer || c.items.length > 0 || !!c.billType || !!c.gstin) }
  canExecute(id) { const c = this.convos.get(id); return !!c && c.intent === 'create_bill' && !c.executed && computeMissing(c).length === 0 }
  markExecuted(id, invoice) {
    const c = this.convos.get(id)
    if (c) {
      c.executed = true
      c.result = invoice
      if (typeof deleteConversationSession === 'function') deleteConversationSession(id).catch(() => {})
    }
  }

  async saveSessionToDb(id, companyId) {
    const c = this.convos.get(id)
    if (!c || typeof saveConversationSession !== 'function') return null
    try {
      return await saveConversationSession({
        id: c.id,
        companyId,
        status: c.executed ? 'COMPLETED' : c.intent ? 'ACTIVE' : 'IDLE',
        activeTask: c.intent || 'CREATE_BILL',
        lastUserMessage: c.lastUserMessage || '',
        lastAssistantMessage: c.lastAssistantMessage || '',
        lastSummaryNote: c.lastSummaryNote || '',
        draft: {
          customer: c.customer,
          customerId: c.customerId,
          lastCustomer: c.lastCustomer || '',
          history: Array.isArray(c.history) ? c.history.slice(-8) : [],
          items: c.items,
          billType: c.billType,
          gstin: c.gstin,
          transport: c.transport,
          order: c.order,
          vehicle: c.vehicle,
          inventory: c.inventory,
          payment: c.payment
        },
        updatedAt: new Date().toISOString()
      })
    } catch (e) { console.log('[SESSION_DB_SAVE_ERR]', e && e.message); return null }
  }

  async restoreSessionFromDb(id, companyId) {
    if (!id || typeof getConversationSession !== 'function') return null
    try {
      const sess = await getConversationSession(id, companyId)
      if (!sess || !sess.draft) return null
      const c = this.fresh(id)
      c.intent = sess.activeTask || 'create_bill'
      c.customer = sess.draft.customer || null
      c.customerId = sess.draft.customerId || null
      c.lastCustomer = sess.draft.lastCustomer || (sess.draft.customer && sess.draft.customer.name) || ''
      c.history = Array.isArray(sess.draft.history) ? sess.draft.history : []
      c.items = sess.draft.items || []
      c.billType = sess.draft.billType || null
      c.gstin = sess.draft.gstin || null
      c.transport = sess.draft.transport || null
      c.order = sess.draft.order || null
      c.vehicle = sess.draft.vehicle || null
      c.inventory = sess.draft.inventory || null
      c.payment = sess.draft.payment || null
      c.lastUserMessage = sess.lastUserMessage || ''
      c.lastAssistantMessage = sess.lastAssistantMessage || ''
      c.lastSummaryNote = sess.lastSummaryNote || ''
      this.convos.set(id, c)
      return c
    } catch (e) { console.log('[SESSION_DB_RESTORE_ERR]', e && e.message); return null }
  }

  enterContinuous(id, mode) { const c = this.convos.get(id); if (c) c.continuousEntry = mode }
  exitContinuous(id) { const c = this.convos.get(id); if (c) c.continuousEntry = null }
  isContinuous(id) { const c = this.convos.get(id); return c ? c.continuousEntry : null }
  inventoryItems(id) { const c = this.convos.get(id); return (c && c.inventory && c.inventory.items) || [] }

  draftForExecution(id) {
    const c = this.convos.get(id); if (!c) return null
    return { intent: 'create_bill', customer: { name: (c.customer && c.customer.name) || '', mobile: (c.customer && c.customer.mobile) || '', gstin: c.gstin || '' }, items: (c.items || []).map((it) => ({ name: it.name, qty: Number(it.qty), unit: it.unit || 'bag', rate: Number(it.rate) || 0, hsn: it.hsn || '', ...(it.gstRate !== undefined && it.gstRate !== null ? { gstRate: Number(it.gstRate) } : {}) })), transport: c.transport || {}, billType: c.billType, customerGstin: c.gstin || '', ...(c.date ? { date: c.date } : {}), missing: [] }
  }

  seedCustomer(id, customer) {
    const c = this.convos.get(id); if (!c) return
    c.intent = 'create_bill'; c.customer = { name: customer.name, mobile: customer.mobile || '', gstin: customer.gstin || '', _id: customer.id, _resolved: true }; c.customerId = customer.id
    if (!c.billType && (customer.billType || customer.gstin)) c.billType = customer.billType || (customer.gstin ? 'gst' : 'kaccha')
  }

  applySuggestion(c, s) {
    if (s.field === 'billType') c.billType = s.value
    else if (s.field === 'rate' && c.items.length) c.items = c.items.map((it) => (Number(it.rate) ? it : { ...it, rate: s.value }))
    else if (s.field === 'item') c.items = [{ name: s.value, qty: 0, rate: 0, unit: s.unit || 'bag' }]
  }

  async resolveFinanceCustomer(c, ctx) {
    if (!c.finance || !c.finance.customer || !c.finance.customer.name || c.finance.customer._resolved) return null
    if (!ctx || !ctx.resolveCustomer) { c.finance.customer._resolved = true; return null }
    const res = await ctx.resolveCustomer(c.finance.customer.name)
    if (res && res.ambiguous && res.ambiguous.length > 1) {
      return { status: 'ambiguous_customer', message: 'Is naam ke do customer mil rahe hain: ' + res.ambiguous.map((x) => x.name).join(', ') + '. Kaunsa?', summary: financeSummary(c.finance) }
    }
    if (res && res.customer) { c.finance.customer = { name: res.customer.name, mobile: res.customer.mobile || '', _id: res.customer.id, _resolved: true }; c.finance.customerId = res.customer.id }
    else if (c.finance.customer) c.finance.customer._resolved = true
    return null
  }

  markFinanceExecuted(id) { const c = this.convos.get(id); if (c && c.finance) { c.finance.executed = true; c.finance.confirmed = true } }

  markVehicleExecuted(id) { const c = this.convos.get(id); if (c && c.vehicle) { c.vehicle.executed = true; c.vehicle.confirmed = true } }

  markOrderExecuted(id) { const c = this.convos.get(id); if (c && c.order) { c.order.executed = true; c.order.confirmed = true } }

  async resolveCustomerAmbiguity(c, ctx) {
    if (!c.customer || !c.customer.name || c.customer._resolved) return null
    if (!ctx || !ctx.resolveCustomer) { c.customer._resolved = true; return null }
    const res = await ctx.resolveCustomer(c.customer.name)
    if (res && res.ambiguous && res.ambiguous.length > 1) {
      return { status: 'ambiguous_customer', message: 'Is naam ke do customer mil rahe hain: ' + res.ambiguous.map((x) => x.name).join(', ') + '. Kaunsa?', summary: partialSummary(c) }
    }
    if (res && res.customer) {
      c.customer = { name: res.customer.name, mobile: res.customer.mobile || '', gstin: res.customer.gstin || '', _id: res.customer.id, _resolved: true }; c.customerId = res.customer.id
      if (!c.billType && (res.customer.billType || res.customer.gstin)) c.billType = res.customer.billType || (res.customer.gstin ? 'gst' : 'kaccha')
      if (c.billType === 'gst' && !c.gstin && res.customer.gstin) c.gstin = res.customer.gstin; if (c.customer) c.customer.gstin = c.gstin || res.customer.gstin || ''
    } else { c.customer._resolved = true }
    return null
  }

  async maybeSuggest(c, ctx) {
    if (!ctx || !ctx.getHistory || !c.customerId) return null
    if (c.pendingSuggestion) return null
    const h = c._history || await ctx.getHistory(c.customerId)
    if (!h) return null
    c._history = h
    const missing = computeMissing(c)
    if (!missing.length) return null
    const field = missing[0]
    if (field === 'gstin' && c.billType === 'gst' && h.savedGstin && !c.gstin) { c.gstin = h.savedGstin; if (c.customer) c.customer.gstin = h.savedGstin; return null }
    if (field === 'billType' && !c.noSuggest.has('billType')) {
      const types = (h.recentBillTypes || []).filter(Boolean); const distinct = [...new Set(types)]
      if (types.length && distinct.length === 1) {
        const val = distinct[0]; c.pendingSuggestion = { field: 'billType', value: val, message: 'Pichla bill ' + (val === 'gst' ? 'GST' : 'Non-GST') + ' tha. Is baar bhi ' + (val === 'gst' ? 'GST' : 'Non-GST') + ' rakhu?' }
        return { status: 'suggest', message: c.pendingSuggestion.message, summary: partialSummary(c), field: 'billType', value: val }
      }
    }
    if (field === 'rate' && c.items.length && !c.noSuggest.has('rate')) {
      const cur = c.items.find((it) => !Number(it.rate)); if (!cur) return null
      const rates = (h.recentRates || []).filter((r) => key(r.item) === key(cur.name)); const distinct = [...new Set(rates.map((r) => Number(r.rate)))]
      if (distinct.length === 1) {
        const val = distinct[0]; c.pendingSuggestion = { field: 'rate', value: val, message: 'Pichla ' + cur.name + ' rate ₹' + val + ' per ' + (cur.unit || '') + ' tha. Wahi rakhun?' }
        return { status: 'suggest', message: c.pendingSuggestion.message, summary: partialSummary(c), field: 'rate', value: val }
      }
      if (distinct.length > 1) { return { status: 'needs_info', message: 'Is customer ke liye recent rates: ' + distinct.join(' ₹/') + ' per ' + (cur.unit || '') + '. Kaunsa rakhun?', summary: partialSummary(c), missing: ['rate'] } }
    }
    if (field === 'item' && !c.noSuggest.has('item')) {
      const items = (h.recentItems || []); const distinct = [...new Set(items.map((i) => i.name))]
      if (distinct.length === 1) {
        const val = distinct[0]; const unit = items.find((i) => i.name === val)?.unit || ''; c.pendingSuggestion = { field: 'item', value: val, unit, message: 'Pichli baar ' + val + ' liya tha. Wahi material rakhun?' }
        return { status: 'suggest', message: c.pendingSuggestion.message, summary: partialSummary(c), field: 'item', value: val }
      }
    }
    return null
  }

  async nextStep(c, ctx, reask) {
    let missing = computeMissing(c)
    const confirm = () => { const msg = summaryText(c); return { status: 'needs_confirm', message: msg, summary: msg, renderDraft: renderDraft(c), missing: [] } }
    if (missing.length === 0) {
      if (c.continuousEntry === 'bill') return { status: 'needs_info', message: 'Items bolte jao — "bas" bolna jab ho jaye.', summary: partialSummary(c), missing: [] }
      return confirm()
    }
    // Auto-enter continuous entry is triggered by an explicit opt-in or a second item (see step 4).
    if (!reask) {
      // Suggestions can auto-fill a field (e.g. saved GSTIN); keep re-checking until stable.
      for (let i = 0; i < 5; i++) {
        const sug = await this.maybeSuggest(c, ctx)
        if (sug) return sug
        const m2 = computeMissing(c)
        if (m2.length === 0) {
          if (c.continuousEntry === 'bill') return { status: 'needs_info', message: 'Items bolte jao — "bas" bolna jab ho jaye.', summary: partialSummary(c), missing: [] }
          return confirm()
        }
        if (m2.join() === missing.join()) break
        missing = m2
      }
    }
    const field = missing[0]
    if (c.continuousEntry === 'bill') {
      if (field === 'item') return { status: 'needs_info', message: 'Material ka naam batao — items bolte jao, main add karta jaunga. Jab ho jaye to "bas" bol dena.', summary: partialSummary(c), missing }
      if (field === 'rate') return { status: 'needs_info', message: 'Item add ho gaya. Rate batao — jaise "110".', summary: partialSummary(c), missing }
      if (field === 'quantity') return { status: 'needs_info', message: 'Item add ho gaya. Quantity batao.', summary: partialSummary(c), missing }
    }
    return { status: 'needs_info', message: buildContextualPrompt(field, c, reask), summary: partialSummary(c), missing }
  }

  async processTurn(id, text, parsed, ctx) {
    let c = this.convos.get(id)
    if (!c) { this.convos.set(id, this.fresh(id)); c = this.convos.get(id) }
    c.lastActivity = Date.now()
    const t = normalizeHindiNumbers(normalizeNoisyStt(normalizeDevanagari(String(text || '')))).replace(/\bper\b/gi, 'ke').toLowerCase().trim()
    const dom = domOf(ctx)
    const activeCompanyId = ctx && ctx.company && ctx.company.id ? ctx.company.id : null

    if (c.executed) {
      const startsNew = detectBillIntent(t) || (parsed && ['create_bill', 'greeting', 'help', 'business_qa', 'chat'].includes(parsed.intent)) || !!detectFinanceIntent(t)
      if (!startsNew) return { status: 'none', message: 'Pichla bill ban chuka hai ji. Naya bill banana ho to party aur maal ka naam boliye!' }
      if (parsed && ['greeting', 'help', 'business_qa', 'chat'].includes(parsed.intent)) {
        return { status: 'chat', message: parsed.reply || 'Namaste ji! Bataiye, naya bill banana hai ya kuch aur dekhna hai?' }
      }
      const prevCust = c.lastCustomer || (c.customer && c.customer.name) || ''
      const fresh = this.fresh(id); fresh.id = id; fresh.lastCustomer = prevCust; this.convos.set(id, fresh); c = fresh
    }

    // Conversational greetings, help, and business Q&A (non-destructive to active draft)
    if (parsed && (parsed.intent === 'greeting' || parsed.intent === 'help' || parsed.intent === 'business_qa' || parsed.intent === 'chat')) {
      return { status: 'chat', message: parsed.reply || 'Ji bataiye, main aapki kya madad kar sakti hoon?', summary: partialSummary(c) }
    }

    // AI-assisted undo_item on active bill draft
    if (parsed && parsed.intent === 'undo_item' && c.intent === 'create_bill' && c.items && c.items.length) {
      const removed = c.items.pop()
      return { status: 'needs_info', message: (parsed.spokenReply || `${removed.name} hata diya hai.`) + ' Aage kya karna hai?', summary: partialSummary(c), missing: computeMissing(c) }
    }

    // AI-assisted cancel_action
    if (parsed && parsed.intent === 'cancel_action') {
      this.discard(id)
      return { status: 'none', message: parsed.spokenReply || 'Draft cancel kar diya ji.' }
    }

    // AI-assisted confirm_action
    if (parsed && parsed.intent === 'confirm_action') {
      if (c.intent === 'create_bill' && computeMissing(c).length === 0) {
        return { status: 'execute', message: parsed.spokenReply || 'Bill bana rahi hoon!' }
      }
    }

    // Draft summary query ("abhi tak kya add hua", "draft dikhao")
    if (parsed && parsed.intent === 'summary_query') {
      if (c.intent === 'create_bill' && (c.customer || (c.items && c.items.length))) {
        const missing = computeMissing(c)
        if (!missing.length) return { status: 'needs_confirm', message: summaryText(c), summary: summaryText(c), renderDraft: renderDraft(c), missing: [] }
        return { status: 'needs_info', message: `Abhi tak: ${partialSummary(c)}. Aage ${buildContextualPrompt(missing[0], c, false)}`, summary: partialSummary(c), missing }
      }
      return { status: 'chat', message: 'Abhi koi active bill draft nahi hai ji. Naya bill shuru karne ke liye party aur item boliye.' }
    }

    // AI-assisted add_item to active bill draft
    if (parsed && parsed.intent === 'add_item' && Array.isArray(parsed.items) && parsed.items.length) {
      c.intent = 'create_bill'
      const stockList = (ctx && ctx.stockItems) || []
      const mapped = parsed.items.map((it) => {
        const matched = stockList.find((s) => String(s.name || '').toLowerCase() === String(it.name || '').toLowerCase())
        return {
          name: it.name,
          qty: Number(it.qty) || 0,
          unit: it.unit || (matched && matched.unit) || 'bag',
          rate: Number(it.rate) || 0,
          hsn: it.hsn || (matched && matched.hsn) || '',
          ...(matched && matched.gstRate !== undefined ? { gstRate: Number(matched.gstRate) } : {})
        }
      })
      c.items.push(...mapped)
      return await this.nextStep(c, ctx)
    }

    // AI-assisted update_draft
    if (parsed && parsed.intent === 'update_draft' && c.intent === 'create_bill') {
      if (parsed.customer && parsed.customer.name) {
        c.customer = { ...(c.customer || {}), name: parsed.customer.name, mobile: (c.customer && c.customer.mobile) || '', gstin: c.gstin || (c.customer && c.customer.gstin) || '' }
        c.lastCustomer = parsed.customer.name
        const amb = await this.resolveCustomerAmbiguity(c, ctx); if (amb) return amb
      }
      if (parsed.billType) c.billType = parsed.billType
      if (parsed.gstin) {
        c.gstin = String(parsed.gstin).trim().toUpperCase()
        c.customer = { ...(c.customer || {}), gstin: c.gstin }
      }
      if (parsed.date) c.date = String(parsed.date).trim()
      if (parsed.transport && typeof parsed.transport === 'object') {
        mergeTransport(c, parsed.transport)
      }
      if (parsed.removeItem && c.items.length) {
        const remKey = key(parsed.removeItem)
        const remSize = (String(parsed.removeItem).match(/\b(\d+mm)\b/i) || [])[1]
        c.items = c.items.filter((x) => {
          if (key(x.name).includes(remKey) || remKey.includes(key(x.name))) return false
          const xSize = (String(x.name || '').match(/\b(\d+mm)\b/i) || [])[1]
          if (remSize && xSize && remSize.toLowerCase() === xSize.toLowerCase()) return false
          return true
        })
      }
      const normText = normalizeNoisyStt(normalizeDevanagari(text))
      const updItems = (parsed.items && parsed.items.length) ? parsed.items : (extractItems(normText, dom).length ? extractItems(normText, dom) : extractItems(normText))
      if (updItems.length && c.items.length) {
        for (const m of updItems) {
          const mSize = (String(m.name || '').match(/\b(\d+mm)\b/i) || [])[1]
          const existing = c.items.find((x) => {
            if (key(x.name) === key(m.name)) return true
            const xSize = (String(x.name || '').match(/\b(\d+mm)\b/i) || [])[1]
            return Boolean(mSize && xSize && mSize.toLowerCase() === xSize.toLowerCase())
          })
          if (existing) {
            if (Number(m.qty) > 0) existing.qty = Number(m.qty)
            if (m.unit) existing.unit = m.unit
            if (Number(m.rate) > 0) existing.rate = Number(m.rate)
          } else {
            c.items.push({ name: m.name, qty: Number(m.qty) || 0, unit: m.unit || 'bag', rate: Number(m.rate) || 0, hsn: m.hsn || '' })
          }
        }
      } else {
        if (parsed.rate && c.items.length) c.items[c.items.length - 1].rate = Number(parsed.rate)
        if (parsed.qty && c.items.length) c.items[c.items.length - 1].qty = Number(parsed.qty)
      }
      return await this.nextStep(c, ctx)
    }

    // AI-assisted payment settlement
    if (parsed && parsed.intent === 'payment') {
      if (!c.finance || c.finance.executed) c.finance = financeFresh()
      c.finance.qrRequested = false
      if (Number(parsed.amount) > 0) c.finance.amount = Number(parsed.amount)
      if (parsed.method) c.finance.method = parsed.method
      if (parsed.invoiceNo) c.finance.invoiceRef = parsed.invoiceNo
      if (parsed.invoiceNo && ctx && Array.isArray(ctx.invoices)) {
        const rawNo = String(parsed.invoiceNo).trim()
        const tNum = parseInt(rawNo, 10)
        const inv = ctx.invoices.find((i) => i.status !== 'cancelled' && (String(i.invoiceNo) === rawNo || (!Number.isNaN(tNum) && parseInt(i.invoiceNo, 10) === tNum)))
        if (inv) {
          c.finance.invoiceId = inv.id
          c.finance.invoiceRef = inv.invoiceNo
          if (!c.finance.customer && inv.customerName) {
            c.finance.customer = { name: inv.customerName, _id: inv.customerId || '', _resolved: Boolean(inv.customerId) }
            if (inv.customerId) c.finance.customerId = inv.customerId
          }
          if ((!c.finance.amount || parsed.fullSettlement) && Number(inv.totals?.grandTotal) > 0) {
            const rem = Math.max(0, Number(inv.totals.grandTotal) - Number(inv.paidAmount || 0))
            if (rem > 0) c.finance.amount = rem
          }
        }
      }
      if (parsed.customerName) {
        c.finance.customer = { name: parsed.customerName }
        const amb = await this.resolveFinanceCustomer(c, ctx); if (amb) return amb
      }
      if (parsed.fullSettlement && !c.finance.amount && c.finance.customerId && ctx && typeof ctx.getOutstanding === 'function') {
        const out = await ctx.getOutstanding(c.finance.customerId).catch(() => 0)
        if (out > 0) c.finance.amount = out
      }
      const fmissing = financeMissing(c.finance)
      if (fmissing.length) return { status: 'payment_needs_info', message: askForFinance(fmissing[0]), summary: financeSummary(c.finance), missing: fmissing }
      return { status: 'payment_confirm', message: 'Payment record karun? ' + financeSummary(c.finance), summary: financeSummary(c.finance), renderFinance: { ...c.finance } }
    }

    // Company switch safety: invalidate order draft if company changed
    if (c.order && !c.order.executed && c.order.companyId && activeCompanyId && c.order.companyId !== activeCompanyId) {
      c.order = null
      return { status: 'none', message: 'Company switch ho gaya. Pehle order confirm karne ke liye same company mein bolo.' }
    }

    // Pending suggestion handling (must run before other steps)
    if (c.pendingSuggestion) {
      const s = c.pendingSuggestion
      if (isConfirm(t)) { c.pendingSuggestion = null; this.applySuggestion(c, s); return await this.nextStep(c, ctx) }
      if (isReject(t)) { c.pendingSuggestion = null; c.noSuggest.add(s.field); return await this.nextStep(c, ctx) }
      c.pendingSuggestion = null // user answered something else — clear suggestion and continue
    }

    // V3 NLU Conversational Correction & Negation Layer
    const v3Res = processV3NluTurn(text, c, parsed, ctx)
    if (v3Res && v3Res.handled) {
      if (v3Res.type === 'NO_DRAFT_NEEDS_INFO') {
        return { status: 'needs_info', message: v3Res.message, summary: 'No active bill draft.', missing: ['customer', 'item'] }
      }
      return await this.nextStep(c, ctx)
    }

    // 0) VEHICLE intent ("gaadi add karo", "vehicle number MP20AB1234 capacity 1500 kg")
    const vehIntent = (parsed && parsed.intent === 'vehicle_add') ? 'add' : detectVehicleIntent(t)
    const pendingVeh = c.vehicle && !c.vehicle.executed && (/([A-Za-z]{2}\s?\d{2}\s?[A-Za-z]{1,3}\s?\d{3,4})/.test(text) || /(\d+(?:\.\d+)?)\s*(kg|ton|bag|trolley)\b/i.test(text))
    if (vehIntent || pendingVeh) {
      if (vehIntent === 'query' && !(c.vehicle && c.vehicle.number)) {
        return { status: 'vehicle_query', message: 'Vehicles list khol raha hoon.' }
      }
      if (!c.vehicle || c.vehicle.executed) c.vehicle = vehicleFresh()
      const vehM = String(text).match(/([A-Za-z]{2}\s?\d{2}\s?[A-Za-z]{1,3}\s?\d{3,4})/)
      if (vehM) c.vehicle.number = vehM[1].replace(/\s+/g, '').toUpperCase()
      const capM = String(text).match(/capacity\s*(\d+(?:\.\d+)?)\s*([a-z]+)?/i) || String(text).match(/(\d+(?:\.\d+)?)\s*(kg|ton|bag|trolley)\b/i)
      if (capM) { c.vehicle.capacity = Number(capM[1]) || 0; c.vehicle.unit = (capM[2] || 'kg').toLowerCase() }
      if (!c.vehicle.number) return { status: 'vehicle_needs_info', message: 'Vehicle number batao — jaise "MP20AB1234".', summary: vehicleSummary(c.vehicle) }
      if (!c.vehicle.capacity) return { status: 'vehicle_needs_info', message: 'Vehicle ' + c.vehicle.number + ' add karne ke liye capacity batao — jaise "1500 kg".', summary: vehicleSummary(c.vehicle) }
      return { status: 'vehicle_confirm', message: 'Vehicle ' + c.vehicle.number + ', capacity ' + c.vehicle.capacity + ' ' + c.vehicle.unit + '. Add karun?', summary: vehicleSummary(c.vehicle) }
    }

    // 0.1) ORDER intent — multi-trip commercial billing ("₹10 lakh ka bill, 2-5 July, 3 gaadi, 4 trip/day")
    const pendingOrder = c.order && !c.order.executed && c.order
    const orderBareName = pendingOrder && (!c.order.customer || !c.order.customer.name) && /^[a-z][a-z\s.]{1,24}$/i.test(t) && !/\d/.test(t)
    // Order cancel: "cancel", "rehne do", "mat banao" clears the order draft safely
    if (pendingOrder && isReject(t)) {
      c.order = null
      return { status: 'none', message: 'Order cancel kar diya.' }
    }
    // Order continuation keywords: vehicle numbers (with spaces), capacity units, date words, trip words
    const VEH_REGEX = /([A-Za-z]{2})\s?(\d{2})\s?([A-Za-z]{1,3})\s?(\d{3,4})/i
    const orderContKey = /(lakh|hazaar|rupaye|rupay|rs|trip|gaadi|gadi|july|august|september|october|november|december|january|february|march|april|june|sariya|cement|steel|kg|ton|naam|bill|haathi|truck|vehicle|tareekh|date|se\s|tak\b|capacity|chhota|bada)/i
    const hasVehiclePattern = VEH_REGEX.test(t) && /(gaadi|gadi|vehicle|truck|hai|hain|hoga|chhota|bada|number|se\s)/i.test(text) || VEH_REGEX.test(t) && pendingOrder
    const hasCapacityOnly = !orderContKey.test(t) && /(?:capacity\s*)?(\d+(?:\.\d+)?)\s*(kg|kilo|ton|tonne|quintal|qtl|bag|bori)\b/i.test(t) && pendingOrder && pendingOrder.vehicleNos && pendingOrder.vehicleNos.length
    if (detectOrderIntent(t) || (parsed && parsed.intent === 'order') || (pendingOrder && pendingOrder.value && (orderContKey.test(t) || hasVehiclePattern)) || (pendingOrder && hasCapacityOnly) || orderBareName) {
      if (!c.order || c.order.executed) { c.order = orderFresh(); if (activeCompanyId) c.order.companyId = activeCompanyId }
      if (orderBareName) c.order.customer = { name: cleanName(t) }
      else {
        // Merge AI-detected order fields first (do not overwrite existing fields)
        if (parsed && parsed.intent === 'order') {
          if (!c.order.customer && parsed.customer && parsed.customer.name) c.order.customer = parsed.customer
          if (!c.order.value && parsed.orderValue) c.order.value = Number(parsed.orderValue)
          if (!c.order.product && parsed.orderProduct) { c.order.product = parsed.orderProduct; if (parsed.orderUnit) c.order.unit = parsed.orderUnit }
          if (!c.order.rate && parsed.orderRate) { c.order.rate = Number(parsed.orderRate); if (parsed.orderUnit) c.order.unit = parsed.orderUnit }
          if (!c.order.startDate && parsed.orderDates) {
            const parts = String(parsed.orderDates).split(/\s*to\s*|\s*-\s*/)
            if (parts.length >= 2) { c.order.startDate = String(parts[0]).trim(); c.order.endDate = String(parts[1]).trim() }
          }
          if ((!c.order.vehicleNos || !c.order.vehicleNos.length) && parsed.orderVehicles && parsed.orderVehicles.length) c.order.vehicleNos = parsed.orderVehicles.map((v) => String(v).toUpperCase())
          if (!c.order.vehicles && parsed.orderVehicleCount) c.order.vehicles = Number(parsed.orderVehicleCount)
          if (!c.order.tripsPerDay && parsed.orderTripsPerDay) c.order.tripsPerDay = Number(parsed.orderTripsPerDay)
          if (!c.order.capacity && parsed.orderCapacity) { c.order.capacity = Number(parsed.orderCapacity); if (parsed.orderUnit) c.order.capacityUnit = parsed.orderUnit }
        }
        parseOrderFields(t, c.order, ctx)
      }
      const om = orderMissing(c.order)
      if (om.length) {
        const msg = 'Order ke liye ' + (om[0] === 'customer' ? 'customer ka naam batao.' : om[0] === 'amount' ? 'kitne ka bill? Bolo jaise "10 lakh".' : om[0] === 'product' ? 'kaunsa maal? Jaise "sariya".' : om[0] === 'rate' ? 'rate batao — jaise "58 rupaye kg".' : om[0] === 'date' ? 'date batao — jaise "2 se 5 july" ya "2 se 6 tareekh".' : om[0] === 'vehicles' ? (c.order.vehicles ? 'Gaadiyon ke numbers batao — ' + c.order.vehicles + ' gaadi ke liye, jaise "MP20AB1234, MP20CD5678".' : 'Kitni gaadiyan hain? Bolo jaise "3 gaadi".') : om[0] === 'capacity' ? 'Gaadi ki capacity batao — jaise "1500 kg".' : 'date batao — jaise "2 se 5 july".')
        return { status: 'order_needs_info', message: msg, summary: orderSummary(c.order), missing: om }
      }
      return { status: 'order_confirm', message: 'Order review:\n' + orderSummary(c.order) + '\nBill + trips banau?', summary: orderSummary(c.order) }
    }

    // 0) FINANCE intents (payments, khata, UPI)
    const fin = detectFinanceIntent(t)
    if (fin) {
      if (fin.kind === 'khata') {
        const nm = extractCustomerName(text, customerNames(ctx)) || (c.finance && c.finance.customer && c.finance.customer.name) || ''
        return { status: 'khata_query', customerName: nm }
      }
      if (fin.kind === 'last_payment') {
        const nm = extractCustomerName(text, customerNames(ctx)) || ''
        return { status: 'last_payment_query', customerName: nm }
      }
      if (fin.kind === 'total_paid') {
        const nm = extractCustomerName(text, customerNames(ctx)) || ''
        return { status: 'total_paid_query', customerName: nm }
      }
      if (fin.kind === 'upi_qr') {
        if (!c.finance || c.finance.executed) c.finance = financeFresh()
        const nm = extractCustomerName(text, customerNames(ctx))
        if (nm) { c.finance.customer = { name: nm }; const amb = await this.resolveFinanceCustomer(c, ctx); if (amb) return amb }
        const amt = extractAmount(text)
        if (amt > 0) c.finance.amount = amt
        c.finance.qrRequested = true
        return { status: 'upi_qr', customerName: (c.finance.customer && c.finance.customer.name) || nm || '', amount: amt || 0, summary: financeSummary(c.finance) }
      }
      // record payment
      if (!c.finance || c.finance.executed) c.finance = financeFresh()
      c.finance.qrRequested = false
      const amt = extractAmount(text)
      if (amt > 0) c.finance.amount = amt
      const meth = detectPaymentMethod(text)
      if (meth) c.finance.method = meth
      const invRef = extractInvoiceRef(text)
      if (invRef) c.finance.invoiceRef = invRef
      const nm = extractCustomerName(text, customerNames(ctx))
      if (nm) { c.finance.customer = { name: nm }; const amb = await this.resolveFinanceCustomer(c, ctx); if (amb) return amb }
      const fmissing = financeMissing(c.finance)
      if (fmissing.length) return { status: 'payment_needs_info', message: askForFinance(fmissing[0]), summary: financeSummary(c.finance), missing: fmissing }
      return { status: 'payment_confirm', message: 'Payment record karun? ' + financeSummary(c.finance), summary: financeSummary(c.finance), renderFinance: { ...c.finance } }
    }

    // 0.5) CONTINUOUS ENTRY — bill opt-in handled inside step 4 (preserves same-turn customer/item).
    // 0.5) CONTINUOUS ENTRY — inventory start
    if (!c.continuousEntry && /(inventory|stock)\s*banana hai|items bolta jaunga.*(inventory|stock)|inventory entry|inventory me add/.test(t)) {
      c.continuousEntry = 'inventory'
      c.inventory = c.inventory || { items: [] }
      return { status: 'needs_info', message: 'Inventory items bolte jao — main add karta jaunga. Jab ho jaye to "bas" bol dena.' }
    }

    // 0.6) CONTINUOUS ENTRY — active session commands (finish / cancel / undo / corrections)
    if (c.continuousEntry) {
      if (/^(ho gaya|ho gya|khataam|finish|complete|ho gaya bill|items complete)\b/.test(t) && !(c.inventory && c.inventory.items && c.inventory.items.length)) {
        c.continuousEntry = null
        if (!c.executed && computeMissing(c).length === 0) {
          c.confirmed = true
          c.awaitingConfirm = false
          return { status: 'execute', summary: this.summary(c), message: 'Bill bana raha hoon...' }
        }
        return await this.nextStep(c, ctx)
      }
      if (/^(bas|ho gaya|ho gya|khataam|finish|complete|itna hi|bas itna hi|ho gaya bill|items complete|ab bas|bas kar)\b/.test(t) || ['bas', 'ho gaya', 'ho gya', 'khataam', 'finish', 'itna hi'].includes(t)) {
        c.continuousEntry = null
        if (c.inventory && c.inventory.items && c.inventory.items.length) {
          const sum = inventorySummary(c.inventory)
          return { status: 'inventory_confirm', message: 'Inventory review:\n' + sum + '\nCommit karun?', summary: sum }
        }
        return await this.nextStep(c, ctx)
      }
      if (/^(cancel|rehne do|mat banao|band karo|cancel kar do|bilkul nahi)\b/.test(t)) {
        const fresh = this.fresh(id); fresh.id = id; this.convos.set(id, fresh); c = fresh
        return { status: 'none', message: 'Draft cancel kar diya.' }
      }
      if (/(pichla|pichle|last|ek hat)\s*(item)?\s*(hatao|delete|hatana|nikal|remove|undo|hata do|girao)/i.test(t)) {
        if (c.items && c.items.length) { c.items.pop(); return { status: 'needs_info', message: 'Pichla item hata diya. Items bolte jao — "bas" bolna jab ho jaye.', summary: partialSummary(c) } }
        return { status: 'needs_info', message: 'Koi item nahi hai hatane ko.' }
      }
      const rateM = t.match(/pichle item ka (rate|bhav)\s*(\d+(?:\.\d+)?)/)
      if (rateM && c.items && c.items.length) {
        c.items[c.items.length - 1].rate = Number(rateM[2])
        return { status: 'needs_info', message: 'Pichle item ka rate ' + rateM[2] + ' kar diya. Items bolte jao.', summary: partialSummary(c) }
      }
      const qtyM = t.match(/pichle item ki (qty|quantity|matra)\s*(\d+(?:\.\d+)?)/)
      if (qtyM && c.items && c.items.length) {
        c.items[c.items.length - 1].qty = Number(qtyM[2])
        return { status: 'needs_info', message: 'Pichle item ki quantity ' + qtyM[2] + ' kar di. Items bolte jao.', summary: partialSummary(c) }
      }
      const nameM = t.match(/pichla item (.+?) nahi (.+?) tha/)
      if (nameM && c.items && c.items.length) {
        const words = cleanProductWords(nameM[2].trim().toLowerCase().split(/\s+/))
        const newName = buildItemName(words, dom) || nameM[2].trim()
        c.items[c.items.length - 1].name = newName
        return { status: 'needs_info', message: 'Pichla item ' + newName + ' kar diya. Items bolte jao.', summary: partialSummary(c) }
      }
      // inventory continuous: append extracted items
      if (c.continuousEntry === 'inventory') {
        let extra = extractItems(text, dom)
        if (!extra.length) { const pf = productFirstItems(text, dom); if (pf) extra = pf }
        if (extra.length) {
          c.inventory = c.inventory || { items: [] }
          const rates = collectRates(text)
          const added = extra.map((it, i) => ({ name: it.name, qty: Number(it.qty), unit: it.unit || 'bag', rate: Number(it.rate || rates[i]) || 0 }))
          c.inventory.items.push(...added)
          const last = c.inventory.items[c.inventory.items.length - 1]
          return { status: 'needs_info', message: 'Add ho gaya: ' + last.name + ' ' + last.qty + ' ' + last.unit + '. Items bolte jao — "bas" bolna jab ho jaye.', summary: inventorySummary(c.inventory) }
        }
        return { status: 'needs_info', message: 'Item samajh nahi aaya. Phir bolo — jaise "ACC cement 500 bag".' }
      }
    }

    // 0.65) GENERAL BILL CORRECTIONS & CANCEL (works in BOTH normal and continuous mode)
    if (c.intent === 'create_bill' && !c.executed && !c.continuousEntry) {
      if (/^(cancel|rehne do|mat banao|band karo|cancel kar do|bilkul nahi)\b/.test(t)) {
        const fresh = this.fresh(id); fresh.id = id; this.convos.set(id, fresh); c = fresh
        return { status: 'none', message: 'Draft cancel kar diya.' }
      }
      if (/^(ruk jao|ruko|hold|pause)\b/.test(t)) {
        return { status: 'needs_info', message: 'Theek hai ji, draft yahin ruka hua hai. Aage boliyega jab ready hon.', summary: partialSummary(c), missing: computeMissing(c) }
      }
      if (/(pichla|pichle|last|aakhri|ek hat)\s*(item)?\s*(hatao|delete|hatana|nikal|nikal do|remove|undo|hata do|girao)/i.test(t) && c.items && c.items.length) {
        const removed = c.items.pop()
        return await this.nextStep(c, ctx)
      }
      const custCorr = String(text || '').match(/(?:naam|name|customer|party)\s+.+?\s+(?:nahi|nhi)\s+(.+?)(?:\s+(?:hai|hain|he|kar\s*do|rakh\s*do))?$/i)
      if (custCorr && custCorr[1]) {
        const newCust = stripCustomerWrappers(custCorr[1])
        if (newCust && newCust.length > 1) {
          c.customer = { ...(c.customer || {}), name: /[\u0900-\u097F]/.test(newCust) ? newCust : cleanName(newCust), _resolved: false }
          const amb = await this.resolveCustomerAmbiguity(c, ctx); if (amb) return amb
          return await this.nextStep(c, ctx)
        }
      }
      const qtyUpd = t.match(/\b(?:quantity|qty|matra)\s*(\d+(?:\.\d+)?)\s*(?:kar\s*do|karo|rakh\s*do|set\s*karo)?\b/i)
      if (qtyUpd && c.items && c.items.length) {
        c.items[c.items.length - 1].qty = Number(qtyUpd[1])
        return await this.nextStep(c, ctx)
      }
      const rateUpd = t.match(/\b(?:rate|bhav|kimat)\s*(\d+(?:\.\d+)?)\s*(?:kar\s*do|karo|rakh\s*do|set\s*karo)?\b/i)
      if (rateUpd && c.items && c.items.length) {
        c.items[c.items.length - 1].rate = Number(rateUpd[1])
        return await this.nextStep(c, ctx)
      }
    }

    // 1) Confirmation answer
    if (isConfirm(t)) {
      if (c.order && !c.order.executed && orderMissing(c.order).length === 0) {
        return { status: 'order_execute', message: 'Order + bill + trips bana raha hoon.', summary: orderSummary(c.order) }
      }
      if (c.vehicle && !c.vehicle.executed && c.vehicle.number && c.vehicle.capacity) {
        return { status: 'vehicle_execute', message: 'Vehicle add karta hoon.', summary: vehicleSummary(c.vehicle) }
      }
      if (c.finance && !c.finance.executed) {
        const fmissing = financeMissing(c.finance)
        if (fmissing.length) return { status: 'payment_needs_info', message: askForFinance(fmissing[0]), summary: financeSummary(c.finance) }
        return { status: 'payment_execute', message: 'Payment record karta hoon.', summary: financeSummary(c.finance) }
      }
      // Mid-entry acknowledgment must NOT execute the bill in continuous mode.
      if (c.continuousEntry === 'bill') {
        return { status: 'needs_info', message: 'Items bolte jao — "bas" bolna jab ho jaye.', summary: partialSummary(c) }
      }
      if (c.intent === 'create_bill' && computeMissing(c).length === 0) { return { status: 'execute', message: summaryText(c) } }
      return { status: 'needs_info', message: c.intent === 'create_bill' ? MESSAGES[computeMissing(c)[0]] : 'Kuch nahi bana — pehle batao kya karna hai.' }
    }

    // 2) Bill type answer (if same turn also carries items/customer, set billType and continue to item extraction)
    const bt = detectBillType(t)
    if (bt) {
      c.intent = c.intent || 'create_bill'
      c.billType = bt
      const hasInlineItems = (parsed && parsed.intent === 'create_bill' && parsed.items && parsed.items.length > 0) || extractItems(text).length > 0
      const hasInlineCustomer = Boolean(extractCustomerName(text, customerNames(ctx)))
      if (!hasInlineItems && !hasInlineCustomer) {
        return await this.nextStep(c, ctx)
      }
    }

    // 3) GSTIN answer (if same turn also carries items/customer, set GSTIN and continue extraction)
    const g = detectGstin(text)
    if (g) {
      c.intent = c.intent || 'create_bill'
      c.gstin = g
      c.customer = { ...(c.customer || {}), gstin: g }
      const hasInlineItems = (parsed && parsed.intent === 'create_bill' && parsed.items && parsed.items.length > 0) || extractItems(text).length > 0
      const hasInlineCustomer = Boolean((parsed && parsed.customer && parsed.customer.name) || extractCustomerName(text, customerNames(ctx)))
      if (!hasInlineItems && !hasInlineCustomer) {
        return await this.nextStep(c, ctx)
      }
    }

    // 4) Item/rate extraction for bill turns (skip explicit non-bill commands, unless adding/updating items on active bill)
    const isBillAddPhrase = c.intent === 'create_bill' && !c.executed && parsed && parsed.intent === 'stock_entry' && /\b(isme|aur|bhi|jod|jodo)\b/i.test(t) && !/\b(stock|stok|godown)\b/i.test(t)
    const isBillUpdateItems = c.intent === 'create_bill' && !c.executed && parsed && parsed.intent === 'update_draft'
    if ((c.intent === 'create_bill' || detectBillIntent(t) || (parsed && parsed.intent === 'create_bill') || isBillAddPhrase || isBillUpdateItems) && (!(parsed && NON_BILL_INTENTS.includes(parsed.intent)) || isBillAddPhrase)) {
      if (parsed && parsed.billType && !c.billType) c.billType = parsed.billType
      let extra = []
      if (parsed && ['create_bill', 'update_draft', 'add_item'].includes(parsed.intent) && parsed.items && parsed.items.length) extra = parsed.items
      const normText = normalizeNoisyStt(normalizeDevanagari(text))
      if (!extra.length) extra = extractItems(normText, dom)
      if (!extra.length) extra = extractItems(normText)
      if (!extra.length) { const pf = productFirstItems(text, dom); if (pf) extra = pf }
      if (!extra.length && c.continuousEntry === 'bill') {
        const loose = looseItems(text)
        if (loose.length) extra = loose
        else { const pfl = productFirstItemsLoose(text); if (pfl) extra = pfl }
      }
      if (!extra.length && c.customer && c.customer.name) {
        const bpTok = bareProductToken(text, dom)
        if (bpTok && !String(c.customer.name).toLowerCase().includes(bpTok.toLowerCase())) {
          const bp = bareProductItems(text, dom)
          if (bp) extra = bp
        }
      }
      const transportMerged = (parsed && parsed.transport) ? mergeTransport(c, parsed.transport) : false
      if (extra.length) {
        c.intent = 'create_bill'
        const rates = collectRates(text)
        const stockList = (ctx && ctx.stockItems) || []
        const mapped = extra.map((it, i) => {
          const matched = stockList.find((s) => String(s.name || '').toLowerCase() === String(it.name || '').toLowerCase())
          const gstRate = it.gstRate !== undefined && it.gstRate !== null ? it.gstRate : (matched && matched.gstRate !== undefined && matched.gstRate !== null ? matched.gstRate : undefined)
          return {
            name: it.name,
            qty: Number(it.qty),
            unit: it.unit || 'bag',
            rate: Number(it.rate || rates[i]) || 0,
            hsn: it.hsn || (matched && matched.hsn) || '',
            ...(gstRate !== undefined ? { gstRate: Number(gstRate) } : {})
          }
        })
        if (parsed && Number(parsed.discount) > 0) c.discount = Number(parsed.discount)
        const shouldMerge = c.items && c.items.length > 0 && (isBillUpdateItems || c.items.some((x) => !Number(x.qty) || !Number(x.rate)))
        const shouldAppend = c.continuousEntry === 'bill' || (parsed && parsed.intent === 'add_item') || (c.items && c.items.length > 0 && /\b(isme|aur|bhi|jod|jodo|add)\b/i.test(t))
        if (shouldMerge && !shouldAppend) {
          for (const m of mapped) {
            const mSize = (String(m.name || '').match(/\b(\d+mm)\b/i) || [])[1]
            const existing = c.items.find((x) => {
              if (key(x.name) === key(m.name)) return true
              const xSize = (String(x.name || '').match(/\b(\d+mm)\b/i) || [])[1]
              return Boolean(mSize && xSize && mSize.toLowerCase() === xSize.toLowerCase())
            })
            if (existing) {
              if (Number(m.qty) > 0) existing.qty = Number(m.qty)
              if (m.unit) existing.unit = m.unit
              if (Number(m.rate) > 0) existing.rate = Number(m.rate)
            } else {
              c.items.push(m)
            }
          }
        } else if (shouldAppend) c.items.push(...mapped)
        else c.items = mapped
        // Same-turn explicit continuous opt-in enables continuous mode.
        if (!c.continuousEntry && c.intent === 'create_bill' && OPT_IN.test(t)) c.continuousEntry = 'bill'
        if (parsed && parsed.customer && parsed.customer.name) {
          const known = (ctx.customers || []).find((x) => String(x.name).toLowerCase() === String(parsed.customer.name).toLowerCase())
          const gstin = c.gstin || (known && known.gstin) || (parsed.customerGstin) || ''
          c.customer = { name: parsed.customer.name, mobile: parsed.customer.mobile || (known && known.mobile) || '', gstin }
          if (c.gstin) c.customer.gstin = c.gstin
          if (!c.billType && known && (known.billType || known.gstin)) c.billType = known.billType || (known.gstin ? 'gst' : 'kaccha')
        }
        const amb = await this.resolveCustomerAmbiguity(c, ctx); if (amb) return amb
        return await this.nextStep(c, ctx)
      }
      if (transportMerged) {
        c.intent = c.intent || 'create_bill'
        if ((!c.customer || !c.customer.name) && parsed && parsed.customer && parsed.customer.name) {
          const known = (ctx.customers || []).find((x) => String(x.name).toLowerCase() === String(parsed.customer.name).toLowerCase())
          const gstin = c.gstin || (known && known.gstin) || (parsed.customerGstin) || ''
          c.customer = { name: parsed.customer.name, mobile: parsed.customer.mobile || (known && known.mobile) || '', gstin }
          if (!c.billType && known && (known.billType || known.gstin)) c.billType = known.billType || (known.gstin ? 'gst' : 'kaccha')
        }
        const amb = await this.resolveCustomerAmbiguity(c, ctx); if (amb) return amb
        return await this.nextStep(c, ctx)
      }
      // Continuous opt-in without an extractable item in this turn: preserve customer, enable entry.
      if (!c.continuousEntry && c.intent === 'create_bill' && OPT_IN.test(t)) {
        c.continuousEntry = 'bill'
        if (!c.customer || !c.customer.name) {
          const nm = extractCustomerName(text, customerNames(ctx))
          if (nm) { c.customer = { name: nm, mobile: '', gstin: '' }; const amb = await this.resolveCustomerAmbiguity(c, ctx); if (amb) return amb }
        }
        return { status: 'needs_info', message: 'Items bolte jao — main add karta jaunga. Jab ho jaye to "bas" bol dena.', summary: partialSummary(c) }
      }
    }

    // 5) Bill intent from text
    if (!c.intent && detectBillIntent(t)) {
      c.intent = 'create_bill'; const nm = extractCustomerName(text, customerNames(ctx))
      if (nm) {
        const known = (ctx.customers || []).find((x) => String(x.name).toLowerCase() === String(nm).toLowerCase())
        c.customer = { name: nm, mobile: (known && known.mobile) || '', gstin: (known && known.gstin) || '' }
        if (!c.billType && known && (known.billType || known.gstin)) c.billType = known.billType || (known.gstin ? 'gst' : 'kaccha')
      }
      const amb = await this.resolveCustomerAmbiguity(c, ctx); if (amb) return amb
      return await this.nextStep(c, ctx)
    }

    // 5.5) Parsed customer merge even when no items in this turn
    if (c.intent === 'create_bill' && (!c.customer || !c.customer.name) && parsed && parsed.customer && parsed.customer.name) {
      const known = (ctx.customers || []).find((x) => String(x.name).toLowerCase() === String(parsed.customer.name).toLowerCase())
      c.customer = { name: parsed.customer.name, mobile: parsed.customer.mobile || (known && known.mobile) || '', gstin: c.gstin || (known && known.gstin) || '' }
      if (!c.billType && known && (known.billType || known.gstin)) c.billType = known.billType || (known.gstin ? 'gst' : 'kaccha')
      const amb = await this.resolveCustomerAmbiguity(c, ctx); if (amb) return amb
      return await this.nextStep(c, ctx)
    }

    // 6) Bare / wrapped customer name answer (works even if c.customer = { gstin } is partially set, Latin or Devanagari)
    if (c.intent === 'create_bill' && (!c.customer || !c.customer.name)) {
      const rawStripped = String(text || '')
        .replace(/^(?:customer|client|party)\s+(?:ka|ke|ki)\s+naam\s+(?:hai\s+)?/i, '')
        .replace(/^(?:naam\s+hai|naam)\s+/i, '')
        .replace(/\s+(?:ke\s+naam\s+par|ke\s+naam\s+se|ke\s+naam|ka\s+naam)\s*$/i, '')
        .replace(/\s+(?:hai|hain|he|ho|kar\s+do|rakh\s+do)\s*$/i, '')
        .trim()
      if (/^[\u0900-\u097F][\u0900-\u097F\s.]{1,40}$/.test(rawStripped)) {
        c.customer = { name: rawStripped, mobile: '', gstin: c.gstin || '' }
        const amb = await this.resolveCustomerAmbiguity(c, ctx); if (amb) return amb
        return await this.nextStep(c, ctx)
      }
      const stripped = stripCustomerWrappers(text)
      if (/^[a-z][a-z\s.]{1,50}$/i.test(stripped) && !/\d/.test(stripped) && !isBogusCustomerToken(stripped)) {
        const known = (ctx.customers || []).find((x) => String(x.name).toLowerCase() === stripped.toLowerCase())
        c.customer = { name: (known && known.name) || cleanName(stripped), mobile: (known && known.mobile) || '', gstin: c.gstin || (known && known.gstin) || '' }
        if (!c.billType && known && (known.billType || known.gstin)) c.billType = known.billType || (known.gstin ? 'gst' : 'kaccha')
        const amb = await this.resolveCustomerAmbiguity(c, ctx); if (amb) return amb
        return await this.nextStep(c, ctx)
      }
    }

    // 6b) Bare rate answer
    if (c.intent === 'create_bill' && c.items.length && computeMissing(c)[0] === 'rate' && c.items.some((it) => !Number(it.rate))) {
      const cleaned = String(text).replace(/rupaye|rupees|rs|rupe|per|prati|kilo|kg|rate|ke|ka|ki/ig, ' ').trim()
      if (/^\d+(\.\d+)?$/.test(cleaned)) { c.items = c.items.map((it) => (Number(it.rate) ? it : { ...it, rate: Number(cleaned) })); return await this.nextStep(c, ctx) }
    }

    // 6c) Bare quantity answer ("750 kilo") when quantity is the next missing field
    if (c.intent === 'create_bill' && c.items.length && computeMissing(c)[0] === 'quantity' && c.items.some((it) => !Number(it.qty))) {
      const cleaned = String(text).replace(/kilo|kg|ton|bag|bori|piece|pcs|ke|ka|ki|ho|hai/ig, ' ').trim()
      const m = cleaned.match(/(\d+(?:\.\d+)?)/)
      if (m && /^\d+(\.\d+)?$/.test(cleaned)) {
        const unitM = String(text).match(/\b(kilo|kg|kgg|ton|tonne|bag|bori|bags|piece|pieces|pcs|quintal|qtl|truck)\b/i)
        const unit = unitM ? UNIT_LOOKUP[unitM[1].toLowerCase()] || '' : ''
        c.items = c.items.map((it) => (Number(it.qty) ? it : { ...it, qty: Number(m[1]), unit: unit || it.unit || 'bag' }))
        return await this.nextStep(c, ctx)
      }
    }

    // 7) Intent switch
    if (c.intent === 'create_bill' && !c.executed && parsed && NON_BILL_INTENTS.includes(parsed.intent)) {
      return { status: 'intent_switch', intent: parsed.intent, message: 'Aap ab koi aur command de rahe hain. Bill draft abhi rakha hua hai.' }
    }

    // 8) Unknown within bill draft → re-ask
    if (c.intent === 'create_bill') return await this.nextStep(c, ctx, true)

    return { status: 'none', message: (parsed && parsed.message) || 'Yeh command thodi clear nahi hui ji. Aap bol sakte hain: "Sharma Traders ke naam 50 bag ACC Cement 390 ke bill bana do", "Stock check karo", ya "Sharma ka khata batao".' }
  }
}