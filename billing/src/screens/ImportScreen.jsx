import React, { useRef, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera'
import {
  db,
  enqueue,
  getActiveCompany,
  nextBillNo,
  UNITS,
  applyStockOp,
  recordStockOutForInvoice,
  saveSupplier
} from '../db'
import { inrFull, calcBill } from '../lib/money'
import { gstTypeFor } from '../lib/gst'
import { processBillImage } from '../lib/ocr'
import { navigate } from '../App'
import { Icon } from '../components/Icon'

const apiBase = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')

export default function ImportScreen() {
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [msg, setMsg] = useState('')
  const [ocrSource, setOcrSource] = useState('')
  const [previewUrl, setPreviewUrl] = useState('')
  const [rawText, setRawText] = useState('')
  const [showRaw, setShowRaw] = useState(false)

  // Editable preview state
  const [direction, setDirection] = useState('sale') // 'sale' | 'purchase'
  const [partyName, setPartyName] = useState('')
  const [partyGstin, setPartyGstin] = useState('')
  const [partyMobile, setPartyMobile] = useState('')
  const [invoiceNo, setInvoiceNo] = useState('')
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [billType, setBillType] = useState('gst')
  const [items, setItems] = useState([])
  const [discount, setDiscount] = useState(0)
  const [transport, setTransport] = useState({})
  const [updateStock, setUpdateStock] = useState(true)
  const [hasExtracted, setHasExtracted] = useState(false)
  const [importedId, setImportedId] = useState('')
  const [importedMsg, setImportedMsg] = useState('')
  const [saving, setSaving] = useState(false)

  const cameraInputRef = useRef(null)
  const galleryInputRef = useRef(null)

  const fileToDataUrl = (file) =>
    new Promise((resolve, reject) => {
      const r = new FileReader()
      r.onload = () => resolve(String(r.result))
      r.onerror = reject
      r.readAsDataURL(file)
    })

  const applyParsedToForm = (p, sourceLabel) => {
    const biz = p.businesses && p.businesses[0]
    const name = p.invoice?.customerName || (biz && biz.name) || ''
    const gstin = (p.invoice?.customerGstin || (biz && biz.gstin) || p.invoice?.sellerGstin || '').toUpperCase()
    const mobile = (biz && biz.mobile) || ''
    setPartyName(name)
    setPartyGstin(gstin)
    setPartyMobile(mobile)
    setInvoiceNo(p.invoice?.invoiceNo || '')
    setDate(p.invoice?.date || new Date().toISOString().slice(0, 10))
    setBillType(gstin ? 'gst' : 'kaccha')
    setItems(
      (p.items || []).length
        ? p.items.map((it, idx) => ({
            key: 'ocr_' + idx + '_' + Date.now(),
            name: it.name || '',
            qty: Number(it.qty) || 0,
            unit: UNITS.includes(it.unit) ? it.unit : 'bag',
            rate: Number(it.rate) || 0,
            hsn: it.hsn || '',
            gstRate: it.gstRate !== undefined ? Number(it.gstRate) : undefined
          }))
        : [{ key: 'ocr_0_' + Date.now(), name: '', qty: 0, unit: 'bag', rate: 0, hsn: '', gstRate: undefined }]
    )
    setDiscount(Number(p.tax?.discount) || 0)
    setTransport(p.transport || {})
    setRawText(p.rawText || '')
    setOcrSource(sourceLabel)
    setHasExtracted(true)
    setImportedId('')
    setImportedMsg('')
    const confPct = Math.round((p.confidence || 0) * 100)
    const missing = []
    if (!name) missing.push('party naam')
    if (!(p.items && p.items.length)) missing.push('items')
    setMsg(
      `OCR (${sourceLabel === 'cloud' ? 'Cloud AI' : 'Offline'}) — ${confPct}% confidence` +
        (missing.length ? `. Review karo: ${missing.join(', ')}` : ' — verify karke Save dabao')
    )
  }

  const runOcr = async ({ file = null, dataUrl = '', mimeType = 'image/jpeg' }) => {
    setBusy(true)
    setProgress(0)
    setMsg('Bill padh raha hoon…')
    setHasExtracted(false)
    setImportedMsg('')
    try {
      const resolvedUrl = dataUrl || (file ? await fileToDataUrl(file) : '')
      if (resolvedUrl && !String(mimeType).includes('pdf')) {
        setPreviewUrl(resolvedUrl)
      } else {
        setPreviewUrl('')
      }
      const base64 = resolvedUrl.includes(',') ? resolvedUrl.split(',')[1] : ''
      const { source, parsed } = await processBillImage({
        file,
        dataUrl: resolvedUrl,
        base64,
        mimeType,
        kind: 'invoice',
        apiBase,
        onProgress: (pct) => setProgress(pct)
      })
      applyParsedToForm(parsed, source)
    } catch (err) {
      setMsg('OCR error: ' + (err && err.message ? err.message : err) + '. Manual edit karke bhi bill bana sakte ho.')
      setHasExtracted(true)
      if (items.length === 0) {
        setItems([{ key: 'ocr_m_' + Date.now(), name: '', qty: 1, unit: 'bag', rate: 0, hsn: '' }])
      }
    } finally {
      setBusy(false)
      setProgress(0)
    }
  }

  const onCapturePhoto = async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const photo = await Camera.getPhoto({
          quality: 85,
          allowEditing: false,
          resultType: CameraResultType.DataUrl,
          source: CameraSource.Camera
        })
        if (photo && photo.dataUrl) {
          await runOcr({ dataUrl: photo.dataUrl, mimeType: 'image/' + (photo.format || 'jpeg') })
        }
        return
      } catch (err) {
        if (String(err?.message || '').toLowerCase().includes('cancel')) return
        // Fall through to HTML camera input
      }
    }
    cameraInputRef.current && cameraInputRef.current.click()
  }

  const onFileSelected = async (e) => {
    const file = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!file) return
    await runOcr({ file, mimeType: file.type || 'image/jpeg' })
  }

  const setItem = (key, patch) => setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)))

  const doImport = async () => {
    if (saving) return
    const validRows = items.filter((it) => String(it.name || '').trim() && Number(it.qty) > 0)
    if (!validRows.length) {
      setMsg('Kam se kam ek item naam aur qty ke saath daalo.')
      return
    }
    setSaving(true)
    try {
    const comp = await getActiveCompany()
    const cleanName = partyName.trim() || (direction === 'purchase' ? 'Supplier' : 'Walk-in Customer')
    const cleanGstin = partyGstin.trim().toUpperCase()
    const finalBillType = billType || (cleanGstin ? 'gst' : 'kaccha')
    const mode = gstTypeFor(comp.gstin, cleanGstin)

    const totals = calcBill(validRows, {
      gstRate: comp.gstRate ?? 18,
      discount: Number(discount) || 0,
      transport,
      billType: finalBillType,
      mode
    })

    let cust = null
    let customerId = ''
    if (direction === 'sale') {
      const existingCusts = await db.customers.where('companyId').equals(comp.id).toArray()
      cust =
        (cleanGstin && existingCusts.find((c) => c.gstin === cleanGstin)) ||
        existingCusts.find((c) => c.name.toLowerCase() === cleanName.toLowerCase()) ||
        null
      if (!cust) {
        cust = {
          id: 'c' + Date.now() + Math.random().toString(36).slice(2, 5),
          name: cleanName,
          mobile: partyMobile.trim(),
          gstin: cleanGstin,
          billType: finalBillType,
          address: '',
          creditLimit: 0,
          companyId: comp.id,
          createdAt: new Date().toISOString()
        }
        await db.customers.put(cust)
        await enqueue('customer', 'create', cust)
      }
      customerId = cust.id
    } else {
      const sup = await saveSupplier({
        name: cleanName,
        gstin: cleanGstin,
        phone: partyMobile.trim(),
        address: '',
        companyId: comp.id
      })
      customerId = sup ? sup.id : ''
    }

    const finalInvoiceNo = invoiceNo.trim() || (await nextBillNo(comp.id, finalBillType))
    const invoice = {
      id: 'inv' + Date.now() + Math.random().toString(36).slice(2, 5),
      invoiceNo: finalInvoiceNo,
      companyId: comp.id,
      companyName: comp.name,
      templateId: comp.templateId || 'premium',
      direction, // 'sale' | 'purchase'
      billType: finalBillType,
      customerId,
      customerName: cleanName,
      customerGstin: cleanGstin,
      date: date || new Date().toISOString().slice(0, 10),
      items: totals.lines,
      totals,
      discount: Number(discount) || 0,
      transport,
      bank: {
        bankName: comp.bankName,
        bankHolder: comp.bankHolder,
        bankAccount: comp.bankAccount,
        bankIfsc: comp.bankIfsc,
        upiId: comp.upiId
      },
      status: 'saved',
      paidAmount: 0,
      createdAt: new Date().toISOString()
    }

    await db.invoices.put(invoice)
    await enqueue('invoice', 'create', invoice)

    if (updateStock) {
      if (direction === 'purchase') {
        for (const line of totals.lines) {
          await applyStockOp({
            name: line.name,
            qty: Number(line.qty),
            unit: line.unit || 'bag',
            operation: 'add',
            sourceType: 'purchase',
            supplierName: cleanName,
            invoiceNo: finalInvoiceNo,
            gstStatus: finalBillType === 'gst' ? 'gst' : 'unbilled',
            rate: Number(line.rate) || 0,
            vehicleNo: transport.vehicleNo || '',
            referenceId: invoice.id,
            notes: 'OCR Purchase Bill #' + finalInvoiceNo,
            companyId: comp.id
          })
        }
      } else {
        await recordStockOutForInvoice(comp.id, invoice, totals.lines)
      }
    }

    setImportedId(invoice.id)
    setImportedMsg(
      `${direction === 'purchase' ? 'Purchase' : 'Sale'} ${finalBillType === 'kaccha' ? 'Non-GST Bill' : 'Tax Invoice'} #${finalInvoiceNo} save ho gaya` +
        (updateStock ? (direction === 'purchase' ? ' + Stock add ho gaya!' : ' + Stock deduct ho gaya!') : '')
    )
    } catch (e) {
      setMsg('Bill save error: ' + (e && e.message ? e.message : e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="screen">
      <header className="topbar backbar">
        <button className="back" onClick={() => navigate('#/')}>‹</button>
        <div className="top-title">Scan / Import Bill</div>
      </header>

      <section className="card">
        <div className="card-title">Bill ki Photo Click ya Upload karo</div>
        <div className="row-actions" style={{ gap: 8 }}>
          <button type="button" className="primary" style={{ flex: 1 }} onClick={onCapturePhoto} disabled={busy}>
            <Icon name="scan" size={16} /> Camera Photo
          </button>
          <button
            type="button"
            className="btn"
            style={{ flex: 1 }}
            onClick={() => galleryInputRef.current && galleryInputRef.current.click()}
            disabled={busy}
          >
            <Icon name="upload" size={16} /> Gallery / File
          </button>
        </div>
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={onFileSelected}
          style={{ display: 'none' }}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*,application/pdf"
          onChange={onFileSelected}
          style={{ display: 'none' }}
        />
        <div className="ip-muted" style={{ marginTop: 8 }}>
          Offline + Online OCR: Photo click ya upload karo — Party, GSTIN, Items, Qty, Rate sab padh ke bill aur stock dono update honge.
        </div>
        {busy && (
          <div className="status" style={{ marginTop: 8 }}>
            Padh raha hoon… {progress > 0 ? `${progress}%` : ''}
          </div>
        )}
        {msg && !busy && <div className="status" style={{ marginTop: 8 }}>{msg}</div>}
        {previewUrl && (
          <div style={{ marginTop: 10, textAlign: 'center' }}>
            <img src={previewUrl} alt="Bill preview" style={{ maxWidth: '100%', maxHeight: 180, borderRadius: 8, border: '1px solid var(--line)' }} />
          </div>
        )}
      </section>

      {hasExtracted && (
        <section className="card">
          <div className="card-title" style={{ justifyContent: 'space-between' }}>
            <span>Verify & Edit Bill ({ocrSource === 'cloud' ? 'Cloud AI' : 'Offline OCR'})</span>
            {rawText && (
              <button type="button" className="link" onClick={() => setShowRaw((s) => !s)}>
                {showRaw ? 'Hide Text' : 'Raw Text'}
              </button>
            )}
          </div>

          {showRaw && rawText && (
            <pre style={{ fontSize: 11, background: 'var(--surface-2)', padding: 8, borderRadius: 6, maxHeight: 140, overflow: 'auto', whiteSpace: 'pre-wrap' }}>
              {rawText}
            </pre>
          )}

          <div className="scope-bar" style={{ marginBottom: 8 }}>
            <button type="button" className={`chip ${direction === 'sale' ? 'chip-active' : ''}`} onClick={() => setDirection('sale')}>
              Sale Bill (Stock -)
            </button>
            <button type="button" className={`chip ${direction === 'purchase' ? 'chip-active' : ''}`} onClick={() => setDirection('purchase')}>
              Purchase Bill (Stock +)
            </button>
          </div>

          <div className="scope-bar" style={{ marginBottom: 8 }}>
            <button type="button" className={`chip ${billType === 'gst' ? 'chip-active' : ''}`} onClick={() => setBillType('gst')}>
              GST Invoice
            </button>
            <button type="button" className={`chip ${billType === 'kaccha' ? 'chip-active' : ''}`} onClick={() => setBillType('kaccha')}>
              Non-GST Bill
            </button>
          </div>

          <input className="input" placeholder={direction === 'purchase' ? 'Supplier Name *' : 'Customer Name *'} value={partyName} onChange={(e) => setPartyName(e.target.value)} />
          <div className="ir-top">
            <input className="input" placeholder="GSTIN" value={partyGstin} onChange={(e) => setPartyGstin(e.target.value.toUpperCase())} />
            <input className="input" type="tel" placeholder="Mobile" value={partyMobile} onChange={(e) => setPartyMobile(e.target.value)} />
          </div>
          <div className="ir-top">
            <input className="input" placeholder="Invoice No (blank = auto)" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>

          <div className="sec-title" style={{ marginTop: 10 }}>Items</div>
          {items.map((it) => (
            <div className="item-row" key={it.key}>
              <div className="ir-top">
                <input className="input ir-name" placeholder="Item name" value={it.name} onChange={(e) => setItem(it.key, { name: e.target.value })} />
                <select className="input ir-unit" value={it.unit} onChange={(e) => setItem(it.key, { unit: e.target.value })}>
                  {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </div>
              <div className="ir-bottom">
                <input className="input" inputMode="decimal" placeholder="Qty" value={it.qty || ''} onChange={(e) => setItem(it.key, { qty: Number(e.target.value) || 0 })} />
                <input className="input" inputMode="decimal" placeholder="Rate ₹" value={it.rate || ''} onChange={(e) => setItem(it.key, { rate: Number(e.target.value) || 0 })} />
                <input className="input" placeholder="HSN" value={it.hsn || ''} onChange={(e) => setItem(it.key, { hsn: e.target.value })} />
                <button type="button" className="del" onClick={() => setItems((prev) => prev.filter((x) => x.key !== it.key))}>
                  <Icon name="x" size={16} />
                </button>
              </div>
            </div>
          ))}
          <button
            type="button"
            className="chip chip-other"
            style={{ marginBottom: 10 }}
            onClick={() => setItems((prev) => [...prev, { key: 'ocr_' + Date.now(), name: '', qty: 1, unit: 'bag', rate: 0, hsn: '' }])}
          >
            + Add Item
          </button>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, margin: '8px 0 12px', cursor: 'pointer' }}>
            <input type="checkbox" checked={updateStock} onChange={(e) => setUpdateStock(e.target.checked)} />
            <span>Inventory / Stock automatically update karo ({direction === 'purchase' ? 'Stock +' : 'Stock -'})</span>
          </label>

          <div className="vc-total">
            Total: {inrFull(calcBill(items, { gstRate: 18, discount, transport, billType }).grandTotal)}
          </div>

          <div className="actions" style={{ marginTop: 10 }}>
            <button type="button" className="primary big" onClick={doImport} disabled={saving}>
              <Icon name="check" size={15} /> {saving ? 'Saving…' : 'Approve & Save Bill'}
            </button>
          </div>
          {importedMsg && <div className="status" style={{ marginTop: 8 }}>{importedMsg}</div>}
          {importedId && (
            <button type="button" className="btn btn-block" style={{ marginTop: 8 }} onClick={() => navigate('#/invoice?id=' + importedId)}>
              View Invoice →
            </button>
          )}
        </section>
      )}
    </div>
  )
}
