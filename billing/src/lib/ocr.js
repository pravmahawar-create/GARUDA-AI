import { getBillingAuthHeaders } from './sync.js'

const GSTIN_RE = /\b[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/g
const VEHICLE_RE = /\b[A-Z]{2}\s?\d{2}\s?[A-Z]{1,3}\s?\d{3,4}\b/i
const MOBILE_RE = /\b(?:\+?91[\s-]?)?([6-9]\d{9})\b/

const UNIT_MAP = {
  bag: 'bag', bags: 'bag', bori: 'bag',
  kg: 'kg', kgs: 'kg', kilo: 'kg',
  quintal: 'quintal', qtl: 'quintal',
  ton: 'ton', tons: 'ton', tonne: 'ton', mt: 'ton',
  pc: 'piece', pcs: 'piece', piece: 'piece', pieces: 'piece', nos: 'piece', no: 'piece',
  truck: 'truck', job: 'job'
}

function normalizeDate(raw) {
  if (!raw) return ''
  const s = String(raw).trim()
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/)
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/)
  if (m) {
    const yr = m[3].length === 2 ? '20' + m[3] : m[3]
    return `${yr}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  }
  return ''
}

function parseNumber(s) {
  if (s === undefined || s === null) return 0
  const cleaned = String(s).replace(/[,₹\s]/g, '')
  const n = Number(cleaned)
  return Number.isFinite(n) ? n : 0
}

export function parseInvoiceText(rawText) {
  const text = String(rawText || '').replace(/\r/g, '')
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)

  // 1. GSTINs
  const gstins = [...new Set(text.toUpperCase().match(GSTIN_RE) || [])]
  const sellerGstin = gstins[0] || ''
  const customerGstin = gstins[1] || ''

  // 2. Invoice No
  let invoiceNo = ''
  const invMatch = text.match(/(?:inv(?:oice)?[ \t]*(?:no\.?|#|number)|bill[ \t]*(?:no\.?|#|number))[ \t]*[:\-]?[ \t]*([A-Z0-9\/\-]{2,24})/i) ||
    text.match(/(?:inv(?:oice)?|bill)[ \t]*[:\-][ \t]*([A-Z0-9\/\-]{2,24})/i)
  if (invMatch) invoiceNo = invMatch[1].trim()

  // 3. Date
  let date = ''
  const dateLabelMatch = text.match(/(?:date|dated|dt)\s*[:\-]?\s*(\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4})/i)
  if (dateLabelMatch) date = normalizeDate(dateLabelMatch[1])
  if (!date) {
    const anyDate = text.match(/\b(\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4})\b/)
    if (anyDate) date = normalizeDate(anyDate[1])
  }

  // 4. Mobile
  const mobMatch = text.match(MOBILE_RE)
  const mobile = mobMatch ? mobMatch[1] : ''

  // 5. Party / Business Name
  let partyName = ''
  const partyMatch = text.match(/(?:party|customer|buyer|bill\s*to|sold\s*by|supplier|vendor|m\/s\.?)\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9\s.&'\-]{2,45})/i)
  if (partyMatch) {
    partyName = partyMatch[1].split(/\n|gstin|mob|ph|date/i)[0].trim()
  }
  if (!partyName && lines.length > 0) {
    const firstNonNoise = lines.find((l) => l.length >= 3 && !/^(tax\s+invoice|invoice|bill|estimate|gstin|date)/i.test(l) && !/^\d+$/.test(l))
    if (firstNonNoise) partyName = firstNonNoise.slice(0, 50)
  }

  // 6. Line Items
  const items = []
  const unitKeys = Object.keys(UNIT_MAP).join('|')
  // Pattern A: "<name> <qty> <unit> [@/x] <rate> [=] <amount>"
  const itemRe = new RegExp(
    `^([A-Za-z0-9][A-Za-z0-9\\s\\-./()]{1,42}?)\\s+(\\d+(?:\\.\\d+)?)\\s*(${unitKeys})\\b(?:\\s*(?:@|x|\\*|rate)?\\s*₹?\\s*([\\d,]+(?:\\.\\d+)?))?(?:\\s*(?:=|₹)?\\s*([\\d,]+(?:\\.\\d+)?))?`,
    'i'
  )
  // Pattern B: "<name> | <hsn?> | <qty> | <rate> | <amount>" (tabular without explicit unit)
  const tabRe = /^([A-Za-z][A-Za-z0-9\s\-./()]{2,38}?)\s+(\d{4,8})?\s*(\d+(?:\.\d+)?)\s+(?:₹\s*)?([\d,]+(?:\.\d+)?)\s+(?:₹\s*)?([\d,]+(?:\.\d+)?)$/

  for (const line of lines) {
    if (/^(total|sub\s*total|subtotal|grand\s*total|cgst|sgst|igst|tax|discount|round\s*off|gstin|invoice|bill\s*no|date|amount\s*in\s*words|bank|upi)/i.test(line)) {
      continue
    }
    const m = line.match(itemRe)
    if (m) {
      const name = m[1].replace(/^\d+[\).\s]+/, '').trim()
      const qty = parseNumber(m[2])
      const unit = UNIT_MAP[m[3].toLowerCase()] || 'bag'
      const rate = parseNumber(m[4])
      const amt = parseNumber(m[5]) || (qty && rate ? Math.round(qty * rate * 100) / 100 : 0)
      if (name && qty > 0 && !/^(total|gst|tax)$/i.test(name)) {
        const gstMatch = line.match(/(\d{1,2})\s*%/)
        const gstRate = gstMatch ? Number(gstMatch[1]) : undefined
        const hsnMatch = line.match(/\b(\d{4,8})\b/)
        items.push({
          name,
          qty,
          unit,
          rate: rate || (amt && qty ? Math.round((amt / qty) * 100) / 100 : 0),
          amount: amt,
          hsn: hsnMatch ? hsnMatch[1] : '',
          gstRate
        })
        continue
      }
    }
    const tm = line.match(tabRe)
    if (tm) {
      const name = tm[1].replace(/^\d+[\).\s]+/, '').trim()
      const hsn = tm[2] || ''
      const qty = parseNumber(tm[3])
      const rate = parseNumber(tm[4])
      const amt = parseNumber(tm[5])
      if (name && qty > 0 && rate > 0 && Math.abs(qty * rate - amt) <= Math.max(5, amt * 0.35)) {
        items.push({ name, qty, unit: 'bag', rate, amount: amt, hsn })
      }
    }
  }

  // 7. Taxes & Grand Total
  const cgstM = text.match(/cgst[^\d\n]{0,16}([\d,]+(?:\.\d+)?)/i)
  const sgstM = text.match(/sgst[^\d\n]{0,16}([\d,]+(?:\.\d+)?)/i)
  const igstM = text.match(/igst[^\d\n]{0,16}([\d,]+(?:\.\d+)?)/i)
  const discM = text.match(/discount[^\d\n]{0,16}([\d,]+(?:\.\d+)?)/i)
  const totalM = text.match(/(?:grand\s*total|net\s*amount|total\s*amount|payable|total)\s*[:\-₹\s]*([\d,]+(?:\.\d+)?)/i)

  const cgst = cgstM ? parseNumber(cgstM[1]) : 0
  const sgst = sgstM ? parseNumber(sgstM[1]) : 0
  const igst = igstM ? parseNumber(igstM[1]) : 0
  const discount = discM ? parseNumber(discM[1]) : 0
  const itemsSum = items.reduce((s, it) => s + (Number(it.amount) || Number(it.qty) * Number(it.rate) || 0), 0)
  const grandTotal = totalM ? parseNumber(totalM[1]) : Math.round((itemsSum + cgst + sgst + igst - discount) * 100) / 100

  // 8. Transport
  const vehM = text.match(VEHICLE_RE)
  const vehicleNo = vehM ? vehM[0].replace(/\s+/g, '').toUpperCase() : ''
  const lrM = text.match(/(?:lr|challan)\s*(?:no\.?|#)?\s*[:\-]?\s*([A-Z0-9\/\-]{2,20})/i)
  const freightM = text.match(/(?:freight|bhada)\s*[:\-₹\s]*([\d,]+(?:\.\d+)?)/i)

  // Confidence score
  let hits = 0
  if (partyName) hits++
  if (invoiceNo) hits++
  if (date) hits++
  if (items.length > 0) hits += 2
  if (grandTotal > 0) hits++
  if (gstins.length > 0) hits++
  const confidence = Math.min(0.95, Math.round((hits / 7) * 100) / 100)

  return {
    confidence,
    rawText: text,
    businesses: partyName || gstins[0] ? [{ name: partyName, gstin: customerGstin || sellerGstin, address: '', mobile }] : [],
    invoice: {
      invoiceNo,
      date: date || new Date().toISOString().slice(0, 10),
      sellerGstin,
      customerName: partyName,
      customerGstin
    },
    items,
    tax: { cgst, sgst, igst, discount, grandTotal },
    transport: {
      vehicleNo,
      driverName: '',
      driverMobile: '',
      site: '',
      lrNo: lrM ? lrM[1].trim() : '',
      freight: freightM ? parseNumber(freightM[1]) : 0
    }
  }
}

export async function runOfflineOcr(imageSource, onProgress) {
  const { createWorker } = await import('tesseract.js')
  const hasOrigin = typeof window !== 'undefined' && window.location && window.location.origin && window.location.origin !== 'null'
  const baseTess = hasOrigin ? './tessdata' : undefined
  const workerOpts = {
    logger: (m) => {
      if (m && m.status === 'recognizing text' && typeof onProgress === 'function') {
        onProgress(Math.round((m.progress || 0) * 100))
      }
    }
  }
  if (baseTess) {
    workerOpts.workerPath = baseTess + '/worker.min.js'
    workerOpts.corePath = baseTess
    workerOpts.langPath = baseTess
  }
  const worker = await createWorker('eng', 1, workerOpts)
  try {
    const ret = await worker.recognize(imageSource)
    const text = ret?.data?.text || ''
    return parseInvoiceText(text)
  } finally {
    await worker.terminate().catch(() => {})
  }
}

export async function processBillImage({ file, dataUrl, base64, mimeType, kind = 'invoice', apiBase = '', onProgress }) {
  const isPdf = String(mimeType || '').includes('pdf')
  const online = typeof navigator === 'undefined' ? false : navigator.onLine !== false

  if (apiBase && online && base64) {
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15000)
      const headers = await getBillingAuthHeaders()
      const res = await fetch(apiBase.replace(/\/$/, '') + '/api/billing/ocr', {
        method: 'POST',
        headers,
        body: JSON.stringify({ data: base64, mimeType, kind }),
        signal: controller.signal
      })
      clearTimeout(timer)
      if (res.ok) {
        const j = await res.json()
        if (j && j.success && j.parsed) {
          return { source: 'cloud', parsed: j.parsed }
        }
      }
    } catch {
      // Fall through to offline OCR
    }
  }

  if (isPdf) {
    throw new Error('PDF offline OCR supported nahi hai — bill ki photo click karo ya image upload karo.')
  }

  const parsed = await runOfflineOcr(dataUrl || file, onProgress)
  return { source: 'offline', parsed }
}
