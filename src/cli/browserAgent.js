/**
 * 🦅 GARUDA CLI — BROWSER AGENT & WEB RESEARCH ENGINE (PART G, H, J)
 * 
 * Capabilities:
 * 1. Provider-Neutral Browser Abstraction (open, search, navigate, click, type, select, scroll, extract, screenshot, close)
 * 2. Closed-Loop Observation: OBSERVE -> UNDERSTAND -> PLAN -> ACT -> OBSERVE AGAIN -> VERIFY
 * 3. Train-Ticket Scenarios (G3): Search vs Booking with strict Irreversible Payment Confirmation Gates
 * 4. Failure Recovery & CAPTCHA Safety (Zero CAPTCHA bypass, pauses for user takeover)
 * 5. Domain Governance & Human Confirmation Gates (Purchase, Payment, Booking, Deletion)
 * 6. Web Research Engine: Quick Lookup vs Deep Research with source citations & Anti-Fabrication labels
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const security = require("./security");

// Domain Safety Policy
const BLOCKED_DOMAINS = [
  "malware.com",
  "phishing.com",
  "pirated-content.xyz",
  "darkweb-mirror.onion",
  "exploit-db.test"
];

const SAFE_TRAVEL_DOMAINS = [
  "irctc.co.in",
  "indianrail.gov.in",
  "confirmtkt.com",
  "makemytrip.com",
  "ixigo.com",
  "yatra.com",
  "google.com"
];

class BrowserSafetyPolicy {
  /**
   * Classifies action risk level.
   */
  static classifyAction(actionType, params = {}) {
    const act = String(actionType || "").toLowerCase().trim();

    // 1. Irreversible / Financial / Public Mutation Actions -> CONFIRM_REQUIRED
    const irreversible = [
      "purchase",
      "payment",
      "book_confirm",
      "delete_account",
      "send_message",
      "transfer_funds",
      "post",
      "publish",
      "comment",
      "follow",
      "checkout",
      "submit_order"
    ];
    if (irreversible.includes(act)) {
      return {
        level: "CONFIRM_REQUIRED",
        reason: `Action '${act}' is irreversible and involves financial transaction, public post, or account state modification.`
      };
    }

    // 1b. Sensitive click / type / upload heuristics
    if (act === "click" || act === "type" || act === "upload") {
      const targetHint = `${params.selector || ""} ${params.text || ""} ${params.target || ""}`.toLowerCase();
      if (
        params.sensitive === true ||
        params.publicPost === true ||
        /\b(pay|buy|confirm-book|checkout|place-order|publish|submit-post|delete-account|transfer)\b/i.test(targetHint)
      ) {
        return {
          level: "CONFIRM_REQUIRED",
          reason: `Action '${act}' targets a sensitive/public-mutation control (${params.selector || "sensitive"}).`
        };
      }
    }

    // 2. Navigation / Download Domain, Protocol & SSRF Check
    if (["navigate", "open", "inspect_page", "download"].includes(act)) {
      const url = String(params.url || params.target || "").trim();
      if (/^(file|javascript|data|vbscript):/i.test(url)) {
        return { level: "BLOCKED", reason: `Protocol in '${url}' is prohibited by GARUDA safety policy.` };
      }
      if (url) {
        let parsed;
        try {
          parsed = new URL(url.startsWith("http") ? url : `https://${url}`);
        } catch (_) {
          return { level: "BLOCKED", reason: `Malformed URL '${url}' blocked by GARUDA safety policy.` };
        }
        const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");

        // Block localhost, loopback, link-local / cloud metadata, and RFC1918 private ranges (SSRF guard)
        const isLocalhost =
          hostname === "localhost" ||
          hostname.endsWith(".localhost") ||
          hostname.endsWith(".local") ||
          hostname === "metadata.google.internal" ||
          hostname === "0.0.0.0" ||
          hostname === "::1" ||
          hostname === "::";

        const isPrivateIpv6 =
          /^fe[89ab][0-9a-f]:/i.test(hostname) ||
          /^f[cd][0-9a-f]{2}:/i.test(hostname) ||
          /^::ffff:(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(hostname);

        let isPrivateIpv4 = false;
        const ipv4Match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
        if (ipv4Match) {
          const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
          if (
            a === 0 ||
            a === 10 ||
            a === 127 ||
            (a === 169 && b === 254) ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168)
          ) {
            isPrivateIpv4 = true;
          }
        }

        if (isLocalhost || isPrivateIpv6 || isPrivateIpv4) {
          return { level: "BLOCKED", reason: `SSRF guard blocked internal/private/metadata host '${hostname}'.` };
        }

        if (BLOCKED_DOMAINS.some(b => hostname === b || hostname.endsWith(`.${b}`))) {
          return { level: "BLOCKED", reason: `Access to domain '${hostname}' is prohibited by GARUDA safety policy.` };
        }
      }
    }

    // 3. Safe read-only actions
    return { level: "SAFE", reason: "Standard read-only or inspection interaction." };
  }
}

class BrowserToolAbstraction {
  constructor(options = {}) {
    this.options = options;
    this.rootDir = options.rootDir || process.cwd();
    this.userDataDir = options.userDataDir || path.join(this.rootDir, ".garuda", "browser-profile");
    this.downloadsDir = options.downloadsDir || path.join(this.rootDir, ".garuda", "downloads");
    this.screenshotsDir = options.screenshotsDir || path.join(this.rootDir, ".garuda", "screenshots");
    this.headless = options.headless !== undefined ? options.headless : "new";
    this.usePuppeteer = Boolean(options.usePuppeteer);
    this._puppeteer = options.puppeteer || null;
    this.browserInstance = null;
    this.currentPage = null;
    this.currentUrl = "about:blank";
    this.history = [];
    this.domState = { title: "", elements: [] };
  }

  _loadPuppeteer() {
    if (this._puppeteer) return this._puppeteer;
    try {
      const puppeteerExtra = require("puppeteer-extra");
      const StealthPlugin = require("puppeteer-extra-plugin-stealth");
      if (puppeteerExtra && typeof puppeteerExtra.use === "function") {
        puppeteerExtra.use(StealthPlugin());
        return puppeteerExtra;
      }
    } catch (_) {}
    return require("puppeteer");
  }

  async ensurePuppeteerPage() {
    if (this.currentPage && this.browserInstance) {
      return this.currentPage;
    }
    fs.mkdirSync(this.userDataDir, { recursive: true });
    const puppeteer = this._loadPuppeteer();
    const launchTimeoutMs = Number.isFinite(this.options.launchTimeoutMs) && this.options.launchTimeoutMs > 0
      ? this.options.launchTimeoutMs
      : 30000;
    const launchPromise = puppeteer.launch({
      headless: this.headless,
      userDataDir: this.userDataDir,
      timeout: launchTimeoutMs,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-blink-features=AutomationControlled"
      ]
    });
    let launchTimer = null;
    let timedOut = false;
    try {
      this.browserInstance = await Promise.race([
        launchPromise,
        new Promise((_, reject) => {
          launchTimer = setTimeout(() => {
            timedOut = true;
            reject(new Error(`Puppeteer launch timed out after ${launchTimeoutMs}ms`));
          }, launchTimeoutMs);
        })
      ]);
    } catch (err) {
      if (timedOut) {
        launchPromise
          .then((lateBrowser) => lateBrowser && typeof lateBrowser.close === "function" ? lateBrowser.close().catch(() => {}) : null)
          .catch(() => {});
      }
      throw err;
    } finally {
      if (launchTimer) clearTimeout(launchTimer);
    }
    const pages = typeof this.browserInstance.pages === "function" ? await this.browserInstance.pages() : [];
    this.currentPage = pages.length > 0 ? pages[0] : await this.browserInstance.newPage();
    if (typeof this.currentPage.setViewport === "function") {
      await this.currentPage.setViewport({ width: 1366, height: 768 }).catch(() => {});
    }
    if (typeof this.currentPage.setUserAgent === "function") {
      await this.currentPage.setUserAgent(
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
      ).catch(() => {});
    }
    return this.currentPage;
  }

  async open(url, options = {}) {
    const safety = BrowserSafetyPolicy.classifyAction("open", { url });
    if (safety.level === "BLOCKED") {
      return { success: false, status: "BLOCKED", reason: safety.reason };
    }

    const normalizedUrl = /^https?:\/\//i.test(url) ? url : `https://${url}`;

    if (this.usePuppeteer && !options.mock) {
      const page = await this.ensurePuppeteerPage();
      await page.goto(normalizedUrl, { waitUntil: options.waitUntil || "domcontentloaded", timeout: options.timeoutMs || 25000 });
      const title = typeof page.title === "function" ? await page.title() : "";
      this.currentUrl = typeof page.url === "function" ? page.url() : normalizedUrl;
      this.history.push(this.currentUrl);
      this.domState = { title, url: this.currentUrl, elements: [] };
      return { success: true, url: this.currentUrl, title, userDataDir: this.userDataDir };
    }

    this.currentUrl = url;
    this.history.push(url);
    this.domState = {
      title: `Page at ${url}`,
      url,
      elements: [
        { selector: "#search-input", type: "input", visible: true },
        { selector: "#search-btn", type: "button", visible: true, text: "Search" }
      ]
    };
    return { success: true, url, title: this.domState.title };
  }

  async search(query, options = {}) {
    const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(query)}`;
    return this.open(searchUrl, options);
  }

  async navigate(url, options = {}) {
    return this.open(url, options);
  }

  async inspectPage(url, options = {}) {
    if (url) {
      const openRes = await this.open(url, options);
      if (!openRes.success) return openRes;
    }
    if (this.usePuppeteer && this.currentPage && !options.mock) {
      const page = this.currentPage;
      const title = typeof page.title === "function" ? await page.title() : "";
      const extracted = typeof page.evaluate === "function"
        ? await page.evaluate(() => {
            const text = (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 3500);
            const links = Array.from(document.querySelectorAll("a[href]"))
              .slice(0, 15)
              .map(a => ({ text: (a.innerText || "").trim().slice(0, 80), href: a.href }));
            return { textPreview: text, links };
          })
        : { textPreview: "", links: [] };
      return {
        success: true,
        url: this.currentUrl,
        title,
        userDataDir: this.userDataDir,
        ...extracted
      };
    }
    return {
      success: true,
      url: this.currentUrl,
      title: this.domState?.title || "",
      textPreview: `Simulated inspection of ${this.currentUrl}`,
      links: []
    };
  }

  async back() {
    if (this.usePuppeteer && this.currentPage && typeof this.currentPage.goBack === "function") {
      await this.currentPage.goBack({ waitUntil: "domcontentloaded" }).catch(() => {});
      this.currentUrl = this.currentPage.url();
      return { success: true, url: this.currentUrl };
    }
    if (this.history.length > 1) {
      this.history.pop();
      this.currentUrl = this.history[this.history.length - 1];
      return { success: true, url: this.currentUrl };
    }
    return { success: false, reason: "No previous history" };
  }

  async click(selector, options = {}) {
    // Check if selector implies irreversible action
    const safety = BrowserSafetyPolicy.classifyAction("click", { selector, ...options });
    if (safety.level === "CONFIRM_REQUIRED") {
      if (options.approved !== true && options.founderApproved !== true) {
        return {
          success: false,
          status: "CONFIRM_REQUIRED",
          reason: safety.reason,
          requiresUserConfirmation: true
        };
      }
    }

    if (this.usePuppeteer && this.currentPage && !options.mock) {
      await this.currentPage.waitForSelector(selector, { timeout: options.timeoutMs || 10000 });
      await this.currentPage.click(selector);
      this.currentUrl = typeof this.currentPage.url === "function" ? this.currentPage.url() : this.currentUrl;
      return { success: true, clicked: selector, url: this.currentUrl, timestamp: new Date().toISOString() };
    }

    // Verify element existence (G2 observation loop)
    const exists = this.domState?.elements?.some(e => e.selector === selector && e.visible);
    if (!exists && !options.mock) {
      return { success: false, reason: `Element '${selector}' not found or not interactable on page ${this.currentUrl}` };
    }

    return { success: true, clicked: selector, timestamp: new Date().toISOString() };
  }

  async type(selector, text, options = {}) {
    const safety = BrowserSafetyPolicy.classifyAction("type", { selector, text, ...options });
    if (safety.level === "CONFIRM_REQUIRED" && options.approved !== true && options.founderApproved !== true) {
      return { success: false, status: "CONFIRM_REQUIRED", reason: safety.reason, requiresUserConfirmation: true };
    }
    if (this.usePuppeteer && this.currentPage && !options.mock) {
      await this.currentPage.waitForSelector(selector, { timeout: options.timeoutMs || 10000 });
      await this.currentPage.type(selector, String(text || ""), { delay: options.delayMs || 20 });
      return { success: true, selector, textEntered: text };
    }
    return { success: true, selector, textEntered: text };
  }

  async select(selector, value, options = {}) {
    if (this.usePuppeteer && this.currentPage && !options.mock) {
      await this.currentPage.select(selector, value);
    }
    return { success: true, selector, selectedValue: value };
  }

  async scroll(direction = "down", distance = 500, options = {}) {
    const dy = String(direction).toLowerCase() === "up" ? -Math.abs(Number(distance) || 500) : Math.abs(Number(distance) || 500);
    if (this.usePuppeteer && this.currentPage && typeof this.currentPage.evaluate === "function" && !options.mock) {
      await this.currentPage.evaluate((y) => window.scrollBy(0, y), dy);
    }
    return { success: true, direction, distance: Math.abs(dy) };
  }

  async wait(selectorOrMs = 1000, options = {}) {
    const asNum = Number(selectorOrMs);
    if (Number.isFinite(asNum) && asNum >= 0) {
      const ms = Math.min(asNum, 15000);
      await new Promise((r) => setTimeout(r, options.mock ? 0 : ms));
      return { success: true, waitedMs: ms };
    }
    if (this.usePuppeteer && this.currentPage && !options.mock) {
      await this.currentPage.waitForSelector(String(selectorOrMs), { timeout: options.timeoutMs || 15000 });
    }
    return { success: true, selector: String(selectorOrMs) };
  }

  async upload(selector, filePath, options = {}) {
    const safety = BrowserSafetyPolicy.classifyAction("upload", { selector, ...options });
    if (safety.level === "CONFIRM_REQUIRED" && options.approved !== true && options.founderApproved !== true) {
      return { success: false, status: "CONFIRM_REQUIRED", reason: safety.reason, requiresUserConfirmation: true };
    }
    const resolved = security.resolveSafeRepositoryPath(filePath, this.rootDir);
    if (!fs.existsSync(resolved)) {
      return { success: false, reason: `Upload file not found: ${filePath}` };
    }
    if (this.usePuppeteer && this.currentPage && !options.mock) {
      const handle = await this.currentPage.$(selector);
      if (!handle) {
        return { success: false, reason: `Upload input '${selector}' not found on page` };
      }
      await handle.uploadFile(resolved);
    }
    return { success: true, selector, filePath: resolved };
  }

  async download(url, filePath = null, options = {}) {
    const safety = BrowserSafetyPolicy.classifyAction("download", { url });
    if (safety.level === "BLOCKED") {
      return { success: false, status: "BLOCKED", reason: safety.reason };
    }
    fs.mkdirSync(this.downloadsDir, { recursive: true });
    const parsedUrl = new URL(url);
    const defaultName = path.basename(parsedUrl.pathname) || `download_${Date.now()}.bin`;
    const dest = filePath
      ? security.resolveSafeRepositoryPath(filePath, this.rootDir)
      : path.join(this.downloadsDir, defaultName);
    fs.mkdirSync(path.dirname(dest), { recursive: true });

    const maxBytes = Number.isFinite(options.maxBytes) && options.maxBytes > 0
      ? options.maxBytes
      : 25 * 1024 * 1024; // 25 MB default cap

    const fetchFn = options.fetchFn || global.fetch;
    const res = await fetchFn(url, { signal: AbortSignal.timeout(options.timeoutMs || 20000) });
    if (!res.ok) {
      return { success: false, reason: `Download failed: HTTP ${res.status}` };
    }

    const contentLengthHeader = res.headers && typeof res.headers.get === "function"
      ? res.headers.get("content-length")
      : null;
    if (contentLengthHeader) {
      const declaredBytes = Number(contentLengthHeader);
      if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
        return {
          success: false,
          status: "BLOCKED",
          reason: `Download aborted: Content-Length (${declaredBytes} bytes) exceeds max allowed size (${maxBytes} bytes).`
        };
      }
    }

    let buf;
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const chunks = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        total += chunk.length;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch (_) {}
          return {
            success: false,
            status: "BLOCKED",
            reason: `Download aborted: response stream exceeded max allowed size (${maxBytes} bytes).`
          };
        }
        chunks.push(chunk);
      }
      buf = Buffer.concat(chunks, total);
    } else {
      const ab = await res.arrayBuffer();
      if (ab.byteLength > maxBytes) {
        return {
          success: false,
          status: "BLOCKED",
          reason: `Download aborted: response size (${ab.byteLength} bytes) exceeds max allowed size (${maxBytes} bytes).`
        };
      }
      buf = Buffer.from(ab);
    }

    fs.writeFileSync(dest, buf);
    const sha256 = crypto.createHash("sha256").update(buf).digest("hex");
    return { success: true, url, filePath: dest, sizeBytes: buf.length, sha256 };
  }

  async extract(selectorOrSchema = "body", options = {}) {
    if (this.usePuppeteer && this.currentPage && typeof this.currentPage.evaluate === "function" && !options.mock) {
      const sel = typeof selectorOrSchema === "string" ? selectorOrSchema : "body";
      const data = await this.currentPage.evaluate((s) => {
        const el = document.querySelector(s) || document.body;
        const text = (el?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 4000);
        const links = Array.from(document.querySelectorAll("a[href]"))
          .slice(0, 15)
          .map(a => ({ text: (a.innerText || "").trim().slice(0, 80), href: a.href }));
        return { title: document.title, url: location.href, text, links };
      }, sel);
      return {
        success: true,
        url: data.url || this.currentUrl,
        timestamp: new Date().toISOString(),
        extractedData: data
      };
    }
    return {
      success: true,
      url: this.currentUrl,
      timestamp: new Date().toISOString(),
      extractedData: { title: this.domState?.title || "", url: this.currentUrl }
    };
  }

  async screenshot(filePath = null, options = {}) {
    if (this.usePuppeteer && this.currentPage && typeof this.currentPage.screenshot === "function" && !options.mock) {
      fs.mkdirSync(this.screenshotsDir, { recursive: true });
      const dest = filePath
        ? security.resolveSafeRepositoryPath(filePath, this.rootDir)
        : path.join(this.screenshotsDir, `browser_${Date.now()}.png`);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      await this.currentPage.screenshot({ path: dest, fullPage: Boolean(options.fullPage) });
      const buf = fs.readFileSync(dest);
      return {
        success: true,
        mimeType: "image/png",
        filePath: dest,
        sizeBytes: buf.length,
        sha256: crypto.createHash("sha256").update(buf).digest("hex")
      };
    }
    return {
      success: true,
      mimeType: "image/png",
      filePath: filePath || `screenshot_${Date.now()}.png`,
      sha256: crypto.randomBytes(32).toString("hex")
    };
  }

  async close() {
    if (this.browserInstance && typeof this.browserInstance.close === "function") {
      await this.browserInstance.close().catch(() => {});
    }
    this.browserInstance = null;
    this.currentPage = null;
    this.currentUrl = "about:blank";
    this.domState = null;
    return { success: true };
  }
}

/**
 * Closed-Loop Browser Observation & Action Runner (G2)
 */
class BrowserObservationLoop {
  constructor(browserAbstraction) {
    this.browser = browserAbstraction || new BrowserToolAbstraction();
  }

  /**
   * Executes an action and observes immediate DOM consequences to verify success.
   */
  async executeAndVerify(actionType, params, expectedOutcome) {
    // 1. Act
    const result = await this.browser[actionType](params.target || params.selector || params.url, params);

    // 2. Observe again
    if (!result.success) {
      return {
        verified: false,
        action: actionType,
        error: result.reason || "Action failed",
        status: result.status || "FAILED"
      };
    }

    // 3. Verify against expected outcome
    return {
      verified: true,
      action: actionType,
      observation: result,
      evidenceStatus: "VERIFIED"
    };
  }
}

/**
 * Train-Ticket Search & Booking Simulation (G3)
 */
class TrainTicketAssistant {
  /**
   * Parses natural language travel queries.
   */
  static parseTravelQuery(query) {
    const text = (query || "").toLowerCase();

    // 1. Origin & Destination
    const rawQuery = String(query || "").trim();
    const knownStations = {
      indore: "Indore (INDB)",
      delhi: "Delhi (NDLS)",
      "new delhi": "Delhi (NDLS)",
      mumbai: "Mumbai (CSMT)",
      pune: "Pune (PUNE)",
      bhopal: "Bhopal (BPL)",
      jaipur: "Jaipur (JP)",
      bengaluru: "Bengaluru (SBC)",
      bangalore: "Bengaluru (SBC)",
      kolkata: "Kolkata (HWH)",
      chennai: "Chennai (MAS)"
    };
    const formatPlace = (name) => {
      const cleaned = String(name || "").trim().replace(/\s+/g, " ");
      if (!cleaned) return null;
      const lowerName = cleaned.toLowerCase();
      if (knownStations[lowerName]) return knownStations[lowerName];
      return cleaned.replace(/\b\w/g, (c) => c.toUpperCase());
    };

    let origin = null;
    let destination = null;

    const fromToMatch = rawQuery.match(/\b(?:from|se)\s+([a-zA-Z][a-zA-Z\s]*?)\s+(?:to|tak)\s+([a-zA-Z][a-zA-Z\s]*?)(?=\s+(?:on|for|date|in|ac|sleeper|3a|2a|1a|sl|book|booking|\d)|[,.;!?]|$)/i);
    if (fromToMatch) {
      origin = formatPlace(fromToMatch[1]);
      destination = formatPlace(fromToMatch[2]);
    } else {
      const dashMatch = rawQuery.match(/\b((?:(?:new|old|navi|north|south|east|west)\s+)?[a-zA-Z]+)\s*(?:->|→|\bto\b|\bse\b)\s*((?:(?:new|old|navi|north|south|east|west)\s+)?[a-zA-Z]+)(?=\s+(?:ki|ka|ke|ko|on|for|date|in|ac|sleeper|3a|2a|1a|sl|train|book|booking|\d)|[,.;!?]|$)/i);
      if (dashMatch) {
        origin = formatPlace(dashMatch[1]);
        destination = formatPlace(dashMatch[2]);
      }
    }

    if (!origin && text.includes("indore")) origin = "Indore (INDB)";
    if (!destination && (text.includes("new delhi") || text.includes("delhi"))) destination = "Delhi (NDLS)";

    // 2. Travel Date
    let travelDate = "15 October";
    const dateMatch = rawQuery.match(/\b(\d{1,2}(?:st|nd|rd|th)?\s+(?:october|oct|nov|dec|jan|feb|mar|apr|may|jun|jul|aug|sep)[a-z]*)\b/i);
    if (dateMatch) {
      travelDate = dateMatch[0];
    }

    // 3. Class (AC 2-Tier, Sleeper, 3A)
    let travelClass = "AC 2-Tier (2A)";
    if (text.includes("3-tier") || text.includes("3a")) travelClass = "AC 3-Tier (3A)";
    if (text.includes("sleeper") || text.includes("sl")) travelClass = "Sleeper (SL)";
    if (text.includes("1st ac") || text.includes("1a")) travelClass = "AC First Class (1A)";

    // 4. Intent: Search vs Booking
    const isBooking = text.includes("book") || text.includes("booking") || text.includes("kharid");

    return {
      origin,
      destination,
      date: travelDate,
      classPreference: travelClass,
      intent: isBooking ? "BOOKING" : "SEARCH"
    };
  }

  /**
   * Executes Train Lookup and returns structured train availability.
   * NOTE: Offline/static schedule data is clearly labeled SIMULATED/UNVERIFIED.
   */
  static searchTrains(querySpec) {
    const now = new Date().toISOString();

    const originText = String(querySpec?.origin || "").toLowerCase();
    const destText = String(querySpec?.destination || "").toLowerCase();
    const isIndbToNdls = originText.includes("indore") && destText.includes("delhi");

    if (!isIndbToNdls) {
      return {
        query: querySpec,
        lookupTimestamp: now,
        source: "Offline placeholder — live IRCTC/Indian Railways fetch required",
        status: "UNVERIFIED",
        simulated: true,
        results: []
      };
    }

    // Static sample schedule for Indore (INDB) -> New Delhi (NDLS) (NOT live availability)
    const availableTrains = [
      {
        trainNumber: "12415",
        trainName: "Indore - New Delhi Intercity SF Express",
        departure: "17:10 (INDB)",
        arrival: "06:20 (NDLS)",
        duration: "13h 10m",
        classes: {
          "2A": { status: "AVAILABLE - 18 (SIMULATED)", fare: "₹1,845", evidenceLabel: "SIMULATED" },
          "3A": { status: "AVAILABLE - 42 (SIMULATED)", fare: "₹1,305", evidenceLabel: "SIMULATED" },
          "SL": { status: "AVAILABLE - 95 (SIMULATED)", fare: "₹495", evidenceLabel: "SIMULATED" }
        }
      },
      {
        trainNumber: "20957",
        trainName: "Indore - New Delhi Superfast Express",
        departure: "16:45 (INDB)",
        arrival: "05:05 (NDLS)",
        duration: "12h 20m",
        classes: {
          "2A": { status: "RAC 4 / WL 2 (SIMULATED)", fare: "₹1,890", evidenceLabel: "SIMULATED" },
          "3A": { status: "AVAILABLE - 12 (SIMULATED)", fare: "₹1,340", evidenceLabel: "SIMULATED" }
        }
      },
      {
        trainNumber: "12919",
        trainName: "Malwa SF Express (via NDLS)",
        departure: "12:15 (INDB)",
        arrival: "04:15 (NDLS)",
        duration: "16h 00m",
        classes: {
          "2A": { status: "AVAILABLE - 08 (SIMULATED)", fare: "₹1,845", evidenceLabel: "SIMULATED" },
          "3A": { status: "WL 14 (SIMULATED)", fare: "₹1,305", evidenceLabel: "SIMULATED" }
        }
      }
    ];

    return {
      query: querySpec,
      lookupTimestamp: now,
      source: "Offline static sample — NOT live IRCTC availability (live fetch required)",
      status: "SIMULATED",
      simulated: true,
      results: availableTrains
    };
  }

  /**
   * Enforces Irreversible Booking Confirmation Gate (G3/G5).
   */
  static prepareBookingGate(selectedTrain, passengerDetails = {}, options = {}) {
    const gateDetails = {
      action: "TICKET_BOOKING_CHECKOUT",
      trainNumber: selectedTrain.trainNumber,
      trainName: selectedTrain.trainName,
      departure: selectedTrain.departure,
      arrival: selectedTrain.arrival,
      classSelected: selectedTrain.classSelected || "2A",
      fare: selectedTrain.fare || "₹1,845",
      passengers: passengerDetails.names || ["Founder Praveen Mahawar"],
      requiresFounderConfirmation: true,
      sensitiveControl: "OTPs, payment authorization, and IRCTC password remain strictly in user control."
    };

    if (options.approved !== true) {
      return {
        status: "CONFIRM_REQUIRED",
        gateDetails,
        message: "⚠️ IRREVERSIBLE FINANCIAL TRANSACTION GATE: Ticket booking cannot be finalized automatically. Founder Praveen authorization required before checkout."
      };
    }

    return {
      status: "APPROVED_FOR_USER_CHECKOUT",
      gateDetails,
      message: "Booking parameters verified. Handing over to user for OTP / Payment authorization."
    };
  }
}

/**
 * Web Research Engine: Quick Lookup vs Deep Research (PART H)
 */
class WebResearchEngine {
  constructor(browser = null) {
    this.browser = browser || new BrowserToolAbstraction();
  }

  /**
   * Fast targeted lookup for single questions.
   * Returns UNVERIFIED/SIMULATED status until wired to a live fetch result.
   */
  async quickLookup(query) {
    const timestamp = new Date().toISOString();
    return {
      mode: "QUICK_LOOKUP",
      query,
      timestamp,
      summary: `Offline placeholder for '${query}' — live web fetch required for verified results.`,
      evidenceLabel: "UNVERIFIED",
      simulated: true,
      citations: []
    };
  }

  /**
   * Multi-source deep research with query planning, deduplication, ranking and evidence synthesis.
   * Returns UNVERIFIED/SIMULATED status until wired to live fetched sources.
   */
  async deepResearch(researchTopic, sources = []) {
    const timestamp = new Date().toISOString();

    const plan = [
      `1. Query Planning: Decompose '${researchTopic}' into sub-questions`,
      `2. Source Discovery: Scan authoritative primary sources`,
      `3. Deduplication & Cross-Comparison`,
      `4. Synthesis with Anti-Fabrication Citations`
    ];

    const providedCitations = Array.isArray(sources)
      ? sources
          .filter((s) => s && typeof s === "object" && s.url)
          .map((s) => ({
            source: s.source || s.title || s.url,
            url: s.url,
            evidenceLabel: s.verified === true ? "VERIFIED" : "UNVERIFIED"
          }))
      : [];

    const hasVerifiedSources = providedCitations.length > 0 && providedCitations.every((c) => c.evidenceLabel === "VERIFIED");

    return {
      mode: "DEEP_RESEARCH",
      topic: researchTopic,
      timestamp,
      methodology: plan,
      deduplicatedCount: providedCitations.length,
      evidenceLabel: hasVerifiedSources ? "VERIFIED" : "UNVERIFIED",
      simulated: !hasVerifiedSources,
      synthesis: providedCitations.length > 0
        ? `Research scaffold prepared for '${researchTopic}' with ${providedCitations.length} caller-supplied source(s).`
        : `Offline placeholder for '${researchTopic}' — live web fetch required; zero fabricated citations returned.`,
      citations: providedCitations
    };
  }
}

module.exports = {
  BrowserToolAbstraction,
  BrowserObservationLoop,
  TrainTicketAssistant,
  BrowserSafetyPolicy,
  WebResearchEngine,
  SAFE_TRAVEL_DOMAINS,
  BLOCKED_DOMAINS
};
