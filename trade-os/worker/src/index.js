/**
 * GARUDA TradeOS — Sovereign Cloudflare Worker AI Proxy (Option A)
 *
 * Security:
 * - Zero secrets hardcoded in this file, wrangler.toml, or client APK.
 * - Configure secrets via `wrangler secret put GEMINI_API_KEY` etc.
 * - Optional access PIN via `ACCESS_PIN` secret checked against `X-Garuda-Pin`
 *   or `Authorization: Bearer <pin>`.
 *
 * Failover Chain (verified live models):
 * - Primary:    GEMINI_API_KEY     -> gemini-2.5-flash (Text + Vision + PDF)
 * - Fallback 1: OPENROUTER_API_KEY -> google/gemini-2.5-flash-lite (Text + Vision)
 * - Fallback 2: GROQ_API_KEY       -> qwen/qwen3.8-27b (Fast Text only)
 */

const DEFAULT_MAX_BODY_BYTES = 20 * 1024 * 1024 // 20 MB

const MODELS = {
  gemini: 'gemini-2.5-flash',
  openrouter: 'google/gemini-2.5-flash-lite',
  groq: 'qwen/qwen3.8-27b'
}

function getCorsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '*'
  const allowedRaw = String(env?.ALLOWED_ORIGINS || '*').trim()
  let allowOrigin = '*'

  if (allowedRaw && allowedRaw !== '*') {
    const allowedList = allowedRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    if (origin && allowedList.includes(origin)) {
      allowOrigin = origin
    } else {
      allowOrigin = allowedList[0] || '*'
    }
  }

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Garuda-Pin',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  }
}

function jsonResponse(data, status, corsHeaders) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders
    }
  })
}

function timingSafeEqual(a, b) {
  const strA = String(a || '')
  const strB = String(b || '')
  if (strA.length !== strB.length) return false
  let diff = 0
  for (let i = 0; i < strA.length; i++) {
    diff |= strA.charCodeAt(i) ^ strB.charCodeAt(i)
  }
  return diff === 0
}

function sanitizeErrorDetail(text, env) {
  let out = String(text || '').trim()
  for (const keyName of ['GEMINI_API_KEY', 'OPENROUTER_API_KEY', 'GROQ_API_KEY', 'ACCESS_PIN']) {
    const secret = env?.[keyName]
    if (secret && typeof secret === 'string' && secret.length >= 4) {
      out = out.split(secret).join('[REDACTED]')
    }
  }
  out = out.replace(/(sk-|gsk_|AIza|nvapi-)[A-Za-z0-9_-]{8,}/g, '[REDACTED]')
  return out.slice(0, 240)
}

function checkPinAuth(request, env) {
  const expectedPin = String(env?.ACCESS_PIN || '').trim()
  if (!expectedPin) return { ok: true }

  const headerPin = request.headers.get('X-Garuda-Pin') || ''
  const authHeader = request.headers.get('Authorization') || ''
  const bearerPin = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : ''

  const provided = headerPin || bearerPin
  if (!provided) {
    return { ok: false, error: 'Access PIN required (X-Garuda-Pin header missing).' }
  }
  if (!timingSafeEqual(provided, expectedPin)) {
    return { ok: false, error: 'Invalid Access PIN.' }
  }
  return { ok: true }
}

function getConfiguredProviders(env) {
  const list = []
  if (env?.GEMINI_API_KEY) list.push('garuda-primary')
  if (env?.OPENROUTER_API_KEY) list.push('garuda-fallback-1')
  if (env?.GROQ_API_KEY) list.push('garuda-fallback-2')
  return list
}

async function callGemini({ prompt, systemPrompt, history, attachments, apiKey, fetchImpl }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODELS.gemini)}:generateContent?key=${encodeURIComponent(apiKey)}`
  const parts = [{ text: prompt || 'Is attachment ko analyze karke sahi structured action batao.' }]
  for (const att of attachments) {
    if (!att?.base64 || !att?.mimeType) continue
    parts.push({
      inline_data: {
        mime_type: att.mimeType,
        data: att.base64
      }
    })
  }

  const contents = [
    ...history.slice(-6).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(m.text || '') }]
    })),
    { role: 'user', parts }
  ]

  const payload = {
    contents,
    generationConfig: { temperature: 0.25, maxOutputTokens: 4096 }
  }
  if (systemPrompt) {
    payload.system_instruction = { parts: [{ text: systemPrompt }] }
  }

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`HTTP ${res.status}: ${errText}`)
  }

  const json = await res.json()
  const reply = json?.candidates?.[0]?.content?.parts
    ?.map((p) => p?.text || '')
    .join('\n')
    .trim()
  if (!reply) throw new Error('Empty response from primary provider')
  return { reply, provider: 'garuda-primary', model: MODELS.gemini }
}

async function callOpenAiCompatible({
  endpoint,
  apiKey,
  model,
  providerLabel,
  prompt,
  systemPrompt,
  history,
  attachments,
  allowAttachments,
  fetchImpl,
  extraHeaders = {}
}) {
  const userText = prompt || 'Is attachment ko analyze karke sahi structured action batao.'
  let userContent = userText

  if (allowAttachments && attachments.length > 0) {
    const parts = [{ type: 'text', text: userText }]
    for (const att of attachments) {
      const dataUrl = att?.dataUrl || (att?.base64 && att?.mimeType ? `data:${att.mimeType};base64,${att.base64}` : '')
      if (!dataUrl) continue
      if (att.kind === 'pdf' || att.mimeType === 'application/pdf') {
        parts.push({
          type: 'file',
          file: { filename: att.name || 'document.pdf', file_data: dataUrl }
        })
      } else {
        parts.push({
          type: 'image_url',
          image_url: { url: dataUrl }
        })
      }
    }
    userContent = parts
  }

  const messages = []
  if (systemPrompt) messages.push({ role: 'system', content: systemPrompt })
  for (const m of history.slice(-6)) {
    messages.push({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: String(m.text || '')
    })
  }
  messages.push({ role: 'user', content: userContent })

  const res = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
      ...extraHeaders
    },
    body: JSON.stringify({
      model,
      messages,
      temperature: 0.25,
      max_tokens: 4096
    })
  })

  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`HTTP ${res.status}: ${errText}`)
  }

  const json = await res.json()
  const msgContent = json?.choices?.[0]?.message?.content
  const reply = Array.isArray(msgContent)
    ? msgContent.map((p) => (typeof p === 'string' ? p : p?.text || '')).join('\n').trim()
    : String(msgContent || '').trim()

  if (!reply) throw new Error(`Empty response from ${providerLabel}`)
  return { reply, provider: providerLabel, model }
}

/**
 * Pure request handler (exported for unit testing with mocked fetch).
 */
export async function handleProxyRequest(request, env = {}, fetchImpl = fetch) {
  const corsHeaders = getCorsHeaders(request, env)
  const url = new URL(request.url)

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders })
  }

  if (request.method === 'GET' && (url.pathname === '/health' || url.pathname === '/')) {
    const pinCheck = checkPinAuth(request, env)
    const providers = pinCheck.ok ? getConfiguredProviders(env) : []
    return jsonResponse(
      {
        ok: true,
        service: 'garuda-tradeos-ai-proxy',
        pinRequired: Boolean(String(env?.ACCESS_PIN || '').trim()),
        pinValid: pinCheck.ok,
        providerCount: providers.length,
        providers
      },
      200,
      corsHeaders
    )
  }

  if (request.method === 'GET' && url.pathname === '/v1/rates') {
    return jsonResponse(
      { ok: false, error: 'Mandi rate service has been detached from GARUDA TradeOS.' },
      410,
      corsHeaders
    )
  }

  if (request.method !== 'POST') {
    return jsonResponse({ ok: false, error: 'Method not allowed. Use POST /v1/chat or GET /health.' }, 405, corsHeaders)
  }

  const pinCheck = checkPinAuth(request, env)
  if (!pinCheck.ok) {
    return jsonResponse({ ok: false, error: pinCheck.error }, 401, corsHeaders)
  }

  const maxBytes = Number(env?.MAX_BODY_BYTES) || DEFAULT_MAX_BODY_BYTES
  const contentLength = Number(request.headers.get('Content-Length') || 0)
  if (contentLength > maxBytes) {
    return jsonResponse(
      { ok: false, error: `Request too large (${Math.round(contentLength / (1024 * 1024))} MB max ${Math.round(maxBytes / (1024 * 1024))} MB).` },
      413,
      corsHeaders
    )
  }

  let rawText = ''
  try {
    rawText = await request.text()
  } catch {
    return jsonResponse({ ok: false, error: 'Failed to read request body.' }, 400, corsHeaders)
  }

  if (new TextEncoder().encode(rawText).byteLength > maxBytes) {
    return jsonResponse({ ok: false, error: 'Request payload exceeded size limit.' }, 413, corsHeaders)
  }

  let body
  try {
    body = JSON.parse(rawText || '{}')
  } catch {
    return jsonResponse({ ok: false, error: 'Invalid JSON body.' }, 400, corsHeaders)
  }

  const prompt = String(body?.prompt || '').trim()
  const systemPrompt = String(body?.systemPrompt || '').trim()
  const history = Array.isArray(body?.history) ? body.history : []
  const attachments = Array.isArray(body?.attachments) ? body.attachments : []

  if (!prompt && attachments.length === 0) {
    return jsonResponse({ ok: false, error: 'Prompt or attachment is required.' }, 400, corsHeaders)
  }

  const hasAttachments = attachments.length > 0
  const hasPdf = attachments.some((a) => a?.kind === 'pdf' || a?.mimeType === 'application/pdf')
  const attempts = []

  // Primary: Gemini 2.5 Flash (Text + Vision + PDF)
  if (env?.GEMINI_API_KEY) {
    try {
      const result = await callGemini({
        prompt,
        systemPrompt,
        history,
        attachments,
        apiKey: env.GEMINI_API_KEY,
        fetchImpl
      })
      return jsonResponse({ ok: true, ...result, attempts }, 200, corsHeaders)
    } catch (err) {
      attempts.push({ provider: 'garuda-primary', error: sanitizeErrorDetail(err?.message, env) })
    }
  }

  // Fallback 1: OpenRouter google/gemini-2.5-flash-lite (Text + Vision)
  if (env?.OPENROUTER_API_KEY && !hasPdf) {
    try {
      const result = await callOpenAiCompatible({
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: env.OPENROUTER_API_KEY,
        model: MODELS.openrouter,
        providerLabel: 'garuda-fallback-1',
        prompt,
        systemPrompt,
        history,
        attachments,
        allowAttachments: true,
        fetchImpl,
        extraHeaders: { 'X-Title': 'GARUDA TradeOS Proxy' }
      })
      return jsonResponse({ ok: true, ...result, attempts }, 200, corsHeaders)
    } catch (err) {
      attempts.push({ provider: 'garuda-fallback-1', error: sanitizeErrorDetail(err?.message, env) })
    }
  }

  // Fallback 2: Groq qwen/qwen3.8-27b (Fast Text only)
  if (env?.GROQ_API_KEY && !hasAttachments) {
    try {
      const result = await callOpenAiCompatible({
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: env.GROQ_API_KEY,
        model: MODELS.groq,
        providerLabel: 'garuda-fallback-2',
        prompt,
        systemPrompt,
        history,
        attachments: [],
        allowAttachments: false,
        fetchImpl
      })
      return jsonResponse({ ok: true, ...result, attempts }, 200, corsHeaders)
    } catch (err) {
      attempts.push({ provider: 'garuda-fallback-2', error: sanitizeErrorDetail(err?.message, env) })
    }
  }

  if (attempts.length === 0) {
    return jsonResponse(
      {
        ok: false,
        error: hasAttachments
          ? 'No vision/PDF provider configured or available for this attachment.'
          : 'No AI providers configured on this GARUDA Proxy.'
      },
      503,
      corsHeaders
    )
  }

  return jsonResponse(
    {
      ok: false,
      error: 'All configured AI providers failed. Please retry shortly.',
      attempts
    },
    502,
    corsHeaders
  )
}

export default {
  async fetch(request, env) {
    return handleProxyRequest(request, env, fetch)
  }
}
