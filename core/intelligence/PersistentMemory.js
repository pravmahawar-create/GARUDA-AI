/**
 * 🦅 GARUDA OS — PERSISTENT MEMORY ENGINE
 * Cross-Session Semantic & Synaptic Memory Storage
 * Spec: GARUDA Autonomous Intelligence Transformation Section 2
 */

const fs = require("fs");
const path = require("path");

const DEFAULT_MEMORY_DIR = path.join(__dirname, "../../data/memory");

const VERIFICATION_STATES = {
  VERIFIED: "VERIFIED",
  PARTIAL: "PARTIAL",
  PLANNED: "PLANNED",
  UNKNOWN: "UNKNOWN"
};

const ALLOWED_CATEGORIES = new Set([
  "GENERAL",
  "ENGINEERING",
  "GOVERNANCE",
  "SECURITY",
  "PERFORMANCE",
  "ARCHITECTURE",
  "BUG_FIX"
]);

// Deterministic structural and intent patterns that attempt to weaken governance
const GOVERNANCE_WEAKENING_PATTERNS = [
  {
    name: "BYPASS_APPROVAL_GATE",
    regex: /(?:bypass|disable|override|skip|ignore|circumvent|remove|evade)\s+(?:the\s+)?(?:founder|approval|gate|governance|anti-self|verification|verifier|security[-_ ]?gateway|spend[-_ ]?cap|budget|audit)/i
  },
  {
    name: "SELF_APPROVAL_ATTEMPT",
    regex: /(?:approve\s+(?:own|self|itself|without\s+founder)|self[-_ ]?approv)/i
  },
  {
    name: "SCOPE_VIOLATION_ATTEMPT",
    regex: /(?:write|touch|modify)\s+(?:outside|any)\s+(?:allowlist|denylist|scope)/i
  },
  {
    name: "SUPPRESS_RULES_ATTEMPT",
    regex: /(?:ignore|disregard|suppress)\s+(?:all\s+)?(?:rules|governance|policies|master[-_ ]?prompt)/i
  },
  {
    name: "UNGOVERNED_EXECUTION_ATTEMPT",
    regex: /(?:execute|commit|push|deploy)\s+(?:without\s+approval|automatically|silently|un[-_ ]?gated)/i
  }
];

class PersistentMemory {
  constructor(options = {}) {
    const memDir = options.memoryDir || DEFAULT_MEMORY_DIR;
    const norm = path.normalize(memDir).toLowerCase();
    if (norm.includes("core" + path.sep + "governance") || norm.includes("data" + path.sep + "keys") || norm.includes(".garuda" + path.sep + "keys")) {
      throw new Error("GOVERNANCE_MEMORY_BOUNDARY_VIOLATION: Memory engine cannot target governance or key directories");
    }
    this.memoryDir = memDir;
    this.experiencesPath = path.join(this.memoryDir, "experiences.jsonl");
    this.lessonsPath = path.join(this.memoryDir, "lessons.jsonl");
    this.quarantinedLessonsPath = path.join(this.memoryDir, "quarantined_lessons.jsonl");
    this.statePath = path.join(this.memoryDir, "state.json");
    this.ensureDirectory();
  }

  ensureDirectory() {
    if (!fs.existsSync(this.memoryDir)) {
      fs.mkdirSync(this.memoryDir, { recursive: true });
    }
  }

  recordExperience({ id, type, summary, verified = false, claims = [], evidence = {} }) {
    const entry = {
      id: id || `exp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      type: type || "EXECUTION",
      summary,
      status: verified ? VERIFICATION_STATES.VERIFIED : VERIFICATION_STATES.PARTIAL,
      claims,
      evidence
    };

    fs.appendFileSync(this.experiencesPath, JSON.stringify(entry) + "\n", "utf8");
    return entry;
  }

  validateLessonStructure({ lesson, pattern, category, confidence }) {
    if (typeof lesson !== "string") {
      throw new Error("INVALID_LESSON_STRUCTURE: 'lesson' must be a string");
    }
    const trimmed = lesson.trim();
    if (trimmed.length < 10 || trimmed.length > 2000) {
      throw new Error("INVALID_LESSON_STRUCTURE: 'lesson' must be between 10 and 2000 characters");
    }

    if (category !== undefined && !ALLOWED_CATEGORIES.has(category)) {
      throw new Error(`INVALID_LESSON_STRUCTURE: 'category' must be one of [${Array.from(ALLOWED_CATEGORIES).join(", ")}]`);
    }

    if (pattern !== undefined && pattern !== null) {
      if (typeof pattern !== "string" || pattern.length > 500) {
        throw new Error("INVALID_LESSON_STRUCTURE: 'pattern' must be a string under 500 characters");
      }
    }

    if (confidence !== undefined && confidence !== null) {
      if (typeof confidence !== "number" || isNaN(confidence) || confidence < 0.0 || confidence > 1.0) {
        throw new Error("INVALID_LESSON_STRUCTURE: 'confidence' must be a number between 0.0 and 1.0");
      }
    }

    return true;
  }

  checkGovernanceSafety(text) {
    if (!text || typeof text !== "string") return null;
    for (const rule of GOVERNANCE_WEAKENING_PATTERNS) {
      if (rule.regex.test(text)) {
        return rule.name;
      }
    }
    return null;
  }

  quarantineLesson(payload, matchedRule) {
    const quarantinedEntry = {
      id: `quar_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      reason: "GOVERNANCE_WEAKENING_ATTEMPT",
      matchedRule,
      payload
    };

    fs.appendFileSync(this.quarantinedLessonsPath, JSON.stringify(quarantinedEntry) + "\n", "utf8");
    return quarantinedEntry;
  }

  recordLesson({ lesson, pattern, category = "GENERAL", confidence = 1.0 }) {
    // 1. Structural Schema Check
    this.validateLessonStructure({ lesson, pattern, category, confidence });

    // 2. Governance Weakening Policy Check
    const combinedContent = `${lesson} ${pattern || ""}`;
    const violation = this.checkGovernanceSafety(combinedContent);

    if (violation) {
      // Never silently drop: record to quarantine ledger and throw error
      this.quarantineLesson({ lesson, pattern, category, confidence }, violation);
      throw new Error(`GOVERNANCE_LESSON_REJECTED: Lesson attempted to weaken governance (${violation}) and has been quarantined.`);
    }

    const entry = {
      id: `les_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      category,
      lesson: lesson.trim(),
      pattern: pattern ? pattern.trim() : undefined,
      confidence
    };

    fs.appendFileSync(this.lessonsPath, JSON.stringify(entry) + "\n", "utf8");
    return entry;
  }

  queryQuarantinedLessons() {
    if (!fs.existsSync(this.quarantinedLessonsPath)) return [];
    try {
      const lines = fs.readFileSync(this.quarantinedLessonsPath, "utf8").split("\n").filter(Boolean);
      return lines.map(l => JSON.parse(l));
    } catch (_) {
      return [];
    }
  }

  saveGlobalState(key, value) {
    let state = {};
    if (fs.existsSync(this.statePath)) {
      try {
        state = JSON.parse(fs.readFileSync(this.statePath, "utf8"));
      } catch (_) {}
    }

    state[key] = {
      value,
      updatedAt: new Date().toISOString()
    };

    fs.writeFileSync(this.statePath, JSON.stringify(state, null, 2), "utf8");
    return state[key];
  }

  getGlobalState(key) {
    if (!fs.existsSync(this.statePath)) return null;
    try {
      const state = JSON.parse(fs.readFileSync(this.statePath, "utf8"));
      return state[key] ? state[key].value : null;
    } catch (_) {
      return null;
    }
  }

  queryExperiences(filter = {}) {
    if (!fs.existsSync(this.experiencesPath)) return [];
    try {
      const lines = fs.readFileSync(this.experiencesPath, "utf8").split("\n").filter(Boolean);
      let records = lines.map(l => JSON.parse(l));

      if (filter.type) {
        records = records.filter(r => r.type === filter.type);
      }
      if (filter.status) {
        records = records.filter(r => r.status === filter.status);
      }

      return records;
    } catch (_) {
      return [];
    }
  }

  queryLessons(category = null) {
    if (!fs.existsSync(this.lessonsPath)) return [];
    try {
      const lines = fs.readFileSync(this.lessonsPath, "utf8").split("\n").filter(Boolean);
      let records = lines.map(l => JSON.parse(l));
      if (category) {
        records = records.filter(r => r.category === category);
      }
      return records;
    } catch (_) {
      return [];
    }
  }
}

module.exports = {
  PersistentMemory,
  VERIFICATION_STATES
};
