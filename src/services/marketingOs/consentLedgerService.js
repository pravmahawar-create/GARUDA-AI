/**
 * 🦅 GARUDA MARKETING OS — CONSENT, OPT-OUT & SUPPRESSION LEDGER
 * Tenant-scoped DPDP/Meta-compliant consent & suppression enforcement.
 * Fail-closed: contacts without explicit opt-in or with any opt-out are blocked.
 */

const fs = require('fs');
const path = require('path');

const DEFAULT_CONSENT_PATH = path.join(__dirname, '..', '..', '..', 'data', 'marketing-os', 'consent-ledger.jsonl');
const GLOBAL_SUPPRESSION_PATH = path.join(__dirname, '..', '..', '..', 'data', 'radar', 'suppression_list.json');

class ConsentLedgerService {
  constructor(options = {}) {
    this.ledgerPath = options.ledgerPath || DEFAULT_CONSENT_PATH;
    this.globalSuppressionPath = options.globalSuppressionPath || GLOBAL_SUPPRESSION_PATH;
  }

  _append(entry) {
    fs.mkdirSync(path.dirname(this.ledgerPath), { recursive: true });
    fs.appendFileSync(this.ledgerPath, JSON.stringify(entry) + '\n', 'utf8');
    return entry;
  }

  _readAll() {
    if (!fs.existsSync(this.ledgerPath)) return [];
    return fs.readFileSync(this.ledgerPath, 'utf8')
      .split('\n')
      .map(l => l.trim())
      .filter(Boolean)
      .map(l => { try { return JSON.parse(l); } catch { return null; } })
      .filter(Boolean);
  }

  _isGloballySuppressed(contactKey) {
    try {
      if (!fs.existsSync(this.globalSuppressionPath)) return false;
      const list = JSON.parse(fs.readFileSync(this.globalSuppressionPath, 'utf8'));
      const norm = String(contactKey || '').trim().toLowerCase();
      if (Array.isArray(list)) {
        return list.some(x => String(x?.email || x?.phone || x || '').trim().toLowerCase() === norm);
      }
      return false;
    } catch {
      return false;
    }
  }

  recordConsent({ tenantId, contactKey, channel, consentSource, consentTs }) {
    if (!tenantId || !contactKey || !channel || !consentSource) {
      throw Object.assign(new Error('MISSING_CONSENT_FIELDS'), { statusCode: 400 });
    }
    return this._append({
      event: 'CONSENT_GRANTED',
      tenantId: String(tenantId),
      contactKey: String(contactKey).trim().toLowerCase(),
      channel: String(channel).toLowerCase(),
      consentSource: String(consentSource),
      consentTs: consentTs || new Date().toISOString()
    });
  }

  recordOptOut({ tenantId, contactKey, channel = 'all', reason = 'user_opt_out' }) {
    if (!tenantId || !contactKey) {
      throw Object.assign(new Error('MISSING_OPTOUT_FIELDS'), { statusCode: 400 });
    }
    return this._append({
      event: 'OPT_OUT',
      tenantId: String(tenantId),
      contactKey: String(contactKey).trim().toLowerCase(),
      channel: String(channel).toLowerCase(),
      reason: String(reason),
      optedOutAt: new Date().toISOString()
    });
  }

  canSendToContact({ tenantId, contactKey, channel }) {
    const tId = String(tenantId || '');
    const key = String(contactKey || '').trim().toLowerCase();
    const ch = String(channel || '').toLowerCase();

    if (!tId || !key || !ch) {
      return { allowed: false, reason: 'INVALID_CONSENT_QUERY' };
    }
    if (this._isGloballySuppressed(key)) {
      return { allowed: false, reason: 'GLOBAL_SUPPRESSION_LIST' };
    }

    const entries = this._readAll().filter(e => e.tenantId === tId && e.contactKey === key);
    let hasConsent = false;
    let optedOut = false;

    for (const e of entries) {
      if (e.event === 'CONSENT_GRANTED' && (e.channel === ch || e.channel === 'all')) {
        hasConsent = true;
      }
      if (e.event === 'OPT_OUT' && (e.channel === ch || e.channel === 'all')) {
        optedOut = true;
      }
    }

    if (optedOut) return { allowed: false, reason: 'CONTACT_OPTED_OUT' };
    if (!hasConsent) return { allowed: false, reason: 'NO_EXPLICIT_CONSENT' };
    return { allowed: true, reason: 'CONSENT_VERIFIED' };
  }

  getTenantStats(tenantId) {
    const entries = this._readAll().filter(e => e.tenantId === String(tenantId));
    const consented = new Set();
    const optedOut = new Set();
    for (const e of entries) {
      if (e.event === 'CONSENT_GRANTED') consented.add(`${e.channel}:${e.contactKey}`);
      if (e.event === 'OPT_OUT') optedOut.add(`${e.channel}:${e.contactKey}`);
    }
    return { totalEvents: entries.length, consentedContacts: consented.size, optedOutContacts: optedOut.size };
  }
}

module.exports = { ConsentLedgerService, DEFAULT_CONSENT_PATH };
