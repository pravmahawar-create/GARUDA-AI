import React, { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'

export function formatAgentRateSummary(agent) {
  if (!agent) return ''
  const parts = []
  if (Number(agent.steelRate) > 0) {
    parts.push(
      `Steel ${
        agent.steelRateType === 'pct'
          ? `${agent.steelRate}%`
          : `₹${agent.steelRate}/${agent.steelRateType === 'mt' ? 'MT' : agent.steelRateType}`
      }`
    )
  }
  if (Number(agent.cementRate) > 0) {
    parts.push(
      `Cement ${
        agent.cementRateType === 'pct'
          ? `${agent.cementRate}%`
          : `₹${agent.cementRate}/${agent.cementRateType === 'mt' ? 'MT' : agent.cementRateType}`
      }`
    )
  }
  return parts.join(' · ') || 'No rate set'
}

export default function AgentModal({
  open,
  initialAgent = null,
  companyId,
  onClose,
  onSave,
  showToast
}) {
  const [form, setForm] = useState({
    name: '',
    phone: '',
    steelRate: '',
    steelRateType: 'kg',
    cementRate: '',
    cementRateType: 'bag',
    active: true,
    notes: ''
  })

  useEffect(() => {
    if (!open) return
    if (initialAgent && initialAgent.id) {
      setForm({
        name: initialAgent.name || '',
        phone: initialAgent.phone || '',
        steelRate: initialAgent.steelRate ?? '',
        steelRateType: initialAgent.steelRateType || 'kg',
        cementRate: initialAgent.cementRate ?? '',
        cementRateType: initialAgent.cementRateType || 'bag',
        active: initialAgent.active !== false,
        notes: initialAgent.notes || ''
      })
    } else {
      setForm({
        name: '',
        phone: '',
        steelRate: '',
        steelRateType: 'kg',
        cementRate: '',
        cementRateType: 'bag',
        active: true,
        notes: ''
      })
    }
  }, [open, initialAgent])

  if (!open) return null

  const isEdit = Boolean(initialAgent && initialAgent.id)

  const handleSubmit = async () => {
    if (!form.name.trim()) {
      showToast?.('Agent naam daalein', 'error')
      return
    }
    const payload = {
      ...(isEdit ? { id: initialAgent.id, createdAt: initialAgent.createdAt } : {}),
      companyId: initialAgent?.companyId || companyId,
      name: form.name.trim(),
      phone: form.phone.trim(),
      steelRate: Math.max(0, Number(form.steelRate) || 0),
      steelRateType: form.steelRateType,
      cementRate: Math.max(0, Number(form.cementRate) || 0),
      cementRateType: form.cementRateType,
      active: Boolean(form.active),
      notes: form.notes.trim()
    }
    const saved = await onSave(payload)
    onClose?.(saved)
  }

  return createPortal(
    <div className="modal-backdrop" onClick={() => onClose?.(null)}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div style={{ fontWeight: 700 }}>
            {isEdit ? 'Edit Commission Agent' : 'Add Commission Agent'}
          </div>
        </div>
        <div className="modal-body stack">
          <div className="grid-2">
            <div className="field">
              <label>Agent Name *</label>
              <input
                className="input"
                placeholder="Agent ka naam"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                autoFocus
              />
            </div>
            <div className="field">
              <label>Mobile</label>
              <input
                className="input"
                type="tel"
                placeholder="10-digit number"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
              />
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Steel Rate</label>
              <input
                className="input"
                type="number"
                inputMode="decimal"
                placeholder="0.30"
                value={form.steelRate}
                onChange={(e) => setForm({ ...form, steelRate: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Steel Rate Type</label>
              <select
                className="select"
                value={form.steelRateType}
                onChange={(e) => setForm({ ...form, steelRateType: e.target.value })}
              >
                <option value="kg">₹ / kg</option>
                <option value="mt">₹ / MT</option>
                <option value="pct">% of value</option>
              </select>
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Cement Rate</label>
              <input
                className="input"
                type="number"
                inputMode="decimal"
                placeholder="5"
                value={form.cementRate}
                onChange={(e) => setForm({ ...form, cementRate: e.target.value })}
              />
            </div>
            <div className="field">
              <label>Cement Rate Type</label>
              <select
                className="select"
                value={form.cementRateType}
                onChange={(e) => setForm({ ...form, cementRateType: e.target.value })}
              >
                <option value="bag">₹ / bag</option>
                <option value="mt">₹ / MT</option>
                <option value="pct">% of value</option>
              </select>
            </div>
          </div>
          <label className="row" style={{ fontSize: 13, color: 'var(--text-2)' }}>
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm({ ...form, active: e.target.checked })}
            />
            Active Agent
          </label>
        </div>
        <div className="modal-foot grid-2">
          <button type="button" className="btn btn-outline" onClick={() => onClose?.(null)}>
            Cancel
          </button>
          <button type="button" className="btn btn-gold" onClick={handleSubmit}>
            Save Agent
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
