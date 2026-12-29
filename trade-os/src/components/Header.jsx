import React from 'react'
import { Settings, ChevronLeft } from 'lucide-react'

export default function Header({
  companies,
  activeCompanyId,
  onSelectCompany,
  onOpenSettings,
  title,
  onBack
}) {
  const showCompanies = !title && companies.length > 0
  return (
    <header className="app-header">
      {showCompanies ? (
        <div className="stack-sm" style={{ gap: 5 }}>
          <div
            style={{
              fontSize: 10,
              fontWeight: 800,
              letterSpacing: '0.09em',
              color: 'var(--gold)',
              textTransform: 'uppercase',
              lineHeight: 1
            }}
          >
            GARUDA TradeOS
          </div>
          <div className="row" style={{ gap: 8 }}>
          <div
            className={companies.length > 2 ? 'company-switcher h-scroll' : 'company-switcher'}
            style={{
              flex: 1,
              display: companies.length > 2 ? 'flex' : 'grid',
              gridTemplateColumns:
                companies.length <= 2 ? `repeat(${companies.length}, 1fr)` : undefined,
              overflowX: companies.length > 2 ? 'auto' : undefined
            }}
          >
            {companies.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`company-pill ${c.id === activeCompanyId ? 'active' : ''}`}
                style={companies.length > 2 ? { flexShrink: 0, paddingLeft: 12, paddingRight: 12 } : undefined}
                onClick={() => onSelectCompany(c.id)}
              >
                {c.shortName || c.shortCode || c.name}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="icon-btn"
            aria-label="Settings"
            onClick={onOpenSettings}
          >
            <Settings size={17} />
          </button>
        </div>
        </div>
      ) : (
        <div className="row-between">
          <div className="row" style={{ minWidth: 0 }}>
            {onBack && (
              <button type="button" className="icon-btn" onClick={onBack} aria-label="Back">
                <ChevronLeft size={19} />
              </button>
            )}
            <div style={{ fontSize: 16, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {title || 'GARUDA TradeOS'}
            </div>
          </div>
          {onOpenSettings && (
            <button type="button" className="icon-btn" onClick={onOpenSettings} aria-label="Settings">
              <Settings size={17} />
            </button>
          )}
        </div>
      )}
    </header>
  )
}
