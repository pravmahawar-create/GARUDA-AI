import { Capacitor } from '@capacitor/core'
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { formatINR, formatDDMMYYYY, formatDinTareekh, amountInWordsINR } from './format.js'
import { getDefaultBankAccount, getStateFromGstin, buildHsnSummary, resolveInvoiceDelivery } from './calc.js'

export function isNativeApp() {
  try {
    return Boolean(Capacitor?.isNativePlatform?.())
  } catch {
    return false
  }
}

function browserDownloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

function browserDownload(content, filename, mimeType) {
  browserDownloadBlob(new Blob([content], { type: mimeType }), filename)
}

export function sanitizeFileName(name) {
  return String(name || 'document.txt').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 80)
}

function bytesToBase64(bytes) {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

function base64ToBytes(base64) {
  const clean = String(base64 || '').replace(/^data:[^;]+;base64,/, '')
  const binary = atob(clean)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function concatUint8(parts) {
  const total = parts.reduce((s, p) => s + p.length, 0)
  const out = new Uint8Array(total)
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}

/**
 * Pure-JS zero-dependency valid PDF-1.4 wrapper around a JPEG image.
 * Produces an A4 portrait page (595.28 x 841.89 pt) fitting the image cleanly.
 */
export function buildPdfFromJpegBytes(jpegBytes, imgWidth, imgHeight) {
  const enc = new TextEncoder()
  const pageW = 595.28
  const pageH = 841.89
  const margin = 16
  const maxW = pageW - margin * 2
  const maxH = pageH - margin * 2
  const ratio = Math.min(maxW / imgWidth, maxH / imgHeight)
  const drawW = imgWidth * ratio
  const drawH = imgHeight * ratio
  const drawX = (pageW - drawW) / 2
  const drawY = pageH - margin - drawH

  const contentStream = `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm\n/Im0 Do\nQ\n`
  const contentBytes = enc.encode(contentStream)

  const header = enc.encode('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n')
  const objects = []
  const pushObj = (bodyParts) => {
    const num = objects.length + 1
    const parts = [enc.encode(`${num} 0 obj\n`), ...bodyParts, enc.encode('\nendobj\n')]
    objects.push(concatUint8(parts))
    return num
  }

  // 1: Catalog
  pushObj([enc.encode('<< /Type /Catalog /Pages 2 0 R >>')])
  // 2: Pages
  pushObj([enc.encode('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')])
  // 3: Page
  pushObj([
    enc.encode(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] ` +
      `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`
    )
  ])
  // 4: JPEG XObject
  pushObj([
    enc.encode(
      `<< /Type /XObject /Subtype /Image /Width ${Math.round(imgWidth)} /Height ${Math.round(imgHeight)} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
    ),
    jpegBytes,
    enc.encode('\nendstream')
  ])
  // 5: Content stream
  pushObj([
    enc.encode(`<< /Length ${contentBytes.length} >>\nstream\n`),
    contentBytes,
    enc.encode('endstream')
  ])

  const offsets = [0]
  let cursor = header.length
  for (const obj of objects) {
    offsets.push(cursor)
    cursor += obj.length
  }

  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${cursor}\n%%EOF`

  return concatUint8([header, ...objects, enc.encode(xref + trailer)])
}

/**
 * Save & share a UTF-8 text file (JSON backup, GSTR-1 CSV, HTML statement).
 * Uses Capacitor Filesystem + Share on Android APK, and clean Blob download on web.
 */
export async function saveAndShareTextFile({
  content,
  filename,
  mimeType = 'text/plain;charset=utf-8',
  title = 'Export File',
  text = ''
}) {
  const safeName = sanitizeFileName(filename)
  if (isNativeApp()) {
    const written = await Filesystem.writeFile({
      path: safeName,
      data: content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true
    })
    await Share.share({
      title: title || safeName,
      text: text || title || safeName,
      files: [written.uri],
      dialogTitle: title || 'Share / Save File'
    })
    return { mode: 'native', uri: written.uri, filename: safeName }
  }
  browserDownload(content, safeName, mimeType)
  return { mode: 'browser', filename: safeName }
}

/**
 * Save & share a binary file (PDF / PNG / JPEG) using base64 payload.
 * On Android APK: writes to Cache via Capacitor Filesystem and attaches REAL file via Share.
 * On web browsers: uses navigator.share({ files }) if supported, otherwise downloads file.
 */
export async function saveAndShareBinaryFile({
  base64Data,
  filename,
  mimeType = 'application/pdf',
  title = 'Invoice PDF',
  text = ''
}) {
  const safeName = sanitizeFileName(filename)
  const cleanB64 = String(base64Data || '').replace(/^data:[^;]+;base64,/, '')

  if (isNativeApp()) {
    const written = await Filesystem.writeFile({
      path: safeName,
      data: cleanB64,
      directory: Directory.Cache,
      recursive: true
    })
    await Share.share({
      title: title || safeName,
      text: text || title || safeName,
      files: [written.uri],
      dialogTitle: title || 'Share Invoice'
    })
    return { mode: 'native', uri: written.uri, filename: safeName }
  }

  const bytes = base64ToBytes(cleanB64)
  const blob = new Blob([bytes], { type: mimeType })
  const file = typeof File !== 'undefined' ? new File([blob], safeName, { type: mimeType }) : null
  if (file && navigator?.canShare?.({ files: [file] })) {
    await navigator.share({
      title: title || safeName,
      text: text || '',
      files: [file]
    })
    return { mode: 'web-share', filename: safeName }
  }

  browserDownloadBlob(blob, safeName)
  return { mode: 'browser-download', filename: safeName }
}

// ---- High-Res A4 Canvas Renderer for Vyapar-style Tax Invoice / Kaccha Bill ----

function fmtNum(val, decimals = 2) {
  const n = Number(val)
  if (!Number.isFinite(n)) return (0).toFixed(decimals)
  const fixed = n.toFixed(decimals)
  const [intPart, decPart] = fixed.split('.')
  let formatted = intPart
  if (intPart.length > 3) {
    formatted = `${intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${intPart.slice(-3)}`
  }
  return decPart !== undefined ? `${formatted}.${decPart}` : formatted
}

function wrapText(ctx, text, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const lines = []
  let line = words[0]
  for (let i = 1; i < words.length; i += 1) {
    const test = `${line} ${words[i]}`
    if (ctx.measureText(test).width <= maxWidth) {
      line = test
    } else {
      lines.push(line)
      line = words[i]
    }
  }
  lines.push(line)
  return lines
}

function loadImage(dataUrl) {
  return new Promise((resolve) => {
    if (!dataUrl) return resolve(null)
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = dataUrl
  })
}

export async function renderInvoiceToCanvas({ invoice, company, party, qrDataUrl }) {
  const W = 1240
  const pad = 44
  const innerW = W - pad * 2
  const isGst = invoice?.billType === 'gst'
  const isInter = invoice?.mode === 'inter'
  const items = Array.isArray(invoice?.items) ? invoice.items : []
  const hsnSummary = isGst ? buildHsnSummary(items) : []
  // Dynamic canvas height prevents clipping on long bills (>14 items) and avoids dropping items.
  const estimatedRowH = isGst ? 60 : 50
  const estimatedHsnH = isGst && hsnSummary.length > 0 ? 110 + hsnSummary.length * 28 : 60
  const estimatedItemsH = Math.max(340, items.length * estimatedRowH)
  const H = Math.max(1754, 760 + estimatedItemsH + estimatedHsnH + 340)
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')

  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, W, H)

  const FONT = 'Arial, "Segoe UI", Roboto, "Noto Sans Devanagari", sans-serif'
  const DARK = '#0F172A'
  const BORDER_OUTER = '#1E293B'
  const BORDER_INNER = '#CBD5E1'
  const HEADER_BG = '#F1F5F9'
  const ZEBRA_BG = '#F8FAFC'
  const MUTED = '#64748B'
  const BODY = '#334155'

  const balance = Math.max(0, Math.round((Number(invoice?.grandTotal) || 0) - (Number(invoice?.paidAmount) || 0)))
  const billGstin = invoice?.partyGstin || party?.gstin || ''
  const billMobile = invoice?.partyMobile || party?.mobile || ''
  const sellerState = getStateFromGstin(company?.gstin)
  const buyerState = getStateFromGstin(billGstin)
  const { placeOfDelivery, shipToAddress, deliveryDate, billAddress } = resolveInvoiceDelivery(invoice, party)
  const hasExplicitBankKey = Boolean(invoice && Object.prototype.hasOwnProperty.call(invoice, 'bankDetails'))
  const bank = hasExplicitBankKey ? invoice.bankDetails : getDefaultBankAccount(company)

  const drawText = (txt, x, y, size = 18, weight = '400', color = DARK, align = 'left') => {
    ctx.font = `${weight} ${size}px ${FONT}`
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.textBaseline = 'top'
    ctx.fillText(String(txt ?? ''), x, y)
  }

  const hLine = (x1, x2, yPos, color = BORDER_INNER, width = 1.5) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(x1, yPos)
    ctx.lineTo(x2, yPos)
    ctx.stroke()
  }

  const vLine = (xPos, y1, y2, color = BORDER_INNER, width = 1.5) => {
    ctx.strokeStyle = color
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(xPos, y1)
    ctx.lineTo(xPos, y2)
    ctx.stroke()
  }

  // Title Bar
  let y = 32
  if (company?.shortCode) drawText(company.shortCode, pad, y + 10, 14, '700', MUTED, 'left')
  drawText(isGst ? 'TAX INVOICE' : 'ESTIMATE / KACCHA BILL', W / 2, y, 26, '800', DARK, 'center')
  drawText(isGst ? 'Original for Recipient' : 'Non-GST Bill', W - pad, y + 10, 14, '600', '#475569', 'right')
  y += 40
  hLine(pad, W - pad, y, DARK, 3)
  y += 10

  const outerTop = y

  // 1. Seller Header
  y += 16
  ctx.font = `800 29px ${FONT}`
  for (const ln of wrapText(ctx, company?.name || 'GARUDA TradeOS', innerW - 40).slice(0, 2)) {
    drawText(ln, pad + 20, y, 29, '800', DARK)
    y += 35
  }
  y += 2
  if (company?.address) {
    ctx.font = `400 16.5px ${FONT}`
    for (const ln of wrapText(ctx, company.address, innerW - 40).slice(0, 2)) {
      drawText(ln, pad + 20, y, 16.5, '400', '#475569')
      y += 22
    }
  }
  y += 4
  const metaLeft = [
    company?.phone ? `Phone: ${company.phone}` : '',
    isGst && company?.gstin ? `GSTIN: ${company.gstin}` : ''
  ].filter(Boolean)
  const metaRight = [
    company?.email ? `Email: ${company.email}` : '',
    sellerState ? `State: ${sellerState.code}-${sellerState.name}` : ''
  ].filter(Boolean)
  const rowsCount = Math.max(metaLeft.length, metaRight.length)
  for (let i = 0; i < rowsCount; i += 1) {
    if (metaLeft[i]) drawText(metaLeft[i], pad + 20, y, 16, '600', BODY)
    if (metaRight[i]) drawText(metaRight[i], W - pad - 20, y, 16, '600', BODY, 'right')
    y += 22
  }
  y += 12
  hLine(pad, W - pad, y, BORDER_OUTER, 2)

  // 2. Bill To | Invoice Details
  const midX = pad + Math.round(innerW * 0.52)
  const sec2Top = y
  ctx.fillStyle = HEADER_BG
  ctx.fillRect(pad, y, innerW, 30)
  drawText('BILL TO', pad + 16, y + 8, 13.5, '800', BODY)
  drawText('INVOICE DETAILS', midX + 16, y + 8, 13.5, '800', BODY)
  hLine(pad, W - pad, y + 30, BORDER_INNER, 1.5)

  let ly = y + 40
  ctx.font = `800 20px ${FONT}`
  for (const ln of wrapText(ctx, invoice?.partyName || 'Cash Customer', midX - pad - 32).slice(0, 2)) {
    drawText(ln, pad + 16, ly, 20, '800', DARK)
    ly += 25
  }
  ly += 2
  if (billAddress) {
    ctx.font = `400 15.5px ${FONT}`
    for (const ln of wrapText(ctx, billAddress, midX - pad - 32).slice(0, 2)) {
      drawText(ln, pad + 16, ly, 15.5, '400', BODY)
      ly += 21
    }
  }
  if (billMobile) {
    drawText(`Phone: ${billMobile}`, pad + 16, ly, 15, '600', BODY)
    ly += 21
  }
  if (buyerState || billGstin) {
    const line = [buyerState ? `State: ${buyerState.code}-${buyerState.name}` : '', billGstin ? `GSTIN: ${billGstin}` : '']
      .filter(Boolean)
      .join('   ·   ')
    drawText(line, pad + 16, ly, 14.5, '700', DARK)
    ly += 20
  }

  let ry = y + 40
  const kvRight = (label, val) => {
    drawText(label, midX + 16, ry, 14.5, '600', MUTED)
    ctx.font = `700 15px ${FONT}`
    const valLines = wrapText(ctx, val, W - pad - midX - 165).slice(0, 2)
    valLines.forEach((ln, idx) => {
      drawText(ln, midX + 150, ry + idx * 19, 15, '700', DARK)
    })
    ry += Math.max(22, valLines.length * 19 + 4)
  }

  kvRight('Invoice No', invoice?.invoiceNo || '-')
  kvRight('Date', `${formatDDMMYYYY(invoice?.date)} (${formatDinTareekh(invoice?.date).split(',')[0]})`)
  const placeOfSupplyClean = buyerState
    ? `${buyerState.code}-${buyerState.name}`
    : placeOfDelivery || (sellerState ? `${sellerState.code}-${sellerState.name}` : '')
  if (placeOfSupplyClean) kvRight('Place of Supply', placeOfSupplyClean)
  if (invoice?.poNo) kvRight('PO No.', invoice.poNo)
  if (invoice?.ewayBillNo) kvRight('E-Way Bill', invoice.ewayBillNo)
  if (invoice?.lrNo) kvRight('LR / GR No.', invoice.lrNo)

  y = Math.max(ly, ry, sec2Top + 124) + 12
  vLine(midX, sec2Top, y, BORDER_INNER, 1.5)
  hLine(pad, W - pad, y, BORDER_INNER, 1.5)

  // 2b. Ship To | Dispatch Details (no duplicate clutter)
  const secShipTop = y
  ctx.fillStyle = HEADER_BG
  ctx.fillRect(pad, y, innerW, 28)
  drawText('SHIP TO / DELIVERY ADDRESS', pad + 16, y + 7, 13.5, '800', BODY)
  drawText('DISPATCH DETAILS', midX + 16, y + 7, 13.5, '800', BODY)
  hLine(pad, W - pad, y + 28, BORDER_INNER, 1.5)

  let sly = y + 38
  ctx.font = `700 15.5px ${FONT}`
  const shipLines = wrapText(ctx, shipToAddress || '—', midX - pad - 32).slice(0, 3)
  for (const ln of shipLines) {
    drawText(ln, pad + 16, sly, 15.5, '700', DARK)
    sly += 20
  }
  if (
    shipToAddress &&
    billAddress &&
    shipToAddress.trim().toLowerCase() === billAddress.trim().toLowerCase()
  ) {
    drawText('(Same as billing address)', pad + 16, sly, 13, '400', MUTED)
    sly += 18
  }

  let sry = y + 38
  const kvDispatch = (label, val) => {
    drawText(label, midX + 16, sry, 14.5, '600', MUTED)
    ctx.font = `700 14.5px ${FONT}`
    const valLines = wrapText(ctx, val, W - pad - midX - 165).slice(0, 2)
    valLines.forEach((ln, idx) => {
      drawText(ln, midX + 150, sry + idx * 19, 14.5, '700', DARK)
    })
    sry += Math.max(22, valLines.length * 19 + 4)
  }
  kvDispatch('Vehicle No.', invoice?.vehicleNo || '—')
  kvDispatch(
    'Delivery Date',
    deliveryDate ? `${formatDDMMYYYY(deliveryDate)} (${formatDinTareekh(deliveryDate).split(',')[0]})` : '—'
  )
  const showDistinctDeliveryLoc =
    Boolean(placeOfDelivery) &&
    placeOfDelivery.trim().toLowerCase() !== (shipToAddress || '').trim().toLowerCase()
  if (showDistinctDeliveryLoc) {
    kvDispatch('Delivery Loc.', placeOfDelivery)
  }

  y = Math.max(sly, sry, secShipTop + 86) + 10
  vLine(midX, secShipTop, y, BORDER_INNER, 1.5)
  hLine(pad, W - pad, y, BORDER_INNER, 1.5)

  // 3. Items Table
  const cols = isGst
    ? [
        { label: '#', w: 50, align: 'center' },
        { label: 'ITEM DESCRIPTION', w: 342, align: 'left' },
        { label: 'HSN/SAC', w: 120, align: 'center' },
        { label: 'QTY', w: 100, align: 'right' },
        { label: 'UNIT', w: 72, align: 'center' },
        { label: 'RATE (₹)', w: 156, align: 'right' },
        { label: 'GST (₹)', w: 146, align: 'right' },
        { label: 'AMOUNT (₹)', w: 166, align: 'right' }
      ]
    : [
        { label: '#', w: 56, align: 'center' },
        { label: 'ITEM DESCRIPTION', w: 566, align: 'left' },
        { label: 'QTY', w: 120, align: 'right' },
        { label: 'UNIT', w: 90, align: 'center' },
        { label: 'RATE (₹)', w: 155, align: 'right' },
        { label: 'AMOUNT (₹)', w: 165, align: 'right' }
      ]

  const drawTableHeader = (topY) => {
    const h = 40
    ctx.fillStyle = HEADER_BG
    ctx.fillRect(pad, topY, innerW, h)
    let cx = pad
    for (const c of cols) {
      const tx = c.align === 'center' ? cx + c.w / 2 : c.align === 'right' ? cx + c.w - 10 : cx + 10
      drawText(c.label, tx, topY + 13, 13.5, '800', BODY, c.align)
      cx += c.w
      if (cx < W - pad - 1) vLine(cx, topY, topY + h, BORDER_INNER, 1.5)
    }
    hLine(pad, W - pad, topY + h, '#94A3B8', 2)
    return topY + h
  }

  y = drawTableHeader(y)
  const itemsStartY = y
  let totalQty = 0
  let totalGst = 0
  let totalLine = 0

  for (let idx = 0; idx < items.length; idx += 1) {
    const it = items[idx]
    const qty = Number(it.qty) || 0
    const lineGst = Number(it.gstAmount ?? (Number(it.cgst || 0) + Number(it.sgst || 0) + Number(it.igst || 0))) || 0
    const lineAmt = Number(it.lineTotal ?? ((Number(it.taxableValue ?? it.rawAmount) || 0) + lineGst)) || 0
    totalQty += qty
    totalGst += lineGst
    totalLine += lineAmt

    ctx.font = `700 15.5px ${FONT}`
    const nameLines = wrapText(ctx, it.name || '-', cols[1].w - 20).slice(0, 2)
    const rowH = Math.max(isGst ? 50 : 42, nameLines.length * 20 + 20)

    if (idx % 2 === 1) {
      ctx.fillStyle = ZEBRA_BG
      ctx.fillRect(pad, y, innerW, rowH)
    }

    let cx = pad
    cols.forEach((c, ci) => {
      const tx = c.align === 'center' ? cx + c.w / 2 : c.align === 'right' ? cx + c.w - 10 : cx + 10
      if (ci === 0) {
        drawText(String(idx + 1), tx, y + 14, 14.5, '400', MUTED, c.align)
      } else if (ci === 1) {
        nameLines.forEach((ln, li) => drawText(ln, tx, y + 12 + li * 20, 15.5, '700', DARK, c.align))
      } else if (isGst && ci === 2) {
        drawText(it.hsn || '—', tx, y + 14, 14, '400', BODY, c.align)
      } else if ((isGst && ci === 3) || (!isGst && ci === 2)) {
        drawText(String(qty), tx, y + 14, 14.5, '600', DARK, c.align)
      } else if ((isGst && ci === 4) || (!isGst && ci === 3)) {
        drawText(it.unit || '-', tx, y + 14, 14, '400', '#475569', c.align)
      } else if ((isGst && ci === 5) || (!isGst && ci === 4)) {
        drawText(`₹ ${fmtNum(it.rate, 2)}`, tx, y + 14, 14.5, '400', DARK, c.align)
      } else if (isGst && ci === 6) {
        drawText(`₹ ${fmtNum(lineGst, 2)}`, tx, y + 10, 14, '400', DARK, c.align)
        drawText(`(${it.gstRate || 0}%)`, tx, y + 28, 12, '400', MUTED, c.align)
      } else {
        drawText(`₹ ${fmtNum(lineAmt, 2)}`, tx, y + 14, 15, '700', DARK, c.align)
      }
      cx += c.w
      if (cx < W - pad - 1) vLine(cx, y, y + rowH, '#E2E8F0', 1)
    })
    y += rowH
    hLine(pad, W - pad, y, '#E2E8F0', 1)
  }

  // Fill clean vertical lines to maintain balanced A4 proportion
  const minItemsBottom = Math.max(y, itemsStartY + 340)
  if (minItemsBottom > y) {
    let cx = pad
    for (let i = 0; i < cols.length - 1; i += 1) {
      cx += cols[i].w
      vLine(cx, y, minItemsBottom, '#E2E8F0', 1)
    }
    y = minItemsBottom
  }

  // Total Row
  ctx.fillStyle = HEADER_BG
  ctx.fillRect(pad, y, innerW, 42)
  hLine(pad, W - pad, y, BODY, 2)
  hLine(pad, W - pad, y + 42, BODY, 2)
  drawText('Total', pad + cols[0].w + 10, y + 12, 16, '800', DARK)
  const qtyColX = pad + cols.slice(0, isGst ? 4 : 3).reduce((s, c) => s + c.w, 0)
  drawText(String(Number(totalQty.toFixed(4))), qtyColX - 10, y + 12, 15.5, '800', DARK, 'right')
  if (isGst) {
    const gstColX = pad + cols.slice(0, 7).reduce((s, c) => s + c.w, 0)
    drawText(`₹ ${fmtNum(totalGst, 2)}`, gstColX - 10, y + 12, 15, '800', DARK, 'right')
  }
  drawText(`₹ ${fmtNum(totalLine, 2)}`, W - pad - 10, y + 12, 16, '800', DARK, 'right')
  y += 42

  // 4. HSN Tax Summary Table (left) | Totals (right)
  const splitX = pad + Math.round(innerW * 0.62)
  const sumTop = y
  let sumLY = y

  if (isGst && hsnSummary.length > 0) {
    const tW = splitX - pad
    ctx.fillStyle = HEADER_BG
    ctx.fillRect(pad, sumLY, tW, 28)
    drawText('HSN / TAX SUMMARY', pad + 14, sumLY + 7, 12.5, '800', BODY)
    sumLY += 28
    hLine(pad, splitX, sumLY, BORDER_INNER, 1.2)

    const hsnCols = isInter
      ? [
          { label: 'HSN/SAC', w: Math.round(tW * 0.20), align: 'left' },
          { label: 'TAXABLE', w: Math.round(tW * 0.26), align: 'right' },
          { label: 'IGST %', w: Math.round(tW * 0.12), align: 'right' },
          { label: 'IGST AMT', w: Math.round(tW * 0.21), align: 'right' },
          { label: 'TAX', w: tW - Math.round(tW * 0.79), align: 'right' }
        ]
      : [
          { label: 'HSN/SAC', w: Math.round(tW * 0.18), align: 'left' },
          { label: 'TAXABLE', w: Math.round(tW * 0.24), align: 'right' },
          { label: 'CGST', w: Math.round(tW * 0.19), align: 'right' },
          { label: 'SGST', w: Math.round(tW * 0.19), align: 'right' },
          { label: 'TAX', w: tW - Math.round(tW * 0.80), align: 'right' }
        ]

    // Sub-header row
    ctx.fillStyle = '#F8FAFC'
    ctx.fillRect(pad, sumLY, tW, 28)
    let hx = pad
    for (const c of hsnCols) {
      const tx = c.align === 'right' ? hx + c.w - 8 : hx + 8
      drawText(c.label, tx, sumLY + 8, 11.2, '700', '#475569', c.align)
      hx += c.w
      if (hx < splitX - 1) vLine(hx, sumLY, sumLY + 28, '#E2E8F0', 1)
    }
    sumLY += 28
    hLine(pad, splitX, sumLY, BORDER_INNER, 1.2)

    let totTaxable = 0
    let totCgst = 0
    let totSgst = 0
    let totIgst = 0
    let totTax = 0

    for (const h of hsnSummary) {
      totTaxable += Number(h.taxable) || 0
      totCgst += Number(h.cgst) || 0
      totSgst += Number(h.sgst) || 0
      totIgst += Number(h.igst) || 0
      totTax += Number(h.totalTax) || 0

      hx = pad
      const rowVals = isInter
        ? [h.hsn, fmtNum(h.taxable, 2), `${Number(h.gstRate).toFixed(1)}%`, fmtNum(h.igst, 2), fmtNum(h.totalTax, 2)]
        : [h.hsn, fmtNum(h.taxable, 2), fmtNum(h.cgst, 2), fmtNum(h.sgst, 2), fmtNum(h.totalTax, 2)]

      hsnCols.forEach((c, ci) => {
        const tx = c.align === 'right' ? hx + c.w - 8 : hx + 8
        drawText(rowVals[ci], tx, sumLY + 7, 11.8, ci === hsnCols.length - 1 ? '700' : '400', DARK, c.align)
        hx += c.w
        if (hx < splitX - 1) vLine(hx, sumLY, sumLY + 26, '#E2E8F0', 1)
      })
      sumLY += 26
      hLine(pad, splitX, sumLY, '#E2E8F0', 1)
    }

    // HSN Total row
    ctx.fillStyle = HEADER_BG
    ctx.fillRect(pad, sumLY, tW, 28)
    hx = pad
    const totVals = isInter
      ? ['TOTAL', fmtNum(totTaxable, 2), '', fmtNum(totIgst, 2), fmtNum(totTax, 2)]
      : ['TOTAL', fmtNum(totTaxable, 2), fmtNum(totCgst, 2), fmtNum(totSgst, 2), fmtNum(totTax, 2)]
    hsnCols.forEach((c, ci) => {
      const tx = c.align === 'right' ? hx + c.w - 8 : hx + 8
      if (totVals[ci]) drawText(totVals[ci], tx, sumLY + 7, 11.8, '800', DARK, c.align)
      hx += c.w
    })
    sumLY += 28
    hLine(pad, splitX, sumLY, BORDER_INNER, 1.2)
  } else {
    drawText('Estimate / Non-GST Bill', pad + 16, sumLY + 16, 15, '600', '#475569')
    sumLY += 44
  }

  if (invoice?.notes) {
    sumLY += 10
    ctx.font = `400 13.5px ${FONT}`
    for (const ln of wrapText(ctx, `Note: ${invoice.notes}`, splitX - pad - 28).slice(0, 3)) {
      drawText(ln, pad + 14, sumLY, 13.5, '400', BODY)
      sumLY += 18
    }
    sumLY += 6
  }

  let sumRY = y + 8
  const discountAmt = Number(invoice?.discount) || 0
  const subTotalBeforeDiscount =
    invoice?.grossTaxable !== undefined
      ? Number(invoice.grossTaxable) || 0
      : (Number(invoice?.taxableValue) || 0) + discountAmt
  const freightAmt = Number(invoice?.freight) || 0
  const loadingAmt = Number(invoice?.loading) || 0
  const unloadingAmt = Number(invoice?.unloading) || 0
  const extraCharges = freightAmt + loadingAmt + unloadingAmt
  const chargeParts = [
    freightAmt > 0 ? 'Freight' : '',
    loadingAmt > 0 ? 'Loading' : '',
    unloadingAmt > 0 ? 'Unloading' : ''
  ].filter(Boolean)
  const extraLabel = chargeParts.length === 1 ? chargeParts[0] : 'Freight & Handling'

  const totalRow = (label, val, { bold = false, shade = false, color = DARK, borderTop = false } = {}) => {
    const rowH = bold ? 38 : 29
    if (shade) {
      ctx.fillStyle = HEADER_BG
      ctx.fillRect(splitX, sumRY, W - pad - splitX, rowH)
      hLine(splitX, W - pad, sumRY, BORDER_OUTER, 1.8)
      hLine(splitX, W - pad, sumRY + rowH, BORDER_OUTER, 1.8)
    } else if (borderTop) {
      hLine(splitX, W - pad, sumRY, '#E2E8F0', 1)
    }
    drawText(label, splitX + 14, sumRY + (bold ? 10 : 7), bold ? 16.5 : 14.2, bold ? '800' : '600', shade ? DARK : BODY)
    drawText(val, W - pad - 14, sumRY + (bold ? 10 : 7), bold ? 16.5 : 14.2, bold ? '800' : '600', color, 'right')
    sumRY += rowH
  }
  if (discountAmt > 0) {
    totalRow('Sub Total', formatINR(subTotalBeforeDiscount, 2))
    totalRow('Discount', `-${formatINR(discountAmt, 2)}`, { color: '#B91C1C', borderTop: true })
    if (isGst) {
      totalRow('Taxable Value', formatINR(invoice?.taxableValue || 0, 2), { borderTop: true })
      totalRow('GST Total', formatINR(totalGst, 2), { borderTop: true })
    }
  } else if (isGst) {
    totalRow('Taxable Value', formatINR(invoice?.taxableValue || 0, 2))
    totalRow('GST Total', formatINR(totalGst, 2), { borderTop: true })
  } else {
    totalRow('Sub Total', formatINR(totalLine, 2))
  }
  if (extraCharges > 0) totalRow(extraLabel, formatINR(extraCharges, 2), { borderTop: true })
  if (isGst || Number(invoice?.roundOff) !== 0) totalRow('Round Off', formatINR(invoice?.roundOff || 0, 2), { borderTop: true })
  totalRow('Grand Total', formatINR(invoice?.grandTotal, 2), { bold: true, shade: true })
  totalRow('Received', formatINR(invoice?.paidAmount || 0, 2), { color: '#15803D' })
  totalRow('Balance Due', formatINR(balance, 2), { bold: true, color: balance > 0 ? '#B91C1C' : '#15803D', borderTop: true })

  y = Math.max(sumLY + 10, sumRY + 4)
  vLine(splitX, sumTop, y, BORDER_INNER, 1.5)
  hLine(pad, W - pad, y, BORDER_INNER, 1.5)

  // Amount in Words
  ctx.fillStyle = ZEBRA_BG
  ctx.fillRect(pad, y, innerW, 58)
  drawText('AMOUNT IN WORDS', pad + 16, y + 9, 12, '800', MUTED)
  ctx.font = `700 16px ${FONT}`
  const wordsStr = amountInWordsINR(invoice?.grandTotal || 0)
  drawText(wrapText(ctx, wordsStr, innerW - 32).join(' '), pad + 16, y + 29, 16, '700', DARK)
  y += 58
  hLine(pad, W - pad, y, BORDER_INNER, 1.5)

  // 5. Terms & Conditions
  ctx.fillStyle = HEADER_BG
  ctx.fillRect(pad, y, innerW, 28)
  drawText('TERMS & CONDITIONS', pad + 16, y + 7, 12.5, '800', BODY)
  y += 28
  hLine(pad, W - pad, y, BORDER_INNER, 1.2)
  y += 12
  ctx.font = `400 14.5px ${FONT}`
  for (const ln of wrapText(ctx, company?.terms || 'Thank you for doing business with us.', innerW - 32).slice(0, 3)) {
    drawText(ln, pad + 16, y, 14.5, '400', BODY)
    y += 20
  }
  y += 12
  hLine(pad, W - pad, y, BORDER_INNER, 1.5)

  // 6. Bank Details + QR | Authorized Signatory
  const footTop = y
  const footMid = pad + Math.round(innerW * 0.56)
  const footH = Math.max(200, Math.min(250, H - pad - footTop - 44))
  const qrImg = qrDataUrl ? await loadImage(qrDataUrl) : null

  ctx.fillStyle = HEADER_BG
  ctx.fillRect(pad, footTop, innerW, 28)
  drawText('BANK DETAILS', pad + 16, footTop + 7, 12.5, '800', BODY)
  const forLabel = `FOR ${String(company?.name || company?.shortName || 'GARUDA TRADEOS').toUpperCase()}`
  ctx.font = `800 12.5px ${FONT}`
  const forMaxW = W - pad - footMid - 32
  const forTrimmed = ctx.measureText(forLabel).width > forMaxW
    ? `${forLabel.slice(0, Math.max(12, Math.floor((forLabel.length * forMaxW) / ctx.measureText(forLabel).width) - 2))}…`
    : forLabel
  drawText(forTrimmed, W - pad - 16, footTop + 7, 12.5, '800', BODY, 'right')
  hLine(pad, W - pad, footTop + 28, BORDER_INNER, 1.2)

  let bx = pad + 18
  if (qrImg) {
    ctx.strokeStyle = BORDER_INNER
    ctx.lineWidth = 1.5
    ctx.strokeRect(bx - 4, footTop + 40, 114, 130)
    ctx.drawImage(qrImg, bx, footTop + 44, 106, 106)
    drawText('SCAN UPI', bx + 53, footTop + 153, 11.5, '800', DARK, 'center')
    bx += 130
  }
  let by = footTop + 46
  const bankValMaxW = footMid - (bx + 86) - 14
  if (bank && (bank.bankName || bank.bankAccount || bank.upiId)) {
    const bankEntries = [
      bank.bankName ? ['Bank', [bank.bankName, bank.bankBranch].filter(Boolean).join(', ')] : null,
      bank.bankAccount ? ['A/C No.', bank.bankAccount] : null,
      bank.bankIfsc ? ['IFSC', bank.bankIfsc] : null,
      bank.bankHolder ? ['Holder', bank.bankHolder] : null,
      bank.upiId ? ['UPI ID', bank.upiId] : null
    ].filter(Boolean)
    for (const [k, v] of bankEntries) {
      drawText(k, bx, by, 13.8, '600', MUTED)
      ctx.font = `700 14px ${FONT}`
      const valLines = wrapText(ctx, v, bankValMaxW).slice(0, 2)
      valLines.forEach((ln, idx) => {
        drawText(ln, bx + 84, by + idx * 17, 14, '700', DARK)
      })
      by += Math.max(22, valLines.length * 17 + 5)
    }
  } else {
    drawText('No bank details configured', bx, by, 14.5, '400', MUTED)
  }

  const signCenterX = footMid + (W - pad - footMid) / 2
  hLine(signCenterX - 110, signCenterX + 110, footTop + footH - 44, '#475569', 1.5)
  drawText('Authorized Signatory', signCenterX, footTop + footH - 34, 15.5, '700', DARK, 'center')

  const outerBottom = footTop + footH
  vLine(footMid, footTop, outerBottom, BORDER_INNER, 1.5)

  // Outer Border
  ctx.strokeStyle = BORDER_OUTER
  ctx.lineWidth = 2.5
  ctx.strokeRect(pad, outerTop, innerW, outerBottom - outerTop)

  // Subtle footer note
  drawText('This is a computer-generated invoice. Generated via GARUDA TradeOS.', W / 2, outerBottom + 14, 12, '500', '#94A3B8', 'center')

  return canvas
}

export async function generateInvoicePdfBase64({ invoice, company, party, qrDataUrl }) {
  const canvas = await renderInvoiceToCanvas({ invoice, company, party, qrDataUrl })
  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.9)
  const jpegBytes = base64ToBytes(jpegDataUrl)
  const pdfBytes = buildPdfFromJpegBytes(jpegBytes, canvas.width, canvas.height)
  return bytesToBase64(pdfBytes)
}

export async function generateInvoicePngBase64({ invoice, company, party, qrDataUrl }) {
  const canvas = await renderInvoiceToCanvas({ invoice, company, party, qrDataUrl })
  const dataUrl = canvas.toDataURL('image/png')
  return dataUrl.replace(/^data:image\/png;base64,/, '')
}

/**
 * Build a standalone printable HTML document string for sharing/saving
 * as a clean Vyapar-style A4 statement on Android / WhatsApp.
 */
export function buildStandaloneHtmlDocument({ title, bodyHtml, extraCss = '' }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${String(title || 'Statement').replace(/</g, '&lt;')}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 16px;
      background: #FFFFFF;
      color: #0F172A;
      font-family: Arial, 'Segoe UI', Roboto, 'Noto Sans Devanagari', sans-serif;
      font-size: 11px;
      line-height: 1.35;
    }
    .stmt-sheet {
      max-width: 790px;
      margin: 0 auto;
      background: #FFFFFF;
    }
    .vp-box {
      border: 1px solid #000;
      background: #fff;
      color: #000;
      margin-bottom: 14px;
    }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #000; padding: 4px 6px; font-size: 10px; vertical-align: top; }
    th { background: #F1F5F9; font-weight: 700; text-align: left; }
    .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ctr { text-align: center; }
    .kpi-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 10px 0; }
    .kpi-card { border: 1px solid #000; padding: 7px 9px; background: #F8FAFC; }
    .kpi-label { font-size: 9px; text-transform: uppercase; color: #475569; font-weight: 700; }
    .kpi-val { font-size: 14px; font-weight: 800; color: #000; margin-top: 2px; }
    .page-break { page-break-before: always; break-before: page; }
    @media print {
      body { padding: 0; }
      @page { size: A4; margin: 10mm; }
    }
    ${extraCss}
  </style>
</head>
<body>
  <div class="stmt-sheet">${bodyHtml}</div>
</body>
</html>`
}
