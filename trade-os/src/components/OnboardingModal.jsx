import React, { useState } from 'react'
import { Building2, Check, Sparkles, ArrowRight } from 'lucide-react'
import { APP_NAME, APP_VERSION_LABEL } from '../config/appMeta.js'
import { DEFAULT_INDUSTRY_PACK_ID, getIndustryPackList, getIndustryPack } from '../config/industryPacks.js'
import { suggestShortCode, normalizeOnboardingFirm } from '../lib/onboarding.js'

export default function OnboardingModal({ onComplete }) {
  const [name, setName] = useState('')
  const [shortName, setShortName] = useState('')
  const [shortCode, setShortCode] = useState('')
  const [codeTouched, setCodeTouched] = useState(false)
  const [industryPackId, setIndustryPackId] = useState(DEFAULT_INDUSTRY_PACK_ID)
  const [seedStarterCatalog, setSeedStarterCatalog] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const handleNameChange = (value) => {
    setName(value)
    setError('')
    if (!codeTouched) {
      setShortCode(suggestShortCode(value))
    }
  }

  const handleCodeChange = (value) => {
    setCodeTouched(true)
    setError('')
    setShortCode(value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))
  }

  const handleSubmit = async (e) => {
    e?.preventDefault?.()
    if (saving) return
    const result = normalizeOnboardingFirm({
      name,
      shortName,
      shortCode,
      industryPackId,
      seedStarterCatalog
    })
    if (!result.valid) {
      setError(result.error)
      return
    }
    setSaving(true)
    setError('')
    try {
      await onComplete(result.company, { seedStarterCatalog: result.seedStarterCatalog })
    } catch (err) {
      setError(err?.message || 'Setup save nahi hua — dubara koshish karein.')
      setSaving(false)
    }
  }

  const packs = getIndustryPackList()
  const activePack = getIndustryPack(industryPackId)

  return (
    <div
      className="app-shell"
      style={{
        height: '100dvh',
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative'
      }}
    >
      {/* Anchored Top Header */}
      <header
        style={{
          flexShrink: 0,
          padding: 'calc(14px + env(safe-area-inset-top, 0px)) 16px 12px',
          borderBottom: '1px solid var(--border)',
          background: 'rgba(15, 20, 27, 0.94)',
          backdropFilter: 'blur(14px)',
          WebkitBackdropFilter: 'blur(14px)'
        }}
      >
        <div className="row-between">
          <div className="row" style={{ gap: 8 }}>
            <Building2 size={18} className="gold" />
            <div>
              <div style={{ fontSize: 15, fontWeight: 800, letterSpacing: '-0.01em' }}>
                {APP_NAME}
              </div>
              <div className="muted" style={{ fontSize: 11 }}>
                Apni Firm Setup Karein (100% Offline & Private)
              </div>
            </div>
          </div>
          <span className="badge badge-gold">{APP_VERSION_LABEL}</span>
        </div>
      </header>

      {/* Scrollable Middle Body */}
      <form
        id="onboarding-form"
        onSubmit={handleSubmit}
        className="stack"
        style={{
          flex: 1,
          overflowY: 'auto',
          WebkitOverflowScrolling: 'touch',
          overscrollBehaviorY: 'contain',
          padding: '14px 16px calc(110px + env(safe-area-inset-bottom, 0px))',
          gap: 12,
          transform: 'translateZ(0)',
          backfaceVisibility: 'hidden'
        }}
      >
        <div className="card card-gold" style={{ padding: '12px 13px', marginTop: 0 }}>
          <div className="row" style={{ gap: 7, marginBottom: 4 }}>
            <Sparkles size={15} className="gold" />
            <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--gold)' }}>
              Bilkul Fresh & Private Setup
            </span>
          </div>
          <div className="muted" style={{ fontSize: 11.5, lineHeight: 1.45 }}>
            Aapka sara data sirf aapke phone ke local storage mein save rehta hai. Kisi aur business ka koi data app mein nahi hai.
          </div>
        </div>

        <div className="field">
          <label htmlFor="onb-firm-name">Firm / Business Name *</label>
          <input
            id="onb-firm-name"
            className="input"
            placeholder="Apni firm ka naam likhein"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            autoFocus
            autoComplete="organization"
          />
        </div>

        <div className="grid-2">
          <div className="field">
            <label htmlFor="onb-short-name">Short Tab Name (Optional)</label>
            <input
              id="onb-short-name"
              className="input"
              placeholder="Chhota naam"
              value={shortName}
              onChange={(e) => setShortName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="onb-short-code">Invoice Short Code *</label>
            <input
              id="onb-short-code"
              className="input mono"
              placeholder="e.g. CO"
              value={shortCode}
              onChange={(e) => handleCodeChange(e.target.value)}
            />
          </div>
        </div>

        <div className="field">
          <label>Business Type (Industry Pack) *</label>
          <div className="stack-sm" style={{ gap: 7 }}>
            {packs.map((pack) => {
              const active = industryPackId === pack.id
              return (
                <button
                  key={pack.id}
                  type="button"
                  className={`card pressable ${active ? 'card-gold' : ''}`}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '10px 12px',
                    marginTop: 0,
                    borderColor: active ? 'var(--gold)' : 'var(--border)'
                  }}
                  onClick={() => setIndustryPackId(pack.id)}
                >
                  <div className="row-between">
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: active ? 'var(--gold)' : 'var(--text-1)' }}>
                        {pack.name}
                      </div>
                      <div className="muted" style={{ fontSize: 11, marginTop: 1 }}>
                        {pack.tagline}
                      </div>
                    </div>
                    <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                      <span className="badge badge-muted" style={{ fontSize: 10 }}>{pack.shortName}</span>
                      {active && <Check size={16} className="gold" />}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
          <div className="muted" style={{ fontSize: 10.5, marginTop: 5 }}>
            Active Pack: <b>{activePack.shortName}</b> · Default GST: <b>{activePack.defaultGstRate}%</b> · Units: {activePack.units.join(', ')}
          </div>
        </div>

        <label
          className="card row-between"
          style={{
            padding: '11px 12px',
            marginTop: 0,
            cursor: 'pointer',
            gap: 10
          }}
        >
          <div>
            <div style={{ fontSize: 12.5, fontWeight: 700 }}>Starter Item Catalog add karein</div>
            <div className="muted" style={{ fontSize: 11, marginTop: 1 }}>
              {activePack.shortName} ke basic items (0 rate, 0 stock) ready milenge — baad mein edit/delete kar sakte hain.
            </div>
          </div>
          <input
            type="checkbox"
            checked={seedStarterCatalog}
            onChange={(e) => setSeedStarterCatalog(e.target.checked)}
            style={{ width: 18, height: 18, accentColor: 'var(--gold)', flexShrink: 0 }}
          />
        </label>

        <div className="muted" style={{ fontSize: 11, lineHeight: 1.45 }}>
          GSTIN, Phone, Address, Bank Account aur UPI ID aap baad mein <b>Settings → Edit Company</b> mein kabhi bhi bhar sakte hain.
        </div>

        {error && (
          <div
            className="card card-coral"
            style={{
              padding: '9px 12px',
              marginTop: 0,
              fontSize: 12,
              color: '#FECACA',
              fontWeight: 600
            }}
          >
            {error}
          </div>
        )}
      </form>

      {/* Fixed Bottom Action Footer */}
      <footer
        style={{
          flexShrink: 0,
          position: 'fixed',
          bottom: 0,
          left: '50%',
          transform: 'translateX(-50%)',
          width: '100%',
          maxWidth: 500,
          padding: '12px 16px calc(14px + env(safe-area-inset-bottom, 0px))',
          background: 'rgba(15, 20, 27, 0.96)',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          borderTop: '1px solid var(--border)',
          zIndex: 50
        }}
      >
        <button
          type="submit"
          form="onboarding-form"
          className="btn btn-gold btn-block"
          disabled={saving}
          style={{ padding: '12px 16px', fontSize: 14, fontWeight: 800 }}
        >
          <span>{saving ? 'Setup ho raha hai...' : 'Start Business'}</span>
          {!saving && <ArrowRight size={16} />}
        </button>
      </footer>
    </div>
  )
}
