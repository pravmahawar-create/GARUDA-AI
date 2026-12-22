/**
 * 🦅 GARUDA CLI — MULTI-PLATFORM PROJECT SCAFFOLDER
 * Generates clean, zero-placeholder starter projects for:
 * - saas (React/Tailwind + Express API)
 * - android (Capacitor + AndroidManifest with largeHeap + mobile-locked UI)
 * - ios (Apple iPhone SwiftUI + Package.swift + Info.plist)
 * - macos (Apple MacBook SwiftUI + MenuBarExtra + Package.swift)
 * - fullstack (Fullstack API + Web UI + Unit Test)
 * - cli / agent-cli (Standalone AI CLI with bin/, src/, tool loop, and node --test suite)
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

function sanitizeSlug(name = "garuda-app") {
  return String(name || "garuda-app")
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, "-")
    .replace(/^-+|-+$/g, "") || "garuda-app";
}

function toPascalCase(name = "GarudaApp") {
  return String(name || "GarudaApp")
    .replace(/[^a-zA-Z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join("") || "GarudaApp";
}

function escapeXml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeSwiftString(str = "") {
  return String(str)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n");
}

function escapeJsString(str = "") {
  return String(str)
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/'/g, "\\'")
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n");
}

function sanitizeEnvValue(str = "") {
  return String(str).replace(/[\r\n]+/g, " ").trim();
}

function buildTemplates(platform, appName) {
  const slug = sanitizeSlug(appName);
  const pascal = toPascalCase(appName);
  const xmlAppName = escapeXml(appName);
  const htmlAppName = escapeHtml(appName);
  const swiftAppName = escapeSwiftString(appName);
  const jsAppName = escapeJsString(appName);
  const envAppName = sanitizeEnvValue(appName);
  const type = String(platform || "saas").toLowerCase().trim();

  if (type === "ios" || type === "iphone") {
    return {
      "Package.swift": `// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "${pascal}",
    platforms: [.iOS(.v17)],
    products: [.executable(name: "${pascal}", targets: ["${pascal}"])],
    targets: [.executableTarget(name: "${pascal}", path: "Sources")]
)
`,
      [`Sources/${pascal}App.swift`]: `import SwiftUI

@main
struct ${pascal}App: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
    }
}
`,
      "Sources/ContentView.swift": `import SwiftUI

struct ContentView: View {
    @State private var selectedTab = 0
    @State private var statusText = "GARUDA iOS Engine Active"

    var body: some View {
        TabView(selection: $selectedTab) {
            NavigationStack {
                VStack(spacing: 16) {
                    Image(systemName: "sparkles")
                        .font(.system(size: 44))
                        .foregroundStyle(.indigo)
                    Text("${swiftAppName}")
                        .font(.title.bold())
                    Text(statusText)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    Button("Run Action") {
                        statusText = "Executed at \\(Date().formatted(date: .omitted, time: .shortened))"
                    }
                    .buttonStyle(.borderedProminent)
                }
                .padding()
                .navigationTitle("${swiftAppName}")
            }
            .tabItem { Label("Home", systemImage: "house.fill") }
            .tag(0)

            NavigationStack {
                List {
                    Label("Fast Native SwiftUI", systemImage: "bolt.fill")
                    Label("iPhone Safe-Area Ready", systemImage: "iphone")
                }
                .navigationTitle("Settings")
            }
            .tabItem { Label("Settings", systemImage: "gearshape.fill") }
            .tag(1)
        }
    }
}
`,
      "Info.plist": `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>${xmlAppName}</string>
  <key>CFBundleIdentifier</key><string>in.garudaos.${slug}</string>
  <key>CFBundleShortVersionString</key><string>1.0.0</string>
</dict>
</plist>
`
    };
  }

  if (type === "macos" || type === "macbook" || type === "mac" || type === "apple") {
    return {
      "Package.swift": `// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "${pascal}",
    platforms: [.macOS(.v14)],
    products: [.executable(name: "${pascal}", targets: ["${pascal}"])],
    targets: [.executableTarget(name: "${pascal}", path: "Sources")]
)
`,
      [`Sources/${pascal}MacApp.swift`]: `import SwiftUI

@main
struct ${pascal}MacApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
                .frame(minWidth: 780, minHeight: 520)
        }
        MenuBarExtra("${swiftAppName}", systemImage: "bird.fill") {
            Button("Open Workspace") { NSApp.activate(ignoringOtherApps: true) }
            Divider()
            Button("Quit") { NSApplication.shared.terminate(nil) }
        }
    }
}
`,
      "Sources/ContentView.swift": `import SwiftUI

struct ContentView: View {
    @State private var query = ""
    @State private var items = ["Dashboard Overview", "Automation Queue", "Analytics"]

    var body: some View {
        NavigationSplitView {
            List(items, id: \\.self) { item in
                Label(item, systemImage: "folder.fill")
            }
            .navigationTitle("${swiftAppName}")
        } detail: {
            VStack(spacing: 16) {
                Text("${swiftAppName} — macOS Native")
                    .font(.largeTitle.bold())
                TextField("Search or run command...", text: $query)
                    .textFieldStyle(.roundedBorder)
                    .frame(maxWidth: 420)
            }
            .padding()
        }
    }
}
`
    };
  }

  if (type === "android" || type === "apk") {
    return {
      "package.json": JSON.stringify({
        name: slug,
        version: "1.0.0",
        private: true,
        scripts: { dev: "npx serve www" },
        dependencies: { "@capacitor/core": "^6.0.0", "@capacitor/android": "^6.0.0" }
      }, null, 2),
      "capacitor.config.json": JSON.stringify({
        appId: `in.garudaos.${slug.replace(/-/g, "")}`,
        appName,
        webDir: "www"
      }, null, 2),
      "android/app/src/main/AndroidManifest.xml": `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.INTERNET" />
  <application
    android:allowBackup="true"
    android:hardwareAccelerated="true"
    android:largeHeap="true"
    android:usesCleartextTraffic="false"
    android:label="${xmlAppName}">
    <!-- Safe default: HTTPS only. Set android:usesCleartextTraffic="true" only for local HTTP dev debugging. -->
  </application>
</manifest>
`,
      "www/index.html": `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>${htmlAppName}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { height: 100dvh; overflow: hidden; overscroll-behavior: none; -webkit-tap-highlight-color: transparent; user-select: none; font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; }
    body { display: flex; flex-direction: column; max-width: 500px; margin: 0 auto; position: relative; }
    header { flex-shrink: 0; padding: 12px 16px; background: rgba(255,255,255,0.92); backdrop-filter: blur(10px); border-bottom: 1px solid #e2e8f0; display: flex; align-items: center; justify-content: space-between; z-index: 40; }
    .brand { font-weight: 700; color: #0f172a; }
    .badge { font-size: 12px; font-weight: 600; color: #047857; background: #ecfdf5; padding: 4px 10px; border-radius: 999px; }
    main { flex: 1; overflow-y: auto; -webkit-overflow-scrolling: touch; overscroll-behavior-y: contain; padding: 16px 16px 96px; }
    .card { border-radius: 16px; background: #ffffff; border: 1px solid #e2e8f0; padding: 16px; box-shadow: 0 1px 2px rgba(15,23,42,0.06); }
    .card h1 { font-size: 18px; font-weight: 700; }
    .card p { font-size: 14px; color: #64748b; margin-top: 6px; }
    nav { position: fixed; bottom: 0; left: 0; right: 0; max-width: 500px; margin: 0 auto; background: rgba(255,255,255,0.95); backdrop-filter: blur(10px); border-top: 1px solid #e2e8f0; padding: 12px 24px; display: flex; justify-content: space-around; font-size: 12px; font-weight: 600; color: #475569; z-index: 50; }
  </style>
</head>
<body>
  <header>
    <span class="brand">${htmlAppName}</span>
    <span class="badge">Live</span>
  </header>
  <main>
    <div class="card">
      <h1>${htmlAppName} Mobile</h1>
      <p>Upar-Neeche locked offline-ready Capacitor Android shell.</p>
    </div>
  </main>
  <nav>
    <span>Home</span><span>Activity</span><span>Profile</span>
  </nav>
</body>
</html>
`
    };
  }

  if (type === "cli" || type === "agent-cli") {
    return {
      "package.json": JSON.stringify({
        name: slug,
        version: "1.0.0",
        description: `${appName} — Standalone Autonomous AI CLI (Generated by GARUDA Recursive CLI Factory)`,
        main: "src/agent.js",
        bin: {
          [slug]: `bin/${slug}.js`
        },
        scripts: {
          start: `node bin/${slug}.js`,
          test: "node --test tests/cli.test.js"
        },
        engines: { node: ">=20.0.0" }
      }, null, 2),
      [`bin/${slug}.js`]: `#!/usr/bin/env node
const readline = require("readline");
const { runTurn } = require("../src/agent");

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    console.log("${jsAppName} CLI\\nUsage:\\n  ${slug} [task]\\n  ${slug} (interactive REPL)");
    return;
  }
  if (args.length > 0) {
    const history = [];
    const reply = await runTurn(args.join(" "), history);
    console.log(reply);
    return;
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: "${slug}> " });
  const history = [];
  rl.prompt();
  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) { rl.prompt(); return; }
    if (trimmed === "exit" || trimmed === "/exit") { rl.close(); return; }
    const out = await runTurn(trimmed, history);
    console.log(out);
    rl.prompt();
  });
}

if (require.main === module) {
  main().catch((err) => {
    console.error("CLI Error:", err.message);
    process.exit(1);
  });
}

module.exports = { main };
`,
      "src/tools.js": `const fs = require("fs");
const path = require("path");

function safeResolve(targetPath, rootDir = process.cwd()) {
  const base = path.resolve(rootDir);
  const resolved = path.isAbsolute(targetPath) ? path.resolve(targetPath) : path.resolve(base, targetPath);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error("Path escapes workspace boundary: " + targetPath);
  }
  return resolved;
}

function readFile(filePath, rootDir = process.cwd()) {
  const resolved = safeResolve(filePath, rootDir);
  if (!fs.existsSync(resolved)) return "Error: File not found: " + filePath;
  return fs.readFileSync(resolved, "utf8");
}

function writeFile(filePath, content, rootDir = process.cwd()) {
  const resolved = safeResolve(filePath, rootDir);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  fs.writeFileSync(resolved, String(content ?? ""), "utf8");
  return "Written: " + filePath;
}

function listDir(dirPath = ".", rootDir = process.cwd()) {
  const resolved = safeResolve(dirPath, rootDir);
  if (!fs.existsSync(resolved)) return [];
  return fs.readdirSync(resolved);
}

async function executeTool(name, params = {}, rootDir = process.cwd()) {
  switch (name) {
    case "read_file":
      return readFile(params.filePath, rootDir);
    case "write_file":
      return writeFile(params.filePath, params.content, rootDir);
    case "list_dir":
      return JSON.stringify(listDir(params.dirPath || ".", rootDir));
    default:
      return "Unknown tool: " + name;
  }
}

module.exports = { safeResolve, readFile, writeFile, listDir, executeTool };
`,
      "src/agent.js": `const { executeTool } = require("./tools");

function parseActionBlocks(text) {
  const actions = [];
  const regex = /<action\\s+name=["']([^"']+)["']>([\\s\\S]*?)<\\/action>/gi;
  let match;
  while ((match = regex.exec(String(text || ""))) !== null) {
    let params = {};
    try { params = JSON.parse(match[2].trim() || "{}"); } catch (_) {}
    actions.push({ name: match[1].trim(), params });
  }
  return actions;
}

async function runTurn(userMessage, history = [], options = {}) {
  const maxSteps = options.maxSteps || 12;
  const rootDir = options.rootDir || process.cwd();
  history.push({ role: "user", content: userMessage });

  const llm = options.llm || (async () => ({
    content: "[${jsAppName} Local Mode] Received: " + userMessage,
    toolCalls: []
  }));

  for (let step = 0; step < maxSteps; step++) {
    const res = await llm(history);
    const toolCalls = Array.isArray(res?.toolCalls) && res.toolCalls.length > 0
      ? res.toolCalls
      : parseActionBlocks(res?.content || "").map((a, idx) => ({ id: "call_" + idx, name: a.name, arguments: a.params }));

    if (toolCalls.length === 0) {
      const reply = String(res?.content || "").trim();
      history.push({ role: "assistant", content: reply });
      return reply;
    }

    history.push({ role: "assistant", content: res?.content || "", tool_calls: toolCalls });
    for (const tc of toolCalls) {
      const obs = await executeTool(tc.name, tc.arguments || {}, rootDir);
      history.push({ role: "tool", tool_call_id: tc.id, name: tc.name, content: String(obs) });
    }
  }

  const maxMsg = "Max steps reached";
  history.push({ role: "assistant", content: maxMsg });
  return maxMsg;
}

module.exports = { runTurn, parseActionBlocks };
`,
      "tests/cli.test.js": `const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { readFile, writeFile, listDir, safeResolve } = require("../src/tools");
const { runTurn } = require("../src/agent");

test("tools enforce workspace boundary and read/write files", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "${slug}-"));
  try {
    assert.throws(() => safeResolve("../../outside.txt", tmp), /escapes workspace/);
    writeFile("hello.txt", "world", tmp);
    assert.equal(readFile("hello.txt", tmp), "world");
    assert.ok(listDir(".", tmp).includes("hello.txt"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("agent runTurn executes multi-turn tool loop", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "${slug}-agent-"));
  try {
    let call = 0;
    const history = [];
    const reply = await runTurn("create note", history, {
      rootDir: tmp,
      llm: async () => {
        call++;
        if (call === 1) {
          return { content: "", toolCalls: [{ id: "1", name: "write_file", arguments: { filePath: "note.txt", content: "ok" } }] };
        }
        return { content: "Done!", toolCalls: [] };
      }
    });
    assert.equal(reply, "Done!");
    assert.equal(readFile("note.txt", tmp), "ok");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
`
    };
  }

  // Default: "saas" or "fullstack"
  return {
    "package.json": JSON.stringify({
      name: slug,
      version: "1.0.0",
      scripts: { start: "node src/server.js", test: "node tests/app.test.js" },
      dependencies: { express: "^4.19.2" }
    }, null, 2),
    ".env.example": "PORT=4000\nAPP_NAME=" + envAppName + "\n",
    "src/server.js": `const express = require("express");
const path = require("path");
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

app.get("/api/health", (req, res) => {
  res.json({ success: true, app: "${jsAppName}", status: "online" });
});

const PORT = process.env.PORT || 4000;
if (require.main === module) {
  app.listen(PORT, () => console.log("${jsAppName} listening on", PORT));
}
module.exports = app;
`,
    "public/index.html": `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${htmlAppName}</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-[#F8FAFC] text-slate-900 min-h-screen p-6 font-sans">
  <div class="max-w-4xl mx-auto space-y-6">
    <header class="bg-white border border-slate-200 rounded-2xl p-6 flex items-center justify-between shadow-sm">
      <div>
        <span class="text-xs font-semibold uppercase tracking-wider text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full">SaaS MVP</span>
        <h1 class="text-2xl font-extrabold mt-2">${htmlAppName}</h1>
      </div>
      <div id="status" class="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-full">Ready</div>
    </header>
    <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div class="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm"><p class="text-xs text-slate-500">MRR</p><p class="text-2xl font-bold mt-1">₹1,24,000</p></div>
      <div class="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm"><p class="text-xs text-slate-500">Active Users</p><p class="text-2xl font-bold mt-1">1,420</p></div>
      <div class="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm"><p class="text-xs text-slate-500">Uptime</p><p class="text-2xl font-bold mt-1 text-emerald-600">99.98%</p></div>
    </div>
  </div>
</body>
</html>
`,
    "tests/app.test.js": `const assert = require("assert");
const app = require("../src/server");
assert(typeof app === "function", "Express app must export cleanly");
console.log("PASS: ${jsAppName} smoke test");
`
  };
}

function scaffoldProject({ type = "saas", name = "garuda-mvp", baseDir = process.cwd(), targetDir = null } = {}) {
  const slug = sanitizeSlug(name);
  const outRoot = targetDir
    ? (path.isAbsolute(targetDir) ? targetDir : path.resolve(baseDir, targetDir))
    : path.resolve(baseDir, "projects", slug);

  const files = buildTemplates(type, name);
  const created = [];

  for (const [relPath, content] of Object.entries(files)) {
    const fullPath = path.join(outRoot, relPath);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, "utf8");
    const sha256 = crypto.createHash("sha256").update(content).digest("hex");
    created.push({
      file: path.relative(baseDir, fullPath),
      bytes: Buffer.byteLength(content, "utf8"),
      sha256
    });
  }

  const normalizedType = String(type || "saas").toLowerCase().trim();
  let verification = null;
  if (normalizedType === "cli" || normalizedType === "agent-cli") {
    const syntaxResults = [];
    let syntaxOk = true;
    for (const relPath of Object.keys(files)) {
      if (!relPath.endsWith(".js")) continue;
      const fullPath = path.join(outRoot, relPath);
      try {
        execFileSync("node", ["-c", fullPath], { cwd: outRoot, encoding: "utf8", timeout: 10000, stdio: "pipe" });
        syntaxResults.push({ file: relPath, ok: true });
      } catch (err) {
        syntaxOk = false;
        syntaxResults.push({ file: relPath, ok: false, error: err.message });
      }
    }
    let testsOk = false;
    let testOutput = "";
    try {
      testOutput = execFileSync("node", ["--test", "tests/cli.test.js"], { cwd: outRoot, encoding: "utf8", timeout: 20000, stdio: "pipe" });
      testsOk = true;
    } catch (err) {
      testOutput = (err.stdout || "") + "\n" + (err.stderr || err.message || "");
      testsOk = false;
    }
    verification = { syntaxOk, testsOk, syntaxResults, testOutput: testOutput.trim() };
  }

  return {
    success: true,
    platform: normalizedType,
    name,
    outputDir: path.relative(baseDir, outRoot),
    files: created,
    ...(verification ? { verification } : {})
  };
}

module.exports = { scaffoldProject, buildTemplates, sanitizeSlug };
