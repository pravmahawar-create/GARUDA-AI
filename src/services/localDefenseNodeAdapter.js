"use strict";
/**
 * GARUDA SHIELD — Local Defense Node Adapter (Defensive-Only)
 * Collects real, read-only local host posture & SHA-256 forensic snapshots for
 * explicitly enrolled local host assets, while keeping remote assets honestly marked SIMULATED.
 */
const os = require("os");
const { execFile } = require("child_process");
const { sha256 } = require("./gciDefenseCommon");

function sampleListeningPorts(timeoutMs = 2500) {
  return new Promise((resolve) => {
    const isWin = process.platform === "win32";
    const cmd = isWin ? "netstat" : "ss";
    const args = isWin ? ["-ano", "-p", "TCP"] : ["-tln"];
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout) => {
      if (err || !stdout) return resolve({ available: false, listeningCount: 0, sample: [] });
      const lines = String(stdout).split(/\r?\n/).filter((l) => /LISTEN/i.test(l));
      return resolve({
        available: true,
        listeningCount: lines.length,
        sample: lines.slice(0, 15).map((l) => l.trim())
      });
    });
  });
}

async function collectLocalHostPosture({ includePorts = true } = {}) {
  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const interfaces = os.networkInterfaces();
  const activeIfaces = Object.entries(interfaces || {}).map(([name, addrs]) => ({
    name,
    ips: (addrs || []).filter((a) => !a.internal).map((a) => ({ family: a.family, address: a.address }))
  })).filter((x) => x.ips.length > 0);

  const ports = includePorts ? await sampleListeningPorts() : { available: false, listeningCount: 0, sample: [] };
  const posture = {
    hostname: os.hostname(),
    platform: os.platform(),
    release: os.release(),
    arch: os.arch(),
    uptimeSeconds: Math.floor(os.uptime()),
    cpuCount: (os.cpus() || []).length,
    memoryUsedPct: totalMem > 0 ? Number((((totalMem - freeMem) / totalMem) * 100).toFixed(2)) : 0,
    activeInterfaces: activeIfaces,
    listeningPorts: ports,
    capturedAt: new Date().toISOString()
  };

  return {
    ...posture,
    snapshotSha256: sha256(posture)
  };
}

function createHybridDispatcher({ includePorts = true } = {}) {
  const localHost = os.hostname().toLowerCase();
  return {
    mode: "HYBRID_LOCAL_AND_SIMULATED",
    async dispatch({ asset, action, orderId }) {
      const id = String(asset.assetId || "").toLowerCase();
      const isLocal = id === "local_host" || id === localHost;
      if (isLocal && action === "FORENSIC_SNAPSHOT") {
        const snapshot = await collectLocalHostPosture({ includePorts });
        return {
          assetId: asset.assetId,
          action,
          orderId,
          mode: "LIVE_LOCAL_HOST",
          status: "EXECUTED_LIVE",
          snapshotSha256: snapshot.snapshotSha256,
          summary: {
            hostname: snapshot.hostname,
            platform: snapshot.platform,
            memoryUsedPct: snapshot.memoryUsedPct,
            listeningCount: snapshot.listeningPorts.listeningCount
          },
          at: snapshot.capturedAt
        };
      }
      return {
        assetId: asset.assetId,
        action,
        orderId,
        mode: "SIMULATED",
        status: "SIMULATED_OK",
        snapshotSha256: sha256({ assetId: asset.assetId, action, orderId }),
        at: new Date().toISOString()
      };
    }
  };
}

module.exports = { collectLocalHostPosture, createHybridDispatcher };
