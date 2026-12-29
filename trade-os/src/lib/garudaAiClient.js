// Sovereign Online Vision & Chat AI Client for GARUDA TradeOS
// Supports Option A (GARUDA Cloudflare Worker Proxy) + upgraded BYOK fallback slots.
// Proxy PIN and API keys are stored ONLY in localStorage (never hardcoded, never in backups, never logged).
import { parseGarudaAction } from './garudaLocalBrain.js'
import { smartFetch } from './nativeMedia.js'

const STORAGE_KEY = 'garuda_ai_config_v1'

export const DEFAULT_PROXY_URL = 'https://garuda-tradeos-ai-proxy.garudaos.workers.dev'

export const DEFAULT_CONFIG = {
  mode: 'auto', // 'auto' | 'offline' | 'online'
  proxyUrl: DEFAULT_PROXY_URL,
  proxyPin: '',
  apiKey: '',
  endpoint: '',
  model: '',
  format: 'auto'
}

function normalizeMode(m) {
  return m === 'offline' || m === 'online' || m === 'auto' ? m : 'auto'
}

export function sanitizeProxyUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '').replace(/\.worker\.dev(?=\/|$)/i, '.workers.dev')
  if (!s || s.includes('your-name.workers.dev')) return DEFAULT_PROXY_URL
  return s
}

export function loadAiConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_CONFIG }
    const parsed = JSON.parse(raw)
    return {
      mode: normalizeMode(parsed?.mode),
      proxyUrl: sanitizeProxyUrl(parsed?.proxyUrl),
      proxyPin: typeof parsed?.proxyPin === 'string' ? parsed.proxyPin.trim() : '',
      apiKey: typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '',
      endpoint: typeof parsed?.endpoint === 'string' ? parsed.endpoint.trim() : '',
      model: typeof parsed?.model === 'string' ? parsed.model.trim() : '',
      format: parsed?.format === 'standard' || parsed?.format === 'direct_vision' ? parsed.format : 'auto'
    }
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

export function saveAiConfig(cfg) {
  const clean = {
    mode: normalizeMode(cfg?.mode),
    proxyUrl: sanitizeProxyUrl(cfg?.proxyUrl),
    proxyPin: String(cfg?.proxyPin || '').trim(),
    apiKey: String(cfg?.apiKey || '').trim(),
    endpoint: String(cfg?.endpoint || '').trim(),
    model: String(cfg?.model || '').trim(),
    format: cfg?.format === 'standard' || cfg?.format === 'direct_vision' ? cfg.format : 'auto'
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(clean))
  return clean
}

export function clearAiConfig() {
  localStorage.removeItem(STORAGE_KEY)
}

export function hasAiConfig() {
  const cfg = loadAiConfig()
  return Boolean(cfg.proxyUrl || cfg.apiKey)
}

export function hasProxyConfig() {
  return Boolean(loadAiConfig().proxyUrl)
}

/**
 * Compress image files client-side (max 1600px, JPEG 0.82) for fast upload.
 * Non-image files (e.g. PDF) are read directly as base64.
 */
export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('File read nahi ho payi'))
    reader.readAsDataURL(file)
  })
}

export async function prepareAttachment(file) {
  if (!file) throw new Error('Empty file')
  const mime = file.type || (file.name?.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream')
  const isImage = mime.startsWith('image/')
  const isPdf = mime === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf')

  if (!isImage && !isPdf) {
    throw new Error('Sirf Image (JPG/PNG/WEBP) ya PDF file attach karein')
  }

  const rawDataUrl = await readFileAsDataUrl(file)
  let finalDataUrl = rawDataUrl
  let finalMime = isPdf ? 'application/pdf' : mime

  if (isImage && typeof document !== 'undefined' && typeof Image !== 'undefined') {
    try {
      const compressed = await compressImageDataUrl(rawDataUrl, 1600, 0.82)
      if (compressed) {
        finalDataUrl = compressed
        finalMime = 'image/jpeg'
      }
    } catch {
      // keep original data URL if canvas compression fails
    }
  }

  const commaIdx = finalDataUrl.indexOf(',')
  const base64 = commaIdx >= 0 ? finalDataUrl.slice(commaIdx + 1) : finalDataUrl
  const sizeBytes = Math.round((base64.length * 3) / 4)
  const sizeWarning = isPdf && sizeBytes > 15 * 1024 * 1024
    ? `PDF size ${(sizeBytes / (1024 * 1024)).toFixed(1)} MB hai — kuch endpoints itni badi file reject kar sakte hain.`
    : ''

  return {
    id: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: file.name || (isPdf ? 'document.pdf' : 'image.jpg'),
    mimeType: finalMime,
    kind: isPdf ? 'pdf' : 'image',
    sizeBytes,
    sizeWarning,
    dataUrl: finalDataUrl,
    base64
  }
}

function compressImageDataUrl(dataUrl, maxDim = 1600, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      let { width, height } = img
      if (!width || !height) return reject(new Error('Invalid dimensions'))
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height)
        width = Math.round(width * scale)
        height = Math.round(height * scale)
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) return reject(new Error('No 2d context'))
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(img, 0, 0, width, height)
      resolve(canvas.toDataURL('image/jpeg', quality))
    }
    img.onerror = () => reject(new Error('Image decode failed'))
    img.src = dataUrl
  })
}

export function buildSystemPrompt(dbContext) {
  const pack = dbContext?.industryPack
  const industryLine = pack?.aiPromptHint
    ? `Active Business Type: ${pack.name} (${pack.id}). ${pack.aiPromptHint}`
    : `Default Business Context: ${dbContext?.companyName || 'GARUDA TradeOS'}.`
  return [
    `Tumhari pehchan: "Mai GARUDA hoon" — GARUDA TradeOS ka sovereign AI assistant.`,
    `Hamesha natural, clear aur polite Roman Hindi (Hinglish) mein jawab do.`,
    `Kabhi bhi kisi third-party AI vendor ka naam mat lena.`,
    industryLine,
    `Core Governance Law: "agent = draft boss, owner = final lock". Tum SIRF draft actions banaoge; koi bhi database change owner ke confirmation ke bina execute nahi hoga.`,
    `User ke business ka live summary context (secret-free):`,
    JSON.stringify(dbContext || {}),
    ``,
    `UNIFIED ACTION SCHEMAS — Chahe user Image/Camera/PDF attach kare YA plain text command likhe, ek chhote saaf Hinglish reply ke saath HAMESHA fenced \`\`\`garuda_action JSON block return karo:`,
    `1) load_quick_bill (Pakka GST ya Kaccha bill draft):`,
    `\`\`\`garuda_action`,
    `{ "type": "load_quick_bill", "billType": "gst", "partyName": "", "partyGstin": "", "partyAddress": "", "placeOfDelivery": "", "deliveryDate": "", "vehicleNo": "", "poNo": "", "notes": "", "items": [{ "name": "", "qty": 1, "unit": "MT", "rate": 0, "gstRate": 18, "hsn": "" }] }`,
    `\`\`\``,
    `2) add_new_party (Nayi party visiting card / text):`,
    `\`\`\`garuda_action`,
    `{ "type": "add_new_party", "name": "", "mobile": "", "gstin": "", "address": "" }`,
    `\`\`\``,
    `3) edit_party (Existing party update):`,
    `\`\`\`garuda_action`,
    `{ "type": "edit_party", "partyId": "", "name": "", "mobile": "", "gstin": "", "address": "" }`,
    `\`\`\``,
    `4) record_payment (Party/Invoice payment receipt):`,
    `\`\`\`garuda_action`,
    `{ "type": "record_payment", "partyId": "", "partyName": "", "invoiceId": "", "invoiceNo": "", "amount": 0, "mode": "Cash", "note": "" }`,
    `\`\`\``,
    `5) update_stock (Product stock adjustment):`,
    `\`\`\`garuda_action`,
    `{ "type": "update_stock", "productId": "", "productName": "", "currentStock": 0, "newStockQty": 0, "unit": "kg" }`,
    `\`\`\``,
    `6) mark_commission_paid (Agent commission paid mark):`,
    `\`\`\`garuda_action`,
    `{ "type": "mark_commission_paid", "entryId": "", "agentId": "", "agentName": "", "invoiceNo": "", "amount": 0, "status": "paid" }`,
    `\`\`\``,
    `7) revoke_invoice (Bill cancel / restore):`,
    `\`\`\`garuda_action`,
    `{ "type": "revoke_invoice", "invoiceId": "", "invoiceNo": "", "mode": "revoke", "reason": "" }`,
    `\`\`\``,
    `8) delete_invoice (Bill delete draft — requires owner confirmation):`,
    `\`\`\`garuda_action`,
    `{ "type": "delete_invoice", "invoiceId": "", "invoiceNo": "", "allowPakkaOverride": false }`,
    `\`\`\``,
    `Safety rules:`,
    `- Kabhi bhi auto-save hone ka daawa mat karo — hamesha batao ki owner review karke **Owner Confirm & Execute** dabayega.`,
    `- Pakka GST bill ke liye "billType": "gst", Kaccha/Estimate ke liye "billType": "kaccha" rakho.`,
    pack?.id && pack.id !== 'building_materials'
      ? `- Business default GST rate: ${pack.defaultGstRate}% (HSN/SAC hint: ${pack.defaultHsn}). Units: ${(pack.units || []).join(', ')}. Unknown numeric values ko 0 rakho aur kabhi hallucinate mat karo.`
      : `- Steel/Sariya default gstRate 18 (HSN 72142090), Cement default gstRate 28 (HSN 25232930). Unknown numeric values ko 0 rakho aur kabhi hallucinate mat karo.`,
    `- Sirf context mein maujood real party/agent/product IDs use karo; agar ID confirm na ho to "" chhodo.`
  ].join('\n')
}

function redactSecrets(detail, secretValues = []) {
  let out = String(detail || '').trim()
  for (const s of secretValues) {
    if (s && s.length >= 4) out = out.split(s).join('[REDACTED]')
  }
  return out.replace(/(sk-|gsk_|AIza|nvapi-)[A-Za-z0-9_-]{8,}/g, '[REDACTED]').slice(0, 220)
}

async function formatHttpError(res, endpoint, model, secrets = []) {
  let detail = ''
  try {
    const raw = await res.text()
    try {
      const parsed = JSON.parse(raw)
      detail = String(parsed?.error?.message || parsed?.message || parsed?.error || '').trim()
    } catch {
      detail = String(raw || '').trim()
    }
  } catch {
    detail = ''
  }
  detail = redactSecrets(detail, secrets)
  let host = ''
  try {
    host = new URL(endpoint).host
  } catch {
    host = String(endpoint || '').slice(0, 60)
  }
  const head =
    res.status === 401
      ? `Auth fail / galat key ya PIN (401)`
      : res.status === 413
      ? `File ya request bahut badi hai (413)`
      : res.status === 429
      ? `Quota/credits khatam hai (429)`
      : res.status === 404
      ? `Endpoint ya Model nahi mila (404)`
      : `Connection error (${res.status})`
  return [
    `**${head}**`,
    `Host: \`${host}\`${model ? ` · Model: \`${model}\`` : ''}`,
    detail ? `Detail: ${detail}` : ''
  ]
    .filter(Boolean)
    .join('\n')
}

function isAllowedEndpointUrl(rawUrl) {
  const s = String(rawUrl || '').trim()
  if (!s) return false
  try {
    const u = new URL(s)
    if (u.protocol === 'https:') return true
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true
    return false
  } catch {
    return false
  }
}

export function resolveAutoConfig(rawCfg) {
  const cfg = { ...DEFAULT_CONFIG, ...rawCfg }
  const key = String(cfg.apiKey || '').trim()
  const epRaw = String(cfg.endpoint || '').trim()
  const model = String(cfg.model || '').trim()
  const selfOrigin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : ''
  const ep = selfOrigin && epRaw.replace(/\/+$/, '') === selfOrigin.replace(/\/+$/, '') ? '' : epRaw
  cfg.endpoint = ep
  cfg.proxyUrl = String(cfg.proxyUrl || '').trim().replace(/\/+$/, '')

  if (!ep && key) {
    if (key.startsWith('AIza')) {
      cfg.format = cfg.format === 'auto' ? 'direct_vision' : cfg.format
      if (!model) cfg.model = 'gemini-2.5-flash'
    } else if (key.startsWith('gsk_')) {
      cfg.format = cfg.format === 'auto' ? 'standard' : cfg.format
      cfg.endpoint = 'https://api.groq.com/openai/v1/chat/completions'
      if (!model) cfg.model = 'qwen/qwen3.8-27b'
    } else if (key.startsWith('sk-or-')) {
      cfg.format = cfg.format === 'auto' ? 'standard' : cfg.format
      cfg.endpoint = 'https://openrouter.ai/api/v1/chat/completions'
      if (!model) cfg.model = 'google/gemini-2.5-flash-lite'
    } else if (key.startsWith('sk-')) {
      cfg.format = cfg.format === 'auto' ? 'standard' : cfg.format
      cfg.endpoint = 'https://api.openai.com/v1/chat/completions'
      if (!model) cfg.model = 'gpt-4o-mini'
    }
  }
  return cfg
}

function detectFormat(cfg) {
  if (cfg.format === 'direct_vision') return 'direct_vision'
  if (cfg.format === 'standard') return 'standard'
  const ep = String(cfg.endpoint || '').toLowerCase()
  if (ep.includes(':generatecontent') || ep.includes('generativelanguage')) {
    return 'direct_vision'
  }
  return 'standard'
}

async function callGarudaProxy({ cfg, prompt, attachments, systemText, history, doFetch }) {
  const baseUrl = cfg.proxyUrl.replace(/\/+$/, '')
  if (!isAllowedEndpointUrl(baseUrl)) {
    return {
      ok: false,
      reply: 'Kripya valid **https://** GARUDA Proxy URL enter karein (Settings → AI Connection).',
      action: null
    }
  }
  const url = baseUrl.endsWith('/v1/chat') ? baseUrl : `${baseUrl}/v1/chat`
  const headers = { 'Content-Type': 'application/json' }
  if (cfg.proxyPin) {
    headers['X-Garuda-Pin'] = cfg.proxyPin
  }

  const res = await doFetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      prompt: prompt || 'Is attachment ko detail mein analyze karke sahi structured action draft batao.',
      systemPrompt: systemText,
      history: history.slice(-6).map((m) => ({ role: m.role, text: String(m.text || '') })),
      attachments: (attachments || []).map((a) => {
        const base64 =
          a.base64 ||
          (typeof a.dataUrl === 'string' && a.dataUrl.includes(',')
            ? a.dataUrl.slice(a.dataUrl.indexOf(',') + 1)
            : '')
        return {
          name: a.name,
          mimeType: a.mimeType,
          kind: a.kind,
          base64
        }
      })
    })
  })

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      reply: await formatHttpError(res, url, 'garuda-proxy', [cfg.proxyPin, cfg.apiKey]),
      action: null
    }
  }

  const json = await res.json()
  const rawReply = String(json?.reply || '').trim()
  if (!rawReply) {
    return { ok: false, reply: 'GARUDA Proxy se response khaali aaya.', action: null }
  }
  const { cleanText, action } = parseGarudaAction(rawReply)
  return {
    ok: true,
    reply: cleanText,
    action,
    provider: json?.provider || 'garuda-proxy'
  }
}

async function callByokEndpoint({ cfg, prompt, attachments, systemText, history, doFetch }) {
  if (cfg.apiKey.startsWith('nvapi-') && !cfg.endpoint) {
    return {
      ok: false,
      reply: 'Yeh key type browser direct CORS mein supported nahi hai. Settings → AI Connection mein **GARUDA Proxy URL** ya `AIza...` / `sk-or-...` / `gsk_...` key use karein.',
      action: null
    }
  }

  const format = detectFormat(cfg)

  if (format === 'direct_vision') {
    if (!cfg.endpoint && !cfg.model) {
      return {
        ok: false,
        needsKey: true,
        reply: 'Kripya **Settings → AI Connection** mein Proxy URL ya HTTPS Endpoint/Model ID save karein.',
        action: null
      }
    }
    if (cfg.endpoint && !isAllowedEndpointUrl(cfg.endpoint)) {
      return {
        ok: false,
        reply: 'Kripya valid **https://** Endpoint URL enter karein (Settings → AI Connection).',
        action: null
      }
    }
    const model = cfg.model || 'gemini-2.5-flash'
    const endpoint = cfg.endpoint
      ? cfg.endpoint.includes('key=')
        ? cfg.endpoint
        : `${cfg.endpoint}${cfg.endpoint.includes('?') ? '&' : '?'}key=${encodeURIComponent(cfg.apiKey)}`
      : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`

    const parts = [{ text: prompt || 'Is attachment ko detail mein analyze karke sahi structured action draft batao.' }]
    for (const att of attachments || []) {
      parts.push({
        inline_data: {
          mime_type: att.mimeType,
          data: att.base64
        }
      })
    }

    const res = await doFetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemText }] },
        contents: [
          ...history.slice(-6).map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: String(m.text || '') }]
          })),
          { role: 'user', parts }
        ],
        generationConfig: { temperature: 0.25, maxOutputTokens: 4096 }
      })
    })

    if (!res.ok) {
      return { ok: false, status: res.status, reply: await formatHttpError(res, endpoint, model, [cfg.apiKey, cfg.proxyPin]), action: null }
    }
    const json = await res.json()
    const rawReply =
      json?.candidates?.[0]?.content?.parts
        ?.map((p) => p?.text || '')
        .join('\n')
        .trim() || ''
    if (!rawReply) return { ok: false, reply: 'Response khaali aaya. Kripya dubara try karein.', action: null }
    const { cleanText, action } = parseGarudaAction(rawReply)
    return { ok: true, reply: cleanText, action, provider: 'byok-direct' }
  }

  const endpoint = cfg.endpoint || ''
  if (!endpoint) {
    return {
      ok: false,
      needsKey: true,
      reply: 'Kripya **Settings → AI Connection** mein GARUDA Proxy URL ya BYOK Endpoint/API key save karein.',
      action: null
    }
  }
  if (!isAllowedEndpointUrl(endpoint)) {
    return {
      ok: false,
      reply: 'Kripya valid **https://** Endpoint URL enter karein (Settings → AI Connection).',
      action: null
    }
  }
  const hasAttachments = Array.isArray(attachments) && attachments.length > 0
  const userText = prompt || 'Is attachment ko detail mein analyze karke sahi structured action draft batao.'
  let userContent = userText
  if (hasAttachments) {
    const contentParts = [{ type: 'text', text: userText }]
    for (const att of attachments) {
      if (att.kind === 'pdf') {
        contentParts.push({
          type: 'file',
          file: { filename: att.name, file_data: att.dataUrl }
        })
      } else {
        contentParts.push({
          type: 'image_url',
          image_url: { url: att.dataUrl }
        })
      }
    }
    userContent = contentParts
  }

  const body = {
    messages: [
      { role: 'system', content: systemText },
      ...history.slice(-6).map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: String(m.text || '')
      })),
      { role: 'user', content: userContent }
    ],
    temperature: 0.25,
    max_tokens: 4096
  }
  if (cfg.model) body.model = cfg.model

  const res = await doFetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`
    },
    body: JSON.stringify(body)
  })

  if (!res.ok) {
    return { ok: false, status: res.status, reply: await formatHttpError(res, endpoint, cfg.model, [cfg.apiKey, cfg.proxyPin]), action: null }
  }
  const json = await res.json()
  const msgContent = json?.choices?.[0]?.message?.content
  const rawReply = Array.isArray(msgContent)
    ? msgContent.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('\n').trim()
    : String(msgContent || json?.reply || json?.output_text || '').trim()
  if (!rawReply) return { ok: false, reply: 'Response khaali aaya. Kripya dubara try karein.', action: null }
  const { cleanText, action } = parseGarudaAction(rawReply)
  return { ok: true, reply: cleanText, action, provider: 'byok-standard' }
}

/**
 * Send natural chat + optional image/PDF attachments.
 * Automatically tries GARUDA Proxy first (if configured), then BYOK fallback (if configured).
 */
export async function askGarudaAi({
  prompt = '',
  attachments = [],
  dbContext = null,
  history = [],
  fetchImpl = null,
  configOverride = null
}) {
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false
  if (!isOnline) {
    return {
      ok: false,
      offline: true,
      reply:
        'Aap abhi offline hain. Mai GARUDA hoon — abhi bhi aapke local Khata, Bills, Parties, Agents, Stock aur offline action drafts ready hain.',
      action: null
    }
  }

  const cfg = resolveAutoConfig(configOverride || loadAiConfig())
  if (!cfg.proxyUrl && !cfg.apiKey) {
    return {
      ok: false,
      needsKey: true,
      reply:
        'Mai GARUDA hoon! Image/PDF samajhne aur online AI chat ke liye **Settings → AI Connection** mein apna **GARUDA Proxy URL** (recommended) ya BYOK API key save karein. Tab tak Offline mode mein saare Khata lookup aur draft actions chalte rahenge.',
      action: null
    }
  }

  const doFetch = (url, opts) => smartFetch(url, opts, fetchImpl)

  const systemText = buildSystemPrompt(dbContext)
  let proxyFailure = null

  // 1) Try GARUDA Cloudflare Worker Proxy first
  if (cfg.proxyUrl) {
    try {
      const proxyRes = await callGarudaProxy({ cfg, prompt, attachments, systemText, history, doFetch })
      if (proxyRes.ok) return proxyRes
      proxyFailure = proxyRes
      // If no BYOK fallback key is configured, return proxy error directly
      if (!cfg.apiKey) return proxyRes
    } catch {
      proxyFailure = {
        ok: false,
        reply: 'GARUDA Proxy se connect nahi ho paya. Proxy URL aur internet check karein.',
        action: null
      }
      if (!cfg.apiKey) return proxyFailure
    }
  }

  // 2) Fallback to BYOK key if configured
  if (cfg.apiKey) {
    try {
      const byokRes = await callByokEndpoint({ cfg, prompt, attachments, systemText, history, doFetch })
      if (byokRes.ok) return byokRes
      return byokRes
    } catch {
      return {
        ok: false,
        reply: proxyFailure?.reply || 'Internet ya endpoint se connect nahi ho paya. Local offline engine abhi bhi ready hai.',
        action: null
      }
    }
  }

  return proxyFailure || { ok: false, reply: 'Connection failed.', action: null }
}

/**
 * Lightweight connection test for SettingsView → "Test Connection".
 */
export async function testAiConnection(configOverride = null, fetchImpl = null) {
  const cfg = resolveAutoConfig(configOverride || loadAiConfig())
  const doFetch = (url, opts) => smartFetch(url, opts, fetchImpl)
  if (!cfg.proxyUrl && !cfg.apiKey) {
    return { ok: false, message: 'Pehle GARUDA Proxy URL ya BYOK API Key enter karein.' }
  }

  if (cfg.proxyUrl) {
    const baseUrl = sanitizeProxyUrl(cfg.proxyUrl)
    if (!isAllowedEndpointUrl(baseUrl)) {
      return { ok: false, message: `Valid https:// Proxy URL enter karein (${baseUrl}).` }
    }
    try {
      const headers = {}
      if (cfg.proxyPin) headers['X-Garuda-Pin'] = cfg.proxyPin
      const res = await doFetch(`${baseUrl}/health`, { method: 'GET', headers })
      if (!res.ok) {
        return { ok: false, message: `Proxy health fail (HTTP ${res.status}) · ${baseUrl}` }
      }
      const json = await res.json()
      if (json?.pinRequired && !json?.pinValid) {
        return { ok: false, message: 'Proxy reachable hai, lekin Access PIN galat ya missing hai.' }
      }
      const count = Number(json?.providerCount) || 0
      return {
        ok: count > 0,
        message: count > 0
          ? `GARUDA Proxy Connected! (${count} failover provider${count > 1 ? 's' : ''} ready)`
          : 'Proxy reachable hai, lekin koi provider secret set nahi hai.'
      }
    } catch (err) {
      return {
        ok: false,
        message: `Proxy connect fail (${baseUrl}): ${err?.message || 'network error'}`
      }
    }
  }

  // Test BYOK with a minimal ping prompt
  const res = await askGarudaAi({
    prompt: 'Reply strictly with: OK',
    attachments: [],
    dbContext: {},
    history: [],
    fetchImpl: doFetch,
    configOverride: cfg
  })
  return {
    ok: res.ok,
    message: res.ok ? `BYOK Connected! (${res.provider || 'ready'})` : res.reply
  }
}
