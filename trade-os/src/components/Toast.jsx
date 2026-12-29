import React from 'react'

export function Toast({ toast }) {
  if (!toast?.message) return null
  return (
    <div className={`toast ${toast.type || ''}`} role="status">
      {toast.message}
    </div>
  )
}

export function ConfirmModal({ open, title, message, confirmLabel = 'Confirm', danger = false, onConfirm, onCancel }) {
  if (!open) return null
  return (
    <div className="modal-backdrop no-print" onClick={onCancel}>
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div style={{ fontSize: 15.5, fontWeight: 700 }}>{title}</div>
        </div>
        <div className="modal-body">
          <div style={{ fontSize: 13.5, color: 'var(--text-2)', lineHeight: 1.5, whiteSpace: 'pre-line' }}>
            {message}
          </div>
        </div>
        <div className="modal-foot">
          <div className="grid-2">
            <button type="button" className="btn btn-outline" onClick={onCancel}>
              Cancel
            </button>
            <button
              type="button"
              className={`btn ${danger ? 'btn-coral' : 'btn-gold'}`}
              onClick={onConfirm}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
