/**
 * 🦅 GARUDA CLI — REAL SYSTEM, LAPTOP & DEVICE DOCTOR ENGINE (PHASE P3)
 *
 * Performs genuine forensic checks on host hardware, disk, memory, network/DNS,
 * Puppeteer/Chrome, ADB Android devices, Windows PnP/USB devices, and ModelRouter health.
 * Includes `manageDevices` for safe inspection and gated device repairs.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execSync, execFileSync } = require("child_process");
const security = require("./security");

function defaultExec(cmd, opts = {}) {
  return execSync(cmd, {
    encoding: "utf8",
    timeout: opts.timeout || 2500,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    ...opts
  });
}

function defaultExecFile(file, args = [], opts = {}) {
  return execFileSync(file, args, {
    encoding: "utf8",
    timeout: opts.timeout || 2500,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    ...opts
  });
}

function getDiskHealth(rootDir, deps = {}) {
  const statfs = deps.statfsSync || fs.statfsSync;
  try {
    if (typeof statfs === "function") {
      const s = statfs(rootDir);
      const totalBytes = Number(s.blocks) * Number(s.bsize);
      const freeBytes = Number(s.bavail ?? s.bfree) * Number(s.bsize);
      const totalGB = totalBytes > 0 ? +(totalBytes / (1024 ** 3)).toFixed(1) : 0;
      const freeGB = freeBytes >= 0 ? +(freeBytes / (1024 ** 3)).toFixed(1) : 0;
      const usedPercent = totalBytes > 0 ? +(((totalBytes - freeBytes) / totalBytes) * 100).toFixed(1) : 0;
      const status = freeGB < 1 ? "CRITICAL" : (freeGB < 5 ? "WARN" : "OK");
      return { ok: status !== "CRITICAL", status, freeGB, totalGB, usedPercent };
    }
  } catch (err) {
    return { ok: false, status: "WARN", freeGB: null, totalGB: null, usedPercent: null, error: err.message };
  }
  return { ok: true, status: "UNKNOWN", freeGB: null, totalGB: null, usedPercent: null };
}

function getMemoryHealth(deps = {}) {
  const osMod = deps.osModule || os;
  const total = osMod.totalmem();
  const free = osMod.freemem();
  const totalGB = +(total / (1024 ** 3)).toFixed(1);
  const freeGB = +(free / (1024 ** 3)).toFixed(1);
  const usedPercent = total > 0 ? +(((total - free) / total) * 100).toFixed(1) : 0;
  const status = usedPercent >= 95 ? "CRITICAL" : (usedPercent >= 85 ? "WARN" : "OK");
  return { ok: status !== "CRITICAL", status, freeGB, totalGB, usedPercent };
}

function getNetworkHealth(deps = {}) {
  if (typeof deps.checkNetworkFn === "function") {
    return deps.checkNetworkFn();
  }
  const platform = deps.platform || process.platform;
  const execFileFn = deps.execFileFn || defaultExecFile;
  try {
    if (platform === "win32") {
      const out = execFileFn(
        "powershell",
        ["-NoProfile", "-NonInteractive", "-Command", "try { [System.Net.Dns]::GetHostAddresses('dns.google')[0].IPAddressToString } catch { exit 1 }"],
        { timeout: 2500 }
      ).trim();
      return { reachable: Boolean(out), status: out ? "OK" : "WARN", resolvedIp: out || null };
    }
    const out = execFileFn("getent", ["hosts", "dns.google"], { timeout: 2500 }).trim();
    return { reachable: Boolean(out), status: out ? "OK" : "WARN", resolvedIp: out.split(/\s+/)[0] || null };
  } catch (err) {
    return { reachable: false, status: "WARN", resolvedIp: null, error: err.message };
  }
}

function getChromeAvailability(rootDir, deps = {}) {
  if (typeof deps.checkChromeFn === "function") {
    return deps.checkChromeFn();
  }
  let pkgInstalled = false;
  let execPath = null;
  try {
    const puppeteerPath = path.join(rootDir, "node_modules", "puppeteer");
    const puppeteer = fs.existsSync(puppeteerPath) ? require(puppeteerPath) : require("puppeteer");
    pkgInstalled = true;
    if (typeof puppeteer.executablePath === "function") {
      const ep = puppeteer.executablePath();
      if (typeof ep === "string" && ep.trim()) {
        execPath = ep.trim();
      }
    }
  } catch (_) {}

  const existsOnDisk = Boolean(typeof execPath === "string" && execPath.length > 0 && fs.existsSync(execPath));
  if (existsOnDisk) {
    return { available: true, pkgInstalled, executablePath: execPath, status: "OK" };
  }

  // Check common Windows Chrome/Edge paths as fallback
  const commonPaths = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
  ];
  const foundFallback = commonPaths.find((p) => fs.existsSync(p)) || null;
  return {
    available: Boolean(foundFallback),
    pkgInstalled,
    executablePath: foundFallback || execPath,
    status: foundFallback ? "OK" : "WARN"
  };
}

function parseAdbDevicesOutput(rawOutput = "") {
  const lines = String(rawOutput || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const devices = [];
  for (const line of lines) {
    if (line.startsWith("List of devices") || line.startsWith("*")) continue;
    const parts = line.split(/\s+/);
    if (parts.length >= 2) {
      const serial = parts[0];
      const state = parts[1];
      const modelMatch = line.match(/model:([^\s]+)/);
      devices.push({
        serial,
        state,
        model: modelMatch ? modelMatch[1] : null,
        raw: line
      });
    }
  }
  return devices;
}

function getAdbDevices(deps = {}) {
  const execFileFn = deps.execFileFn || defaultExecFile;
  try {
    const out = execFileFn("adb", ["devices", "-l"], { timeout: 2500 });
    const devices = parseAdbDevicesOutput(out);
    return { installed: true, status: "OK", devices, count: devices.length };
  } catch (err) {
    const notFound = /ENOENT|not recognized|not found/i.test(err.message || "");
    return {
      installed: !notFound,
      status: notFound ? "INFO" : "WARN",
      devices: [],
      count: 0,
      note: notFound ? "adb not installed in PATH" : err.message
    };
  }
}

function getWindowsPnpErrors(deps = {}) {
  const platform = deps.platform || process.platform;
  if (platform !== "win32") {
    return { supported: false, platform, status: "SKIPPED", errorDevices: [], note: "PnP audit is Windows-only" };
  }
  const execFileFn = deps.execFileFn || defaultExecFile;
  try {
    const out = execFileFn(
      "powershell",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-PnpDevice -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Error' } | Select-Object FriendlyName, Class, Status, InstanceId | ConvertTo-Json -Compress"
      ],
      { timeout: 3000 }
    ).trim();
    if (!out) {
      return { supported: true, platform, status: "OK", errorDevices: [] };
    }
    const parsed = JSON.parse(out);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return {
      supported: true,
      platform,
      status: list.length > 0 ? "WARN" : "OK",
      errorDevices: list
    };
  } catch (err) {
    return { supported: true, platform, status: "WARN", errorDevices: [], error: err.message };
  }
}

function runSystemDoctor(options = {}) {
  const rootDir = options.rootDir || path.resolve(__dirname, "..", "..");
  const osMod = options.osModule || os;
  const platform = options.platform || process.platform;

  const disk = getDiskHealth(rootDir, options);
  const memory = getMemoryHealth({ osModule: osMod });
  const network = getNetworkHealth({ ...options, platform });
  const chrome = getChromeAvailability(rootDir, options);
  const adb = getAdbDevices(options);
  const pnp = getWindowsPnpErrors({ ...options, platform });

  let providerHealth = {
    summary: { configured: 0, total: 0, healthy: 0, openCircuits: 0 },
    providers: {}
  };
  let providerCompact = "Unavailable";
  if (options.router) {
    try {
      providerHealth = options.router.getProviderHealth();
      if (typeof options.formatProviderHealth === "function") {
        providerCompact = options.formatProviderHealth(options.router, { compact: true });
      } else {
        providerCompact = `${providerHealth.summary.configured}/${providerHealth.summary.total} configured, ${providerHealth.summary.healthy} healthy, ${providerHealth.summary.openCircuits} open`;
      }
    } catch (_) {}
  }

  const criticals = [];
  const warnings = [];

  if (disk.status === "CRITICAL") criticals.push(`Low disk space (${disk.freeGB} GB free)`);
  else if (disk.status === "WARN") warnings.push(`Disk space getting low (${disk.freeGB} GB free)`);

  if (memory.status === "CRITICAL") criticals.push(`Critical memory pressure (${memory.usedPercent}% used)`);
  else if (memory.status === "WARN") warnings.push(`High memory pressure (${memory.usedPercent}% used)`);

  if (!network.reachable) warnings.push("DNS/Internet unreachable");
  if (!chrome.available) warnings.push("Puppeteer/Chrome executable missing");
  if (pnp.supported && pnp.errorDevices.length > 0) {
    warnings.push(`${pnp.errorDevices.length} Windows PnP/USB device(s) in Error state`);
  }
  if (providerHealth.summary.openCircuits > 0) {
    warnings.push(`${providerHealth.summary.openCircuits} LLM provider circuit(s) OPEN`);
  }
  if (providerHealth.summary.configured === 0 && !network.reachable) {
    criticals.push("No LLM provider keys configured and network offline");
  }

  let status = "HEALTHY";
  if (criticals.length > 0) status = "CRITICAL";
  else if (warnings.length > 0) status = "DEGRADED";

  const diagnosisLabel =
    status === "CRITICAL"
      ? `🔴 CRITICAL — NOT DEMO-READY (${criticals.join("; ")})`
      : status === "DEGRADED"
        ? `🟡 DEGRADED — DEMO-READY WITH WARNINGS (${warnings.join("; ")})`
        : `🟢 HEALTHY — DEMO-READY (0 defects across disk, RAM, network, browser & providers)`;

  return {
    status,
    diagnosisLabel,
    criticals,
    warnings,
    providerCompact,
    checks: {
      host: `${platform} (${osMod.arch()}) | Node ${process.version}`,
      cpu: `${osMod.cpus()?.length || 1} Cores | ${osMod.cpus()?.[0]?.model || "Multi-Core CPU"}`,
      disk,
      memory,
      network,
      chrome,
      adb,
      pnp,
      providers: providerHealth
    }
  };
}

const REPAIR_ACTIONS = new Set([
  "repair",
  "reset_adb",
  "restart_adapter",
  "enable_device",
  "disable_device"
]);

async function manageDevices(params = {}, options = {}) {
  const action = String(params.action || "status").toLowerCase().trim();
  const target = String(params.target || "all").toLowerCase().trim();
  const deviceId = params.deviceId ? String(params.deviceId).trim() : null;
  const platform = options.platform || process.platform;
  const execFileFn = options.execFileFn || defaultExecFile;
  const execFn = options.execFn || defaultExec;

  // Gate any system-modifying repair behind CONFIRM_REQUIRED
  if (REPAIR_ACTIONS.has(action)) {
    const reason = `System-modifying device action '${action}' on target '${deviceId || target}'.`;
    let approved = params.founderApproved === true || params.approved === true || options.autoApprove === true;
    if (!approved && typeof options.approveCommand === "function") {
      approved = await options.approveCommand(`device_manager:${action} ${deviceId || target}`, reason);
    } else if (!approved && !options.approveCommand) {
      approved = await security.promptApproval(`device_manager:${action} ${deviceId || target}`, reason, {
        cwd: options.rootDir || process.cwd(),
        rl: options.rl,
        autoApprove: options.autoApprove
      });
    }
    if (!approved) {
      return {
        success: false,
        status: "CONFIRM_REQUIRED",
        requiresUserConfirmation: true,
        action,
        message: `🔒 Device repair action '${action}' requires explicit Founder confirmation.`
      };
    }

    // Execute approved repair
    if (action === "reset_adb") {
      try {
        execFileFn("adb", ["kill-server"], { timeout: 3000 });
        const out = execFileFn("adb", ["start-server"], { timeout: 4000 });
        return { success: true, action, output: out || "ADB server restarted." };
      } catch (err) {
        return { success: false, action, error: err.message };
      }
    }

    if (platform !== "win32") {
      return { success: false, action, error: `Repair action '${action}' is only supported on Windows.` };
    }

    if (action === "restart_adapter") {
      if (!deviceId) return { success: false, action, error: "deviceId (adapter name) is required for restart_adapter." };
      try {
        const safeName = deviceId.replace(/['"`$]/g, "");
        const out = execFileFn("powershell", ["-NoProfile", "-Command", `Restart-NetAdapter -Name '${safeName}' -Confirm:$false`], { timeout: 5000 });
        return { success: true, action, adapter: safeName, output: out || "Adapter restarted." };
      } catch (err) {
        return { success: false, action, error: err.message };
      }
    }

    if (action === "enable_device" || action === "disable_device") {
      if (!deviceId) return { success: false, action, error: "deviceId (InstanceId) is required." };
      try {
        const safeId = deviceId.replace(/['"`$]/g, "");
        const psCmd = action === "enable_device" ? "Enable-PnpDevice" : "Disable-PnpDevice";
        const out = execFileFn("powershell", ["-NoProfile", "-Command", `${psCmd} -InstanceId '${safeId}' -Confirm:$false`], { timeout: 5000 });
        return { success: true, action, deviceId: safeId, output: out || `${psCmd} completed.` };
      } catch (err) {
        return { success: false, action, error: err.message };
      }
    }

    if (action === "repair") {
      // Safe repair: restart ADB if target is adb, or scan PnP
      if (target === "adb") {
        try {
          execFileFn("adb", ["kill-server"], { timeout: 3000 });
          execFileFn("adb", ["start-server"], { timeout: 4000 });
          return { success: true, action, target, message: "ADB server restarted cleanly." };
        } catch (err) {
          return { success: false, action, target, error: err.message };
        }
      }
      const pnp = getWindowsPnpErrors({ ...options, platform });
      return {
        success: true,
        action,
        target,
        errorDevicesFound: pnp.errorDevices.length,
        message: pnp.errorDevices.length === 0
          ? "No broken PnP devices found requiring repair."
          : `Found ${pnp.errorDevices.length} error device(s). Pass deviceId with enable_device/restart_adapter to target a specific device.`
      };
    }
  }

  // Read-only inspection: status / list / scan / diagnose
  const adb = getAdbDevices(options);
  const pnpErrors = getWindowsPnpErrors({ ...options, platform });
  let adapters = [];
  if (platform === "win32" && ["all", "bluetooth", "wifi", "audio", "usb"].includes(target)) {
    try {
      const classFilter = target === "bluetooth"
        ? "Bluetooth"
        : target === "wifi"
          ? "Net"
          : target === "audio"
            ? "AudioEndpoint"
            : target === "usb"
              ? "USB"
              : "Bluetooth,Net,AudioEndpoint,USB";
      const raw = execFileFn(
        "powershell",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `Get-PnpDevice -Class ${classFilter} -ErrorAction SilentlyContinue | Select-Object -First 25 FriendlyName, Class, Status, InstanceId | ConvertTo-Json -Compress`
        ],
        { timeout: 3000 }
      ).trim();
      if (raw) {
        const parsed = JSON.parse(raw);
        adapters = Array.isArray(parsed) ? parsed : [parsed];
      }
    } catch (_) {}
  }

  return {
    success: true,
    action,
    target,
    platform,
    adb,
    pnpErrors,
    adapters
  };
}

module.exports = {
  runSystemDoctor,
  manageDevices,
  getDiskHealth,
  getMemoryHealth,
  getNetworkHealth,
  getChromeAvailability,
  getAdbDevices,
  getWindowsPnpErrors,
  parseAdbDevicesOutput,
  REPAIR_ACTIONS
};
