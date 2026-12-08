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
  OLLAMA: "ollama",
  CLAUDE: "anthropic",
  OPENAI: "openai",
  LOCAL_INFERENCE: "local_inference"
};

const TASK_COMPLEXITY_ROUTING = {
  ARCHITECTURAL_REASONING: ["gemini", "groq", "cloudflare", "anthropic", "openai", "cerebras", "nvidia", "ollama"],
  CODE_GENERATION: ["gemini", "groq", "cloudflare", "anthropic", "openai", "cerebras", "nvidia", "ollama"],
  FAST_HEURISTICS: ["groq", "gemini", "cloudflare", "cerebras", "nvidia", "ollama", "local_inference"],
  ROUTINE_ROUTING: ["gemini", "cloudflare", "groq", "cerebras", "ollama", "local_inference"]
};

const MODEL_TIERS = {
  gemini: {
    ARCHITECTURAL_REASONING: "gemini-2.5-flash",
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
    ARCHITECTURAL_REASONING: "mistralai/mistral-large-4-1t-a52b",
    CODE_GENERATION: "mistralai/mistral-large-4-1t-a52b",
    FAST_HEURISTICS: "mistralai/mistral-large-4-1t-a52b",
    ROUTINE_ROUTING: "mistralai/mistral-large-4-1t-a52b"
  },
  ollama: {
    ARCHITECTURAL_REASONING: process.env.GARUDA_OLLAMA_MODEL || "qwen2.5-coder:3b",
    CODE_GENERATION: process.env.GARUDA_OLLAMA_MODEL || "qwen2.5-coder:3b",
    FAST_HEURISTICS: process.env.GARUDA_OLLAMA_MODEL || "qwen2.5-coder:3b",
    ROUTINE_ROUTING: process.env.GARUDA_OLLAMA_MODEL || "qwen2.5-coder:3b"
  },
  anthropic: {
    ARCHITECTURAL_REASONING: "claude-3-5-sonnet-latest",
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
    ARCHITECTURAL_REASONING: ["gemini-2.5-flash"],
    CODE_GENERATION: ["gemini-2.5-flash"],
    FAST_HEURISTICS: ["gemini-3.5-flash-lite", "gemini-2.5-flash"],
    ROUTINE_ROUTING: ["gemini-3.5-flash-lite", "gemini-2.5-flash"]
  },
  groq: {
    ARCHITECTURAL_REASONING: ["openai/gpt-oss-120b", "openai/gpt-oss-20b"],
    CODE_GENERATION: ["qwen/qwen3.8-27b", "openai/gpt-oss-120b", "openai/gpt-oss-20b"],
    FAST_HEURISTICS: ["openai/gpt-oss-20b", "qwen/qwen3.8-27b"],
    ROUTINE_ROUTING: ["openai/gpt-oss-20b", "qwen/qwen3.8-27b"]
  }
};

function loadRootEnvIfNeeded() {
  if (process.env.GARUDA_OFFLINE_MODE === "true") return;
  if (process.env.GEMINI_API_KEY && process.env.GROQ_API_KEY) return;
  const envPath = path.resolve(__dirname, "../../.env");
  if (!fs.existsSync(envPath)) return;
  try {
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const match = line.match(/^([A-Za-z0-9_]+)=(.*)$/);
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
    this.maxCallsPerSession = options.maxCallsPerSession ?? 50;
    this.maxAttemptsPerSession = options.maxAttemptsPerSession ?? Math.max(this.maxCallsPerSession * 3, 15);
    this.timeoutMs = options.timeoutMs ?? 30000;
    this.strictLive = Boolean(options.strictLive);
    this.providerFailures = new Map();
    this.modelCooldowns = new Map(); // "provider:model" -> unblockTimestampMs
    this.callHistory = [];
    this.initBuiltInAdapters();
  }

  selectModel(provider, taskType) {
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

  initBuiltInAdapters() {
    this.registerAdapter("local_inference", {
      name: "GARUDA Local Cognitive Fallback",
      isAvailable: () => !this.strictLive,
      execute: async ({ prompt }) => ({
        provider: "local_inference",
        model: "garuda_local_fallback_v1",
        content: `LOCAL_FALLBACK_ONLY (no live provider reached): ${prompt.slice(0, 80)}`,
        tokensUsed: 0,
        costEstimateUSD: 0,
        isMockFallback: true
      })
    });

    if (process.env.GEMINI_API_KEY) {
      this.registerAdapter("gemini", {
        name: "Google Gemini 2.5 / 3.5 (Flash / Flash-Lite)",
        isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.GEMINI_API_KEY),
        execute: async ({ prompt, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) => {
          const model = this.resolveModel("gemini", taskType, context, preferredProvider);
          const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;
          const generationConfig = {
            temperature: context.temperature ?? 0.2,
            maxOutputTokens: context.maxOutputTokens ?? 2048
          };
          if (context.jsonMode) {
            generationConfig.responseMimeType = "application/json";
          }
          const body = {
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig
          };
          if (context.systemPrompt) {
            body.systemInstruction = { parts: [{ text: context.systemPrompt }] };
          }
          const res = await fetch(url, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(this.timeoutMs)
          });
          const rawBody = await res.text();
          let data = null;
          try { data = JSON.parse(rawBody); } catch (_) {}
          if (!res.ok) {
            throw new Error(`GEMINI_HTTP_${res.status}: ${data?.error?.message || rawBody.slice(0, 200) || res.statusText}`);
          }
          if (!data) {
            throw new Error("GEMINI_INVALID_JSON_RESPONSE");
          }
          const content = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
          if (!content) {
            throw new Error("GEMINI_EMPTY_RESPONSE");
          }
          const tokensUsed = data?.usageMetadata?.totalTokenCount || Math.ceil((prompt.length + content.length) / 4);
          return {
            provider: "gemini",
            model,
            content,
            tokensUsed,
            usage: normalizeUsage(data?.usageMetadata, "gemini", model),
            costEstimateUSD: Number(((tokensUsed / 1_000_000) * 0.5).toFixed(6)),
            isMockFallback: false
          };
        }
      });
    }

    if (process.env.GROQ_API_KEY) {
      this.registerAdapter("groq", {
        name: "Groq Ultra-Fast Inference",
        isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.GROQ_API_KEY),
        execute: async ({ prompt, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) => {
          const model = this.resolveModel("groq", taskType, context, preferredProvider);
          const messages = [];
          if (context.systemPrompt) {
            messages.push({ role: "system", content: context.systemPrompt });
          }
          messages.push({ role: "user", content: prompt });
          const isReasoningModel = /^openai\/gpt-oss/i.test(model);
          const requestedMaxTokens = context.maxOutputTokens ?? 2048;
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
          if (context.jsonMode && !isReasoningModel && /json/i.test(`${context.systemPrompt || ""} ${prompt}`)) {
            payload.response_format = { type: "json_object" };
          }

          const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${process.env.GROQ_API_KEY}`
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(this.timeoutMs)
          });
          const rawBody = await res.text();
          let data = null;
          try { data = JSON.parse(rawBody); } catch (_) {}
          if (!res.ok) {
            throw new Error(`GROQ_HTTP_${res.status}: ${data?.error?.message || rawBody.slice(0, 200) || res.statusText}`);
          }
          if (!data) {
            throw new Error("GROQ_INVALID_JSON_RESPONSE");
          }
          const content = data?.choices?.[0]?.message?.content?.trim();
          if (!content) {
            throw new Error("GROQ_EMPTY_RESPONSE");
          }
          const tokensUsed = data?.usage?.total_tokens || Math.ceil((prompt.length + content.length) / 4);
          return {
            provider: "groq",
            model,
            content,
            tokensUsed,
            usage: normalizeUsage(data?.usage, "groq", model),
            costEstimateUSD: Number(((tokensUsed / 1_000_000) * 0.2).toFixed(6)),
            isMockFallback: false
          };
        }
      });
    }

    if (process.env.ANTHROPIC_API_KEY) {
      this.registerAdapter("anthropic", {
        name: "Anthropic Claude",
        isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.ANTHROPIC_API_KEY),
        execute: async ({ prompt, context = {}, taskType = "ARCHITECTURAL_REASONING", preferredProvider = null }) => {
          const model = this.resolveModel("anthropic", taskType, context, preferredProvider);
          const res = await fetch("https://api.anthropic.com/v1/messages", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-api-key": process.env.ANTHROPIC_API_KEY,
              "anthropic-version": "2023-06-01"
            },
            body: JSON.stringify({
              model,
              max_tokens: context.maxOutputTokens ?? 2048,
              system: context.systemPrompt || undefined,
              messages: [{ role: "user", content: prompt }]
            }),
            signal: AbortSignal.timeout(this.timeoutMs)
          });
          const rawBody = await res.text();
          let data = null;
          try { data = JSON.parse(rawBody); } catch (_) {}
          if (!res.ok) {
            throw new Error(`ANTHROPIC_HTTP_${res.status}: ${data?.error?.message || rawBody.slice(0, 200) || res.statusText}`);
          }
          if (!data) {
            throw new Error("ANTHROPIC_INVALID_JSON_RESPONSE");
          }
          const content = data?.content?.map((b) => b.text || "").join("").trim();
          if (!content) throw new Error("ANTHROPIC_EMPTY_RESPONSE");
          const tokensUsed = (data?.usage?.input_tokens || 0) + (data?.usage?.output_tokens || 0);
          return {
            provider: "anthropic",
            model,
            content,
            tokensUsed,
            usage: normalizeUsage(data?.usage, "anthropic", model),
            costEstimateUSD: Number(((tokensUsed / 1_000_000) * 3.0).toFixed(6)),
            isMockFallback: false
          };
        }
      });
    }

    if (process.env.OPENAI_API_KEY) {
      this.registerAdapter("openai", {
        name: "OpenAI GPT",
        isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.OPENAI_API_KEY),
        execute: ({ prompt, context = {}, taskType = "CODE_GENERATION", preferredProvider = null }) =>
          this.executeOpenAICompatible({
            providerKey: "openai",
            endpoint: "https://api.openai.com/v1/chat/completions",
            apiKey: process.env.OPENAI_API_KEY,
            model: this.resolveModel("openai", taskType, context, preferredProvider),
            prompt,
            context,
            costPerMillionUSD: 2.5
          })
      });
    }

    if (process.env.CEREBRAS_API_KEY) {
      this.registerAdapter("cerebras", {
        name: "Cerebras Wafer-Scale Inference",
        isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.CEREBRAS_API_KEY),
        execute: ({ prompt, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) =>
          this.executeOpenAICompatible({
            providerKey: "cerebras",
            endpoint: "https://api.cerebras.ai/v1/chat/completions",
            apiKey: process.env.CEREBRAS_API_KEY,
            model: this.resolveModel("cerebras", taskType, context, preferredProvider),
            prompt,
            context,
            costPerMillionUSD: 0.1
          })
      });
    }

    if (process.env.NVIDIA_API_KEY) {
      this.registerAdapter("nvidia", {
        name: "NVIDIA NIM Inference",
        isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.NVIDIA_API_KEY),
        execute: ({ prompt, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) =>
          this.executeOpenAICompatible({
            providerKey: "nvidia",
            endpoint: "https://integrate.api.nvidia.com/v1/chat/completions",
            apiKey: process.env.NVIDIA_API_KEY,
            model: this.resolveModel("nvidia", taskType, context, preferredProvider),
            prompt,
            context,
            costPerMillionUSD: 0
          })
      });
    }

    if (process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID) {
      this.registerAdapter("cloudflare", {
        name: "Cloudflare Workers AI",
        isAvailable: () => !this.offlineMode && process.env.GARUDA_OFFLINE_MODE !== "true" && Boolean(process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID),
        execute: async ({ prompt, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) => {
          const model = this.resolveModel("cloudflare", taskType, context, preferredProvider);
          const messages = [];
          if (context.systemPrompt) messages.push({ role: "system", content: context.systemPrompt });
          messages.push({ role: "user", content: prompt });
          const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${process.env.CLOUDFLARE_ACCOUNT_ID}/ai/run/${model}`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`
            },
            body: JSON.stringify({
              messages,
              temperature: context.temperature ?? 0.2,
              max_tokens: context.maxOutputTokens ?? 2048
            }),
            signal: AbortSignal.timeout(this.timeoutMs)
          });
          const rawBody = await res.text();
          let data = null;
          try { data = JSON.parse(rawBody); } catch (_) {}
          if (!res.ok || (data && data.success === false)) {
            const errMsg = data?.errors?.[0]?.message || rawBody.slice(0, 200) || res.statusText;
            throw new Error(`CLOUDFLARE_HTTP_${res.status}: ${errMsg}`);
          }
          const rawResp = data?.result?.response;
          const content = typeof rawResp === "string"
            ? rawResp.trim()
            : (rawResp && typeof rawResp === "object" ? JSON.stringify(rawResp) : "");
          if (!content) throw new Error("CLOUDFLARE_EMPTY_RESPONSE");
          const tokensUsed = data?.result?.usage?.total_tokens || Math.ceil((prompt.length + content.length) / 4);
          return {
            provider: "cloudflare",
            model,
            content,
            tokensUsed,
            usage: normalizeUsage(data?.result?.usage, "cloudflare", model),
            costEstimateUSD: 0,
            isMockFallback: false
          };
        }
      });
    }

    this.registerAdapter("ollama", {
      name: "Ollama Local Free Inference",
      isAvailable: () => !this.offlineMode && !this.strictLive && process.env.GARUDA_OFFLINE_MODE !== "true" && process.env.GARUDA_OLLAMA_ENABLED !== "false",
      execute: async ({ prompt, context = {}, taskType = "FAST_HEURISTICS", preferredProvider = null }) => {
        const baseUrl = String(process.env.GARUDA_OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");
        const model = this.resolveModel("ollama", taskType, context, preferredProvider);
        const messages = [];
        if (context.systemPrompt) messages.push({ role: "system", content: context.systemPrompt });
        messages.push({ role: "user", content: prompt });
        const res = await fetch(`${baseUrl}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            messages,
            stream: false,
            options: { temperature: context.temperature ?? 0.2 }
          }),
          signal: AbortSignal.timeout(Math.min(this.timeoutMs, 15000))
        });
        const rawBody = await res.text();
        let data = null;
        try { data = JSON.parse(rawBody); } catch (_) {}
        if (!res.ok) {
          throw new Error(`OLLAMA_HTTP_${res.status}: ${data?.error || rawBody.slice(0, 200) || res.statusText}`);
        }
        const content = data?.message?.content?.trim();
        if (!content) throw new Error("OLLAMA_EMPTY_RESPONSE");
        const tokensUsed = (data?.prompt_eval_count || 0) + (data?.eval_count || 0) || Math.ceil((prompt.length + content.length) / 4);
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

  async executeOpenAICompatible({ providerKey, endpoint, apiKey, model, prompt, context = {}, costPerMillionUSD = 0 }) {
    const messages = [];
    if (context.systemPrompt) messages.push({ role: "system", content: context.systemPrompt });
    messages.push({ role: "user", content: prompt });
    const payload = {
      model,
      messages,
      temperature: context.temperature ?? 0.2,
      max_tokens: context.maxOutputTokens ?? 2048
    };
    if (context.jsonMode && /json/i.test(`${context.systemPrompt || ""} ${prompt}`)) {
      payload.response_format = { type: "json_object" };
    }
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(this.timeoutMs)
    });
    const rawBody = await res.text();
    let data = null;
    try { data = JSON.parse(rawBody); } catch (_) {}
    if (!res.ok) {
      throw new Error(`${providerKey.toUpperCase()}_HTTP_${res.status}: ${data?.error?.message || rawBody.slice(0, 200) || res.statusText}`);
    }
    if (!data) throw new Error(`${providerKey.toUpperCase()}_INVALID_JSON_RESPONSE`);
    const content = data?.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error(`${providerKey.toUpperCase()}_EMPTY_RESPONSE`);
    const tokensUsed = data?.usage?.total_tokens || Math.ceil((prompt.length + content.length) / 4);
    return {
      provider: providerKey,
      model,
      content,
      tokensUsed,
      usage: normalizeUsage(data?.usage, providerKey, model),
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

  async routeAndExecute({ taskType = "FAST_HEURISTICS", prompt, context = {}, preferredProvider = null }) {
    if (!prompt || typeof prompt !== "string") {
      throw new Error("MODEL_ROUTER_ERROR: prompt must be a non-empty string");
    }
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
      if (providerKey === "local_inference") continue;
      const adapter = this.adapters.get(providerKey);
      const failures = this.providerFailures.get(providerKey) || 0;
      if (failures >= 3) continue; // Circuit breaker: avoid burning retries on broken provider

      if (adapter && adapter.isAvailable()) {
        const candidateModels = this.getCandidateModels(providerKey, taskType, context, preferredProvider);
        for (const candidateModel of candidateModels) {
          if (this.attemptCount >= this.maxAttemptsPerSession) {
            throw new Error(`LOOP_GUARD_TRIGGERED: Attempt limit (${this.maxAttemptsPerSession}) reached to protect credits`);
          }
          const modelKey = `${providerKey}:${candidateModel}`;
          const unblockAt = this.modelCooldowns.get(modelKey) || 0;
          if (Date.now() < unblockAt) continue;

          const t0 = Date.now();
          this.attemptCount += 1;
          try {
            const scopedContext = {
              ...context,
              modelOverride: candidateModel,
              modelOverrideProvider: providerKey
            };
            const result = await adapter.execute({ prompt, context: scopedContext, taskType, preferredProvider });
            const latencyMs = Date.now() - t0;
            this.callCount += 1;
            this.liveCallCount += 1;
            this.totalTokens += result.tokensUsed || 0;
            this.currentSpend += result.costEstimateUSD || 0;
            this.providerFailures.set(providerKey, 0);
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
              usage: result.usage || normalizeUsage(null, result.provider || providerKey, result.model),
              latencyMs,
              routedProvider: providerKey,
              fallbackUsed
            };
          } catch (err) {
            lastError = err;
            const msg = String(err.message || "");
            if (/_HTTP_429/i.test(msg)) {
              // Cool down rate-limited model (45s for TPM/RPM, 10m if daily limit mentioned)
              const cooldownMs = /per day|daily/i.test(msg) ? 600000 : 45000;
              this.modelCooldowns.set(modelKey, Date.now() + cooldownMs);
            } else if (/_HTTP_404/i.test(msg)) {
              this.modelCooldowns.set(modelKey, Date.now() + 600000);
            } else if (/_HTTP_(401|402|403)/i.test(msg)) {
              // Auth or billing/quota failure affects the entire provider key: trip circuit breaker immediately
              this.providerFailures.set(providerKey, 3);
              console.warn(`[ModelRouter] Provider '${providerKey}' auth/quota failed; tripping circuit breaker. Reason:`, err.message);
              break;
            } else {
              this.providerFailures.set(providerKey, (this.providerFailures.get(providerKey) || 0) + 1);
            }
            console.warn(`[ModelRouter] Provider '${providerKey}' (${candidateModel}) failed, attempting fallback... Reason:`, err.message);
          }
        }
      }
    }

    const local = this.adapters.get("local_inference");
    if (!strictLiveCall && local && local.isAvailable()) {
      const localRes = await local.execute({ prompt, context, taskType, preferredProvider });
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
  normalizeUsage
};
