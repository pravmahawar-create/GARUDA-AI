import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createAdminApiClient } from './adminApi'
import { usePanelKeyboardScroll } from '../../lib/keyboardScroll.js'
import whitelabelConfig from '../../config/whitelabel.json'

const KEYS = {
  founderKey: 'mqr_admin_founder_key',
  baseUrl: 'mqr_admin_api_base_url',
  unlocked: 'mqr_admin_unlocked'
}

const NEUTRAL_FLOW_TYPES = [
  'CLIENT_SERVICE',
  'DIGITAL_COMMERCE',
  'RETAIL_POS',
  'SUBSCRIPTION_RENEWAL',
  'AFFILIATE_AMAZON',
  'AFFILIATE_FLIPKART'
]

function formatInr(minor) {
  const inr = Number(minor || 0) / 100
  return `₹${inr.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}

export default function AdminApp() {
  const [tab, setTab] = useState('command')
  const [unlocked, setUnlocked] = useState(() => localStorage.getItem(KEYS.unlocked) === '1')
  const [founderKey, setFounderKey] = useState(() => localStorage.getItem(KEYS.founderKey) || '')
  const [apiBaseUrl, setApiBaseUrl] = useState(
    () => localStorage.getItem(KEYS.baseUrl) || whitelabelConfig.apiBaseUrl || ''
  )
  const [selectedMerchantId, setSelectedMerchantId] = useState('')

  const [killSwitch, setKillSwitch] = useState({ globalPaused: false, reason: null })
  const [merchants, setMerchants] = useState([])
  const [flows, setFlows] = useState([])
  const [operators, setOperators] = useState([])
  const [devices, setDevices] = useState([])
  const [accounts, setAccounts] = useState([])
  const [ledger, setLedger] = useState([])
  const [commSummary, setCommSummary] = useState(null)
  const [commLedger, setCommLedger] = useState([])
  const [chainVerification, setChainVerification] = useState(null)
  const [exceptions, setExceptions] = useState(null)
  const [auditEvents, setAuditEvents] = useState([])
  const [blacklistEntries, setBlacklistEntries] = useState([])
  const [evidencePreview, setEvidencePreview] = useState(null)

  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  // Forms
  const [mForm, setMForm] = useState({
    merchantId: '',
    legalName: '',
    brandName: 'Sacche Badshah',
    commissionTotalBps: '400',
    garudaShareBps: '200',
    partnerShareBps: '200',
    managerId: '',
    managerName: '',
    managerPin: ''
  })
  const [fForm, setFForm] = useState({
    flowId: '',
    flowName: '',
    flowType: 'DIGITAL_COMMERCE',
    allowedMinInr: '1',
    allowedMaxInr: '100000'
  })
  const [opForm, setOpForm] = useState({ operatorId: '', name: '', phone: '', pin: '' })
  const [accForm, setAccForm] = useState({
    upiId: '',
    payeeName: '',
    bankName: '',
    dailyLimitInr: '50000',
    txCountLimit: '50',
    vpaTier: 'ALL'
  })
  const [expForm, setExpForm] = useState({
    accountId: '',
    complaintRef: '',
    source: 'I4C_NCRP',
    disputedAmountInr: '0',
    reason: ''
  })
  const [blForm, setBlForm] = useState({
    identifierType: 'PAYER_VPA',
    identifier: '',
    reason: ''
  })

  const keyRef = useRef(founderKey)
  keyRef.current = founderKey
  const baseRef = useRef(apiBaseUrl)
  baseRef.current = apiBaseUrl
  const panelBodyRef = useRef(null)

  usePanelKeyboardScroll(panelBodyRef, { disabled: Boolean(evidencePreview) })

  const showToast = useCallback((msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 2800)
  }, [])

  const api = useMemo(
    () =>
      createAdminApiClient({
        getBaseUrl: () => baseRef.current,
        getFounderKey: () => keyRef.current,
        onForbidden: (err) => {
          setError(err?.message || 'Founder authorization rejected (403)')
        }
      }),
    []
  )

  const loadAll = useCallback(
    async (merchantOverride = null) => {
      setBusy(true)
      setError('')
      try {
        const [ksRes, mRes] = await Promise.all([api.getKillSwitchStatus(), api.getMerchants()])
        setKillSwitch(ksRes.killSwitch || { globalPaused: false })
        const mList = mRes.merchants || []
        setMerchants(mList)

        const activeMerchant = merchantOverride || selectedMerchantId || mList[0]?.merchantId || ''
        if (activeMerchant && activeMerchant !== selectedMerchantId) {
          setSelectedMerchantId(activeMerchant)
        }

        const [flRes, opRes, devRes, accRes, ledRes, excRes, audRes, commRes, commLedRes, blRes] = await Promise.all([
          api.getFlows(activeMerchant),
          api.getOperators(activeMerchant),
          api.getDevices(activeMerchant),
          api.getAccounts(activeMerchant),
          api.getLedger(activeMerchant),
          api.getExceptionsReport(activeMerchant),
          api.getAuditLog(activeMerchant, 40),
          activeMerchant ? api.getCommissionSummary(activeMerchant) : Promise.resolve({ summary: null }),
          activeMerchant ? api.getCommissionLedger(activeMerchant, 100).catch(() => ({ entries: [] })) : Promise.resolve({ entries: [] }),
          api.getBlacklist().catch(() => ({ entries: [] }))
        ])

        setFlows(flRes.flows || [])
        setOperators(opRes.operators || [])
        setDevices(devRes.devices || [])
        setAccounts(accRes.accounts || [])
        setLedger(ledRes.entries || [])
        setExceptions(excRes.report || null)
        setAuditEvents(audRes.events || [])
        setCommSummary(commRes.summary || null)
        setCommLedger(commLedRes.entries || [])
        setBlacklistEntries(blRes.entries || [])
      } catch (err) {
        setError(err?.message || 'Failed to load admin console')
      } finally {
        setBusy(false)
      }
    },
    [api, selectedMerchantId]
  )

  useEffect(() => {
    if (unlocked) {
      loadAll()
    }
  }, [unlocked, loadAll])

  const handleConnect = async (e) => {
    e.preventDefault()
    localStorage.setItem(KEYS.founderKey, founderKey.trim())
    localStorage.setItem(KEYS.baseUrl, apiBaseUrl.trim())
    localStorage.setItem(KEYS.unlocked, '1')
    setUnlocked(true)
  }

  const handleLock = () => {
    localStorage.removeItem(KEYS.unlocked)
    setUnlocked(false)
  }

  const handleVerifyChain = async () => {
    if (!selectedMerchantId) return
    setBusy(true)
    try {
      const res = await api.verifyAuditChain(selectedMerchantId)
      setChainVerification(res.verification || null)
      showToast(res.verification?.valid ? 'Audit chain integrity verified!' : 'AUDIT TAMPERING DETECTED!')
    } catch (err) {
      showToast(err?.message || 'Verification failed')
    } finally {
      setBusy(false)
    }
  }

  const handleSettlementStatus = async (commissionId, settlementStatus) => {
    setBusy(true)
    try {
      await api.updateCommissionSettlement(commissionId, { settlementStatus })
      showToast(`Commission marked ${settlementStatus}`)
      await loadAll()
    } catch (err) {
      showToast(err?.message || 'Failed to update settlement status')
    } finally {
      setBusy(false)
    }
  }

  const handleGlobalKillSwitch = async () => {
    setBusy(true)
    try {
      const next = !killSwitch.globalPaused
      await api.triggerKillSwitch({
        scope: 'GLOBAL',
        paused: next,
        reason: next ? 'Founder Command Global Pause' : 'Founder Command Resume'
      })
      showToast(next ? 'GLOBAL KILL SWITCH ACTIVATED' : 'Global operations resumed')
      await loadAll()
    } catch (err) {
      showToast(err?.message || 'Kill switch failed')
    } finally {
      setBusy(false)
    }
  }

  const handleMerchantKillSwitch = async (merchant) => {
    setBusy(true)
    try {
      const next = !merchant.killSwitchPaused
      await api.triggerKillSwitch({
        scope: 'MERCHANT',
        targetId: merchant.merchantId,
        paused: next,
        reason: 'Founder Admin Toggle'
      })
      showToast(`${merchant.merchantId} ${next ? 'PAUSED' : 'RESUMED'}`)
      await loadAll()
    } catch (err) {
      showToast(err?.message || 'Failed')
    } finally {
      setBusy(false)
    }
  }

  const handleUpsertMerchant = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      const res = await api.upsertMerchant({
        merchantId: mForm.merchantId.trim() || undefined,
        legalName: mForm.legalName.trim(),
        whiteLabelConfig: { brandName: mForm.brandName.trim() || 'Sacche Badshah' },
        commissionTotalBps: Number(mForm.commissionTotalBps),
        garudaShareBps: Number(mForm.garudaShareBps),
        partnerShareBps: Number(mForm.partnerShareBps),
        managerId: mForm.managerId.trim() || undefined,
        managerName: mForm.managerName.trim() || undefined,
        managerPin: mForm.managerPin.trim() || undefined
      })
      showToast(`Merchant ${res.merchant?.merchantId} saved`)
      await loadAll(res.merchant?.merchantId)
    } catch (err) {
      showToast(err?.message || 'Merchant save failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateFlow = async (e) => {
    e.preventDefault()
    if (!selectedMerchantId) return showToast('Select a merchant first')
    setBusy(true)
    try {
      await api.createFlow({
        merchantId: selectedMerchantId,
        flowId: fForm.flowId.trim() || undefined,
        flowName: fForm.flowName.trim(),
        flowType: fForm.flowType,
        allowedMinMinor: Math.round(Number(fForm.allowedMinInr || 1) * 100),
        allowedMaxMinor: Math.round(Number(fForm.allowedMaxInr || 100000) * 100)
      })
      setFForm({ flowId: '', flowName: '', flowType: 'DIGITAL_COMMERCE', allowedMinInr: '1', allowedMaxInr: '100000' })
      showToast('Business flow created')
      await loadAll()
    } catch (err) {
      showToast(err?.message || 'Flow creation failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateOperator = async (e) => {
    e.preventDefault()
    if (!selectedMerchantId) return showToast('Select a merchant first')
    setBusy(true)
    try {
      await api.createOperator({
        merchantId: selectedMerchantId,
        operatorId: opForm.operatorId.trim() || undefined,
        name: opForm.name.trim(),
        phone: opForm.phone.trim(),
        pin: opForm.pin.trim()
      })
      setOpForm({ operatorId: '', name: '', phone: '', pin: '' })
      showToast('Operator created')
      await loadAll()
    } catch (err) {
      showToast(err?.message || 'Operator creation failed')
    } finally {
      setBusy(false)
    }
  }

  const handleDeviceAction = async (deviceId, action) => {
    setBusy(true)
    try {
      await api.approveDevice(deviceId, action)
      showToast(`Device ${deviceId} -> ${action}`)
      await loadAll()
    } catch (err) {
      showToast(err?.message || 'Device update failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateAccount = async (e) => {
    e.preventDefault()
    if (!selectedMerchantId) return showToast('Select a merchant first')
    setBusy(true)
    try {
      await api.createAccount({
        merchantId: selectedMerchantId,
        upiId: accForm.upiId.trim(),
        payeeName: accForm.payeeName.trim(),
        bankName: accForm.bankName.trim(),
        dailyLimitMinor: Math.round(Number(accForm.dailyLimitInr || 50000) * 100),
        txCountLimit: Number(accForm.txCountLimit || 50),
        vpaTier: accForm.vpaTier || 'ALL'
      })
      setAccForm({ upiId: '', payeeName: '', bankName: '', dailyLimitInr: '50000', txCountLimit: '50', vpaTier: 'ALL' })
      showToast('Collection account added')
      await loadAll()
    } catch (err) {
      showToast(err?.message || 'Failed to add account')
    } finally {
      setBusy(false)
    }
  }

  const handleToggleAccount = async (acc) => {
    const next = acc.healthStatus === 'PAUSED' ? 'ACTIVE' : 'PAUSED'
    setBusy(true)
    try {
      await api.patchAccount(acc.accountId, { healthStatus: next })
      showToast(`Account ${acc.upiId || `Bank-Only · ${acc.bankName || 'Bank'}`} -> ${next}`)
      await loadAll()
    } catch (err) {
      showToast(err?.message || 'Account update failed')
    } finally {
      setBusy(false)
    }
  }

  const handleReconcile = async (row, decision) => {
    setBusy(true)
    try {
      await api.reconcileUtr({
        merchantId: row.merchantId,
        ledgerId: row.ledgerId,
        utr: row.utr,
        decision,
        note: `Founder Admin ${decision}`
      })
      showToast(`UTR ${row.utr} -> ${decision}`)
      await loadAll()
    } catch (err) {
      showToast(err?.message || 'Reconcile failed')
    } finally {
      setBusy(false)
    }
  }

  const handleLogExposure = async (e) => {
    e.preventDefault()
    if (!selectedMerchantId) return showToast('Select a merchant first')
    setBusy(true)
    try {
      await api.logExposure({
        merchantId: selectedMerchantId,
        accountId: expForm.accountId.trim(),
        complaintRef: expForm.complaintRef.trim(),
        sourceAuthority: expForm.source,
        disputedAmountMinor: Math.round(Number(expForm.disputedAmountInr || 0) * 100),
        rawNoticePayload: { reason: expForm.reason.trim() }
      })
      setExpForm({ accountId: '', complaintRef: '', source: 'I4C_NCRP', disputedAmountInr: '0', reason: '' })
      showToast('I4C/Complaint exposure logged & account quarantined')
      await loadAll()
    } catch (err) {
      showToast(err?.message || 'Failed to log exposure')
    } finally {
      setBusy(false)
    }
  }

  const handleBlockIdentifier = async (e) => {
    e.preventDefault()
    if (!blForm.identifier.trim()) return
    setBusy(true)
    try {
      await api.blockIdentifier({
        identifierType: blForm.identifierType,
        identifier: blForm.identifier.trim(),
        reason: blForm.reason.trim() || 'Admin manual block'
      })
      setBlForm({ identifierType: 'PAYER_VPA', identifier: '', reason: '' })
      showToast('Identifier added to Global Blacklist (SHA-256)')
      await loadAll()
    } catch (err) {
      showToast(err?.message || 'Blacklist block failed')
    } finally {
      setBusy(false)
    }
  }

  const handleUnblockIdentifier = async (blacklistId) => {
    setBusy(true)
    try {
      await api.unblockIdentifier(blacklistId, 'Admin manual unblock')
      showToast('Identifier unblocked from Global Blacklist')
      await loadAll()
    } catch (err) {
      showToast(err?.message || 'Unblock failed')
    } finally {
      setBusy(false)
    }
  }

  const handleExportEvidence = async () => {
    if (!selectedMerchantId) return
    setBusy(true)
    try {
      const res = await api.exportBsaEvidence(selectedMerchantId)
      setEvidencePreview(res.bundle)
      const jsonText = JSON.stringify(res.bundle, null, 2)
      const blob = new Blob([jsonText], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `bsa_sec63_evidence_${selectedMerchantId}_${Date.now()}.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      showToast('BSA Section 63 Evidence Bundle downloaded')
    } catch (err) {
      showToast(err?.message || 'Evidence export failed')
    } finally {
      setBusy(false)
    }
  }

  if (!unlocked) {
    return (
      <div className="panel-shell admin-dark">
        <header className="panel-header">
          <div>
            <div className="panel-title">Private Founder Command</div>
            <div className="panel-sub">Tier 3 Sovereign MQR Administration</div>
          </div>
          <span className="pill pill-danger">PRIVATE</span>
        </header>
        <main ref={panelBodyRef} tabIndex={0} className="panel-body">
          <form className="card" style={{ maxWidth: 460, margin: '28px auto' }} onSubmit={handleConnect}>
            <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 12 }}>Founder Authorization</div>
            <div className="field">
              <label className="field-label" htmlFor="adm-key">Founder Admin Key (leave blank in local preview)</label>
              <input
                id="adm-key"
                className="input"
                type="password"
                value={founderKey}
                onChange={(e) => setFounderKey(e.target.value)}
                placeholder="FOUNDER_ADMIN_KEY"
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="adm-url">API Base URL (optional)</label>
              <input
                id="adm-url"
                className="input"
                value={apiBaseUrl}
                onChange={(e) => setApiBaseUrl(e.target.value)}
                placeholder="http://127.0.0.1:3099"
              />
            </div>
            <button type="submit" className="btn btn-primary">
              Unlock Founder Console
            </button>
          </form>
        </main>
      </div>
    )
  }

  return (
    <div className="panel-shell admin-dark">
      <header className="panel-header">
        <div>
          <div className="panel-title">Private Founder Command · MQR</div>
          <div className="panel-sub">
            Merchant Scope:{' '}
            <select
              className="select"
              style={{ width: 'auto', display: 'inline-block', padding: '4px 8px', fontSize: 12 }}
              value={selectedMerchantId}
              onChange={(e) => {
                setSelectedMerchantId(e.target.value)
                loadAll(e.target.value)
              }}
            >
              {merchants.map((m) => (
                <option key={m.merchantId} value={m.merchantId}>
                  {m.merchantId} ({m.legalName || 'Merchant'})
                </option>
              ))}
            </select>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => loadAll()} disabled={busy}>
            {busy ? 'Syncing...' : 'Refresh'}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleLock}>
            Lock
          </button>
        </div>
      </header>

      <div className="panel-tabs">
        {[
          { id: 'command', label: 'Command & Splits' },
          { id: 'merchants', label: `Merchants & Flows (${merchants.length})` },
          { id: 'team', label: `Operators & Devices (${devices.length})` },
          { id: 'pool', label: `UPI Pool (${accounts.length})` },
          { id: 'evidence', label: 'Reconcile & BSA Evidence' }
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            className={`chip ${tab === t.id ? 'active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <main ref={panelBodyRef} tabIndex={0} className="panel-body">
        {error && (
          <div className="banner banner-danger">
            <span>{error}</span>
          </div>
        )}

        {tab === 'command' && (
          <div>
            <div className="card">
              <div className="row-between">
                <div>
                  <div style={{ fontSize: 16, fontWeight: 800 }}>Global System Kill Switch</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {killSwitch.globalPaused
                      ? `PAUSED: ${killSwitch.reason || 'Active'}`
                      : 'All merchants & operators live'}
                  </div>
                </div>
                <button
                  type="button"
                  className={killSwitch.globalPaused ? 'btn btn-primary btn-sm' : 'btn btn-danger btn-sm'}
                  onClick={handleGlobalKillSwitch}
                  disabled={busy}
                >
                  {killSwitch.globalPaused ? 'RESUME GLOBAL' : 'PAUSE GLOBAL'}
                </button>
              </div>
            </div>

            {commSummary && (
              <div className="card">
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>
                  Commission Split Summary ({selectedMerchantId})
                </div>
                <div className="kpi-grid">
                  <div className="kpi-card">
                    <div className="kpi-label">Net Verified Fee</div>
                    <div className="kpi-value">{formatInr(commSummary.netVerifiedAfterReversals?.totalFeeMinor)}</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Provisional Fee</div>
                    <div className="kpi-value">{formatInr(commSummary.netProvisionalAfterReversals?.totalFeeMinor)}</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">GARUDA Share (Net)</div>
                    <div className="kpi-value">{formatInr(commSummary.netVerifiedAfterReversals?.garudaFeeMinor)}</div>
                  </div>
                  <div className="kpi-card">
                    <div className="kpi-label">Partner Share (Net)</div>
                    <div className="kpi-value">{formatInr(commSummary.netVerifiedAfterReversals?.partnerFeeMinor)}</div>
                  </div>
                </div>

                {Array.isArray(commSummary.dailyBreakdown) && commSummary.dailyBreakdown.length > 0 && (
                  <div style={{ marginTop: 14, overflowX: 'auto' }}>
                    <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
                      IST Date-Wise Daily Assessment
                    </div>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--border)', color: 'var(--muted)' }}>
                          <th style={{ padding: '6px 4px' }}>IST Date</th>
                          <th style={{ padding: '6px 4px' }}>Txns</th>
                          <th style={{ padding: '6px 4px' }}>Verified Vol</th>
                          <th style={{ padding: '6px 4px' }}>GARUDA Fee</th>
                          <th style={{ padding: '6px 4px' }}>Partner Fee</th>
                          <th style={{ padding: '6px 4px' }}>Reversals</th>
                        </tr>
                      </thead>
                      <tbody>
                        {commSummary.dailyBreakdown.map((d) => (
                          <tr key={d.istDate} style={{ borderBottom: '1px solid var(--border)' }}>
                            <td className="mono" style={{ padding: '6px 4px' }}>{d.istDate}</td>
                            <td style={{ padding: '6px 4px' }}>{d.verifiedTxnCount}/{d.txnCount}</td>
                            <td style={{ padding: '6px 4px' }}>{formatInr(d.verifiedVolumeMinor)}</td>
                            <td style={{ padding: '6px 4px', fontWeight: 700 }}>{formatInr(d.garudaFeeMinor)}</td>
                            <td style={{ padding: '6px 4px' }}>{formatInr(d.partnerFeeMinor)}</td>
                            <td style={{ padding: '6px 4px', color: d.reversedFeeMinor > 0 ? '#dc2626' : 'var(--muted)' }}>
                              {d.reversedFeeMinor > 0 ? `-${formatInr(d.reversedFeeMinor)}` : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {commLedger.length > 0 && (
              <div className="card">
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 8 }}>
                  Per-Transaction Commission Ledger ({commLedger.length})
                </div>
                {commLedger.slice(0, 25).map((c) => {
                  const isReversal = c.entryType === 'REVERSAL' || c.accrualState === 'REVERSED'
                  return (
                    <div key={c.commissionId} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                      <div className="row-between">
                        <div>
                          <strong>{c.entryType}</strong> · {formatInr(c.principalMinor)} → GARUDA:{' '}
                          <strong>{formatInr(c.garudaFeeMinor)}</strong>
                        </div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <span className="pill pill-neutral">{c.accrualState}</span>
                          <span className={c.settlementStatus === 'SETTLED' ? 'pill pill-sage' : 'pill pill-warn'}>
                            {c.settlementStatus}
                          </span>
                        </div>
                      </div>
                      <div className="row-between" style={{ marginTop: 4, color: 'var(--muted)' }}>
                        <span className="mono" style={{ fontSize: 11 }}>{c.istDate || ''} · {c.ledgerId}</span>
                        {!isReversal && (
                          <div style={{ display: 'flex', gap: 6 }}>
                            {c.settlementStatus === 'UNSETTLED' && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                disabled={busy}
                                onClick={() => handleSettlementStatus(c.commissionId, 'INVOICED')}
                              >
                                Mark Invoiced
                              </button>
                            )}
                            {(c.settlementStatus === 'UNSETTLED' || c.settlementStatus === 'INVOICED') && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busy}
                                onClick={() => handleSettlementStatus(c.commissionId, 'SETTLED')}
                              >
                                Mark Settled
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            <div className="card">
              <div className="row-between" style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 15, fontWeight: 800 }}>Recent Audit Chain ({auditEvents.length})</div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleVerifyChain}
                  disabled={busy || !selectedMerchantId}
                >
                  Verify Chain Integrity
                </button>
              </div>
              {chainVerification && (
                <div
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    marginBottom: 8,
                    fontSize: 12,
                    background: chainVerification.valid ? 'rgba(22, 163, 74, 0.12)' : 'rgba(220, 38, 38, 0.12)',
                    color: chainVerification.valid ? '#15803d' : '#b91c1c',
                    fontWeight: 600
                  }}
                >
                  {chainVerification.valid
                    ? `✅ Chain Valid (${chainVerification.entryCount} entries) · Latest: ${String(chainVerification.latestChainHash || '').slice(0, 16)}...`
                    : `🚨 TAMPERING DETECTED at seqId ${chainVerification.seqId}: ${chainVerification.message}`}
                </div>
              )}
              {auditEvents.slice(0, 12).map((ev, idx) => (
                <div key={ev.eventId || idx} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                  <div className="row-between">
                    <strong>{ev.action}</strong>
                    <span className="mono" style={{ color: 'var(--muted)' }}>{ev.actorType}:{ev.actorId}</span>
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                    {ev.entityType} {ev.entityId} · hash: {String(ev.chainHash || '').slice(0, 16)}...
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'merchants' && (
          <div className="grid-2">
            <div>
              <div className="card">
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Merchants</div>
                {merchants.map((m) => (
                  <div key={m.merchantId} style={{ padding: '10px 0', borderBottom: '1px solid var(--border)' }}>
                    <div className="row-between">
                      <strong>{m.merchantId}</strong>
                      <button
                        type="button"
                        className={m.killSwitchPaused ? 'btn btn-primary btn-sm' : 'btn btn-danger btn-sm'}
                        onClick={() => handleMerchantKillSwitch(m)}
                      >
                        {m.killSwitchPaused ? 'Resume' : 'Pause'}
                      </button>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                      {m.legalName} · Split: {m.commissionTotalBps} bps ({m.garudaShareBps}/{m.partnerShareBps})
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                      Manager: {m.managerId || '—'} ({m.managerName || 'Unassigned'})
                    </div>
                  </div>
                ))}
              </div>

              <div className="card">
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>
                  Neutral Business Flows ({flows.length})
                </div>
                {flows.map((f) => (
                  <div key={f.flowId} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                    <div className="row-between">
                      <strong>{f.flowName}</strong>
                      <span className="pill pill-sage">{f.flowType}</span>
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                      {f.flowId} · {formatInr(f.allowedMinMinor)} – {formatInr(f.allowedMaxMinor)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <form className="card" onSubmit={handleUpsertMerchant}>
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Create / Update Merchant</div>
                <div className="field">
                  <label className="field-label">Merchant ID</label>
                  <input className="input" value={mForm.merchantId} onChange={(e) => setMForm({ ...mForm, merchantId: e.target.value })} placeholder="m_raipur_dev" />
                </div>
                <div className="field">
                  <label className="field-label">Legal Name</label>
                  <input className="input" value={mForm.legalName} onChange={(e) => setMForm({ ...mForm, legalName: e.target.value })} required />
                </div>
                <div className="field">
                  <label className="field-label">White-Label Brand</label>
                  <input className="input" value={mForm.brandName} onChange={(e) => setMForm({ ...mForm, brandName: e.target.value })} />
                </div>
                <div className="kpi-grid">
                  <div className="field">
                    <label className="field-label">Total bps</label>
                    <input className="input" type="number" value={mForm.commissionTotalBps} onChange={(e) => setMForm({ ...mForm, commissionTotalBps: e.target.value })} />
                  </div>
                  <div className="field">
                    <label className="field-label">GARUDA / Partner bps</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input className="input" type="number" value={mForm.garudaShareBps} onChange={(e) => setMForm({ ...mForm, garudaShareBps: e.target.value })} />
                      <input className="input" type="number" value={mForm.partnerShareBps} onChange={(e) => setMForm({ ...mForm, partnerShareBps: e.target.value })} />
                    </div>
                  </div>
                </div>
                <div className="kpi-grid">
                  <div className="field">
                    <label className="field-label">Manager ID</label>
                    <input className="input" value={mForm.managerId} onChange={(e) => setMForm({ ...mForm, managerId: e.target.value })} placeholder="MGR-PANDEY" />
                  </div>
                  <div className="field">
                    <label className="field-label">Manager PIN</label>
                    <input className="input" type="password" value={mForm.managerPin} onChange={(e) => setMForm({ ...mForm, managerPin: e.target.value })} placeholder="5678" />
                  </div>
                </div>
                <button type="submit" className="btn btn-primary" disabled={busy}>Save Merchant</button>
              </form>

              <form className="card" onSubmit={handleCreateFlow}>
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Add Neutral Business Flow</div>
                <div className="field">
                  <label className="field-label">Flow Name</label>
                  <input className="input" value={fForm.flowName} onChange={(e) => setFForm({ ...fForm, flowName: e.target.value })} placeholder="e.g. Digital Commerce" required />
                </div>
                <div className="field">
                  <label className="field-label">Flow Type</label>
                  <select className="select" value={fForm.flowType} onChange={(e) => setFForm({ ...fForm, flowType: e.target.value })}>
                    {NEUTRAL_FLOW_TYPES.map((ft) => (
                      <option key={ft} value={ft}>{ft}</option>
                    ))}
                  </select>
                </div>
                <button type="submit" className="btn btn-primary" disabled={busy}>Create Flow</button>
              </form>
            </div>
          </div>
        )}

        {tab === 'team' && (
          <div className="grid-2">
            <div>
              <div className="card">
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Bound & Pending Devices</div>
                {devices.map((d) => (
                  <div key={d.deviceId} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
                    <div className="row-between">
                      <span className="mono" style={{ fontSize: 12 }}>{d.deviceId}</span>
                      <span className={d.bindStatus === 'BOUND' ? 'pill pill-sage' : 'pill pill-warn'}>{d.bindStatus}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0' }}>Operator: {d.operatorId}</div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {d.bindStatus === 'PENDING_APPROVAL' && (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => handleDeviceAction(d.deviceId, 'BIND')}>Approve</button>
                      )}
                      {d.bindStatus === 'REVOKED' && (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => handleDeviceAction(d.deviceId, 'APPROVE')}>Re-Approve</button>
                      )}
                      {d.bindStatus !== 'REVOKED' && (
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => handleDeviceAction(d.deviceId, 'REVOKE')}>Revoke</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="card">
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Operators ({operators.length})</div>
                {operators.map((op) => (
                  <div key={op.operatorId} className="row-between" style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 13 }}>
                    <span>{op.name} ({op.operatorId})</span>
                    <span className={op.status === 'ACTIVE' ? 'pill pill-sage' : 'pill pill-danger'}>{op.status}</span>
                  </div>
                ))}
              </div>

              <form className="card" onSubmit={handleCreateOperator}>
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Create Operator</div>
                <div className="field">
                  <label className="field-label">Operator ID (optional)</label>
                  <input className="input" value={opForm.operatorId} onChange={(e) => setOpForm({ ...opForm, operatorId: e.target.value })} placeholder="OP-102" />
                </div>
                <div className="field">
                  <label className="field-label">Name</label>
                  <input className="input" value={opForm.name} onChange={(e) => setOpForm({ ...opForm, name: e.target.value })} required />
                </div>
                <div className="field">
                  <label className="field-label">PIN (4-8 digits)</label>
                  <input className="input" type="password" value={opForm.pin} onChange={(e) => setOpForm({ ...opForm, pin: e.target.value.replace(/\D/g, '') })} required />
                </div>
                <button type="submit" className="btn btn-primary" disabled={busy}>Create Operator</button>
              </form>
            </div>
          </div>
        )}

        {tab === 'pool' && (
          <div className="grid-2">
            <div>
              {accounts.map((acc) => {
                const evalInfo = acc.liveEvaluation || {}
                const health = evalInfo.healthStatus || evalInfo.effectiveHealthStatus || acc.healthStatus
                const vpaTier = acc.vpaTier || 'ALL'
                return (
                  <div key={acc.accountId} className="card">
                    <div className="row-between">
                      <div>
                        <strong>{acc.upiId || `Bank-Only · ${acc.bankName || 'Bank'}`}</strong>{' '}
                        <span className={vpaTier === 'CLEAN' ? 'pill pill-sage' : vpaTier === 'TRIAL' ? 'pill pill-warn' : 'pill'}>
                          {vpaTier}
                        </span>
                      </div>
                      <span className={health === 'ACTIVE' ? 'pill pill-sage' : 'pill pill-danger'}>{health}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', margin: '4px 0' }}>
                      {acc.payeeName} · {acc.bankName} · {acc.accountId}
                    </div>
                    <div style={{ fontSize: 12 }}>
                      Used: {formatInr(evalInfo.dailyUsedMinor ?? acc.dailyUsedMinor)} / {formatInr(acc.dailyLimitMinor)} · Txns:{' '}
                      {evalInfo.txCountToday ?? acc.txCountToday}/{acc.txCountLimit}
                      {evalInfo.sweepOutRecommended ? ` · Sweep-Out: ${formatInr(evalInfo.unsweptMinor)}` : ''}
                    </div>
                    <div className="row-between" style={{ marginTop: 8, gap: 8 }}>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleToggleAccount(acc)}>
                        {acc.healthStatus === 'PAUSED' ? 'Set ACTIVE' : 'Set PAUSED'}
                      </button>
                      <select
                        className="input"
                        style={{ width: 'auto', minWidth: 130, padding: '6px 10px', fontSize: 12 }}
                        value={vpaTier}
                        disabled={busy}
                        onChange={async (e) => {
                          const nextTier = e.target.value
                          setBusy(true)
                          try {
                            await api.patchAccount(acc.accountId, { vpaTier: nextTier })
                            showToast(`${acc.upiId || `Bank-Only · ${acc.bankName || 'Bank'}`} tier -> ${nextTier}`)
                            await loadAll()
                          } catch (err) {
                            showToast(err?.message || 'Tier update failed')
                          } finally {
                            setBusy(false)
                          }
                        }}
                      >
                        <option value="ALL">Tier: ALL</option>
                        <option value="TRIAL">Tier: TRIAL</option>
                        <option value="CLEAN">Tier: CLEAN</option>
                      </select>
                    </div>
                  </div>
                )
              })}
            </div>

            <form className="card" onSubmit={handleCreateAccount}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Add Collection Account</div>
              <div className="field">
                <label className="field-label">UPI ID</label>
                <input className="input" value={accForm.upiId} onChange={(e) => setAccForm({ ...accForm, upiId: e.target.value })} placeholder="pool@okaxis" required />
              </div>
              <div className="field">
                <label className="field-label">Payee Name</label>
                <input className="input" value={accForm.payeeName} onChange={(e) => setAccForm({ ...accForm, payeeName: e.target.value })} required />
              </div>
              <div className="field">
                <label className="field-label">Bank Name</label>
                <input className="input" value={accForm.bankName} onChange={(e) => setAccForm({ ...accForm, bankName: e.target.value })} />
              </div>
              <div className="kpi-grid">
                <div className="field">
                  <label className="field-label">Daily Cap (₹)</label>
                  <input className="input" type="number" value={accForm.dailyLimitInr} onChange={(e) => setAccForm({ ...accForm, dailyLimitInr: e.target.value })} />
                </div>
                <div className="field">
                  <label className="field-label">Txn Limit</label>
                  <input className="input" type="number" value={accForm.txCountLimit} onChange={(e) => setAccForm({ ...accForm, txCountLimit: e.target.value })} />
                </div>
              </div>
              <div className="field">
                <label className="field-label">VPA Tier</label>
                <select className="input" value={accForm.vpaTier} onChange={(e) => setAccForm({ ...accForm, vpaTier: e.target.value })}>
                  <option value="ALL">ALL (Any Payer)</option>
                  <option value="TRIAL">TRIAL (New / Unknown Payers)</option>
                  <option value="CLEAN">CLEAN (Verified / Repeat Payers)</option>
                </select>
              </div>
              <button type="submit" className="btn btn-primary" disabled={busy}>Create Account</button>
            </form>
          </div>
        )}

        {tab === 'evidence' && (
          <div className="grid-2">
            <div>
              <div className="card">
                <div className="row-between" style={{ marginBottom: 10 }}>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>BSA Section 63 Evidence Vault</div>
                  <button type="button" className="btn btn-primary btn-sm" onClick={handleExportEvidence} disabled={busy}>
                    Export BSA Bundle
                  </button>
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  Pending UTRs: {exceptions?.utrSubmittedUnverifiedCount || 0} · Late Reviews: {exceptions?.latePaymentReviewCount || 0} · Quarantined:{' '}
                  {accounts.filter((a) => (a.liveEvaluation?.healthStatus || a.liveEvaluation?.effectiveHealthStatus || a.healthStatus) === 'QUARANTINED_I4C').length}
                </div>
                {evidencePreview && (
                  <pre className="mono" style={{ fontSize: 11, marginTop: 10, maxHeight: 180, overflow: 'auto', background: 'var(--surface-alt)', padding: 8, borderRadius: 8 }}>
                    {JSON.stringify(evidencePreview.chainVerification || evidencePreview, null, 2)}
                  </pre>
                )}
              </div>

              <div className="card">
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>
                  Leakage &amp; Exception Monitor
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>
                  Expired Without UTR: <strong>{exceptions?.expiredWithoutUtrCount || 0}</strong> · Late Reviews:{' '}
                  <strong>{exceptions?.latePaymentReviewCount || 0}</strong> · Disputed/Rejected:{' '}
                  <strong>{exceptions?.disputedOrRejectedCount || 0}</strong>
                </div>
                {Array.isArray(exceptions?.expiredWithoutUtrItems) && exceptions.expiredWithoutUtrItems.length > 0 ? (
                  exceptions.expiredWithoutUtrItems.slice(0, 15).map((item) => (
                    <div key={item.sessionId} style={{ padding: '6px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                      <div className="row-between">
                        <strong>{formatInr(item.amountMinor)} · Op: {item.operatorId}</strong>
                        <span className="pill pill-danger">EXPIRED_NO_UTR</span>
                      </div>
                      <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                        {item.sessionId} · Expired: {item.expiresAt ? new Date(item.expiresAt).toLocaleString('en-IN') : '—'}
                      </div>
                    </div>
                  ))
                ) : (
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>No expired-without-UTR leakage detected.</div>
                )}
              </div>

              <div className="card">
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Ledger Reconciliation ({ledger.length})</div>
                {ledger.map((row) => {
                  const st = row.paymentState || row.verificationStatus
                  const canAct = st === 'UTR_SUBMITTED' || st === 'LATE_PAYMENT_REVIEW' || st === 'DISPUTE_REQUESTED'
                  return (
                    <div key={row.ledgerId} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                      <div className="row-between">
                        <strong>{formatInr(row.amountMinor)} · UTR {row.utr}</strong>
                        <span className="pill pill-warn">{st}</span>
                      </div>
                      {canAct && (
                        <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => handleReconcile(row, 'BANK_VERIFIED')}>Verify</button>
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => handleReconcile(row, 'REJECTED')}>Reject</button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>

            <div>
              <form className="card" onSubmit={handleLogExposure}>
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Log I4C / Complaint Exposure</div>
                <div className="field">
                  <label className="field-label">Account ID</label>
                  <input className="input" value={expForm.accountId} onChange={(e) => setExpForm({ ...expForm, accountId: e.target.value })} placeholder="acc_raipur_01" required />
                </div>
                <div className="field">
                  <label className="field-label">Complaint Ref / Ack No.</label>
                  <input className="input" value={expForm.complaintRef} onChange={(e) => setExpForm({ ...expForm, complaintRef: e.target.value })} placeholder="NCRP-2026-..." required />
                </div>
                <div className="field">
                  <label className="field-label">Disputed Amount (₹)</label>
                  <input className="input" type="number" value={expForm.disputedAmountInr} onChange={(e) => setExpForm({ ...expForm, disputedAmountInr: e.target.value })} />
                </div>
                <div className="field">
                  <label className="field-label">Reason</label>
                  <input className="input" value={expForm.reason} onChange={(e) => setExpForm({ ...expForm, reason: e.target.value })} required />
                </div>
                <button type="submit" className="btn btn-danger" disabled={busy}>Quarantine Account & Log Exposure</button>
              </form>

              <div className="card">
                <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>
                  Global Cross-Merchant Blacklist ({blacklistEntries.filter((b) => b.status === 'ACTIVE').length} Active)
                </div>
                <form onSubmit={handleBlockIdentifier} style={{ display: 'grid', gap: 8, marginBottom: 12 }}>
                  <select
                    className="select"
                    value={blForm.identifierType}
                    onChange={(e) => setBlForm({ ...blForm, identifierType: e.target.value })}
                  >
                    <option value="PAYER_VPA">PAYER_VPA</option>
                    <option value="PHONE">PHONE</option>
                    <option value="PAYER_REF">PAYER_REF</option>
                    <option value="UPI_ID">UPI_ID</option>
                  </select>
                  <input
                    className="input"
                    value={blForm.identifier}
                    onChange={(e) => setBlForm({ ...blForm, identifier: e.target.value })}
                    placeholder="VPA, Phone, or Payer Ref (hashed SHA-256)"
                    required
                  />
                  <input
                    className="input"
                    value={blForm.reason}
                    onChange={(e) => setBlForm({ ...blForm, reason: e.target.value })}
                    placeholder="Reason (e.g. Repeat chargeback / I4C)"
                  />
                  <button type="submit" className="btn btn-danger btn-sm" disabled={busy}>
                    Block Globally
                  </button>
                </form>

                {blacklistEntries.length === 0 ? (
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>No global blacklist entries yet.</div>
                ) : (
                  blacklistEntries.slice(0, 20).map((b) => (
                    <div key={b.blacklistId} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}>
                      <div className="row-between">
                        <strong>{b.identifierType}: {b.maskedHint || b.identifierHash?.slice(0, 12)}</strong>
                        <span className={b.status === 'ACTIVE' ? 'pill pill-danger' : 'pill pill-neutral'}>{b.status}</span>
                      </div>
                      <div style={{ color: 'var(--muted)', marginTop: 2 }}>
                        {b.sourceType} · {b.reason || '—'}
                      </div>
                      {b.status === 'ACTIVE' && (
                        <div style={{ marginTop: 6 }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={busy}
                            onClick={() => handleUnblockIdentifier(b.blacklistId)}
                          >
                            Unblock
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
