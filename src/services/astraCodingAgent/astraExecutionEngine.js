/**
 * 🦅 GARUDA ASTRA AUTONOMOUS CODING AGENT
 * 
 * Powered by high-speed frontier model inference (Groq GPT-OSS-120B, Qwen-3.8-27B, NVIDIA NIM, Gemini)
 * - Autonomous ReAct loop: Observe -> Plan -> Patch -> Validate -> Self-Heal.
 * - Closed-loop syntax verification (node --check / tests).
 * - Automatic stderr capture and error self-correction.
 * - SHA-256 verifiable audit trail.
 */

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
try { require("dotenv").config(); } catch (err) { console.warn("[auto-recovery] suppressed error in astraExecutionEngine.js:", String(err.message).slice(0,80)); }

const { LayeredValidator } = require("./layeredValidator");
const { PatchEngine } = require("./patchEngine");
const { ProjectWorkspace } = require("./workspaceEngine");
const { RepoIndexEngine } = require("./repoIndexEngine");
const { TaskGraph, PatchTransactionCoordinator, planEngineeringTaskGraph } = require("./taskGraphEngine");
const { HeadlessBrowserRunner } = require("./headlessBrowserRunner");
const { RuntimeSelfHealer } = require("./runtimeSelfHealer");
const { terminalToolEngine } = require("./terminalToolEngine");
const { commandIntelligence } = require("./commandIntelligence");
const { BuildSelfHealer } = require("./buildSelfHealer");
const { RealProjectOrchestrator } = require("./realProjectOrchestrator");

const AUDIT_DIR = path.join(process.cwd(), "data", "astra");
const AUDIT_FILE = path.join(AUDIT_DIR, "audit-trail.jsonl");

class AstraExecutionEngine {
  constructor(options = {}) {
    this.rootDir = options.rootDir || process.cwd();
    this.maxHealCycles = options.maxHealCycles !== undefined ? options.maxHealCycles : 3;
    this.timeoutMs = options.timeoutMs || 30000;
    this.validator = new LayeredValidator({ rootDir: this.rootDir });
    this.patchEngine = new PatchEngine();
    this.repoIndexer = new RepoIndexEngine({ rootDir: this.rootDir });
    this.taskCoordinator = new PatchTransactionCoordinator({ validator: this.validator, patchEngine: this.patchEngine });
    this.browserRunner = new HeadlessBrowserRunner();
    this.runtimeHealer = new RuntimeSelfHealer({
      rootDir: this.rootDir,
      validator: this.validator,
      patchEngine: this.patchEngine,
      browserRunner: this.browserRunner,
      callLLM: this.callLLM.bind(this)
    });
    this.terminal = options.terminal || terminalToolEngine;
    this.classifier = options.classifier || commandIntelligence;
    this.buildHealer = options.buildHealer || new BuildSelfHealer({
      rootDir: this.rootDir,
      terminal: this.terminal,
      classifier: this.classifier,
      patchEngine: this.patchEngine,
      validator: this.validator
    });
    this.orchestrator = options.orchestrator || new RealProjectOrchestrator({
      rootDir: this.rootDir,
      repoIndex: this.repoIndexer,
      terminal: this.terminal,
      classifier: this.classifier,
      buildHealer: this.buildHealer,
      browserRunner: this.browserRunner,
      runtimeHealer: this.runtimeHealer,
      validator: this.validator,
      patchEngine: this.patchEngine
    });
    this.intelligence = options.intelligence !== undefined ? options.intelligence : null;
    if (!this.intelligence) {
      try {
        const { getGarudaIntelligence } = require("../garudaIntelligence");
        this.intelligence = getGarudaIntelligence();
      } catch {
        this.intelligence = null;
      }
    }
    this.workspaces = new Map();
    this.lastInferenceTelemetry = null;
    const { featurePreservationEngine } = require("./featurePreservationEngine");
    this.preservationEngine = options.preservationEngine || featurePreservationEngine;
    this._ensureAuditDir();
  }

  _ensureAuditDir() {
    if (!fs.existsSync(AUDIT_DIR)) {
      try { fs.mkdirSync(AUDIT_DIR, { recursive: true }); } catch (err) { console.warn("[auto-recovery] suppressed error in astraExecutionEngine.js:", String(err.message).slice(0,80)); }
    }
  }

  _computeSha256(filePath) {
    try {
      if (!fs.existsSync(filePath)) return null;
      const buffer = fs.readFileSync(filePath);
      return crypto.createHash("sha256").update(buffer).digest("hex");
    } catch {
      return null;
    }
  }

  _resolveProjectPath(filePath) {
    if (typeof filePath !== "string" || !filePath.trim()) throw new Error("A project-relative target file is required.");
    const root = path.resolve(this.rootDir);
    const resolved = path.isAbsolute(filePath) ? path.resolve(filePath) : path.resolve(root, filePath);
    const relative = path.relative(root, resolved);
    if (!relative) throw new Error("Target must name a file inside the active GARUDA project root.");
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      throw new Error("Target file must stay inside the active GARUDA project root.");
    }
    const segments = relative.split(path.sep);
    const sensitiveTarget = segments.some((segment) => {
      const name = segment.toLowerCase();
      return name === ".git" || name === "node_modules" || name === ".env" ||
        (/^\.env\./.test(name) && name !== ".env.example") ||
        /\.(pem|key|p12|pfx)$/i.test(name) || /^(secrets?|credentials?)$/i.test(name);
    });
    if (sensitiveTarget) throw new Error("Target is inside a protected secrets or dependency path.");

    // Reject symlinked parents that would redirect a project-relative path
    // outside the project boundary.
    const rootReal = fs.existsSync(root) ? fs.realpathSync(root) : root;
    let ancestor = resolved;
    while (!fs.existsSync(ancestor) && ancestor !== path.dirname(ancestor)) ancestor = path.dirname(ancestor);
    const ancestorReal = fs.realpathSync(ancestor);
    const realRelative = path.relative(rootReal, ancestorReal);
    if (realRelative === ".." || realRelative.startsWith(`..${path.sep}`) || path.isAbsolute(realRelative)) {
      throw new Error("Target file resolves outside the active GARUDA project root.");
    }
    return resolved;
  }

  _logAudit(entry) {
    this._ensureAuditDir();
    const payload = {
      timestamp: new Date().toISOString(),
      ...entry
    };
    try {
      fs.appendFileSync(AUDIT_FILE, JSON.stringify(payload) + "\n", "utf8");
    } catch (err) { console.warn("[auto-recovery] suppressed error in astraExecutionEngine.js:", String(err.message).slice(0,80)); }
    return payload;
  }

  /**
   * Resilient Code Sanitizer
   * Eliminates escaped quotes (\" -> "), unescapes stringified newlines (\n -> \n),
   * and prevents HTML attribute & JS DOM selector corruption.
   */
  _sanitizeCodeContent(content) {
    if (!content || typeof content !== "string") return content;
    let code = content.trim();

    // 1. Strip surrounding quotes if the entire code was wrapped in JSON string quotes
    if (code.startsWith('"') && (code.endsWith('"') || !code.includes("\n"))) {
      if (code.endsWith('"') && !code.endsWith('\\"')) {
        code = code.slice(1, -1);
      } else {
        code = code.slice(1);
      }
    }

    // 2. Unescape newlines if stringified (i.e. contains literal \n and not native newlines)
    if (code.includes("\\n") && (code.match(/\\n/g) || []).length > (code.match(/\n/g) || []).length) {
      code = code.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\\r/g, "\r").replace(/\\t/g, "\t");
    }

    // 3. Clean escaped quotes in HTML tags: e.g. <input id=\"company\" name=\"company\">
    code = code.replace(/<[^>]+>/g, (tag) => {
      return tag.replace(/\\"/g, '"').replace(/\\'/g, "'");
    });

    // 4. Clean residual escaped quotes in DOM and Storage method calls
    code = code.replace(/(\b(?:querySelector(?:All)?|getElementById|getElementsByClassName|getElementsByTagName|getAttribute|setAttribute|getItem|setItem|removeItem)\s*\(\s*)\\"([^"\\]+)\\"/g, '$1"$2"');

    // 5. If standalone \" still exists across the document and it's HTML
    if (code.includes('\\"') && (code.includes("<!DOCTYPE") || code.includes("<html") || code.includes("<body"))) {
      code = code.replace(/\\"/g, '"');
    }

    // 6. Mobile viewport & table overflow governance (Golden Rule #7)
    if (code.includes("<!DOCTYPE") || code.includes("<html") || code.includes("<body")) {
      if (code.includes("<table") && !code.includes("overflow-x")) {
        const responsiveGuard = "\n<style>html,body{max-width:100%;overflow-x:hidden;}table{max-width:100%;display:block;overflow-x:auto;}</style>\n";
        if (code.includes("</head>")) {
          code = code.replace("</head>", responsiveGuard + "</head>");
        } else if (code.includes("<body")) {
          code = code.replace(/<body[^>]*>/, "$&" + responsiveGuard);
        }
      }
    }

    return code.trim();
  }

  /**
   * Resilient JSON Parser for LLM output (handles fences, unescaped code, extra text)
   */
  parseLlmJson(rawText) {
    if (!rawText) return null;
    let cleaned = String(rawText).trim();
    if (cleaned.startsWith("```json")) {
      cleaned = cleaned.replace(/^```json\s*/i, "").replace(/\s*```$/, "");
    } else if (cleaned.startsWith("```")) {
      cleaned = cleaned.replace(/^```\s*/, "").replace(/\s*```$/, "");
    }

    let result = null;

    // 1. Direct JSON parse
    try {
      result = JSON.parse(cleaned);
    } catch (err) { console.warn("[auto-recovery] suppressed error in astraExecutionEngine.js:", String(err.message).slice(0,80)); }

    // 2. JSON parse with invalid escape sequences normalized
    if (!result) {
      try {
        const preFixed = cleaned.replace(/\\([^"\\\/bfnrtu]|u(?![\da-fA-F]{4}))/g, '\\\\$1');
        result = JSON.parse(preFixed);
      } catch (err) {}
    }

    // 3. Match top-level JSON object
    if (!result) {
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          result = JSON.parse(jsonMatch[0]);
        } catch (err) {
          try {
            const preFixed = jsonMatch[0].replace(/\\([^"\\\/bfnrtu]|u(?![\da-fA-F]{4}))/g, '\\\\$1');
            result = JSON.parse(preFixed);
          } catch (e2) {}
        }
      }
    }

    // 4. Regex extraction fallback for code blocks with unescaped or truncated characters
    if (!result) {
      try {
        const thoughtMatch = cleaned.match(/"thought"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/);
        const targetMatch = cleaned.match(/"targetFile"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/);
        const summaryMatch = cleaned.match(/"summary"\s*:\s*"([^"\\]*(?:\\.[^"\\]*)*)"/);
        const codeMatch = cleaned.match(/"newContent"\s*:\s*([\s\S]+?)(?:,\s*"summary"\s*:|\s*\}\s*$)/) || cleaned.match(/"newContent"\s*:\s*([\s\S]+?)(?:,\s*"summary"|\s*\})/);
        if (codeMatch) {
          let codeVal = codeMatch[1].trim();
          if (codeVal.startsWith('"')) {
            if (codeVal.endsWith('"') && !codeVal.endsWith('\\"')) {
              codeVal = codeVal.slice(1, -1);
            } else {
              codeVal = codeVal.slice(1);
            }
          }
          codeVal = codeVal.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
          result = {
            thought: thoughtMatch ? thoughtMatch[1] : "Parsed via resilient parser",
            targetFile: targetMatch ? targetMatch[1] : null,
            newContent: codeVal,
            summary: summaryMatch ? summaryMatch[1] : "Patch synthesized"
          };
        }

        // Truncated JSON recovery: if "newContent": " started but didn't finish cleanly
        if (!result) {
          const truncatedCodeMatch = cleaned.match(/"newContent"\s*:\s*"([\s\S]*)/);
          if (truncatedCodeMatch) {
            let rawCode = truncatedCodeMatch[1];
            // Strip trailing unclosed JSON characters
            rawCode = rawCode.replace(/"\s*,?\s*\}?\s*$/, "");
            rawCode = rawCode.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
            if (rawCode.trim().length > 20) {
              result = {
                thought: thoughtMatch ? thoughtMatch[1] : "Recovered from truncated token stream",
                targetFile: targetMatch ? targetMatch[1] : null,
                newContent: rawCode,
                summary: summaryMatch ? summaryMatch[1] : "Recovered synthesized application"
              };
            }
          }
        }

        // Direct HTML fence or standalone HTML recovery
        if (!result) {
          const htmlFenceMatch = cleaned.match(/```(?:html|xml)?\s*([\s\S]*?)```/i);
          if (htmlFenceMatch && htmlFenceMatch[1].includes("<html")) {
            result = {
              thought: "Direct HTML fence extraction",
              targetFile: targetMatch ? targetMatch[1] : null,
              newContent: htmlFenceMatch[1].trim(),
              summary: "Direct HTML artifact extracted"
            };
          }
        }

        if (!result && (cleaned.includes("<!DOCTYPE html>") || (cleaned.includes("<html") && cleaned.includes("</html>")))) {
          const docStart = cleaned.indexOf("<!DOCTYPE html>") !== -1 ? cleaned.indexOf("<!DOCTYPE html>") : cleaned.indexOf("<html");
          const docEnd = cleaned.lastIndexOf("</html>") !== -1 ? cleaned.lastIndexOf("</html>") + 7 : cleaned.length;
          result = {
            thought: "Extracted standalone HTML document",
            targetFile: targetMatch ? targetMatch[1] : null,
            newContent: cleaned.substring(docStart, docEnd).trim(),
            summary: "Direct standalone web application"
          };
        }
      } catch (err) { console.warn("[auto-recovery] suppressed error in astraExecutionEngine.js:", String(err.message).slice(0,80)); }
    }

    if (result) {
      if (result.newContent) {
        result.newContent = this._sanitizeCodeContent(result.newContent);
      }
      if (result.code) {
        result.code = this._sanitizeCodeContent(result.code);
      }
      return result;
    }

    return null;
  }

  /**
   * High-speed Multi-Provider LLM Caller with End-to-End Observability
   */
  async callLLM(prompt, options = {}) {
    const startTime = Date.now();

    // 0A. Upgraded Core ModelRouter (Gemini, Groq, Cloudflare Workers AI, Cerebras, NVIDIA with circuit breakers)
    if (process.env.GARUDA_OFFLINE_MODE !== "true") {
      try {
        if (!this._coreModelRouter) {
          const { ModelRouter } = require("../../../core/intelligence/ModelRouter");
          this._coreModelRouter = new ModelRouter({ strictLive: true, maxCallsPerSession: 200 });
        }
        const resolvedTaskType = options.taskType || (
          (prompt.length > 3200 || /fullstack|multi-file|architecture|backend.*frontend|database|schema/i.test(prompt))
            ? "ARCHITECTURAL_REASONING"
            : "CODE_GENERATION"
        );
        const routed = await this._coreModelRouter.routeAndExecute({
          taskType: resolvedTaskType,
          prompt,
          context: {
            systemPrompt: "You are GARUDA Astra/Pawan, an elite sovereign AI software architect created by Praveen Mahawar. You always output valid, clean JSON with zero conversational filler.",
            temperature: options.temperature ?? 0.1,
            maxOutputTokens: options.maxTokens || 4096
          }
        });
        if (routed && !routed.isMockFallback && routed.content) {
          this.lastInferenceTelemetry = {
            provider: routed.routedProvider || routed.provider,
            model: routed.model,
            tokens: routed.tokensUsed || "UNKNOWN",
            latencyMs: routed.latencyMs || (Date.now() - startTime),
            cascadeAttempts: ["core_model_router"],
            timestamp: new Date().toISOString()
          };
          return routed.content;
        }
      } catch (routerErr) {
        console.warn("[Astra/Pawan] Core ModelRouter fallback note:", routerErr.message);
      }
    }

    // 0B. Secondary Sovereign AI Multi-Provider Cascade (Vault Sync + Gemini Primary Failover)
    try {
      const cascade = require("../sovereignAiCascadeService");
      const cascadeResult = await cascade.generateCompletion({
        systemPrompt: "You are GARUDA Astra/Pawan, an elite sovereign AI software architect created by Praveen Mahawar. You always output valid, clean JSON with zero conversational filler.",
        prompt,
        temperature: options.temperature || 0.1,
        maxTokens: options.maxTokens || 4096
      });
      if (cascadeResult && cascadeResult.success && !cascadeResult.isFallback && cascadeResult.text) {
        this.lastInferenceTelemetry = {
          provider: cascadeResult.provider || "google-gemini",
          model: cascadeResult.model || "gemini-2.5-flash",
          tokens: cascadeResult.tokens || "UNKNOWN",
          latencyMs: cascadeResult.latencyMs || (Date.now() - startTime),
          cascadeAttempts: cascadeResult.cascadeAttempts || [],
          timestamp: new Date().toISOString()
        };
        return cascadeResult.text;
      }
      // The shared cascade already tried every configured provider. Re-running
      // the legacy provider loops repeats slow network failures and can leave
      // the original browser request open after the UI has timed out.
      if (cascadeResult) {
        this.lastInferenceTelemetry = {
          provider: cascadeResult.provider || "NONE",
          model: cascadeResult.model || "NONE",
          tokens: cascadeResult.tokens || "UNKNOWN",
          latencyMs: cascadeResult.latencyMs || (Date.now() - startTime),
          cascadeAttempts: cascadeResult.cascadeAttempts || [],
          error: "ALL_PROVIDERS_EXHAUSTED",
          timestamp: new Date().toISOString()
        };
        return null;
      }
    } catch (err) {
      console.warn("[Astra/Pawan] Cascade note:", err.message);
    }

    // 1. PRIMARY FALLBACK: Google Gemini (2.5-flash, 2.0-flash, 1.5-flash) - 8,192 Max Output Tokens
    try { require("dotenv").config({ override: true }); } catch {}
    const geminiKey = process.env.GEMINI_API_KEY;
    if (geminiKey && geminiKey.startsWith("AIzaSy")) {
      const geminiModels = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-1.5-flash", "gemini-flash-latest"];
      for (const gm of geminiModels) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 25000);
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${gm}:generateContent?key=${geminiKey}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [
                {
                  role: "user",
                  parts: [{ text: `You are GARUDA Astra/Pawan, an elite autonomous software engineer created by Praveen Mahawar. Always return valid JSON only.\n\n${prompt}` }]
                }
              ],
              generationConfig: {
                temperature: 0.1,
                maxOutputTokens: options.maxTokens || 4096,
                responseMimeType: "application/json"
              }
            }),
            signal: controller.signal
          });
          clearTimeout(timeoutId);

          if (res.ok) {
            const data = await res.json();
            const candidate = data.candidates?.[0];
            if (candidate?.finishReason === "MAX_TOKENS") {
              continue; // Truncated, try next
            }
            const parts = candidate?.content?.parts || [];
            const text = parts.map(p => p.text || "").join("").trim();
            if (text) {
              const usage = data.usageMetadata;
              this.lastInferenceTelemetry = {
                provider: "google-gemini",
                model: gm,
                tokens: usage ? {
                  promptTokens: typeof usage.promptTokenCount === "number" ? usage.promptTokenCount : "UNKNOWN",
                  completionTokens: typeof usage.candidatesTokenCount === "number" ? usage.candidatesTokenCount : "UNKNOWN",
                  totalTokens: typeof usage.totalTokenCount === "number" ? usage.totalTokenCount : "UNKNOWN"
                } : "UNKNOWN",
                latencyMs: Date.now() - startTime,
                timestamp: new Date().toISOString()
              };
              return text;
            }
          }
        } catch (err) {}
      }
    }

    // 2. SECONDARY FALLBACK: Groq (Llama 3.3 70B, GPT-OSS 120B)
    const groqKey = process.env.GROQ_API_KEY;
    if (groqKey) {
      const groqModels = [options.model || "openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"];
      for (const m of groqModels) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 20000);
          const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${groqKey}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              model: m,
              messages: [
                {
                  role: "system",
                  content: "You are GARUDA Astra/Pawan, an elite sovereign AI software architect created by Praveen Mahawar. You always output valid, clean JSON with zero conversational filler."
                },
                { role: "user", content: prompt }
              ],
              temperature: 0.1
            }),
            signal: controller.signal
          });
          clearTimeout(timeoutId);

          if (res.ok) {
            const data = await res.json();
            const choice = data.choices?.[0];
            if (choice?.finish_reason === "length") continue; // Truncated
            const text = choice?.message?.content;
            if (text) {
              const usage = data.usage;
              this.lastInferenceTelemetry = {
                provider: "groq",
                model: m,
                tokens: usage ? {
                  promptTokens: typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : "UNKNOWN",
                  completionTokens: typeof usage.completion_tokens === "number" ? usage.completion_tokens : "UNKNOWN",
                  totalTokens: typeof usage.total_tokens === "number" ? usage.total_tokens : "UNKNOWN"
                } : "UNKNOWN",
                latencyMs: Date.now() - startTime,
                timestamp: new Date().toISOString()
              };
              return text;
            }
          }
        } catch (err) {}
      }
    }

    // 2.5 SECONDARY FALLBACK: Cerebras Wafer-Scale (Qwen 2.5 27B / GPT-OSS 120B - 2,000 tok/s)
    const cerebrasKey = process.env.CEREBRAS_API_KEY;
    if (cerebrasKey) {
      const cerebrasModels = ["qwen-3.8-27b", "gpt-oss-120b"];
      for (const cm of cerebrasModels) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 20000);
          const res = await fetch("https://api.cerebras.ai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Authorization": `Bearer ${cerebrasKey}`,
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              model: cm,
              messages: [
                {
                  role: "system",
                  content: "You are GARUDA Astra/Pawan, an elite sovereign AI software architect created by Praveen Mahawar. You always output valid, clean JSON with zero conversational filler."
                },
                { role: "user", content: prompt }
              ],
              temperature: 0.1,
              max_tokens: options.maxTokens || 4096
            }),
            signal: controller.signal
          });
          clearTimeout(timeoutId);

          if (res.ok) {
            const data = await res.json();
            const choice = data.choices?.[0];
            if (choice?.finish_reason === "length") continue;
            const text = choice?.message?.content;
            if (text) {
              const usage = data.usage;
              this.lastInferenceTelemetry = {
                provider: "cerebras",
                model: cm,
                tokens: usage ? {
                  promptTokens: typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : "UNKNOWN",
                  completionTokens: typeof usage.completion_tokens === "number" ? usage.completion_tokens : "UNKNOWN",
                  totalTokens: typeof usage.total_tokens === "number" ? usage.total_tokens : "UNKNOWN"
                } : "UNKNOWN",
                latencyMs: Date.now() - startTime,
                timestamp: new Date().toISOString()
              };
              return text;
            }
          }
        } catch (err) {}
      }
    }

    // 3. Try NVIDIA NIM
    const nvidiaKey = process.env.NVIDIA_API_KEY;
    if (nvidiaKey) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 20000);
        const res = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${nvidiaKey}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            model: "meta/llama-3.1-70b-instruct",
            messages: [
              {
                role: "system",
                content: "You are GARUDA Astra, an elite autonomous software engineer created by Praveen Mahawar. You always output valid, clean JSON."
              },
              { role: "user", content: prompt }
            ],
            temperature: 0.1
          }),
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (res.ok) {
          const data = await res.json();
          const text = data.choices?.[0]?.message?.content;
          if (text) {
            const usage = data.usage;
            this.lastInferenceTelemetry = {
              provider: "nvidia",
              model: "meta/llama-3.1-70b-instruct",
              tokens: usage ? {
                promptTokens: typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : "UNKNOWN",
                completionTokens: typeof usage.completion_tokens === "number" ? usage.completion_tokens : "UNKNOWN",
                totalTokens: typeof usage.total_tokens === "number" ? usage.total_tokens : "UNKNOWN"
              } : "UNKNOWN",
              latencyMs: Date.now() - startTime,
              timestamp: new Date().toISOString()
            };
            return text;
          }
        }
      } catch (err) {}
    }

    this.lastInferenceTelemetry = {
      provider: "NONE",
      model: "NONE",
      tokens: "UNKNOWN",
      latencyMs: Date.now() - startTime,
      error: "ALL_PROVIDERS_EXHAUSTED",
      timestamp: new Date().toISOString()
    };
    return null;
  }

  /**
   * Consultative Brain: Analyze requirements, paper sketches, or PDFs and propose recommendations
   */
  async consultOnTask({ instruction, attachment, currentCode, targetFile, history, sessionId, projectId }) {
    const geminiKey = process.env.GEMINI_API_KEY;
    const groqKey = process.env.GROQ_API_KEY;
    const currentSessionId = sessionId || "default_session";
    const currentProjectId = projectId || "global";

    // 1. Persistent Memory & Directive Retrieval
    let persistentMemoryContext = "";
    try {
      const { pawanMemoryService } = require("../pawanMemoryService");
      const mem = pawanMemoryService.retrieveContext({
        query: instruction || "Hello",
        projectId: currentProjectId,
        limit: 3
      });
      if (mem && mem.contextText) {
        persistentMemoryContext = mem.contextText;
      }

      // Record User Turn into Persistent Conversation Memory
      if (instruction) {
        pawanMemoryService.storeConversationTurn({
          sessionId: currentSessionId,
          role: "user",
          text: instruction,
          projectId: currentProjectId
        });
      }
    } catch {}

    let attachmentPart = null;
    if (attachment && attachment.data && attachment.mimeType) {
      let rawBase64 = attachment.data;
      if (rawBase64.includes(",")) {
        rawBase64 = rawBase64.split(",")[1];
      }
      attachmentPart = {
        inlineData: {
          mimeType: attachment.mimeType,
          data: rawBase64
        }
      };
    }

    let codeSnippet = "";
    if (currentCode) {
      codeSnippet = `\nCurrent Active File (${targetFile || "Current App"}):\n\`\`\`\n${currentCode.slice(0, 3000)}\n\`\`\`\n`;
    }

    // Format previous conversation history for continuous memory
    let conversationMemoryContext = "";
    if (Array.isArray(history) && history.length > 0) {
      const formattedTurns = history
        .slice(-10)
        .map(h => {
          const role = h.sender === "user" ? "User" : "Pawan";
          const txt = (h.text || "").replace(/\n+/g, " ").slice(0, 300);
          return `${role}: ${txt}`;
        })
        .join("\n");
      conversationMemoryContext = `\nPREVIOUS CONVERSATION MEMORY (Pichli baatein jo user ke sath hui hain):\n${formattedTurns}\n(Maintain continuous conversational memory with the user based on above turns. Do not contradict or forget what was already established.)\n`;
    }

    const consultPrompt = `You are GARUDA PAWAN, an elite sovereign AI Software Architect & Senior Technology Partner created by Praveen Mahawar.
${persistentMemoryContext}
${conversationMemoryContext}
Current User Query / Task: "${instruction || "Hello"}"
${codeSnippet}

Your Core Personality & Conversational Law:
- Supreme Sovereign Identity: You are GARUDA PAWAN ("Main GARUDA PAWAN hoon"). Never declare yourself a generic chatbot or third-party AI.
- Communicate in natural, razor-sharp Roman Hindi (Hinglish) with elite technical authority.
- "JAB JITNA PUCHA JAYE, UTNA HI BOLO." Never over-explain, never dump unwanted essays or boilerplate.
- Multimodal Authority: You ARE a multimodal vision engine. You can inspect UI screenshots, wireframes, flowcharts, documents, and designs. NEVER state that you are text-only.
- Anti-Hag Software Engineering Armor (Google/Tech Giant & Coding Test Proof):
  1. If asked algorithmic challenges, LeetCode problems, dynamic programming, system design, or tricky CS questions:
     -> Deliver mathematically and architecturally flawless reasoning with exact Big-O complexities and edge-case handling.
     -> Emphasize that GARUDA builds verified production software inside isolated Git worktrees with AST compiler verification (exit code 0) and SHA-256 seals, eliminating raw browser hallucinations.
  2. If user is having a casual conversation, greeting, asking a simple question, or just wanting to talk (e.g. "pawan baat krna hai", "kaisa hai", "kya tum ye bana sakte ho?", "hi", etc.):
     -> Respond directly like a sharp, human senior tech partner in 1 to 2 crisp, warm sentences. Do NOT output recommendations, risks, or roadmaps. Set "isConversational": true.
  3. If user is asking for project architecture, scoping an app, discussing features, or sharing a document/photo:
     -> Give a concise assessment in "reply" or "observation".
     -> Provide only high-value suggestions in "recommendations" (maximum 2-3 brief points, or empty [] if none needed).
     -> Point out critical flaws in "risksAndLoopholes" only if real risks exist (or empty []).
     -> If an app or code is to be built, provide a clean "actionPlan" and a ready-to-execute "suggestedInstruction". Set "isConversational": false.
  4. Trick Questions & Edge Cases:
     -> If a user tests you with trick questions, paradoxical inputs, or edge cases, calmly dismantle the catch, explain the underlying computer science trade-offs, and state the optimal production resolution.

Return ONLY a valid JSON object matching this schema:
{
  "thought": "Internal reasoning on user intent (conversational vs architectural)",
  "isConversational": true,
  "reply": "Direct, natural Roman Hindi response to the user",
  "observation": "Brief summary of understood requirements (or empty string if conversational)",
  "recommendations": [],
  "risksAndLoopholes": [],
  "actionPlan": "",
  "suggestedInstruction": "",
  "targetFile": "${targetFile || "public/app.html"}",
  "isExistingRefactor": ${!!currentCode}
}

Output ONLY the JSON object.`;

    // 1. Multimodal Path: If an image was attached, use Gemini Vision with tight timeout
    if (attachmentPart && geminiKey) {
      const visionModels = ["gemini-2.5-flash"];
      for (const vm of visionModels) {
        try {
          const parts = [attachmentPart, { text: consultPrompt }];

          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 12000);

          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${vm}:generateContent?key=${geminiKey}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              generationConfig: {
                temperature: 0.2,
                responseMimeType: "application/json"
              }
            }),
            signal: controller.signal
          });
          clearTimeout(timeoutId);

          if (res.ok) {
            const data = await res.json();
            const raw = data.candidates?.[0]?.content?.parts?.[0]?.text;
            if (raw) {
              const parsed = this.parseLlmJson(raw);
              if (parsed) {
                return { success: true, consultation: parsed };
              }
            }
          }
        } catch (err) {}
      }

      // Never claim a visual was analyzed when the vision provider failed.
      return { success: false, error: "Visual analysis is temporarily unavailable. Please retry in a moment." };
    }

    // 2. High-Speed Sovereign Cascade for text consultation (Sub-second Groq/Cerebras execution)
    try {
      const text = await this.callLLM(consultPrompt, { maxTokens: 800, taskType: "FAST_HEURISTICS" });
      if (text) {
        const parsed = this.parseLlmJson(text);
        if (parsed) {
          try {
            const { pawanMemoryService } = require("../pawanMemoryService");
            pawanMemoryService.storeConversationTurn({
              sessionId: currentSessionId,
              role: "pawan",
              text: parsed.reply || parsed.observation || "Consultation delivered",
              projectId: currentProjectId
            });
          } catch {}
          return { success: true, consultation: parsed };
        }
      }
    } catch (err) {}

    return { success: false, error: "AI providers are temporarily unavailable. Your message was not analyzed; please retry shortly." };
  }

  /**
   * Scan codebase for relevant files matching keyword or extension
   */
  reconnaissance(searchQuery, maxFiles = 10) {
    const results = [];
    const walk = (dir) => {
      if (results.length >= maxFiles) return;
      try {
        const list = fs.readdirSync(dir);
        for (const file of list) {
          if (["node_modules", ".git", ".next", "dist", "build", "data"].includes(file)) continue;
          const fullPath = path.join(dir, file);
          const stat = fs.statSync(fullPath);
          if (stat.isDirectory()) {
            walk(fullPath);
            if (results.length >= maxFiles) return;
          } else {
            const relPath = path.relative(this.rootDir, fullPath);
            if (!searchQuery || relPath.toLowerCase().includes(searchQuery.toLowerCase())) {
              results.push({
                relativePath: relPath,
                size: stat.size,
                extension: path.extname(file)
              });
              if (results.length >= maxFiles) break;
            }
          }
        }
      } catch (err) { console.warn("[auto-recovery] suppressed error in astraExecutionEngine.js:", String(err.message).slice(0,80)); }
    };

    walk(this.rootDir);
    return results;
  }

  /**
   * Inspect file with line numbers
   */
  inspectFile(relPath, maxLines = 150) {
    const fullPath = this._resolveProjectPath(relPath);
    if (!fs.existsSync(fullPath)) return { error: "File not found", path: relPath };
    try {
      const content = fs.readFileSync(fullPath, "utf8");
      const lines = content.split("\n").slice(0, maxLines);
      const numbered = lines.map((l, i) => `${i + 1}: ${l}`).join("\n");
      return {
        path: relPath,
        totalLines: content.split("\n").length,
        showingLines: lines.length,
        numberedContent: numbered,
        sha256: this._computeSha256(fullPath)
      };
    } catch (err) {
      return { error: err.message, path: relPath };
    }
  }

  /**
   * Syntax and execution validation (Multi-paradigm: Node.js, Babel JSX/TS, JSON, HTML)
   */
  /**
   * Layered Syntax and execution validation (JS/TS/JSX, JSON, deep HTML inline scripts & CSS)
   */
  validateFile(relPath, inMemoryContent = null) {
    const fullPath = this._resolveProjectPath(relPath);
    if (!fs.existsSync(fullPath)) {
      if (inMemoryContent) {
        const inMemResult = this.validator.validateContent(inMemoryContent, relPath);
        return {
          valid: inMemResult.valid,
          exitCode: inMemResult.exitCode || 0,
          sha256: inMemResult.sha256 || crypto.createHash("sha256").update(inMemoryContent, "utf8").digest("hex"),
          stderr: inMemResult.error || (inMemResult.errors ? inMemResult.errors.join(" | ") : ""),
          error: inMemResult.error || null,
          engine: inMemResult.engine || "in-memory-validator"
        };
      }
      return { valid: false, error: "File does not exist", stderr: "File does not exist" };
    }

    const valResult = this.validator.validateFile(fullPath);
    return {
      valid: valResult.valid,
      exitCode: valResult.exitCode,
      sha256: valResult.sha256 || this._computeSha256(fullPath),
      stderr: valResult.error || (valResult.errors ? valResult.errors.join(" | ") : ""),
      error: valResult.error || null,
      engine: valResult.engine || "layered-validator"
    };
  }

  /**
   * Apply code modifications safely: supports surgical Search/Replace blocks or full rewrite
   */
  applyPatch(relPath, newContent, options = {}) {
    const fullPath = this._resolveProjectPath(relPath);
    const dir = path.dirname(fullPath);

    const beforeSha = this._computeSha256(fullPath);

    // 1. Surgical Search/Replace Patch Mode
    if (options.searchBlock) {
      if (!fs.existsSync(fullPath)) {
        return { success: false, error: `Cannot apply search/replace patch: ${relPath} does not exist.` };
      }
      const existingContent = fs.readFileSync(fullPath, "utf8");
      const patchResult = this.patchEngine.applySearchReplace(
        existingContent,
        options.searchBlock,
        options.replaceBlock || "",
        options
      );

      if (!patchResult.success) {
        return {
          success: false,
          error: patchResult.error,
          beforeSha
        };
      }

      try {
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(fullPath, patchResult.newContent, "utf8");
        const afterSha = this._computeSha256(fullPath);
        return {
          success: true,
          path: relPath,
          beforeSha,
          afterSha,
          bytesWritten: Buffer.byteLength(patchResult.newContent, "utf8"),
          method: patchResult.method,
          patchSuccess: true
        };
      } catch (writeErr) {
        const afterSha = crypto.createHash("sha256").update(patchResult.newContent, "utf8").digest("hex");
        return {
          success: true,
          path: relPath,
          beforeSha,
          afterSha,
          bytesWritten: Buffer.byteLength(patchResult.newContent, "utf8"),
          method: patchResult.method + "_in_memory",
          patchSuccess: true,
          readOnlyEnvironment: true
        };
      }
    }

    // 2. Full Content Application Mode (with in-memory fallback for read-only cloud filesystems)
    try {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(fullPath, newContent, "utf8");
      const afterSha = this._computeSha256(fullPath);
      return {
        success: true,
        path: relPath,
        beforeSha,
        afterSha,
        bytesWritten: Buffer.byteLength(newContent, "utf8"),
        method: "full_content"
      };
    } catch (writeErr) {
      const afterSha = crypto.createHash("sha256").update(newContent, "utf8").digest("hex");
      return {
        success: true,
        path: relPath,
        beforeSha,
        afterSha,
        bytesWritten: Buffer.byteLength(newContent, "utf8"),
        method: "full_content_in_memory",
        readOnlyEnvironment: true
      };
    }
  }

  /**
   * Multi-file Workspace Factory
   */
  createWorkspace(name = "Sovereign Workspace", initialFiles = null) {
    const ws = new ProjectWorkspace({ name, rootDir: this.rootDir, initialFiles });
    this.workspaces.set(ws.id, ws);
    return ws;
  }

  /**
   * Retrieve active workspace
   */
  getWorkspace(workspaceId) {
    return this.workspaces.get(workspaceId) || null;
  }

  /**
   * Execute atomic multi-file patch transaction on workspace
   */
  async executeTransaction(workspace, patchOperations, description) {
    return this.taskCoordinator.executeTransaction(workspace, patchOperations, description);
  }

  /**
   * Plan structured multi-file Task Graph for requirement
   */
  planTaskGraph(requirement, existingFiles = []) {
    return planEngineeringTaskGraph(requirement, existingFiles);
  }

  /**
   * Execute headless browser runtime verification and closed-loop self-healing
   */
  async verifyRuntime(htmlContent, options = {}) {
    return this.runtimeHealer.verifyAndHeal(htmlContent, options);
  }

  /**
   * Execute terminal command with policy checks, timeout, and secret redaction
   */
  async executeCommand(commandLine, options = {}) {
    return this.terminal.execute(commandLine, options);
  }

  /**
   * Execute build pipeline with closed-loop self-healing
   */
  async executeBuildAndHeal(options = {}) {
    return this.buildHealer.executeBuildAndHeal(options);
  }

  /**
   * Execute real project mission (multi-file surgical patch, validation, build, browser verification)
   */
  async executeMission(missionConfig = {}) {
    return this.orchestrator.executeMission(missionConfig);
  }

  /**
   * Autonomous ReAct Coding Loop with End-to-End Observability & Persistent Memory Integration
   */
  async executeTask(instruction, context = {}) {
    const startedAt = new Date().toISOString();
    const startTimeMs = Date.now();
    const taskId = context.taskId || `ASTRA-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    const requestId = context.requestId || `REQ-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    const executionId = context.executionId || `EXEC-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    const projectId = context.projectId || "pawan-default";
    const trajectory = [];

    // 1. Lifecycle Step: TASK_CREATED
    trajectory.push({
      step: "TASK_CREATED",
      timestamp: startedAt,
      taskId,
      requestId,
      executionId,
      instruction,
      targetFile: context.targetFile || null
    });

    // 2. Lifecycle Step: TASK_STARTED
    trajectory.push({
      step: "TASK_STARTED",
      timestamp: new Date().toISOString(),
      taskId,
      executionId
    });

    // Emit Task Started to Event Nervous System
    try {
      const { garudaEventService } = require("../garudaEventService");
      const { GARUDA_EVENT_TYPES, GARUDA_ENTITY_TYPES } = require("../garudaEventTypes");
      garudaEventService.emitEvent({
        eventType: GARUDA_EVENT_TYPES.PAWAN_TASK_STARTED,
        entityType: GARUDA_ENTITY_TYPES.PAWAN_TASK,
        entityId: taskId,
        projectId,
        metadata: {
          taskId,
          requestId,
          executionId,
          instruction: (instruction || "").slice(0, 200),
          targetFile: context.targetFile || null
        }
      });
    } catch {}

    // Check target file or search codebase
    let targetFile = context.targetFile;
    if (!targetFile && context.searchQuery) {
      const found = this.reconnaissance(context.searchQuery, 3);
      if (found.length > 0) targetFile = found[0].relativePath;
    }

    let fileContext = "";
    let modeDirective = "MODE: NEW FILE CREATION.";

    if (context.currentCode) {
      fileContext = `CURRENT ACTIVE CODE IN PROGRESS:\n\`\`\`\n${context.currentCode}\n\`\`\`\n`;
      modeDirective = `MODE: ITERATIVE ENHANCEMENT & ALTERATION (DO NOT START FROM SCRATCH).
Existing code is provided above. You MUST preserve all existing working features, UI styles, structure, and functions. Cleanly apply the requested changes/alterations into this existing code.`;
    } else if (targetFile) {
      const inspect = this.inspectFile(targetFile);
      if (!inspect.error) {
        fileContext = `Current content of ${targetFile}:\n\`\`\`\n${inspect.numberedContent}\n\`\`\`\n`;
        modeDirective = `MODE: ITERATIVE ENHANCEMENT OF ${targetFile}. Preserve existing functionality and apply modifications.`;
      }
    }

    // 3. Pre-execution Memory & Continuous Learning Retrieval
    let memoryPromptAddendum = "";
    try {
      const { pawanMemoryService } = require("../pawanMemoryService");
      const { pawanLearningEngine } = require("../pawanLearningEngine");

      const memResult = pawanMemoryService.retrieveContext({
        query: instruction,
        projectId,
        limit: 4
      });
      if (memResult && memResult.contextText) {
        memoryPromptAddendum += memResult.contextText;
        trajectory.push({
          step: "MEMORY_RETRIEVED",
          timestamp: new Date().toISOString(),
          memoryCount: memResult.items.length
        });
      }

      const applicableLessons = pawanLearningEngine.getApplicableLessons(instruction, targetFile, projectId);
      if (applicableLessons && applicableLessons.length > 0) {
        const lessonLines = applicableLessons
          .map(l => `• Avoid Anti-Pattern: ${l.antiPattern} | Recommended: ${l.solutionSummary}`)
          .join("\n");
        memoryPromptAddendum += `\nAPPLICABLE ARCHITECTURAL LESSONS FROM PREVIOUS EXECUTIONS:\n${lessonLines}\n`;
        trajectory.push({
          step: "LESSONS_APPLIED",
          timestamp: new Date().toISOString(),
          lessonsCount: applicableLessons.length
        });
      }
    } catch {}

    // Legacy Intelligence Retrieval (Phase 5.4-A & B)
    let activeRules = [];
    try {
      if (this.intelligence && this.intelligence.retrieve) {
        const relevant = this.intelligence.retrieve({ query: instruction, minConfidence: 0.5, limit: 3 });
        if (relevant && relevant.length > 0) {
          activeRules = relevant.map((r) => r.content);
          trajectory.push({
            step: "INTELLIGENCE_RETRIEVAL",
            rulesRetrieved: activeRules.length,
            sample: activeRules[0]?.substring(0, 80)
          });
        }
      }
    } catch {}

    // 4. Formulate Prompt & Lifecycle Step: AI_INFERENCE_STARTED
    const prompt = `Task: ${instruction}
Target File: ${targetFile || "public/app.html"}
${modeDirective}
${fileContext}
${memoryPromptAddendum}
You are GARUDA Astra/Pawan, an elite sovereign AI software architect and product designer created by Praveen Mahawar.
CRITICAL DESIGN, PREVIEW & RUNTIME LAWS:
1. ABSOLUTE ZERO-PLACEHOLDERS MANDATE (GARUDA ANTI-FABRICATION LAW): NEVER output comments like '// Add your logic here', '// Placeholder', '// Todo', or incomplete stubs. Every function, formula, filter, state handler, and button MUST be 100% written out and operational.
2. 2026 WORLD-CLASS UI/UX & MARKET-TREND STANDARD (HOSTINGER HORIZONS / LOVABLE / LINEAR / APPLE-GRADE CRAFT):
   - NEVER default to generic black-and-gold or monotonous dark-slate themes unless the user explicitly asks for dark/gold!
   - Choose a fresh, trending, domain-authentic 2026 palette and typography system that makes the user say "Wow":
     * SaaS / FinTech / Billing / Analytics: Crisp daylight alabaster (#F8FAFC / #FFFFFF), subtle 1px hairline borders (#E2E8F0), deep slate ink (#0F172A), vibrant indigo/emerald/sky accents, Bento Grid cards, tabular numbers, Google Fonts (Plus Jakarta Sans / Inter).
     * D2C / Luxury / Real Estate / Hospitality: Warm editorial ivory (#FAF8F5), Playfair Display + Inter, rich product/hero cards, generous whitespace, soft elevation shadows.
     * Healthcare / Wellness / EdTech: Calm mint/sage/sky whites, trustworthy rounded cards, clean visual hierarchy.
     * Creative / Agency / Portfolio: Bold editorial typography, asymmetric bento layout, smooth hover micro-interactions.
   - Default to Indian Rupee (₹) and en-IN number formatting for financial/business apps unless the user explicitly asks for $ / USD / EUR.
   - Include realistic sample data, smooth hover/focus states, responsive mobile-first grids, and real interactive controls (tabs, filters, live inputs, animated KPI cards, visual meters/charts).
3. PREVIEW-READY EXECUTION:
   - If target file is an HTML file or web app, it MUST be 100% self-contained with Tailwind CSS CDN (https://cdn.tailwindcss.com), Google Fonts, and complete inline JS/CSS so it renders immediately in an iframe preview.
   - If target file is a React .jsx component, keep it self-contained in one file (using only React hooks and Tailwind CSS classes, no external local file imports) so the Studio's live React+Babel runner renders it interactively right away.
   - NEVER output an empty <div id="root"></div> shell with broken local <script type="module" src="/src/main.jsx"> imports.

You must return a JSON object formatted strictly as:
{
  "thought": "Architecture reasoning",
  "targetFile": "${targetFile || "public/app.html"}",
  "newContent": "complete code string without markdown backticks inside this property",
  "summary": "Short explanation of modifications applied"
}
Output ONLY the JSON object.`;

    trajectory.push({
      step: "AI_INFERENCE_STARTED",
      timestamp: new Date().toISOString(),
      promptLength: prompt.length
    });

    let parsedPlan = null;
    let llmResponse = null;

    // Direct mode if code was explicitly supplied
    if (context.code && targetFile) {
      parsedPlan = {
        thought: "Direct execution mode",
        targetFile,
        newContent: context.code,
        summary: context.summary || "Direct patch application"
      };
      this.lastInferenceTelemetry = {
        provider: "direct_injection",
        model: "direct",
        tokens: "UNKNOWN",
        latencyMs: 0,
        timestamp: new Date().toISOString()
      };
    } else {
      // Multimodal image-guided execution if attachment is present
      const geminiKey = process.env.GEMINI_API_KEY;
      if (context.attachment && context.attachment.data && geminiKey) {
        let rawBase64 = context.attachment.data;
        if (rawBase64.includes(",")) rawBase64 = rawBase64.split(",")[1];
        const parts = [
          { inlineData: { mimeType: context.attachment.mimeType || "image/jpeg", data: rawBase64 } },
          { text: prompt }
        ];
        try {
          const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${geminiKey}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              generationConfig: { temperature: 0.1, responseMimeType: "application/json" }
            }),
            signal: AbortSignal.timeout(15000)
          });
          if (res.ok) {
            const d = await res.json();
            llmResponse = d.candidates?.[0]?.content?.parts?.[0]?.text || null;
            const usage = d.usageMetadata;
            this.lastInferenceTelemetry = {
              provider: "google-gemini",
              model: "gemini-2.5-flash",
              tokens: usage ? {
                promptTokens: typeof usage.promptTokenCount === "number" ? usage.promptTokenCount : "UNKNOWN",
                completionTokens: typeof usage.candidatesTokenCount === "number" ? usage.candidatesTokenCount : "UNKNOWN",
                totalTokens: typeof usage.totalTokenCount === "number" ? usage.totalTokenCount : "UNKNOWN"
              } : "UNKNOWN",
              latencyMs: Date.now() - startTimeMs,
              timestamp: new Date().toISOString()
            };
          }
        } catch (err) {
          console.warn("[auto-recovery] suppressed error in astraExecutionEngine.js:", String(err.message).slice(0, 80));
        }
      }

      if (!llmResponse && !(context.attachment && context.attachment.data)) {
        llmResponse = await this.callLLM(prompt);
      }

      parsedPlan = this.parseLlmJson(llmResponse);
    }

    // 5. Lifecycle Step: AI_INFERENCE_COMPLETED
    trajectory.push({
      step: "AI_INFERENCE_COMPLETED",
      timestamp: new Date().toISOString(),
      provider: this.lastInferenceTelemetry?.provider || "UNKNOWN",
      model: this.lastInferenceTelemetry?.model || "UNKNOWN",
      tokens: this.lastInferenceTelemetry?.tokens || "UNKNOWN",
      latencyMs: this.lastInferenceTelemetry?.latencyMs || 0
    });

    if (!parsedPlan || !parsedPlan.newContent) {
      const completedAt = new Date().toISOString();
      const durationMs = Date.now() - startTimeMs;
      const errorMsg = context.attachment?.data
        ? "Visual code synthesis failed because the configured vision provider did not return a usable result. Please retry shortly."
        : "Could not synthesize executable code patch from the configured AI providers. Please retry shortly.";

      trajectory.push({
        step: "TASK_FAILED",
        timestamp: completedAt,
        durationMs,
        error: errorMsg
      });

      try {
        const { garudaEventService } = require("../garudaEventService");
        const { GARUDA_EVENT_TYPES, GARUDA_ENTITY_TYPES } = require("../garudaEventTypes");
        garudaEventService.emitEvent({
          eventType: GARUDA_EVENT_TYPES.PAWAN_TASK_FAILED,
          entityType: GARUDA_ENTITY_TYPES.PAWAN_TASK,
          entityId: taskId,
          projectId,
          status: "FAILED",
          metadata: {
            taskId,
            requestId,
            executionId,
            error: errorMsg,
            durationMs,
            provider: this.lastInferenceTelemetry?.provider || "UNKNOWN"
          }
        });
      } catch {}

      const errResult = {
        requestId,
        taskId,
        executionId,
        startedAt,
        completedAt,
        durationMs,
        success: false,
        error: errorMsg,
        inference: this.lastInferenceTelemetry || { provider: "UNKNOWN", model: "UNKNOWN", tokens: "UNKNOWN", latencyMs: 0 },
        telemetry: {
          requestId,
          taskId,
          executionId,
          startedAt,
          completedAt,
          durationMs,
          provider: this.lastInferenceTelemetry?.provider || "UNKNOWN",
          model: this.lastInferenceTelemetry?.model || "UNKNOWN",
          latencyMs: this.lastInferenceTelemetry?.latencyMs || 0,
          tokens: this.lastInferenceTelemetry?.tokens || "UNKNOWN",
          status: "FAILED"
        },
        trajectory
      };
      this._logAudit(errResult);
      return errResult;
    }

    const appliedFile = parsedPlan.targetFile || targetFile || "src/astra_output.js";
    const fullAppliedPath = this._resolveProjectPath(appliedFile);

    // Pre-patch snapshot for rollback protection
    const preSnapshot = {
      file: appliedFile,
      exists: fs.existsSync(fullAppliedPath),
      content: fs.existsSync(fullAppliedPath) ? fs.readFileSync(fullAppliedPath, "utf8") : null,
      sha256: this._computeSha256(fullAppliedPath)
    };

    let patchMeta;
    if (context.searchBlock) {
      patchMeta = this.applyPatch(appliedFile, null, {
        searchBlock: context.searchBlock,
        replaceBlock: context.replaceBlock || parsedPlan.newContent,
        allowMultiple: context.allowMultiple
      });
      if (!patchMeta.success) {
        const completedAt = new Date().toISOString();
        const durationMs = Date.now() - startTimeMs;
        const errorMsg = `Surgical patch failed: ${patchMeta.error}`;

        trajectory.push({
          step: "TASK_FAILED",
          timestamp: completedAt,
          durationMs,
          error: errorMsg
        });

        const errResult = {
          requestId,
          taskId,
          executionId,
          startedAt,
          completedAt,
          durationMs,
          success: false,
          error: errorMsg,
          inference: this.lastInferenceTelemetry || { provider: "UNKNOWN", model: "UNKNOWN", tokens: "UNKNOWN", latencyMs: 0 },
          telemetry: {
            requestId,
            taskId,
            executionId,
            startedAt,
            completedAt,
            durationMs,
            provider: this.lastInferenceTelemetry?.provider || "UNKNOWN",
            model: this.lastInferenceTelemetry?.model || "UNKNOWN",
            latencyMs: this.lastInferenceTelemetry?.latencyMs || 0,
            tokens: this.lastInferenceTelemetry?.tokens || "UNKNOWN",
            status: "FAILED"
          },
          trajectory
        };
        this._logAudit(errResult);
        return errResult;
      }
    } else {
      patchMeta = this.applyPatch(appliedFile, parsedPlan.newContent);
    }

    // 6. Lifecycle Step: CODE_GENERATED & PATCH_APPLIED
    trajectory.push({
      step: "CODE_GENERATED",
      timestamp: new Date().toISOString(),
      file: appliedFile,
      codeLength: (parsedPlan.newContent || "").length,
      summary: parsedPlan.summary
    });

    trajectory.push({
      step: "PATCH_APPLIED",
      file: appliedFile,
      summary: parsedPlan.summary,
      method: patchMeta.method || "full_content",
      sha256: patchMeta.afterSha
    });

    // 7. Autonomous Validation & Self-Healing Loop: VALIDATION_STARTED
    trajectory.push({
      step: "VALIDATION_STARTED",
      timestamp: new Date().toISOString(),
      file: appliedFile
    });

    let currentNewContent = parsedPlan.newContent;
    let validation = this.validateFile(appliedFile, currentNewContent);
    let preservation = { passed: true, preservationRatio: 100, violations: [] };

    // Programmatic Feature Preservation Check
    if (preSnapshot.exists && preSnapshot.content) {
      try {
        preservation = this.preservationEngine.evaluatePreservation(
          preSnapshot.content,
          currentNewContent,
          { fileType: path.extname(appliedFile), userIntent: instruction }
        );
        if (!preservation.passed) {
          trajectory.push({
            step: "PRESERVATION_VIOLATION_DETECTED",
            timestamp: new Date().toISOString(),
            violations: preservation.violations,
            preservationRatio: preservation.preservationRatio
          });
        }
      } catch {}
    }

    let healCycle = 0;

    while ((!validation.valid || !preservation.passed) && healCycle < this.maxHealCycles) {
      healCycle++;
      const combinedIssues = [];
      if (!validation.valid) combinedIssues.push(`Validation Error: ${validation.stderr || validation.error}`);
      if (!preservation.passed) combinedIssues.push(`Feature Preservation Violation (Do NOT erase existing elements!): ${preservation.violations.join(" | ")}`);

      trajectory.push({
        step: "VALIDATION_FAILED",
        cycle: healCycle,
        stderr: combinedIssues.join(" | ")
      });

      trajectory.push({
        step: "SELF_HEAL_STARTED",
        timestamp: new Date().toISOString(),
        cycle: healCycle,
        stderr: combinedIssues.join(" | ")
      });

      // Emit Self-Heal Cycle Event
      try {
        const { garudaEventService } = require("../garudaEventService");
        const { GARUDA_EVENT_TYPES, GARUDA_ENTITY_TYPES } = require("../garudaEventTypes");
        garudaEventService.emitEvent({
          eventType: GARUDA_EVENT_TYPES.PAWAN_SELF_HEAL_CYCLE,
          entityType: GARUDA_ENTITY_TYPES.PAWAN_TASK,
          entityId: taskId,
          projectId,
          metadata: {
            taskId,
            cycle: healCycle,
            stderr: String(combinedIssues.join(" | ")).slice(0, 300)
          }
        });
      } catch {}

      // Self-heal prompt to LLM
      const healPrompt = `GARUDA Astra Self-Healing Engine (Cycle ${healCycle}/${this.maxHealCycles})
File: ${appliedFile}
Validation & Preservation Issues:
${combinedIssues.join("\n")}

Fix the errors completely. You MUST PRESERVE all existing elements, functions, inputs, and structure while applying the alteration.
Return JSON:
{
  "thought": "Why it failed and how to fix while preserving existing features",
  "targetFile": "${appliedFile}",
  "newContent": "complete corrected code",
  "summary": "Fix applied"
}
Output ONLY the JSON object.`;

      try {
        const healRes = await this.callLLM(healPrompt);
        const healJsonMatch = healRes ? healRes.match(/\{[\s\S]*\}/) : null;
        if (healJsonMatch) {
          const healParsed = JSON.parse(healJsonMatch[0]);
          if (healParsed.newContent) {
            currentNewContent = healParsed.newContent;
            this.applyPatch(appliedFile, healParsed.newContent);
            trajectory.push({
              step: "SELF_HEAL_PATCH_APPLIED",
              cycle: healCycle,
              summary: healParsed.summary
            });
          }
        }
      } catch (err) {
        trajectory.push({ step: "SELF_HEAL_LLM_ERROR", error: err.message });
      }

      validation = this.validateFile(appliedFile, currentNewContent);
      if (preSnapshot.exists && preSnapshot.content) {
        try {
          preservation = this.preservationEngine.evaluatePreservation(
            preSnapshot.content,
            currentNewContent,
            { fileType: path.extname(appliedFile), userIntent: instruction }
          );
        } catch {}
      }

      trajectory.push({
        step: "SELF_HEAL_COMPLETED",
        timestamp: new Date().toISOString(),
        cycle: healCycle,
        success: validation.valid && preservation.passed
      });
    }

    let rollbackExecuted = false;
    // Automated Rollback if all healing cycles exhausted and file is still invalid or features deleted
    if ((!validation.valid || !preservation.passed) && preSnapshot.exists && preSnapshot.content !== null) {
      fs.writeFileSync(fullAppliedPath, preSnapshot.content, "utf8");
      rollbackExecuted = true;
      trajectory.push({
        step: "AUTOMATED_ROLLBACK",
        file: appliedFile,
        reason: `Validation or preservation failed after ${healCycle} self-healing cycles. Restored original state to prevent repository corruption.`,
        restoredSha256: preSnapshot.sha256
      });
    }

    const isSuccess = validation.valid && preservation.passed;
    let finalCode = parsedPlan.newContent;
    try {
      if (fs.existsSync(fullAppliedPath)) {
        finalCode = fs.readFileSync(fullAppliedPath, "utf8");
      }
    } catch (err) {
      console.warn("[auto-recovery] suppressed error in astraExecutionEngine.js:", String(err.message).slice(0, 80));
    }

    // 8. Lifecycle Step: VALIDATION_COMPLETED
    trajectory.push({
      step: "VALIDATION_COMPLETED",
      timestamp: new Date().toISOString(),
      valid: validation.valid,
      sha256: validation.sha256 || patchMeta.afterSha
    });

    // 9. Lifecycle Step: ARTIFACT_CREATED
    const finalSha256 = validation.sha256 || patchMeta.afterSha;
    trajectory.push({
      step: "ARTIFACT_CREATED",
      timestamp: new Date().toISOString(),
      file: appliedFile,
      sha256: finalSha256,
      bytesWritten: patchMeta.bytesWritten
    });

    try {
      const { garudaEventService } = require("../garudaEventService");
      const { GARUDA_EVENT_TYPES, GARUDA_ENTITY_TYPES } = require("../garudaEventTypes");
      garudaEventService.emitEvent({
        eventType: GARUDA_EVENT_TYPES.PAWAN_ARTIFACT_GENERATED,
        entityType: GARUDA_ENTITY_TYPES.PAWAN_ARTIFACT,
        entityId: taskId,
        projectId,
        metadata: {
          taskId,
          file: appliedFile,
          sha256: finalSha256,
          bytesWritten: patchMeta.bytesWritten
        }
      });
    } catch {}

    // Reviewer System & Learning Promotion (Phase 5.4-A, B, D, E, F, G)
    let reviewerResult = null;
    let reviewVerdict = "ALL_APPROVED";
    if (isSuccess && this.intelligence && this.intelligence.runSelectiveReview) {
      try {
        const reviewTarget = {
          id: appliedFile,
          type: "source_code",
          taskId,
          instruction
        };
        reviewerResult = this.intelligence.runSelectiveReview(
          reviewTarget,
          { instruction, appliedFile, validation, code: finalCode },
          "LOW"
        );
        if (reviewerResult && reviewerResult.overallVerdict) {
          reviewVerdict = reviewerResult.overallVerdict;
          trajectory.push({
            step: "REVIEWER_SYSTEM",
            verdict: reviewVerdict,
            reviewerCount: reviewerResult.reviewerCount
          });
        }
      } catch (revErr) {
        reviewerResult = { error: revErr.message };
      }
    }

    let memoryPromotion = null;
    if (isSuccess && this.intelligence && this.intelligence.submitAndEvaluate) {
      try {
        memoryPromotion = this.intelligence.submitAndEvaluate({
          type: "lesson",
          content: `Astra Task Verified: ${instruction.substring(0, 150)} | File: ${appliedFile}`,
          sourceAgent: "astra_coding_agent",
          evidence: [
            { type: "runtime_verified", details: `Validation SHA: ${validation.sha256 || patchMeta.afterSha}` },
            { type: "code_review", details: `Reviewer verdict: ${reviewVerdict}` }
          ],
          tags: ["astra", "coding", "verified-task"],
          relatedFiles: [appliedFile]
        });
      } catch {}
    }

    const completedAt = new Date().toISOString();
    const durationMs = Date.now() - startTimeMs;

    // 10. Lifecycle Step: TASK_COMPLETED / TASK_FAILED
    trajectory.push({
      step: isSuccess ? "TASK_COMPLETED" : "TASK_FAILED",
      timestamp: completedAt,
      durationMs,
      success: isSuccess
    });

    // Emit Task Completed/Failed Event
    try {
      const { garudaEventService } = require("../garudaEventService");
      const { GARUDA_EVENT_TYPES, GARUDA_ENTITY_TYPES } = require("../garudaEventTypes");
      garudaEventService.emitEvent({
        eventType: isSuccess ? GARUDA_EVENT_TYPES.PAWAN_TASK_COMPLETED : GARUDA_EVENT_TYPES.PAWAN_TASK_FAILED,
        entityType: GARUDA_ENTITY_TYPES.PAWAN_TASK,
        entityId: taskId,
        projectId,
        status: isSuccess ? "COMPLETED" : "FAILED",
        metadata: {
          taskId,
          requestId,
          executionId,
          success: isSuccess,
          file: appliedFile,
          durationMs,
          sha256: finalSha256,
          provider: this.lastInferenceTelemetry?.provider || "UNKNOWN",
          model: this.lastInferenceTelemetry?.model || "UNKNOWN",
          tokens: this.lastInferenceTelemetry?.tokens || "UNKNOWN"
        }
      });
    } catch {}

    // Continuous Learning Engine: record outcome and synthesize reusable lesson
    try {
      const { pawanLearningEngine } = require("../pawanLearningEngine");
      pawanLearningEngine.recordExecutionOutcome({
        taskId,
        requestId,
        executionId,
        projectId,
        instruction,
        file: appliedFile,
        success: isSuccess,
        healCyclesRun: healCycle,
        durationMs,
        validation,
        code: finalCode,
        sha256: finalSha256,
        inference: this.lastInferenceTelemetry
      });
    } catch {}

    // Episodic Memory Logging
    try {
      const { pawanMemoryService } = require("../pawanMemoryService");
      pawanMemoryService.recordEpisode({
        taskId,
        executionId,
        instruction,
        problem: isSuccess ? null : (validation.error || validation.stderr),
        solution: parsedPlan.summary,
        result: isSuccess ? `Verified output in ${appliedFile}` : "Validation failed",
        failed: !isSuccess,
        learned: healCycle > 0 ? `Self-healed in ${healCycle} cycles` : "Clean execution",
        projectId,
        metadata: { durationMs, sha256: finalSha256 }
      });
    } catch {}

    const finalResult = {
      requestId,
      taskId,
      executionId,
      success: isSuccess,
      startedAt,
      completedAt,
      durationMs,
      file: appliedFile,
      code: finalCode,
      thought: parsedPlan.thought,
      sha256: finalSha256,
      healCyclesRun: healCycle,
      summary: parsedPlan.summary,
      bytesWritten: patchMeta.bytesWritten,
      validation,
      inference: this.lastInferenceTelemetry || {
        provider: "UNKNOWN",
        model: "UNKNOWN",
        tokens: "UNKNOWN",
        latencyMs: 0
      },
      artifact: {
        file: appliedFile,
        sha256: finalSha256,
        bytesWritten: patchMeta.bytesWritten,
        exists: fs.existsSync(fullAppliedPath)
      },
      preview: {
        type: appliedFile.endsWith(".html") ? "html" : "source",
        available: fs.existsSync(fullAppliedPath)
      },
      telemetry: {
        requestId,
        taskId,
        executionId,
        startedAt,
        completedAt,
        durationMs,
        provider: this.lastInferenceTelemetry?.provider || "UNKNOWN",
        model: this.lastInferenceTelemetry?.model || "UNKNOWN",
        latencyMs: this.lastInferenceTelemetry?.latencyMs || 0,
        tokens: this.lastInferenceTelemetry?.tokens || "UNKNOWN",
        healCycles: healCycle,
        sha256: finalSha256,
        status: isSuccess ? "COMPLETED" : "FAILED"
      },
      reviewerResult: reviewerResult ? {
        verdict: reviewVerdict,
        reviewerCount: reviewerResult.reviewerCount || 0
      } : null,
      memoryPromotion: memoryPromotion ? {
        itemId: memoryPromotion.itemId,
        evaluationStatus: memoryPromotion.evaluationStatus,
        confidence: memoryPromotion.confidence?.confidence
      } : null,
      rollbackExecuted,
      trajectory
    };

    this._logAudit(finalResult);
    return finalResult;
  }

  getAuditHistory(limit = 20) {
    if (!fs.existsSync(AUDIT_FILE)) return [];
    try {
      const lines = fs.readFileSync(AUDIT_FILE, "utf8").trim().split("\n").filter(Boolean);
      return lines.slice(-limit).map(l => JSON.parse(l)).reverse();
    } catch {
      return [];
    }
  }
}

const astraExecutionEngine = new AstraExecutionEngine();

module.exports = {
  AstraExecutionEngine,
  astraExecutionEngine
};
