// Cloud intelligence for robust natural-language understanding (Swara AI).
// Routes strictly via backend /api/billing/voice proxy (zero client-side LLM keys in APK).
// Seamlessly falls back to local context-aware parser when offline.
import { getBillingAuthHeaders, clearDeviceToken } from './sync.js'

function isOnline() {
  return typeof navigator !== 'undefined' && navigator.onLine !== false
}

export function geminiAvailable(apiBase) {
  return Boolean(apiBase && isOnline())
}

function compactContext(context = {}) {
  const out = {}
  if (context.activeCompany) {
    out.activeCompany = {
      name: context.activeCompany.name || '',
      billType: context.activeCompany.billType || 'gst',
      gstin: context.activeCompany.gstin || ''
    }
  }
  if (Array.isArray(context.companies) && context.companies.length) {
    out.companies = context.companies.slice(0, 10).map((c) => c.name)
  }
  if (context.activeDraft) {
    const d = context.activeDraft
    out.activeDraft = {
      intent: d.intent || null,
      customer: d.customer && d.customer.name ? d.customer.name : '',
      billType: d.billType || null,
      gstin: d.gstin || '',
      items: Array.isArray(d.items) ? d.items.slice(0, 15).map((it) => ({ name: it.name, qty: it.qty, unit: it.unit, rate: it.rate })) : [],
      continuousEntry: Boolean(d.continuousEntry)
    }
  }
  if (context.lastCustomer) out.lastCustomer = context.lastCustomer
  if (Array.isArray(context.recentTurns) && context.recentTurns.length) {
    out.recentTurns = context.recentTurns.slice(-8).map((t) => ({ role: t.role, text: String(t.text || '').slice(0, 180) }))
  }
  if (Array.isArray(context.customersDetail) && context.customersDetail.length) {
    out.customers = context.customersDetail.slice(0, 35)
  } else if (Array.isArray(context.knownCustomers) && context.knownCustomers.length) {
    out.knownCustomers = context.knownCustomers.slice(0, 30)
  }
  if (Array.isArray(context.stockSummary) && context.stockSummary.length) {
    out.stockSummary = context.stockSummary.slice(0, 35)
  }
  if (Array.isArray(context.recentInvoices) && context.recentInvoices.length) {
    out.recentInvoices = context.recentInvoices.slice(0, 12)
  }
  if (Array.isArray(context.vehicles) && context.vehicles.length) {
    out.vehicles = context.vehicles.slice(0, 15)
  }
  if (context.editingInvoice) {
    out.editingInvoice = context.editingInvoice
  }
  return out
}

export async function aiUnderstand(text, domain, apiBase = '', context = {}) {
  if (!isOnline()) return null
  const ctxPayload = compactContext(context)

  // 1. Server proxy endpoint (per-device token auth, 1x refresh on 401)
  if (apiBase) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
      const timer = ctrl ? setTimeout(() => ctrl.abort(), 12000) : null
      try {
        const headers = await getBillingAuthHeaders(apiBase)
        const res = await fetch(apiBase + '/api/billing/voice', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            text,
            domain: domain && domain.label ? domain.label : 'Sariya & Cement trading',
            context: ctxPayload
          }),
          ...(ctrl ? { signal: ctrl.signal } : {})
        })
        if (timer) clearTimeout(timer)
        if (res.status === 401 && attempt === 0) {
          await clearDeviceToken()
          continue
        }
        if (res.status === 429) {
          console.log('[VOICE_PROXY] Daily cap reached, falling back to local NLU')
          break
        }
        if (res.ok) {
          const data = await res.json()
          if (data && data.success && data.parsed) return data.parsed
        }
        break
      } catch (e) {
        if (timer) clearTimeout(timer)
        console.log('[VOICE_PROXY] Backend proxy failed, using local NLU', e && e.message ? e.message : e)
        break
      }
    }
  }
  return null
}

// Convert AI's structured output into the shape consumed by conversation/VoiceModal.
export function aiToParsed(data) {
  if (!data || !data.intent) return null
  const spokenReply = String(data.reply || '').trim()

  if (data.intent === 'create_bill') {
    const customer = (data.customer && data.customer.name) ? { name: data.customer.name, mobile: data.customer.mobile || '' } : { name: '' }
    const items = (data.items || []).map((it) => ({ name: it.name, qty: Number(it.qty) || 0, unit: it.unit || 'bag', rate: Number(it.rate) || 0, hsn: '' }))
    const missing = []
    if (!customer.name) missing.push('customer ka naam')
    if (!items.length) missing.push('item')
    else {
      if (items.some((i) => !i.qty)) missing.push('quantity')
      if (items.some((i) => !i.rate)) missing.push('har item ka rate')
    }
    return { intent: 'create_bill', customer, items, missing, billType: data.billType || null, customerGstin: data.gstin || '', transport: data.transport || {}, spokenReply }
  }
  if (data.intent === 'add_item') {
    return {
      intent: 'add_item',
      items: (data.items || []).map((it) => ({ name: it.name, qty: Number(it.qty) || 0, unit: it.unit || 'bag', rate: Number(it.rate) || 0, hsn: '' })),
      spokenReply
    }
  }
  if (data.intent === 'update_draft') {
    const items = Array.isArray(data.items)
      ? data.items.filter((it) => it && it.name).map((it) => ({
          name: it.name,
          qty: Number(it.qty) || 0,
          unit: it.unit || 'bag',
          rate: Number(it.rate) || 0,
          hsn: ''
        }))
      : []
    return {
      intent: 'update_draft',
      customer: (data.customer && data.customer.name) ? { name: data.customer.name } : null,
      ...(items.length ? { items } : {}),
      rate: Number(data.rate) || 0,
      qty: Number(data.qty) || 0,
      billType: data.billType || null,
      gstin: data.gstin || '',
      date: data.date || '',
      removeItem: data.removeItem || '',
      transport: data.transport || null,
      spokenReply
    }
  }
  if (data.intent === 'confirm_action' || data.intent === 'cancel_action' || data.intent === 'undo_item') {
    return { intent: data.intent, spokenReply }
  }
  if (data.intent === 'greeting' || data.intent === 'help' || data.intent === 'business_qa' || data.intent === 'chat') {
    return {
      intent: data.intent,
      reply: String(data.reply || data.message || '').trim()
    }
  }
  if (data.intent === 'summary_query') {
    return { intent: 'summary_query', spokenReply }
  }
  if (data.intent === 'sales_summary') {
    return { intent: 'sales_summary', scope: data.scope === 'all' ? 'all' : data.scope === 'month' ? 'month' : 'today', spokenReply }
  }
  if (data.intent === 'gst_report') {
    return { intent: 'gst_report', scope: data.scope || 'month', spokenReply }
  }
  if (data.intent === 'stock_entry') {
    return {
      intent: 'stock_entry',
      operation: data.operation || 'add',
      items: (data.items || []).map((it) => ({ name: it.name, qty: Number(it.qty) || 0, unit: it.unit || 'bag' })),
      vehicleNo: (data.vehicle && data.vehicle.number) || (data.transport && data.transport.vehicleNo) || '',
      spokenReply
    }
  }
  if (data.intent === 'stock_query') {
    return {
      intent: 'stock_query',
      operation: data.operation === 'query_category' ? 'query_category' : 'query',
      category: data.category || null,
      combineTotal: Boolean(data.combineTotal),
      items: (data.items || []).filter((it) => it && it.name).map((it) => ({ name: it.name })),
      spokenReply
    }
  }
  if (data.intent === 'stock_ledger_query') {
    return {
      intent: 'stock_ledger_query',
      scope: data.scope || 'inward',
      category: data.category || null,
      vehicleNo: (data.vehicle && data.vehicle.number) || '',
      itemName: (data.items && data.items[0] && data.items[0].name) || data.product || '',
      spokenReply
    }
  }
  if (data.intent === 'query_outstanding' || data.intent === 'party_details' || data.intent === 'khata_query' || data.intent === 'last_payment_query' || data.intent === 'total_paid_query') {
    return {
      intent: data.intent,
      customerName: (data.customer && data.customer.name) || data.customerName || '',
      spokenReply
    }
  }
  if (data.intent === 'payment') {
    return {
      intent: 'payment',
      customerName: (data.customer && data.customer.name) || data.customerName || '',
      amount: Number(data.amount) || 0,
      method: data.method || 'Cash',
      invoiceNo: String(data.invoiceNo || '').trim(),
      fullSettlement: Boolean(data.fullSettlement),
      spokenReply
    }
  }
  if (data.intent === 'upi_qr') {
    return {
      intent: 'upi_qr',
      customerName: (data.customer && data.customer.name) || data.customerName || '',
      amount: Number(data.amount) || 0,
      spokenReply
    }
  }
  if (data.intent === 'add_customer') {
    return {
      intent: 'add_customer',
      customer: {
        name: (data.customer && data.customer.name) || data.customerName || '',
        mobile: (data.customer && data.customer.mobile) || '',
        gstin: (data.customer && data.customer.gstin) || data.gstin || '',
        address: (data.customer && data.customer.address) || ''
      },
      spokenReply
    }
  }
  if (data.intent === 'switch_company') {
    return {
      intent: 'switch_company',
      companyName: String(data.companyName || data.label || '').trim(),
      spokenReply
    }
  }
  if (data.intent === 'navigate' && data.route) {
    return { intent: 'navigate', route: String(data.route), label: String(data.label || 'Screen'), spokenReply }
  }
  if (data.intent === 'view_invoice' || data.intent === 'share_invoice' || data.intent === 'edit_invoice' || data.intent === 'open_invoice' || data.intent === 'edit_bill') {
    const mappedIntent = (data.intent === 'edit_invoice' || data.intent === 'edit_bill' || data.intent === 'open_invoice') ? 'edit_invoice' : data.intent
    const items = Array.isArray(data.items)
      ? data.items.filter((it) => it && it.name).map((it) => ({
          name: it.name,
          qty: Number(it.qty) || 0,
          rate: Number(it.rate) || 0
        }))
      : []
    return {
      intent: mappedIntent,
      invoiceNo: String(data.invoiceNo || '').trim(),
      customerName: (data.customer && data.customer.name) || data.customerName || '',
      targetAmount: Number(data.targetAmount) || 0,
      rate: Number(data.rate) || 0,
      qty: Number(data.qty) || 0,
      ...(items.length ? { items } : {}),
      billType: data.billType || null,
      date: data.date ? String(data.date).trim() : '',
      discount: Number(data.discount) || 0,
      transport: data.transport || null,
      spokenReply
    }
  }
  if (data.intent === 'filter_invoices') {
    return {
      intent: 'filter_invoices',
      filter: data.filter || 'all',
      customerName: (data.customer && data.customer.name) || data.customerName || '',
      spokenReply
    }
  }
  if (data.intent === 'order') {
    const om = []
    if (!data.customer || !data.customer.name) om.push('customer ka naam')
    if (!data.orderValue) om.push('kitne ka order')
    if (!data.orderProduct) om.push('kaunsa maal')
    if (!data.orderRate) om.push('rate')
    if (!data.orderDates) om.push('date')
    if (!data.orderVehicles || !data.orderVehicles.length) om.push('gaadiyon ke numbers')
    return {
      intent: 'order',
      customer: data.customer ? { name: data.customer.name, mobile: data.customer.mobile || '' } : { name: '' },
      missing: om,
      orderValue: data.orderValue || 0,
      orderDates: data.orderDates || '',
      orderVehicles: data.orderVehicles || [],
      orderVehicleCount: data.orderVehicleCount || (data.orderVehicles ? data.orderVehicles.length : 0),
      orderTripsPerDay: data.orderTripsPerDay || 1,
      orderProduct: data.orderProduct || '',
      orderRate: data.orderRate || 0,
      orderUnit: data.orderUnit || 'kg',
      orderCapacity: data.orderCapacity || 0,
      spokenReply
    }
  }
  if (data.intent === 'order_query' || data.intent === 'vehicle_query') {
    return { intent: data.intent, spokenReply }
  }
  if (data.intent === 'vehicle_add') {
    return { intent: 'vehicle_add', vehicle: data.vehicle || { number: '', type: '', capacity: 0, unit: 'kg' }, spokenReply }
  }
  if (data.intent === 'batch_invoices') {
    return {
      intent: 'batch_invoices',
      parties: Array.isArray(data.parties) ? data.parties : [],
      targetAmount: Number(data.targetAmount) || 500000,
      billType: data.billType === 'kaccha' ? 'kaccha' : 'gst',
      startDate: data.startDate || '',
      endDate: data.endDate || '',
      vehicleCount: Number(data.vehicleCount) || 0,
      vehicleNos: Array.isArray(data.vehicleNos) ? data.vehicleNos : [],
      invoiceCount: Number(data.invoiceCount) || 0,
      product: data.product || '',
      rate: Number(data.rate) || 0,
      unit: data.unit || '',
      spokenReply
    }
  }
  if (data.intent === 'delete_invoice') {
    return {
      intent: 'delete_invoice',
      invoiceNo: String(data.invoiceNo || '').padStart(4, '0'),
      rawNo: String(data.invoiceNo || ''),
      ...(data.billType ? { billType: data.billType } : {}),
      spokenReply
    }
  }
  if (data.intent === 'clarify' && (data.message || data.reply)) {
    return { intent: 'clarify', message: String(data.message || data.reply) }
  }
  return null
}
