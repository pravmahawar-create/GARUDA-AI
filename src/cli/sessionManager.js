/**
 * 🦅 GARUDA CLI — SESSION PERSISTENCE & RESUME ENGINE
 * 
 * Manages atomic disk persistence of agent sessions, historical context,
 * changed file hashes, tool execution logs, and seamless resumption via --resume.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DEFAULT_SESSIONS_DIR = path.resolve(__dirname, "..", "..", ".garuda", "sessions");

let _lastTimestampMs = 0;
function nextMonotonicMs() {
  const now = Date.now();
  if (now <= _lastTimestampMs) {
    _lastTimestampMs += 1;
  } else {
    _lastTimestampMs = now;
  }
  return _lastTimestampMs;
}

class SessionManager {
  constructor(sessionsDir = process.env.GARUDA_SESSIONS_DIR || DEFAULT_SESSIONS_DIR) {
    this.sessionsDir = path.resolve(sessionsDir);
    this._ensureDir();
  }

  _ensureDir() {
    try {
      if (!fs.existsSync(this.sessionsDir)) {
        fs.mkdirSync(this.sessionsDir, { recursive: true });
      }
    } catch (_) {}
  }

  _redact(value) {
    const secretKeyRegex = /(?:^key$|[_-]key$|(?:api|access|private|public|secret|auth|client|signing|encryption|master)[-_]?key|secret|token|password|passwd|credential|authorization|auth[-_]?header|bearer)/i;
    const embeddedSecretPatterns = [
      /\bAIza[0-9A-Za-z_-]{20,}\b/g,
      /\bsk-[A-Za-z0-9_-]{16,}\b/g,
      /\bgsk_[A-Za-z0-9_-]{16,}\b/g,
      /\bghp_[A-Za-z0-9]{20,}\b/g,
      /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
      /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
      /\bAKIA[0-9A-Z]{16}\b/g,
      /\b(Bearer\s+)[A-Za-z0-9._\-]{16,}\b/gi
    ];

    const redactString = (str) => {
      let out = str;
      for (const re of embeddedSecretPatterns) {
        out = out.replace(re, (match, prefix) => (prefix && /^bearer\s+/i.test(prefix) ? `${prefix}[REDACTED]` : "[REDACTED]"));
      }
      return out;
    };

    return JSON.parse(JSON.stringify(value, (key, val) => {
      if (typeof key === "string" && key.length > 0 && secretKeyRegex.test(key)) {
        return "[REDACTED]";
      }
      if (typeof val === "string") {
        return redactString(val);
      }
      return val;
    }));
  }

  _cleanSessionId(sessionId) {
    return String(sessionId || "").replace(/[^a-zA-Z0-9_\-]/g, "");
  }

  getTranscriptPath(sessionId) {
    const cleanId = this._cleanSessionId(sessionId);
    if (!cleanId) return null;
    return path.join(this.sessionsDir, `${cleanId}.transcript.jsonl`);
  }

  appendTranscript(sessionId, entries) {
    this._ensureDir();
    const transcriptPath = this.getTranscriptPath(sessionId);
    if (!transcriptPath) return false;
    const list = Array.isArray(entries) ? entries : [entries];
    const lines = [];
    for (const entry of list) {
      if (!entry || typeof entry !== "object") continue;
      const record = this._redact({
        timestamp: entry.timestamp || new Date().toISOString(),
        role: entry.role || "user",
        content: entry.content !== undefined ? entry.content : "",
        ...(entry.turnId ? { turnId: entry.turnId } : {}),
        ...(entry.meta ? { meta: entry.meta } : {})
      });
      lines.push(JSON.stringify(record));
    }
    if (lines.length === 0) return false;
    try {
      fs.appendFileSync(transcriptPath, lines.join("\n") + "\n", "utf8");
      return true;
    } catch (_) {
      return false;
    }
  }

  readTranscript(sessionId, options = {}) {
    this._ensureDir();
    const cleanId = this._cleanSessionId(sessionId);
    if (!cleanId) return [];
    const transcriptPath = this.getTranscriptPath(cleanId);
    let entries = [];

    if (transcriptPath && fs.existsSync(transcriptPath)) {
      try {
        const raw = fs.readFileSync(transcriptPath, "utf8");
        const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
        for (const line of lines) {
          try {
            entries.push(JSON.parse(line));
          } catch (_) {
            // Skip corrupted/partial line
          }
        }
      } catch (_) {}
    } else {
      const legacy = this.loadSession(cleanId);
      if (legacy && Array.isArray(legacy.messages)) {
        entries = legacy.messages.map((m) => ({
          timestamp: m.timestamp || legacy.updatedAt || legacy.createdAt,
          role: m.role || "user",
          content: m.content !== undefined ? m.content : ""
        }));
      }
    }

    const tail = Number.isInteger(options.tail) && options.tail > 0 ? options.tail : null;
    if (tail !== null) {
      return entries.slice(-tail);
    }
    const offset = Number.isInteger(options.offset) && options.offset >= 0 ? options.offset : 0;
    const limit = Number.isInteger(options.limit) && options.limit > 0 ? options.limit : entries.length;
    return entries.slice(offset, offset + limit);
  }

  searchSessions(query, options = {}) {
    this._ensureDir();
    const q = String(query || "").trim();
    if (!q) return [];
    const qLower = q.toLowerCase();
    const maxResults = Number.isInteger(options.maxResults) && options.maxResults > 0 ? options.maxResults : 10;
    const maxMatchesPerSession = Number.isInteger(options.maxMatchesPerSession) && options.maxMatchesPerSession > 0 ? options.maxMatchesPerSession : 3;

    const sessions = this.listSessions();
    const results = [];

    for (const s of sessions) {
      const entries = this.readTranscript(s.id);
      const matches = [];
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const text = typeof entry.content === "string" ? entry.content : JSON.stringify(entry.content || "");
        const idx = text.toLowerCase().indexOf(qLower);
        if (idx !== -1) {
          const start = Math.max(0, idx - 60);
          const end = Math.min(text.length, idx + q.length + 100);
          const snippet = (start > 0 ? "..." : "") + text.slice(start, end).replace(/\s+/g, " ").trim() + (end < text.length ? "..." : "");
          matches.push({
            index: i,
            role: entry.role || "user",
            timestamp: entry.timestamp || s.updatedAt,
            snippet
          });
          if (matches.length >= maxMatchesPerSession) break;
        }
      }
      if (matches.length > 0) {
        results.push({
          id: s.id,
          updatedAt: s.updatedAt,
          messageCount: Math.max(s.messageCount || 0, entries.length),
          matchCount: matches.length,
          matches
        });
        if (results.length >= maxResults) break;
      }
    }

    return results;
  }

  createSession(initialData = {}) {
    this._ensureDir();
    const nowMs = nextMonotonicMs();
    const sessionId = `session_${nowMs}_${crypto.randomBytes(4).toString("hex")}`;
    const now = new Date(nowMs).toISOString();

    const session = {
      id: sessionId,
      createdAt: now,
      updatedAt: now,
      status: "active",
      messages: initialData.messages || [],
      changedFiles: initialData.changedFiles || [],
      toolsExecuted: initialData.toolsExecuted || [],
      approvals: initialData.approvals || [],
      metadata: initialData.metadata || {}
    };

    this.saveSession(session);
    if (Array.isArray(session.messages) && session.messages.length > 0) {
      this.appendTranscript(sessionId, session.messages);
    }
    return session;
  }

  saveSession(session) {
    if (!session || !session.id) return false;
    const cleanId = this._cleanSessionId(session.id);
    if (!cleanId) return false;
    this._ensureDir();

    session.id = cleanId;
    session.updatedAt = new Date(nextMonotonicMs()).toISOString();

    // Sanitize any potential secret values before writing to disk
    const sanitized = this._redact(session);

    const targetFile = path.resolve(this.sessionsDir, `${cleanId}.json`);
    const baseDir = path.resolve(this.sessionsDir);
    if (targetFile !== baseDir && !targetFile.startsWith(baseDir + path.sep)) {
      return false;
    }
    const tempFile = path.resolve(this.sessionsDir, `${cleanId}.${Date.now()}.${crypto.randomBytes(3).toString("hex")}.tmp`);

    try {
      // Atomic write: write to temp file then rename
      fs.writeFileSync(tempFile, JSON.stringify(sanitized, null, 2), "utf8");
      fs.renameSync(tempFile, targetFile);
      return true;
    } catch (err) {
      try { if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch (_) {}
      return false;
    }
  }

  loadSession(sessionId) {
    this._ensureDir();
    const cleanId = String(sessionId).replace(/[^a-zA-Z0-9_\-]/g, "");
    const filePath = path.join(this.sessionsDir, `${cleanId}.json`);

    if (!fs.existsSync(filePath)) return null;

    try {
      const content = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(content);
      if (!Array.isArray(parsed.changedFiles)) parsed.changedFiles = [];
      if (!Array.isArray(parsed.toolsExecuted)) parsed.toolsExecuted = [];
      if (!Array.isArray(parsed.messages)) parsed.messages = [];
      return parsed;
    } catch (err) {
      // Corrupted session file recovery
      return null;
    }
  }

  mergeTurnContext(session, { changedFiles = [], toolsExecuted = [] } = {}) {
    if (!session || typeof session !== "object") return session;
    if (!Array.isArray(session.changedFiles)) session.changedFiles = [];
    if (!Array.isArray(session.toolsExecuted)) session.toolsExecuted = [];

    for (const f of changedFiles) {
      if (f && !session.changedFiles.includes(f)) {
        session.changedFiles.push(f);
      }
    }
    for (const t of toolsExecuted) {
      if (t && typeof t === "object") {
        session.toolsExecuted.push({
          tool: String(t.tool || "unknown"),
          target: t.target ? String(t.target) : null,
          ok: Boolean(t.ok),
          timestamp: t.timestamp || new Date().toISOString()
        });
      }
    }
    if (session.toolsExecuted.length > 200) {
      session.toolsExecuted = session.toolsExecuted.slice(-200);
    }
    return session;
  }

  listSessions() {
    this._ensureDir();
    try {
      const files = fs.readdirSync(this.sessionsDir).filter(f => f.endsWith(".json"));
      const sessions = [];

      for (const file of files) {
        try {
          const content = fs.readFileSync(path.join(this.sessionsDir, file), "utf8");
          const parsed = JSON.parse(content);
          sessions.push({
            id: parsed.id,
            createdAt: parsed.createdAt,
            updatedAt: parsed.updatedAt,
            messageCount: parsed.messages?.length || 0,
            changedFilesCount: parsed.changedFiles?.length || 0,
            toolsExecutedCount: parsed.toolsExecuted?.length || 0,
            status: parsed.status || "active"
          });
        } catch (_) {
          // Skip corrupted files
        }
      }

      // Sort newest first with deterministic ID tie-breaker
      return sessions.sort((a, b) => {
        const diff = (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0);
        if (diff !== 0) return diff;
        return String(b.id || "").localeCompare(String(a.id || ""));
      });
    } catch (_) {
      return [];
    }
  }

  getMostRecentSession(options = {}) {
    const includeEmpty = Boolean(options.includeEmpty);
    const excludeId = options.excludeId ? String(options.excludeId) : null;
    const list = this.listSessions();
    if (list.length === 0) return null;
    for (const item of list) {
      if (excludeId && item.id === excludeId) continue;
      if (!includeEmpty && (item.messageCount || 0) === 0) continue;
      const loaded = this.loadSession(item.id);
      if (loaded) return loaded;
    }
    return null;
  }
}

module.exports = {
  SessionManager,
  DEFAULT_SESSIONS_DIR
};
