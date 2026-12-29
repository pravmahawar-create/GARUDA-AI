import React, { useEffect, useState, useCallback, useRef } from 'react'
import {
  db,
  uid,
  logAuditEntry,
  getActiveCompanyId,
  setActiveCompanyId,
  exportFullBackupJson,
  restoreFullBackupJson
} from './db/db.js'
import { seedIfEmpty, buildStarterProducts } from './db/seed.js'
import {
  toKg,
  toCementBags,
  isCementCategory,
  zeroGapDeleteAndResequence,
  computeInvoiceEditStockDeltas,
  computePaymentAdjustedPaidAmount,
  buildGstr1Csv
} from './lib/calc.js'
import { todayIso } from './lib/format.js'
import { saveAndShareTextFile } from './lib/nativeShare.js'
import { runTopBackHandler, exitNativeApp } from './lib/nativeMedia.js'
import { getInwardItems } from './lib/mandiRates.js'

import Header from './components/Header.jsx'
import BottomNav from './components/BottomNav.jsx'
import { Toast } from './components/Toast.jsx'
import HomeView from './components/HomeView.jsx'
import QuickBillView from './components/QuickBillView.jsx'
import MaalView from './components/MaalView.jsx'
import KhataView from './components/KhataView.jsx'
import SettingsView from './components/SettingsView.jsx'
import InvoicePrintModal from './components/InvoicePrintModal.jsx'
import PhotoCountModal from './components/PhotoCountModal.jsx'
import StatementModal from './components/StatementModal.jsx'
import GarudaAssistantModal, { GarudaFab } from './components/GarudaAssistantModal.jsx'
import OnboardingModal from './components/OnboardingModal.jsx'

export default function App() {
  const [ready, setReady] = useState(false)
  const [companies, setCompanies] = useState([])
  const [activeCompanyId, setActiveCompanyIdState] = useState('')
  const [activeTab, setActiveTab] = useState('home')
  const [maalSubTab, setMaalSubTab] = useState('inward')
  const [khataSubTab, setKhataSubTab] = useState('daybook')
  const [showSettings, setShowSettings] = useState(false)
  const [showPhotoCount, setShowPhotoCount] = useState(false)
  const [showGaruda, setShowGaruda] = useState(false)
  const [statementState, setStatementState] = useState({ open: false, partyId: 'all' })
  const [pendingPhotoCount, setPendingPhotoCount] = useState(null)
  const [pendingBillDraft, setPendingBillDraft] = useState(null)
  const [editingInvoice, setEditingInvoice] = useState(null)
  const [activeInvoice, setActiveInvoice] = useState(null)
  const [auditLogs, setAuditLogs] = useState([])
  const [toast, setToast] = useState(null)
  const toastTimer = useRef(null)
  const lastBackPress = useRef(0)
  const tabHistoryRef = useRef(['home'])
  const navStateRef = useRef({ activeInvoice: null, statementOpen: false, showPhotoCount: false, showGaruda: false, showSettings: false, activeTab: 'home' })
  navStateRef.current = { activeInvoice, statementOpen: statementState.open, showPhotoCount, showGaruda, showSettings, activeTab }

  // Company-scoped state
  const [agents, setAgents] = useState([])
  const [parties, setParties] = useState([])
  const [products, setProducts] = useState([])
  const [invoices, setInvoices] = useState([])
  const [payments, setPayments] = useState([])
  const [commissionEntries, setCommissionEntries] = useState([])
  const [inwards, setInwards] = useState([])
  const [vehicles, setVehicles] = useState([])
  const [vehicleTrips, setVehicleTrips] = useState([])
  const [labourers, setLabourers] = useState([])
  const [labourAttendance, setLabourAttendance] = useState([])
  const [labourPayments, setLabourPayments] = useState([])

  const showToast = useCallback((message, type = '') => {
    setToast({ message, type })
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 2600)
  }, [])

  const loadCompanyData = useCallback(async (companyId) => {
    if (!companyId) return
    const [
      ag,
      pa,
      pr,
      inv,
      pay,
      comm,
      inw,
      veh,
      trips,
      lab,
      att,
      lpay,
      aud
    ] = await Promise.all([
      db.agents.where('companyId').equals(companyId).toArray(),
      db.parties.where('companyId').equals(companyId).toArray(),
      db.products.where('companyId').equals(companyId).toArray(),
      db.invoices.where('companyId').equals(companyId).toArray(),
      db.payments.where('companyId').equals(companyId).toArray(),
      db.commissionEntries.where('companyId').equals(companyId).toArray(),
      db.inwards.where('companyId').equals(companyId).toArray(),
      db.vehicles.where('companyId').equals(companyId).toArray(),
      db.vehicleTrips.where('companyId').equals(companyId).toArray(),
      db.labourers.where('companyId').equals(companyId).toArray(),
      db.labourAttendance.where('companyId').equals(companyId).toArray(),
      db.labourPayments.where('companyId').equals(companyId).toArray(),
      db.auditLog.where('companyId').equals(companyId).toArray()
    ])
    setAgents(ag.sort((a, b) => a.name.localeCompare(b.name)))
    setParties(pa.sort((a, b) => a.name.localeCompare(b.name)))
    setProducts(pr.sort((a, b) => `${a.category} ${a.brand} ${a.variant}`.localeCompare(`${b.category} ${b.brand} ${b.variant}`)))
    setInvoices(inv.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.seqNo || 0) - (a.seqNo || 0)))
    setPayments(pay.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '')))
    setCommissionEntries(comm.sort((a, b) => (b.date || '').localeCompare(a.date || '')))
    setInwards(inw.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '')))
    setVehicles(veh)
    setVehicleTrips(trips.sort((a, b) => (b.date || '').localeCompare(a.date || '')))
    setLabourers(lab)
    setLabourAttendance(att)
    setLabourPayments(lpay)
    setAuditLogs(aud.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || '')).slice(0, 80))
  }, [])

  const boot = useCallback(async () => {
    await seedIfEmpty()
    const comps = await db.companies.toArray()
    const activeId = await getActiveCompanyId()
    const validId = comps.some((c) => c.id === activeId) ? activeId : comps[0]?.id || ''
    setCompanies(comps)
    setActiveCompanyIdState(validId)
    if (validId) {
      await loadCompanyData(validId)
    }
    setReady(true)
  }, [loadCompanyData])

  useEffect(() => {
    boot()
  }, [boot])

  // Android 3-Tier Back Cascade (hardware back + gesture back + browser popstate)
  useEffect(() => {
    const handleBackCascade = () => {
      // Tier 1a: Nested modal / drawer / confirm dialog registered via pushBackHandler
      if (runTopBackHandler()) {
        return true
      }

      const { activeInvoice: inv, statementOpen: stmt, showPhotoCount: photo, showGaruda: garuda, showSettings: settings, activeTab: tab } = navStateRef.current

      // Tier 1b: Top-level modals & full-screen overlays
      if (inv) {
        setActiveInvoice(null)
        return true
      }
      if (stmt) {
        setStatementState({ open: false, partyId: 'all' })
        return true
      }
      if (garuda) {
        setShowGaruda(false)
        return true
      }
      if (photo) {
        setShowPhotoCount(false)
        return true
      }
      if (settings) {
        setShowSettings(false)
        return true
      }

      // Tier 2: Pop real visited tab history back to Home
      const hist = tabHistoryRef.current
      if (hist.length > 1) {
        hist.pop()
        const prevTab = hist[hist.length - 1] || 'home'
        setActiveTab(prevTab)
        return true
      }
      if (tab !== 'home') {
        tabHistoryRef.current = ['home']
        setActiveTab('home')
        return true
      }

      // Tier 3: Home root double-back exit guard (2.5s window)
      const now = Date.now()
      if (now - lastBackPress.current < 2500) {
        exitNativeApp()
        return false
      }
      lastBackPress.current = now
      showToast('App se bahar nikalne ke liye dubara Back dabayein')
      return true
    }

    window.__garudaHandleBack = () => {
      handleBackCascade()
    }

    const handlePopState = () => {
      const consumed = handleBackCascade()
      if (consumed) {
        window.history.pushState({ guard: true }, '')
      }
    }

    window.history.pushState({ guard: true }, '')
    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
      if (window.__garudaHandleBack) delete window.__garudaHandleBack
    }
  }, [showToast])

  const activeCompany = companies.find((c) => c.id === activeCompanyId) || companies[0] || null

  const handleSelectCompany = async (id) => {
    setActiveCompanyIdState(id)
    await setActiveCompanyId(id)
    await loadCompanyData(id)
    setShowSettings(false)
    showToast(`Switched: ${companies.find((c) => c.id === id)?.shortName || id}`)
  }

  const handleNavigate = (tab, sub) => {
    setShowSettings(false)
    setActiveTab(tab)
    const hist = tabHistoryRef.current
    if (tab === 'home') {
      tabHistoryRef.current = ['home']
    } else if (hist[hist.length - 1] !== tab) {
      hist.push(tab)
      if (hist.length > 10) hist.shift()
    }
    if (tab === 'maal' && sub) setMaalSubTab(sub)
    if (tab === 'khata' && sub) setKhataSubTab(sub)
  }

  // ---- Business Actions ----
  const handleQuickAddParty = async ({ name, mobile, gstin, address, agentId }) => {
    const record = {
      id: uid('party'),
      companyId: activeCompanyId,
      name,
      mobile: mobile || '',
      address: address || '',
      gstin: (gstin || '').trim().toUpperCase(),
      agentId: agentId || null,
      creditLimit: 0,
      openingBalance: 0,
      createdAt: new Date().toISOString()
    }
    await db.parties.put(record)
    await loadCompanyData(activeCompanyId)
    showToast(`Party added: ${name}`, 'success')
    return record
  }

  const handleSaveInvoice = async (invoicePayload, linkedAgent, commPreview) => {
    const inv = {
      ...invoicePayload,
      id: uid('inv'),
      createdAt: new Date().toISOString()
    }
    await db.transaction(
      'rw',
      [db.invoices, db.products, db.commissionEntries],
      async () => {
        await db.invoices.put(inv)

        // Auto decrement stock for linked catalog products
        for (const it of inv.items || []) {
          if (!it.productId) continue
          const prod = await db.products.get(it.productId)
          if (!prod) continue
          const delta = isCementCategory(prod.category)
            ? toCementBags(it.qty, it.unit)
            : toKg(it.qty, it.unit)
          const nextStock = Math.max(0, Math.round(((Number(prod.stockQty) || 0) - delta) * 100) / 100)
          await db.products.update(prod.id, { stockQty: nextStock, updatedAt: new Date().toISOString() })
        }

        // Auto create commission ledger entry if party has linked agent
        if (linkedAgent && commPreview?.totalComm > 0) {
          await db.commissionEntries.put({
            id: uid('comm'),
            companyId: activeCompanyId,
            agentId: linkedAgent.id,
            agentName: linkedAgent.name,
            partyId: inv.partyId,
            partyName: inv.partyName,
            invoiceId: inv.id,
            invoiceNo: inv.invoiceNo,
            date: inv.date,
            steelQtyKg: commPreview.steelQtyKg,
            steelComm: commPreview.steelComm,
            cementQtyBags: commPreview.cementQtyBags,
            cementComm: commPreview.cementComm,
            totalComm: commPreview.totalComm,
            status: 'pending',
            paidDate: '',
            note: '',
            createdAt: new Date().toISOString()
          })
        }
      }
    )

    await loadCompanyData(activeCompanyId)
    setActiveInvoice(inv)
    showToast(`Bill saved: ${inv.invoiceNo}`, 'success')
    return inv
  }

  const handleUpdateInvoice = async (invoiceId, updatedPayload, linkedAgent, commPreview) => {
    const oldInv = await db.invoices.get(invoiceId)
    if (!oldInv) {
      showToast('Bill nahi mila', 'error')
      return null
    }
    const mergedInv = {
      ...oldInv,
      ...updatedPayload,
      id: invoiceId,
      updatedAt: new Date().toISOString()
    }
    const allProds = await db.products.where('companyId').equals(activeCompanyId).toArray()
    const prodMap = new Map(allProds.map((p) => [p.id, p]))
    const deltas = oldInv.status === 'cancelled'
      ? new Map()
      : computeInvoiceEditStockDeltas(oldInv.items || [], mergedInv.items || [], prodMap)

    await db.transaction(
      'rw',
      [db.invoices, db.products, db.commissionEntries, db.auditLog],
      async () => {
        await db.invoices.put(mergedInv)

        // Apply net stock delta (positive => subtract, negative => restore)
        for (const [pid, delta] of deltas.entries()) {
          const prod = await db.products.get(pid)
          if (!prod) continue
          const nextStock = Math.max(0, Math.round(((Number(prod.stockQty) || 0) - delta) * 100) / 100)
          await db.products.update(pid, { stockQty: nextStock, updatedAt: new Date().toISOString() })
        }

        // Sync commission entry delta
        const existingComms = await db.commissionEntries.where('invoiceId').equals(invoiceId).toArray()
        if (linkedAgent && commPreview?.totalComm > 0) {
          const prev = existingComms[0]
          await db.commissionEntries.put({
            id: prev?.id || uid('comm'),
            companyId: activeCompanyId,
            agentId: linkedAgent.id,
            agentName: linkedAgent.name,
            partyId: mergedInv.partyId,
            partyName: mergedInv.partyName,
            invoiceId,
            invoiceNo: mergedInv.invoiceNo,
            date: mergedInv.date,
            steelQtyKg: commPreview.steelQtyKg,
            steelComm: commPreview.steelComm,
            cementQtyBags: commPreview.cementQtyBags,
            cementComm: commPreview.cementComm,
            totalComm: commPreview.totalComm,
            status: mergedInv.status === 'cancelled' ? 'cancelled' : (prev?.status === 'paid' ? 'paid' : 'pending'),
            paidDate: prev?.paidDate || '',
            note: prev?.note || '',
            createdAt: prev?.createdAt || new Date().toISOString()
          })
          if (existingComms.length > 1) {
            for (const extra of existingComms.slice(1)) {
              await db.commissionEntries.delete(extra.id)
            }
          }
        } else if (existingComms.length > 0) {
          for (const c of existingComms) {
            await db.commissionEntries.delete(c.id)
          }
        }

        await logAuditEntry({
          companyId: activeCompanyId,
          actionType: 'edit_invoice',
          entityType: 'invoice',
          entityId: invoiceId,
          summary: `Edited bill ${mergedInv.invoiceNo} (${mergedInv.partyName})`,
          before: oldInv,
          after: mergedInv
        })
      }
    )

    await loadCompanyData(activeCompanyId)
    setEditingInvoice(null)
    setActiveInvoice(mergedInv)
    showToast(`Bill updated: ${mergedInv.invoiceNo}`, 'success')
    return mergedInv
  }

  const handleRevokeInvoice = async (invoiceId, reason = '') => {
    const inv = await db.invoices.get(invoiceId)
    if (!inv) {
      showToast('Bill nahi mila', 'error')
      return null
    }
    const isCurrentlyCancelled = inv.status === 'cancelled'
    const nextStatus = isCurrentlyCancelled ? 'saved' : 'cancelled'
    const updated = {
      ...inv,
      status: nextStatus,
      cancelReason: isCurrentlyCancelled ? '' : String(reason || '').trim(),
      updatedAt: new Date().toISOString()
    }

    await db.transaction(
      'rw',
      [db.invoices, db.products, db.commissionEntries, db.auditLog],
      async () => {
        await db.invoices.put(updated)

        // Restore stock when cancelling; re-deduct when restoring
        for (const it of inv.items || []) {
          if (!it.productId) continue
          const prod = await db.products.get(it.productId)
          if (!prod) continue
          const qty = isCementCategory(prod.category)
            ? toCementBags(it.qty, it.unit)
            : toKg(it.qty, it.unit)
          const nextStock = isCurrentlyCancelled
            ? Math.max(0, Math.round(((Number(prod.stockQty) || 0) - qty) * 100) / 100)
            : Math.max(0, Math.round(((Number(prod.stockQty) || 0) + qty) * 100) / 100)
          await db.products.update(prod.id, { stockQty: nextStock, updatedAt: new Date().toISOString() })
        }

        // Reverse/restore linked commission entries
        const comms = await db.commissionEntries.where('invoiceId').equals(invoiceId).toArray()
        for (const c of comms) {
          await db.commissionEntries.update(c.id, {
            status: isCurrentlyCancelled ? (c.paidDate ? 'paid' : 'pending') : 'cancelled'
          })
        }

        await logAuditEntry({
          companyId: activeCompanyId,
          actionType: isCurrentlyCancelled ? 'restore_invoice' : 'revoke_invoice',
          entityType: 'invoice',
          entityId: invoiceId,
          summary: isCurrentlyCancelled
            ? `Restored bill ${inv.invoiceNo}`
            : `Cancelled/Revoked bill ${inv.invoiceNo}`,
          before: { status: inv.status },
          after: { status: nextStatus }
        })
      }
    )

    await loadCompanyData(activeCompanyId)
    if (activeInvoice?.id === invoiceId) {
      setActiveInvoice(updated)
    }
    showToast(
      isCurrentlyCancelled ? `Bill restored: ${inv.invoiceNo}` : `Bill cancelled: ${inv.invoiceNo} (stock restored)`,
      'success'
    )
    return updated
  }

  const handleRecordInvoicePayment = async (invoice, amount, mode) => {
    const newPaid = Math.min(Number(invoice.grandTotal) || 0, (Number(invoice.paidAmount) || 0) + amount)
    const payRec = {
      id: uid('pay'),
      companyId: activeCompanyId,
      partyId: invoice.partyId || '',
      invoiceId: invoice.id,
      date: todayIso(),
      mode,
      amount,
      note: `Bill ${invoice.invoiceNo}`,
      createdAt: new Date().toISOString()
    }
    await db.transaction('rw', [db.invoices, db.payments, db.auditLog], async () => {
      await db.invoices.update(invoice.id, { paidAmount: newPaid })
      await db.payments.put(payRec)
      await logAuditEntry({
        companyId: activeCompanyId,
        actionType: 'record_payment',
        entityType: 'payment',
        entityId: payRec.id,
        summary: `Payment ₹${amount} (${mode}) for ${invoice.invoiceNo}`,
        before: { invoiceId: invoice.id, paidAmount: Number(invoice.paidAmount) || 0 },
        after: { invoiceId: invoice.id, paidAmount: newPaid, payment: payRec }
      })
    })
    await loadCompanyData(activeCompanyId)
    setActiveInvoice({ ...invoice, paidAmount: newPaid })
    showToast('Payment saved', 'success')
  }

  const handleEditPayment = async (paymentId, patch) => {
    const oldPay = await db.payments.get(paymentId)
    if (!oldPay) return showToast('Payment record nahi mila', 'error')
    const newAmount = Math.max(0, Number(patch.amount ?? oldPay.amount) || 0)
    if (newAmount <= 0) return showToast('Sahi payment amount daalein', 'error')
    const updatedPay = {
      ...oldPay,
      amount: newAmount,
      mode: patch.mode || oldPay.mode || 'Cash',
      date: patch.date || oldPay.date || todayIso(),
      note: patch.note !== undefined ? String(patch.note).trim() : oldPay.note || ''
    }
    await db.transaction('rw', [db.payments, db.invoices, db.auditLog], async () => {
      await db.payments.put(updatedPay)
      if (oldPay.invoiceId) {
        const inv = await db.invoices.get(oldPay.invoiceId)
        if (inv) {
          const nextPaid = computePaymentAdjustedPaidAmount(
            inv.paidAmount,
            inv.grandTotal,
            oldPay.amount,
            newAmount
          )
          await db.invoices.update(inv.id, { paidAmount: nextPaid })
        }
      }
      await logAuditEntry({
        companyId: activeCompanyId,
        actionType: 'edit_payment',
        entityType: 'payment',
        entityId: paymentId,
        summary: `Edited payment ₹${oldPay.amount} → ₹${newAmount}`,
        before: oldPay,
        after: updatedPay
      })
    })
    await loadCompanyData(activeCompanyId)
    showToast('Payment updated', 'success')
  }

  const handleDeletePayment = async (paymentId) => {
    const oldPay = await db.payments.get(paymentId)
    if (!oldPay) return showToast('Payment record nahi mila', 'error')
    await db.transaction('rw', [db.payments, db.invoices, db.auditLog], async () => {
      await db.payments.delete(paymentId)
      if (oldPay.invoiceId) {
        const inv = await db.invoices.get(oldPay.invoiceId)
        if (inv) {
          const nextPaid = computePaymentAdjustedPaidAmount(
            inv.paidAmount,
            inv.grandTotal,
            oldPay.amount,
            0
          )
          await db.invoices.update(inv.id, { paidAmount: nextPaid })
        }
      }
      await logAuditEntry({
        companyId: activeCompanyId,
        actionType: 'delete_payment',
        entityType: 'payment',
        entityId: paymentId,
        summary: `Deleted payment ₹${oldPay.amount} (${oldPay.mode})`,
        before: oldPay,
        after: null
      })
    })
    await loadCompanyData(activeCompanyId)
    showToast('Payment deleted & balance updated', 'success')
  }

  const handleSaveInward = async (entry) => {
    const rec = { ...entry, id: uid('inw'), createdAt: new Date().toISOString() }
    const mixLines = getInwardItems(rec)
    await db.transaction('rw', [db.inwards, db.products], async () => {
      await db.inwards.put(rec)
      // Auto increment stock for EVERY mix item (8mm/10mm/12mm/16mm or ACC/UltraTech/Mycem)
      if (Array.isArray(rec.items) && rec.items.length > 0) {
        for (const it of mixLines) {
          if (!it.productId) continue
          const prod = await db.products.get(it.productId)
          if (!prod) continue
          const addQty = isCementCategory(prod.category)
            ? toCementBags(it.qty, it.unit)
            : toKg(it.qty, it.unit)
          await db.products.update(prod.id, {
            stockQty: Math.round(((Number(prod.stockQty) || 0) + addQty) * 100) / 100,
            updatedAt: new Date().toISOString()
          })
        }
      } else {
        // Legacy single-product entry fallback using actual KAANTA weight
        const prod = await db.products.get(rec.productId)
        if (prod) {
          const addQty = isCementCategory(prod.category)
            ? Math.round((rec.kaantaKg / 50) * 100) / 100
            : rec.kaantaKg
          await db.products.update(prod.id, {
            stockQty: Math.round(((Number(prod.stockQty) || 0) + addQty) * 100) / 100,
            updatedAt: new Date().toISOString()
          })
        }
      }
    })
    await loadCompanyData(activeCompanyId)
    showToast(
      rec.status === 'underweight'
        ? `Saved! Underweight alert: ${rec.diffKg} kg`
        : mixLines.length > 1
          ? `Mix Gaadi (${mixLines.length} items) saved & stock updated`
          : 'Inward entry saved & stock updated',
      rec.status === 'underweight' ? 'error' : 'success'
    )
  }

  const handleDeleteInward = async (w) => {
    const mixLines = getInwardItems(w)
    await db.transaction('rw', [db.inwards, db.products], async () => {
      await db.inwards.delete(w.id)
      if (Array.isArray(w.items) && w.items.length > 0) {
        for (const it of mixLines) {
          if (!it.productId) continue
          const prod = await db.products.get(it.productId)
          if (!prod) continue
          const revertQty = isCementCategory(prod.category)
            ? toCementBags(it.qty, it.unit)
            : toKg(it.qty, it.unit)
          const nextStock = Math.max(0, Math.round(((Number(prod.stockQty) || 0) - revertQty) * 100) / 100)
          await db.products.update(prod.id, {
            stockQty: nextStock,
            updatedAt: new Date().toISOString()
          })
        }
      } else if (w.productId && Number(w.kaantaKg) > 0) {
        const prod = await db.products.get(w.productId)
        if (prod) {
          const revertQty = isCementCategory(prod.category)
            ? Math.round((w.kaantaKg / 50) * 100) / 100
            : w.kaantaKg
          const nextStock = Math.max(0, Math.round(((Number(prod.stockQty) || 0) - revertQty) * 100) / 100)
          await db.products.update(prod.id, {
            stockQty: nextStock,
            updatedAt: new Date().toISOString()
          })
        }
      }
    })
    await loadCompanyData(activeCompanyId)
    showToast('Inward entry deleted & stock reverted')
  }

  const handleSaveProduct = async (prod) => {
    const prev = prod.id ? await db.products.get(prod.id) : null
    const record = {
      ...prod,
      id: prod.id || uid('prod'),
      updatedAt: new Date().toISOString()
    }
    await db.transaction('rw', [db.products, db.auditLog], async () => {
      await db.products.put(record)
      if (prev && Number(prev.stockQty) !== Number(record.stockQty)) {
        await logAuditEntry({
          companyId: activeCompanyId,
          actionType: 'update_stock',
          entityType: 'product',
          entityId: record.id,
          summary: `Stock ${record.brand} ${record.variant}: ${prev.stockQty || 0} → ${record.stockQty || 0} ${record.stockUnit || record.unit}`,
          before: prev,
          after: record
        })
      }
    })
    await loadCompanyData(activeCompanyId)
    showToast('Product saved', 'success')
  }

  const handleUpdateStockDirect = async (productId, newStockQty) => {
    const prev = await db.products.get(productId)
    if (!prev) return showToast('Product nahi mila', 'error')
    const safeStock = Math.max(0, Number(newStockQty) || 0)
    const after = { ...prev, stockQty: safeStock, updatedAt: new Date().toISOString() }
    await db.transaction('rw', [db.products, db.auditLog], async () => {
      await db.products.put(after)
      await logAuditEntry({
        companyId: activeCompanyId,
        actionType: 'update_stock',
        entityType: 'product',
        entityId: productId,
        summary: `Stock ${prev.brand} ${prev.variant}: ${prev.stockQty || 0} → ${safeStock} ${prev.stockUnit || prev.unit}`,
        before: prev,
        after
      })
    })
    await loadCompanyData(activeCompanyId)
    showToast(`Stock updated: ${safeStock} ${prev.stockUnit || prev.unit}`, 'success')
  }

  const handleUpdateProductRate = async (productId, saleRate) => {
    await db.products.update(productId, { saleRate, updatedAt: new Date().toISOString() })
    await loadCompanyData(activeCompanyId)
    showToast('Rate updated', 'success')
  }

  const handleDeleteProduct = async (productId) => {
    await db.products.delete(productId)
    await loadCompanyData(activeCompanyId)
    showToast('Product removed')
  }

  const handleSaveParty = async (party) => {
    const prev = party.id ? await db.parties.get(party.id) : null
    const record = {
      ...party,
      companyId: party.companyId || activeCompanyId,
      id: party.id || uid('party'),
      archived: party.archived !== undefined ? Boolean(party.archived) : Boolean(prev?.archived),
      createdAt: party.createdAt || prev?.createdAt || new Date().toISOString()
    }
    await db.transaction('rw', [db.parties, db.auditLog], async () => {
      await db.parties.put(record)
      await logAuditEntry({
        companyId: activeCompanyId,
        actionType: prev ? 'edit_party' : 'add_new_party',
        entityType: 'party',
        entityId: record.id,
        summary: prev ? `Edited party ${record.name}` : `Added party ${record.name}`,
        before: prev || null,
        after: record
      })
    })
    await loadCompanyData(activeCompanyId)
    showToast('Party saved', 'success')
    return record
  }

  const handleArchiveParty = async (partyId, archived) => {
    const prev = await db.parties.get(partyId)
    if (!prev) return
    await db.parties.update(partyId, { archived: Boolean(archived) })
    await loadCompanyData(activeCompanyId)
    showToast(archived ? `Party archived: ${prev.name}` : `Party restored: ${prev.name}`, 'success')
  }

  const handleDeleteParty = async (id) => {
    const prev = await db.parties.get(id)
    await db.transaction('rw', [db.parties, db.auditLog], async () => {
      await db.parties.delete(id)
      if (prev) {
        await logAuditEntry({
          companyId: activeCompanyId,
          actionType: 'delete_party',
          entityType: 'party',
          entityId: id,
          summary: `Deleted party ${prev.name}`,
          before: prev,
          after: null
        })
      }
    })
    await loadCompanyData(activeCompanyId)
    showToast('Party deleted')
  }

  const handleAddPartyPayment = async (party, amount, mode, note = 'Khata payment') => {
    const payRec = {
      id: uid('pay'),
      companyId: activeCompanyId,
      partyId: party.id,
      invoiceId: null,
      date: todayIso(),
      mode,
      amount,
      note: note || 'Khata payment',
      createdAt: new Date().toISOString()
    }
    await db.transaction('rw', [db.payments, db.auditLog], async () => {
      await db.payments.put(payRec)
      await logAuditEntry({
        companyId: activeCompanyId,
        actionType: 'record_payment',
        entityType: 'payment',
        entityId: payRec.id,
        summary: `Payment ₹${amount} (${mode}) from ${party.name}`,
        before: null,
        after: payRec
      })
    })
    await loadCompanyData(activeCompanyId)
    showToast(`Payment received: ₹${amount}`, 'success')
  }

  const handleSaveAgent = async (agent) => {
    const record = {
      ...agent,
      companyId: agent.companyId || activeCompanyId,
      id: agent.id || uid('ag'),
      createdAt: agent.createdAt || new Date().toISOString()
    }
    await db.agents.put(record)
    await loadCompanyData(activeCompanyId)
    showToast(`Agent saved: ${record.name}`, 'success')
    return record
  }

  const handleDeleteAgent = async (id) => {
    await db.agents.delete(id)
    await loadCompanyData(activeCompanyId)
    showToast('Agent deleted')
  }

  const handleMarkCommissionPaid = async (id, forcePaid = false) => {
    const prev = await db.commissionEntries.get(id)
    if (!prev) return
    if (forcePaid && prev.status === 'paid') {
      showToast('Commission pehle se Paid hai', 'success')
      return
    }
    const nextStatus = forcePaid ? 'paid' : (prev.status === 'paid' ? 'pending' : 'paid')
    const updated = { ...prev, status: nextStatus, paidDate: nextStatus === 'paid' ? (prev.paidDate || todayIso()) : '' }
    await db.transaction('rw', [db.commissionEntries, db.auditLog], async () => {
      await db.commissionEntries.put(updated)
      await logAuditEntry({
        companyId: activeCompanyId,
        actionType: 'mark_commission_paid',
        entityType: 'commission',
        entityId: id,
        summary: `Commission ${prev.agentName} (${prev.invoiceNo}): ${prev.status} → ${nextStatus}`,
        before: prev,
        after: updated
      })
    })
    await loadCompanyData(activeCompanyId)
    showToast(nextStatus === 'paid' ? 'Commission marked Paid' : 'Commission reverted to Pending', 'success')
  }

  const handleEditCommissionEntry = async (id, patch) => {
    const prev = await db.commissionEntries.get(id)
    if (!prev) return
    const steelComm = Math.max(0, Number(patch.steelComm ?? prev.steelComm) || 0)
    const cementComm = Math.max(0, Number(patch.cementComm ?? prev.cementComm) || 0)
    const totalComm = patch.totalComm !== undefined ? Math.max(0, Number(patch.totalComm) || 0) : Math.round((steelComm + cementComm) * 100) / 100
    const updated = {
      ...prev,
      steelComm,
      cementComm,
      totalComm,
      status: patch.status || prev.status,
      note: patch.note !== undefined ? String(patch.note).trim() : prev.note || ''
    }
    await db.commissionEntries.put(updated)
    await loadCompanyData(activeCompanyId)
    showToast('Commission entry updated', 'success')
  }

  const handleDeleteCommissionEntry = async (id) => {
    await db.commissionEntries.delete(id)
    await loadCompanyData(activeCompanyId)
    showToast('Commission entry deleted')
  }

  const handleSaveVehicle = async (veh) => {
    await db.vehicles.put({ ...veh, id: uid('veh'), createdAt: new Date().toISOString() })
    await loadCompanyData(activeCompanyId)
    showToast('Vehicle added', 'success')
  }

  const handleDeleteVehicle = async (id) => {
    await db.vehicles.delete(id)
    await loadCompanyData(activeCompanyId)
    showToast('Vehicle deleted')
  }

  const handleSaveTrip = async (trip) => {
    await db.vehicleTrips.put({ ...trip, id: uid('trip'), createdAt: new Date().toISOString() })
    await loadCompanyData(activeCompanyId)
    showToast('Trip saved', 'success')
  }

  const handleSettleTrip = async (id) => {
    await db.vehicleTrips.update(id, { status: 'settled', balance: 0 })
    await loadCompanyData(activeCompanyId)
    showToast('Trip settled', 'success')
  }

  const handleSaveLabourer = async (lab) => {
    await db.labourers.put({ ...lab, id: uid('lab'), createdAt: new Date().toISOString() })
    await loadCompanyData(activeCompanyId)
    showToast('Labour added', 'success')
  }

  const handleDeleteLabourer = async (id) => {
    await db.labourers.delete(id)
    await loadCompanyData(activeCompanyId)
    showToast('Labour removed')
  }

  const handleMarkAttendance = async (lab, date, units) => {
    const existing = labourAttendance.find((a) => a.labourerId === lab.id && a.date === date)
    const earned = Math.round((Number(lab.dailyRate) || 0) * units)
    await db.labourAttendance.put({
      id: existing?.id || uid('att'),
      companyId: activeCompanyId,
      labourerId: lab.id,
      date,
      units,
      earned,
      note: '',
      createdAt: existing?.createdAt || new Date().toISOString()
    })
    await loadCompanyData(activeCompanyId)
    showToast(`${lab.name}: ${units} day`, 'success')
  }

  const handleAddLabourPayment = async (lab, amount, type) => {
    await db.labourPayments.put({
      id: uid('lpay'),
      companyId: activeCompanyId,
      labourerId: lab.id,
      date: todayIso(),
      amount,
      type,
      note: '',
      createdAt: new Date().toISOString()
    })
    await loadCompanyData(activeCompanyId)
    showToast(`Paid ₹${amount} to ${lab.name}`, 'success')
  }

  const handleCompleteOnboarding = async (companyDraft, { seedStarterCatalog = true } = {}) => {
    const id = uid('co')
    const now = new Date().toISOString()
    const newCompany = {
      ...companyDraft,
      id,
      createdAt: now
    }
    await db.transaction('rw', db.companies, db.settings, db.products, async () => {
      await db.companies.put(newCompany)
      await db.settings.put({ key: 'activeCompanyId', value: id })
      if (seedStarterCatalog) {
        const starter = buildStarterProducts(id, newCompany.industryPackId)
        if (starter.length > 0) {
          await db.products.bulkPut(starter)
        }
      }
    })
    setCompanies([newCompany])
    setActiveCompanyIdState(id)
    await loadCompanyData(id)
    setActiveTab('home')
    setShowSettings(false)
    showToast(`${newCompany.shortName || newCompany.name} ready hai!`, 'success')
  }

  const handleSaveCompany = async (comp) => {
    const id = comp.id || uid('co')
    await db.companies.put({
      ...comp,
      id,
      industryPackId: comp.industryPackId || 'building_materials',
      createdAt: comp.createdAt || new Date().toISOString()
    })
    const all = await db.companies.toArray()
    setCompanies(all)
    showToast('Company profile saved', 'success')
  }

  const handleExportBackup = async () => {
    try {
      const data = await exportFullBackupJson()
      const res = await saveAndShareTextFile({
        content: JSON.stringify(data, null, 2),
        filename: `garuda_trade_os_backup_${todayIso()}.json`,
        mimeType: 'application/json',
        title: 'GARUDA TradeOS Backup',
        text: `Full JSON Backup (${todayIso()})`
      })
      showToast(res.mode === 'native' ? 'Backup shared / saved' : 'Full JSON Backup exported', 'success')
    } catch (err) {
      showToast(err?.message || 'Backup export failed', 'error')
    }
  }

  const handleRestoreBackup = async (json) => {
    await restoreFullBackupJson(json)
    await boot()
    showToast('Backup restored successfully', 'success')
  }

  const handleExportGstr1 = async () => {
    try {
      const map = new Map(parties.map((p) => [p.id, p]))
      const csv = '\uFEFF' + buildGstr1Csv(invoices, map)
      const res = await saveAndShareTextFile({
        content: csv,
        filename: `GSTR1_${activeCompany?.shortCode || 'CO'}_${todayIso()}.csv`,
        mimeType: 'text/csv;charset=utf-8',
        title: `GSTR-1 Export (${activeCompany?.shortCode || 'CO'})`,
        text: `CA-Ready GSTR-1 CSV (${todayIso()})`
      })
      showToast(res.mode === 'native' ? 'GSTR-1 CSV shared / saved' : 'CA-Ready GSTR-1 CSV downloaded', 'success')
    } catch (err) {
      showToast(err?.message || 'GSTR-1 export failed', 'error')
    }
  }

  const handleZeroGapDelete = async (deleteId, allowPakkaOverride) => {
    const allInvoices = await db.invoices.toArray()
    const res = zeroGapDeleteAndResequence({
      invoices: allInvoices,
      deleteId,
      companyId: activeCompanyId,
      shortCode: activeCompany?.shortCode || 'INV',
      allowPakkaOverride
    })
    if (!res.ok) {
      showToast(res.error, 'error')
      return
    }
    const reseqNoMap = new Map(res.resequenced.map((inv) => [inv.id, inv.invoiceNo]))
    const reseqBeforeMap = new Map(allInvoices.map((inv) => [inv.id, inv]))
    const resequencedBefore = res.resequenced
      .map((inv) => reseqBeforeMap.get(inv.id))
      .filter(Boolean)
    await db.transaction(
      'rw',
      [db.invoices, db.products, db.commissionEntries, db.payments, db.auditLog],
      async () => {
        const stockWasRestored = res.deleted?.status !== 'cancelled'
        // Double-restore guard: only restore stock if the invoice was NOT already cancelled
        if (stockWasRestored) {
          for (const it of res.deleted?.items || []) {
            if (!it.productId) continue
            const prod = await db.products.get(it.productId)
            if (!prod) continue
            const delta = isCementCategory(prod.category)
              ? toCementBags(it.qty, it.unit)
              : toKg(it.qty, it.unit)
            const nextStock = Math.max(0, Math.round(((Number(prod.stockQty) || 0) + delta) * 100) / 100)
            await db.products.update(prod.id, {
              stockQty: nextStock,
              updatedAt: new Date().toISOString()
            })
          }
        }

        // Snapshot linked commission/payment rows before deleting for full 1-tap Revert
        const linkedCommissions = await db.commissionEntries.where('invoiceId').equals(deleteId).toArray()
        const linkedPayments = await db.payments.where('invoiceId').equals(deleteId).toArray()

        // Remove deleted invoice & its linked commission/payment records
        await db.invoices.delete(deleteId)
        await db.commissionEntries.where('invoiceId').equals(deleteId).delete()
        await db.payments.where('invoiceId').equals(deleteId).delete()

        // Update re-sequenced invoices and keep commissionEntries.invoiceNo & payments.note in sync
        if (res.resequenced.length > 0) {
          await db.invoices.bulkPut(res.resequenced)
          for (const [invId, newNo] of reseqNoMap.entries()) {
            await db.commissionEntries.where('invoiceId').equals(invId).modify({ invoiceNo: newNo })
            await db.payments.where('invoiceId').equals(invId).modify({ note: `Bill ${newNo}` })
          }
        }

        await logAuditEntry({
          companyId: activeCompanyId,
          actionType: 'delete_invoice',
          entityType: 'invoice',
          entityId: deleteId,
          summary: `Deleted bill ${res.deleted?.invoiceNo || deleteId} (${res.resequenced.length} re-sequenced)`,
          before: {
            invoice: res.deleted || null,
            stockWasRestored,
            linkedCommissions,
            linkedPayments,
            resequencedBefore
          },
          after: null
        })
      }
    )
    if (activeInvoice?.id === deleteId) setActiveInvoice(null)
    await loadCompanyData(activeCompanyId)
    showToast(`Deleted & re-sequenced (${res.resequenced.length} bills updated)`, 'success')
  }

  const handleRevertAuditEntry = async (auditId) => {
    const entry = await db.auditLog.get(auditId)
    if (!entry || entry.reverted) return showToast('Yeh action pehle hi revert ho chuka hai', 'error')

    try {
      if (entry.actionType === 'add_new_party' && entry.entityId) {
        await db.parties.delete(entry.entityId)
      } else if ((entry.actionType === 'edit_party' || entry.actionType === 'delete_party') && entry.before) {
        await db.parties.put(entry.before)
      } else if (entry.actionType === 'update_stock' && entry.before) {
        await db.products.put(entry.before)
      } else if (entry.actionType === 'mark_commission_paid' && entry.before) {
        await db.commissionEntries.put(entry.before)
      } else if (entry.actionType === 'revoke_invoice' || entry.actionType === 'restore_invoice') {
        const inv = await db.invoices.get(entry.entityId)
        if (!inv) {
          showToast('Bill nahi mila', 'error')
          return
        }
        const restoreToCancelled = entry.before?.status === 'cancelled'
        const revertedInv = {
          ...inv,
          status: restoreToCancelled ? 'cancelled' : 'saved',
          updatedAt: new Date().toISOString()
        }
        await db.transaction('rw', [db.invoices, db.products, db.commissionEntries], async () => {
          await db.invoices.put(revertedInv)
          if (inv.status !== revertedInv.status) {
            for (const it of inv.items || []) {
              if (!it.productId) continue
              const prod = await db.products.get(it.productId)
              if (!prod) continue
              const qty = isCementCategory(prod.category)
                ? toCementBags(it.qty, it.unit)
                : toKg(it.qty, it.unit)
              const nextStock = restoreToCancelled
                ? Math.max(0, Math.round(((Number(prod.stockQty) || 0) + qty) * 100) / 100)
                : Math.max(0, Math.round(((Number(prod.stockQty) || 0) - qty) * 100) / 100)
              await db.products.update(prod.id, { stockQty: nextStock, updatedAt: new Date().toISOString() })
            }
            const comms = await db.commissionEntries.where('invoiceId').equals(inv.id).toArray()
            for (const c of comms) {
              await db.commissionEntries.update(c.id, {
                status: restoreToCancelled ? 'cancelled' : (c.paidDate ? 'paid' : 'pending')
              })
            }
          }
        })
        if (activeInvoice?.id === inv.id) setActiveInvoice(revertedInv)
      } else if (entry.actionType === 'record_payment' && entry.entityId) {
        const oldPay = await db.payments.get(entry.entityId)
        if (oldPay) {
          await db.transaction('rw', [db.payments, db.invoices], async () => {
            await db.payments.delete(oldPay.id)
            if (oldPay.invoiceId) {
              const inv = await db.invoices.get(oldPay.invoiceId)
              if (inv) {
                const nextPaid = computePaymentAdjustedPaidAmount(
                  inv.paidAmount,
                  inv.grandTotal,
                  oldPay.amount,
                  0
                )
                await db.invoices.update(inv.id, { paidAmount: nextPaid })
              }
            }
          })
        }
      } else if ((entry.actionType === 'edit_payment' || entry.actionType === 'delete_payment') && entry.before) {
        const oldPay = entry.before
        await db.transaction('rw', [db.payments, db.invoices], async () => {
          await db.payments.put(oldPay)
          if (oldPay.invoiceId) {
            const inv = await db.invoices.get(oldPay.invoiceId)
            if (inv) {
              const prevAmt = entry.after ? Number(entry.after.amount) || 0 : 0
              const nextPaid = computePaymentAdjustedPaidAmount(inv.paidAmount, inv.grandTotal, prevAmt, oldPay.amount)
              await db.invoices.update(inv.id, { paidAmount: nextPaid })
            }
          }
        })
      } else if (entry.actionType === 'delete_invoice' && entry.before) {
        const isBundle = Boolean(entry.before && typeof entry.before === 'object' && 'invoice' in entry.before)
        const restoredInv = isBundle ? entry.before.invoice : entry.before
        if (restoredInv) {
          await db.transaction(
            'rw',
            [db.invoices, db.products, db.commissionEntries, db.payments],
            async () => {
              // Undo sibling re-sequencing first so restored invoiceNo does not collide
              if (isBundle && Array.isArray(entry.before.resequencedBefore) && entry.before.resequencedBefore.length > 0) {
                await db.invoices.bulkPut(entry.before.resequencedBefore)
                for (const sib of entry.before.resequencedBefore) {
                  await db.commissionEntries.where('invoiceId').equals(sib.id).modify({ invoiceNo: sib.invoiceNo })
                  await db.payments.where('invoiceId').equals(sib.id).modify({ note: `Bill ${sib.invoiceNo}` })
                }
              }

              await db.invoices.put(restoredInv)

              // Re-deduct stock only if delete actually restored it (double-deduct guard)
              if (isBundle && entry.before.stockWasRestored) {
                for (const it of restoredInv.items || []) {
                  if (!it.productId) continue
                  const prod = await db.products.get(it.productId)
                  if (!prod) continue
                  const delta = isCementCategory(prod.category)
                    ? toCementBags(it.qty, it.unit)
                    : toKg(it.qty, it.unit)
                  const nextStock = Math.max(0, Math.round(((Number(prod.stockQty) || 0) - delta) * 100) / 100)
                  await db.products.update(prod.id, { stockQty: nextStock, updatedAt: new Date().toISOString() })
                }
              }

              if (isBundle && Array.isArray(entry.before.linkedCommissions) && entry.before.linkedCommissions.length > 0) {
                await db.commissionEntries.bulkPut(entry.before.linkedCommissions)
              }
              if (isBundle && Array.isArray(entry.before.linkedPayments) && entry.before.linkedPayments.length > 0) {
                await db.payments.bulkPut(entry.before.linkedPayments)
              }
            }
          )
        }
      } else if (entry.actionType === 'edit_invoice' && entry.before) {
        const oldInv = entry.before
        const curInv = await db.invoices.get(entry.entityId)
        if (curInv) {
          const allProds = await db.products.where('companyId').equals(activeCompanyId).toArray()
          const prodMap = new Map(allProds.map((p) => [p.id, p]))
          const deltas = computeInvoiceEditStockDeltas(curInv.items || [], oldInv.items || [], prodMap)
          await db.transaction('rw', [db.invoices, db.products], async () => {
            await db.invoices.put(oldInv)
            for (const [pid, delta] of deltas.entries()) {
              const prod = await db.products.get(pid)
              if (!prod) continue
              const nextStock = Math.max(0, Math.round(((Number(prod.stockQty) || 0) - delta) * 100) / 100)
              await db.products.update(pid, { stockQty: nextStock, updatedAt: new Date().toISOString() })
            }
          })
        }
      } else {
        showToast('Is action ka automatic revert available nahi hai', 'error')
        return
      }

      await db.auditLog.update(auditId, { reverted: true, revertedAt: new Date().toISOString() })
      await loadCompanyData(activeCompanyId)
      showToast(`Reverted: ${entry.summary}`, 'success')
    } catch (err) {
      showToast(err?.message || 'Revert fail ho gaya', 'error')
    }
  }

  /**
   * Central executor for Owner-Confirmed Assistant Actions.
   * NEVER called automatically — only triggered by Owner Confirm & Execute.
   */
  const handleExecuteAssistantAction = async (action) => {
    if (!action?.type) return false
    switch (action.type) {
      case 'load_quick_bill':
        setEditingInvoice(null)
        setPendingBillDraft(action)
        setShowSettings(false)
        setActiveTab('bill')
        return true
      case 'add_new_party':
        await handleSaveParty({
          companyId: activeCompanyId,
          name: String(action.name || '').trim(),
          mobile: String(action.mobile || '').trim(),
          gstin: String(action.gstin || '').trim().toUpperCase(),
          address: String(action.address || '').trim(),
          agentId: null,
          creditLimit: 0,
          openingBalance: 0
        })
        return true
      case 'edit_party': {
        const target = parties.find((p) => p.id === action.partyId) || parties.find((p) => p.name.toLowerCase() === String(action.name || '').toLowerCase())
        if (!target) {
          showToast('Party nahi mili', 'error')
          return false
        }
        await handleSaveParty({
          ...target,
          name: String(action.name || target.name).trim(),
          mobile: action.mobile !== undefined ? String(action.mobile).trim() : target.mobile,
          gstin: action.gstin !== undefined ? String(action.gstin).trim().toUpperCase() : target.gstin,
          address: action.address !== undefined ? String(action.address).trim() : target.address
        })
        return true
      }
      case 'record_payment': {
        const amount = Number(action.amount) || 0
        if (amount <= 0) {
          showToast('Sahi payment amount daalein', 'error')
          return false
        }
        const inv = action.invoiceId
          ? invoices.find((i) => i.id === action.invoiceId)
          : action.invoiceNo
            ? invoices.find((i) => String(i.invoiceNo).toUpperCase() === String(action.invoiceNo).toUpperCase())
            : null
        if (inv) {
          await handleRecordInvoicePayment(inv, amount, action.mode || 'Cash')
          return true
        }
        const party = parties.find((p) => p.id === action.partyId) || parties.find((p) => p.name.toLowerCase() === String(action.partyName || '').toLowerCase())
        if (!party) {
          showToast('Party ya invoice select karein', 'error')
          return false
        }
        await handleAddPartyPayment(party, amount, action.mode || 'Cash', action.note || 'GARUDA Assistant payment')
        return true
      }
      case 'update_stock': {
        const prod = products.find((p) => p.id === action.productId)
        if (!prod) {
          showToast('Product nahi mila', 'error')
          return false
        }
        await handleUpdateStockDirect(prod.id, Number(action.newStockQty) || 0)
        return true
      }
      case 'mark_commission_paid': {
        let entry = action.entryId ? commissionEntries.find((c) => c.id === action.entryId && c.status !== 'cancelled') : null
        if (!entry && action.invoiceNo) {
          entry = commissionEntries.find((c) => String(c.invoiceNo).toUpperCase() === String(action.invoiceNo).toUpperCase() && c.status !== 'paid' && c.status !== 'cancelled')
        }
        if (!entry && action.agentId) {
          entry = commissionEntries.find((c) => c.agentId === action.agentId && c.status !== 'paid' && c.status !== 'cancelled')
        }
        if (!entry) {
          showToast('Pending commission entry nahi mili', 'error')
          return false
        }
        if (entry.status === 'paid') {
          showToast(`Commission pehle se Paid hai (${entry.invoiceNo || entry.agentName})`, 'success')
          return true
        }
        await handleMarkCommissionPaid(entry.id, true)
        return true
      }
      case 'revoke_invoice': {
        const inv = action.invoiceId
          ? invoices.find((i) => i.id === action.invoiceId)
          : invoices.find((i) => String(i.invoiceNo).toUpperCase() === String(action.invoiceNo || '').toUpperCase())
        if (!inv) {
          showToast('Bill nahi mila', 'error')
          return false
        }
        await handleRevokeInvoice(inv.id, action.reason || '')
        return true
      }
      case 'delete_invoice': {
        const inv = action.invoiceId
          ? invoices.find((i) => i.id === action.invoiceId)
          : invoices.find((i) => String(i.invoiceNo).toUpperCase() === String(action.invoiceNo || '').toUpperCase())
        if (!inv) {
          showToast('Bill nahi mila', 'error')
          return false
        }
        await handleZeroGapDelete(inv.id, Boolean(action.allowPakkaOverride || inv.billType === 'gst'))
        return true
      }
      default:
        showToast('Unknown action type', 'error')
        return false
    }
  }

  const handlePhotoCountApply = (payload) => {
    setPendingPhotoCount(payload)
    if (payload.target === 'bill') {
      setActiveTab('bill')
    } else {
      setActiveTab('maal')
      setMaalSubTab('inward')
    }
  }

  const activePartyForPrint = activeInvoice
    ? parties.find((p) => p.id === activeInvoice.partyId) || null
    : null

  if (!ready) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div className="gold bold" style={{ fontSize: 16 }}>GARUDA TradeOS</div>
        <div className="muted" style={{ fontSize: 12.5, marginTop: 6 }}>Loading offline database...</div>
      </div>
    )
  }

  if (companies.length === 0) {
    return (
      <>
        <OnboardingModal onComplete={handleCompleteOnboarding} />
        <Toast toast={toast} />
      </>
    )
  }

  return (
    <>
      <div className="app-shell">
        <Header
          companies={companies}
          activeCompanyId={activeCompanyId}
          onSelectCompany={handleSelectCompany}
          onOpenSettings={() => setShowSettings(true)}
          title={showSettings ? 'Settings & Backup' : ''}
          onBack={showSettings ? () => setShowSettings(false) : null}
        />

        <main className="app-body">
          {showSettings ? (
            <SettingsView
              companies={companies}
              activeCompanyId={activeCompanyId}
              invoices={invoices}
              agents={agents}
              parties={parties}
              commissionEntries={commissionEntries}
              auditLogs={auditLogs}
              onRevertAuditEntry={handleRevertAuditEntry}
              onSaveAgent={handleSaveAgent}
              onDeleteAgent={handleDeleteAgent}
              onSaveCompany={handleSaveCompany}
              onExportBackup={handleExportBackup}
              onRestoreBackup={handleRestoreBackup}
              onExportGstr1={handleExportGstr1}
              onZeroGapDelete={handleZeroGapDelete}
              showToast={showToast}
            />
          ) : activeTab === 'home' ? (
            <HomeView
              company={activeCompany}
              invoices={invoices}
              payments={payments}
              inwards={inwards}
              commissionEntries={commissionEntries}
              onNavigate={handleNavigate}
              onOpenPhotoCount={() => setShowPhotoCount(true)}
              onOpenInvoice={(inv) => setActiveInvoice(inv)}
              onOpenSettings={() => setShowSettings(true)}
            />
          ) : activeTab === 'bill' ? (
            <QuickBillView
              company={activeCompany}
              parties={parties}
              agents={agents}
              products={products}
              vehicles={vehicles}
              invoices={invoices}
              editingInvoice={editingInvoice}
              onCancelEditInvoice={() => setEditingInvoice(null)}
              pendingPhotoCount={pendingPhotoCount}
              onClearPhotoCount={() => setPendingPhotoCount(null)}
              pendingBillDraft={pendingBillDraft}
              onClearBillDraft={() => setPendingBillDraft(null)}
              onOpenPhotoCount={() => setShowPhotoCount(true)}
              onSaveInvoice={handleSaveInvoice}
              onUpdateInvoice={handleUpdateInvoice}
              onQuickAddParty={handleQuickAddParty}
              onSaveParty={handleSaveParty}
              onSaveAgent={handleSaveAgent}
              showToast={showToast}
            />
          ) : activeTab === 'maal' ? (
            <MaalView
              company={activeCompany}
              subTab={maalSubTab}
              onSubTabChange={setMaalSubTab}
              products={products}
              inwards={inwards}
              vehicles={vehicles}
              pendingPhotoCount={pendingPhotoCount}
              onClearPhotoCount={() => setPendingPhotoCount(null)}
              onOpenPhotoCount={() => setShowPhotoCount(true)}
              onSaveInward={handleSaveInward}
              onDeleteInward={handleDeleteInward}
              onSaveProduct={handleSaveProduct}
              onUpdateProductRate={handleUpdateProductRate}
              onDeleteProduct={handleDeleteProduct}
              showToast={showToast}
            />
          ) : (
            <KhataView
              company={activeCompany}
              subTab={khataSubTab}
              onSubTabChange={setKhataSubTab}
              invoices={invoices}
              payments={payments}
              parties={parties}
              agents={agents}
              commissionEntries={commissionEntries}
              inwards={inwards}
              vehicles={vehicles}
              vehicleTrips={vehicleTrips}
              labourers={labourers}
              labourAttendance={labourAttendance}
              labourPayments={labourPayments}
              onOpenInvoice={(inv) => setActiveInvoice(inv)}
              onEditInvoice={(inv) => {
                setEditingInvoice(inv)
                setShowSettings(false)
                setActiveTab('bill')
              }}
              onRevokeInvoice={handleRevokeInvoice}
              onDeleteInvoice={(inv) => handleZeroGapDelete(inv.id, inv.billType === 'gst')}
              onSaveParty={handleSaveParty}
              onArchiveParty={handleArchiveParty}
              onDeleteParty={handleDeleteParty}
              onAddPartyPayment={handleAddPartyPayment}
              onEditPayment={handleEditPayment}
              onDeletePayment={handleDeletePayment}
              onSaveAgent={handleSaveAgent}
              onDeleteAgent={handleDeleteAgent}
              onMarkCommissionPaid={handleMarkCommissionPaid}
              onEditCommissionEntry={handleEditCommissionEntry}
              onDeleteCommissionEntry={handleDeleteCommissionEntry}
              onSaveVehicle={handleSaveVehicle}
              onDeleteVehicle={handleDeleteVehicle}
              onSaveTrip={handleSaveTrip}
              onSettleTrip={handleSettleTrip}
              onSaveLabourer={handleSaveLabourer}
              onDeleteLabourer={handleDeleteLabourer}
              onMarkAttendance={handleMarkAttendance}
              onAddLabourPayment={handleAddLabourPayment}
              onExportGstr1={handleExportGstr1}
              onOpenStatement={(partyId = 'all') => setStatementState({ open: true, partyId })}
              showToast={showToast}
            />
          )}
        </main>

        <BottomNav
          activeTab={showSettings ? '' : activeTab}
          company={activeCompany}
          onChange={(tab) => {
            setShowSettings(false)
            setActiveTab(tab)
          }}
        />
      </div>

      {!showGaruda && !showPhotoCount && !statementState.open && !activeInvoice && (
        <GarudaFab onClick={() => setShowGaruda(true)} />
      )}

      <GarudaAssistantModal
        open={showGaruda}
        onClose={() => setShowGaruda(false)}
        activeCompany={activeCompany}
        invoices={invoices}
        parties={parties}
        agents={agents}
        commissionEntries={commissionEntries}
        payments={payments}
        products={products}
        auditLogs={auditLogs}
        onRevertAuditEntry={handleRevertAuditEntry}
        onExecuteAction={handleExecuteAssistantAction}
        onLoadQuickBill={(draft) => {
          setEditingInvoice(null)
          setPendingBillDraft(draft)
          setShowSettings(false)
          setActiveTab('bill')
        }}
        onSaveParty={handleSaveParty}
        onOpenSettings={() => setShowSettings(true)}
        showToast={showToast}
      />

      <StatementModal
        open={statementState.open}
        onClose={() => setStatementState({ open: false, partyId: 'all' })}
        company={activeCompany}
        parties={parties}
        invoices={invoices}
        payments={payments}
        initialPartyId={statementState.partyId}
        showToast={showToast}
      />

      <PhotoCountModal
        open={showPhotoCount}
        onClose={() => setShowPhotoCount(false)}
        onApply={handlePhotoCountApply}
      />

      {activeInvoice && (
        <InvoicePrintModal
          invoice={activeInvoice}
          company={activeCompany}
          party={activePartyForPrint}
          onClose={() => setActiveInvoice(null)}
          onRecordPayment={handleRecordInvoicePayment}
          onEditInvoice={(inv) => {
            setActiveInvoice(null)
            setEditingInvoice(inv)
            setShowSettings(false)
            setActiveTab('bill')
          }}
          onRevokeInvoice={handleRevokeInvoice}
          onDeleteInvoice={(inv) => handleZeroGapDelete(inv.id, inv.billType === 'gst')}
          showToast={showToast}
        />
      )}

      <Toast toast={toast} />
    </>
  )
}
