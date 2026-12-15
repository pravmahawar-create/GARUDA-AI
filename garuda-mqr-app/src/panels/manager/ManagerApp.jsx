import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createManagerApiClient } from './managerApi'
import { copyToClipboard, formatAgentThreadTranscript } from '../../lib/clipboard.js'
import { usePanelKeyboardScroll } from '../../lib/keyboardScroll.js'
import whitelabelConfig from '../../config/whitelabel.json'

function resolvePublicOrigin(apiBaseUrl) {
  const fallback = String(apiBaseUrl || whitelabelConfig.apiBaseUrl || '')
    .trim()
    .replace(/\/+$/, '')
  if (typeof window === 'undefined') return fallback
  const origin = String(window.location.origin || '').trim()
  if (
    !origin ||
    origin.startsWith('capacitor://') ||
    origin.startsWith('http://localhost') ||
    origin.startsWith('https://localhost')
  ) {
    return fallback || origin
  }
  return origin
}

const KEYS = {
  token: 'mqr_mgr_token',
  creds: 'mqr_mgr_creds',
  baseUrl: 'mqr_mgr_api_base_url'
}

function formatInr(minor) {
  const inr = Number(minor || 0) / 100
  return `₹${inr.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}

function accountLabel(acc) {
  if (!acc) return 'Account'
  return acc.upiId || `Bank-Only · ${acc.bankName || 'Bank'}`
}

function readCreds() {
  try {
    const raw = localStorage.getItem(KEYS.creds)
    return raw ? JSON.parse(raw) : { merchantId: '', managerId: '' }
  } catch {
    return { merchantId: '', managerId: '' }
  }
}

export default function ManagerApp() {
  const [tab, setTab] = useState('overview')
  const [token, setToken] = useState(() => localStorage.getItem(KEYS.token) || '')
  const [apiBaseUrl, setApiBaseUrl] = useState(
    () => localStorage.getItem(KEYS.baseUrl) || whitelabelConfig.apiBaseUrl || ''
  )
  const [savedCreds, setSavedCreds] = useState(readCreds)
  const [merchantId, setMerchantId] = useState(savedCreds.merchantId || '')
  const [managerId, setManagerId] = useState(savedCreds.managerId || '')
  const [pin, setPin] = useState('')
  const [showEndpoint, setShowEndpoint] = useState(false)
  const [endpointInput, setEndpointInput] = useState(
    () => localStorage.getItem(KEYS.baseUrl) || whitelabelConfig.apiBaseUrl || ''
  )

  const [overview, setOverview] = useState(null)
  const [ledger, setLedger] = useState([])
  const [ledgerFilter, setLedgerFilter] = useState('ALL')
  const [accounts, setAccounts] = useState([])
  const [operators, setOperators] = useState([])
  const [teamLeads, setTeamLeads] = useState([])
  const [clients, setClients] = useState([])
  const [devices, setDevices] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  // New operator & team lead & client forms
  const [newOpId, setNewOpId] = useState('')
  const [newOpName, setNewOpName] = useState('')
  const [newOpPhone, setNewOpPhone] = useState('')
  const [newOpWhatsapp, setNewOpWhatsapp] = useState('')
  const [newOpTeamLeadId, setNewOpTeamLeadId] = useState('')
  const [newOpPin, setNewOpPin] = useState('')
  const [newTlName, setNewTlName] = useState('')
  const [newTlWhatsapp, setNewTlWhatsapp] = useState('')
  const [newCliName, setNewCliName] = useState('')
  const [newCliWa, setNewCliWa] = useState('')
  const [newCliTeamLeadId, setNewCliTeamLeadId] = useState('')
  const [editingOpId, setEditingOpId] = useState('')
  const [editOpTeamLeadId, setEditOpTeamLeadId] = useState('')
  const [editOpWa, setEditOpWa] = useState('')
  const [reconcileNote, setReconcileNote] = useState('')

  // Add / Edit UPI + Bank Account + Amount Slab forms
  const [newAccUpi, setNewAccUpi] = useState('')
  const [newAccPayee, setNewAccPayee] = useState('')
  const [newAccBank, setNewAccBank] = useState('')
  const [newAccNum, setNewAccNum] = useState('')
  const [newAccIfsc, setNewAccIfsc] = useState('')
  const [newAccMinInr, setNewAccMinInr] = useState('500')
  const [newAccMaxInr, setNewAccMaxInr] = useState('2000')
  const [newAccDailyInr, setNewAccDailyInr] = useState('50000')
  const [newAccTxLimit, setNewAccTxLimit] = useState('50')
  const [newAccTier, setNewAccTier] = useState('ALL')
  const [editingAccId, setEditingAccId] = useState('')
  const [editAccBank, setEditAccBank] = useState('')
  const [editAccNum, setEditAccNum] = useState('')
  const [editAccIfsc, setEditAccIfsc] = useState('')
  const [editAccMinInr, setEditAccMinInr] = useState('')
  const [editAccMaxInr, setEditAccMaxInr] = useState('')
  const [editAccDailyInr, setEditAccDailyInr] = useState('')
  const [editAccTxLimit, setEditAccTxLimit] = useState('')

  // Auto-Rotater Live Simulator + Ask Your Agent + Proof Preview
  const [simAmountInr, setSimAmountInr] = useState('1500')
  const [simPayerRef, setSimPayerRef] = useState('TEST_CLIENT')
  const [simResult, setSimResult] = useState(null)
  const [simBusy, setSimBusy] = useState(false)
  const [previewProofRow, setPreviewProofRow] = useState(null)
  const [agentOpen, setAgentOpen] = useState(false)
  const [agentInput, setAgentInput] = useState('')
  const [agentBusy, setAgentBusy] = useState(false)
  const [showOldChats, setShowOldChats] = useState(false)
  const [copiedThread, setCopiedThread] = useState(false)
  const DEFAULT_WELCOME_MSG = {
    role: 'assistant',
    content:
      'Namaste! Main is app ka User Manual & Guide hoon. Yahan koi bhi feature kis kaam ka hai, kyu hai, aur sabse aasan tareeke se kaise chalana hai — neeche diye button dabakar ya apna sawaal likhkar pooch sakte hain.',
    suggestedActions: []
  }
  const threadStorageKey = useMemo(() => {
    const scope = (overview?.merchant?.merchantId || savedCreds.merchantId || merchantId || 'default').trim()
    return `mqr_agent_threads_${scope}`
  }, [overview?.merchant?.merchantId, savedCreds.merchantId, merchantId])
  const [agentThreads, setAgentThreads] = useState(() => {
    try {
      const initialScope = (savedCreds.merchantId || 'default').trim()
      const raw = localStorage.getItem(`mqr_agent_threads_${initialScope}`) || localStorage.getItem('mqr_agent_threads')
      if (raw) {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed
      }
    } catch {
      // ignore storage errors
    }
    return [
      {
        id: `chat_${Date.now()}`,
        title: 'New Chat',
        updatedAt: new Date().toISOString(),
        messages: [DEFAULT_WELCOME_MSG]
      }
    ]
  })
  const [activeThreadId, setActiveThreadId] = useState('')
  const currentThread = useMemo(() => {
    return agentThreads.find((t) => t.id === activeThreadId) || agentThreads[0]
  }, [agentThreads, activeThreadId])
  const agentMessages = currentThread?.messages || [DEFAULT_WELCOME_MSG]

  const persistThreads = useCallback(
    (nextThreads) => {
      try {
        localStorage.setItem(threadStorageKey, JSON.stringify(nextThreads.slice(0, 20)))
      } catch {
        // ignore storage errors
      }
    },
    [threadStorageKey]
  )

  const updateCurrentThreadMessages = useCallback(
    (updater) => {
      setAgentThreads((prev) => {
        const targetId = currentThread?.id || prev[0]?.id
        const next = prev.map((t) => {
          if (t.id !== targetId) return t
          const nextMsgs = typeof updater === 'function' ? updater(t.messages) : updater
          const firstUserMsg = nextMsgs.find((m) => m.role === 'user')
          const nextTitle = firstUserMsg ? String(firstUserMsg.content).slice(0, 36) : t.title
          return {
            ...t,
            title: nextTitle,
            updatedAt: new Date().toISOString(),
            messages: nextMsgs
          }
        })
        persistThreads(next)
        return next
      })
    },
    [currentThread?.id, persistThreads]
  )

  const handleNewAgentChat = () => {
    const newThread = {
      id: `chat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: 'New Chat',
      updatedAt: new Date().toISOString(),
      messages: [DEFAULT_WELCOME_MSG]
    }
    setAgentThreads((prev) => {
      const next = [newThread, ...prev].slice(0, 20)
      persistThreads(next)
      return next
    })
    setActiveThreadId(newThread.id)
    setShowOldChats(false)
    setAgentInput('')
  }

  const handleDeleteAgentThread = (threadId) => {
    setAgentThreads((prev) => {
      const filtered = prev.filter((t) => t.id !== threadId)
      const next =
        filtered.length > 0
          ? filtered
          : [
              {
                id: `chat_${Date.now()}`,
                title: 'New Chat',
                updatedAt: new Date().toISOString(),
                messages: [DEFAULT_WELCOME_MSG]
              }
            ]
      persistThreads(next)
      if (activeThreadId === threadId) setActiveThreadId(next[0].id)
      return next
    })
  }

  const tokenRef = useRef(token)
  tokenRef.current = token
  const baseRef = useRef(apiBaseUrl)
  baseRef.current = apiBaseUrl
  const panelBodyRef = useRef(null)
  const agentMessagesRef = useRef(null)
  const agentMessagesEndRef = useRef(null)

  usePanelKeyboardScroll(panelBodyRef, { disabled: Boolean(agentOpen || previewProofRow) })

  useEffect(() => {
    if (!agentOpen) return
    const el = agentMessagesRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
    if (agentMessagesEndRef.current && typeof agentMessagesEndRef.current.scrollIntoView === 'function') {
      agentMessagesEndRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' })
    }
  }, [agentOpen, currentThread?.id, agentMessages.length, agentBusy])

  const showToast = useCallback((msg) => {
    setToast(msg)
    setTimeout(() => setToast(''), 2600)
  }, [])

  const api = useMemo(
    () =>
      createManagerApiClient({
        getBaseUrl: () => baseRef.current,
        getToken: () => tokenRef.current,
        onUnauthorized: () => {
          localStorage.removeItem(KEYS.token)
          seenSweepKeysRef.current = null
          seenRotationKeysRef.current = null
          setToken('')
          setOverview(null)
          showToast('Session expired. Sign in again.')
        }
      }),
    [showToast]
  )

  const seenSweepKeysRef = useRef(null)
  const seenRotationKeysRef = useRef(null)

  const refreshAll = useCallback(async ({ silent = false } = {}) => {
    if (!tokenRef.current) return
    if (!silent) {
      setBusy(true)
      setError('')
    }
    try {
      const [ov, led, acc, ops, devs, leadsRes, clientsRes] = await Promise.all([
        api.getOverview(),
        api.getLedger(),
        api.getAccounts(),
        api.getOperators(),
        api.getDevices(),
        api.getTeamLeads().catch(() => ({ teamLeads: [] })),
        api.getClients().catch(() => ({ clients: [] }))
      ])
      setOverview(ov)
      setLedger(led.entries || [])
      setAccounts(acc.accounts || [])
      setOperators(ops.operators || [])
      setDevices(devs.devices || [])
      setTeamLeads(leadsRes.teamLeads || [])
      setClients(clientsRes.clients || [])

      const sweepKey = (a) => {
        const threshold = Math.max(1, Number(a.sweepThresholdMinor || 2000000))
        const bucket = Math.floor(Number(a.unsweptMinor || 0) / threshold)
        return `${a.accountId}:${a.sweepOutReason || 'SWEEP'}:${bucket}`
      }
      const rotKey = (r) => `${r.accountId}:${r.rotatedToAccountId || 'NONE'}`

      const currentSweepKeys = new Set((ov?.sweepOutAlerts || []).map(sweepKey))
      const currentRotKeys = new Set((ov?.rotationAlerts || []).map(rotKey))

      if (seenSweepKeysRef.current !== null) {
        const newSweep = (ov?.sweepOutAlerts || []).find(
          (a) => !seenSweepKeysRef.current.has(sweepKey(a))
        )
        const newRot = (ov?.rotationAlerts || []).find(
          (r) => !seenRotationKeysRef.current.has(rotKey(r))
        )
        const msgs = []
        if (newRot) msgs.push(`UPI Limit Hit: ${newRot.message}`)
        if (newSweep) {
          msgs.push(
            `Sweep-Out Alert: ${accountLabel(newSweep)} — withdraw ${formatInr(newSweep.unsweptMinor)}`
          )
        }
        if (msgs.length > 0) showToast(msgs.join(' | '))
      }
      seenSweepKeysRef.current = currentSweepKeys
      seenRotationKeysRef.current = currentRotKeys
    } catch (err) {
      if (!silent) setError(err?.message || 'Failed to load manager data')
    } finally {
      if (!silent) setBusy(false)
    }
  }, [api, showToast])

  useEffect(() => {
    if (!token) return
    refreshAll()
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        refreshAll({ silent: true })
      }
    }, 10000)
    return () => clearInterval(timer)
  }, [token, refreshAll])

  const handleLogin = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const creds = { merchantId: merchantId.trim(), managerId: managerId.trim() }
      setSavedCreds(creds)
      localStorage.setItem(KEYS.creds, JSON.stringify(creds))
      const res = await api.login({ ...creds, pin: pin.trim() })
      localStorage.setItem(KEYS.token, res.accessToken)
      setToken(res.accessToken)
      setPin('')
      showToast(`Welcome, ${res.manager?.managerName || creds.managerId}`)
    } catch (err) {
      setError(err?.message || 'Manager sign in failed')
    } finally {
      setBusy(false)
    }
  }

  const handleLogout = () => {
    localStorage.removeItem(KEYS.token)
    seenSweepKeysRef.current = null
    seenRotationKeysRef.current = null
    setToken('')
    setOverview(null)
  }

  const handleReconcile = async (entry, decision) => {
    setBusy(true)
    try {
      await api.reconcileUtr({
        ledgerId: entry.ledgerId,
        utr: entry.utr,
        decision,
        note: reconcileNote.trim() || `Manager ${decision}`
      })
      setReconcileNote('')
      showToast(`UTR ${entry.utr} marked ${decision}`)
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Reconcile failed')
    } finally {
      setBusy(false)
    }
  }

  const handleDeviceAction = async (deviceId, action) => {
    setBusy(true)
    try {
      await api.approveDevice(deviceId, action)
      const norm = String(action || '').toUpperCase()
      showToast(
        norm === 'APPROVE'
          ? 'Device re-approved'
          : norm === 'BIND'
            ? 'Device approved'
            : 'Device revoked'
      )
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Device update failed')
    } finally {
      setBusy(false)
    }
  }

  const handleToggleAccount = async (acc) => {
    const next = acc.healthStatus === 'PAUSED' ? 'ACTIVE' : 'PAUSED'
    setBusy(true)
    try {
      await api.setAccountHealth(acc.accountId, next)
      showToast(`Account ${accountLabel(acc)} set to ${next}`)
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Account update failed')
    } finally {
      setBusy(false)
    }
  }

  const handleMarkSwept = async (acc) => {
    setBusy(true)
    try {
      await api.markAccountSwept(acc.accountId, 'Manager sweep-out confirmed')
      showToast(`Sweep-out recorded for ${accountLabel(acc)}`)
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Sweep-out update failed')
    } finally {
      setBusy(false)
    }
  }

  const handleSetAccountTier = async (acc, nextTier) => {
    setBusy(true)
    try {
      await api.setAccountTier(acc.accountId, nextTier)
      showToast(`${accountLabel(acc)} tier set to ${nextTier}`)
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Tier update failed')
    } finally {
      setBusy(false)
    }
  }

  const handleToggleOperator = async (op) => {
    const next = op.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE'
    setBusy(true)
    try {
      await api.setOperatorStatus(op.operatorId, next)
      showToast(`Operator ${op.operatorId} is now ${next}`)
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Operator update failed')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateOperator = async (e) => {
    e.preventDefault()
    setBusy(true)
    try {
      await api.createOperator({
        operatorId: newOpId.trim(),
        name: newOpName.trim(),
        phone: newOpPhone.trim(),
        boundWhatsappNumber: newOpWhatsapp.trim() || newOpPhone.trim(),
        teamLeadId: newOpTeamLeadId.trim(),
        pin: newOpPin.trim()
      })
      setNewOpId('')
      setNewOpName('')
      setNewOpPhone('')
      setNewOpWhatsapp('')
      setNewOpTeamLeadId('')
      setNewOpPin('')
      showToast('Operator created')
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Failed to create operator')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateTeamLead = async (e) => {
    e.preventDefault()
    if (!newTlName.trim()) return
    setBusy(true)
    try {
      await api.createTeamLead({
        name: newTlName.trim(),
        phone: newTlWhatsapp.trim(),
        whatsappNumber: newTlWhatsapp.trim()
      })
      setNewTlName('')
      setNewTlWhatsapp('')
      showToast('Team Lead added')
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Failed to add Team Lead')
    } finally {
      setBusy(false)
    }
  }

  const handleToggleTeamLead = async (tl) => {
    const next = tl.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE'
    setBusy(true)
    try {
      await api.setTeamLeadStatus(tl.teamLeadId, next)
      showToast(`Team Lead ${tl.name} set to ${next}`)
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Team Lead update failed')
    } finally {
      setBusy(false)
    }
  }

  const handleSaveOperatorAssignment = async (operatorId) => {
    setBusy(true)
    try {
      await api.updateOperatorAssignment(operatorId, {
        teamLeadId: editOpTeamLeadId,
        boundWhatsappNumber: editOpWa
      })
      setEditingOpId('')
      showToast('Operator assignment updated')
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Failed to update assignment')
    } finally {
      setBusy(false)
    }
  }

  const handleCreateManagerClient = async (e) => {
    e.preventDefault()
    if (!newCliName.trim() || !newCliWa.trim()) return
    setBusy(true)
    try {
      await api.createClient({
        clientName: newCliName.trim(),
        whatsappNumber: newCliWa.trim(),
        teamLeadId: newCliTeamLeadId.trim()
      })
      setNewCliName('')
      setNewCliWa('')
      setNewCliTeamLeadId('')
      showToast('Client added to directory')
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Failed to add client')
    } finally {
      setBusy(false)
    }
  }

  const copyText = async (text, label) => {
    const res = await copyToClipboard(text)
    if (res.ok) {
      showToast(`${label} copied`)
      return true
    }
    if (res.reason === 'empty') {
      showToast('Nothing to copy')
      return false
    }
    showToast('Clipboard unavailable')
    return false
  }

  const handleCopyAgentThread = async () => {
    const transcript = formatAgentThreadTranscript(agentMessages, 'Portal Assistant')
    const ok = await copyText(transcript, 'Chat thread')
    if (ok) {
      setCopiedThread(true)
      setTimeout(() => setCopiedThread(false), 1500)
    }
  }

  const handleToggleKillSwitch = async () => {
    const currentlyPaused = Boolean(overview?.merchant?.killSwitchPaused)
    setBusy(true)
    try {
      await api.toggleMerchantKillSwitch(!currentlyPaused, 'Manager console toggle')
      showToast(!currentlyPaused ? 'Merchant operations paused' : 'Merchant operations resumed')
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Kill switch failed')
    } finally {
      setBusy(false)
    }
  }

  const handleDeleteAccount = async (acc) => {
    if (typeof window !== 'undefined' && !window.confirm(`Delete ${accountLabel(acc)} from pool?`)) {
      return
    }
    setBusy(true)
    try {
      await api.deleteAccount(acc.accountId)
      showToast(`Deleted ${accountLabel(acc)}`)
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Delete failed')
    } finally {
      setBusy(false)
    }
  }

  const handleSimulateRoute = async (e, overrideAmount = null) => {
    if (e?.preventDefault) e.preventDefault()
    const amt = Number(overrideAmount ?? simAmountInr)
    if (!amt || amt <= 0) {
      showToast('Enter a valid test amount in ₹')
      return
    }
    if (overrideAmount !== null) setSimAmountInr(String(overrideAmount))
    setSimBusy(true)
    try {
      const res = await api.simulateRoute({
        amountInr: amt,
        payerRef: simPayerRef.trim() || 'TEST_CLIENT'
      })
      setSimResult(res)
    } catch (err) {
      showToast(err?.message || 'Simulation failed')
    } finally {
      setSimBusy(false)
    }
  }

  const handleAskAgent = async (customText = null) => {
    const q = String(customText ?? agentInput).trim()
    if (!q || agentBusy) return
    const nextHistory = [...agentMessages, { role: 'user', content: q }]
    updateCurrentThreadMessages(nextHistory)
    if (customText === null) setAgentInput('')
    setAgentBusy(true)
    try {
      const res = await api.askAgent({
        question: q,
        history: nextHistory.slice(-6).map((m) => ({ role: m.role, content: m.content }))
      })
      updateCurrentThreadMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: res.answer || 'No response available.',
          suggestedActions: res.suggestedActions || []
        }
      ])
    } catch (err) {
      updateCurrentThreadMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: err?.message || 'Assistant temporarily unavailable. Please try again.',
          suggestedActions: []
        }
      ])
    } finally {
      setAgentBusy(false)
    }
  }

  const handleCreateAccount = async (e) => {
    e.preventDefault()
    const hasBankOnly = Boolean(newAccBank.trim() && newAccNum.trim() && newAccIfsc.trim())
    if (!newAccPayee.trim() || (!newAccUpi.trim() && !hasBankOnly)) {
      showToast('Payee Name aur UPI ID (ya complete Bank + A/C + IFSC) zaroori hai')
      return
    }
    const minInr = Number(newAccMinInr || 0)
    const maxInr = Number(newAccMaxInr || 100000)
    const dailyInr = Number(newAccDailyInr || 50000)
    const txLimit = Number(newAccTxLimit || 50)
    if (minInr < 0 || maxInr <= 0 || (minInr > 0 && minInr > maxInr)) {
      showToast('Min Amount <= Max Amount hona chahiye')
      return
    }
    setBusy(true)
    try {
      await api.createAccount({
        upiId: newAccUpi.trim(),
        payeeName: newAccPayee.trim(),
        bankName: newAccBank.trim(),
        accountNumber: newAccNum.trim(),
        ifscCode: newAccIfsc.trim().toUpperCase(),
        minTxAmountMinor: Math.round(minInr * 100),
        maxTxAmountMinor: Math.round(maxInr * 100),
        dailyLimitMinor: Math.round(dailyInr * 100),
        txCountLimit: txLimit,
        vpaTier: newAccTier
      })
      setNewAccUpi('')
      setNewAccPayee('')
      setNewAccBank('')
      setNewAccNum('')
      setNewAccIfsc('')
      showToast('UPI / Bank Account added to Pool!')
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Failed to add account')
    } finally {
      setBusy(false)
    }
  }

  const openEditAccount = (acc) => {
    setEditingAccId(acc.accountId)
    setEditAccBank(acc.bankName || '')
    setEditAccNum(acc.accountNumber || '')
    setEditAccIfsc(acc.ifscCode || '')
    setEditAccMinInr(String(Math.round(Number(acc.minTxAmountMinor || 0) / 100)))
    setEditAccMaxInr(String(Math.round(Number(acc.maxTxAmountMinor || 10000000) / 100)))
    setEditAccDailyInr(String(Math.round(Number(acc.dailyLimitMinor || 5000000) / 100)))
    setEditAccTxLimit(String(Number(acc.txCountLimit || 50)))
  }

  const handleSaveAccountSlab = async (accountId) => {
    const minInr = Number(editAccMinInr || 0)
    const maxInr = Number(editAccMaxInr || 100000)
    const dailyInr = Number(editAccDailyInr || 50000)
    const txLimit = Number(editAccTxLimit || 50)
    if (minInr < 0 || maxInr <= 0 || (minInr > 0 && minInr > maxInr)) {
      showToast('Min Amount <= Max Amount hona chahiye')
      return
    }
    setBusy(true)
    try {
      await api.updateAccount(accountId, {
        bankName: editAccBank.trim(),
        accountNumber: editAccNum.trim(),
        ifscCode: editAccIfsc.trim().toUpperCase(),
        minTxAmountMinor: Math.round(minInr * 100),
        maxTxAmountMinor: Math.round(maxInr * 100),
        dailyLimitMinor: Math.round(dailyInr * 100),
        txCountLimit: txLimit
      })
      setEditingAccId('')
      showToast('Account bank details & slab updated')
      await refreshAll()
    } catch (err) {
      showToast(err?.message || 'Failed to update account')
    } finally {
      setBusy(false)
    }
  }

  const filteredLedger = ledger.filter((row) => {
    if (ledgerFilter === 'ALL') return true
    const st = row.paymentState || row.verificationStatus
    if (ledgerFilter === 'BANK_VERIFIED') {
      return row.verificationStatus === 'BANK_VERIFIED' || st === 'CONFIRMED' || st === 'BANK_VERIFIED'
    }
    if (ledgerFilter === 'REJECTED') {
      return (
        row.verificationStatus === 'REJECTED' ||
        row.verificationStatus === 'DISPUTE_REQUESTED' ||
        st === 'REJECTED' ||
        st === 'DISPUTE_REQUESTED' ||
        st === 'DISPUTED'
      )
    }
    return st === ledgerFilter
  })

  if (!token) {
    return (
      <div className="panel-shell">
        <header className="panel-header">
          <div>
            <div className="panel-title">Pandey Ji Manager Panel</div>
            <div className="panel-sub">Merchant Operations & UTR Reconciliation</div>
          </div>
          <span className="pill pill-neutral">TIER 2</span>
        </header>

        <main ref={panelBodyRef} tabIndex={0} className="panel-body">
          <form className="card" style={{ maxWidth: 440, margin: '24px auto' }} onSubmit={handleLogin}>
            <div style={{ fontSize: 18, fontWeight: 800, marginBottom: 14 }}>Manager Sign In</div>
            <div className="field">
              <label className="field-label" htmlFor="mgr-merchant">Merchant ID</label>
              <input
                id="mgr-merchant"
                className="input"
                value={merchantId}
                onChange={(e) => setMerchantId(e.target.value)}
                placeholder="e.g. m_raipur_dev"
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="mgr-id">Manager ID</label>
              <input
                id="mgr-id"
                className="input"
                value={managerId}
                onChange={(e) => setManagerId(e.target.value)}
                placeholder="e.g. MGR-PANDEY"
                required
              />
            </div>
            <div className="field">
              <label className="field-label" htmlFor="mgr-pin">Manager PIN</label>
              <input
                id="mgr-pin"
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

            {error && (
              <div className="banner banner-danger">
                <span>{error}</span>
              </div>
            )}

            <button type="submit" className="btn btn-primary" disabled={busy || pin.length < 4}>
              {busy ? 'Signing In...' : 'Sign In to Manager Panel'}
            </button>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ width: '100%', marginTop: 10 }}
              onClick={() => setShowEndpoint((v) => !v)}
            >
              {showEndpoint ? 'Hide API Endpoint' : 'Configure API Endpoint'}
            </button>

            {showEndpoint && (
              <div style={{ marginTop: 10 }}>
                <input
                  className="input"
                  value={endpointInput}
                  onChange={(e) => setEndpointInput(e.target.value)}
                  placeholder="http://127.0.0.1:3099"
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ width: '100%', marginTop: 6 }}
                  onClick={() => {
                    const clean = endpointInput.trim()
                    setApiBaseUrl(clean)
                    localStorage.setItem(KEYS.baseUrl, clean)
                    showToast('API Endpoint saved')
                  }}
                >
                  Save Endpoint
                </button>
              </div>
            )}
          </form>
        </main>
        {toast && <div className="toast">{toast}</div>}
      </div>
    )
  }

  const kpis = overview?.kpis || {}
  const pool = overview?.poolSummary || {}
  const isPaused = Boolean(overview?.merchant?.killSwitchPaused)

  return (
    <div className="panel-shell">
      <header className="panel-header">
        <div>
          <div className="panel-title">
            {overview?.merchant?.managerName || 'Pandey Ji'} · Manager Panel
          </div>
          <div className="panel-sub">
            {overview?.merchant?.legalName || overview?.merchant?.merchantId}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setAgentOpen(true)}
          >
            Ask Your Agent
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={refreshAll} disabled={busy}>
            {busy ? 'Syncing...' : 'Refresh'}
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleLogout}>
            Sign Out
          </button>
        </div>
      </header>

      <div className="panel-tabs">
        {[
          { id: 'overview', label: 'Overview' },
          { id: 'utr', label: `UTR Queue (${(kpis.pendingUtrCount || 0) + (kpis.lateReviewCount || 0)})` },
          { id: 'pool', label: `Pool (${pool.total || 0})` },
          { id: 'team', label: `Team & Devices (${kpis.pendingDevices || 0} pending)` }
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

        {tab === 'overview' && (
          <div>
            <div className="card" style={{ marginBottom: 12 }}>
              <div className="row-between" style={{ gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>Self-Serve Payin Link (Gateway URL)</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', wordBreak: 'break-all', marginTop: 2 }}>
                    {`${resolvePublicOrigin(apiBaseUrl)}/pay.html?merchant=${encodeURIComponent(
                      overview?.merchant?.merchantId || savedCreds.merchantId || ''
                    )}`}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() =>
                    copyText(
                      `${resolvePublicOrigin(apiBaseUrl)}/pay.html?merchant=${encodeURIComponent(
                        overview?.merchant?.merchantId || savedCreds.merchantId || ''
                      )}`,
                      'Gateway Payin Link copied!'
                    )
                  }
                >
                  Copy Link
                </button>
              </div>
            </div>

            {(overview?.sweepOutAlerts || []).length > 0 && (
              <div
                className="card"
                style={{
                  borderColor: 'var(--danger, #c62828)',
                  background: 'rgba(198, 40, 40, 0.08)'
                }}
              >
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--danger, #c62828)' }}>
                      Sweep-Out Now Alert ({overview.sweepOutAlerts.length})
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                      Accounts at 80%+ or rotated at 100% — empty balance to protect funds.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setTab('pool')}
                  >
                    Open Pool
                  </button>
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {overview.sweepOutAlerts.map((al) => (
                    <div
                      key={al.accountId}
                      className="row-between"
                      style={{
                        padding: '8px 10px',
                        borderRadius: 10,
                        background: 'var(--card, #fff)',
                        border: '1px solid var(--border, #e5e7eb)',
                        gap: 8
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>
                          {accountLabel(al)}{' '}
                          <span className={al.healthStatus === 'BLOCKED_100' ? 'pill pill-danger' : 'pill pill-warn'}>
                            {al.healthStatus === 'BLOCKED_100'
                              ? '100% ROTATED'
                              : al.sweepOutReason === 'SWEEP_THRESHOLD_20K_REACHED'
                                ? '₹20K+ SWEEP DUE'
                                : '80%+ WARN'}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          {al.bankName || 'Bank'} · {al.dailyPct}% used · Withdraw{' '}
                          <strong>{formatInr(al.unsweptMinor)}</strong>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={() => handleMarkSwept(al)}
                      >
                        Mark Swept
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {overview?.rotationAlerts?.length > 0 && (
              <div
                className="card"
                style={{
                  borderColor: 'rgba(198, 40, 40, 0.35)',
                  background: 'rgba(198, 40, 40, 0.06)'
                }}
              >
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <div>
                    <div style={{ fontSize: 15, fontWeight: 800, color: '#991b1b' }}>
                      UPI Limit Hit & Auto-Rotation Alerts ({overview.rotationAlerts.length})
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                      Daily limit / txn limit hit — traffic automatically switched to next healthy UPI.
                    </div>
                  </div>
                </div>
                <div style={{ display: 'grid', gap: 8 }}>
                  {overview.rotationAlerts.map((rot) => (
                    <div
                      key={rot.accountId}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 10,
                        background: 'var(--card, #fff)',
                        border: '1px solid var(--border, #e5e7eb)'
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 13 }}>
                        {accountLabel(rot)}{' '}
                        <span className="pill pill-danger">
                          {rot.reason === 'TX_COUNT_LIMIT_HIT' ? 'TX LIMIT HIT' : 'DAILY LIMIT HIT'}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                        {rot.message}
                      </div>
                      {rot.rotatedToUpiId && (
                        <div style={{ fontSize: 12, color: '#15803d', fontWeight: 700, marginTop: 2 }}>
                          Active Now: {rot.rotatedToUpiId}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="card">
              <div className="row-between" style={{ marginBottom: 10 }}>
                <div>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>Platform Fees (4%)</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    Verified collection volume & payable platform fee summary
                  </div>
                </div>
                <span className="pill pill-sage">4% FLAT</span>
              </div>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-label">Total Verified Volume</div>
                  <div className="kpi-value">
                    {formatInr(overview?.platformFees?.totalVerifiedVolumeMinor ?? kpis.totalVerifiedVolumeMinor ?? 0)}
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Payable Platform Fees (4%)</div>
                  <div className="kpi-value">
                    {formatInr(overview?.platformFees?.totalPayableFeeMinor ?? 0)}
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Today Verified</div>
                  <div className="kpi-value">
                    {formatInr(overview?.platformFees?.todayVerifiedVolumeMinor ?? kpis.todayVerifiedMinor ?? 0)}
                  </div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Today Platform Fee (4%)</div>
                  <div className="kpi-value">
                    {formatInr(overview?.platformFees?.todayPayableFeeMinor ?? 0)}
                  </div>
                </div>
              </div>
            </div>

            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-label">Today Verified</div>
                <div className="kpi-value">{formatInr(kpis.todayVerifiedMinor)}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Pending UTRs</div>
                <div className="kpi-value">{(kpis.pendingUtrCount || 0) + (kpis.lateReviewCount || 0)}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Active QR Sessions</div>
                <div className="kpi-value">{kpis.activeSessionCount || 0}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Active Operators</div>
                <div className="kpi-value">
                  {kpis.activeOperators || 0}/{kpis.totalOperators || 0}
                </div>
              </div>
            </div>

            <div className="card">
              <div className="row-between">
                <div>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>Merchant Operations Switch</div>
                  <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 2 }}>
                    {overview?.merchant?.serviceHold
                      ? 'Paused for System Maintenance.'
                      : isPaused
                        ? 'All operator QR generation is currently paused.'
                        : 'Operators can generate dynamic QRs and submit UTRs.'}
                  </div>
                </div>
                <button
                  type="button"
                  className={isPaused ? 'btn btn-primary btn-sm' : 'btn btn-danger btn-sm'}
                  onClick={handleToggleKillSwitch}
                  disabled={busy || Boolean(overview?.merchant?.serviceHold)}
                >
                  {overview?.merchant?.serviceHold
                    ? 'System Maintenance'
                    : isPaused
                      ? 'Resume Operations'
                      : 'Pause Merchant'}
                </button>
              </div>
            </div>

            <div className="card">
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>UPI Pool Health Summary</div>
              <div className="kpi-grid">
                <div className="kpi-card">
                  <div className="kpi-label">Active Accounts</div>
                  <div className="kpi-value">{pool.active || 0}</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Warning (80%+)</div>
                  <div className="kpi-value">{pool.warning80 || 0}</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Blocked (100%)</div>
                  <div className="kpi-value">{pool.blocked100 || 0}</div>
                </div>
                <div className="kpi-card">
                  <div className="kpi-label">Quarantined</div>
                  <div className="kpi-value">{pool.quarantined || 0}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'utr' && (
          <div>
            <div className="h-scroll">
              {['ALL', 'UTR_SUBMITTED', 'LATE_PAYMENT_REVIEW', 'BANK_VERIFIED', 'REJECTED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`chip ${ledgerFilter === st ? 'active' : ''}`}
                  onClick={() => setLedgerFilter(st)}
                >
                  {st.replace(/_/g, ' ')}
                </button>
              ))}
            </div>

            <div className="field">
              <input
                className="input"
                value={reconcileNote}
                onChange={(e) => setReconcileNote(e.target.value)}
                placeholder="Optional reconciliation note (applied to next action)"
              />
            </div>

            {filteredLedger.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', color: 'var(--muted)' }}>
                No ledger entries in this view.
              </div>
            ) : (
              filteredLedger.map((row) => {
                const state = row.paymentState || row.verificationStatus
                const isVerified = row.verificationStatus === 'BANK_VERIFIED' || state === 'CONFIRMED' || state === 'BANK_VERIFIED'
                const isRejected =
                  row.verificationStatus === 'REJECTED' ||
                  row.verificationStatus === 'DISPUTE_REQUESTED' ||
                  state === 'REJECTED' ||
                  state === 'DISPUTE_REQUESTED' ||
                  state === 'DISPUTED'
                const canReconcile = state === 'UTR_SUBMITTED' || state === 'LATE_PAYMENT_REVIEW'
                return (
                  <div key={row.ledgerId} className="card">
                    <div className="row-between" style={{ marginBottom: 6 }}>
                      <div style={{ fontSize: 18, fontWeight: 800 }}>{formatInr(row.amountMinor)}</div>
                      <span
                        className={
                          isVerified
                            ? 'pill pill-sage'
                            : isRejected
                              ? 'pill pill-danger'
                              : 'pill pill-warn'
                        }
                      >
                        {state}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)', display: 'grid', gap: 3 }}>
                      <div>
                        Operator: <strong>{row.operatorId}</strong> · Ref: <strong>{row.payerRef || '—'}</strong>
                      </div>
                      <div className="mono">
                        UTR: {row.utr || '—'} · Flow: {row.flowId}
                      </div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: '#0f766e' }}>
                        Platform Fee (4%):{' '}
                        {formatInr(
                          row.platformFeeMinor ??
                            Math.round((Number(row.amountMinor || 0) * 400) / 10000)
                        )}
                      </div>
                      {row.proofMeta && (
                        <div style={{ fontSize: 11, color: '#15803d', fontWeight: 600 }}>
                          {row.proofMeta.utrExtracted ? 'OCR Auto-Read' : 'Manual UTR'}
                          {row.proofMeta.checks?.amountMatch === true ? ' · Amount Match' : ''}
                          {row.proofMeta.checks?.amountMatch === false ? ' · Amount Mismatch' : ''}
                          {row.proofMeta.checks?.vpaMatch === true ? ' · VPA Match' : ''}
                          {row.proofMeta.checks?.vpaMatch === false ? ' · VPA Mismatch' : ''}
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                      {row.proofImage && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setPreviewProofRow(row)}
                        >
                          View Screenshot
                        </button>
                      )}
                      {canReconcile && (
                        <>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={busy}
                            onClick={() => handleReconcile(row, 'BANK_VERIFIED')}
                          >
                            Verify Credit
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={busy}
                            onClick={() => handleReconcile(row, 'REJECTED')}
                          >
                            Reject
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>
        )}

        {tab === 'pool' && (
          <div>
            <form className="card" onSubmit={(e) => handleSimulateRoute(e)} style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 4 }}>
                Auto-Rotater Live Tester
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
                Test any deposit amount to see which UPI account the Auto-Rotater selects (without using daily limits).
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                {[1500, 4000, 8000, 15000, 35000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    className={`chip ${Number(simAmountInr) === amt ? 'active' : ''}`}
                    onClick={() => handleSimulateRoute(null, amt)}
                  >
                    ₹{amt.toLocaleString('en-IN')}
                  </button>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end' }}>
                <div>
                  <label className="field-label">Test Amount (₹)</label>
                  <input
                    className="input"
                    type="number"
                    min="1"
                    value={simAmountInr}
                    onChange={(e) => setSimAmountInr(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Payer Ref (Optional)</label>
                  <input
                    className="input"
                    value={simPayerRef}
                    onChange={(e) => setSimPayerRef(e.target.value)}
                    placeholder="TEST_CLIENT"
                  />
                </div>
                <button type="submit" className="btn btn-primary btn-sm" disabled={simBusy}>
                  {simBusy ? 'Testing...' : 'Test Route'}
                </button>
              </div>
              {simResult && (
                <div
                  style={{
                    marginTop: 10,
                    padding: 10,
                    borderRadius: 8,
                    fontSize: 12,
                    background: simResult.matched ? 'rgba(21, 128, 61, 0.08)' : 'rgba(198, 40, 40, 0.08)',
                    border: `1px solid ${simResult.matched ? '#15803d' : '#c62828'}`
                  }}
                >
                  {simResult.matched ? (
                    <>
                      <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 4 }}>
                        Selected Account: {accountLabel(simResult.selectedAccount)} ({simResult.selectedAccount?.payeeName})
                      </div>
                      <div>{simResult.reason}</div>
                      <div style={{ marginTop: 4, color: 'var(--muted)' }}>
                        Remaining Today: <strong>{formatInr(simResult.selectedAccount?.remainingDailyMinor)}</strong> ·
                        Remaining Txns: <strong>{simResult.selectedAccount?.remainingTxCount}</strong>
                      </div>
                    </>
                  ) : (
                    <div style={{ color: '#c62828', fontWeight: 700 }}>
                      No active UPI matched for ₹{Number(simAmountInr || 0).toLocaleString('en-IN')} ({simResult.error}).
                    </div>
                  )}
                </div>
              )}
            </form>

            {accounts.map((acc) => {
              const evalInfo = acc.liveEvaluation || {}
              const health = evalInfo.healthStatus || evalInfo.effectiveHealthStatus || acc.healthStatus
              const used = Number(evalInfo.dailyUsedMinor ?? acc.dailyUsedMinor ?? 0)
              const limit = Number(acc.dailyLimitMinor || 5000000)
              const pct = Math.min(100, Math.round((used / limit) * 100))
              const vpaTier = acc.vpaTier || 'ALL'
              return (
                <div key={acc.accountId} className="card">
                  <div className="row-between" style={{ marginBottom: 6 }}>
                    <div>
                      <div style={{ fontWeight: 800 }}>
                        {acc.upiId || `Bank-Only · ${acc.bankName || 'Bank'}`}{' '}
                        <span
                          className={
                            vpaTier === 'CLEAN'
                              ? 'pill pill-sage'
                              : vpaTier === 'TRIAL'
                                ? 'pill pill-warn'
                                : 'pill'
                          }
                          style={{ marginLeft: 4 }}
                        >
                          {vpaTier}
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {acc.payeeName} · {acc.bankName || 'Bank'}
                        {acc.accountNumber ? ` · A/C ${acc.accountNumber}` : ''}
                        {acc.ifscCode ? ` (${acc.ifscCode})` : ''}
                      </div>
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--primary, #2563eb)', marginTop: 2 }}>
                        Slab: {formatInr(acc.minTxAmountMinor || 0)} – {formatInr(acc.maxTxAmountMinor || 10000000)}
                      </div>
                    </div>
                    <span
                      className={
                        health === 'ACTIVE'
                          ? 'pill pill-sage'
                          : health === 'WARNING_80'
                            ? 'pill pill-warn'
                            : 'pill pill-danger'
                      }
                    >
                      {health}
                    </span>
                  </div>
                  {evalInfo.sweepOutRecommended && (
                    <div
                      className="row-between"
                      style={{
                        marginBottom: 8,
                        padding: '6px 10px',
                        borderRadius: 8,
                        background: 'rgba(198, 40, 40, 0.08)',
                        border: '1px solid var(--danger, #c62828)',
                        fontSize: 12
                      }}
                    >
                      <span style={{ fontWeight: 700, color: 'var(--danger, #c62828)' }}>
                        Sweep-Out Now · Unswept {formatInr(evalInfo.unsweptMinor)}
                      </span>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={busy}
                        onClick={() => handleMarkSwept(acc)}
                      >
                        Mark Swept
                      </button>
                    </div>
                  )}
                  <div className="row-between" style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 4 }}>
                    <span>
                      Daily: {formatInr(used)} / {formatInr(limit)} ({pct}%)
                    </span>
                    <span>
                      Txns: {evalInfo.txCountToday ?? acc.txCountToday ?? 0}/{acc.txCountLimit}
                    </span>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                  {acc.lastSweptAt && (
                    <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                      Last swept: {new Date(acc.lastSweptAt).toLocaleString('en-IN')}
                    </div>
                  )}
                  <div className="row-between" style={{ marginTop: 10, gap: 8 }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {health !== 'QUARANTINED_I4C' && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busy}
                          onClick={() => handleToggleAccount(acc)}
                        >
                          {acc.healthStatus === 'PAUSED' ? 'Resume' : 'Pause'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy}
                        onClick={() =>
                          editingAccId === acc.accountId ? setEditingAccId('') : openEditAccount(acc)
                        }
                      >
                        {editingAccId === acc.accountId ? 'Close' : 'Edit Slab'}
                      </button>
                      {health !== 'QUARANTINED_I4C' && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={busy}
                          onClick={() => handleDeleteAccount(acc)}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                    <select
                      className="input"
                      style={{ width: 'auto', minWidth: 140, padding: '6px 10px', fontSize: 12 }}
                      value={vpaTier}
                      disabled={busy}
                      onChange={(e) => handleSetAccountTier(acc, e.target.value)}
                      aria-label={`VPA tier for ${acc.upiId}`}
                    >
                      <option value="ALL">Tier: ALL (Any)</option>
                      <option value="TRIAL">Tier: TRIAL (New)</option>
                      <option value="CLEAN">Tier: CLEAN (Verified)</option>
                    </select>
                  </div>
                  {editingAccId === acc.accountId && (
                    <div
                      style={{
                        marginTop: 10,
                        paddingTop: 10,
                        borderTop: '1px solid var(--border, #e5e7eb)',
                        display: 'grid',
                        gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                        gap: 8
                      }}
                    >
                      <div>
                        <label className="field-label">Bank Name</label>
                        <input
                          className="input"
                          value={editAccBank}
                          onChange={(e) => setEditAccBank(e.target.value)}
                          placeholder="e.g. HDFC Bank"
                        />
                      </div>
                      <div>
                        <label className="field-label">Bank A/C Number</label>
                        <input
                          className="input"
                          value={editAccNum}
                          onChange={(e) => setEditAccNum(e.target.value)}
                          placeholder="Account Number"
                        />
                      </div>
                      <div style={{ gridColumn: '1 / -1' }}>
                        <label className="field-label">IFSC Code</label>
                        <input
                          className="input"
                          value={editAccIfsc}
                          onChange={(e) => setEditAccIfsc(e.target.value)}
                          placeholder="e.g. HDFC0001234"
                        />
                      </div>
                      <div>
                        <label className="field-label">Min Amount (₹)</label>
                        <input
                          className="input"
                          type="number"
                          value={editAccMinInr}
                          onChange={(e) => setEditAccMinInr(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="field-label">Max Amount (₹)</label>
                        <input
                          className="input"
                          type="number"
                          value={editAccMaxInr}
                          onChange={(e) => setEditAccMaxInr(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="field-label">Daily Limit (₹)</label>
                        <input
                          className="input"
                          type="number"
                          value={editAccDailyInr}
                          onChange={(e) => setEditAccDailyInr(e.target.value)}
                        />
                      </div>
                      <div>
                        <label className="field-label">Max Tx Count</label>
                        <input
                          className="input"
                          type="number"
                          value={editAccTxLimit}
                          onChange={(e) => setEditAccTxLimit(e.target.value)}
                        />
                      </div>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        style={{ gridColumn: '1 / -1' }}
                        disabled={busy}
                        onClick={() => handleSaveAccountSlab(acc.accountId)}
                      >
                        Save Slab & Limits
                      </button>
                    </div>
                  )}
                </div>
              )
            })}

            <form className="card" onSubmit={handleCreateAccount} style={{ marginTop: 14 }}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>
                + Add UPI / Bank Account & Amount Slab
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
                <div>
                  <label className="field-label">UPI ID (Optional if Bank-Only)</label>
                  <input
                    className="input"
                    placeholder="e.g. merchant@okaxis (leave blank for Bank-Only)"
                    value={newAccUpi}
                    onChange={(e) => setNewAccUpi(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Payee / Display Name *</label>
                  <input
                    className="input"
                    placeholder="e.g. Raja Traders"
                    value={newAccPayee}
                    onChange={(e) => setNewAccPayee(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label className="field-label">Bank Name</label>
                  <input
                    className="input"
                    placeholder="e.g. HDFC Bank"
                    value={newAccBank}
                    onChange={(e) => setNewAccBank(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Bank A/C No (Optional)</label>
                  <input
                    className="input"
                    placeholder="Account number"
                    value={newAccNum}
                    onChange={(e) => setNewAccNum(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">IFSC Code (Optional)</label>
                  <input
                    className="input"
                    placeholder="e.g. HDFC0001234"
                    value={newAccIfsc}
                    onChange={(e) => setNewAccIfsc(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">VPA Tier</label>
                  <select className="input" value={newAccTier} onChange={(e) => setNewAccTier(e.target.value)}>
                    <option value="ALL">ALL (Any Customer)</option>
                    <option value="TRIAL">TRIAL (New Only)</option>
                    <option value="CLEAN">CLEAN (Verified Only)</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Slab Min (₹)</label>
                  <input
                    className="input"
                    type="number"
                    value={newAccMinInr}
                    onChange={(e) => setNewAccMinInr(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Slab Max (₹)</label>
                  <input
                    className="input"
                    type="number"
                    value={newAccMaxInr}
                    onChange={(e) => setNewAccMaxInr(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Daily Limit (₹)</label>
                  <input
                    className="input"
                    type="number"
                    value={newAccDailyInr}
                    onChange={(e) => setNewAccDailyInr(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">Max Tx Count / Day</label>
                  <input
                    className="input"
                    type="number"
                    value={newAccTxLimit}
                    onChange={(e) => setNewAccTxLimit(e.target.value)}
                  />
                </div>
              </div>
              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: 12 }}
                disabled={busy}
              >
                Add UPI / Bank to Pool
              </button>
            </form>
          </div>
        )}

        {tab === 'team' && (
          <div>
            <div className="card">
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>
                Multi-Operator Onboarding (Single APK)
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 10 }}>
                Share one single APK / Web Terminal link with all Team Leads & Operators. Each operator signs in with their unique Operator ID + PIN and binds their own device.
              </div>
              <div
                className="mono"
                style={{
                  fontSize: 11,
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--surface-alt)',
                  wordBreak: 'break-all',
                  marginBottom: 8
                }}
              >
                {overview?.merchant?.operatorAppDownloadUrl ||
                  `${resolvePublicOrigin(apiBaseUrl)}/operator.html`}
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  copyText(
                    overview?.merchant?.operatorAppDownloadUrl ||
                      `${resolvePublicOrigin(apiBaseUrl)}/operator.html`,
                    'Onboarding Link'
                  )
                }
              >
                Copy App / Web Link
              </button>
            </div>

            <div className="card">
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>
                Team Leads / Main Aadmi ({teamLeads.length})
              </div>
              {teamLeads.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 10 }}>
                  No Team Leads configured yet. Add 2-3 Main Aadmi to organize operators.
                </div>
              ) : (
                teamLeads.map((tl) => {
                  const opCount = operators.filter((o) => o.teamLeadId === tl.teamLeadId).length
                  return (
                    <div
                      key={tl.teamLeadId}
                      style={{
                        padding: '10px 0',
                        borderBottom: '1px solid var(--border)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 10
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700 }}>
                          {tl.name} <span className="mono" style={{ fontSize: 11 }}>({tl.teamLeadId})</span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          WA: {tl.whatsappNumber || tl.phone || '—'} · Operators: {opCount} · {tl.status}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={busy}
                        onClick={() => handleToggleTeamLead(tl)}
                      >
                        {tl.status === 'ACTIVE' ? 'Pause' : 'Activate'}
                      </button>
                    </div>
                  )
                })
              )}

              <form onSubmit={handleCreateTeamLead} style={{ marginTop: 12, display: 'grid', gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Add Team Lead</div>
                <input
                  className="input"
                  value={newTlName}
                  onChange={(e) => setNewTlName(e.target.value)}
                  placeholder="Team Lead Name (e.g. Sharma Ji)"
                  required
                />
                <input
                  className="input mono"
                  value={newTlWhatsapp}
                  onChange={(e) => setNewTlWhatsapp(e.target.value)}
                  placeholder="WhatsApp Number (e.g. 919800000001)"
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !newTlName.trim()}>
                  Add Team Lead
                </button>
              </form>
            </div>

            <div className="card">
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>
                Device Approvals ({devices.length})
              </div>
              {devices.length === 0 ? (
                <div style={{ fontSize: 13, color: 'var(--muted)' }}>No devices registered yet.</div>
              ) : (
                devices.map((dev) => (
                  <div
                    key={dev.deviceId}
                    style={{
                      padding: '10px 0',
                      borderBottom: '1px solid var(--border)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10
                    }}
                  >
                    <div>
                      <div className="mono" style={{ fontSize: 12, fontWeight: 700 }}>{dev.deviceId}</div>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        Operator: {dev.operatorId} · {dev.bindStatus}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {dev.bindStatus === 'PENDING_APPROVAL' && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busy}
                          onClick={() => handleDeviceAction(dev.deviceId, 'BIND')}
                        >
                          Approve
                        </button>
                      )}
                      {dev.bindStatus === 'REVOKED' && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busy}
                          onClick={() => handleDeviceAction(dev.deviceId, 'APPROVE')}
                        >
                          Re-Approve
                        </button>
                      )}
                      {dev.bindStatus !== 'REVOKED' && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={busy}
                          onClick={() => handleDeviceAction(dev.deviceId, 'REVOKE')}
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="card">
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>
                Operators ({operators.length})
              </div>
              {operators.map((op) => {
                const tl = teamLeads.find((t) => t.teamLeadId === op.teamLeadId)
                const isEditing = editingOpId === op.operatorId
                const appLink =
                  overview?.merchant?.operatorAppDownloadUrl ||
                  `${resolvePublicOrigin(apiBaseUrl)}/operator.html`
                const inviteText = `Operator Login Details\nApp Link: ${appLink}\nMerchant ID: ${overview?.merchant?.merchantId || savedCreds.merchantId}\nOperator ID: ${op.operatorId}${tl ? `\nTeam Lead: ${tl.name}` : ''}${op.boundWhatsappNumber ? `\nBound WhatsApp: ${op.boundWhatsappNumber}` : ''}`

                return (
                  <div
                    key={op.operatorId}
                    style={{
                      padding: '10px 0',
                      borderBottom: '1px solid var(--border)'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <div>
                        <div style={{ fontWeight: 700 }}>
                          {op.name} <span className="mono" style={{ fontSize: 12 }}>({op.operatorId})</span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          Status: {op.status} · Lead: {tl ? tl.name : op.teamLeadId || 'Unassigned'} · WA:{' '}
                          <span className="mono">{op.boundWhatsappNumber || 'Not Bound'}</span>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => copyText(inviteText, `Invite (${op.operatorId})`)}
                        >
                          Copy Invite
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            if (isEditing) {
                              setEditingOpId('')
                            } else {
                              setEditingOpId(op.operatorId)
                              setEditOpTeamLeadId(op.teamLeadId || '')
                              setEditOpWa(op.boundWhatsappNumber || '')
                            }
                          }}
                        >
                          {isEditing ? 'Cancel' : 'Assign'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busy}
                          onClick={() => handleToggleOperator(op)}
                        >
                          {op.status === 'ACTIVE' ? 'Pause' : 'Activate'}
                        </button>
                      </div>
                    </div>

                    {isEditing && (
                      <div style={{ marginTop: 10, padding: 10, borderRadius: 10, background: 'var(--surface-alt)', display: 'grid', gap: 8 }}>
                        <select
                          className="select"
                          value={editOpTeamLeadId}
                          onChange={(e) => setEditOpTeamLeadId(e.target.value)}
                        >
                          <option value="">No Team Lead</option>
                          {teamLeads.map((t) => (
                            <option key={t.teamLeadId} value={t.teamLeadId}>
                              {t.name} ({t.teamLeadId})
                            </option>
                          ))}
                        </select>
                        <input
                          className="input mono"
                          value={editOpWa}
                          onChange={(e) => setEditOpWa(e.target.value)}
                          placeholder="Bound WhatsApp Number (e.g. 919811111111)"
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busy}
                          onClick={() => handleSaveOperatorAssignment(op.operatorId)}
                        >
                          Save Assignment
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            <form className="card" onSubmit={handleCreateOperator}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>Add New Operator</div>
              <div className="field">
                <label className="field-label">Operator ID (optional)</label>
                <input
                  className="input"
                  value={newOpId}
                  onChange={(e) => setNewOpId(e.target.value)}
                  placeholder="e.g. OP-102"
                />
              </div>
              <div className="field">
                <label className="field-label">Operator Name</label>
                <input
                  className="input"
                  value={newOpName}
                  onChange={(e) => setNewOpName(e.target.value)}
                  placeholder="Full Name"
                  required
                />
              </div>
              <div className="field">
                <label className="field-label">Assign Team Lead (Main Aadmi)</label>
                <select
                  className="select"
                  value={newOpTeamLeadId}
                  onChange={(e) => setNewOpTeamLeadId(e.target.value)}
                >
                  <option value="">Unassigned (Direct)</option>
                  {teamLeads.map((tl) => (
                    <option key={tl.teamLeadId} value={tl.teamLeadId}>
                      {tl.name} ({tl.teamLeadId})
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label className="field-label">Bound WhatsApp Number</label>
                <input
                  className="input mono"
                  value={newOpWhatsapp}
                  onChange={(e) => setNewOpWhatsapp(e.target.value)}
                  placeholder="Official WA number (e.g. 919811111111)"
                />
              </div>
              <div className="field">
                <label className="field-label">Phone (optional)</label>
                <input
                  className="input"
                  value={newOpPhone}
                  onChange={(e) => setNewOpPhone(e.target.value)}
                  placeholder="10-digit mobile"
                />
              </div>
              <div className="field">
                <label className="field-label">4-8 Digit PIN</label>
                <input
                  className="input"
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={newOpPin}
                  onChange={(e) => setNewOpPin(e.target.value.replace(/\D/g, ''))}
                  placeholder="••••"
                  required
                />
              </div>
              <button type="submit" className="btn btn-primary" disabled={busy || newOpPin.length < 4}>
                Create Operator
              </button>
            </form>

            <div className="card">
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 10 }}>
                Saved Client Base Directory ({clients.length})
              </div>
              {clients.slice(0, 15).map((cli) => (
                <div
                  key={cli.clientId}
                  style={{ padding: '8px 0', borderBottom: '1px solid var(--border)', fontSize: 12 }}
                >
                  <div className="row-between">
                    <strong>{cli.clientName}</strong>
                    <span className="mono">{cli.whatsappNumber}</span>
                  </div>
                  <div style={{ color: 'var(--muted)' }}>
                    Ref: {cli.payerRef || '—'} · Lead: {cli.teamLeadId || 'All'} · Op: {cli.operatorId || 'Shared'}
                  </div>
                </div>
              ))}
              <form onSubmit={handleCreateManagerClient} style={{ marginTop: 12, display: 'grid', gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 700 }}>Add Client to Team Base</div>
                <input
                  className="input"
                  value={newCliName}
                  onChange={(e) => setNewCliName(e.target.value)}
                  placeholder="Client Name"
                  required
                />
                <input
                  className="input mono"
                  value={newCliWa}
                  onChange={(e) => setNewCliWa(e.target.value)}
                  placeholder="WhatsApp Number (e.g. 919822223333)"
                  required
                />
                <select
                  className="select"
                  value={newCliTeamLeadId}
                  onChange={(e) => setNewCliTeamLeadId(e.target.value)}
                >
                  <option value="">Assign to Team Lead (optional)</option>
                  {teamLeads.map((tl) => (
                    <option key={tl.teamLeadId} value={tl.teamLeadId}>
                      {tl.name}
                    </option>
                  ))}
                </select>
                <button type="submit" className="btn btn-secondary btn-sm" disabled={busy || !newCliName.trim() || !newCliWa.trim()}>
                  Save Client
                </button>
              </form>
            </div>
          </div>
        )}
      </main>

      {previewProofRow && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.7)',
            zIndex: 60,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16
          }}
          onClick={() => setPreviewProofRow(null)}
        >
          <div
            className="card"
            style={{ maxWidth: 420, width: '100%', maxHeight: '85vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row-between" style={{ marginBottom: 10 }}>
              <div style={{ fontWeight: 800 }}>Payment Screenshot · UTR {previewProofRow.utr}</div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setPreviewProofRow(null)}
              >
                Close
              </button>
            </div>
            <img
              src={previewProofRow.proofImage}
              alt={`Proof for UTR ${previewProofRow.utr}`}
              style={{ width: '100%', borderRadius: 8, border: '1px solid var(--border)' }}
            />
          </div>
        </div>
      )}

      {agentOpen && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            zIndex: 60,
            display: 'flex',
            justifyContent: 'flex-end'
          }}
          onClick={() => setAgentOpen(false)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 420,
              height: '100%',
              background: 'var(--bg, #fff)',
              display: 'flex',
              flexDirection: 'column',
              padding: 'calc(env(safe-area-inset-top, 0px) + 16px) 16px max(28px, calc(env(safe-area-inset-bottom, 0px) + 20px))',
              boxSizing: 'border-box'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="row-between" style={{ marginBottom: 8, alignItems: 'flex-start' }}>
              <div style={{ minWidth: 0, flex: '1 1 auto' }}>
                <div style={{ fontWeight: 800, fontSize: 16 }}>Portal Assistant · User Manual</div>
                <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                  Har feature ka sabse aasan step-by-step guide
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-label="Copy entire chat"
                  disabled={!agentMessages.some((m) => String(m?.content ?? '').trim().length > 0)}
                  onClick={handleCopyAgentThread}
                >
                  {copiedThread ? 'Copied!' : 'Copy Chat'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleNewAgentChat}
                >
                  + New Chat
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowOldChats((s) => !s)}
                >
                  Old Chats ({agentThreads.length})
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setAgentOpen(false)}
                >
                  Close
                </button>
              </div>
            </div>

            {showOldChats && (
              <div
                style={{
                  marginBottom: 10,
                  padding: 8,
                  borderRadius: 10,
                  background: 'var(--surface-alt, #f1f5f9)',
                  maxHeight: 160,
                  overflowY: 'auto',
                  display: 'grid',
                  gap: 6
                }}
              >
                {agentThreads.map((t) => (
                  <div
                    key={t.id}
                    className="row-between"
                    style={{
                      padding: '6px 8px',
                      borderRadius: 6,
                      background: t.id === currentThread?.id ? 'rgba(31, 110, 88, 0.14)' : '#fff',
                      fontSize: 12
                    }}
                  >
                    <button
                      type="button"
                      style={{
                        background: 'none',
                        border: 'none',
                        textAlign: 'left',
                        cursor: 'pointer',
                        flex: 1,
                        fontWeight: t.id === currentThread?.id ? 700 : 500
                      }}
                      onClick={() => {
                        setActiveThreadId(t.id)
                        setShowOldChats(false)
                      }}
                    >
                      {t.title || 'New Chat'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      style={{ padding: '2px 6px', fontSize: 10 }}
                      onClick={() => handleDeleteAgentThread(t.id)}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10, maxHeight: 100, overflowY: 'auto' }}>
              {[
                'Yeh app kaise use karein?',
                'Site/Portal me Payin Link kaise lagayein?',
                'Naya UPI / Bank-Only add/edit kaise karein?',
                'Amount Slab & Auto-Rotater kaise kaam karta hai?',
                '₹20k–₹25k Sweep-Out alert & Mark Swept kya hai?',
                'UTR Queue, Screenshot OCR & Verify Credit kaise karein?',
                'Platform Fees (4%) kya hai?',
                'Pause / Resume Merchant switch kya hai?',
                'Operator, Team Lead & Device Approve kaise karein?',
                'Auto-Rotater Live Tester kaise chalayein?'
              ].map((q) => (
                <button
                  key={q}
                  type="button"
                  className="chip"
                  style={{ fontSize: 11 }}
                  disabled={agentBusy}
                  onClick={() => handleAskAgent(q)}
                >
                  {q}
                </button>
              ))}
            </div>

            <div
              ref={agentMessagesRef}
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                display: 'grid',
                gap: 8,
                alignContent: 'start',
                padding: '4px 0'
              }}
            >
              {agentMessages.map((msg, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    fontSize: 13,
                    whiteSpace: 'pre-wrap',
                    background: msg.role === 'user' ? 'var(--primary, #1f6e58)' : 'var(--surface-alt, #f1f5f9)',
                    color: msg.role === 'user' ? '#fff' : 'inherit',
                    justifySelf: msg.role === 'user' ? 'end' : 'start',
                    maxWidth: '90%',
                    userSelect: 'text',
                    WebkitUserSelect: 'text',
                    WebkitTouchCallout: 'default',
                    cursor: 'text'
                  }}
                >
                  {msg.content}
                  {Array.isArray(msg.suggestedActions) && msg.suggestedActions.length > 0 && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                      {msg.suggestedActions.map((act, aIdx) => (
                        <button
                          key={aIdx}
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            if (act.tab) setTab(act.tab)
                            setAgentOpen(false)
                          }}
                        >
                          {act.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {agentBusy && (
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>Thinking...</div>
              )}
              <div ref={agentMessagesEndRef} />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                handleAskAgent(null)
              }}
              style={{ display: 'flex', gap: 8, marginTop: 10 }}
            >
              <input
                className="input"
                placeholder="Ask a question..."
                value={agentInput}
                onChange={(e) => setAgentInput(e.target.value)}
                disabled={agentBusy}
              />
              <button type="submit" className="btn btn-primary btn-sm" disabled={agentBusy || !agentInput.trim()}>
                Send
              </button>
            </form>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
