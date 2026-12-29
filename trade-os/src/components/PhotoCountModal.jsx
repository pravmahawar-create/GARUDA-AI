import React, { useState, useRef } from 'react'
import { X, Camera, FolderOpen, Grid3X3, RotateCcw, Plus, Minus, Check, Info } from 'lucide-react'
import { SARIYA_SIZES_MM, calculateSariyaBundleWeight } from '../lib/calc.js'
import { captureNativePhoto, pickNativeFiles } from '../lib/nativeMedia.js'

export default function PhotoCountModal({ open, onClose, onApply }) {
  const camRef = useRef(null)
  const fileRef = useRef(null)
  const [mode, setMode] = useState('cement') // 'cement' | 'sariya'
  const [photoUrl, setPhotoUrl] = useState('')
  const [showGrid, setShowGrid] = useState(true)
  const [gridRows, setGridRows] = useState(4)
  const [gridCols, setGridCols] = useState(5)
  const [markers, setMarkers] = useState([])

  // Cement calculator
  const [cementRows, setCementRows] = useState(10)
  const [cementLayers, setCementLayers] = useState(5)
  const [cementAdjust, setCementAdjust] = useState(0)

  // Sariya calculator
  const [sariyaDia, setSariyaDia] = useState(12)
  const [bundles, setBundles] = useState(5)
  const [barsPerBundle, setBarsPerBundle] = useState(10)
  const [barLengthM, setBarLengthM] = useState(12)
  const [sariyaAdjust, setSariyaAdjust] = useState(0)

  if (!open) return null

  const loadPhotoFile = (file) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      setPhotoUrl(String(reader.result || ''))
      setMarkers([])
    }
    reader.readAsDataURL(file)
  }

  const handleFile = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    loadPhotoFile(file)
  }

  const handleCameraClick = async () => {
    try {
      const files = await captureNativePhoto(camRef)
      if (files[0]) loadPhotoFile(files[0])
    } catch {
      // handled silently if cancelled
    }
  }

  const handleGalleryClick = async () => {
    try {
      const files = await pickNativeFiles({
        mimeSpec: 'image/*',
        multiple: false,
        fallbackInputRef: fileRef
      })
      if (files[0]) loadPhotoFile(files[0])
    } catch {
      // handled silently if cancelled
    }
  }

  const handlePhotoTap = (e) => {
    const rect = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - rect.left) / rect.width) * 100
    const y = ((e.clientY - rect.top) / rect.height) * 100
    setMarkers((prev) => [...prev, { x, y }])
  }

  const cementTotal = Math.max(0, Number(cementRows) * Number(cementLayers) + Number(cementAdjust))
  const sariyaCalc = calculateSariyaBundleWeight(sariyaDia, bundles, barsPerBundle, barLengthM)
  const sariyaFinalKg = Math.max(0, Math.round((sariyaCalc.totalKg + Number(sariyaAdjust)) * 100) / 100)

  const handleConfirm = (target) => {
    if (mode === 'cement') {
      const count = markers.length > 0 && cementTotal === 0 ? markers.length : cementTotal
      onApply?.({
        target, // 'bill' | 'maal'
        material: 'cement',
        qty: count,
        unit: 'bag',
        label: `Cement (${count} bags)`
      })
    } else {
      onApply?.({
        target,
        material: 'sariya',
        qty: sariyaFinalKg,
        unit: 'kg',
        label: `Sariya ${sariyaDia}mm (${sariyaCalc.totalBars} bars · ${sariyaFinalKg} kg)`
      })
    }
    onClose()
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-sheet full" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div style={{ fontSize: 15.5, fontWeight: 700 }}>Visual Count Helper</div>
            <div className="muted" style={{ fontSize: 11 }}>
              100% Offline · Zero-Cost Grid & Weight Counter
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          {/* Honest notice */}
          <div
            className="card"
            style={{
              padding: '9px 11px',
              background: 'rgba(229,184,92,0.08)',
              borderColor: 'var(--gold-border)',
              marginBottom: 12
            }}
          >
            <div className="row" style={{ alignItems: 'flex-start', fontSize: 12, color: 'var(--text-2)' }}>
              <Info size={15} className="gold" style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                Yeh offline <b>Visual Count Helper</b> hai — photo par grid lagakar aur tap-mark karke manually confirm karein (koi fake AI auto-count nahi).
              </span>
            </div>
          </div>

          <div className="seg" style={{ marginBottom: 12 }}>
            <button
              type="button"
              className={`seg-btn ${mode === 'cement' ? 'active' : ''}`}
              onClick={() => setMode('cement')}
            >
              Cement Bags
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === 'sariya' ? 'active' : ''}`}
              onClick={() => setMode('sariya')}
            >
              Sariya Bundles
            </button>
          </div>

          {/* Camera / File Picker (Separate native actions) */}
          <input
            ref={camRef}
            type="file"
            accept="image/*"
            capture="environment"
            style={{ display: 'none' }}
            onChange={handleFile}
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={handleFile}
          />
          <div className="row" style={{ marginBottom: 10 }}>
            <button type="button" className="btn btn-gold btn-sm" style={{ flex: 1 }} onClick={handleCameraClick}>
              <Camera size={15} /> Camera
            </button>
            <button type="button" className="btn btn-surface btn-sm" style={{ flex: 1 }} onClick={handleGalleryClick}>
              <FolderOpen size={15} /> File
            </button>
            <button
              type="button"
              className={`btn btn-sm ${showGrid ? 'btn-gold' : 'btn-outline'}`}
              onClick={() => setShowGrid((g) => !g)}
            >
              <Grid3X3 size={15} />
            </button>
            {markers.length > 0 && (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setMarkers((m) => m.slice(0, -1))}
                title="Undo last mark"
              >
                <RotateCcw size={14} />
              </button>
            )}
          </div>

          {photoUrl && (
            <div style={{ marginBottom: 12 }}>
              <div
                onClick={handlePhotoTap}
                style={{
                  position: 'relative',
                  width: '100%',
                  borderRadius: 12,
                  overflow: 'hidden',
                  border: '1px solid var(--border-strong)',
                  background: '#000',
                  cursor: 'crosshair'
                }}
              >
                <img src={photoUrl} alt="Count reference" style={{ width: '100%', display: 'block', maxHeight: 280, objectFit: 'contain' }} />
                {showGrid && (
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      display: 'grid',
                      gridTemplateRows: `repeat(${gridRows}, 1fr)`,
                      gridTemplateColumns: `repeat(${gridCols}, 1fr)`,
                      pointerEvents: 'none'
                    }}
                  >
                    {Array.from({ length: gridRows * gridCols }).map((_, idx) => (
                      <div key={idx} style={{ border: '1px solid rgba(229,184,92,0.55)' }} />
                    ))}
                  </div>
                )}
                {markers.map((m, i) => (
                  <div
                    key={i}
                    style={{
                      position: 'absolute',
                      left: `${m.x}%`,
                      top: `${m.y}%`,
                      transform: 'translate(-50%, -50%)',
                      width: 18,
                      height: 18,
                      borderRadius: '50%',
                      background: '#22C55E',
                      color: '#052010',
                      fontSize: 9.5,
                      fontWeight: 800,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      boxShadow: '0 0 0 2px #000',
                      pointerEvents: 'none'
                    }}
                  >
                    {i + 1}
                  </div>
                ))}
              </div>

              <div className="row-between" style={{ marginTop: 8 }}>
                <div className="muted" style={{ fontSize: 12 }}>
                  Tap photo to mark · Marks: <b className="emerald">{markers.length}</b>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <input
                    className="input"
                    type="number"
                    min="1"
                    max="12"
                    value={gridRows}
                    onChange={(e) => setGridRows(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
                    style={{ width: 52, padding: '4px 6px', fontSize: 12 }}
                    aria-label="Grid rows"
                  />
                  <span className="muted" style={{ fontSize: 12 }}>×</span>
                  <input
                    className="input"
                    type="number"
                    min="1"
                    max="12"
                    value={gridCols}
                    onChange={(e) => setGridCols(Math.max(1, Math.min(12, Number(e.target.value) || 1)))}
                    style={{ width: 52, padding: '4px 6px', fontSize: 12 }}
                    aria-label="Grid cols"
                  />
                  {markers.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setMarkers([])}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Calculator Card */}
          {mode === 'cement' ? (
            <div className="card card-gold">
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>Cement Stack (Rows × Layers)</div>
              <div className="grid-2">
                <div className="field">
                  <label>Rows (line)</label>
                  <input className="input" type="number" inputMode="numeric" value={cementRows} onChange={(e) => setCementRows(e.target.value)} />
                </div>
                <div className="field">
                  <label>Layers (height)</label>
                  <input className="input" type="number" inputMode="numeric" value={cementLayers} onChange={(e) => setCementLayers(e.target.value)} />
                </div>
              </div>
              <div className="row-between" style={{ marginTop: 12 }}>
                <span className="muted" style={{ fontSize: 12.5 }}>Manual +/- adjust</span>
                <div className="row">
                  <button type="button" className="icon-btn" onClick={() => setCementAdjust((a) => a - 1)}>
                    <Minus size={16} />
                  </button>
                  <div style={{ minWidth: 42, textAlign: 'center', fontWeight: 700 }}>{cementAdjust >= 0 ? `+${cementAdjust}` : cementAdjust}</div>
                  <button type="button" className="icon-btn" onClick={() => setCementAdjust((a) => a + 1)}>
                    <Plus size={16} />
                  </button>
                </div>
              </div>
              <div className="divider" />
              <div className="row-between">
                <span className="muted" style={{ fontSize: 13 }}>Confirmed Count</span>
                <span style={{ fontSize: 24, fontWeight: 800 }} className="gold mono">{cementTotal} Bags</span>
              </div>
              <div className="muted" style={{ fontSize: 11.5, textAlign: 'right' }}>
                ≈ {(cementTotal * 50) / 1000} MT ({cementTotal * 50} kg)
              </div>
            </div>
          ) : (
            <div className="card card-gold">
              <div style={{ fontSize: 13.5, fontWeight: 700, marginBottom: 10 }}>Sariya Bundles × Bars Converter</div>
              <div className="field" style={{ marginBottom: 10 }}>
                <label>Bar Size (mm)</label>
                <div className="h-scroll">
                  {SARIYA_SIZES_MM.map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      className={`chip ${sariyaDia === sz ? 'active' : ''}`}
                      onClick={() => setSariyaDia(sz)}
                    >
                      {sz}mm
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid-3">
                <div className="field">
                  <label>Bundles</label>
                  <input className="input" type="number" inputMode="numeric" value={bundles} onChange={(e) => setBundles(e.target.value)} />
                </div>
                <div className="field">
                  <label>Bars/Bundle</label>
                  <input className="input" type="number" inputMode="numeric" value={barsPerBundle} onChange={(e) => setBarsPerBundle(e.target.value)} />
                </div>
                <div className="field">
                  <label>Length (m)</label>
                  <input className="input" type="number" inputMode="decimal" value={barLengthM} onChange={(e) => setBarLengthM(e.target.value)} />
                </div>
              </div>
              <div className="row-between" style={{ marginTop: 12 }}>
                <span className="muted" style={{ fontSize: 12.5 }}>Manual +/- kg adjust</span>
                <div className="row">
                  <button type="button" className="icon-btn" onClick={() => setSariyaAdjust((a) => a - 10)}>
                    <Minus size={16} />
                  </button>
                  <div style={{ minWidth: 52, textAlign: 'center', fontWeight: 700 }}>
                    {sariyaAdjust >= 0 ? `+${sariyaAdjust}` : sariyaAdjust}
                  </div>
                  <button type="button" className="icon-btn" onClick={() => setSariyaAdjust((a) => a + 10)}>
                    <Plus size={16} />
                  </button>
                </div>
              </div>
              <div className="divider" />
              <div className="row-between">
                <div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {sariyaCalc.totalBars} bars × {sariyaCalc.perBarKg} kg/bar
                  </div>
                  <div className="muted" style={{ fontSize: 11.5 }}>
                    Formula: d² / 162.2 × {barLengthM}m
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 22, fontWeight: 800 }} className="gold mono">
                    {sariyaFinalKg} kg
                  </div>
                  <div className="muted" style={{ fontSize: 11.5 }}>
                    {(sariyaFinalKg / 1000).toFixed(3)} MT
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="modal-foot">
          <div className="grid-2">
            <button type="button" className="btn btn-gold" onClick={() => handleConfirm('bill')}>
              <Check size={16} /> Push to Bill
            </button>
            <button type="button" className="btn btn-surface" onClick={() => handleConfirm('maal')}>
              <Check size={16} /> Push to Maal
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
