import { db } from '../db.js'

export const COLLECTIONS = [
  'customers',
  'items',
  'invoices',
  'payments',
  'companies',
  'settings',
  'syncQueue',
  'stockTransactions',
  'vehicles',
  'suppliers',
  'orders',
  'trips',
  'auditEvents',
  'conversationSessions'
]

export async function exportAll() {
  const data = {}
  for (const name of COLLECTIONS) {
    if (db[name]) {
      data[name] = await db[name].toArray()
    }
  }
  data._meta = { app: 'garuda-billing', version: 3, exportedAt: new Date().toISOString() }
  return data
}

export function downloadBackup(filenameOrData, maybeData) {
  let filename = 'garuda-billing-backup-' + new Date().toISOString().slice(0, 10) + '.json'
  let data = filenameOrData
  if (typeof filenameOrData === 'string' && maybeData !== undefined) {
    filename = filenameOrData
    data = maybeData
  }
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export async function importAll(input) {
  let data = input
  if (typeof input === 'string') {
    try {
      data = JSON.parse(input)
    } catch {
      throw new Error('Backup JSON parse nahi hua — sahi file chuno')
    }
  }
  if (!data || typeof data !== 'object' || data._meta?.app !== 'garuda-billing') {
    throw new Error('Ye sahi backup file nahi hai')
  }
  const tables = COLLECTIONS.map((name) => db[name]).filter(Boolean)
  const counts = {}
  await db.transaction('rw', tables, async () => {
    for (const name of COLLECTIONS) {
      if (!db[name]) continue
      const rows = Array.isArray(data[name]) ? data[name] : []
      await db[name].clear()
      if (rows.length) await db[name].bulkPut(rows)
      counts[name] = rows.length
    }
  })
  return { restored: true, counts }
}
