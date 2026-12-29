import React, { useMemo, useState, useEffect } from 'react'
import { Plus, Trash2, Camera, UserPlus, ChevronDown, ChevronUp, Share2 } from 'lucide-react'
import {
  calculateInvoiceTotals,
  calculateCommission,
  formatInvoiceNo,
  getNextSeqNo,
  isCementCategory,
  getCompanyBankAccounts,
  getDefaultBankAccount
} from '../lib/calc.js'
import { formatDinTareekh, formatINR, getFinancialYear, todayIso } from '../lib/format.js'
import { scoreNameMatch, extractTokens } from '../lib/garudaLocalBrain.js'
import { getIndustryPack } from '../config/industryPacks.js'
import AgentModal, { formatAgentRateSummary } from './AgentModal.jsx'

export default function QuickBillView({
  company,
  parties,
  agents,
  products,
  vehicles,
  invoices,
  editingInvoice = null,
  onCancelEditInvoice,
  pendingPhotoCount,
  onClearPhotoCount,
  pendingBillDraft,
  onClearBillDraft,
  onOpenPhotoCount,
  onSaveInvoice,
  onUpdateInvoice,
  onQuickAddParty,
  onSaveParty,
  onSaveAgent,
  showToast
}) {
  const pack = getIndustryPack(company)
  const UNITS = pack.units
  const GST_PRESETS = pack.gstPresets
  const [billType, setBillType] = useState('gst')
  const [customInvoiceNo, setCustomInvoiceNo] = useState('')
  const [manualInvoiceNo, setManualInvoiceNo] = useState(false)
  const [date, setDate] = useState(todayIso())
  const [deliveryDate, setDeliveryDate] = useState(todayIso())
  const [partyId, setPartyId] = useState('')
  const [customPartyName, setCustomPartyName] = useState('')
  const [partyGstin, setPartyGstin] = useState('')
  const [partyAddress, setPartyAddress] = useState('')
  const [placeOfDelivery, setPlaceOfDelivery] = useState('')
  const [walkInAgentId, setWalkInAgentId] = useState('')
  const [mode, setMode] = useState('intra')
  const [taxMode, setTaxMode] = useState('exclusive')
  const [defaultGstRate, setDefaultGstRate] = useState(18)
  const [items, setItems] = useState([])
  const [showPicker, setShowPicker] = useState(false)
  const [pickerSearch, setPickerSearch] = useState('')
  const [showMoreCharges, setShowMoreCharges] = useState(false)
  const [discount, setDiscount] = useState('')
  const [freight, setFreight] = useState('')
  const [loading, setLoading] = useState('')
  const [unloading, setUnloading] = useState('')
  const [vehicleId, setVehicleId] = useState('')
  const [vehicleNo, setVehicleNo] = useState('')
  const [site, setSite] = useState('')
  const [poNo, setPoNo] = useState('')
  const [ewayBillNo, setEwayBillNo] = useState('')
  const [lrNo, setLrNo] = useState('')
  const [paidAmount, setPaidAmount] = useState('')
  const [notes, setNotes] = useState('')
  const [selectedBankId, setSelectedBankId] = useState(() => getDefaultBankAccount(company)?.id || 'none')
  const [showNewParty, setShowNewParty] = useState(false)
  const [newPartyName, setNewPartyName] = useState('')
  const [newPartyMobile, setNewPartyMobile] = useState('')
  const [newPartyGstin, setNewPartyGstin] = useState('')
  const [newPartyAddress, setNewPartyAddress] = useState('')
  const [newPartyAgentId, setNewPartyAgentId] = useState('')
  const [showAgentModal, setShowAgentModal] = useState(false)
  const [draftPartyMobile, setDraftPartyMobile] = useState('')
  const [draftConflictItems, setDraftConflictItems] = useState(null)
  const [draftWarnings, setDraftWarnings] = useState([])

  // Load existing invoice when owner clicks Edit
  useEffect(() => {
    if (!editingInvoice) return
    setBillType(editingInvoice.billType || 'gst')
    setDate(editingInvoice.date || todayIso())
    setDeliveryDate(editingInvoice.deliveryDate || '')
    setPartyId(editingInvoice.partyId || '')
    setCustomPartyName(editingInvoice.partyId ? '' : (editingInvoice.partyName || ''))
    setPartyGstin(editingInvoice.partyGstin || '')
    setPartyAddress(editingInvoice.partyAddress || '')
    setPlaceOfDelivery(
      editingInvoice.placeOfDelivery ||
      editingInvoice.deliveryLocation ||
      editingInvoice.placeOfSupply ||
      editingInvoice.site ||
      ''
    )
    setWalkInAgentId(editingInvoice.partyId ? '' : (editingInvoice.agentId || ''))
    setMode(editingInvoice.mode || 'intra')
    setTaxMode(editingInvoice.taxMode || 'exclusive')
    setItems(
      (editingInvoice.items || []).map((it, idx) => ({
        ...it,
        localId: it.localId || `edit_${Date.now()}_${idx}`
      }))
    )
    setDiscount(editingInvoice.discount ? String(editingInvoice.discount) : '')
    setFreight(editingInvoice.freight ? String(editingInvoice.freight) : '')
    setLoading(editingInvoice.loading ? String(editingInvoice.loading) : '')
    setUnloading(editingInvoice.unloading ? String(editingInvoice.unloading) : '')
    setVehicleId(editingInvoice.vehicleId || '')
    setVehicleNo(editingInvoice.vehicleNo || '')
    setSite(editingInvoice.site || '')
    setPoNo(editingInvoice.poNo || '')
    setEwayBillNo(editingInvoice.ewayBillNo || '')
    setLrNo(editingInvoice.lrNo || '')
    setPaidAmount(editingInvoice.paidAmount ? String(editingInvoice.paidAmount) : '')
    setNotes(editingInvoice.notes || '')
    setCustomInvoiceNo(editingInvoice.invoiceNo || '')
    setManualInvoiceNo(Boolean(editingInvoice.manualInvoiceNo))
    if (editingInvoice.bankDetails?.id) {
      setSelectedBankId(editingInvoice.bankDetails.id)
    } else if (Object.prototype.hasOwnProperty.call(editingInvoice, 'bankDetails') && !editingInvoice.bankDetails) {
      setSelectedBankId('none')
    }
    if (
      editingInvoice.discount ||
      editingInvoice.freight ||
      editingInvoice.loading ||
      editingInvoice.unloading ||
      editingInvoice.vehicleNo ||
      editingInvoice.site ||
      editingInvoice.poNo ||
      editingInvoice.ewayBillNo ||
      editingInvoice.lrNo
    ) {
      setShowMoreCharges(true)
    }
  }, [editingInvoice])

  // Accept pre-filled bill draft extracted by GARUDA Assistant (editable review only, NEVER auto-saves)
  useEffect(() => {
    if (!pendingBillDraft) return
    if (pendingBillDraft.billType === 'kaccha' || pendingBillDraft.billType === 'gst') {
      setBillType(pendingBillDraft.billType)
    }
    if (pendingBillDraft.date) setDate(pendingBillDraft.date)
    if (pendingBillDraft.mode === 'intra' || pendingBillDraft.mode === 'inter') {
      setMode(pendingBillDraft.mode)
    }
    if (pendingBillDraft.taxMode === 'exclusive' || pendingBillDraft.taxMode === 'inclusive') {
      setTaxMode(pendingBillDraft.taxMode)
    }
    if (pendingBillDraft.invoiceNo) {
      setCustomInvoiceNo(String(pendingBillDraft.invoiceNo).trim())
      setManualInvoiceNo(true)
    }

    const warnings = []
    const draftPartyName = String(pendingBillDraft.partyName || '').trim()
    const draftGstin = String(pendingBillDraft.partyGstin || '').trim().toUpperCase()
    let matchedParty = parties.find(
      (p) =>
        (pendingBillDraft.partyId && p.id === pendingBillDraft.partyId) ||
        (draftGstin && String(p.gstin || '').toUpperCase() === draftGstin) ||
        (draftPartyName && String(p.name || '').toLowerCase() === draftPartyName.toLowerCase())
    )
    if (!matchedParty && draftPartyName) {
      const partyTokens = extractTokens(draftPartyName)
      let bestScore = 0
      for (const p of parties) {
        const s = scoreNameMatch(p.name, draftPartyName, partyTokens)
        if (s > bestScore) {
          bestScore = s
          matchedParty = p
        }
      }
      if (bestScore < 20) matchedParty = null
    }
    if (matchedParty) {
      setPartyId(matchedParty.id)
      setCustomPartyName('')
      setDraftPartyMobile(String(pendingBillDraft.partyMobile || '').trim())
      setPartyGstin(draftGstin || matchedParty.gstin || '')
      setPartyAddress(pendingBillDraft.partyAddress || matchedParty.address || '')
    } else if (draftPartyName) {
      setPartyId('')
      setCustomPartyName(draftPartyName)
      setDraftPartyMobile(String(pendingBillDraft.partyMobile || '').trim())
      setPartyGstin(draftGstin)
      setPartyAddress(pendingBillDraft.partyAddress || '')
      warnings.push(`Party match nahi hui: "${draftPartyName}" (walk-in mein rakha gaya — verify karein).`)
    } else if (pendingBillDraft.partyMobile) {
      setDraftPartyMobile(String(pendingBillDraft.partyMobile).trim())
    }

    const draftDelivery =
      pendingBillDraft.placeOfDelivery ||
      pendingBillDraft.deliveryLocation ||
      pendingBillDraft.site
    if (draftDelivery) setPlaceOfDelivery(draftDelivery)
    if (pendingBillDraft.site) setSite(String(pendingBillDraft.site).trim())
    if (pendingBillDraft.deliveryDate) setDeliveryDate(pendingBillDraft.deliveryDate)
    if (pendingBillDraft.vehicleNo) setVehicleNo(pendingBillDraft.vehicleNo)
    if (pendingBillDraft.poNo) setPoNo(pendingBillDraft.poNo)
    if (pendingBillDraft.ewayBillNo) setEwayBillNo(String(pendingBillDraft.ewayBillNo).trim())
    if (pendingBillDraft.lrNo) setLrNo(String(pendingBillDraft.lrNo).trim())
    if (pendingBillDraft.discount !== undefined && pendingBillDraft.discount !== '' && Number(pendingBillDraft.discount) > 0) {
      setDiscount(String(pendingBillDraft.discount))
    }
    if (pendingBillDraft.freight !== undefined && pendingBillDraft.freight !== '' && Number(pendingBillDraft.freight) > 0) {
      setFreight(String(pendingBillDraft.freight))
    }
    if (pendingBillDraft.loading !== undefined && pendingBillDraft.loading !== '' && Number(pendingBillDraft.loading) > 0) {
      setLoading(String(pendingBillDraft.loading))
    }
    if (pendingBillDraft.unloading !== undefined && pendingBillDraft.unloading !== '' && Number(pendingBillDraft.unloading) > 0) {
      setUnloading(String(pendingBillDraft.unloading))
    }
    if (pendingBillDraft.paidAmount !== undefined && pendingBillDraft.paidAmount !== '' && Number(pendingBillDraft.paidAmount) > 0) {
      setPaidAmount(String(pendingBillDraft.paidAmount))
    }
    if (pendingBillDraft.notes) setNotes(pendingBillDraft.notes)
    if (
      pendingBillDraft.vehicleNo ||
      pendingBillDraft.poNo ||
      pendingBillDraft.ewayBillNo ||
      pendingBillDraft.lrNo ||
      Number(pendingBillDraft.discount) > 0 ||
      Number(pendingBillDraft.freight) > 0 ||
      Number(pendingBillDraft.loading) > 0 ||
      Number(pendingBillDraft.unloading) > 0 ||
      Number(pendingBillDraft.paidAmount) > 0 ||
      pendingBillDraft.notes
    ) {
      setShowMoreCharges(true)
    }

    if (Array.isArray(pendingBillDraft.items) && pendingBillDraft.items.length > 0) {
      const unmatchedNames = []
      const mapped = pendingBillDraft.items.map((it, idx) => {
        const nameStr = String(it.name || '').trim()
        const isCem = isCementCategory(it.category || nameStr)
        let prodMatch = products.find((p) =>
          `${p.brand} ${p.variant}`.toLowerCase().includes(nameStr.toLowerCase()) && nameStr.length >= 3
        )
        if (!prodMatch && nameStr.length >= 2) {
          const itemTokens = extractTokens(nameStr)
          let bestScore = 0
          for (const p of products) {
            const label = `${p.brand} ${p.variant} ${p.category || ''}`
            const s = scoreNameMatch(label, nameStr, itemTokens)
            if (s > bestScore) {
              bestScore = s
              prodMatch = p
            }
          }
          if (bestScore < 20) prodMatch = null
        }
        if (!prodMatch && nameStr) unmatchedNames.push(nameStr)
        return {
          localId: `draft_${Date.now()}_${idx}`,
          productId: prodMatch?.id || '',
          name: nameStr || (prodMatch ? `${prodMatch.brand} ${prodMatch.variant}` : 'Item'),
          category: it.category || prodMatch?.category || (isCem ? 'Cement' : 'Sariya - Branded'),
          hsn: it.hsn || prodMatch?.hsn || (isCem ? '25232930' : '72142090'),
          qty: Number(it.qty) > 0 ? Number(it.qty) : 1,
          unit: it.unit || prodMatch?.unit || (isCem ? 'bag' : 'MT'),
          rate: Math.max(0, Number(it.rate) || 0),
          gstRate:
            it.gstRate !== undefined && it.gstRate !== null && it.gstRate !== ''
              ? Math.max(0, Number(it.gstRate) || 0)
              : isCem
                ? 28
                : 18
        }
      })
      if (unmatchedNames.length > 0) {
        warnings.push(`Unmatched item(s): ${unmatchedNames.join(', ')} (stock link check karein).`)
      }
      if (items.length > 0) {
        setDraftConflictItems(mapped)
      } else {
        setItems(mapped)
        setDraftConflictItems(null)
      }
    }

    setDraftWarnings(warnings)
    showToast(
      items.length > 0 && Array.isArray(pendingBillDraft.items) && pendingBillDraft.items.length > 0
        ? 'Draft ready — Append ya Replace chunein'
        : 'GARUDA draft loaded — review karke Save karein',
      'success'
    )
    onClearBillDraft?.()
  }, [pendingBillDraft, parties, products, items.length, onClearBillDraft, showToast])

  // Accept pushed count from Photo Count Helper
  useEffect(() => {
    if (pendingPhotoCount && pendingPhotoCount.target === 'bill') {
      const isCem = pendingPhotoCount.material === 'cement'
      setItems((prev) => [
        ...prev,
        {
          localId: `li_${Date.now()}`,
          productId: '',
          name: pendingPhotoCount.label,
          category: isCem ? 'Cement' : 'Sariya - Branded',
          hsn: isCem ? '25232930' : '72142090',
          qty: pendingPhotoCount.qty,
          unit: pendingPhotoCount.unit,
          rate: 0,
          gstRate: isCem ? 28 : 18
        }
      ])
      showToast(`Count added: ${pendingPhotoCount.label}`, 'success')
      onClearPhotoCount?.()
    }
  }, [pendingPhotoCount, onClearPhotoCount, showToast])

  const bankAccounts = useMemo(() => getCompanyBankAccounts(company), [company])

  useEffect(() => {
    const def = getDefaultBankAccount(company)
    setSelectedBankId(def?.id || 'none')
  }, [company?.id])

  useEffect(() => {
    if (selectedBankId !== 'none' && !bankAccounts.some((b) => b.id === selectedBankId)) {
      const def = getDefaultBankAccount(company)
      setSelectedBankId(def?.id || 'none')
    }
  }, [bankAccounts, selectedBankId, company])

  const selectedParty = useMemo(
    () => parties.find((p) => p.id === partyId) || null,
    [parties, partyId]
  )

  const activeAgents = useMemo(
    () => agents.filter((a) => a.active !== false),
    [agents]
  )

  const linkedAgent = useMemo(() => {
    const targetId = selectedParty ? selectedParty.agentId : walkInAgentId
    if (!targetId) return null
    return activeAgents.find((a) => a.id === targetId) || null
  }, [selectedParty, walkInAgentId, activeAgents])

  const nextSeq = useMemo(
    () => getNextSeqNo(invoices, company?.id, billType, date),
    [invoices, company?.id, billType, date]
  )

  const nextInvoiceNo = useMemo(
    () => formatInvoiceNo({ shortCode: company?.shortCode || 'INV', billType, dateIso: date, seqNo: nextSeq }),
    [company?.shortCode, billType, date, nextSeq]
  )

  const effectiveInvoiceNo = manualInvoiceNo && customInvoiceNo.trim()
    ? customInvoiceNo.trim()
    : (editingInvoice ? (customInvoiceNo.trim() || editingInvoice.invoiceNo) : nextInvoiceNo)

  const duplicateInvoiceNo = useMemo(() => {
    const clean = effectiveInvoiceNo.trim().toUpperCase()
    if (!clean) return false
    return invoices.some(
      (inv) =>
        inv.companyId === company?.id &&
        inv.id !== editingInvoice?.id &&
        String(inv.invoiceNo || '').trim().toUpperCase() === clean
    )
  }, [effectiveInvoiceNo, invoices, company?.id, editingInvoice?.id])

  const totals = useMemo(
    () =>
      calculateInvoiceTotals({
        items,
        billType,
        mode,
        taxMode,
        discount: Number(discount) || 0,
        freight: Number(freight) || 0,
        loading: Number(loading) || 0,
        unloading: Number(unloading) || 0,
        roundToRupee: true
      }),
    [items, billType, mode, taxMode, discount, freight, loading, unloading]
  )

  const commissionPreview = useMemo(
    () => calculateCommission(totals.items, linkedAgent),
    [totals.items, linkedAgent]
  )

  const filteredProducts = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase()
    if (!q) return products
    return products.filter(
      (p) =>
        `${p.brand} ${p.variant} ${p.category}`.toLowerCase().includes(q)
    )
  }, [products, pickerSearch])

  const addProductItem = (p) => {
    setItems((prev) => [
      ...prev,
      {
        localId: `li_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: p.id,
        name: `${p.brand} ${p.variant}`.trim(),
        category: p.category,
        hsn: p.hsn || '',
        qty: isCementCategory(p.category) ? 10 : 1,
        unit: p.unit || (isCementCategory(p.category) ? 'bag' : 'MT'),
        rate: Number(p.saleRate) || 0,
        gstRate:
          p.gstRate !== undefined && p.gstRate !== null && p.gstRate !== ''
            ? Number(p.gstRate)
            : isCementCategory(p.category)
              ? 28
              : 18
      }
    ])
    setShowPicker(false)
    setPickerSearch('')
  }

  const addCustomItem = () => {
    setItems((prev) => [
      ...prev,
      {
        localId: `li_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        productId: '',
        name: '',
        category: defaultGstRate === 28 ? 'Cement' : 'Sariya - Branded',
        hsn: defaultGstRate === 28 ? '25232930' : '72142090',
        qty: defaultGstRate === 28 ? 10 : 1,
        unit: defaultGstRate === 28 ? 'bag' : 'MT',
        rate: 0,
        gstRate: defaultGstRate
      }
    ])
    setShowPicker(false)
  }

  const applyGstToAllItems = (rate) => {
    setDefaultGstRate(rate)
    setItems((prev) => prev.map((it) => ({ ...it, gstRate: rate })))
    showToast(`Sabhi items par ${rate}% GST lag gaya`, 'success')
  }

  const handleAssignAgent = async (agentId) => {
    const cleanId = agentId || null
    if (selectedParty) {
      await onSaveParty?.({ ...selectedParty, agentId: cleanId })
    } else {
      setWalkInAgentId(cleanId || '')
    }
  }

  const handleInlineAgentSaved = async (saved) => {
    setShowAgentModal(false)
    if (!saved?.id) return
    if (saved.active === false) {
      showToast('Agent saved (Inactive — auto-link nahi hua)')
      return
    }
    if (showNewParty) {
      setNewPartyAgentId(saved.id)
    } else if (selectedParty) {
      await onSaveParty?.({ ...selectedParty, agentId: saved.id })
    } else {
      setWalkInAgentId(saved.id)
    }
  }

  const updateItem = (localId, patch) => {
    setItems((prev) => prev.map((it) => (it.localId === localId ? { ...it, ...patch } : it)))
  }

  const removeItem = (localId) => {
    setItems((prev) => prev.filter((it) => it.localId !== localId))
  }

  const handleQuickCreateParty = async () => {
    if (!newPartyName.trim()) {
      showToast('Party ka naam daalein', 'error')
      return
    }
    const created = await onQuickAddParty({
      name: newPartyName.trim(),
      mobile: newPartyMobile.trim(),
      gstin: newPartyGstin.trim().toUpperCase(),
      address: newPartyAddress.trim(),
      agentId: newPartyAgentId || null
    })
    if (created?.id) {
      setPartyId(created.id)
      setPartyGstin(created.gstin || '')
      setPartyAddress(created.address || '')
      setPlaceOfDelivery((prev) => (prev.trim() ? prev : (created.address || '')))
      setShowNewParty(false)
      setNewPartyName('')
      setNewPartyMobile('')
      setNewPartyGstin('')
      setNewPartyAddress('')
      setNewPartyAgentId('')
    }
  }

  const handleSave = async () => {
    const finalPartyName = selectedParty?.name || customPartyName.trim() || 'Cash Customer'
    if (items.length === 0) {
      showToast('Kam se kam 1 item add karein', 'error')
      return
    }
    const badItem = items.find((it) => !it.name.trim() || Number(it.qty) <= 0)
    if (badItem) {
      showToast('Har item ka naam aur sahi qty daalein', 'error')
      return
    }
    if (!effectiveInvoiceNo.trim()) {
      showToast('Invoice number khaali nahi ho sakta', 'error')
      return
    }
    if (duplicateInvoiceNo) {
      showToast(`Duplicate Invoice No: ${effectiveInvoiceNo} pehle se maujood hai`, 'error')
      return
    }
    const cleanGstin = partyGstin.trim().toUpperCase()
    const cleanAddress = partyAddress.trim()
    const cleanPlaceOfDelivery = placeOfDelivery.trim() || site.trim()
    const cleanSite = site.trim() || cleanPlaceOfDelivery

    if (
      selectedParty &&
      (cleanGstin !== (selectedParty.gstin || '') || cleanAddress !== (selectedParty.address || ''))
    ) {
      await onSaveParty?.({
        ...selectedParty,
        gstin: cleanGstin,
        address: cleanAddress
      })
    }

    const selectedVehicle = vehicles.find((v) => v.id === vehicleId)
    const chosenBank = selectedBankId !== 'none'
      ? bankAccounts.find((b) => b.id === selectedBankId) || null
      : null
    const bankDetails = chosenBank
      ? {
          id: chosenBank.id,
          label: chosenBank.label || '',
          bankHolder: chosenBank.bankHolder || '',
          bankName: chosenBank.bankName || '',
          bankBranch: chosenBank.bankBranch || '',
          bankAccount: chosenBank.bankAccount || '',
          bankIfsc: chosenBank.bankIfsc || '',
          upiId: chosenBank.upiId || ''
        }
      : null
    const invoicePayload = {
      companyId: company.id,
      invoiceNo: effectiveInvoiceNo.trim(),
      manualInvoiceNo: Boolean(manualInvoiceNo && customInvoiceNo.trim() && customInvoiceNo.trim() !== nextInvoiceNo),
      seqNo: editingInvoice ? editingInvoice.seqNo : nextSeq,
      fy: getFinancialYear(date),
      billType,
      mode,
      taxMode,
      date,
      deliveryDate: deliveryDate || '',
      partyId: selectedParty?.id || '',
      partyName: finalPartyName,
      partyMobile: selectedParty?.mobile || draftPartyMobile || '',
      partyGstin: cleanGstin,
      partyAddress: cleanAddress,
      placeOfDelivery: cleanPlaceOfDelivery,
      placeOfSupply: cleanPlaceOfDelivery,
      deliveryLocation: cleanPlaceOfDelivery,
      agentId: linkedAgent?.id || null,
      vehicleId: vehicleId || '',
      vehicleNo: selectedVehicle?.regNo || vehicleNo.trim(),
      vehicleOwner: selectedVehicle?.ownerType || '',
      site: cleanSite,
      poNo: poNo.trim(),
      ewayBillNo: ewayBillNo.trim(),
      lrNo: lrNo.trim(),
      items: totals.items,
      subtotal: totals.subtotal,
      grossTaxable: totals.grossTaxable,
      discount: totals.discount,
      taxableValue: totals.taxableValue,
      cgst: totals.cgst,
      sgst: totals.sgst,
      igst: totals.igst,
      gstTotal: totals.gstTotal,
      freight: totals.freight,
      loading: totals.loading,
      unloading: totals.unloading,
      roundOff: totals.roundOff,
      grandTotal: totals.grandTotal,
      gstBreakdown: totals.gstBreakdown,
      paidAmount: Math.max(0, Math.min(totals.grandTotal, Number(paidAmount) || 0)),
      bankDetails,
      status: editingInvoice ? (editingInvoice.status || 'saved') : 'saved',
      cancelReason: editingInvoice?.cancelReason || '',
      notes: notes.trim()
    }

    const saved = editingInvoice && onUpdateInvoice
      ? await onUpdateInvoice(editingInvoice.id, invoicePayload, linkedAgent, commissionPreview)
      : await onSaveInvoice(invoicePayload, linkedAgent, commissionPreview)
    if (saved) {
      setItems([])
      setDiscount('')
      setFreight('')
      setLoading('')
      setUnloading('')
      setPaidAmount('')
      setPlaceOfDelivery('')
      setSite('')
      setPoNo('')
      setEwayBillNo('')
      setLrNo('')
      setNotes('')
      setCustomInvoiceNo('')
      setManualInvoiceNo(false)
      setDraftPartyMobile('')
      setDraftConflictItems(null)
      setDraftWarnings([])
    }
  }

  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row-between">
        <div>
          <div style={{ fontSize: 17, fontWeight: 800 }}>
            {editingInvoice ? `Edit Bill` : 'Quick Bill'}
          </div>
          <div className="muted" style={{ fontSize: 12 }}>{formatDinTareekh(date)}</div>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {editingInvoice && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                onCancelEditInvoice?.()
                setItems([])
                setCustomInvoiceNo('')
                setManualInvoiceNo(false)
                setDraftPartyMobile('')
                setDraftConflictItems(null)
                setDraftWarnings([])
              }}
            >
              Cancel Edit
            </button>
          )}
          <span className={`badge mono ${duplicateInvoiceNo ? 'badge-coral' : 'badge-gold'}`}>
            {effectiveInvoiceNo}
          </span>
        </div>
      </div>

      {/* Editable Invoice Number + Duplicate Validation */}
      <div className="card" style={{ padding: '9px 12px', marginTop: 0 }}>
        <div className="row-between" style={{ gap: 8 }}>
          <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
            INVOICE NO
          </label>
          <input
            className="input mono bold"
            style={{
              flex: 1,
              padding: '6px 9px',
              fontSize: 12.5,
              borderColor: duplicateInvoiceNo ? 'rgba(239,68,68,0.8)' : undefined
            }}
            value={manualInvoiceNo || editingInvoice ? customInvoiceNo : nextInvoiceNo}
            onChange={(e) => {
              setCustomInvoiceNo(e.target.value)
              setManualInvoiceNo(true)
            }}
            placeholder={nextInvoiceNo}
          />
          {manualInvoiceNo && !editingInvoice && (
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ padding: '5px 8px', fontSize: 10.5, whiteSpace: 'nowrap' }}
              onClick={() => {
                setCustomInvoiceNo('')
                setManualInvoiceNo(false)
              }}
            >
              Auto
            </button>
          )}
        </div>
        {duplicateInvoiceNo && (
          <div className="coral" style={{ fontSize: 11, marginTop: 4 }}>
            Duplicate invoice number — doosra unique number daalein.
          </div>
        )}
        {manualInvoiceNo && !duplicateInvoiceNo && (
          <div className="muted" style={{ fontSize: 10.5, marginTop: 3 }}>
            Custom number locked — Zero-Gap re-sequence isey overwrite nahi karega.
          </div>
        )}
      </div>

      {/* 1-tap Pakka GST vs Kaccha Toggle */}
      <div className="seg">
        <button
          type="button"
          className={`seg-btn ${billType === 'gst' ? 'active' : ''}`}
          onClick={() => setBillType('gst')}
        >
          Pakka GST
        </button>
        <button
          type="button"
          className={`seg-btn ${billType === 'kaccha' ? 'active' : ''}`}
          onClick={() => setBillType('kaccha')}
        >
          Kaccha
        </button>
      </div>

      {/* Dedicated Pakka GST Controls (Always visible when billType === 'gst') */}
      {billType === 'gst' && (
        <div className="card card-gold stack-sm" style={{ padding: 12, marginTop: 0 }}>
          <div className="row-between">
            <span style={{ fontSize: 11.5, fontWeight: 800, color: 'var(--gold)', letterSpacing: 0.4 }}>
              GST OPTIONS
            </span>
            <span className="badge badge-gold">
              {mode === 'inter' ? 'IGST' : 'CGST + SGST'} · {taxMode === 'inclusive' ? 'Incl.' : 'Extra'}
            </span>
          </div>
          <div className="grid-2">
            <div className="seg">
              <button
                type="button"
                className={`seg-btn ${mode === 'intra' ? 'active' : ''}`}
                style={{ fontSize: 11.5, padding: '6px 6px' }}
                onClick={() => setMode('intra')}
              >
                CGST+SGST
              </button>
              <button
                type="button"
                className={`seg-btn ${mode === 'inter' ? 'active' : ''}`}
                style={{ fontSize: 11.5, padding: '6px 6px' }}
                onClick={() => setMode('inter')}
              >
                IGST
              </button>
            </div>
            <div className="seg">
              <button
                type="button"
                className={`seg-btn ${taxMode === 'exclusive' ? 'active' : ''}`}
                style={{ fontSize: 11.5, padding: '6px 6px' }}
                onClick={() => setTaxMode('exclusive')}
              >
                GST Extra
              </button>
              <button
                type="button"
                className={`seg-btn ${taxMode === 'inclusive' ? 'active' : ''}`}
                style={{ fontSize: 11.5, padding: '6px 6px' }}
                onClick={() => setTaxMode('inclusive')}
              >
                GST Incl.
              </button>
            </div>
          </div>
          <div className="row-between" style={{ marginTop: 2 }}>
            <span className="muted" style={{ fontSize: 11, fontWeight: 600 }}>Default GST %</span>
            {items.length > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ padding: '2px 8px', fontSize: 10.5, color: 'var(--gold)', background: 'var(--gold-dim)' }}
                onClick={() => applyGstToAllItems(defaultGstRate)}
              >
                Apply {defaultGstRate}% to all
              </button>
            )}
          </div>
          <div className="h-scroll" style={{ gap: 6 }}>
            {GST_PRESETS.map((p) => (
              <button
                key={p.rate}
                type="button"
                className={`chip ${defaultGstRate === p.rate ? 'active' : ''}`}
                style={{ fontSize: 11.5, padding: '5px 10px' }}
                onClick={() => setDefaultGstRate(p.rate)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Party Selector Card */}
      <div className="card">
        <div className="row-between" style={{ marginBottom: 8 }}>
          <label style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)' }}>PARTY / CUSTOMER</label>
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: '4px 8px', color: 'var(--emerald)', background: 'var(--emerald-dim)' }}
              onClick={() => setShowAgentModal(true)}
            >
              <Plus size={13} /> Add Agent
            </button>
            <button
              type="button"
              className="btn btn-sm"
              style={{ padding: '4px 8px', color: 'var(--gold)', background: 'var(--gold-dim)' }}
              onClick={() => setShowNewParty((v) => !v)}
            >
              <UserPlus size={13} /> New Party
            </button>
          </div>
        </div>

        {showNewParty ? (
          <div className="stack-sm" style={{ marginBottom: 8 }}>
            <input
              className="input"
              placeholder="Party Name"
              value={newPartyName}
              onChange={(e) => setNewPartyName(e.target.value)}
            />
            <div className="grid-2">
              <input
                className="input"
                type="tel"
                placeholder="Mobile (optional)"
                value={newPartyMobile}
                onChange={(e) => setNewPartyMobile(e.target.value)}
              />
              <input
                className="input mono"
                placeholder="GSTIN (optional)"
                value={newPartyGstin}
                onChange={(e) => setNewPartyGstin(e.target.value.toUpperCase())}
              />
            </div>
            <input
              className="input"
              placeholder="Party Address (optional)"
              value={newPartyAddress}
              onChange={(e) => setNewPartyAddress(e.target.value)}
            />
            <select
              className="select"
              value={newPartyAgentId}
              onChange={(e) => setNewPartyAgentId(e.target.value)}
            >
              <option value="">Direct (No Agent)</option>
              {activeAgents.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
            <div className="grid-2">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowNewParty(false)}>
                Cancel
              </button>
              <button type="button" className="btn btn-gold btn-sm" onClick={handleQuickCreateParty}>
                Save Party
              </button>
            </div>
          </div>
        ) : (
          <>
            <select
              className="select"
              value={partyId}
              onChange={(e) => {
                const nextId = e.target.value
                setPartyId(nextId)
                setDraftPartyMobile('')
                if (nextId) {
                  setCustomPartyName('')
                  const p = parties.find((x) => x.id === nextId)
                  const prevPartyAddr = selectedParty?.address || ''
                  setPartyGstin(p?.gstin || '')
                  setPartyAddress(p?.address || '')
                  setPlaceOfDelivery((prev) => (!prev.trim() || prev === prevPartyAddr ? (p?.address || '') : prev))
                } else {
                  setPartyGstin('')
                  setPartyAddress('')
                  setPlaceOfDelivery((prev) => (prev === (selectedParty?.address || '') ? '' : prev))
                }
              }}
            >
              <option value="">Walk-in / Cash Customer</option>
              {parties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}{p.mobile ? ` · ${p.mobile}` : ''}
                </option>
              ))}
            </select>
            {!partyId && (
              <input
                className="input"
                style={{ marginTop: 8 }}
                placeholder="Customer naam (optional)"
                value={customPartyName}
                onChange={(e) => setCustomPartyName(e.target.value)}
              />
            )}
            <div className="grid-2" style={{ marginTop: 8 }}>
              <div className="field">
                <label>Party GSTIN</label>
                <input
                  className="input mono"
                  placeholder="23ABCDE1234F1Z5"
                  value={partyGstin}
                  onChange={(e) => setPartyGstin(e.target.value.toUpperCase())}
                />
              </div>
              <div className="field">
                <label>Place of Delivery / Supply</label>
                <input
                  className="input"
                  placeholder="City / Site / State"
                  value={placeOfDelivery}
                  onChange={(e) => setPlaceOfDelivery(e.target.value)}
                />
              </div>
            </div>
            <div className="field" style={{ marginTop: 8 }}>
              <label>Party Address</label>
              <input
                className="input"
                placeholder="Full billing address"
                value={partyAddress}
                onChange={(e) => setPartyAddress(e.target.value)}
              />
            </div>
            <div className="field" style={{ marginTop: 8 }}>
              <label>Commission Agent (Auto-Link)</label>
              <div className="row" style={{ gap: 6 }}>
                <select
                  className="select"
                  style={{ flex: 1 }}
                  value={selectedParty ? selectedParty.agentId || '' : walkInAgentId}
                  onChange={(e) => handleAssignAgent(e.target.value)}
                >
                  <option value="">Direct (No Agent · ₹0 Comm)</option>
                  {activeAgents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({formatAgentRateSummary(a)})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-surface btn-sm"
                  style={{ flexShrink: 0, padding: '8px 10px' }}
                  onClick={() => setShowAgentModal(true)}
                  aria-label="Add new agent"
                >
                  <Plus size={14} /> Agent
                </button>
              </div>
            </div>
          </>
        )}

        {/* Dynamic Agent Badge */}
        {linkedAgent ? (
          <div style={{ marginTop: 8 }}>
            <span className="badge badge-emerald">
              {linkedAgent.name} · {formatAgentRateSummary(linkedAgent)}
            </span>
          </div>
        ) : selectedParty ? (
          <div style={{ marginTop: 8 }}>
            <span className="badge badge-muted">Direct Party · ₹0 Commission</span>
          </div>
        ) : null}

        <div className="grid-2" style={{ marginTop: 10 }}>
          <div className="field">
            <label>Bill Date</label>
            <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>{formatDinTareekh(date)}</div>
          </div>
          <div className="field">
            <label>Delivery Date</label>
            <input
              className="input"
              type="date"
              value={deliveryDate}
              onChange={(e) => setDeliveryDate(e.target.value)}
            />
            <div className="gold" style={{ fontSize: 10.5, fontWeight: 600, marginTop: 2 }}>
              {deliveryDate ? formatDinTareekh(deliveryDate) : 'Optional'}
            </div>
          </div>
        </div>

        <div className="field" style={{ marginTop: 10 }}>
          <label>Bank Account (Invoice Print)</label>
          <select
            className="select"
            aria-label="Bank Account for Invoice"
            value={selectedBankId}
            onChange={(e) => setSelectedBankId(e.target.value)}
          >
            <option value="none">None / Hide on Invoice</option>
            {bankAccounts.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label || b.bankName || 'Bank Account'}
                {b.bankAccount ? ` · ${String(b.bankAccount).slice(-4)}` : ''}
                {b.isDefault ? ' (Default)' : ''}
              </option>
            ))}
          </select>
          {bankAccounts.length === 0 && (
            <div className="muted" style={{ fontSize: 10.5, marginTop: 2 }}>
              Settings → Company Profile se bank accounts add karein.
            </div>
          )}
        </div>
      </div>

      {/* Draft Unmatched Warnings / Non-Destructive Merge Prompt */}
      {draftWarnings.length > 0 && (
        <div
          className="card stack-sm"
          style={{
            padding: '9px 12px',
            marginTop: 0,
            borderColor: 'rgba(245, 158, 11, 0.45)',
            background: 'rgba(245, 158, 11, 0.08)'
          }}
        >
          <div className="row-between" style={{ gap: 8 }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: '#FCD34D' }}>
              Draft Verify Notice
            </span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ padding: '2px 8px', fontSize: 10.5 }}
              onClick={() => setDraftWarnings([])}
            >
              OK
            </button>
          </div>
          {draftWarnings.map((w, idx) => (
            <div key={idx} style={{ fontSize: 11, color: '#FDE68A', lineHeight: 1.4 }}>
              • {w}
            </div>
          ))}
        </div>
      )}

      {draftConflictItems && draftConflictItems.length > 0 && (
        <div
          className="card card-gold stack-sm"
          style={{ padding: '10px 12px', marginTop: 0 }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)' }}>
            Bill mein pehle se {items.length} item(s) hain — Draft mein {draftConflictItems.length} item(s) aaye hain
          </div>
          <div className="row" style={{ gap: 6 }}>
            <button
              type="button"
              className="btn btn-gold btn-sm"
              onClick={() => {
                setItems((prev) => [...prev, ...draftConflictItems])
                setDraftConflictItems(null)
                showToast('Draft items append ho gaye', 'success')
              }}
            >
              Append ({items.length + draftConflictItems.length})
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setItems(draftConflictItems)
                setDraftConflictItems(null)
                showToast('Bill items replace ho gaye', 'success')
              }}
            >
              Replace
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setDraftConflictItems(null)}
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Items Section */}
      <div className="row-between">
        <div className="section-title" style={{ margin: 0 }}>Items ({items.length})</div>
        <div className="row">
          <button type="button" className="btn btn-surface btn-sm" onClick={onOpenPhotoCount}>
            <Camera size={14} /> Count
          </button>
          <button type="button" className="btn btn-gold btn-sm" onClick={() => setShowPicker(true)}>
            <Plus size={14} /> Add Item
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <button
          type="button"
          className="card empty-state pressable"
          style={{ width: '100%', borderStyle: 'dashed', marginTop: 0 }}
          onClick={() => setShowPicker(true)}
        >
          + Catalog se Steel / Cement item chunein
        </button>
      ) : (
        <div className="stack-sm">
          {items.map((it) => {
            const calcLine = totals.items.find((x) => x.localId === it.localId)
            return (
              <div key={it.localId} className="card" style={{ padding: 12, marginTop: 0 }}>
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <input
                    className="input"
                    style={{ fontWeight: 700, padding: '7px 9px' }}
                    placeholder="Item name"
                    value={it.name}
                    onChange={(e) => updateItem(it.localId, { name: e.target.value })}
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    style={{ color: '#F87171', borderColor: 'rgba(239,68,68,0.35)' }}
                    onClick={() => removeItem(it.localId)}
                    aria-label="Remove item"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
                <div className="grid-3">
                  <div className="field">
                    <label>Qty</label>
                    <input
                      className="input"
                      type="number"
                      inputMode="decimal"
                      value={it.qty}
                      onChange={(e) => updateItem(it.localId, { qty: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>Unit</label>
                    <select
                      className="select"
                      value={it.unit}
                      onChange={(e) => updateItem(it.localId, { unit: e.target.value })}
                    >
                      {UNITS.map((u) => (
                        <option key={u} value={u}>{u}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Rate (₹)</label>
                    <input
                      className="input"
                      type="number"
                      inputMode="decimal"
                      value={it.rate}
                      onChange={(e) => updateItem(it.localId, { rate: e.target.value })}
                    />
                  </div>
                </div>
                <div className="row-between" style={{ marginTop: 8 }}>
                  <div className="row" style={{ gap: 6 }}>
                    {billType === 'gst' && (
                      <label className="row" style={{ gap: 4, fontSize: 11, color: 'var(--gold)', fontWeight: 700 }}>
                        <span>GST</span>
                        <select
                          className="select"
                          aria-label="Item GST rate"
                          style={{ width: 74, padding: '4px 6px', fontSize: 12 }}
                          value={it.gstRate}
                          onChange={(e) => updateItem(it.localId, { gstRate: Number(e.target.value) })}
                        >
                          <option value={0}>0%</option>
                          <option value={5}>5%</option>
                          <option value={12}>12%</option>
                          <option value={18}>18%</option>
                          <option value={28}>28%</option>
                        </select>
                      </label>
                    )}
                    <span className="muted" style={{ fontSize: 11 }}>{it.category}</span>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div className="mono bold" style={{ fontSize: 14 }}>
                      {formatINR(calcLine?.taxableValue ?? 0, 2)}
                    </div>
                    {billType === 'gst' && (calcLine?.gstAmount ?? 0) > 0 && (
                      <div className="muted mono" style={{ fontSize: 10.5 }}>
                        {taxMode === 'inclusive' ? 'incl. GST ' : '+GST '}{formatINR(calcLine.gstAmount, 2)}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Optional Charges & Dispatch Accordion */}
      <button
        type="button"
        className="card pressable row-between"
        style={{ width: '100%', padding: '11px 13px', marginTop: 0 }}
        onClick={() => setShowMoreCharges((v) => !v)}
      >
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-2)' }}>
          Discount, Freight, Vehicle & Payment
        </span>
        {showMoreCharges ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
      </button>

      {showMoreCharges && (
        <div className="card stack">
          <div className="grid-2">
            <div className="field">
              <label>Discount (₹)</label>
              <input className="input" type="number" inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value)} />
            </div>
            <div className="field">
              <label>Freight / Bhada (₹)</label>
              <input className="input" type="number" inputMode="decimal" value={freight} onChange={(e) => setFreight(e.target.value)} />
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Loading (₹)</label>
              <input className="input" type="number" inputMode="decimal" value={loading} onChange={(e) => setLoading(e.target.value)} />
            </div>
            <div className="field">
              <label>Unloading (₹)</label>
              <input className="input" type="number" inputMode="decimal" value={unloading} onChange={(e) => setUnloading(e.target.value)} />
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Vehicle</label>
              <select className="select" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
                <option value="">Manual / None</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.regNo} ({v.ownerType === 'own' ? 'Dukaan ki' : 'Bazaar ki'})
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Vehicle No (manual)</label>
              <input className="input" placeholder="MP 20 XX 0000" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} disabled={Boolean(vehicleId)} />
            </div>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Delivery Site</label>
              <input className="input" placeholder="Site location" value={site} onChange={(e) => setSite(e.target.value)} />
            </div>
            <div className="field">
              <label>Cash Received (₹)</label>
              <input className="input" type="number" inputMode="decimal" placeholder="0" value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} />
            </div>
          </div>
          {billType === 'gst' && (
            <>
              <div className="grid-2">
                <div className="field">
                  <label>PO No.</label>
                  <input className="input" placeholder="Optional" value={poNo} onChange={(e) => setPoNo(e.target.value)} />
                </div>
                <div className="field">
                  <label>LR / GR No.</label>
                  <input className="input" placeholder="Optional" value={lrNo} onChange={(e) => setLrNo(e.target.value)} />
                </div>
              </div>
              <div className="field">
                <label>E-Way Bill No.</label>
                <input className="input mono" placeholder="12-digit E-Way Bill (Optional)" value={ewayBillNo} onChange={(e) => setEwayBillNo(e.target.value)} />
              </div>
            </>
          )}
          <div className="field">
            <label>Notes</label>
            <input className="input" placeholder="Optional note" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
      )}

      {/* Totals Summary Card (Matches Prototype) */}
      <div className="card card-gold stack-sm">
        {totals.discount > 0 ? (
          <>
            <div className="row-between">
              <span className="muted" style={{ fontSize: 13 }}>Subtotal</span>
              <span className="mono" style={{ fontSize: 13.5 }}>{formatINR(totals.grossTaxable, 2)}</span>
            </div>
            <div className="row-between">
              <span className="muted" style={{ fontSize: 12.5 }}>Discount</span>
              <span className="mono coral" style={{ fontSize: 13 }}>-{formatINR(totals.discount, 2)}</span>
            </div>
            <div className="row-between">
              <span className="muted" style={{ fontSize: 13 }}>Taxable Value</span>
              <span className="mono bold" style={{ fontSize: 14 }}>{formatINR(totals.taxableValue, 2)}</span>
            </div>
          </>
        ) : (
          <div className="row-between">
            <span className="muted" style={{ fontSize: 13 }}>Subtotal / Taxable</span>
            <span className="mono bold" style={{ fontSize: 14 }}>{formatINR(totals.taxableValue, 2)}</span>
          </div>
        )}
        {billType === 'gst' && totals.gstBreakdown.length === 0 && (
          <div className="row-between">
            <span className="muted" style={{ fontSize: 12.5 }}>
              GST ({defaultGstRate}% · {mode === 'inter' ? 'IGST' : 'CGST+SGST'})
            </span>
            <span className="mono muted" style={{ fontSize: 13 }}>{formatINR(0, 2)}</span>
          </div>
        )}
        {billType === 'gst' && totals.gstBreakdown.map((b) => (
          mode === 'inter' ? (
            <div key={b.gstRate} className="row-between">
              <span className="muted" style={{ fontSize: 12.5 }}>IGST ({b.gstRate}%)</span>
              <span className="mono" style={{ fontSize: 13.5 }}>{formatINR(b.igst, 2)}</span>
            </div>
          ) : (
            <React.Fragment key={b.gstRate}>
              <div className="row-between">
                <span className="muted" style={{ fontSize: 12.5 }}>CGST ({b.gstRate / 2}%)</span>
                <span className="mono" style={{ fontSize: 13.5 }}>{formatINR(b.cgst, 2)}</span>
              </div>
              <div className="row-between">
                <span className="muted" style={{ fontSize: 12.5 }}>SGST ({b.gstRate / 2}%)</span>
                <span className="mono" style={{ fontSize: 13.5 }}>{formatINR(b.sgst, 2)}</span>
              </div>
            </React.Fragment>
          )
        ))}
        {(totals.freight + totals.loading + totals.unloading) > 0 && (
          <div className="row-between">
            <span className="muted" style={{ fontSize: 12.5 }}>Freight / Loading / Unloading</span>
            <span className="mono" style={{ fontSize: 13.5 }}>
              {formatINR(totals.freight + totals.loading + totals.unloading, 2)}
            </span>
          </div>
        )}
        {totals.roundOff !== 0 && (
          <div className="row-between">
            <span className="muted" style={{ fontSize: 12.5 }}>Round Off</span>
            <span className="mono" style={{ fontSize: 13.5 }}>{formatINR(totals.roundOff, 2)}</span>
          </div>
        )}
        {commissionPreview.totalComm > 0 && (
          <div className="row-between">
            <span className="emerald" style={{ fontSize: 12 }}>
              Auto Comm. ({linkedAgent?.name})
            </span>
            <span className="emerald mono bold" style={{ fontSize: 12.5 }}>
              {formatINR(commissionPreview.totalComm, 2)}
            </span>
          </div>
        )}
        <div className="divider" />
        <div className="row-between">
          <span style={{ fontSize: 15, fontWeight: 700 }}>Total</span>
          <span className="mono" style={{ fontSize: 24, fontWeight: 800 }}>
            {formatINR(totals.grandTotal)}
          </span>
        </div>
      </div>

      <button type="button" className="btn btn-gold btn-block" style={{ padding: 14, fontSize: 15 }} onClick={handleSave}>
        <Share2 size={17} /> {editingInvoice ? 'Update Bill & Open Print' : 'Save, PDF & WhatsApp Share'}
      </button>

      {/* Product Picker Modal */}
      {showPicker && (
        <div className="modal-backdrop" onClick={() => setShowPicker(false)}>
          <div className="modal-sheet full" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div style={{ fontSize: 15, fontWeight: 700 }}>Select Brand / Variety</div>
              <button type="button" className="btn btn-outline btn-sm" onClick={addCustomItem}>
                + Custom Item
              </button>
            </div>
            <div className="modal-body">
              <input
                className="input"
                placeholder="Search brand, mm, cement..."
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                style={{ marginBottom: 12 }}
                autoFocus
              />
              <div className="stack-sm">
                {filteredProducts.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className="card pressable"
                    style={{ width: '100%', textAlign: 'left', padding: '11px 12px', marginTop: 0 }}
                    onClick={() => addProductItem(p)}
                  >
                    <div className="row-between">
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 700 }}>{p.brand} · {p.variant}</div>
                        <div className="muted" style={{ fontSize: 11.5 }}>{p.category} · GST {p.gstRate}%</div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div className="gold mono bold" style={{ fontSize: 13.5 }}>
                          {Number(p.saleRate) > 0 ? `${formatINR(p.saleRate)}/${p.unit}` : 'Set rate'}
                        </div>
                        <div className="muted" style={{ fontSize: 11 }}>
                          Stock: {p.stockQty || 0} {p.stockUnit || p.unit}
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
                {filteredProducts.length === 0 && (
                  <div className="empty-state">Koi item nahi mila. Custom item add karein.</div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      <AgentModal
        open={showAgentModal}
        companyId={company?.id}
        onClose={handleInlineAgentSaved}
        onSave={onSaveAgent}
        showToast={showToast}
      />
    </div>
  )
}
