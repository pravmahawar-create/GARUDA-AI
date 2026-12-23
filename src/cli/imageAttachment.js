/**
 * 🦅 GARUDA CLI — SAFE HUMAN-INITIATED IMAGE ATTACHMENT & STAGING MODULE
 *
 * Keeps Sovereign Shield (repository confinement) 100% intact for all LLM tools
 * while letting Founder Praveen seamlessly send images from anywhere on disk
 * (Desktop, Downloads, Pictures, drag-and-drop paths, or Windows clipboard).
 *
 * Flow:
 * 1. User explicitly invokes `/image <path|clip> [question]` OR drops/pastes an
 *    image path into the CLI prompt.
 * 2. This module validates extension, file size, and binary raster magic bytes
 *    (PNG, JPEG, WEBP, GIF, BMP).
 * 3. External images are copied into `<rootDir>/.garuda/images/` (gitignored).
 * 4. The agent's `read_image` tool reads ONLY the staged repo-relative path via
 *    `security.resolveSafeRepositoryPath(...)` — zero boundary bypass!
 */

const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");
const { fileURLToPath } = require("url");
const { execFileSync } = require("child_process");

const SUPPORTED_IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"]);
const MAX_IMAGE_BYTES = 20 * 1024 * 1024; // 20 MB
const STAGE_SUBDIR = path.join(".garuda", "images");
const DEFAULT_QUESTION = "Analyze this image in detail, including all visible text, UI elements, and any errors.";

const MIME_BY_EXT = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp"
};

let _sharedMagicValidator = null;
function getSharedMagicValidator() {
  if (_sharedMagicValidator !== null) return _sharedMagicValidator;
  try {
    const mod = require(path.join(__dirname, "..", "services", "imageGenerationRouter"));
    _sharedMagicValidator = typeof mod.validateImageMagicBytes === "function" ? mod.validateImageMagicBytes : false;
  } catch (_) {
    _sharedMagicValidator = false;
  }
  return _sharedMagicValidator;
}

function normalizeForCompare(p) {
  const resolved = path.resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isInsideRoot(targetPath, rootDir) {
  const normRoot = normalizeForCompare(rootDir);
  const normTarget = normalizeForCompare(targetPath);
  const prefix = normRoot.endsWith(path.sep) ? normRoot : normRoot + path.sep;
  return normTarget === normRoot || normTarget.startsWith(prefix);
}

function stripSurroundingQuotes(raw) {
  const s = String(raw || "").trim();
  if (s.length >= 2) {
    const first = s[0];
    const last = s[s.length - 1];
    const pairs = [
      ['"', '"'],
      ["'", "'"],
      ["\u201c", "\u201d"], // “...”
      ["\u2018", "\u2019"]  // ‘...’
    ];
    for (const [open, close] of pairs) {
      if (first === open && last === close) {
        return s.slice(1, -1).trim();
      }
    }
  }
  return s;
}

function normalizeFileUri(p) {
  if (typeof p !== "string") return "";
  const trimmed = p.trim();
  if (/^file:\/\//i.test(trimmed)) {
    try {
      return fileURLToPath(trimmed);
    } catch (_) {
      return trimmed;
    }
  }
  return trimmed;
}

function expandHomePath(p) {
  if (typeof p !== "string") return "";
  if (p === "~") return os.homedir();
  if (p.startsWith("~/") || p.startsWith("~\\")) {
    return path.join(os.homedir(), p.slice(2));
  }
  return p;
}

function isWindowsReservedName(filePath) {
  if (process.platform !== "win32") return false;
  const base = path.basename(filePath).split(".")[0].toUpperCase();
  const reserved = new Set([
    "CON", "PRN", "AUX", "NUL",
    "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
    "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"
  ]);
  return reserved.has(base);
}

function isImageExtension(filePath) {
  if (!filePath || typeof filePath !== "string") return false;
  const ext = path.extname(filePath.trim()).toLowerCase();
  return SUPPORTED_IMAGE_EXTS.has(ext);
}

function sanitizeBaseName(name) {
  const cleaned = String(name || "image")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return cleaned || "image";
}

/**
 * Verifies real binary raster image magic bytes (PNG, JPEG, WEBP, GIF, BMP).
 * Strictly rejects JSON/HTML/text/XML/SVG/EXE payloads masquerading as raster images.
 */
function validateRasterImageBuffer(buf, ext = "") {
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    return { ok: false, reason: "Image file is empty (0 bytes)." };
  }

  // Check BMP explicitly (not always in shared validator)
  const isBmp = buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d;
  if (ext === ".bmp") {
    if (isBmp) return { ok: true, format: "bmp" };
    return { ok: false, reason: "File does not have valid BMP magic bytes." };
  }

  const sharedValidator = getSharedMagicValidator();
  if (sharedValidator) {
    const mime = MIME_BY_EXT[ext] || "";
    const res = sharedValidator(buf, mime);
    if (res && res.ok) {
      // Do not allow SVG/XML payloads disguised under raster extensions
      const head = buf.slice(0, Math.min(buf.length, 512)).toString("utf8");
      if (/<svg[\s>]/i.test(head) || /^\s*<\?xml/i.test(head)) {
        return { ok: false, reason: "SVG/XML payload is not allowed as a raster image attachment." };
      }
      return { ok: true, format: res.detectedFormat || ext.slice(1) };
    }
    if (isBmp && !ext) return { ok: true, format: "bmp" };
    return { ok: false, reason: res?.reason || "Invalid image magic bytes." };
  }

  const isPng = buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a;
  const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp = buf.length >= 12 &&
    buf.slice(0, 4).toString("ascii") === "RIFF" &&
    buf.slice(8, 12).toString("ascii") === "WEBP";
  const hdr6 = buf.slice(0, 6).toString("ascii");
  const isGif = hdr6 === "GIF87a" || hdr6 === "GIF89a";

  if (isPng) return { ok: true, format: "png" };
  if (isJpeg) return { ok: true, format: "jpeg" };
  if (isWebp) return { ok: true, format: "webp" };
  if (isGif) return { ok: true, format: "gif" };
  if (isBmp) return { ok: true, format: "bmp" };

  return { ok: false, reason: "File header does not match any supported raster image format (PNG, JPG, WEBP, GIF, BMP)." };
}

/**
 * Validates and stages a user-provided image file into `<rootDir>/.garuda/images/`.
 * If the image is already inside `rootDir`, reuses it directly without duplicating.
 */
function stageImageFile(rawPath, options = {}) {
  const rootDir = path.resolve(options.rootDir || path.resolve(__dirname, "..", ".."));
  const maxBytes = typeof options.maxBytes === "number" ? options.maxBytes : MAX_IMAGE_BYTES;

  if (!rawPath || typeof rawPath !== "string") {
    return { ok: false, error: "Image path must be a non-empty string." };
  }
  if (rawPath.includes("\0")) {
    return { ok: false, error: "Null byte injection detected in image path." };
  }

  let cleaned = stripSurroundingQuotes(rawPath);
  if (!cleaned) {
    return { ok: false, error: "Image path is empty." };
  }
  cleaned = normalizeFileUri(cleaned);
  cleaned = expandHomePath(cleaned);

  if (isWindowsReservedName(cleaned)) {
    return { ok: false, error: "Windows reserved device name is not allowed as an image path." };
  }

  const resolved = path.isAbsolute(cleaned) ? path.resolve(cleaned) : path.resolve(rootDir, cleaned);
  const ext = path.extname(resolved).toLowerCase();

  if (!SUPPORTED_IMAGE_EXTS.has(ext)) {
    return {
      ok: false,
      error: `Unsupported image extension '${ext || "(none)"}'. Supported: ${Array.from(SUPPORTED_IMAGE_EXTS).join(", ")}`
    };
  }

  if (!fs.existsSync(resolved)) {
    return { ok: false, error: `Image file not found: ${resolved}` };
  }

  let stat;
  try {
    stat = fs.statSync(resolved);
  } catch (err) {
    return { ok: false, error: `Cannot inspect image file: ${err.message}` };
  }

  if (!stat.isFile()) {
    return { ok: false, error: `Path is not a regular file: ${resolved}` };
  }

  if (stat.size === 0) {
    return { ok: false, error: `Image file is empty (0 bytes): ${resolved}` };
  }

  if (stat.size > maxBytes) {
    const mb = (stat.size / (1024 * 1024)).toFixed(1);
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(0);
    return { ok: false, error: `Image file is too large (${mb} MB). Maximum allowed size is ${limitMb} MB.` };
  }

  let buf;
  try {
    buf = fs.readFileSync(resolved);
  } catch (err) {
    return { ok: false, error: `Cannot read image file: ${err.message}` };
  }

  const magic = validateRasterImageBuffer(buf, ext);
  if (!magic.ok) {
    return { ok: false, error: `Invalid image file (magic-byte check failed): ${magic.reason}` };
  }

  const mimeType = MIME_BY_EXT[ext] || "image/png";

  // If already inside repository root, verify realpath is also inside root before reusing
  if (isInsideRoot(resolved, rootDir)) {
    let safeToReuse = true;
    try {
      const real = fs.realpathSync(resolved);
      if (!isInsideRoot(real, rootDir)) safeToReuse = false;
    } catch (_) {
      safeToReuse = false;
    }
    if (safeToReuse) {
      const relativePath = path.relative(rootDir, resolved).replace(/\\/g, "/");
      return {
        ok: true,
        stagedPath: resolved,
        relativePath,
        originalPath: resolved,
        reused: true,
        mimeType,
        sizeBytes: stat.size
      };
    }
  }

  // Stage external image safely into <rootDir>/.garuda/images/
  const stageDir = path.join(rootDir, STAGE_SUBDIR);
  try {
    fs.mkdirSync(stageDir, { recursive: true });
  } catch (err) {
    return { ok: false, error: `Cannot create image staging directory (${stageDir}): ${err.message}` };
  }

  const baseName = sanitizeBaseName(path.basename(resolved, ext));
  const stamp = Date.now();
  const rand = crypto.randomBytes(3).toString("hex");
  const fileName = `${stamp}-${rand}-${baseName}${ext}`;
  const stagedPath = path.join(stageDir, fileName);

  try {
    fs.writeFileSync(stagedPath, buf);
  } catch (err) {
    return { ok: false, error: `Failed to stage image into repository: ${err.message}` };
  }

  const relativePath = path.relative(rootDir, stagedPath).replace(/\\/g, "/");
  return {
    ok: true,
    stagedPath,
    relativePath,
    originalPath: resolved,
    reused: false,
    mimeType,
    sizeBytes: buf.length
  };
}

/**
 * Captures an image directly from the Windows Clipboard (e.g. after Win+Shift+S)
 * and stages it into `<rootDir>/.garuda/images/clip-<timestamp>.png`.
 */
function captureClipboardImage(options = {}) {
  if (process.platform !== "win32") {
    return { ok: false, error: "Clipboard image paste is currently supported on Windows. Please pass an image file path instead." };
  }

  const rootDir = path.resolve(options.rootDir || path.resolve(__dirname, "..", ".."));
  const stageDir = path.join(rootDir, STAGE_SUBDIR);
  try {
    fs.mkdirSync(stageDir, { recursive: true });
  } catch (err) {
    return { ok: false, error: `Cannot create image staging directory: ${err.message}` };
  }

  const fileName = `clip-${Date.now()}-${crypto.randomBytes(3).toString("hex")}.png`;
  const stagedPath = path.join(stageDir, fileName);

  const psScript = [
    "Add-Type -AssemblyName System.Windows.Forms;",
    "Add-Type -AssemblyName System.Drawing;",
    "$img = [System.Windows.Forms.Clipboard]::GetImage();",
    "if ($null -ne $img) {",
    "  try { $img.Save($env:GARUDA_CLIP_OUT, [System.Drawing.Imaging.ImageFormat]::Png); Write-Output 'SAVED'; exit 0 }",
    "  finally { $img.Dispose() }",
    "}",
    "if ([System.Windows.Forms.Clipboard]::ContainsFileDropList()) {",
    "  $files = [System.Windows.Forms.Clipboard]::GetFileDropList();",
    "  foreach ($f in $files) { if ($f) { Write-Output ('FILE:' + $f); exit 3 } }",
    "}",
    "Write-Output 'NO_CLIPBOARD_IMAGE'; exit 2"
  ].join(" ");

  try {
    const out = execFileSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-STA", "-Command", psScript],
      {
        env: { ...process.env, GARUDA_CLIP_OUT: stagedPath },
        encoding: "utf8",
        timeout: 10000,
        windowsHide: true
      }
    ).trim();

    const fileLine = out.split(/\r?\n/).find((l) => l.startsWith("FILE:"));
    if (fileLine) {
      const droppedFile = fileLine.slice(5).trim();
      return stageImageFile(droppedFile, { rootDir, maxBytes: options.maxBytes });
    }

    if (out.includes("NO_CLIPBOARD_IMAGE") || !fs.existsSync(stagedPath)) {
      return { ok: false, error: "Clipboard me koi image nahi mili. Pehle Win+Shift+S se screenshot copy karein, Explorer me image Ctrl+C karein, ya '/image <path>' use karein." };
    }

    const buf = fs.readFileSync(stagedPath);
    const magic = validateRasterImageBuffer(buf, ".png");
    if (!magic.ok) {
      try { fs.unlinkSync(stagedPath); } catch (_) {}
      return { ok: false, error: `Clipboard image verification failed: ${magic.reason}` };
    }

    return {
      ok: true,
      stagedPath,
      relativePath: path.relative(rootDir, stagedPath).replace(/\\/g, "/"),
      mimeType: "image/png",
      sizeBytes: buf.length
    };
  } catch (err) {
    try { if (fs.existsSync(stagedPath)) fs.unlinkSync(stagedPath); } catch (_) {}
    const stdoutText = String(err.stdout || "");
    const fileLine = stdoutText.split(/\r?\n/).find((l) => l.startsWith("FILE:"));
    if (err.status === 3 && fileLine) {
      const droppedFile = fileLine.slice(5).trim();
      return stageImageFile(droppedFile, { rootDir, maxBytes: options.maxBytes });
    }
    if (err.status === 2 || stdoutText.includes("NO_CLIPBOARD_IMAGE")) {
      return { ok: false, error: "Clipboard me koi image nahi mili. Pehle Win+Shift+S se screenshot copy karein, Explorer me image Ctrl+C karein, ya '/image <path>' use karein." };
    }
    return { ok: false, error: `Clipboard image capture error: ${err.message}` };
  }
}

/**
 * Parses arguments passed to `/image <arg>` or `/img <arg>`.
 */
function parseImageCommandArg(rawArg) {
  const trimmed = String(rawArg || "").trim();
  if (!trimmed) {
    return { mode: "help" };
  }

  // Clipboard mode: clip | clipboard | paste [optional question]
  const clipMatch = trimmed.match(/^(?:clip|clipboard|paste)(?:\s+([\s\S]+))?$/i);
  if (clipMatch) {
    return {
      mode: "clipboard",
      question: (clipMatch[1] || "").trim() || DEFAULT_QUESTION
    };
  }

  // Quoted path (ASCII or curly/smart quotes): "C:\path with spaces\img.png" [optional question]
  const quotedMatch = trimmed.match(/^(?:"([^"]+)"|'([^']+)'|\u201c([^\u201d]+)\u201d|\u2018([^\u2019]+)\u2019)(?:\s+([\s\S]+))?$/);
  if (quotedMatch) {
    const filePath = (quotedMatch[1] || quotedMatch[2] || quotedMatch[3] || quotedMatch[4] || "").trim();
    return {
      mode: "file",
      filePath: normalizeFileUri(filePath),
      question: (quotedMatch[5] || "").trim() || DEFAULT_QUESTION
    };
  }

  // Unquoted path: first check if the entire string is an existing file (handles spaces cleanly)
  const expandedWhole = expandHomePath(normalizeFileUri(trimmed));
  if (isImageExtension(expandedWhole) && fs.existsSync(expandedWhole)) {
    return {
      mode: "file",
      filePath: normalizeFileUri(trimmed),
      question: DEFAULT_QUESTION
    };
  }

  // Otherwise split after the first supported image extension boundary
  const extBoundary = trimmed.match(/^(.+?\.(?:png|jpg|jpeg|webp|gif|bmp))(?:\s+([\s\S]+))?$/i);
  if (extBoundary) {
    return {
      mode: "file",
      filePath: normalizeFileUri(extBoundary[1].trim()),
      question: (extBoundary[2] || "").trim() || DEFAULT_QUESTION
    };
  }

  // Fallback: first whitespace-separated token as filePath
  const parts = trimmed.split(/\s+/);
  return {
    mode: "file",
    filePath: normalizeFileUri(parts[0]),
    question: parts.slice(1).join(" ").trim() || DEFAULT_QUESTION
  };
}

/**
 * Scans a natural-language user message for dragged/pasted external image paths
 * and stages valid ones safely into `<rootDir>/.garuda/images/` before the agent runs.
 */
function autoStageImagesInMessage(message, options = {}) {
  const input = String(message || "");
  if (!input.trim()) {
    return { text: input, attachments: [], warnings: [] };
  }

  const rootDir = path.resolve(options.rootDir || path.resolve(__dirname, "..", ".."));
  const extPattern = "(?:png|jpg|jpeg|webp|gif|bmp)";

  // Order matters: quoted paths first (ASCII + smart quotes so paths with spaces are captured atomically),
  // then file:// URIs, then unquoted Windows absolute paths, home-relative paths, and POSIX absolute paths.
  // Allow common wrappers around unquoted paths: whitespace, (, [, :, {, start/end of line, punctuation.
  const lead = `(?:^|(?<=[\\s(\\[{:]))`;
  const trail = `(?=\\s|$|[,;!?.)\\]}])`;
  const candidateRegex = new RegExp(
    [
      `"([A-Za-z]:[\\\\/][^"\\r\\n]+?\\.${extPattern})"`,
      `'([A-Za-z]:[\\\\/][^'\\r\\n]+?\\.${extPattern})'`,
      `\\u201c([A-Za-z]:[\\\\/][^\\u201d\\r\\n]+?\\.${extPattern})\\u201d`,
      `\\u2018([A-Za-z]:[\\\\/][^\\u2019\\r\\n]+?\\.${extPattern})\\u2019`,
      `"(~[\\\\/][^"\\r\\n]+?\\.${extPattern})"`,
      `'(~[\\\\/][^'\\r\\n]+?\\.${extPattern})'`,
      `"(\\/[^"\\r\\n]+?\\.${extPattern})"`,
      `'(\\/[^'\\r\\n]+?\\.${extPattern})'`,
      `${lead}(file:\\/\\/[^\\r\\n"'\\u201d\\u2019<>]+?\\.${extPattern})${trail}`,
      `${lead}([A-Za-z]:[\\\\/][^\\r\\n"']*?\\.${extPattern})${trail}`,
      `${lead}(~[\\\\/][^\\s"']+?\\.${extPattern})${trail}`,
      `${lead}(\\/(?:Users|home|tmp|mnt|var)\\/[^\\s"']+?\\.${extPattern})${trail}`
    ].join("|"),
    "gi"
  );

  const attachments = [];
  const warnings = [];
  const stagedByRaw = new Map();

  const rewritten = input.replace(candidateRegex, (fullMatch, ...groups) => {
    const rawPath = groups.slice(0, 12).find(Boolean);
    if (!rawPath) return fullMatch;

    const normalized = normalizeFileUri(rawPath.trim());
    const expanded = expandHomePath(normalized);
    if (!fs.existsSync(expanded)) {
      return fullMatch;
    }

    const resolved = path.resolve(expanded);
    if (isInsideRoot(resolved, rootDir)) {
      return fullMatch;
    }

    const key = normalizeForCompare(resolved);
    if (stagedByRaw.has(key)) {
      return stagedByRaw.get(key).relativePath;
    }

    const staged = stageImageFile(resolved, { rootDir, maxBytes: options.maxBytes });
    if (!staged.ok) {
      warnings.push(`Could not attach '${rawPath}': ${staged.error}`);
      return fullMatch;
    }

    stagedByRaw.set(key, staged);
    attachments.push(staged);
    return staged.relativePath;
  });

  if (attachments.length === 0) {
    return { text: input, attachments: [], warnings };
  }

  const list = attachments.map((a) => a.relativePath).join(", ");
  const note = `\n[ATTACHED IMAGES STAGED SAFELY IN REPOSITORY: ${list} — inspect directly with read_image using these exact relative paths.]`;
  return {
    text: rewritten + note,
    attachments,
    warnings
  };
}

function getImageUsageGuide() {
  return [
    "🖼️  GARUDA Image Attachment & Vision:",
    "  /image <path> [question]   Stage & analyze any local image (Desktop/Downloads/etc.)",
    "  /image clip [question]     Paste screenshot directly from Windows clipboard (Win+Shift+S)",
    "  /img ...                   Short alias for /image",
    "  💡 Tip: Aap seedhe Windows Explorer se image drag-and-drop karke ya path paste karke bhi pooch sakte hain —",
    "     GARUDA use safely .garuda/images/ me stage karke inspect kar lega!"
  ].join("\n");
}

module.exports = {
  SUPPORTED_IMAGE_EXTS,
  MAX_IMAGE_BYTES,
  STAGE_SUBDIR,
  DEFAULT_QUESTION,
  MIME_BY_EXT,
  isImageExtension,
  validateRasterImageBuffer,
  stageImageFile,
  captureClipboardImage,
  parseImageCommandArg,
  autoStageImagesInMessage,
  getImageUsageGuide
};
