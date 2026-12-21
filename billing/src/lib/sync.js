import { db, getSetting } from '../db.js'

const apiBase = ((typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_BASE) || '').replace(/\/$/, '')

async function getDeviceId() {
  let id = await getSetting('billingDeviceId', null)
  if (!id) {
    id = 'dev_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8)
    await db.settings.put({ key: 'billingDeviceId', value: id })
  }
  return id
}

export async function clearDeviceToken() {
  try {
    await db.settings.delete('billingApiToken')
    await db.settings.delete('billingApiTokenExp')
  } catch {
    // ignore
  }
}

export async function acknowledgeRecoveryShown() {
  try {
    await db.settings.put({ key: 'billingRecoveryAcknowledged', value: true })
    await db.settings.delete('billingPendingRecovery')
  } catch {
    // ignore
  }
}

export async function ensureDeviceToken(apiBaseOverride = '') {
  const base = String(apiBaseOverride || apiBase || '').replace(/\/$/, '')
  const deviceId = await getDeviceId()
  try {
    const savedToken = await getSetting('billingApiToken', '')
    const savedExp = Number(await getSetting('billingApiTokenExp', 0)) || 0
    if (savedToken && (!savedExp || savedExp > Date.now() + 60000)) {
      return String(savedToken).trim()
    }
    if (!base || typeof fetch === 'undefined') return ''
    const res = await fetch(base + '/api/billing/register-device', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId })
    })
    if (!res.ok) return ''
    const data = await res.json()
    if (data && data.token) {
      const existingMerchant = await getSetting('billingMerchantCode', '')
      const alreadyAck = Boolean(await getSetting('billingRecoveryAcknowledged', false))
      await db.settings.put({ key: 'billingApiToken', value: data.token })
      if (data.expiresAt) await db.settings.put({ key: 'billingApiTokenExp', value: Number(data.expiresAt) })
      if (data.merchantCode && !existingMerchant) {
        await db.settings.put({ key: 'billingMerchantCode', value: String(data.merchantCode) })
      }
      if (data.recoveryCode && !alreadyAck && !existingMerchant) {
        const pending = { merchantCode: String(data.merchantCode || ''), recoveryCode: String(data.recoveryCode) }
        await db.settings.put({ key: 'billingPendingRecovery', value: pending })
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new CustomEvent('garuda:recovery-issued', { detail: pending }))
        }
      }
      return String(data.token)
    }
  } catch {
    // ignore offline/test errors
  }
  return ''
}

export async function restoreMerchantOnDevice({ merchantCode, recoveryCode, apiBaseOverride = '', onProgress }) {
  const base = String(apiBaseOverride || apiBase || '').replace(/\/$/, '')
  const cleanCode = String(merchantCode || '').trim()
  const cleanRecovery = String(recoveryCode || '').trim()
  if (!cleanCode || !cleanRecovery) {
    return { ok: false, message: 'Merchant Code aur Recovery Code dono daaliye.' }
  }
  if (!base) {
    return { ok: false, message: 'Backend server URL configured nahi hai.' }
  }
  try {
    if (onProgress) onProgress('Recovery code verify ho raha hai…')
    const deviceId = await getDeviceId()
    const regRes = await fetch(base + '/api/billing/register-device', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceId, merchantCode: cleanCode, recoveryCode: cleanRecovery })
    })
    const regData = await regRes.json().catch(() => ({}))
    if (!regRes.ok || !regData.token) {
      return {
        ok: false,
        status: regRes.status,
        message: regData.message || (regRes.status === 423 ? 'Account temporarily locked hai. Baad mein try karein.' : 'Galat Merchant Code ya Recovery Code.')
      }
    }

    await db.settings.put({ key: 'billingApiToken', value: regData.token })
    if (regData.expiresAt) await db.settings.put({ key: 'billingApiTokenExp', value: Number(regData.expiresAt) })
    await db.settings.put({ key: 'billingMerchantCode', value: cleanCode })
    await acknowledgeRecoveryShown()

    if (onProgress) onProgress('Server se purana data wapas aa raha hai…')
    const pullRes = await fetch(base + '/api/billing/sync', {
      method: 'GET',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + regData.token,
        'x-garuda-device-id': deviceId
      }
    })
    const pullData = await pullRes.json().catch(() => ({}))
    if (!pullRes.ok || !pullData.success) {
      return { ok: false, message: pullData.message || 'Data pull fail ho gaya. Internet check karein.' }
    }

    const counts = { companies: 0, customers: 0, invoices: 0, payments: 0 }
    if (Array.isArray(pullData.companies) && pullData.companies.length) {
      await db.companies.bulkPut(pullData.companies)
      counts.companies = pullData.companies.length
    }
    if (Array.isArray(pullData.customers) && pullData.customers.length) {
      await db.customers.bulkPut(pullData.customers)
      counts.customers = pullData.customers.length
    }
    if (Array.isArray(pullData.invoices) && pullData.invoices.length) {
      await db.invoices.bulkPut(pullData.invoices)
      counts.invoices = pullData.invoices.length
    }
    if (Array.isArray(pullData.payments) && pullData.payments.length) {
      await db.payments.bulkPut(pullData.payments)
      counts.payments = pullData.payments.length
    }

    return { ok: true, merchantCode: cleanCode, counts }
  } catch (e) {
    return { ok: false, message: 'Network error: ' + (e && e.message ? e.message : 'Server se connect nahi ho paaya.') }
  }
}

export async function getBillingAuthHeaders(apiBaseOverride = '') {
  const headers = { 'Content-Type': 'application/json' }
  try {
    const token = await ensureDeviceToken(apiBaseOverride)
    if (token) headers.Authorization = 'Bearer ' + token
    headers['x-garuda-device-id'] = await getDeviceId()
  } catch {
    // ignore in non-browser/test envs
  }
  return headers
}

export async function syncNow() {
  const queued = await db.syncQueue.where('synced').equals(0).toArray()
  if (!apiBase) return { skipped: true, reason: 'no_api_base', queued: queued.length }
  if (queued.length === 0) return { ok: true, pushed: 0, queued: 0 }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { skipped: true, reason: 'offline', queued: queued.length }
  }

  const group = { customers: [], invoices: [], payments: [], companies: [], deletes: [] }
  const ids = []
  for (const q of queued) {
    const p = q.payload || {}
    if (q.op === 'delete') {
      group.deletes.push({ entity: q.entity, id: p.id })
    } else if (q.entity === 'invoice') group.invoices.push(p)
    else if (q.entity === 'customer') group.customers.push(p)
    else if (q.entity === 'payment') group.payments.push(p)
    else if (q.entity === 'company') group.companies.push(p)
    ids.push(q.id)
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  try {
    const headers = await getBillingAuthHeaders()
    const res = await fetch(apiBase + '/api/billing/sync', {
      method: 'POST',
      headers,
      body: JSON.stringify(group),
      signal: controller.signal
    })
    if (res.status === 401 || res.status === 403) {
      return { skipped: true, reason: 'auth_required', queued: queued.length }
    }
    if (!res.ok) return { skipped: true, reason: 'server_' + res.status, queued: queued.length }
    const data = await res.json()
    if (data.success) {
      const now = new Date().toISOString()
      await db.syncQueue.where('id').anyOf(ids).modify({ synced: 1, syncedAt: now })
      return { ok: true, pushed: ids.length, queued: 0, counts: data.counts }
    }
    return { skipped: true, reason: 'server_false', queued: queued.length }
  } catch {
    return { skipped: true, reason: 'offline', queued: queued.length }
  } finally {
    clearTimeout(timer)
  }
}

export function watchSync() {
  const run = () => syncNow()
  window.addEventListener('online', run)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') run()
  })
  return run
}
