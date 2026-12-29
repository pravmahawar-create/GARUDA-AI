// Native Android Media & 3-Tier Back-Stack Bridge for GARUDA TradeOS
// Uses window.GarudaNative (MainActivity.java) on Android APK for:
//   - Direct Camera capture (ACTION_IMAGE_CAPTURE, never gallery)
//   - Real Document/File Picker (ACTION_OPEN_DOCUMENT for PDF + Images + JSON)
//   - 3-Tier Hardware Back Cascade with clean exit
// Gracefully falls back to standard HTML inputs on desktop/mobile web browsers.

const pendingMediaCallbacks = new Map()
const backStack = []

function makeCallbackId() {
  return `gm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

export function isNativeAndroidBridge() {
  return typeof window !== 'undefined' && Boolean(window.GarudaNative)
}

function base64ToFile(base64, name, mimeType) {
  const binStr = atob(base64)
  const len = binStr.length
  const bytes = new Uint8Array(len)
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binStr.charCodeAt(i)
  }
  return new File([bytes], name || `file_${Date.now()}`, { type: mimeType || 'application/octet-stream' })
}

if (typeof window !== 'undefined') {
  window.__garudaOnNativeMediaResult = (payload) => {
    const cbId = payload?.callbackId
    const entry = cbId ? pendingMediaCallbacks.get(cbId) : null
    if (!entry) return
    pendingMediaCallbacks.delete(cbId)

    if (!payload.ok) {
      if (payload.cancelled) {
        entry.resolve([])
      } else {
        entry.reject(new Error(payload.error || 'Media capture fail hua'))
      }
      return
    }

    try {
      const files = (payload.files || []).map((f) => base64ToFile(f.base64, f.name, f.mimeType))
      entry.resolve(files)
    } catch (err) {
      entry.reject(err)
    }
  }
}

/**
 * Open the real Android Camera directly (never gallery).
 * Resolves to File[] (empty if user cancelled).
 */
export function captureNativePhoto(fallbackInputRef = null) {
  if (isNativeAndroidBridge() && typeof window.GarudaNative.openCamera === 'function') {
    return new Promise((resolve, reject) => {
      const cbId = makeCallbackId()
      pendingMediaCallbacks.set(cbId, { resolve, reject })
      try {
        window.GarudaNative.openCamera(cbId)
      } catch (err) {
        pendingMediaCallbacks.delete(cbId)
        reject(err)
      }
    })
  }
  if (fallbackInputRef?.current) {
    fallbackInputRef.current.click()
  }
  return Promise.resolve([])
}

/**
 * Open the real Android Document / File Manager (supports PDF + Images + JSON).
 * Resolves to File[] (empty if user cancelled).
 */
export function pickNativeFiles({
  mimeSpec = 'image/*,application/pdf',
  multiple = true,
  fallbackInputRef = null
} = {}) {
  if (isNativeAndroidBridge() && typeof window.GarudaNative.openFilePicker === 'function') {
    return new Promise((resolve, reject) => {
      const cbId = makeCallbackId()
      pendingMediaCallbacks.set(cbId, { resolve, reject })
      try {
        window.GarudaNative.openFilePicker(cbId, mimeSpec, Boolean(multiple))
      } catch (err) {
        pendingMediaCallbacks.delete(cbId)
        reject(err)
      }
    })
  }
  if (fallbackInputRef?.current) {
    fallbackInputRef.current.click()
  }
  return Promise.resolve([])
}

/**
 * Exit Android app cleanly on double-back at Home root.
 */
export function exitNativeApp() {
  if (isNativeAndroidBridge() && typeof window.GarudaNative.exitApp === 'function') {
    window.GarudaNative.exitApp()
    return true
  }
  return false
}

const pendingHttpCallbacks = new Map()

if (typeof window !== 'undefined') {
  window.__garudaOnNativeHttpResult = (payload) => {
    const cbId = payload?.callbackId
    const entry = cbId ? pendingHttpCallbacks.get(cbId) : null
    if (!entry) return
    pendingHttpCallbacks.delete(cbId)
    if (!payload.ok) {
      entry.reject(new Error(payload.error || 'Native HTTP request failed'))
      return
    }
    const status = Number(payload.status) || 0
    const body = String(payload.body || '')
    entry.resolve({
      ok: status >= 200 && status < 300,
      status,
      text: async () => body,
      json: async () => JSON.parse(body || '{}')
    })
  }
}

/**
 * CORS-proof fetch: inside Android APK uses MainActivity HttpURLConnection directly.
 * On desktop/mobile web browsers uses standard window.fetch.
 */
export function smartFetch(url, options = {}, customFetch = null) {
  if (customFetch) return customFetch(url, options)
  if (isNativeAndroidBridge() && typeof window.GarudaNative.httpRequest === 'function') {
    return new Promise((resolve, reject) => {
      const cbId = makeCallbackId()
      pendingHttpCallbacks.set(cbId, { resolve, reject })
      try {
        const method = String(options.method || 'GET').toUpperCase()
        const headersJson = JSON.stringify(options.headers || {})
        const bodyStr = typeof options.body === 'string' ? options.body : ''
        window.GarudaNative.httpRequest(cbId, method, String(url), headersJson, bodyStr)
      } catch (err) {
        pendingHttpCallbacks.delete(cbId)
        reject(err)
      }
    })
  }
  if (typeof fetch === 'function') return fetch(url, options)
  return Promise.reject(new Error('Network client unavailable'))
}

// ---- LIFO Nested Modal / Drawer Back Stack ----
// Allows any sub-modal (confirm dialog, audit drawer, company editor, etc.)
// to consume the Back button before closing its parent screen.
export function pushBackHandler(handler) {
  if (typeof handler !== 'function') return () => {}
  const entry = { handler }
  backStack.push(entry)
  return () => {
    const idx = backStack.lastIndexOf(entry)
    if (idx >= 0) backStack.splice(idx, 1)
  }
}

export function runTopBackHandler() {
  while (backStack.length > 0) {
    const entry = backStack[backStack.length - 1]
    if (!entry || typeof entry.handler !== 'function') {
      backStack.pop()
      continue
    }
    const handled = entry.handler()
    if (handled !== false) return true
    backStack.pop()
  }
  return false
}

export function clearBackHandlers() {
  backStack.length = 0
}
