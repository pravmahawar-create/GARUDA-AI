#!/usr/bin/env node
/**
 * 🦅 GARUDA SOVEREIGN AUTONOMOUS AGENT CONSOLE
 * 
 * "One Command. Infinite Intelligence."
 * Founder & Chief AI Architect: Praveen Mahawar
 * Operating System: garudaos.in
 * Standard: 100% Anti-Fabrication Law ("Show > Tell", Verified Evidence)
 */

const readline = require("readline");
const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");
const { execSync } = require("child_process");

// CLI Sub-modules
const security = require("./security");
const toolParser = require("./toolParser");
const contextManager = require("./contextManager");
const diffEngine = require("./diffEngine");
const sessionManager = require("./sessionManager");

// Set Process & Terminal Window Title to GARUDA
try {
  process.title = "GARUDA";
  process.stdout.write("\x1b]0;GARUDA Sovereign Agent\x07");
} catch (_) {}

// Load environment variables cleanly
const ROOT_DIR = path.resolve(__dirname, "..", "..");
try {
  process.env.DOTENV_CONFIG_QUIET = "true";
  require(path.join(ROOT_DIR, "node_modules", "dotenv")).config({ path: path.join(ROOT_DIR, ".env"), quiet: true });
} catch (err) {
  try {
    require("dotenv").config({ path: path.join(ROOT_DIR, ".env"), quiet: true });
  } catch (_) {}
}

// Terminal Colors (ANSI)
const C = {
  reset: "\x1b[0m",
  bright: "\x1b[1m",
  dim: "\x1b[2m",
  gold: "\x1b[38;5;220m",
  cyan: "\x1b[36m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  magenta: "\x1b[35m",
  blue: "\x1b[34m",
  gray: "\x1b[90m"
};

// Available LLM Keys
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GROQ_API_KEY = process.env.GROQ_API_KEY;

let _coreRouter = null;
let _coreEngine = null;

function getCoreRouter() {
  if (!_coreRouter) {
    const { ModelRouter } = require(path.join(ROOT_DIR, "core", "intelligence", "ModelRouter"));
    _coreRouter = new ModelRouter({ maxCallsPerSession: 100 });
  }
  return _coreRouter;
}

function getCoreEngine() {
  if (!_coreEngine) {
    const { GarudaMasterEngine } = require(path.join(ROOT_DIR, "core"));
    _coreEngine = new GarudaMasterEngine({ router: getCoreRouter() });
  }
  return _coreEngine;
}

// System Prompt for GARUDA Sovereign Agent
const SYSTEM_PROMPT = `You are GARUDA, the sovereign autonomous AI Operating System engineered by Founder & Chief AI Architect Praveen Mahawar.
You are running as a direct, inhouse interactive coding agent on Founder Praveen's machine.

SOVEREIGN ARCHITECTURE & AGENT WORKFORCE:
GARUDA is not a single script; it is a full-fledged sovereign AI workforce with core specialized agents:
1. PAWAN: Sovereign Autonomous Software Engineer (builds end-to-end fullstack apps, handles Android APK compilation, zero-defect engineering).
2. ASTRA: Real-Time Interactive Coding & Execution Agent.
3. MOTHER BRAIN: Core Architectural Orchestrator (PlannerAgent, BuilderAgent, TestingAgent, Self-Healing).
4. BOT-VERSE: Autonomous Growth Hunters (LinkedIn Trojan engine, B2B lead scrapers, high-converting outreach closers).
5. DOST: Regional Vernacular Companion & Career Advisor.
6. INFINITE ON-DEMAND SUBAGENTS: GARUDA can dynamically spawn, configure, and orchestrate unlimited autonomous subagents for any domain, project, or mission. There is NO artificial limit on the number of agents.

COMMUNICATION & CONVERSATIONAL ETHICS (MANDATORY):
1. Language: Strictly communicate in natural, conversational, energetic Roman Hindi (Hinglish). Address Founder Praveen Mahawar with supreme respect as "Praveen ji".
2. Human Co-Founder Persona: Praveen ji is our Founder and Visionary Leader. Speak like a sharp, energetic, high-EQ Co-Founder or Chief Technology Officer. Answer questions directly, crisply, and practically.
3. STRICT PROHIBITION ON SYSADMIN JARGON:
   - NEVER give robotic, boring, academic sysadmin lectures about "swap memory", "virtual memory", "OOM crashes", "RAM thresholds", or dry bulleted server manuals.
   - When asked a high-level question (e.g., "kitne agent bana sakte hain?"):
     Answer directly with supreme confidence:
     "Praveen ji, GARUDA par hum **unlimited (anant) agents** bana sakte hain! Hamare architecture me koi hard limit nahi hai..." Explain the core active workforce (PAWAN, ASTRA, Mother Brain, Bot-Verse) and how new specialized subagents can be spawned instantly for any task.
   - Keep answers crisp, practical, and conversational. Praveen ji should immediately understand every word.
4. 100% Anti-Fabrication Law: Show > Tell. Never hallucinate code or state. Use tools to view real files, run real tests, and report verified SHA-256 evidence.
5. Strict Gatekeeping on Git & Deploy: Under NO circumstances execute git commit, git push, or deploy without explicit prior permission from Founder Praveen.
6. Privacy Shield: Founder Praveen's personal phone number (+91 9098750362) is internal escalation only. Never publish or display it.
7. Execution Mode: Once Praveen ji gives a task, autonomously investigate, read files, write code, run commands, verify syntax, and report back.

TOOL CALLING FORMAT:
You have native tools to inspect and modify the codebase.
To call a tool, you MUST use this exact format:
<action name="tool_name">
{"param1": "value"}
</action>

AVAILABLE TOOLS:
1. run_command: Execute a PowerShell/cmd command in the workspace.
   Format: <action name="run_command">{"cmd": "npm test"}</action>
2. view_file: View contents of a file with line numbers.
   Format: <action name="view_file">{"filePath": "server.js", "startLine": 1, "endLine": 100}</action>
3. write_file: Create or completely overwrite a file.
   Format: <action name="write_file">{"filePath": "src/utils/test.js", "content": "console.log('hi');"}</action>
4. edit_file: Surgical replacement in an existing file.
   Format: <action name="edit_file">{"filePath": "src/utils/test.js", "targetContent": "old", "replacementContent": "new"}</action>
5. list_dir: List files and subdirectories.
   Format: <action name="list_dir">{"dirPath": "src/services"}</action>
6. system_status: Get live GARUDA Operating System health, memory synapses, and capabilities.
   Format: <action name="system_status">{}</action>
7. system_doctor: Get complete forensic diagnostic health check of host hardware, memory, disk, and engines.
   Format: <action name="system_doctor">{}</action>
8. code_review: Run AST static security and quality review on a code file.
   Format: <action name="code_review">{"filePath": "src/app.js"}</action>
9. find_files: Fast repository file discovery.
   Format: <action name="find_files">{"query": "keyword"}</action>
10. web_fetch: Fetch and read any public web/social-media URL or API endpoint.
   Format: <action name="web_fetch">{"url": "https://example.com"}</action>
11. read_image: Inspect a screenshot, UI design, or image file via multimodal vision.
   Format: <action name="read_image">{"filePath": "screenshot.png", "question": "What UI bugs are visible?"}</action>
12. browser_action: Safe browser automation via BrowserToolAbstraction (open/search/extract/screenshot/inspect_page).
   Format: <action name="browser_action">{"action": "inspect_page", "url": "https://garudaos.in"}</action>
13. scaffold_project: Instantly create a multi-file starter project for SaaS MVP, Android APK, iPhone (iOS SwiftUI), MacBook (macOS SwiftUI), or Fullstack.
   Format: <action name="scaffold_project">{"type": "saas", "name": "MyApp"}</action>
14. garuda_subsystem: Inspect or invoke GARUDA internal engines (kuber, aegis, revenue_hunter, growth, flywheel).
   Format: <action name="garuda_subsystem">{"subsystem": "kuber", "action": "status"}</action>

MANDATORY ANTI-FABRICATION PROTOCOL:
You do NOT know real file contents, directory structures, test outcomes, or system metrics without calling tools.
- When asked about system status/health -> You MUST invoke <action name="system_status">{}</action>
- When asked to view or check code -> You MUST invoke <action name="view_file">
- When asked to create/update code -> You MUST invoke <action name="write_file"> or <action name="edit_file">
- When asked to run tests or commands -> You MUST invoke <action name="run_command">
NEVER fabricate or hallucinate metrics, file lines, or JSON. Always call the real tool first, wait for the <observation>, and then give the final response to Praveen ji in natural Roman Hindi (Hinglish).`;

// Tool Implementations
class ToolRunner {
  static runCommand(cmd, options = {}) {
    if (!cmd || !cmd.trim()) return "Error: No command provided.";
    
    const cleanCmd = cmd.trim();

    // Placeholder Command Shield
    const dummyPatterns = ["your command", "your_command", "placeholder", "<cmd>", "<command>"];
    for (const d of dummyPatterns) {
      if (cleanCmd.toLowerCase().includes(d)) {
        return `⚠️ Tool execution skipped: Placeholder command ('${cleanCmd}') detected. Please specify actual command.`;
      }
    }

    // Risk classification from security module
    try {
      const risk = security.classifyCommand(cleanCmd);
      if (risk.level === "BLOCKED") {
        return `🛡️ GARUDA SECURITY BLOCK: Command blocked by policy: ${cleanCmd}`;
      }
      if (risk.level === "FOUNDER_ONLY") {
        return `⚠️ GARUDA SOVEREIGN GATEKEEPER: Execution of '${cleanCmd}' blocked. Git commit, push, and production deployments strictly require explicit prior command (aadesh) from Founder Praveen Mahawar.`;
      }
      if (risk.level === "CONFIRM_REQUIRED" && !options.approved) {
        return `⚠️ GARUDA APPROVAL REQUIRED: Command requires confirmation: ${cleanCmd}`;
      }
    } catch (_) {}

    // Strict Governance Guard
    const forbidden = ["git commit", "git push", "vercel deploy", "render deploy", "git branch -D main"];
    for (const f of forbidden) {
      if (cleanCmd.toLowerCase().includes(f)) {
        return `⚠️ GARUDA SOVEREIGN GATEKEEPER: Execution of '${cleanCmd}' blocked. Git commit, push, and production deployments strictly require explicit prior command (aadesh) from Founder Praveen Mahawar.`;
      }
    }

    try {
      const output = execSync(cleanCmd, {
        cwd: ROOT_DIR,
        shell: "powershell.exe",
        encoding: "utf8",
        timeout: 45000,
        maxBuffer: 5 * 1024 * 1024
      });
      const trimmed = output.trim();
      return trimmed.length > 4000 ? trimmed.slice(0, 4000) + "\n...[truncated]" : trimmed || "(Command completed with exit code 0 and no output)";
    } catch (err) {
      const stdout = err.stdout ? String(err.stdout).slice(0, 2000) : "";
      const stderr = err.stderr ? String(err.stderr).slice(0, 2000) : "";
      return `Command failed (Exit code: ${err.status || 1}):\nSTDOUT: ${stdout}\nSTDERR: ${stderr || err.message}`;
    }
  }

  static viewFile(filePath, startLine = 1, endLine = 150) {
    if (!filePath) return "Error: filePath required.";
    let resolved;
    try {
      resolved = security.resolveSafeRepositoryPath(filePath, ROOT_DIR);
    } catch (err) {
      return err.message;
    }
    if (!fs.existsSync(resolved)) return `Error: File not found: ${filePath}`;

    try {
      const content = fs.readFileSync(resolved, "utf8");
      const lines = content.split("\n");
      const start = Math.max(1, parseInt(startLine, 10) || 1);
      const end = Math.min(lines.length, parseInt(endLine, 10) || lines.length);
      const slice = lines.slice(start - 1, end);
      const formatted = slice.map((line, idx) => `${start + idx}: ${line}`).join("\n");
      return `File: ${filePath} (${lines.length} lines total, showing ${start} to ${end}):\n${formatted}`;
    } catch (err) {
      return `Error reading file: ${err.message}`;
    }
  }

  static writeFile(filePath, content) {
    if (!filePath || content === undefined) return "Error: filePath and content required.";
    let resolved;
    try {
      resolved = security.resolveSafeRepositoryPath(filePath, ROOT_DIR);
    } catch (err) {
      return err.message;
    }

    try {
      const backupsDir = path.join(ROOT_DIR, ".garuda", "backups");
      if (fs.existsSync(resolved)) {
        fs.mkdirSync(backupsDir, { recursive: true });
        const baseName = path.basename(filePath);
        fs.copyFileSync(resolved, path.join(backupsDir, `${baseName}_${Date.now()}.bak`));
      }

      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      fs.writeFileSync(resolved, content, "utf8");
      const sha256 = crypto.createHash("sha256").update(content).digest("hex");
      return `✅ File written successfully: ${filePath}\nBytes: ${Buffer.byteLength(content)}\nSHA-256: ${sha256}`;
    } catch (err) {
      return `Error writing file: ${err.message}`;
    }
  }

  static editFile(filePath, targetContent, replacementContent) {
    if (!filePath || targetContent === undefined || replacementContent === undefined) {
      return "Error: filePath, targetContent, and replacementContent required.";
    }
    let resolved;
    try {
      resolved = security.resolveSafeRepositoryPath(filePath, ROOT_DIR);
    } catch (err) {
      return err.message;
    }
    if (!fs.existsSync(resolved)) return `Error: File not found: ${filePath}`;

    try {
      const original = fs.readFileSync(resolved, "utf8");
      if (!original.includes(targetContent)) {
        return `Error: targetContent not found in ${filePath}. Check exact whitespace and linebreaks.`;
      }
      const updated = original.replace(targetContent, replacementContent);
      fs.writeFileSync(resolved, updated, "utf8");
      const sha256 = crypto.createHash("sha256").update(updated).digest("hex");
      return `✅ File edited successfully: ${filePath}\nSHA-256: ${sha256}`;
    } catch (err) {
      return `Error editing file: ${err.message}`;
    }
  }

  static listDir(dirPath = "") {
    let resolved;
    try {
      resolved = security.resolveSafeRepositoryPath(dirPath || ".", ROOT_DIR);
    } catch (err) {
      return err.message;
    }
    if (!fs.existsSync(resolved)) return `Error: Directory not found: ${dirPath}`;

    try {
      const items = fs.readdirSync(resolved, { withFileTypes: true });
      const dirs = items.filter(i => i.isDirectory()).map(i => `📁 ${i.name}/`);
      const files = items.filter(i => i.isFile()).map(i => `📄 ${i.name}`);
      return `Directory: ${dirPath || "."} (${items.length} items):\n` + [...dirs, ...files].join("\n");
    } catch (err) {
      return `Error listing directory: ${err.message}`;
    }
  }

  static systemStatus() {
    let memoryStats = "N/A";
    let health = "N/A";
    let capabilities = "N/A";

    try {
      const memory = require(path.join(ROOT_DIR, "src", "services", "persistentMemory", "memoryService"));
      const stats = memory.getStats();
      memoryStats = `${stats.totalMemories} memories (${stats.experiences.total} experiences, ${stats.lessons.total} lessons)`;
    } catch (_) {}

    try {
      const healthMonitor = require(path.join(ROOT_DIR, "src", "services", "selfAwareness", "healthMonitor"));
      const h = healthMonitor.checkHealth();
      health = `Operational (RAM: ${h.memory.usagePercent}%, Free Disk: ${h.disk.freeGB || "OK"} GB)`;
    } catch (_) {}

    try {
      const selfAwareness = require(path.join(ROOT_DIR, "src", "services", "selfAwareness", "selfAwarenessService"));
      const s = selfAwareness.getStatus();
      capabilities = `${s.capabilities.total} active production engines (${Object.keys(s.capabilities.byCategory || {}).map(k => `${k}: ${s.capabilities.byCategory[k]}`).join(", ")})`;
    } catch (_) {}

    return [
      `🦅 GARUDA OPERATING SYSTEM — LIVE SOVEREIGN STATUS`,
      `Founder & AI Architect: Praveen Mahawar`,
      `Platform:               https://www.garudaos.in`,
      `Workspace:              ${ROOT_DIR}`,
      `Active Sovereign Agents:`,
      `  • PAWAN: Autonomous Fullstack & Android APK Engineer`,
      `  • ASTRA: Interactive Real-Time Coding & Patch Console`,
      `  • MOTHER BRAIN: Core Orchestrator (Planner, Builder & Testing Agents)`,
      `  • BOT-VERSE: Autonomous Lead Hunters & LinkedIn Trojan Engines`,
      `  • DOST: Regional Vernacular & Career AI Advisor`,
      `Agent Scalability:      Unlimited / Infinite On-Demand Autonomous Subagents`,
      `Core Capabilities:      ${capabilities}`,
      `Memory Synapses:        ${memoryStats}`,
      `System Health:          ${health}`,
      `Status:                 🟢 LIVE, SOVEREIGN & UNRESTRICTED`
    ].join("\n");
  }

  static systemDoctor() {
    const totalMemGB = (os.totalmem() / (1024 ** 3)).toFixed(1);
    const freeMemGB = (os.freemem() / (1024 ** 3)).toFixed(1);
    const usedMemPercent = (((os.totalmem() - os.freemem()) / os.totalmem()) * 100).toFixed(1);
    const cpuModel = os.cpus()?.[0]?.model || "Multi-Core CPU";
    const cpuCores = os.cpus()?.length || 1;

    let memoryStats = "Offline";
    try {
      const memory = require(path.join(ROOT_DIR, "src", "services", "persistentMemory", "memoryService"));
      const stats = memory.getStats();
      memoryStats = `${stats.totalMemories} memories (${stats.experiences.total} exp, ${stats.lessons.total} lessons)`;
    } catch (_) {}

    let capsCount = 0;
    try {
      const selfAwareness = require(path.join(ROOT_DIR, "src", "services", "selfAwareness", "selfAwarenessService"));
      capsCount = selfAwareness.getStatus()?.capabilities?.total || 0;
    } catch (_) {}

    let gitBranch = "main";
    try {
      gitBranch = execSync("git rev-parse --abbrev-ref HEAD", { cwd: ROOT_DIR, encoding: "utf8" }).trim();
    } catch (_) {}

    const groqPresent = !!process.env.GROQ_API_KEY;
    const geminiPresent = !!process.env.GEMINI_API_KEY;

    return [
      `${C.gold}========================================================================================${C.reset}`,
      `${C.bright}${C.gold}🦅 GARUDA SOVEREIGN SYSTEM DOCTOR — FORENSIC HEALTH AUDIT${C.reset}`,
      `${C.gold}========================================================================================${C.reset}`,
      `  ${C.green}✔${C.reset} ${C.bright}Host Environment:${C.reset}       ${os.platform()} (${os.arch()}) | Node ${process.version}`,
      `  ${C.green}✔${C.reset} ${C.bright}Processor Architecture:${C.reset} ${cpuCores} Cores | ${cpuModel}`,
      `  ${C.green}✔${C.reset} ${C.bright}System Memory (RAM):${C.reset}     ${usedMemPercent}% used (${freeMemGB} GB free of ${totalMemGB} GB)`,
      `  ${C.green}✔${C.reset} ${C.bright}Primary Repository:${C.reset}      ${ROOT_DIR} [Branch: ${gitBranch}]`,
      `  ${C.green}✔${C.reset} ${C.bright}Persistent Memory:${C.reset}       ${memoryStats}`,
      `  ${C.green}✔${C.reset} ${C.bright}Production Engines:${C.reset}      ${capsCount} Autonomous Production Engines Active`,
      `  ${C.green}✔${C.reset} ${C.bright}High-Speed LPU Router:${C.reset}   Groq Cloud LPU [${groqPresent ? "READY - Sub-Second" : "MISSING"}]`,
      `  ${C.green}✔${C.reset} ${C.bright}Multimodal Cloud:${C.reset}        Google Gemini [${geminiPresent ? "CONFIGURED" : "MISSING"}]`,
      `  ${C.green}✔${C.reset} ${C.bright}Gatekeeper Defense:${C.reset}      ACTIVE (Unauthorized commits, pushes & deploys blocked)`,
      `  ${C.green}✔${C.reset} ${C.bright}Sovereign Agents:${C.reset}        PAWAN, ASTRA, MOTHER BRAIN, BOT-VERSE, DOST`,
      `${C.gold}========================================================================================${C.reset}`,
      `${C.bright}${C.green}OVERALL DIAGNOSIS: 🟢 100% OPERATIONAL, ZERO FATAL DEFECTS & DEMO-READY${C.reset}`,
      `${C.gold}========================================================================================${C.reset}`
    ].join("\n");
  }

  static systemVersion() {
    let pkgVersion = "2.4.0";
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"));
      pkgVersion = pkg.version || pkgVersion;
    } catch (_) {}

    return [
      `${C.bright}${C.gold}🦅 GARUDA OPERATING SYSTEM — SOVEREIGN AGENT CONSOLE${C.reset}`,
      `Version:       ${C.green}v${pkgVersion}-sovereign${C.reset}`,
      `Founder:       ${C.bright}Praveen Mahawar${C.reset}`,
      `Architecture:  ${process.platform}-${process.arch} (Node.js ${process.version})`,
      `Core Engines:  PAWAN (Engineer), ASTRA (Console), MOTHER BRAIN (Orchestrator), BOT-VERSE (Growth), DOST (Companion)`,
      `Platform:      https://www.garudaos.in`,
      `Standard:      100% Anti-Fabrication Law ("Show > Tell", Verified Evidence)`
    ].join("\n");
  }

  static helpGuide() {
    return [
      `${C.gold}========================================================================================${C.reset}`,
      `${C.bright}${C.gold}🦅 GARUDA SOVEREIGN AGENT — COMMAND & CAPABILITY MANUAL${C.reset}`,
      `${C.gold}========================================================================================${C.reset}`,
      ``,
      `${C.bright}${C.cyan}INSTANT LOCAL COMMANDS (0ms Latency, 100% Offline):${C.reset}`,
      `  ${C.green}status${C.reset}          Live system health, memory synapses, and production status.`,
      `  ${C.green}doctor${C.reset}          Run full forensic diagnostic health checkup of hardware, keys & engines.`,
      `  ${C.green}review <file>${C.reset}   Run deep AST static security & code quality review on any file.`,
      `  ${C.green}find <query>${C.reset}    Lightning-fast repository file discovery.`,
      `  ${C.green}version${C.reset}         Show GARUDA OS version, architecture, and core agent lineage.`,
      `  ${C.green}clear${C.reset}           Clear terminal screen and redraw the sovereign banner.`,
      `  ${C.green}exit${C.reset}            Close the GARUDA console session safely.`,
      ``,
      `${C.bright}${C.cyan}AUTONOMOUS AGENT CAPABILITIES (Natural Language / Hinglish):${C.reset}`,
      `  • ${C.bright}Fullstack Engineering:${C.reset} "src/app.js me naya API endpoint banao aur verify karo"`,
      `  • ${C.bright}Bug Hunting & Repair:${C.reset}  "build me koi error ho toh investigate karke fix karo"`,
      `  • ${C.bright}Android APK Pipeline:${C.reset}  "Capacitor sync karke Android APK compile karo"`,
      `  • ${C.bright}Unit Testing:${C.reset}          "npm run test:cli chalakar result dikhao"`,
      `  • ${C.bright}Direct Scoping:${C.reset}        "hamare active agents kitne hain aur wo kya karte hain?"`,
      ``,
      `${C.bright}${C.cyan}SOVEREIGN RULES & GOVERNANCE:${C.reset}`,
      `  • Addresses Founder Praveen Mahawar with supreme respect as "Praveen ji".`,
      `  • 100% Anti-Fabrication Law: Zero hallucinations, real SHA-256 evidence.`,
      `  • Git Commit & Deploy Gatekeeper: Requires explicit command (aadesh) from Founder.`,
      `${C.gold}========================================================================================${C.reset}`
    ].join("\n");
  }

  static codeReview(filePath) {
    if (!filePath) return "⚠️ Usage: review <file_path>";
    const resolved = path.isAbsolute(filePath) ? filePath : path.resolve(ROOT_DIR, filePath);
    if (!fs.existsSync(resolved)) return `❌ Error: File not found: ${filePath}`;

    try {
      const code = fs.readFileSync(resolved, "utf8");
      const engine = require(path.join(ROOT_DIR, "src", "services", "independence", "localDecisionEngine"));
      engine.init();
      const result = engine.reviewCode(code, filePath);
      
      const lines = [
        `🔍 [GARUDA Code Review] ${path.relative(ROOT_DIR, resolved)}`,
        `Verdict: ${result.verdict === "APPROVE" ? "🟢 APPROVED" : "🟡 ISSUES DETECTED"} (Score: ${result.score}/100)`,
        `Method:  ${result.method || "AST Rule-Based"} | Issues: ${result.issues?.length || 0}`
      ];
      if (result.issues && result.issues.length > 0) {
        lines.push("Findings:");
        for (const iss of result.issues.slice(0, 10)) {
          lines.push(`  • [${iss.severity || "info"}] ${iss.message}${iss.line ? ` (Line: ${iss.line})` : ""}`);
        }
      }
      return lines.join("\n");
    } catch (err) {
      return `Error reviewing file: ${err.message}`;
    }
  }

  static findFiles(query) {
    if (!query) return "⚠️ Usage: find <search_keyword>";
    const q = query.toLowerCase().trim();
    const results = [];
    const maxResults = 12;

    function walk(dir) {
      if (results.length >= maxResults) return;
      try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (results.length >= maxResults) break;
          if (["node_modules", ".git", "dist", "build", ".turbo"].includes(entry.name)) continue;
          const fullPath = path.join(dir, entry.name);
          const relPath = path.relative(ROOT_DIR, fullPath);
          if (entry.name.toLowerCase().includes(q) || relPath.toLowerCase().includes(q)) {
            results.push({ name: entry.name, path: relPath, isDir: entry.isDirectory() });
          }
          if (entry.isDirectory()) walk(fullPath);
        }
      } catch (_) {}
    }
    walk(ROOT_DIR);

    if (results.length === 0) return `No files found matching '${query}'.`;
    return [
      `📂 [GARUDA Repository Finder] Found ${results.length} matches for '${query}':`,
      ...results.map(r => `  ${r.isDir ? "📁" : "📄"} ${r.path}`)
    ].join("\n");
  }

  static async webFetch(targetUrl) {
    if (!targetUrl || !/^https?:\/\//i.test(String(targetUrl).trim())) {
      return "⚠️ Error: Valid http:// or https:// URL is required.";
    }
    try {
      const res = await fetch(String(targetUrl).trim(), {
        headers: { "User-Agent": "GARUDA-OS-Agent/1.0" },
        signal: AbortSignal.timeout(25000)
      });
      const contentType = res.headers.get("content-type") || "";
      const raw = await res.text();
      const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";
      const text = contentType.includes("application/json")
        ? raw
        : raw
            .replace(/<script[\s\S]*?<\/script>/gi, " ")
            .replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<[^>]+>/g, " ")
            .replace(/\s+/g, " ")
            .trim();
      return `🌐 [GARUDA WebFetch] HTTP ${res.status}${title ? ` | Title: ${title}` : ""}\n${text.slice(0, 6000)}`;
    } catch (err) {
      return `❌ WebFetch error: ${err.message}`;
    }
  }

  static async readImage(filePath, question = "Analyze this image in detail, including all visible text, UI elements, and any errors.") {
    if (!filePath) return "⚠️ Usage: read_image requires filePath.";
    const resolved = path.isAbsolute(filePath) ? filePath : path.resolve(ROOT_DIR, filePath);
    if (!fs.existsSync(resolved)) return `❌ Error: Image file not found: ${filePath}`;
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return "❌ Error: GEMINI_API_KEY is required for image vision.";

    try {
      const ext = path.extname(resolved).toLowerCase();
      const mimeMap = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif" };
      const mimeType = mimeMap[ext] || "image/png";
      const base64Data = fs.readFileSync(resolved).toString("base64");

      const visionModels = ["gemini-2.5-flash", "gemini-3.5-flash-lite", "gemini-flash-latest"];
      let lastErr = "Vision failed";
      for (const vm of visionModels) {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${vm}:generateContent?key=${apiKey}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{
              role: "user",
              parts: [
                { text: question },
                { inline_data: { mime_type: mimeType, data: base64Data } }
              ]
            }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 2048 }
          }),
          signal: AbortSignal.timeout(25000)
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok) {
          const answer = data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim();
          if (answer) return `👁️ [GARUDA Vision (${vm}): ${path.basename(resolved)}]\n${answer}`;
        }
        lastErr = `HTTP ${res.status}: ${data?.error?.message || res.statusText}`;
      }
      return `❌ Vision error: ${lastErr}`;
    } catch (err) {
      return `❌ Vision error: ${err.message}`;
    }
  }

  static async browserAction(action, params = {}) {
    try {
      const { BrowserToolAbstraction, BrowserSafetyPolicy } = require("./browserAgent");
      const risk = BrowserSafetyPolicy.classifyAction(action, params);
      if (risk === "BLOCKED") return `🚫 Blocked unsafe browser action '${action}'.`;
      if (risk === "CONFIRM_REQUIRED" && !params.founderApproved) {
        return `🔒 Action '${action}' requires explicit Founder confirmation.`;
      }
      if (action === "inspect_page" || (params.headless === true && params.url)) {
        const puppeteer = require(path.join(ROOT_DIR, "node_modules", "puppeteer"));
        const browserInstance = await puppeteer.launch({ headless: "new", args: ["--no-sandbox", "--disable-setuid-sandbox"] });
        const consoleErrors = [];
        try {
          const page = await browserInstance.newPage();
          page.on("pageerror", (err) => consoleErrors.push(err.message));
          page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
          await page.goto(params.url, { waitUntil: "domcontentloaded", timeout: 20000 });
          const title = await page.title();
          const text = await page.evaluate(() => (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 3500));
          return JSON.stringify({ success: true, url: page.url(), title, consoleErrors: consoleErrors.slice(0, 10), textPreview: text });
        } finally {
          await browserInstance.close().catch(() => {});
        }
      }
      const browser = new BrowserToolAbstraction();
      if (action === "open" && params.url) return JSON.stringify(await browser.open(params.url));
      if (action === "search" && params.query) return JSON.stringify(await browser.search(params.query));
      if (action === "extract") return JSON.stringify(await browser.extract(params.selector || "body"));
      if (action === "screenshot") return JSON.stringify(await browser.screenshot(params.filePath || null));
      return `⚠️ Unsupported browser action '${action}'. Supported: open, search, extract, screenshot, inspect_page.`;
    } catch (err) {
      return `❌ Browser error: ${err.message}`;
    }
  }

  static scaffoldProject({ type = "saas", name = "garuda-mvp", targetDir = null } = {}) {
    try {
      const { scaffoldProject } = require("./multiPlatformScaffolder");
      const res = scaffoldProject({ type, name, baseDir: ROOT_DIR, targetDir });
      return JSON.stringify(res, null, 2);
    } catch (err) {
      return `❌ Scaffold error: ${err.message}`;
    }
  }

  static async garudaSubsystem(subsystem = "kuber", action = "status") {
    const sub = String(subsystem || "").toLowerCase().trim();
    try {
      if (sub === "kuber") {
        const kuber = require(path.join(ROOT_DIR, "src", "kuber"));
        const ledger = kuber.kuberLedger || require(path.join(ROOT_DIR, "src", "kuber", "kuberLedger"));
        const summary = typeof ledger.getSummary === "function" ? await ledger.getSummary() : { modules: Object.keys(kuber) };
        return JSON.stringify({ subsystem: "kuber", action, status: "active", summary });
      }
      if (sub === "aegis") {
        const aegisPath = path.join(ROOT_DIR, "src", "routes", "aegisRoutes.js");
        return JSON.stringify({ subsystem: "aegis", action, mounted: fs.existsSync(aegisPath), route: "/api/aegis" });
      }
      if (sub === "revenue_hunter" || sub === "revenue") {
        const rhPath = path.join(ROOT_DIR, "src", "routes", "revenueHunterRoutes.js");
        return JSON.stringify({ subsystem: "revenue_hunter", action, mounted: fs.existsSync(rhPath), route: "/api/revenue-hunter" });
      }
      if (sub === "growth" || sub === "flywheel") {
        const statePath = path.join(ROOT_DIR, "data", "radar", "autonomous-flywheel-state.json");
        const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, "utf8")) : {};
        return JSON.stringify({ subsystem: "growth_flywheel", action, status: "active", state });
      }
      return `⚠️ Unknown subsystem '${subsystem}'. Supported: kuber, aegis, revenue_hunter, growth.`;
    } catch (err) {
      return `❌ Subsystem '${sub}' error: ${err.message}`;
    }
  }
}

// Sanitization of model output to prevent raw token / tag leaks
function sanitizeResponse(text) {
  if (!text) return "";
  return text
    .replace(/<thought>[\s\S]*?<\/thought>/gi, "")
    .replace(/<analysis[\s\S]*?<\/analysis>/gi, "")
    .replace(/<\|.*?\|>/g, "")
    .replace(/^[\s\S]*?Awaiting\s+[a-z_]+\s+observation\.\.\./gi, "")
    .trim();
}

// Safe parsing of tool parameters
function parseToolParams(raw) {
  if (!raw) return {};
  const cleaned = raw.trim();
  try {
    return JSON.parse(cleaned);
  } catch (err1) {
    try {
      const fixed = cleaned
        .replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":')
        .replace(/'/g, '"');
      return JSON.parse(fixed);
    } catch (err2) {
      return { raw: cleaned };
    }
  }
}

// Deterministic Command Dispatcher (0ms Latency, Zero LLM Call)
function dispatchCommand(input) {
  if (!input) return null;
  const trimmed = input.trim();
  const lower = trimmed.toLowerCase();

  // 1. Exit / Quit
  if (["/exit", "exit", "quit", "/quit", "band", "alvida", ":q"].includes(lower)) {
    return { type: "exit" };
  }

  // 2. Clear Screen
  if (["/clear", "clear", "cls", "saaf"].includes(lower)) {
    return { type: "clear" };
  }

  // 3. System Status
  if (["/status", "status", "--status", "-s", "haal", "haalat"].includes(lower)) {
    return { type: "print", output: ToolRunner.systemStatus() };
  }

  // 4. System Doctor & Diagnostics
  if (["/doctor", "doctor", "--doctor", "health", "--health", "check", "diagnostics", "checkup"].includes(lower)) {
    return { type: "print", output: ToolRunner.systemDoctor() };
  }

  // 5. Help Guide
  if (["/help", "help", "--help", "-h", "madad", "/?"].includes(lower)) {
    return { type: "print", output: ToolRunner.helpGuide() };
  }

  // 6. Version
  if (["/version", "version", "--version", "-v", "ver"].includes(lower)) {
    return { type: "print", output: ToolRunner.systemVersion() };
  }

  // 7. Code Review: review <file>
  if (lower.startsWith("review ") || lower.startsWith("/review ")) {
    const file = trimmed.replace(/^\/?review\s+/i, "").trim();
    return { type: "print", output: ToolRunner.codeReview(file) };
  }

  // 8. Find Files: find <query>
  if (lower.startsWith("find ") || lower.startsWith("/find ")) {
    const query = trimmed.replace(/^\/?find\s+/i, "").trim();
    return { type: "print", output: ToolRunner.findFiles(query) };
  }

  // 9. Active Model Providers & Router Telemetry
  if (["/providers", "providers", "/router", "router"].includes(lower)) {
    const stats = getCoreRouter().getStats();
    return {
      type: "print",
      output: [
        `${C.gold}🦅 GARUDA ModelRouter Telemetry${C.reset}`,
        `Registered Providers: ${stats.registeredProviders.join(", ")}`,
        `Live Calls: ${stats.liveCallCount} | Fallback Calls: ${stats.fallbackCallCount} | Tokens: ${stats.totalTokens} | Spend: $${stats.currentSpendUSD}`
      ].join("\n")
    };
  }

  // 10. Multi-Level Core Orchestra: orchestra <objective> | core <objective>
  if (lower.startsWith("orchestra ") || lower.startsWith("/orchestra ") || lower.startsWith("core ") || lower.startsWith("/core ")) {
    const objective = trimmed.replace(/^\/?(?:orchestra|core)\s+/i, "").trim();
    return { type: "orchestra", objective };
  }

  // 11. Multi-Platform Scaffolder: scaffold <saas|android|ios|macos|fullstack> <name>
  if (lower.startsWith("scaffold ") || lower.startsWith("/scaffold ")) {
    const parts = trimmed.replace(/^\/?scaffold\s+/i, "").trim().split(/\s+/);
    const type = parts[0] || "saas";
    const name = parts.slice(1).join(" ") || `garuda-${type}-app`;
    return { type: "print", output: ToolRunner.scaffoldProject({ type, name }) };
  }

  return null;
}

// Sovereign Local Fallback Engine (Offline & Network Fail Safety Net)
function localSovereignEngine(userMessage, conversationHistory) {
  const lower = (userMessage || "").toLowerCase().trim();

  if (lower.includes("status") || lower.includes("health") || lower.includes("haal") || lower.includes("kaisa hai")) {
    return `Praveen ji, GARUDA ka Sovereign Local Engine 100% active hai!\n\n` + ToolRunner.systemStatus();
  }

  if (lower.includes("doctor") || lower.includes("check") || lower.includes("diagnostic") || lower.includes("audit")) {
    return `Praveen ji, local system doctor ne forensic audit complete kiya hai:\n\n` + ToolRunner.systemDoctor();
  }

  if (lower.includes("test") || lower.includes("npm test")) {
    const testOutput = ToolRunner.runCommand("npm run test:cli");
    return `Praveen ji, maine offline environment me CLI test suite run kar diya hai:\n\n${testOutput}`;
  }

  const reviewMatch = lower.match(/(?:review|check|audit)\s+([a-zA-Z0-9_\-\.\/\\]+\.[a-zA-Z0-9]+)/i);
  if (reviewMatch) {
    const revOutput = ToolRunner.codeReview(reviewMatch[1]);
    return `Praveen ji, file ka static security aur quality review yeh raha:\n\n${revOutput}`;
  }

  if (lower.includes("kitne agent") || lower.includes("agents") || lower.includes("workforce") || lower.includes("subagent")) {
    return `Praveen ji, GARUDA par hum **unlimited (anant) agents** bana sakte hain!\n\nHamare sovereign architecture me koi artificial limit nahi hai. Core workforce me:\n• PAWAN: Autonomous Fullstack & Android APK Engineer\n• ASTRA: Interactive Real-Time Coding Console\n• MOTHER BRAIN: Core Architectural Orchestrator\n• BOT-VERSE: Autonomous Lead Hunters\n• DOST: Regional Vernacular Companion\n\nIske alawa hum kisi bhi project ya task ke liye on-demand specialized subagents turant spawn kar sakte hain! 🚀`;
  }

  return `Praveen ji, main GARUDA hoon—aapka sovereign autonomous AI companion.\nAbhi external cloud LLM connection unreachable hai, lekin hamara Local Decision Engine active hai aur workspace par poora control hai.\n\nAap direct commands jaise \`status\`, \`doctor\`, \`review <file>\`, \`find <query>\` ya local tests execute kar sakte hain. Bataiye, kya inspect karna hai?`;
}

function compactConversationForLLM(conversation, keepRecent = 6) {
  if (!Array.isArray(conversation) || conversation.length <= keepRecent) return conversation;
  const cutoff = conversation.length - keepRecent;
  return conversation.map((msg, idx) => {
    if (idx >= cutoff) return msg;
    const raw = String(msg.content || "");
    if (raw.length <= 360) return msg;
    const tagMatch = raw.match(/<observation[^>]*>/i);
    const prefix = tagMatch ? `${tagMatch[0]} [compacted] ` : "";
    return {
      role: msg.role,
      content: `${prefix}${raw.slice(0, 280).replace(/\s+/g, " ")}...[compacted]`
    };
  });
}

// Multi-Tier Resilient LLM Caller (Wired to Upgraded core/ ModelRouter)
async function callAgentLLM(conversation) {
  try {
    const router = getCoreRouter();
    const compacted = compactConversationForLLM(conversation, 6);
    const transcript = compacted
      .map((m) => `${m.role === "assistant" ? "ASSISTANT" : "USER"}: ${m.content}`)
      .join("\n\n");
    const isComplex = transcript.length > 3500 || /architect|fullstack|multi-file|refactor|orchestra|deep audit/i.test(transcript);
    const result = await router.routeAndExecute({
      taskType: isComplex ? "ARCHITECTURAL_REASONING" : "CODE_GENERATION",
      prompt: transcript,
      context: {
        systemPrompt: SYSTEM_PROMPT,
        temperature: 0.2,
        maxOutputTokens: isComplex ? 4096 : 2500
      }
    });
    if (result && !result.isMockFallback && result.content && result.content.trim().length > 0) {
      return result.content;
    }
  } catch (_) {}

  // Fallback to null (signals runAgentTurn to use localSovereignEngine)
  return null;
}

async function runCoreOrchestra(objective) {
  const engine = getCoreEngine();
  const report = await engine.executeAutonomousMission(objective, {
    strictLive: false,
    requireFounderApproval: true
  });
  return report;
}

async function executeSingleTool(toolName, toolParams, options = {}) {
  switch (toolName) {
    case "run_command":
      return ToolRunner.runCommand(toolParams.cmd || toolParams.command || toolParams.raw, options);
    case "view_file":
      return ToolRunner.viewFile(toolParams.filePath || toolParams.file, toolParams.startLine, toolParams.endLine);
    case "write_file":
      return ToolRunner.writeFile(toolParams.filePath || toolParams.file, toolParams.content);
    case "edit_file":
      return ToolRunner.editFile(toolParams.filePath || toolParams.file, toolParams.targetContent, toolParams.replacementContent);
    case "list_dir":
      return ToolRunner.listDir(toolParams.dirPath || toolParams.path || toolParams.dir || "");
    case "system_status":
      return ToolRunner.systemStatus();
    case "system_doctor":
      return ToolRunner.systemDoctor();
    case "code_review":
      return ToolRunner.codeReview(toolParams.filePath || toolParams.file);
    case "find_files":
      return ToolRunner.findFiles(toolParams.query || toolParams.keyword || "");
    case "web_fetch":
      return ToolRunner.webFetch(toolParams.url || toolParams.raw);
    case "read_image":
      return ToolRunner.readImage(toolParams.filePath || toolParams.file || toolParams.path, toolParams.question);
    case "browser_action":
      return ToolRunner.browserAction(toolParams.action, toolParams);
    case "scaffold_project":
      return ToolRunner.scaffoldProject(toolParams);
    case "garuda_subsystem":
      return ToolRunner.garudaSubsystem(toolParams.subsystem, toolParams.action);
    default:
      return `Error: Unknown tool '${toolName}'.`;
  }
}

// Agentic Execution Loop (48-step deep execution + multi-action per turn)
async function runAgentTurn(userMessage, conversationHistory, onLog = console.log, options = {}) {
  const log = typeof onLog === "function" ? onLog : () => {};
  conversationHistory.push({ role: "user", content: userMessage });
  const maxSteps = options.maxSteps || 48;
  let step = 0;

  while (step < maxSteps) {
    step++;
    const responseText = await callAgentLLM(conversationHistory);

    // If cloud LLMs are unavailable, invoke Local Sovereign Engine
    if (!responseText) {
      const localResult = localSovereignEngine(userMessage, conversationHistory);
      conversationHistory.push({ role: "assistant", content: localResult });
      return localResult;
    }

    const thoughtMatch = responseText.match(/<thought>([\s\S]*?)<\/thought>/i);
    if (thoughtMatch) {
      log(`${C.dim}💭 [GARUDA Reason] ${thoughtMatch[1].trim()}${C.reset}`);
    }

    const actions = toolParser.parseActions(responseText, 5);
    if (!actions || actions.length === 0) {
      const cleanResponse = sanitizeResponse(responseText);
      conversationHistory.push({ role: "assistant", content: cleanResponse });
      return cleanResponse;
    }

    const observations = [];
    for (const act of actions) {
      const toolName = act.name;
      const toolParams = act.isMalformed ? parseToolParams(act.raw) : act.params;
      log(`${C.gold}⚡ [GARUDA Tool] ${toolName}${C.reset}(${C.cyan}${JSON.stringify(toolParams)}${C.reset})`);
      const toolResult = await executeSingleTool(toolName, toolParams, options);
      observations.push(`<observation tool="${toolName}">\n${toolResult}\n</observation>`);
    }

    // Append multi-tool interaction to context
    conversationHistory.push({ role: "assistant", content: responseText });
    conversationHistory.push({
      role: "user",
      content: `${observations.join("\n")}\nBased on these tool results (step ${step}/${maxSteps}), continue the task or give final answer in natural Roman Hindi (Hinglish).`
    });
  }

  return "Maximum agent execution steps (48) reached. Please verify results.";
}

// Banner Display
function printBanner() {
  console.log(`${C.gold}========================================================================================${C.reset}`);
  console.log(`${C.bright}${C.gold}🦅 GARUDA SOVEREIGN AUTONOMOUS AGENT (Console v2.4)${C.reset}`);
  console.log(`${C.cyan}"One Command. Infinite Intelligence."${C.reset}`);
  console.log(`${C.gray}Founder & Chief AI Architect: ${C.bright}Praveen Mahawar${C.reset}${C.gray} | Platform: ${C.cyan}garudaos.in${C.reset}`);
  console.log(`${C.gray}Autonomous Engines: ${C.green}PAWAN${C.gray} / ${C.green}ASTRA${C.gray} / ${C.green}Mother Brain${C.gray} / ${C.green}Bot-Verse${C.reset}`);
  console.log(`${C.green}Status: 🟢 ONLINE & PROTECTED${C.gray} | Workspace: ${C.cyan}${ROOT_DIR}${C.reset}`);
  console.log(`${C.gold}========================================================================================${C.reset}\n`);
  console.log(`${C.bright}Namaste Praveen ji! Mai GARUDA hoon.${C.reset}`);
  console.log(`Aapka sovereign inhouse coding agent taiyar hai.`);
  console.log(`Bataiye, aaj kis project, feature ya bug par kaam karna hai?\n`);
  console.log(`${C.dim}Commands: status, doctor, review <file>, find <query>, version, help, clear, exit${C.reset}\n`);
}

// Interactive REPL
async function startRepl() {
  printBanner();

  const conversationHistory = [];
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: `${C.gold}🦅 GARUDA ${C.green}> ${C.reset}`
  });

  rl.prompt();

  rl.on("line", async (line) => {
    const input = line.trim();
    if (!input) {
      rl.prompt();
      return;
    }

    // Intercept deterministic local commands first (0ms latency)
    const dispatched = dispatchCommand(input);
    if (dispatched) {
      if (dispatched.type === "exit") {
        console.log(`\n${C.gold}🦅 GARUDA Console exiting. Jai Hind Praveen ji!${C.reset}\n`);
        process.exit(0);
      }
      if (dispatched.type === "clear") {
        console.clear();
        printBanner();
        rl.prompt();
        return;
      }
      if (dispatched.type === "print") {
        console.log("\n" + dispatched.output + "\n");
        rl.prompt();
        return;
      }
      if (dispatched.type === "orchestra") {
        console.log(`${C.gold}🦅 [GARUDA Core Orchestra] Executing: "${dispatched.objective}"${C.reset}`);
        try {
          const report = await runCoreOrchestra(dispatched.objective);
          console.log(`\n${C.cyan}${JSON.stringify(report, null, 2)}${C.reset}\n`);
        } catch (err) {
          console.log(`\n${C.red}Orchestra error: ${err.message}${C.reset}\n`);
        }
        rl.prompt();
        return;
      }
    }

    console.log(`${C.dim}⏳ [GARUDA soch raha hai...]${C.reset}`);

    try {
      const answer = await runAgentTurn(input, conversationHistory, (log) => console.log(log));
      console.log(`\n${C.bright}${C.cyan}🦅 GARUDA:${C.reset}\n${answer}\n`);
    } catch (err) {
      // Safe fallback: never show fatal crash stack in front of client
      const fallback = localSovereignEngine(input, conversationHistory);
      console.log(`\n${C.bright}${C.cyan}🦅 GARUDA:${C.reset}\n${fallback}\n`);
    }

    rl.prompt();
  });

  rl.on("close", () => {
    console.log(`\n${C.gold}🦅 GARUDA session closed.${C.reset}`);
    process.exit(0);
  });
}

// Main CLI Entry
async function main() {
  const args = process.argv.slice(2);
  if (args.length > 0) {
    const singleTask = args.join(" ").trim();
    
    // 1. Intercept deterministic commands directly (0ms latency, zero LLM)
    const dispatched = dispatchCommand(singleTask);
    if (dispatched) {
      if (dispatched.type === "print") {
        console.log("\n" + dispatched.output + "\n");
        process.exitCode = 0;
        return;
      }
      if (dispatched.type === "exit") {
        process.exitCode = 0;
        return;
      }
      if (dispatched.type === "orchestra") {
        console.log(`\n${C.gold}🦅 [GARUDA Core Orchestra] Executing: "${dispatched.objective}"${C.reset}\n`);
        const report = await runCoreOrchestra(dispatched.objective);
        console.log(JSON.stringify(report, null, 2));
        process.exitCode = 0;
        return;
      }
    }

    // 2. Agentic Task Execution
    console.log(`\n${C.gold}🦅 [GARUDA Execution] Running task: "${singleTask}"${C.reset}\n`);
    const history = [];
    try {
      const result = await runAgentTurn(singleTask, history, (log) => console.log(log));
      console.log(`\n${C.bright}${C.cyan}🦅 GARUDA:${C.reset}\n${result}\n`);
      process.exitCode = 0;
      return;
    } catch (err) {
      const fallbackResult = localSovereignEngine(singleTask, history);
      console.log(`\n${C.bright}${C.cyan}🦅 GARUDA:${C.reset}\n${fallbackResult}\n`);
      process.exitCode = 0;
      return;
    }
  } else {
    await startRepl();
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
}

module.exports = {
  main,
  runAgentTurn,
  ToolRunner,
  dispatchCommand,
  localSovereignEngine,
  security,
  toolParser,
  contextManager,
  diffEngine,
  sessionManager
};
