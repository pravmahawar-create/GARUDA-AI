const app = require("./src/app");
const connectDB = require("./src/database/db");
const { initRevenueOperatingCycle } = require("./src/services/revenueOperatingCycleInitializer");
require("dotenv").config();

const PORT = parseInt(process.env.PORT, 10) || (process.env.RENDER ? 10000 : 3000);

// ── KEEP-ALIVE: Prevent Render free-tier cold start ──
// Pings own /health endpoint every 10 min so Render never spins down the process.
const KEEPALIVE_INTERVAL_MS = 10 * 60 * 1000; // 10 minutes
if (String(process.env.GARUDA_KEEPALIVE ?? "true").toLowerCase() !== "false") {
    setInterval(() => {
        const base = `http://localhost:${PORT}`;
        fetch(`${base}/health`).then(r => r.json()).then(d => {
            console.log(`[GARUDA] Keep-alive ping OK — mongo: ${d.database}`);
        }).catch(e => console.warn(`[GARUDA] Keep-alive ping failed: ${e.message}`));
    }, KEEPALIVE_INTERVAL_MS).unref();
    console.log(`[GARUDA] Keep-alive armed — pinging /health every ${KEEPALIVE_INTERVAL_MS / 60000}min`);
}

(async () => {
    // ⚡ BIND IMMEDIATELY: Render health check requires sub-second port binding (0.0.0.0)
    // Never block app.listen() with slow or retrying MongoDB connections!
    app.listen(PORT, "0.0.0.0", async () => {
        console.log(`[GARUDA] GARUDA AI listening immediately on 0.0.0.0:${PORT} (Render Healthcheck Ready)`);

        // Non-blocking Motilal Oswal moAPI auto-login on boot
        try {
            const { motilalAdapter } = require("./src/routes/brokerRoutes");
            if (motilalAdapter && typeof motilalAdapter.ensureAuthenticated === "function") {
                motilalAdapter.ensureAuthenticated().then((authRes) => {
                    if (authRes.authenticated) {
                        console.log(`[GARUDA] Motilal moAPI authenticated (${authRes.source || "TOTP"}) ✓`);
                    } else {
                        console.log(`[GARUDA] Motilal moAPI auto-login skipped: ${authRes.reason}`);
                    }
                }).catch((err) => {
                    console.warn(`[GARUDA] Motilal moAPI auto-login failed (non-blocking): ${err.message}`);
                });
            }
        } catch (e) {
            console.warn("[GARUDA] Motilal moAPI boot hook error:", e.message);
        }

        // Asynchronously connect to MongoDB in background
        let ohlcCloudRecorder = null;
        const startOhlcCloudRecorderIfEnabled = () => {
            if (ohlcCloudRecorder) return;
            const { isCloudRecorderEnabled, createMotilalOhlcCloudRecorder } = require("./src/trading/services/motilalOhlcCloudRecorder");
            if (!isCloudRecorderEnabled()) return;
            try {
                ohlcCloudRecorder = createMotilalOhlcCloudRecorder();
                ohlcCloudRecorder.start();
                process.once("SIGTERM", () => ohlcCloudRecorder && ohlcCloudRecorder.stop());
                process.once("SIGINT", () => ohlcCloudRecorder && ohlcCloudRecorder.stop());
            } catch (e) {
                console.error("[GARUDA] Motilal OHLC cloud recorder boot failed:", e.message);
            }
        };

        const mongoConnected = await connectDB();
        console.log(`[GARUDA] Database status: ${mongoConnected ? "connected" : "degraded"}`);

        // Workers are Mongo-backed; only start when the DB is available.
        // File/Supabase/NVIDIA features (lead-gen, outreach, affiliate, public chat) work regardless.
        try {
            const { startCyberShieldWorker } = require("./src/workers/cybershieldWorker");
            startCyberShieldWorker();
        } catch (e) {
            console.error("[GARUDA] CyberShield worker boot failed:", e.message);
        }

        if (mongoConnected) {
            try { initRevenueOperatingCycle(); console.log("[GARUDA] Revenue operating cycle booted ✓"); } catch (e) { console.error("[GARUDA] revenue operating cycle start failed:", String(e.message).slice(0,300)); }
            try {
                const { bootMarketingOs } = require("./src/services/marketingOs/runtimeManager");
                const mktRec = await bootMarketingOs();
                console.log(`[GARUDA] Marketing OS startup recovery (${mktRec.storageMode}): recovered=${mktRec.recoveredCount} ✓`);
            } catch (e) { console.error("[GARUDA] Marketing OS recovery failed:", e.message); }
        } else {
            console.log("[GARUDA] MongoDB unavailable — Mongo workers skipped. API + lead-gen + outreach + affiliate still live.");
            try {
                const { bootMarketingOs } = require("./src/services/marketingOs/runtimeManager");
                const mktRec = await bootMarketingOs();
                console.log(`[GARUDA] Marketing OS fallback recovery (${mktRec.storageMode}): recovered=${mktRec.recoveredCount} ✓`);
            } catch (e) { console.error("[GARUDA] Marketing OS fallback recovery failed:", e.message); }
            // Heartbeat: retry Mongo + boot workers if reconnected
            let retries = 0;
            const hb = setInterval(async () => {
              if (connectDB.isMongoConnected && connectDB.isMongoConnected()) {
                clearInterval(hb);
                try {
                  initRevenueOperatingCycle();
                  const { bootMarketingOs } = require("./src/services/marketingOs/runtimeManager");
                  await bootMarketingOs();
                  startOhlcCloudRecorderIfEnabled();
                  console.log("[GARUDA] Heartbeat: Mongo reconnected — workers & Marketing OS booted ✓");
                } catch(e){ console.error("[GARUDA] heartbeat boot failed:", e.message); }
              } else if (retries++ < 12) {
                try {
                  const ok = await connectDB();
                  if (ok) {
                    clearInterval(hb);
                    initRevenueOperatingCycle();
                    const { bootMarketingOs } = require("./src/services/marketingOs/runtimeManager");
                    await bootMarketingOs();
                    startOhlcCloudRecorderIfEnabled();
                    console.log("[GARUDA] Heartbeat: reconnect success — workers & Marketing OS booted ✓");
                  }
                } catch {}
              } else { clearInterval(hb); console.log("[GARUDA] Heartbeat: max retries reached"); }
            }, 30000);
        }

        // ── 24/7 Bounty Autonomous Daemon (non-blocking) — SILENCED BY DEFAULT ──
        // Enable only with explicit GARUDA_BOUNTY_DAEMON=true. Default is strictly FALSE.
        // Routine crash and scan alerts to Telegram are disabled to eliminate noise.
        const bountyEnabled = String(process.env.GARUDA_BOUNTY_DAEMON || "false").toLowerCase() === "true";
        if (bountyEnabled) {
            try {
                const { spawn } = require("child_process");
                const path = require("path");
                const daemonPath = path.join(__dirname, "scripts", "bounty-autonomous-daemon.js");
                const interval = process.env.GARUDA_BOUNTY_INTERVAL || "30";
                let bountyRestartCount = 0;
                const spawnBounty = () => {
                    const child = spawn("node", [daemonPath, "--watch", "--interval", interval, "--discover"], {
                        stdio: "inherit",
                        detached: false,
                        env: process.env
                    });
                    child._spawnAt = Date.now();
                    console.log(`[GARUDA] 🦅 Bounty Autonomous Daemon spawned — interval ${interval}m (PID ${child.pid}, restart #${bountyRestartCount})`);
                    child.on("error", e => console.error("[GARUDA] Bounty daemon spawn failed:", e.message));
                    child.on("exit", (code, signal) => {
                        const uptimeSec = ((Date.now() - child._spawnAt)/1000).toFixed(0);
                        console.log(`[GARUDA] Bounty daemon exited code ${code} signal ${signal} uptime ${uptimeSec}s — auto-restart in 30s (silent)`);
                        bountyRestartCount++;
                        setTimeout(spawnBounty, 30000);
                    });
                    return child;
                };
                spawnBounty();
            } catch (e) { console.error("[GARUDA] Bounty daemon boot failed:", e.message); }
        } else {
            console.log("[GARUDA] Bounty daemon idle — set GARUDA_BOUNTY_DAEMON=true to enable");
        }

        // ── 24/7 Agency White-Label Auto-Dispatch — SILENCED BY DEFAULT ──
        // Enable only with explicit GARUDA_AGENCY_DAEMON=true. Default is strictly FALSE.
        // Telegram notifications removed to prevent repetitive routine alerts.
        const agencyEnabled = String(process.env.GARUDA_AGENCY_DAEMON || "false").toLowerCase() === "true";
        if (agencyEnabled) {
            try {
                const agencyIntervalMs = Number(process.env.GARUDA_AGENCY_INTERVAL_MS) || 24 * 60 * 60 * 1000; // daily
                const fs = require("fs");
                const path = require("path");
                const logPath = path.join(__dirname, "data", "agency-whitelabel-dispatch-log.json");
                const isDue = () => {
                    try {
                        if (!fs.existsSync(logPath)) return true;
                        const logs = JSON.parse(fs.readFileSync(logPath, "utf8"));
                        if (!Array.isArray(logs) || logs.length === 0) return true;
                        const last = logs[logs.length - 1];
                        const lastTs = new Date(last.timestamp).getTime();
                        return (Date.now() - lastTs) > (23 * 60 * 60 * 1000); // 23h grace
                    } catch { return true; }
                };
                const runAgencyDispatch = () => {
                    if (!isDue()) {
                        console.log("[GARUDA] 🏢 Agency dispatch skipped — already dispatched within 24h (dedup guard)");
                        return;
                    }
                    const { spawn } = require("child_process");
                    const scriptPath = path.join(__dirname, "scripts", "dispatch-agency-whitelabel.js");
                    const child = spawn("node", [scriptPath], { stdio: "inherit", env: process.env });
                    child.on("error", e => console.error("[GARUDA] Agency dispatch spawn failed:", e.message));
                    child.on("exit", code => {
                        console.log(`[GARUDA] Agency dispatch completed code ${code} (silent)`);
                    });
                    console.log(`[GARUDA] 🏢 Agency dispatch triggered (PID ${child.pid})`);
                };
                setTimeout(runAgencyDispatch, 90 * 1000);
                setInterval(runAgencyDispatch, agencyIntervalMs);
                console.log(`[GARUDA] 🏢 Agency daemon armed (silent, GARUDA_AGENCY_DAEMON=true)`);
            } catch (e) { console.error("[GARUDA] Agency daemon boot failed:", e.message); }
        } else {
            console.log("[GARUDA] Agency daemon idle — set GARUDA_AGENCY_DAEMON=true to enable");
        }

        // ── 24/7 Cloud Radar Reply Monitor Daemon (Render Cloud 24/7) ──
        const radarMonitorEnabled = String(process.env.GARUDA_RADAR_MONITOR ?? "true").toLowerCase() === "true";
        if (radarMonitorEnabled) {
            try {
                const { spawn } = require("child_process");
                const path = require("path");
                const monitorPath = path.join(__dirname, "scripts", "radar", "instant-reply-monitor.js");
                let monitorRestartCount = 0;
                const spawnMonitor = () => {
                    const child = spawn("node", [monitorPath, "--watch"], {
                        stdio: "inherit",
                        detached: false,
                        env: process.env
                    });
                    child._spawnAt = Date.now();
                    console.log(`[GARUDA] 🦅 24/7 Cloud Radar Reply Monitor spawned (PID ${child.pid}, restart #${monitorRestartCount})`);
                    child.on("error", e => console.error("[GARUDA] Cloud reply monitor spawn failed:", e.message));
                    child.on("exit", (code, signal) => {
                        const uptimeSec = ((Date.now() - child._spawnAt)/1000).toFixed(0);
                        console.log(`[GARUDA] Cloud reply monitor exited code ${code} signal ${signal} uptime ${uptimeSec}s — auto-restart in 60s`);
                        monitorRestartCount++;
                        setTimeout(spawnMonitor, 60000);
                    });
                    return child;
                };
                // Initial warm up delay (25s) after server boot
                setTimeout(spawnMonitor, 25000);
            } catch (e) { console.error("[GARUDA] Cloud reply monitor boot failed:", e.message); }
        } else {
            console.log("[GARUDA] Cloud reply monitor idle — set GARUDA_RADAR_MONITOR=true to enable");
        }

        // ── 24/7 Autonomous Social Scouts Fleet (Render Cloud 24x7) ──
        // Disabled by default to protect Founder's personal handles and prevent blank scraping (Rule 2 Directive 4)
        const socialScoutsEnabled = String(process.env.GARUDA_SOCIAL_SCOUTS || "false").toLowerCase() === "true";
        if (socialScoutsEnabled) {
            try {
                const { spawn } = require("child_process");
                const path = require("path");
                const scoutPath = path.join(__dirname, "scripts", "daemons", "master-scout-orchestrator.js");
                let scoutRestartCount = 0;
                const spawnScouts = () => {
                    const child = spawn("node", [scoutPath], {
                        stdio: "inherit",
                        detached: false,
                        env: process.env
                    });
                    child._spawnAt = Date.now();
                    console.log(`[GARUDA] 🦅 24/7 Master Social Scouts spawned on Cloud (PID ${child.pid}, restart #${scoutRestartCount})`);
                    child.on("error", e => console.error("[GARUDA] Master social scouts spawn failed:", e.message));
                    child.on("exit", (code, signal) => {
                        const uptimeSec = ((Date.now() - child._spawnAt)/1000).toFixed(0);
                        console.log(`[GARUDA] Master social scouts exited code ${code} signal ${signal} uptime ${uptimeSec}s — auto-restart in 30s`);
                        scoutRestartCount++;
                        setTimeout(spawnScouts, 30000);
                    });
                    return child;
                };
                // Initial warm up delay (30s) after server boot
                setTimeout(spawnScouts, 30000);
            } catch (e) { console.error("[GARUDA] Master social scouts boot failed:", e.message); }
        } else {
            console.log("[GARUDA] Social scouts daemon idle — set GARUDA_SOCIAL_SCOUTS=true to enable");
        }

        // ── 24/7 Autonomous Revenue Hunter Subsystem (Render Cloud 24x7) — SILENCED BY DEFAULT ──
        // Enable only with explicit GARUDA_REVENUE_HUNTER=true. Default is strictly FALSE.
        const revenueHunterEnabled = String(process.env.GARUDA_REVENUE_HUNTER || "false").toLowerCase() === "true";
        if (revenueHunterEnabled) {
            try {
                const { spawn } = require("child_process");
                const path = require("path");
                const hunterDaemonPath = path.join(__dirname, "scripts", "daemons", "revenue-hunter-cloud-daemon.js");
                let hunterRestartCount = 0;
                const spawnHunter = () => {
                    const child = spawn("node", [hunterDaemonPath], {
                        stdio: "inherit",
                        detached: false,
                        env: process.env
                    });
                    child._spawnAt = Date.now();
                    console.log(`[GARUDA] 🦅 24/7 Autonomous Revenue Hunter spawned on Render Cloud (PID ${child.pid}, restart #${hunterRestartCount})`);
                    child.on("error", e => console.error("[GARUDA] Revenue Hunter spawn failed:", e.message));
                    child.on("exit", (code, signal) => {
                        const uptimeSec = ((Date.now() - child._spawnAt)/1000).toFixed(0);
                        console.log(`[GARUDA] Revenue Hunter exited code ${code} signal ${signal} uptime ${uptimeSec}s — auto-restart in 45s`);
                        hunterRestartCount++;
                        setTimeout(spawnHunter, 45000);
                    });
                    return child;
                };
                // Initial warm up delay (20s) after server boot
                setTimeout(spawnHunter, 20000);
            } catch (e) { console.error("[GARUDA] Revenue Hunter boot failed:", e.message); }
        } else {
            console.log("[GARUDA] Revenue Hunter daemon idle — set GARUDA_REVENUE_HUNTER=true to enable");
        }

        // ── 24/7 HackerOne Email Watcher (Delayed warm up: 25s) ──
        setTimeout(() => {
            try {
                const watcher = require("./src/services/hackerOneEmailWatcher");
                watcher.startWatcher(10 * 60 * 1000);
                console.log("[GARUDA] HackerOne email watcher armed — 10m poll (Zoho)");
            } catch (e) { console.warn("[HackerOneWatcher] init skip", String(e.message).slice(0, 80)); }
        }, 25000);

        // ── 24/7 Overnight Serper Hunters (Delayed warm up: 35s) ──
        const overnightEnabled = String(process.env.GARUDA_OVERNIGHT_HUNTERS || "false").toLowerCase() === "true";
        if (overnightEnabled) {
            setTimeout(() => {
                try {
                    const overnight = require("./src/workers/overnightSerperHuntersWorker");
                    if (overnight.founderApprovedTonight()) {
                        console.log("[GARUDA] Overnight hunters loop starting (SERPER 2500, founder YES tonight)...");
                        overnight.startOvernightLoop();
                    }
                } catch (e) { console.warn("[Overnight] start failed:", String(e.message).slice(0, 100)); }
            }, 35000);
        } else {
            console.log("[GARUDA] Overnight hunters idle — set GARUDA_OVERNIGHT_HUNTERS=true to enable");
        }

        // ── 24/7 Alpha-Quant NIFTY Options Sniper Daemon (Render Cloud 24x7) ──
        // Strictly opt-in to protect Render free/starter quota and avoid blind boot spawn loops
        const quantSniperEnabled = String(process.env.GARUDA_QUANT_SNIPER || "").toLowerCase() === "true";
        if (quantSniperEnabled) {
            try {
                const { spawn } = require("child_process");
                const path = require("path");
                const sniperDaemonPath = path.join(__dirname, "scripts", "daemons", "nifty-options-sniper-daemon.js");
                let sniperRestartCount = 0;
                const spawnSniper = () => {
                    const child = spawn("node", [sniperDaemonPath, "--live"], {
                        stdio: "inherit",
                        detached: false,
                        env: process.env
                    });
                    child._spawnAt = Date.now();
                    console.log(`[GARUDA] 🦅 24/7 Alpha-Quant Sniper Daemon spawned on Render Cloud (PID ${child.pid}, restart #${sniperRestartCount})`);
                    child.on("error", e => console.error("[GARUDA] Alpha-Quant Sniper spawn failed:", e.message));
                    child.on("exit", (code, signal) => {
                        const uptimeSec = ((Date.now() - child._spawnAt)/1000).toFixed(0);
                        console.log(`[GARUDA] Alpha-Quant Sniper exited code ${code} signal ${signal} uptime ${uptimeSec}s — auto-restart in 30s`);
                        sniperRestartCount++;
                        setTimeout(spawnSniper, 30000);
                    });
                    return child;
                };
                // Initial warm up delay (25s) after server boot
                setTimeout(spawnSniper, 25000);
            } catch (e) { console.error("[GARUDA] Alpha-Quant Sniper boot failed:", e.message); }
        } else {
            console.log("[GARUDA] Alpha-Quant Sniper daemon idle — set GARUDA_QUANT_SNIPER=true to enable");
        }

        // ── Autonomous 09:15 AM IST Cloud Quant Pulse Scheduler (Render Cloud 24x7) ──
        try {
            const { defaultCloudScheduler } = require("./src/services/alphaQuant/quantCloudScheduler");
            defaultCloudScheduler.start();
            console.log("[GARUDA] 🦅 Autonomous 09:15 AM IST Alpha-Quant Cloud Scheduler armed.");
        } catch (e) {
            console.error("[GARUDA] Cloud Quant Scheduler boot failed:", e.message);
        }

        // ── 24/7 Autonomous Cloud Market Desk (Render Cloud 24x7) ──
        // Strictly opt-in to prevent blind 30s polling on Render boot
        const cloudMarketDeskEnabled = String(process.env.ENABLE_CLOUD_MARKET_DESK || "").toLowerCase() === "true";
        if (cloudMarketDeskEnabled) {
            try {
                const { defaultCloudMarketDesk } = require("./src/trading/cloud/cloudAutonomousMarketDesk");
                defaultCloudMarketDesk.start();
                console.log("[GARUDA] 🦅 24/7 Autonomous Cloud Market Desk armed.");
            } catch (e) {
                console.error("[GARUDA] Cloud Market Desk boot failed:", e.message);
            }
        } else {
            console.log("[GARUDA] Cloud Market Desk idle — set ENABLE_CLOUD_MARKET_DESK=true to enable");
        }

        // ── Opt-In Motilal MOAPI -> MongoDB 15m OHLC Cloud Recorder (DEFAULT: OFF) ──
        // Starts ONLY when ENABLE_MOTILAL_OHLC_CLOUD_RECORDER=true AND MongoDB is connected
        // (also retried automatically by the heartbeat reconnect loop above).
        if (String(process.env.ENABLE_MOTILAL_OHLC_CLOUD_RECORDER || "false").trim().toLowerCase() === "true") {
            if (mongoConnected) {
                startOhlcCloudRecorderIfEnabled();
            } else {
                console.log("[GARUDA] Motilal OHLC cloud recorder deferred — waiting for MongoDB reconnect.");
            }
        }

        // ── 24/7 Autonomous Outbound Flywheel Daemon (Render Cloud 24x7) ──
        const flywheelEnabled = String(process.env.GARUDA_FLYWHEEL_DAEMON ?? "true").toLowerCase() === "true";
        if (flywheelEnabled) {
            try {
                const { spawn } = require("child_process");
                const path = require("path");
                const flywheelDaemonPath = path.join(__dirname, "scripts", "radar", "autonomous-flywheel-daemon.js");
                let flywheelRestartCount = 0;
                const spawnFlywheel = () => {
                    const child = spawn("node", [flywheelDaemonPath, "--daemon"], {
                        stdio: "inherit",
                        detached: false,
                        env: process.env
                    });
                    child._spawnAt = Date.now();
                    console.log(`[GARUDA] 🦅 24/7 Autonomous Flywheel Daemon spawned on Render Cloud (PID ${child.pid}, restart #${flywheelRestartCount})`);
                    child.on("error", e => console.error("[GARUDA] Autonomous Flywheel spawn failed:", e.message));
                    child.on("exit", (code, signal) => {
                        const uptimeSec = ((Date.now() - child._spawnAt)/1000).toFixed(0);
                        console.log(`[GARUDA] Autonomous Flywheel exited code ${code} signal ${signal} uptime ${uptimeSec}s — auto-restart in 60s`);
                        flywheelRestartCount++;
                        setTimeout(spawnFlywheel, 60000);
                    });
                    return child;
                };
                // Initial warm up delay (45s) after server boot
                setTimeout(spawnFlywheel, 45000);
            } catch (e) { console.error("[GARUDA] Autonomous Flywheel boot failed:", e.message); }
        } else {
            console.log("[GARUDA] Autonomous Flywheel idle — set GARUDA_FLYWHEEL_DAEMON=true to enable");
        }
    });
})();
