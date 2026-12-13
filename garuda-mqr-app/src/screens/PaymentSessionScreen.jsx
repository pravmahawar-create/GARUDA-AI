import React, { useEffect, useState } from 'react'
import { Share } from '@capacitor/share'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { upiQrDataUrl, verifyQrDisplayConsistency } from '../lib/upi'

async function buildQrCardPngDataUrl({
  qrDataUrl,
  amountText,
  payeeName,
  payerRef,
  txnRef,
  brandName = 'Payment Request'
}) {
  if (!qrDataUrl || typeof document === 'undefined') return qrDataUrl
  try {
    const img = new Image()
    img.src = qrDataUrl
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = reject
    })
    const w = 520
    const h = 640
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return qrDataUrl

    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, w, h)

    ctx.fillStyle = '#1F6E58'
    ctx.fillRect(0, 0, w, 92)

    ctx.fillStyle = '#FFFFFF'
    ctx.font = 'bold 22px system-ui, -apple-system, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(String(brandName || 'Payment Request').slice(0, 28), w / 2, 42)
    ctx.font = 'bold 28px system-ui, -apple-system, sans-serif'
    ctx.fillText(amountText, w / 2, 78)

    ctx.drawImage(img, 80, 114, 360, 360)

    ctx.fillStyle = '#111827'
    ctx.font = 'bold 18px system-ui, -apple-system, sans-serif'
    if (payeeName) {
      ctx.fillText(`Payee: ${String(payeeName).slice(0, 34)}`, w / 2, 510)
    }
    ctx.fillStyle = '#4B5563'
    ctx.font = '16px system-ui, -apple-system, sans-serif'
    if (payerRef) {
      ctx.fillText(`Ref: ${String(payerRef).slice(0, 34)}`, w / 2, 542)
    }
    ctx.font = '13px monospace'
    ctx.fillText(`TXN: ${String(txnRef || '').slice(0, 36)}`, w / 2, 574)

    ctx.fillStyle = '#6B7280'
    ctx.font = '13px system-ui, -apple-system, sans-serif'
    ctx.fillText('Scan with any UPI app to pay exact amount', w / 2, 610)

    return canvas.toDataURL('image/png')
  } catch {
    return qrDataUrl
  }
}

function formatStatusBadge(status) {
  switch (status) {
    case 'ACTIVE':
    case 'QR_SHOWN':
      return { label: 'Awaiting Payment', cls: 'pill pill-info' }
    case 'UTR_SUBMITTED':
      return { label: 'UTR Submitted', cls: 'pill pill-warn' }
    case 'BANK_VERIFIED':
    case 'VERIFIED':
      return { label: 'Verified', cls: 'pill pill-sage' }
    case 'LATE_PAYMENT_REVIEW':
      return { label: 'Late Payment Review', cls: 'pill pill-warn' }
    case 'EXPIRED':
      return { label: 'Expired', cls: 'pill pill-danger' }
    case 'CANCELLED':
      return { label: 'Cancelled', cls: 'pill pill-neutral' }
    default:
      return { label: 'Awaiting Payment', cls: 'pill pill-info' }
  }
}

export default function PaymentSessionScreen({
  activeSessions,
  selectedSessionId,
  onSelectSession,
  isOnline,
  onSubmitUtr,
  onCancelSession,
  onNewPayment,
  clients = [],
  operatorProfile = null,
  brandName = 'Payment Request',
  onLogQrShare = null,
  busy,
  onToast
}) {
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [qrMismatchReason, setQrMismatchReason] = useState('')
  const [utrInput, setUtrInput] = useState('')
  const [recipientWa, setRecipientWa] = useState('')
  const [selectedClientId, setSelectedClientId] = useState('')
  const [localError, setLocalError] = useState('')

  const currentSession =
    (activeSessions || []).find((s) => s.sessionId === selectedSessionId) ||
    (activeSessions || [])[0] ||
    null

  useEffect(() => {
    if (!currentSession) return
    if (currentSession.clientWhatsapp) {
      setRecipientWa(String(currentSession.clientWhatsapp))
      setSelectedClientId(currentSession.clientId || '')
      return
    }
    const matched = (clients || []).find(
      (c) => c.payerRef && currentSession.payerRef && c.payerRef === currentSession.payerRef
    )
    if (matched) {
      setRecipientWa(String(matched.whatsappNumber || ''))
      setSelectedClientId(matched.clientId || '')
    } else {
      setRecipientWa('')
      setSelectedClientId('')
    }
  }, [currentSession?.sessionId, currentSession?.clientWhatsapp, currentSession?.payerRef, clients])

  useEffect(() => {
    let cancelled = false
    async function renderQr() {
      setQrMismatchReason('')
      if (!currentSession || !currentSession.upiUri) {
        setQrDataUrl('')
        return
      }
      const amountRupees = Number(currentSession.amountMinor || 0) / 100
      const consistency = verifyQrDisplayConsistency({
        qrAmount: amountRupees,
        qrReference: currentSession.txnRef || currentSession.sessionId,
        displayedAmount: amountRupees,
        displayedReference: currentSession.txnRef || currentSession.sessionId,
        qrPayloadUri: currentSession.upiUri
      })
      if (!consistency.consistent) {
        if (!cancelled) {
          setQrMismatchReason(consistency.reason || 'QR verification mismatch')
          setQrDataUrl('')
        }
        return
      }
      try {
        const dataUrl = await upiQrDataUrl(currentSession.upiUri, 360)
        if (!cancelled) {
          setQrDataUrl(dataUrl || '')
        }
      } catch {
        if (!cancelled) setQrDataUrl('')
      }
    }
    renderQr()
    return () => {
      cancelled = true
    }
  }, [currentSession?.sessionId, currentSession?.upiUri, currentSession?.amountMinor])

  if (!currentSession) {
    return (
      <div className="card" style={{ textAlign: 'center', padding: '28px 16px' }}>
        <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 6 }}>No Active Payment Session</div>
        <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 16 }}>
          Generate a dynamic QR to collect a payment and submit its 12-digit UTR.
        </div>
        <button type="button" className="btn btn-primary" onClick={onNewPayment}>
          + NEW PAYMENT
        </button>
      </div>
    )
  }

  const amountRupees = Number(currentSession.amountMinor || 0) / 100
  const badge = formatStatusBadge(currentSession.status)
  const canMutate = ![
    'BANK_VERIFIED',
    'VERIFIED',
    'CANCELLED',
    'UTR_SUBMITTED',
    'LATE_PAYMENT_REVIEW'
  ].includes(currentSession.status)

  const amountText = `₹${amountRupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const shareText = `Payment Request: ${amountText}\nPayee: ${currentSession.payeeName || brandName}\nRef: ${currentSession.payerRef || currentSession.txnRef || currentSession.sessionId}\nUPI Link: ${currentSession.upiUri}`

  const logShare = (channel) => {
    if (typeof onLogQrShare === 'function') {
      const cli = (clients || []).find((c) => c.clientId === selectedClientId)
      onLogQrShare(currentSession.sessionId, {
        channel,
        clientId: selectedClientId || currentSession.clientId || null,
        clientName: cli?.clientName || currentSession.clientName || '',
        recipientWhatsapp: recipientWa.replace(/\D/g, '')
      })
    }
  }

  const handleWhatsAppShare = () => {
    const digits = recipientWa.replace(/\D/g, '')
    const waDigits = digits.length === 10 ? `91${digits}` : digits
    logShare('WHATSAPP')
    const waUrl = waDigits
      ? `https://wa.me/${waDigits}?text=${encodeURIComponent(shareText)}`
      : `https://wa.me/?text=${encodeURIComponent(shareText)}`
    if (typeof window !== 'undefined') {
      window.open(waUrl, '_blank', 'noopener,noreferrer')
    }
    onToast(waDigits ? `Opening WhatsApp for +${waDigits}` : 'Opening WhatsApp share')
  }

  const handleDownloadQrPng = async () => {
    if (!qrDataUrl) return onToast('QR image not ready yet')
    const cardDataUrl = await buildQrCardPngDataUrl({
      qrDataUrl,
      amountText,
      payeeName: currentSession.payeeName,
      payerRef: currentSession.payerRef,
      txnRef: currentSession.txnRef || currentSession.sessionId,
      brandName
    })
    logShare('PNG_DOWNLOAD')
    if (typeof document !== 'undefined') {
      const a = document.createElement('a')
      a.href = cardDataUrl
      a.download = `qr-${currentSession.txnRef || currentSession.sessionId}.png`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      onToast('QR card PNG downloaded')
    }
  }

  const handleShareQr = async () => {
    logShare('IMAGE_SHARE')
    const cardDataUrl = await buildQrCardPngDataUrl({
      qrDataUrl,
      amountText,
      payeeName: currentSession.payeeName,
      payerRef: currentSession.payerRef,
      txnRef: currentSession.txnRef || currentSession.sessionId,
      brandName
    })

    // 1. Try Capacitor native file share
    if (cardDataUrl && cardDataUrl.startsWith('data:image/png;base64,')) {
      try {
        const base64Data = cardDataUrl.split(',')[1]
        const fileName = `qr-${currentSession.txnRef || currentSession.sessionId}.png`
        const saved = await Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: Directory.Cache
        })
        await Share.share({
          title: `Pay ${amountText}`,
          text: shareText,
          files: [saved.uri],
          dialogTitle: 'Share Payment QR Image'
        })
        return
      } catch {
        // Fallback to Web Share / text share
      }
    }

    // 2. Try Web Share API with File
    if (typeof navigator !== 'undefined' && navigator.share && cardDataUrl) {
      try {
        const res = await fetch(cardDataUrl)
        const blob = await res.blob()
        const file = new File([blob], `qr-${currentSession.txnRef || currentSession.sessionId}.png`, {
          type: 'image/png'
        })
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({ title: `Pay ${amountText}`, text: shareText, files: [file] })
          return
        }
        await navigator.share({ title: `Pay ${amountText}`, text: shareText })
        return
      } catch {
        // User cancelled or unsupported
      }
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(shareText)
        onToast('Payment details copied to clipboard')
        return
      } catch {
        // Ignore
      }
    }
    onToast('Share unavailable on this device')
  }

  const handleUtrSubmit = async (e) => {
    e.preventDefault()
    setLocalError('')
    const cleanUtr = utrInput.replace(/\D/g, '').trim()
    if (!/^\d{12}$/.test(cleanUtr)) {
      setLocalError('Enter a valid 12-digit numeric UTR.')
      return
    }
    const ok = await onSubmitUtr(currentSession.sessionId, cleanUtr)
    if (ok) {
      setUtrInput('')
    }
  }

  const handleCancel = async () => {
    setLocalError('')
    await onCancelSession(currentSession.sessionId)
  }

  return (
    <div>
      {activeSessions.length > 1 && (
        <div className="h-scroll" aria-label="Active sessions switcher">
          {activeSessions.map((sess, idx) => (
            <button
              key={sess.sessionId}
              type="button"
              className={`chip ${sess.sessionId === currentSession.sessionId ? 'active' : ''}`}
              onClick={() => onSelectSession(sess.sessionId)}
            >
              #{idx + 1} · ₹{(Number(sess.amountMinor || 0) / 100).toLocaleString('en-IN')}
            </button>
          ))}
        </div>
      )}

      <div className="card">
        <div className="row-between" style={{ marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>LOCKED AMOUNT</div>
            <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.02em' }}>
              ₹{amountRupees.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>
          <span className={badge.cls}>{badge.label}</span>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 8,
            padding: '10px 12px',
            borderRadius: 12,
            background: 'var(--surface-alt)',
            marginBottom: 12
          }}
        >
          <div>
            <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700 }}>PAYER REF</div>
            <div style={{ fontSize: 13, fontWeight: 700, wordBreak: 'break-word' }}>
              {currentSession.payerRef || '—'}
            </div>
          </div>
          <div>
            <div style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 700 }}>TXN REF</div>
            <div className="mono" style={{ fontSize: 11, fontWeight: 700, wordBreak: 'break-all' }}>
              {currentSession.txnRef || currentSession.sessionId}
            </div>
          </div>
        </div>

        {qrMismatchReason ? (
          <div className="banner banner-danger">
            <span>{qrMismatchReason}</span>
          </div>
        ) : (
          <div className="qr-frame">
            {qrDataUrl ? (
              <img className="qr-img" src={qrDataUrl} alt="Dynamic UPI Payment QR" />
            ) : (
              <div style={{ padding: 40, color: 'var(--muted)', fontSize: 13 }}>Generating QR...</div>
            )}
            {currentSession.payeeName && (
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)', marginTop: 8 }}>
                Payee: {currentSession.payeeName}
              </div>
            )}
          </div>
        )}

        <div
          style={{
            marginTop: 10,
            padding: '10px 12px',
            borderRadius: 12,
            background: 'var(--surface-alt)',
            display: 'grid',
            gap: 8
          }}
        >
          <div className="row-between">
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>
              DISPATCH TO CLIENT WHATSAPP
            </span>
            {operatorProfile?.boundWhatsappNumber && (
              <span className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                From: {operatorProfile.boundWhatsappNumber}
              </span>
            )}
          </div>

          {clients.length > 0 && (
            <select
              className="select"
              value={selectedClientId}
              onChange={(e) => {
                const cid = e.target.value
                setSelectedClientId(cid)
                const found = clients.find((c) => c.clientId === cid)
                if (found) setRecipientWa(String(found.whatsappNumber || ''))
              }}
            >
              <option value="">Select saved client (optional)</option>
              {clients.map((c) => (
                <option key={c.clientId} value={c.clientId}>
                  {c.clientName} ({c.whatsappNumber})
                </option>
              ))}
            </select>
          )}

          <input
            className="input mono"
            inputMode="tel"
            value={recipientWa}
            onChange={(e) => setRecipientWa(e.target.value)}
            placeholder="Client WhatsApp (e.g. 9822223333)"
          />

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button type="button" className="btn btn-primary" onClick={handleWhatsAppShare}>
              WHATSAPP SHARE
            </button>
            <button type="button" className="btn btn-secondary" onClick={handleShareQr}>
              SHARE QR IMAGE
            </button>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleDownloadQrPng}>
            DOWNLOAD QR PNG
          </button>
        </div>
      </div>

      {canMutate && (
        <form className="card" onSubmit={handleUtrSubmit}>
          <div className="field">
            <label className="field-label" htmlFor="session-utr">ENTER 12-DIGIT UTR</label>
            <input
              id="session-utr"
              className="input mono"
              inputMode="numeric"
              maxLength={12}
              value={utrInput}
              onChange={(e) => {
                setUtrInput(e.target.value.replace(/\D/g, '').slice(0, 12))
                setLocalError('')
              }}
              placeholder="123456789012"
              required
            />
          </div>

          {localError && (
            <div className="banner banner-danger">
              <span>{localError}</span>
            </div>
          )}

          {!isOnline && (
            <div className="banner banner-warn">
              <span>Offline — UTR will be queued locally and synced automatically.</span>
            </div>
          )}

          <div style={{ display: 'grid', gap: 10 }}>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={busy || utrInput.length !== 12}
            >
              {busy ? 'Submitting...' : 'SUBMIT FOR VERIFICATION'}
            </button>

            <button
              type="button"
              className="btn btn-danger"
              disabled={busy}
              onClick={handleCancel}
            >
              CANCEL SESSION
            </button>
          </div>
        </form>
      )}
    </div>
  )
}
