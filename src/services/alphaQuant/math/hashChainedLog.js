/**
 * 🦅 GARUDA QUANT — TAMPER-EVIDENT HASH-CHAINED JSONL LOGGER
 * Every record embeds `prevHash` and `hash = SHA-256(prevHash + '|' + canonicalPayload)`.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const GENESIS_HASH = 'GENESIS';

function computeEntryHash(prevHash, payloadWithoutHash) {
  const canonical = JSON.stringify(payloadWithoutHash);
  return crypto.createHash('sha256').update(`${prevHash}|${canonical}`).digest('hex');
}

function readJsonlEntries(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf8');
  return raw.split('\n').map(l => l.trim()).filter(Boolean);
}

function appendHashChainedEntry(filePath, payload) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const lines = readJsonlEntries(filePath);
  let prevHash = GENESIS_HASH;
  if (lines.length > 0) {
    try {
      const last = JSON.parse(lines[lines.length - 1]);
      prevHash = last.hash || GENESIS_HASH;
    } catch {
      prevHash = GENESIS_HASH;
    }
  }

  const base = { ...payload, prevHash };
  delete base.hash;
  const hash = computeEntryHash(prevHash, base);
  const record = { ...base, hash };

  fs.appendFileSync(filePath, JSON.stringify(record) + '\n', 'utf8');
  return record;
}

function verifyHashChain(filePath) {
  if (!fs.existsSync(filePath)) {
    return { valid: true, totalEntries: 0, brokenAtLine: null, reason: 'FILE_NOT_FOUND_EMPTY' };
  }
  const lines = readJsonlEntries(filePath);
  let expectedPrev = GENESIS_HASH;

  for (let i = 0; i < lines.length; i++) {
    let parsed;
    try {
      parsed = JSON.parse(lines[i]);
    } catch (err) {
      return { valid: false, totalEntries: lines.length, brokenAtLine: i + 1, reason: `INVALID_JSON: ${err.message}` };
    }

    if (parsed.prevHash !== expectedPrev) {
      return {
        valid: false,
        totalEntries: lines.length,
        brokenAtLine: i + 1,
        reason: `PREV_HASH_MISMATCH (expected ${expectedPrev.slice(0, 12)}, got ${String(parsed.prevHash).slice(0, 12)})`
      };
    }

    const { hash, ...withoutHash } = parsed;
    const recomputed = computeEntryHash(expectedPrev, withoutHash);
    if (!hash || hash !== recomputed) {
      return {
        valid: false,
        totalEntries: lines.length,
        brokenAtLine: i + 1,
        reason: 'HASH_TAMPER_DETECTED'
      };
    }
    expectedPrev = hash;
  }

  return { valid: true, totalEntries: lines.length, brokenAtLine: null, tailHash: expectedPrev };
}

/**
 * Writes a single daily anchor line containing the latest verified hash of
 * both JSONL logs into `data/aq003v2/hash-anchors.log` (idempotent per IST date).
 */
function writeDailyHashAnchor(options = {}) {
  const root = process.cwd();
  const anchorPath = options.anchorPath || path.join(root, 'data', 'aq003v2', 'hash-anchors.log');
  const tradeLogPath = options.tradeLogPath || path.join(root, 'data', 'aq003v2', 'trade-command-log.jsonl');
  const forwardLogPath = options.forwardLogPath || path.join(root, 'data', 'aq003v2', 'gq-expectancy-forward-paper.jsonl');
  const now = options.now || new Date();
  const istDateKey = new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10);

  const dir = path.dirname(anchorPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const existingLines = readJsonlEntries(anchorPath);
  if (!options.force && existingLines.some(l => l.startsWith(istDateKey + ' '))) {
    return {
      written: false,
      reason: 'ALREADY_ANCHORED_TODAY',
      dateKey: istDateKey,
      anchorPath
    };
  }

  const tradeCheck = verifyHashChain(tradeLogPath);
  const forwardCheck = verifyHashChain(forwardLogPath);

  const tradeHash = tradeCheck.tailHash || GENESIS_HASH;
  const forwardHash = forwardCheck.tailHash || GENESIS_HASH;
  const line = `${istDateKey} | trade_log=${tradeHash} (n=${tradeCheck.totalEntries},valid=${tradeCheck.valid}) | forward_log=${forwardHash} (n=${forwardCheck.totalEntries},valid=${forwardCheck.valid}) | ts=${now.toISOString()}`;

  fs.appendFileSync(anchorPath, line + '\n', 'utf8');
  return {
    written: true,
    dateKey: istDateKey,
    anchorPath,
    line,
    tradeCheck,
    forwardCheck
  };
}

module.exports = {
  GENESIS_HASH,
  computeEntryHash,
  appendHashChainedEntry,
  verifyHashChain,
  writeDailyHashAnchor
};
