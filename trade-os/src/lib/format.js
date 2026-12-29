// Pure formatting helpers (zero browser dependencies)

const HINDI_DAYS = [
  'Ravivaar',
  'Somvaar',
  'Mangalvaar',
  'Budhwaar',
  'Guruvaar',
  'Shukravaar',
  'Shanivaar'
]

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export function parseIsoDate(iso) {
  if (!iso || typeof iso !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim())
  if (!match) return null
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  const dt = new Date(Date.UTC(y, m - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null
  }
  return dt
}

export function todayIso() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function formatDinTareekh(iso) {
  const dt = parseIsoDate(iso)
  if (!dt) return iso || ''
  const dayName = HINDI_DAYS[dt.getUTCDay()]
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const yyyy = dt.getUTCFullYear()
  return `${dayName}, ${dd}-${mm}-${yyyy}`
}

export function formatShortDate(iso) {
  const dt = parseIsoDate(iso)
  if (!dt) return iso || ''
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const yyyy = dt.getUTCFullYear()
  return `${SHORT_DAYS[dt.getUTCDay()]}, ${dd}-${mm}-${yyyy}`
}

export function formatDDMMYYYY(iso) {
  const dt = parseIsoDate(iso)
  if (!dt) return iso || ''
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  return `${dd}-${mm}-${dt.getUTCFullYear()}`
}

// Indian Financial Year string e.g. '26-27' for Apr 2026 - Mar 2027
export function getFinancialYear(iso) {
  const parsed = parseIsoDate(iso)
  const dt = parsed || new Date()
  const y = parsed ? dt.getUTCFullYear() : dt.getFullYear()
  const m = (parsed ? dt.getUTCMonth() : dt.getMonth()) + 1
  const startY = m >= 4 ? y : y - 1
  const endY = startY + 1
  return `${String(startY).slice(-2)}-${String(endY).slice(-2)}`
}

export function formatINR(value, decimals = 0) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '₹0'
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  const fixed = decimals > 0 ? abs.toFixed(decimals) : String(Math.round(abs))
  const [intPart, decPart] = fixed.split('.')
  let formatted = intPart
  if (intPart.length > 3) {
    const last3 = intPart.slice(-3)
    const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')
    formatted = `${rest},${last3}`
  }
  return `${sign}₹${formatted}${decPart ? '.' + decPart : ''}`
}

export function formatWeightKg(kg) {
  const n = Number(kg) || 0
  const sign = n < 0 ? '-' : ''
  const abs = Math.abs(n)
  if (abs >= 1000 && abs % 1000 === 0) {
    return `${sign}${abs / 1000} MT`
  }
  return `${sign}${Number(abs.toFixed(2))} kg`
}

export function round2(n) {
  const v = Number(n)
  if (!Number.isFinite(v)) return 0
  return Math.round((v + Number.EPSILON) * 100) / 100
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen'
]
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

function twoDigitsToWords(n) {
  if (n < 20) return ONES[n]
  const t = Math.floor(n / 10)
  const o = n % 10
  return TENS[t] + (o ? ' ' + ONES[o] : '')
}

function threeDigitsToWords(n) {
  const h = Math.floor(n / 100)
  const rest = n % 100
  let s = ''
  if (h) s += ONES[h] + ' Hundred'
  if (rest) s += (s ? ' ' : '') + twoDigitsToWords(rest)
  return s
}

export function amountInWordsINR(amount) {
  const val = round2(Math.abs(Number(amount) || 0))
  const rupees = Math.floor(val)
  const paise = Math.round((val - rupees) * 100)
  if (rupees === 0 && paise === 0) return 'Zero Rupees Only'

  let rem = rupees
  const parts = []
  const crore = Math.floor(rem / 10000000)
  rem %= 10000000
  const lakh = Math.floor(rem / 100000)
  rem %= 100000
  const thousand = Math.floor(rem / 1000)
  rem %= 1000

  if (crore) parts.push(`${twoDigitsToWords(crore)} Crore`)
  if (lakh) parts.push(`${twoDigitsToWords(lakh)} Lakh`)
  if (thousand) parts.push(`${twoDigitsToWords(thousand)} Thousand`)
  if (rem) parts.push(threeDigitsToWords(rem))

  let result = (parts.join(' ') || 'Zero') + ' Rupees'
  if (paise > 0) {
    result += ` and ${twoDigitsToWords(paise)} Paise`
  }
  return result + ' Only'
}

export function csvEscape(value) {
  const s = value === null || value === undefined ? '' : String(value)
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`
  }
  return s
}

export function sanitizePhoneForWhatsApp(phone) {
  const digits = String(phone || '').replace(/\D/g, '')
  if (!digits) return ''
  if (digits.length === 10) return `91${digits}`
  return digits
}

export function buildWhatsAppUrl(phone, text) {
  const cleanPhone = sanitizePhoneForWhatsApp(phone)
  const encoded = encodeURIComponent(text || '')
  return cleanPhone ? `https://wa.me/${cleanPhone}?text=${encoded}` : `https://wa.me/?text=${encoded}`
}
