import React from 'react'
import { Home, FileText, Package, BookOpen } from 'lucide-react'
import { getIndustryPack } from '../config/industryPacks.js'

export default function BottomNav({ activeTab, onChange, company }) {
  const { labels } = getIndustryPack(company)
  const TABS = [
    { id: 'home', label: labels.navHome, Icon: Home },
    { id: 'bill', label: labels.navBill, Icon: FileText },
    { id: 'maal', label: labels.navMaal, Icon: Package },
    { id: 'khata', label: labels.navKhata, Icon: BookOpen }
  ]
  return (
    <nav className="app-bottom-nav" aria-label="Primary">
      {TABS.map(({ id, label, Icon }) => {
        const active = activeTab === id
        return (
          <button
            key={id}
            type="button"
            className={`nav-item ${active ? 'active' : ''}`}
            onClick={() => onChange(id)}
          >
            <Icon size={20} strokeWidth={active ? 2.3 : 1.8} />
            <span>{label}</span>
          </button>
        )
      })}
    </nav>
  )
}
