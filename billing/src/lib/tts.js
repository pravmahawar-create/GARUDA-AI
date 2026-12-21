import { Capacitor } from '@capacitor/core'
import { TextToSpeech } from '@capacitor-community/text-to-speech'
import { getBillingAuthHeaders, clearDeviceToken } from './sync.js'

const MUTE_KEY = 'garuda_tts_muted'
const MODE_KEY = 'garuda_tts_mode' // 'swara' | 'device'
const DEFAULT_API_BASE = ((typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_BASE) || '').replace(/\/$/, '')
const ttsCache = new Map()
const TTS_CACHE_MAX = 80

let memoryMuted = false
let memoryMode = 'swara'
let lastTtsEngine = 'device-hindi'
let lastTtsNotice = ''
let activeAudio = null
let activeAudioUrl = null
let activeAbort = null
let speechSeq = 0

export function isTtsMuted() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(MUTE_KEY) === '1'
  } catch {
    // ignore
  }
  return memoryMuted
}

export function setTtsMuted(muted) {
  memoryMuted = Boolean(muted)
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0')
    }
  } catch {
    // ignore
  }
}

export function getTtsMode() {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(MODE_KEY) || memoryMode
    }
  } catch {
    // ignore
  }
  return memoryMode
}

export function setTtsMode(mode) {
  memoryMode = mode === 'device' ? 'device' : 'swara'
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MODE_KEY, memoryMode)
    }
  } catch {
    // ignore
  }
}

export function getLastTtsEngine() {
  return lastTtsEngine
}

function resolveApiBase(opts = {}) {
  if (opts.apiBase) return String(opts.apiBase).replace(/\/$/, '')
  if (DEFAULT_API_BASE) return DEFAULT_API_BASE
  try {
    if (typeof localStorage !== 'undefined') {
      return String(localStorage.getItem('garuda_api_base') || '').replace(/\/$/, '')
    }
  } catch {
    // ignore
  }
  return ''
}

function cleanupActiveAudio() {
  if (activeAbort) {
    try { activeAbort.abort() } catch {}
    activeAbort = null
  }
  if (activeAudio) {
    try {
      activeAudio.pause()
      activeAudio.src = ''
    } catch {}
    activeAudio = null
  }
  if (activeAudioUrl) {
    try { URL.revokeObjectURL(activeAudioUrl) } catch {}
    activeAudioUrl = null
  }
}

export async function stopSpeaking() {
  speechSeq += 1
  cleanupActiveAudio()
  try {
    if (Capacitor.isNativePlatform()) {
      await TextToSpeech.stop().catch(() => {})
    }
  } catch {
    // ignore
  }
  try {
    if (typeof window !== 'undefined' && window.speechSynthesis) {
      window.speechSynthesis.cancel()
    }
  } catch {
    // ignore
  }
}

function pickWebVoice(lang) {
  try {
    if (typeof window === 'undefined' || !window.speechSynthesis) return null
    const voices = window.speechSynthesis.getVoices() || []
    if (!voices.length) return null
    const target = String(lang || 'hi-IN').toLowerCase()
    const swara = voices.find((v) => /swara|hia|hid|hie|google.*hindi/i.test(String(v.name || '')) && String(v.lang || '').toLowerCase().startsWith('hi'))
    if (swara) return swara
    const exact = voices.find((v) => String(v.lang).toLowerCase() === target)
    if (exact) return exact
    const prefix = target.split('-')[0]
    return voices.find((v) => String(v.lang).toLowerCase().startsWith(prefix)) ||
      voices.find((v) => /hi|en-in/i.test(v.lang)) ||
      null
  } catch {
    return null
  }
}

let cachedNativeVoices = null

export function normalizeForSpeech(text) {
  return String(text || '')
    .replace(/₹\s*([0-9,]+(?:\.\d+)?)/g, (_, num) => num.replace(/,/g, '') + ' rupaye ')
    .replace(/₹/g, ' rupaye ')
    .replace(/#\s*(\d+)/g, ' number $1 ')
    .replace(/#/g, ' number ')
    .replace(/\b(\d+)\s*mm\b/gi, '$1 mm ')
    .replace(/\bkg\b/gi, ' kilo ')
    .replace(/\bqtl\b/gi, ' quintal ')
    .replace(/\bpcs\b/gi, ' piece ')
    .replace(/\bGSTIN\b/g, 'G S T I N')
    .replace(/\bUPI\b/g, 'U P I')
    .replace(/\bQR\b/g, 'Q R')
    .replace(/[•|→—]+/g, ', ')
    .replace(/[*_`~]/g, '')
    .replace(/\n+/g, '. ')
    .replace(/\s+/g, ' ')
    .trim()
}

function splitSpeechChunks(text, maxLen = 175) {
  const clean = String(text || '').trim()
  if (clean.length <= maxLen) return [clean]
  const parts = clean.split(/(?<=[.!?।,])\s+/)
  const chunks = []
  let cur = ''
  for (const p of parts) {
    if (!p) continue
    if ((cur + ' ' + p).trim().length <= maxLen) {
      cur = (cur + ' ' + p).trim()
    } else {
      if (cur) chunks.push(cur)
      if (p.length <= maxLen) {
        cur = p
      } else {
        // Hard split very long clause by words
        const words = p.split(/\s+/)
        let sub = ''
        for (const w of words) {
          if ((sub + ' ' + w).trim().length <= maxLen) sub = (sub + ' ' + w).trim()
          else { if (sub) chunks.push(sub); sub = w }
        }
        cur = sub
      }
    }
  }
  if (cur) chunks.push(cur)
  return chunks.length ? chunks : [clean.slice(0, maxLen)]
}

function playAudioUrl(url, mySeq, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    if (mySeq !== speechSeq) return reject(new Error('cancelled'))
    if (typeof Audio === 'undefined') return reject(new Error('no_audio'))
    const audio = new Audio(url)
    activeAudio = audio
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        reject(new Error('audio_timeout'))
      }
    }, timeoutMs)

    audio.onended = () => {
      clearTimeout(timer)
      if (!settled) { settled = true; resolve(true) }
    }
    audio.onerror = () => {
      clearTimeout(timer)
      if (!settled) { settled = true; reject(new Error('audio_error')) }
    }
    audio.oncanplaythrough = () => {
      clearTimeout(timer)
    }
    const p = audio.play()
    if (p && typeof p.then === 'function') {
      p.then(() => {
        clearTimeout(timer)
      }).catch((err) => {
        clearTimeout(timer)
        if (!settled) { settled = true; reject(err || new Error('play_blocked')) }
      })
    }
  })
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    if (typeof FileReader === 'undefined') return reject(new Error('no_filereader'))
    const reader = new FileReader()
    reader.onloadend = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('filereader_error'))
    reader.readAsDataURL(blob)
  })
}

function setTtsCache(key, blob) {
  if (!key || !blob) return
  if (ttsCache.has(key)) ttsCache.delete(key)
  else if (ttsCache.size >= TTS_CACHE_MAX) {
    const oldest = ttsCache.keys().next().value
    if (oldest !== undefined) ttsCache.delete(oldest)
  }
  ttsCache.set(key, blob)
}

async function playCachedBlob(blob, mySeq) {
  if (!blob || blob.size < 200 || mySeq !== speechSeq) return false
  let url = ''
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    url = URL.createObjectURL(blob)
    activeAudioUrl = url
  } else if (typeof FileReader !== 'undefined') {
    url = await blobToDataUrl(blob)
  }
  if (!url || mySeq !== speechSeq) return false
  await playAudioUrl(url, mySeq, 12000)
  lastTtsEngine = 'swara-neural'
  return true
}

function warmSwaraCache(clean, apiBase) {
  if (typeof fetch === 'undefined' || !apiBase || !clean) return
  const key = clean.slice(0, 880)
  if (ttsCache.has(key)) return
  Promise.resolve().then(async () => {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), 8000) : null
    try {
      const headers = await getBillingAuthHeaders(apiBase)
      const res = await fetch(apiBase + '/api/billing/tts', {
        method: 'POST',
        headers,
        body: JSON.stringify({ text: key, voice: 'hi-IN-SwaraNeural' }),
        ...(controller ? { signal: controller.signal } : {})
      })
      if (timer) clearTimeout(timer)
      if (!res.ok) return
      const blob = await res.blob()
      if (blob && blob.size >= 200) setTtsCache(key, blob)
    } catch {
      if (timer) clearTimeout(timer)
    }
  })
}

async function speakViaSwaraBackend(clean, apiBase, mySeq) {
  if (typeof fetch === 'undefined') {
    return false
  }
  const cacheKey = clean.slice(0, 880)
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController()
    activeAbort = controller
    const timer = setTimeout(() => controller.abort(), 8000)
    try {
      const headers = await getBillingAuthHeaders(apiBase)
      const res = await fetch(apiBase + '/api/billing/tts', {
        method: 'POST',
        headers,
        body: JSON.stringify({ text: cacheKey, voice: 'hi-IN-SwaraNeural' }),
        signal: controller.signal
      })
      clearTimeout(timer)
      if (res.status === 401 && attempt === 0) {
        await clearDeviceToken()
        continue
      }
      if (res.status === 429) {
        lastTtsNotice = 'Aaj ki online voice limit poori ho gayi hai. Offline voice chal rahi hai.'
        return false
      }
      if (!res.ok || mySeq !== speechSeq) return false
      lastTtsNotice = ''
      const blob = await res.blob()
      if (!blob || blob.size < 200 || mySeq !== speechSeq) return false
      setTtsCache(cacheKey, blob)
      return await playCachedBlob(blob, mySeq)
    } catch {
      clearTimeout(timer)
      return false
    }
  }
  return false
}

async function speakViaSwaraCloud(clean, lang, mySeq) {
  if (typeof Audio === 'undefined') return false
  const tl = String(lang || 'hi-IN').toLowerCase().startsWith('en') ? 'en-in' : 'hi'
  const chunks = splitSpeechChunks(clean, 175)
  for (const chunk of chunks) {
    if (mySeq !== speechSeq) return false
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(chunk)}&tl=${tl}&client=tw-ob`
    try {
      await playAudioUrl(url, mySeq, 2500)
      lastTtsEngine = 'swara-cloud'
    } catch {
      return false
    }
  }
  return true
}

async function pickNativeVoice(lang) {
  try {
    if (!cachedNativeVoices && typeof TextToSpeech.getSupportedVoices === 'function') {
      const res = await TextToSpeech.getSupportedVoices()
      cachedNativeVoices = (res && Array.isArray(res.voices)) ? res.voices : []
    }
    const voices = cachedNativeVoices || []
    if (!voices.length) return undefined
    const target = String(lang || 'hi-IN').toLowerCase()
    const score = (v) => {
      const vl = String(v.lang || '').toLowerCase()
      const vn = String(v.name || '').toLowerCase()
      let s = 0
      if (vl === target) s += 50
      else if (vl === 'hi-in' || vl === 'en-in') s += 30
      else if (vl.startsWith('hi') || vl.includes('-in')) s += 15
      // Prioritize natural Indian female voices (Swara / Google Hindi hia/hid/hie)
      if (/swara|hia|hid|hie|lekha|neerja/i.test(vn)) s += 35
      if (/hi-in-x-hi|en-in-x-en|google|india|indian/i.test(vn)) s += 20
      if (v.localService) s += 5
      return s
    }
    let bestIdx = -1
    let bestScore = 0
    voices.forEach((v, i) => {
      const sc = score(v)
      if (sc > bestScore) { bestScore = sc; bestIdx = i }
    })
    return bestIdx >= 0 ? bestIdx : undefined
  } catch {
    return undefined
  }
}

export function getTtsStatus() {
  return {
    engine: lastTtsEngine,
    isFallback: lastTtsEngine !== 'swara-neural',
    notice: lastTtsNotice
  }
}

export async function speak(text, opts = {}) {
  const clean = normalizeForSpeech(text)
  if (!clean || isTtsMuted()) return false

  const mySeq = ++speechSeq
  cleanupActiveAudio()

  const lang = opts.lang || 'hi-IN'
  const rate = Number(opts.rate) || 1.12
  const pitch = Number(opts.pitch) || 1.04
  const online = typeof navigator !== 'undefined' && navigator.onLine !== false
  const cacheKey = clean.slice(0, 880)

  // 1. Primary: Cached Swara AI Neural Voice (<5ms), or non-blocking cache warm-up on native/web
  if (online && !opts.forceOffline && getTtsMode() !== 'device') {
    const apiBase = resolveApiBase(opts)
    if (apiBase) {
      if (ttsCache.has(cacheKey)) {
        try {
          const hit = ttsCache.get(cacheKey)
          ttsCache.delete(cacheKey)
          ttsCache.set(cacheKey, hit)
          const ok = await playCachedBlob(hit, mySeq)
          if (ok) return true
        } catch {
          // Fall through to native/web TTS
        }
      } else if (Capacitor.isNativePlatform() || (typeof window !== 'undefined' && window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined')) {
        // Speak immediately via device TTS without 2.7s cold edge-tts wait; warm cache in background
        warmSwaraCache(clean, apiBase)
      } else {
        const ok = await speakViaSwaraBackend(clean, apiBase, mySeq)
        if (ok) return true
      }
    }
  }

  if (mySeq !== speechSeq) return false

  // 2. Fallback: Native Android/iOS Capacitor TTS
  if (Capacitor.isNativePlatform()) {
    const voice = await pickNativeVoice(lang)
    try {
      await TextToSpeech.stop().catch(() => {})
      await TextToSpeech.speak({
        text: clean,
        lang,
        rate,
        pitch,
        volume: 1.0,
        category: 'ambient',
        ...(voice !== undefined ? { voice } : {})
      })
      lastTtsEngine = 'device-hindi-fallback'
      return true
    } catch {
      try {
        await TextToSpeech.speak({
          text: clean,
          lang: 'en-IN',
          rate,
          pitch,
          volume: 1.0
        })
        lastTtsEngine = 'device-hindi-fallback'
        return true
      } catch {
        // Fall through to Web Speech API
      }
    }
  }

  // 3. Fallback: Web Speech Synthesis
  try {
    if (typeof window !== 'undefined' && window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined') {
      window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(clean)
      u.lang = lang
      u.rate = rate
      u.pitch = pitch
      const voice = pickWebVoice(lang)
      if (voice) u.voice = voice
      window.speechSynthesis.speak(u)
      lastTtsEngine = 'web-speech-fallback'
      return true
    }
  } catch {
    // ignore
  }

  // 4. Last-resort fallback: Cloud Hindi TTS (translate.google.com)
  if (online && !opts.forceOffline && getTtsMode() !== 'device' && mySeq === speechSeq) {
    const cloudOk = await speakViaSwaraCloud(clean, lang, mySeq)
    if (cloudOk) {
      lastTtsEngine = 'swara-cloud-fallback'
      return true
    }
  }
  return false
}
