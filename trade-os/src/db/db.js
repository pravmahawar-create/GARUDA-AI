import Dexie from 'dexie'
import { BACKUP_TABLES, validateBackupJson } from '../lib/calc.js'

export const db = new Dexie('mmsr_ak_trade_os')

// Preserve v1 stores intact for seamless in-place upgrade
const V1_STORES = {
  companies: 'id, shortCode, name',
  agents: 'id, companyId, name, active',
  parties: 'id, companyId, name, agentId',
  products: 'id, companyId, category, brand, variant',
  invoices: 'id, companyId, billType, fy, seqNo, date, partyId, agentId, status',
  payments: 'id, companyId, partyId, invoiceId, date',
  commissionEntries: 'id, companyId, agentId, partyId, invoiceId, date, status',
  inwards: 'id, companyId, date, vehicleId, productId, status',
  vehicles: 'id, companyId, ownerType, regNo, active',
  vehicleTrips: 'id, companyId, vehicleId, date, status',
  labourers: 'id, companyId, type, name, active',
  labourAttendance: 'id, companyId, labourerId, date',
  labourPayments: 'id, companyId, labourerId, date',
  settings: 'key'
}

db.version(1).stores(V1_STORES)

// v2 adds immutable auditLog for owner-confirmed actions + 1-tap Revert / Undo
db.version(2).stores({
  ...V1_STORES,
  auditLog: 'id, companyId, timestamp, actionType, entityType, entityId, reverted'
})

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`
}

export async function logAuditEntry({
  companyId,
  actionType,
  entityType,
  entityId,
  summary,
  before = null,
  after = null
}) {
  const entry = {
    id: uid('aud'),
    companyId: companyId || '',
    timestamp: new Date().toISOString(),
    actionType: String(actionType || 'update'),
    entityType: String(entityType || 'record'),
    entityId: String(entityId || ''),
    summary: String(summary || ''),
    before,
    after,
    reverted: false,
    revertedAt: ''
  }
  await db.auditLog.put(entry)
  return entry
}

export async function getActiveCompanyId() {
  const rec = await db.settings.get('activeCompanyId')
  if (rec?.value) return rec.value
  const first = await db.companies.toCollection().first()
  return first?.id || ''
}

export async function setActiveCompanyId(companyId) {
  await db.settings.put({ key: 'activeCompanyId', value: companyId })
}

export async function exportFullBackupJson() {
  const tables = {}
  for (const table of BACKUP_TABLES) {
    tables[table] = await db[table].toArray()
  }
  // Note: AI API keys & Proxy PIN live ONLY in localStorage — never exported in backups.
  return {
    app: 'garuda-trade-os',
    version: 1,
    exportedAt: new Date().toISOString(),
    tables
  }
}

export async function restoreFullBackupJson(rawData) {
  const check = validateBackupJson(rawData)
  if (!check.valid) {
    throw new Error(check.error)
  }
  await db.transaction('rw', BACKUP_TABLES.map((t) => db[t]), async () => {
    for (const table of BACKUP_TABLES) {
      const rows = rawData.tables[table]
      if (Array.isArray(rows)) {
        await db[table].clear()
        if (rows.length > 0) {
          await db[table].bulkPut(rows)
        }
      }
    }
  })
  return check.summary
}
