import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import whitelabelConfig from './config/whitelabel.json'
import { freezeConfig } from './lib/runtimeGuard'
const whitelabel = freezeConfig(whitelabelConfig)
import { createMqrApiClient } from './lib/api'
import { buildRegisterPayload, getOrCreateDeviceIdentity, signChallenge } from './lib/deviceSecurity'
import {
  enqueueCancellation,
  enqueueUtrSubmission,
  flushOfflineQueue,
  getPendingCounts
} from './lib/offlineQueue'
import HomeScreen from './screens/HomeScreen'
import GeneratePaymentScreen from './screens/GeneratePaymentScreen'
import PaymentSessionScreen from './screens/PaymentSessionScreen'
import TransactionsScreen from './screens/TransactionsScreen'

const STORAGE_KEYS = {
  token: 'mqr_op_token',
  creds: 'mqr_op_creds',
  bindStatus: 'mqr_device_bind_status',
  apiBaseUrl: 'mqr_api_base_url'
}

function readJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState('home')
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  )
  const [token, setToken] = useState(() => {
    const stored = localStorage.getItem(STORAGE_KEYS.token)
    return stored && stored !== 'undefined' && stored !== 'null' ? stored : ''
  })
  const [savedCreds, setSavedCreds] = useState(() =>
    readJsonStorage(STORAGE_KEYS.creds, { merchantId: '', operatorId: '' })
  )
  const [apiBaseUrl, setApiBaseUrl] = useState(
    () => localStorage.getItem(STORAGE_KEYS.apiBaseUrl) || whitelabel.apiBaseUrl || ''
  )
  const [deviceInfo, setDeviceInfo] = useState(() => ({
    deviceId: '',
    hardwareFingerprint: '',
    bindStatus: localStorage.getItem(STORAGE_KEYS.bindStatus) || 'UNREGISTERED'
  }))

  const [bootstrap, setBootstrap] = useState(null)
  const [activeSessions, setActiveSessions] = useState([])
  const [selectedSessionId, setSelectedSessionId] = useState('')
  const [ledgerEntries, setLedgerEntries] = useState([])
  const [clients, setClients] = useState([])
  const [selectedLedgerEntry, setSelectedLedgerEntry] = useState(null)
  const [pendingQueue, setPendingQueue] = useState({ utrCount: 0, cancelCount: 0, total: 0 })

  const [authBusy, setAuthBusy] = useState(false)
  const [authError, setAuthError] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [syncBusy, setSyncBusy] = useState(false)
  const [killSwitchBanner, setKillSwitchBanner] = useState(false)
  const [toastMsg, setToastMsg] = useState('')

  const toastTimerRef = useRef(null)
  const lastBackPressRef = useRef(0)

  const showToast = useCallback((msg) => {
    setToastMsg(msg)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => setToastMsg(''), 2500)
  }, [])

  const tokenRef = useRef(token)
  tokenRef.current = token
  const baseUrlRef = useRef(apiBaseUrl)
  baseUrlRef.current = apiBaseUrl
  const selectedSessionIdRef = useRef(selectedSessionId)
  selectedSessionIdRef.current = selectedSessionId

  const apiClient = useMemo(
    () =>
      createMqrApiClient({
        getBaseUrl: () => baseUrlRef.current,
        getToken: () => tokenRef.current,
        onUnauthorized: () => {
          localStorage.removeItem(STORAGE_KEYS.token)
          setToken('')
          setBootstrap(null)
          setActiveTab('home')
          showToast('Session expired. Please sign in again.')
        },
        onKillSwitch: () => {
          setKillSwitchBanner(true)
          showToast('Operations paused by control')
        }
      }),
    [showToast]
  )

  // Dynamic theme variables from whitelabel.json (and merchant override if present)
  const displayName =
    bootstrap?.merchant?.whiteLabelConfig?.brandName || whitelabel.appName || 'Operator Terminal'
  const accentColor =
    bootstrap?.merchant?.whiteLabelConfig?.accentColor || whitelabel.accentColor || '#1F6E58'

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = displayName
      document.documentElement.style.setProperty('--accent', accentColor)
    }
  }, [displayName, accentColor])

  // Initialize hardware-bound device identity
  useEffect(() => {
    getOrCreateDeviceIdentity()
      .then((id) => {
        setDeviceInfo((prev) => ({
          ...prev,
          deviceId: id.deviceId,
          hardwareFingerprint: id.hardwareFingerprint
        }))
      })
      .catch(() => {})
  }, [])

  const refreshQueueCounts = useCallback(async () => {
    try {
      const counts = await getPendingCounts()
      setPendingQueue(counts)
    } catch {
      // Ignore
    }
  }, [])

  const refreshAuthenticatedData = useCallback(async () => {
    if (!tokenRef.current || !navigator.onLine) return
    setActionBusy(true)
    try {
      const [bootRes, sessRes, ledgerRes, clientsRes] = await Promise.all([
        apiClient.getBootstrap(),
        apiClient.getActiveSessions(),
        apiClient.getOperatorLedger(50),
        apiClient.getClients().catch(() => ({ clients: [] }))
      ])
      setBootstrap(bootRes)
      setKillSwitchBanner(
        Boolean(
          bootRes?.killSwitchStatus?.serviceHold ??
            bootRes?.killSwitchStatus?.globalPaused ??
            bootRes?.killSwitchStatus?.merchantPaused
        ) || Boolean(bootRes?.killSwitchStatus?.merchantPaused)
      )
      const sessionsList = sessRes?.sessions || []
      setActiveSessions(sessionsList)
      if (sessionsList.length > 0 && !sessionsList.some((s) => s.sessionId === selectedSessionIdRef.current)) {
        setSelectedSessionId(sessionsList[0].sessionId)
      }
      setLedgerEntries(ledgerRes?.entries || [])
      setClients(clientsRes?.clients || [])
    } catch {
      // Errors handled via callbacks or UI state
    } finally {
      setActionBusy(false)
    }
  }, [apiClient])

  const handleSyncNow = useCallback(async () => {
    if (!tokenRef.current || !isOnline) return
    setSyncBusy(true)
    try {
      const result = await flushOfflineQueue({ apiClient })
      await refreshQueueCounts()
      if (result.flushedUtrs > 0 || result.flushedCancels > 0) {
        showToast(`Synced ${result.flushedUtrs + result.flushedCancels} queued action(s)`)
        await refreshAuthenticatedData()
      } else if (result.dropped.length > 0) {
        showToast(result.dropped[0].message || 'Queued item rejected by server')
      }
    } finally {
      setSyncBusy(false)
    }
  }, [apiClient, isOnline, refreshAuthenticatedData, refreshQueueCounts, showToast])

  useEffect(() => {
    refreshQueueCounts()
  }, [refreshQueueCounts])

  useEffect(() => {
    if (token && isOnline) {
      refreshAuthenticatedData()
    }
  }, [token, isOnline, refreshAuthenticatedData])

  // Online/offline listeners + auto-flush
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true)
      if (tokenRef.current) {
        handleSyncNow()
      }
    }
    const onOffline = () => {
      setIsOnline(false)
      showToast('Offline mode active')
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [handleSyncNow, showToast])

  // 3-Tier Android Hardware Back-Button Cascade
  useEffect(() => {
    let listenerHandle = null
    const setupBack = async () => {
      try {
        listenerHandle = await CapacitorApp.addListener('backButton', () => {
          if (selectedLedgerEntry) {
            setSelectedLedgerEntry(null)
            return
          }
          if (activeTab !== 'home') {
            setActiveTab('home')
            return
          }
          const now = Date.now()
          if (now - lastBackPressRef.current < 2500) {
            CapacitorApp.exitApp()
          } else {
            lastBackPressRef.current = now
            showToast('Press Back again to exit')
          }
        })
      } catch {
        // Running in plain web browser
      }
    }
    setupBack()
    return () => {
      if (listenerHandle && typeof listenerHandle.remove === 'function') {
        listenerHandle.remove()
      }
    }
  }, [activeTab, selectedLedgerEntry, showToast])

  const handleSaveCreds = (creds) => {
    setSavedCreds(creds)
    localStorage.setItem(STORAGE_KEYS.creds, JSON.stringify(creds))
  }

  const handleSaveApiBaseUrl = (url) => {
    setApiBaseUrl(url)
    localStorage.setItem(STORAGE_KEYS.apiBaseUrl, url)
    showToast('API endpoint updated')
  }

  const handleRegisterDevice = async ({ merchantId, operatorId }) => {
    setAuthBusy(true)
    setAuthError('')
    try {
      const payload = await buildRegisterPayload({
        merchantId,
        operatorId,
        appVersion: '1.0.0'
      })
      const res = await apiClient.registerDevice(payload)
      const nextStatus = res?.device?.bindStatus || 'PENDING_APPROVAL'
      localStorage.setItem(STORAGE_KEYS.bindStatus, nextStatus)
      setDeviceInfo((prev) => ({
        ...prev,
        deviceId: res?.device?.deviceId || prev.deviceId,
        bindStatus: nextStatus
      }))
      showToast(`Device status: ${nextStatus}`)
    } catch (err) {
      setAuthError(err?.message || 'Device registration failed')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleLogin = async ({ merchantId, operatorId, pin }) => {
    setAuthBusy(true)
    setAuthError('')
    try {
      const identity = await getOrCreateDeviceIdentity()
      const challengeRes = await apiClient.getChallenge({
        merchantId,
        operatorId,
        deviceId: identity.deviceId
      })
      if (challengeRes?.bindStatus) {
        localStorage.setItem(STORAGE_KEYS.bindStatus, challengeRes.bindStatus)
        setDeviceInfo((prev) => ({ ...prev, bindStatus: challengeRes.bindStatus }))
      }
      const signature = await signChallenge(challengeRes.challengeNonce, identity)
      const loginRes = await apiClient.login({
        merchantId,
        operatorId,
        pin,
        deviceId: identity.deviceId,
        hardwareFingerprint: identity.hardwareFingerprint,
        challengeNonce: challengeRes.challengeNonce,
        signature
      })
      const accessToken = loginRes?.accessToken || loginRes?.token
      if (!accessToken) {
        throw new Error('Authentication response missing access token')
      }
      localStorage.setItem(STORAGE_KEYS.token, accessToken)
      localStorage.setItem(STORAGE_KEYS.bindStatus, 'BOUND')
      setDeviceInfo((prev) => ({ ...prev, bindStatus: 'BOUND' }))
      setToken(accessToken)
      showToast('Signed in')
    } catch (err) {
      if (err?.errorCode === 'DEVICE_NOT_BOUND') {
        localStorage.setItem(STORAGE_KEYS.bindStatus, 'PENDING_APPROVAL')
        setDeviceInfo((prev) => ({ ...prev, bindStatus: 'PENDING_APPROVAL' }))
      } else if (err?.errorCode === 'DEVICE_REVOKED') {
        localStorage.setItem(STORAGE_KEYS.bindStatus, 'REVOKED')
        setDeviceInfo((prev) => ({ ...prev, bindStatus: 'REVOKED' }))
      }
      setAuthError(err?.message || 'Sign in failed')
    } finally {
      setAuthBusy(false)
    }
  }

  const handleLogout = () => {
    localStorage.removeItem(STORAGE_KEYS.token)
    setToken('')
    setBootstrap(null)
    setActiveSessions([])
    setLedgerEntries([])
    setClients([])
    setActiveTab('home')
  }

  const handleCreateClient = async (payload) => {
    setActionBusy(true)
    try {
      const res = await apiClient.createClient(payload)
      if (res?.client) {
        setClients((prev) => [res.client, ...prev])
        showToast(`Saved client: ${res.client.clientName}`)
        return res.client
      }
      return null
    } catch (err) {
      showToast(err?.message || 'Unable to save client')
      return null
    } finally {
      setActionBusy(false)
    }
  }

  const handleLogQrShare = async (sessionId, payload) => {
    if (!isOnline || !sessionId) return
    try {
      await apiClient.logQrShare(sessionId, payload)
    } catch {
      // Best-effort audit logging; never block share UX
    }
  }

  const handleGenerateQr = async ({ flowId, amountMinor, payerRef, clientId = '', clientName = '', clientWhatsapp = '' }) => {
    setActionBusy(true)
    setActionError('')
    try {
      const res = await apiClient.generateQr({
        flowId,
        amountMinor,
        payerRef,
        phone: clientWhatsapp || undefined
      })
      const created = res?.session
      if (created) {
        const enriched = {
          ...created,
          clientId,
          clientName,
          clientWhatsapp
        }
        setActiveSessions((prev) => [enriched, ...prev.filter((s) => s.sessionId !== created.sessionId)])
        setSelectedSessionId(created.sessionId)
        setActiveTab('session')
        showToast('Dynamic QR ready')
        return true
      }
      return false
    } catch (err) {
      setActionError(err?.message || 'Unable to generate QR')
      return false
    } finally {
      setActionBusy(false)
    }
  }

  const handleSubmitUtr = async (sessionId, utr) => {
    if (!isOnline) {
      await enqueueUtrSubmission({ sessionId, utr })
      await refreshQueueCounts()
      setActiveSessions((prev) =>
        prev.map((s) => (s.sessionId === sessionId ? { ...s, status: 'UTR_SUBMITTED' } : s))
      )
      showToast('UTR queued offline for sync')
      return true
    }

    setActionBusy(true)
    try {
      const res = await apiClient.submitUtr(sessionId, { utr })
      const nextStatus = res?.result?.status || 'UTR_SUBMITTED'
      setActiveSessions((prev) =>
        prev.map((s) => (s.sessionId === sessionId ? { ...s, status: nextStatus } : s))
      )
      showToast(nextStatus === 'LATE_PAYMENT_REVIEW' ? 'Submitted for Late Payment Review' : 'UTR submitted')
      await refreshAuthenticatedData()
      return true
    } catch (err) {
      if (err?.status === 0) {
        await enqueueUtrSubmission({ sessionId, utr })
        await refreshQueueCounts()
        setActiveSessions((prev) =>
          prev.map((s) => (s.sessionId === sessionId ? { ...s, status: 'UTR_SUBMITTED' } : s))
        )
        showToast('Network drop — UTR queued for auto-sync')
        return true
      }
      showToast(err?.message || 'UTR submission failed')
      return false
    } finally {
      setActionBusy(false)
    }
  }

  const handleCancelSession = async (sessionId) => {
    if (!isOnline) {
      await enqueueCancellation({ sessionId })
      await refreshQueueCounts()
      setActiveSessions((prev) => prev.filter((s) => s.sessionId !== sessionId))
      showToast('Cancellation queued offline')
      return
    }

    setActionBusy(true)
    try {
      await apiClient.cancelSession(sessionId, { reason: 'OPERATOR_CANCELLED' })
      setActiveSessions((prev) => prev.filter((s) => s.sessionId !== sessionId))
      showToast('Session cancelled')
      await refreshAuthenticatedData()
    } catch (err) {
      if (err?.status === 0) {
        await enqueueCancellation({ sessionId })
        await refreshQueueCounts()
        setActiveSessions((prev) => prev.filter((s) => s.sessionId !== sessionId))
        showToast('Network drop — cancellation queued')
      } else {
        showToast(err?.message || 'Unable to cancel session')
      }
    } finally {
      setActionBusy(false)
    }
  }

  const isAuthenticated = Boolean(token)
  const isPaused =
    killSwitchBanner ||
    Boolean(
      bootstrap?.killSwitchStatus?.serviceHold ||
        bootstrap?.killSwitchStatus?.globalPaused ||
        bootstrap?.killSwitchStatus?.merchantPaused ||
        (bootstrap?.killSwitchStatus && !bootstrap.killSwitchStatus.operatorActive)
    )

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="header-title-wrap">
          <div className="header-title">{displayName}</div>
          <div className="header-sub">
            {isAuthenticated
              ? `${bootstrap?.operator?.name || savedCreds.operatorId || 'Operator'}`
              : 'Operator Terminal'}
          </div>
        </div>
        <div className="header-status-row">
          {pendingQueue.total > 0 && (
            <span className="pill pill-warn">{pendingQueue.total} Queued</span>
          )}
          <span className={isOnline ? 'pill pill-sage' : 'pill pill-warn'}>
            {isOnline ? 'Online' : 'Offline'}
          </span>
        </div>
      </header>

      <main className="app-body">
        {activeTab === 'home' && (
          <HomeScreen
            isAuthenticated={isAuthenticated}
            isOnline={isOnline}
            deviceInfo={deviceInfo}
            savedCreds={savedCreds}
            onSaveCreds={handleSaveCreds}
            onRegisterDevice={handleRegisterDevice}
            onLogin={handleLogin}
            onLogout={handleLogout}
            authBusy={authBusy}
            authError={authError}
            bootstrap={bootstrap}
            ledgerEntries={ledgerEntries}
            activeSessions={activeSessions}
            pendingQueue={pendingQueue}
            onSyncNow={handleSyncNow}
            syncBusy={syncBusy}
            onNewPayment={() => setActiveTab('generate')}
            onOpenSessions={() => setActiveTab('session')}
            apiBaseUrl={apiBaseUrl}
            onSaveApiBaseUrl={handleSaveApiBaseUrl}
          />
        )}

        {activeTab === 'generate' && (
          <GeneratePaymentScreen
            isOnline={isOnline}
            isPaused={isPaused}
            businessFlows={bootstrap?.businessFlows || []}
            clients={clients}
            onCreateClient={handleCreateClient}
            busy={actionBusy}
            error={actionError}
            onGenerateQr={handleGenerateQr}
          />
        )}

        {activeTab === 'session' && (
          <PaymentSessionScreen
            activeSessions={activeSessions}
            selectedSessionId={selectedSessionId}
            onSelectSession={setSelectedSessionId}
            isOnline={isOnline}
            onSubmitUtr={handleSubmitUtr}
            onCancelSession={handleCancelSession}
            onNewPayment={() => setActiveTab('generate')}
            clients={clients}
            operatorProfile={bootstrap?.operator || null}
            brandName={displayName}
            onLogQrShare={handleLogQrShare}
            busy={actionBusy}
            onToast={showToast}
          />
        )}

        {activeTab === 'activity' && (
          <TransactionsScreen
            ledgerEntries={ledgerEntries}
            selectedEntry={selectedLedgerEntry}
            onSelectEntry={setSelectedLedgerEntry}
            onRefresh={refreshAuthenticatedData}
            refreshing={actionBusy}
            isOnline={isOnline}
            onToast={showToast}
          />
        )}
      </main>

      {toastMsg && <div className="toast">{toastMsg}</div>}

      <nav className="app-nav" aria-label="Primary navigation">
        <button
          type="button"
          className={`nav-btn ${activeTab === 'home' ? 'active' : ''}`}
          onClick={() => setActiveTab('home')}
        >
          <span>Home</span>
        </button>

        <button
          type="button"
          className={`nav-btn ${activeTab === 'generate' ? 'active' : ''}`}
          disabled={!isAuthenticated}
          onClick={() => setActiveTab('generate')}
        >
          <span>New QR</span>
        </button>

        <button
          type="button"
          className={`nav-btn ${activeTab === 'session' ? 'active' : ''}`}
          disabled={!isAuthenticated}
          onClick={() => setActiveTab('session')}
        >
          <span>Session</span>
          {activeSessions.length > 0 && <span className="nav-badge">{activeSessions.length}</span>}
        </button>

        <button
          type="button"
          className={`nav-btn ${activeTab === 'activity' ? 'active' : ''}`}
          disabled={!isAuthenticated}
          onClick={() => setActiveTab('activity')}
        >
          <span>Activity</span>
        </button>
      </nav>
    </div>
  )
}
