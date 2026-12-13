import Dexie from 'dexie'

export const offlineDb = new Dexie('mqr_operator_offline_db')
offlineDb.version(1).stores({
  pendingUtrSubmissions: '++id, &idempotencyKey, sessionId, utr, createdAt',
  pendingCancellations: '++id, &idempotencyKey, sessionId, createdAt'
})

export function makeIdempotencyKey(prefix, sessionId) {
  const rand = Math.random().toString(16).slice(2, 10)
  return `${prefix}_${sessionId}_${Date.now()}_${rand}`
}

export async function enqueueUtrSubmission({
  sessionId,
  utr,
  utrSource = 'OPERATOR_MANUAL',
  idempotencyKey = null
}) {
  const cleanSessionId = String(sessionId || '').trim()
  const cleanUtr = String(utr || '').trim()
  if (!cleanSessionId) {
    throw new Error('sessionId is required to queue UTR submission')
  }
  if (!/^\d{12}$/.test(cleanUtr)) {
    throw new Error('UTR must be a 12-digit numeric string')
  }

  const key = idempotencyKey ? String(idempotencyKey).trim() : makeIdempotencyKey('utr', cleanSessionId)

  const existingByKey = await offlineDb.pendingUtrSubmissions.where('idempotencyKey').equals(key).first()
  if (existingByKey) {
    return { queued: true, duplicate: true, item: existingByKey }
  }

  const existingBySessionUtr = await offlineDb.pendingUtrSubmissions
    .where('sessionId')
    .equals(cleanSessionId)
    .filter((row) => row.utr === cleanUtr)
    .first()
  if (existingBySessionUtr) {
    return { queued: true, duplicate: true, item: existingBySessionUtr }
  }

  const record = {
    idempotencyKey: key,
    sessionId: cleanSessionId,
    utr: cleanUtr,
    utrSource: String(utrSource || 'OPERATOR_MANUAL'),
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null
  }
  const id = await offlineDb.pendingUtrSubmissions.add(record)
  return { queued: true, duplicate: false, item: { ...record, id } }
}

export async function enqueueCancellation({
  sessionId,
  reason = 'OPERATOR_CANCELLED',
  idempotencyKey = null
}) {
  const cleanSessionId = String(sessionId || '').trim()
  if (!cleanSessionId) {
    throw new Error('sessionId is required to queue cancellation')
  }

  const key = idempotencyKey ? String(idempotencyKey).trim() : makeIdempotencyKey('cancel', cleanSessionId)
  const existingByKey = await offlineDb.pendingCancellations.where('idempotencyKey').equals(key).first()
  if (existingByKey) {
    return { queued: true, duplicate: true, item: existingByKey }
  }

  const existingBySession = await offlineDb.pendingCancellations
    .where('sessionId')
    .equals(cleanSessionId)
    .first()
  if (existingBySession) {
    return { queued: true, duplicate: true, item: existingBySession }
  }

  const record = {
    idempotencyKey: key,
    sessionId: cleanSessionId,
    reason: String(reason || 'OPERATOR_CANCELLED'),
    createdAt: new Date().toISOString(),
    attempts: 0,
    lastError: null
  }
  const id = await offlineDb.pendingCancellations.add(record)
  return { queued: true, duplicate: false, item: { ...record, id } }
}

export async function getPendingCounts() {
  const [utrCount, cancelCount] = await Promise.all([
    offlineDb.pendingUtrSubmissions.count(),
    offlineDb.pendingCancellations.count()
  ])
  return {
    utrCount,
    cancelCount,
    total: utrCount + cancelCount
  }
}

export async function listPendingQueue() {
  const [utrItems, cancelItems] = await Promise.all([
    offlineDb.pendingUtrSubmissions.toArray(),
    offlineDb.pendingCancellations.toArray()
  ])
  return { utrItems, cancelItems }
}

function isPermanentQueueError(err) {
  const status = Number(err?.status || err?.httpStatus || 0)
  return status === 400 || status === 403 || status === 404 || status === 409
}

export async function flushOfflineQueue({ apiClient }) {
  if (!apiClient) throw new Error('apiClient is required to flush offline queue')

  const utrItems = await offlineDb.pendingUtrSubmissions.toArray()
  const cancelItems = await offlineDb.pendingCancellations.toArray()

  const summary = {
    flushedUtrs: 0,
    flushedCancels: 0,
    dropped: [],
    remaining: 0,
    errors: []
  }

  for (const item of utrItems) {
    try {
      await apiClient.submitUtr(item.sessionId, {
        utr: item.utr,
        idempotencyKey: item.idempotencyKey,
        utrSource: item.utrSource
      })
      await offlineDb.pendingUtrSubmissions.delete(item.id)
      summary.flushedUtrs++
    } catch (err) {
      if (isPermanentQueueError(err)) {
        await offlineDb.pendingUtrSubmissions.delete(item.id)
        summary.dropped.push({
          type: 'UTR',
          sessionId: item.sessionId,
          errorCode: err?.errorCode || 'PERMANENT_ERROR',
          message: err?.message || 'Rejected by server'
        })
      } else {
        await offlineDb.pendingUtrSubmissions.update(item.id, {
          attempts: (item.attempts || 0) + 1,
          lastError: err?.message || 'Network error'
        })
        summary.errors.push({ type: 'UTR', sessionId: item.sessionId, message: err?.message })
      }
    }
  }

  for (const item of cancelItems) {
    try {
      await apiClient.cancelSession(item.sessionId, {
        reason: item.reason
      })
      await offlineDb.pendingCancellations.delete(item.id)
      summary.flushedCancels++
    } catch (err) {
      if (isPermanentQueueError(err)) {
        await offlineDb.pendingCancellations.delete(item.id)
        summary.dropped.push({
          type: 'CANCEL',
          sessionId: item.sessionId,
          errorCode: err?.errorCode || 'PERMANENT_ERROR',
          message: err?.message || 'Rejected by server'
        })
      } else {
        await offlineDb.pendingCancellations.update(item.id, {
          attempts: (item.attempts || 0) + 1,
          lastError: err?.message || 'Network error'
        })
        summary.errors.push({ type: 'CANCEL', sessionId: item.sessionId, message: err?.message })
      }
    }
  }

  const counts = await getPendingCounts()
  summary.remaining = counts.total
  return summary
}

export async function clearOfflineQueueForTests() {
  await Promise.all([
    offlineDb.pendingUtrSubmissions.clear(),
    offlineDb.pendingCancellations.clear()
  ])
}
