// Deterministic, zero-hallucination Live-DB Query Engine for GARUDA Assistant
// Pure JS module (zero browser deps — unit-testable with node --test)
import { formatINR, formatDinTareekh, todayIso } from './format.js'
import { getCompanyBankAccounts, isCementCategory, isSteelCategory } from './calc.js'
import { getIndustryPack } from '../config/industryPacks.js'

const STOP_WORDS = new Set([
  'ka', 'ke', 'ki', 'ko', 'se', 'me', 'mein', 'hai', 'hain', 'ho', 'hua', 'huaa', 'gaya', 'gaye',
  'kitna', 'kitne', 'kitni', 'kya', 'kaise', 'batao', 'bata', 'do', 'de', 'diya', 'di', 'bhai',
  'ji', 'aaj', 'abhi', 'total', 'all', 'sab', 'sabhi', 'show', 'give', 'tell', 'please', 'pls',
  'plz', 'the', 'is', 'of', 'for', 'and', 'or', 'to', 'in', 'my', 'mera', 'meri', 'mere', 'apna',
  'hisab', 'hisaab', 'bill', 'bills', 'invoice', 'invoices', 'ledger', 'khata', 'due', 'baki',
  'baaki', 'balance', 'pending', 'paid', 'payment', 'commission', 'comm', 'agent', 'party',
  'stock', 'bacha', 'bache', 'kitne', 'bank', 'details', 'detail', 'account', 'acc', 'upi',
  'ifsc', 'gst', 'tax', 'mahine', 'month', 'monthly', 'summary', 'report', 'sale', 'sales', 'bikri'
])

function normalize(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function extractTokens(query) {
  return normalize(query)
    .split(' ')
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w))
}

const GENERIC_ENTITY_WORDS = new Set([
  'steel', 'steels', 'cement', 'tmt', 'sariya', 'iron', 'loha', 'metal', 'metals',
  'traders', 'trader', 'trading', 'infra', 'enterprises', 'enterprise', 'hardware',
  'store', 'stores', 'company', 'co', 'pvt', 'ltd', 'llp', 'agency', 'agencies',
  'house', 'mart', 'depot', 'supplier', 'suppliers', 'brothers', 'bros', 'and', 'shree', 'sri'
])

export function scoreNameMatch(entityName, rawQuery, queryTokens) {
  const nameNorm = normalize(entityName)
  if (!nameNorm) return 0
  const qNorm = normalize(rawQuery)
  if (qNorm.includes(nameNorm) && nameNorm.length >= 3) return 100 + nameNorm.length
  const nameTokens = nameNorm.split(' ').filter((w) => w.length >= 2)
  let score = 0
  let specificMatches = 0
  for (const qt of queryTokens) {
    for (const nt of nameTokens) {
      let matched = 0
      if (qt === nt) {
        matched = 30
      } else if (nt.startsWith(qt) || qt.startsWith(nt)) {
        if (Math.min(qt.length, nt.length) >= 3) matched = 20
      } else if (qt.length >= 4 && nt.includes(qt)) {
        matched = 12
      } else if (nt.length >= 4 && qt.includes(nt)) {
        matched = 12
      }
      if (matched > 0) {
        if (!GENERIC_ENTITY_WORDS.has(qt) && !GENERIC_ENTITY_WORDS.has(nt)) {
          specificMatches += 1
          score += matched
        } else {
          score += Math.round(matched * 0.4)
        }
      }
    }
  }
  // Never match a party/agent solely on generic material/business words like "steel" or "traders"
  if (specificMatches === 0) return 0
  return score
}

function findBestEntityMatch(list, rawQuery, queryTokens) {
  let best = null
  let bestScore = 0
  for (const item of list || []) {
    const s = scoreNameMatch(item.name, rawQuery, queryTokens)
    if (s > bestScore) {
      bestScore = s
      best = item
    }
  }
  return bestScore >= 20 ? { item: best, score: bestScore } : null
}

function getPartyStats(party, invoices = [], payments = []) {
  const pInvoices = invoices.filter((inv) => inv.partyId === party.id && inv.status !== 'cancelled')
  const opening = Number(party.openingBalance) || 0
  const billed = pInvoices.reduce((s, inv) => s + (Number(inv.grandTotal) || 0), 0)
  const invPaid = pInvoices.reduce((s, inv) => s + (Number(inv.paidAmount) || 0), 0)
  const extraPaid = payments
    .filter((pay) => pay.partyId === party.id && !pay.invoiceId)
    .reduce((s, pay) => s + (Number(pay.amount) || 0), 0)
  const paid = invPaid + extraPaid
  const due = opening + billed - paid
  const gstCount = pInvoices.filter((inv) => inv.billType === 'gst').length
  const kacchaCount = pInvoices.filter((inv) => inv.billType !== 'gst').length
  return { pInvoices, opening, billed, paid, due, gstCount, kacchaCount }
}

function checkAppGuide(q) {
  if (/(pakka|gst bill).*kaise|kaise.*(pakka|gst bill)|bill.*kaise banaye|naya bill/.test(q)) {
    return (
      `Pakka GST bill banane ka tareeka:\n` +
      `1. Bottom nav mein **Bill** tab kholein.\n` +
      `2. Upar **Pakka GST** select karein.\n` +
      `3. Party chunein (ya **+ New Party** se turant add karein). GSTIN, Address, Place of Delivery aur Delivery Date apne aap fill/edit ho jayenge.\n` +
      `4. Items add karein (Steel 18%, Cement 28%, ya 0% GST bhi chalega).\n` +
      `5. Bank account chunein aur **Save Bill** dabakar WhatsApp ya A4 PDF print karein.`
    )
  }
  if (/(bank).*kaise|add bank|naya bank|bank account.*add/.test(q)) {
    return (
      `Bank account add karne ka tareeka:\n` +
      `1. Upar right side **Settings (⚙️)** icon kholein.\n` +
      `2. Company card par **Edit (✏️)** dabayein.\n` +
      `3. **+ Add Bank** dabakar Holder, Bank Name, Branch, Account No, IFSC aur UPI ID bharein.\n` +
      `4. Chahein to **Default** set karein — jitne chahein bank accounts add kar sakte hain.`
    )
  }
  if (/(zero.?gap|re.?sequence|bill.*delete|delete.*bill)/.test(q)) {
    return (
      `Zero-Gap Bill Delete / Re-sequence:\n` +
      `1. **Settings (⚙️)** → **Series & Zero-Gap Delete Tool** mein jayein.\n` +
      `2. **Kaccha** ya **Pakka GST** series chunein.\n` +
      `3. Trash icon dabane par bill delete hoga, stock restore hoga, aur baaki bills ke invoice numbers automatically re-sequence ho jayenge.`
    )
  }
  if (/(pdf|statement).*kaise|date.?range|bulk bill/.test(q)) {
    return (
      `Date-Range Party / Company PDF Statement:\n` +
      `1. **Khata** tab → **Daybook** (ya **Parties** tab par kisi party ke **Statement** button) par click karein.\n` +
      `2. Party (ya All Parties), **From Date – To Date** aur chahein to **Full Tax Invoices include karein** toggle on karein.\n` +
      `3. **Print / PDF** ya **Share / Save** dabakar WhatsApp ya phone mein save karein.`
    )
  }
  if (/(backup|restore|json).*kaise|data safe/.test(q)) {
    return (
      `Data Backup & Restore:\n` +
      `1. **Settings (⚙️)** → **Data Safety & CA Export** mein jayein.\n` +
      `2. **Export JSON** dabakar full backup save karein.\n` +
      `3. **Restore JSON** se purana backup wapas la sakte hain. GSTR-1 CSV bhi wahin se download hota hai.`
    )
  }
  if (/(api key|ai connection|key.*kaise|garuda.*setup)/.test(q)) {
    return (
      `Apni API key connect karne ka tareeka:\n` +
      `1. **Settings (⚙️)** → **AI Connection** section mein jayein.\n` +
      `2. Apni API key paste karein (optional: Endpoint / Model override).\n` +
      `3. **Save Connection** dabayein. Key sirf aapke phone ke local storage mein rehti hai, kahin share nahi hoti.`
    )
  }
  return null
}

function checkConversationalAndFaq(q, activeCompany) {
  const companyLabel = activeCompany?.shortName || activeCompany?.name || 'your company'

  // Warm, natural Hinglish greetings & small talk (zero robotic API nag!)
  if (/^(hi+|hey+|hello+|hlo|yo|namaste|namaskar|pranam|ram ram|jai shri ram|salam|assalam|good morning|good afternoon|good evening|gm|ge|sup)(\s+(bro|bhai|garuda|boss|yaar|ji|sir))?$/.test(q)) {
    return {
      intent: 'greeting',
      reply:
        `Namaste bhai! Mai **GARUDA** hoon (${companyLabel}) — bilkul ready!\n\n` +
        `Seedha pooch lo, turant bata dunga:\n` +
        `• *"Aaj ki sale"* ya *"Total baki"*\n` +
        `• *"Party naam ke bills"* / *"Party ka hisab"*\n` +
        `• *"Agent ka commission kitna hua"*\n` +
        `• *"Bank details do"* / *"Is mahine ka GST"*\n` +
        `• *"Sariya / Cement stock"*`
    }
  }
  if (/(kaise ho|kya haal|kaisa hai|sab theek|how are you)/.test(q)) {
    return {
      intent: 'small_talk',
      reply: `Ekdum mast hoon bhai! Tumhara poora hisab, stock aur billing ready hai. Bolo aaj kya check karna hai?`
    }
  }
  if (/^(thanks|thank you|thx|shukriya|dhanyawad|bahut badhiya|badiya|nice|great|awesome|super)(\s+(bro|bhai|garuda|ji))?$/.test(q)) {
    return {
      intent: 'thanks',
      reply: `Hamesha ready hoon bhai! Aur kuch dekhna ho — bill, party baki, commission ya GST — to seedha bol dena.`
    }
  }
  if (/^(ok|okay|theek|thik|thik hai|theek hai|acha|accha|done|hmm|hm|haan|hn)(\s+(bro|bhai))?$/.test(q)) {
    return {
      intent: 'ack',
      reply: `Theek hai bhai! Jab bhi hisab, bill ya stock check karna ho, mai yahin hoon.`
    }
  }
  if (/(kya kar sakte|help|tum kon ho|kaun ho|who are you|what can you do|guide)/.test(q)) {
    return {
      intent: 'help',
      reply:
        `Mai **GARUDA** hoon — is app ka live billing & khata assistant. Bina internet ke bhi:\n` +
        `• Kisi bhi **party ke bills, paid aur baki**\n` +
        `• Kisi bhi **agent ka commission** (steel/cement alag-alag)\n` +
        `• **Bank details & UPI**, **GST summary**, **today sale**, **stock**\n` +
        `• App guide: Pakka GST bill, Date-Range PDF, Zero-Gap Delete, Backup/Restore\n\n` +
        `Aur photo/PDF upload se bill ya party auto-fill karna ho to paper/card attach karke bhej do!`
    }
  }

  // Common offline Indian GST & Steel/Cement Trade FAQs
  if (/(igst.*cgst|cgst.*igst|igst.*kab|cgst.*kab|inter.?state|intra.?state)/.test(q)) {
    return {
      intent: 'gst_faq',
      reply:
        `• **Same State (Intra-state)**: **CGST + SGST** half-half lagta hai (jaise 18% = 9% CGST + 9% SGST).\n` +
        `• **Alag State (Inter-state)**: **IGST** seedha poora lagta hai (jaise 18% IGST).\n` +
        `Quick Bill mein **GSTIN ke pehle 2 digit** se state automatically detect ho jaata hai.`
    }
  }
  if (/(hsn|gst rate).*(sariya|steel|tmt|cement)|(sariya|steel|tmt|cement).*(hsn|gst rate)/.test(q)) {
    return {
      intent: 'gst_faq',
      reply:
        `Common Steel & Cement HSN / GST rates:\n` +
        `• **Sariya / TMT Bar**: HSN \`72142090\` — **18% GST**\n` +
        `• **Cement**: HSN \`25232930\` — **28% GST**\n` +
        `*(Kisi specific item par alag rate ho to Quick Bill mein manual change kar sakte ho — 0%, 5%, 12%, 18%, 28%.)*`
    }
  }
  if (/(e.?way|eway).*(limit|kab|kitna|bill)/.test(q)) {
    return {
      intent: 'gst_faq',
      reply:
        `Usually **₹50,000 se upar** ke goods movement par **E-Way Bill** zaroori hota hai (kuch states mein intra-state limit alag ho sakti hai — apne CA se confirm rakhein). Pakka GST bill banate waqt optional **E-Way Bill No.** field mein number daal sakte ho.`
    }
  }
  return null
}

function isActionCreationIntent(q) {
  if (/(kaise|how\s+to|guide|tutorial|tareeka)/.test(q)) return false
  const isBillDraft =
    /\b(bill|invoice|estimate|parchi|slip|quotation)\b/.test(q) &&
    /\b(bana|banao|banado|create|draft|make|generate|kaat|kat|nikal)\b/.test(q)
  const isPartyCreate =
    /\b(party|client|customer)\b/.test(q) &&
    /\b(add|nayi|naye|new|create|save|register|jodo|banao|bana)\b/.test(q)
  const isPartyEdit =
    /\b(party|client|customer)\b/.test(q) &&
    /\b(edit|update|change|badlo|modify)\b/.test(q)
  const isPaymentRec =
    /\b(payment|paid|recieved|received|mila|aaya|aya|vasool|jama)\b/.test(q) &&
    /\d+/.test(q) &&
    !/\b(kitna|kitne|history|list|total|summary)\b/.test(q)
  const isStockUpdate =
    /\b(stock)\b/.test(q) &&
    /\b(update|set|change|badlo|kar|karo|add|minus)\b/.test(q) &&
    /\d+/.test(q)
  const isCommPaid =
    /\b(commission|comm|dalali)\b/.test(q) &&
    /\b(paid|pay|clear|mark|settle|chukta)\b/.test(q) &&
    !/\b(kitna|kitne|pending|summary|batao)\b/.test(q)
  const isInvoiceRevoke =
    /\b(bill|invoice)\b/.test(q) &&
    /\b(cancel|revoke|radd|void|restore)\b/.test(q)
  const isInvoiceDelete =
    /\b(bill|invoice)\b/.test(q) &&
    /\b(delete|remove|hatao|hatado)\b/.test(q)
  return (
    isBillDraft ||
    isPartyCreate ||
    isPartyEdit ||
    isPaymentRec ||
    isStockUpdate ||
    isCommPaid ||
    isInvoiceRevoke ||
    isInvoiceDelete
  )
}

/**
 * Valid unified action types for both Offline Draft Parser and Online AI.
 * Agent = Draft Boss, Owner = Final Lock (NEVER auto-executes DB mutations).
 */
export const GARUDA_ACTION_TYPES = [
  'load_quick_bill',
  'add_new_party',
  'edit_party',
  'record_payment',
  'update_stock',
  'mark_commission_paid',
  'revoke_invoice',
  'delete_invoice'
]

function extractMobile(raw) {
  const m = String(raw || '').match(/\b([6-9]\d{9})\b/)
  return m ? m[1] : ''
}

function extractGstin(raw) {
  const m = String(raw || '').toUpperCase().match(/\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/)
  return m ? m[1] : ''
}

function findInvoiceInQuery(rawQuery, invoices = []) {
  const qUpper = String(rawQuery || '').toUpperCase()
  const sorted = [...invoices].sort((a, b) => String(b.invoiceNo || '').length - String(a.invoiceNo || '').length)
  for (const inv of sorted) {
    const no = String(inv.invoiceNo || '').trim().toUpperCase()
    if (no && qUpper.includes(no)) return inv
  }
  const tokenMatch = qUpper.match(/\b([A-Z0-9]+\/\d{2}-\d{2}\/\d+|K-\d+)\b/)
  if (tokenMatch) {
    const targetNo = tokenMatch[1]
    return invoices.find((inv) => String(inv.invoiceNo || '').toUpperCase() === targetNo) || { id: '', invoiceNo: targetNo }
  }
  return null
}

/**
 * Deterministic Offline Action Draft Parser.
 * Converts clear Hinglish commands into structured draft actions for Owner confirmation.
 * Returns { reply: string, action: object } or null if no clear action matches.
 */
export function parseOfflineActionDraft(rawQuery, dbState = {}) {
  const raw = String(rawQuery || '').trim()
  if (!raw) return null
  const q = normalize(raw)
  if (/(kaise|how\s+to|guide|tutorial|tareeka)/.test(q)) return null

  const {
    invoices = [],
    parties = [],
    agents = [],
    commissionEntries = [],
    products = []
  } = dbState
  const tokens = extractTokens(raw)

  // 1) REVOKE / CANCEL / RESTORE INVOICE
  if (/\b(bill|invoice)\b/.test(q) && /\b(cancel|revoke|radd|void|restore)\b/.test(q)) {
    const inv = findInvoiceInQuery(raw, invoices)
    if (!inv) return null
    const wantRestore = /\brestore\b/.test(q)
    return {
      reply: wantRestore
        ? `Offline draft ready: **${inv.invoiceNo}** ko Restore karne ke liye neeche Confirm karein.`
        : `Offline draft ready: **${inv.invoiceNo}** ko Cancel/Revoke karne ke liye neeche Confirm karein.`,
      action: {
        type: 'revoke_invoice',
        invoiceId: inv.id || '',
        invoiceNo: inv.invoiceNo || '',
        mode: wantRestore ? 'restore' : 'revoke',
        reason: ''
      }
    }
  }

  // 2) DELETE INVOICE
  if (/\b(bill|invoice)\b/.test(q) && /\b(delete|remove|hatao|hatado)\b/.test(q)) {
    const inv = findInvoiceInQuery(raw, invoices)
    if (!inv) return null
    return {
      reply: `Offline draft ready: **${inv.invoiceNo}** delete karne ke liye Owner confirmation zaroori hai.`,
      action: {
        type: 'delete_invoice',
        invoiceId: inv.id || '',
        invoiceNo: inv.invoiceNo || '',
        allowPakkaOverride: inv.billType === 'gst'
      }
    }
  }

  // 3) MARK COMMISSION PAID
  if (/\b(commission|comm|dalali)\b/.test(q) && /\b(paid|pay|clear|mark|settle|chukta)\b/.test(q) && !/\b(kitna|kitne|pending|summary|batao)\b/.test(q)) {
    const inv = findInvoiceInQuery(raw, invoices)
    const agMatch = findBestEntityMatch(agents, raw, tokens)
    let entry = null
    if (inv?.id) {
      entry = commissionEntries.find((c) => c.invoiceId === inv.id && c.status !== 'paid' && c.status !== 'cancelled') || null
    }
    if (!entry && agMatch) {
      entry = commissionEntries.find((c) => c.agentId === agMatch.item.id && c.status !== 'paid' && c.status !== 'cancelled') || null
    }
    if (!entry && !agMatch && !inv) return null
    return {
      reply: `Offline draft ready: Commission entry ko **Paid** mark karne se pehle review & confirm karein.`,
      action: {
        type: 'mark_commission_paid',
        entryId: entry?.id || '',
        agentId: entry?.agentId || agMatch?.item?.id || '',
        agentName: entry?.agentName || agMatch?.item?.name || '',
        invoiceNo: entry?.invoiceNo || inv?.invoiceNo || '',
        amount: Number(entry?.totalComm) || 0,
        status: 'paid'
      }
    }
  }

  // 4) RECORD PAYMENT
  if (/\b(payment|paid|received|recieved|mila|aaya|aya|vasool|jama)\b/.test(q) && /\d+/.test(raw) && !/\b(kitna|kitne|history|list|total|summary)\b/.test(q)) {
    const amtMatch = raw.replace(/,/g, '').match(/(?:rs\.?|₹)?\s*(\d+(?:\.\d{1,2})?)/i)
    const amount = amtMatch ? Number(amtMatch[1]) : 0
    if (amount <= 0) return null
    const partyMatch = findBestEntityMatch(parties, raw, tokens)
    const inv = findInvoiceInQuery(raw, invoices)
    const mode = /\bupi\b/.test(q)
      ? 'UPI'
      : /\bbank|neft|rtgs|imps\b/.test(q)
        ? 'Bank'
        : /\bcheque|check\b/.test(q)
          ? 'Cheque'
          : 'Cash'
    const resolvedParty = partyMatch?.item || (inv?.partyId ? parties.find((p) => p.id === inv.partyId) : null)
    return {
      reply: `Offline draft ready: **₹${amount.toLocaleString('en-IN')}** payment (${mode}) record karne ke liye confirm karein.`,
      action: {
        type: 'record_payment',
        partyId: resolvedParty?.id || '',
        partyName: resolvedParty?.name || inv?.partyName || '',
        invoiceId: inv?.id || '',
        invoiceNo: inv?.invoiceNo || '',
        amount,
        mode,
        note: ''
      }
    }
  }

  // 5) UPDATE STOCK
  if (/\b(stock)\b/.test(q) && /\b(update|set|change|badlo|kar|karo|add|minus)\b/.test(q) && /\d+/.test(raw)) {
    const qtyMatch = raw.replace(/,/g, '').match(/(\d+(?:\.\d{1,3})?)\s*(mt|ton|kg|bags?|quintal|qtl|pcs)?/i)
    const qty = qtyMatch ? Number(qtyMatch[1]) : 0
    if (qty < 0) return null
    const unit = (qtyMatch?.[2] || '').toLowerCase().replace(/s$/, '')
    let matchedProd = null
    let bestScore = 0
    for (const p of products) {
      const s = scoreNameMatch(`${p.brand} ${p.variant} ${p.category}`, raw, tokens)
      if (s > bestScore) {
        bestScore = s
        matchedProd = p
      }
    }
    if (!matchedProd && tokens.length > 0) {
      matchedProd = products.find((p) =>
        tokens.some((t) => !['stock', 'update', 'set', 'add', 'minus', 'change'].includes(t) && normalize(`${p.brand} ${p.variant}`).includes(t))
      ) || null
    }
    if (!matchedProd) return null
    const isAdd = /\b(add|badhao|plus|jodo)\b/.test(q)
    const isSub = /\b(minus|ghatao|kam)\b/.test(q)
    const currentStock = Number(matchedProd.stockQty) || 0
    const newStockQty = isAdd
      ? Math.max(0, currentStock + qty)
      : isSub
        ? Math.max(0, currentStock - qty)
        : qty
    return {
      reply: `Offline draft ready: **${matchedProd.brand} ${matchedProd.variant}** stock update (${currentStock} → ${newStockQty} ${unit || matchedProd.unit}). Confirm karein.`,
      action: {
        type: 'update_stock',
        productId: matchedProd.id,
        productName: `${matchedProd.brand} ${matchedProd.variant}`.trim(),
        currentStock,
        newStockQty,
        unit: unit || matchedProd.stockUnit || matchedProd.unit || 'kg'
      }
    }
  }

  // 6) EDIT PARTY
  if (/\b(party|client|customer)\b/.test(q) && /\b(edit|update|change|badlo|modify)\b/.test(q)) {
    const partyMatch = findBestEntityMatch(parties, raw, tokens)
    if (!partyMatch) return null
    const p = partyMatch.item
    const mobile = extractMobile(raw) || p.mobile || ''
    const gstin = extractGstin(raw) || p.gstin || ''
    const addrMatch = raw.match(/(?:address|addr|pata)\s*[:\-]?\s*(.+?)(?=\s+(?:mobile|phone|gstin|gst)\b|$)/i)
    const address = addrMatch ? addrMatch[1].trim() : p.address || ''
    return {
      reply: `Offline draft ready: **${p.name}** ki details update karne ke liye review & confirm karein.`,
      action: {
        type: 'edit_party',
        partyId: p.id,
        name: p.name,
        mobile,
        gstin,
        address,
        before: { name: p.name, mobile: p.mobile || '', gstin: p.gstin || '', address: p.address || '' }
      }
    }
  }

  // 7) ADD NEW PARTY
  if (/\b(party|client|customer)\b/.test(q) && /\b(add|nayi|naye|new|create|save|register|jodo|banao|bana)\b/.test(q)) {
    const mobile = extractMobile(raw)
    const gstin = extractGstin(raw)
    const addrMatch = raw.match(/(?:address|addr|pata)\s*[:\-]?\s*(.+?)(?=\s+(?:mobile|phone|gstin|gst)\b|$)/i)
    const address = addrMatch ? addrMatch[1].trim() : ''

    let cleaned = raw
      .replace(/\b(nayi|naye|new|add|create|save|register|jodo|banao|bana|karo|kar|do|party|client|customer)\b/gi, ' ')
      .replace(/(?:mobile|phone|mob|no\.?)\s*[:\-]?\s*[6-9]\d{9}/gi, ' ')
      .replace(/(?:gstin|gst)\s*[:\-]?\s*[A-Z0-9]{15}/gi, ' ')
      .replace(/(?:address|addr|pata)\s*[:\-]?\s*.+$/gi, ' ')
    if (mobile) cleaned = cleaned.replace(mobile, ' ')
    if (gstin) cleaned = cleaned.replace(new RegExp(gstin, 'i'), ' ')
    const name = cleaned.replace(/[,:;|]+/g, ' ').replace(/\s+/g, ' ').trim()

    return {
      reply: `Offline draft ready: Nayi party add karne ke liye fields check karke **Owner Confirm & Execute** dabayein.`,
      action: {
        type: 'add_new_party',
        name,
        mobile,
        gstin,
        address
      }
    }
  }

  // 8) LOAD QUICK BILL
  if (/\b(bill|invoice|estimate|parchi|slip|quotation)\b/.test(q) && /\b(bana|banao|banado|create|draft|make|generate|kaat|kat|nikal)\b/.test(q)) {
    const billType = /\b(kaccha|kachcha|kacha|estimate|parchi|quotation|non.?gst)\b/.test(q) ? 'kaccha' : 'gst'
    const qtyUnitMatch = raw.replace(/,/g, '').match(/(\d+(?:\.\d{1,3})?)\s*(mt|ton|tons|kg|bags?|quintal|qtl|pcs|truck)\b/i)
    const qty = qtyUnitMatch ? Number(qtyUnitMatch[1]) : 1
    const rawUnit = (qtyUnitMatch?.[2] || '').toLowerCase()
    const unit = rawUnit.startsWith('bag')
      ? 'bag'
      : rawUnit.startsWith('ton') || rawUnit === 'mt'
        ? 'MT'
        : rawUnit === 'qtl' || rawUnit === 'quintal'
          ? 'quintal'
          : rawUnit || (/\bcement\b/.test(q) ? 'bag' : 'MT')

    const rateMatch = raw.replace(/,/g, '').match(/(?:@|rate|rs\.?|₹)\s*(\d+(?:\.\d{1,2})?)/i)
    const rate = rateMatch ? Number(rateMatch[1]) : 0

    const isCem = /\bcement\b/.test(q)
    const sizeMatch = raw.match(/\b(8|10|12|16|20|25|28|32)\s*mm\b/i)
    const itemName = isCem
      ? 'Cement'
      : sizeMatch
        ? `Sariya ${sizeMatch[1]}mm`
        : /\bsariya|tmt|steel|loha\b/.test(q)
          ? 'Sariya / TMT'
          : 'Item'

    const partyMatch = findBestEntityMatch(parties, raw, tokens)
    let partyName = partyMatch?.item?.name || ''
    if (!partyName) {
      const koMatch = raw.match(/^(.+?)\s+(?:ko|ke\s+liye|for)\s+/i)
      if (koMatch) partyName = koMatch[1].replace(/\b(ka|ke|ki)\b$/i, '').trim()
    }

    return {
      reply: `Offline draft ready: **${billType === 'gst' ? 'Pakka GST' : 'Kaccha'}** bill draft ban gaya hai. Fields review karke Quick Bill mein load karein.`,
      action: {
        type: 'load_quick_bill',
        billType,
        partyName,
        partyGstin: partyMatch?.item?.gstin || extractGstin(raw),
        partyAddress: partyMatch?.item?.address || '',
        placeOfDelivery: '',
        deliveryDate: '',
        vehicleNo: '',
        poNo: '',
        notes: '',
        items: [
          {
            name: itemName,
            qty,
            unit,
            rate,
            gstRate: billType === 'gst' ? (isCem ? 28 : 18) : 0,
            hsn: isCem ? '25232930' : '72142090'
          }
        ]
      }
    }
  }

  return null
}

/**
 * Answer deterministic business queries directly from live Dexie arrays.
 * Returns { handled: boolean, reply: string, intent: string, data?: object }
 */
export function queryGarudaLocalBrain(rawQuery, dbState = {}) {
  const query = String(rawQuery || '').trim()
  if (!query) return { handled: false, reply: '', intent: 'empty' }

  const q = normalize(query)
  const tokens = extractTokens(query)
  const {
    activeCompany = null,
    invoices = [],
    parties = [],
    agents = [],
    commissionEntries = [],
    payments = [],
    products = [],
    bankAccounts = null,
    today = todayIso()
  } = dbState

  // Greetings, small talk & offline GST FAQs first (never annoy user with API key prompt!)
  const convo = checkConversationalAndFaq(q, activeCompany)
  if (convo) {
    return { handled: true, intent: convo.intent, reply: convo.reply }
  }

  // Let Text-to-Bill and Text-to-Party requests pass through to the AI action parser
  // even when an existing party/company name appears in the prompt.
  if (isActionCreationIntent(q)) {
    return { handled: false, reply: '', intent: 'ai_action' }
  }

  const activeInvoices = invoices.filter((inv) => inv.status !== 'cancelled')

  // 1. App guide questions
  const guide = checkAppGuide(q)
  if (guide) {
    return { handled: true, reply: guide, intent: 'app_guide' }
  }

  // 2. Bank details lookup
  if (/\b(bank|upi|ifsc|account|acc|neft|rtgs)\b/.test(q)) {
    const accounts = Array.isArray(bankAccounts)
      ? bankAccounts
      : getCompanyBankAccounts(activeCompany)
    if (!accounts || accounts.length === 0) {
      return {
        handled: true,
        intent: 'bank_details',
        reply: `Abhi **${activeCompany?.name || 'Active Company'}** mein koi bank account saved nahi hai. Settings → Edit Company → **+ Add Bank** se add kar sakte hain.`
      }
    }
    const matched = tokens.length > 0
      ? accounts.filter((b) =>
          tokens.some((t) =>
            normalize(`${b.label} ${b.bankName} ${b.bankBranch} ${b.upiId}`).includes(t)
          )
        )
      : []
    const list = matched.length > 0 ? matched : accounts
    const lines = list.map((b, i) => {
      const head = `${i + 1}. **${b.label || b.bankName || 'Bank Account'}**${b.isDefault ? ' (Default)' : ''}`
      const parts = [
        b.bankHolder ? `   Holder: ${b.bankHolder}` : null,
        b.bankName ? `   Bank: ${b.bankName}${b.bankBranch ? `, ${b.bankBranch}` : ''}` : null,
        b.bankAccount ? `   A/C: \`${b.bankAccount}\`` : null,
        b.bankIfsc ? `   IFSC: \`${b.bankIfsc}\`` : null,
        b.upiId ? `   UPI: \`${b.upiId}\`` : null
      ].filter(Boolean)
      return [head, ...parts].join('\n')
    })
    return {
      handled: true,
      intent: 'bank_details',
      data: { accounts: list },
      reply: `**${activeCompany?.name || 'Company'} — Bank Details (${list.length}):**\n\n${lines.join('\n\n')}`
    }
  }

  // 3. Agent commission lookup
  const agentMatch = findBestEntityMatch(agents, query, tokens)
  const asksCommission = /\b(commission|comm|dalali|brokerage|agent)\b/.test(q)
  if (agentMatch && (asksCommission || !findBestEntityMatch(parties, query, tokens))) {
    const ag = agentMatch.item
    const entries = commissionEntries.filter((c) => c.agentId === ag.id && c.status !== 'cancelled')
    const pending = entries
      .filter((c) => c.status !== 'paid')
      .reduce((s, c) => s + (Number(c.totalComm) || 0), 0)
    const paid = entries
      .filter((c) => c.status === 'paid')
      .reduce((s, c) => s + (Number(c.totalComm) || 0), 0)
    const steelComm = entries.reduce((s, c) => s + (Number(c.steelComm) || 0), 0)
    const cementComm = entries.reduce((s, c) => s + (Number(c.cementComm) || 0), 0)
    const steelKg = entries.reduce((s, c) => s + (Number(c.steelQtyKg) || 0), 0)
    const cementBags = entries.reduce((s, c) => s + (Number(c.cementQtyBags) || 0), 0)
    const total = pending + paid

    return {
      handled: true,
      intent: 'agent_commission',
      data: { agent: ag, total, pending, paid, steelComm, cementComm, entriesCount: entries.length },
      reply:
        `**Agent: ${ag.name}** (${entries.length} entries)\n` +
        `• Total Commission: **${formatINR(total)}**\n` +
        `• Pending (Baki): **${formatINR(pending)}**\n` +
        `• Paid: **${formatINR(paid)}**\n` +
        `• Steel Breakdown: **${formatINR(steelComm)}** (${Math.round(steelKg)} kg)\n` +
        `• Cement Breakdown: **${formatINR(cementComm)}** (${Math.round(cementBags)} bags)`
    }
  }

  if (asksCommission && agents.length > 0 && !agentMatch) {
    const activeComms = commissionEntries.filter((c) => c.status !== 'cancelled')
    const pendingTotal = activeComms
      .filter((c) => c.status !== 'paid')
      .reduce((s, c) => s + (Number(c.totalComm) || 0), 0)
    const paidTotal = activeComms
      .filter((c) => c.status === 'paid')
      .reduce((s, c) => s + (Number(c.totalComm) || 0), 0)
    const perAgent = agents.slice(0, 6).map((a) => {
      const p = activeComms
        .filter((c) => c.agentId === a.id && c.status !== 'paid')
        .reduce((s, c) => s + (Number(c.totalComm) || 0), 0)
      return `• ${a.name}: Pending **${formatINR(p)}**`
    })
    return {
      handled: true,
      intent: 'agent_commission_summary',
      reply:
        `**Total Commission Summary (${activeCompany?.shortName || 'Company'}):**\n` +
        `• Pending: **${formatINR(pendingTotal)}** | Paid: **${formatINR(paidTotal)}**\n` +
        (perAgent.length ? `\n${perAgent.join('\n')}` : '')
    }
  }

  // 4. Party bills / due / paid lookup
  const partyMatch = findBestEntityMatch(parties, query, tokens)
  if (partyMatch) {
    const party = partyMatch.item
    const st = getPartyStats(party, activeInvoices, payments)
    const recent = [...st.pInvoices]
      .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.seqNo || 0) - (a.seqNo || 0))
      .slice(0, 5)
      .map((inv) => {
        const due = Math.max(0, Math.round((Number(inv.grandTotal) || 0) - (Number(inv.paidAmount) || 0)))
        return `• ${inv.invoiceNo} (${inv.date}) — **${formatINR(inv.grandTotal)}**${due > 0 ? ` · Baki ${formatINR(due)}` : ' · Paid'}`
      })
    return {
      handled: true,
      intent: 'party_summary',
      data: { party, ...st },
      reply:
        `**${party.name}** ka hisab:\n` +
        `• Total Bills: **${st.pInvoices.length}** (Pakka GST: ${st.gstCount}, Kaccha: ${st.kacchaCount})\n` +
        `• Total Billed: **${formatINR(st.billed)}**\n` +
        `• Received / Paid: **${formatINR(st.paid)}**\n` +
        (st.opening > 0 ? `• Opening Balance: **${formatINR(st.opening)}**\n` : '') +
        `• Net Balance Due (Baki): **${formatINR(st.due)}**` +
        (recent.length > 0 ? `\n\nRecent Bills:\n${recent.join('\n')}` : '')
    }
  }

  // 5. Stock lookup
  if (/\b(stock|bacha|bache|sariya|tmt|steel|cement|maal|godown)\b/.test(q) && !/\b(commission|gst|tax)\b/.test(q)) {
    const wantSteel = /\b(sariya|tmt|steel|iron|loha)\b/.test(q)
    const wantCement = /\bcement\b/.test(q)
    let matched = products.filter((p) => {
      const text = normalize(`${p.category} ${p.brand} ${p.variant}`)
      if (wantSteel && isSteelCategory(p.category)) return true
      if (wantCement && isCementCategory(p.category)) return true
      return tokens.some((t) => !['sariya', 'steel', 'cement', 'maal', 'godown'].includes(t) && text.includes(t))
    })
    if (matched.length === 0) {
      matched = wantSteel
        ? products.filter((p) => isSteelCategory(p.category))
        : wantCement
          ? products.filter((p) => isCementCategory(p.category))
          : products
    }
    if (matched.length === 0) {
      return {
        handled: true,
        intent: 'stock_lookup',
        reply: `Abhi **${activeCompany?.shortName || 'Company'}** mein koi matching stock item nahi mila.`
      }
    }
    const lines = matched.slice(0, 12).map((p) => {
      const unit = p.unit || (isCementCategory(p.category) ? 'bag' : 'kg')
      return `• ${p.brand} ${p.variant} — **${Number(p.stockQty) || 0} ${unit}** (Rate: ${formatINR(p.saleRate || 0)})`
    })
    return {
      handled: true,
      intent: 'stock_lookup',
      data: { products: matched },
      reply: `**Stock Snapshot (${matched.length} items):**\n${lines.join('\n')}${matched.length > 12 ? `\n...aur ${matched.length - 12} items` : ''}`
    }
  }

  // 6. Today's sale / GST / monthly / total baki summary
  const asksToday = /\b(aaj|today)\b/.test(q)
  const asksGst = /\b(gst|tax|cgst|sgst|igst|pakka)\b/.test(q)
  const asksMonth = /\b(mahine|month|monthly|is mahine)\b/.test(q)
  const asksBaki = /\b(baki|baaki|due|udhaar|udhar|receivable|lena)\b/.test(q)
  const asksSale = /\b(sale|sales|bikri|turnover|total)\b/.test(q)

  if (asksToday && (asksSale || asksGst || q.includes('aaj') || q.includes('today'))) {
    const todayInvs = activeInvoices.filter((inv) => inv.date === today)
    const gstSum = todayInvs.filter((i) => i.billType === 'gst').reduce((s, i) => s + (Number(i.grandTotal) || 0), 0)
    const kacchaSum = todayInvs.filter((i) => i.billType !== 'gst').reduce((s, i) => s + (Number(i.grandTotal) || 0), 0)
    return {
      handled: true,
      intent: 'today_summary',
      data: { date: today, count: todayInvs.length, gstSum, kacchaSum },
      reply:
        `**Aaj ki Bikri (${formatDinTareekh(today)}):**\n` +
        `• Total Bills: **${todayInvs.length}**\n` +
        `• Pakka GST: **${formatINR(gstSum)}**\n` +
        `• Kaccha: **${formatINR(kacchaSum)}**\n` +
        `• Grand Total: **${formatINR(gstSum + kacchaSum)}**`
    }
  }

  if (asksGst || asksMonth) {
    const ym = today.slice(0, 7)
    const scoped = asksMonth
      ? activeInvoices.filter((inv) => String(inv.date || '').startsWith(ym))
      : activeInvoices
    const gstInvs = scoped.filter((i) => i.billType === 'gst')
    const taxable = gstInvs.reduce((s, i) => s + (Number(i.taxableValue) || 0), 0)
    const cgst = gstInvs.reduce((s, i) => s + (Number(i.cgst) || 0), 0)
    const sgst = gstInvs.reduce((s, i) => s + (Number(i.sgst) || 0), 0)
    const igst = gstInvs.reduce((s, i) => s + (Number(i.igst) || 0), 0)
    const totalTax = cgst + sgst + igst
    const gstGrand = gstInvs.reduce((s, i) => s + (Number(i.grandTotal) || 0), 0)
    const kacchaGrand = scoped.filter((i) => i.billType !== 'gst').reduce((s, i) => s + (Number(i.grandTotal) || 0), 0)
    return {
      handled: true,
      intent: asksMonth ? 'monthly_gst_summary' : 'gst_summary',
      data: { period: asksMonth ? ym : 'all', gstCount: gstInvs.length, taxable, cgst, sgst, igst, totalTax, gstGrand, kacchaGrand },
      reply:
        `**${asksMonth ? `Is Mahine (${ym})` : 'Overall'} GST & Sales Summary:**\n` +
        `• Pakka GST Bills: **${gstInvs.length}** | Total: **${formatINR(gstGrand)}**\n` +
        `• Taxable Value: **${formatINR(taxable)}**\n` +
        `• CGST: **${formatINR(cgst)}** | SGST: **${formatINR(sgst)}** | IGST: **${formatINR(igst)}**\n` +
        `• Total GST Tax: **${formatINR(totalTax)}**\n` +
        `• Kaccha Total: **${formatINR(kacchaGrand)}**`
    }
  }

  if (asksBaki) {
    const partyDueRows = parties
      .map((p) => ({ name: p.name, due: getPartyStats(p, activeInvoices, payments).due }))
      .filter((r) => r.due > 0)
      .sort((a, b) => b.due - a.due)
    const totalDue = partyDueRows.reduce((s, r) => s + r.due, 0)
    const top = partyDueRows.slice(0, 6).map((r) => `• ${r.name}: **${formatINR(r.due)}**`)
    return {
      handled: true,
      intent: 'total_baki',
      data: { totalDue, partyCount: partyDueRows.length },
      reply:
        `**Total Market Baki (${activeCompany?.shortName || 'Company'}):** **${formatINR(totalDue)}** (${partyDueRows.length} parties)\n` +
        (top.length > 0 ? `\nTop Pending Parties:\n${top.join('\n')}` : 'Sabhi parties clear hain!')
    }
  }

  return { handled: false, reply: '', intent: 'unmatched' }
}

/**
 * Compact secret-free DB context summary sent to the online AI layer.
 */
export function buildCompactDbContext({
  activeCompany = null,
  invoices = [],
  parties = [],
  agents = [],
  commissionEntries = [],
  payments = [],
  products = []
} = {}) {
  const activeInvoices = invoices.filter((i) => i.status !== 'cancelled')
  const totalBilled = activeInvoices.reduce((s, i) => s + (Number(i.grandTotal) || 0), 0)
  const totalDue = parties.reduce((s, p) => s + Math.max(0, getPartyStats(p, activeInvoices, payments).due), 0)
  const pendingComm = commissionEntries
    .filter((c) => c.status !== 'paid' && c.status !== 'cancelled')
    .reduce((s, c) => s + (Number(c.totalComm) || 0), 0)
  const accounts = getCompanyBankAccounts(activeCompany)
  const pack = getIndustryPack(activeCompany)

  return {
    today: todayIso(),
    industryPack: {
      id: pack.id,
      name: pack.name,
      units: pack.units,
      defaultGstRate: pack.defaultGstRate,
      defaultHsn: pack.defaultHsn,
      aiPromptHint: pack.aiPromptHint
    },
    company: activeCompany
      ? {
          name: activeCompany.name,
          shortName: activeCompany.shortName,
          shortCode: activeCompany.shortCode,
          gstin: activeCompany.gstin || '',
          bankCount: accounts.length,
          defaultBank: accounts.find((b) => b.isDefault)?.bankName || accounts[0]?.bankName || ''
        }
      : null,
    totals: {
      invoiceCount: activeInvoices.length,
      totalBilled: Math.round(totalBilled),
      totalDue: Math.round(totalDue),
      partyCount: parties.length,
      agentCount: agents.length,
      pendingCommission: Math.round(pendingComm),
      productCount: products.length
    },
    parties: parties.slice(0, 40).map((p) => ({
      id: p.id,
      name: p.name,
      gstin: p.gstin || '',
      mobile: p.mobile || '',
      due: Math.round(getPartyStats(p, activeInvoices, payments).due)
    })),
    agents: agents.slice(0, 20).map((a) => ({
      id: a.id,
      name: a.name
    })),
    products: products.slice(0, 40).map((p) => ({
      id: p.id,
      category: p.category,
      name: `${p.brand} ${p.variant}`.trim(),
      unit: p.unit,
      stockQty: Number(p.stockQty) || 0,
      saleRate: Number(p.saleRate) || 0,
      gstRate: Number(p.gstRate ?? 0)
    })),
    recentInvoices: activeInvoices.slice(0, 15).map((i) => ({
      invoiceNo: i.invoiceNo,
      date: i.date,
      partyName: i.partyName,
      billType: i.billType,
      grandTotal: Math.round(Number(i.grandTotal) || 0),
      paidAmount: Math.round(Number(i.paidAmount) || 0)
    }))
  }
}

/**
 * Extract optional structured action payload from an AI reply containing
 * a ```garuda_action { ... } ``` (or ```json { "action": ... } ```) fenced block.
 */
export function parseGarudaAction(text) {
  const raw = String(text || '')
  const regex = /```(?:garuda_action|json)\s*([\s\S]*?)```/i
  const match = regex.exec(raw)
  if (!match) return { cleanText: raw.trim(), action: null }

  try {
    const parsed = JSON.parse(match[1].trim())
    const actionType = String(parsed?.type || parsed?.action || '').trim()
    if (GARUDA_ACTION_TYPES.includes(actionType)) {
      const cleanText = raw.replace(match[0], '').trim()
      const defaultMsg =
        actionType === 'load_quick_bill'
          ? 'Maine bill ki draft details nikal li hain. Review karke Quick Bill mein load karein.'
          : actionType === 'add_new_party'
            ? 'Maine nayi party ki draft details nikal li hain. Owner confirmation ke baad hi save hogi.'
            : 'Maine action draft taiyaar kar diya hai. Review karke Owner Confirm & Execute dabayein.'
      return {
        cleanText: cleanText || defaultMsg,
        action: { ...parsed, type: actionType }
      }
    }
  } catch {
    // ignore invalid JSON blocks
  }
  return { cleanText: raw.trim(), action: null }
}
