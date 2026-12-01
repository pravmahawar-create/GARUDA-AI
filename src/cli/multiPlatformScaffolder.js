/**
 * 🦅 GARUDA CLI — MULTI-PLATFORM PROJECT SCAFFOLDER
 * Generates clean, zero-placeholder starter projects for:
 * - saas (React/Tailwind + Express API)
 * - android (Capacitor + AndroidManifest with largeHeap + mobile-locked UI)
 * - ios (Apple iPhone SwiftUI + Package.swift + Info.plist)
 * - macos (Apple MacBook SwiftUI + MenuBarExtra + Package.swift)
 * - fullstack (Fullstack API + Web UI + Unit Test)
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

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

function buildTemplates(platform, appName) {
  const slug = sanitizeSlug(appName);
  const pascal = toPascalCase(appName);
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
                    Text("${appName}")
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
                .navigationTitle("${appName}")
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
  <key>CFBundleName</key><string>${appName}</string>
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
        MenuBarExtra("${appName}", systemImage: "bird.fill") {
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
            .navigationTitle("${appName}")
        } detail: {
            VStack(spacing: 16) {
                Text("${appName} — macOS Native")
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
    android:usesCleartextTraffic="true"
    android:label="${appName}">
  </application>
</manifest>
`,
      "www/index.html": `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
  <title>${appName}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <style>
    html, body { height: 100dvh; overflow: hidden; overscroll-behavior: none; -webkit-tap-highlight-color: transparent; user-select: none; }
  </style>
</head>
<body class="bg-slate-50 text-slate-900 flex flex-col max-w-[500px] mx-auto">
  <header class="shrink-0 px-4 py-3 bg-white/90 backdrop-blur border-b border-slate-200 flex items-center justify-between">
    <span class="font-bold text-slate-900">${appName}</span>
    <span class="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">Live</span>
  </header>
  <main class="flex-1 overflow-y-auto p-4 pb-24 space-y-3">
    <div class="rounded-2xl bg-white border border-slate-200 p-4 shadow-sm">
      <h1 class="text-lg font-bold">${appName} Mobile</h1>
      <p class="text-sm text-slate-500 mt-1">Upar-Neeche locked Capacitor Android shell ready.</p>
    </div>
  </main>
  <nav class="fixed bottom-0 left-0 right-0 max-w-[500px] mx-auto bg-white/95 backdrop-blur border-t border-slate-200 px-6 py-3 flex justify-around text-xs font-semibold text-slate-600">
    <span>Home</span><span>Activity</span><span>Profile</span>
  </nav>
</body>
</html>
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
    ".env.example": "PORT=4000\nAPP_NAME=" + appName + "\n",
    "src/server.js": `const express = require("express");
const path = require("path");
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, "..", "public")));

app.get("/api/health", (req, res) => {
  res.json({ success: true, app: "${appName}", status: "online" });
});

const PORT = process.env.PORT || 4000;
if (require.main === module) {
  app.listen(PORT, () => console.log("${appName} listening on", PORT));
}
module.exports = app;
`,
    "public/index.html": `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${appName}</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-[#F8FAFC] text-slate-900 min-h-screen p-6 font-sans">
  <div class="max-w-4xl mx-auto space-y-6">
    <header class="bg-white border border-slate-200 rounded-2xl p-6 flex items-center justify-between shadow-sm">
      <div>
        <span class="text-xs font-semibold uppercase tracking-wider text-indigo-600 bg-indigo-50 px-2.5 py-1 rounded-full">SaaS MVP</span>
        <h1 class="text-2xl font-extrabold mt-2">${appName}</h1>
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
console.log("PASS: ${appName} smoke test");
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

  return {
    success: true,
    platform: String(type || "saas").toLowerCase(),
    name,
    outputDir: path.relative(baseDir, outRoot),
    files: created
  };
}

module.exports = { scaffoldProject, buildTemplates, sanitizeSlug };
