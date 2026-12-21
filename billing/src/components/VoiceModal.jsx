import React, { useEffect, useRef, useState } from 'react'
import { db, applyStockOp, getStockQty, findStockItem, getActiveCompany, getCompanies, setActiveCompany, canonicalName, convertToItemUnit, bagWeightFor, saveVehicle, getVehicles, getCustomers, getItems, getInvoices, saveCustomer, getPayments, recordPayment, getOrders, getOrderTrips, getSuppliers, getSupplierList, getSupplierLedger, getActiveCompanySession, deleteInvoiceZeroGap } from '../db'
import { getBillingAuthHeaders } from '../lib/sync'
import { inrFull, calcBill } from '../lib/money'
import { transliterateDevanagari } from '../lib/pdf'
import { parseVoice, normalizeDevanagari } from '../lib/voice'
import { resolveProfile } from '../lib/domainProfiles'
import { ConversationManager } from '../lib/conversation'
import { getCustomerHistory, findCustomerByRef } from '../lib/customerContext'
import { executeCreateBill, executeBatchBills, previewUpdatedInvoice, executeUpdateInvoice } from '../lib/voiceExecutor'
import { planBatchInvoices, applyBatchEditCommand, recalculateBatchDraft } from '../lib/batchPlanner'
import { createOrderWithTrips } from '../db'
import { getLedger, getLastPayment, getTotalPaid, customerOutstanding } from '../lib/ledger'
import UpiQrModal from './UpiQrModal'
import { SpeechRecognition } from '@capacitor-community/speech-recognition'
import { speak, stopSpeaking, isTtsMuted, setTtsMuted, getTtsStatus } from '../lib/tts'
import { navigate } from '../App'
import { Icon } from './Icon'

const apiBase = (import.meta.env.VITE_API_BASE || '').replace(/\/$/, '')
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition
const native = typeof window.Capacitor !== 'undefined' && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()
const LISTEN_MAX_MS = 20000
const withTimeout = (promise, ms, label) => Promise.race([
  promise,
  new Promise((_, reject) => setTimeout(() => reject(new Error(label + ' timeout after ' + ms + 'ms')), ms))
])

export default function VoiceModal({ open, onClose, initialCustomer = null }) {
  const [listening, setListening] = useState(false)
  const [transcript, setTranscript] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [result, setResult] = useState(null)
  const [errMsg, setErrMsg] = useState('')
  const [confirmedBill, setConfirmedBill] = useState(null)
  const [confirmedInvoiceId, setConfirmedInvoiceId] = useState(null)
  const [customers, setCustomers] = useState([])
  const [stockResult, setStockResult] = useState(null)
  const [draftNote, setDraftNote] = useState('')
  const [company, setCompany] = useState(null)
  const [financeDraft, setFinanceDraft] = useState(null)
  const [upiOpen, setUpiOpen] = useState(false)
  const [upiAmount, setUpiAmount] = useState(0)
  const [inventoryDraft, setInventoryDraft] = useState(null)
  const [orderDraft, setOrderDraft] = useState(null)
  const [vehicleDraft, setVehicleDraft] = useState(null)
  const [batchDraft, setBatchDraft] = useState(null)
  const [batchResult, setBatchResult] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  const [deleteConfirmStep, setDeleteConfirmStep] = useState(0)
  const [refundPending, setRefundPending] = useState(null)
  const [editingBatchIdx, setEditingBatchIdx] = useState(null)
  const [needsBillType, setNeedsBillType] = useState(false)
  const [partyDetails, setPartyDetails] = useState(null)
  const [editingPreview, setEditingPreview] = useState(null)
  const [isOnlineState, setIsOnlineState] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine !== false)
  const [clickDiag, setClickDiag] = useState(false)
  const [muted, setMuted] = useState(() => isTtsMuted())
  const [voiceLang, setVoiceLang] = useState(() => {
    try { return localStorage.getItem('garuda_voice_lang') || 'hi-IN' } catch { return 'hi-IN' }
  })
  const [typedCmd, setTypedCmd] = useState('')
  const [ttsInfo, setTtsInfo] = useState(() => getTtsStatus())

  const mediaRef = useRef(null)
  const recRef = useRef(null)
  const chunksRef = useRef([])
  const streamRef = useRef(null)
  const listenTimerRef = useRef(null)
  const transcriptRef = useRef('')
  const lastHandledTranscriptRef = useRef('')
  const sttStateRef = useRef('IDLE') // IDLE | STARTING | LISTENING | STOPPING | ERROR
  const inventoryExecutedRef = useRef(false)

  const conversation = useRef(new ConversationManager())
  const convoIdRef = useRef(null)
  const executingRef = useRef(false)
  const autoListenRef = useRef(false)
  const langRef = useRef(voiceLang)
  const restartTimerRef = useRef(null)
  const companyRef = useRef(null)
  const manualStopRef = useRef(false)
  const inputFromTextRef = useRef(false)
  const editingInvoiceRef = useRef(null)

  const say = async (msg, listenAfter = false) => {
    autoListenRef.current = Boolean(listenAfter && !inputFromTextRef.current)
    await speak(msg, { apiBase, lang: langRef.current })
    setTtsInfo(getTtsStatus())
  }

  useEffect(() => { langRef.current = voiceLang }, [voiceLang])

  useEffect(() => {
    const onUp = () => setIsOnlineState(true)
    const onDown = () => setIsOnlineState(false)
    window.addEventListener('online', onUp)
    window.addEventListener('offline', onDown)
    return () => { window.removeEventListener('online', onUp); window.removeEventListener('offline', onDown) }
  }, [])

  useEffect(() => {
    if (!open) return
    const onBack = (e) => { stopSpeaking(); onClose(); e.preventDefault() }
    window.addEventListener('garuda:back', onBack)
    return () => { window.removeEventListener('garuda:back', onBack); stopSpeaking() }
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    setTranscript(''); setResult(null); setMessage(''); setConfirmedBill(null); setConfirmedInvoiceId(null); setErrMsg(''); setStockResult(null); setDraftNote(''); setFinanceDraft(null); setUpiOpen(false); setInventoryDraft(null); setOrderDraft(null); setBatchDraft(null); setBatchResult(null); setDeleteTarget(null); setEditingBatchIdx(null); setNeedsBillType(false); setPartyDetails(null); setEditingPreview(null); inventoryExecutedRef.current = false; editingInvoiceRef.current = null; lastHandledTranscriptRef.current = ''
    ;(async () => {
      const comp = await getActiveCompany()
      companyRef.current = comp
      setCompany(comp)

      // Phase V2 Session Recovery & UI Restoration
      const dbSess = comp?.id ? await getActiveCompanySession(comp.id) : null
      if (dbSess && dbSess.id) {
        convoIdRef.current = dbSess.id
        await conversation.current.restoreSessionFromDb(dbSess.id, comp.id)
        const activeConvo = conversation.current.get(dbSess.id)
        if (activeConvo && (activeConvo.customer || (activeConvo.items && activeConvo.items.length) || activeConvo.billType)) {
          const rDraft = {
            intent: 'create_bill',
            customer: activeConvo.customer || { name: '' },
            items: (activeConvo.items || []).map((it) => ({ name: it.name, qty: Number(it.qty), unit: it.unit || 'bag', rate: Number(it.rate) || 0, hsn: it.hsn || '' })),
            transport: activeConvo.transport || {},
            billType: activeConvo.billType,
            customerGstin: activeConvo.gstin || '',
            missing: []
          }
          setResult(rDraft)
          setDraftNote(activeConvo.lastSummaryNote || 'Restored active bill draft from session.')
          if (activeConvo.lastAssistantMessage) setMessage(activeConvo.lastAssistantMessage)
          if (activeConvo.lastUserMessage) setTranscript(activeConvo.lastUserMessage)
        }
        if (activeConvo && activeConvo.order && !activeConvo.order.executed) {
          setOrderDraft(activeConvo.order)
          setDraftNote(activeConvo.lastSummaryNote || 'Restored active order draft from session.')
          if (activeConvo.lastAssistantMessage) setMessage(activeConvo.lastAssistantMessage)
          if (activeConvo.lastUserMessage) setTranscript(activeConvo.lastUserMessage)
        }
      } else {
        const id = conversation.current.newConversation()
        convoIdRef.current = id
        if (initialCustomer) conversation.current.seedCustomer(id, initialCustomer)
        if (comp?.id) await conversation.current.saveSessionToDb(id, comp.id)
        setMessage('Namaste ji! Main GARUDA hoon — aapka autonomous billing, inventory aur logistics manager. Bolkar ya type karke bill banayein, edit karein, ya poochhein: "Tum kya-kya kar sakte ho?"')
      }
    })()
  }, [open, initialCustomer])

  useEffect(() => {
    if (!company || !companyRef.current) return
    if (companyRef.current.id !== company.id) {
      companyRef.current = company
      conversation.current.endConversation(convoIdRef.current)
      const id = conversation.current.newConversation()
      convoIdRef.current = id
      setOrderDraft(null); setFinanceDraft(null); setInventoryDraft(null); setVehicleDraft(null); setBatchDraft(null); setBatchResult(null); setDeleteTarget(null); setEditingBatchIdx(null); setDraftNote(''); setResult(null)
      setMessage('Company switch ho gaya. Naya session start hua.')
    }
  }, [company?.id])

  useEffect(() => {
    return () => {
      try { streamRef.current && streamRef.current.getTracks().forEach((t) => t.stop()) } catch (e) {}
      try { if (mediaRef.current) mediaRef.current.stop() } catch (e) {}
      try {
        if (native && (sttStateRef.current === 'LISTENING' || sttStateRef.current === 'STARTING')) {
          sttStateRef.current = 'IDLE'
          withTimeout(SpeechRecognition.stop().catch(() => {}), 1000, 'unmount stop').catch(() => {})
        }
      } catch (e) {}
      if (listenTimerRef.current) clearTimeout(listenTimerRef.current)
      if (restartTimerRef.current) { clearTimeout(restartTimerRef.current); restartTimerRef.current = null }
    }
  }, [])

  const clearListenTimer = () => {
    if (listenTimerRef.current) { clearTimeout(listenTimerRef.current); listenTimerRef.current = null }
  }

  const stop = async () => {
    manualStopRef.current = true
    autoListenRef.current = false
    clearListenTimer()
    if (restartTimerRef.current) { clearTimeout(restartTimerRef.current); restartTimerRef.current = null }
    if (native && (sttStateRef.current === 'LISTENING' || sttStateRef.current === 'STARTING')) {
      sttStateRef.current = 'STOPPING'
      try { await withTimeout(SpeechRecognition.stop().catch(() => {}), 1000, 'manual stop') } catch (e) {}
    }
    sttStateRef.current = 'IDLE'
    try { if (mediaRef.current) mediaRef.current.stop() } catch (e) {}
    try { recRef.current && recRef.current.stop() } catch (e) {}
    setListening(false)
  }

  const transcribeUpload = async (blob) => {
    autoListenRef.current = false
    setBusy(true)
    setMessage('Samajh raha hoon…')
    try {
      if (!apiBase) {
        setMessage('Is browser mein voice supported nahi hai. Android app install karo ya Chrome use karo.')
        return
      }
      const fd = new FormData()
      fd.append('audio', blob, 'voice.webm')
      const authHeaders = await getBillingAuthHeaders()
      delete authHeaders['Content-Type']
      const res = await fetch(apiBase + '/api/billing/stt', { method: 'POST', headers: authHeaders, body: fd })
      const data = await res.json()
      const text = String((data && data.text) || '').trim()
      setTranscript(text)
      if (text) await handle(text)
      else setMessage('Kuch suna nahi. Fir bolo — jaise "Party ke naam 50 bag cement 390 ke bill bana do".')
    } catch (e) {
      setMessage('Voice server error: ' + (e && e.message ? e.message : e))
    } finally {
      setBusy(false)
    }
  }

  const startRecording = async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMessage('Mic access nahi mila (browser supports nahi karta).')
        return
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      streamRef.current = stream
      chunksRef.current = []
      const rec = new MediaRecorder(stream)
      mediaRef.current = rec
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunksRef.current.push(e.data) }
      rec.onstop = async () => {
        clearListenTimer()
        stream.getTracks().forEach((t) => t.stop())
        streamRef.current = null
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' })
        chunksRef.current = []
        if (blob.size > 0) await transcribeUpload(blob)
        setListening(false)
      }
      rec.onerror = () => { clearListenTimer(); setListening(false); setMessage('Recording error. Dobara try karo.') }
      setListening(true)
      rec.start()
      listenTimerRef.current = setTimeout(() => { try { rec.stop() } catch (e) {} }, LISTEN_MAX_MS)
    } catch (e) {
      setListening(false)
      setMessage('Mic permission nahi mili: ' + (e && e.message ? e.message : e))
    }
  }

  // One SpeechRecognition window. Preserves the logical conversation (draft) across windows and
  // auto-restarts when continuous-entry mode is active.
  const startRecognitionWindow = async (lang, isAutoRestart = false) => {
    let text = ''
    let hadError = false
    manualStopRef.current = false
    let partialListener = null
    let listeningListener = null
    sttStateRef.current = 'STARTING'
    try {
      partialListener = await SpeechRecognition.addListener('partialResults', (data) => {
        if (data && data.matches && data.matches[0]) {
          text = String(data.matches[0] || '').trim()
          transcriptRef.current = text
          setTranscript(text)
        }
      })
      listeningListener = await SpeechRecognition.addListener('listeningState', (st) => {
        if (st && st.status === 'started') sttStateRef.current = 'LISTENING'
      })
    } catch (e) { console.log('[VOICE_ERROR] addListener failed', e && e.message) }
    listenTimerRef.current = setTimeout(() => { console.log('[VOICE] timeout stop'); sttStateRef.current = 'STOPPING'; withTimeout(SpeechRecognition.stop().catch(() => {}), 1000, 'timeout stop').catch(() => {}) }, LISTEN_MAX_MS)
    try {
      console.log('[VOICE] SpeechRecognition.start')
      const r = await withTimeout(SpeechRecognition.start({ language: lang, maxResults: 5, partialResults: false }), 25000, 'start')
      clearListenTimer()
      sttStateRef.current = 'LISTENING'
      console.log('[VOICE_RESULT] ' + JSON.stringify(r))
      if (r && r.matches && r.matches[0]) text = String(r.matches[0] || '').trim()
      if (!text) text = String(transcriptRef.current || '').trim()
      console.log('[VOICE_RAW] ' + text)
    } catch (e) {
      clearListenTimer()
      console.log('[VOICE_ERROR] start failed ' + (e && e.message ? e.message : e))
      text = String(transcriptRef.current || '').trim()
      console.log('[VOICE_RAW] fallback text ' + text)
      const fallbackLang = lang === 'hi-IN' ? 'en-IN' : 'hi-IN'
      if (!text && !manualStopRef.current && !isAutoRestart) {
        try {
          console.log('[VOICE] fallback ' + fallbackLang)
          sttStateRef.current = 'STARTING'
          listenTimerRef.current = setTimeout(() => { sttStateRef.current = 'STOPPING'; withTimeout(SpeechRecognition.stop().catch(() => {}), 1000, 'fb timeout stop').catch(() => {}) }, LISTEN_MAX_MS)
          const r2 = await withTimeout(SpeechRecognition.start({ language: fallbackLang, maxResults: 5, partialResults: false }), 25000, 'start-fb')
          clearListenTimer()
          sttStateRef.current = 'LISTENING'
          console.log('[VOICE_RESULT] fallback ' + JSON.stringify(r2))
          if (r2 && r2.matches && r2.matches[0]) text = String(r2.matches[0] || '').trim()
          if (!text) text = String(transcriptRef.current || '').trim()
          console.log('[VOICE_RAW] fallback ' + text)
        } catch (e2) {
          clearListenTimer()
          sttStateRef.current = 'ERROR'
          hadError = true
          console.log('[VOICE_ERROR] fallback failed ' + (e2 && e2.message ? e2.message : e2))
          if (!text) setMessage('Awaaz saaf nahi aayi — mic ke paas bolkar dubara try karo, ya niche type karo.')
        }
      }
    }
    sttStateRef.current = 'STOPPING'
    try { if (partialListener) await withTimeout(partialListener.remove(), 500, 'cleanup partialListener') } catch (e) {}
    try { if (listeningListener) await withTimeout(listeningListener.remove(), 500, 'cleanup listeningListener') } catch (e) {}
    try { await withTimeout(SpeechRecognition.removeAllListeners(), 500, 'cleanup removeAllListeners') } catch (e) {}
    if (!text || hadError) {
      try { await withTimeout(SpeechRecognition.stop().catch(() => {}), 500, 'cleanup stop') } catch (e) {}
    }
    sttStateRef.current = 'IDLE'
    clearListenTimer()
    setListening(false)
    console.log('[VOICE_END] text=' + text)
    if (text) {
      setTranscript(text)
      await handle(text)
      // Continuous / multi-turn conversation: auto-restart mic immediately after TTS finishes
      if ((autoListenRef.current || conversation.current.isContinuous(convoIdRef.current)) && !executingRef.current) {
        clearTimeout(restartTimerRef.current)
        restartTimerRef.current = setTimeout(() => {
          if ((autoListenRef.current || conversation.current.isContinuous(convoIdRef.current)) && !executingRef.current) start(true)
        }, 120)
      }
    } else if (!hadError && !manualStopRef.current) {
      setMessage('Awaaz saaf nahi aayi — thoda tez aur saaf bolo, ya niche type karo.')
    }
  }

  const start = async (quick = false) => {
    if (!quick) stopSpeaking()
    console.log('[VOICE_CLICK] BOLO CLICKED')
    setClickDiag(true); setTimeout(() => setClickDiag(false), 1500)
    console.log('[VOICE_START] entered' + (quick ? ' (continuous restart)' : ''))
    console.log('[VOICE] session created, listening=' + listening + ' busy=' + busy)
    if (listening || busy) {
      console.log('[VOICE] already listening/busy — stopping previous session first')
      await stop()
      // small delay to let Android reset
      await new Promise((r) => setTimeout(r, 300))
    }
    if (quick) {
      setListening(true); setTranscript('')
      transcriptRef.current = ''
      await startRecognitionWindow(langRef.current)
      return
    }
    setErrMsg(''); setMessage(''); setStockResult(null); setFinanceDraft(null)
    // CLEANUP any stale session before starting — critical for consecutive commands, non-blocking
    console.log('[VOICE] cleanup start')
    if (native && sttStateRef.current !== 'IDLE') {
      sttStateRef.current = 'STOPPING'
      try { await withTimeout(SpeechRecognition.stop().catch(()=>{}), 1000, 'cleanup stop') } catch (e) { console.log('[VOICE] cleanup stop timeout/error', e && e.message) }
      sttStateRef.current = 'IDLE'
    }
    try { await withTimeout(SpeechRecognition.removeAllListeners().catch(()=>{}), 1000, 'cleanup listeners') } catch (e) { console.log('[VOICE] cleanup listeners timeout', e && e.message) }
    clearListenTimer()
    setListening(false)
    transcriptRef.current = ''
    setTranscript('')
    if (native) {
      try {
        console.log('[VOICE] permission check')
        let perm
        try {
          perm = await withTimeout(SpeechRecognition.requestPermissions(), 5000, 'permission')
          console.log('[VOICE_PERMISSION] result', JSON.stringify(perm))
        } catch (e) {
          console.log('[VOICE_ERROR] permission timeout/error', e && e.message)
          setMessage('Microphone permission timeout — App Settings se allow karo aur dobara try karo.')
          setListening(false); clearListenTimer()
          return
        }
        const granted = perm && (perm.speechRecognition === 'granted' || perm.speechRecognition === true)
        if (!granted) { setMessage('Mic permission nahi mili. App Settings se allow karo.'); console.log('[VOICE ERROR] permission denied'); setListening(false); clearListenTimer(); return }
        console.log('[VOICE] available check')
        let avail
        try {
          avail = await withTimeout(SpeechRecognition.available(), 5000, 'available')
          console.log('[VOICE_AVAILABLE] result', JSON.stringify(avail))
        } catch (e) {
          console.log('[VOICE_ERROR] available timeout/error', e && e.message)
          setMessage('Voice check timeout — dobara try karo.')
          setListening(false); clearListenTimer()
          return
        }
        if (!avail || !avail.available) { setMessage('Is phone par voice recognition available nahi hai.'); console.log('[VOICE ERROR] not available'); setListening(false); clearListenTimer(); return }
        let lang = voiceLang || 'hi-IN'
        try {
          const sup = await withTimeout(SpeechRecognition.getSupportedLanguages(), 3000, 'getSupportedLanguages')
          const list = sup && sup.languages ? sup.languages : []
          if (list.length && !list.includes(lang)) {
            lang = list.includes('hi-IN') ? 'hi-IN' : (list.includes('en-IN') ? 'en-IN' : (list.includes('en-US') ? 'en-US' : lang))
          }
        } catch (e) { console.log('[VOICE] getSupportedLanguages timeout/error, using ' + lang) }
        langRef.current = lang
        console.log('[VOICE] start lang=' + lang)
        setListening(true); setTranscript(''); setMessage('Sun raha hoon… (' + lang + ') pura bolo'); setResult(null)
        transcriptRef.current = ''
        await startRecognitionWindow(lang, Boolean(quick))
        return
      } catch (e) {
        clearListenTimer()
        sttStateRef.current = 'IDLE'
        try { await withTimeout(SpeechRecognition.removeAllListeners().catch(() => {}), 1000, 'err listeners') } catch (e2) {}
        try { await withTimeout(SpeechRecognition.stop().catch(() => {}), 1000, 'err stop') } catch (e2) {}
        setListening(false)
        console.log('[VOICE ERROR] outer', e && e.message)
        setMessage('Voice error: ' + (e && e.message ? e.message : e))
      }
      return
    }
    if (!SpeechRec) {
      return startRecording()
    }
    const rec = new SpeechRec()
    rec.lang = voiceLang || 'hi-IN'
    rec.interimResults = true
    rec.continuous = false
    rec.onresult = (e) => {
      let final = ''
      let interim = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) final += e.results[i][0].transcript
        else interim += e.results[i][0].transcript
      }
      const combined = (final || interim).trim()
      transcriptRef.current = combined
      setTranscript(combined)
    }
    rec.onend = async () => {
      clearListenTimer()
      setListening(false)
      const text = transcriptRef.current
      if (text) {
        await handle(text)
        if ((autoListenRef.current || conversation.current.isContinuous(convoIdRef.current)) && !executingRef.current) {
          clearTimeout(restartTimerRef.current)
          restartTimerRef.current = setTimeout(() => {
            if ((autoListenRef.current || conversation.current.isContinuous(convoIdRef.current)) && !executingRef.current) start(true)
          }, 120)
        }
      } else setMessage((prev) => prev || 'Awaaz saaf nahi aayi — mic ke paas bolkar dubara try karo, ya niche type karo.')
    }
    rec.onerror = (e) => {
      clearListenTimer()
      setListening(false)
      const code = e && e.error
      if (code === 'no-speech') setMessage('Kuch sunai nahi diya — shant jagah par dubara bolo.')
      else if (code === 'not-allowed' || code === 'service-not-allowed') setMessage('Mic permission nahi mili — browser/app settings mein allow karo.')
      else if (code === 'audio-capture') setMessage('Mic busy ya available nahi hai — dubara try karo.')
      else if (code === 'network') setMessage('Offline speech engine available nahi — niche command type karke use karo.')
      else setMessage('Voice error (' + code + '). Dubara try karo ya niche type karo.')
    }
    recRef.current = rec
    setListening(true)
    setMessage('Sun raha hoon… pura bolo')
    try {
      rec.start()
      listenTimerRef.current = setTimeout(() => { try { rec.stop() } catch (e) {} }, LISTEN_MAX_MS)
    } catch (e) {
      clearListenTimer()
      setListening(false)
      setMessage('Mic start nahi hua: ' + (e && e.message ? e.message : e) + '. Niche type karke use karo.')
    }
  }

  useEffect(() => { transcriptRef.current = transcript }, [transcript])

  const handle = async (text) => {
    console.log('[VOICE_HANDLE_ENTER] ' + text)
    console.log('[VOICE_RAW] ' + text)
    try { console.log('[VOICE_NORMALIZED] ' + normalizeDevanagari(text)) } catch (e) {}
    autoListenRef.current = false
    setBusy(true)
    setResult(null)
    setStockResult(null)
    setConfirmedBill(null)
    setConfirmedInvoiceId(null)
    setNeedsBillType(false)
    setPartyDetails(null)
    setMessage('Samajh raha hoon…')
    setErrMsg('')
    let parsed
    let customers = []
    let stage = 'init'
    try {
      stage = 'db_customers'
      console.log('[VOICE_DB_CUSTOMERS_BEFORE]')
      customers = await withTimeout(getCustomers(company ? company.id : null), 5000, 'db customers')
      console.log('[VOICE_DB_CUSTOMERS_AFTER] count=' + customers.length)
      stage = 'db_items'
      const stockItems = await withTimeout(getItems(company ? company.id : null), 5000, 'db items')

      // Handle conversational edits / confirm / cancel on active Batch Draft
      if (batchDraft) {
        const lt = String(text || '').trim().toLowerCase()
        if (/^(haan|han|ha|yes|confirm|save\s*all|bana\s*do|kar\s*do|theek\s*hai|ok)\b/.test(lt)) {
          setBusy(false)
          await confirmBatch()
          return
        }
        if (/^(nahi|no|cancel|mat\s*karo|band\s*karo)\b/.test(lt)) {
          setBusy(false)
          setBatchDraft(null)
          setMessage('Batch cancel kar diya.')
          await speak('Batch cancel kar diya.')
          return
        }
        const editRes = applyBatchEditCommand(batchDraft, text, { company, items: stockItems })
        if (editRes.updated) {
          setBusy(false)
          setBatchDraft(editRes.batchDraft)
          setMessage(editRes.message)
          speak(editRes.message)
          return
        }
      }

      // Handle double-confirmation / cancel on pending Delete Invoice or Refund
      if (refundPending) {
        const lt = String(text || '').trim().toLowerCase()
        if (/^(haan|han|ha|yes|confirm|kar\s*do)\b/.test(lt)) {
          setBusy(false)
          if (refundPending.step < 2) {
            setRefundPending({ ...refundPending, step: 2 })
            const msg = 'Double Confirm (2/2): Refund ke liye Owner approval zaroori hai. Pakka request bhejun? Dubara "haan confirm" boliye.'
            setMessage(msg); await say(msg, true); return
          }
          setRefundPending(null)
          const msg = 'Refund request queue kar di gayi hai (Owner approval ke baad hi process hogi).'
          setMessage(msg); await say(msg); return
        }
        setBusy(false); setRefundPending(null)
        setMessage('Refund cancel kar diya.'); await say('Refund cancel kar diya.'); return
      }

      if (deleteTarget) {
        const lt = String(text || '').trim().toLowerCase()
        if (/^(haan|han|ha|yes|confirm|kar\s*do|delete)\b/.test(lt)) {
          setBusy(false)
          if (deleteConfirmStep < 2) {
            setDeleteConfirmStep(2)
            const msg = `Double Confirm (2/2): Sach mein Bill #${deleteTarget.invoiceNo} permanently delete kar doon? Dubara "haan delete" boliye.`
            setMessage(msg); await say(msg, true)
            return
          }
          setDeleteConfirmStep(0)
          await confirmDeleteInvoice()
          return
        }
        if (/^(nahi|no|cancel|mat\s*karo)\b/.test(lt)) {
          setBusy(false)
          setDeleteTarget(null)
          setDeleteConfirmStep(0)
          setMessage('Delete cancel kar diya.')
          await speak('Delete cancel kar diya.')
          return
        }
      }

      stage = 'parse'
      console.log('[VOICE_PARSE_BEFORE]')
      const ctxSnap = conversation.current.getContextSnapshot(convoIdRef.current)
      conversation.current.pushTurn(convoIdRef.current, 'user', text)
      const [allInvsCtx, allPaysCtx, allCompsCtx, allVehsCtx] = await Promise.all([
        getInvoices(company ? company.id : null).catch(() => []),
        getPayments(company ? company.id : null).catch(() => []),
        getCompanies().catch(() => []),
        getVehicles().catch(() => [])
      ])
      const custBalMap = new Map()
      for (const inv of allInvsCtx) {
        if (inv.status === 'cancelled' || inv.direction === 'purchase') continue
        custBalMap.set(inv.customerId, (custBalMap.get(inv.customerId) || 0) + (inv.totals?.grandTotal || 0))
      }
      for (const p of allPaysCtx) {
        custBalMap.set(p.customerId, (custBalMap.get(p.customerId) || 0) - Number(p.amount || 0))
      }
      const richCtx = {
        ...ctxSnap,
        activeCompany: company ? { id: company.id, name: company.name, billType: company.billType || 'gst', gstin: company.gstin || '' } : null,
        companies: allCompsCtx.map((c) => ({ id: c.id, name: c.name })),
        knownCustomers: customers.map((c) => c.name),
        customersDetail: customers.slice(0, 35).map((c) => ({
          name: c.name,
          mobile: c.mobile || '',
          gstin: c.gstin || '',
          outstanding: Math.round(custBalMap.get(c.id) || 0)
        })),
        stockSummary: stockItems.slice(0, 35).map((s) => `${s.name}: ${s.qty} ${s.unit || 'bag'}${s.rate ? ' @₹' + s.rate : ''}`),
        recentInvoices: allInvsCtx.filter((i) => i.status !== 'cancelled').slice(0, 12).map((i) => ({
          invoiceNo: i.invoiceNo,
          customerName: i.customerName,
          total: Math.round(i.totals?.grandTotal || 0),
          billType: i.billType || 'gst',
          date: i.date || ''
        })),
        vehicles: allVehsCtx.slice(0, 15).map((v) => ({ number: v.number, capacity: v.capacity, unit: v.unit || 'kg' })),
        ...(editingInvoiceRef.current && editingInvoiceRef.current.invoice ? {
          editingInvoice: {
            invoiceNo: editingInvoiceRef.current.invoice.invoiceNo,
            customerName: editingInvoiceRef.current.invoice.customerName,
            billType: editingInvoiceRef.current.invoice.billType || 'gst',
            total: Math.round(editingInvoiceRef.current.invoice.totals?.grandTotal || 0),
            items: (editingInvoiceRef.current.invoice.items || []).map((it) => ({ name: it.name, qty: it.qty, unit: it.unit, rate: it.rate }))
          }
        } : {})
      }
      parsed = await parseVoice(text, customers.map((c) => c.name), apiBase, stockItems, resolveProfile(company), richCtx)
      console.log('[VOICE_PARSE_AFTER] ' + JSON.stringify(parsed).slice(0,800))
      console.log('[VOICE_INTENT] ' + (parsed && parsed.intent))
      stage = 'exec_' + (parsed && parsed.intent)
      setResult(parsed)
      setBusy(false)

      if (parsed && parsed.intent === 'sales_summary') {
        const allInvs = await getInvoices(company ? company.id : null)
        const activeInvs = allInvs.filter((i) => i.status !== 'cancelled' && i.direction !== 'purchase')
        const todayStr = new Date().toISOString().slice(0, 10)
        const todayInvs = activeInvs.filter((i) => String(i.date || i.createdAt || '').slice(0, 10) === todayStr)
        const todayTotal = todayInvs.reduce((s, i) => s + (i.totals?.grandTotal || 0), 0)
        const allTotal = activeInvs.reduce((s, i) => s + (i.totals?.grandTotal || 0), 0)
        const allPays = await getPayments(company ? company.id : null)
        const paidTotal = allPays.reduce((s, p) => s + Number(p.amount || 0), 0)
        const totalOutstanding = Math.max(0, allTotal - paidTotal)
        const msg = parsed.scope === 'today'
          ? `Aaj ${todayInvs.length} bill bane hain, kul bikri ${inrFull(todayTotal)} hui hai. Poore hisaab mein kul baaki ${inrFull(totalOutstanding)} lena hai.`
          : `Kul ${activeInvs.length} bills mein ${inrFull(allTotal)} ki bikri hui hai, aur ${inrFull(totalOutstanding)} rupaye market se lena baaki hai.`
        setResult(null)
        setMessage(msg)
        conversation.current.pushTurn(convoIdRef.current, 'assistant', msg, 'sales_summary')
        await say(msg, true)
        return
      }

      if (parsed && parsed.intent === 'batch_invoices') {
        const vehicles = await getVehicles(company ? company.id : null)
        const plan = planBatchInvoices(parsed, { vehicles, items: stockItems, company, customers })
        setBatchDraft(plan)
        setBatchResult(null)
        setResult(null)
        const msg = `${plan.invoices.length} ${plan.billType === 'kaccha' ? 'Non-GST' : 'GST'} bills ready (${plan.parties.join(', ')}) — Grand Total ${inrFull(plan.grandTotal)}. Review karke Confirm & Save All dabao ya edit bolo.`
        setMessage(msg)
        speak(`${plan.invoices.length} bills ready. Total ${Math.round(plan.grandTotal)} rupaye.`)
        return
      }

      if (parsed && parsed.intent === 'refund_request') {
        setRefundPending({ query: parsed.query || text, step: 1 })
        const msg = 'Confirm (1/2): Refund ek risky action hai (Owner approval gate). Aage badhne ke liye "haan" boliye, ya "nahi" bolkar cancel karein.'
        setMessage(msg); await say(msg, true); return
      }

      if (editingInvoiceRef.current && editingInvoiceRef.current.invoice) {
        setResult(null)
        const st = editingInvoiceRef.current
        const inv = st.invoice
        const low = String(text || '').trim().toLowerCase()
          .replace(/(\d+)\s*(?:rupaye|rupees|rs)\s*(\d+)\s*(?:paise|paisa)/gi, (_, r, p) => `${r}.${p.padStart(2, '0')}`)
          .replace(/₹\s*/g, '')
        const lowWithoutBillNo = low.replace(/\b(?:bill|invoice)\s*(?:no|number|#)?\s*\d+\b/gi, ' ')
        const hasNewNumbers = /\d+\s*mm\b/i.test(lowWithoutBillNo) || /\d+(?:\.\d+)?/.test(lowWithoutBillNo)
        const isExplicitCancel = /\b(cancel|mat\s*karo|band\s*karo|chhodo)\b/i.test(low) || /^(?:nahi|nahin|no)[\s.!?,]*$/i.test(low) || (Boolean(st.pendingUpdate) && !hasNewNumbers && /\b(nahi|nahin|no)\b/i.test(low) && !/\b(galat|wrong|change|badal)\b/i.test(low))
        if (isExplicitCancel) {
          editingInvoiceRef.current = null
          setEditingPreview(null)
          const msg = `Bill #${inv.invoiceNo} ka edit cancel kar diya.`
          setMessage(msg); await say(msg, false); return
        }
        if (st.pendingUpdate && /\b(haan|han|ha|yes|ok|save|sev|kar\s*do|confirm|theek)\b/i.test(low) && !hasNewNumbers) {
          const { invoice: updated, totals } = await executeUpdateInvoice(inv, st.pendingUpdate, company)
          editingInvoiceRef.current = null
          setEditingPreview(null)
          setConfirmedBill(updated.invoiceNo)
          setConfirmedInvoiceId(updated.id)
          const msg = `Bill #${updated.invoiceNo} save, total ${inrFull(totals.grandTotal)}.`
          setMessage(msg); await say(msg, true); return
        }

        // Parse per-size / per-item rate edits left-to-right:
        // e.g. "8mm 52.50 rupaye 10mm aur 12mm ka 50 karna hai"
        const itemEdits = []
        const tokens = [...low.matchAll(/(\d+\s*mm)\b|(\d+(?:\.\d+)?)/gi)]
        let pendingMatches = []
        for (const tok of tokens) {
          if (tok[1]) {
            const sz = tok[1].replace(/\s+/g, '').toLowerCase()
            if (!pendingMatches.includes(sz)) pendingMatches.push(sz)
          } else if (tok[2] && pendingMatches.length) {
            const val = Number(tok[2])
            for (const sz of pendingMatches) {
              itemEdits.push({ match: sz, rate: val })
            }
            pendingMatches = []
          }
        }

        const updates = {}
        if (itemEdits.length) {
          updates.itemEdits = itemEdits
        } else if (parsed && Array.isArray(parsed.items) && parsed.items.length) {
          const aiEdits = parsed.items
            .filter((it) => it && it.name && (Number(it.rate) > 0 || Number(it.qty) > 0))
            .map((it) => {
              const sz = (String(it.name).match(/\d+\s*mm/i) || [])[0]
              return {
                match: (sz ? sz.replace(/\s+/g, '') : String(it.name)).toLowerCase(),
                ...(Number(it.rate) > 0 ? { rate: Number(it.rate) } : {}),
                ...(Number(it.qty) > 0 ? { qty: Number(it.qty) } : {})
              }
            })
          if (aiEdits.length) updates.itemEdits = aiEdits
        }
        if (!updates.itemEdits) {
          const cleanedNoMm = low.replace(/\d+\s*mm\b/gi, ' ')
          const numMatch = cleanedNoMm.match(/(\d+(?:\.\d+)?)/)
          const numVal = numMatch ? Number(numMatch[1]) : 0
          if (parsed && Number(parsed.targetAmount) > 0) updates.targetAmount = Number(parsed.targetAmount)
          else if (parsed && Number(parsed.rate) > 0) updates.rate = Number(parsed.rate)
          else if (parsed && Number(parsed.qty) > 0) updates.qty = Number(parsed.qty)
          else if (numVal > 0) {
            if (/\b(rate|bhav|daam|price)\b/i.test(low)) updates.rate = numVal
            else if (/\b(qty|quantity|bag|bori|kg|kilo|ton|quintal|piece)\b/i.test(low)) updates.qty = numVal
            else updates.targetAmount = numVal
          }
        }
        if (/\b(kaccha|without\s*gst|bina\s*gst)\b/i.test(low)) updates.billType = 'kaccha'
        else if (/\b(pakka|with\s*gst|gst)\b/i.test(low)) updates.billType = 'gst'

        if (!updates.itemEdits && !updates.targetAmount && !updates.rate && !updates.qty && !updates.billType) {
          const msg = `Bill #${inv.invoiceNo} ke liye naya amount, rate ya quantity bataiye — jaise "8mm 52.5 aur 10mm 50" ya "amount 15000 kar do".`
          setMessage(msg); await say(msg, true); return
        }
        const preview = previewUpdatedInvoice(inv, updates, company)
        editingInvoiceRef.current = { invoice: inv, pendingUpdate: updates }
        setEditingPreview({ invoice: inv, items: preview.items, total: preview.totals.grandTotal, pendingUpdate: updates })
        const msg = `${inv.customerName} bill #${inv.invoiceNo} naya total ${inrFull(preview.totals.grandTotal)}. Save?`
        setMessage(msg); await say(msg, true); return
      }

      if (parsed && parsed.intent === 'delete_invoice') {
        const allInvs = await getInvoices(company ? company.id : null)
        const targetNum = parseInt(parsed.rawNo || parsed.invoiceNo, 10)
        const matchingNo = (inv) => String(inv.invoiceNo) === String(parsed.invoiceNo) || (!Number.isNaN(targetNum) && parseInt(inv.invoiceNo, 10) === targetNum)
        const found = (parsed.billType && allInvs.find((inv) => (inv.billType === 'kaccha' ? 'kaccha' : 'gst') === parsed.billType && matchingNo(inv)))
          || allInvs.find(matchingNo)
        setResult(null)
        if (!found) {
          const msg = `Bill #${parsed.invoiceNo} nahi mila.`
          setMessage(msg); speak(msg); return
        }
        setDeleteTarget(found)
        setDeleteConfirmStep(1)
        const msg = `Confirm (1/2): Bill #${found.invoiceNo} (${found.customerName}, ${inrFull(found.totals?.grandTotal || 0)}) delete kar doon? Sequence continuous rahega (zero gap) aur stock wapas add hoga.`
        setMessage(msg); speak(`Bill number ${parseInt(found.invoiceNo, 10)} delete kar doon?`)
        return
      }

      const activeConvoState = conversation.current.get(convoIdRef.current)
      const hasActiveOrder = Boolean(activeConvoState?.order && !activeConvoState?.order?.executed)
      const hasActiveBill = conversation.current.hasActiveBill(convoIdRef.current)
      const isBareAnswer = hasActiveBill && parsed.bareMaterial
      const isNonBill = !hasActiveOrder && !isBareAnswer && [
        'query_outstanding', 'party_details', 'khata_query', 'last_payment_query', 'total_paid_query', 'upi_qr',
        'navigate', 'switch_company', 'view_invoice', 'share_invoice', 'edit_invoice', 'filter_invoices', 'add_customer',
        'gst_report', 'order_query', 'vehicle_query',
        'query_report', 'query_delivery', 'stock_entry', 'stock_query', 'stock_ledger_query'
      ].includes(parsed.intent)
      if (!isNonBill) {
        // BILL / FIELD / CLARIFY / CHAT turn → conversational layer (never auto-executes)
        const bizCtx = { customers, stockItems, invoices: allInvsCtx, company, domain: resolveProfile(company), getHistory: (cid) => getCustomerHistory(cid, company ? company.id : null), getOutstanding: (cid) => customerOutstanding(cid, company ? company.id : ''), resolveCustomer: (name) => findCustomerByRef(customers, name, company ? company.id : null) }
        const turn = await conversation.current.processTurn(convoIdRef.current, text, parsed, bizCtx)
        setDraftNote(turn.summary || '')
        const curConvo = conversation.current.get(convoIdRef.current)
        if (curConvo) {
          curConvo.lastUserMessage = text
          curConvo.lastAssistantMessage = turn.message || ''
          curConvo.lastSummaryNote = turn.summary || ''
          if (curConvo.customer && curConvo.customer.name) curConvo.lastCustomer = curConvo.customer.name
        }
        if (turn.message) conversation.current.pushTurn(convoIdRef.current, 'assistant', turn.message, turn.status)
        await conversation.current.saveSessionToDb(convoIdRef.current, companyRef.current?.id || (company ? company.id : null))
        if (turn.status === 'chat') {
          setResult(null)
          setMessage(turn.message)
          await say(turn.message, true)
          return
        }
        if (turn.status === 'execute') {
          try {
            executingRef.current = true
            const draft = conversation.current.draftForExecution(convoIdRef.current)
            if (!draft) throw new Error('No draft')
            const { invoice, totals } = await executeCreateBill(draft, company)
            conversation.current.markExecuted(convoIdRef.current, invoice)
            setConfirmedBill(invoice.invoiceNo)
            setConfirmedInvoiceId(invoice.id)
            const msg = 'Bill #' + invoice.invoiceNo + ' save — ' + invoice.customerName + ' ₹' + totals.grandTotal.toLocaleString('en-IN')
            setMessage(msg)
            speak('Bill #' + invoice.invoiceNo + ' save.')
          } catch (e) {
            console.log('[VOICE ERROR] bill write', e && e.message)
            setErrMsg('Bill nahi bana: ' + (e && e.message ? e.message : e))
          } finally {
            executingRef.current = false
          }
          return
        }
        if (turn.status === 'needs_confirm') {
          setResult(turn.renderDraft || null)
          setMessage(turn.message)
          await say(turn.message, true)
          return
        }
        if (turn.status === 'needs_info' || turn.status === 'suggest' || turn.status === 'ambiguous_customer') {
          setResult(null)
          setNeedsBillType(Boolean(turn.missing && turn.missing[0] === 'billType'))
          setMessage(turn.message)
          await say(turn.message, true)
          return
        }
        if (turn.status === 'intent_switch') {
          setMessage(turn.message)
          await say(turn.message, true)
          return
        }
        if (turn.status === 'payment_confirm') {
          setResult(null)
          setFinanceDraft(turn.renderFinance || null)
          let msg = turn.message
          const f = turn.renderFinance
          if (f && f.customerId) {
            const out = await customerOutstanding(f.customerId, company?.id || '')
            if (out < f.amount) msg = msg + ' Baki ₹' + out + ' hai — ₹' + (f.amount - out) + ' advance ke roop mein rakhu?'
          }
          setMessage(msg)
          await say(msg, true)
          return
        }
        if (turn.status === 'payment_needs_info') {
          setResult(null); setFinanceDraft(null); setMessage(turn.message); await say(turn.message, true); return
        }
        if (turn.status === 'vehicle_needs_info') {
          setResult(null); setFinanceDraft(null); setVehicleDraft(null); setMessage(turn.message); await say(turn.message, true); return
        }
        if (turn.status === 'vehicle_confirm') {
          setResult(null); setFinanceDraft(null); setVehicleDraft({ number: turn.summary || '' }); setMessage(turn.message); await say(turn.message, true); return
        }
        if (turn.status === 'vehicle_execute') {
          try {
            const v = conversation.current.get(convoIdRef.current) && conversation.current.get(convoIdRef.current).vehicle
            if (!v || v.executed || !v.number || !v.capacity) { setMessage('Vehicle details nahi hain.'); return }
            const saved = await saveVehicle(v)
            conversation.current.markVehicleExecuted(convoIdRef.current)
            setVehicleDraft(null)
            const msg = 'Vehicle ' + saved.number + ' add ho gaya — capacity ' + saved.capacity + ' ' + saved.unit + '.'
            setMessage(msg); speak(msg)
          } catch (e) { console.error('[GARUDA] vehicle error:', e); setErrMsg('Vehicle add nahi hua: ' + (e && e.message ? e.message : e)) }
          return
        }
        if (turn.status === 'vehicle_query') {
          const vs = await getVehicles()
          const msg = vs.length ? (vs.length + ' vehicles registered hain.') : 'Abhi koi vehicle registered nahi hai.'
          setMessage(msg); speak(msg)
          return
        }
        if (turn.status === 'order_needs_info') {
          const od = conversation.current.get(convoIdRef.current) && conversation.current.get(convoIdRef.current).order
          setOrderDraft(od ? { ...od } : null)
          setResult(null); setMessage(turn.message); await say(turn.message, true); return
        }
        if (turn.status === 'order_confirm') {
          const od = conversation.current.get(convoIdRef.current) && conversation.current.get(convoIdRef.current).order
          setOrderDraft(od ? { ...od } : null)
          setResult(null); setMessage(turn.message); await say('Order review ready hai. Bill aur trips bana doon?', true); return
        }
        if (turn.status === 'order_execute') {
          try {
            const o = conversation.current.get(convoIdRef.current) && conversation.current.get(convoIdRef.current).order
            if (!o || o.executed || !o.customer || !o.customer.name || !o.value || !o.product || !o.rate) { setMessage('Order details nahi hain.'); return }
            // Auto-register any vehicle numbers that are not in the registry yet
            for (const vno of (o.vehicleNos || [])) {
              const existing = (await getVehicles()).find((v) => v.number === vno)
              if (!existing) await saveVehicle({ number: vno, type: '', capacity: 0, unit: 'kg' })
            }
            const qty = Math.round((o.value / o.rate) * 100) / 100
            const billParsed = {
              intent: 'create_bill',
              customer: { name: o.customer.name, mobile: '', gstin: '' },
              items: [{ name: o.product, qty, unit: o.unit || 'kg', rate: o.rate, hsn: '' }],
              billType: 'kaccha',
              missing: []
            }
            const { invoice, totals } = await executeCreateBill(billParsed, company)
            const order = {
              id: 'ord' + Date.now(),
              invoiceNo: invoice.invoiceNo,
              customerId: invoice.customerId,
              customerName: invoice.customerName,
              companyId: company ? company.id : '',
              value: o.value,
              startDate: o.startDate,
              endDate: o.endDate,
              vehicles: o.vehicles || 1,
              tripsPerDay: o.tripsPerDay || 1,
              product: o.product,
              rate: o.rate,
              status: 'created',
              createdAt: new Date().toISOString()
            }
            const { trips } = await createOrderWithTrips(order)
            conversation.current.markOrderExecuted(convoIdRef.current)
            setOrderDraft(null)
            setConfirmedBill(invoice.invoiceNo)
            setConfirmedInvoiceId(invoice.id)
            const msg = 'Bill #' + invoice.invoiceNo + ' ban gaya — ' + invoice.customerName + ' ₹' + totals.grandTotal.toLocaleString('en-IN') + '. ' + trips.length + ' trips planned.'
            setMessage(msg); speak('Bill ban gaya. ' + trips.length + ' trips planned.')
          } catch (e) { console.error('[GARUDA] order error:', e); setErrMsg('Order nahi bana: ' + (e && e.message ? e.message : e)) }
          return
        }
        if (turn.status === 'payment_execute') {
          try {
            const f = conversation.current.get(convoIdRef.current) && conversation.current.get(convoIdRef.current).finance
            if (!f || f.executed) { setMessage('Payment already record ho gaya tha.'); return }
            const pay = await recordPayment({ customerId: f.customerId, invoiceId: f.invoiceId || '', amount: f.amount, date: '', mode: f.method || 'Cash', note: f.note || '', companyId: company?.id || '' })
            conversation.current.markFinanceExecuted(convoIdRef.current)
            setFinanceDraft(null)
            const out = await customerOutstanding(f.customerId, company?.id || '')
            const msg = 'Payment ₹' + pay.amount + ' record ho gaya. ' + (f.customer && f.customer.name || '') + ' ka remaining baki ' + inrFull(out) + ' hai.'
            setMessage(msg); speak('Payment record ho gaya. Baki ' + out + ' rupaye.')
          } catch (e) { console.error('[GARUDA] payment error:', e); setErrMsg('Payment nahi hua: ' + (e && e.message ? e.message : e)) }
          return
        }
        if (turn.status === 'khata_query' || turn.status === 'last_payment_query' || turn.status === 'total_paid_query') {
          const name = turn.customerName || ''
          const cust = customers.find((c) => String(c.name).toLowerCase() === String(name).toLowerCase())
          if (!cust) { const msg = name ? (name + ' customer list mein nahi mila.') : 'Customer ka naam batao.'; setMessage(msg); await say(msg, true); return }
          if (turn.status === 'khata_query') {
            const rows = await getLedger(cust.id)
            if (!rows.length) { const msg = cust.name + ' ka khata khali hai.'; setMessage(msg); await say(msg, true); return }
            const lines = rows.map((r) => (r.type === 'bill' ? 'Bill ' + r.ref + ' ₹' + r.debit + ' — Balance ₹' + r.balance : r.ref + ' ₹' + r.credit + ' — Balance ₹' + r.balance))
            const msg = cust.name + ' ka khata:\n' + lines.join('\n')
            setMessage(msg); setStockResult({ operation: 'khata', lines }); await say(cust.name + ' ka khata ' + rows.length + ' entry hai.', true)
          } else if (turn.status === 'last_payment_query') {
            const lp = await getLastPayment(cust.id)
            const msg = lp ? (cust.name + ' ki last payment ' + lp.date + ' ko ' + inrFull(lp.amount) + ' (' + lp.mode + ') aayi thi.') : (cust.name + ' ki abhi tak koi payment nahi aayi.')
            setMessage(msg); await say(msg, true)
          } else {
            const tp = await getTotalPaid(cust.id)
            const msg = cust.name + ' ne total ' + inrFull(tp) + ' payment diya hai.'
            setMessage(msg); await say(msg, true)
          }
          return
        }
        if (turn.status === 'upi_qr') {
          const name = turn.customerName || ''
          const cust = customers.find((c) => String(c.name).toLowerCase() === String(name).toLowerCase())
          let amt = Number(turn.amount) || 0
          if (!amt && cust) amt = Math.max(0, await customerOutstanding(cust.id, company?.id || ''))
          const msg = cust ? (cust.name + ' ka outstanding ' + inrFull(amt) + ' hai. QR bana raha hoon.') : (name ? name + ' customer list mein nahi mila.' : 'Customer ka naam batao.')
          setMessage(msg); speak(cust ? 'QR bana raha hoon' : 'Customer ka naam batao')
          setUpiAmount(amt)
          setUpiOpen(true)
          return
        }
        if (turn.status === 'inventory_confirm') {
          setResult(null)
          setFinanceDraft(null)
          setInventoryDraft(conversation.current.inventoryItems(convoIdRef.current))
          setMessage(turn.message)
          await say('Inventory review ready hai. Commit kar doon?', true)
          return
        }
        if (turn.status === 'inventory_done') {
          setMessage(turn.message); speak('Inventory commit ho gaya')
          return
        }
        setResult(null)
        const fallbackMsg = turn.message || parsed.message || 'Samajh nahi aaya.'
        setMessage(fallbackMsg)
        await speak(fallbackMsg)
        return
      }

      // Non-bill commands: a stock mutation discards an unfinished bill draft (announced).
      if (parsed.intent === 'stock_entry' && conversation.current.hasActiveBill(convoIdRef.current)) {
        conversation.current.discard(convoIdRef.current)
        setDraftNote('')
        setMessage('Bill draft cancel ho gaya — ab stock update karta hoon.')
      }

      if (parsed.intent === 'navigate') {
        const label = parsed.label || 'Screen'
        const msg = parsed.spokenReply || (label + ' khol rahi hoon.')
        setMessage(msg)
        speak(msg, { apiBase, lang: langRef.current })
        onClose()
        navigate(parsed.route || '#/')
        return
      } else if (parsed.intent === 'switch_company') {
        const comps = await getCompanies()
        const q = String(parsed.companyName || '').toLowerCase().trim()
        const hit = q ? comps.find((c) => String(c.name || '').toLowerCase().includes(q)) : null
        if (!hit) {
          const list = comps.map((c) => c.name).join(', ')
          const msg = list ? `Kaunsi company kholni hai? Available: ${list}` : 'Abhi koi company nahi mili.'
          setMessage(msg); await say(msg, true); return
        }
        await setActiveCompany(hit.id)
        setCompany(hit)
        window.dispatchEvent(new Event('focus'))
        const msg = parsed.spokenReply || `${hit.name} company active kar di hai.`
        setMessage(msg); await say(msg, true); return
      } else if (parsed.intent === 'view_invoice' || parsed.intent === 'share_invoice' || parsed.intent === 'edit_invoice') {
        const allInvs = await getInvoices(company ? company.id : null)
        const activeInvs = allInvs.filter((i) => i.status !== 'cancelled')
        let found = null
        const rawNo = String(parsed.invoiceNo || '').trim().toLowerCase()
        if (rawNo && rawNo !== 'last' && rawNo !== 'pichla' && rawNo !== 'aakhri') {
          const tNum = parseInt(rawNo, 10)
          found = activeInvs.find((i) => String(i.invoiceNo) === rawNo || (!Number.isNaN(tNum) && parseInt(i.invoiceNo, 10) === tNum))
        }
        if (!found && parsed.customerName) {
          const normFold = (s) => transliterateDevanagari(String(s || '')).toLowerCase().replace(/[^a-z0-9]/g, '')
          const cn = parsed.customerName.toLowerCase()
          const cnFold = normFold(parsed.customerName)
          found = activeInvs.find((i) => {
            const raw = String(i.customerName || '').toLowerCase()
            const rawFold = normFold(i.customerName)
            return raw.includes(cn) || (cnFold.length >= 3 && rawFold.includes(cnFold))
          })
        }
        if (!found && (!rawNo || rawNo === 'last' || rawNo === 'pichla' || rawNo === 'aakhri')) {
          found = activeInvs[0]
        }
        if (!found) {
          const msg = 'Matching bill nahi mila ji.'
          setMessage(msg); await say(msg, true); return
        }
        if (parsed.intent === 'edit_invoice') {
          const updates = {}
          if (Array.isArray(parsed.items) && parsed.items.length) {
            const aiEdits = parsed.items
              .filter((it) => it && it.name && (Number(it.rate) > 0 || Number(it.qty) > 0))
              .map((it) => {
                const sz = (String(it.name).match(/\d+\s*mm/i) || [])[0]
                return {
                  match: (sz ? sz.replace(/\s+/g, '') : String(it.name)).toLowerCase(),
                  ...(Number(it.rate) > 0 ? { rate: Number(it.rate) } : {}),
                  ...(Number(it.qty) > 0 ? { qty: Number(it.qty) } : {})
                }
              })
            if (aiEdits.length) updates.itemEdits = aiEdits
          }
          if (Number(parsed.targetAmount) > 0) updates.targetAmount = Number(parsed.targetAmount)
          if (Number(parsed.rate) > 0) updates.rate = Number(parsed.rate)
          if (Number(parsed.qty) > 0) updates.qty = Number(parsed.qty)
          if (parsed.billType) updates.billType = parsed.billType
          if (parsed.date) updates.date = parsed.date
          if (Number(parsed.discount) > 0) updates.discount = Number(parsed.discount)
          if (parsed.transport && typeof parsed.transport === 'object' && Object.values(parsed.transport).some(Boolean)) updates.transport = parsed.transport
          if (updates.itemEdits || updates.targetAmount || updates.rate || updates.qty || updates.billType || updates.date || updates.discount || updates.transport) {
            const preview = previewUpdatedInvoice(found, updates, company)
            editingInvoiceRef.current = { invoice: found, pendingUpdate: updates }
            setEditingPreview({ invoice: found, items: preview.items, total: preview.totals.grandTotal, pendingUpdate: updates })
            const msg = `${found.customerName} bill #${found.invoiceNo} naya total ${inrFull(preview.totals.grandTotal)}. Save?`
            setMessage(msg); await say(msg, true); return
          }
          editingInvoiceRef.current = { invoice: found, pendingUpdate: null }
          setEditingPreview({ invoice: found, items: found.items || [], total: found.totals?.grandTotal || 0, pendingUpdate: null })
          const msg = `${found.customerName} ka bill #${found.invoiceNo}. Kya badalna hai?`
          setMessage(msg); await say(msg, true); return
        }
        const msg = parsed.spokenReply || `Bill #${found.invoiceNo} (${found.customerName}) khol rahi hoon.`
        setMessage(msg)
        speak(msg, { apiBase, lang: langRef.current })
        onClose()
        navigate(`#/invoice?id=${found.id}${parsed.intent === 'share_invoice' ? '&share=1' : ''}`)
        return
      } else if (parsed.intent === 'filter_invoices') {
        const allInvs = await getInvoices(company ? company.id : null)
        const activeInvs = allInvs.filter((i) => i.status !== 'cancelled' && i.direction !== 'purchase')
        const todayStr = new Date().toISOString().slice(0, 10)
        let list = activeInvs
        if (parsed.filter === 'today') list = activeInvs.filter((i) => String(i.date || '').slice(0, 10) === todayStr)
        else if (parsed.filter === 'kaccha') list = activeInvs.filter((i) => i.billType === 'kaccha')
        else if (parsed.filter === 'gst') list = activeInvs.filter((i) => i.billType !== 'kaccha')
        else if (parsed.customerName) {
          const cn = parsed.customerName.toLowerCase()
          list = activeInvs.filter((i) => String(i.customerName || '').toLowerCase().includes(cn))
        }
        const total = list.reduce((s, i) => s + (i.totals?.grandTotal || 0), 0)
        const msg = list.length
          ? `${list.length} bills mile — kul ${inrFull(total)}. ${list.slice(0, 4).map((b) => `#${b.invoiceNo} ${b.customerName} (${inrFull(b.totals?.grandTotal || 0)})`).join(', ')}`
          : 'Is filter mein koi bill nahi mila ji.'
        setMessage(msg); await say(msg, true); return
      } else if (parsed.intent === 'add_customer') {
        const c = parsed.customer || {}
        if (!c.name) {
          const msg = 'Naye customer ka naam bataiye?'
          setMessage(msg); await say(msg, true); return
        }
        const saved = await saveCustomer({ name: c.name, mobile: c.mobile || '', gstin: c.gstin || '', address: c.address || '', companyId: company ? company.id : '' })
        const updatedCusts = await getCustomers(company ? company.id : null)
        setCustomers(updatedCusts)
        const curConvo = conversation.current.get(convoIdRef.current)
        if (curConvo) curConvo.lastCustomer = saved.name
        const msg = parsed.spokenReply || `${saved.name} customer list mein add ho gaya hai.`
        setMessage(msg); await say(msg, true); return
      } else if (parsed.intent === 'gst_report') {
        const allInvs = await getInvoices(company ? company.id : null)
        const activeInvs = allInvs.filter((i) => i.status !== 'cancelled' && i.direction !== 'purchase')
        const prefix = parsed.scope === 'today' ? new Date().toISOString().slice(0, 10) : parsed.scope === 'month' ? new Date().toISOString().slice(0, 7) : ''
        const scoped = prefix ? activeInvs.filter((i) => String(i.date || i.createdAt || '').startsWith(prefix)) : activeInvs
        const gstBills = scoped.filter((i) => i.billType !== 'kaccha')
        const kacchaBills = scoped.filter((i) => i.billType === 'kaccha')
        const taxSum = gstBills.reduce((s, i) => s + (i.totals?.cgst || 0) + (i.totals?.sgst || 0) + (i.totals?.igst || 0), 0)
        const gstTotal = gstBills.reduce((s, i) => s + (i.totals?.grandTotal || 0), 0)
        const kacchaTotal = kacchaBills.reduce((s, i) => s + (i.totals?.grandTotal || 0), 0)
        const msg = `GST Report: ${gstBills.length} Pakke GST bills (${inrFull(gstTotal)}, kul tax ${inrFull(taxSum)}) aur ${kacchaBills.length} Non-GST bills (${inrFull(kacchaTotal)}).`
        setMessage(msg); await say(msg, true); return
      } else if (parsed.intent === 'order_query') {
        const orders = await getOrders(company ? company.id : null)
        if (!orders.length) {
          const msg = 'Abhi koi order pending ya saved nahi hai ji.'
          setMessage(msg); await say(msg, true); return
        }
        const msg = `Kul ${orders.length} orders hain: ` + orders.slice(0, 4).map((o) => `${o.customerName} (${o.product || ''} ${inrFull(o.value || 0)})`).join(', ')
        setMessage(msg); await say(msg, true); return
      } else if (parsed.intent === 'vehicle_query') {
        const vs = await getVehicles()
        const msg = vs.length
          ? `${vs.length} gaadiyan registered hain: ` + vs.slice(0, 6).map((v) => `${v.number} (${v.capacity || 0} ${v.unit || 'kg'})`).join(', ')
          : 'Abhi koi vehicle registered nahi hai ji.'
        setMessage(msg); await say(msg, true); return
      } else if (parsed.intent === 'last_payment_query' || parsed.intent === 'total_paid_query') {
        const name = String(parsed.customerName || '').trim()
        const cust = customers.find((c) => name && String(c.name).toLowerCase().includes(name.toLowerCase()))
        if (!cust) {
          const msg = name ? `${name} customer list mein nahi mila.` : 'Kis customer ki payment dekhni hai?'
          setMessage(msg); await say(msg, true); return
        }
        if (parsed.intent === 'last_payment_query') {
          const lp = await getLastPayment(cust.id)
          const msg = lp ? `${cust.name} ki last payment ${lp.date} ko ${inrFull(lp.amount)} (${lp.mode || 'Cash'}) aayi thi.` : `${cust.name} ki abhi tak koi payment nahi aayi.`
          setMessage(msg); await say(msg, true); return
        }
        const tp = await getTotalPaid(cust.id)
        const msg = `${cust.name} ne kul ${inrFull(tp)} jama kiye hain.`
        setMessage(msg); await say(msg, true); return
      } else if (parsed.intent === 'upi_qr') {
        const name = String(parsed.customerName || '').trim()
        const cust = customers.find((c) => name && String(c.name).toLowerCase().includes(name.toLowerCase()))
        let amt = Number(parsed.amount) || 0
        if (!amt && cust) amt = Math.max(0, await customerOutstanding(cust.id, company?.id || ''))
        const msg = cust ? `${cust.name} ke liye ${inrFull(amt)} ka UPI QR khol rahi hoon.` : `${amt ? inrFull(amt) + ' ka ' : ''}UPI QR khol rahi hoon.`
        setMessage(msg); setUpiAmount(amt); setUpiOpen(true); await say(msg, false); return
      } else if (parsed.intent === 'khata_query') {
        const name = String(parsed.customerName || '').trim()
        const compId = company ? company.id : null
        const resolved = name ? await findCustomerByRef(customers, name, compId) : null
        if (resolved && resolved.ambiguous && resolved.ambiguous.length > 1) {
          const msg = 'Is naam ki ek se zyada firm/party mili: ' + resolved.ambiguous.map((x) => x.name).join(', ') + '. Kaunsi ka ledger chahiye?'
          setMessage(msg); autoListenRef.current = true; await speak(msg); return
        }
        const cust = (resolved && resolved.customer) || customers.find((c) => name && c.name.toLowerCase().includes(name.toLowerCase()))
        if (cust) {
          const curConvo = conversation.current.get(convoIdRef.current)
          if (curConvo) curConvo.lastCustomer = cust.name
          const rows = await getLedger(cust.id)
          if (!rows.length) {
            const msg = cust.name + ' ka ledger khali hai.'
            setMessage(msg); await speak(msg)
          } else {
            const lines = rows.map((r) => (r.type === 'bill' ? `Bill ${r.ref} (${r.date || ''}): ₹${Number(r.debit || 0).toLocaleString('en-IN')} — Bal ₹${Number(r.balance || 0).toLocaleString('en-IN')}` : `${r.ref} (${r.date || ''}): ₹${Number(r.credit || 0).toLocaleString('en-IN')} — Bal ₹${Number(r.balance || 0).toLocaleString('en-IN')}`))
            const lastBal = rows[rows.length - 1]?.balance || 0
            const msg = `${cust.name} ka poora ledger (${rows.length} entries, Baaki ₹${Number(lastBal).toLocaleString('en-IN')}):\n` + lines.join('\n')
            setMessage(msg)
            setStockResult({ operation: 'khata', lines })
            await speak(`${cust.name} ke ledger mein ${rows.length} entries hain. Baaki ${Math.round(lastBal)} rupaye hai.`)
          }
        } else {
          // Check supplier ledger as fallback
          const supRows = name ? await getSupplierLedger(compId, name) : []
          let matchedRows = supRows
          let supTitle = name
          if (!matchedRows.length && name) {
            const sups = await getSuppliers(compId)
            const hit = sups.find((s) => String(s.name || '').toLowerCase().includes(name.toLowerCase()))
            if (hit) {
              supTitle = hit.name
              matchedRows = await getSupplierLedger(compId, hit.name)
            }
          }
          if (matchedRows.length) {
            const lines = matchedRows.map((t) => `${t.date || ''} · ${t.itemName} ${t.quantity} ${t.unit || 'bag'}${t.vehicleNo ? ' · ' + t.vehicleNo : ''}${t.weight ? ' · ' + t.weight + ' kg' : ''}${t.bags ? ' · ' + t.bags + ' bags' : ''}`)
            const msg = `${supTitle} (Supplier) ka ledger (${matchedRows.length} arrivals):\n` + lines.join('\n')
            setMessage(msg)
            setStockResult({ operation: 'khata', lines })
            await speak(`${supTitle} supplier ke ledger mein ${matchedRows.length} arrivals hain.`)
          } else {
            const msg = name ? (name + ' firm ya party ledger mein nahi mili.') : 'Firm ya party ka naam batao — jaise "ABC Traders ka ledger batao".'
            setMessage(msg); autoListenRef.current = !name; await speak(msg)
          }
        }
      } else if (parsed.intent === 'party_details') {
        const name = String(parsed.customerName || '').trim()
        const resolved = name ? await findCustomerByRef(customers, name, company ? company.id : null) : null
        if (resolved && resolved.ambiguous && resolved.ambiguous.length > 1) {
          const msg = 'Is naam ke ek se zyada party mile: ' + resolved.ambiguous.map((x) => x.name).join(', ') + '. Kaunsi party ki details chahiye?'
          setMessage(msg); speak(msg); return
        }
        const cust = (resolved && resolved.customer) || customers.find((c) => name && c.name.toLowerCase().includes(name.toLowerCase()))
        if (cust) {
          const curConvo = conversation.current.get(convoIdRef.current)
          if (curConvo) curConvo.lastCustomer = cust.name
          const allInvs = await getInvoices(company ? company.id : null)
          const invoices = allInvs.filter((i) => i.customerId === cust.id && i.status !== 'cancelled' && i.direction !== 'purchase')
            .sort((a, b) => String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || '')))
          const allPays = await getPayments(company ? company.id : null)
          const payments = allPays.filter((p) => p.customerId === cust.id)
            .sort((a, b) => String(b.date || b.createdAt || '').localeCompare(String(a.date || a.createdAt || '')))
          const totalBilled = invoices.reduce((s, i) => s + (i.totals?.grandTotal || 0), 0)
          const totalPaid = payments.reduce((s, p) => s + Number(p.amount || 0), 0)
          const outstanding = totalBilled - totalPaid
          setPartyDetails({
            customer: cust,
            totalBilled,
            totalPaid,
            outstanding,
            billCount: invoices.length,
            recentBills: invoices.slice(0, 4),
            recentPayments: payments.slice(0, 3)
          })
          const msg = `${cust.name}: ${invoices.length} bills, total ${inrFull(totalBilled)}, jama ${inrFull(totalPaid)}, baaki ${inrFull(outstanding)}.`
          setMessage(msg)
          speak(`${cust.name} ke ${invoices.length} bills hain, kul ${Math.round(totalBilled)} rupaye, baaki ${Math.round(outstanding)} rupaye.`)
        } else {
          const msg = name ? (name + ' party list mein nahi mili.') : 'Party ka naam batayein — jaise "ABC Traders ki details batao".'
          setMessage(msg); speak(msg)
        }
      } else if (parsed.intent === 'query_outstanding') {
        const name = parsed.customerName
        const resolved = name ? await findCustomerByRef(customers, name, company ? company.id : null) : null
        const cust = (resolved && resolved.customer) || customers.find((c) => name && c.name.toLowerCase().includes(String(name).toLowerCase()))
        if (cust) {
          const curConvo = conversation.current.get(convoIdRef.current)
          if (curConvo) curConvo.lastCustomer = cust.name
          const allInvs = await getInvoices(company ? company.id : null)
          const invoices = allInvs.filter((i) => i.customerId === cust.id && i.status !== 'cancelled' && i.direction !== 'purchase')
          const allPays = await getPayments(company ? company.id : null)
          const payments = allPays.filter((p) => p.customerId === cust.id)
          const billed = invoices.reduce((s, i) => s + (i.totals?.grandTotal || 0), 0)
          const paid = payments.reduce((s, p) => s + p.amount, 0)
          const bal = billed - paid
          const msg = cust.name + ' ka baki: ' + inrFull(bal)
          setMessage(msg)
          await say(msg, true)
        } else {
          const msg = name ? (name + ' customer list mein nahi mila.') : 'Customer ka naam batayein — "ABC Traders ka kitna baki hai?"'
          setMessage(msg)
          await say(msg, true)
        }
      } else if (parsed.intent === 'query_report') {
        const allInvs = await getInvoices(company ? company.id : null)
        const invoices = allInvs.filter((i) => i.status !== 'cancelled' && i.direction !== 'purchase')
        const total = invoices.reduce((s, i) => s + (i.totals?.grandTotal || 0), 0)
        const msg = 'Total bills: ' + invoices.length + ', total: ' + inrFull(total)
        setMessage(msg)
        speak(msg)
      } else if (parsed.intent === 'query_delivery') {
        const q = String(parsed.query || text).toLowerCase()
        const allInvs = await getInvoices(company ? company.id : null)
        const invoices = allInvs.filter((i) => i.status !== 'cancelled')
        const hits = invoices.filter((inv) => {
          const tr = inv.transport || {}
          return (tr.vehicleNo && q.includes(tr.vehicleNo.toLowerCase())) || (tr.driverName && q.includes(tr.driverName.toLowerCase())) || q.includes('delivery')
        })
        if (hits.length) {
          const msg = hits.length + ' delivery mili — ' + hits.slice(0, 3).map((h) => h.customerName + ' #' + h.invoiceNo).join(', ')
          setMessage(msg); speak(msg)
        } else {
          const msg = 'Koi matching delivery nahi mili.'
          setMessage(msg); speak(msg)
        }
      } else if (parsed.intent === 'stock_entry') {
        console.log('[VOICE] executor stock_entry start', parsed)
        const op = parsed.operation || 'add'
        const allItems = await getItems(company ? company.id : null)
        const steelFamily = (name) => {
          const n = String(name || '').toLowerCase()
          return /sariya|tmt|steel|rod/.test(n)
        }
        const sizeOf = (name) => (String(name || '').match(/\d+mm/) || [])[0] || ''
        for (const it of (parsed.items || [])) {
          const target = await findStockItem(it.name, company ? company.id : null)
          if (target) {
            // Unit mismatch: auto-convert weight→bag (e.g. "50 ton cement" = 1000 bag when 1 bag = 50 kg),
            // otherwise clarify — never silently use a different unit.
            if (it.unit && target.unit && String(it.unit).toLowerCase() !== String(target.unit).toLowerCase()) {
              const conv = convertToItemUnit(target, it.qty, it.unit)
              if (conv) {
                const note = it.name + ': ' + it.qty + ' ' + it.unit + ' = ' + conv.qty + ' ' + conv.unit + ' (1 ' + conv.unit + ' = ' + bagWeightFor(target) + ' kg)'
                it.qty = conv.qty; it.unit = conv.unit
                console.log('[VOICE] auto-converted', note)
              } else {
                const msg = it.name + ' ' + target.unit + ' mein hai — aapne ' + it.unit + ' kaha. ' + it.qty + ' ' + target.unit + ' hi sahi lagega. Dobara bolo.'
                setMessage(msg); speak(msg)
                setStockResult({ operation: 'clarify', lines: [msg] })
                return
              }
            }
            // Size ambiguity: sariya/tmt/steel without a size when multiple sizes exist.
            if (!sizeOf(it.name) && steelFamily(it.name)) {
              const sized = allItems.filter((x) => steelFamily(x.name) && sizeOf(x.name) && x.id !== target.id)
              const matching = sized.filter((x) => {
                const key = canonicalName(x.name).replace(/\d+mm/g, '').split('').sort().join('')
                const tkey = canonicalName(target.name).replace(/\d+mm/g, '').split('').sort().join('')
                return key === tkey
              })
              if (matching.length > 0) {
                const sizes = [...new Set([target.name, ...matching.map((x) => x.name)])].join(', ')
                const msg = 'Kaunsa size? ' + sizes + ' — size batao, jaise "8mm TMT 50 piece add karo".'
                setMessage(msg); speak(msg)
                setStockResult({ operation: 'clarify', lines: [msg] })
                return
              }
            }
          }
        }
        const outs = []
        for (const it of (parsed.items || [])) {
          const itemOp = it.operation || op
          try {
            console.log('[VOICE] DB write stock', it.name, it.qty, itemOp)
            const res = await applyStockOp({
              name: it.name, qty: it.qty, unit: it.unit, operation: itemOp,
              vehicleNo: parsed.vehicleNo || '',
              weight: it.weight || 0,
              bags: it.bags || 0,
              sourceType: itemOp === 'add' && parsed.vehicleNo ? 'inward' : undefined,
              notes: parsed.notes || '',
              companyId: company ? company.id : null
            })
            // read-after-write proof
            const check = await db.items.get(res.item.id)
            if (!check || Number(check.qty) !== Number(res.nextQty)) throw new Error('Stock read-back failed for ' + it.name)
            console.log('[VOICE] DB write success', res.item.name, res.nextQty)
            outs.push(res)
          } catch (e) {
            console.log('[VOICE ERROR] stock write', e && e.message)
            setErrMsg('Stock error: ' + (e && e.message ? e.message : e))
            return
          }
        }
        setStockResult({ operation: op, items: outs, vehicleNo: parsed.vehicleNo })
        const msg = (op === 'set' ? 'Stock set ho gaya: ' : 'Stock updated successfully: ') + outs.map((r) => r.item.name + ' ' + r.nextQty + ' ' + r.item.unit).join(', ')
        const fullMsg = msg + (parsed.vehicleNo ? ' — Vehicle ' + parsed.vehicleNo : '')
        console.log('[VOICE] DB read-back success stock', fullMsg)
        setMessage(fullMsg)
        speak(msg)
      } else if (parsed.intent === 'stock_query') {
        const activeCompId = company ? company.id : null
        console.log('[REAL_DB_QUERY_COMPANY_ID]', activeCompId)
        // Category aggregate query — sum real persisted items in that category
        if (parsed.operation === 'query_category') {
          const cat = parsed.category
          console.log('[REAL_DB_QUERY]', 'querying all items for category: ' + cat + ', companyId: ' + activeCompId)
          const all = await getItems(activeCompId)
          const label = cat === 'cement' ? 'Cement' : cat === 'steel' ? 'Steel' : 'Other'
          const rawMembers = all.filter((it) => cat === 'other' ? !['cement', 'steel'].includes(it.category) : (it.category === cat || String(it.name).toLowerCase().includes(cat)))
          console.log('[REAL_DB_RESULT]', JSON.stringify(rawMembers.map((m) => ({ name: m.name, qty: m.qty, unit: m.unit }))))
          // Merge canonical duplicates (e.g. "ACC Cement" + "Cement - ACC" are one product)
          const mergedMap = new Map()
          for (const it of rawMembers) {
            const key = (typeof canonicalName === 'function' ? canonicalName(it.name || '') : String(it.name || '').toLowerCase().replace(/[^a-z0-9]/g, ''))
            if (!mergedMap.has(key)) {
              mergedMap.set(key, { ...it, qty: Number(it.qty || 0), aliases: 1 })
            } else {
              const cur = mergedMap.get(key)
              cur.aliases += 1
              cur.qty = Number(cur.qty || 0) + Number(it.qty || 0)
              if (it.name.length < cur.name.length) cur.name = it.name
            }
          }
          const members = [...mergedMap.values()]
          if (!members.length) {
            const msg = label + ' mein koi stock item nahi hai.'
            setMessage(msg); speak(msg)
            setStockResult({ operation: 'query_category', lines: [msg], category: cat, members: [] })
          } else {
            const byUnit = {}
            let grandTotal = 0
            for (const it of members) {
              const u = it.unit || 'bag'
              const q = Number(it.qty || 0)
              byUnit[u] = (byUnit[u] || 0) + q
              grandTotal += q
            }
            console.log('[REAL_DB_SUM_CALCULATION]', members.map((m) => `${m.name}: ${m.qty}`).join(' + ') + ' = ' + grandTotal)
            const parts = Object.entries(byUnit).map(([u, v]) => v.toLocaleString('en-IN') + ' ' + u + 's')
            const msg = `Total ${grandTotal.toLocaleString('en-IN')} bags ${label.toLowerCase()} hai.`
            const fullMsg = `${msg} (${members.map((m) => m.name + ': ' + Number(m.qty || 0).toLocaleString('en-IN') + ' ' + (m.unit || 'bag')).join(' + ')})`
            setMessage(fullMsg)
            speak(msg)
            setStockResult({ operation: 'query_category', lines: [fullMsg], category: cat, members: members.map((m) => ({ name: m.name, qty: Number(m.qty || 0), unit: m.unit })) })
          }
          return
        }
        const names = (parsed.items && parsed.items.length) ? parsed.items.map((x) => x.name) : []
        // If a stated qty was captured ("ACC cement ka stock 120 bag hai") show current and offer Set
        if (parsed.stated) {
          const target = names[0] || ''
          const curItem = target ? await findStockItem(target, company ? company.id : null) : null
          const cur = curItem ? Number(curItem.qty || 0) : 0
          const curName = (curItem && curItem.name) || target || 'Item'
          const msg = curName + ' ka stock abhi ' + cur + ' ' + (curItem?.unit || 'bag') + ' hai — aapne kaha ' + parsed.stated.qty + ' ' + parsed.stated.unit + '. Set karna hai?'
          setMessage(msg)
          setStockResult({ operation: 'query_stated', stated: parsed.stated, currentName: curName, currentQty: cur, currentUnit: curItem?.unit || 'bag' })
          speak(curName + ' ka stock ' + cur + ' hai')
          return
        }
        if (names.length) {
          const lines = []
          let sumTotal = 0
          let commonUnit = 'bag'
          for (const n of names) {
            const it = await findStockItem(n, company ? company.id : null)
            const qty = await getStockQty(n, company ? company.id : null)
            const unit = (it && it.unit) || 'bag'
            commonUnit = unit
            const label = (it && it.name) || n
            lines.push(label + ': ' + qty.toLocaleString('en-IN') + ' ' + unit)
            sumTotal += qty
          }
          let msg = lines.join(' — ')
          let speakMsg = msg
          if (names.length > 1) {
            msg += ` (Total: ${sumTotal.toLocaleString('en-IN')} ${commonUnit}s)`
            speakMsg = names.length === 2 ? `${names.join(' aur ')} total ${sumTotal.toLocaleString('en-IN')} ${commonUnit} hai.` : msg
          }
          setMessage(msg); speak(speakMsg)
          setStockResult({ operation: 'query', lines: [msg] })
        } else {
          const all = await getItems(company ? company.id : null)
          if (!all.length) { setMessage('Stock mein koi item nahi hai.'); speak('Stock khali hai') }
          else {
            const qtyLines = all.slice(0, 8).map((it) => it.name + ' ' + Number(it.qty || 0).toLocaleString('en-IN') + ' ' + it.unit)
            const msg = qtyLines.join(' — ')
            setMessage(msg); speak(msg); setStockResult({ operation: 'query_all', lines: [msg] })
          }
        }
      } else if (parsed.intent === 'stock_ledger_query') {
        const allItems = await getItems(company ? company.id : null)
        const catOf = (itemName) => {
          const key = canonicalName(itemName)
          const hit = allItems.find((it) => canonicalName(it.name) === key)
          if (hit) return hit.category
          const n = String(itemName || '').toLowerCase()
          if (n.includes('cement')) return 'cement'
          if (n.includes('steel') || n.includes('sariya') || n.includes('tmt') || n.includes('rod')) return 'steel'
          return 'other'
        }
        const catLabel = (c) => c === 'cement' ? 'Cement' : c === 'steel' ? 'Steel' : 'Other'
        const txs = await db.stockTransactions.where('companyId').equals(company ? company.id : '').toArray()
        const scope = parsed.scope || 'inward'
        const today = new Date().toISOString().slice(0, 10)
        const inTxs = txs.filter((t) => t.movementType === 'stock_in')
        const groupByItem = (list) => {
          const byItem = {}
          for (const t of list) byItem[t.itemName] = (byItem[t.itemName] || 0) + Number(t.quantity || 0)
          return Object.entries(byItem).map(([n, q]) => n + ' ' + q + ' ' + (list.find((m) => m.itemName === n)?.unit || 'bag')).join(', ')
        }
        let msg = 'Koi inward entry nahi mili.'
        if (scope === 'vehicle') {
          const v = String(parsed.vehicleNo || '').toUpperCase()
          const matches = inTxs.filter((t) => String(t.vehicleNo || '').toUpperCase() === v)
          if (matches.length) msg = 'Vehicle ' + v + ': ' + groupByItem(matches)
        } else if (scope === 'today') {
          const matches = inTxs.filter((t) => t.date === today && (!parsed.category || catOf(t.itemName) === parsed.category))
          if (matches.length) msg = 'Aaj ka inward: ' + groupByItem(matches)
        } else if (scope === 'last_incoming') {
          const name = parsed.itemName || ''
          const target = name ? await findStockItem(name, company ? company.id : null) : null
          const targetName = target ? target.name : name
          const matches = inTxs.filter((t) => !targetName || String(t.itemName).toLowerCase() === String(targetName).toLowerCase())
          const last = matches.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0]
          if (last) {
            const parts = [
              'Last incoming: ' + last.itemName + ' ' + last.quantity + ' ' + (last.unit || 'bag'),
              last.supplierName ? 'Firm: ' + last.supplierName : '',
              last.vehicleNo ? 'Gaadi: ' + last.vehicleNo : '',
              last.weight ? 'Weight: ' + last.weight + ' kg' : '',
              last.bags ? 'Bags: ' + last.bags : '',
              '(' + last.date + ')'
            ].filter(Boolean)
            msg = parts.join(' · ')
          }
        } else if (scope === 'last_vehicle') {
          const matches = inTxs.filter((t) => t.vehicleNo && (!parsed.category || catOf(t.itemName) === parsed.category))
          const last = matches.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0]
          if (last) {
            const parts = [
              'Last ' + (parsed.category ? catLabel(parsed.category) + ' ' : '') + 'gaadi: ' + last.vehicleNo,
              last.itemName + ' ' + last.quantity + ' ' + (last.unit || 'bag'),
              last.supplierName ? 'Firm: ' + last.supplierName : '',
              last.weight ? 'Weight: ' + last.weight + ' kg' : '',
              last.bags ? 'Bags: ' + last.bags : '',
              '(' + last.date + ')'
            ].filter(Boolean)
            msg = parts.join(' · ')
          }
        } else {
          const matches = inTxs.filter((t) => !parsed.category || catOf(t.itemName) === parsed.category)
          if (matches.length) msg = 'Total inward: ' + groupByItem(matches)
        }
        setMessage(msg); speak(msg)
        setStockResult({ operation: 'ledger', lines: [msg], scope })
      } else if (parsed.intent === 'clarify') {
        const cMsg = parsed.message || 'Thoda aur clearly batao.'
        setMessage(cMsg)
        await say(cMsg, true)
      }
    } catch (e) {
      setBusy(false)
      console.error('[VOICE_HANDLE_ERROR] stage=' + stage, e)
      setErrMsg('Error: ' + (e && e.message ? e.message : e))
    } finally {
      console.log('[VOICE_HANDLE_FINALLY]')
    }
  }

  const confirmCreate = async () => {
    try {
      if (executingRef.current) return
      if (!conversation.current.canExecute(convoIdRef.current)) {
        setMessage('Pehle bill ki details batao.')
        return
      }
      executingRef.current = true
      const draft = conversation.current.draftForExecution(convoIdRef.current)
      const { invoice, totals } = await executeCreateBill(draft, company)
      conversation.current.markExecuted(convoIdRef.current, invoice)
      setConfirmedBill(invoice.invoiceNo)
      setConfirmedInvoiceId(invoice.id)
      speak('Bill #' + invoice.invoiceNo + ' save.')
      setMessage('Bill created successfully — #' + invoice.invoiceNo + ' — ' + invoice.customerName + ' — ' + totals.grandTotal.toLocaleString('en-IN') + ' rupaye')
    } catch (e) {
      console.error('[GARUDA] voice create error:', e)
      setErrMsg('Bill nahi bana: ' + (e && e.message ? e.message : e))
    } finally {
      executingRef.current = false
    }
  }

  const doStockSet = async (name, qty, unit) => {
    try {
      const res = await applyStockOp({ name, qty, unit, operation: 'set', companyId: company ? company.id : null })
      setMessage('Stock set ho gaya: ' + res.item.name + ' ' + res.nextQty + ' ' + res.item.unit)
      setStockResult({ operation: 'set_done', item: res.item, nextQty: res.nextQty })
      speak('Stock set ho gaya')
    } catch (e) { setErrMsg(e.message) }
  }

  const confirmPayment = async () => {
    try {
      const f = conversation.current.get(convoIdRef.current) && conversation.current.get(convoIdRef.current).finance
      if (!f || f.executed || !f.customerId || !f.amount) { setMessage('Payment details nahi hain.'); return }
      const pay = await recordPayment({ customerId: f.customerId, invoiceId: f.invoiceId || '', amount: f.amount, date: '', mode: f.method || 'Cash', note: f.note || '', companyId: company?.id || '' })
      conversation.current.markFinanceExecuted(convoIdRef.current)
      setFinanceDraft(null)
      const out = await customerOutstanding(f.customerId, company?.id || '')
      const msg = 'Payment ₹' + pay.amount + ' record ho gaya. ' + (f.customer && f.customer.name || '') + ' ka remaining baki ' + inrFull(out) + ' hai.'
      setMessage(msg); speak('Payment record ho gaya. Baki ' + out + ' rupaye.')
    } catch (e) { console.error('[GARUDA] payment error:', e); setErrMsg('Payment nahi hua: ' + (e && e.message ? e.message : e)) }
  }

  const confirmVehicle = async () => {
    try {
      const v = conversation.current.get(convoIdRef.current) && conversation.current.get(convoIdRef.current).vehicle
      if (!v || v.executed || !v.number || !v.capacity) { setMessage('Vehicle details nahi hain.'); return }
      const saved = await saveVehicle(v)
      conversation.current.markVehicleExecuted(convoIdRef.current)
      setVehicleDraft(null)
      const msg = 'Vehicle ' + saved.number + ' add ho gaya — capacity ' + saved.capacity + ' ' + saved.unit + '.'
      setMessage(msg); speak(msg)
    } catch (e) { console.error('[GARUDA] vehicle error:', e); setErrMsg('Vehicle add nahi hua: ' + (e && e.message ? e.message : e)) }
  }

  const confirmInventory = async () => {
    try {
      if (inventoryExecutedRef.current) { setMessage('Inventory already commit ho gaya tha.'); return }
      const items = conversation.current.inventoryItems(convoIdRef.current)
      if (!items || !items.length) { setMessage('Inventory khali hai.'); return }
      inventoryExecutedRef.current = true
      for (const it of items) {
        const target = await findStockItem(it.name, company ? company.id : null)
        if (target && it.unit && target.unit && String(it.unit).toLowerCase() !== String(target.unit).toLowerCase()) {
          inventoryExecutedRef.current = false
          setInventoryDraft(null)
          setErrMsg(it.name + ' ' + target.unit + ' mein hai — aapne ' + it.unit + ' kaha. Item skip kar diya.')
          return
        }
        await applyStockOp({ name: it.name, qty: it.qty, unit: it.unit, operation: 'add', sourceType: 'inward', companyId: company ? company.id : null })
      }
      setInventoryDraft(null)
      setMessage('Inventory commit ho gaya — ' + items.length + ' item add hua.')
      speak('Inventory commit ho gaya')
    } catch (e) { console.error('[GARUDA] inventory error:', e); setErrMsg('Inventory commit nahi hua: ' + (e && e.message ? e.message : e)); inventoryExecutedRef.current = false }
  }

  const confirmBatch = async () => {
    try {
      if (executingRef.current || !batchDraft) return
      executingRef.current = true
      const res = await executeBatchBills(batchDraft, company)
      setBatchDraft(null)
      setBatchResult(res)
      const nos = res.invoices.map((i) => '#' + i.invoiceNo).join(', ')
      const msg = `${res.invoices.length} bills save ho gaye (${nos}) — Grand Total ${inrFull(res.grandTotal)} · ${res.tripsCreated} trips linked.`
      setMessage(msg)
      speak(`${res.invoices.length} bills save ho gaye.`)
    } catch (e) {
      console.error('[GARUDA] batch save error:', e)
      setErrMsg('Batch save nahi hua: ' + (e && e.message ? e.message : e))
    } finally {
      executingRef.current = false
    }
  }

  const confirmDeleteInvoice = async () => {
    try {
      if (!deleteTarget) return
      const res = await deleteInvoiceZeroGap(deleteTarget.id, deleteTarget.companyId || (company ? company.id : null), { billType: deleteTarget.billType })
      setDeleteTarget(null)
      if (res && res.deleted) {
        const msg = `Bill #${res.deletedInvoiceNo} delete ho gaya. ${res.renumberedCount} baad ke bills re-number hue (next #${res.nextBillNo}) aur stock wapas add hua.`
        setMessage(msg)
        speak(`Bill number ${parseInt(res.deletedInvoiceNo, 10)} delete ho gaya.`)
      } else {
        setErrMsg('Bill delete nahi ho paya.')
      }
    } catch (e) {
      console.error('[GARUDA] voice delete error:', e)
      setErrMsg('Delete error: ' + (e && e.message ? e.message : e))
    }
  }

  const updateBatchRowField = async (idx, field, val) => {
    if (!batchDraft) return
    const stockItems = await getItems(company ? company.id : null)
    const invoices = batchDraft.invoices.map((inv) => {
      if (inv.index !== idx) return inv
      if (field === 'date') return { ...inv, date: val }
      if (field === 'qty') {
        const q = Math.max(1, Number(val) || 1)
        const maxCap = inv.vehicleCapacity || 10000
        return { ...inv, items: inv.items.map((it, i) => i === 0 ? { ...it, qty: q } : it), trips: Math.max(1, Math.ceil(q / maxCap)) }
      }
      if (field === 'rate') {
        const r = Math.max(1, Number(val) || 1)
        return { ...inv, items: inv.items.map((it, i) => i === 0 ? { ...it, rate: r } : it) }
      }
      return inv
    })
    setBatchDraft(recalculateBatchDraft({ ...batchDraft, invoices }, company, stockItems))
  }

  const removeBatchRow = async (idx) => {
    if (!batchDraft) return
    const stockItems = await getItems(company ? company.id : null)
    const filtered = batchDraft.invoices.filter((inv) => inv.index !== idx)
    if (!filtered.length) { setBatchDraft(null); setMessage('Sab bills hata diye.'); return }
    setBatchDraft(recalculateBatchDraft({ ...batchDraft, invoices: filtered }, company, stockItems))
  }

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div className="modal-title"><Icon name="mic" size={18} /> GARUDA AI · Autonomous Voice</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className="chip"
              style={{ padding: '4px 8px', fontSize: 11 }}
              onClick={() => {
                const next = voiceLang === 'hi-IN' ? 'en-IN' : 'hi-IN'
                setVoiceLang(next)
                try { localStorage.setItem('garuda_voice_lang', next) } catch {}
              }}
              title="Voice recognition language"
            >
              {voiceLang === 'hi-IN' ? 'HI / Hinglish' : 'EN-IN'}
            </button>
            <button
              type="button"
              className="chip"
              style={{ padding: '4px 8px', fontSize: 11 }}
              onClick={() => {
                const next = !muted
                setMuted(next)
                setTtsMuted(next)
                if (next) stopSpeaking()
              }}
              title={muted ? 'Agent awaaz ON karo' : 'Agent awaaz Mute karo'}
            >
              {muted ? '🔇 Muted' : '🔊 Bolne ON'}
            </button>
            <button className="del" onClick={() => { stopSpeaking(); onClose() }}><Icon name="x" size={18} /></button>
          </div>
        </div>

        <div className="vm-tagline">
          {isOnlineState ? '🟢 GARUDA IS LIVE' : '🟡 Offline Hindi Mode'}
          {ttsInfo && ttsInfo.notice ? ` · ⚠️ ${ttsInfo.notice}` : (ttsInfo && ttsInfo.isFallback ? ` · ⚠️ Fallback Voice (${ttsInfo.engine})` : ' · 🎙️ Swara Neural')}
          {' · Bolo ya Type karo'}
        </div>
        <button className={`mic ${listening ? 'mic-on' : ''}`} onClick={listening ? stop : () => start(false)}>
          <span className="mic-icon"><Icon name={listening ? 'x' : 'mic'} size={20} /></span>
          <span>{clickDiag ? 'CLICK RECEIVED' : listening ? 'Sun raha hoon… pura bolo' : 'Bolo (Hindi / Hinglish)'}</span>
        </button>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            const v = typedCmd.trim()
            if (!v) return
            setTypedCmd('')
            setTranscript(v)
            inputFromTextRef.current = true
            try { await handle(v) } finally { inputFromTextRef.current = false }
          }}
          style={{ display: 'flex', gap: 6, marginTop: 8 }}
        >
          <input
            className="input"
            style={{ flex: 1, margin: 0, fontSize: 13 }}
            placeholder="8mm 500 kg 52.5, 10 bag cement 380 · party details · stock kholo"
            value={typedCmd}
            onChange={(e) => setTypedCmd(e.target.value)}
          />
          <button type="submit" className="btn btn-sm">Bhejo</button>
        </form>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          <button type="button" className="chip" style={{ fontSize: 11, padding: '4px 9px' }} onClick={() => { setTranscript('Tum kya-kya kar sakte ho? Apne features aur options batao'); handle('Tum kya-kya kar sakte ho? Apne features aur options batao') }}>✨ Mere Features & Options</button>
          <button type="button" className="chip" style={{ fontSize: 11, padding: '4px 9px' }} onClick={() => { setTranscript('Aaj ki bikri aur outstanding batao'); handle('Aaj ki bikri aur outstanding batao') }}>📊 Aaj ki Bikri</button>
          <button type="button" className="chip" style={{ fontSize: 11, padding: '4px 9px' }} onClick={() => { setTranscript('Stock check karo'); handle('Stock check karo') }}>📦 Stock Check</button>
          <button type="button" className="chip" style={{ fontSize: 11, padding: '4px 9px' }} onClick={() => { setTranscript('Gaadiyan kitni hain'); handle('Gaadiyan kitni hain') }}>🚛 Gaadiyan / Logistics</button>
        </div>
        <div className="vm-examples">"ABC Traders ka bill bana do 8mm 500 kg 52.5, 10mm 500 kg 50, 10 bag cement 380"</div>
        <div className="vm-examples">"ABC Traders ka ledger batao" · "Stock kholo" · "Last material kab aaya tha"</div>

        {transcript && <div className="voice-transcript">{transcript}</div>}
        {busy && <div className="status">Samajh raha hoon…</div>}
        {listening && !busy && <div className="status">Listening…</div>}
        {errMsg && <div className="err">{errMsg}</div>}
        {draftNote && !result && <div className="card"><div className="vm-sec">Draft so far</div><div className="answer" style={{ whiteSpace: 'pre-wrap' }}>{draftNote}</div></div>}
        {orderDraft && (
          <div className="card">
            <div className="vm-sec vm-accent">ORDER DRAFT</div>
            <div className="vm-block">
              <div className="vc-item"><span>Customer</span><span>{orderDraft.customer && orderDraft.customer.name ? orderDraft.customer.name : '—'}</span></div>
              <div className="vc-item"><span>Amount</span><span>{orderDraft.value ? inrFull(orderDraft.value) : '—'}</span></div>
              <div className="vc-item"><span>Product</span><span>{orderDraft.product || '—'}</span></div>
              <div className="vc-item"><span>Rate</span><span>{orderDraft.rate ? inrFull(orderDraft.rate) + '/' + (orderDraft.unit || 'kg') : '—'}</span></div>
              <div className="vc-item"><span>Dates</span><span>{orderDraft.startDate && orderDraft.endDate ? orderDraft.startDate.slice(5) + ' → ' + orderDraft.endDate.slice(5) : '—'}</span></div>
              <div className="vc-item"><span>Vehicles</span><span>{orderDraft.vehicleNos && orderDraft.vehicleNos.length ? orderDraft.vehicleNos.join(', ') : (orderDraft.vehicles ? orderDraft.vehicles + ' gaadi (numbers nahi)' : '—')}</span></div>
              <div className="vc-item"><span>Capacity</span><span>{orderDraft.capacity ? orderDraft.capacity + ' ' + (orderDraft.capacityUnit || 'kg') : '—'}</span></div>
              <div className="vc-item"><span>Trips/day</span><span>{orderDraft.tripsPerDay || '—'}</span></div>
            </div>
            {orderDraft.customer && orderDraft.customer.name && orderDraft.value && orderDraft.product && orderDraft.rate && orderDraft.vehicleNos && orderDraft.vehicleNos.length && orderDraft.capacity && (
              <div className="actions" style={{ marginTop: 8 }}>
                <button className="primary" onClick={() => { handle('haan bana do') }}><Icon name="check" size={14} /> Confirm & Create Order</button>
                <button className="ghost" onClick={() => { conversation.current.discard(convoIdRef.current); setOrderDraft(null); setMessage('') }}>Cancel</button>
              </div>
            )}
          </div>
        )}
        {message && !deleteTarget && !partyDetails && !['stock_entry', 'stock_query', 'query_outstanding', 'party_details', 'query_report', 'query_delivery', 'clarify'].includes(result?.intent) && (
          <div className="card"><div className="answer" style={{ whiteSpace: 'pre-wrap' }}>{message}</div></div>
        )}

        {partyDetails && (
          <div className="card">
            <div className="vm-sec vm-accent">PARTY DETAILS — {partyDetails.customer.name}</div>
            <div className="vm-block" style={{ fontSize: 13 }}>
              {partyDetails.customer.mobile && <div className="vc-item"><span>Phone</span><span>{partyDetails.customer.mobile}</span></div>}
              {partyDetails.customer.gstin && <div className="vc-item"><span>GSTIN</span><span>{partyDetails.customer.gstin}</span></div>}
              {partyDetails.customer.address && <div className="vc-item"><span>Address</span><span>{partyDetails.customer.address}</span></div>}
              <div className="vc-item"><span>Total Bills ({partyDetails.billCount})</span><b>{inrFull(partyDetails.totalBilled)}</b></div>
              <div className="vc-item"><span>Total Jama</span><span>{inrFull(partyDetails.totalPaid)}</span></div>
              <div className="vc-total" style={{ paddingTop: 6, marginTop: 4 }}>Baaki (Outstanding): {inrFull(partyDetails.outstanding)}</div>
            </div>
            {partyDetails.recentBills && partyDetails.recentBills.length > 0 && (
              <div className="vm-block" style={{ marginTop: 8, fontSize: 12 }}>
                <div className="vm-sec">Recent Bills</div>
                {partyDetails.recentBills.map((b) => (
                  <div className="vc-item" key={b.id}>
                    <span>#{b.invoiceNo} · {b.date} ({b.billType === 'kaccha' ? 'Non-GST' : 'GST'})</span>
                    <b>{inrFull(b.totals?.grandTotal || 0)}</b>
                  </div>
                ))}
              </div>
            )}
            {partyDetails.recentPayments && partyDetails.recentPayments.length > 0 && (
              <div className="vm-block" style={{ marginTop: 8, fontSize: 12 }}>
                <div className="vm-sec">Recent Payments</div>
                {partyDetails.recentPayments.map((p) => (
                  <div className="vc-item" key={p.id}>
                    <span>{p.date || (p.createdAt || '').slice(0, 10)} · {p.mode || 'Cash'}</span>
                    <b>{inrFull(p.amount || 0)}</b>
                  </div>
                ))}
              </div>
            )}
            <div className="actions" style={{ marginTop: 10 }}>
              <button className="primary" onClick={() => {
                conversation.current.seedCustomer(convoIdRef.current, partyDetails.customer)
                setPartyDetails(null)
                setMessage(partyDetails.customer.name + ' select ho gaya. Ab items bolo — jaise "8mm 500 kg 52.5, 10 bag cement 380".')
              }}>Naya Bill Banao</button>
              <button className="ghost" onClick={() => { onClose(); navigate('#/customers') }}>Customers Page</button>
            </div>
          </div>
        )}

        {editingPreview && (
          <div className="card">
            <div className="vm-sec">Editing Bill #{editingPreview.invoice.invoiceNo}</div>
            <div className="vm-block">
              <div className="vc-cust" style={{ marginBottom: 6 }}>Customer: <b>{editingPreview.invoice.customerName}</b></div>
              {(editingPreview.items || []).map((it, i) => (
                <div className="vc-item" key={i}>
                  <span>{it.name}</span>
                  <span>{it.qty} {it.unit} × {inrFull(it.rate)}</span>
                </div>
              ))}
              <div className="vc-total" style={{ marginTop: 6 }}>Total: {inrFull(editingPreview.total)}</div>
            </div>
            <div className="actions" style={{ marginTop: 8 }}>
              {editingPreview.pendingUpdate && (
                <button className="primary" onClick={async () => {
                  const { invoice: updated, totals } = await executeUpdateInvoice(editingPreview.invoice, editingPreview.pendingUpdate, company)
                  editingInvoiceRef.current = null
                  setEditingPreview(null)
                  setConfirmedBill(updated.invoiceNo)
                  setConfirmedInvoiceId(updated.id)
                  const msg = `Bill #${updated.invoiceNo} (${updated.customerName}) update ho gaya! Naya total ${inrFull(totals.grandTotal)} hai.`
                  setMessage(msg); await say(msg, false)
                }}><Icon name="check" size={14} /> Confirm & Save Bill</button>
              )}
              <button className="btn" onClick={() => { const id = editingPreview.invoice.id; onClose(); navigate('#/invoice?id=' + id) }}><Icon name="file" size={14} /> Preview / Open Bill</button>
              <button className="ghost" onClick={() => { editingInvoiceRef.current = null; setEditingPreview(null); setMessage('Edit band kar diya.') }}>Cancel</button>
            </div>
          </div>
        )}

        {confirmedBill && (!result || result.intent !== 'create_bill') && (
          <div className="card">
            <div className="vm-sec vm-accent">Result</div>
            <div className="status">Bill #{confirmedBill} update ho gaya.</div>
            <div className="actions" style={{ marginTop: 8 }}>
              <button className="primary" onClick={() => { onClose(); navigate(confirmedInvoiceId ? '#/invoice?id=' + confirmedInvoiceId : '#/invoices') }}><Icon name="share" size={14} /> View & Share Bill</button>
              <button className="ghost" onClick={() => { onClose(); navigate('#/invoices') }}>Bills list</button>
            </div>
          </div>
        )}

        {result && result.intent === 'create_bill' && (
          <div className="card">
            <div className="vm-sec">Understood</div>
            <div className="vm-block">
              <div className="vc-cust" style={{ marginBottom: 6 }}>Customer: <b>{result.customer.name || '—'}</b> {result.missing && result.missing.length > 0 && <span style={{ color: 'var(--danger)', fontSize: 12 }}> — {result.missing.join(', ')} chahiye</span>}</div>
              {result.items.map((it, i) => (
                <div className="vc-item" key={i}>
                  <span>{it.name}</span>
                  <span>{it.qty} {it.unit} × {inrFull(it.rate)}</span>
                </div>
              ))}
              {result.transport?.freight > 0 && <div className="vc-item"><span>Freight</span><span>{inrFull(result.transport.freight)}</span></div>}
              {result.transport?.vehicleNo && <div className="vc-item"><span>Vehicle</span><span>{result.transport.vehicleNo}</span></div>}
            </div>
            <div className="vm-sec vm-accent">Action</div>
            <div className="vm-block">
              {result.missing && result.missing.length > 0 ? (
                <div className="vc-total draft-total" style={{ borderTop: 0, paddingTop: 0 }}>Draft / Needs information</div>
              ) : (
                <div className="vc-total" style={{ borderTop: 0, paddingTop: 0 }}>Total: {inrFull(calcBill(result.items, { gstRate: company?.gstRate ?? 18, billType: result.billType || (company ? (result.customerGstin ? 'gst' : 'kaccha') : 'gst'), transport: result.transport || {} }).grandTotal)}</div>
              )}
              {!confirmedBill && result.missing && result.missing.length === 0 && (
                <div className="actions" style={{ marginTop: 8 }}>
                  <button className="primary" onClick={confirmCreate}><Icon name="check" size={14} /> Confirm & Create Bill</button>
                  <button className="ghost" onClick={() => { conversation.current.discard(convoIdRef.current); setDraftNote(''); setResult(null) }}>Cancel</button>
                </div>
              )}
              {confirmedBill && <div className="vm-sec vm-accent">Result</div>}
              {confirmedBill && <div className="status">Bill #{confirmedBill} ban gaya.</div>}
              {confirmedBill && (
                <div className="actions" style={{ marginTop: 8 }}>
                  <button className="primary" onClick={() => { onClose(); navigate(confirmedInvoiceId ? '#/invoice?id=' + confirmedInvoiceId : '#/invoices') }}><Icon name="share" size={14} /> View & Share Bill</button>
                  <button className="ghost" onClick={() => { onClose(); navigate('#/invoices') }}>Bills list</button>
                </div>
              )}
            </div>
          </div>
        )}

        {result && (result.intent === 'stock_entry' || result.intent === 'stock_query') && message && (
          <div className="card">
            <div className="vm-sec vm-accent">Result</div>
            <div className="answer" style={{ whiteSpace: 'pre-wrap' }}>{message}</div>
            {stockResult && stockResult.operation === 'query_stated' && (
              <div className="actions">
                <button className="primary" onClick={() => doStockSet(stockResult.currentName, stockResult.stated.qty, stockResult.stated.unit)}>Set to {stockResult.stated.qty} {stockResult.stated.unit}</button>
                <button className="ghost" onClick={() => setStockResult(null)}>Cancel</button>
              </div>
            )}
          </div>
        )}

        {result && ['query_outstanding', 'query_report', 'query_delivery'].includes(result.intent) && message && (
          <div className="card">
            <div className="vm-sec vm-accent">Result</div>
            <div className="answer" style={{ whiteSpace: 'pre-wrap' }}>{message}</div>
          </div>
        )}

        {result && result.intent === 'clarify' && message && (
          <div className="card">
            <div className="vm-sec" style={{ color: 'var(--danger)' }}>Needs more information</div>
            <div className="answer">{message}</div>
          </div>
        )}

        {financeDraft && (
          <div className="card">
            <div className="vm-sec vm-accent">Payment</div>
            <div className="answer" style={{ whiteSpace: 'pre-wrap' }}>{message}</div>
            <div className="actions" style={{ marginTop: 8 }}>
              <button className="primary" onClick={confirmPayment}><Icon name="check" size={14} /> Confirm & Record Payment</button>
              <button className="ghost" onClick={() => { conversation.current.get(convoIdRef.current) && (conversation.current.get(convoIdRef.current).finance = null); setFinanceDraft(null) }}>Cancel</button>
            </div>
          </div>
        )}

        {vehicleDraft && (
          <div className="card">
            <div className="vm-sec vm-accent">Vehicle</div>
            <div className="answer" style={{ whiteSpace: 'pre-wrap' }}>{message}</div>
            <div className="actions" style={{ marginTop: 8 }}>
              <button className="primary" onClick={confirmVehicle}><Icon name="check" size={14} /> Confirm & Add Vehicle</button>
              <button className="ghost" onClick={() => { conversation.current.get(convoIdRef.current) && (conversation.current.get(convoIdRef.current).vehicle = null); setVehicleDraft(null) }}>Cancel</button>
            </div>
          </div>
        )}

        {inventoryDraft && inventoryDraft.length > 0 && (
          <div className="card">
            <div className="vm-sec vm-accent">Inventory Review</div>
            <div className="answer" style={{ whiteSpace: 'pre-wrap' }}>{inventoryDraft.map((it) => it.name + ' ' + it.qty + ' ' + it.unit).join('\n')}</div>
            <div className="actions" style={{ marginTop: 8 }}>
              <button className="primary" onClick={confirmInventory}><Icon name="check" size={14} /> Commit Inventory</button>
              <button className="ghost" onClick={() => { conversation.current.exitContinuous(convoIdRef.current); setInventoryDraft(null) }}>Cancel</button>
            </div>
          </div>
        )}

        {!result && message && !busy && !listening && !financeDraft && !inventoryDraft && !batchDraft && !deleteTarget && (
          <div className="card">
            <div className="answer" style={{ whiteSpace: 'pre-wrap' }}>{message}</div>
            {needsBillType && (
              <div className="actions" style={{ marginTop: 10 }}>
                <button className="primary" onClick={() => { setTranscript('With GST'); handle('with gst') }}>With GST (Pakka)</button>
                <button className="ghost" onClick={() => { setTranscript('Without GST'); handle('without gst') }}>Without GST (Non-GST)</button>
              </div>
            )}
          </div>
        )}

        {batchDraft && (
          <div className="card">
            <div className="vm-sec vm-accent">BATCH PREVIEW ({batchDraft.invoices.length} {batchDraft.billType === 'kaccha' ? 'NON-GST' : 'GST'} BILLS)</div>
            <div className="ip-muted" style={{ marginBottom: 6 }}>
              Parties: <b>{batchDraft.parties.join(', ')}</b> · {batchDraft.startDate} → {batchDraft.endDate}
            </div>
            <div className="vc-total" style={{ paddingTop: 4, marginBottom: 8 }}>
              Batch Grand Total: {inrFull(batchDraft.grandTotal)} <span className="ip-muted" style={{ fontSize: 11 }}>(Target: {inrFull(batchDraft.targetAmount)})</span>
            </div>
            {batchDraft.stockWarnings && batchDraft.stockWarnings.length > 0 && (
              <div className="card warn" style={{ marginBottom: 8, padding: 8, fontSize: 12 }}>
                <b>Stock Warning (Non-blocking):</b>{' '}
                {batchDraft.stockWarnings.map((w) => `${w.itemName}: chahiye ${w.requiredQty} ${w.unit}, stock mein ${w.availableQty} ${w.unit}`).join(' | ')}
              </div>
            )}
            <div style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--border, #2a2f3a)', borderRadius: 8, padding: 6, marginBottom: 8 }}>
              {batchDraft.invoices.map((inv) => {
                const it = inv.items[0] || {}
                const isEditing = editingBatchIdx === inv.index
                return (
                  <div key={inv.tempId} style={{ padding: '6px 4px', borderBottom: '1px solid rgba(255,255,255,0.08)', fontSize: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span><b>#{inv.index}</b> {inv.customerName} · {inv.date}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <b>{inrFull(inv.totals?.grandTotal || 0)}</b>
                        <button type="button" className="btn btn-sm" style={{ padding: '2px 6px', fontSize: 11 }} onClick={() => setEditingBatchIdx(isEditing ? null : inv.index)}>
                          {isEditing ? 'Done' : 'Edit'}
                        </button>
                        <button type="button" className="del" onClick={() => removeBatchRow(inv.index)} title="Remove">
                          <Icon name="x" size={13} />
                        </button>
                      </div>
                    </div>
                    <div className="ip-muted" style={{ marginTop: 2 }}>
                      {inv.vehicleNo} ({inv.trips} trip{inv.trips > 1 ? 's' : ''}) · {it.qty} {it.unit} × {inrFull(it.rate)}
                      {batchDraft.billType === 'gst' && ` · GST ${inrFull((inv.totals?.cgst || 0) + (inv.totals?.sgst || 0) + (inv.totals?.igst || 0))}`}
                    </div>
                    {isEditing && (
                      <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                        <input type="date" className="input" style={{ fontSize: 11, padding: '3px 6px', width: 120 }} value={inv.date} onChange={(e) => updateBatchRowField(inv.index, 'date', e.target.value)} />
                        <input type="number" className="input" style={{ fontSize: 11, padding: '3px 6px', width: 70 }} value={it.qty} onChange={(e) => updateBatchRowField(inv.index, 'qty', e.target.value)} placeholder="Qty" />
                        <input type="number" className="input" style={{ fontSize: 11, padding: '3px 6px', width: 70 }} value={it.rate} onChange={(e) => updateBatchRowField(inv.index, 'rate', e.target.value)} placeholder="Rate" />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
            <div className="ip-muted" style={{ fontSize: 11, marginBottom: 6 }}>
              Voice/Text edit: "bill 3 ki date 6 Dec kar do" · "Party wala hata do"
            </div>
            <div className="actions">
              <button className="primary" onClick={confirmBatch}><Icon name="check" size={14} /> Confirm & Save All ({batchDraft.invoices.length})</button>
              <button className="ghost" onClick={() => { setBatchDraft(null); setMessage('Batch cancel kar diya.') }}>Cancel</button>
            </div>
          </div>
        )}

        {batchResult && (
          <div className="card">
            <div className="vm-sec vm-accent">BATCH SAVED</div>
            <div className="status">{batchResult.invoices.length} bills save ho gaye — {inrFull(batchResult.grandTotal)} ({batchResult.tripsCreated} trips)</div>
            <div className="actions" style={{ marginTop: 8 }}>
              <button className="primary" onClick={() => { onClose(); navigate('#/invoices') }}><Icon name="list" size={14} /> View All Bills</button>
            </div>
          </div>
        )}

        {deleteTarget && (
          <div className="card">
            <div className="vm-sec" style={{ color: 'var(--danger)' }}>CONFIRM DELETE (ZERO GAP)</div>
            <div className="answer" style={{ whiteSpace: 'pre-wrap', marginBottom: 8 }}>{message}</div>
            <div className="actions">
              <button className="btn btn-danger" onClick={confirmDeleteInvoice}><Icon name="trash" size={14} /> Haan, Delete karo</button>
              <button className="ghost" onClick={() => { setDeleteTarget(null); setMessage('Delete cancel kar diya.') }}>Cancel</button>
            </div>
          </div>
        )}

        {upiOpen && <UpiQrModal open={upiOpen} onClose={() => setUpiOpen(false)} company={company} amount={upiAmount} txnRef={confirmedInvoiceId ? 'Inv-' + confirmedInvoiceId : ''} />}
      </div>
    </div>
  )
}
