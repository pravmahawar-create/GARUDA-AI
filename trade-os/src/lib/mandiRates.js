// Mandi Rate helper store (live external scraping detached in v2.4.3).
const STORAGE_KEY = 'garuda_mandi_rates_v2'

export const DEFAULT_MANDI_RATES = {
  city: 'Raipur Mandi',
  sariyaIsiMt: 0,
  sariyaIsiGrade: 'TMT 12mm',
  sariyaIsiChange: '',
  raigarhMt: 0,
  raigarhGrade: 'TMT 12mm',
  raigarhChange: '',
  sariyaBrandedMt: 0,
  cementPpcBag: 0,
  cementOpcBag: 0,
  note: '',
  source: 'none', // 'live' | 'manual' | 'none'
  sourceName: '',
  sourceUrl: '',
  asOfDate: '',
  fetchedAt: '',
  updatedAt: ''
}

export function loadMandiRates() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_MANDI_RATES }
    const p = JSON.parse(raw)
    return {
      ...DEFAULT_MANDI_RATES,
      ...p,
      sariyaIsiMt: Math.max(0, Number(p?.sariyaIsiMt) || 0),
      raigarhMt: Math.max(0, Number(p?.raigarhMt) || 0),
      sariyaBrandedMt: Math.max(0, Number(p?.sariyaBrandedMt) || 0),
      cementPpcBag: Math.max(0, Number(p?.cementPpcBag) || 0),
      cementOpcBag: Math.max(0, Number(p?.cementOpcBag) || 0)
    }
  } catch {
    return { ...DEFAULT_MANDI_RATES }
  }
}

export function saveMandiRates(input) {
  const clean = {
    ...DEFAULT_MANDI_RATES,
    ...input,
    city: String(input?.city || 'Raipur Mandi').trim() || 'Raipur Mandi',
    sariyaIsiMt: Math.max(0, Number(input?.sariyaIsiMt) || 0),
    raigarhMt: Math.max(0, Number(input?.raigarhMt) || 0),
    sariyaBrandedMt: Math.max(0, Number(input?.sariyaBrandedMt) || 0),
    cementPpcBag: Math.max(0, Number(input?.cementPpcBag) || 0),
    cementOpcBag: Math.max(0, Number(input?.cementOpcBag) || 0),
    note: String(input?.note || '').trim(),
    updatedAt: new Date().toISOString()
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(clean))
  return clean
}

// Live mandi-rate scraping has been detached from TradeOS v2.4.3.
// This helper is retained only for backward compatibility and never performs network requests.
export async function fetchLiveMandiRates() {
  throw new Error('Live mandi rate service has been detached from this app.')
}

export function hasAnyMandiRate(rates) {
  if (!rates) return false
  return (
    Number(rates.sariyaIsiMt) > 0 ||
    Number(rates.raigarhMt) > 0 ||
    Number(rates.sariyaBrandedMt) > 0 ||
    Number(rates.cementPpcBag) > 0 ||
    Number(rates.cementOpcBag) > 0
  )
}

const MONTH_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function toValidDateParts(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return null
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const dt = new Date(Date.UTC(year, month - 1, day))
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null
  }
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const shortLabel = `${day} ${SHORT_MONTHS[month - 1]}`
  return { iso, shortLabel, utcMs: dt.getTime() }
}

/**
 * Returns today's date in IST (Asia/Kolkata) as YYYY-MM-DD.
 */
export function todayIstIso(now = new Date()) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).formatToParts(now)
    const y = parts.find((p) => p.type === 'year')?.value
    const m = parts.find((p) => p.type === 'month')?.value
    const d = parts.find((p) => p.type === 'day')?.value
    if (y && m && d) return `${y}-${m}-${d}`
  } catch {
    // fallback below
  }
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000)
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, '0')}-${String(ist.getUTCDate()).padStart(2, '0')}`
}

/**
 * Parses common mandi feed date formats (ISO, DD-MM-YYYY, DD/MM/YYYY, DD Mon YYYY, DD Mon, Mon DD YYYY).
 */
export function parseMandiAsOfDate(dateStr, referenceYear = Number(todayIstIso().slice(0, 4))) {
  const s = String(dateStr || '').trim()
  if (!s) return null

  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (m) return toValidDateParts(Number(m[1]), Number(m[2]), Number(m[3]))

  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/)
  if (m) return toValidDateParts(Number(m[3]), Number(m[2]), Number(m[1]))

  m = s.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?(?:\s+(\d{4}))?$/)
  if (m) {
    const mo = MONTH_MAP[m[2].toLowerCase()]
    if (mo) return toValidDateParts(m[3] ? Number(m[3]) : referenceYear, mo, Number(m[1]))
  }

  m = s.match(/^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?(?:\s+(\d{4}))?$/)
  if (m) {
    const mo = MONTH_MAP[m[1].toLowerCase()]
    if (mo) return toValidDateParts(m[3] ? Number(m[3]) : referenceYear, mo, Number(m[2]))
  }

  return null
}

/**
 * Compares rates.asOfDate against today's IST date to decide LIVE vs stale badge honestly.
 */
export function getMandiRateStatus(rates, { todayIsoStr, rateError } = {}) {
  if (!rates || rates.source !== 'live' || !hasAnyMandiRate(rates)) {
    return { isLive: false, isStale: false, label: '', tone: 'muted', iso: '', shortLabel: '' }
  }
  const today = todayIsoStr || todayIstIso()
  const refYear = Number(today.slice(0, 4))
  const todayParts = parseMandiAsOfDate(today, refYear)
  const parsed = parseMandiAsOfDate(rates.asOfDate, refYear)

  if (rateError) {
    return {
      isLive: false,
      isStale: true,
      label: parsed ? `STALE · ${parsed.shortLabel}` : 'STALE',
      tone: 'amber',
      iso: parsed?.iso || '',
      shortLabel: parsed?.shortLabel || ''
    }
  }

  if (parsed && parsed.iso === today) {
    return {
      isLive: true,
      isStale: false,
      label: 'LIVE',
      tone: 'emerald',
      iso: parsed.iso,
      shortLabel: parsed.shortLabel
    }
  }

  if (parsed && todayParts) {
    const diffDays = Math.round((todayParts.utcMs - parsed.utcMs) / 86400000)
    const label =
      diffDays >= 1 ? `T-${diffDays} · ${parsed.shortLabel}` : parsed.shortLabel
    return {
      isLive: false,
      isStale: true,
      label,
      tone: 'amber',
      iso: parsed.iso,
      shortLabel: parsed.shortLabel
    }
  }

  return {
    isLive: false,
    isStale: true,
    label: rates.asOfDate ? String(rates.asOfDate).trim() : 'STALE',
    tone: 'amber',
    iso: '',
    shortLabel: ''
  }
}

/**
 * Backward-compatible accessor for Inward (Gaadi Aayi) entries.
 */
export function getInwardItems(entry) {
  if (!entry) return []
  if (Array.isArray(entry.items) && entry.items.length > 0) {
    return entry.items
  }
  if (entry.productId) {
    return [
      {
        productId: entry.productId,
        productName: entry.productName || 'Material',
        category: entry.category || '',
        qty: Number(entry.kaantaWeight ?? entry.challanWeight) || 0,
        unit: entry.weightUnit || 'MT',
        qtyKg: Number(entry.kaantaKg) || 0
      }
    ]
  }
  return []
}
