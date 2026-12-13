export class MqrApiError extends Error {
  constructor(message, { status = 500, errorCode = 'MQR_API_ERROR', details = {} } = {}) {
    super(message || 'Request failed')
    this.name = 'MqrApiError'
    this.status = status
    this.errorCode = errorCode
    this.details = details
  }
}

export function createMqrApiClient({
  getBaseUrl = () => '',
  getToken = () => '',
  onUnauthorized = null,
  onKillSwitch = null,
  fetchImpl = null
} = {}) {
  const doFetch = fetchImpl || globalThis.fetch?.bind(globalThis)

  async function request(path, { method = 'GET', body = undefined, auth = true } = {}) {
    if (!doFetch) {
      throw new MqrApiError('Fetch API unavailable', { status: 0, errorCode: 'FETCH_UNAVAILABLE' })
    }
    const base = String(getBaseUrl() || '').replace(/\/+$/, '')
    const url = `${base}/api/mqr${path}`
    const headers = {
      Accept: 'application/json'
    }
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
    }
    if (auth) {
      const token = getToken()
      if (token) {
        headers.Authorization = `Bearer ${token}`
      }
    }

    let response
    try {
      response = await doFetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
      })
    } catch (networkErr) {
      throw new MqrApiError(networkErr?.message || 'Network unavailable', {
        status: 0,
        errorCode: 'NETWORK_ERROR'
      })
    }

    let data = null
    const contentType = response.headers?.get?.('content-type') || ''
    if (contentType.includes('application/json')) {
      try {
        data = await response.json()
      } catch {
        data = null
      }
    } else {
      try {
        const text = await response.text()
        data = text ? JSON.parse(text) : null
      } catch {
        data = null
      }
    }

    if (!response.ok || (data && data.success === false)) {
      const errorCode = data?.error || `HTTP_${response.status}`
      const message = data?.message || `Request failed (${response.status})`
      const err = new MqrApiError(message, {
        status: response.status,
        errorCode,
        details: data?.details || {}
      })

      if (response.status === 401 && typeof onUnauthorized === 'function') {
        onUnauthorized(err)
      }
      if (
        (response.status === 423 ||
          response.status === 503 ||
          errorCode === 'GLOBAL_KILL_SWITCH_ACTIVE' ||
          errorCode === 'MERCHANT_KILL_SWITCH_ACTIVE') &&
        typeof onKillSwitch === 'function'
      ) {
        onKillSwitch(err)
      }
      throw err
    }

    return data || { success: true }
  }

  return {
    registerDevice(payload) {
      return request('/operator/device/register', { method: 'POST', body: payload, auth: false })
    },
    getChallenge(payload) {
      return request('/operator/device/challenge', { method: 'POST', body: payload, auth: false })
    },
    login(payload) {
      return request('/operator/login', { method: 'POST', body: payload, auth: false })
    },
    getBootstrap() {
      return request('/operator/bootstrap', { method: 'GET', auth: true })
    },
    generateQr({ flowId, amountMinor, payerRef, payerVpa, phone }) {
      return request('/qr/generate', {
        method: 'POST',
        body: { flowId, amountMinor, payerRef, payerVpa, phone },
        auth: true
      })
    },
    getActiveSessions() {
      return request('/qr/sessions/active', { method: 'GET', auth: true })
    },
    submitUtr(sessionId, { utr, idempotencyKey = null, utrSource = 'OPERATOR_MANUAL' }) {
      return request(`/qr/${encodeURIComponent(sessionId)}/utr`, {
        method: 'POST',
        body: { utr, idempotencyKey, utrSource },
        auth: true
      })
    },
    cancelSession(sessionId, { reason = 'OPERATOR_CANCELLED' } = {}) {
      return request(`/qr/${encodeURIComponent(sessionId)}/cancel`, {
        method: 'POST',
        body: { reason },
        auth: true
      })
    },
    getOperatorLedger(limit = 50) {
      return request(`/operator/ledger?limit=${encodeURIComponent(limit)}`, {
        method: 'GET',
        auth: true
      })
    },
    getClients() {
      return request('/operator/clients', { method: 'GET', auth: true })
    },
    createClient(payload) {
      return request('/operator/clients', { method: 'POST', body: payload, auth: true })
    },
    deleteClient(clientId) {
      return request(`/operator/clients/${encodeURIComponent(clientId)}`, {
        method: 'DELETE',
        auth: true
      })
    },
    logQrShare(sessionId, payload) {
      return request(`/qr/${encodeURIComponent(sessionId)}/share-log`, {
        method: 'POST',
        body: payload,
        auth: true
      })
    }
  }
}
