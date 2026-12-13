import QRCode from 'qrcode'

export function validateCheckoutAmount(rawAmount) {
  if (rawAmount === '' || rawAmount === null || rawAmount === undefined || typeof rawAmount === 'boolean') {
    return {
      valid: false,
      amount: null,
      errorCode: 'INVALID_CHECKOUT_AMOUNT',
      error: 'Enter a valid positive INR amount greater than ₹0.'
    }
  }
  const normalized = typeof rawAmount === 'string' ? rawAmount.trim() : rawAmount
  if (normalized === '') {
    return {
      valid: false,
      amount: null,
      errorCode: 'INVALID_CHECKOUT_AMOUNT',
      error: 'Enter a valid positive INR amount greater than ₹0.'
    }
  }
  const parsed = Number(normalized)
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100000000) {
    return {
      valid: false,
      amount: null,
      errorCode: 'INVALID_CHECKOUT_AMOUNT',
      error: 'Amount must be between ₹0.01 and ₹10,00,00,000.'
    }
  }
  const amount = Math.round(parsed * 100) / 100
  return {
    valid: true,
    amount,
    errorCode: null,
    error: null
  }
}

export function upiUrl({ pa, pn, am, tr, tn } = {}) {
  const payeeVpa = String(pa || '').trim()
  if (!payeeVpa) return null
  const amtCheck = validateCheckoutAmount(am)
  if (!amtCheck.valid) return null

  const params = new URLSearchParams({
    pa: payeeVpa,
    pn: String(pn || 'Merchant').trim().slice(0, 32) || 'Merchant',
    am: amtCheck.amount.toFixed(2),
    cu: 'INR'
  })

  if (tr !== undefined && tr !== null && String(tr).trim() !== '') {
    params.set('tr', String(tr).trim().slice(0, 64))
  }
  if (tn !== undefined && tn !== null && String(tn).trim() !== '') {
    params.set('tn', String(tn).trim().slice(0, 60))
  } else if (tr !== undefined && tr !== null && String(tr).trim() !== '') {
    params.set('tn', String(tr).trim().slice(0, 60))
  }

  return `upi://pay?${params.toString()}`
}

export function verifyQrDisplayConsistency({
  qrAmount,
  qrReference,
  displayedAmount,
  displayedReference,
  qrPayloadUri = ''
}) {
  const amtCheck = validateCheckoutAmount(displayedAmount)
  const qrAmtCheck = validateCheckoutAmount(qrAmount)
  if (!amtCheck.valid || !qrAmtCheck.valid) {
    return {
      consistent: false,
      errorCode: 'INVALID_CHECKOUT_AMOUNT',
      reason: 'Displayed amount or QR amount is not a valid positive number.'
    }
  }
  if (Math.abs(qrAmtCheck.amount - amtCheck.amount) >= 0.0001) {
    return {
      consistent: false,
      errorCode: 'QR_AMOUNT_MISMATCH',
      reason: `QR amount (₹${qrAmtCheck.amount}) does not match displayed amount (₹${amtCheck.amount}).`
    }
  }

  const refA = String(qrReference || '').trim()
  const refB = String(displayedReference || '').trim()
  if (!refA || !refB || refA !== refB) {
    return {
      consistent: false,
      errorCode: 'QR_REFERENCE_MISMATCH',
      reason: `QR reference (${refA || 'EMPTY'}) does not match displayed reference (${refB || 'EMPTY'}).`
    }
  }

  if (qrPayloadUri) {
    const queryIdx = String(qrPayloadUri).indexOf('?')
    if (queryIdx !== -1) {
      const params = new URLSearchParams(String(qrPayloadUri).slice(queryIdx + 1))
      const uriAmt = params.get('am')
      const uriRef = params.get('tr') || params.get('tn')
      if (uriAmt !== null && Math.abs(Number(uriAmt) - amtCheck.amount) >= 0.0001) {
        return {
          consistent: false,
          errorCode: 'QR_URI_AMOUNT_MISMATCH',
          reason: `QR payload am=${uriAmt} does not match displayed amount ₹${amtCheck.amount}.`
        }
      }
      if (uriRef !== null && uriRef.trim() !== refB) {
        return {
          consistent: false,
          errorCode: 'QR_URI_REFERENCE_MISMATCH',
          reason: `QR payload reference (${uriRef}) does not match displayed reference (${refB}).`
        }
      }
    }
  }

  return {
    consistent: true,
    errorCode: null,
    reason: null
  }
}

export async function upiQrDataUrl(input, size = 360) {
  const uri = typeof input === 'string' ? input.trim() : upiUrl(input)
  if (!uri || !uri.startsWith('upi://pay?')) return null
  return QRCode.toDataURL(uri, {
    margin: 1,
    width: size,
    color: { dark: '#1E242B', light: '#FFFFFF' }
  })
}
