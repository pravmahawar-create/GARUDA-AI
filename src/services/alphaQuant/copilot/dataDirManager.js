/**
 * 🦅 GARUDA QUANT — GQ-CLOUD-WORKER-001 DATA_DIR Migration, Backup & Restore
 * - Migrates hash-chained files without breaking SHA-256 chain
 * - Creates compressed .tar.gz backups of DATA_DIR, retaining latest 14
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const { verifyHashChain } = require('./alertLedger');

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function copyDirRecursive(src, dest, copied) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(s, d, copied);
    } else {
      fs.copyFileSync(s, d);
      copied.push({ src: s, dest: d, srcSha: sha256File(s), destSha: sha256File(d) });
    }
  }
}

function migrateHashChainFiles(srcDataDir, destDataDir) {
  fs.mkdirSync(destDataDir, { recursive: true });
  const targetFiles = [
    path.join('logs', 'telegram_sent.jsonl'),
    path.join('aq003v2', 'hash-anchors.log'),
    path.join('aq003v2', 'gq-expectancy-forward-paper.jsonl'),
    path.join('leads', 'kill_switch.json')
  ];
  const migrated = [];

  for (const rel of targetFiles) {
    const src = path.join(srcDataDir, rel);
    const dest = path.join(destDataDir, rel);
    if (!fs.existsSync(src)) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    // Atomic write via temp file then rename so chain never partially corrupts
    const tmpDest = `${dest}.tmp`;
    fs.copyFileSync(src, tmpDest);
    fs.renameSync(tmpDest, dest);
    migrated.push({
      file: rel,
      srcSha: sha256File(src),
      destSha: sha256File(dest),
      shaMatch: sha256File(src) === sha256File(dest)
    });
  }

  copyDirRecursive(path.join(srcDataDir, 'intraday'), path.join(destDataDir, 'intraday'), migrated);

  const tgDest = path.join(destDataDir, 'logs', 'telegram_sent.jsonl');
  const chainCheck = verifyHashChain(tgDest);

  return {
    srcDataDir,
    destDataDir,
    migratedCount: migrated.length,
    migrated,
    telegramChainVerification: chainCheck
  };
}

function backupDataDir(dataDir, backupDir = path.join(dataDir, 'backups'), keep = 14, nowMs = Date.now()) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(backupDir, { recursive: true });

  const stamp = new Date(nowMs).toISOString().replace(/[:.]/g, '-');
  const archiveName = `garuda-data-${stamp}.tar.gz`;
  const archivePath = path.join(backupDir, archiveName);

  // Exclude backups/ directory itself so backups don't nest recursively
  execFileSync('tar', ['--exclude=backups', '-czf', archivePath, '-C', dataDir, '.'], { stdio: 'pipe' });

  const existing = fs
    .readdirSync(backupDir)
    .filter((f) => f.startsWith('garuda-data-') && f.endsWith('.tar.gz'))
    .sort()
    .reverse();

  const pruned = [];
  for (let i = keep; i < existing.length; i++) {
    const oldPath = path.join(backupDir, existing[i]);
    fs.unlinkSync(oldPath);
    pruned.push(existing[i]);
  }

  return {
    archivePath,
    sizeBytes: fs.statSync(archivePath).size,
    retainedCount: Math.min(existing.length, keep),
    pruned
  };
}

function restoreDataDirBackup(archivePath, targetDataDir) {
  fs.mkdirSync(targetDataDir, { recursive: true });
  execFileSync('tar', ['-xzf', archivePath, '-C', targetDataDir], { stdio: 'pipe' });
  return { restored: true, targetDataDir, archivePath };
}

module.exports = {
  sha256File,
  migrateHashChainFiles,
  backupDataDir,
  restoreDataDirBackup
};
