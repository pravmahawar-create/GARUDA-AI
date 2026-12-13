import React, { useState } from 'react'

function formatInrFromMinor(minor) {
  const rupees = Number(minor || 0) / 100
  return `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}

function bindStatusBadge(status) {
  switch (status) {
    case 'BOUND':
      return { label: 'Bound', cls: 'pill pill-sage' }
    case 'PENDING_APPROVAL':
      return { label: 'Pending Admin Approval', cls: 'pill pill-warn' }
    case 'REVOKED':
      return { label: 'Revoked', cls: 'pill pill-danger' }
    default:
      return { label: 'Unregistered', cls: 'pill pill-neutral' }
  }
}

export default function HomeScreen({
  isAuthenticated,
  isOnline,
  deviceInfo,
  savedCreds,
  onSaveCreds,
  onRegisterDevice,
  onLogin,
  onLogout,
  authBusy,
  authError,
  bootstrap,
  ledgerEntries,
  activeSessions,
  pendingQueue,
  onSyncNow,
  syncBusy,
  onNewPayment,
  onOpenSessions,
  apiBaseUrl,
  onSaveApiBaseUrl
}) {
  const [merchantId, setMerchantId] = useState(savedCreds.merchantId || '')
  const [operatorId, setOperatorId] = useState(savedCreds.operatorId || '')
  const [pin, setPin] = useState('')
  const [showServerConfig, setShowServerConfig] = useState(false)
  const [serverUrlInput, setServerUrlInput] = useState(apiBaseUrl || '')

  const bindBadge = bindStatusBadge(deviceInfo?.bindStatus)

  const handleRegister = async (e) => {
    e.preventDefault()
    onSaveCreds({ merchantId: merchantId.trim(), operatorId: operatorId.trim() })
    await onRegisterDevice({ merchantId: merchantId.trim(), operatorId: operatorId.trim() })
  }

  const handleLogin = async (e) => {
    e.preventDefault()
    onSaveCreds({ merchantId: merchantId.trim(), operatorId: operatorId.trim() })
    await onLogin({
      merchantId: merchantId.trim(),
      operatorId: operatorId.trim(),
      pin: pin.trim()
    })
  }

  if (!isAuthenticated) {
    return (
      <div>
        <div className="card">
          <div className="row-between" style={{ marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--muted)' }}>DEVICE BINDING</div>
              <div className="mono" style={{ fontSize: 12, marginTop: 3, color: 'var(--text)' }}>
                {deviceInfo?.deviceId || 'Initializing...'}
              </div>
            </div>
            <span className={bindBadge.cls}>{bindBadge.label}</span>
          </div>
          {deviceInfo?.bindStatus === 'PENDING_APPROVAL' && (
            <div className="banner banner-warn" style={{ marginBottom: 0 }}>
              <span>Device registered. Awaiting administrator approval before sign-in.</span>
            </div>
          )}
          {deviceInfo?.bindStatus === 'REVOKED' && (
            <div className="banner banner-danger" style={{ marginBottom: 0 }}>
              <span>This device has been revoked by your administrator.</span>
            </div>
          )}
        </div>

        <form className="card" onSubmit={handleLogin}>
          <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 12 }}>Operator Sign In</div>

          <div className="field">
            <label className="field-label" htmlFor="login-merchant">Merchant ID</label>
            <input
              id="login-merchant"
              className="input"
              value={merchantId}
              onChange={(e) => setMerchantId(e.target.value)}
              placeholder="e.g. mqrm_..."
              autoCapitalize="none"
              autoCorrect="off"
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="login-operator">Operator ID</label>
            <input
              id="login-operator"
              className="input"
              value={operatorId}
              onChange={(e) => setOperatorId(e.target.value)}
              placeholder="e.g. op_01"
              autoCapitalize="none"
              autoCorrect="off"
              required
            />
          </div>

          <div className="field">
            <label className="field-label" htmlFor="login-pin">Operator PIN (4-8 digits)</label>
            <input
              id="login-pin"
              className="input"
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              placeholder="••••"
              required
            />
          </div>

          {authError && (
            <div className="banner banner-danger">
              <span>{authError}</span>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginTop: 6 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleRegister}
              disabled={authBusy || !isOnline || !merchantId.trim() || !operatorId.trim()}
            >
              {authBusy ? 'Wait...' : 'Register Device'}
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={authBusy || !isOnline || !merchantId.trim() || !operatorId.trim() || pin.length < 4}
            >
              {authBusy ? 'Signing In...' : 'Sign In'}
            </button>
          </div>
        </form>

        <div className="card">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ width: '100%' }}
            onClick={() => setShowServerConfig((v) => !v)}
          >
            {showServerConfig ? 'Hide API Endpoint' : 'Configure API Endpoint'}
          </button>
          {showServerConfig && (
            <div style={{ marginTop: 12 }}>
              <label className="field-label" htmlFor="api-base-url">Backend Base URL</label>
              <input
                id="api-base-url"
                className="input"
                value={serverUrlInput}
                onChange={(e) => setServerUrlInput(e.target.value)}
                placeholder="https://api.example.com"
                autoCapitalize="none"
                autoCorrect="off"
              />
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ width: '100%', marginTop: 8 }}
                onClick={() => onSaveApiBaseUrl(serverUrlInput.trim())}
              >
                Save Endpoint
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  let todayPrefix
  try {
    todayPrefix = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  } catch {
    todayPrefix = new Date().toISOString().slice(0, 10)
  }
  const todayRows = (ledgerEntries || []).filter((e) => {
    const ts = e.verifiedAt || e.submittedAt || ''
    return !ts || String(ts).startsWith(todayPrefix)
  })

  const verifiedVolumeMinor = todayRows
    .filter((e) => e.paymentState === 'BANK_VERIFIED' || e.verificationStatus === 'BANK_VERIFIED')
    .reduce((acc, e) => acc + Number(e.amountMinor || 0), 0)

  const pendingCount = (ledgerEntries || []).filter(
    (e) => e.paymentState === 'UTR_SUBMITTED' || e.paymentState === 'LATE_PAYMENT_REVIEW'
  ).length

  const kill = bootstrap?.killSwitchStatus || {}
  const isPaused = Boolean(kill.serviceHold || kill.globalPaused || kill.merchantPaused || !kill.operatorActive || !kill.deviceBound)

  return (
    <div>
      {isPaused && (
        <div className="banner banner-danger">
          <span>
            Operations Paused: {kill.serviceHold || kill.globalPaused ? 'System Maintenance' : kill.merchantPaused ? 'Counter Paused' : 'Account/Device Inactive'}
          </span>
        </div>
      )}

      {!isOnline && (
        <div className="banner banner-warn">
          <span>Offline Mode — QR generation paused. UTRs queue locally.</span>
        </div>
      )}

      {pendingQueue.total > 0 && (
        <div className="banner banner-warn">
          <span>
            {pendingQueue.total} queued action{pendingQueue.total > 1 ? 's' : ''} waiting to sync
          </span>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!isOnline || syncBusy}
            onClick={onSyncNow}
          >
            {syncBusy ? 'Syncing...' : 'Sync Now'}
          </button>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Today Verified</div>
          <div className="kpi-value">{formatInrFromMinor(verifiedVolumeMinor)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Pending Verification</div>
          <div className="kpi-value">{pendingCount}</div>
        </div>
      </div>

      <div className="card">
        <div className="row-between">
          <div>
            <div className="kpi-label" style={{ marginBottom: 2 }}>Collection Pool Status</div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>
              {isPaused ? 'Paused by Control' : 'Active & Ready'}
            </div>
          </div>
          <span className={isPaused ? 'pill pill-danger' : 'pill pill-sage'}>
            {isPaused ? 'PAUSED' : 'ONLINE'}
          </span>
        </div>

        <div style={{ marginTop: 14, display: 'grid', gap: 10 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={isPaused || !isOnline}
            onClick={onNewPayment}
          >
            + NEW PAYMENT
          </button>

          {activeSessions.length > 0 && (
            <button type="button" className="btn btn-secondary" onClick={onOpenSessions}>
              View Active Sessions ({activeSessions.length})
            </button>
          )}
        </div>
      </div>

      <div className="card">
        <div className="row-between">
          <div>
            <div style={{ fontSize: 13, fontWeight: 700 }}>
              {bootstrap?.operator?.name || bootstrap?.operator?.operatorId || 'Operator'}
            </div>
            <div className="mono" style={{ fontSize: 11, color: 'var(--muted)', marginTop: 2 }}>
              {bootstrap?.merchant?.legalName || bootstrap?.merchant?.merchantId} · {deviceInfo?.deviceId}
            </div>
            {(bootstrap?.operator?.teamLeadName || bootstrap?.operator?.teamLeadId || bootstrap?.operator?.boundWhatsappNumber) && (
              <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                {(bootstrap?.operator?.teamLeadName || bootstrap?.operator?.teamLeadId) && (
                  <span>Lead: <strong>{bootstrap.operator.teamLeadName || bootstrap.operator.teamLeadId}</strong></span>
                )}
                {(bootstrap?.operator?.teamLeadName || bootstrap?.operator?.teamLeadId) &&
                  bootstrap?.operator?.boundWhatsappNumber && <span> · </span>}
                {bootstrap?.operator?.boundWhatsappNumber && (
                  <span>WA: <strong className="mono">{bootstrap.operator.boundWhatsappNumber}</strong></span>
                )}
              </div>
            )}
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onLogout}>
            Sign Out
          </button>
        </div>
      </div>
    </div>
  )
}
