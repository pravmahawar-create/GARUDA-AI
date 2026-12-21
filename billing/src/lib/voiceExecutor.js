import { db, enqueue, getActiveCompany, getActiveCompanyId, nextBillNo, recordStockOutForInvoice, saveCustomer, recordAuditEvent, findAuditEventByIdempotencyKey } from '../db.js'
import { calcBill } from './money.js'
import { gstTypeFor } from './gst.js'

export async function executeCreateBill(parsed, companyOverride = null, options = {}) {
  if (!parsed || parsed.intent !== 'create_bill') throw new Error('Not a create_bill command')
  if (parsed.missing && parsed.missing.length) throw new Error('Missing: ' + parsed.missing.join(', '))
  if (!parsed.customer || !parsed.customer.name) throw new Error('Customer missing')
  if (!parsed.items || !parsed.items.length) throw new Error('No items')

  // FINANCIAL INPUT SAFETY: Rate Guard & Quantity Safety
  for (const it of parsed.items) {
    const qty = Number(it.qty || 0)
    const rate = Number(it.rate || 0)
    if (qty <= 0) throw new Error(`INVALID_QUANTITY: Item '${it.name}' quantity must be greater than 0`)
    if (rate <= 0) throw new Error(`MINIMUM_RATE_REQUIRED: Item '${it.name}' rate must be greater than 0`)
  }

  const comp = companyOverride || await getActiveCompany()
  if (!comp) throw new Error('No company')

  // ENTITY AMBIGUITY SAFETY: Size Ambiguity Guard
  for (const it of parsed.items) {
    const name = String(it.name || '').trim().toLowerCase()
    if ((name === 'tmt steel' || name === 'sariya' || name === 'steel') && !/\d+mm/i.test(name)) {
      const items = await db.items.where('companyId').equals(comp.id).toArray()
      const sizes = new Set(items.filter((i) => (i.name.match(/\d+mm/i) || [])[0]).map((i) => (i.name.match(/\d+mm/i) || [])[0]))
      if (sizes.size > 1) {
        throw new Error(`AMBIGUOUS_SIZE_REQUIRED: Multiple steel sizes exist (${Array.from(sizes).join(', ')}). Specify size.`)
      }
    }
  }

  // IDEMPOTENCY / DUPLICATE EXECUTION LOCK
  const idempotencyKey = options.idempotencyKey || parsed.idempotencyKey || null
  if (idempotencyKey) {
    const existingAudit = await findAuditEventByIdempotencyKey(idempotencyKey, comp.id)
    if (existingAudit && existingAudit.result && existingAudit.result.invoice) {
      console.log('[IDEMPOTENCY_LOCK] Returning existing invoice for key:', idempotencyKey)
      return existingAudit.result
    }
  }

  // ATOMIC DEXIE TRANSACTION BOUNDARY
  return await db.transaction('rw', [db.invoices, db.customers, db.items, db.stockTransactions, db.syncQueue, db.auditEvents, db.companies], async () => {
    const existing = await db.customers.where('companyId').equals(comp.id).toArray()
    const byName = existing.find((c) => c.name.toLowerCase() === String(parsed.customer.name).toLowerCase())
    const byMobile = parsed.customer.mobile && existing.find((c) => c.mobile === parsed.customer.mobile)
    let cust = byName || byMobile
    const gstin = String((parsed.customer && parsed.customer.gstin) || parsed.customerGstin || '').trim().toUpperCase()

    if (!cust) {
      cust = {
        id: 'c' + Date.now() + Math.random().toString(36).slice(2, 6),
        name: String(parsed.customer.name).trim(),
        mobile: parsed.customer.mobile || '',
        gstin,
        billType: gstin ? 'gst' : 'kaccha',
        address: '',
        creditLimit: 0,
        companyId: comp.id,
        createdAt: new Date().toISOString()
      }
      await db.customers.put(cust)
      await enqueue('customer', 'create', cust)
    }

    const billType = parsed.billType || cust.billType || (cust.gstin ? 'gst' : 'kaccha')
    const mode = gstTypeFor(comp.gstin, cust.gstin)
    const dbItems = await db.items.where('companyId').equals(comp.id).toArray()
    const rows = parsed.items.map((it) => {
      const matched = dbItems.find((d) => String(d.name || '').toLowerCase() === String(it.name || '').toLowerCase())
      const itemGst = it.gstRate !== undefined && it.gstRate !== null
        ? it.gstRate
        : (matched && matched.gstRate !== undefined && matched.gstRate !== null ? matched.gstRate : undefined)
      return {
        name: it.name,
        qty: Number(it.qty),
        unit: it.unit || 'bag',
        rate: Number(it.rate),
        hsn: it.hsn || (matched && matched.hsn) || '',
        ...(itemGst !== undefined ? { gstRate: Number(itemGst) } : {})
      }
    })
    const totals = calcBill(rows, { gstRate: comp.gstRate, discount: 0, transport: parsed.transport || {}, billType, mode })
    const invoiceNo = await nextBillNo(comp.id, billType)

    const invoice = {
      id: 'inv' + Date.now() + Math.random().toString(36).slice(2, 6),
      invoiceNo,
      companyId: comp.id,
      companyName: comp.name,
      templateId: comp.templateId || 'premium',
      billType,
      customerId: cust.id,
      customerName: cust.name,
      date: parsed.date || new Date().toISOString().slice(0, 10),
      items: totals.lines,
      totals,
      discount: 0,
      transport: parsed.transport || {},
      bank: { bankName: comp.bankName, bankHolder: comp.bankHolder, bankAccount: comp.bankAccount, bankIfsc: comp.bankIfsc, upiId: comp.upiId },
      status: 'saved',
      paidAmount: 0,
      createdAt: new Date().toISOString()
    }

    await db.invoices.put(invoice)
    const verify = await db.invoices.get(invoice.id)
    if (!verify) throw new Error('Invoice not persisted — read-back failed')

    await enqueue('invoice', 'create', invoice)
    await recordStockOutForInvoice(comp.id, verify, totals.lines)

    const executionResult = { invoice: verify, customer: cust, totals }

    if (idempotencyKey) {
      await recordAuditEvent({
        companyId: comp.id,
        action: 'executeCreateBill',
        idempotencyKey,
        payload: { customerName: cust.name, invoiceNo: verify.invoiceNo, total: totals.grandTotal },
        result: executionResult
      })
    }

    return executionResult
  })
}

export async function executeBatchBills(batchDraft, companyOverride = null) {
  if (!batchDraft || !Array.isArray(batchDraft.invoices) || batchDraft.invoices.length === 0) {
    throw new Error('Batch mein koi bill nahi hai')
  }
  const comp = companyOverride || await getActiveCompany()
  if (!comp) throw new Error('No company')

  const tables = [db.invoices, db.customers, db.items, db.stockTransactions, db.syncQueue, db.auditEvents, db.companies, db.trips]
  return await db.transaction('rw', tables, async () => {
    const existingCusts = await db.customers.where('companyId').equals(comp.id).toArray()
    const createdInvoices = []
    let grandTotal = 0
    let tripsCreated = 0

    for (let i = 0; i < batchDraft.invoices.length; i++) {
      const plan = batchDraft.invoices[i]
      const cName = String(plan.customerName || '').trim()
      if (!cName) throw new Error(`Bill #${i + 1} mein customer name missing hai`)
      if (!plan.items || !plan.items.length) throw new Error(`Bill #${i + 1} mein items missing hain`)
      for (const it of plan.items) {
        if (Number(it.qty || 0) <= 0) throw new Error(`Bill #${i + 1}: '${it.name}' quantity > 0 honi chahiye`)
        if (Number(it.rate || 0) <= 0) throw new Error(`Bill #${i + 1}: '${it.name}' rate > 0 hona chahiye`)
      }

      let cust = existingCusts.find((c) => c.name.toLowerCase() === cName.toLowerCase())
      if (!cust) {
        cust = {
          id: 'c' + Date.now() + '_' + i + '_' + Math.random().toString(36).slice(2, 5),
          name: cName,
          mobile: '',
          gstin: String(plan.customerGstin || '').trim().toUpperCase(),
          billType: plan.billType || batchDraft.billType || 'gst',
          address: '',
          creditLimit: 0,
          companyId: comp.id,
          createdAt: new Date().toISOString()
        }
        await db.customers.put(cust)
        await enqueue('customer', 'create', cust)
        existingCusts.push(cust)
      }

      const billType = plan.billType || batchDraft.billType || 'gst'
      const mode = gstTypeFor(comp.gstin, cust.gstin)
      const rows = plan.items.map((it) => ({
        name: it.name,
        qty: Number(it.qty),
        unit: it.unit || 'kg',
        rate: Number(it.rate),
        hsn: it.hsn || ''
      }))
      const transport = plan.transport || { vehicleNo: plan.vehicleNo || '', driverName: '', driverMobile: '', site: '', freight: 0, loading: 0, unloading: 0 }
      const totals = calcBill(rows, { gstRate: comp.gstRate, discount: 0, transport, billType, mode })
      const invoiceNo = await nextBillNo(comp.id, billType)

      const invoice = {
        id: 'inv' + Date.now() + '_' + i + '_' + Math.random().toString(36).slice(2, 5),
        invoiceNo,
        companyId: comp.id,
        companyName: comp.name,
        templateId: comp.templateId || 'premium',
        billType,
        customerId: cust.id,
        customerName: cust.name,
        date: plan.date || new Date().toISOString().slice(0, 10),
        items: totals.lines,
        totals,
        discount: 0,
        transport,
        bank: { bankName: comp.bankName, bankHolder: comp.bankHolder, bankAccount: comp.bankAccount, bankIfsc: comp.bankIfsc, upiId: comp.upiId },
        status: 'saved',
        paidAmount: 0,
        createdAt: new Date().toISOString()
      }

      await db.invoices.put(invoice)
      await enqueue('invoice', 'create', invoice)
      await recordStockOutForInvoice(comp.id, invoice, totals.lines)

      const tripCount = Math.max(1, Number(plan.trips) || 1)
      const mainLine = totals.lines[0]
      const perTripQty = mainLine ? Math.round((Number(mainLine.qty || 0) / tripCount) * 100) / 100 : 0
      const tripRows = []
      for (let t = 0; t < tripCount; t++) {
        tripRows.push({
          orderId: '',
          invoiceId: invoice.id,
          invoiceNo: invoice.invoiceNo,
          companyId: comp.id,
          date: invoice.date,
          vehicleNo: plan.vehicleNo || transport.vehicleNo || '',
          itemName: mainLine ? mainLine.name : '',
          qty: perTripQty,
          unit: mainLine ? mainLine.unit : 'kg',
          status: 'planned',
          createdAt: new Date().toISOString()
        })
      }
      if (tripRows.length) {
        await db.trips.bulkAdd(tripRows)
        tripsCreated += tripRows.length
      }

      grandTotal += Number(totals.grandTotal || 0)
      createdInvoices.push(invoice)
    }

    await recordAuditEvent({
      companyId: comp.id,
      action: 'executeBatchBills',
      payload: {
        count: createdInvoices.length,
        parties: batchDraft.parties || [],
        billType: batchDraft.billType || 'gst'
      },
      result: {
        invoiceNos: createdInvoices.map((x) => x.invoiceNo),
        grandTotal: Math.round(grandTotal * 100) / 100,
        tripsCreated
      }
    })

    return {
      invoices: createdInvoices,
      grandTotal: Math.round(grandTotal * 100) / 100,
      tripsCreated
    }
  })
}

export function previewUpdatedInvoice(existingInvoice, updates = {}, companyOverride = null) {
  if (!existingInvoice || !existingInvoice.id) throw new Error('Invoice missing')
  const comp = companyOverride || {}
  const baseItems = (existingInvoice.items || []).map((it) => ({
    name: it.name,
    qty: Number(it.qty) || 1,
    unit: it.unit || 'bag',
    rate: Number(it.rate) || 0,
    hsn: it.hsn || '',
    ...(it.gstRate !== undefined ? { gstRate: Number(it.gstRate) } : {})
  }))
  if (!baseItems.length) throw new Error('Invoice mein koi item nahi hai')

  const billType = updates.billType || existingInvoice.billType || 'gst'
  const mode = (existingInvoice.totals && existingInvoice.totals.mode) || 'intra'
  const discount = updates.discount !== undefined ? Number(updates.discount) : (Number(existingInvoice.discount) || 0)
  const baseTr = existingInvoice.transport || {}
  const updTr = updates.transport || {}
  const transport = {
    ...baseTr,
    ...(updTr.vehicleNo ? { vehicleNo: String(updTr.vehicleNo).toUpperCase() } : {}),
    ...(updTr.driverName ? { driverName: updTr.driverName } : {}),
    ...(updTr.driverMobile ? { driverMobile: updTr.driverMobile } : {}),
    ...(updTr.site ? { site: updTr.site } : {}),
    ...(updTr.freight !== undefined && Number(updTr.freight) >= 0 ? { freight: Number(updTr.freight) } : {}),
    ...(updTr.loading !== undefined && Number(updTr.loading) >= 0 ? { loading: Number(updTr.loading) } : {}),
    ...(updTr.unloading !== undefined && Number(updTr.unloading) >= 0 ? { unloading: Number(updTr.unloading) } : {})
  }

  if (Array.isArray(updates.itemEdits) && updates.itemEdits.length) {
    for (const ed of updates.itemEdits) {
      const targetKey = String(ed.match || '').toLowerCase()
      for (const it of baseItems) {
        if (targetKey && String(it.name || '').toLowerCase().includes(targetKey)) {
          if (Number(ed.rate) > 0) it.rate = Number(ed.rate)
          if (Number(ed.qty) > 0) it.qty = Number(ed.qty)
        }
      }
    }
  }
  if (Number(updates.qty) > 0) {
    baseItems[0].qty = Number(updates.qty)
  }
  if (Number(updates.rate) > 0) {
    baseItems[0].rate = Number(updates.rate)
  }
  if (Number(updates.targetAmount) > 0) {
    const target = Number(updates.targetAmount)
    const curTotals = calcBill(baseItems, { gstRate: comp.gstRate, discount, transport, billType, mode })
    const curGrand = Number(curTotals.grandTotal) || 1
    const factor = target / curGrand
    for (const it of baseItems) {
      it.rate = Math.round((Number(it.rate) || 0) * factor * 100) / 100
      if (it.rate <= 0 && it.qty > 0) {
        it.rate = Math.round((target / it.qty) * 100) / 100
      }
    }
  }

  const totals = calcBill(baseItems, { gstRate: comp.gstRate, discount, transport, billType, mode })
  return { items: totals.lines, totals, billType, transport, discount }
}

export async function executeUpdateInvoice(existingInvoice, updates = {}, companyOverride = null) {
  const comp = companyOverride || await getActiveCompany()
  const preview = previewUpdatedInvoice(existingInvoice, updates, comp)
  const updated = {
    ...existingInvoice,
    billType: preview.billType,
    items: preview.items,
    totals: preview.totals,
    transport: preview.transport,
    discount: preview.discount,
    ...(updates.date ? { date: String(updates.date).trim() } : {}),
    updatedAt: new Date().toISOString()
  }
  await db.invoices.put(updated)
  await enqueue('invoice', 'update', updated)
  await recordAuditEvent({
    companyId: (comp && comp.id) || existingInvoice.companyId,
    action: 'executeUpdateInvoice',
    payload: { invoiceId: updated.id, invoiceNo: updated.invoiceNo, updates },
    result: { grandTotal: preview.totals.grandTotal }
  })
  return { invoice: updated, totals: preview.totals }
}

