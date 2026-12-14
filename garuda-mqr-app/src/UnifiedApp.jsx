import React, { useEffect, useState } from 'react'
import App from './App'
import ManagerApp from './panels/manager/ManagerApp'
import whitelabel from './config/whitelabel.json'

const ROLE_KEY = 'mqr_unified_active_role'

const ROLES = [
  {
    id: 'operator',
    title: 'Operator',
    badge: 'QR & UTR Desk',
    desc: 'QR banayein, WhatsApp par bhejein, aur payment UTR submit karein.'
  },
  {
    id: 'manager',
    title: 'Manager',
    badge: 'Team & Control',
    desc: 'Operator devices approve karein, team ko link bhejein, aur website payment link copy karein.'
  }
]

export default function UnifiedApp() {
  const [role, setRole] = useState(() => {
    try {
      const saved = localStorage.getItem(ROLE_KEY)
      return saved === 'operator' || saved === 'manager' ? saved : 'launcher'
    } catch {
      return 'launcher'
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem(ROLE_KEY, role)
    } catch {
      // Ignore storage errors
    }
  }, [role])

  if (role === 'launcher') {
    return (
      <div className="unified-launcher">
        <div className="unified-launcher-inner">
          <div className="unified-brand-tag">{whitelabel.appName || 'Sacche Badshah'}</div>
          <h1 className="unified-launcher-title">Apna Role Chunein</h1>
          <p className="unified-launcher-sub">
            Operator ya Manager me se ek chunein. Baad me upar se 1 tap me badal sakte hain.
          </p>

          <div className="unified-role-list">
            {ROLES.map((item) => (
              <button
                key={item.id}
                type="button"
                className="unified-role-card"
                onClick={() => setRole(item.id)}
              >
                <div className="unified-role-head">
                  <span className="unified-role-name">{item.title}</span>
                  <span className="unified-role-badge">{item.badge}</span>
                </div>
                <div className="unified-role-desc">{item.desc}</div>
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="unified-shell">
      <div className="unified-role-bar" role="navigation" aria-label="Role switcher">
        <button
          type="button"
          className="unified-bar-home"
          onClick={() => setRole('launcher')}
          title="Role Launcher"
        >
          ← Back
        </button>
        <div className="unified-bar-tabs">
          <button
            type="button"
            className={`unified-bar-tab ${role === 'operator' ? 'active' : ''}`}
            onClick={() => setRole('operator')}
          >
            Operator
          </button>
          <button
            type="button"
            className={`unified-bar-tab ${role === 'manager' ? 'active' : ''}`}
            onClick={() => setRole('manager')}
          >
            Manager
          </button>
        </div>
      </div>

      <div className="unified-stage">
        {role === 'operator' && <App />}
        {role === 'manager' && <ManagerApp />}
      </div>
    </div>
  )
}
