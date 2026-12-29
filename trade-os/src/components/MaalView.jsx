import React, { useMemo, useState, useEffect, useRef } from 'react'
import { Truck, Camera, Plus, Edit3, Trash2, Check, Search } from 'lucide-react'
import { calculateInwardWeight, isCementCategory, toKg } from '../lib/calc.js'
import { formatINR, formatWeightKg, todayIso } from '../lib/format.js'
import { PRODUCT_CATEGORIES } from '../db/seed.js'
import { getInwardItems } from '../lib/mandiRates.js'
import { captureNativePhoto } from '../lib/nativeMedia.js'
import { getIndustryPack } from '../config/industryPacks.js'

function compressImage(file, maxWidth = 900, quality = 0.65) {
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1
        const canvas = document.createElement('canvas')
        canvas.width = Math.round(img.width * scale)
        canvas.height = Math.round(img.height * scale)
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
        resolve(canvas.toDataURL('image/jpeg', quality))
      }
      img.onerror = () => resolve(String(reader.result || ''))
      img.src = String(reader.result || '')
    }
    reader.onerror = () => resolve('')
    reader.readAsDataURL(file)
  })
}

export default function MaalView({
  company,
  subTab,
  onSubTabChange,
  products,
  inwards,
  vehicles,
  pendingPhotoCount,
  onClearPhotoCount,
  onOpenPhotoCount,
  onSaveInward,
  onDeleteInward,
  onSaveProduct,
  onUpdateProductRate,
  onDeleteProduct,
  showToast
}) {
  const activeSub = subTab || 'inward'
  const pack = getIndustryPack(company)
  const packCategories = pack.categories || PRODUCT_CATEGORIES
  const photoRef = useRef(null)

  // Gaadi Aayi (Inward) form state
  const [date, setDate] = useState(todayIso())
  const [supplierName, setSupplierName] = useState('')
  const [vehicleId, setVehicleId] = useState('')
  const [vehicleNo, setVehicleNo] = useState('')
  const [productId, setProductId] = useState('')
  const [mixItems, setMixItems] = useState([
    { key: 'm1', productId: '', qty: '', unit: 'MT' }
  ])
  const [challanWeight, setChallanWeight] = useState('')
  const [kaantaWeight, setKaantaWeight] = useState('')
  const [weightUnit, setWeightUnit] = useState('MT')
  const [ratePerKg, setRatePerKg] = useState('')
  const [utaiLabour, setUtaiLabour] = useState('')
  const [labourNote, setLabourNote] = useState('')
  const [kaantaPhoto, setKaantaPhoto] = useState('')
  const [notes, setNotes] = useState('')

  // Catalog state
  const [catFilter, setCatFilter] = useState('All')
  const [search, setSearch] = useState('')
  const [editingProd, setEditingProd] = useState(null)
  const [confirmDeleteProd, setConfirmDeleteProd] = useState(null)
  const [prodForm, setProdForm] = useState({
    category: 'Sariya - ISI (Raipur)',
    brand: '',
    variant: '',
    hsn: '72142090',
    unit: 'MT',
    gstRate: 18,
    purchaseRate: '',
    saleRate: '',
    stockQty: ''
  })

  // Rate board inline edits
  const [rateDrafts, setRateDrafts] = useState({})

  useEffect(() => {
    if (pendingPhotoCount && pendingPhotoCount.target === 'maal') {
      if (pendingPhotoCount.material === 'cement') {
        setWeightUnit('bag')
        setKaantaWeight(String(pendingPhotoCount.qty))
      } else {
        setWeightUnit('kg')
        setKaantaWeight(String(pendingPhotoCount.qty))
      }
      onSubTabChange('inward')
      showToast(`Kaanta count applied: ${pendingPhotoCount.label}`, 'success')
      onClearPhotoCount?.()
    }
  }, [pendingPhotoCount, onClearPhotoCount, onSubTabChange, showToast])

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === productId) || null,
    [products, productId]
  )

  const addMixRow = () => {
    setMixItems((prev) => [
      ...prev,
      { key: `m_${Date.now()}_${prev.length}`, productId: '', qty: '', unit: 'MT' }
    ])
  }

  const updateMixRow = (key, patch) => {
    setMixItems((prev) =>
      prev.map((row) => {
        if (row.key !== key) return row
        const next = { ...row, ...patch }
        if (patch.productId !== undefined) {
          const p = products.find((x) => x.id === patch.productId)
          if (p) next.unit = isCementCategory(p.category) ? 'bag' : 'MT'
        }
        return next
      })
    )
  }

  const removeMixRow = (key) => {
    setMixItems((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev))
  }

  const mixSummary = useMemo(() => {
    let totalKg = 0
    let totalBags = 0
    let validCount = 0
    for (const row of mixItems) {
      const p = products.find((x) => x.id === row.productId)
      const q = Number(row.qty) || 0
      if (!p || q <= 0) continue
      validCount += 1
      totalKg += toKg(q, row.unit)
      if (isCementCategory(p.category)) {
        totalBags += row.unit === 'bag' ? q : toKg(q, row.unit) / 50
      }
    }
    return { validCount, totalKg: Math.round(totalKg * 100) / 100, totalBags: Math.round(totalBags * 100) / 100 }
  }, [mixItems, products])

  const weightCalc = useMemo(
    () =>
      calculateInwardWeight({
        challanWeight: Number(challanWeight) || 0,
        kaantaWeight: Number(kaantaWeight) || 0,
        weightUnit,
        ratePerKg: Number(ratePerKg) || 0
      }),
    [challanWeight, kaantaWeight, weightUnit, ratePerKg]
  )

  const handleKaantaPhoto = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    const compressed = await compressImage(file)
    setKaantaPhoto(compressed)
    showToast('Kaanta parchi photo attached', 'success')
  }

  const handleKaantaCamera = async () => {
    try {
      const files = await captureNativePhoto(photoRef)
      if (files[0]) {
        const compressed = await compressImage(files[0])
        setKaantaPhoto(compressed)
        showToast('Kaanta parchi photo attached', 'success')
      }
    } catch {
      // cancelled
    }
  }

  const handleSaveInwardEntry = async () => {
    const resolvedItems = []
    for (const row of mixItems) {
      const p = products.find((x) => x.id === row.productId)
      const q = Number(row.qty) || 0
      if (!p || q <= 0) continue
      resolvedItems.push({
        productId: p.id,
        productName: `${p.brand} ${p.variant}`.trim(),
        category: p.category,
        qty: q,
        unit: row.unit,
        qtyKg: Math.round(toKg(q, row.unit) * 100) / 100
      })
    }

    if (resolvedItems.length === 0) {
      showToast('Kam se kam 1 Brand / Material aur Qty daalein', 'error')
      return
    }
    if ((Number(challanWeight) || 0) <= 0 || (Number(kaantaWeight) || 0) <= 0) {
      showToast('Total Challan aur Kaanta weight dono daalein', 'error')
      return
    }
    const veh = vehicles.find((v) => v.id === vehicleId)
    const firstItem = resolvedItems[0]
    const summaryName = resolvedItems.length > 1
      ? `${resolvedItems.length} Mix Items (${firstItem.productName}...)`
      : firstItem.productName

    await onSaveInward({
      companyId: company.id,
      date,
      supplierName: supplierName.trim(),
      vehicleId: vehicleId || '',
      vehicleNo: veh?.regNo || vehicleNo.trim() || 'Truck',
      productId: firstItem.productId,
      productName: summaryName,
      category: firstItem.category,
      items: resolvedItems,
      challanWeight: Number(challanWeight),
      kaantaWeight: Number(kaantaWeight),
      weightUnit,
      challanKg: weightCalc.challanKg,
      kaantaKg: weightCalc.kaantaKg,
      diffKg: weightCalc.diffKg,
      status: weightCalc.status,
      ratePerKg: Number(ratePerKg) || 0,
      claimAmount: weightCalc.claimAmount,
      utaiLabour: Number(utaiLabour) || 0,
      labourNote: labourNote.trim(),
      kaantaPhotoDataUrl: kaantaPhoto,
      notes: notes.trim()
    })
    setMixItems([{ key: `m_${Date.now()}`, productId: '', qty: '', unit: 'MT' }])
    setChallanWeight('')
    setKaantaWeight('')
    setUtaiLabour('')
    setLabourNote('')
    setKaantaPhoto('')
    setNotes('')
    setVehicleNo('')
  }

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase()
    return products.filter((p) => {
      if (catFilter !== 'All' && p.category !== catFilter) return false
      if (q && !`${p.brand} ${p.variant} ${p.category}`.toLowerCase().includes(q)) return false
      return true
    })
  }, [products, catFilter, search])

  const openNewProduct = () => {
    setEditingProd('new')
    setProdForm({
      category: 'Sariya - ISI (Raipur)',
      brand: '',
      variant: '',
      hsn: '72142090',
      unit: 'MT',
      gstRate: 18,
      purchaseRate: '',
      saleRate: '',
      stockQty: ''
    })
  }

  const openEditProduct = (p) => {
    setEditingProd(p.id)
    setProdForm({
      category: p.category,
      brand: p.brand,
      variant: p.variant,
      hsn: p.hsn || '',
      unit: p.unit || 'MT',
      gstRate: p.gstRate ?? 18,
      purchaseRate: p.purchaseRate ?? '',
      saleRate: p.saleRate ?? '',
      stockQty: p.stockQty ?? ''
    })
  }

  const handleSaveProdForm = async () => {
    if (!prodForm.brand.trim()) {
      showToast('Brand naam daalein', 'error')
      return
    }
    const isCem = isCementCategory(prodForm.category)
    await onSaveProduct({
      id: editingProd === 'new' ? undefined : editingProd,
      companyId: company.id,
      category: prodForm.category,
      brand: prodForm.brand.trim(),
      variant: prodForm.variant.trim(),
      hsn: prodForm.hsn.trim(),
      unit: prodForm.unit,
      gstRate: Number(prodForm.gstRate) || 0,
      purchaseRate: Number(prodForm.purchaseRate) || 0,
      saleRate: Number(prodForm.saleRate) || 0,
      stockQty: Number(prodForm.stockQty) || 0,
      stockUnit: isCem ? 'bag' : 'kg'
    })
    setEditingProd(null)
  }

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="seg">
        <button
          type="button"
          className={`seg-btn ${activeSub === 'inward' ? 'active' : ''}`}
          onClick={() => onSubTabChange('inward')}
        >
          {pack.labels.inwardSubtab}
        </button>
        <button
          type="button"
          className={`seg-btn ${activeSub === 'rates' ? 'active' : ''}`}
          onClick={() => onSubTabChange('rates')}
        >
          Rate Board
        </button>
        <button
          type="button"
          className={`seg-btn ${activeSub === 'catalog' ? 'active' : ''}`}
          onClick={() => onSubTabChange('catalog')}
        >
          Catalog
        </button>
      </div>

      {/* GAADI AAYI (Matches Prototype) */}
      {activeSub === 'inward' && (
        <>
          <div className="card stack">
            <div className="row-between">
              <div className="row" style={{ fontSize: 14, fontWeight: 700 }}>
                <Truck size={18} className="gold" />
                <span>Inward Truck Entry</span>
              </div>
              <button type="button" className="btn btn-surface btn-sm" onClick={onOpenPhotoCount}>
                <Camera size={14} /> Count
              </button>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Date</label>
                <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              </div>
              <div className="field">
                <label>Truck No</label>
                <input
                  className="input"
                  placeholder="CG 04 J 4821"
                  value={vehicleNo}
                  onChange={(e) => {
                    setVehicleNo(e.target.value)
                    setVehicleId('')
                  }}
                />
              </div>
            </div>

            {vehicles.length > 0 && (
              <div className="field">
                <label>Ya Saved Vehicle Chunein</label>
                <select
                  className="select"
                  value={vehicleId}
                  onChange={(e) => {
                    setVehicleId(e.target.value)
                    const v = vehicles.find((x) => x.id === e.target.value)
                    if (v) setVehicleNo(v.regNo)
                  }}
                >
                  <option value="">Select saved vehicle</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.regNo} ({v.ownerType === 'own' ? 'Dukaan ki' : 'Bazaar ki'})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Mix Gaadi Multi-Item Lines (8mm/10mm/12mm/16mm or ACC/UltraTech/Mycem) */}
            <div className="stack-sm">
              <div className="row-between">
                <label style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--gold)' }}>
                  Mix Maal Items ({mixItems.length})
                </label>
                <button type="button" className="btn btn-gold btn-sm" style={{ padding: '4px 9px', fontSize: 11.5 }} onClick={addMixRow}>
                  <Plus size={13} /> Add Item
                </button>
              </div>
              {mixItems.map((row, idx) => (
                <div
                  key={row.key}
                  style={{ padding: 9, background: '#0D1219', border: '1px solid var(--border)', borderRadius: 10 }}
                >
                  <div className="row-between" style={{ marginBottom: 6 }}>
                    <span className="muted" style={{ fontSize: 10.5, fontWeight: 700 }}>Line #{idx + 1}</span>
                    {mixItems.length > 1 && (
                      <button
                        type="button"
                        className="icon-btn"
                        style={{ width: 24, height: 24, color: '#F87171' }}
                        onClick={() => removeMixRow(row.key)}
                        aria-label="Remove item"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                  <select
                    className="select"
                    style={{ marginBottom: 6 }}
                    value={row.productId}
                    onChange={(e) => updateMixRow(row.key, { productId: e.target.value })}
                  >
                    <option value="">Select brand / size (8mm, 12mm, ACC, Ultra...)</option>
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.brand} {p.variant} ({p.category})
                      </option>
                    ))}
                  </select>
                  <div className="grid-2" style={{ gap: 6 }}>
                    <input
                      className="input mono bold"
                      type="number"
                      inputMode="decimal"
                      placeholder={row.unit === 'bag' ? 'e.g. 100' : 'e.g. 5.5'}
                      value={row.qty}
                      onChange={(e) => updateMixRow(row.key, { qty: e.target.value })}
                    />
                    <select
                      className="select"
                      value={row.unit}
                      onChange={(e) => updateMixRow(row.key, { unit: e.target.value })}
                    >
                      <option value="MT">MT</option>
                      <option value="kg">kg</option>
                      <option value="bag">bag</option>
                      <option value="quintal">quintal</option>
                    </select>
                  </div>
                </div>
              ))}
              {mixSummary.validCount > 0 && (
                <div className="row-between" style={{ padding: '4px 6px', fontSize: 11.5 }}>
                  <span className="muted">
                    Mix Total: <b className="gold mono">{formatWeightKg(mixSummary.totalKg)}</b>
                    {mixSummary.totalBags > 0 ? ` (${mixSummary.totalBags} bags)` : ''}
                  </span>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ padding: '2px 7px', fontSize: 10.5 }}
                    onClick={() => {
                      const val = weightUnit === 'MT'
                        ? (mixSummary.totalKg / 1000).toFixed(3)
                        : weightUnit === 'bag'
                          ? String(Math.round(mixSummary.totalKg / 50))
                          : weightUnit === 'quintal'
                            ? (mixSummary.totalKg / 100).toFixed(2)
                            : String(mixSummary.totalKg)
                      setChallanWeight(val)
                      if (!kaantaWeight) setKaantaWeight(val)
                    }}
                  >
                    Fill Challan
                  </button>
                </div>
              )}
            </div>

            <div className="field">
              <label>Supplier / Mill Name</label>
              <input
                className="input"
                placeholder="Raipur mill / depot"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
              />
            </div>

            {/* Side-by-side Challan vs Kaanta (Matches Prototype) */}
            <div className="grid-3">
              <div className="field">
                <label>Challan ({weightUnit})</label>
                <input
                  className="input mono bold"
                  type="number"
                  inputMode="decimal"
                  placeholder="25.00"
                  value={challanWeight}
                  onChange={(e) => setChallanWeight(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Kaanta ({weightUnit})</label>
                <input
                  className="input mono bold"
                  type="number"
                  inputMode="decimal"
                  placeholder="24.72"
                  value={kaantaWeight}
                  onChange={(e) => setKaantaWeight(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Unit</label>
                <select className="select" value={weightUnit} onChange={(e) => setWeightUnit(e.target.value)}>
                  <option value="MT">MT</option>
                  <option value="kg">kg</option>
                  <option value="bag">bag</option>
                  <option value="quintal">quintal</option>
                </select>
              </div>
            </div>

            {/* Live Underweight / OK Alert Banner (Matches Prototype) */}
            {(Number(challanWeight) > 0 && Number(kaantaWeight) > 0) && (
              <div
                className={weightCalc.status === 'underweight' ? 'card card-coral' : 'card card-emerald'}
                style={{ padding: '12px 13px', marginTop: 0 }}
              >
                <div className="row-between">
                  <div
                    className={weightCalc.status === 'underweight' ? 'coral bold' : 'emerald bold'}
                    style={{ fontSize: 15 }}
                  >
                    {weightCalc.status === 'underweight'
                      ? `Underweight: ${formatWeightKg(weightCalc.diffKg)}`
                      : weightCalc.status === 'excess'
                        ? `Excess: +${formatWeightKg(weightCalc.diffKg)}`
                        : 'Weight OK (0 kg diff)'}
                  </div>
                  {weightCalc.claimAmount > 0 && (
                    <span className="badge badge-coral mono">
                      Claim {formatINR(weightCalc.claimAmount)}
                    </span>
                  )}
                </div>
                {weightCalc.status === 'underweight' && (
                  <div className="field" style={{ marginTop: 8 }}>
                    <label style={{ color: '#FCA5A5' }}>Rate per kg (₹) — for deduction claim</label>
                    <input
                      className="input"
                      type="number"
                      inputMode="decimal"
                      placeholder="e.g. 54"
                      value={ratePerKg}
                      onChange={(e) => setRatePerKg(e.target.value)}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Utai / Labour Expense */}
            <div className="grid-2">
              <div className="field">
                <label>Utai / Labour (₹)</label>
                <input
                  className="input mono"
                  type="number"
                  inputMode="decimal"
                  placeholder="1800"
                  value={utaiLabour}
                  onChange={(e) => setUtaiLabour(e.target.value)}
                />
              </div>
              <div className="field">
                <label>Labour Note</label>
                <input
                  className="input"
                  placeholder="Palledaar / unloading"
                  value={labourNote}
                  onChange={(e) => setLabourNote(e.target.value)}
                />
              </div>
            </div>

            {/* Optional Kaanta Parchi Photo */}
            <input
              ref={photoRef}
              type="file"
              accept="image/*"
              capture="environment"
              style={{ display: 'none' }}
              onChange={handleKaantaPhoto}
            />
            <div className="row-between">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={handleKaantaCamera}
              >
                <Camera size={14} /> {kaantaPhoto ? 'Replace Kaanta Parchi' : 'Kaanta Parchi Photo'}
              </button>
              {kaantaPhoto && (
                <img
                  src={kaantaPhoto}
                  alt="Kaanta parchi"
                  style={{ width: 42, height: 42, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border-strong)' }}
                />
              )}
            </div>

            <button type="button" className="btn btn-gold btn-block" style={{ padding: 13 }} onClick={handleSaveInwardEntry}>
              Save Inward Entry
            </button>
          </div>

          <div className="section-title" style={{ marginBottom: 0 }}>Inward History ({inwards.length})</div>
          {inwards.length === 0 ? (
            <div className="card empty-state">Abhi koi inward truck entry nahi hai.</div>
          ) : (
            <div className="stack-sm">
              {inwards.map((w) => {
                const wItems = getInwardItems(w)
                return (
                <div key={w.id} className="card" style={{ padding: 12, marginTop: 0 }}>
                  <div className="row-between">
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 700 }}>
                        {w.vehicleNo} · {w.productName}
                      </div>
                      <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                        {w.date}{w.supplierName ? ` · ${w.supplierName}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 30, height: 30, color: '#F87171' }}
                      onClick={() => onDeleteInward(w)}
                      aria-label="Delete inward"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                  {wItems.length > 1 && (
                    <div className="row" style={{ gap: 5, marginTop: 6, flexWrap: 'wrap' }}>
                      {wItems.map((it, idx) => (
                        <span key={idx} className="badge badge-gold" style={{ fontSize: 10 }}>
                          {it.productName}: {it.qty} {it.unit}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="row" style={{ gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                    <span className="badge badge-muted">Challan {formatWeightKg(w.challanKg)}</span>
                    <span className="badge badge-muted">Kaanta {formatWeightKg(w.kaantaKg)}</span>
                    <span className={`badge ${w.status === 'underweight' ? 'badge-coral' : 'badge-emerald'}`}>
                      {w.status === 'underweight' ? `${formatWeightKg(w.diffKg)}` : w.status === 'excess' ? `+${formatWeightKg(w.diffKg)}` : 'OK'}
                    </span>
                    {Number(w.claimAmount) > 0 && (
                      <span className="badge badge-coral">Claim {formatINR(w.claimAmount)}</span>
                    )}
                    {Number(w.utaiLabour) > 0 && (
                      <span className="badge badge-gold">Utai {formatINR(w.utaiLabour)}</span>
                    )}
                  </div>
                </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {/* MORNING RATE BOARD */}
      {activeSub === 'rates' && (
        <div className="stack">
          <div className="card" style={{ padding: '10px 12px', background: 'rgba(229,184,92,0.08)', borderColor: 'var(--gold-border)' }}>
            <div style={{ fontSize: 12.5, color: 'var(--gold)', fontWeight: 600 }}>
              Morning Rate Board — Roz subah ke Steel/Cement rate turant update karein.
            </div>
          </div>
          <div className="stack-sm">
            {products.map((p) => {
              const draftVal = rateDrafts[p.id] ?? String(p.saleRate || '')
              return (
                <div key={p.id} className="card" style={{ padding: 11, marginTop: 0 }}>
                  <div className="row-between">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 700 }}>{p.brand} · {p.variant}</div>
                      <div className="muted" style={{ fontSize: 11 }}>{p.category} · /{p.unit} · GST {p.gstRate}%</div>
                    </div>
                    <div className="row" style={{ gap: 6 }}>
                      <input
                        className="input mono bold"
                        type="number"
                        inputMode="decimal"
                        placeholder="₹ Rate"
                        style={{ width: 96, padding: '7px 8px', textAlign: 'right' }}
                        value={draftVal}
                        onChange={(e) => setRateDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))}
                      />
                      <button
                        type="button"
                        className="btn btn-gold btn-sm"
                        style={{ padding: '7px 9px' }}
                        onClick={async () => {
                          await onUpdateProductRate(p.id, Number(draftVal) || 0)
                          setRateDrafts((prev) => {
                            const next = { ...prev }
                            delete next[p.id]
                            return next
                          })
                        }}
                        aria-label="Save rate"
                      >
                        <Check size={15} />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* CATALOG (Unlimited Brands & Varieties) */}
      {activeSub === 'catalog' && (
        <div className="stack">
          <div className="row">
            <div style={{ position: 'relative', flex: 1 }}>
              <Search size={15} className="muted" style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)' }} />
              <input
                className="input"
                style={{ paddingLeft: 34 }}
                placeholder="Search brand / size..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <button type="button" className="btn btn-gold btn-sm" onClick={openNewProduct}>
              <Plus size={15} /> Add
            </button>
          </div>

          <div className="h-scroll">
            {['All', ...packCategories].map((cat) => (
              <button
                key={cat}
                type="button"
                className={`chip ${catFilter === cat ? 'active' : ''}`}
                onClick={() => setCatFilter(cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="stack-sm">
            {filteredProducts.map((p) => (
              <div key={p.id} className="card" style={{ padding: 12, marginTop: 0 }}>
                <div className="row-between">
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700 }}>{p.brand} · {p.variant}</div>
                    <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                      {p.category} · HSN {p.hsn || '-'} · GST {p.gstRate}%
                    </div>
                    <div className="row" style={{ gap: 6, marginTop: 6 }}>
                      <span className="badge badge-gold">
                        Sale: {formatINR(p.saleRate)}/{p.unit}
                      </span>
                      <span className="badge badge-emerald">
                        Stock: {p.stockQty || 0} {p.stockUnit || p.unit}
                      </span>
                    </div>
                  </div>
                  <div className="row" style={{ gap: 6 }}>
                    <button type="button" className="icon-btn" onClick={() => openEditProduct(p)} aria-label="Edit">
                      <Edit3 size={14} />
                    </button>
                    <button type="button" className="icon-btn" style={{ color: '#F87171' }} onClick={() => setConfirmDeleteProd(p)} aria-label="Delete">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {filteredProducts.length === 0 && (
              <div className="card empty-state">Koi brand nahi mila.</div>
            )}
          </div>
        </div>
      )}

      {/* Add/Edit Product Modal */}
      {editingProd && (
        <div className="modal-backdrop" onClick={() => setEditingProd(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div style={{ fontSize: 15, fontWeight: 700 }}>
                {editingProd === 'new' ? 'Add Brand / Variety' : 'Edit Brand / Variety'}
              </div>
            </div>
            <div className="modal-body stack">
              <div className="field">
                <label>Category</label>
                <select
                  className="select"
                  value={prodForm.category}
                  onChange={(e) => {
                    const cat = e.target.value
                    const isCem = isCementCategory(cat)
                    setProdForm((f) => ({
                      ...f,
                      category: cat,
                      unit: isCem ? 'bag' : 'MT',
                      gstRate: isCem ? 28 : 18,
                      hsn: isCem ? '25232930' : '72142090'
                    }))
                  }}
                >
                  {packCategories.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="grid-2">
                <div className="field">
                  <label>Brand Name</label>
                  <input className="input" placeholder="e.g. Fortune / ACC" value={prodForm.brand} onChange={(e) => setProdForm((f) => ({ ...f, brand: e.target.value }))} />
                </div>
                <div className="field">
                  <label>Grade / Size</label>
                  <input className="input" placeholder="12mm / PPC" value={prodForm.variant} onChange={(e) => setProdForm((f) => ({ ...f, variant: e.target.value }))} />
                </div>
              </div>
              <div className="grid-3">
                <div className="field">
                  <label>HSN</label>
                  <input className="input" value={prodForm.hsn} onChange={(e) => setProdForm((f) => ({ ...f, hsn: e.target.value }))} />
                </div>
                <div className="field">
                  <label>Unit</label>
                  <select className="select" value={prodForm.unit} onChange={(e) => setProdForm((f) => ({ ...f, unit: e.target.value }))}>
                    <option value="MT">MT</option>
                    <option value="kg">kg</option>
                    <option value="bag">bag</option>
                    <option value="quintal">quintal</option>
                    <option value="pcs">pcs</option>
                  </select>
                </div>
                <div className="field">
                  <label>GST %</label>
                  <select className="select" value={prodForm.gstRate} onChange={(e) => setProdForm((f) => ({ ...f, gstRate: Number(e.target.value) }))}>
                    <option value={0}>0%</option>
                    <option value={5}>5%</option>
                    <option value={12}>12%</option>
                    <option value={18}>18%</option>
                    <option value={28}>28%</option>
                  </select>
                </div>
              </div>
              <div className="grid-3">
                <div className="field">
                  <label>Buy Rate (₹)</label>
                  <input className="input" type="number" inputMode="decimal" value={prodForm.purchaseRate} onChange={(e) => setProdForm((f) => ({ ...f, purchaseRate: e.target.value }))} />
                </div>
                <div className="field">
                  <label>Sale Rate (₹)</label>
                  <input className="input" type="number" inputMode="decimal" value={prodForm.saleRate} onChange={(e) => setProdForm((f) => ({ ...f, saleRate: e.target.value }))} />
                </div>
                <div className="field">
                  <label>Stock</label>
                  <input className="input" type="number" inputMode="decimal" value={prodForm.stockQty} onChange={(e) => setProdForm((f) => ({ ...f, stockQty: e.target.value }))} />
                </div>
              </div>
            </div>
            <div className="modal-foot">
              <div className="grid-2">
                <button type="button" className="btn btn-outline" onClick={() => setEditingProd(null)}>Cancel</button>
                <button type="button" className="btn btn-gold" onClick={handleSaveProdForm}>Save Product</button>
              </div>
            </div>
          </div>
        </div>
      )}
      {confirmDeleteProd && (
        <div className="modal-backdrop" onClick={() => setConfirmDeleteProd(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div className="coral bold">Delete Product Confirmation</div>
            </div>
            <div className="modal-body" style={{ fontSize: 13.5, lineHeight: 1.5, color: 'var(--text-2)' }}>
              Kya aap product <b>{confirmDeleteProd.brand} {confirmDeleteProd.variant}</b> ({confirmDeleteProd.category}) ko catalog se delete karna chahte hain?
              <br /><br />
              Current Stock: <b>{confirmDeleteProd.stockQty || 0} {confirmDeleteProd.stockUnit || confirmDeleteProd.unit}</b>
            </div>
            <div className="modal-foot grid-2">
              <button type="button" className="btn btn-outline" onClick={() => setConfirmDeleteProd(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-coral"
                onClick={async () => {
                  await onDeleteProduct(confirmDeleteProd.id)
                  setConfirmDeleteProd(null)
                }}
              >
                Delete Product
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
