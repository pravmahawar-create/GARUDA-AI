import React, { useEffect, useMemo, useState } from 'react'
import QRCode from 'qrcode'

const QUICK_AMOUNTS = [500, 1000, 2000, 5000, 10000]

function sanitizeReturnUrl(raw) {
  const trimmed = String(raw || '').trim()
  if (!trimmed) return ''
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString()
    }
  } catch {
    // Ignore invalid URL
  }
  return ''
}

function getQueryParams() {
  if (typeof window === 'undefined') return {}
  const sp = new URLSearchParams(window.location.search)
  return {
    merchantId: (sp.get('merchant') || sp.get('merchantId') || 'm_raipur_dev').trim(),
    amount: sp.get('amount') || '',
    ref: (sp.get('ref') || sp.get('userId') || '').trim(),
    returnUrl: sanitizeReturnUrl(sp.get('returnUrl') || sp.get('callback') || ''),
    apiBase: (sp.get('api') || '').trim()
  }
}

function buildStaticUpiUri(upiId, payeeName) {
  const pa = encodeURIComponent(String(upiId || ''))
  const pn = encodeURIComponent(String(payeeName || 'Merchant'))
  return `upi://pay?pa=${pa}&pn=${pn}&cu=INR`
}

export default function PayinApp() {
  const qp = useMemo(() => getQueryParams(), [])
  const apiBase = useMemo(
    () => (qp.apiBase || '').replace(/\/+$/, '').replace(/\/api\/mqr.*$/i, ''),
    [qp.apiBase]
  )

  const [merchantInfo, setMerchantInfo] = useState(null)
  const [payerRef, setPayerRef] = useState(qp.ref || '')
  const [amountInr, setAmountInr] = useState(qp.amount || '500')
  const [session, setSession] = useState(null)
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [utr, setUtr] = useState('')
  const [proofName, setProofName] = useState('')
  const [proofImage, setProofImage] = useState('')
  const [extractingProof, setExtractingProof] = useState(false)
  const [proofExtraction, setProofExtraction] = useState(null)
  const [submittedResult, setSubmittedResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  const showToast = (msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 2500)
  }

  useEffect(() => {
    let active = true
    fetch(`${apiBase}/api/mqr/public/payin/${encodeURIComponent(qp.merchantId)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return
        if (data?.success && data.merchant) {
          setMerchantInfo(data.merchant)
        } else {
          setError(data?.message || 'Merchant checkout unavailable')
        }
      })
      .catch(() => {
        if (active) setError('Network unavailable. Please retry.')
      })
    return () => {
      active = false
    }
  }, [apiBase, qp.merchantId])

  useEffect(() => {
    if (!session?.upiId) {
      setQrDataUrl('')
      return
    }
    const staticUri = buildStaticUpiUri(session.upiId, session.payeeName)
    QRCode.toDataURL(staticUri, { width: 260, margin: 2 })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(''))
  }, [session?.upiId, session?.payeeName])

  const copyText = async (text, label) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(String(text))
        showToast(`${label} copied!`)
        return
      }
    } catch {
      // Ignore
    }
    showToast('Copy unavailable')
  }

  const handleGenerate = async (e) => {
    e.preventDefault()
    const amt = Number(amountInr)
    if (!amt || amt < 1) {
      setError('Enter a valid deposit amount')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await fetch(`${apiBase}/api/mqr/public/payin/${encodeURIComponent(qp.merchantId)}/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amountInr: amt,
          payerRef: payerRef.trim() || 'GUEST_PLAYER'
        })
      })
      const data = await res.json()
      if (!res.ok || !data?.success) {
        if (
          res.status === 423 ||
          data?.error === 'GLOBAL_KILL_SWITCH_ACTIVE' ||
          data?.error === 'MERCHANT_KILL_SWITCH_ACTIVE' ||
          data?.error === 'SERVICE_HOLD' ||
          data?.error === 'SERVICE_UNAVAILABLE'
        ) {
          setMerchantInfo((prev) => ({
            ...(prev || {}),
            killSwitchPaused:
              data?.error === 'MERCHANT_KILL_SWITCH_ACTIVE'
                ? true
                : prev?.killSwitchPaused,
            serviceHold:
              data?.error === 'GLOBAL_KILL_SWITCH_ACTIVE' ||
              data?.error === 'SERVICE_HOLD' ||
              data?.error === 'SERVICE_UNAVAILABLE'
                ? true
                : prev?.serviceHold
          }))
        }
        setError(data?.message || 'Unable to assign payment account right now')
        return
      }
      setSession(data.session)
      setSubmittedResult(null)
      setUtr('')
      setProofName('')
      setProofImage('')
      setProofExtraction(null)
    } catch {
      setError('Network error while loading payment account')
    } finally {
      setBusy(false)
    }
  }

  const handleProofUpload = (e) => {
    const file = e.target.files?.[0]
    if (!file) {
      setProofName('')
      setProofImage('')
      setProofExtraction(null)
      return
    }
    setProofName(file.name)
    setProofExtraction(null)
    setError('')

    const reader = new FileReader()
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : ''
      if (!dataUrl) return
      setProofImage(dataUrl)
      setExtractingProof(true)
      try {
        const res = await fetch(
          `${apiBase}/api/mqr/public/payin/${encodeURIComponent(qp.merchantId)}/extract-proof`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionId: session?.sessionId || '',
              imageDataUrl: dataUrl
            })
          }
        )
        let data = null
        try {
          data = await res.json()
        } catch {
          data = null
        }
        if (res.ok && data?.success && data.extraction) {
          setProofExtraction(data.extraction)
          if (data.extraction.utr && /^\d{12}$/.test(data.extraction.utr)) {
            setUtr(data.extraction.utr)
            showToast('UTR auto-filled from screenshot!')
          }
        } else {
          setProofExtraction({
            ocrAvailable: false,
            message: data?.message || 'Could not auto-read this image. Please enter the 12-digit UTR manually.'
          })
        }
      } catch {
        setProofExtraction({
          ocrAvailable: false,
          message: 'Auto-read unavailable right now. Please enter the 12-digit UTR manually.'
        })
      } finally {
        setExtractingProof(false)
      }
    }
    reader.readAsDataURL(file)
  }

  const handleSubmitUtr = async (e) => {
    e.preventDefault()
    const cleanUtr = utr.replace(/\D/g, '')
    if (!/^\d{12}$/.test(cleanUtr)) {
      setError('Please enter exact 12-digit UTR / Reference number')
      return
    }
    setBusy(true)
    setError('')
    try {
      const proofMeta = proofExtraction
        ? {
            ocrAvailable: Boolean(proofExtraction.ocrAvailable),
            utrExtracted: Boolean(proofExtraction.utr),
            extractedUtr: proofExtraction.utr || null,
            extractedAmountInr: proofExtraction.amountInr ?? null,
            extractedUpiId: proofExtraction.upiId || null,
            status: proofExtraction.status || 'UNKNOWN',
            confidence: proofExtraction.confidence || 'LOW',
            checks: proofExtraction.checks || null
          }
        : null
      const res = await fetch(`${apiBase}/api/mqr/public/payin/${encodeURIComponent(qp.merchantId)}/utr`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: session.sessionId,
          utr: cleanUtr,
          idempotencyKey: `pub_${session.sessionId}_${cleanUtr}`,
          proofImage: proofImage || null,
          proofMeta
        })
      })
      const data = await res.json()
      if (!res.ok || !data?.success) {
        setError(data?.message || 'Submission failed')
        return
      }
      setSubmittedResult(data.result)
      showToast('Deposit Payment Submitted!')
    } catch {
      setError('Network error while submitting')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel-shell" style={{ maxWidth: 480, margin: '0 auto' }}>
      <header className="panel-header">
        <div>
          <div className="panel-title">{merchantInfo?.brandName || 'Instant Deposit'}</div>
          <div className="panel-sub">UPI & Bank Deposit</div>
        </div>
        <span
          className={
            merchantInfo && (merchantInfo.serviceHold || merchantInfo.killSwitchPaused || (merchantInfo.status && merchantInfo.status !== 'ACTIVE'))
              ? 'pill pill-danger'
              : 'pill pill-sage'
          }
        >
          {merchantInfo && (merchantInfo.serviceHold || merchantInfo.killSwitchPaused || (merchantInfo.status && merchantInfo.status !== 'ACTIVE'))
            ? 'PAUSED'
            : 'AUTO-ACTIVE'}
        </span>
      </header>

      <main className="panel-body">
        {error && (
          <div
            className="card"
            style={{
              borderColor: 'var(--danger, #c62828)',
              background: 'rgba(198, 40, 40, 0.08)',
              color: 'var(--danger, #c62828)',
              marginBottom: 12
            }}
          >
            {error}
          </div>
        )}

        {merchantInfo && (merchantInfo.serviceHold || merchantInfo.killSwitchPaused || (merchantInfo.status && merchantInfo.status !== 'ACTIVE')) ? (
          <div className="card" style={{ textAlign: 'center', padding: 24 }}>
            <div style={{ fontSize: 18, fontWeight: 800, color: '#b45309', marginBottom: 8 }}>
              Deposits Temporarily Paused
            </div>
            <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>
              {merchantInfo.serviceHold
                ? merchantInfo.serviceHoldReason || 'System maintenance is in progress. Please try again shortly.'
                : 'This deposit counter is temporarily paused. Please check back in a few minutes.'}
            </div>
            {qp.returnUrl && (
              <a
                href={qp.returnUrl}
                className="btn btn-secondary"
                style={{ width: '100%', display: 'inline-block', textDecoration: 'none' }}
              >
                Return to Site
              </a>
            )}
          </div>
        ) : submittedResult ? (
          <div className="card" style={{ textAlign: 'center', padding: 20 }}>
            <div style={{ fontSize: 20, fontWeight: 800, color: '#15803d', marginBottom: 8 }}>
              Deposit Payment Submitted!
            </div>
            <div style={{ fontSize: 14, marginBottom: 12 }}>
              Amount: <strong>₹{(Number(submittedResult.amountMinor || 0) / 100).toLocaleString('en-IN')}</strong>
            </div>
            <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 16 }}>
              UTR: <strong>{submittedResult.utr}</strong>
              <br />
              Status: <strong>{submittedResult.status}</strong>
            </div>
            {qp.returnUrl ? (
              <a
                href={qp.returnUrl}
                className="btn btn-primary"
                style={{ width: '100%', display: 'inline-block', textDecoration: 'none' }}
              >
                Return to Site
              </a>
            ) : (
              <button
                type="button"
                className="btn btn-primary"
                style={{ width: '100%' }}
                onClick={() => {
                  setSession(null)
                  setSubmittedResult(null)
                  setUtr('')
                }}
              >
                Make Another Deposit
              </button>
            )}
          </div>
        ) : !session ? (
          <form className="card" onSubmit={handleGenerate}>
            <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 12 }}>Deposit Amount</div>
            <div className="field">
              <label className="field-label" htmlFor="pay-ref">User ID / Mobile Number</label>
              <input
                id="pay-ref"
                className="input"
                placeholder="Enter your User ID or Phone"
                value={payerRef}
                onChange={(e) => setPayerRef(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="pay-amt">Amount (₹)</label>
              <input
                id="pay-amt"
                className="input"
                type="number"
                min="1"
                value={amountInr}
                onChange={(e) => setAmountInr(e.target.value)}
                required
              />
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
              {QUICK_AMOUNTS.map((amt) => (
                <button
                  key={amt}
                  type="button"
                  className={`chip ${Number(amountInr) === amt ? 'active' : ''}`}
                  onClick={() => setAmountInr(String(amt))}
                >
                  ₹{amt.toLocaleString('en-IN')}
                </button>
              ))}
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
              {busy ? 'Loading Payment Account...' : 'Show QR / Bank Details'}
            </button>
          </form>
        ) : (
          <div className="card">
            <div className="row-between" style={{ marginBottom: 10 }}>
              <div style={{ fontSize: 18, fontWeight: 800 }}>
                Deposit ₹{(Number(session.amountMinor || 0) / 100).toLocaleString('en-IN')}
              </div>
              <span className="pill pill-sage">
                {session.upiId ? 'STATIC QR' : 'BANK TRANSFER ONLY'}
              </span>
            </div>

            {session.upiId && qrDataUrl && (
              <div style={{ textAlign: 'center', margin: '10px 0' }}>
                <img
                  src={qrDataUrl}
                  alt="Static UPI QR"
                  style={{ width: 220, height: 220, borderRadius: 12, border: '1px solid #e5e7eb' }}
                />
              </div>
            )}

            <div
              style={{
                padding: 10,
                borderRadius: 10,
                background: 'rgba(15, 23, 42, 0.04)',
                marginBottom: 12,
                fontSize: 13
              }}
            >
              {session.upiId && (
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <span>
                    UPI ID: <strong>{session.upiId}</strong>
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => copyText(session.upiId, 'UPI ID')}
                  >
                    Copy
                  </button>
                </div>
              )}
              <div>
                Name: <strong>{session.accountHolderName || session.payeeName}</strong>
              </div>
              {session.accountNumber && (
                <div style={{ marginTop: session.upiId ? 8 : 6, paddingTop: session.upiId ? 8 : 6, borderTop: '1px dashed #cbd5e1' }}>
                  <div>Bank: <strong>{session.bankName || 'Bank Transfer'}</strong></div>
                  <div className="row-between" style={{ marginTop: 4 }}>
                    <span>A/C: <strong>{session.accountNumber}</strong></span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => copyText(session.accountNumber, 'Account Number')}
                    >
                      Copy
                    </button>
                  </div>
                  {session.ifscCode && (
                    <div className="row-between" style={{ marginTop: 4 }}>
                      <span>IFSC: <strong>{session.ifscCode}</strong></span>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => copyText(session.ifscCode, 'IFSC Code')}
                      >
                        Copy
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <form onSubmit={handleSubmitUtr}>
              <div className="field">
                <label className="field-label" htmlFor="pay-proof">
                  Upload Payment Screenshot (Auto-Reads UTR)
                </label>
                <input
                  id="pay-proof"
                  className="input"
                  type="file"
                  accept="image/*"
                  onChange={handleProofUpload}
                />
                {proofName && (
                  <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                    Attached: {proofName}
                  </div>
                )}
                {extractingProof && (
                  <div style={{ fontSize: 12, color: 'var(--primary, #2563eb)', marginTop: 6, fontWeight: 600 }}>
                    Reading payment screenshot...
                  </div>
                )}
                {proofExtraction && !extractingProof && (
                  <div
                    style={{
                      marginTop: 8,
                      padding: '8px 10px',
                      borderRadius: 8,
                      fontSize: 12,
                      background: proofExtraction.checks?.duplicateUtr
                        ? 'rgba(198, 40, 40, 0.08)'
                        : 'rgba(21, 128, 61, 0.08)',
                      border: `1px solid ${
                        proofExtraction.checks?.duplicateUtr ? '#c62828' : '#15803d'
                      }`
                    }}
                  >
                    <div style={{ fontWeight: 700, marginBottom: 4 }}>
                      {proofExtraction.message}
                    </div>
                    {proofExtraction.ocrAvailable && (
                      <div style={{ display: 'grid', gap: 2 }}>
                        <div>
                          UTR: <strong>{proofExtraction.utr || 'Not detected'}</strong> · Status:{' '}
                          <strong>{proofExtraction.status}</strong>
                        </div>
                        <div>
                          Amount: <strong>{proofExtraction.amountInr ? `₹${proofExtraction.amountInr}` : '—'}</strong>
                          {proofExtraction.checks?.amountMatch === true && ' (Matches)'}
                          {proofExtraction.checks?.amountMatch === false && ' (Mismatch)'}
                          {' · '}VPA: <strong>{proofExtraction.upiId || '—'}</strong>
                          {proofExtraction.checks?.vpaMatch === true && ' (Matches)'}
                          {proofExtraction.checks?.vpaMatch === false && ' (Mismatch)'}
                        </div>
                        {proofExtraction.checks?.duplicateUtr && (
                          <div style={{ color: '#c62828', fontWeight: 700 }}>
                            Warning: This UTR was already submitted on another session.
                          </div>
                        )}
                      </div>
                    )}
                    {proofExtraction.checks?.npciVerificationNote && (
                      <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                        {proofExtraction.checks.npciVerificationNote}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="field">
                <label className="field-label" htmlFor="pay-utr">12-Digit UTR / Reference No *</label>
                <input
                  id="pay-utr"
                  className="input"
                  inputMode="numeric"
                  maxLength={12}
                  placeholder="Auto-filled from screenshot or enter 12-digit UTR"
                  value={utr}
                  onChange={(e) => setUtr(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  required
                />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={busy || extractingProof}>
                  {busy ? 'Submitting...' : 'Submit Deposit'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={busy}
                  onClick={() => {
                    setSession(null)
                    setProofImage('')
                    setProofName('')
                    setProofExtraction(null)
                    setUtr('')
                  }}
                >
                  Back
                </button>
              </div>
            </form>
          </div>
        )}
      </main>

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
