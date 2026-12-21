import React, { useEffect, useState } from 'react'
import { getSetting } from '../db'
import { acknowledgeRecoveryShown } from '../lib/sync'

export default function RecoveryKeyModal() {
  const [pending, setPending] = useState(null)
  const [confirmed, setConfirmed] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    ;(async () => {
      const ack = Boolean(await getSetting('billingRecoveryAcknowledged', false))
      if (ack) {
        await acknowledgeRecoveryShown()
        return
      }
      const p = await getSetting('billingPendingRecovery', null)
      if (p && p.merchantCode && p.recoveryCode) setPending(p)
    })()
    const onIssued = async (e) => {
      const ack = Boolean(await getSetting('billingRecoveryAcknowledged', false))
      if (ack) return
      if (e && e.detail && e.detail.recoveryCode) setPending(e.detail)
    }
    window.addEventListener('garuda:recovery-issued', onIssued)
    return () => window.removeEventListener('garuda:recovery-issued', onIssued)
  }, [])

  if (!pending) return null

  const text = `GARUDA Billing Recovery Key\nMerchant Code: ${pending.merchantCode}\nRecovery Code: ${pending.recoveryCode}\n(Ise safe rakhein — naye phone par data wapas laane ke kaam aayega)`

  const copyAll = async () => {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // ignore
    }
  }

  const shareAll = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'GARUDA Billing Recovery Key', text })
      else await copyAll()
    } catch {
      // ignore
    }
  }

  const finish = async () => {
    if (!confirmed) return
    await acknowledgeRecoveryShown()
    setPending(null)
  }

  const dismiss = async () => {
    await acknowledgeRecoveryShown()
    setPending(null)
  }

  return (
    <div className="modal-bg" style={{ zIndex: 9999 }}>
      <div className="modal" style={{ maxWidth: 420 }}>
        <div className="modal-head" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="modal-title">🔐 Merchant Recovery Key</div>
          <button className="ghost" onClick={dismiss} style={{ padding: '4px 10px', fontSize: 16 }} aria-label="Close">✕</button>
        </div>
        <div className="modal-body">
          <div style={{ background: '#fff3cd', color: '#664d03', padding: '10px 12px', borderRadius: 8, fontSize: 13, marginBottom: 12 }}>
            <strong>Zaroori Chetavni:</strong> Ise safe jagah likh ya save kar lein — <strong>ye Recovery Code dobara nahi dikhega!</strong> Naye phone par data wapas laane ke liye dono codes zaroori hain.
          </div>
          <div className="card" style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>Merchant Code</div>
            <div style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: 15, marginBottom: 8, userSelect: 'text' }}>{pending.merchantCode}</div>
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>Recovery Code</div>
            <div style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: 15, userSelect: 'text' }}>{pending.recoveryCode}</div>
          </div>
          <div className="row" style={{ gap: 8, marginBottom: 14 }}>
            <button className="ghost" style={{ flex: 1 }} onClick={copyAll}>{copied ? '✓ Copied' : 'Copy'}</button>
            <button className="ghost" style={{ flex: 1 }} onClick={shareAll}>Share</button>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, marginBottom: 12, cursor: 'pointer' }}>
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            <span>Maine Merchant Code aur Recovery Code safe rakh liya hai</span>
          </label>
          <button className="btn" disabled={!confirmed} onClick={finish} style={{ width: '100%' }}>
            Aage badhein
          </button>
        </div>
      </div>
    </div>
  )
}
