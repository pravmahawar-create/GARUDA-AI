import React, { useEffect, useState } from 'react'
import { db, getActiveCompany, getSetting, getCustomers, getPayments, getInvoices } from '../db'
import { inrFull } from '../lib/money'
import { navigate } from '../App'
import useCompanyScope from '../lib/useCompanyScope'
import CompanyScopeBar from '../components/CompanyScopeBar'
import {
  buildGstr1Csv,
  buildGstr1DetailedCsv,
  buildGstr2Csv,
  buildGstr3BCsv,
  buildGstSummaryCsv,
  downloadCsv
} from '../lib/csv'
import { availableMonths, computeGstr1, computeGstr2, computeGstr3B, filterByPeriod } from '../lib/gstReports'
import { Icon } from '../components/Icon'

const monthKey = (d) => String(d || '').slice(0, 7)

export default function ReportsScreen() {
  const [r, setR] = useState(null)
  const [gstTab, setGstTab] = useState('gstr1') // 'gstr1' | 'gstr2' | 'gstr3b'
  const [period, setPeriod] = useState('all')
  const { scope, setScope, companies, activeId } = useCompanyScope()

  useEffect(() => {
    let cancelled = false
    setR(null) // INSTANT SYNCHRONOUS CLEAR TO PREVENT FLASHING OLD COMPANY REPORT DATA
    ;(async () => {
      if (!activeId && scope !== 'all') return
      const invoices = scope === 'all'
        ? await db.invoices.orderBy('createdAt').reverse().toArray()
        : await getInvoices(activeId)
      const payments = scope === 'all' ? await db.payments.toArray() : await getPayments(activeId)
      const customers = scope === 'all' ? await db.customers.toArray() : await getCustomers(activeId)
      const allStockTxs = await db.stockTransactions.toArray()
      const stockTxs = scope === 'all'
        ? allStockTxs
        : allStockTxs.filter((tx) => !tx.companyId || tx.companyId === activeId)
      const company = (activeId && companies.find((c) => c.id === activeId)) || (await getActiveCompany())
      const kacchaMode = Boolean(await getSetting('kacchaMode', false))
      if (cancelled) return

      const inScope = scope === 'all'
        ? invoices
        : invoices.filter((i) => !i.companyId || i.companyId === activeId)
      const visible = inScope.filter((i) => i.status !== 'cancelled' && (kacchaMode || i.billType !== 'kaccha'))
      const salesVisible = visible.filter((i) => i.direction !== 'purchase')

      const inScopeCustomers = new Set(salesVisible.map((i) => i.customerId))
      const totalRevenue = salesVisible.reduce((s, i) => s + (i.totals?.grandTotal || 0), 0)
      const totalPaid = payments.filter((p) => inScopeCustomers.has(p.customerId)).reduce((s, p) => s + (p.amount || 0), 0)
      const totalOutstanding = Math.max(0, totalRevenue - totalPaid)

      const today = new Date().toISOString().slice(0, 10)
      const todaySales = salesVisible.filter((i) => i.date === today).reduce((s, i) => s + (i.totals?.grandTotal || 0), 0)

      const thisMonth = today.slice(0, 7)
      const monthSales = salesVisible.filter((i) => monthKey(i.date) === thisMonth).reduce((s, i) => s + (i.totals?.grandTotal || 0), 0)
      const monthCount = salesVisible.filter((i) => monthKey(i.date) === thisMonth).length

      const itemTotals = {}
      for (const i of salesVisible) {
        for (const l of i.items || []) {
          const key = l.name
          itemTotals[key] = itemTotals[key] || { qty: 0, amount: 0 }
          itemTotals[key].qty += Number(l.qty) || 0
          itemTotals[key].amount += Number(l.amount) || 0
        }
      }
      const topItems = Object.entries(itemTotals).sort((a, b) => b[1].amount - a[1].amount).slice(0, 5)

      const bal = {}
      for (const c of customers) {
        const billed = salesVisible.filter((i) => i.customerId === c.id).reduce((s, i) => s + (i.totals?.grandTotal || 0), 0)
        const paid = payments.filter((p) => p.customerId === c.id).reduce((s, p) => s + (p.amount || 0), 0)
        bal[c.id] = billed - paid
      }
      const topDue = customers.map((c) => ({ name: c.name, bal: bal[c.id] || 0 })).filter((c) => c.bal > 0).sort((a, b) => b.bal - a.bal).slice(0, 5)

      const gstBills = salesVisible.filter((i) => i.billType !== 'kaccha' && (i.totals?.cgst || i.totals?.sgst || i.totals?.igst))
      const byMonth = {}
      for (const i of gstBills) {
        const m = monthKey(i.date)
        byMonth[m] = byMonth[m] || { count: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0, total: 0 }
        const t = i.totals
        byMonth[m].count++
        byMonth[m].taxable += t.taxable || 0
        byMonth[m].cgst += t.cgst || 0
        byMonth[m].sgst += t.sgst || 0
        byMonth[m].igst += t.igst || 0
        byMonth[m].total += (t.cgst || 0) + (t.sgst || 0) + (t.igst || 0)
      }
      const gstMonths = Object.keys(byMonth).sort().reverse().slice(0, 6).map((m) => {
        const cur = byMonth[m]
        const prevKey = Object.keys(byMonth).filter((x) => x < m).sort().pop()
        const prev = prevKey ? byMonth[prevKey] : null
        const change = prev && prev.total > 0 ? ((cur.total - prev.total) / prev.total) * 100 : null
        return { month: m, ...cur, change }
      })

      const payMode = {}
      for (const p of payments) payMode[p.mode || 'Other'] = (payMode[p.mode || 'Other'] || 0) + p.amount

      const customersById = {}
      for (const c of customers) customersById[c.id] = c
      const months = availableMonths(inScope, stockTxs)
      const gstr1 = computeGstr1(inScope, company, customersById, period)
      const gstr2 = computeGstr2(inScope, stockTxs, company, period)
      const gstr3b = computeGstr3B(gstr1, gstr2)

      setR({
        count: salesVisible.length,
        totalRevenue,
        totalPaid,
        totalOutstanding,
        todaySales,
        monthSales,
        monthCount,
        topItems,
        topDue,
        gstMonths,
        payMode,
        company,
        inScope,
        months,
        gstr1,
        gstr2,
        gstr3b
      })
    })()
    return () => { cancelled = true }
  }, [scope, activeId, period, companies])

  if (!r) return <div className="screen"><div className="center">Loading…</div></div>

  const exportGstr1 = () => {
    const scoped = filterByPeriod(r.inScope, period).filter((i) => i.status !== 'cancelled' && i.direction !== 'purchase')
    const csv = buildGstr1Csv(scoped, r.company)
    downloadCsv('GSTR-1-' + (period === 'all' ? new Date().toISOString().slice(0, 7) : period) + '.csv', csv)
  }

  const exportGstr1Detailed = () => {
    downloadCsv('GSTR-1-Detailed-' + period + '.csv', buildGstr1DetailedCsv(r.gstr1, r.company))
  }

  const exportGstr2 = () => {
    downloadCsv('GSTR-2-' + period + '.csv', buildGstr2Csv(r.gstr2, r.company))
  }

  const exportGstr3b = () => {
    downloadCsv('GSTR-3B-' + period + '.csv', buildGstr3BCsv(r.gstr3b, period, r.company))
  }

  const exportGst = () => {
    downloadCsv('GST-summary.csv', buildGstSummaryCsv(r.gstMonths))
  }

  return (
    <div className="screen">
      <header className="topbar backbar">
        <button className="back" onClick={() => navigate('#/')}>‹</button>
        <div className="top-title">Reports & GST</div>
      </header>
      <CompanyScopeBar scope={scope} setScope={setScope} activeName={companies.find((c) => c.id === activeId)?.name} companies={companies} />

      <div className="stat-grid">
        <div className="stat"><div className="stat-v">{inrFull(r.todaySales)}</div><div className="stat-l">Aaj ki bikri</div></div>
        <div className="stat"><div className="stat-v">{inrFull(r.monthSales)}</div><div className="stat-l">Is mahine ({r.monthCount} bills)</div></div>
        <div className="stat"><div className="stat-v">{r.count}</div><div className="stat-l">Total bills</div></div>
        <div className="stat"><div className="stat-v">{inrFull(r.totalRevenue)}</div><div className="stat-l">Total revenue</div></div>
        <div className="stat"><div className="stat-v due">{inrFull(r.totalOutstanding)}</div><div className="stat-l">Total baki</div></div>
      </div>

      <section className="card">
        <div className="card-title" style={{ justifyContent: 'space-between' }}>
          <span>GST Returns (GSTR-1 · 2 · 3B)</span>
          <select className="input" style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }} value={period} onChange={(e) => setPeriod(e.target.value)}>
            <option value="all">All Months</option>
            {r.months.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </div>

        <div className="scope-bar" style={{ marginBottom: 10 }}>
          <button type="button" className={`chip ${gstTab === 'gstr1' ? 'chip-active' : ''}`} onClick={() => setGstTab('gstr1')}>
            GSTR-1 (Outward)
          </button>
          <button type="button" className={`chip ${gstTab === 'gstr2' ? 'chip-active' : ''}`} onClick={() => setGstTab('gstr2')}>
            GSTR-2 (Inward ITC)
          </button>
          <button type="button" className={`chip ${gstTab === 'gstr3b' ? 'chip-active' : ''}`} onClick={() => setGstTab('gstr3b')}>
            GSTR-3B (Net Tax)
          </button>
        </div>

        {gstTab === 'gstr1' && (
          <div>
            <div className="vc-item"><span>Outward GST Bills</span><b>{r.gstr1.count}</b></div>
            <div className="vc-item"><span>B2B (GSTIN) / B2C-L / B2C-S</span><b>{r.gstr1.b2b.length} / {r.gstr1.b2cl.length} / {r.gstr1.b2cs.length}</b></div>
            <div className="vc-item"><span>Taxable Value</span><b>{inrFull(r.gstr1.taxable)}</b></div>
            <div className="vc-item"><span>CGST / SGST / IGST</span><b>{inrFull(r.gstr1.cgst)} / {inrFull(r.gstr1.sgst)} / {inrFull(r.gstr1.igst)}</b></div>
            <div className="vc-total">Total Outward Tax: {inrFull(r.gstr1.totalTax)}</div>
            {r.gstr1.hsnSummary.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <div className="ip-muted" style={{ fontWeight: 700, marginBottom: 4 }}>HSN Summary</div>
                {r.gstr1.hsnSummary.slice(0, 8).map((h, idx) => (
                  <div className="vc-item" key={idx} style={{ fontSize: 12 }}>
                    <span>{h.hsn} ({h.qty} {h.unit})</span>
                    <span>{inrFull(h.taxable)} + Tax {inrFull(h.totalTax)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="row-actions" style={{ marginTop: 10, gap: 8 }}>
              <button className="btn btn-sm" onClick={exportGstr1}><Icon name="download" size={14} /> GSTR-1 CSV</button>
              <button className="btn btn-sm btn-ghost" onClick={exportGstr1Detailed}><Icon name="download" size={14} /> Detailed + HSN CSV</button>
            </div>
          </div>
        )}

        {gstTab === 'gstr2' && (
          <div>
            <div className="vc-item"><span>Inward GST Supplies</span><b>{r.gstr2.count}</b></div>
            <div className="vc-item"><span>Inward Taxable Value</span><b>{inrFull(r.gstr2.taxable)}</b></div>
            <div className="vc-item"><span>CGST ITC / SGST ITC / IGST ITC</span><b>{inrFull(r.gstr2.cgst)} / {inrFull(r.gstr2.sgst)} / {inrFull(r.gstr2.igst)}</b></div>
            <div className="vc-total">Total Eligible ITC: {inrFull(r.gstr2.totalItc)}</div>
            {r.gstr2.entries.slice(0, 8).map((e) => (
              <div className="vc-item" key={e.id} style={{ fontSize: 12 }}>
                <span>{e.supplierName} {e.invoiceNo ? `#${e.invoiceNo}` : ''} · {e.date}</span>
                <b>ITC {inrFull(e.totalItc)}</b>
              </div>
            ))}
            {r.gstr2.count === 0 && <div className="ip-muted" style={{ marginTop: 6 }}>Abhi koi GST purchase bill ya GST stock inward nahi hai. Import ya Inventory se add karo.</div>}
            <div className="row-actions" style={{ marginTop: 10 }}>
              <button className="btn btn-sm" onClick={exportGstr2}><Icon name="download" size={14} /> GSTR-2 CSV</button>
            </div>
          </div>
        )}

        {gstTab === 'gstr3b' && (
          <div>
            <div className="vc-item"><span>3.1 Outward Taxable</span><b>{inrFull(r.gstr3b.outward.taxable)}</b></div>
            <div className="vc-item"><span>3.1 Outward Tax (CGST+SGST+IGST)</span><b>{inrFull(r.gstr3b.outward.totalTax)}</b></div>
            <div className="vc-item"><span>4. Eligible ITC</span><b className="ok">- {inrFull(r.gstr3b.itc.totalItc)}</b></div>
            <div className="vc-item"><span>Net CGST / SGST / IGST Payable</span><b>{inrFull(r.gstr3b.payable.cgst)} / {inrFull(r.gstr3b.payable.sgst)} / {inrFull(r.gstr3b.payable.igst)}</b></div>
            <div className="vc-total">Net Tax Payable: {inrFull(r.gstr3b.payable.netPayable)}</div>
            {r.gstr3b.payable.itcCarryForward > 0 && (
              <div className="ip-muted" style={{ marginTop: 4 }}>ITC Credit Carry Forward: <b>{inrFull(r.gstr3b.payable.itcCarryForward)}</b></div>
            )}
            <div className="row-actions" style={{ marginTop: 10 }}>
              <button className="btn btn-sm" onClick={exportGstr3b}><Icon name="download" size={14} /> GSTR-3B CSV</button>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <div className="card-title">GST monthly (CGST/SGST/IGST) — growth/downfall</div>
        <div className="row-actions">
          <button className="btn btn-sm" onClick={exportGst}><Icon name="download" size={14} /> CSV</button>
        </div>
        {r.gstMonths.length === 0 && <div className="ip-muted">Abhi GST bills nahi.</div>}
        {r.gstMonths.map((m) => (
          <div className="gst-month" key={m.month}>
            <div className="gst-month-head">
              <b>{m.month}</b>
              <span className={`gst-change ${m.change >= 0 ? 'up' : 'down'}`}>{m.change === null ? '' : (m.change >= 0 ? '↑ ' : '↓ ') + Math.abs(m.change).toFixed(1) + '%'}</span>
            </div>
            <div className="gst-cols">
              <span>CGST {inrFull(m.cgst)}</span>
              <span>SGST {inrFull(m.sgst)}</span>
              <span>IGST {inrFull(m.igst)}</span>
            </div>
            <div className="ip-muted">{m.count} bills · taxable {inrFull(m.taxable)} · total GST {inrFull(m.total)}</div>
          </div>
        ))}
      </section>

      {Object.keys(r.payMode).length > 0 && (
        <section className="card">
          <div className="card-title">Payment mode analytics</div>
          {Object.entries(r.payMode).sort((a, b) => b[1] - a[1]).map(([m, v]) => (
            <div className="vc-item" key={m}><span>{m}</span><b>{inrFull(v)}</b></div>
          ))}
        </section>
      )}

      {r.topItems.length > 0 && (
        <section className="card">
          <div className="card-title">Top items (amount)</div>
          {r.topItems.map(([name, v]) => (
            <div className="vc-item" key={name}><span>{name} <span className="ip-muted">({v.qty} qty)</span></span><b>{inrFull(v.amount)}</b></div>
          ))}
        </section>
      )}

      {r.topDue.length > 0 && (
        <section className="card">
          <div className="card-title">Sabse zyada baki</div>
          {r.topDue.map((c) => (
            <div className="vc-item" key={c.name}><span>{c.name}</span><b className="due">{inrFull(c.bal)}</b></div>
          ))}
        </section>
      )}
    </div>
  )
}
