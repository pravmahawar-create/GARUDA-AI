/**
 * 🦅 GARUDA OS — MODEL ROUTER
 * Multi-Model Dispatcher with Real Live Adapters, Failover, Cost/Loop Control & Truth-Preserving Fallback
 * Spec: GARUDA Autonomous Intelligence Transformation Section 2 & Section 15 (Credit Conservation)
 */

const fs = require("fs");
const path = require("path");

/**
 * Normalizes provider-specific token usage without ever fabricating or estimating counts.
 */
function normalizeUsage(rawUsage, provider, model) {
  const base = {
    inputTokens: null,
    outputTokens: null,
    totalTokens: null,
    usageAvailable: false,
    provider: String(provider || "unknown"),
    model: String(model || "unknown")
  };
  if (!rawUsage || typeof rawUsage !== "object" || Array.isArray(rawUsage)) {
    return base;
  }

  const pickNum = (...keys) => {
    for (const k of keys) {
      if (rawUsage[k] !== undefined && rawUsage[k] !== null && typeof rawUsage[k] !== "boolean") {
        const n = Number(rawUsage[k]);
        if (Number.isFinite(n) && n >= 0) return n;
      }
    }
    return null;
  };

  const inputTokens = pickNum("promptTokenCount", "prompt_tokens", "input_tokens", "prompt_eval_count");
  const outputTokens = pickNum("candidatesTokenCount", "completion_tokens", "output_tokens", "eval_count");
  let totalTokens = pickNum("totalTokenCount", "total_tokens", "totalTokens");
  if (totalTokens === null && inputTokens !== null && outputTokens !== null) {
    totalTokens = inputTokens + outputTokens;
  }

  if (inputTokens === null && outputTokens === null && totalTokens === null) {
    return base;
  }

  return {
    inputTokens,
    outputTokens,
    totalTokens,
    usageAvailable: true,
    provider: String(provider || "unknown"),
    model: String(model || "unknown")
  };
}

const PROVIDERS = {
  GEMINI: "gemini",
  GROQ: "groq",
  CEREBRAS: "cerebras",
  CLOUDFLARE: "cloudflare",
  NVIDIA: "nvidia",
  OPENROUTER: "openrouter",
  OLLAMA: "ollama",
  CLAUDE: "anthropic",
  OPENAI: "openai",
  LOCAL_INFERENCE: "local_inference"
};

const TASK_COMPLEXITY_ROUTING = {
  ARCHITECTURAL_REASONING: ["gemini", "groq", "nvidia", "openrouter", "anthropic", "openai", "cerebras", "cloudflare", "ollama"],
  CODE_GENERATION: ["gemini", "groq", "nvidia", "openrouter", "anthropic", "openai", "cerebras", "cloudflare", "ollama"],
  FAST_HEURISTICS: ["groq", "gemini", "cloudflare", "openrouter", "cerebras", "nvidia", "ollama", "local_inference"],
  ROUTINE_ROUTING: ["gemini", "cloudflare", "groq", "openrouter", "cerebras", "ollama", "local_inference"]
};

const MODEL_TIERS = {
  gemini: {
    ARCHITECTURAL_REASONING: "gemini-2.5-pro",
    CODE_GENERATION: "gemini-2.5-flash",
    FAST_HEURISTICS: "gemini-3.5-flash-lite",
    ROUTINE_ROUTING: "gemini-3.5-flash-lite"
  },
  groq: {
    ARCHITECTURAL_REASONING: "openai/gpt-oss-120b",
    CODE_GENERATION: "qwen/qwen3.8-27b",
    FAST_HEURISTICS: "openai/gpt-oss-20b",
    ROUTINE_ROUTING: "openai/gpt-oss-20b"
  },
  cerebras: {
    ARCHITECTURAL_REASONING: "gpt-oss-120b",
    CODE_GENERATION: "qwen-3.8-27b",
    FAST_HEURISTICS: "qwen-3.8-27b",
    ROUTINE_ROUTING: "qwen-3.8-27b"
  },
  cloudflare: {
    ARCHITECTURAL_REASONING: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    CODE_GENERATION: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    FAST_HEURISTICS: "@cf/meta/llama-3.1-8b-instruct",
    ROUTINE_ROUTING: "@cf/meta/llama-3.1-8b-instruct"
  },
  nvidia: {
    ARCHITECTURAL_REASONING: "nvidia/nemotron-3-ultra-550b-a55b",
    CODE_GENERATION: "qwen/qwen4-35b-a3b",
    FAST_HEURISTICS: "nvidia/nemotron-3.5-lightning-30b-a3b",
    ROUTINE_ROUTING: "nvidia/nemotron-3.5-lightning-30b-a3b"
  },
  openrouter: {
    ARCHITECTURAL_REASONING: process.env.OPENROUTER_MODEL || "nvidia/nemotron-3-ultra-550b-a55b:free",
    CODE_GENERATION: process.env.OPENROUTER_MODEL || "google/gemma-4-31b-it:free",
    FAST_HEURISTICS: process.env.OPENROUTER_MODEL || "nvidia/nemotron-3.5-lightning:free",
    ROUTINE_ROUTING: process.env.OPENROUTER_MODEL || "openrouter/free"
  },
  ollama: {
    ARCHITECTURAL_REASONING: process.env.OLLAMA_MODEL || process.env.GARUDA_OLLAMA_MODEL || "qwen2.5:32b",
    CODE_GENERATION: process.env.OLLAMA_MODEL || process.env.GARUDA_OLLAMA_MODEL || "qwen2.5-coder:32b",
    FAST_HEURISTICS: process.env.OLLAMA_MODEL || process.env.GARUDA_OLLAMA_MODEL || "qwen2.5-coder:3b",
    ROUTINE_ROUTING: process.env.OLLAMA_MODEL || process.env.GARUDA_OLLAMA_MODEL || "qwen2.5-coder:3b"
  },
  anthropic: {
    ARCHITECTURAL_REASONING: "claude-3-7-sonnet-latest",
    CODE_GENERATION: "claude-3-5-sonnet-latest",
    FAST_HEURISTICS: "claude-3-5-haiku-latest",
    ROUTINE_ROUTING: "claude-3-5-haiku-latest"
  },
  openai: {
    ARCHITECTURAL_REASONING: "gpt-4o",
    CODE_GENERATION: "gpt-4o",
    FAST_HEURISTICS: "gpt-4o-mini",
    ROUTINE_ROUTING: "gpt-4o-mini"
  }
};

const MODEL_FALLBACK_TIERS = {
  gemini: {
    ARCHITECTURAL_REASONING: ["gemini-2.5-pro", "gemini-2.5-flash"],
    CODE_GENERATION: ["gemini-2.5-flash", "gemini-2.5-pro"],
    FAST_HEURISTICS: ["gemini-3.5-flash-lite", "gemini-2.5-flash"],
    ROUTINE_ROUTING: ["gemini-3.5-flash-lite", "gemini-2.5-flash"]
  },
  groq: {
    ARCHITECTURAL_REASONING: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"],
    CODE_GENERATION: ["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"],
    FAST_HEURISTICS: ["openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
    ROUTINE_ROUTING: ["openai/gpt-oss-20b", "qwen/qwen3.8-27b"]
  },
  nvidia: {
    ARCHITECTURAL_REASONING: ["nvidia/nemotron-3-ultra-550b-a55b", "qwen/qwen4-35b-a3b", "nvidia/nemotron-3.5-lightning-30b-a3b"],
    CODE_GENERATION: ["qwen/qwen4-35b-a3b", "nvidia/nemotron-3.5-lightning-30b-a3b", "nvidia/nemotron-3-ultra-550b-a55b"],
    FAST_HEURISTICS: ["nvidia/nemotron-3.5-lightning-30b-a3b", "google/gemma-3-12b-it"],
    ROUTINE_ROUTING: ["nvidia/nemotron-3.5-lightning-30b-a3b", "google/gemma-3-12b-it"]
  },
  openrouter: {
    ARCHITECTURAL_REASONING: ["nvidia/nemotron-3-ultra-550b-a55b:free", "google/gemma-4-31b-it:free", "openrouter/free"],
    CODE_GENERATION: ["google/gemma-4-31b-it:free", "nvidia/nemotron-3-ultra-550b-a55b:free", "openrouter/free"],
    FAST_HEURISTICS: ["nvidia/nemotron-3.5-lightning:free", "google/gemma-4-26b-a4b-it:free", "openrouter/free"],
    ROUTINE_ROUTING: ["openrouter/free", "nvidia/nemotron-3.5-lightning:free", "google/gemma-4-26b-a4b-it:free"]
  },
  cerebras: {
    ARCHITECTURAL_REASONING: ["gpt-oss-120b", "qwen-3.8-27b", "llama-3.3-70b"],
    CODE_GENERATION: ["qwen-3.8-27b", "gpt-oss-120b", "llama-3.3-70b"],
    FAST_HEURISTICS: ["qwen-3.8-27b", "llama3.1-8b"],
    ROUTINE_ROUTING: ["qwen-3.8-27b", "llama3.1-8b"]
  },
  cloudflare: {
    ARCHITECTURAL_REASONING: ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/qwen/qwen2.5-coder-32b-instruct", "@cf/meta/llama-3.1-8b-instruct"],
    CODE_GENERATION: ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/qwen/qwen2.5-coder-32b-instruct", "@cf/meta/llama-3.1-8b-instruct"],
    FAST_HEURISTICS: ["@cf/meta/llama-3.1-8b-instruct", "@cf/meta/llama-3.3-70b-instruct-fp8-fast"],
    ROUTINE_ROUTING: ["@cf/meta/llama-3.1-8b-instruct", "@cf/meta/llama-3.3-70b-instruct-fp8-fast"]
  },
  openai: {
    ARCHITECTURAL_REASONING: ["gpt-4o", "gpt-4.1", "gpt-4o-mini"],
    CODE_GENERATION: ["gpt-4o", "gpt-4.1", "gpt-4o-mini"],
    FAST_HEURISTICS: ["gpt-4o-mini", "gpt-4o"],
    ROUTINE_ROUTING: ["gpt-4o-mini", "gpt-4o"]
  },
  anthropic: {
    ARCHITECTURAL_REASONING: ["claude-3-7-sonnet-latest", "claude-3-5-sonnet-latest", "claude-3-5-haiku-latest"],
    CODE_GENERATION: ["claude-3-5-sonnet-latest", "claude-3-7-sonnet-latest", "claude-3-5-haiku-latest"],
    FAST_HEURISTICS: ["claude-3-5-haiku-latest", "claude-3-5-sonnet-latest"],
    ROUTINE_ROUTING: ["claude-3-5-haiku-latest", "claude-3-5-sonnet-latest"]
  },
  ollama: {
    ARCHITECTURAL_REASONING: ["qwen2.5:32b", "qwen2.5-coder:32b", "qwen2.5:14b", "qwen2.5-coder:14b", "deepseek-r1:32b", "deepseek-r1:14b", "deepseek-r1", "qwen2.5-coder:3b"],
    CODE_GENERATION: ["qwen2.5-coder:32b", "qwen2.5:32b", "qwen2.5-coder:14b", "qwen2.5:14b", "deepseek-r1", "qwen2.5-coder:7b", "qwen2.5-coder:3b"],
    FAST_HEURISTICS: ["qwen2.5-coder:7b", "qwen2.5-coder:3b", "qwen2.5:14b", "qwen2.5:32b"],
    ROUTINE_ROUTING: ["qwen2.5-coder:3b", "qwen2.5-coder:7b", "qwen2.5:14b"]
  }
};

const ENV_KEYS_TO_CHECK = [
  "GEMINI_API_KEY",
  "GROQ_API_KEY",
  "NVIDIA_API_KEY",
  "CEREBRAS_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
  "OPENROUTER_API_KEY"
];

function loadRootEnvIfNeeded() {
  if (process.env.GARUDA_OFFLINE_MODE === "true") return;
  if (ENV_KEYS_TO_CHECK.every((k) => Boolean(process.env[k]))) return;
  const envPath = path.resolve(__dirname, "../../.env");
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const match = line.match(/^\s*(?:export\s+)?([A-Za-z0-9_]+)\s*=\s*(.*)$/);
      if (match && !process.env[match[1]]) {
        process.env[match[1]] = match[2].trim().replace(/^["']|["']$/g, "");
      }
    }
  } catch {
    // Non-fatal: rely on existing process.env
  }
}

class ModelRouter {
  constructor(options = {}) {
    this.offlineMode = Boolean(options.offlineMode || process.env.GARUDA_OFFLINE_MODE === "true");
    if (!this.offlineMode) {
      loadRootEnvIfNeeded();
    }
    this.adapters = new Map();
    this.budgetLimitMonthly = options.budgetLimitMonthly ?? 50; // USD hard cap
    this.currentSpend = 0;
    this.totalTokens = 0;
    this.callCount = 0;
    this.liveCallCount = 0;
    this.fallbackCallCount = 0;
    this.attemptCount = 0;
    this.maxCallsPerSession = options.maxCallsPerSession ?? 200;
    this.maxAttemptsPerSession = options.maxAttemptsPerSession ?? Math.max(this.maxCallsPerSession * 6, 30);
    this.circuitBreakerTtlMs = options.circuitBreakerTtlMs ?? 60000;
    this._customTimeoutMs = options.timeoutMs !== undefined;
    this.timeoutMs = options.timeoutMs ?? 30000;
    this.codingTimeoutMs = options.codingTimeoutMs ?? 90000;
    this.reasoningTimeoutMs = options.reasoningTimeoutMs ?? 120000;
    this.transientMaxRetries = options.transientMaxRetries ?? 2;
    this.transientBaseDelayMs = options.transientBaseDelayMs ?? 250;
    this.strictLive = Boolean(options.strictLive);
    this.verbose = Boolean(options.verbose ?? (process.env.GARUDA_VERBOSE === "true"));
    this.ollamaTagsCacheTtlMs = options.ollamaTagsCacheTtlMs ?? 30000;
    this._ollamaTagsCache = { fetchedAt: 0, models: [], ok: false };
    this.providerFailures = new Map();
    this.providerHealth = new Map();
    this.modelCooldowns = new Map(); // "provider:model" -> unblockTimestampMs
    this.callHistory = [];
    this.initBuiltInAdapters();
  }

  getEffectiveTimeoutMs(taskType, context = {}) {
    if (Number.isFinite(Number(context?.timeoutMs)) && Number(context.timeoutMs) > 0) {
      return Number(context.timeoutMs);
    }
    if (this._customTimeoutMs) return this.timeoutMs;
    if (taskType === "ARCHITECTURAL_REASONING") return this.reasoningTimeoutMs;
    if (taskType === "CODE_GENERATION") return this.codingTimeoutMs;
    return this.timeoutMs;
  }

  getDefaultMaxOutputTokens(taskType, context = {}) {
    if (Number.isFinite(Number(context?.maxOutputTokens)) && Number(context.maxOutputTokens) > 0) {
      return Number(context.maxOutputTokens);
    }
    if (taskType === "ARCHITECTURAL_REASONING" || taskType === "CODE_GENERATION") {
      return 8192;
    }
    return 2048;
  }

  static isTimeoutOrAbortError(err) {
    const msg = String(err?.message || err || "");
    const name = String(err?.name || "");
    const code = String(err?.code || "");
    if (code === "ETIMEDOUT" || code === "ABORT_ERR") return true;
    return /AbortError|TimeoutError|timed out|timeout|UND_ERR_CONNECT_TIMEOUT/i.test(`${name} ${msg}`);
  }

  static isUserAbortError(err, externalSignal = null) {
    if (externalSignal && externalSignal.aborted) return true;
    const name = String(err?.name || "");
    const code = String(err?.code || "");
    return name === "AbortError" && code !== "TIMEOUT" && Boolean(err?.isUserAbort);
  }

  static createRequestSignal(timeoutMs, externalSignal = null) {
    const timeoutSignal = AbortSignal.timeout(timeoutMs);
    if (!externalSignal) {
      return { signal: timeoutSignal, cleanup: () => {} };
    }
    if (typeof AbortSignal.any === "function") {
      return { signal: AbortSignal.any([timeoutSignal, externalSignal]), cleanup: () => {} };
    }
    const controller = new AbortController();
    const onTimeout = () => controller.abort(timeoutSignal.reason || Object.assign(new Error("Request timed out"), { name: "TimeoutError" }));
    const onExternal = () => controller.abort(externalSignal.reason || Object.assign(new Error("Aborted by caller"), { name: "AbortError", isUserAbort: true }));
    if (externalSignal.aborted) {
      onExternal();
      return { signal: controller.signal, cleanup: () => {} };
    }
    timeoutSignal.addEventListener("abort", onTimeout, { once: true });
    externalSignal.addEventListener("abort", onExternal, { once: true });
    return {
      signal: controller.signal,
      cleanup: () => {
        timeoutSignal.removeEventListener("abort", onTimeout);
        externalSignal.removeEventListener("abort", onExternal);
      }
    };
  }

  static isTransientError(err) {
    const msg = String(err?.message || err || "");
    const name = String(err?.name || "");
    if (/_HTTP_(400|401|402|403|404|410|429)/i.test(msg)) return false;
    // Never retry AbortError / TimeoutError — fail over immediately to avoid hang amplification
    if (ModelRouter.isTimeoutOrAbortError(err)) return false;
    return (
      /_HTTP_(502|503|504)/i.test(msg) ||
      /\b(502|503|504)\b/.test(msg) ||
      /ECONNRESET|ECONNREFUSED|EAI_AGAIN|fetch failed|network/i.test(`${name} ${msg}`)
    );
  }

  static _extractRateLimitHeaders(res) {
    const headers = res?.headers;
    if (!headers) return null;
    const readHeader = (k) => {
      if (typeof headers.get === "function") return headers.get(k);
      return headers[k] ?? headers[k.toLowerCase()] ?? null;
    };
    const keys = [
      "x-ratelimit-limit-requests",
      "x-ratelimit-remaining-requests",
      "x-ratelimit-reset-requests",
      "x-ratelimit-limit-tokens",
      "x-ratelimit-remaining-tokens",
      "x-ratelimit-reset-tokens",
      "anthropic-ratelimit-requests-remaining",
      "anthropic-ratelimit-tokens-remaining",
      "retry-after"
    ];
    const out = {};
    let found = false;
    for (const k of keys) {
      const val = readHeader(k);
      if (val !== null && val !== undefined && String(val).trim() !== "") {
        out[k] = String(val).trim();
        found = true;
      }
    }
    return found ? out : null;
  }

  _isVerbose(context = {}) {
    if (context && context.verbose !== undefined) return Boolean(context.verbose);
    return Boolean(this.verbose || process.env.GARUDA_VERBOSE === "true");
  }

  static rankOllamaModels(installedModels = [], taskType = "FAST_HEURISTICS", envOverride = null) {
    const isHeavy = taskType === "ARCHITECTURAL_REASONING" || taskType === "CODE_GENERATION";
    const isCoding = taskType === "CODE_GENERATION";
    const scoreModel = (name) => {
      const m = String(name || "").toLowerCase();
      if (isHeavy) {
        if (/^qwen2\.5:32b/.test(m)) return isCoding ? 970 : 1000;
        if (/^qwen2\.5-coder:32b/.test(m)) return isCoding ? 1000 : 980;
        if (/^deepseek-r1:(32|70)b/.test(m)) return 940;
        if (/^qwen2\.5:14b/.test(m)) return isCoding ? 850 : 870;
        if (/^qwen2\.5-coder:14b/.test(m)) return isCoding ? 870 : 850;
        if (/^deepseek-r1:14b/.test(m)) return 820;
        if (/^deepseek-r1\b/.test(m)) return 780;
        if (/:(32|70|72)b\b/.test(m)) return 720;
        if (/:(14|22|27)b\b/.test(m)) return 620;
        if (/^qwen2\.5(-coder)?:7b/.test(m)) return 520;
        if (/:(7|8)b\b/.test(m)) return 420;
        if (/^qwen2\.5(-coder)?:3b/.test(m)) return 200;
        return 100;
      }
      // Fast/routine tasks: prefer lightweight fast models first, but still allow 14b/32b if that's all that's installed
      if (/^qwen2\.5(-coder)?:3b/.test(m)) return 900;
      if (/^qwen2\.5(-coder)?:7b/.test(m)) return 850;
      if (/:(3|7|8)b\b/.test(m)) return 750;
      if (/^qwen2\.5(-coder)?:14b/.test(m)) return 600;
      if (/^qwen2\.5(-coder)?:32b/.test(m)) return 400;
      if (/^deepseek-r1\b/.test(m)) return 350;
      return 300;
    };

    const cleaned = Array.from(new Set((installedModels || []).map((m) => String(m || "").trim()).filter(Boolean)));
    const ranked = [...cleaned].sort((a, b) => scoreModel(b) - scoreModel(a));

    if (envOverride && String(envOverride).trim()) {
      const ov = String(envOverride).trim();
      return [ov, ...ranked.filter((m) => m !== ov)];
    }
    if (ranked.length > 0) return ranked;
    return [MODEL_TIERS.ollama[taskType] || "qwen2.5-coder:3b"];
  }

  async discoverOllamaModels(options = {}) {
    const now = Date.now();
    const ttl = this._ollamaTagsCache.ok ? this.ollamaTagsCacheTtlMs : Math.min(this.ollamaTagsCacheTtlMs, 5000);
    if (!options.force && this._ollamaTagsCache.fetchedAt > 0 && (now - this._ollamaTagsCache.fetchedAt) < ttl) {
      return this._ollamaTagsCache.models;
    }
    const baseUrl = String(process.env.GARUDA_OLLAMA_URL || process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/+$/, "");
    try {
      const res = await fetch(`${baseUrl}/api/tags`, {
        method: "GET",
        signal: AbortSignal.timeout(options.timeoutMs ?? 1500)
      });
      if (!res || !res.ok) {
        this._ollamaTagsCache = { fetchedAt: Date.now(), models: [], ok: false };
        return [];
      }
      const data = await res.json();
      const models = Array.isArray(data?.models)
        ? data.models.map((m) => m?.name || m?.model).filter(Boolean)
        : [];
      this._ollamaTagsCache = { fetchedAt: Date.now(), models, ok: true };
      return models;
    } catch (_) {
      this._ollamaTagsCache = { fetchedAt: Date.now(), models: [], ok: false };
      return [];
    }
  }

  selectModel(provider, taskType) {
    if (provider === "ollama") {
      const envOverride = process.env.OLLAMA_MODEL || process.env.GARUDA_OLLAMA_MODEL || null;
      return ModelRouter.rankOllamaModels(this._ollamaTagsCache?.models || [], taskType, envOverride)[0];
    }
    const tiers = MODEL_TIERS[provider];
    if (!tiers) return "default";
    return tiers[taskType] || tiers.FAST_HEURISTICS;
  }

  getCandidateModels(provider, taskType, context = {}, preferredProvider = null) {
    if (context.modelsByProvider && context.modelsByProvider[provider]) {
      return [context.modelsByProvider[provider]];
    }
    if (context.model && (context.modelProvider === provider || (preferredProvider && preferredProvider === provider))) {
      return [context.model];
    }
    if (provider === "ollama") {
      const envOverride = process.env.OLLAMA_MODEL || process.env.GARUDA_OLLAMA_MODEL || null;
      if (Array.isArray(this._ollamaTagsCache?.models) && this._ollamaTagsCache.models.length > 0) {
        return ModelRouter.rankOllamaModels(this._ollamaTagsCache.models, taskType, envOverride);
      }
      if (envOverride) return [envOverride];
      return [MODEL_TIERS.ollama[taskType] || "qwen2.5-coder:3b"];
    }
    const candidates = MODEL_FALLBACK_TIERS[provider]?.[taskType];
    if (Array.isArray(candidates) && candidates.length > 0) {
      return candidates;
    }
    return [this.selectModel(provider, taskType)];
  }

  resolveModel(provider, taskType, context = {}, preferredProvider = null) {
    if (context.modelOverride && context.modelOverrideProvider === provider) {
      return context.modelOverride;
    }
    return this.getCandidateModels(provider, taskType, context, preferredProvider)[0];
  }

  static parseJsonFromContent(rawText) {
    if (!rawText || typeof rawText !== "string") return null;
    // Strip reasoning model <think>...</think> blocks before extracting JSON
    const cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
    if (!cleaned) return null;

    // 1. Direct JSON
    try {
      return JSON.parse(cleaned);
    } catch (_) {}

    // 2. Markdown code fences ```json ... ``` or ``` ... ```
    const fenceRegex = /```(?:json)?\s*([\s\S]*?)\s*```/gi;
    let fenceMatch;
    while ((fenceMatch = fenceRegex.exec(cleaned)) !== null) {
      if (fenceMatch[1]) {
        try {
          return JSON.parse(fenceMatch[1].trim());
        } catch (_) {}
      }
    }

    // 3. Scan balanced JSON objects or arrays (string-aware, skips stray prose braces)
    for (let i = 0; i < cleaned.length; i++) {
      const openCh = cleaned[i];
      if (openCh !== "{" && openCh !== "[") continue;
      const closeCh = openCh === "{" ? "}" : "]";
      let depth = 0;
      let inString = false;
      let escaped = false;

      for (let j = i; j < cleaned.length; j++) {
        const ch = cleaned[j];
        if (inString) {
          if (escaped) {
            escaped = false;
          } else if (ch === "\\") {
            escaped = true;
          } else if (ch === '"') {
            inString = false;
          }
          continue;
        }
        if (ch === '"') {
          inString = true;
        } else if (ch === openCh) {
          depth++;
        } else if (ch === closeCh) {
          depth--;
          if (depth === 0) {
            const candidate = cleaned.slice(i, j + 1);
            try {
              return JSON.parse(candidate);
            } catch (_) {
              break;
            }
          }
        }
      }
    }

    return null;
  }

  parseJsonFromContent(rawText) {
    return ModelRouter.parseJsonFromContent(rawText);
  }

  static _normalizeToolsOpenAI(tools) {
    if (!Array.isArray(tools) || tools.length === 0) return null;
    return tools
      .map((t) => {
        if (!t || typeof t !== "object") return null;
        if (t.type === "function" && t.function && t.function.name) {
          return {
            type: "function",
            function: {
              name: String(t.function.name),
              description: String(t.function.description || ""),
              parameters: t.function.parameters || { type: "object", properties: {} }
            }
          };
        }
        if (t.name) {
          return {
            type: "function",
            function: {
              name: String(t.name),
              description: String(t.description || ""),
              parameters: t.parameters || { type: "object", properties: {} }
            }
          };
        }
        return null;
      })
      .filter(Boolean);
  }

  static _normalizeToolsGemini(tools) {
    if (!Array.isArray(tools) || tools.length === 0) return null;
    const decls = tools
      .map((t) => {
        if (!t || typeof t !== "object") return null;
        const fn = t.function && typeof t.function === "object" ? t.function : t;
        if (!fn.name) return null;
        return {
          name: String(fn.name),
          description: String(fn.description || ""),
          parameters: fn.parameters || { type: "object", properties: {} }
        };
      })
      .filter(Boolean);
    return decls.length > 0 ? [{ functionDeclarations: decls }] : null;
  }

  static _buildOpenAIMessages(prompt, messages, systemPrompt) {
    const out = [];
    const hasSystemInMsgs = Array.isArray(messages) && messages.some((m) => m && m.role === "system");
    if (systemPrompt && !hasSystemInMsgs) {
      out.push({ role: "system", content: systemPrompt });
    }
    if (Array.isArray(messages) && messages.length > 0) {
      for (const m of messages) {
        if (!m || !m.role) continue;
        const msg = { role: m.role };
        if (m.role === "assistant" && Array.isArray(m.tool_calls) && m.tool_calls.length > 0) {
          msg.content = m.content ? String(m.content) : null;
          msg.tool_calls = m.tool_calls.map((tc, idx) => ({
            id: tc.id || `call_${idx}`,
            type: "function",
            function: {
              name: tc.function?.name || tc.name,
              arguments: typeof (tc.function?.arguments ?? tc.arguments) === "string"
                ? (tc.function?.arguments ?? tc.arguments)
                : JSON.stringify(tc.function?.arguments ?? tc.arguments ?? {})
            }
          }));
        } else if (m.role === "tool") {
          msg.tool_call_id = m.tool_call_id || "call_0";
          if (m.name) msg.name = m.name;
          msg.content = typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
        } else {
          msg.content = typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
        }
        out.push(msg);
      }
      return out;
    }
    out.push({ role: "user", content: prompt });
    return out;
  }

  static _buildGeminiContents(prompt, messages, systemPrompt) {
    const systemParts = [];
    if (systemPrompt) systemParts.push(systemPrompt);
    const contents = [];

    if (Array.isArray(messages) && messages.length > 0) {
      for (const m of messages) {
        if (!m || !m.role) continue;
        if (m.role === "system") {
          if (m.content) systemParts.push(String(m.content));
          continue;
        }
        if (m.role === "assistant") {
          const parts = [];
          if (m.content) parts.push({ text: String(m.content) });
          if (Array.isArray(m.tool_calls)) {
            for (const tc of m.tool_calls) {
              const fn = tc.function || tc;
              let args = fn.arguments ?? {};
              if (typeof args === "string") {
                try { args = JSON.parse(args); } catch (_) { args = { raw: args }; }
              }
              parts.push({ functionCall: { name: fn.name, args } });
            }
          }
          if (parts.length > 0) contents.push({ role: "model", parts });
          continue;
        }
        if (m.role === "tool") {
          const part = {
            functionResponse: {
              name: m.name || "tool",
              response: { result: typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "") }
            }
          };
          const prev = contents[contents.length - 1];
          if (prev && prev.role === "user" && prev.parts.some((p) => p.functionResponse)) {
            prev.parts.push(part);
          } else {
            contents.push({ role: "user", parts: [part] });
          }
          continue;
        }
        // user
        const textPart = { text: typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "") };
        const prev = contents[contents.length - 1];
        if (prev && prev.role === "user") {
          prev.parts.push(textPart);
        } else {
          contents.push({ role: "user", parts: [textPart] });
        }
      }
    } else {
      contents.push({ role: "user", parts: [{ text: prompt }] });
    }

    return {
      contents: contents.length > 0 ? contents : [{ role: "user", parts: [{ text: prompt || "" }] }],
      systemInstructionText: systemParts.join("\n\n")
    };
  }

  static _parseOpenAIToolCalls(rawToolCalls) {
    if (!Array.isArray(rawToolCalls) || rawToolCalls.length === 0) return [];
    return rawToolCalls
      .map((tc, idx) => {
        const fn = tc?.function || tc;
        const name = fn?.name || "";
        if (!name) return null;
        let args = {};
        const rawArgs = fn?.arguments;
        if (typeof rawArgs === "string") {
          try { args = JSON.parse(rawArgs); } catch (_) { args = { raw: rawArgs }; }
        } else if (rawArgs && typeof rawArgs === "object") {
          args = rawArgs;
        }
        return {
          id: tc.id || `call_${idx}_${Date.now()}`,
          name,
          arguments: args
        };
      })
      .filter(Boolean);
  }

  initBuiltInAdapters() {
    this.registerAdapter("local_inference", {
      name: "GARUDA Local Cognitive Fallback",
      isAvailable: () => !this.strictLive,
      execute: async ({ prompt }) => ({
        provider: "local_inference",
        model: "garuda_local_fallback_v1",
        content: `LOCAL_FALLBACK_ONLY (no live provider reached): ${String(prompt || "").slice(0, 80)}`,
        toolCalls: [],
        finishReason: "stop",
        tokensUsed: 0,
        costEstimateUSD: 0,
        isMockFallback: true
      })
    });

    this.registerAdapter("gemini", {
      name: "Google Gemini 2.5 / 3.5 (Flash / Flash-Lite)",
      isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.GEMINI_API_KEY),
      execute: async ({ prompt, messages = null, tools = null, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) => {
        const model = this.resolveModel("gemini", taskType, context, preferredProvider);
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;
        const generationConfig = {
          temperature: context.temperature ?? 0.2,
          maxOutputTokens: this.getDefaultMaxOutputTokens(taskType, context)
        };
        if (context.jsonMode && (!tools || tools.length === 0)) {
          generationConfig.responseMimeType = "application/json";
        }
        const { contents, systemInstructionText } = ModelRouter._buildGeminiContents(prompt, messages, context.systemPrompt);
        const body = {
          contents,
          generationConfig
        };
        if (systemInstructionText) {
          body.systemInstruction = { parts: [{ text: systemInstructionText }] };
        }
        const geminiTools = ModelRouter._normalizeToolsGemini(tools);
        if (geminiTools) {
          body.tools = geminiTools;
        }
        const reqSig = ModelRouter.createRequestSignal(this.getEffectiveTimeoutMs(taskType, context), context.signal);
        let res;
        try {
          res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: reqSig.signal
          });
        } finally {
          reqSig.cleanup();
        }
        const rateLimits = ModelRouter._extractRateLimitHeaders(res);
        const rawBody = await res.text();
        let data = null;
        try { data = JSON.parse(rawBody); } catch (_) {}
        if (!res.ok) {
          const err = new Error(`GEMINI_HTTP_${res.status}: ${data?.error?.message || rawBody.slice(0, 200) || res.statusText}`);
          if (rateLimits) err.rateLimits = rateLimits;
          throw err;
        }
        if (!data) {
          throw new Error("GEMINI_INVALID_JSON_RESPONSE");
        }
        const candidate = data?.candidates?.[0];
        const parts = candidate?.content?.parts || [];
        const content = parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("").trim();
        const toolCalls = parts
          .filter((p) => p.functionCall && p.functionCall.name)
          .map((p, idx) => ({
            id: `gemini_call_${idx}_${Date.now()}`,
            name: p.functionCall.name,
            arguments: p.functionCall.args || {}
          }));
        if (!content && toolCalls.length === 0) {
          throw new Error("GEMINI_EMPTY_RESPONSE");
        }
        const rawFinish = String(candidate?.finishReason || "STOP").toUpperCase();
        const finishReason = toolCalls.length > 0
          ? "tool_calls"
          : (rawFinish === "MAX_TOKENS" ? "length" : rawFinish === "STOP" ? "stop" : rawFinish.toLowerCase());
        const tokensUsed = data?.usageMetadata?.totalTokenCount || Math.ceil((String(prompt || "").length + content.length) / 4);
        return {
          provider: "gemini",
          model,
          content,
          toolCalls,
          finishReason,
          tokensUsed,
          usage: normalizeUsage(data?.usageMetadata, "gemini", model),
          rateLimits,
          costEstimateUSD: Number(((tokensUsed / 1_000_000) * 0.5).toFixed(6)),
          isMockFallback: false
        };
      }
    });

    this.registerAdapter("groq", {
      name: "Groq Ultra-Fast Inference",
      isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.GROQ_API_KEY),
      execute: async ({ prompt, messages: inputMessages = null, tools = null, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) => {
        const model = this.resolveModel("groq", taskType, context, preferredProvider);
        const messages = ModelRouter._buildOpenAIMessages(prompt, inputMessages, context.systemPrompt);
        const isReasoningModel = /^openai\/gpt-oss/i.test(model);
        const requestedMaxTokens = this.getDefaultMaxOutputTokens(taskType, context);
        const maxTokens = isReasoningModel ? Math.max(requestedMaxTokens, 512) : requestedMaxTokens;

        const payload = {
          model,
          messages,
          temperature: context.temperature ?? 0.2,
          max_tokens: maxTokens
        };
        if (isReasoningModel && (taskType === "FAST_HEURISTICS" || taskType === "ROUTINE_ROUTING")) {
          payload.reasoning_effort = context.reasoningEffort || "low";
        }
        const openAITools = ModelRouter._normalizeToolsOpenAI(tools);
        if (openAITools && openAITools.length > 0) {
          payload.tools = openAITools;
          payload.tool_choice = context.toolChoice || "auto";
        } else if (context.jsonMode && !isReasoningModel && /json/i.test(`${context.systemPrompt || ""} ${prompt || ""}`)) {
          payload.response_format = { type: "json_object" };
        }

        const reqSig = ModelRouter.createRequestSignal(this.getEffectiveTimeoutMs(taskType, context), context.signal);
        let res;
        try {
          res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${process.env.GROQ_API_KEY}`
            },
            body: JSON.stringify(payload),
            signal: reqSig.signal
          });
        } finally {
          reqSig.cleanup();
        }
        const rateLimits = ModelRouter._extractRateLimitHeaders(res);
        const rawBody = await res.text();
        let data = null;
        try { data = JSON.parse(rawBody); } catch (_) {}
        if (!res.ok) {
          const err = new Error(`GROQ_HTTP_${res.status}: ${data?.error?.message || rawBody.slice(0, 200) || res.statusText}`);
          if (rateLimits) err.rateLimits = rateLimits;
          throw err;
        }
        if (!data) {
          throw new Error("GROQ_INVALID_JSON_RESPONSE");
        }
        const choice = data?.choices?.[0];
        const msg = choice?.message || {};
        const content = typeof msg.content === "string" ? msg.content.trim() : "";
        const toolCalls = ModelRouter._parseOpenAIToolCalls(msg.tool_calls);
        if (!content && toolCalls.length === 0) {
          throw new Error("GROQ_EMPTY_RESPONSE");
        }
        const finishReason = choice?.finish_reason || (toolCalls.length > 0 ? "tool_calls" : "stop");
        const tokensUsed = data?.usage?.total_tokens || Math.ceil((String(prompt || "").length + content.length) / 4);
        return {
          provider: "groq",
          model,
          content,
          toolCalls,
          finishReason,
          tokensUsed,
          usage: normalizeUsage(data?.usage, "groq", model),
          rateLimits,
          costEstimateUSD: Number(((tokensUsed / 1_000_000) * 0.2).toFixed(6)),
          isMockFallback: false
        };
      }
    });

    this.registerAdapter("anthropic", {
      name: "Anthropic Claude",
      isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.ANTHROPIC_API_KEY),
      execute: async ({ prompt, messages: inputMessages = null, tools = null, context = {}, taskType = "ARCHITECTURAL_REASONING", preferredProvider = null }) => {
        const model = this.resolveModel("anthropic", taskType, context, preferredProvider);
        const formattedMessages = Array.isArray(inputMessages) && inputMessages.length > 0
          ? inputMessages.filter((m) => m && m.role !== "system").map((m) => ({
              role: m.role === "assistant" ? "assistant" : "user",
              content: typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "")
            }))
          : [{ role: "user", content: prompt }];
        const payload = {
          model,
          max_tokens: this.getDefaultMaxOutputTokens(taskType, context),
          system: context.systemPrompt || undefined,
          messages: formattedMessages.length > 0 ? formattedMessages : [{ role: "user", content: prompt }]
        };
        if (Array.isArray(tools) && tools.length > 0) {
          payload.tools = tools.map((t) => {
            const fn = t?.function || t;
            return {
              name: String(fn.name),
              description: String(fn.description || ""),
              input_schema: fn.parameters || { type: "object", properties: {} }
            };
          });
        }
        const reqSig = ModelRouter.createRequestSignal(this.getEffectiveTimeoutMs(taskType, context), context.signal);
        let res;
        try {
          res = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-api-key": process.env.ANTHROPIC_API_KEY,
              "anthropic-version": "2023-06-01"
            },
            body: JSON.stringify(payload),
            signal: reqSig.signal
          });
        } finally {
          reqSig.cleanup();
        }
        const rateLimits = ModelRouter._extractRateLimitHeaders(res);
        const rawBody = await res.text();
        let data = null;
        try { data = JSON.parse(rawBody); } catch (_) {}
        if (!res.ok) {
          const err = new Error(`ANTHROPIC_HTTP_${res.status}: ${data?.error?.message || rawBody.slice(0, 200) || res.statusText}`);
          if (rateLimits) err.rateLimits = rateLimits;
          throw err;
        }
        if (!data) {
          throw new Error("ANTHROPIC_INVALID_JSON_RESPONSE");
        }
        const blocks = Array.isArray(data?.content) ? data.content : [];
        const content = blocks.filter((b) => b.type === "text" || typeof b.text === "string").map((b) => b.text || "").join("").trim();
        const toolCalls = blocks
          .filter((b) => b.type === "tool_use" && b.name)
          .map((b, idx) => ({ id: b.id || `anthropic_call_${idx}_${Date.now()}`, name: b.name, arguments: b.input || {} }));
        if (!content && toolCalls.length === 0) throw new Error("ANTHROPIC_EMPTY_RESPONSE");
        const tokensUsed = (data?.usage?.input_tokens || 0) + (data?.usage?.output_tokens || 0);
        return {
          provider: "anthropic",
          model,
          content,
          toolCalls,
          finishReason: toolCalls.length > 0 ? "tool_calls" : (data?.stop_reason === "max_tokens" ? "length" : "stop"),
          tokensUsed,
          usage: normalizeUsage(data?.usage, "anthropic", model),
          rateLimits,
          costEstimateUSD: Number(((tokensUsed / 1_000_000) * 3.0).toFixed(6)),
          isMockFallback: false
        };
      }
    });

    this.registerAdapter("openai", {
      name: "OpenAI GPT",
      isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.OPENAI_API_KEY),
      execute: ({ prompt, messages = null, tools = null, context = {}, taskType = "CODE_GENERATION", preferredProvider = null }) =>
        this.executeOpenAICompatible({
          providerKey: "openai",
          endpoint: "https://api.openai.com/v1/chat/completions",
          apiKey: process.env.OPENAI_API_KEY,
          model: this.resolveModel("openai", taskType, context, preferredProvider),
          prompt,
          messages,
          tools,
          context,
          taskType,
          costPerMillionUSD: 2.5
        })
    });

    this.registerAdapter("cerebras", {
      name: "Cerebras Wafer-Scale Inference",
      isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.CEREBRAS_API_KEY),
      execute: ({ prompt, messages = null, tools = null, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) =>
        this.executeOpenAICompatible({
          providerKey: "cerebras",
          endpoint: "https://api.cerebras.ai/v1/chat/completions",
          apiKey: process.env.CEREBRAS_API_KEY,
          model: this.resolveModel("cerebras", taskType, context, preferredProvider),
          prompt,
          messages,
          tools,
          context,
          taskType,
          costPerMillionUSD: 0.1
        })
    });

    this.registerAdapter("nvidia", {
      name: "NVIDIA NIM Inference",
      isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.NVIDIA_API_KEY),
      execute: ({ prompt, messages = null, tools = null, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) =>
        this.executeOpenAICompatible({
          providerKey: "nvidia",
          endpoint: "https://integrate.api.nvidia.com/v1/chat/completions",
          apiKey: process.env.NVIDIA_API_KEY,
          model: this.resolveModel("nvidia", taskType, context, preferredProvider),
          prompt,
          messages,
          tools,
          context,
          taskType,
          costPerMillionUSD: 0
        })
    });

    this.registerAdapter("openrouter", {
      name: "OpenRouter / LiteLLM Free-Tier Aggregator",
      isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.OPENROUTER_API_KEY || process.env.LITELLM_BASE_URL || process.env.ONE_API_BASE_URL),
      execute: ({ prompt, messages = null, tools = null, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) => {
        const base = String(process.env.LITELLM_BASE_URL || process.env.ONE_API_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/+$/, "");
        return this.executeOpenAICompatible({
          providerKey: "openrouter",
          endpoint: `${base}/chat/completions`,
          apiKey: process.env.OPENROUTER_API_KEY || process.env.LITELLM_API_KEY || process.env.ONE_API_KEY || "",
          model: this.resolveModel("openrouter", taskType, context, preferredProvider),
          prompt,
          messages,
          tools,
          context,
          taskType,
          costPerMillionUSD: 0
        });
      }
    });

    this.registerAdapter("cloudflare", {
      name: "Cloudflare Workers AI",
      isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID),
      execute: async ({ prompt, messages: inputMessages = null, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) => {
        const model = this.resolveModel("cloudflare", taskType, context, preferredProvider);
        const messages = ModelRouter._buildOpenAIMessages(prompt, inputMessages, context.systemPrompt);
        const reqSig = ModelRouter.createRequestSignal(this.getEffectiveTimeoutMs(taskType, context), context.signal);
        let res;
        try {
          res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${model}`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`
            },
            body: JSON.stringify({
              messages,
              temperature: context.temperature ?? 0.2,
              max_tokens: this.getDefaultMaxOutputTokens(taskType, context)
            }),
            signal: reqSig.signal
          });
        } finally {
          reqSig.cleanup();
        }
        const rateLimits = ModelRouter._extractRateLimitHeaders(res);
        const rawBody = await res.text();
        let data = null;
        try { data = JSON.parse(rawBody); } catch (_) {}
        if (!res.ok || (data && data.success === false)) {
          const errMsg = data?.errors?.[0]?.message || rawBody.slice(0, 200) || res.statusText;
          const err = new Error(`CLOUDFLARE_HTTP_${res.status}: ${errMsg}`);
          if (rateLimits) err.rateLimits = rateLimits;
          throw err;
        }
        const rawResp = data?.result?.response;
        const content = typeof rawResp === "string"
          ? rawResp.trim()
          : (rawResp && typeof rawResp === "object" ? JSON.stringify(rawResp) : "");
        if (!content) throw new Error("CLOUDFLARE_EMPTY_RESPONSE");
        const tokensUsed = data?.result?.usage?.total_tokens || Math.ceil((String(prompt || "").length + content.length) / 4);
        return {
          provider: "cloudflare",
          model,
          content,
          tokensUsed,
          usage: normalizeUsage(data?.result?.usage, "cloudflare", model),
          rateLimits,
          costEstimateUSD: 0,
          isMockFallback: false
        };
      }
    });

    this.registerAdapter("ollama", {
      name: "Ollama Local Free Inference",
      isAvailable: () => !this.offlineMode && !this.strictLive && process.env.GARUDA_OFFLINE_MODE !== "true" && process.env.GARUDA_OLLAMA_ENABLED !== "false",
      execute: async ({ prompt, messages: inputMessages = null, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) => {
        const baseUrl = String(process.env.GARUDA_OLLAMA_URL || process.env.OLLAMA_HOST || "http://127.0.0.1:11434").replace(/\/+$/, "");
        const model = this.resolveModel("ollama", taskType, context, preferredProvider);
        const messages = ModelRouter._buildOpenAIMessages(prompt, inputMessages, context.systemPrompt);
        const reqSig = ModelRouter.createRequestSignal(Math.min(this.getEffectiveTimeoutMs(taskType, context), 60000), context.signal);
        let res;
        try {
          res = await fetch(`${baseUrl}/api/chat`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              model,
              messages,
              stream: false,
              options: { temperature: context.temperature ?? 0.2 }
            }),
            signal: reqSig.signal
          });
        } finally {
          reqSig.cleanup();
        }
        const rawBody = await res.text();
        let data = null;
        try { data = JSON.parse(rawBody); } catch (_) {}
        if (!res.ok) {
          throw new Error(`OLLAMA_HTTP_${res.status}: ${data?.error || rawBody.slice(0, 200) || res.statusText}`);
        }
        const content = data?.message?.content?.trim();
        if (!content) throw new Error("OLLAMA_EMPTY_RESPONSE");
        const tokensUsed = (data?.prompt_eval_count || 0) + (data?.eval_count || 0) || Math.ceil((String(prompt || "").length + content.length) / 4);
        return {
          provider: "ollama",
          model,
          content,
          tokensUsed,
          costEstimateUSD: 0,
          isMockFallback: false
        };
      }
    });
  }

  async executeOpenAICompatible({ providerKey, endpoint, apiKey, model, prompt, messages: inputMessages = null, tools = null, context = {}, taskType = "CODE_GENERATION", costPerMillionUSD = 0 }) {
    const messages = ModelRouter._buildOpenAIMessages(prompt, inputMessages, context.systemPrompt);
    const payload = {
      model,
      messages,
      temperature: context.temperature ?? 0.2,
      max_tokens: this.getDefaultMaxOutputTokens(taskType, context)
    };
    const openAITools = ModelRouter._normalizeToolsOpenAI(tools);
    if (openAITools && openAITools.length > 0) {
      payload.tools = openAITools;
      payload.tool_choice = context.toolChoice || "auto";
    } else if (context.jsonMode && /json/i.test(`${context.systemPrompt || ""} ${prompt || ""}`)) {
      payload.response_format = { type: "json_object" };
    }
    const reqSig = ModelRouter.createRequestSignal(this.getEffectiveTimeoutMs(taskType, context), context.signal);
    let res;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify(payload),
        signal: reqSig.signal
      });
    } finally {
      reqSig.cleanup();
    }
    const rateLimits = ModelRouter._extractRateLimitHeaders(res);
    const rawBody = await res.text();
    let data = null;
    try { data = JSON.parse(rawBody); } catch (_) {}
    if (!res.ok) {
      const err = new Error(`${providerKey.toUpperCase()}_HTTP_${res.status}: ${data?.error?.message || rawBody.slice(0, 200) || res.statusText}`);
      if (rateLimits) err.rateLimits = rateLimits;
      throw err;
    }
    if (!data) throw new Error(`${providerKey.toUpperCase()}_INVALID_JSON_RESPONSE`);
    const choice = data?.choices?.[0];
    const msg = choice?.message || {};
    const content = typeof msg.content === "string" ? msg.content.trim() : "";
    const toolCalls = ModelRouter._parseOpenAIToolCalls(msg.tool_calls);
    if (!content && toolCalls.length === 0) throw new Error(`${providerKey.toUpperCase()}_EMPTY_RESPONSE`);
    const finishReason = choice?.finish_reason || (toolCalls.length > 0 ? "tool_calls" : "stop");
    const tokensUsed = data?.usage?.total_tokens || Math.ceil((String(prompt || "").length + content.length) / 4);
    return {
      provider: providerKey,
      model,
      content,
      toolCalls,
      finishReason,
      tokensUsed,
      usage: normalizeUsage(data?.usage, providerKey, model),
      rateLimits,
      costEstimateUSD: Number(((tokensUsed / 1_000_000) * costPerMillionUSD).toFixed(6)),
      isMockFallback: false
    };
  }

  registerAdapter(providerKey, adapter) {
    if (!adapter.execute || !adapter.isAvailable) {
      throw new Error(`INVALID_ADAPTER: Provider '${providerKey}' must implement 'execute' and 'isAvailable'`);
    }
    this.adapters.set(providerKey, adapter);
  }

  resetSessionCounters() {
    this.callCount = 0;
    this.liveCallCount = 0;
    this.fallbackCallCount = 0;
    this.attemptCount = 0;
    this.providerFailures.clear();
    this.providerHealth.clear();
    this.modelCooldowns.clear();
  }

  _getFailureState(providerKey) {
    const raw = this.providerFailures.get(providerKey);
    if (!raw) return { count: 0, trippedAt: null };
    if (typeof raw === "number") {
      return { count: raw, trippedAt: raw >= 3 ? Date.now() : null };
    }
    return raw;
  }

  getCircuitState(providerKey) {
    const state = this._getFailureState(providerKey);
    if (state.count < 3) return "CLOSED";
    const ttl = Number.isFinite(state.ttlMs) ? state.ttlMs : this.circuitBreakerTtlMs;
    if (state.trippedAt && (Date.now() - state.trippedAt) >= ttl) {
      return "HALF_OPEN";
    }
    return "OPEN";
  }

  _isCircuitOpen(providerKey) {
    return this.getCircuitState(providerKey) === "OPEN";
  }

  _getOrInitHealth(providerKey) {
    if (!this.providerHealth.has(providerKey)) {
      this.providerHealth.set(providerKey, {
        provider: providerKey,
        successCount: 0,
        failureCount: 0,
        lastLatencyMs: null,
        avgLatencyMs: null,
        totalLatencyMs: 0,
        lastError: null,
        lastErrorAt: null,
        lastSuccessAt: null,
        lastModel: null,
        rateLimits: null
      });
    }
    return this.providerHealth.get(providerKey);
  }

  _recordProviderSuccess(providerKey, { latencyMs = 0, rateLimits = null, model = null } = {}) {
    const h = this._getOrInitHealth(providerKey);
    h.successCount += 1;
    h.lastLatencyMs = latencyMs;
    h.totalLatencyMs += latencyMs;
    h.avgLatencyMs = Math.round(h.totalLatencyMs / h.successCount);
    h.lastSuccessAt = new Date().toISOString();
    h.lastError = null;
    if (model) h.lastModel = model;
    if (rateLimits) h.rateLimits = { ...(h.rateLimits || {}), ...rateLimits };
  }

  _recordProviderFailure(providerKey, err, { latencyMs = null, rateLimits = null, model = null } = {}) {
    const h = this._getOrInitHealth(providerKey);
    h.failureCount += 1;
    if (latencyMs !== null) h.lastLatencyMs = latencyMs;
    h.lastError = String(err?.message || err || "Unknown error");
    h.lastErrorAt = new Date().toISOString();
    if (model) h.lastModel = model;
    const mergedRates = rateLimits || err?.rateLimits;
    if (mergedRates) h.rateLimits = { ...(h.rateLimits || {}), ...mergedRates };
  }

  getProviderHealth() {
    const knownProviders = ["gemini", "groq", "cerebras", "cloudflare", "nvidia", "anthropic", "openai", "ollama"];
    for (const k of this.adapters.keys()) {
      if (k !== "local_inference" && !knownProviders.includes(k)) {
        knownProviders.push(k);
      }
    }
    const providers = {};
    let configured = 0;
    let healthy = 0;
    let openCircuits = 0;

    for (const key of knownProviders) {
      const adapter = this.adapters.get(key);
      const isConfigured = Boolean(adapter && adapter.isAvailable());
      const circuitState = this.getCircuitState(key);
      const failureState = this._getFailureState(key);
      const h = this._getOrInitHealth(key);
      if (isConfigured) configured++;
      if (isConfigured && circuitState !== "OPEN") healthy++;
      if (circuitState === "OPEN") openCircuits++;

      providers[key] = {
        provider: key,
        name: adapter?.name || key,
        configured: isConfigured,
        circuitState,
        consecutiveFailures: failureState.count,
        successCount: h.successCount,
        failureCount: h.failureCount,
        lastLatencyMs: h.lastLatencyMs,
        avgLatencyMs: h.avgLatencyMs,
        lastModel: h.lastModel,
        lastError: h.lastError,
        lastErrorAt: h.lastErrorAt,
        lastSuccessAt: h.lastSuccessAt,
        rateLimits: h.rateLimits
      };
    }

    return {
      timestamp: new Date().toISOString(),
      providers,
      summary: {
        total: knownProviders.length,
        configured,
        healthy,
        openCircuits
      }
    };
  }

  getStats() {
    return {
      callCount: this.callCount,
      liveCallCount: this.liveCallCount,
      fallbackCallCount: this.fallbackCallCount,
      attemptCount: this.attemptCount,
      maxCallsPerSession: this.maxCallsPerSession,
      totalTokens: this.totalTokens,
      currentSpendUSD: Number(this.currentSpend.toFixed(6)),
      budgetLimitMonthlyUSD: this.budgetLimitMonthly,
      registeredProviders: Array.from(this.adapters.keys()),
      recentCalls: this.callHistory.slice(-10)
    };
  }

  async _executeWithTransientRetry(providerKey, candidateModel, fn, options = {}) {
    const verbose = Boolean(options.verbose);
    const signal = options.signal || null;
    const maxRetries = Number.isInteger(options.maxRetries) && options.maxRetries >= 0
      ? options.maxRetries
      : this.transientMaxRetries;
    let attempt = 0;
    while (true) {
      if (signal && signal.aborted) {
        const abortErr = signal.reason instanceof Error
          ? signal.reason
          : Object.assign(new Error("Aborted by caller"), { name: "AbortError", isUserAbort: true });
        throw abortErr;
      }
      const t0 = Date.now();
      this.attemptCount += 1;
      try {
        const result = await fn();
        return { result, latencyMs: Date.now() - t0 };
      } catch (err) {
        const latencyMs = Date.now() - t0;
        if (signal && signal.aborted) {
          err._lastAttemptLatencyMs = latencyMs;
          throw err;
        }
        const isOllamaUnreachable = providerKey === "ollama" && /ECONNREFUSED|ENOTFOUND|fetch failed/i.test(String(err?.message || ""));
        const canRetry =
          !isOllamaUnreachable &&
          attempt < maxRetries &&
          ModelRouter.isTransientError(err) &&
          this.attemptCount < this.maxAttemptsPerSession;
        if (!canRetry) {
          err._lastAttemptLatencyMs = latencyMs;
          throw err;
        }
        const delayMs = Math.min(2000, this.transientBaseDelayMs * Math.pow(2, attempt));
        attempt += 1;
        if (verbose) {
          console.warn(`[ModelRouter] Transient error on '${providerKey}' (${candidateModel}), retry ${attempt}/${maxRetries} in ${delayMs}ms:`, err.message);
        }
        if (delayMs > 0) {
          await new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              if (signal) signal.removeEventListener("abort", onAbort);
              resolve();
            }, delayMs);
            const onAbort = () => {
              clearTimeout(timer);
              const abortErr = signal.reason instanceof Error
                ? signal.reason
                : Object.assign(new Error("Aborted by caller"), { name: "AbortError", isUserAbort: true });
              reject(abortErr);
            };
            if (signal) {
              if (signal.aborted) return onAbort();
              signal.addEventListener("abort", onAbort, { once: true });
            }
          });
        }
      }
    }
  }

  _handleModelFailure(providerKey, candidateModel, modelKey, err, options = {}) {
    const verbose = Boolean(options.verbose);
    const msg = String(err?.message || "");
    this._recordProviderFailure(providerKey, err, {
      latencyMs: err?._lastAttemptLatencyMs ?? null,
      rateLimits: err?.rateLimits || null,
      model: candidateModel
    });

    if (providerKey === "ollama" && /ECONNREFUSED|ENOTFOUND|fetch failed/i.test(msg)) {
      return "break_provider";
    }
    if (/_HTTP_429/i.test(msg)) {
      const cooldownMs = /per day|daily/i.test(msg) ? 600000 : 45000;
      this.modelCooldowns.set(modelKey, Date.now() + cooldownMs);
      return "continue_model";
    }
    if (/_HTTP_(404|410)/i.test(msg)) {
      this.modelCooldowns.set(modelKey, Date.now() + 600000);
      return "continue_model";
    }
    if (/_HTTP_402/i.test(msg)) {
      this.providerFailures.set(providerKey, { count: 3, trippedAt: Date.now(), ttlMs: 600000 });
      if (verbose) {
        console.warn(`[ModelRouter] Provider '${providerKey}' billing/payment required (402); skipping remaining fallbacks for 10m. Reason:`, err.message);
      }
      return "break_provider";
    }
    if (/_HTTP_(401|403)/i.test(msg)) {
      this.providerFailures.set(providerKey, { count: 3, trippedAt: Date.now() });
      if (verbose) {
        console.warn(`[ModelRouter] Provider '${providerKey}' auth/quota failed; tripping circuit breaker. Reason:`, err.message);
      }
      return "break_provider";
    }
    if (/_HTTP_400/i.test(msg)) {
      if (verbose) {
        console.warn(`[ModelRouter] Provider '${providerKey}' (${candidateModel}) returned 400 Bad Request; circuit breaker not tripped. Reason:`, err.message);
      }
      return "continue_model";
    }
    const prev = this._getFailureState(providerKey);
    const nextCount = prev.count + 1;
    this.providerFailures.set(providerKey, {
      count: nextCount,
      trippedAt: nextCount >= 3 ? Date.now() : null
    });
    return "continue_model";
  }

  async routeAndExecute({ taskType = "FAST_HEURISTICS", prompt, messages = null, tools = null, context = {}, preferredProvider = null, signal = null, onFailover = null }) {
    const activeSignal = signal || context.signal || null;
    const failoverCb = typeof onFailover === "function" ? onFailover : (typeof context.onFailover === "function" ? context.onFailover : null);
    const maxRetries = Number.isInteger(context.maxTransientRetries) ? context.maxTransientRetries : undefined;
    if (activeSignal && activeSignal.aborted) {
      throw (activeSignal.reason instanceof Error
        ? activeSignal.reason
        : Object.assign(new Error("Aborted by caller"), { name: "AbortError", isUserAbort: true }));
    }
    const resolvedMessages = Array.isArray(messages) ? messages : (Array.isArray(context.messages) ? context.messages : null);
    const resolvedTools = Array.isArray(tools) ? tools : (Array.isArray(context.tools) ? context.tools : null);
    const hasMessages = Array.isArray(resolvedMessages) && resolvedMessages.length > 0;
    if (!hasMessages && (!prompt || typeof prompt !== "string")) {
      throw new Error("MODEL_ROUTER_ERROR: prompt must be a non-empty string or messages must be a non-empty array");
    }
    const effectivePrompt = (typeof prompt === "string" && prompt.length > 0)
      ? prompt
      : resolvedMessages.map((m) => `${m.role}: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content || "")}`).join("\n");
    if (this.callCount >= this.maxCallsPerSession || this.attemptCount >= this.maxAttemptsPerSession) {
      throw new Error(`LOOP_GUARD_TRIGGERED: Session limit (${this.maxCallsPerSession}) reached to protect credits`);
    }
    if (this.currentSpend >= this.budgetLimitMonthly) {
      throw new Error(`BUDGET_GUARD_TRIGGERED: Spend ($${this.currentSpend.toFixed(4)}) reached limit ($${this.budgetLimitMonthly})`);
    }

    const strictLiveCall = Boolean(this.strictLive || context.strictLive);
    const baseList = TASK_COMPLEXITY_ROUTING[taskType] || ["groq", "gemini", "local_inference"];
    const priorityList = preferredProvider
      ? [preferredProvider, ...baseList.filter((p) => p !== preferredProvider)]
      : baseList;

    let lastError = null;

    for (const providerKey of priorityList) {
      if (activeSignal && activeSignal.aborted) {
        throw (activeSignal.reason instanceof Error
          ? activeSignal.reason
          : Object.assign(new Error("Aborted by caller"), { name: "AbortError", isUserAbort: true }));
      }
      if (providerKey === "local_inference") continue;
      const adapter = this.adapters.get(providerKey);
      if (this._isCircuitOpen(providerKey)) continue;
      const prevCircuitState = this._getFailureState(providerKey);
      if (prevCircuitState.count >= 3) {
        this.providerFailures.set(providerKey, { count: 2, trippedAt: null });
      }

      if (adapter && adapter.isAvailable()) {
        const verbose = this._isVerbose(context);
        if (providerKey === "ollama" && !context.skipOllamaDiscovery) {
          await this.discoverOllamaModels();
        }
        const candidateModels = this.getCandidateModels(providerKey, taskType, context, preferredProvider);
        for (const candidateModel of candidateModels) {
          if (activeSignal && activeSignal.aborted) {
            throw (activeSignal.reason instanceof Error
              ? activeSignal.reason
              : Object.assign(new Error("Aborted by caller"), { name: "AbortError", isUserAbort: true }));
          }
          // Re-check circuit breaker inside candidateModels loop so tripped circuits skip remaining models immediately
          if (this._isCircuitOpen(providerKey)) break;
          if (this.attemptCount >= this.maxAttemptsPerSession) {
            throw new Error(`LOOP_GUARD_TRIGGERED: Attempt limit (${this.maxAttemptsPerSession}) reached to protect credits`);
          }
          const modelKey = `${providerKey}:${candidateModel}`;
          const unblockAt = this.modelCooldowns.get(modelKey) || 0;
          if (Date.now() < unblockAt) continue;

          try {
            const scopedContext = {
              ...context,
              signal: activeSignal,
              modelOverride: candidateModel,
              modelOverrideProvider: providerKey
            };
            const { result, latencyMs } = await this._executeWithTransientRetry(providerKey, candidateModel, () =>
              adapter.execute({
                prompt: effectivePrompt,
                messages: resolvedMessages,
                tools: resolvedTools,
                context: scopedContext,
                taskType,
                preferredProvider
              }),
              { verbose, signal: activeSignal, maxRetries }
            );
            this.callCount += 1;
            this.liveCallCount += 1;
            this.totalTokens += result.tokensUsed || 0;
            this.currentSpend += result.costEstimateUSD || 0;
            this.providerFailures.set(providerKey, { count: 0, trippedAt: null });
            this._recordProviderSuccess(providerKey, {
              latencyMs,
              rateLimits: result.rateLimits || null,
              model: result.model || candidateModel
            });
            const fallbackUsed = providerKey !== priorityList[0] || candidateModel !== candidateModels[0];
            const traceEntry = {
              timestamp: new Date().toISOString(),
              taskType,
              provider: result.provider || providerKey,
              model: result.model,
              tokensUsed: result.tokensUsed || 0,
              costEstimateUSD: result.costEstimateUSD || 0,
              latencyMs,
              fallbackUsed,
              isMockFallback: false
            };
            this.callHistory.push(traceEntry);
            return {
              ...result,
              content: result.content || "",
              toolCalls: Array.isArray(result.toolCalls) ? result.toolCalls : [],
              finishReason: result.finishReason || "stop",
              usage: result.usage || normalizeUsage(null, result.provider || providerKey, result.model),
              latencyMs,
              routedProvider: providerKey,
              fallbackUsed
            };
          } catch (err) {
            if (activeSignal && activeSignal.aborted) {
              throw err;
            }
            lastError = err;
            const action = this._handleModelFailure(providerKey, candidateModel, modelKey, err, { verbose });
            if (failoverCb) {
              try {
                failoverCb({
                  provider: providerKey,
                  model: candidateModel,
                  error: err?.message || String(err),
                  action
                });
              } catch (_) {}
            }
            if (action === "break_provider") break;
            if (verbose) {
              console.warn(`[ModelRouter] Provider '${providerKey}' (${candidateModel}) failed, attempting fallback... Reason:`, err.message);
            }
          }
        }
      }
    }

    const local = this.adapters.get("local_inference");
    if (!strictLiveCall && local && local.isAvailable()) {
      const localRes = await local.execute({ prompt: effectivePrompt, messages: resolvedMessages, tools: resolvedTools, context, taskType, preferredProvider });
      this.callCount += 1;
      this.fallbackCallCount += 1;
      this.callHistory.push({
        timestamp: new Date().toISOString(),
        taskType,
        provider: "local_inference",
        model: localRes.model,
        tokensUsed: 0,
        costEstimateUSD: 0,
        latencyMs: 0,
        fallbackUsed: true,
        isMockFallback: true
      });
      return {
        ...localRes,
        usage: localRes.usage || normalizeUsage(null, "local_inference", localRes.model),
        latencyMs: 0,
        routedProvider: "local_inference",
        fallbackUsed: true,
        primaryError: lastError ? lastError.message : "NO_PRIMARY_PROVIDER_AVAILABLE"
      };
    }

    throw new Error(`ALL_MODEL_PROVIDERS_FAILED: Last error: ${lastError ? lastError.message : "None available"}`);
  }

  async routeAndStream({ taskType = "FAST_HEURISTICS", prompt, messages = null, tools = null, context = {}, preferredProvider = null, onChunk = null, onToolCall = null, signal = null, onFailover = null }) {
    const activeSignal = signal || context.signal || null;
    const failoverCb = typeof onFailover === "function" ? onFailover : (typeof context.onFailover === "function" ? context.onFailover : null);
    const maxRetries = Number.isInteger(context.maxTransientRetries) ? context.maxTransientRetries : undefined;
    if (activeSignal && activeSignal.aborted) {
      throw (activeSignal.reason instanceof Error
        ? activeSignal.reason
        : Object.assign(new Error("Aborted by caller"), { name: "AbortError", isUserAbort: true }));
    }
    const resolvedMessages = Array.isArray(messages) ? messages : (Array.isArray(context.messages) ? context.messages : null);
    const resolvedTools = Array.isArray(tools) ? tools : (Array.isArray(context.tools) ? context.tools : null);
    const hasMessages = Array.isArray(resolvedMessages) && resolvedMessages.length > 0;
    if (!hasMessages && (!prompt || typeof prompt !== "string")) {
      throw new Error("MODEL_ROUTER_ERROR: prompt must be a non-empty string or messages must be a non-empty array");
    }
    const effectivePrompt = (typeof prompt === "string" && prompt.length > 0)
      ? prompt
      : resolvedMessages.map((m) => `${m.role}: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content || "")}`).join("\n");
    if (this.callCount >= this.maxCallsPerSession || this.attemptCount >= this.maxAttemptsPerSession) {
      throw new Error(`LOOP_GUARD_TRIGGERED: Session limit (${this.maxCallsPerSession}) reached to protect credits`);
    }
    if (this.currentSpend >= this.budgetLimitMonthly) {
      throw new Error(`BUDGET_GUARD_TRIGGERED: Spend ($${this.currentSpend.toFixed(4)}) reached limit ($${this.budgetLimitMonthly})`);
    }

    const { streamProviderCall } = require(path.resolve(__dirname, "../../src/cli/streamProvider"));
    const strictLiveCall = Boolean(this.strictLive || context.strictLive);
    const baseList = TASK_COMPLEXITY_ROUTING[taskType] || ["groq", "gemini", "local_inference"];
    const priorityList = preferredProvider
      ? [preferredProvider, ...baseList.filter((p) => p !== preferredProvider)]
      : baseList;

    let lastError = null;
    const timeoutMs = this.getEffectiveTimeoutMs(taskType, context);
    const maxOutputTokens = this.getDefaultMaxOutputTokens(taskType, context);

    for (const providerKey of priorityList) {
      if (activeSignal && activeSignal.aborted) {
        throw (activeSignal.reason instanceof Error
          ? activeSignal.reason
          : Object.assign(new Error("Aborted by caller"), { name: "AbortError", isUserAbort: true }));
      }
      if (providerKey === "local_inference") continue;
      const adapter = this.adapters.get(providerKey);
      if (this._isCircuitOpen(providerKey)) continue;
      const prevCircuitState = this._getFailureState(providerKey);
      if (prevCircuitState.count >= 3) {
        this.providerFailures.set(providerKey, { count: 2, trippedAt: null });
      }

      if (adapter && adapter.isAvailable()) {
        const verbose = this._isVerbose(context);
        if (providerKey === "ollama" && !context.skipOllamaDiscovery) {
          await this.discoverOllamaModels();
        }
        const candidateModels = this.getCandidateModels(providerKey, taskType, context, preferredProvider);
        for (const candidateModel of candidateModels) {
          if (activeSignal && activeSignal.aborted) {
            throw (activeSignal.reason instanceof Error
              ? activeSignal.reason
              : Object.assign(new Error("Aborted by caller"), { name: "AbortError", isUserAbort: true }));
          }
          // Re-check circuit breaker inside candidateModels loop so tripped circuits skip remaining models immediately
          if (this._isCircuitOpen(providerKey)) break;
          if (this.attemptCount >= this.maxAttemptsPerSession) {
            throw new Error(`LOOP_GUARD_TRIGGERED: Attempt limit (${this.maxAttemptsPerSession}) reached to protect credits`);
          }
          const modelKey = `${providerKey}:${candidateModel}`;
          const unblockAt = this.modelCooldowns.get(modelKey) || 0;
          if (Date.now() < unblockAt) continue;

          try {
            const { result, latencyMs } = await this._executeWithTransientRetry(providerKey, candidateModel, async () => {
              const reqSig = ModelRouter.createRequestSignal(timeoutMs, activeSignal);
              try {
                return await streamProviderCall({
                  provider: providerKey,
                  model: candidateModel,
                  prompt: effectivePrompt,
                  messages: resolvedMessages,
                  systemPrompt: context.systemPrompt,
                  tools: resolvedTools,
                  temperature: context.temperature ?? 0.2,
                  maxTokens: maxOutputTokens,
                  reasoningEffort: context.reasoningEffort,
                  jsonMode: context.jsonMode,
                  taskType,
                  onChunk,
                  onToolCall,
                  signal: reqSig.signal
                });
              } finally {
                reqSig.cleanup();
              }
            }, { verbose, signal: activeSignal, maxRetries });

            if (!result || (!result.content && (!Array.isArray(result.toolCalls) || result.toolCalls.length === 0))) {
              throw new Error(`${providerKey.toUpperCase()}_EMPTY_RESPONSE`);
            }

            this.callCount += 1;
            this.liveCallCount += 1;
            this.totalTokens += result.tokensUsed || 0;
            this.currentSpend += result.costEstimateUSD || 0;
            this.providerFailures.set(providerKey, { count: 0, trippedAt: null });
            this._recordProviderSuccess(providerKey, {
              latencyMs,
              rateLimits: result.rateLimits || null,
              model: result.model || candidateModel
            });
            const fallbackUsed = providerKey !== priorityList[0] || candidateModel !== candidateModels[0];
            this.callHistory.push({
              timestamp: new Date().toISOString(),
              taskType,
              provider: result.provider || providerKey,
              model: result.model || candidateModel,
              tokensUsed: result.tokensUsed || 0,
              costEstimateUSD: result.costEstimateUSD || 0,
              latencyMs,
              fallbackUsed,
              isMockFallback: false
            });
            return {
              ...result,
              content: result.content || "",
              toolCalls: Array.isArray(result.toolCalls) ? result.toolCalls : [],
              finishReason: result.finishReason || "stop",
              usage: result.usage || normalizeUsage(result.rawUsage, result.provider || providerKey, result.model || candidateModel),
              latencyMs,
              routedProvider: providerKey,
              fallbackUsed
            };
          } catch (err) {
            if (activeSignal && activeSignal.aborted) {
              throw err;
            }
            lastError = err;
            const action = this._handleModelFailure(providerKey, candidateModel, modelKey, err, { verbose });
            if (failoverCb) {
              try {
                failoverCb({
                  provider: providerKey,
                  model: candidateModel,
                  error: err?.message || String(err),
                  action
                });
              } catch (_) {}
            }
            if (action === "break_provider") break;
            if (verbose) {
              console.warn(`[ModelRouter] Stream provider '${providerKey}' (${candidateModel}) failed, attempting fallback... Reason:`, err.message);
            }
          }
        }
      }
    }

    const local = this.adapters.get("local_inference");
    if (!strictLiveCall && local && local.isAvailable()) {
      const localRes = await local.execute({ prompt: effectivePrompt, messages: resolvedMessages, tools: resolvedTools, context, taskType, preferredProvider });
      this.callCount += 1;
      this.fallbackCallCount += 1;
      this.callHistory.push({
        timestamp: new Date().toISOString(),
        taskType,
        provider: "local_inference",
        model: localRes.model,
        tokensUsed: 0,
        costEstimateUSD: 0,
        latencyMs: 0,
        fallbackUsed: true,
        isMockFallback: true
      });
      return {
        ...localRes,
        usage: localRes.usage || normalizeUsage(null, "local_inference", localRes.model),
        latencyMs: 0,
        routedProvider: "local_inference",
        fallbackUsed: true,
        primaryError: lastError ? lastError.message : "NO_PRIMARY_PROVIDER_AVAILABLE"
      };
    }

    throw new Error(`ALL_MODEL_PROVIDERS_FAILED: Last error: ${lastError ? lastError.message : "None available"}`);
  }
}

module.exports = {
  ModelRouter,
  PROVIDERS,
  TASK_COMPLEXITY_ROUTING,
  MODEL_TIERS,
  MODEL_FALLBACK_TIERS,
  normalizeUsage
};
