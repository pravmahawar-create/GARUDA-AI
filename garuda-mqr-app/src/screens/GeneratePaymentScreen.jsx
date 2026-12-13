import React, { useEffect, useState } from 'react'
import { validateCheckoutAmount } from '../lib/upi'

const QUICK_AMOUNTS = [500, 1000, 2000, 5000]

export default function GeneratePaymentScreen({
  isOnline,
  isPaused,
  businessFlows,
  clients = [],
  onCreateClient,
  busy,
  error,
  onGenerateQr
}) {
  const [amountRupees, setAmountRupees] = useState('')
  const [payerRef, setPayerRef] = useState('')
  const [flowId, setFlowId] = useState('')
  const [selectedClientId, setSelectedClientId] = useState('')
  const [clientSearch, setClientSearch] = useState('')
  const [showAddClient, setShowAddClient] = useState(false)
  const [newClientName, setNewClientName] = useState('')
  const [newClientWa, setNewClientWa] = useState('')
  const [newClientRef, setNewClientRef] = useState('')
  const [shareWithTeam, setShareWithTeam] = useState(true)
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    if (!flowId && Array.isArray(businessFlows) && businessFlows.length > 0) {
      setFlowId(businessFlows[0].flowId)
    }
  }, [businessFlows, flowId])

  const selectedFlow = (businessFlows || []).find((f) => f.flowId === flowId) || null
  const minInr = selectedFlow ? Number(selectedFlow.allowedMinMinor || 100) / 100 : 1
  const maxInr = selectedFlow ? Number(selectedFlow.allowedMaxMinor || 10000000) / 100 : 100000

  const filteredClients = (clients || []).filter((c) => {
    const q = clientSearch.trim().toLowerCase()
    if (!q) return true
    return (
      String(c.clientName || '').toLowerCase().includes(q) ||
      String(c.whatsappNumber || '').toLowerCase().includes(q) ||
      String(c.payerRef || '').toLowerCase().includes(q)
    )
  })

  const selectedClient = (clients || []).find((c) => c.clientId === selectedClientId) || null

  const handleSelectClient = (client) => {
    if (!client) {
      setSelectedClientId('')
      return
    }
    setSelectedClientId(client.clientId)
    setPayerRef(client.payerRef || client.whatsappNumber || client.clientName || '')
    setLocalError('')
  }

  const handleSaveNewClient = async () => {
    if (!onCreateClient) return
    const waDigits = newClientWa.replace(/\D/g, '')
    if (!newClientName.trim() || waDigits.length < 10) {
      setLocalError('Client Name and 10+ digit WhatsApp number are required.')
      return
    }
    const created = await onCreateClient({
      clientName: newClientName.trim(),
      whatsappNumber: waDigits,
      payerRef: newClientRef.trim() || waDigits,
      sharedWithTeam: shareWithTeam
    })
    if (created) {
      handleSelectClient(created)
      setNewClientName('')
      setNewClientWa('')
      setNewClientRef('')
      setShowAddClient(false)
    }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    setLocalError('')

    if (!isOnline) {
      setLocalError('Internet connection is required to generate a dynamic QR.')
      return
    }
    const amtCheck = validateCheckoutAmount(amountRupees)
    if (!amtCheck.valid) {
      setLocalError(amtCheck.error)
      return
    }
    const amountMinor = Math.round(amtCheck.amount * 100)
    if (selectedFlow) {
      if (amountMinor < Number(selectedFlow.allowedMinMinor || 1) || amountMinor > Number(selectedFlow.allowedMaxMinor || 100000000)) {
        setLocalError(`Amount must be between ₹${minInr.toLocaleString('en-IN')} and ₹${maxInr.toLocaleString('en-IN')} for this flow.`)
        return
      }
      if (selectedFlow.requireCustomerRef && !payerRef.trim()) {
        setLocalError('Payer Reference (Customer ID / Mobile) is required for this flow.')
        return
      }
    }

    const ok = await onGenerateQr({
      flowId: flowId || selectedFlow?.flowId,
      amountMinor,
      payerRef: payerRef.trim(),
      clientId: selectedClient?.clientId || '',
      clientName: selectedClient?.clientName || '',
      clientWhatsapp: selectedClient?.whatsappNumber || ''
    })
    if (ok) {
      setAmountRupees('')
      setPayerRef('')
      setSelectedClientId('')
    }
  }

  return (
    <div>
      {!isOnline && (
        <div className="banner banner-warn">
          <span>Offline — QR generation is disabled until internet is restored.</span>
        </div>
      )}

      {isPaused && (
        <div className="banner banner-danger">
          <span>Operations Paused — QR generation is currently disabled.</span>
        </div>
      )}

      <form className="card" onSubmit={handleSubmit}>
        <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 12 }}>New Payment QR</div>

        <div className="field">
          <label className="field-label" htmlFor="gen-amount">Amount (₹ INR)</label>
          <input
            id="gen-amount"
            className="input input-amount"
            type="number"
            inputMode="decimal"
            step="0.01"
            min="1"
            value={amountRupees}
            onChange={(e) => {
              setAmountRupees(e.target.value)
              setLocalError('')
            }}
            placeholder="0.00"
            required
          />
        </div>

        <div className="h-scroll" aria-label="Quick amount presets">
          {QUICK_AMOUNTS.map((val) => (
            <button
              key={val}
              type="button"
              className={`chip ${Number(amountRupees) === val ? 'active' : ''}`}
              onClick={() => {
                setAmountRupees(String(val))
                setLocalError('')
              }}
            >
              ₹{val.toLocaleString('en-IN')}
            </button>
          ))}
        </div>

        <div className="field">
          <div className="row-between" style={{ marginBottom: 6 }}>
            <label className="field-label" style={{ marginBottom: 0 }}>
              Saved Client Base ({clients.length})
            </label>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowAddClient((v) => !v)}
            >
              {showAddClient ? 'Close' : '+ Save Client'}
            </button>
          </div>

          {showAddClient && (
            <div
              style={{
                padding: 10,
                borderRadius: 12,
                background: 'var(--surface-alt)',
                marginBottom: 10,
                display: 'grid',
                gap: 8
              }}
            >
              <input
                className="input"
                value={newClientName}
                onChange={(e) => setNewClientName(e.target.value)}
                placeholder="Client Name (e.g. Ramesh Traders)"
              />
              <input
                className="input mono"
                inputMode="tel"
                value={newClientWa}
                onChange={(e) => setNewClientWa(e.target.value)}
                placeholder="WhatsApp Number (e.g. 919822223333)"
              />
              <input
                className="input"
                value={newClientRef}
                onChange={(e) => setNewClientRef(e.target.value)}
                placeholder="Payer Ref (optional, defaults to WA number)"
              />
              <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
                <input
                  type="checkbox"
                  checked={shareWithTeam}
                  onChange={(e) => setShareWithTeam(e.target.checked)}
                />
                Share with Team Lead group
              </label>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={handleSaveNewClient}
              >
                Save to Directory
              </button>
            </div>
          )}

          {clients.length > 0 && (
            <>
              {clients.length > 4 && (
                <input
                  className="input"
                  style={{ marginBottom: 8 }}
                  value={clientSearch}
                  onChange={(e) => setClientSearch(e.target.value)}
                  placeholder="Search client name or WhatsApp..."
                />
              )}
              <div className="h-scroll" aria-label="Saved clients">
                {filteredClients.map((c) => (
                  <button
                    key={c.clientId}
                    type="button"
                    className={`chip ${selectedClientId === c.clientId ? 'active' : ''}`}
                    onClick={() => handleSelectClient(selectedClientId === c.clientId ? null : c)}
                  >
                    {c.clientName}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="field">
          <label className="field-label" htmlFor="gen-ref">
            Payer Reference {selectedFlow?.requireCustomerRef ? '(Required)' : '(Optional)'}
          </label>
          <input
            id="gen-ref"
            className="input"
            value={payerRef}
            onChange={(e) => {
              setPayerRef(e.target.value)
              setLocalError('')
            }}
            placeholder="Customer ID, Order Ref, or Mobile"
            maxLength={60}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="gen-flow">Business Flow</label>
          <select
            id="gen-flow"
            className="select"
            value={flowId}
            onChange={(e) => setFlowId(e.target.value)}
            disabled={!businessFlows || businessFlows.length === 0}
          >
            {(businessFlows || []).length === 0 ? (
              <option value="">No active business flows</option>
            ) : (
              businessFlows.map((f) => (
                <option key={f.flowId} value={f.flowId}>
                  {f.flowName || f.flowType} (₹{Number(f.allowedMinMinor || 100) / 100} – ₹
                  {Number(f.allowedMaxMinor || 10000000) / 100})
                </option>
              ))
            )}
          </select>
        </div>

        {(localError || error) && (
          <div className="banner banner-danger">
            <span>{localError || error}</span>
          </div>
        )}

        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy || !isOnline || isPaused || !flowId}
        >
          {busy ? 'Generating QR...' : 'GENERATE QR'}
        </button>
      </form>
    </div>
  )
}
