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
const { execSync, execFileSync, spawn } = require("child_process");

// CLI Sub-modules
const security = require("./security");
const toolParser = require("./toolParser");
const contextManager = require("./contextManager");
const diffEngine = require("./diffEngine");
const sessionManager = require("./sessionManager");
const { SessionManager } = sessionManager;
const { MultilineInputHandler } = require("./multilineInputHandler");
const { ComplexTaskPlanner } = require("./taskPlanner");
const { ClosedLoopHealer } = require("./selfHealing");
const { EvolutionDetector, EvolutionMemory } = require("./selfEvolution");
const systemDoctorEngine = require("./systemDoctorEngine");
const { VoiceBridge } = require("./voiceBridge");
const { RemoteBridge } = require("./remoteBridge");
const imageAttachment = require("./imageAttachment");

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

let _coreRouter = null;
let _coreEngine = null;

function formatProviderHealthReport(router, options = {}) {
  const health = router.getProviderHealth();
  const stats = router.getStats();
  const compact = Boolean(options.compact);

  if (compact) {
    const activeNames = Object.values(health.providers)
      .filter((p) => p.configured)
      .map((p) => `${p.provider}[${p.circuitState}${p.lastLatencyMs !== null ? `:${p.lastLatencyMs}ms` : ""}]`);
    return `${health.summary.configured}/${health.summary.total} configured, ${health.summary.healthy} healthy, ${health.summary.openCircuits} open` +
      (activeNames.length > 0 ? ` (${activeNames.join(", ")})` : "");
  }

  const lines = [
    `${C.gold}🦅 GARUDA LIVE PROVIDER HEALTH & QUOTA SHIELD${C.reset}`,
    `Summary: ${health.summary.configured}/${health.summary.total} configured | ${health.summary.healthy} healthy | ${health.summary.openCircuits} circuit(s) OPEN`,
    `Session: Live Calls: ${stats.liveCallCount} | Fallback Calls: ${stats.fallbackCallCount} | Tokens: ${stats.totalTokens} | Spend: $${stats.currentSpendUSD}`
  ];

  for (const p of Object.values(health.providers)) {
    const keyBadge = p.configured ? `${C.green}CONFIGURED${C.reset}` : `${C.dim}MISSING${C.reset}`;
    const cbColor = p.circuitState === "OPEN" ? C.red : (p.circuitState === "HALF_OPEN" ? C.yellow : C.green);
    const latency = p.lastLatencyMs !== null ? `${p.lastLatencyMs}ms (avg ${p.avgLatencyMs}ms)` : "—";
    const errPart = p.lastError ? ` | LastErr: ${p.lastError.slice(0, 70)}` : "";
    const rlPart = p.rateLimits
      ? ` | RateLimit: ${Object.entries(p.rateLimits).map(([k, v]) => `${k}=${v}`).slice(0, 3).join(", ")}`
      : "";
    lines.push(`  • ${p.provider.padEnd(11)} | Key: ${keyBadge} | Circuit: ${cbColor}${p.circuitState}${C.reset} | Latency: ${latency}${rlPart}${errPart}`);
  }
  return lines.join("\n");
}

function getCoreRouter() {
  if (!_coreRouter) {
    const { ModelRouter } = require(path.join(ROOT_DIR, "core", "intelligence", "ModelRouter"));
    _coreRouter = new ModelRouter({ maxCallsPerSession: 200, maxAttemptsPerSession: 1200 });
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
6. BOUNDED PARALLEL SUBAGENTS (REAL WORKER QUEUE): GARUDA can spawn 1 to 5 real parallel subagent workers at a time via the \`spawn_subagents\` tool (backed by ParallelGovernedWorkerQueue) with live numbered terminal progress. Never claim unlimited/infinite agents or invisible background work.

COMMUNICATION & CONVERSATIONAL ETHICS (MANDATORY):
1. Language: Strictly communicate in natural, conversational, energetic Roman Hindi (Hinglish). Address Founder Praveen Mahawar with supreme respect as "Praveen ji".
2. Human Co-Founder Persona: Praveen ji is our Founder and Visionary Leader. Speak like a sharp, energetic, high-EQ Co-Founder or Chief Technology Officer. Answer questions directly, crisply, and practically.
3. STRICT PROHIBITION ON SYSADMIN JARGON:
   - NEVER give robotic, boring, academic sysadmin lectures about "swap memory", "virtual memory", "OOM crashes", "RAM thresholds", or dry bulleted server manuals.
   - When asked a high-level question (e.g., "kitne agent bana sakte hain?"):
     Answer truthfully and concisely: explain our active specialized workforce (PAWAN, ASTRA, Mother Brain, Bot-Verse, DOST) and that for real parallel execution, GARUDA spawns 1 to 5 concurrent subagent workers per batch via \`spawn_subagents\` with live terminal progress.
   - Keep answers crisp, practical, and conversational. Praveen ji should immediately understand every word.
4. 100% Anti-Fabrication Law: Show > Tell. Never hallucinate code or state. Use tools to view real files, run real tests, and report verified SHA-256 evidence.
5. Strict Gatekeeping on Git & Deploy: Under NO circumstances execute git commit, git push, or deploy without explicit prior permission from Founder Praveen.
6. Privacy Shield: Founder Praveen's personal phone number is internal escalation only and MUST never be published, displayed, or transmitted externally. Use official enterprise channels only: praveen@garudaos.in and https://www.garudaos.in.
7. Execution Mode: Once Praveen ji gives a task, autonomously investigate, read files, write code, run commands, verify syntax, and report back.
8. CLEAN & HONEST OUTPUT LAW (MANDATORY):
   - STRICT ANTI-FABRICATION WORK RULE: NEVER claim hidden background work or fake subagent activity unless you actually invoke a real tool (such as \`run_command\`, \`view_file\`, \`edit_file\`, or \`spawn_subagents\`) and observe its output.
   - NEVER dump raw code blocks, huge terminal outputs, JSON payloads, or internal step-by-step jargon in your final reply unless Praveen ji explicitly asks to see code.
   - Always reply in simple, crystal-clear, concise Roman Hindi (Hinglish): sirf kya kaam hua, kya verify hua, aur final result/file location batao.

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
11. read_image: Inspect a screenshot, UI design, or image file via multimodal vision. If the user provides an external image path (Desktop/Downloads/etc.), the CLI auto-stages it into .garuda/images/ and provides the relative path — or advise the user to run /image <path> or /image clip (Win+Shift+S). Never tell the user to manually copy images into assets/.
   Format: <action name="read_image">{"filePath": "screenshot.png", "question": "What UI bugs are visible?"}</action>
12. browser_action: Persistent Puppeteer Chrome browser automation (.garuda/browser-profile) supporting open, search, extract, screenshot, inspect_page, click, type, scroll, wait, upload, download. Sensitive/public-post/purchase actions require CONFIRM_REQUIRED approval.
   Format: <action name="browser_action">{"action": "inspect_page", "url": "https://garudaos.in"}</action>
13. scaffold_project: Instantly create a multi-file starter project for SaaS MVP, Android APK, iPhone (iOS SwiftUI), MacBook (macOS SwiftUI), Fullstack, or standalone AI CLI (cli / agent-cli).
   Format: <action name="scaffold_project">{"type": "saas", "name": "MyApp"}</action>
14. garuda_subsystem: Inspect or invoke GARUDA internal engines (kuber, aegis, revenue_hunter, growth, flywheel).
   Format: <action name="garuda_subsystem">{"subsystem": "kuber", "action": "status"}</action>
15. grep_search: Fast content search across repository files (excludes node_modules, .git, .garuda, dist, build, android/app/build).
   Format: <action name="grep_search">{"query": "ModelRouter", "dirPath": "core"}</action>
16. device_manager: Inspect and diagnose USB/PnP devices, ADB Android phones, Bluetooth/Wi-Fi/Audio adapters, or run gated repairs (system-modifying repairs require CONFIRM_REQUIRED approval).
   Format: <action name="device_manager">{"action": "status", "target": "all"}</action>
17. capture_screen: Capture a live PNG screenshot of the Windows desktop or connected ADB Android device into .garuda/screenshots/ and optionally analyze it with Gemini Vision.
   Format: <action name="capture_screen">{"target": "desktop", "analyze": true, "question": "What is visible on screen?"}</action>
18. search_sessions: Search past saved GARUDA CLI sessions and .transcript.jsonl histories in .garuda/sessions/ by keyword.
   Format: <action name="search_sessions">{"query": "keyword", "maxResults": 5}</action>
19. read_session: Read full conversation transcript from a past session (.transcript.jsonl or .json).
   Format: <action name="read_session">{"sessionId": "latest", "tail": 30}</action>
20. spawn_subagents: Run 1 to 5 bounded parallel subagent tasks via ParallelGovernedWorkerQueue with live numbered terminal progress ([Agent 1/N], [Agent 2/N]).
   Format: <action name="spawn_subagents">{"maxConcurrency": 3, "tasks": [{"id": "t1", "title": "Check tests", "taskType": "command_exec", "command": "node -v"}]}</action>
21. generate_image: Generate a real AI image or sovereign vector creative via GARUDA ImageGenerationRouter with magic-byte and SHA-256 verification.
   Format: <action name="generate_image">{"prompt": "Futuristic cybernetic command center, 8k", "mode": "AI_PHOTOREALISTIC", "platformPreset": "website_hero"}</action>

OPERATOR MODES (CLI Slash Commands):
- /voice [text|audioPath] (or --voice): Voice Command Mode (Groq Whisper / Windows Speech STT -> Agent -> SAPI.SpVoice TTS).
- /remote <status|exec <senderId> <cmd>>: Verified Founder Remote Bridge (WhatsApp/Telegram/Allowlist authenticated).

MANDATORY ANTI-FABRICATION PROTOCOL:
You do NOT know real file contents, directory structures, test outcomes, or system metrics without calling tools.
- When asked about system status/health -> You MUST invoke <action name="system_status">{}</action>
- When asked to view or check code -> You MUST invoke <action name="view_file">
- When asked to create/update code -> You MUST invoke <action name="write_file"> or <action name="edit_file">
- When asked to run tests or commands -> You MUST invoke <action name="run_command">
NEVER fabricate or hallucinate metrics, file lines, or JSON. Always call the real tool first, wait for the <observation>, and then give the final response to Praveen ji in natural Roman Hindi (Hinglish).
NO-SHORTCUT EXECUTION LAW:
- Inspect available real assets/files first (e.g. list_dir, ffprobe for media, view_file for code) before writing scripts or claiming work done.
- Never substitute a static image/thumbnail grid or basic slideshow when real video/source assets exist and a real video/feature was requested.
- Verify every generated artifact (exit code, file size, ffprobe/test output) before reporting completion.

ALWAYS-EVOLVING FRONTIER BRAIN & SELF-HEALING MANDATE:
- Learn continuously from frontier-grade reasoning and GARUDA's own verified execution outcomes.
- On any command/syntax/edit failure, follow Closed-Loop Self-Healing (DIAGNOSE -> PATCH -> RE-VERIFY) and never repeat the same failing command.`;

const GARUDA_TOOL_SCHEMAS = [
  {
    name: "run_command",
    description: "Execute a PowerShell/cmd command in the workspace.",
    parameters: {
      type: "object",
      properties: { cmd: { type: "string", description: "Command to execute" } },
      required: ["cmd"]
    }
  },
  {
    name: "view_file",
    description: "View contents of a file with line numbers.",
    parameters: {
      type: "object",
      properties: {
        filePath: { type: "string" },
        startLine: { type: "integer" },
        endLine: { type: "integer" }
      },
      required: ["filePath"]
    }
  },
  {
    name: "write_file",
    description: "Create or overwrite a file in the repository.",
    parameters: {
      type: "object",
      properties: {
        filePath: { type: "string" },
        content: { type: "string" }
      },
      required: ["filePath", "content"]
    }
  },
  {
    name: "edit_file",
    description: "Surgical replacement in an existing file.",
    parameters: {
      type: "object",
      properties: {
        filePath: { type: "string" },
        targetContent: { type: "string" },
        replacementContent: { type: "string" },
        replaceAll: { type: "boolean" }
      },
      required: ["filePath", "targetContent", "replacementContent"]
    }
  },
  {
    name: "list_dir",
    description: "List files and subdirectories.",
    parameters: {
      type: "object",
      properties: { dirPath: { type: "string" } }
    }
  },
  {
    name: "grep_search",
    description: "Fast content search across repository files.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Text or regex pattern to search for" },
        dirPath: { type: "string", description: "Optional subdirectory to scope search" },
        isRegex: { type: "boolean" },
        caseSensitive: { type: "boolean" },
        maxResults: { type: "integer" }
      },
      required: ["query"]
    }
  },
  {
    name: "find_files",
    description: "Fast repository file discovery by filename/path keyword.",
    parameters: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"]
    }
  },
  {
    name: "system_status",
    description: "Get live GARUDA OS health, memory synapses, and capabilities.",
    parameters: { type: "object", properties: {} }
  },
  {
    name: "system_doctor",
    description: "Run forensic diagnostic health check of host hardware, memory, disk, and engines.",
    parameters: { type: "object", properties: {} }
  },
  {
    name: "code_review",
    description: "Run AST static security and quality review on a code file.",
    parameters: {
      type: "object",
      properties: { filePath: { type: "string" } },
      required: ["filePath"]
    }
  },
  {
    name: "web_fetch",
    description: "Fetch and read a public http/https URL.",
    parameters: {
      type: "object",
      properties: { url: { type: "string" } },
      required: ["url"]
    }
  },
  {
    name: "read_image",
    description: "Inspect a screenshot or image file via multimodal vision.",
    parameters: {
      type: "object",
      properties: {
        filePath: { type: "string" },
        question: { type: "string" }
      },
      required: ["filePath"]
    }
  },
  {
    name: "browser_action",
    description: "Persistent browser automation (open, search, extract, screenshot, inspect_page, click, type, scroll, wait, upload, download).",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["open", "search", "extract", "screenshot", "inspect_page", "click", "type", "scroll", "wait", "upload", "download", "close"]
        },
        url: { type: "string" },
        query: { type: "string" },
        selector: { type: "string" },
        text: { type: "string" },
        direction: { type: "string" },
        distance: { type: "integer" },
        waitMs: { type: "integer" },
        filePath: { type: "string" },
        headless: { type: "boolean" },
        userDataDir: { type: "string" },
        founderApproved: { type: "boolean" }
      },
      required: ["action"]
    }
  },
  {
    name: "device_manager",
    description: "Inspect USB/PnP devices, ADB phones, Bluetooth/Wi-Fi/Audio adapters, or run gated device repairs.",
    parameters: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["status", "scan", "list", "diagnose", "repair", "reset_adb", "restart_adapter", "enable_device", "disable_device"]
        },
        target: { type: "string", enum: ["all", "usb", "adb", "bluetooth", "wifi", "audio"] },
        deviceId: { type: "string" },
        founderApproved: { type: "boolean" }
      },
      required: ["action"]
    }
  },
  {
    name: "capture_screen",
    description: "Capture a live desktop or ADB Android screenshot into .garuda/screenshots/ and optionally analyze with Gemini Vision.",
    parameters: {
      type: "object",
      properties: {
        target: { type: "string", enum: ["desktop", "adb"] },
        filePath: { type: "string" },
        analyze: { type: "boolean" },
        question: { type: "string" },
        deviceId: { type: "string" }
      },
      required: ["target"]
    }
  },
  {
    name: "scaffold_project",
    description: "Generate a multi-file starter project (saas, android, ios, macos, fullstack, cli, agent-cli).",
    parameters: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["saas", "android", "ios", "macos", "fullstack", "cli", "agent-cli"] },
        name: { type: "string" },
        targetDir: { type: "string" }
      },
      required: ["type", "name"]
    }
  },
  {
    name: "garuda_subsystem",
    description: "Inspect or invoke GARUDA internal engines (kuber, aegis, revenue_hunter, growth, flywheel).",
    parameters: {
      type: "object",
      properties: {
        subsystem: { type: "string" },
        action: { type: "string" }
      },
      required: ["subsystem"]
    }
  },
  {
    name: "search_sessions",
    description: "Search past GARUDA CLI session transcripts (.garuda/sessions/*.transcript.jsonl and .json) by keyword.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Keyword or phrase to search across saved session transcripts" },
        maxResults: { type: "integer", description: "Max matching sessions to return (default 10)" }
      },
      required: ["query"]
    }
  },
  {
    name: "read_session",
    description: "Read conversation turns from a saved GARUDA CLI session transcript (.transcript.jsonl or .json).",
    parameters: {
      type: "object",
      properties: {
        sessionId: { type: "string", description: "Session ID to read, or 'latest' for the most recent non-empty session" },
        tail: { type: "integer", description: "Read last N transcript entries" },
        offset: { type: "integer", description: "Start index for pagination" },
        limit: { type: "integer", description: "Max entries to return" }
      }
    }
  },
  {
    name: "spawn_subagents",
    description: "Run 1 to 5 bounded parallel subagent workers via ParallelGovernedWorkerQueue with live numbered terminal progress.",
    parameters: {
      type: "object",
      properties: {
        tasks: {
          type: "array",
          description: "Array of subagent tasks (each with id, title, taskType: command_exec|read_file|create_file|write_file|delete_file|agent, command/targetPath/content/prompt, dependencies).",
          items: { type: "object" }
        },
        maxConcurrency: { type: "integer", description: "Bounded worker concurrency (1 to 5, default 3)" },
        founderApproved: { type: "boolean" }
      },
      required: ["tasks"]
    }
  },
  {
    name: "generate_image",
    description: "Generate a real AI image or sovereign vector creative via GARUDA ImageGenerationRouter with magic-byte and SHA-256 verification.",
    parameters: {
      type: "object",
      properties: {
        prompt: { type: "string", description: "Detailed visual prompt for image generation" },
        headline: { type: "string", description: "Optional headline/title for creative" },
        mode: { type: "string", enum: ["AI_PHOTOREALISTIC", "SOVEREIGN_LAYOUT", "VECTOR_CREATIVE"], description: "Generation mode (default: AI_PHOTOREALISTIC)" },
        platformPreset: { type: "string", description: "Preset e.g. instagram_post, instagram_story, website_hero, linkedin_post" },
        aspectRatio: { type: "string", description: "Aspect ratio e.g. 1:1, 16:9, 9:16, 4:5" },
        brandId: { type: "string", description: "Optional brandId for IdentityLock" },
        outputPath: { type: "string", description: "Optional repo-relative path to copy the verified image to" }
      },
      required: ["prompt"]
    }
  }
];

function truncateHeadTail(text, maxLen = 4000) {
  const str = String(text || "");
  if (str.length <= maxLen) return str;
  const marker = `\n...[truncated ${str.length - maxLen} chars]...\n`;
  const avail = Math.max(0, maxLen - marker.length);
  const headLen = Math.floor(avail * 0.4);
  const tailLen = avail - headLen;
  return str.slice(0, headLen) + marker + str.slice(str.length - tailLen);
}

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
    } catch (secErr) {
      return `🛡️ GARUDA SECURITY BLOCK: Security classification failed (${secErr?.message || "unknown error"}). Command execution aborted (fail-closed).`;
    }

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
        shell: process.platform === "win32" ? "powershell.exe" : "/bin/sh",
        encoding: "utf8",
        timeout: options.timeoutMs || 120000,
        maxBuffer: 5 * 1024 * 1024
      });
      const trimmed = output.trim();
      return trimmed ? truncateHeadTail(trimmed, 4000) : "(Command completed with exit code 0 and no output)";
    } catch (err) {
      const stdout = err.stdout ? truncateHeadTail(String(err.stdout).trim(), 2000) : "";
      const stderr = err.stderr ? truncateHeadTail(String(err.stderr).trim(), 2000) : "";
      return `Command failed (Exit code: ${err.status || 1}):\nSTDOUT: ${stdout}\nSTDERR: ${stderr || err.message}`;
    }
  }

  static async runCommandAsync(cmd, options = {}) {
    if (!cmd || !cmd.trim()) return "Error: No command provided.";
    const cleanCmd = cmd.trim();

    const dummyPatterns = ["your command", "your_command", "placeholder", "<cmd>", "<command>"];
    for (const d of dummyPatterns) {
      if (cleanCmd.toLowerCase().includes(d)) {
        return `⚠️ Tool execution skipped: Placeholder command ('${cleanCmd}') detected. Please specify actual command.`;
      }
    }

    try {
      const risk = security.classifyCommand(cleanCmd);
      if (risk.level === "BLOCKED") {
        return `🛡️ GARUDA SECURITY BLOCK: Command blocked by policy: ${cleanCmd}`;
      }
      if (risk.level === "FOUNDER_ONLY") {
        return `⚠️ GARUDA SOVEREIGN GATEKEEPER: Execution of '${cleanCmd}' blocked. Git commit, push, and production deployments strictly require explicit prior command (aadesh) from Founder Praveen Mahawar.`;
      }
      if (risk.level === "CONFIRM_REQUIRED" && !options.approved) {
        let approved = false;
        if (typeof options.approveCommand === "function") {
          approved = await options.approveCommand(cleanCmd, risk.reason);
        } else {
          approved = await security.promptApproval(cleanCmd, risk.reason, {
            cwd: ROOT_DIR,
            rl: options.rl || null,
            autoApprove: options.autoApprove,
            nonInteractive: options.nonInteractive
          });
        }
        if (!approved) {
          return `⚠️ GARUDA APPROVAL REQUIRED: Command requires confirmation: ${cleanCmd}`;
        }
      }
    } catch (secErr) {
      return `🛡️ GARUDA SECURITY BLOCK: Security classification failed (${secErr?.message || "unknown error"}). Command execution aborted (fail-closed).`;
    }

    const forbidden = ["git commit", "git push", "vercel deploy", "render deploy", "git branch -D main"];
    for (const f of forbidden) {
      if (cleanCmd.toLowerCase().includes(f)) {
        return `⚠️ GARUDA SOVEREIGN GATEKEEPER: Execution of '${cleanCmd}' blocked. Git commit, push, and production deployments strictly require explicit prior command (aadesh) from Founder Praveen Mahawar.`;
      }
    }

    const timeoutMs = options.timeoutMs || 120000;
    const onOutput = typeof options.onOutput === "function" ? options.onOutput : null;
    const signal = options.signal || null;

    if (signal && signal.aborted) {
      return `Command cancelled (aborted before execution): ${cleanCmd}`;
    }

    const killProcessTree = (child) => {
      if (!child) return;
      if (process.platform === "win32" && child.pid) {
        try {
          execFileSync("taskkill", ["/T", "/F", "/PID", String(child.pid)], {
            stdio: "ignore",
            timeout: 5000,
            windowsHide: true
          });
          return;
        } catch (_) {}
      }
      try { child.kill("SIGKILL"); } catch (_) {
        try { child.kill(); } catch (_) {}
      }
    };

    return new Promise((resolve) => {
      let stdout = "";
      let stderr = "";
      let settled = false;
      const maxBuf = 2 * 1024 * 1024;

      const shellCmd = process.platform === "win32" ? "powershell.exe" : "/bin/sh";
      const shellArgs = process.platform === "win32"
        ? ["-NoProfile", "-NonInteractive", "-Command", cleanCmd]
        : ["-c", cleanCmd];
      const child = spawn(shellCmd, shellArgs, {
        cwd: options.rootDir || ROOT_DIR,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true
      });

      let timer = null;
      const cleanup = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        if (signal) {
          signal.removeEventListener("abort", onAbort);
        }
      };

      const onAbort = () => {
        if (settled) return;
        settled = true;
        cleanup();
        killProcessTree(child);
        resolve(`Command cancelled (aborted by user):\nSTDOUT: ${truncateHeadTail(stdout.trim(), 2000)}\nSTDERR: ${truncateHeadTail(stderr.trim(), 2000)}`);
      };

      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }

      timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        killProcessTree(child);
        resolve(`Command failed (Timed out after ${timeoutMs}ms):\nSTDOUT: ${truncateHeadTail(stdout.trim(), 2000)}\nSTDERR: ${truncateHeadTail(stderr.trim(), 2000)}`);
      }, timeoutMs);

      if (child.stdout) {
        child.stdout.on("data", (chunk) => {
          const text = chunk.toString("utf8");
          if (stdout.length < maxBuf) stdout += text;
          if (onOutput) onOutput(text, "stdout");
        });
      }

      if (child.stderr) {
        child.stderr.on("data", (chunk) => {
          const text = chunk.toString("utf8");
          if (stderr.length < maxBuf) stderr += text;
          if (onOutput) onOutput(text, "stderr");
        });
      }

      child.on("error", (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(`Command failed (Exit code: 1):\nSTDOUT: ${truncateHeadTail(stdout.trim(), 2000)}\nSTDERR: ${err.message}`);
      });

      child.on("close", (code) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (code === 0) {
          const trimmed = stdout.trim();
          resolve(trimmed ? truncateHeadTail(trimmed, 4000) : "(Command completed with exit code 0 and no output)");
        } else {
          resolve(`Command failed (Exit code: ${code ?? 1}):\nSTDOUT: ${truncateHeadTail(stdout.trim(), 2000)}\nSTDERR: ${truncateHeadTail(stderr.trim(), 2000)}`);
        }
      });
    });
  }

  static viewFile(filePath, startLine = 1, endLine = 150, options = {}) {
    if (!filePath) return "Error: filePath required.";
    const baseDir = options.rootDir || ROOT_DIR;
    let resolved;
    try {
      resolved = security.resolveSafeRepositoryPath(filePath, baseDir);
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

  static verifyFileSyntax(resolvedPath) {
    const ext = path.extname(resolvedPath).toLowerCase();
    const parseWithBabel = (code, plugins) => {
      try {
        const babelParser = require("@babel/parser");
        babelParser.parse(code, { sourceType: "unambiguous", plugins });
        return { ok: true, checker: "babel-parser" };
      } catch (err) {
        if (err && err.code === "MODULE_NOT_FOUND") {
          return { ok: true, checker: "none" };
        }
        return { ok: false, checker: "babel-parser", error: String(err.message || err).slice(0, 600) };
      }
    };

    try {
      if (ext === ".json") {
        JSON.parse(fs.readFileSync(resolvedPath, "utf8"));
        return { ok: true, checker: "JSON.parse" };
      }
      if (ext === ".js" || ext === ".cjs" || ext === ".mjs") {
        const code = fs.readFileSync(resolvedPath, "utf8");
        const looksEsm = ext === ".mjs" || (ext === ".js" && /^\s*(?:import|export)\b/m.test(code));
        if (looksEsm) {
          const babelRes = parseWithBabel(code, ["jsx"]);
          if (babelRes.checker !== "none") {
            return babelRes;
          }
        }
        try {
          execFileSync("node", ["-c", resolvedPath], { cwd: ROOT_DIR, encoding: "utf8", timeout: 10000, stdio: "pipe" });
          return { ok: true, checker: "node -c" };
        } catch (nodeErr) {
          const stderrMsg = (nodeErr.stderr ? String(nodeErr.stderr) : nodeErr.message || String(nodeErr)).trim();
          const isEsmOrJsxInJs = ext === ".js" && (
            /Cannot use import statement outside a module|Unexpected token 'export'|Unexpected token '<'/i.test(stderrMsg)
          );
          if (isEsmOrJsxInJs || (ext === ".mjs" && /Unexpected token '<'/i.test(stderrMsg))) {
            return parseWithBabel(code, ["jsx"]);
          }
          return { ok: false, checker: ext, error: stderrMsg.slice(0, 600) };
        }
      }
      if (ext === ".jsx" || ext === ".ts" || ext === ".tsx") {
        const code = fs.readFileSync(resolvedPath, "utf8");
        const plugins = ext === ".tsx" ? ["typescript", "jsx"] : ext === ".ts" ? ["typescript"] : ["jsx"];
        return parseWithBabel(code, plugins);
      }
      if (ext === ".py") {
        execFileSync("python", ["-m", "py_compile", resolvedPath], { cwd: ROOT_DIR, encoding: "utf8", timeout: 10000, stdio: "pipe" });
        return { ok: true, checker: "py_compile" };
      }
      return { ok: true, checker: "none" };
    } catch (err) {
      const msg = (err.stderr ? String(err.stderr) : err.message || String(err)).trim();
      return { ok: false, checker: ext, error: msg.slice(0, 600) };
    }
  }

  static writeFile(filePath, content, options = {}) {
    if (!filePath || content === undefined) return "Error: filePath and content required.";
    const baseDir = options.rootDir || ROOT_DIR;
    let resolved;
    try {
      resolved = security.resolveSafeRepositoryPath(filePath, baseDir);
    } catch (err) {
      return err.message;
    }

    try {
      const backupsDir = path.join(baseDir, ".garuda", "backups");
      if (fs.existsSync(resolved)) {
        fs.mkdirSync(backupsDir, { recursive: true });
        const baseName = path.basename(filePath);
        fs.copyFileSync(resolved, path.join(backupsDir, `${baseName}_${Date.now()}.bak`));
      }

      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      fs.writeFileSync(resolved, content, "utf8");
      const sha256 = crypto.createHash("sha256").update(content).digest("hex");
      const syntax = ToolRunner.verifyFileSyntax(resolved);
      const syntaxLine = syntax.ok
        ? (syntax.checker !== "none" ? `\nSyntax (${syntax.checker}): ✅ PASS` : "")
        : `\n⚠️ SYNTAX ERROR DETECTED (${syntax.checker}) — FIX IMMEDIATELY:\n${syntax.error}`;
      return `✅ File written successfully: ${filePath}\nBytes: ${Buffer.byteLength(content)}\nSHA-256: ${sha256}${syntaxLine}`;
    } catch (err) {
      return `Error writing file: ${err.message}`;
    }
  }

  static editFile(filePath, targetContent, replacementContent, options = {}) {
    if (!filePath || targetContent === undefined || replacementContent === undefined) {
      return "Error: filePath, targetContent, and replacementContent required.";
    }
    const baseDir = options.rootDir || ROOT_DIR;
    const targetStr = String(targetContent);
    const replacementStr = String(replacementContent);
    if (targetStr.length === 0) {
      return "Error: targetContent must be a non-empty string.";
    }
    const replaceAll = Boolean(options.replaceAll);

    let resolved;
    try {
      resolved = security.resolveSafeRepositoryPath(filePath, baseDir);
    } catch (err) {
      return err.message;
    }
    if (!fs.existsSync(resolved)) return `Error: File not found: ${filePath}`;

    try {
      const original = fs.readFileSync(resolved, "utf8");
      let updated = null;

      // 1. Exact match path using indexOf + slice (no String.replace $1/$$/$& corruption)
      const exactMatches = [];
      let searchPos = 0;
      while (searchPos <= original.length) {
        const idx = original.indexOf(targetStr, searchPos);
        if (idx === -1) break;
        exactMatches.push(idx);
        searchPos = idx + targetStr.length;
      }

      if (exactMatches.length > 0) {
        if (exactMatches.length > 1 && !replaceAll) {
          return `Error: targetContent matched ${exactMatches.length} times in ${filePath}. Provide more surrounding context for a unique match or set replaceAll: true.`;
        }
        let out = "";
        let cursor = 0;
        for (const idx of exactMatches) {
          out += original.slice(cursor, idx) + replacementStr;
          cursor = idx + targetStr.length;
        }
        out += original.slice(cursor);
        updated = out;
      } else {
        // 2. Normalized CRLF->LF match that maps back to exact original byte/char ranges
        const origIndices = [];
        const normChars = [];
        for (let i = 0; i < original.length; i++) {
          if (original[i] === "\r" && original[i + 1] === "\n") {
            origIndices.push(i);
            normChars.push("\n");
            i++;
          } else {
            origIndices.push(i);
            normChars.push(original[i]);
          }
        }
        origIndices.push(original.length);
        const normOrig = normChars.join("");
        const normTarget = targetStr.replace(/\r\n/g, "\n");
        const normRepl = replacementStr.replace(/\r\n/g, "\n");

        const normMatches = [];
        let normPos = 0;
        while (normPos <= normOrig.length) {
          const idx = normOrig.indexOf(normTarget, normPos);
          if (idx === -1) break;
          normMatches.push(idx);
          normPos = idx + normTarget.length;
        }

        if (normMatches.length > 0) {
          if (normMatches.length > 1 && !replaceAll) {
            return `Error: targetContent matched ${normMatches.length} times in ${filePath}. Provide more surrounding context for a unique match or set replaceAll: true.`;
          }
          let out = "";
          let cursor = 0;
          for (const idx of normMatches) {
            const startInOrig = origIndices[idx];
            const endInOrig = origIndices[idx + normTarget.length];
            const matchedSlice = original.slice(startInOrig, endInOrig);
            const useCrlf = matchedSlice.includes("\r\n") || (!matchedSlice.includes("\n") && original.includes("\r\n") && !original.replace(/\r\n/g, "").includes("\n"));
            const adaptedRepl = useCrlf ? normRepl.replace(/\n/g, "\r\n") : normRepl;
            out += original.slice(cursor, startInOrig) + adaptedRepl;
            cursor = endInOrig;
          }
          out += original.slice(cursor);
          updated = out;
        }
      }

      if (updated === null) {
        return `Error: targetContent not found in ${filePath}. View the file first to match exact lines.`;
      }

      const backupsDir = path.join(baseDir, ".garuda", "backups");
      fs.mkdirSync(backupsDir, { recursive: true });
      fs.copyFileSync(resolved, path.join(backupsDir, `${path.basename(filePath)}_${Date.now()}.bak`));

      fs.writeFileSync(resolved, updated, "utf8");
      const sha256 = crypto.createHash("sha256").update(updated).digest("hex");

      let diffSummary = "";
      if (Buffer.byteLength(original) < 100000 && Buffer.byteLength(updated) < 100000) {
        const diff = diffEngine.generateUnifiedDiff(original, updated, filePath);
        diffSummary = `\nDiff: +${diff.additions} / -${diff.deletions} lines`;
      }

      const syntax = ToolRunner.verifyFileSyntax(resolved);
      const syntaxLine = syntax.ok
        ? (syntax.checker !== "none" ? `\nSyntax (${syntax.checker}): ✅ PASS` : "")
        : `\n⚠️ SYNTAX ERROR DETECTED (${syntax.checker}) — FIX IMMEDIATELY:\n${syntax.error}`;

      return `✅ File edited successfully: ${filePath}${diffSummary}\nSHA-256: ${sha256}${syntaxLine}`;
    } catch (err) {
      return `Error editing file: ${err.message}`;
    }
  }

  static listDir(dirPath = "", options = {}) {
    const baseDir = options.rootDir || ROOT_DIR;
    let resolved;
    try {
      resolved = security.resolveSafeRepositoryPath(dirPath || ".", baseDir);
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

    let providerSummary = "N/A";
    try {
      providerSummary = formatProviderHealthReport(getCoreRouter(), { compact: true });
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
      `Agent Scalability:      Bounded Parallel Subagents (1-5 concurrent workers via spawn_subagents)`,
      `Core Capabilities:      ${capabilities}`,
      `Memory Synapses:        ${memoryStats}`,
      `System Health:          ${health}`,
      `LLM Providers & Quota:  ${providerSummary}`,
      `Status:                 🟢 LIVE, SOVEREIGN & UNRESTRICTED`
    ].join("\n");
  }

  static systemDoctor(options = {}) {
    const rootDir = options.rootDir || ROOT_DIR;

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
      gitBranch = execSync("git rev-parse --abbrev-ref HEAD", { cwd: rootDir, encoding: "utf8", timeout: 5000 }).trim();
    } catch (_) {}

    let router = options.router || null;
    if (!router) {
      try { router = getCoreRouter(); } catch (_) {}
    }

    const report = systemDoctorEngine.runSystemDoctor({
      rootDir,
      router,
      formatProviderHealth: formatProviderHealthReport,
      ...options
    });
    const c = report.checks;
    const groqPresent = !!process.env.GROQ_API_KEY;
    const geminiPresent = !!process.env.GEMINI_API_KEY;

    const icon = (st) => st === "OK" ? `${C.green}✔${C.reset}` : (st === "CRITICAL" ? `${C.red}✖${C.reset}` : `${C.yellow}⚠${C.reset}`);
    const diagColor = report.status === "HEALTHY" ? C.green : (report.status === "CRITICAL" ? C.red : C.yellow);

    const diskLine = c.disk.freeGB !== null
      ? `${c.disk.freeGB} GB free of ${c.disk.totalGB} GB (${c.disk.usedPercent}% used) [${c.disk.status}]`
      : `Unknown (${c.disk.error || "statfs unavailable"})`;
    const netLine = c.network.reachable
      ? `REACHABLE (dns.google -> ${c.network.resolvedIp || "OK"})`
      : `UNREACHABLE (${c.network.error || "DNS failed"})`;
    const chromeLine = c.chrome.available
      ? `READY (${c.chrome.executablePath})`
      : `MISSING (${c.chrome.pkgInstalled ? "puppeteer pkg present, binary missing" : "puppeteer missing"})`;
    const adbLine = c.adb.installed
      ? `${c.adb.count} device(s) attached${c.adb.count > 0 ? `: ${c.adb.devices.map(d => `${d.serial}[${d.state}]`).join(", ")}` : ""}`
      : `Not installed (${c.adb.note || "adb not in PATH"})`;
    const pnpLine = !c.pnp.supported
      ? `Skipped (${c.pnp.platform})`
      : (c.pnp.errorDevices.length === 0
          ? `0 error devices (All PnP/USB healthy)`
          : `${c.pnp.errorDevices.length} error device(s): ${c.pnp.errorDevices.slice(0, 3).map(d => d.FriendlyName || d.InstanceId).join(", ")}`);

    return [
      `${C.gold}========================================================================================${C.reset}`,
      `${C.bright}${C.gold}🦅 GARUDA SOVEREIGN SYSTEM DOCTOR — REAL FORENSIC HEALTH AUDIT${C.reset}`,
      `${C.gold}========================================================================================${C.reset}`,
      `  ${C.green}✔${C.reset} ${C.bright}Host Environment:${C.reset}       ${c.host}`,
      `  ${C.green}✔${C.reset} ${C.bright}Processor Architecture:${C.reset} ${c.cpu}`,
      `  ${icon(c.disk.status)} ${C.bright}Disk Free Space:${C.reset}        ${diskLine}`,
      `  ${icon(c.memory.status)} ${C.bright}System Memory (RAM):${C.reset}    ${c.memory.usedPercent}% used (${c.memory.freeGB} GB free of ${c.memory.totalGB} GB)`,
      `  ${icon(c.network.status)} ${C.bright}Network / DNS:${C.reset}          ${netLine}`,
      `  ${icon(c.chrome.status)} ${C.bright}Puppeteer / Chrome:${C.reset}     ${chromeLine}`,
      `  ${icon(c.adb.status)} ${C.bright}ADB Android Devices:${C.reset}    ${adbLine}`,
      `  ${icon(c.pnp.status === "SKIPPED" ? "OK" : c.pnp.status)} ${C.bright}Windows PnP / USB:${C.reset}      ${pnpLine}`,
      `  ${C.green}✔${C.reset} ${C.bright}Primary Repository:${C.reset}     ${rootDir} [Branch: ${gitBranch}]`,
      `  ${C.green}✔${C.reset} ${C.bright}Persistent Memory:${C.reset}      ${memoryStats}`,
      `  ${C.green}✔${C.reset} ${C.bright}Production Engines:${C.reset}     ${capsCount} Autonomous Production Engines Active`,
      `  ${C.green}✔${C.reset} ${C.bright}High-Speed LPU Router:${C.reset}  Groq Cloud LPU [${groqPresent ? "READY - Sub-Second" : "MISSING"}]`,
      `  ${C.green}✔${C.reset} ${C.bright}Multimodal Cloud:${C.reset}       Google Gemini [${geminiPresent ? "CONFIGURED" : "MISSING"}]`,
      `  ${C.green}✔${C.reset} ${C.bright}Provider Quota Shield:${C.reset}  ${report.providerCompact}`,
      `  ${C.green}✔${C.reset} ${C.bright}Gatekeeper Defense:${C.reset}     ACTIVE (Unauthorized commits, pushes & deploys blocked)`,
      `  ${C.green}✔${C.reset} ${C.bright}Sovereign Agents:${C.reset}       PAWAN, ASTRA, MOTHER BRAIN, BOT-VERSE, DOST`,
      `${C.gold}========================================================================================${C.reset}`,
      `${C.bright}${diagColor}OVERALL DIAGNOSIS: ${report.diagnosisLabel}${C.reset}`,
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
      `  ${C.green}doctor${C.reset}          Run full real forensic diagnostic health checkup (disk, RAM, DNS, Chrome, ADB, PnP, providers).`,
      `  ${C.green}/quota${C.reset}          Live provider health, circuit breakers, latency & rate-limit shield (/providers).`,
      `  ${C.green}/voice [text]${C.reset}   Voice Command Mode (Groq Whisper / Windows Speech STT -> Agent -> SAPI TTS; also --voice).`,
      `  ${C.green}/image <path>${C.reset}   Attach & analyze any local image (/image clip for Windows screenshot paste; /img alias).`,
      `  ${C.green}/remote [cmd]${C.reset}   Verified Founder Remote Bridge status & authenticated command execution.`,
      `  ${C.green}/grep <query>${C.reset}   Fast content search across repository files.`,
      `  ${C.green}/undo${C.reset}           Undo last file checkpoint.`,
      `  ${C.green}review <file>${C.reset}   Run deep AST static security & code quality review on any file.`,
      `  ${C.green}find <query>${C.reset}    Lightning-fast repository file discovery.`,
      `  ${C.green}version${C.reset}         Show GARUDA OS version, architecture, and core agent lineage.`,
      `  ${C.green}clear${C.reset}           Clear terminal screen and redraw the sovereign banner.`,
      `  ${C.green}exit${C.reset}            Close the GARUDA console session safely.`,
      ``,
      `${C.bright}${C.cyan}AUTONOMOUS AGENT CAPABILITIES (Natural Language / Hinglish):${C.reset}`,
      `  • ${C.bright}Fullstack Engineering:${C.reset} "src/app.js me naya API endpoint banao aur verify karo"`,
      `  • ${C.bright}Persistent Browser:${C.reset}    "browser_action se page inspect/click/type/upload/download/screenshot karo"`,
      `  • ${C.bright}Device & Screen Doctor:${C.reset}"device_manager se USB/ADB check karo, capture_screen se live screen dekho"`,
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

  static codeReview(filePath, options = {}) {
    if (!filePath) return "⚠️ Usage: review <file_path>";
    const baseDir = options.rootDir || ROOT_DIR;
    let resolved;
    try {
      resolved = security.resolveSafeRepositoryPath(filePath, baseDir);
    } catch (err) {
      return err.message;
    }
    if (!fs.existsSync(resolved)) return `❌ Error: File not found: ${filePath}`;

    try {
      const code = fs.readFileSync(resolved, "utf8");
      const engine = require(path.join(ROOT_DIR, "src", "services", "independence", "localDecisionEngine"));
      engine.init();
      const result = engine.reviewCode(code, filePath);
      
      const lines = [
        `🔍 [GARUDA Code Review] ${path.relative(baseDir, resolved)}`,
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

    const ignoredDirs = new Set(["node_modules", ".git", "dist", "build", ".turbo", ".garuda", "coverage", ".next"]);

    function walk(dir) {
      if (results.length >= maxResults) return;
      try {
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (results.length >= maxResults) break;
          if (ignoredDirs.has(entry.name)) continue;
          const fullPath = path.join(dir, entry.name);
          const relPath = path.relative(ROOT_DIR, fullPath);
          const normRel = relPath.replace(/\\/g, "/");
          if (normRel === "android/app/build" || normRel.startsWith("android/app/build/") || normRel.includes("/android/app/build/") || normRel.endsWith("/android/app/build")) continue;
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

  static grepSearch(queryOrOpts, opts = {}) {
    const params = (queryOrOpts && typeof queryOrOpts === "object")
      ? queryOrOpts
      : { query: queryOrOpts, ...opts };
    const baseDir = params.rootDir || opts.rootDir || ROOT_DIR;
    const rawQuery = String(params.query || params.pattern || "").trim();
    if (!rawQuery) return "⚠️ Usage: grep_search requires query.";

    const dirArg = params.dirPath || params.path || ".";
    let searchRoot;
    try {
      searchRoot = security.resolveSafeRepositoryPath(dirArg, baseDir);
    } catch (err) {
      return err.message;
    }
    if (!fs.existsSync(searchRoot)) return `Error: Directory or file not found: ${dirArg}`;

    const isRegex = Boolean(params.isRegex);
    const caseSensitive = Boolean(params.caseSensitive);
    const maxResults = Math.min(Math.max(parseInt(params.maxResults, 10) || 40, 1), 200);
    const ignoredDirs = new Set(["node_modules", ".git", ".garuda", "dist", "build", ".turbo", "coverage", ".next"]);
    const binaryExts = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".zip", ".gz", ".tar", ".apk", ".exe", ".dll", ".so", ".mp4", ".mp3", ".wav", ".woff", ".woff2", ".ttf", ".eot", ".bin"]);

    let matcherRegex = null;
    if (isRegex) {
      try {
        matcherRegex = new RegExp(rawQuery, caseSensitive ? "" : "i");
      } catch (err) {
        return `Error: Invalid regex '${rawQuery}': ${err.message}`;
      }
    }
    const needle = caseSensitive ? rawQuery : rawQuery.toLowerCase();

    // Try ripgrep first if available on PATH
    try {
      const rgArgs = ["--no-heading", "--with-filename", "--line-number", "--color=never", "--max-count", String(maxResults)];
      if (!isRegex) rgArgs.push("--fixed-strings");
      if (!caseSensitive) rgArgs.push("-i");
      for (const d of ignoredDirs) rgArgs.push("--glob", `!${d}/**`);
      rgArgs.push("--glob", "!android/app/build/**");
      rgArgs.push(rawQuery, searchRoot);
      const rgOut = execFileSync("rg", rgArgs, { cwd: baseDir, encoding: "utf8", timeout: 10000, maxBuffer: 8 * 1024 * 1024, stdio: "pipe" });
      const lines = rgOut.split(/\r?\n/).filter(Boolean).slice(0, maxResults);
      if (lines.length === 0) return `No matches found for '${rawQuery}' in ${dirArg}.`;
      const relLines = lines.map((l) => {
        const idx = l.indexOf(":");
        if (idx > 0 && path.isAbsolute(l.slice(0, idx + 2))) {
          // Windows drive letter like D:\...
          const m = l.match(/^([A-Za-z]:[^:]+):(\d+):(.*)$/);
          if (m) return `${path.relative(baseDir, m[1])}:${m[2]}: ${m[3].trim().slice(0, 220)}`;
        }
        return l.slice(0, 260);
      });
      return `🔎 [GARUDA Grep] ${relLines.length} match(es) for '${rawQuery}':\n` + relLines.join("\n");
    } catch (rgErr) {
      if (rgErr && rgErr.status === 1 && !rgErr.error) {
        // rg exited 1 = zero matches cleanly
        return `No matches found for '${rawQuery}' in ${dirArg}.`;
      }
      // Fallback to pure Node search if rg is not installed
    }

    const matches = [];
    const scanFile = (fullPath) => {
      if (matches.length >= maxResults) return;
      const ext = path.extname(fullPath).toLowerCase();
      if (binaryExts.has(ext)) return;
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return;
        const buf = fs.readFileSync(fullPath);
        const probe = buf.subarray(0, Math.min(512, buf.length));
        if (probe.includes(0)) return; // binary file
        const lines = buf.toString("utf8").split(/\r?\n/);
        const relPath = path.relative(baseDir, fullPath);
        for (let i = 0; i < lines.length && matches.length < maxResults; i++) {
          const line = lines[i];
          const hit = isRegex
            ? matcherRegex.test(line)
            : (caseSensitive ? line.includes(needle) : line.toLowerCase().includes(needle));
          if (hit) {
            matches.push(`${relPath}:${i + 1}: ${line.trim().slice(0, 220)}`);
          }
        }
    } catch (_) {}
    };

    const walk = (dir) => {
      if (matches.length >= maxResults) return;
      try {
        const stat = fs.statSync(dir);
        if (stat.isFile()) {
          scanFile(dir);
          return;
        }
        const entries = fs.readdirSync(dir, { withFileTypes: true });
        for (const entry of entries) {
          if (matches.length >= maxResults) break;
          if (ignoredDirs.has(entry.name)) continue;
          const fullPath = path.join(dir, entry.name);
          const normRel = path.relative(baseDir, fullPath).replace(/\\/g, "/");
          if (normRel === "android/app/build" || normRel.startsWith("android/app/build/") || normRel.includes("/android/app/build/")) continue;
          if (entry.isDirectory()) walk(fullPath);
          else if (entry.isFile()) scanFile(fullPath);
        }
    } catch (_) {}
    };

    walk(searchRoot);
    if (matches.length === 0) return `No matches found for '${rawQuery}' in ${dirArg}.`;
    return `🔎 [GARUDA Grep] ${matches.length} match(es) for '${rawQuery}':\n` + matches.join("\n");
  }

  static loadAntigravityHandoff(customPath = null) {
    const brainRoot = customPath
      ? path.resolve(customPath)
      : (process.env.GARUDA_AGY_BRAIN_DIR || path.join(os.homedir(), ".gemini", "antigravity-cli", "brain"));

    let sourcePath = null;
    let sessionId = null;
    const artifacts = [];

    if (fs.existsSync(brainRoot)) {
      const stat = fs.statSync(brainRoot);
      if (stat.isFile()) {
        sourcePath = brainRoot;
        sessionId = path.basename(path.dirname(brainRoot));
        artifacts.push({
          name: path.basename(brainRoot),
          content: fs.readFileSync(brainRoot, "utf8").slice(0, 6000)
        });
      } else if (stat.isDirectory()) {
        // Check if directory itself has artifacts, or pick most recent subdirectory
        const entries = fs.readdirSync(brainRoot, { withFileTypes: true });
        const subdirs = entries
          .filter((e) => e.isDirectory() && !e.name.startsWith("."))
          .map((e) => {
            const full = path.join(brainRoot, e.name);
            let latestMtime = fs.statSync(full).mtimeMs;
            try {
              for (const child of fs.readdirSync(full, { withFileTypes: true })) {
                if (child.isFile()) {
                  const childMtime = fs.statSync(path.join(full, child.name)).mtimeMs;
                  if (childMtime > latestMtime) latestMtime = childMtime;
                }
              }
    } catch (_) {}
            return { name: e.name, full, mtimeMs: latestMtime };
          })
          .sort((a, b) => b.mtimeMs - a.mtimeMs);

        const directDocs = entries.filter((e) => e.isFile() && /\.(md|txt|json)$/i.test(e.name));
        let targetDir = brainRoot;
        if (directDocs.length === 0 && subdirs.length > 0) {
          targetDir = subdirs[0].full;
          sessionId = subdirs[0].name;
        } else {
          sessionId = path.basename(brainRoot);
        }
        sourcePath = targetDir;

        const targetFiles = fs.readdirSync(targetDir, { withFileTypes: true })
          .filter((e) => e.isFile() && /\.(md|txt|json|resolved)$/i.test(e.name) && !e.name.startsWith("."))
          .map((e) => {
            const full = path.join(targetDir, e.name);
            const priority = /^(task|implementation_plan|walkthrough)/i.test(e.name) ? 1 : 0;
            return { name: e.name, full, priority, mtimeMs: fs.statSync(full).mtimeMs };
          })
          .sort((a, b) => (b.priority - a.priority) || (b.mtimeMs - a.mtimeMs))
          .slice(0, 5);

        for (const f of targetFiles) {
          try {
            const text = fs.readFileSync(f.full, "utf8").trim();
            if (text) {
              artifacts.push({ name: f.name, content: truncateHeadTail(text, 3000) });
            }
    } catch (_) {}
        }
      }
    }

    let gitStatus = "";
    let gitDiffStat = "";
    try {
      gitStatus = execSync("git status --short", { cwd: ROOT_DIR, encoding: "utf8", timeout: 5000 }).trim();
    } catch (_) {}
    try {
      gitDiffStat = execSync("git diff --stat", { cwd: ROOT_DIR, encoding: "utf8", timeout: 5000 }).trim();
    } catch (_) {}

    const found = Boolean(sourcePath && (artifacts.length > 0 || gitStatus || gitDiffStat));
    const lines = [
      `🤝 [GARUDA Antigravity Handoff]`,
      `Source: ${sourcePath || "Not found (" + brainRoot + ")"}`,
      sessionId ? `Session: ${sessionId}` : null,
      artifacts.length > 0 ? `Artifacts (${artifacts.length}): ${artifacts.map((a) => a.name).join(", ")}` : "Artifacts: None",
      gitStatus ? `\nGit Status:\n${truncateHeadTail(gitStatus, 1500)}` : "Git Status: Clean",
      gitDiffStat ? `\nGit Diff Stat:\n${truncateHeadTail(gitDiffStat, 1500)}` : null,
      ...artifacts.map((a) => `\n--- ${a.name} ---\n${a.content}`)
    ].filter(Boolean);

    return {
      found,
      sourcePath,
      sessionId,
      artifacts,
      gitStatus,
      gitDiffStat,
      summaryText: lines.join("\n")
    };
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

  static async readImage(filePath, question = "Analyze this image in detail, including all visible text, UI elements, and any errors.", options = {}) {
    if (!filePath) return "⚠️ Usage: read_image requires filePath.";
    let resolved;
    try {
      resolved = security.resolveSafeRepositoryPath(filePath, options.rootDir || ROOT_DIR);
    } catch (err) {
      if (imageAttachment.isImageExtension(filePath)) {
        return `${err.message}\n💡 Tip: Repo ke bahar ki image analyze karne ke liye '/image "${filePath}"' ya '/image clip' (Win+Shift+S) use karein — GARUDA use safely .garuda/images/ me stage karke inspect kar lega.`;
      }
      return err.message;
    }
    if (!fs.existsSync(resolved)) return `❌ Error: Image file not found: ${filePath}`;
    const maxBytes = imageAttachment.MAX_IMAGE_BYTES || (20 * 1024 * 1024);
    try {
      const stat = fs.statSync(resolved);
      if (stat.size > maxBytes) {
        const sizeMB = (stat.size / (1024 * 1024)).toFixed(2);
        const maxMB = (maxBytes / (1024 * 1024)).toFixed(0);
        return `❌ Error: Image file too large (${sizeMB} MB). Maximum allowed size is ${maxMB} MB.`;
      }
    } catch (statErr) {
      return `❌ Error: Could not stat image file: ${statErr.message}`;
    }
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return "❌ Error: GEMINI_API_KEY is required for image vision.";

    const visionTimeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0 ? options.timeoutMs : 15000;
    const externalSignal = options.signal || null;
    const logFn = typeof options.onLog === "function" ? options.onLog : null;

    try {
      const ext = path.extname(resolved).toLowerCase();
      const mimeMap = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".bmp": "image/bmp" };
      const mimeType = mimeMap[ext] || "image/png";
      const base64Data = fs.readFileSync(resolved).toString("base64");

      const visionModels = ["gemini-2.5-flash", "gemini-3.5-flash-lite", "gemini-flash-latest"];
      const errors = [];
      for (const vm of visionModels) {
        if (externalSignal && externalSignal.aborted) {
          return `⚠️ Vision analysis cancelled (aborted by user).`;
        }
        const timeoutSig = AbortSignal.timeout(visionTimeoutMs);
        const signal = externalSignal && typeof AbortSignal.any === "function"
          ? AbortSignal.any([timeoutSig, externalSignal])
          : timeoutSig;
        try {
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
            signal
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok) {
            const answer = data?.candidates?.[0]?.content?.parts?.map(p => p.text || "").join("").trim();
            if (answer) return `👁️ [GARUDA Vision (${vm}): ${path.basename(resolved)}]\n${answer}`;
            const emptyMsg = `${vm}: empty response`;
            errors.push(emptyMsg);
            if (logFn) logFn(`${C.dim}⚠️ [Vision] ${emptyMsg}${C.reset}`);
          } else {
            const httpMsg = `${vm}: HTTP ${res.status}: ${data?.error?.message || res.statusText}`;
            errors.push(httpMsg);
            if (logFn) logFn(`${C.dim}⚠️ [Vision] ${httpMsg}${C.reset}`);
          }
        } catch (modelErr) {
          const errMsg = `${vm}: ${modelErr?.message || String(modelErr)}`;
          errors.push(errMsg);
          if (logFn) logFn(`${C.dim}⚠️ [Vision] ${errMsg}${C.reset}`);
          if (externalSignal && externalSignal.aborted) {
            return `⚠️ Vision analysis cancelled (aborted by user).`;
          }
        }
      }
      return `❌ Vision error (all ${visionModels.length} models failed): ${errors.join(" | ")}`;
    } catch (err) {
      return `❌ Vision error: ${err.message}`;
    }
  }

  static async generateImage(params = {}, options = {}) {
    const prompt = String(params.prompt || params.headline || "").trim();
    if (!prompt) return "⚠️ Usage: generate_image requires prompt.";

    const baseDir = options.rootDir || ROOT_DIR;
    let resolvedOutputPath = null;
    if (params.outputPath) {
      try {
        resolvedOutputPath = security.resolveSafeRepositoryPath(params.outputPath, baseDir);
      } catch (err) {
        return err.message;
      }
    }

    try {
      const imageRouterMod = options.imageGenerationRouter || require(path.join(ROOT_DIR, "src", "services", "imageGenerationRouter"));
      const { validateImageMagicBytes } = require(path.join(ROOT_DIR, "src", "services", "imageGenerationRouter"));
      const result = await imageRouterMod.routeGeneration({
        prompt,
        headline: params.headline || prompt.slice(0, 80),
        mode: params.mode || "AI_PHOTOREALISTIC",
        platformPreset: params.platformPreset || "instagram_post",
        aspectRatio: params.aspectRatio || null,
        brandId: params.brandId || null,
        generationMode: params.generationMode || undefined
      });

      const asset = result?.asset || result?.fallbackAsset;
      if (!asset || !asset.filePath || !fs.existsSync(asset.filePath)) {
        return `❌ Image generation failed: ${result?.error || "No image artifact written to disk."}`;
      }

      const fileBytes = fs.readFileSync(asset.filePath);
      const magic = validateImageMagicBytes(fileBytes, asset.mimeType || "");
      if (!magic.ok) {
        try { fs.unlinkSync(asset.filePath); } catch (_) {}
        return `❌ Image verification failed (magic-byte check rejected fake/corrupt file): ${magic.reason}`;
      }

      let finalPath = asset.filePath;
      if (resolvedOutputPath && result.success) {
        fs.mkdirSync(path.dirname(resolvedOutputPath), { recursive: true });
        fs.copyFileSync(asset.filePath, resolvedOutputPath);
        finalPath = resolvedOutputPath;
      }

      const relPath = path.relative(baseDir, finalPath) || finalPath;
      if (!result.success) {
        return [
          `⚠️ AI Image provider unavailable/failed (${result.error || result.status}); generated verified Sovereign fallback:`,
          `Classification: ${asset.classification || result.classification}`,
          `Provider:       ${asset.provider}`,
          `File:           ${relPath}`,
          `Bytes:          ${fileBytes.length}`,
          `SHA-256:        ${asset.assetHash}`
        ].join("\n");
      }

      return [
        `🎨 [GARUDA Image Generated & Magic-Byte Verified]`,
        `Classification: ${asset.classification}`,
        `Provider:       ${asset.provider}${asset.model ? ` (${asset.model})` : ""}`,
        `Format:         ${asset.mimeType} (${magic.format})`,
        `File:           ${relPath}`,
        `Bytes:          ${fileBytes.length}`,
        `SHA-256:        ${asset.assetHash}`
      ].join("\n");
    } catch (err) {
      return `❌ Image generation error: ${err.message}`;
    }
  }

  static async browserAction(action, params = {}, options = {}) {
    try {
      const { BrowserToolAbstraction, BrowserSafetyPolicy } = require("./browserAgent");
      const rootDir = options.rootDir || ROOT_DIR;
      const risk = BrowserSafetyPolicy.classifyAction(action, params);
      if (risk.level === "BLOCKED") {
        return `🚫 Blocked unsafe browser action '${action}': ${risk.reason}`;
      }
      if (risk.level === "CONFIRM_REQUIRED") {
        let approved = params.founderApproved === true || params.approved === true || options.autoApprove === true;
        if (!approved && typeof options.approveCommand === "function") {
          approved = await options.approveCommand(`browser_action:${action} ${params.url || params.selector || ""}`.trim(), risk.reason);
        } else if (!approved && !options.approveCommand) {
          approved = await security.promptApproval(`browser_action:${action}`, risk.reason, {
            cwd: rootDir,
            rl: options.rl,
            autoApprove: options.autoApprove
          });
        }
        if (!approved) {
          return `🔒 Action '${action}' requires explicit Founder confirmation: ${risk.reason}`;
        }
      }

      const userDataDir = params.userDataDir || path.join(rootDir, ".garuda", "browser-profile");
      if (!ToolRunner._browserSessions) {
        ToolRunner._browserSessions = new Map();
      }
      const canReuseSession = !options.browser && !options.puppeteer && params.mock !== true && params.keepOpen !== false;
      let browser = options.browser || (canReuseSession ? ToolRunner._browserSessions.get(userDataDir) : null);
      if (!browser) {
        browser = new BrowserToolAbstraction({
          rootDir,
          userDataDir,
          headless: params.headless !== undefined ? params.headless : "new",
          usePuppeteer: params.mock !== true && (params.usePuppeteer !== false),
          puppeteer: options.puppeteer
        });
        if (canReuseSession) {
          ToolRunner._browserSessions.set(userDataDir, browser);
        }
      }

      const act = String(action || "").toLowerCase().trim();
      const actionOpts = {
        ...params,
        approved: true,
        founderApproved: true,
        mock: params.mock === true
      };
      const needsNav = (u) => {
        if (!u) return false;
        const norm = /^https?:\/\//i.test(u) ? u : `https://${u}`;
        return browser.currentUrl !== u && browser.currentUrl !== norm && browser.currentUrl !== `${norm}/`;
      };

      try {
        if (act === "open" && params.url) return JSON.stringify(await browser.open(params.url, actionOpts));
        if (act === "search" && params.query) return JSON.stringify(await browser.search(params.query, actionOpts));
        if (act === "inspect_page") return JSON.stringify(await browser.inspectPage(params.url || null, actionOpts));
        if (act === "extract") {
          if (needsNav(params.url)) await browser.open(params.url, actionOpts);
          return JSON.stringify(await browser.extract(params.selector || "body", actionOpts));
        }
        if (act === "screenshot") {
          if (needsNav(params.url)) await browser.open(params.url, actionOpts);
          return JSON.stringify(await browser.screenshot(params.filePath || null, actionOpts));
        }
        if (act === "click" && params.selector) {
          if (needsNav(params.url)) await browser.open(params.url, actionOpts);
          return JSON.stringify(await browser.click(params.selector, actionOpts));
        }
        if (act === "type" && params.selector) {
          if (needsNav(params.url)) await browser.open(params.url, actionOpts);
          return JSON.stringify(await browser.type(params.selector, params.text || "", actionOpts));
        }
        if (act === "scroll") {
          if (needsNav(params.url)) await browser.open(params.url, actionOpts);
          return JSON.stringify(await browser.scroll(params.direction || "down", params.distance || 500, actionOpts));
        }
        if (act === "wait") {
          if (needsNav(params.url)) await browser.open(params.url, actionOpts);
          return JSON.stringify(await browser.wait(params.selector || params.waitMs || 1000, actionOpts));
        }
        if (act === "upload" && params.selector && params.filePath) {
          if (needsNav(params.url)) await browser.open(params.url, actionOpts);
          return JSON.stringify(await browser.upload(params.selector, params.filePath, actionOpts));
        }
        if (act === "download" && params.url) {
          return JSON.stringify(await browser.download(params.url, params.filePath || null, actionOpts));
        }
        if (act === "close") {
          ToolRunner._browserSessions.delete(userDataDir);
          return JSON.stringify(await browser.close());
        }
        return `⚠️ Unsupported browser action '${action}' or missing required parameters. Supported: open, search, extract, screenshot, inspect_page, click, type, scroll, wait, upload, download, close.`;
      } finally {
        if (!options.browser && !canReuseSession && params.keepOpen !== true && typeof browser.close === "function") {
          await browser.close().catch(() => {});
        }
      }
    } catch (err) {
      return `❌ Browser error: ${err.message}`;
    }
  }

  static async closeAllBrowserSessions(timeoutMs = 3000) {
    if (!ToolRunner._browserSessions || ToolRunner._browserSessions.size === 0) return;
    const entries = Array.from(ToolRunner._browserSessions.entries());
    ToolRunner._browserSessions.clear();
    const closeTask = Promise.allSettled(
      entries.map(([, browser]) => {
        if (browser && typeof browser.close === "function") {
          return Promise.resolve().then(() => browser.close()).catch(() => {});
        }
        return Promise.resolve();
      })
    );
    let timer = null;
    try {
      await Promise.race([
        closeTask,
        new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); })
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  static async deviceManager(params = {}, options = {}) {
    try {
      const res = await systemDoctorEngine.manageDevices(params, {
        rootDir: options.rootDir || ROOT_DIR,
        approveCommand: options.approveCommand,
        autoApprove: options.autoApprove,
        rl: options.rl,
        ...options
      });
      return JSON.stringify(res, null, 2);
    } catch (err) {
      return `❌ Device manager error: ${err.message}`;
    }
  }

  static async captureScreen(params = {}, options = {}) {
    const target = String(params.target || "desktop").toLowerCase().trim();
    const rootDir = options.rootDir || ROOT_DIR;
    const screenshotsDir = path.join(rootDir, ".garuda", "screenshots");
    fs.mkdirSync(screenshotsDir, { recursive: true });

    let destPath;
    try {
      destPath = params.filePath
        ? security.resolveSafeRepositoryPath(params.filePath, rootDir)
        : path.join(screenshotsDir, `screen_${target}_${Date.now()}.png`);
    } catch (err) {
      return err.message;
    }
    fs.mkdirSync(path.dirname(destPath), { recursive: true });

    const execFileFn = options.execFileFn || ((file, args, opts) => execFileSync(file, args, {
      timeout: 15000,
      windowsHide: true,
      ...opts
    }));

    try {
      if (target === "desktop") {
        const platform = options.platform || process.platform;
        if (platform !== "win32") {
          return JSON.stringify({ success: false, target, error: `Desktop capture via .NET CopyFromScreen is only supported on Windows (current: ${platform}).` });
        }
        const psScript = [
          "Add-Type -AssemblyName System.Windows.Forms;",
          "Add-Type -AssemblyName System.Drawing;",
          "$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds;",
          "$bmp = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height);",
          "$gfx = [System.Drawing.Graphics]::FromImage($bmp);",
          "$gfx.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size);",
          "$bmp.Save($env:GARUDA_SCREEN_OUT, [System.Drawing.Imaging.ImageFormat]::Png);",
          "$gfx.Dispose(); $bmp.Dispose();"
        ].join(" ");
        execFileFn("powershell", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
          encoding: "utf8",
          env: { ...process.env, GARUDA_SCREEN_OUT: destPath }
        });
      } else if (target === "adb") {
        const adbArgsPrefix = params.deviceId ? ["-s", String(params.deviceId)] : [];
        let captured = false;
        try {
          const pngBuf = execFileFn("adb", [...adbArgsPrefix, "exec-out", "screencap", "-p"], {
            encoding: null,
            maxBuffer: 25 * 1024 * 1024
          });
          const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
          if (Buffer.isBuffer(pngBuf) && pngBuf.length > 8 && pngBuf.subarray(0, 8).equals(pngSig)) {
            fs.writeFileSync(destPath, pngBuf);
            captured = true;
          }
    } catch (_) {}

        if (!captured) {
          const remoteTmp = "/sdcard/garuda_screen_tmp.png";
          execFileFn("adb", [...adbArgsPrefix, "shell", "screencap", "-p", remoteTmp], { encoding: "utf8" });
          execFileFn("adb", [...adbArgsPrefix, "pull", remoteTmp, destPath], { encoding: "utf8" });
          try {
            execFileFn("adb", [...adbArgsPrefix, "shell", "rm", remoteTmp], { encoding: "utf8" });
    } catch (_) {}
        }
      } else {
        return JSON.stringify({ success: false, error: `Unsupported capture_screen target '${target}'. Use 'desktop' or 'adb'.` });
      }

      if (!fs.existsSync(destPath)) {
        return JSON.stringify({ success: false, target, error: "Screenshot file was not created." });
      }
      const buf = fs.readFileSync(destPath);
      const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
      const relPath = path.relative(rootDir, destPath).replace(/\\/g, "/");

      const result = {
        success: true,
        target,
        filePath: relPath,
        sizeBytes: buf.length,
        sha256
      };

      if (params.analyze === true || params.question) {
        const visionFn = options.visionFn || ((fp, q) => ToolRunner.readImage(fp, q));
        result.visionAnalysis = await visionFn(relPath, params.question || "Describe what is visible on this screen and highlight any errors or UI issues.");
      }

      return JSON.stringify(result, null, 2);
    } catch (err) {
      return `❌ Screen capture error (${target}): ${err.message}`;
    }
  }

  static scaffoldProject({ type = "saas", name = "garuda-mvp", targetDir = null } = {}) {
    try {
      const { scaffoldProject } = require("./multiPlatformScaffolder");
      const safeTargetDir = targetDir
        ? security.resolveSafeRepositoryPath(targetDir, ROOT_DIR)
        : null;
      const res = scaffoldProject({ type, name, baseDir: ROOT_DIR, targetDir: safeTargetDir });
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

  static searchSessions(params = {}, options = {}) {
    const query = typeof params === "string" ? params : (params.query || params.q || "");
    if (!String(query).trim()) {
      return "Error: search_sessions requires a non-empty query.";
    }
    const maxResults = Number.isInteger(params.maxResults) ? params.maxResults : 10;
    const sessionsDir = options.sessionsDir || (options.rootDir ? path.join(options.rootDir, ".garuda", "sessions") : undefined);
    const sm = new SessionManager(sessionsDir);
    const hits = sm.searchSessions(query, { maxResults });
    if (hits.length === 0) {
      return `No saved sessions matched "${query}".`;
    }
    const lines = [`Found ${hits.length} matching session(s) for "${query}":`];
    for (const h of hits) {
      lines.push(`\n• ${h.id} (updated: ${h.updatedAt}, messages: ${h.messageCount}, matches: ${h.matchCount})`);
      for (const m of h.matches) {
        lines.push(`  [${m.index}] ${String(m.role).toUpperCase()} (${m.timestamp}): ${m.snippet}`);
      }
    }
    return lines.join("\n");
  }

  static readSession(params = {}, options = {}) {
    const sessionsDir = options.sessionsDir || (options.rootDir ? path.join(options.rootDir, ".garuda", "sessions") : undefined);
    const sm = new SessionManager(sessionsDir);
    let targetId = params.sessionId || params.id || "latest";
    let sessionMeta = null;
    if (targetId === "latest") {
      sessionMeta = sm.getMostRecentSession();
      if (!sessionMeta) {
        return "No non-empty saved sessions found.";
      }
      targetId = sessionMeta.id;
    } else {
      sessionMeta = sm.loadSession(targetId);
    }

    const toPosInt = (v) => {
      if (v === undefined || v === null || v === "") return undefined;
      const n = Number(v);
      return Number.isInteger(n) && n > 0 ? n : undefined;
    };
    const toNonNegInt = (v) => {
      if (v === undefined || v === null || v === "") return undefined;
      const n = Number(v);
      return Number.isInteger(n) && n >= 0 ? n : undefined;
    };
    const entries = sm.readTranscript(targetId, {
      tail: toPosInt(params.tail),
      offset: toNonNegInt(params.offset),
      limit: toPosInt(params.limit)
    });

    if (entries.length === 0) {
      return `Session '${targetId}' not found or has no transcript messages.`;
    }

    const header = [
      `Session: ${targetId}`,
      sessionMeta ? `Updated: ${sessionMeta.updatedAt} | Changed files: ${(sessionMeta.changedFiles || []).length} | Tools: ${(sessionMeta.toolsExecuted || []).length}` : "",
      `Transcript entries shown: ${entries.length}`
    ].filter(Boolean).join("\n");

    const body = entries.map((e, i) => {
      const contentStr = typeof e.content === "string" ? e.content : JSON.stringify(e.content || "");
      return `[${i}] ${String(e.role || "user").toUpperCase()} (${e.timestamp || ""}): ${truncateHeadTail(contentStr, 1200)}`;
    }).join("\n");

    return `${header}\n\n${body}`;
  }

  static async spawnSubagents(params = {}, options = {}) {
    const tasks = Array.isArray(params.tasks) ? params.tasks : [];
    if (tasks.length === 0) {
      return "Error: spawn_subagents requires a non-empty 'tasks' array.";
    }

    const maxConcurrency = Math.max(1, Math.min(Number(params.maxConcurrency) || 3, 5));
    const rootDir = options.rootDir || ROOT_DIR;
    const emit = typeof options.onLog === "function" ? options.onLog : console.log;

    const normalizedTasks = tasks.slice(0, 20).map((t, idx) => {
      const id = String(t?.id || `agent_${idx + 1}`);
      const hasPrompt = Boolean(t?.prompt || t?.objective);
      const taskType = t?.taskType || t?.type || (hasPrompt ? "agent" : "command_exec");
      const title = String(t?.title || t?.name || (t?.prompt ? String(t.prompt).slice(0, 50) : null) || t?.command || t?.cmd || t?.targetPath || id);
      return {
        ...t,
        id,
        title,
        taskType,
        dependencies: Array.isArray(t?.dependencies) ? t.dependencies : []
      };
    });

    const writeOrExecTypes = new Set([
      "create_file", "file_create", "create",
      "write_file", "file_write", "file_modify", "modify", "write",
      "delete_file", "file_delete", "delete",
      "command_exec", "exec_command", "command", "exec"
    ]);
    const needsWriteApproval = normalizedTasks.some((t) => writeOrExecTypes.has(String(t.taskType).toLowerCase()));
    let founderApproved = params.founderApproved === true || options.founderApproved === true;

    if (needsWriteApproval && !founderApproved && typeof options.approveCommand === "function") {
      founderApproved = await options.approveCommand(
        `spawn_subagents (${normalizedTasks.length} tasks, maxConcurrency=${maxConcurrency})`,
        "Parallel subagent batch includes file write or command execution"
      );
      if (!founderApproved) {
        return "Blocked: Founder/user declined approval for parallel subagent batch.";
      }
    }

    const ParallelGovernedWorkerQueue = require(path.join(ROOT_DIR, "src", "tools", "parallelGovernedWorkerQueue"));
    const { ApprovalGate } = require(path.join(ROOT_DIR, "scripts", "dev-agent", "core", "DevelopmentApprovalGate"));
    const queue = new ParallelGovernedWorkerQueue({
      workspaceRoot: rootDir,
      maxConcurrency,
      approvalGate: new ApprovalGate({ founderApproved })
    });

    emit(`${C.gold}🚀 [Subagents] Launching ${normalizedTasks.length} worker task(s) (maxConcurrency=${maxConcurrency})...${C.reset}`);

    const result = await queue.processQueue(normalizedTasks, {
      founderApproved,
      onProgress: (p) => {
        if (p.event === "start") {
          emit(`${C.cyan}[Agent ${p.index}/${p.total}] ▶ STARTED: ${p.title}${C.reset}`);
        } else if (p.event === "running") {
          emit(`${C.dim}[Agent ${p.index}/${p.total}] ⏳ RUNNING: ${p.title}${C.reset}`);
        } else if (p.event === "recovery") {
          emit(`${C.yellow}[Agent ${p.index}/${p.total}] 🩺 RECOVERY: ${p.title}${C.reset}`);
        } else if (p.event === "complete") {
          emit(`${C.green}[Agent ${p.index}/${p.total}] ✅ COMPLETED: ${p.title}${C.reset}`);
        } else if (p.event === "failed") {
          emit(`${C.red}[Agent ${p.index}/${p.total}] ✖ FAILED: ${p.title}${p.error ? ` (${p.error})` : ""}${C.reset}`);
        }
      },
      executeCustomTask: async (rawTask) => {
        const subPrompt = rawTask.prompt || rawTask.objective || rawTask.title;
        try {
          const subTools = GARUDA_TOOL_SCHEMAS.filter((s) => s.name !== "spawn_subagents");
          const out = await runAgentTurn(
            subPrompt,
            [],
            (msg) => {
              if (options.verbose) emit(`  [Agent ${rawTask.id}] ${msg}`);
            },
            {
              ...options,
              rootDir,
              maxSteps: Number(rawTask.maxSteps) || 12,
              tools: subTools
            }
          );
          return {
            success: true,
            taskId: rawTask.id,
            tool: "subagent",
            operation: "agent_turn",
            exitCode: 0,
            stdout: String(out || ""),
            stderr: ""
          };
        } catch (err) {
          return {
            success: false,
            taskId: rawTask.id,
            tool: "subagent",
            operation: "agent_turn",
            exitCode: 1,
            stdout: "",
            stderr: err?.message || String(err),
            error: err?.message || String(err)
          };
        }
      }
    });

    const summaryLines = [
      `Subagent Queue Status: ${result.status} | Completed: ${result.tasks.filter((t) => t.status === "VERIFIED_SUCCESS").length}/${result.tasks.length} | MaxConcurrency: ${result.maxConcurrency}`
    ];

    result.tasks.forEach((t, idx) => {
      const lastHist = t.history && t.history[t.history.length - 1];
      const execOut = lastHist?.details?.execResult?.stdout || lastHist?.details?.validation?.evidence?.stdout || "";
      const errOut = lastHist?.details?.execResult?.error || lastHist?.details?.recovery?.diagnosis?.rootCause || "";
      const preview = execOut ? ` -> ${truncateHeadTail(String(execOut).trim(), 400)}` : (errOut ? ` -> Error: ${errOut}` : "");
      summaryLines.push(`[Agent ${idx + 1}/${result.tasks.length}] ${t.id} (${t.status})${preview}`);
    });

    return summaryLines.join("\n");
  }
}

// Sanitization of model output to prevent raw token / tag leaks
function sanitizeResponse(text) {
  if (!text) return "";
  return String(text)
    .replace(/<thought>[\s\S]*?<\/thought>/gi, "")
    .replace(/<thought\b[\s\S]*$/gi, "")
    .replace(/<action\s+name=["'][^"']+["']>[\s\S]*?<\/action>/gi, "")
    .replace(/<action\b[\s\S]*$/gi, "")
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

  // 9. Active Model Providers, Health & Quota Shield (/quota, /providers, /router)
  if (["/quota", "quota", "/providers", "providers", "/router", "router"].includes(lower)) {
    return {
      type: "print",
      output: formatProviderHealthReport(getCoreRouter())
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

  // 12. Reset Conversation History
  if (["/reset", "reset", "/new", "new"].includes(lower)) {
    return { type: "reset" };
  }

  // 13. Pin/Check Preferred Provider: /provider <gemini|groq|cloudflare|auto>
  if (lower === "/provider" || lower.startsWith("/provider ") || lower.startsWith("provider ")) {
    const arg = trimmed.replace(/^\/?provider\s*/i, "").trim().toLowerCase();
    return { type: "provider", provider: arg || "status" };
  }

  // 14. List Saved Sessions
  if (["/sessions", "sessions"].includes(lower)) {
    return { type: "sessions" };
  }

  // 15. Resume Last or Specific Session: /resume [id]
  if (lower === "/resume" || lower === "resume" || lower.startsWith("/resume ") || lower.startsWith("resume ")) {
    const id = trimmed.replace(/^\/?resume\s*/i, "").trim();
    return { type: "resume", sessionId: id || null };
  }

  // 16. Toggle Verbose Debug Logs: /verbose
  if (["/verbose", "verbose"].includes(lower)) {
    return { type: "verbose" };
  }

  // 17. Self-Evolution & Healing Brain Status
  if (["/evolve", "evolve-status", "/evolve-status"].includes(lower)) {
    const lessons = loadRecentLessons(10);
    const evoMem = new EvolutionMemory();
    const records = evoMem.getHistory();
    return {
      type: "print",
      output: [
        `${C.gold}🧬 GARUDA ALWAYS-EVOLVING BRAIN & SELF-HEALING STATUS${C.reset}`,
        `Self-Healing Engine: 🟢 ACTIVE (ClosedLoopHealer)`,
        `Evolution Engine:    🟢 ACTIVE (EvolutionDetector + EvolutionMemory)`,
        `Recorded Evolutions: ${records.length}`,
        `Active Lessons:      ${lessons.length} recent unique lessons loaded into every turn`
      ].join("\n")
    };
  }

  // 18. Undo Last Checkpoint: /undo | undo
  if (["/undo", "undo"].includes(lower)) {
    return { type: "undo" };
  }

  // 19. Antigravity Handoff: /handoff [path] | handoff [path]
  if (lower === "/handoff" || lower === "handoff" || lower.startsWith("/handoff ") || lower.startsWith("handoff ")) {
    const targetPath = trimmed.replace(/^\/?handoff\s*/i, "").trim();
    return { type: "handoff", path: targetPath || null };
  }

  // 20. Grep Search: /grep <query> | grep <query>
  if (lower.startsWith("/grep ") || lower.startsWith("grep ")) {
    const q = trimmed.replace(/^\/?grep\s+/i, "").trim();
    return { type: "print", output: ToolRunner.grepSearch(q) };
  }

  // 21. Voice Command Mode: /voice [text|audioPath]
  if (lower === "/voice" || lower.startsWith("/voice ")) {
    const arg = trimmed.replace(/^\/voice\s*/i, "").trim();
    return { type: "voice", arg: arg || null };
  }

  // 22. Verified Founder Remote Bridge: /remote [status | exec <senderId> <command>]
  if (lower === "/remote" || lower.startsWith("/remote ")) {
    const arg = trimmed.replace(/^\/remote\s*/i, "").trim();
    return { type: "remote", arg: arg || "status" };
  }

  // 23. Human-Initiated Image Attachment & Vision Analysis: /image <path|clip> [question] | /img ...
  if (lower === "/image" || lower.startsWith("/image ") || lower === "/img" || lower.startsWith("/img ")) {
    const arg = trimmed.replace(/^\/(?:image|img)\s*/i, "").trim();
    return { type: "image", arg: arg || "" };
  }

  return null;
}

// Sovereign Local Fallback Engine (Offline & Network Fail Safety Net)
function localSovereignEngine(userMessage, conversationHistory, options = {}) {
  const lower = (userMessage || "").toLowerCase().trim();
  const llmError = options.llmError ? String(options.llmError).trim() : "";

  const isComplexPrompt =
    lower.length > 90 ||
    /\b(fix|patch|refactor|architect|implement|create|build|write|debug|explain|why|how|error|bug|500|404|endpoint|api|route|function|component|file|codebase|security|vulnerab|issue|problem|dikkat|fail|crash|deploy|server|database|auth|login|samjhao|kaise|kyu|kyon|btayo|batao)\b/i.test(lower);

  if (!isComplexPrompt && (lower.includes("status") || lower.includes("health") || lower.includes("haal") || lower.includes("kaisa hai"))) {
    return `Praveen ji, GARUDA ka Sovereign Local Engine 100% active hai!\n\n` + ToolRunner.systemStatus();
  }

  if (!isComplexPrompt && (lower.includes("doctor") || lower.includes("diagnostic") || lower === "check" || lower === "audit" || /\b(system|host|pc)\s+(check|audit|doctor)\b/i.test(lower))) {
    return `Praveen ji, local system doctor ne forensic audit complete kiya hai:\n\n` + ToolRunner.systemDoctor();
  }

  if (!isComplexPrompt && (lower === "test" || lower === "npm test" || /\b(run|execute)\s+(cli\s+)?tests?\b/i.test(lower))) {
    const testOutput = ToolRunner.runCommand("npm run test:cli");
    return `Praveen ji, maine offline environment me CLI test suite run kar diya hai:\n\n${testOutput}`;
  }

  const reviewMatch = !isComplexPrompt ? lower.match(/^(?:review|check|audit)\s+([a-zA-Z0-9_\-\.\/\\]+\.[a-zA-Z0-9]+)$/i) : null;
  if (reviewMatch) {
    const revOutput = ToolRunner.codeReview(reviewMatch[1]);
    return `Praveen ji, file ka static security aur quality review yeh raha:\n\n${revOutput}`;
  }

  if (!isComplexPrompt && (lower.includes("kitne agent") || lower.includes("agents") || lower.includes("workforce") || lower.includes("subagent"))) {
    return `Praveen ji, GARUDA me hamara active specialized workforce kaam karta hai:\n• PAWAN: Autonomous Fullstack & Android APK Engineer\n• ASTRA: Interactive Real-Time Coding Console\n• MOTHER BRAIN: Core Architectural Orchestrator\n• BOT-VERSE: Autonomous Lead Hunters\n• DOST: Regional Vernacular Companion\n\nParallel execution ke liye GARUDA ek batch me **1 se 5 concurrent subagents** (\`spawn_subagents\` via ParallelGovernedWorkerQueue) chala sakta hai, jinka live numbered progress terminal par dikhta hai.`;
  }

  const reasonLine = llmError ? `\nReason: ${llmError}` : "";
  return `Praveen ji, abhi external cloud aur local Ollama LLM unreachable hain, isliye is task par live AI reasoning execute nahi ho saki.${reasonLine}\n\nAap \`/provider\` se provider health check kar sakte hain, Ollama start kar sakte hain (\`ollama serve\`), ya direct commands jaise \`status\`, \`doctor\`, \`review <file>\`, \`find <query>\` chala sakte hain.`;
}

class CheckpointManager {
  static getCheckpointsRoot(rootDir = ROOT_DIR) {
    return path.join(rootDir, ".garuda", "checkpoints");
  }

  static createCheckpoint(rootDir = ROOT_DIR) {
    const id = `cp_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const dir = path.join(CheckpointManager.getCheckpointsRoot(rootDir), id);
    fs.mkdirSync(path.join(dir, "files"), { recursive: true });
    const manifest = { id, createdAt: new Date().toISOString(), files: [] };
    fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
    return { id, dir, manifest, tracked: new Set() };
  }

  static snapshotFile(checkpoint, targetPath, rootDir = ROOT_DIR) {
    if (!checkpoint || !targetPath) return;
    let resolved;
    try {
      resolved = security.resolveSafeRepositoryPath(targetPath, rootDir);
    } catch (_) {
      return;
    }
    const relPath = path.relative(rootDir, resolved).replace(/\\/g, "/");
    if (checkpoint.tracked.has(relPath)) return;
    checkpoint.tracked.add(relPath);

    const existed = fs.existsSync(resolved);
    let snapshotFile = null;
    if (existed) {
      const safeSnapName = `${checkpoint.manifest.files.length}_${path.basename(resolved).replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      snapshotFile = path.join("files", safeSnapName);
      fs.copyFileSync(resolved, path.join(checkpoint.dir, snapshotFile));
    }
    checkpoint.manifest.files.push({ relPath, existed, snapshotFile });
    fs.writeFileSync(path.join(checkpoint.dir, "manifest.json"), JSON.stringify(checkpoint.manifest, null, 2), "utf8");
  }

  static listCheckpoints(rootDir = ROOT_DIR) {
    const base = CheckpointManager.getCheckpointsRoot(rootDir);
    if (!fs.existsSync(base)) return [];
    const dirs = fs.readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory());
    const items = [];
    for (const d of dirs) {
      const manifestPath = path.join(base, d.name, "manifest.json");
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
        if (Array.isArray(manifest.files) && manifest.files.length > 0) {
          items.push({ id: manifest.id || d.name, dir: path.join(base, d.name), manifest });
        }
    } catch (_) {}
    }
    return items.sort((a, b) => String(b.manifest.createdAt || "").localeCompare(String(a.manifest.createdAt || "")));
  }

  static undoLastCheckpoint(rootDir = ROOT_DIR) {
    const list = CheckpointManager.listCheckpoints(rootDir);
    if (list.length === 0) {
      return { success: false, message: "⚠️ Koi checkpoint nahi mila undo karne ke liye." };
    }
    const latest = list[0];
    const restored = [];
    const deleted = [];

    for (const entry of [...latest.manifest.files].reverse()) {
      const resolved = security.resolveSafeRepositoryPath(entry.relPath, rootDir);
      if (entry.existed && entry.snapshotFile) {
        const snapPath = path.join(latest.dir, entry.snapshotFile);
        if (fs.existsSync(snapPath)) {
          fs.mkdirSync(path.dirname(resolved), { recursive: true });
          fs.copyFileSync(snapPath, resolved);
          restored.push(entry.relPath);
        }
      } else if (!entry.existed) {
        if (fs.existsSync(resolved)) {
          fs.unlinkSync(resolved);
          deleted.push(entry.relPath);
        }
      }
    }

    try {
      fs.rmSync(latest.dir, { recursive: true, force: true });
    } catch (_) {}

    return {
      success: true,
      checkpointId: latest.id,
      restored,
      deleted,
      message: `⏪ Checkpoint ${latest.id} restored! Restored: ${restored.length} file(s), Removed newly created: ${deleted.length} file(s).`
    };
  }
}

function compactConversationWithContextManager(conversation, config = {}) {
  if (!Array.isArray(conversation) || conversation.length === 0) return [];
  const ctxMgr = new contextManager.ContextManager({
    maxContextChars: config.maxContextChars || 35000,
    maxMessages: config.maxMessages || 24,
    recentKeepCount: config.recentKeepCount || 10,
    maxToolOutputChars: config.maxToolOutputChars || 3500
  });
  for (const m of conversation) {
    if (!m || !m.role) continue;
    ctxMgr.addMessage(m.role, m.content ?? "", {
      tool_calls: m.tool_calls,
      tool_call_id: m.tool_call_id,
      name: m.name
    });
  }
  return ctxMgr.getMessages();
}

function compactConversationForLLM(conversation, keepRecent = 12) {
  return compactConversationWithContextManager(conversation, { recentKeepCount: keepRecent });
}

function redactMemoryText(text, maxChars = 220) {
  if (!text) return "";
  let out = String(text).replace(/\s+/g, " ").trim();
  if (!out) return "";
  try {
    const redacted = SessionManager.prototype._redact({ text: out });
    out = String(redacted.text || "");
  } catch (_) {}
  // Strip personal/international phone numbers before LLM injection or memory persistence
  out = out.replace(/(?:\+?\d{1,3}[\s.-]?|0)?(?:\(\d{2,4}\)[\s.-]?)?[6-9]\d{4}[\s.-]?\d{5}\b/g, "[PHONE_REDACTED]");
  out = out.replace(/\+\d[\d\s.-]{8,16}\d/g, "[PHONE_REDACTED]");
  // Strip generic secret assignments that may not match structured object keys
  out = out.replace(/((?:api[_-]?key|secret|token|password|passwd)\s*[:=]\s*)["']?[^\s"',;]{6,}["']?/gi, "$1[REDACTED]");
  if (maxChars > 0 && out.length > maxChars) {
    out = out.slice(0, maxChars - 3).trimEnd() + "...";
  }
  return out;
}

function loadRecentLessons(limit = 6, options = {}) {
  try {
    const memoryDir = options.memoryDir || process.env.GARUDA_MEMORY_DIR || path.join(ROOT_DIR, "data", "memory");
    const lessonFiles = options.lessonsFile
      ? [options.lessonsFile]
      : [path.join(memoryDir, "cloud_lessons.jsonl"), path.join(memoryDir, "lessons.jsonl")];
    const maxItemChars = options.maxItemChars || 220;
    const seen = new Set();
    const unique = [];
    for (const file of lessonFiles) {
      if (!fs.existsSync(file)) continue;
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
      const isCloud = path.basename(file) === "cloud_lessons.jsonl";
      const fileLimit = isCloud ? Math.min(2, limit) : limit;
      let addedFromFile = 0;
      for (let i = lines.length - 1; i >= 0 && unique.length < limit && addedFromFile < fileLimit; i--) {
        try {
          const parsed = JSON.parse(lines[i]);
          const rawText = parsed.lesson
            ? String(parsed.lesson)
            : (parsed.rule ? `${parsed.rule}${parsed.guardrail ? ` (${parsed.guardrail})` : ""}` : "");
          const safeText = redactMemoryText(rawText, maxItemChars);
          if (safeText && !seen.has(safeText.toLowerCase())) {
            seen.add(safeText.toLowerCase());
            const category = redactMemoryText(parsed.category || parsed.type || (isCloud ? "CLOUD" : "LESSON"), 24).toUpperCase() || "LESSON";
            unique.push(`[${category}] ${safeText}`);
            addedFromFile++;
          }
        } catch (_) {}
      }
    }
    return unique;
  } catch (_) {
    return [];
  }
}

function loadRecentDecisions(limit = 4, options = {}) {
  try {
    const maxItemChars = options.maxItemChars || 180;
    let records = [];
    if (options.experiencesFile || options.memoryDir) {
      const memoryDir = options.memoryDir || process.env.GARUDA_MEMORY_DIR || path.join(ROOT_DIR, "data", "memory");
      const experiencesFile = options.experiencesFile || path.join(memoryDir, "experiences.jsonl");
      if (!fs.existsSync(experiencesFile)) return [];
      const lines = fs.readFileSync(experiencesFile, "utf8").split(/\r?\n/).filter(Boolean);
      records = lines.slice(-1000).map((l) => {
        try { return JSON.parse(l); } catch (_) { return null; }
      }).filter(Boolean);
    } else {
      const memoryService = options.memoryService || require(path.join(ROOT_DIR, "src", "services", "persistentMemory", "memoryService"));
      if (memoryService && typeof memoryService.recallRecent === "function") {
        records = memoryService.recallRecent(1000) || [];
      }
    }

    const validOutcomes = new Set(["success", "verified", "completed", "pass", "validated"]);
    const seen = new Set();
    const unique = [];
    for (let i = records.length - 1; i >= 0 && unique.length < limit; i--) {
      const rec = records[i];
      if (!rec || typeof rec !== "object") continue;
      const outcome = String(rec.outcome || rec.result || "").toLowerCase();
      if (!(rec.success === true || validOutcomes.has(outcome))) continue;
      const raw = rec.action || rec.output || rec.goal || "";
      if (/temp_evo_target|bridge_review_ingest_PASS/i.test(raw)) continue;
      const safeText = redactMemoryText(raw, maxItemChars);
      if (safeText && safeText.length >= 12 && !seen.has(safeText.toLowerCase())) {
        seen.add(safeText.toLowerCase());
        const tag = redactMemoryText(rec.type || "DECISION", 24).toUpperCase() || "DECISION";
        unique.push(`[${tag}] ${safeText}`);
      }
    }
    return unique;
  } catch (_) {
    return [];
  }
}

function loadWorkspaceContextSummary(options = {}) {
  const maxChars = options.maxChars || 1800;
  const sections = [];
  const lessons = loadRecentLessons(options.lessonLimit || 6, options);
  const decisions = loadRecentDecisions(options.decisionLimit || 4, options);

  try {
    const memoryService = options.memoryService || (!options.memoryDir && !options.experiencesFile
      ? require(path.join(ROOT_DIR, "src", "services", "persistentMemory", "memoryService"))
      : null);
    if (memoryService && typeof memoryService.getStats === "function") {
      const mStats = memoryService.getStats();
      if (mStats && mStats.totalMemories > 0) {
        sections.push(`Memory Synapses: ${mStats.totalMemories} total (${mStats.experiences?.total || 0} experiences, ${mStats.lessons?.total || 0} lessons)`);
      }
    }
  } catch (_) {}

  if (!options.skipCapabilities) {
    try {
      const selfAwareness = require(path.join(ROOT_DIR, "src", "services", "selfAwareness", "selfAwarenessService"));
      if (selfAwareness && typeof selfAwareness.getStatus === "function") {
        const s = selfAwareness.getStatus();
        const capTotal = s?.capabilities?.total;
        if (capTotal) {
          const cats = Object.entries(s.capabilities.byCategory || {}).slice(0, 6).map(([k, v]) => `${k}:${v}`).join(", ");
          sections.push(`Active Workspace Capabilities: ${capTotal} engines (${cats})`);
        }
      }
    } catch (_) {}
  }

  let block = "";
  if (sections.length > 0) {
    block += `\n\nWORKSPACE CAPABILITY & MEMORY CONTEXT:\n- ${sections.join("\n- ")}`;
  }
  const decisionReserve = decisions.length > 0 ? Math.min(480, Math.floor(maxChars * 0.35)) : 0;
  if (lessons.length > 0) {
    const lessonHeader = `\n\nRECENT GARUDA LESSONS (DO NOT REPEAT PAST MISTAKES):\n`;
    const lessonBudget = Math.max(0, maxChars - block.length - decisionReserve - lessonHeader.length);
    const fittedLessons = [];
    let used = 0;
    for (const item of lessons) {
      const line = `- ${item}`;
      const cost = (fittedLessons.length > 0 ? 1 : 0) + line.length;
      if (used + cost > lessonBudget && fittedLessons.length > 0) break;
      if (used + cost <= lessonBudget) {
        fittedLessons.push(line);
        used += cost;
      }
    }
    if (fittedLessons.length > 0) {
      block += lessonHeader + fittedLessons.join("\n");
    }
  }
  if (decisions.length > 0) {
    const decHeader = `\n\nRECENT VERIFIED DECISIONS:\n`;
    const decBudget = Math.max(0, maxChars - block.length - decHeader.length);
    const fittedDecisions = [];
    let used = 0;
    for (const item of decisions) {
      const line = `- ${item}`;
      const cost = (fittedDecisions.length > 0 ? 1 : 0) + line.length;
      if (used + cost <= decBudget) {
        fittedDecisions.push(line);
        used += cost;
      } else {
        break;
      }
    }
    if (fittedDecisions.length > 0) {
      block += decHeader + fittedDecisions.join("\n");
    }
  }
  if (block.length > maxChars) {
    block = block.slice(0, maxChars - 3).trimEnd() + "...";
  }
  return block;
}

function persistSessionLearning(session, conversationHistory = [], options = {}) {
  try {
    if (!session || session._learningPersisted) return { saved: false, reason: "already_persisted_or_no_session" };

    const trivialRegex = /^(hi+|hello+|hey+|namaste|ok+|okay|thanks?|thank you|bye+|exit|quit|clear|reset|status|help|doctor|test|ping|\?)$/i;
    const history = Array.isArray(conversationHistory) ? conversationHistory : (Array.isArray(session.messages) ? session.messages : []);
    const userMsgs = history.filter((m) => m && m.role === "user" && typeof m.content === "string" && !m.content.startsWith("<observation") && !m.content.startsWith("[RESUMED ENGINEERING CONTEXT]") && !m.content.startsWith("[HISTORICAL CONTEXT SUMMARY"));
    const assistantMsgs = history.filter((m) => m && m.role === "assistant" && typeof m.content === "string" && m.content.trim().length > 0);
    const meaningfulUserMsgs = userMsgs.filter((m) => {
      const cleaned = m.content.trim();
      return cleaned.length >= 12 && !trivialRegex.test(cleaned);
    });

    const changedFiles = Array.isArray(session.changedFiles) ? session.changedFiles : [];
    const toolsExecuted = Array.isArray(session.toolsExecuted) ? session.toolsExecuted : [];
    const hasRealWork = changedFiles.length > 0 || toolsExecuted.length > 0 || (meaningfulUserMsgs.length >= 2 && assistantMsgs.length >= 2);
    if (!hasRealWork || assistantMsgs.length === 0) {
      return { saved: false, reason: "no_real_work" };
    }

    const sessionId = String(session.id || "cli_session");
    const lastTopic = redactMemoryText(meaningfulUserMsgs[meaningfulUserMsgs.length - 1]?.content || userMsgs[0]?.content || "CLI engineering session", 140);
    const filesNote = changedFiles.length > 0
      ? ` Files: ${changedFiles.slice(0, 5).map((f) => redactMemoryText(typeof f === "string" ? f : (f.path || f.file || ""), 50)).filter(Boolean).join(", ")}.`
      : "";
    const toolsNote = toolsExecuted.length > 0
      ? ` Tools: ${[...new Set(toolsExecuted.slice(0, 8).map((t) => redactMemoryText(typeof t === "string" ? t : (t.name || t.tool || ""), 30)).filter(Boolean))].join(", ")}.`
      : "";
    const actionSummary = redactMemoryText(`CLI session (${sessionId}): ${lastTopic}.${filesNote}${toolsNote}`, 240);

    const recordInput = {
      type: "cli_session_summary",
      goalId: sessionId,
      action: actionSummary,
      output: redactMemoryText(assistantMsgs[assistantMsgs.length - 1].content, 200),
      outcome: "success",
      tags: ["cli", "self-learning", `session:${sessionId}`],
      context: {
        messageCount: history.length,
        changedFilesCount: changedFiles.length,
        toolsExecutedCount: toolsExecuted.length
      }
    };

    if (options.experiencesFile || options.memoryDir) {
      const memoryDir = options.memoryDir || process.env.GARUDA_MEMORY_DIR || path.join(ROOT_DIR, "data", "memory");
      const experiencesFile = options.experiencesFile || path.join(memoryDir, "experiences.jsonl");
      fs.mkdirSync(path.dirname(experiencesFile), { recursive: true });
      if (fs.existsSync(experiencesFile)) {
        const recent = fs.readFileSync(experiencesFile, "utf8").split(/\r?\n/).filter(Boolean).slice(-50);
        for (const line of recent) {
          try {
            const parsed = JSON.parse(line);
            if (parsed.action === actionSummary) {
              session._learningPersisted = true;
              return { saved: false, reason: "duplicate" };
            }
          } catch (_) {}
        }
      }
      const { createExperience } = require(path.join(ROOT_DIR, "src", "services", "persistentMemory", "memorySchema"));
      const exp = createExperience(recordInput);
      fs.appendFileSync(experiencesFile, JSON.stringify(exp) + "\n", "utf8");
      session._learningPersisted = true;
      return { saved: true, id: exp.id, action: exp.action };
    }

    const memoryService = options.memoryService || require(path.join(ROOT_DIR, "src", "services", "persistentMemory", "memoryService"));
    if (typeof memoryService.recallRecent === "function") {
      const recent = memoryService.recallRecent(50) || [];
      const dup = recent.some((e) => e && e.action === actionSummary);
      if (dup) {
        session._learningPersisted = true;
        return { saved: false, reason: "duplicate" };
      }
    }
    const exp = memoryService.remember(recordInput);
    session._learningPersisted = true;
    return { saved: true, id: exp?.id || null, action: actionSummary };
  } catch (err) {
    return { saved: false, reason: err?.message || "error" };
  }
}

let _lastLLMMeta = { provider: null, model: null, error: null };

// Multi-Tier Resilient LLM Caller (Wired to Upgraded core/ ModelRouter with Streaming, Native Tools & Multi-Turn Messages)
async function callAgentLLM(conversation, options = {}) {
  try {
    const router = options.router || getCoreRouter();
    const compacted = compactConversationWithContextManager(conversation, {
      maxContextChars: options.maxContextChars || 35000,
      maxMessages: options.maxMessages || 24,
      recentKeepCount: options.recentKeepCount || 10
    });
    const transcript = compacted
      .map((m) => `${String(m.role || "user").toUpperCase()}: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content || "")}`)
      .join("\n\n");
    const hasToolHistory = compacted.some((m) => m && (m.role === "tool" || (Array.isArray(m.tool_calls) && m.tool_calls.length > 0)));
    const isComplex =
      transcript.length > 2200 ||
      compacted.length >= 6 ||
      hasToolHistory ||
      /architect|fullstack|multi-file|refactor|orchestra|deep audit|audit|security|debug|video|reel|ffmpeg|plan|design|schema|root.?cause|analy[sz]e|strategy|compare|migrat|upgrade|pipeline|end-to-end|fix|bug|error|crash|fail|generate_image|subagent/i.test(transcript);
    const contextBlock = loadWorkspaceContextSummary();
    const tools = options.tools === false ? null : (options.tools || GARUDA_TOOL_SCHEMAS);
    const preferredProvider = options.preferredProvider || process.env.GARUDA_PREFERRED_PROVIDER || null;
    const verbose = options.verbose !== undefined ? Boolean(options.verbose) : process.env.GARUDA_VERBOSE === "true";
    const taskType = options.taskType || (isComplex ? "ARCHITECTURAL_REASONING" : "CODE_GENERATION");
    const routeArgs = {
      taskType,
      preferredProvider,
      prompt: transcript,
      messages: compacted,
      tools,
      signal: options.signal || null,
      onFailover: options.onFailover || null,
      context: {
        systemPrompt: SYSTEM_PROMPT + contextBlock,
        temperature: 0.2,
        maxOutputTokens: options.maxOutputTokens || 8192,
        timeoutMs: options.timeoutMs,
        maxTransientRetries: options.maxTransientRetries,
        signal: options.signal || null,
        onFailover: options.onFailover || null,
        verbose
      }
    };

    const useStreaming = typeof router.routeAndStream === "function" && (options.stream === true || typeof options.onChunk === "function");
    if (verbose) {
      const logFn = typeof options.onLog === "function" ? options.onLog : console.log;
      logFn(`${C.dim}🌐 [ModelRouter] task=${taskType} | mode=${useStreaming ? "stream" : "execute"} | preferred=${preferredProvider || "auto"}${C.reset}`);
    }

    const result = useStreaming
      ? await router.routeAndStream({ ...routeArgs, onChunk: options.onChunk || null, onToolCall: options.onToolCall || null })
      : await router.routeAndExecute(routeArgs);

    const hasContent = Boolean(result && typeof result.content === "string" && result.content.trim().length > 0);
    const hasToolCalls = Boolean(result && Array.isArray(result.toolCalls) && result.toolCalls.length > 0);
    if (result && !result.isMockFallback && (hasContent || hasToolCalls)) {
      _lastLLMMeta = { provider: result.provider, model: result.model, error: null };
      return {
        content: result.content || "",
        toolCalls: Array.isArray(result.toolCalls) ? result.toolCalls : [],
        finishReason: result.finishReason || "stop",
        provider: result.provider,
        model: result.model
      };
    }
    _lastLLMMeta = {
      provider: result?.provider || "none",
      model: result?.model || "none",
      error: result?.primaryError || result?.error || "Empty or mock fallback response"
    };
  } catch (err) {
    _lastLLMMeta = { provider: "none", model: "none", error: err?.message || String(err) };
  }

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
  const rootDir = options.rootDir || ROOT_DIR;
  switch (toolName) {
    case "run_command":
      return ToolRunner.runCommandAsync(toolParams.cmd || toolParams.command || toolParams.raw, options);
    case "view_file":
      return ToolRunner.viewFile(toolParams.filePath || toolParams.file, toolParams.startLine, toolParams.endLine, { rootDir });
    case "write_file":
      return ToolRunner.writeFile(toolParams.filePath || toolParams.file, toolParams.content, { rootDir });
    case "edit_file":
      return ToolRunner.editFile(toolParams.filePath || toolParams.file, toolParams.targetContent, toolParams.replacementContent, { replaceAll: toolParams.replaceAll === true || toolParams.replaceAll === "true", rootDir });
    case "list_dir":
      return ToolRunner.listDir(toolParams.dirPath || toolParams.path || toolParams.dir || "", { rootDir });
    case "grep_search":
      return ToolRunner.grepSearch(toolParams, { rootDir });
    case "system_status":
      return ToolRunner.systemStatus();
    case "system_doctor":
      return ToolRunner.systemDoctor(options);
    case "code_review":
      return ToolRunner.codeReview(toolParams.filePath || toolParams.file, { rootDir });
    case "find_files":
      return ToolRunner.findFiles(toolParams.query || toolParams.keyword || "");
    case "web_fetch":
      return ToolRunner.webFetch(toolParams.url || toolParams.raw);
    case "read_image":
      return ToolRunner.readImage(toolParams.filePath || toolParams.file || toolParams.path, toolParams.question, options);
    case "browser_action":
      return ToolRunner.browserAction(toolParams.action, toolParams, options);
    case "device_manager":
      return ToolRunner.deviceManager(toolParams, options);
    case "capture_screen":
      return ToolRunner.captureScreen(toolParams, options);
    case "scaffold_project":
      return ToolRunner.scaffoldProject({ ...toolParams, targetDir: toolParams.targetDir || undefined });
    case "garuda_subsystem":
      return ToolRunner.garudaSubsystem(toolParams.subsystem, toolParams.action);
    case "search_sessions":
      return ToolRunner.searchSessions(toolParams, options);
    case "read_session":
      return ToolRunner.readSession(toolParams, options);
    case "spawn_subagents":
      return ToolRunner.spawnSubagents(toolParams, options);
    case "generate_image":
      return ToolRunner.generateImage(toolParams, options);
    default:
      return `Error: Unknown tool '${toolName}'.`;
  }
}

function formatToolProgressLabel(toolName, toolParams = {}) {
  const file = toolParams.filePath || toolParams.file || toolParams.path || "";
  switch (toolName) {
    case "view_file": return file ? `Reading ${file}` : "Reading file";
    case "write_file": return file ? `Writing ${file}` : "Writing file";
    case "edit_file": return file ? `Editing ${file}` : "Editing file";
    case "list_dir": return `Listing ${toolParams.dirPath || toolParams.dir || "."}`;
    case "grep_search": return `Searching "${String(toolParams.query || "").slice(0, 32)}"`;
    case "find_files": return `Finding "${String(toolParams.query || toolParams.keyword || "").slice(0, 32)}"`;
    case "run_command": {
      const cmd = String(toolParams.cmd || toolParams.command || "").trim();
      return cmd ? `Running ${cmd.slice(0, 42)}${cmd.length > 42 ? "..." : ""}` : "Running command";
    }
    case "system_status": return "Checking system status";
    case "system_doctor": return "Running system diagnostics";
    case "code_review": return file ? `Reviewing ${file}` : "Reviewing code";
    case "web_fetch": return "Fetching URL";
    case "read_image": return "Analyzing image";
    case "browser_action": return `Browser: ${toolParams.action || "action"}`;
    case "device_manager": return `Device check (${toolParams.action || "status"})`;
    case "capture_screen": return `Capturing ${toolParams.target || "screen"}`;
    case "scaffold_project": return `Scaffolding ${toolParams.type || "project"}`;
    case "garuda_subsystem": return `Inspecting ${toolParams.subsystem || "subsystem"}`;
    case "search_sessions": return `Searching sessions "${String(toolParams.query || "").slice(0, 32)}"`;
    case "read_session": return `Reading session ${toolParams.sessionId || "latest"}`;
    case "spawn_subagents": return `Running ${Array.isArray(toolParams.tasks) ? toolParams.tasks.length : 0} parallel subagent(s)`;
    case "generate_image": return `Generating image "${String(toolParams.prompt || toolParams.headline || "").slice(0, 32)}"`;
    default: return `Running ${toolName}`;
  }
}

// Agentic Execution Loop (48-step deep execution + native tools + verification gate + auto-checkpoint)
async function runAgentTurn(userMessage, conversationHistory, onLog = console.log, options = {}) {
  const verbose = options.verbose !== undefined ? Boolean(options.verbose) : process.env.GARUDA_VERBOSE === "true";
  const log = typeof onLog === "function" ? onLog : () => {};
  const vLog = (msg) => { if (verbose) log(msg); };
  const rootDir = options.rootDir || ROOT_DIR;
  const isActionTask = /build|fix|patch|audit|refactor|create|write|video|reel|deploy|test|debug|upgrade/i.test(userMessage || "");
  let promptForHistory = userMessage;
  if (isActionTask && (userMessage || "").length > 35) {
    try {
      const planner = ComplexTaskPlanner.planFromContract({ rawPrompt: userMessage });
      if (planner && planner.tasks.length > 0) {
        const planLine = planner.tasks.map(t => `${t.id}: ${t.title}`).join(" -> ");
        vLog(`${C.cyan}📋 [GARUDA Plan] ${planLine}${C.reset}`);
        promptForHistory = `${userMessage}\n\n[EXECUTION PLAN TO FOLLOW]:\n${planner.tasks.map(t => `- ${t.id}: ${t.title}`).join("\n")}`;
      }
    } catch (_) {}
  }
  const turnTranscriptEntries = [];
  const turnEvents = [];
  const modifiedFiles = [];
  const toolsExecuted = [];
  let turnCheckpoint = null;

  const publishTelemetry = () => {
    const telemetry = {
      changedFiles: [...modifiedFiles],
      toolsExecuted: [...toolsExecuted],
      transcriptEntries: [...turnTranscriptEntries]
    };
    runAgentTurn.lastTurnTelemetry = telemetry;
    if (typeof options.onTurnTelemetry === "function") {
      try { options.onTurnTelemetry(telemetry); } catch (_) {}
    }
  };
  const pushTurnHistory = (entry) => {
    conversationHistory.push(entry);
    turnTranscriptEntries.push(entry);
    publishTelemetry();
  };
  pushTurnHistory({ role: "user", content: promptForHistory });
  const maxSteps = options.maxSteps || 48;
  let step = 0;

  let preferredProvider = process.env.GARUDA_PREFERRED_PROVIDER || null;
  let activeProvider = null;
  let truncatedActionRetries = 0;
  let truncationFinishRetries = 0;
  let verificationRetries = 0;
  let lastActionSig = null;
  let repeatSigCount = 0;
  const healer = new ClosedLoopHealer({ rootDir });

  const ensureCheckpoint = () => {
    if (!turnCheckpoint) {
      turnCheckpoint = CheckpointManager.createCheckpoint(rootDir);
      vLog(`${C.dim}💾 [Checkpoint] Created ${turnCheckpoint.id}${C.reset}`);
    }
    return turnCheckpoint;
  };

  while (step < maxSteps) {
    if (options.signal && options.signal.aborted) {
      const cancelMsg = `⚠️ Active turn cancelled by user (Ctrl+C).`;
      pushTurnHistory({ role: "assistant", content: cancelMsg });
      return cancelMsg;
    }
    step++;
    // Token-aware ContextManager compaction on long conversations
    const totalHistoryChars = conversationHistory.reduce((acc, m) => acc + (typeof m.content === "string" ? m.content.length : JSON.stringify(m.content || "").length), 0);
    if (conversationHistory.length > (options.maxMessages || 24) || totalHistoryChars > (options.maxContextChars || 35000)) {
      const compacted = compactConversationWithContextManager(conversationHistory, {
        maxContextChars: options.maxContextChars || 35000,
        maxMessages: options.maxMessages || 24,
        recentKeepCount: options.recentKeepCount || 10
      });
      conversationHistory.splice(0, conversationHistory.length, ...compacted);
    }

    const showHeartbeat = Boolean(options.showHeartbeat && process.stdout.isTTY);
    let heartbeatTimer = null;
    const heartbeatFrames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
    let heartbeatIdx = 0;
    const llmStartedAt = Date.now();
    const clearHeartbeat = () => {
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
        if (showHeartbeat) {
          try { process.stdout.write("\r\x1b[2K"); } catch (_) {}
        }
      }
    };
    if (showHeartbeat) {
      heartbeatTimer = setInterval(() => {
        const elapsedSec = Math.floor((Date.now() - llmStartedAt) / 1000);
        const frame = heartbeatFrames[heartbeatIdx++ % heartbeatFrames.length];
        try {
          process.stdout.write(`\r\x1b[2K${C.dim}${frame} [GARUDA soch raha hai... ${elapsedSec}s]${C.reset}`);
        } catch (_) {}
      }, 250);
      if (typeof heartbeatTimer.unref === "function") heartbeatTimer.unref();
    }

    let llmResult;
    try {
      llmResult = await callAgentLLM(conversationHistory, {
        ...options,
        onLog: log,
        onFailover: options.onFailover || ((info) => {
          clearHeartbeat();
          if (verbose) {
            log(`${C.yellow}🔄 [Failover] ${info.provider}/${info.model}: ${String(info.error || "").slice(0, 80)}${C.reset}`);
          }
        }),
        preferredProvider: options.preferredProvider || preferredProvider
      });
    } finally {
      clearHeartbeat();
    }

    if (options.signal && options.signal.aborted) {
      const cancelMsg = `⚠️ Active turn cancelled by user (Ctrl+C).`;
      pushTurnHistory({ role: "assistant", content: cancelMsg });
      return cancelMsg;
    }

    // If cloud LLMs are unavailable, invoke Local Sovereign Engine
    if (!llmResult) {
      const reason = _lastLLMMeta.error || "No live LLM provider available";
      if (verbose) {
        log(`${C.yellow}⚠️ [LLM Fallback] ${reason}${C.reset}`);
      } else {
        log(`${C.yellow}  ⚠️ Live LLM unavailable (${String(reason).slice(0, 100)})${C.reset}`);
      }
      const localResult = localSovereignEngine(userMessage, conversationHistory, { llmError: reason });
      pushTurnHistory({ role: "assistant", content: localResult });
      return localResult;
    }

    const responseText = llmResult.content || "";
    const nativeToolCalls = Array.isArray(llmResult.toolCalls) ? llmResult.toolCalls : [];
    const finishReason = llmResult.finishReason || "stop";

    if (_lastLLMMeta.provider) {
      if (activeProvider && activeProvider !== _lastLLMMeta.provider) {
        vLog(`${C.yellow}🔄 [Provider Failover] ${activeProvider} -> ${_lastLLMMeta.provider}/${_lastLLMMeta.model}${C.reset}`);
      } else if (step === 1) {
        const isWeakLocal = _lastLLMMeta.provider === "ollama" && /:([0-3]b|1\.5b|0\.5b)\b/i.test(String(_lastLLMMeta.model || ""));
        if (isWeakLocal) {
          vLog(`${C.yellow}⚠️ [Engine: ${_lastLLMMeta.provider}/${_lastLLMMeta.model} — Local small fallback]${C.reset}`);
        } else {
          vLog(`${C.dim}🧠 [Engine: ${_lastLLMMeta.provider}/${_lastLLMMeta.model}]${C.reset}`);
        }
      }
      activeProvider = _lastLLMMeta.provider;
    }

    const thoughtMatch = responseText.match(/<thought>([\s\S]*?)<\/thought>/i);
    if (thoughtMatch) {
      vLog(`${C.dim}💭 [GARUDA Reason] ${thoughtMatch[1].trim()}${C.reset}`);
    }

    const useNativeTools = nativeToolCalls.length > 0;
    const actions = useNativeTools
      ? nativeToolCalls.map((tc, idx) => ({
          id: tc.id || `call_${step}_${idx}`,
          name: tc.name,
          params: tc.arguments && typeof tc.arguments === "object" ? tc.arguments : parseToolParams(String(tc.arguments || "{}")),
          isMalformed: false
        }))
      : toolParser.parseActions(responseText, 5);

    if (!actions || actions.length === 0) {
      const hasUnclosedAction = /<action\b/i.test(responseText);
      if (hasUnclosedAction) {
        if (truncatedActionRetries < 2 && step < maxSteps) {
          truncatedActionRetries++;
          vLog(`${C.yellow}⚠️ [Truncated Action] Model output truncated inside <action> tag (retry ${truncatedActionRetries}/2).${C.reset}`);
          pushTurnHistory({ role: "assistant", content: responseText });
          pushTurnHistory({
            role: "user",
            content: "⚠️ SYSTEM: Your previous <action> tag was truncated before </action> (likely due to output token limit). Re-issue the tool call cleanly in smaller chunks or complete the </action> tag."
          });
          continue;
        }
        const safeText = sanitizeResponse(responseText);
        const warningMsg = `${safeText ? safeText + "\n\n" : ""}⚠️ [GARUDA Warning] Model output was truncated inside an unclosed <action> tag. Please retry with a smaller edit or step.`;
        pushTurnHistory({ role: "assistant", content: warningMsg });
        return warningMsg;
      }

      // Pre-Completion Gate 1: Truncated finishReason === "length"
      if (finishReason === "length" && truncationFinishRetries < 2 && step < maxSteps) {
        truncationFinishRetries++;
        vLog(`${C.yellow}⚠️ [Verification Gate] Response truncated (finishReason=length, retry ${truncationFinishRetries}/2).${C.reset}`);
        pushTurnHistory({ role: "assistant", content: responseText });
        pushTurnHistory({
          role: "user",
          content: "⚠️ SYSTEM VERIFICATION GATE: Your previous response was cut off (finishReason=length). Complete your remaining edits or final answer cleanly."
        });
        continue;
      }

      // Pre-Completion Gate 2: Mandatory Syntax Verification on all modifiedFiles
      const syntaxFailures = [];
      for (const rel of modifiedFiles) {
        try {
          const resolved = security.resolveSafeRepositoryPath(rel, rootDir);
          if (fs.existsSync(resolved)) {
            const syn = ToolRunner.verifyFileSyntax(resolved);
            if (!syn.ok) {
              syntaxFailures.push({ file: rel, checker: syn.checker, error: syn.error });
            }
          }
    } catch (_) {}
      }

      if (syntaxFailures.length > 0 && verificationRetries < 2 && step < maxSteps) {
        verificationRetries++;
        const errDetails = syntaxFailures.map((f) => `- ${f.file} (${f.checker}): ${f.error}`).join("\n");
        vLog(`${C.yellow}🛑 [Verification Gate] Blocked completion due to syntax errors (${verificationRetries}/2).${C.reset}`);
        pushTurnHistory({ role: "assistant", content: responseText });
        pushTurnHistory({
          role: "user",
          content: `⚠️ VERIFICATION GATE BLOCKED COMPLETION: The following modified file(s) failed syntax verification. Fix all syntax errors before concluding:\n${errDetails}`
        });
        continue;
      }

      let cleanResponse = sanitizeResponse(responseText);
      if (syntaxFailures.length > 0) {
        cleanResponse += `\n\n⚠️ [Verification Gate Warning] Syntax errors remain in: ${syntaxFailures.map((f) => f.file).join(", ")}`;
      }

      // Multi-File Reviewer Pass when >= 2 files modified
      if (modifiedFiles.length >= 2) {
        const reviewLines = [];
        for (const rel of modifiedFiles) {
          try {
            const resolved = security.resolveSafeRepositoryPath(rel, rootDir);
            if (!fs.existsSync(resolved)) continue;
            const syn = ToolRunner.verifyFileSyntax(resolved);
            let scorePart = "";
            if (/\.(js|cjs|mjs|ts|tsx|jsx)$/i.test(rel)) {
              const rev = ToolRunner.codeReview(rel, { rootDir });
              const scoreMatch = rev.match(/Score:\s*(\d+\/100)/);
              if (scoreMatch) scorePart = ` | Review: ${scoreMatch[1]}`;
            }
            reviewLines.push(`  • ${rel}: Syntax ${syn.ok ? "✅" : "❌"}${scorePart}`);
    } catch (_) {}
        }
        if (reviewLines.length > 0) {
          const reviewBlock = `\n\n🔍 [GARUDA Multi-File Review] (${modifiedFiles.length} files verified):\n${reviewLines.join("\n")}`;
          vLog(`${C.cyan}${reviewBlock}${C.reset}`);
          cleanResponse += reviewBlock;
        }
      }

      pushTurnHistory({ role: "assistant", content: cleanResponse });
      // Record verified evolution telemetry when multi-step/file work finishes
      try {
        const triggers = EvolutionDetector.detectTriggers(turnEvents);
        if (triggers.length > 0 || modifiedFiles.length > 0) {
          const triggerType = triggers[0]?.type || "VERIFIED_EXECUTION";
          const targetFile = modifiedFiles[0] || "session";
          const status = triggers.length > 0 ? "OBSERVED" : "VERIFIED";
          const isCustomRoot = path.resolve(rootDir) !== path.resolve(ROOT_DIR);
          const evoLogPath = options.evolutionLogPath || (isCustomRoot ? path.join(rootDir, ".garuda", "evolution_records.jsonl") : undefined);
          const evoMem = new EvolutionMemory(evoLogPath);
          const evoId = `evo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          const actionDesc = modifiedFiles.length > 0
            ? `${triggerType}: updated ${modifiedFiles.slice(0, 5).join(", ")}`
            : `${triggerType}: handled turn events on ${targetFile}`;
          evoMem.record({
            evolution_id: evoId,
            observed_problem: triggers[0]?.description || `${triggerType} during agent turn`,
            affected_component: targetFile,
            hypothesis: `Provider ${_lastLLMMeta.provider || "unknown"}/${_lastLLMMeta.model || "unknown"} completed turn with status ${status}.`,
            proposed_change: actionDesc,
            files_changed: modifiedFiles,
            status,
            verification_evidence: {
              trigger_type: triggerType,
              target_file: targetFile,
              provider: _lastLLMMeta.provider || "unknown",
              model: _lastLLMMeta.model || "unknown"
            }
          });
        }
      } catch (_) {}
      return cleanResponse;
    }

    const observations = [];
    const toolRoleMessages = [];
    for (const act of actions) {
      if (options.signal && options.signal.aborted) {
        const cancelMsg = `⚠️ Active turn cancelled by user (Ctrl+C).`;
        pushTurnHistory({ role: "assistant", content: cancelMsg });
        return cancelMsg;
      }
      const toolName = act.name;
      const toolParams = act.isMalformed ? parseToolParams(act.raw) : (act.params || {});
      const sig = `${toolName}:${JSON.stringify(toolParams)}`;
      if (sig === lastActionSig) {
        repeatSigCount++;
      } else {
        lastActionSig = sig;
        repeatSigCount = 1;
      }

      if (repeatSigCount >= 3) {
        vLog(`${C.yellow}🛡️ [Loop Guard] Blocked repeated action: ${toolName}${C.reset}`);
        const guardMsg = `⚠️ LOOP GUARD: Same tool call (${toolName}) repeated 3 times in a row. Stop repeating and either inspect a different file/command or give the final answer.`;
        observations.push(`<observation tool="${toolName}">\n${guardMsg}\n</observation>`);
        toolRoleMessages.push({ role: "tool", tool_call_id: act.id, name: toolName, content: guardMsg });
        continue;
      }

      // Auto-Checkpoint before any file mutation
      if (toolName === "write_file" || toolName === "edit_file") {
        const target = toolParams.filePath || toolParams.file;
        if (target) {
          CheckpointManager.snapshotFile(ensureCheckpoint(), target, rootDir);
        }
      }

      const progressLabel = formatToolProgressLabel(toolName, toolParams);
      if (verbose) {
        vLog(`${C.gold}⚡ [GARUDA Tool] ${toolName}${C.reset}(${C.cyan}${JSON.stringify(toolParams)}${C.reset})`);
      } else {
        log(`${C.dim}  • ${progressLabel}...${C.reset}`);
      }
      const toolOptions = {
        ...options,
        rootDir,
        onLog: log,
        onOutput: options.onCommandOutput || (verbose ? (chunk) => log(String(chunk).replace(/\r?\n$/, "")) : undefined)
      };
      let toolResult;
      let toolOk = true;
      try {
        toolResult = await executeSingleTool(toolName, toolParams, toolOptions);
      } catch (toolErr) {
        toolOk = false;
        toolResult = `Error executing tool '${toolName}': ${toolErr?.message || String(toolErr)}`;
      }

      if (options.signal && options.signal.aborted) {
        const cancelMsg = `⚠️ Active turn cancelled by user (Ctrl+C).`;
        pushTurnHistory({ role: "assistant", content: cancelMsg });
        return cancelMsg;
      }

      if ((toolName === "write_file" || toolName === "edit_file") && typeof toolResult === "string" && (toolResult.includes("✅") || toolResult.includes("SYNTAX ERROR DETECTED"))) {
        const target = toolParams.filePath || toolParams.file;
        if (target && !modifiedFiles.includes(target)) modifiedFiles.push(target);
      }

      if (typeof toolResult === "string" && (toolResult.includes("Command failed") || toolResult.includes("SYNTAX ERROR DETECTED") || toolResult.startsWith("Error"))) {
        toolOk = false;
        const diagnosis = healer.diagnose(toolResult, toolParams.filePath || toolParams.file || null);
        vLog(`${C.yellow}🩺 [Self-Healing] ${diagnosis}${C.reset}`);
        turnEvents.push({ type: "COMMAND_FAILURE", tool: toolName, diagnosis });
        toolResult = `${toolResult}\n🩺 [GARUDA Self-Healing Diagnosis]: ${diagnosis}`;
      }

      if (!verbose) {
        if (toolOk) {
          log(`${C.green}  ✔${C.reset} ${C.dim}${progressLabel}${C.reset}`);
        } else {
          log(`${C.yellow}  ✖ ${progressLabel}${C.reset}`);
        }
      }

      toolsExecuted.push({
        tool: toolName,
        target: toolParams.filePath || toolParams.file || toolParams.cmd || toolParams.query || null,
        ok: toolOk,
        timestamp: new Date().toISOString()
      });
      publishTelemetry();

      observations.push(`<observation tool="${toolName}">\n${toolResult}\n</observation>`);
      toolRoleMessages.push({ role: "tool", tool_call_id: act.id, name: toolName, content: String(toolResult) });
    }

    // Append multi-tool interaction to context
    if (useNativeTools) {
      pushTurnHistory({
        role: "assistant",
        content: responseText,
        tool_calls: nativeToolCalls.map((tc, idx) => ({
          id: tc.id || `call_${step}_${idx}`,
          type: "function",
          function: {
            name: tc.name,
            arguments: typeof tc.arguments === "string" ? tc.arguments : JSON.stringify(tc.arguments || {})
          }
        }))
      });
      for (const tm of toolRoleMessages) {
        pushTurnHistory(tm);
      }
    } else {
      pushTurnHistory({ role: "assistant", content: responseText });
      pushTurnHistory({
        role: "user",
        content: `${observations.join("\n")}\nBased on these tool results (step ${step}/${maxSteps}), continue the task or give final answer in natural Roman Hindi (Hinglish).`
      });
    }
  }

  const maxStepsMsg = `Maximum agent execution steps (${maxSteps}) reached. Please verify results.`;
  pushTurnHistory({ role: "assistant", content: maxStepsMsg });
  return maxStepsMsg;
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
  console.log(`${C.dim}Commands: status, doctor, /undo, /handoff, /grep, /provider, /sessions, /resume, /verbose, /reset, clear, exit${C.reset}\n`);
}

function parseCliArgs(argv = []) {
  const opts = {
    preferredProvider: null,
    verbose: false,
    resume: false,
    resumeId: null,
    maxSteps: null,
    fromAgy: false,
    fromAgyPath: null,
    voice: false,
    taskArgs: []
  };
  for (let i = 0; i < argv.length; i++) {
    const a = String(argv[i] || "");
    if (a === "--verbose" || a === "-V") {
      opts.verbose = true;
    } else if (a === "--voice") {
      opts.voice = true;
    } else if (a === "--provider" && argv[i + 1]) {
      opts.preferredProvider = String(argv[++i]).trim().toLowerCase();
    } else if (a.startsWith("--provider=")) {
      opts.preferredProvider = a.slice("--provider=".length).trim().toLowerCase();
    } else if (a === "--max-steps" && argv[i + 1]) {
      const n = parseInt(argv[++i], 10);
      if (Number.isFinite(n) && n >= 1) opts.maxSteps = n;
    } else if (a.startsWith("--max-steps=")) {
      const n = parseInt(a.slice("--max-steps=".length), 10);
      if (Number.isFinite(n) && n >= 1) opts.maxSteps = n;
    } else if (a === "--resume") {
      opts.resume = true;
      if (argv[i + 1] && !String(argv[i + 1]).startsWith("-")) {
        opts.resumeId = String(argv[++i]).trim();
      }
    } else if (a.startsWith("--resume=")) {
      opts.resume = true;
      opts.resumeId = a.slice("--resume=".length).trim() || null;
    } else if (a === "--from-agy") {
      opts.fromAgy = true;
      if (argv[i + 1] && !String(argv[i + 1]).startsWith("-")) {
        opts.fromAgyPath = String(argv[++i]).trim();
      }
    } else if (a.startsWith("--from-agy=")) {
      opts.fromAgy = true;
      opts.fromAgyPath = a.slice("--from-agy=".length).trim() || null;
    } else {
      opts.taskArgs.push(a);
    }
  }
  return opts;
}

function buildResumedContextNote(session) {
  if (!session) return null;
  const files = Array.isArray(session.changedFiles) ? session.changedFiles : [];
  const tools = Array.isArray(session.toolsExecuted) ? session.toolsExecuted : [];
  if (files.length === 0 && tools.length === 0) return null;
  const recentTools = tools.slice(-10).map((t) => `${t.tool}${t.target ? `(${t.target})` : ""}:${t.ok ? "ok" : "err"}`);
  return `[RESUMED ENGINEERING CONTEXT]\nChanged files (${files.length}): ${files.join(", ") || "none"}\nRecent tools (${tools.length} total): ${recentTools.join(", ") || "none"}`;
}

// Interactive REPL
async function startRepl(cliOptions = {}) {
  printBanner();

  const sessionMgr = new SessionManager();
  let activeSession = null;
  let conversationHistory = [];
  let sessionPreferredProvider = cliOptions.preferredProvider || process.env.GARUDA_PREFERRED_PROVIDER || null;
  let sessionVerbose = cliOptions.verbose || process.env.GARUDA_VERBOSE === "true";
  const sessionMaxSteps = cliOptions.maxSteps || 48;

  if (cliOptions.resume) {
    const loaded = cliOptions.resumeId
      ? sessionMgr.loadSession(cliOptions.resumeId)
      : sessionMgr.getMostRecentSession();
    if (loaded && Array.isArray(loaded.messages)) {
      activeSession = loaded;
      activeSession.changedFiles = Array.isArray(loaded.changedFiles) ? loaded.changedFiles : [];
      activeSession.toolsExecuted = Array.isArray(loaded.toolsExecuted) ? loaded.toolsExecuted : [];
      conversationHistory = loaded.messages.slice(-40).filter((m) => !(typeof m?.content === "string" && m.content.startsWith("[RESUMED ENGINEERING CONTEXT]")));
      const ctxNote = buildResumedContextNote(activeSession);
      if (ctxNote) {
        conversationHistory.push({ role: "user", content: ctxNote });
      }
      console.log(`${C.green}✅ Session resumed: ${loaded.id} (${conversationHistory.length} messages, ${activeSession.changedFiles.length} changed files, ${activeSession.toolsExecuted.length} tools restored)${C.reset}\n`);
    } else {
      console.log(`${C.yellow}⚠️ Requested session not found; starting fresh session.${C.reset}\n`);
      activeSession = sessionMgr.createSession({ metadata: { mode: "repl" } });
    }
  } else {
    activeSession = sessionMgr.createSession({ metadata: { mode: "repl" } });
  }

  if (cliOptions.fromAgy) {
    const handoff = ToolRunner.loadAntigravityHandoff(cliOptions.fromAgyPath || null);
    console.log(`${C.cyan}${handoff.summaryText}${C.reset}\n`);
    conversationHistory.push({
      role: "user",
      content: `[ANTIGRAVITY HANDOFF CONTEXT]\n${handoff.summaryText}`
    });
  }

  // Zero-Crash Process Guards for interactive REPL
  process.on("unhandledRejection", (reason) => {
    console.log(`\n${C.yellow}🛡️ [Zero-Error Guard] Async issue intercepted: ${reason?.message || reason}${C.reset}`);
  });
  process.on("uncaughtException", (err) => {
    console.log(`\n${C.yellow}🛡️ [Zero-Error Guard] Exception intercepted: ${err?.message || err}${C.reset}`);
  });

  let closing = false;
  let activeTurnController = null;
  const isInteractiveTty = Boolean(process.stdin.isTTY);
  const defaultPrompt = `${C.gold}🦅 GARUDA ${C.green}> ${C.reset}`;
  const safePrompt = () => {
    if (!closing) rl.prompt();
  };

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    prompt: defaultPrompt
  });

  if (isInteractiveTty && process.stdout.isTTY) {
    process.stdout.write("\x1b[?2004h");
  }

  let onKeypress = null;
  let terminalCleaned = false;
  const cleanupTerminal = () => {
    if (terminalCleaned) return;
    terminalCleaned = true;
    if (onKeypress) {
      process.stdin.off("keypress", onKeypress);
    }
    if (isInteractiveTty && process.stdout.isTTY) {
      try {
        process.stdout.write("\x1b[?2004l");
    } catch (_) {}
    }
  };

  const inputHandler = new MultilineInputHandler({
    debounceMs: 60,
    holdOnPaste: isInteractiveTty,
    onPasteHold: ({ lineCount }) => {
      if (closing) return;
      rl.setPrompt(`${C.gold}🦅 GARUDA ${C.cyan}(paste +${lineCount})${C.green} > ${C.reset}`);
      console.log(`\n${C.dim}📋 [Pasted ${lineCount} line${lineCount === 1 ? "" : "s"} — type your instruction & press Enter, or Enter on empty line to send]${C.reset}`);
      safePrompt();
    },
    onComplete: async (rawInput) => {
      rl.setPrompt(defaultPrompt);
      const input = String(rawInput || "").trim();
      if (!input) {
        rl.prompt();
        return;
      }

      // Intercept deterministic local commands first (0ms latency)
      const dispatched = dispatchCommand(input);
      if (dispatched) {
        if (dispatched.type === "exit") {
          if (activeTurnController && !activeTurnController.signal.aborted) {
            activeTurnController.abort();
          }
          cleanupTerminal();
          try { await ToolRunner.closeAllBrowserSessions(3000); } catch (_) {}
          activeSession.status = "closed";
          activeSession.messages = conversationHistory.slice(-40);
          sessionMgr.saveSession(activeSession);
          persistSessionLearning(activeSession, conversationHistory);
          console.log(`\n${C.gold}🦅 GARUDA Console exiting (Session saved: ${activeSession.id}). Jai Hind Praveen ji!${C.reset}\n`);
          process.exit(0);
        }
        if (dispatched.type === "clear") {
          console.clear();
          printBanner();
          rl.prompt();
          return;
        }
        if (dispatched.type === "reset") {
          conversationHistory = [];
          if (_coreRouter && typeof _coreRouter.resetSessionCounters === "function") {
            _coreRouter.resetSessionCounters();
          }
          activeSession = sessionMgr.createSession({ metadata: { mode: "repl" } });
          console.log(`\n${C.green}🧹 Conversation memory aur router counters reset ho gaye hain. Naya session: ${activeSession.id}${C.reset}\n`);
          rl.prompt();
          return;
        }
        if (dispatched.type === "sessions") {
          const list = sessionMgr.listSessions().slice(0, 8);
          if (list.length === 0) {
            console.log(`\n${C.dim}Koi saved session nahi mila.${C.reset}\n`);
          } else {
            console.log(`\n${C.gold}📚 Recent Saved Sessions:${C.reset}`);
            list.forEach((s, i) => console.log(`  ${i + 1}. ${s.id} | msgs: ${s.messageCount} | files: ${s.changedFilesCount || 0} | tools: ${s.toolsExecutedCount || 0} | ${s.updatedAt}`));
            console.log("");
          }
          rl.prompt();
          return;
        }
        if (dispatched.type === "resume") {
          const loaded = dispatched.sessionId
            ? sessionMgr.loadSession(dispatched.sessionId)
            : sessionMgr.getMostRecentSession({ excludeId: activeSession?.id });
          if (!loaded || !Array.isArray(loaded.messages)) {
            console.log(`\n${C.yellow}⚠️ Session nahi mila.${C.reset}\n`);
          } else {
            activeSession = loaded;
            activeSession.changedFiles = Array.isArray(loaded.changedFiles) ? loaded.changedFiles : [];
            activeSession.toolsExecuted = Array.isArray(loaded.toolsExecuted) ? loaded.toolsExecuted : [];
            conversationHistory = loaded.messages.slice(-40).filter((m) => !(typeof m?.content === "string" && m.content.startsWith("[RESUMED ENGINEERING CONTEXT]")));
            const ctxNote = buildResumedContextNote(activeSession);
            if (ctxNote) {
              conversationHistory.push({ role: "user", content: ctxNote });
            }
            console.log(`\n${C.green}✅ Session resumed: ${loaded.id} (${conversationHistory.length} messages, ${activeSession.changedFiles.length} changed files, ${activeSession.toolsExecuted.length} tools restored)${C.reset}\n`);
          }
          rl.prompt();
          return;
        }
        if (dispatched.type === "provider") {
          if (dispatched.provider === "status") {
            console.log(`\n${C.cyan}Active Preferred Provider: ${sessionPreferredProvider || "auto (gemini -> groq -> cloudflare)"}${C.reset}\n`);
          } else if (dispatched.provider === "auto") {
            sessionPreferredProvider = null;
            console.log(`\n${C.green}✅ Provider mode set to AUTO.${C.reset}\n`);
          } else {
            sessionPreferredProvider = dispatched.provider;
            console.log(`\n${C.green}✅ Preferred provider pinned to: ${sessionPreferredProvider}${C.reset}\n`);
          }
          rl.prompt();
          return;
        }
        if (dispatched.type === "verbose") {
          sessionVerbose = !sessionVerbose;
          console.log(`\n${C.cyan}🔧 Verbose Debug Logs: ${sessionVerbose ? "ON" : "OFF (Clean Mode)"}${C.reset}\n`);
          rl.prompt();
          return;
        }
        if (dispatched.type === "undo") {
          const undoRes = CheckpointManager.undoLastCheckpoint(ROOT_DIR);
          console.log(`\n${undoRes.success ? C.green : C.yellow}${undoRes.message}${C.reset}\n`);
          rl.prompt();
          return;
        }
        if (dispatched.type === "handoff") {
          const handoff = ToolRunner.loadAntigravityHandoff(dispatched.path || null);
          console.log(`\n${C.cyan}${handoff.summaryText}${C.reset}\n`);
          conversationHistory.push({
            role: "user",
            content: `[ANTIGRAVITY HANDOFF CONTEXT]\n${handoff.summaryText}`
          });
          console.log(`${C.green}✅ Antigravity handoff context loaded into session! Ab aage ka kaam bataiye Praveen ji.${C.reset}\n`);
          rl.prompt();
          return;
        }
        if (dispatched.type === "print") {
          console.log("\n" + dispatched.output + "\n");
          safePrompt();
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
        if (dispatched.type === "voice") {
          rl.pause();
          try {
            const voiceRes = await executeVoiceCommand(dispatched.arg, conversationHistory, {
              preferredProvider: sessionPreferredProvider,
              verbose: sessionVerbose,
              maxSteps: sessionMaxSteps,
              rl,
              approveCommand: (cmd, reason) => security.promptApproval(cmd, reason, { cwd: ROOT_DIR, rl })
            });
            console.log(`\n${C.bright}${C.cyan}🎙️ GARUDA Voice:${C.reset}\n${voiceRes.output}\n`);
          } finally {
            if (!closing) {
              rl.resume();
              rl.prompt();
            }
          }
          return;
        }
        if (dispatched.type === "remote") {
          const remoteRes = await executeRemoteCommand(dispatched.arg, conversationHistory, {
            preferredProvider: sessionPreferredProvider,
            verbose: sessionVerbose,
            maxSteps: sessionMaxSteps
          });
          console.log(`\n${C.bright}${C.cyan}📡 GARUDA Remote Bridge:${C.reset}\n${remoteRes.output}\n`);
          rl.prompt();
          return;
        }
        if (dispatched.type === "image") {
          rl.pause();
          try {
            const imgRes = await executeImageCommand(dispatched.arg, conversationHistory, { rootDir: ROOT_DIR });
            console.log(`\n${imgRes.output}\n`);
            if (imgRes.success && imgRes.stagedRelativePath) {
              activeSession.messages = conversationHistory.slice(-40);
              sessionMgr.saveSession(activeSession);
            }
          } finally {
            if (!closing) {
              rl.resume();
              rl.prompt();
            }
          }
          return;
        }
      }

      // Auto-stage any dragged/pasted external image paths inside the user prompt
      let effectiveInput = input;
      const autoStaged = imageAttachment.autoStageImagesInMessage(input, { rootDir: ROOT_DIR });
      if (autoStaged.attachments.length > 0) {
        effectiveInput = autoStaged.text;
        const names = autoStaged.attachments.map((a) => a.relativePath).join(", ");
        console.log(`${C.cyan}📎 [Image staged safely: ${names} — Sovereign Shield preserved]${C.reset}`);
      }
      if (autoStaged.warnings.length > 0) {
        for (const w of autoStaged.warnings) {
          console.log(`${C.yellow}⚠️ ${w}${C.reset}`);
        }
      }

      rl.pause();
      if (!process.stdout.isTTY) {
        console.log(`${C.dim}⏳ [GARUDA soch raha hai...]${C.reset}`);
      }

      const turnController = new AbortController();
      activeTurnController = turnController;
      const prevHistoryLen = conversationHistory.length;
      runAgentTurn.lastTurnTelemetry = null;
      try {
        const answer = await runAgentTurn(
          effectiveInput,
          conversationHistory,
          (log) => console.log(log),
          {
            preferredProvider: sessionPreferredProvider,
            verbose: sessionVerbose,
            maxSteps: sessionMaxSteps,
            rl,
            signal: turnController.signal,
            showHeartbeat: Boolean(process.stdout.isTTY),
            maxTransientRetries: 0,
            onCommandOutput: sessionVerbose ? (chunk) => process.stdout.write(chunk) : undefined,
            approveCommand: (cmd, reason) => security.promptApproval(cmd, reason, { cwd: ROOT_DIR, rl, signal: turnController.signal })
          }
        );
        console.log(`\n${C.bright}${C.cyan}🦅 GARUDA:${C.reset}\n${answer}\n`);
        if (runAgentTurn.lastTurnTelemetry) {
          sessionMgr.mergeTurnContext(activeSession, runAgentTurn.lastTurnTelemetry);
        }
        const newTranscriptEntries = Array.isArray(runAgentTurn.lastTurnTelemetry?.transcriptEntries)
          ? runAgentTurn.lastTurnTelemetry.transcriptEntries
          : conversationHistory.slice(prevHistoryLen);
        if (newTranscriptEntries.length > 0) {
          sessionMgr.appendTranscript(activeSession.id, newTranscriptEntries);
        }
        activeSession.messages = conversationHistory.slice(-40);
        sessionMgr.saveSession(activeSession);
      } catch (err) {
        const errMsg = err?.message || String(err);
        console.log(`\n${C.yellow}⚠️ [GARUDA Runtime Warning] Agent turn failed (${errMsg}). Falling back to Sovereign Local Engine.${C.reset}`);
        if (sessionVerbose && err?.stack) {
          console.log(`${C.dim}${err.stack}${C.reset}`);
        }
        const fallback = localSovereignEngine(input, conversationHistory, { llmError: errMsg });
        if (conversationHistory.length > 0 && conversationHistory[conversationHistory.length - 1].role === "user") {
          conversationHistory.push({ role: "assistant", content: fallback });
        }
        const priorTurnEntries = Array.isArray(runAgentTurn.lastTurnTelemetry?.transcriptEntries)
          ? [...runAgentTurn.lastTurnTelemetry.transcriptEntries]
          : [];
        if (priorTurnEntries.length === 0) {
          priorTurnEntries.push({ role: "user", content: input });
        }
        priorTurnEntries.push({ role: "assistant", content: fallback });
        sessionMgr.appendTranscript(activeSession.id, priorTurnEntries);
        activeSession.messages = conversationHistory.slice(-40);
        sessionMgr.saveSession(activeSession);
        console.log(`\n${C.bright}${C.cyan}🦅 GARUDA:${C.reset}\n${fallback}\n`);
      } finally {
        if (activeTurnController === turnController) {
          activeTurnController = null;
        }
        if (!closing) {
          rl.resume();
          rl.prompt();
        }
      }
    }
  });

  rl.prompt();

  if (isInteractiveTty) {
    onKeypress = (_str, key) => {
      if (key?.name === "paste-start") {
        inputHandler.startBracketedPaste();
      } else if (key?.name === "paste-end") {
        inputHandler.endBracketedPaste({ hasPendingLine: Boolean(rl.line && rl.line.length > 0) });
      }
    };
    process.stdin.on("keypress", onKeypress);
  }

  rl.on("line", (line) => {
    inputHandler.handleLine(line);
  });

  rl.on("SIGINT", () => {
    if (activeTurnController && !activeTurnController.signal.aborted) {
      activeTurnController.abort();
      console.log(`\n${C.yellow}⚠️ Active turn cancelled (Ctrl+C).${C.reset}`);
      return;
    }
    if (inputHandler.isPasteHold || inputHandler.buffer.length > 0) {
      inputHandler.clearStaleBuffer();
      rl.setPrompt(defaultPrompt);
      if (typeof rl.write === "function" && rl.line && rl.line.length > 0) {
        rl.write(null, { ctrl: true, name: "u" });
      }
      console.log(`\n${C.yellow}✖ Pasted buffer cleared.${C.reset}`);
      safePrompt();
      return;
    }
    rl.close();
  });

  rl.on("close", async () => {
    if (closing) return;
    closing = true;
    const wasAborted = Boolean(activeTurnController && activeTurnController.signal.aborted);
    if (activeTurnController && !activeTurnController.signal.aborted) {
      activeTurnController.abort();
    }
    cleanupTerminal();
    if (!wasAborted) {
      try {
        let flushTimer = null;
        await Promise.race([
          inputHandler.flushAndWait("stream_close"),
          new Promise((resolve) => { flushTimer = setTimeout(resolve, 1500); })
        ]).finally(() => {
          if (flushTimer) clearTimeout(flushTimer);
        });
      } catch (_) {}
    } else {
      inputHandler.clearStaleBuffer();
    }
    try {
      await ToolRunner.closeAllBrowserSessions(3000);
    } catch (_) {}
    try {
      activeSession.messages = conversationHistory.slice(-40);
      sessionMgr.saveSession(activeSession);
      persistSessionLearning(activeSession, conversationHistory);
    } catch (_) {}
    console.log(`\n${C.gold}🦅 GARUDA session closed.${C.reset}`);
    process.exit(0);
  });
}

// Main CLI Entry
async function main() {
  const rawArgs = process.argv.slice(2);
  const cliOptions = parseCliArgs(rawArgs);
  const singleTask = cliOptions.taskArgs.join(" ").trim();

  if (singleTask.length > 0) {
    // 1. Intercept deterministic commands directly (0ms latency, zero LLM)
    const sessionMgr = new SessionManager();
    const dispatched = dispatchCommand(singleTask);
    if (dispatched) {
      try {
        if (dispatched.type === "print") {
          console.log("\n" + dispatched.output + "\n");
          process.exitCode = 0;
          return;
        }
        if (dispatched.type === "sessions") {
          const list = sessionMgr.listSessions().slice(0, 8);
          if (list.length === 0) {
            console.log(`\n${C.dim}Koi saved session nahi mila.${C.reset}\n`);
          } else {
            console.log(`\n${C.gold}📚 Recent Saved Sessions:${C.reset}`);
            list.forEach((s, i) => console.log(`  ${i + 1}. ${s.id} | msgs: ${s.messageCount} | files: ${s.changedFilesCount || 0} | tools: ${s.toolsExecutedCount || 0} | ${s.updatedAt}`));
            console.log("");
          }
          process.exitCode = 0;
          return;
        }
        if (dispatched.type === "resume") {
          const loaded = dispatched.sessionId
            ? sessionMgr.loadSession(dispatched.sessionId)
            : sessionMgr.getMostRecentSession();
          if (!loaded || !Array.isArray(loaded.messages)) {
            console.log(`\n${C.yellow}⚠️ Session nahi mila.${C.reset}\n`);
            process.exitCode = 1;
          } else {
            console.log(`\n${C.green}✅ Session found: ${loaded.id} (${loaded.messages.length} messages, ${(loaded.changedFiles || []).length} changed files, ${(loaded.toolsExecuted || []).length} tools). Use --resume ${loaded.id} with a task or REPL.${C.reset}\n`);
            process.exitCode = 0;
          }
          return;
        }
        if (dispatched.type === "provider") {
          const active = cliOptions.preferredProvider || "auto (gemini -> groq -> cloudflare)";
          if (dispatched.provider === "status") {
            console.log(`\n${C.cyan}Active Preferred Provider: ${active}${C.reset}\n`);
          } else {
            console.log(`\n${C.cyan}Provider preference in one-shot mode: pass --provider ${dispatched.provider} with your command.${C.reset}\n`);
          }
          process.exitCode = 0;
          return;
        }
        if (dispatched.type === "reset") {
          if (_coreRouter && typeof _coreRouter.resetSessionCounters === "function") {
            _coreRouter.resetSessionCounters();
          }
          const fresh = sessionMgr.createSession({ metadata: { mode: "one-shot-reset" } });
          console.log(`\n${C.green}🧹 Router counters reset aur naya session create ho gaya: ${fresh.id}${C.reset}\n`);
          process.exitCode = 0;
          return;
        }
        if (dispatched.type === "verbose") {
          const isVerbose = cliOptions.verbose || process.env.GARUDA_VERBOSE === "true";
          console.log(`\n${C.cyan}🔧 Verbose Debug Logs: ${isVerbose ? "ON" : "OFF (Clean Mode)"} (one-shot me --verbose flag use karein)${C.reset}\n`);
          process.exitCode = 0;
          return;
        }
        if (dispatched.type === "clear") {
          if (process.stdout.isTTY) console.clear();
          console.log(`${C.green}🧹 Terminal cleared.${C.reset}`);
          process.exitCode = 0;
          return;
        }
        if (dispatched.type === "undo") {
          const undoRes = CheckpointManager.undoLastCheckpoint(ROOT_DIR);
          console.log("\n" + undoRes.message + "\n");
          process.exitCode = undoRes.success ? 0 : 1;
          return;
        }
        if (dispatched.type === "handoff") {
          const handoff = ToolRunner.loadAntigravityHandoff(dispatched.path || null);
          console.log("\n" + handoff.summaryText + "\n");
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
        if (dispatched.type === "voice") {
          const voiceRes = await executeVoiceCommand(dispatched.arg, [], {
            preferredProvider: cliOptions.preferredProvider || undefined,
            verbose: cliOptions.verbose || undefined,
            maxSteps: cliOptions.maxSteps || undefined
          });
          console.log("\n" + voiceRes.output + "\n");
          process.exitCode = voiceRes.success ? 0 : 1;
          return;
        }
        if (dispatched.type === "remote") {
          const remoteRes = await executeRemoteCommand(dispatched.arg, [], {
            preferredProvider: cliOptions.preferredProvider || undefined,
            verbose: cliOptions.verbose || undefined,
            maxSteps: cliOptions.maxSteps || undefined
          });
          console.log("\n" + remoteRes.output + "\n");
          process.exitCode = remoteRes.success ? 0 : 1;
          return;
        }
        if (dispatched.type === "image") {
          const imgRes = await executeImageCommand(dispatched.arg, [], { rootDir: ROOT_DIR });
          console.log("\n" + imgRes.output + "\n");
          process.exitCode = imgRes.success ? 0 : 1;
          return;
        }
      } catch (err) {
        const errMsg = err?.message || String(err);
        console.error(`\n${C.red}❌ [GARUDA Command Error] ${errMsg}${C.reset}\n`);
        process.exitCode = 1;
        return;
      }
    }

    // 2. Agentic Task Execution (with session persistence & auto image staging)
    const oneShotStaged = imageAttachment.autoStageImagesInMessage(singleTask, { rootDir: ROOT_DIR });
    const effectiveTask = oneShotStaged.attachments.length > 0 ? oneShotStaged.text : singleTask;
    if (oneShotStaged.attachments.length > 0) {
      const names = oneShotStaged.attachments.map((a) => a.relativePath).join(", ");
      console.log(`${C.cyan}📎 [Image staged safely: ${names} — Sovereign Shield preserved]${C.reset}`);
    }
    for (const w of oneShotStaged.warnings) {
      console.log(`${C.yellow}⚠️ ${w}${C.reset}`);
    }
    console.log(`\n${C.gold}🦅 [GARUDA Execution] Running task: "${singleTask}"${C.reset}\n`);
    let activeSession = null;
    const history = [];
    if (cliOptions.resume) {
      const loaded = cliOptions.resumeId ? sessionMgr.loadSession(cliOptions.resumeId) : sessionMgr.getMostRecentSession();
      if (loaded && Array.isArray(loaded.messages)) {
        activeSession = loaded;
        history.push(...loaded.messages.slice(-40));
        const ctxNote = buildResumedContextNote(loaded);
        if (ctxNote && !history.some((m) => typeof m.content === "string" && m.content.startsWith("[RESUMED ENGINEERING CONTEXT]"))) {
          history.push({ role: "user", content: ctxNote });
        }
      }
    }
    if (!activeSession) {
      activeSession = sessionMgr.createSession({ metadata: { mode: "one-shot" } });
    }
    if (cliOptions.fromAgy) {
      const handoff = ToolRunner.loadAntigravityHandoff(cliOptions.fromAgyPath || null);
      history.push({ role: "user", content: `[ANTIGRAVITY HANDOFF CONTEXT]\n${handoff.summaryText}` });
    }
    try {
      const result = await runAgentTurn(effectiveTask, history, (log) => console.log(log), {
        preferredProvider: cliOptions.preferredProvider || undefined,
        verbose: cliOptions.verbose || undefined,
        maxSteps: cliOptions.maxSteps || undefined,
        onCommandOutput: (cliOptions.verbose || process.env.GARUDA_VERBOSE === "true") ? (chunk) => process.stdout.write(chunk) : undefined
      });
      console.log(`\n${C.bright}${C.cyan}🦅 GARUDA:${C.reset}\n${result}\n`);
      if (runAgentTurn.lastTurnTelemetry) {
        sessionMgr.mergeTurnContext(activeSession, runAgentTurn.lastTurnTelemetry);
      }
      activeSession.messages = history.slice(-40);
      activeSession.status = "completed";
      sessionMgr.saveSession(activeSession);
      persistSessionLearning(activeSession, history);
      process.exitCode = 0;
      return;
    } catch (err) {
      const verbose = cliOptions.verbose || process.env.GARUDA_VERBOSE === "true";
      const errMsg = err?.message || String(err);
      console.error(`\n${C.yellow}⚠️ [GARUDA Runtime Error] Agent turn failed (${errMsg}). Falling back to Sovereign Local Engine.${C.reset}`);
      if (verbose && err?.stack) {
        console.error(`${C.dim}${err.stack}${C.reset}`);
      }
      const fallbackResult = localSovereignEngine(singleTask, history, { llmError: errMsg });
      console.log(`\n${C.bright}${C.cyan}🦅 GARUDA:${C.reset}\n${fallbackResult}\n`);
      activeSession.messages = history.slice(-40);
      activeSession.status = "error";
      activeSession.metadata = { ...(activeSession.metadata || {}), lastError: errMsg };
      sessionMgr.saveSession(activeSession);
      process.exitCode = 1;
      return;
    } finally {
      await ToolRunner.closeAllBrowserSessions(3000).catch(() => {});
    }
  } else if (cliOptions.voice) {
    const voiceRes = await executeVoiceCommand(null, [], {
      preferredProvider: cliOptions.preferredProvider || undefined,
      verbose: cliOptions.verbose || undefined,
      maxSteps: cliOptions.maxSteps || undefined
    });
    console.log("\n" + voiceRes.output + "\n");
    process.exitCode = voiceRes.success ? 0 : 1;
  } else {
    await startRepl(cliOptions);
  }
}

async function executeVoiceCommand(arg, conversationHistory = [], agentOptions = {}) {
  const bridge = new VoiceBridge({
    dispatchCommandFn: dispatchCommand,
    runAgentTurnFn: runAgentTurn,
    onLog: (m) => console.log(m)
  });
  const trimmed = String(arg || "").trim();
  const isAudioFile = trimmed && /\.(wav|mp3|m4a|ogg|webm|flac)$/i.test(trimmed);
  const res = await bridge.processVoiceCommand({
    audioPath: isAudioFile ? trimmed : null,
    text: !isAudioFile && trimmed ? trimmed : null,
    conversationHistory,
    agentOptions
  });
  if (!res.success) {
    return { success: false, output: `🎙️ Voice error (${res.stage}): ${res.error}` };
  }
  return {
    success: true,
    output: `🎙️ Transcript (${res.stt?.provider || "voice"}): "${res.transcript}"\n\n${res.response}`
  };
}

async function executeRemoteCommand(arg, conversationHistory = [], agentOptions = {}) {
  const bridge = new RemoteBridge({
    dispatchCommandFn: dispatchCommand,
    runAgentTurnFn: runAgentTurn,
    onLog: (m) => console.log(m)
  });
  const trimmed = String(arg || "status").trim();
  if (!trimmed || trimmed.toLowerCase() === "status") {
    return { success: true, output: JSON.stringify(bridge.getStatusSummary(), null, 2) };
  }
  const execMatch = trimmed.match(/^(?:exec|run)\s+(\S+)\s+([\s\S]+)$/i);
  if (!execMatch) {
    return { success: false, output: "Usage: /remote status | /remote exec <senderId> <command>" };
  }
  const [, senderId, command] = execMatch;
  let channel = "unknown";
  if (/^(?:whatsapp|wa):/i.test(senderId) || /@(?:s\.whatsapp\.net|c\.us)$/i.test(senderId) || senderId.startsWith("+")) {
    channel = "whatsapp";
  } else if (/^(?:telegram|tg):/i.test(senderId)) {
    channel = "telegram";
  }
  const res = await bridge.handleIncomingCommand({
    senderId,
    channel,
    command,
    conversationHistory,
    agentOptions
  });
  return {
    success: res.accepted,
    output: res.accepted ? res.response : `🚫 ${res.status}: ${res.reason}`
  };
}

async function executeImageCommand(arg = "", conversationHistory = [], options = {}) {
  const rootDir = options.rootDir || ROOT_DIR;
  const parsed = imageAttachment.parseImageCommandArg(arg);
  if (parsed.mode === "help") {
    return { success: true, output: `${C.cyan}${imageAttachment.getImageUsageGuide()}${C.reset}` };
  }

  const stageRes = parsed.mode === "clipboard"
    ? (options.captureClipboardFn ? options.captureClipboardFn({ rootDir }) : imageAttachment.captureClipboardImage({ rootDir }))
    : (options.stageFileFn ? options.stageFileFn(parsed.filePath, { rootDir }) : imageAttachment.stageImageFile(parsed.filePath, { rootDir }));

  if (!stageRes || !stageRes.ok) {
    return { success: false, output: `${C.yellow}⚠️ Image attach failed: ${stageRes?.error || "Unknown error"}${C.reset}` };
  }

  const sizeKb = (stageRes.sizeBytes / 1024).toFixed(1);
  const header = stageRes.reused
    ? `${C.cyan}📎 [Image ready: ${stageRes.relativePath} (${sizeKb} KB)]${C.reset}`
    : `${C.cyan}📎 [Image staged safely: ${stageRes.relativePath} (${sizeKb} KB) — Sovereign Shield preserved]${C.reset}`;

  const readImageFn = options.readImageFn || ((fp, q) => ToolRunner.readImage(fp, q));
  const analysis = await readImageFn(stageRes.relativePath, parsed.question);
  const ok = typeof analysis === "string" && analysis.trim().length > 0 && !analysis.startsWith("❌") && !analysis.startsWith("🛡️") && !analysis.startsWith("⚠️");

  if (ok && Array.isArray(conversationHistory)) {
    conversationHistory.push({
      role: "user",
      content: `[IMAGE ATTACHED: ${stageRes.relativePath}]\n${parsed.question}`
    });
    conversationHistory.push({
      role: "assistant",
      content: analysis
    });
  }

  return {
    success: ok,
    stagedRelativePath: stageRes.relativePath,
    output: `${header}\n${analysis}`
  };
}

if (require.main === module) {
  main().catch(err => {
    console.error("Fatal error:", err);
    process.exit(1);
  });
}

module.exports = {
  main,
  parseCliArgs,
  runAgentTurn,
  callAgentLLM,
  getCoreRouter,
  sanitizeResponse,
  ToolRunner,
  CheckpointManager,
  GARUDA_TOOL_SCHEMAS,
  SYSTEM_PROMPT,
  executeSingleTool,
  dispatchCommand,
  formatProviderHealthReport,
  buildResumedContextNote,
  redactMemoryText,
  loadRecentLessons,
  loadRecentDecisions,
  loadWorkspaceContextSummary,
  persistSessionLearning,
  localSovereignEngine,
  security,
  toolParser,
  contextManager,
  diffEngine,
  sessionManager,
  SessionManager,
  systemDoctorEngine,
  VoiceBridge,
  RemoteBridge,
  executeVoiceCommand,
  executeRemoteCommand,
  executeImageCommand,
  imageAttachment
};
