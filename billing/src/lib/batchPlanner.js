import { calcBill } from './money.js'
import { gstTypeFor } from './gst.js'
import { canonicalName } from '../db.js'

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

const PARTY_STOPWORDS = new Set([
  'bill', 'bills', 'invoice', 'invoices', 'gst', 'kaccha', 'pakka', 'non-gst', 'nongst',
  'lakh', 'lac', 'hazaar', 'hajar', 'rupaye', 'rupay', 'rs', 'ke', 'ka', 'ki', 'ko',
  'liye', 'naam', 'name', 'se', 'tak', 'to', 'aur', 'and', 'banao', 'bana', 'do',
  'karo', 'kardo', 'gaadi', 'gadi', 'gaadiyan', 'gadiyan', 'vehicle', 'vehicles',
  'truck', 'trucks', 'trip', 'trips', 'alag', 'alag-alag', 'kg', 'kilo', 'ton',
  'bag', 'bags', 'cement', 'steel', 'tmt', 'sariya', 'rate', 'bhav', 'date', 'tareekh',
  'tarikh', 'beech', 'bich', 'mahine', 'din', 'dinank', 'wala', 'wali', 'wale',
  'mujhe', 'please', 'plz', 'bhai', 'garuda', 'par', 'pe', 'mein', 'me',
  'january', 'jan', 'february', 'feb', 'march', 'mar', 'april', 'apr', 'may',
  'june', 'jun', 'july', 'jul', 'august', 'aug', 'september', 'sep', 'sept',
  'october', 'oct', 'november', 'nov', 'december', 'dec'
])

function cleanPartyName(s) {
  const words = String(s || '')
    .replace(/[^a-zA-Z0-9\s.&'-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w && !/^\d+$/.test(w) && !PARTY_STOPWORDS.has(w.toLowerCase()))
  if (!words.length) return ''
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
}

export function detectDeleteInvoiceIntent(text) {
  const t = String(text || '').trim()
  const m = t.match(/(?:bill|invoice)\s*(?:number|no\.?|#)?\s*(\d{1,6})\s*(?:ko\s*)?(?:delete|hata|hatao|mita|mitao|remove|cancel)/i)
    || t.match(/(?:delete|hata|hatao|remove)\s*(?:kar\s*do|karo|de)?\s*(?:bill|invoice)\s*(?:number|no\.?|#)?\s*(\d{1,6})/i)
  if (!m) return null
  const low = t.toLowerCase()
  let billType = null
  if (/\b(kaccha|non-gst|non gst|bina gst)\b/.test(low)) billType = 'kaccha'
  else if (/\b(gst|pakka)\b/.test(low)) billType = 'gst'
  return {
    intent: 'delete_invoice',
    invoiceNo: String(m[1]).padStart(4, '0'),
    rawNo: m[1],
    ...(billType ? { billType } : {})
  }
}

export function detectBatchIntent(text) {
  const t = String(text || '').toLowerCase()
  if (detectDeleteInvoiceIntent(t)) return false
  if (!/\b(bill|bills|invoice|invoices)\b/.test(t) && !/bana\s*do|banao/.test(t)) return false

  const hasPluralBills = /\b(bills|invoices)\b/.test(t)
  const hasAlag = /alag[\s-]+alag|split|batwara|multiple/.test(t)
  const hasMultiPartyCue = /,\s*[a-z]+.*?(?:aur|and|&)\s*[a-z]+\s+(?:ke\s+liye|ke\s+naam|ka|ke|ko)/i.test(t)
    || /\b[a-z]+\s+(?:aur|and|&)\s+[a-z]+\s+(?:ke\s+liye|ke\s+naam)/i.test(t)
  const hasTripsAndRange = /\btrip(?:s)?\b/.test(t) && /(\d{1,2})\s*(?:se|to|tak|-)\s*(\d{1,2})/.test(t)
  const hasBatchAmountAndRange = /\b(lakh|lac)\b/.test(t) && (hasPluralBills || hasAlag || hasMultiPartyCue || hasTripsAndRange)

  return Boolean(hasPluralBills || hasAlag || hasMultiPartyCue || hasTripsAndRange || hasBatchAmountAndRange)
}

export function extractBatchParties(text, knownNames = []) {
  const raw = String(text || '')
  const found = []
  const seen = new Set()
  const add = (name) => {
    const cleaned = cleanPartyName(name)
    if (!cleaned || cleaned.length < 2) return
    const key = cleaned.toLowerCase()
    if (!seen.has(key)) {
      seen.add(key)
      found.push(cleaned)
    }
  }

  // Match known customer names present in text
  const lower = raw.toLowerCase()
  for (const kn of knownNames || []) {
    const k = String(kn || '').trim()
    if (k.length >= 2 && lower.includes(k.toLowerCase())) {
      add(k)
    }
  }

  // Extract list before "ke liye" / "ke naam" / "ke X lakh" / "ke GST"
  // Also strip leading date range or "bana do" prefix so "5 lakh ke bills bana do Sharma, Verma aur Gupta ke liye" works
  const stripped = raw
    .replace(/^.*?\bbana\s*(?:do|o)\b\s*/i, '')
    .replace(/^\d{1,2}\s*(?:se|to|tak|-)\s*\d{1,2}\s*[a-z]*\s*(?:ke\s+beech\s+|mein\s+)?/i, '')
  const listMatch = stripped.match(/^(.*?)\s+(?:ke\s+liye|ke\s+naam|ke\s+\d|ka\s+\d|ke\s+gst|ke\s+kaccha)/i)
    || raw.match(/^(.*?)\s+(?:ke\s+liye|ke\s+naam|ke\s+\d|ka\s+\d|ke\s+gst|ke\s+kaccha)/i)
  if (listMatch) {
    const segment = listMatch[1]
      .replace(/^(?:mujhe|please|plz|bhai|garuda)\s+/i, '')
      .replace(/^\d{1,2}\s*(?:se|to|tak|-)\s*\d{1,2}\s*[a-z]*\s*(?:ke\s+beech\s+|mein\s+)?/i, '')
    const parts = segment.split(/\s*(?:,|\baur\b|\band\b|&)\s*/i)
    for (const p of parts) {
      add(p)
    }
  }

  return found
}

export function parseDateRangeFromText(text) {
  const raw = String(text || '')
  const year = new Date().getFullYear()
  const m = raw.match(/(\d{1,2})\s*(?:se|to|tak|-)\s*(\d{1,2})\s*(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)/i)
  if (m) {
    const month = MONTHS[m[3].toLowerCase()] || (new Date().getMonth() + 1)
    const d1 = Math.max(1, Math.min(31, Number(m[1])))
    const d2 = Math.max(d1, Math.min(31, Number(m[2])))
    return {
      startDate: `${year}-${String(month).padStart(2, '0')}-${String(d1).padStart(2, '0')}`,
      endDate: `${year}-${String(month).padStart(2, '0')}-${String(d2).padStart(2, '0')}`
    }
  }
  const bare = raw.match(/(\d{1,2})\s*(?:se|to|tak|-)\s*(\d{1,2})\s*(?:tareekh|tarikh|date)/i)
  if (bare) {
    const month = new Date().getMonth() + 1
    const d1 = Math.max(1, Math.min(31, Number(bare[1])))
    const d2 = Math.max(d1, Math.min(31, Number(bare[2])))
    return {
      startDate: `${year}-${String(month).padStart(2, '0')}-${String(d1).padStart(2, '0')}`,
      endDate: `${year}-${String(month).padStart(2, '0')}-${String(d2).padStart(2, '0')}`
    }
  }
  const single = raw.match(/(\d{1,2})\s*(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)/i)
  if (single) {
    const month = MONTHS[single[2].toLowerCase()] || (new Date().getMonth() + 1)
    const d1 = Math.max(1, Math.min(31, Number(single[1])))
    const ds = `${year}-${String(month).padStart(2, '0')}-${String(d1).padStart(2, '0')}`
    return { startDate: ds, endDate: ds }
  }
  const end = new Date()
  const start = new Date(end)
  start.setDate(end.getDate() - 6)
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10)
  }
}

export function parseBatchCommand(text, knownNames = [], stockItems = []) {
  const raw = String(text || '')
  const t = raw.toLowerCase()

  const parties = extractBatchParties(raw, knownNames)

  // Amount extraction
  let targetAmount = 0
  const amtRe = /(\d+(?:\.\d+)?)\s*(lakh|lac|hazaar|hajar|k)\b/gi
  let am
  while ((am = amtRe.exec(raw)) !== null) {
    let val = parseFloat(am[1])
    const mult = am[2].toLowerCase()
    if (mult === 'lakh' || mult === 'lac') val *= 100000
    else val *= 1000
    if (val > targetAmount) targetAmount = val
  }
  if (!targetAmount) {
    const plainAmt = raw.match(/₹\s*(\d[\d,]{3,})/)
    if (plainAmt) targetAmount = Number(plainAmt[1].replace(/,/g, '')) || 0
  }

  // Bill type
  let billType = 'gst'
  if (/\b(kaccha|non-gst|non gst|bina gst|without gst)\b/i.test(t)) billType = 'kaccha'
  else if (/\b(gst|pakka)\b/i.test(t)) billType = 'gst'

  // Date range
  const { startDate, endDate } = parseDateRangeFromText(raw)

  // Vehicle count & numbers
  const vehCountM = raw.match(/(\d+)\s*(?:gaadiyan|gadiyan|gaadi|gadi|vehicles?|trucks?)/i)
  const vehicleCount = vehCountM ? Math.max(1, Number(vehCountM[1])) : 0
  const vehicleNos = [...raw.matchAll(/([A-Za-z]{2})\s?(\d{2})\s?([A-Za-z]{1,3})\s?(\d{3,4})/gi)]
    .map((m) => (m[1] + m[2] + m[3] + m[4]).toUpperCase())

  // Invoice count if explicitly specified
  const invCountM = raw.match(/(\d+)\s*(?:bills|invoices)\b/i)
  const invoiceCount = invCountM ? Math.max(1, Math.min(50, Number(invCountM[1]))) : 0

  // Product & rate
  let product = ''
  let unit = ''
  for (const it of stockItems || []) {
    if (it.name && t.includes(it.name.toLowerCase())) {
      product = it.name
      unit = it.unit || 'kg'
      break
    }
  }
  if (!product) {
    if (/cement|simant|sement/i.test(t)) { product = 'Cement'; unit = 'bag' }
    else if (/sariya|tmt|steel|loha/i.test(t)) { product = 'TMT Steel'; unit = 'kg' }
  }
  if (!unit) {
    if (/\bbag|bori\b/i.test(t)) unit = 'bag'
    else if (/\bton|tonne\b/i.test(t)) unit = 'ton'
    else if (/\bkg|kilo\b/i.test(t)) unit = 'kg'
  }

  const rateM = raw.match(/(?:rate|bhav|@)\s*(\d+(?:\.\d+)?)/i) || raw.match(/(\d+(?:\.\d+)?)\s*(?:ke\s*rate|ke\s*bhav|rupaye\s*(?:per|prati)?\s*(?:kg|kilo|bag|ton))/i)
  const rate = rateM ? Number(rateM[1]) : 0

  return {
    intent: 'batch_invoices',
    parties,
    targetAmount: targetAmount || 500000,
    billType,
    startDate,
    endDate,
    vehicleCount,
    vehicleNos,
    invoiceCount,
    product,
    rate,
    unit
  }
}

function enumerateDates(startDate, endDate) {
  const out = []
  const s = new Date(startDate + 'T00:00:00Z')
  const e = new Date(endDate + 'T00:00:00Z')
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime()) || e < s) {
    return [new Date().toISOString().slice(0, 10)]
  }
  for (let d = new Date(s); d <= e && out.length < 60; d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(d.toISOString().slice(0, 10))
  }
  return out.length ? out : [startDate]
}

function vehicleCapacityInUnit(vehicle, itemUnit, bagWeight = 50) {
  const rawCap = Number(vehicle && vehicle.capacity) || 0
  const vUnit = String((vehicle && vehicle.unit) || 'kg').toLowerCase()
  const capKg = rawCap > 0
    ? (vUnit === 'ton' || vUnit === 'tonne' ? rawCap * 1000 : vUnit === 'quintal' || vUnit === 'qtl' ? rawCap * 100 : vUnit === 'bag' ? rawCap * bagWeight : rawCap)
    : 10000 // default 10 ton if vehicle capacity not set

  const u = String(itemUnit || 'kg').toLowerCase()
  if (u === 'bag') return Math.max(1, Math.floor(capKg / (bagWeight || 50)))
  if (u === 'ton' || u === 'tonne') return Math.max(1, Math.round((capKg / 1000) * 100) / 100)
  if (u === 'quintal' || u === 'qtl') return Math.max(1, Math.round((capKg / 100) * 100) / 100)
  return Math.max(1, Math.floor(capKg))
}

export function computeBatchStockWarnings(invoices, stockItems = []) {
  const requiredByItem = new Map()
  for (const inv of invoices || []) {
    for (const it of inv.items || []) {
      const k = canonicalName(it.name)
      const prev = requiredByItem.get(k) || { name: it.name, qty: 0, unit: it.unit || 'kg' }
      prev.qty += Number(it.qty || 0)
      requiredByItem.set(k, prev)
    }
  }
  const warnings = []
  for (const [k, req] of requiredByItem.entries()) {
    const match = (stockItems || []).find((s) => canonicalName(s.name) === k || canonicalName(s.name).includes(k) || k.includes(canonicalName(s.name)))
    const available = match ? Number(match.qty || 0) : 0
    if (req.qty > available) {
      warnings.push({
        itemName: match ? match.name : req.name,
        requiredQty: Math.round(req.qty * 100) / 100,
        availableQty: available,
        unit: match ? (match.unit || req.unit) : req.unit,
        shortage: Math.round((req.qty - available) * 100) / 100
      })
    }
  }
  return warnings
}

export function recalculateBatchDraft(batchDraft, company = {}, stockItems = []) {
  const gstRate = Number(company?.gstRate ?? 18) || 18
  let grandTotal = 0
  const updatedInvoices = (batchDraft.invoices || []).map((inv, idx) => {
    const billType = inv.billType || batchDraft.billType || 'gst'
    const totals = calcBill(inv.items, {
      gstRate,
      discount: 0,
      transport: inv.transport || { vehicleNo: inv.vehicleNo || '' },
      billType,
      mode: inv.gstMode || 'intra'
    })
    grandTotal += Number(totals.grandTotal || 0)
    return {
      ...inv,
      index: idx + 1,
      totals
    }
  })
  return {
    ...batchDraft,
    invoices: updatedInvoices,
    grandTotal: Math.round(grandTotal * 100) / 100,
    stockWarnings: computeBatchStockWarnings(updatedInvoices, stockItems)
  }
}

export function planBatchInvoices(spec, { vehicles = [], items = [], company = {}, customers = [] } = {}) {
  const cleanParties = (spec.parties || []).map((p) => String(p || '').trim()).filter(Boolean)
  const parties = cleanParties.length ? cleanParties : ['Walk-in Party']
  const billType = spec.billType === 'kaccha' ? 'kaccha' : 'gst'
  const gstRate = Number(company?.gstRate ?? 18) || 18
  const targetAmount = Number(spec.targetAmount) > 0 ? Number(spec.targetAmount) : 500000
  const dates = enumerateDates(spec.startDate, spec.endDate)

  // Resolve product & rate
  const matchedItem = spec.product
    ? (items || []).find((it) => canonicalName(it.name) === canonicalName(spec.product) || canonicalName(it.name).includes(canonicalName(spec.product)))
    : (items || [])[0]
  const itemName = (matchedItem && matchedItem.name) || spec.product || 'TMT Steel'
  const itemUnit = spec.unit || (matchedItem && matchedItem.unit) || (/cement/i.test(itemName) ? 'bag' : 'kg')
  const rate = Number(spec.rate) || Number(matchedItem && matchedItem.rate) || (/cement/i.test(itemName) ? 390 : 58)
  const hsn = (matchedItem && matchedItem.hsn) || (/cement/i.test(itemName) ? '2523' : '7214')
  const bagWeight = Number(matchedItem && matchedItem.bagWeight) || 50

  // Resolve vehicle pool
  const activeVehicles = (vehicles || []).filter((v) => v.active !== false)
  let pool = []
  if (spec.vehicleNos && spec.vehicleNos.length) {
    pool = spec.vehicleNos.map((no) => activeVehicles.find((v) => v.number === no) || { number: no, capacity: 10000, unit: 'kg' })
  } else if (activeVehicles.length) {
    const desired = spec.vehicleCount > 0 ? spec.vehicleCount : activeVehicles.length
    for (let i = 0; i < desired; i++) {
      if (i < activeVehicles.length) pool.push(activeVehicles[i])
      else pool.push({ number: `TRUCK-${i + 1}`, capacity: activeVehicles[0].capacity || 10000, unit: activeVehicles[0].unit || 'kg' })
    }
  } else {
    const desired = spec.vehicleCount > 0 ? spec.vehicleCount : 3
    for (let i = 0; i < desired; i++) {
      pool.push({ number: `MP20TR000${i + 1}`, capacity: 10000, unit: 'kg' })
    }
  }

  // Determine invoice count (10-20 realistic range by default)
  let count = Number(spec.invoiceCount) || 0
  if (count <= 0) {
    count = Math.min(20, Math.max(10, parties.length * 4 + (dates.length >= 7 ? 2 : 0)))
  }

  // Varied weights so quantities/amounts look human-like, not identical
  const weightPattern = [0.82, 1.14, 0.93, 1.21, 0.88, 1.07, 0.78, 1.19, 0.96, 1.09, 0.85, 1.16, 0.91, 1.12, 0.87, 1.05, 0.95, 1.18, 0.84, 1.06]
  const weights = Array.from({ length: count }, (_, i) => weightPattern[i % weightPattern.length])
  const weightSum = weights.reduce((s, w) => s + w, 0)

  const taxMult = billType === 'gst' ? (1 + gstRate / 100) : 1
  const invoices = []
  let runningGrand = 0

  for (let i = 0; i < count; i++) {
    const partyName = parties[i % parties.length]
    const cust = (customers || []).find((c) => c.name.toLowerCase() === partyName.toLowerCase()) || null
    const gstMode = cust ? gstTypeFor(company?.gstin, cust.gstin) : 'intra'
    const date = dates[Math.floor((i * dates.length) / count)]
    const vehicle = pool[i % pool.length]
    const maxCap = vehicleCapacityInUnit(vehicle, itemUnit, bagWeight)

    const isLast = i === count - 1
    const targetShare = isLast
      ? Math.max(rate * taxMult, targetAmount - runningGrand)
      : targetAmount * (weights[i] / weightSum)

    let qty = Math.max(1, Math.round(targetShare / (rate * taxMult)))
    const trips = Math.max(1, Math.ceil(qty / maxCap))

    const lineItems = [{ name: itemName, qty, unit: itemUnit, rate, hsn }]
    const transport = { vehicleNo: vehicle.number, driverName: '', driverMobile: '', site: '', freight: 0, loading: 0, unloading: 0 }
    const totals = calcBill(lineItems, { gstRate, discount: 0, transport, billType, mode: gstMode })
    runningGrand += Number(totals.grandTotal || 0)

    invoices.push({
      tempId: `batch-inv-${i + 1}`,
      index: i + 1,
      customerName: cust ? cust.name : partyName,
      customerId: cust ? cust.id : null,
      customerGstin: (cust && cust.gstin) || '',
      billType,
      gstMode,
      date,
      vehicleNo: vehicle.number,
      vehicleCapacity: maxCap,
      trips,
      items: lineItems,
      transport,
      totals
    })
  }

  return recalculateBatchDraft({
    id: 'batch-' + Date.now(),
    parties,
    targetAmount,
    billType,
    startDate: dates[0],
    endDate: dates[dates.length - 1],
    invoices
  }, company, items)
}

export function applyBatchEditCommand(batchDraft, text, { company = {}, items = [] } = {}) {
  if (!batchDraft || !batchDraft.invoices) return { updated: false }
  const raw = String(text || '').trim()
  const t = raw.toLowerCase()

  // 1. Delete by bill index: "bill 3 delete kar do", "bill 3 hata do"
  const delIdxM = t.match(/(?:bill|invoice)\s*(?:#|number|no\.?)?\s*(\d+)\s*(?:ko\s*)?(?:delete|hata|hatao|remove|cancel)/i)
    || t.match(/(?:delete|hata|hatao|remove)\s*(?:bill|invoice)\s*(?:#|number|no\.?)?\s*(\d+)/i)
  if (delIdxM) {
    const idx = Number(delIdxM[1])
    const filtered = batchDraft.invoices.filter((inv) => inv.index !== idx)
    if (filtered.length === batchDraft.invoices.length) {
      return { updated: true, batchDraft, message: `Bill #${idx} batch mein nahi mila.` }
    }
    const next = recalculateBatchDraft({ ...batchDraft, invoices: filtered }, company, items)
    return { updated: true, batchDraft: next, message: `Bill #${idx} batch se hata diya. Ab ${next.invoices.length} bills bache hain.` }
  }

  // 2. Delete by party name: "Verma wala hata do"
  if (/(?:hata|hatao|delete|remove)/i.test(t)) {
    const matchingParty = (batchDraft.parties || []).find((p) => t.includes(p.toLowerCase()))
      || batchDraft.invoices.find((inv) => t.includes(inv.customerName.toLowerCase()))?.customerName
    if (matchingParty) {
      const filtered = batchDraft.invoices.filter((inv) => inv.customerName.toLowerCase() !== matchingParty.toLowerCase())
      if (filtered.length < batchDraft.invoices.length) {
        const next = recalculateBatchDraft({ ...batchDraft, invoices: filtered }, company, items)
        return { updated: true, batchDraft: next, message: `${matchingParty} ke bills hata diye. Ab ${next.invoices.length} bills bache hain.` }
      }
    }
  }

  // 3. Edit date of bill #k: "bill 3 ki date 6 Dec kar do" or "bill 3 ko 6 Dec kar do"
  const dateEditM = raw.match(/(?:bill|invoice)\s*(?:#|number|no\.?)?\s*(\d+).*?(?:\bdate\b\s*(?:ko\s*)?|\bko\s+)(\d{1,2})\s*(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)/i)
    || raw.match(/(?:bill|invoice)\s*(?:#|number|no\.?)?\s*(\d+).*?(\d{4}-\d{2}-\d{2})/i)
  if (dateEditM) {
    const idx = Number(dateEditM[1])
    let newDate = ''
    if (dateEditM[3]) {
      const year = new Date().getFullYear()
      const month = MONTHS[dateEditM[3].toLowerCase()] || 1
      newDate = `${year}-${String(month).padStart(2, '0')}-${String(Number(dateEditM[2])).padStart(2, '0')}`
    } else {
      newDate = dateEditM[2]
    }
    const invoices = batchDraft.invoices.map((inv) => inv.index === idx ? { ...inv, date: newDate } : inv)
    const next = recalculateBatchDraft({ ...batchDraft, invoices }, company, items)
    return { updated: true, batchDraft: next, message: `Bill #${idx} ki date ${newDate} kar di.` }
  }

  // 4. Edit qty of bill #k: "bill 2 ki qty 800 kar do" or "bill 2 mein 800 kg kar do"
  const qtyEditM = raw.match(/(?:bill|invoice)\s*(?:#|number|no\.?)?\s*(\d+).*?(?:qty|quantity)\s*(?:ko\s*)?(\d+(?:\.\d+)?)/i)
    || raw.match(/(?:bill|invoice)\s*(?:#|number|no\.?)?\s*(\d+).*?(\d+(?:\.\d+)?)\s*(?:kg|kilo|bag|bags|bori|ton|tonne|quintal|qtl)\b/i)
  if (qtyEditM) {
    const idx = Number(qtyEditM[1])
    const newQty = Number(qtyEditM[2])
    if (newQty > 0) {
      const invoices = batchDraft.invoices.map((inv) => {
        if (inv.index !== idx) return inv
        const updatedItems = inv.items.map((it, i) => i === 0 ? { ...it, qty: newQty } : it)
        const maxCap = inv.vehicleCapacity || 10000
        return { ...inv, items: updatedItems, trips: Math.max(1, Math.ceil(newQty / maxCap)) }
      })
      const next = recalculateBatchDraft({ ...batchDraft, invoices }, company, items)
      return { updated: true, batchDraft: next, message: `Bill #${idx} ki quantity ${newQty} kar di.` }
    }
  }

  // 5. Edit rate of bill #k: "bill 2 ka rate 62 kar do"
  const rateEditM = raw.match(/(?:bill|invoice)\s*(?:#|number|no\.?)?\s*(\d+).*?(?:rate|bhav)\s*(?:ko\s*)?(\d+(?:\.\d+)?)/i)
  if (rateEditM) {
    const idx = Number(rateEditM[1])
    const newRate = Number(rateEditM[2])
    if (newRate > 0) {
      const invoices = batchDraft.invoices.map((inv) => {
        if (inv.index !== idx) return inv
        const updatedItems = inv.items.map((it, i) => i === 0 ? { ...it, rate: newRate } : it)
        return { ...inv, items: updatedItems }
      })
      const next = recalculateBatchDraft({ ...batchDraft, invoices }, company, items)
      return { updated: true, batchDraft: next, message: `Bill #${idx} ka rate ₹${newRate} kar diya.` }
    }
  }

  return { updated: false }
}
