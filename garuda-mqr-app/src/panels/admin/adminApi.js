import { MqrApiError } from '../../lib/api.js'

export function createAdminApiClient({
  getBaseUrl = () => '',
  getFounderKey = () => '',
  onForbidden = null,
  fetchImpl = null
} = {}) {
  const doFetch = fetchImpl || globalThis.fetch?.bind(globalThis)

  async function request(path, { method = 'GET', body = undefined } = {}) {
    if (!doFetch) {
      throw new MqrApiError('Fetch API unavailable', { status: 0, errorCode: 'FETCH_UNAVAILABLE' })
    }
    const base = String(getBaseUrl() || '').replace(/\/+$/, '')
    const url = `${base}/api/mqr/admin${path}`
    const headers = { Accept: 'application/json' }
    if (body !== undefined) headers['Content-Type'] = 'application/json'

    const key = String(getFounderKey() || '').trim()
    if (key) {
      headers['x-founder-key'] = key
      headers.Authorization = `Bearer ${key}`
    }

    let response
    try {
      response = await doFetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
      })
    } catch (err) {
      throw new MqrApiError(err?.message || 'Network unavailable', {
        status: 0,
        errorCode: 'NETWORK_ERROR'
      })
    }

    let data = null
    try {
      data = await response.json()
    } catch {
      data = null
    }

    if (!response.ok || (data && data.success === false)) {
      const err = new MqrApiError(data?.message || `Request failed (${response.status})`, {
        status: response.status,
        errorCode: data?.error || `HTTP_${response.status}`,
        details: data?.details || {}
      })
      if ((response.status === 401 || response.status === 403) && typeof onForbidden === 'function') {
        onForbidden(err)
      }
      throw err
    }

    return data || { success: true }
  }

  return {
    getKillSwitchStatus() {
      return request('/kill-switch/status')
    },
    triggerKillSwitch({ scope, targetId, paused, reason = '' }) {
      return request('/kill-switch', {
        method: 'POST',
        body: { scope, targetId, paused, reason }
      })
    },
    getMerchants() {
      return request('/merchants')
    },
    upsertMerchant(payload) {
      return request('/merchants', { method: 'POST', body: payload })
    },
    getFlows(merchantId = '') {
      const qs = merchantId ? `?merchantId=${encodeURIComponent(merchantId)}` : ''
      return request(`/flows${qs}`)
    },
    createFlow(payload) {
      return request('/flows', { method: 'POST', body: payload })
    },
    getOperators(merchantId = '') {
      const qs = merchantId ? `?merchantId=${encodeURIComponent(merchantId)}` : ''
      return request(`/operators${qs}`)
    },
    createOperator(payload) {
      return request('/operators', { method: 'POST', body: payload })
    },
    getDevices(merchantId = '') {
      const qs = merchantId ? `?merchantId=${encodeURIComponent(merchantId)}` : ''
      return request(`/devices${qs}`)
    },
    approveDevice(deviceId, action) {
      return request(`/devices/${encodeURIComponent(deviceId)}/approve`, {
        method: 'POST',
        body: { action }
      })
    },
    getAccounts(merchantId = '') {
      const qs = merchantId ? `?merchantId=${encodeURIComponent(merchantId)}` : ''
      return request(`/accounts${qs}`)
    },
    createAccount(payload) {
      return request('/accounts', { method: 'POST', body: payload })
    },
    patchAccount(accountId, payload) {
      return request(`/accounts/${encodeURIComponent(accountId)}`, {
        method: 'PATCH',
        body: payload
      })
    },
    getLedger(merchantId = '') {
      const qs = merchantId ? `?merchantId=${encodeURIComponent(merchantId)}` : ''
      return request(`/ledger${qs}`)
    },
    reconcileUtr({ merchantId, ledgerId, utr, decision, note }) {
      return request('/reconcile/utr', {
        method: 'POST',
        body: { merchantId, ledgerId, utr, decision, note }
      })
    },
    getCommissionSummary(merchantId) {
      return request(`/commissions/summary?merchantId=${encodeURIComponent(merchantId)}`)
    },
    getCommissionLedger(merchantId, limit = 100) {
      return request(`/commissions/ledger?merchantId=${encodeURIComponent(merchantId)}&limit=${limit}`)
    },
    updateCommissionSettlement(commissionId, { settlementStatus, note = '' }) {
      return request(`/commissions/${encodeURIComponent(commissionId)}/settlement`, {
        method: 'POST',
        body: { settlementStatus, note }
      })
    },
    getExceptionsReport(merchantId = '') {
      const qs = merchantId ? `?merchantId=${encodeURIComponent(merchantId)}` : ''
      return request(`/exceptions/report${qs}`)
    },
    logExposure(payload) {
      return request('/exceptions/exposure', { method: 'POST', body: payload })
    },
    exportBsaEvidence(merchantId) {
      return request(`/evidence/export/${encodeURIComponent(merchantId)}`)
    },
    getAuditLog(merchantId = '', limit = 40) {
      const params = new URLSearchParams()
      if (merchantId) params.set('merchantId', merchantId)
      params.set('limit', String(limit))
      return request(`/audit?${params.toString()}`)
    },
    verifyAuditChain(merchantId) {
      return request(`/audit/verify?merchantId=${encodeURIComponent(merchantId)}`)
    },
    getBlacklist(status = '') {
      const qs = status ? `?status=${encodeURIComponent(status)}` : ''
      return request(`/blacklist${qs}`)
    },
    blockIdentifier({ identifier, identifierType = 'PAYER_REF', reason = '' }) {
      return request('/blacklist', {
        method: 'POST',
        body: { identifier, identifierType, reason }
      })
    },
    unblockIdentifier(blacklistId, reason = '') {
      return request(`/blacklist/${encodeURIComponent(blacklistId)}/unblock`, {
        method: 'POST',
        body: { reason }
      })
    }
  }
}
