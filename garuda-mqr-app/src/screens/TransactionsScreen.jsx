import React, { useMemo, useState } from 'react'
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

const FILTERS = [
  { id: 'ALL', label: 'All' },
  { id: 'VERIFIED', label: 'Verified' },
  { id: 'PENDING', label: 'Pending' },
  { id: 'LATE_REVIEW', label: 'Late Review' },
  { id: 'EXPIRED', label: 'Expired' }
]

function formatInrFromMinor(minor) {
  const rupees = Number(minor || 0) / 100
  return `₹${rupees.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}

function getStateMeta(entry) {
  const state = entry.paymentState || entry.verificationStatus || ''
  if (entry.verificationStatus === 'BANK_VERIFIED' || state === 'CONFIRMED' || state === 'BANK_VERIFIED') {
    return { label: 'Verified', cls: 'pill pill-sage', bucket: 'VERIFIED' }
  }
  if (state === 'UTR_SUBMITTED') return { label: 'UTR Submitted', cls: 'pill pill-warn', bucket: 'PENDING' }
  if (state === 'LATE_PAYMENT_REVIEW') return { label: 'Late Payment Review', cls: 'pill pill-warn', bucket: 'LATE_REVIEW' }
  if (state === 'EXPIRED') return { label: 'Expired', cls: 'pill pill-danger', bucket: 'EXPIRED' }
  if (entry.verificationStatus === 'REJECTED' || state === 'REJECTED' || state === 'DISPUTED') {
    return { label: entry.verificationStatus || state, cls: 'pill pill-danger', bucket: 'EXPIRED' }
  }
  return { label: 'Awaiting Payment', cls: 'pill pill-info', bucket: 'PENDING' }
}

export default function TransactionsScreen({
  ledgerEntries,
  selectedEntry,
  onSelectEntry,
  onRefresh,
  refreshing,
  isOnline,
  onToast
}) {
  const [filter, setFilter] = useState('ALL')

  const summary = useMemo(() => {
    let verifiedMinor = 0
    let pendingMinor = 0
    for (const row of ledgerEntries || []) {
      const meta = getStateMeta(row)
      if (meta.bucket === 'VERIFIED') verifiedMinor += Number(row.amountMinor || 0)
      else if (meta.bucket === 'PENDING' || meta.bucket === 'LATE_REVIEW') {
        pendingMinor += Number(row.amountMinor || 0)
      }
    }
    return { verifiedMinor, pendingMinor }
  }, [ledgerEntries])

  const filteredEntries = useMemo(() => {
    if (filter === 'ALL') return ledgerEntries || []
    return (ledgerEntries || []).filter((row) => getStateMeta(row).bucket === filter)
  }, [ledgerEntries, filter])

  const handleExportEvidence = async (entry) => {
    const evidence = {
      exportedAt: new Date().toISOString(),
      ledgerId: entry.ledgerId,
      sessionId: entry.sessionId,
      txnRef: entry.txnRef,
      flowId: entry.flowId,
      payerRef: entry.payerRef || null,
      amountMinor: entry.amountMinor,
      amountInr: Number(entry.amountMinor || 0) / 100,
      utr: entry.utr || null,
      paymentState: entry.paymentState,
      verificationStatus: entry.verificationStatus,
      submittedAt: entry.submittedAt || null,
      verifiedAt: entry.verifiedAt || null
    }
    const jsonText = JSON.stringify(evidence, null, 2)
    const fileName = `evidence_${entry.sessionId || entry.ledgerId || Date.now()}.json`

    try {
      const saved = await Filesystem.writeFile({
        path: fileName,
        data: jsonText,
        directory: Directory.Cache,
        encoding: Encoding.UTF8
      })
      await Share.share({
        title: 'Transaction Evidence JSON',
        text: `Evidence for ${entry.txnRef || entry.sessionId}`,
        url: saved.uri,
        dialogTitle: 'Export Evidence JSON'
      })
      onToast('Evidence JSON exported')
      return
    } catch {
      // Browser download fallback
    }

    try {
      const blob = new Blob([jsonText], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = fileName
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      onToast('Evidence JSON downloaded')
    } catch {
      onToast('Unable to export evidence JSON')
    }
  }

  return (
    <div>
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Verified Volume</div>
          <div className="kpi-value">{formatInrFromMinor(summary.verifiedMinor)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Pending Verification</div>
          <div className="kpi-value">{formatInrFromMinor(summary.pendingMinor)}</div>
        </div>
      </div>

      <div className="row-between" style={{ marginBottom: 10 }}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>Activity ({filteredEntries.length})</div>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!isOnline || refreshing}
          onClick={onRefresh}
        >
          {refreshing ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      <div className="h-scroll" aria-label="Transaction filters">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`chip ${filter === f.id ? 'active' : ''}`}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filteredEntries.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--muted)', padding: '24px 16px' }}>
          No transactions in this view.
        </div>
      ) : (
        filteredEntries.map((entry) => {
          const meta = getStateMeta(entry)
          return (
            <div
              key={entry.ledgerId || entry.sessionId}
              className="card card-tap"
              onClick={() => onSelectEntry(entry)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') onSelectEntry(entry)
              }}
            >
              <div className="row-between" style={{ marginBottom: 6 }}>
                <div style={{ fontSize: 18, fontWeight: 800 }}>{formatInrFromMinor(entry.amountMinor)}</div>
                <span className={meta.cls}>{meta.label}</span>
              </div>
              <div className="row-between" style={{ fontSize: 12, color: 'var(--muted)' }}>
                <span>Ref: {entry.payerRef || '—'}</span>
                <span className="mono">{entry.utr ? `UTR ${entry.utr}` : 'No UTR'}</span>
              </div>
            </div>
          )
        })
      )}

      {selectedEntry && (
        <div className="modal-backdrop" onClick={() => onSelectEntry(null)}>
          <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="row-between" style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 17, fontWeight: 800 }}>Transaction Details</div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onSelectEntry(null)}
              >
                Close
              </button>
            </div>

            <div className="card" style={{ background: 'var(--surface-alt)' }}>
              <div style={{ fontSize: 26, fontWeight: 800, marginBottom: 8 }}>
                {formatInrFromMinor(selectedEntry.amountMinor)}
              </div>
              <div style={{ display: 'grid', gap: 6, fontSize: 13 }}>
                <div className="row-between">
                  <span style={{ color: 'var(--muted)' }}>Status</span>
                  <span className={getStateMeta(selectedEntry).cls}>
                    {getStateMeta(selectedEntry).label}
                  </span>
                </div>
                <div className="row-between">
                  <span style={{ color: 'var(--muted)' }}>Session ID</span>
                  <span className="mono" style={{ fontSize: 11 }}>{selectedEntry.sessionId}</span>
                </div>
                <div className="row-between">
                  <span style={{ color: 'var(--muted)' }}>Payer Ref</span>
                  <span>{selectedEntry.payerRef || '—'}</span>
                </div>
                <div className="row-between">
                  <span style={{ color: 'var(--muted)' }}>12-Digit UTR</span>
                  <span className="mono">{selectedEntry.utr || 'Pending'}</span>
                </div>
                <div className="row-between">
                  <span style={{ color: 'var(--muted)' }}>Submitted At</span>
                  <span>
                    {selectedEntry.submittedAt
                      ? new Date(selectedEntry.submittedAt).toLocaleString('en-IN')
                      : '—'}
                  </span>
                </div>
                <div className="row-between">
                  <span style={{ color: 'var(--muted)' }}>Verified At</span>
                  <span>
                    {selectedEntry.verifiedAt
                      ? new Date(selectedEntry.verifiedAt).toLocaleString('en-IN')
                      : '—'}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleExportEvidence(selectedEntry)}
            >
              Export Evidence JSON
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
