import { MqrApiError } from '../../lib/api.js'

export function createManagerApiClient({
  getBaseUrl = () => '',
  getToken = () => '',
  onUnauthorized = null,
  fetchImpl = null
} = {}) {
  const doFetch = fetchImpl || globalThis.fetch?.bind(globalThis)

  async function request(path, { method = 'GET', body = undefined, auth = true } = {}) {
    if (!doFetch) {
      throw new MqrApiError('Fetch API unavailable', { status: 0, errorCode: 'FETCH_UNAVAILABLE' })
    }
    const base = String(getBaseUrl() || '')
      .trim()
      .replace(/\/+$/, '')
      .replace(/\/api\/mqr(?:\/manager)?$/i, '')
    const url = `${base}/api/mqr/manager${path}`
    const headers = { Accept: 'application/json' }
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    if (auth) {
      const token = getToken()
      if (token) headers.Authorization = `Bearer ${token}`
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
      if (response.status === 401 && typeof onUnauthorized === 'function') {
        onUnauthorized(err)
      }
      throw err
    }

    return data || { success: true }
  }

  return {
    login({ merchantId, managerId, pin }) {
      return request('/login', { method: 'POST', body: { merchantId, managerId, pin }, auth: false })
    },
    getOverview() {
      return request('/overview')
    },
    getTeamLeads() {
      return request('/team-leads')
    },
    createTeamLead({ teamLeadId, name, phone, whatsappNumber }) {
      return request('/team-leads', {
        method: 'POST',
        body: { teamLeadId: teamLeadId || undefined, name, phone, whatsappNumber }
      })
    },
    setTeamLeadStatus(teamLeadId, status) {
      return request(`/team-leads/${encodeURIComponent(teamLeadId)}/status`, {
        method: 'PATCH',
        body: { status }
      })
    },
    getOperators() {
      return request('/operators')
    },
    createOperator({ operatorId, name, phone, pin, teamLeadId = '', boundWhatsappNumber = '' }) {
      return request('/operators', {
        method: 'POST',
        body: {
          operatorId: operatorId || undefined,
          name,
          phone,
          pin,
          teamLeadId: teamLeadId || undefined,
          boundWhatsappNumber: boundWhatsappNumber || undefined
        }
      })
    },
    updateOperatorAssignment(operatorId, payload) {
      return request(`/operators/${encodeURIComponent(operatorId)}`, {
        method: 'PATCH',
        body: payload
      })
    },
    getClients({ teamLeadId = '', operatorId = '' } = {}) {
      const params = new URLSearchParams()
      if (teamLeadId) params.set('teamLeadId', teamLeadId)
      if (operatorId) params.set('operatorId', operatorId)
      const qs = params.toString() ? `?${params.toString()}` : ''
      return request(`/clients${qs}`)
    },
    createClient(payload) {
      return request('/clients', { method: 'POST', body: payload })
    },
    setOperatorStatus(operatorId, status) {
      return request(`/operators/${encodeURIComponent(operatorId)}/status`, {
        method: 'PATCH',
        body: { status }
      })
    },
    getDevices(bindStatus = '') {
      const qs = bindStatus ? `?bindStatus=${encodeURIComponent(bindStatus)}` : ''
      return request(`/devices${qs}`)
    },
    approveDevice(deviceId, action) {
      return request(`/devices/${encodeURIComponent(deviceId)}/approve`, {
        method: 'POST',
        body: { action }
      })
    },
    getLedger(paymentState = '') {
      const qs = paymentState ? `?paymentState=${encodeURIComponent(paymentState)}` : ''
      return request(`/ledger${qs}`)
    },
    reconcileUtr({ ledgerId, utr, decision, note }) {
      return request('/reconcile/utr', {
        method: 'POST',
        body: { ledgerId, utr, decision, note }
      })
    },
    getAccounts() {
      return request('/accounts')
    },
    createAccount(payload) {
      return request('/accounts', { method: 'POST', body: payload })
    },
    updateAccount(accountId, payload) {
      return request(`/accounts/${encodeURIComponent(accountId)}`, {
        method: 'PATCH',
        body: payload
      })
    },
    deleteAccount(accountId) {
      return request(`/accounts/${encodeURIComponent(accountId)}`, {
        method: 'DELETE'
      })
    },
    simulateRoute(payload) {
      return request('/simulate-route', {
        method: 'POST',
        body: payload
      })
    },
    askAgent(payload) {
      return request('/ask-agent', {
        method: 'POST',
        body: payload
      })
    },
    setAccountHealth(accountId, healthStatus) {
      return request(`/accounts/${encodeURIComponent(accountId)}/health`, {
        method: 'PATCH',
        body: { healthStatus }
      })
    },
    markAccountSwept(accountId, note = '') {
      return request(`/accounts/${encodeURIComponent(accountId)}/sweep`, {
        method: 'POST',
        body: { note }
      })
    },
    setAccountTier(accountId, vpaTier) {
      return request(`/accounts/${encodeURIComponent(accountId)}/tier`, {
        method: 'PATCH',
        body: { vpaTier }
      })
    },
    toggleMerchantKillSwitch(paused, reason = '') {
      return request('/kill-switch', {
        method: 'POST',
        body: { paused, reason }
      })
    }
  }
}
