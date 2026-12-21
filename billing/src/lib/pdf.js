import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib'
import { inr, inrFull, amountInWords, calcBill, summarizeTaxesByHsn, gstStateLabel, formatInvoiceDate } from './money.js'
import { upiQrDataUrl } from './upi.js'

const Rs = (n) => 'Rs. ' + inr(n)

const DEVA_VOWELS = {
  '\u0905': 'a', '\u0906': 'aa', '\u0907': 'i', '\u0908': 'ee', '\u0909': 'u', '\u090a': 'oo',
  '\u090b': 'ri', '\u090f': 'e', '\u0910': 'ai', '\u0913': 'o', '\u0914': 'au',
  '\u090d': 'e', '\u0911': 'o'
}
const DEVA_MATRAS = {
  '\u093e': 'a', '\u093f': 'i', '\u0940': 'ee', '\u0941': 'u', '\u0942': 'oo',
  '\u0943': 'ri', '\u0947': 'e', '\u0948': 'ai', '\u094b': 'o', '\u094c': 'au',
  '\u0945': 'e', '\u0949': 'o', '\u094d': ''
}
const DEVA_CONS = {
  '\u0915': 'k', '\u0916': 'kh', '\u0917': 'g', '\u0918': 'gh', '\u0919': 'ng',
  '\u091a': 'ch', '\u091b': 'chh', '\u091c': 'j', '\u091d': 'jh', '\u091e': 'ny',
  '\u091f': 't', '\u0920': 'th', '\u0921': 'd', '\u0922': 'dh', '\u0923': 'n',
  '\u0924': 't', '\u0925': 'th', '\u0926': 'd', '\u0927': 'dh', '\u0928': 'n',
  '\u092a': 'p', '\u092b': 'ph', '\u092c': 'b', '\u092d': 'bh', '\u092e': 'm',
  '\u092f': 'y', '\u0930': 'r', '\u0932': 'l', '\u0935': 'v', '\u0936': 'sh',
  '\u0937': 'sh', '\u0938': 's', '\u0939': 'h',
  '\u0958': 'q', '\u0959': 'kh', '\u095a': 'g', '\u095b': 'z', '\u095c': 'd', '\u095d': 'dh', '\u095e': 'f', '\u095f': 'y'
}
const DEVA_DIGITS = {
  '\u0966': '0', '\u0967': '1', '\u0968': '2', '\u0969': '3', '\u096a': '4',
  '\u096b': '5', '\u096c': '6', '\u096d': '7', '\u096e': '8', '\u096f': '9'
}

export function transliterateDevanagari(input) {
  const s = String(input ?? '')
  if (!/[\u0900-\u097F]/.test(s)) return s
  // Common respectful/business words first for clean readability
  let text = s
    .replace(/श्री/g, 'Shri')
    .replace(/ट्रेडर्स/g, 'Traders')
    .replace(/स्टील/g, 'Steel')
    .replace(/सीमेंट/g, 'Cement')
    .replace(/सरिया/g, 'Sariya')
    .replace(/एंड/g, '&')
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    const next = text[i + 1] || ''
    if (DEVA_DIGITS[ch]) { out += DEVA_DIGITS[ch]; continue }
    if (DEVA_VOWELS[ch]) { out += DEVA_VOWELS[ch]; continue }
    if (ch === '\u0902' || ch === '\u0901') { out += 'n'; continue }
    if (ch === '\u0903') { out += 'h'; continue }
    if (ch === '\u093c') continue // nukta
    if (ch === '\u0964' || ch === '\u0965') { out += '.'; continue }
    if (DEVA_CONS[ch]) {
      out += DEVA_CONS[ch]
      if (next === '\u094d') {
        i++ // halant suppresses inherent 'a'
      } else if (DEVA_MATRAS[next] !== undefined) {
        out += DEVA_MATRAS[next]
        i++
      } else if (next && /[\u0900-\u097F]/.test(next) && !DEVA_VOWELS[next] && next !== '\u0902' && next !== '\u0901') {
        out += 'a'
      }
      continue
    }
    if (DEVA_MATRAS[ch] !== undefined) { out += DEVA_MATRAS[ch]; continue }
    if (ch >= '\u0900' && ch <= '\u097F') continue
    out += ch
  }
  return out
}

export function toWinAnsi(input) {
  let s = String(input ?? '')
  s = s
    .replace(/₹/g, 'Rs.')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/\u2022/g, '-')
    .replace(/\u00a0/g, ' ')
  s = transliterateDevanagari(s)
  // Strip any remaining non-WinAnsi characters so StandardFonts.Helvetica never throws
  return s.replace(/[^\x09\x0a\x0d\x20-\x7e\xa0-\xff]/g, '')
}

function wrapPageAndFonts(doc, font, bold) {
  for (const f of [font, bold]) {
    const origW = f.widthOfTextAtSize.bind(f)
    f.widthOfTextAtSize = (txt, size) => origW(toWinAnsi(txt), size)
  }
  const origAddPage = doc.addPage.bind(doc)
  doc.addPage = (...args) => {
    const p = origAddPage(...args)
    const origDraw = p.drawText.bind(p)
    p.drawText = (txt, opts) => origDraw(toWinAnsi(txt), opts)
    return p
  }
}

function wrapTextToLines(text, maxWidth, size, font) {
  const words = toWinAnsi(text).trim().split(/\s+/)
  const lines = []
  let cur = ''
  for (const w of words) {
    if (!w) continue
    const test = cur ? cur + ' ' + w : w
    if (font.widthOfTextAtSize(test, size) > maxWidth && cur) {
      lines.push(cur)
      cur = w
    } else {
      cur = test
    }
  }
  if (cur) lines.push(cur)
  return lines
}

const C = {
  classic: { a: rgb(0.04, 0.24, 0.18), b: rgb(0.1, 0.4, 0.3) },
  modern: { a: rgb(0.06, 0.3, 0.5), b: rgb(0.04, 0.2, 0.36) },
  premium: { a: rgb(0.1, 0.1, 0.18), b: rgb(0.86, 0.77, 0.4) },
  minimal: { a: rgb(0.22, 0.22, 0.22), b: rgb(0.5, 0.5, 0.5) },
  transport: { a: rgb(0.7, 0.35, 0.05), b: rgb(0.55, 0.27, 0.04) }
}

const DARK = rgb(0.16, 0.16, 0.16)
const GRAY = rgb(0.42, 0.42, 0.42)
const LINE = rgb(0.86, 0.86, 0.86)
const WHITE = rgb(1, 1, 1)

function pager(doc) {
  return {
    page: doc.addPage([595, 842]),
    next() {
      const p = doc.addPage([595, 842])
      this.page = p
      return p
    }
  }
}

function dataUrlToBytes(dataUrl) {
  const base64 = String(dataUrl).split(',')[1]
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  return bytes
}

function titleFor(invoice) {
  return invoice.billType === 'kaccha' ? 'NON-GST BILL' : 'TAX INVOICE'
}

function drawItemsTable(pg, font, bold, y, items, colX, colored = false, headColor = C.classic.a) {
  let page = pg.page
  if (colored) {
    page.drawRectangle({ x: 50, y: y - 2, width: 495, height: 18, color: headColor })
    page.drawText('ITEM', { x: colX.item, y, size: 9, font: bold, color: WHITE })
    page.drawText('HSN', { x: colX.hsn, y, size: 9, font: bold, color: WHITE })
    page.drawText('QTY', { x: colX.qty, y, size: 9, font: bold, color: WHITE })
    page.drawText('RATE', { x: colX.rate, y, size: 9, font: bold, color: WHITE })
    page.drawText('AMOUNT', { x: colX.amt, y, size: 9, font: bold, color: WHITE })
  } else {
    page.drawText('ITEM', { x: colX.item, y, size: 9, font: bold, color: DARK })
    page.drawText('HSN', { x: colX.hsn, y, size: 9, font: bold, color: DARK })
    page.drawText('QTY', { x: colX.qty, y, size: 9, font: bold, color: DARK })
    page.drawText('RATE', { x: colX.rate, y, size: 9, font: bold, color: DARK })
    page.drawText('AMOUNT', { x: colX.amt, y, size: 9, font: bold, color: DARK })
  }
  y -= 16
  for (const line of items || []) {
    if (y < 120) { pg.next(); y = 780; page = pg.page }
    page.drawText(String(line.name || '-').slice(0, 42), { x: colX.item, y, size: 9, font })
    page.drawText(String(line.hsn || ''), { x: colX.hsn, y, size: 9, font })
    page.drawText(String(line.qty) + ' ' + String(line.unit || ''), { x: colX.qty, y, size: 9, font })
    page.drawText(Rs(line.rate), { x: colX.rate, y, size: 9, font })
    page.drawText(Rs(line.amount), { x: colX.amt, y, size: 9, font })
    page.drawLine({ start: { x: 50, y: y - 2 }, end: { x: 545, y: y - 2 }, thickness: 0.3, color: LINE })
    y -= 16
  }
  return y
}

function drawTotals(pg, font, bold, y, t, accent, withWords = true) {
  const { page } = pg
  const col1 = 380
  const col2 = 495
  const isKaccha = t.billType === 'kaccha'
  page.drawText('Subtotal', { x: col1, y, size: 9, font, color: DARK })
  page.drawText(Rs(t.subtotal), { x: col2, y, size: 9, font, color: DARK })
  y -= 14
  if (t.discount > 0) {
    page.drawText('Discount', { x: col1, y, size: 9, font, color: DARK })
    page.drawText('- ' + Rs(t.discount), { x: col2, y, size: 9, font, color: DARK })
    y -= 14
  }
  if (!isKaccha) {
    if (t.igst > 0) {
      page.drawText('IGST (' + Number(t.gstRate || 0) + '%)', { x: col1, y, size: 9, font, color: DARK })
      page.drawText(Rs(t.igst), { x: col2, y, size: 9, font, color: DARK })
      y -= 14
    } else {
      page.drawText('CGST', { x: col1, y, size: 9, font, color: DARK })
      page.drawText(Rs(t.cgst), { x: col2, y, size: 9, font, color: DARK })
      y -= 14
      page.drawText('SGST', { x: col1, y, size: 9, font, color: DARK })
      page.drawText(Rs(t.sgst), { x: col2, y, size: 9, font, color: DARK })
      y -= 14
    }
  }
  if (t.freight > 0) {
    page.drawText('Freight', { x: col1, y, size: 9, font, color: DARK })
    page.drawText(Rs(t.freight), { x: col2, y, size: 9, font, color: DARK })
    y -= 14
  }
  if (t.loading > 0) {
    page.drawText('Loading', { x: col1, y, size: 9, font, color: DARK })
    page.drawText(Rs(t.loading), { x: col2, y, size: 9, font, color: DARK })
    y -= 14
  }
  if (t.unloading > 0) {
    page.drawText('Unloading', { x: col1, y, size: 9, font, color: DARK })
    page.drawText(Rs(t.unloading), { x: col2, y, size: 9, font, color: DARK })
    y -= 14
  }
  page.drawRectangle({ x: col1 - 4, y: y + 6, width: 120, height: 1, color: accent })
  page.drawRectangle({ x: 270, y: y + 6, width: 230, height: 20, color: accent })
  page.drawText('GRAND TOTAL', { x: 290, y: y + 5, size: 9, font: bold, color: WHITE })
  page.drawText(Rs(t.grandTotal), { x: col2, y, size: 11, font: bold, color: accent })
  y -= 24
  if (withWords) {
    page.drawText('In words: ' + amountInWords(t.grandTotal), { x: 50, y, size: 8, font, color: DARK })
    y -= 16
  }
  return y
}

function drawTransport(pg, font, bold, y, tr) {
  if (!tr || (!tr.vehicleNo && !tr.driverName && !tr.site && !tr.lrNo)) return y
  let page = pg.page
  page.drawText('Transport / Bhada', { x: 50, y, size: 9, font: bold, color: DARK })
  y -= 13
  const lines = [
    tr.vehicleNo && 'Vehicle: ' + tr.vehicleNo,
    tr.driverName && 'Driver: ' + tr.driverName + (tr.driverMobile ? ' (' + tr.driverMobile + ')' : ''),
    tr.site && 'Delivery: ' + tr.site,
    tr.lrNo && 'LR/Challan: ' + tr.lrNo,
    tr.freight > 0 && 'Freight: ' + Rs(tr.freight),
    tr.notes && 'Notes: ' + tr.notes
  ].filter(Boolean)
  for (const l of lines) {
    if (y < 100) { pg.next(); y = 780; page = pg.page }
    page.drawText(l, { x: 50, y, size: 8, font, color: GRAY })
    y -= 12
  }
  return y - 6
}

async function drawBankQr(pg, font, bold, y, company, amount, ref, qrBytes, dark = DARK, doc) {
  let page = pg.page
  const bank = {
    holder: company?.bankHolder, name: company?.bankName, acct: company?.bankAccount, ifsc: company?.bankIfsc
  }
  const hasBank = bank.holder || bank.name || bank.acct || bank.ifsc || company?.upiId
  if (!hasBank) return y
  if (y < 150) { pg.next(); y = 780; page = pg.page }
  page.drawRectangle({ x: 50, y: y - 6, width: 495, height: 1, color: LINE })
  y -= 14
  page.drawText('Payment Details (UPI / Bank)', { x: 50, y, size: 9, font: bold, color: dark })
  y -= 14
  const leftCol = 50
  const valCol = 170
  const rows = [
    [bank.holder, 'A/c Holder'],
    [bank.name, 'Bank'],
    [bank.acct, 'A/c No'],
    [bank.ifsc, 'IFSC']
  ]
  for (const [v, l] of rows) {
    if (!v) continue
    if (y < 120) { pg.next(); y = 780; page = pg.page }
    page.drawText(l + ': ', { x: leftCol, y, size: 8, font, color: GRAY })
    page.drawText(String(v).slice(0, 34), { x: valCol, y, size: 9, font: bold, color: DARK })
    y -= 13
  }
  if (company?.upiId) {
    if (y < 120) { pg.next(); y = 780; page = pg.page }
    page.drawText('UPI ID: ', { x: leftCol, y, size: 8, font, color: GRAY })
    page.drawText(String(company.upiId).slice(0, 34), { x: valCol, y, size: 9, font: bold, color: DARK })
    y -= 13
  }
  if (qrBytes) {
    const qrSize = 90
    const img = await doc.embedPng(qrBytes)
    pg.page.drawImage(img, { x: 470, y: y - 40, width: qrSize, height: qrSize })
  }
  return y - 8
}

function drawCancelled(doc, font, bold) {
  for (let i = 0; i < doc.getPageCount(); i++) {
    const p = doc.getPage(i)
    const { height } = p.getSize()
    for (let yy = -60; yy < height + 60; yy += 110) {
      p.drawText('CANCELLED', { x: -90, y: yy, size: 44, font: bold, rotate: degrees(35), color: rgb(0.85, 0.3, 0.3), opacity: 0.3 })
    }
  }
}

async function renderClassic(pg, font, bold, invoice, company, customer, ctx) {
  const { page } = pg
  const width = page.getSize().width
  let y = 812
  page.drawText(String(company.name || 'SHOP NAME'), { x: 50, y, size: 18, font: bold, color: C.classic.a })
  y -= 16
  const sellerLines = [
    company.address,
    company.phone && 'Phone: ' + company.phone,
    company.gstin && 'GSTIN: ' + company.gstin
  ].filter(Boolean)
  for (const l of sellerLines) {
    page.drawText(String(l), { x: 50, y, size: 9, font, color: GRAY })
    y -= 12
  }
  page.drawText(titleFor(invoice), { x: width - 200, y: 812, size: 14, font: bold, color: DARK })
  page.drawText('No: ' + String(invoice.invoiceNo), { x: width - 200, y: 794, size: 10, font, color: DARK })
  page.drawText('Date: ' + String(invoice.date), { x: width - 200, y: 780, size: 10, font, color: DARK })
  page.drawLine({ start: { x: 50, y: y + 4 }, end: { x: 545, y: y + 4 }, thickness: 1, color: C.classic.a })
  y -= 18
  page.drawText('Bill To:', { x: 50, y, size: 9, font: bold, color: DARK })
  y -= 14
  page.drawText(String(invoice.customerName || '-'), { x: 50, y, size: 12, font: bold, color: DARK })
  y -= 15
  if (customer?.mobile) { page.drawText('Mobile: ' + String(customer.mobile), { x: 50, y, size: 9, font, color: GRAY }); y -= 13 }
  if (invoice.billType !== 'kaccha' && customer?.gstin) { page.drawText('GSTIN: ' + String(customer.gstin), { x: 50, y, size: 9, font, color: GRAY }); y -= 13 }
  if (customer?.address) { page.drawText(String(customer.address), { x: 50, y, size: 9, font, color: GRAY }); y -= 13 }
  y -= 12
  y = drawItemsTable(pg, font, bold, y, invoice.items, { item: 50, hsn: 280, qty: 345, rate: 415, amt: 495 }, false)
  y -= 8
  y = drawTotals(pg, font, bold, y, invoice.totals, C.classic.a)
  y = await drawBankQr(pg, font, bold, y, company, invoice.totals.grandTotal, 'INV-' + invoice.invoiceNo, ctx.qrBytes, C.classic.a, ctx.doc)
  y = drawTransport(pg, font, bold, y - 4, invoice.transport)
  page.drawText('Thank you for your business!', { x: 50, y: 60, size: 10, font: bold, color: C.classic.a })
}

async function renderModern(pg, font, bold, invoice, company, customer, ctx) {
  const { page } = pg
  const width = page.getSize().width
  page.drawRectangle({ x: 0, y: 760, width: width, height: 82, color: C.modern.b })
  let y = 806
  page.drawText(String(company.name || ''), { x: 50, y, size: 20, font: bold, color: WHITE })
  y -= 14
  if (company.address) { page.drawText(String(company.address), { x: 50, y, size: 9, font, color: rgb(0.9, 0.93, 0.97) }); y -= 12 }
  if (company.phone) { page.drawText('Phone: ' + String(company.phone), { x: 50, y, size: 9, font, color: rgb(0.9, 0.93, 0.97) }); y -= 12 }
  if (company.gstin) { page.drawText('GSTIN: ' + String(company.gstin), { x: 50, y, size: 9, font, color: rgb(0.9, 0.93, 0.97) }); y -= 12 }
  page.drawText(titleFor(invoice), { x: width - 200, y: 806, size: 16, font: bold, color: WHITE })
  page.drawText('#' + String(invoice.invoiceNo) + '  ·  ' + String(invoice.date), { x: width - 200, y: 786, size: 10, font, color: rgb(0.9, 0.93, 0.97) })
  y = 742
  page.drawText('Bill To:', { x: 50, y, size: 9, font: bold, color: DARK })
  y -= 14
  page.drawText(String(invoice.customerName || '-'), { x: 50, y, size: 12, font: bold, color: DARK })
  y -= 15
  if (customer?.mobile) { page.drawText('Mobile: ' + String(customer.mobile), { x: 50, y, size: 9, font, color: GRAY }); y -= 13 }
  if (invoice.billType !== 'kaccha' && customer?.gstin) { page.drawText('GSTIN: ' + String(customer.gstin), { x: 50, y, size: 9, font, color: GRAY }); y -= 13 }
  if (invoice.billType !== 'kaccha') {
    page.drawText('Seller GSTIN', { x: width - 180, y: 742, size: 9, font: bold, color: DARK })
    page.drawRectangle({ x: width - 180, y: 718, width: 130, height: 20, color: rgb(0.94, 0.96, 1) })
    page.drawText(String(company.gstin || '—'), { x: width - 172, y: 724, size: 9, font: bold, color: C.modern.a })
  }
  y -= 16
  y = drawItemsTable(pg, font, bold, y - 10, invoice.items, { item: 50, hsn: 280, qty: 345, rate: 415, amt: 495 }, true, C.modern.a)
  y -= 8
  y = drawTotals(pg, font, bold, y, invoice.totals, C.modern.a)
  y = await drawBankQr(pg, font, bold, y, company, invoice.totals.grandTotal, 'INV-' + invoice.invoiceNo, ctx.qrBytes, C.modern.a, ctx.doc)
  y = drawTransport(pg, font, bold, y - 4, invoice.transport)
  page.drawText('Thank you for your business!', { x: 50, y: 60, size: 10, font: bold, color: C.modern.a })
}

async function renderPremium(pg, font, bold, invoice, company = {}, customer = {}, ctx) {
  let { page } = pg
  const width = page.getSize().width
  const isKaccha = invoice.billType === 'kaccha'
  const tr = invoice.transport || {}
  const t = invoice.totals || {}
  const comp = company || {}
  const cust = customer || {}
  const items = invoice.items || []

  const L = 30
  const R = 565
  const W = R - L
  const MID = L + W / 2
  const BOX = rgb(0.22, 0.25, 0.32)
  const HDR_BG = rgb(0.90, 0.91, 0.93)
  const TH_BG = rgb(0.95, 0.96, 0.97)
  const TEXT = rgb(0.07, 0.09, 0.15)
  const MUTED = rgb(0.29, 0.33, 0.39)
  const GREEN = rgb(0.13, 0.77, 0.37)

  const drawRight = (p, txt, rightX, yPos, size, f = font, col = TEXT) => {
    const s = String(txt ?? '')
    const w = f.widthOfTextAtSize(s, size)
    p.drawText(s, { x: rightX - w, y: yPos, size, font: f, color: col })
  }
  const drawCenter = (p, txt, cx, yPos, size, f = font, col = TEXT) => {
    const s = String(txt ?? '')
    const w = f.widthOfTextAtSize(s, size)
    p.drawText(s, { x: cx - w / 2, y: yPos, size, font: f, color: col })
  }
  const hLine = (p, x1, x2, yPos, th = 0.7) => {
    p.drawLine({ start: { x: x1, y: yPos }, end: { x: x2, y: yPos }, thickness: th, color: BOX })
  }
  const vLine = (p, x, y1, y2, th = 0.7) => {
    p.drawLine({ start: { x, y: y1 }, end: { x, y: y2 }, thickness: th, color: BOX })
  }

  const compState = gstStateLabel(comp.gstin, comp.state)
  const custState = gstStateLabel(cust.gstin, cust.state)
  const placeOfSupply = cust.placeOfSupply || custState || compState || '-'
  const invDate = formatInvoiceDate(invoice.date || new Date().toISOString().slice(0, 10))
  const deliveryDate = formatInvoiceDate(tr.deliveryDate || invoice.date || new Date().toISOString().slice(0, 10))
  const shipAddress = tr.site || cust.shippingAddress || cust.address || '-'
  const deliveryLoc = tr.site || cust.city || cust.address || '-'

  const drawContHeader = (p) => {
    const title = `${isKaccha ? 'Non-GST Bill' : 'Tax Invoice'} #${invoice.invoiceNo} (Contd.)`
    drawCenter(p, title, width / 2, 815, 11, bold, TEXT)
    p.drawText(String(comp.name || ''), { x: L, y: 800, size: 8.5, font: bold, color: MUTED })
    drawRight(p, `Date: ${invDate}`, R, 800, 8.5, font, MUTED)
    hLine(p, L, R, 795, 0.8)
  }

  // 1. Centered Title
  let y = 815
  drawCenter(page, isKaccha ? 'Non-GST Bill' : 'Tax Invoice', width / 2, y, 13, bold, TEXT)
  y -= 10

  // 2. Top Boxed Seller Block
  const addrLines = comp.address ? wrapTextToLines(comp.address, W - 14, 8, font) : []
  const hasPhoneEmail = Boolean(comp.phone || comp.email)
  const hasGstinState = Boolean(!isKaccha && (comp.gstin || compState))
  const sellerH = 18 + addrLines.length * 10 + (hasPhoneEmail ? 11 : 0) + (hasGstinState ? 11 : 0) + 8
  page.drawRectangle({ x: L, y: y - sellerH, width: W, height: sellerH, borderColor: BOX, borderWidth: 0.8 })

  let sy = y - 14
  page.drawText(String(comp.name || 'Company Name').slice(0, 62), { x: L + 7, y: sy, size: 12, font: bold, color: TEXT })
  sy -= 12
  for (const al of addrLines) {
    page.drawText(al, { x: L + 7, y: sy, size: 8, font, color: MUTED })
    sy -= 10
  }
  if (hasPhoneEmail) {
    if (comp.phone) page.drawText('Phone: ' + String(comp.phone), { x: L + 7, y: sy, size: 8, font, color: TEXT })
    if (comp.email) page.drawText('Email: ' + String(comp.email), { x: MID + 6, y: sy, size: 8, font, color: TEXT })
    sy -= 11
  }
  if (hasGstinState) {
    if (comp.gstin) page.drawText('GSTIN: ' + String(comp.gstin), { x: L + 7, y: sy, size: 8, font, color: TEXT })
    if (compState) page.drawText('State: ' + String(compState), { x: MID + 6, y: sy, size: 8, font, color: TEXT })
  }
  y -= sellerH

  // 3. Bill To | Invoice Details
  const secHdrH = 14
  page.drawRectangle({ x: L, y: y - secHdrH, width: W, height: secHdrH, color: HDR_BG, borderColor: BOX, borderWidth: 0.7 })
  vLine(page, MID, y, y - secHdrH, 0.7)
  page.drawText('Bill To:', { x: L + 5, y: y - 10, size: 8, font: bold, color: TEXT })
  page.drawText('Invoice Details:', { x: MID + 5, y: y - 10, size: 8, font: bold, color: TEXT })
  y -= secHdrH

  const custNameLines = wrapTextToLines(invoice.customerName || cust.name || 'Cash Customer', 252, 8.5, bold)
  const custAddrLines = cust.address ? wrapTextToLines(cust.address, 252, 7.5, font) : []
  const billToMeta = !isKaccha && (custState || cust.gstin)
  const leftBillH = 4 + custNameLines.length * 10 + custAddrLines.length * 9.5 + (billToMeta || cust.mobile ? 12 : 0) + 8
  const rightDetH = 38 + 8
  const row2H = Math.max(leftBillH, rightDetH, 44)

  page.drawRectangle({ x: L, y: y - row2H, width: W, height: row2H, borderColor: BOX, borderWidth: 0.7 })
  vLine(page, MID, y, y - row2H, 0.7)

  let by = y - 11
  for (const cnl of custNameLines) {
    page.drawText(cnl, { x: L + 5, y: by, size: 8.5, font: bold, color: TEXT })
    by -= 10
  }
  for (const cal of custAddrLines) {
    page.drawText(cal, { x: L + 5, y: by, size: 7.5, font, color: MUTED })
    by -= 9.5
  }
  by = y - row2H + 6
  if (!isKaccha && custState) {
    page.drawText('State: ' + custState, { x: L + 5, y: by, size: 7.5, font, color: TEXT })
  }
  if (!isKaccha && cust.gstin) {
    page.drawText('GSTIN Number: ' + String(cust.gstin), { x: L + 125, y: by, size: 7.5, font, color: TEXT })
  } else if (cust.mobile) {
    page.drawText('Mobile: ' + String(cust.mobile), { x: L + 5, y: by, size: 7.5, font, color: TEXT })
  }

  let dy = y - 11
  page.drawText('No: ' + String(invoice.invoiceNo || ''), { x: MID + 5, y: dy, size: 8, font, color: TEXT })
  dy -= 11
  page.drawText('Date: ' + invDate, { x: MID + 5, y: dy, size: 8, font, color: TEXT })
  dy -= 11
  if (!isKaccha) {
    page.drawText('Place of Supply: ' + placeOfSupply, { x: MID + 5, y: dy, size: 8, font, color: TEXT })
  }
  y -= row2H

  // 4. Ship To | Transportation Details
  page.drawRectangle({ x: L, y: y - secHdrH, width: W, height: secHdrH, color: HDR_BG, borderColor: BOX, borderWidth: 0.7 })
  vLine(page, MID, y, y - secHdrH, 0.7)
  page.drawText('Ship To:', { x: L + 5, y: y - 10, size: 8, font: bold, color: TEXT })
  page.drawText('Transportation Details:', { x: MID + 5, y: y - 10, size: 8, font: bold, color: TEXT })
  y -= secHdrH

  const TR_MID = 445
  const shipLines = wrapTextToLines(shipAddress, 252, 7.5, font)
  const vehLines = wrapTextToLines('Vehicle Number: ' + (tr.vehicleNo || '-'), 134, 7.5, font)
  const locLines = wrapTextToLines('Delivery location: ' + deliveryLoc, 134, 7.5, font)
  const extraTr = []
  if (tr.driverName) extraTr.push('Driver: ' + tr.driverName + (tr.driverMobile ? ` (${tr.driverMobile})` : ''))
  if (tr.lrNo) extraTr.push('LR/E-Way: ' + tr.lrNo)
  const row3H = Math.max(shipLines.length * 10 + 10, (vehLines.length + locLines.length + extraTr.length) * 10 + 10, 32)

  page.drawRectangle({ x: L, y: y - row3H, width: W, height: row3H, borderColor: BOX, borderWidth: 0.7 })
  vLine(page, MID, y, y - row3H, 0.7)
  vLine(page, TR_MID, y, y - row3H, 0.7)

  let shy = y - 11
  for (const sl of shipLines) {
    page.drawText(sl, { x: L + 5, y: shy, size: 7.5, font, color: TEXT })
    shy -= 10
  }
  let tryPos = y - 11
  for (const vl of vehLines) {
    page.drawText(vl, { x: MID + 5, y: tryPos, size: 7.5, font, color: TEXT })
    tryPos -= 10
  }
  for (const ll of locLines) {
    page.drawText(ll, { x: MID + 5, y: tryPos, size: 7.5, font, color: TEXT })
    tryPos -= 10
  }
  for (const et of extraTr) {
    page.drawText(et.slice(0, 32), { x: MID + 5, y: tryPos, size: 7, font, color: MUTED })
    tryPos -= 9
  }
  page.drawText('Delivery Date: ' + deliveryDate, { x: TR_MID + 5, y: y - 11, size: 7.5, font, color: TEXT })
  y -= row3H

  // 5. Itemized Table
  const cols = [30, 50, 195, 252, 302, 338, 414, 490, 565]
  const drawItemHeader = (p, topY) => {
    const h = 18
    p.drawRectangle({ x: L, y: topY - h, width: W, height: h, color: TH_BG, borderColor: BOX, borderWidth: 0.7 })
    for (let i = 1; i < cols.length - 1; i++) vLine(p, cols[i], topY, topY - h, 0.7)
    const ty = topY - 12
    drawCenter(p, '#', (cols[0] + cols[1]) / 2, ty, 7.5, bold, TEXT)
    p.drawText('Item Name', { x: cols[1] + 4, y: ty, size: 7.5, font: bold, color: TEXT })
    p.drawText('HSN/ SAC', { x: cols[2] + 4, y: ty, size: 7.5, font: bold, color: TEXT })
    drawRight(p, 'Quantity', cols[4] - 4, ty, 7.5, bold, TEXT)
    drawCenter(p, 'Unit', (cols[4] + cols[5]) / 2, ty, 7.5, bold, TEXT)
    drawRight(p, 'Price/ Unit (Rs.)', cols[6] - 4, ty, 7.5, bold, TEXT)
    drawRight(p, 'GST (Rs.)', cols[7] - 4, ty, 7.5, bold, TEXT)
    drawRight(p, 'Amount (Rs.)', cols[8] - 4, ty, 7.5, bold, TEXT)
    return topY - h
  }

  y = drawItemHeader(page, y)

  const defaultGstRate = isKaccha ? 0 : Number(t.gstRate ?? comp.gstRate ?? 18)
  const computedLines = items.map((l) => {
    const qty = Number(l.qty) || 0
    const rate = Number(l.unitRate ?? l.rate) || 0
    const itemGstRate = isKaccha ? 0 : Number(l.gstRate ?? defaultGstRate)
    const taxable = l.taxableAmount !== undefined
      ? Number(l.taxableAmount)
      : (l.amount !== undefined ? Number(l.amount) : Math.round(qty * rate * 100) / 100)
    const lineGst = isKaccha
      ? 0
      : (l.gst !== undefined ? Number(l.gst) : Math.round(taxable * (itemGstRate / 100) * 100) / 100)
    const lineTotal = l.totalAmount !== undefined
      ? Number(l.totalAmount)
      : Math.round((taxable + lineGst) * 100) / 100
    return { ...l, qty, rate, itemGstRate, taxable, lineGst, lineTotal }
  })

  for (let idx = 0; idx < computedLines.length; idx++) {
    const l = computedLines[idx]
    const nameLines = wrapTextToLines(l.name || '-', 137, 7.5, bold)
    const rowH = Math.max(22, nameLines.length * 9.5 + 8)
    if (y - rowH < 60) {
      pg.next()
      page = pg.page
      drawContHeader(page)
      y = drawItemHeader(page, 790)
    }

    page.drawRectangle({ x: L, y: y - rowH, width: W, height: rowH, borderColor: BOX, borderWidth: 0.7 })
    for (let c = 1; c < cols.length - 1; c++) vLine(page, cols[c], y, y - rowH, 0.7)

    const ty = y - 10
    drawCenter(page, String(idx + 1), (cols[0] + cols[1]) / 2, ty, 7.5, font, TEXT)
    let ny = ty
    for (const nl of nameLines) {
      page.drawText(nl, { x: cols[1] + 4, y: ny, size: 7.5, font: bold, color: TEXT })
      ny -= 9.5
    }
    page.drawText(isKaccha ? '-' : String(l.hsn || '-').slice(0, 10), { x: cols[2] + 4, y: ty, size: 7.5, font, color: TEXT })
    drawRight(page, String(l.qty), cols[4] - 4, ty, 7.5, font, TEXT)
    drawCenter(page, String(l.unit || '-').slice(0, 6), (cols[4] + cols[5]) / 2, ty, 7.5, font, TEXT)
    drawRight(page, Rs(l.rate), cols[6] - 4, ty, 7.5, font, TEXT)
    drawRight(page, Rs(l.lineGst), cols[7] - 4, ty, 7.5, font, TEXT)
    drawRight(page, `(${l.itemGstRate.toFixed(1)}%)`, cols[7] - 4, ty - 9, 6.8, font, MUTED)
    drawRight(page, Rs(l.lineTotal), cols[8] - 4, ty, 7.5, bold, TEXT)

    y -= rowH
  }

  // Total Row
  const totalQty = Math.round(computedLines.reduce((s, l) => s + l.qty, 0) * 10000) / 10000
  const totalItemsGst = Math.round(computedLines.reduce((s, l) => s + l.lineGst, 0) * 100) / 100
  const totalItemsAmt = Math.round(computedLines.reduce((s, l) => s + l.lineTotal, 0) * 100) / 100
  const totRowH = 16
  if (y - totRowH < 60) {
    pg.next()
    page = pg.page
    drawContHeader(page)
    y = 790
  }
  page.drawRectangle({ x: L, y: y - totRowH, width: W, height: totRowH, color: TH_BG, borderColor: BOX, borderWidth: 0.7 })
  for (let c = 1; c < cols.length - 1; c++) vLine(page, cols[c], y, y - totRowH, 0.7)
  const tty = y - 11
  page.drawText('Total', { x: cols[1] + 4, y: tty, size: 7.5, font: bold, color: TEXT })
  drawRight(page, String(totalQty), cols[4] - 4, tty, 7.5, bold, TEXT)
  drawRight(page, Rs(totalItemsGst), cols[7] - 4, tty, 7.5, bold, TEXT)
  drawRight(page, Rs(totalItemsAmt), cols[8] - 4, tty, 7.5, bold, TEXT)
  y -= totRowH

  // 6. Bottom 2-Column Split (Tax Summary | Totals + Words + Received/Balance)
  const mode = t.mode || invoice.mode || 'intra'
  const taxSummary = summarizeTaxesByHsn(computedLines, invoice.billType || 'gst', mode, defaultGstRate)
  const grandTotal = Number(t.grandTotal ?? totalItemsAmt)
  const rawGrandTotal = Number(t.rawGrandTotal ?? grandTotal)
  const discount = Number(t.discount || 0)
  const freight = Number(t.freight || 0)
  const loading = Number(t.loading || 0)
  const unloading = Number(t.unloading || 0)
  const subTotal = Math.round((rawGrandTotal - freight - loading - unloading + discount) * 100) / 100
  const roundOff = Math.round((grandTotal - rawGrandTotal) * 100) / 100
  const received = Number(invoice.paidAmount || 0)
  const balance = Math.max(0, Math.round((grandTotal - received) * 100) / 100)

  const wordsLines = wrapTextToLines(amountInWords(grandTotal), 188, 7.5, font)
  const extraChargesCount = (t.discount > 0 ? 1 : 0) + (t.freight > 0 ? 1 : 0) + (t.loading > 0 ? 1 : 0) + (t.unloading > 0 ? 1 : 0)
  const rightPaneH = 13 + extraChargesCount * 13 + 13 + 16 + 13 + Math.max(18, wordsLines.length * 9.5 + 8) + 26
  const leftPaneH = 14 + 24 + Math.max(1, taxSummary.rows.length) * 14 + 15 + 6
  const splitH = Math.max(rightPaneH, leftPaneH)

  const termsText = comp.terms || 'Thank you for doing business with us.'
  const termsLines = wrapTextToLines(termsText, W - 12, 7.5, font)
  const termsH = 14 + Math.max(16, termsLines.length * 9.5 + 8)
  const footerH = 14 + 78

  if (y - (splitH + termsH + footerH) < 25) {
    pg.next()
    page = pg.page
    drawContHeader(page)
    y = 790
  }

  const SPLIT_X = 365
  page.drawRectangle({ x: L, y: y - splitH, width: W, height: splitH, borderColor: BOX, borderWidth: 0.7 })
  vLine(page, SPLIT_X, y, y - splitH, 0.7)

  // Left: Tax Summary
  page.drawText('Tax Summary:', { x: L + 5, y: y - 11, size: 7.5, font: bold, color: TEXT })
  let tsy = y - 15
  const tsHdrH = 24
  const tsCols = taxSummary.inter
    ? [30, 92, 172, 222, 292, 365]
    : [30, 82, 148, 184, 228, 264, 308, 365]

  page.drawRectangle({ x: L, y: tsy - tsHdrH, width: SPLIT_X - L, height: tsHdrH, color: TH_BG, borderColor: BOX, borderWidth: 0.7 })
  if (taxSummary.inter) {
    vLine(page, tsCols[1], tsy, tsy - tsHdrH, 0.7)
    vLine(page, tsCols[2], tsy, tsy - tsHdrH, 0.7)
    vLine(page, tsCols[4], tsy, tsy - tsHdrH, 0.7)
    hLine(page, tsCols[2], tsCols[4], tsy - 12, 0.7)
    vLine(page, tsCols[3], tsy - 12, tsy - tsHdrH, 0.7)

    page.drawText('HSN/ SAC', { x: tsCols[0] + 4, y: tsy - 14, size: 6.8, font: bold, color: TEXT })
    drawRight(page, 'Taxable Amt', tsCols[2] - 4, tsy - 14, 6.8, bold, TEXT)
    drawCenter(page, 'IGST', (tsCols[2] + tsCols[4]) / 2, tsy - 9, 6.8, bold, TEXT)
    drawRight(page, 'Rate(%)', tsCols[3] - 3, tsy - 21, 6.5, bold, TEXT)
    drawRight(page, 'Amt(Rs.)', tsCols[4] - 3, tsy - 21, 6.5, bold, TEXT)
    drawCenter(page, 'Total Tax', (tsCols[4] + tsCols[5]) / 2, tsy - 14, 6.8, bold, TEXT)
  } else {
    vLine(page, tsCols[1], tsy, tsy - tsHdrH, 0.7)
    vLine(page, tsCols[2], tsy, tsy - tsHdrH, 0.7)
    vLine(page, tsCols[4], tsy, tsy - tsHdrH, 0.7)
    vLine(page, tsCols[6], tsy, tsy - tsHdrH, 0.7)
    hLine(page, tsCols[2], tsCols[6], tsy - 12, 0.7)
    vLine(page, tsCols[3], tsy - 12, tsy - tsHdrH, 0.7)
    vLine(page, tsCols[5], tsy - 12, tsy - tsHdrH, 0.7)

    page.drawText('HSN/ SAC', { x: tsCols[0] + 3, y: tsy - 14, size: 6.8, font: bold, color: TEXT })
    drawRight(page, 'Taxable(Rs.)', tsCols[2] - 3, tsy - 14, 6.8, bold, TEXT)
    drawCenter(page, 'CGST', (tsCols[2] + tsCols[4]) / 2, tsy - 9, 6.8, bold, TEXT)
    drawCenter(page, 'SGST', (tsCols[4] + tsCols[6]) / 2, tsy - 9, 6.8, bold, TEXT)
    drawRight(page, 'Rate(%)', tsCols[3] - 2, tsy - 21, 6.3, bold, TEXT)
    drawRight(page, 'Amt', tsCols[4] - 2, tsy - 21, 6.3, bold, TEXT)
    drawRight(page, 'Rate(%)', tsCols[5] - 2, tsy - 21, 6.3, bold, TEXT)
    drawRight(page, 'Amt', tsCols[6] - 2, tsy - 21, 6.3, bold, TEXT)
    drawCenter(page, 'Total Tax', (tsCols[6] + tsCols[7]) / 2, tsy - 14, 6.8, bold, TEXT)
  }
  tsy -= tsHdrH

  for (const r of taxSummary.rows) {
    const rh = 14
    page.drawRectangle({ x: L, y: tsy - rh, width: SPLIT_X - L, height: rh, borderColor: BOX, borderWidth: 0.7 })
    for (let c = 1; c < tsCols.length - 1; c++) vLine(page, tsCols[c], tsy, tsy - rh, 0.7)
    const ry = tsy - 10
    page.drawText(isKaccha ? '-' : String(r.hsn).slice(0, 10), { x: tsCols[0] + 3, y: ry, size: 7, font, color: TEXT })
    drawRight(page, inr(r.taxableAmount), tsCols[2] - 3, ry, 7, font, TEXT)
    if (taxSummary.inter) {
      drawRight(page, r.gstRate.toFixed(1), tsCols[3] - 3, ry, 7, font, TEXT)
      drawRight(page, inr(r.igst), tsCols[4] - 3, ry, 7, font, TEXT)
      drawRight(page, inr(r.totalTax), tsCols[5] - 3, ry, 7, font, TEXT)
    } else {
      drawRight(page, r.halfRate.toFixed(1), tsCols[3] - 2, ry, 7, font, TEXT)
      drawRight(page, inr(r.cgst), tsCols[4] - 2, ry, 7, font, TEXT)
      drawRight(page, r.halfRate.toFixed(1), tsCols[5] - 2, ry, 7, font, TEXT)
      drawRight(page, inr(r.sgst), tsCols[6] - 2, ry, 7, font, TEXT)
      drawRight(page, inr(r.totalTax), tsCols[7] - 3, ry, 7, font, TEXT)
    }
    tsy -= rh
  }

  // Tax Summary TOTAL row
  const tsTotH = 15
  page.drawRectangle({ x: L, y: tsy - tsTotH, width: SPLIT_X - L, height: tsTotH, color: TH_BG, borderColor: BOX, borderWidth: 0.7 })
  for (let c = 1; c < tsCols.length - 1; c++) vLine(page, tsCols[c], tsy, tsy - tsTotH, 0.7)
  const tsTy = tsy - 10.5
  drawCenter(page, 'TOTAL', (tsCols[0] + tsCols[1]) / 2, tsTy, 7, bold, TEXT)
  drawRight(page, inr(taxSummary.totals.taxableAmount), tsCols[2] - 3, tsTy, 7, bold, TEXT)
  if (taxSummary.inter) {
    drawRight(page, inr(taxSummary.totals.igst), tsCols[4] - 3, tsTy, 7, bold, TEXT)
    drawRight(page, inr(taxSummary.totals.totalTax), tsCols[5] - 3, tsTy, 7, bold, TEXT)
  } else {
    drawRight(page, inr(taxSummary.totals.cgst), tsCols[4] - 2, tsTy, 7, bold, TEXT)
    drawRight(page, inr(taxSummary.totals.sgst), tsCols[6] - 2, tsTy, 7, bold, TEXT)
    drawRight(page, inr(taxSummary.totals.totalTax), tsCols[7] - 3, tsTy, 7, bold, TEXT)
  }

  // Right: Sub Total, Round off, Total, Words, Received, Balance
  let ry = y - 10
  const drawKv = (label, val, isBold = false) => {
    const f = isBold ? bold : font
    const sz = isBold ? 8 : 7.5
    page.drawText(label, { x: SPLIT_X + 5, y: ry, size: sz, font: f, color: TEXT })
    page.drawText(':', { x: SPLIT_X + 68, y: ry, size: sz, font: f, color: TEXT })
    drawRight(page, val, R - 5, ry, sz, f, TEXT)
    ry -= 13
  }
  drawKv('Sub Total', Rs(subTotal))
  if (t.discount > 0) drawKv('Discount', '- ' + Rs(t.discount))
  if (t.freight > 0) drawKv('Freight', Rs(t.freight))
  if (t.loading > 0) drawKv('Loading', Rs(t.loading))
  if (t.unloading > 0) drawKv('Unloading', Rs(t.unloading))
  drawKv('Round off', roundOff < 0 ? '- ' + Rs(Math.abs(roundOff)) : Rs(roundOff))

  hLine(page, SPLIT_X, R, ry + 9, 0.7)
  ry -= 2
  drawKv('Total', Rs(grandTotal), true)
  hLine(page, SPLIT_X, R, ry + 9, 0.7)

  const whY = ry + 9
  page.drawRectangle({ x: SPLIT_X, y: whY - 13, width: R - SPLIT_X, height: 13, color: HDR_BG, borderColor: BOX, borderWidth: 0.7 })
  page.drawText('Invoice Amount In Words :', { x: SPLIT_X + 5, y: whY - 9.5, size: 7.5, font: bold, color: TEXT })
  ry = whY - 22
  for (const wl of wordsLines) {
    page.drawText(wl, { x: SPLIT_X + 5, y: ry, size: 7.2, font, color: TEXT })
    ry -= 9.5
  }
  hLine(page, SPLIT_X, R, ry + 5, 0.7)
  ry -= 5
  drawKv('Received', Rs(received))
  drawKv('Balance', Rs(balance))

  y -= splitH

  // 7. Terms And Conditions
  page.drawRectangle({ x: L, y: y - secHdrH, width: W, height: secHdrH, color: HDR_BG, borderColor: BOX, borderWidth: 0.7 })
  page.drawText('Terms And Conditions:', { x: L + 5, y: y - 10, size: 8, font: bold, color: TEXT })
  const termsBodyH = Math.max(16, termsLines.length * 9.5 + 8)
  page.drawRectangle({ x: L, y: y - secHdrH - termsBodyH, width: W, height: termsBodyH, borderColor: BOX, borderWidth: 0.7 })
  let ty = y - secHdrH - 11
  for (const tl of termsLines) {
    page.drawText(tl, { x: L + 5, y: ty, size: 7.5, font, color: TEXT })
    ty -= 9.5
  }
  y -= (secHdrH + termsBodyH)

  // 8. Footer: Bank Details | For Company Authorized Signatory
  page.drawRectangle({ x: L, y: y - secHdrH, width: W, height: secHdrH, color: HDR_BG, borderColor: BOX, borderWidth: 0.7 })
  vLine(page, MID, y, y - secHdrH, 0.7)
  page.drawText('Bank Details:', { x: L + 5, y: y - 10, size: 8, font: bold, color: TEXT })
  const forLabel = `For ${String(comp.name || 'Company')}:`
  const maxForW = R - MID - 10
  let forSize = 8
  while (forSize > 5.8 && bold.widthOfTextAtSize(forLabel, forSize) > maxForW) {
    forSize -= 0.4
  }
  page.drawText(forLabel, { x: MID + 5, y: y - 10, size: forSize, font: bold, color: TEXT })
  y -= secHdrH

  const footBodyH = 78
  page.drawRectangle({ x: L, y: y - footBodyH, width: W, height: footBodyH, borderColor: BOX, borderWidth: 0.7 })
  vLine(page, MID, y, y - footBodyH, 0.7)

  let bankTextX = L + 6
  if (ctx.qrBytes && comp.upiId) {
    try {
      const qrImg = await ctx.doc.embedPng(ctx.qrBytes)
      page.drawImage(qrImg, { x: L + 6, y: y - 58, width: 52, height: 52 })
      // UPI | CLICK TO PAY badge
      page.drawRectangle({ x: L + 6, y: y - 70, width: 15, height: 9, color: WHITE, borderColor: BOX, borderWidth: 0.4 })
      drawCenter(page, 'UPI', L + 6 + 7.5, y - 67.8, 5.2, bold, TEXT)
      page.drawRectangle({ x: L + 21, y: y - 70, width: 37, height: 9, color: GREEN })
      drawCenter(page, 'CLICK TO PAY', L + 21 + 18.5, y - 67.8, 4.4, bold, WHITE)
      bankTextX = L + 65
    } catch (e) { /* ignore QR error */ }
  }

  let bky = y - 13
  const maxBankW = MID - bankTextX - 5
  const bankItems = [
    comp.bankName && `Name: ${comp.bankName}`,
    comp.bankAccount && `Account No.: ${comp.bankAccount}`,
    comp.bankIfsc && `IFSC code: ${comp.bankIfsc}`,
    comp.bankHolder && `Account Holder's Name: ${comp.bankHolder}`
  ].filter(Boolean)
  for (const bi of bankItems) {
    const blines = wrapTextToLines(bi, maxBankW, 7.2, font)
    for (const bl of blines) {
      if (bky > y - footBodyH + 4) {
        page.drawText(bl, { x: bankTextX, y: bky, size: 7.2, font, color: TEXT })
        bky -= 10
      }
    }
  }
  if (!bankItems.length && !comp.upiId) {
    page.drawText('Bank / UPI details not configured', { x: bankTextX, y: bky, size: 7.5, font, color: MUTED })
  }

  drawCenter(page, 'Authorized Signatory', (MID + R) / 2, y - footBodyH + 10, 8, font, TEXT)
}

async function renderMinimal(pg, font, bold, invoice, company, customer, ctx) {
  const { page } = pg
  const width = page.getSize().width
  let y = 812
  page.drawText(String(company.name || '').toUpperCase(), { x: 50, y, size: 16, font: bold, color: C.minimal.a })
  y -= 14
  if (company.address) { page.drawText(String(company.address), { x: 50, y, size: 9, font, color: GRAY }); y -= 12 }
  if (company.phone || company.gstin) { page.drawText([company.phone && 'Ph: ' + company.phone, company.gstin && 'GSTIN: ' + company.gstin].filter(Boolean).join('   '), { x: 50, y, size: 9, font, color: GRAY }); y -= 14 }
  page.drawLine({ start: { x: 50, y }, end: { x: 545, y }, thickness: 0.7, color: LINE })
  y -= 16
  page.drawText(titleFor(invoice) + ' #' + String(invoice.invoiceNo), { x: 50, y, size: 11, font: bold, color: C.minimal.a })
  page.drawText(String(invoice.date), { x: width - 160, y, size: 10, font, color: GRAY })
  y -= 22
  page.drawText('BILLED TO', { x: 50, y, size: 8, font: bold, color: GRAY })
  y -= 13
  page.drawText(String(invoice.customerName || '-'), { x: 50, y, size: 12, font: bold, color: DARK })
  y -= 15
  if (customer?.mobile) { page.drawText(String(customer.mobile), { x: 50, y, size: 9, font, color: GRAY }); y -= 12 }
  if (invoice.billType !== 'kaccha' && customer?.gstin) { page.drawText('GSTIN: ' + String(customer.gstin), { x: 50, y, size: 9, font, color: GRAY }); y -= 12 }
  y -= 8
  y = drawItemsTable(pg, font, bold, y, invoice.items, { item: 50, hsn: 280, qty: 345, rate: 415, amt: 495 }, false)
  y -= 6
  y = drawTotals(pg, font, bold, y, invoice.totals, C.minimal.a)
  y = await drawBankQr(pg, font, bold, y, company, invoice.totals.grandTotal, 'INV-' + invoice.invoiceNo, ctx.qrBytes, C.minimal.a, ctx.doc)
  y = drawTransport(pg, font, bold, y - 4, invoice.transport)
  page.drawText('Thanks for your business.', { x: 50, y: 60, size: 9, font: bold, color: C.minimal.a })
}

async function renderTransport(pg, font, bold, invoice, company, customer, ctx) {
  const { page } = pg
  const width = page.getSize().width
  page.drawRectangle({ x: 0, y: 760, width: width, height: 82, color: C.transport.b })
  let y = 806
  page.drawText(String(company.name || ''), { x: 50, y, size: 20, font: bold, color: WHITE })
  y -= 14
  if (company.address) { page.drawText(String(company.address), { x: 50, y, size: 9, font, color: rgb(0.97, 0.92, 0.85) }); y -= 12 }
  if (company.phone) { page.drawText('Phone: ' + String(company.phone), { x: 50, y, size: 9, font, color: rgb(0.97, 0.92, 0.85) }); y -= 12 }
  if (company.gstin) { page.drawText('GSTIN: ' + String(company.gstin), { x: 50, y, size: 9, font, color: rgb(0.97, 0.92, 0.85) }); y -= 12 }
  page.drawText(titleFor(invoice), { x: width - 200, y: 806, size: 15, font: bold, color: WHITE })
  page.drawText('#' + String(invoice.invoiceNo) + '  ·  ' + String(invoice.date), { x: width - 200, y: 786, size: 10, font, color: rgb(0.97, 0.92, 0.85) })
  y = 740
  const tr = invoice.transport || {}
  page.drawRectangle({ x: 50, y: y - 8, width: 495, height: 2, color: C.transport.a })
  page.drawText('DELIVERY / TRANSPORT / BHADA DETAILS', { x: 50, y, size: 10, font: bold, color: C.transport.a })
  y -= 16
  const fields = [
    ['Vehicle', tr.vehicleNo || '—'],
    ['Driver', tr.driverName ? tr.driverName + (tr.driverMobile ? ' (' + tr.driverMobile + ')' : '') : '—'],
    ['Site', tr.site || '—'],
    ['LR / Challan', tr.lrNo || '—'],
    ['Freight/Bhada', invoice.totals.freight > 0 ? Rs(invoice.totals.freight) : '—'],
    ['Loading', invoice.totals.loading > 0 ? Rs(invoice.totals.loading) : '—']
  ]
  const colW = 248
  for (let i = 0; i < fields.length; i += 2) {
    const [lab, val] = fields[i]
    const x1 = 50
    page.drawText(lab + ': ', { x: x1, y, size: 9, font, color: GRAY })
    page.drawText(String(val).slice(0, 30), { x: x1 + 58, y, size: 9, font: bold, color: DARK })
    const f2 = fields[i + 1]
    if (f2) {
      const x2 = x1 + colW
      page.drawText(f2[0] + ': ', { x: x2, y, size: 9, font, color: GRAY })
      page.drawText(String(f2[1]).slice(0, 30), { x: x2 + 58, y, size: 9, font: bold, color: DARK })
    }
    y -= 14
  }
  y -= 10
  page.drawText('Bill To:', { x: 50, y, size: 9, font: bold, color: DARK })
  y -= 14
  page.drawText(String(invoice.customerName || '-'), { x: 50, y, size: 12, font: bold, color: DARK })
  y -= 15
  if (customer?.mobile) { page.drawText('Mobile: ' + String(customer.mobile), { x: 50, y, size: 9, font, color: GRAY }); y -= 13 }
  if (invoice.billType !== 'kaccha' && customer?.gstin) { page.drawText('GSTIN: ' + String(customer.gstin), { x: 50, y, size: 9, font, color: GRAY }); y -= 13 }
  y -= 8
  y = drawItemsTable(pg, font, bold, y, invoice.items, { item: 50, hsn: 280, qty: 345, rate: 415, amt: 495 }, true, C.transport.a)
  y -= 8
  y = drawTotals(pg, font, bold, y, invoice.totals, C.transport.a)
  y = await drawBankQr(pg, font, bold, y, company, invoice.totals.grandTotal, 'INV-' + invoice.invoiceNo, ctx.qrBytes, C.transport.a, ctx.doc)
  page.drawText('Thank you for your business!', { x: 50, y: 60, size: 10, font: bold, color: C.transport.a })
}

const RENDERERS = {
  classic: renderClassic,
  modern: renderModern,
  premium: renderPremium,
  minimal: renderMinimal,
  transport: renderTransport
}

export async function buildInvoicePdf(invoice, company, customer, templateId = 'premium') {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  wrapPageAndFonts(doc, font, bold)
  const pg = pager(doc)

  // Reconcile calculations via canonical calcBill so line items and totals NEVER diverge
  const hasExistingRoundOff = invoice.totals?.rawGrandTotal !== undefined &&
    invoice.totals?.grandTotal !== undefined &&
    Math.abs(Number(invoice.totals.grandTotal) - Number(invoice.totals.rawGrandTotal)) > 0.001
  const canonicalTotals = calcBill(invoice.items, {
    gstRate: invoice.totals?.gstRate ?? company?.gstRate ?? 18,
    discount: invoice.totals?.discount ?? invoice.discount ?? 0,
    transport: invoice.transport || {},
    billType: invoice.billType || 'gst',
    mode: invoice.totals?.mode || invoice.mode || 'intra',
    priceIncludesTax: invoice.totals?.priceIncludesTax ?? invoice.priceIncludesTax ?? false,
    roundToRupee: invoice.totals?.roundToRupee ?? invoice.roundToRupee ?? hasExistingRoundOff
  })

  const resolvedInvoice = {
    ...invoice,
    items: canonicalTotals.lines,
    totals: canonicalTotals
  }

  const ctx = { qrBytes: null, doc }
  if (company?.upiId) {
    try {
      const url = await upiQrDataUrl(company, resolvedInvoice.totals.grandTotal, 'INV-' + resolvedInvoice.invoiceNo)
      if (url) ctx.qrBytes = dataUrlToBytes(url)
    } catch (e) { /* QR optional */ }
  }
  const renderer = RENDERERS[templateId] || RENDERERS.premium
  await renderer(pg, font, bold, resolvedInvoice, company || {}, customer || {}, ctx)
  if (resolvedInvoice.status === 'cancelled') drawCancelled(doc, font, bold)
  return doc.save()
}

export async function buildKhataPdf(customer, invoices, payments, company) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  wrapPageAndFonts(doc, font, bold)
  const pg = pager(doc)
  let { page } = pg
  let y = 812
  page.drawText(String(company?.name || ''), { x: 50, y, size: 18, font: bold, color: C.classic.a })
  y -= 16
  page.drawText('KHATA STATEMENT', { x: 50, y, size: 11, font: bold, color: DARK })
  y -= 18
  page.drawText('Customer: ' + String(customer?.name || ''), { x: 50, y, size: 12, font: bold, color: DARK })
  y -= 14
  if (customer?.mobile) { page.drawText('Mobile: ' + String(customer.mobile), { x: 50, y, size: 9, font, color: GRAY }); y -= 12 }
  if (customer?.gstin) { page.drawText('GSTIN: ' + String(customer.gstin), { x: 50, y, size: 9, font, color: GRAY }); y -= 12 }
  y -= 10
  page.drawRectangle({ x: 50, y: y - 2, width: 495, height: 18, color: C.classic.a })
  page.drawText('DATE', { x: 52, y, size: 9, font: bold, color: WHITE })
  page.drawText('PARTICULARS', { x: 130, y, size: 9, font: bold, color: WHITE })
  page.drawText('BILL', { x: 400, y, size: 9, font: bold, color: WHITE })
  page.drawText('PAID', { x: 450, y, size: 9, font: bold, color: WHITE })
  page.drawText('BALANCE', { x: 500, y, size: 9, font: bold, color: WHITE })
  y -= 16
  const all = [
    ...(invoices || []).map((i) => ({ date: i.date, desc: 'Bill #' + i.invoiceNo + (i.billType === 'kaccha' ? ' (Non-GST)' : ''), bill: i.totals?.grandTotal || 0, paid: 0 })),
    ...(payments || []).map((p) => ({ date: p.date, desc: 'Payment (' + (p.mode || '') + ')', bill: 0, paid: p.amount }))
  ].sort((a, b) => String(a.date).localeCompare(String(b.date)))
  let running = 0
  for (const row of all) {
    if (y < 100) { pg.next(); y = 780; page = pg.page }
    running += (row.bill || 0) - (row.paid || 0)
    page.drawText(String(row.date || ''), { x: 52, y, size: 9, font })
    page.drawText(String(row.desc).slice(0, 44), { x: 130, y, size: 9, font })
    page.drawText(row.bill ? Rs(row.bill) : '', { x: 400, y, size: 9, font })
    page.drawText(row.paid ? Rs(row.paid) : '', { x: 450, y, size: 9, font })
    page.drawText(Rs(running), { x: 500, y, size: 9, font, color: running > 0 ? rgb(0.7, 0.2, 0.2) : DARK })
    page.drawLine({ start: { x: 50, y: y - 2 }, end: { x: 545, y: y - 2 }, thickness: 0.3, color: LINE })
    y -= 16
  }
  y -= 6
  page.drawText('Closing Balance: ' + Rs(running), { x: 50, y, size: 11, font: bold, color: running > 0 ? rgb(0.7, 0.2, 0.2) : C.classic.a })
  return doc.save()
}