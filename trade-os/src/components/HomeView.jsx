import React from 'react'
import {
  FileText,
  Camera,
  Truck,
  Users,
  AlertTriangle,
  ArrowRight,
  ChevronRight
} from 'lucide-react'
import { formatDinTareekh, formatINR, formatWeightKg, todayIso } from '../lib/format.js'
import { getInwardItems } from '../lib/mandiRates.js'
import { getIndustryPack } from '../config/industryPacks.js'

export default function HomeView({
  company,
  invoices,
  payments,
  inwards,
  commissionEntries,
  onNavigate,
  onOpenPhotoCount,
  onOpenInvoice,
  onOpenSettings
}) {
  const today = todayIso()
  const todayInvoices = invoices.filter((inv) => inv.date === today && inv.status !== 'cancelled')
  const todaySale = todayInvoices.reduce((s, inv) => s + (Number(inv.grandTotal) || 0), 0)
  const todayCash = todayInvoices.reduce((s, inv) => s + (Number(inv.paidAmount) || 0), 0)
  const todayPaymentsExtra = payments
    .filter((p) => p.date === today && !p.invoiceId)
    .reduce((s, p) => s + (Number(p.amount) || 0), 0)
  const todayCollected = todayCash + todayPaymentsExtra
  const todayBaki = Math.max(0, todaySale - todayCash)

  const totalPendingComm = commissionEntries
    .filter((c) => c.status !== 'paid')
    .reduce((s, c) => s + (Number(c.totalComm) || 0), 0)

  const pack = getIndustryPack(company)
  const underweightCount = inwards.filter((w) => w.status === 'underweight').length
  const recentInvoices = [...invoices]
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 5)

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row-between" style={{ padding: '2px 2px 0' }}>
        <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-2)' }}>
          {formatDinTareekh(today)}
        </div>
        <span className="badge badge-gold">{company?.shortCode || 'CO'}</span>
      </div>

      {/* Incomplete company profile reminder */}
      {company && !company.gstin && (
        <button
          type="button"
          className="card pressable"
          style={{
            width: '100%',
            textAlign: 'left',
            padding: '10px 12px',
            borderColor: 'var(--gold-border)',
            background: 'rgba(229,184,92,0.08)'
          }}
          onClick={onOpenSettings}
        >
          <div className="row-between">
            <div className="row" style={{ fontSize: 12.5, color: 'var(--gold)', fontWeight: 600 }}>
              <AlertTriangle size={15} />
              <span>{company.name}: GSTIN & Bank details bharein</span>
            </div>
            <ChevronRight size={16} className="gold" />
          </div>
        </button>
      )}

      {/* Hero Aaj ki Sale Card (Matches Prototype) */}
      <div className="card card-gold" style={{ padding: '18px 16px' }}>
        <div className="row-between">
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-2)' }}>Aaj ki Sale</div>
          <div className="muted" style={{ fontSize: 11.5 }}>{todayInvoices.length} bills</div>
        </div>
        <div className="mono" style={{ fontSize: 34, fontWeight: 800, letterSpacing: '-0.02em', margin: '6px 0 12px' }}>
          {formatINR(todaySale)}
        </div>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <span className="badge badge-emerald" style={{ padding: '5px 10px', fontSize: 12 }}>
            Cash {formatINR(todayCollected)}
          </span>
          <span className="badge badge-muted" style={{ padding: '5px 10px', fontSize: 12 }}>
            Baki {formatINR(todayBaki)}
          </span>
        </div>
      </div>

      {/* 2x2 Primary Action Grid (Dynamic per Industry Pack) */}
      <div className="action-grid" style={{ marginTop: 0 }}>
        <button type="button" className="action-tile" onClick={() => onNavigate('bill')}>
          <FileText size={26} strokeWidth={1.8} />
          <span>{pack.labels.newBill}</span>
        </button>
        <button type="button" className="action-tile" onClick={onOpenPhotoCount}>
          <Camera size={26} strokeWidth={1.8} />
          <span>{pack.labels.photoCount}</span>
        </button>
        <button type="button" className="action-tile" onClick={() => onNavigate('maal', 'inward')}>
          <Truck size={26} strokeWidth={1.8} />
          <span>{pack.labels.inward}</span>
        </button>
        <button type="button" className="action-tile" onClick={() => onNavigate('khata', 'agents')}>
          <Users size={26} strokeWidth={1.8} />
          <span>{pack.labels.agents}</span>
        </button>
      </div>

      {/* Alert / Pending Strip */}
      {(underweightCount > 0 || totalPendingComm > 0) && (
        <div className="grid-2">
          {underweightCount > 0 && (
            <button
              type="button"
              className="card card-coral pressable"
              style={{ textAlign: 'left', padding: 11, marginTop: 0 }}
              onClick={() => onNavigate('maal', 'inward')}
            >
              <div className="coral" style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>
                Underweight Alert
              </div>
              <div style={{ fontSize: 17, fontWeight: 800, marginTop: 2 }}>
                {underweightCount} {underweightCount === 1 ? 'Truck' : 'Trucks'}
              </div>
            </button>
          )}
          {totalPendingComm > 0 && (
            <button
              type="button"
              className="card pressable"
              style={{ textAlign: 'left', padding: 11, marginTop: 0, borderColor: 'var(--gold-border)' }}
              onClick={() => onNavigate('khata', 'agents')}
            >
              <div className="gold" style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' }}>
                Comm. Pending
              </div>
              <div className="mono" style={{ fontSize: 17, fontWeight: 800, marginTop: 2 }}>
                {formatINR(totalPendingComm)}
              </div>
            </button>
          )}
        </div>
      )}

      {/* Recent Bills */}
      <div className="row-between" style={{ marginTop: 4 }}>
        <div className="section-title" style={{ margin: 0 }}>Recent Bills</div>
        <button
          type="button"
          className="btn btn-sm"
          style={{ padding: '4px 6px', color: 'var(--gold)', background: 'transparent' }}
          onClick={() => onNavigate('khata', 'daybook')}
        >
          Daybook <ArrowRight size={13} />
        </button>
      </div>

      {recentInvoices.length === 0 ? (
        <div className="card empty-state">
          Abhi koi bill nahi bana hai. <b>Naya Bill</b> dabakar shuru karein.
        </div>
      ) : (
        <div className="stack-sm">
          {recentInvoices.map((inv) => {
            const due = Math.max(0, Math.round((Number(inv.grandTotal) || 0) - (Number(inv.paidAmount) || 0)))
            return (
              <button
                key={inv.id}
                type="button"
                className="card pressable"
                style={{ width: '100%', textAlign: 'left', padding: '12px 13px', marginTop: 0 }}
                onClick={() => onOpenInvoice(inv)}
              >
                <div className="row-between">
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span style={{ fontSize: 14, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {inv.partyName || 'Cash Customer'}
                      </span>
                      <span className={`badge ${inv.billType === 'gst' ? 'badge-gold' : 'badge-muted'}`}>
                        {inv.billType === 'gst' ? 'GST' : 'Kaccha'}
                      </span>
                    </div>
                    <div className="muted" style={{ fontSize: 11.5, marginTop: 3 }}>
                      {inv.invoiceNo} · {inv.date}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div className="mono" style={{ fontSize: 15, fontWeight: 800 }}>
                      {formatINR(inv.grandTotal)}
                    </div>
                    <div style={{ fontSize: 11, marginTop: 2 }} className={due > 0 ? 'coral' : 'emerald'}>
                      {due > 0 ? `Baki ${formatINR(due)}` : 'Paid'}
                    </div>
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      )}

      {/* Latest Inward snapshot */}
      {inwards.length > 0 && (
        <>
          <div className="section-title" style={{ marginBottom: 0 }}>Latest Gaadi Aayi</div>
          {inwards.slice(0, 2).map((w) => {
            const mix = getInwardItems(w)
            const title = mix.length > 1
              ? `${mix.length} Mix Items (${mix[0]?.productName}...)`
              : (mix[0]?.productName || w.productName || 'Material')
            return (
            <button
              key={w.id}
              type="button"
              className="card pressable"
              style={{ width: '100%', textAlign: 'left', padding: '11px 13px', marginTop: 0 }}
              onClick={() => onNavigate('maal', 'inward')}
            >
              <div className="row-between">
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                    {w.vehicleNo || 'Truck'} · {title}
                  </div>
                  <div className="muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                    Challan {formatWeightKg(w.challanKg)} · Kaanta {formatWeightKg(w.kaantaKg)}
                  </div>
                </div>
                <span className={`badge ${w.status === 'underweight' ? 'badge-coral' : 'badge-emerald'}`}>
                  {w.status === 'underweight' ? `${formatWeightKg(w.diffKg)}` : 'OK'}
                </span>
              </div>
            </button>
            )
          })}
        </>
      )}
    </div>
  )
}
