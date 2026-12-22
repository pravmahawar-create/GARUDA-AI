/**
 * 🦅 GARUDA CLI — UNIFIED MULTI-PROVIDER STREAMING MODULE
 *
 * Real-time token-by-token + tool-call streaming across:
 *   - OpenAI-compatible providers: groq, nvidia, cerebras, openai
 *   - Google Gemini (streamGenerateContent?alt=sse)
 *   - Anthropic Claude (Messages SSE)
 *   - Cloudflare Workers AI (SSE + JSON fallback)
 *   - Ollama Local (NDJSON stream)
 *
 * Wired cleanly with core/intelligence/ModelRouter.js.
 * All API keys are read dynamically from process.env at call time.
 */

const path = require("path");
const { TextDecoder } = require("util");
const { ModelRouter, normalizeUsage } = require(path.resolve(__dirname, "../../core/intelligence/ModelRouter"));

const OPENAI_COMPAT_ENDPOINTS = {
  groq: { url: "https://api.groq.com/openai/v1/chat/completions", costPerMillionUSD: 0.2 },
  nvidia: { url: "https://integrate.api.nvidia.com/v1/chat/completions", costPerMillionUSD: 0 },
  cerebras: { url: "https://api.cerebras.ai/v1/chat/completions", costPerMillionUSD: 0.1 },
  openai: { url: "https://api.openai.com/v1/chat/completions", costPerMillionUSD: 2.5 }
};

function getProviderApiKey(provider) {
  switch (String(provider || "").toLowerCase()) {
    case "groq": return process.env.GROQ_API_KEY || null;
    case "gemini": return process.env.GEMINI_API_KEY || null;
    case "nvidia": return process.env.NVIDIA_API_KEY || null;
    case "cerebras": return process.env.CEREBRAS_API_KEY || null;
    case "openai": return process.env.OPENAI_API_KEY || null;
    case "anthropic": return process.env.ANTHROPIC_API_KEY || null;
    case "cloudflare":
      return (process.env.CLOUDFLARE_API_TOKEN && process.env.CLOUDFLARE_ACCOUNT_ID)
        ? process.env.CLOUDFLARE_API_TOKEN
        : null;
    case "ollama":
      return process.env.GARUDA_OLLAMA_ENABLED !== "false" ? "local" : null;
    default:
      return null;
  }
}

/**
 * Parses Server-Sent Event (SSE) buffer chunks into individual data lines.
 */
function parseSSELines(bufferText) {
  const lines = String(bufferText || "").split(/\r?\n/);
  const dataLines = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i].trim();
    if (line.startsWith("data:")) {
      dataLines.push(line.replace(/^data:\s*/, ""));
    }
  }
  const remaining = lines[lines.length - 1];
  return { dataLines, remaining };
}

/**
 * Parses Newline-Delimited JSON (NDJSON) chunks (used by Ollama).
 */
function parseNDJSONLines(bufferText) {
  const lines = String(bufferText || "").split(/\r?\n/);
  const jsonLines = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const line = lines[i].trim();
    if (line) jsonLines.push(line);
  }
  const remaining = lines[lines.length - 1];
  return { jsonLines, remaining };
}

function finalizeToolCallBuffer(toolMap) {
  const indices = Array.from(toolMap.keys()).sort((a, b) => a - b);
  return indices
    .map((idx) => {
      const entry = toolMap.get(idx);
      if (!entry || !entry.name) return null;
      let args = {};
      if (entry.argumentsRaw) {
        try {
          args = JSON.parse(entry.argumentsRaw);
        } catch (_) {
          args = { raw: entry.argumentsRaw };
        }
      } else if (entry.arguments && typeof entry.arguments === "object") {
        args = entry.arguments;
      }
      return {
        id: entry.id || `call_${idx}_${Date.now()}`,
        name: entry.name,
        arguments: args
      };
    })
    .filter(Boolean);
}

/**
 * Streams completion tokens + tool calls from OpenAI-compatible SSE endpoints
 * (groq, nvidia, cerebras, openai).
 */
async function streamOpenAICompatible({
  providerKey,
  endpoint,
  apiKey,
  model,
  prompt = "",
  messages = null,
  systemPrompt = "",
  tools = null,
  temperature = 0.2,
  maxTokens = 8192,
  reasoningEffort = null,
  jsonMode = false,
  taskType = "CODE_GENERATION",
  costPerMillionUSD = 0,
  onChunk = null,
  onToolCall = null,
  signal = undefined
}) {
  if (!apiKey) return null;

  const builtMessages = ModelRouter._buildOpenAIMessages(prompt, messages, systemPrompt);
  const isReasoningModel = providerKey === "groq" && /^openai\/gpt-oss/i.test(model);
  const effectiveMaxTokens = isReasoningModel ? Math.max(maxTokens || 2048, 512) : (maxTokens || 2048);

  const payload = {
    model,
    messages: builtMessages,
    temperature,
    max_tokens: effectiveMaxTokens,
    stream: true
  };
  if (isReasoningModel && (taskType === "FAST_HEURISTICS" || taskType === "ROUTINE_ROUTING")) {
    payload.reasoning_effort = reasoningEffort || "low";
  }

  const openAITools = ModelRouter._normalizeToolsOpenAI(tools);
  if (openAITools && openAITools.length > 0) {
    payload.tools = openAITools;
    payload.tool_choice = "auto";
  } else if (jsonMode && !isReasoningModel && /json/i.test(`${systemPrompt || ""} ${prompt || ""}`)) {
    payload.response_format = { type: "json_object" };
  }

  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload),
    signal
  });

  const rateLimits = ModelRouter._extractRateLimitHeaders(res);

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    let errData = null;
    try { errData = JSON.parse(errText); } catch (_) {}
    const err = new Error(`${providerKey.toUpperCase()}_HTTP_${res.status}: ${errData?.error?.message || errText.slice(0, 200) || res.statusText}`);
    if (rateLimits) err.rateLimits = rateLimits;
    throw err;
  }

  // Non-streaming JSON fallback if body has no getReader or content-type is plain JSON
  const contentType = res.headers?.get?.("content-type") || "";
  if (!res.body || typeof res.body.getReader !== "function" || (contentType.includes("application/json") && !contentType.includes("text/event-stream"))) {
    const raw = await res.text();
    const data = JSON.parse(raw);
    const choice = data?.choices?.[0];
    const msg = choice?.message || {};
    const content = typeof msg.content === "string" ? msg.content : "";
    if (content && onChunk) onChunk(content);
    const toolCalls = ModelRouter._parseOpenAIToolCalls(msg.tool_calls);
    if (onToolCall) toolCalls.forEach((tc) => onToolCall(tc));
    const tokensUsed = data?.usage?.total_tokens || Math.ceil((String(prompt || "").length + content.length) / 4);
    return {
      provider: providerKey,
      model,
      content: content.trim(),
      toolCalls,
      finishReason: choice?.finish_reason || (toolCalls.length > 0 ? "tool_calls" : "stop"),
      tokensUsed,
      rawUsage: data?.usage || null,
      usage: normalizeUsage(data?.usage, providerKey, model),
      rateLimits,
      costEstimateUSD: Number(((tokensUsed / 1_000_000) * costPerMillionUSD).toFixed(6)),
      isMockFallback: false
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf8");
  let fullText = "";
  let buffer = "";
  let finishReason = null;
  let rawUsage = null;
  const toolMap = new Map();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const { dataLines, remaining } = parseSSELines(buffer);
    buffer = remaining;

    for (const data of dataLines) {
      if (data === "[DONE]") break;
      try {
        const json = JSON.parse(data);
        if (json.usage) rawUsage = json.usage;
        const choice = json.choices?.[0];
        if (!choice) continue;
        if (choice.finish_reason) finishReason = choice.finish_reason;

        const delta = choice.delta || {};
        if (typeof delta.content === "string" && delta.content.length > 0) {
          fullText += delta.content;
          if (onChunk) onChunk(delta.content);
        }

        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = Number.isInteger(tc.index) ? tc.index : 0;
            const existing = toolMap.get(idx) || { id: "", name: "", argumentsRaw: "" };
            if (tc.id) existing.id = tc.id;
            if (tc.function?.name) existing.name += tc.function.name;
            if (typeof tc.function?.arguments === "string") {
              existing.argumentsRaw += tc.function.arguments;
            }
            toolMap.set(idx, existing);
          }
        }
      } catch (_) {
        // Skip partial JSON segments
      }
    }
  }

  // Process any trailing line without newline
  buffer += decoder.decode();
  if (buffer.trim().startsWith("data:")) {
    const trailing = buffer.trim().replace(/^data:\s*/, "");
    if (trailing && trailing !== "[DONE]") {
      try {
        const json = JSON.parse(trailing);
        if (json.usage) rawUsage = json.usage;
        const choice = json.choices?.[0];
        if (choice?.finish_reason) finishReason = choice.finish_reason;
        const delta = choice?.delta || {};
        if (typeof delta.content === "string" && delta.content.length > 0) {
          fullText += delta.content;
          if (onChunk) onChunk(delta.content);
        }
        if (Array.isArray(delta.tool_calls)) {
          for (const tc of delta.tool_calls) {
            const idx = Number.isInteger(tc.index) ? tc.index : 0;
            const existing = toolMap.get(idx) || { id: "", name: "", argumentsRaw: "" };
            if (tc.id) existing.id = tc.id;
            if (tc.function?.name) existing.name += tc.function.name;
            if (typeof tc.function?.arguments === "string") {
              existing.argumentsRaw += tc.function.arguments;
            }
            toolMap.set(idx, existing);
          }
        }
      } catch (_) {}
    }
  }

  const toolCalls = finalizeToolCallBuffer(toolMap);
  if (onToolCall && toolCalls.length > 0) {
    for (const tc of toolCalls) onToolCall(tc);
  }

  const trimmedContent = fullText.trim();
  const tokensUsed = rawUsage?.total_tokens || Math.ceil((String(prompt || "").length + trimmedContent.length) / 4);
  return {
    provider: providerKey,
    model,
    content: trimmedContent,
    toolCalls,
    finishReason: finishReason || (toolCalls.length > 0 ? "tool_calls" : "stop"),
    tokensUsed,
    rawUsage,
    usage: normalizeUsage(rawUsage, providerKey, model),
    rateLimits,
    costEstimateUSD: Number(((tokensUsed / 1_000_000) * costPerMillionUSD).toFixed(6)),
    isMockFallback: false
  };
}

/**
 * Backward-compatible Groq SSE wrapper.
 */
async function streamGroq(model, messages, systemPrompt, onChunk, signal, options = {}) {
  const apiKey = getProviderApiKey("groq");
  if (!apiKey) return null;
  const res = await streamOpenAICompatible({
    providerKey: "groq",
    endpoint: OPENAI_COMPAT_ENDPOINTS.groq.url,
    apiKey,
    model,
    messages,
    systemPrompt,
    tools: options.tools || null,
    temperature: options.temperature ?? 0.2,
    maxTokens: options.maxTokens ?? 8192,
    costPerMillionUSD: OPENAI_COMPAT_ENDPOINTS.groq.costPerMillionUSD,
    onChunk,
    onToolCall: options.onToolCall || null,
    signal
  });
  return options.returnMeta ? res : (res?.content ?? null);
}

/**
 * Streams completion tokens + functionCalls from Google Gemini API via SSE.
 */
async function streamGemini(model, messages, systemPrompt, onChunk, signal, options = {}) {
  const apiKey = getProviderApiKey("gemini");
  if (!apiKey) return null;

  const { contents, systemInstructionText } = ModelRouter._buildGeminiContents(
    options.prompt || "",
    Array.isArray(messages) ? messages : null,
    systemPrompt
  );

  const generationConfig = {
    temperature: options.temperature ?? 0.2,
    maxOutputTokens: options.maxTokens ?? 8192
  };
  if (options.jsonMode && (!options.tools || options.tools.length === 0)) {
    generationConfig.responseMimeType = "application/json";
  }

  const body = { contents, generationConfig };
  if (systemInstructionText) {
    body.systemInstruction = { parts: [{ text: systemInstructionText }] };
  }
  const geminiTools = ModelRouter._normalizeToolsGemini(options.tools);
  if (geminiTools) {
    body.tools = geminiTools;
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal
  });

  const rateLimits = ModelRouter._extractRateLimitHeaders(res);

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    let errData = null;
    try { errData = JSON.parse(errText); } catch (_) {}
    const err = new Error(`GEMINI_HTTP_${res.status}: ${errData?.error?.message || errText.slice(0, 200) || res.statusText}`);
    if (rateLimits) err.rateLimits = rateLimits;
    throw err;
  }

  const contentType = res.headers?.get?.("content-type") || "";
  if (!res.body || typeof res.body.getReader !== "function" || (contentType.includes("application/json") && !contentType.includes("text/event-stream"))) {
    const data = JSON.parse(await res.text());
    const candidate = data?.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const content = parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("");
    if (content && onChunk) onChunk(content);
    const toolCalls = parts
      .filter((p) => p.functionCall && p.functionCall.name)
      .map((p, idx) => ({ id: `gemini_call_${idx}_${Date.now()}`, name: p.functionCall.name, arguments: p.functionCall.args || {} }));
    if (options.onToolCall) toolCalls.forEach((tc) => options.onToolCall(tc));
    const tokensUsed = data?.usageMetadata?.totalTokenCount || Math.ceil(content.length / 4);
    const metaResult = {
      provider: "gemini",
      model,
      content: content.trim(),
      toolCalls,
      finishReason: toolCalls.length > 0 ? "tool_calls" : "stop",
      tokensUsed,
      rawUsage: data?.usageMetadata || null,
      usage: normalizeUsage(data?.usageMetadata, "gemini", model),
      rateLimits,
      costEstimateUSD: Number(((tokensUsed / 1_000_000) * 0.5).toFixed(6)),
      isMockFallback: false
    };
    return options.returnMeta ? metaResult : metaResult.content;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf8");
  let fullText = "";
  let buffer = "";
  let rawUsage = null;
  let rawFinish = "STOP";
  const toolCalls = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const { dataLines, remaining } = parseSSELines(buffer);
    buffer = remaining;

    for (const data of dataLines) {
      if (data === "[DONE]") break;
      try {
        const json = JSON.parse(data);
        if (json.usageMetadata) rawUsage = json.usageMetadata;
        const candidate = json.candidates?.[0];
        if (candidate?.finishReason) rawFinish = String(candidate.finishReason).toUpperCase();
        const parts = candidate?.content?.parts || [];
        for (const p of parts) {
          if (p.thought) continue;
          if (typeof p.text === "string" && p.text.length > 0) {
            fullText += p.text;
            if (onChunk) onChunk(p.text);
          }
          if (p.functionCall && p.functionCall.name) {
            const tc = {
              id: `gemini_call_${toolCalls.length}_${Date.now()}`,
              name: p.functionCall.name,
              arguments: p.functionCall.args || {}
            };
            toolCalls.push(tc);
            if (options.onToolCall) options.onToolCall(tc);
          }
        }
      } catch (_) {
        // Skip partial JSON segments
      }
    }
  }

  buffer += decoder.decode();
  if (buffer.trim().startsWith("data:")) {
    const trailing = buffer.trim().replace(/^data:\s*/, "");
    if (trailing && trailing !== "[DONE]") {
      try {
        const json = JSON.parse(trailing);
        if (json.usageMetadata) rawUsage = json.usageMetadata;
        const candidate = json.candidates?.[0];
        if (candidate?.finishReason) rawFinish = String(candidate.finishReason).toUpperCase();
        const parts = candidate?.content?.parts || [];
        for (const p of parts) {
          if (p.thought) continue;
          if (typeof p.text === "string" && p.text.length > 0) {
            fullText += p.text;
            if (onChunk) onChunk(p.text);
          }
          if (p.functionCall && p.functionCall.name) {
            const tc = {
              id: `gemini_call_${toolCalls.length}_${Date.now()}`,
              name: p.functionCall.name,
              arguments: p.functionCall.args || {}
            };
            toolCalls.push(tc);
            if (options.onToolCall) options.onToolCall(tc);
          }
        }
      } catch (_) {}
    }
  }

  const finishReason = toolCalls.length > 0
    ? "tool_calls"
    : (rawFinish === "MAX_TOKENS" ? "length" : rawFinish === "STOP" ? "stop" : rawFinish.toLowerCase());
  const trimmed = fullText.trim();
  const tokensUsed = rawUsage?.totalTokenCount || Math.ceil(trimmed.length / 4);
  const result = {
    provider: "gemini",
    model,
    content: trimmed,
    toolCalls,
    finishReason,
    tokensUsed,
    rawUsage,
    usage: normalizeUsage(rawUsage, "gemini", model),
    rateLimits,
    costEstimateUSD: Number(((tokensUsed / 1_000_000) * 0.5).toFixed(6)),
    isMockFallback: false
  };

  return options.returnMeta ? result : result.content;
}

/**
 * Streams completion tokens + tool_use blocks from Anthropic Messages API via SSE.
 */
async function streamAnthropic({
  model = "claude-3-5-sonnet-latest",
  prompt = "",
  messages = null,
  systemPrompt = "",
  tools = null,
  temperature = 0.2,
  maxTokens = 8192,
  onChunk = null,
  onToolCall = null,
  signal = undefined
}) {
  const apiKey = getProviderApiKey("anthropic");
  if (!apiKey) return null;

  const formattedMessages = Array.isArray(messages) && messages.length > 0
    ? messages.filter((m) => m && m.role !== "system").map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "")
      }))
    : [{ role: "user", content: prompt }];

  const payload = {
    model,
    max_tokens: maxTokens || 8192,
    temperature,
    stream: true,
    messages: formattedMessages.length > 0 ? formattedMessages : [{ role: "user", content: prompt }]
  };
  if (systemPrompt) payload.system = systemPrompt;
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

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify(payload),
    signal
  });

  const rateLimits = ModelRouter._extractRateLimitHeaders(res);

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    let errData = null;
    try { errData = JSON.parse(errText); } catch (_) {}
    const err = new Error(`ANTHROPIC_HTTP_${res.status}: ${errData?.error?.message || errText.slice(0, 200) || res.statusText}`);
    if (rateLimits) err.rateLimits = rateLimits;
    throw err;
  }

  const contentType = res.headers?.get?.("content-type") || "";
  if (!res.body || typeof res.body.getReader !== "function" || (contentType.includes("application/json") && !contentType.includes("text/event-stream"))) {
    const data = JSON.parse(await res.text());
    const blocks = Array.isArray(data?.content) ? data.content : [];
    const content = blocks.filter((b) => b.type === "text" || typeof b.text === "string").map((b) => b.text || "").join("");
    if (content && onChunk) onChunk(content);
    const toolCalls = blocks
      .filter((b) => b.type === "tool_use" && b.name)
      .map((b, idx) => ({ id: b.id || `anthropic_call_${idx}_${Date.now()}`, name: b.name, arguments: b.input || {} }));
    if (onToolCall && toolCalls.length > 0) {
      for (const tc of toolCalls) onToolCall(tc);
    }
    const tokensUsed = (data?.usage?.input_tokens || 0) + (data?.usage?.output_tokens || 0) || Math.ceil(content.length / 4);
    return {
      provider: "anthropic",
      model,
      content: content.trim(),
      toolCalls,
      finishReason: toolCalls.length > 0 ? "tool_calls" : (data?.stop_reason === "max_tokens" ? "length" : "stop"),
      tokensUsed,
      rawUsage: data?.usage || null,
      usage: normalizeUsage(data?.usage, "anthropic", model),
      rateLimits,
      costEstimateUSD: Number(((tokensUsed / 1_000_000) * 3.0).toFixed(6)),
      isMockFallback: false
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf8");
  let fullText = "";
  let buffer = "";
  let stopReason = null;
  let inputTokens = 0;
  let outputTokens = 0;
  const toolMap = new Map();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const { dataLines, remaining } = parseSSELines(buffer);
    buffer = remaining;

    for (const data of dataLines) {
      if (data === "[DONE]") break;
      try {
        const evt = JSON.parse(data);
        if (evt.type === "message_start" && evt.message?.usage) {
          inputTokens = evt.message.usage.input_tokens || 0;
        } else if (evt.type === "content_block_start" && evt.content_block?.type === "tool_use") {
          const idx = Number.isInteger(evt.index) ? evt.index : toolMap.size;
          toolMap.set(idx, {
            id: evt.content_block.id || `anthropic_call_${idx}_${Date.now()}`,
            name: evt.content_block.name,
            argumentsRaw: ""
          });
        } else if (evt.type === "content_block_delta") {
          if (evt.delta?.type === "text_delta" && typeof evt.delta.text === "string") {
            fullText += evt.delta.text;
            if (onChunk) onChunk(evt.delta.text);
          } else if (evt.delta?.type === "input_json_delta" && typeof evt.delta.partial_json === "string") {
            const idx = Number.isInteger(evt.index) ? evt.index : 0;
            const entry = toolMap.get(idx);
            if (entry) entry.argumentsRaw += evt.delta.partial_json;
          }
        } else if (evt.type === "message_delta") {
          if (evt.delta?.stop_reason) stopReason = evt.delta.stop_reason;
          if (evt.usage?.output_tokens) outputTokens = evt.usage.output_tokens;
        }
      } catch (_) {}
    }
  }

  buffer += decoder.decode();
  if (buffer.trim().startsWith("data:")) {
    const trailing = buffer.trim().replace(/^data:\s*/, "");
    if (trailing && trailing !== "[DONE]") {
      try {
        const evt = JSON.parse(trailing);
        if (evt.type === "message_start" && evt.message?.usage) {
          inputTokens = evt.message.usage.input_tokens || 0;
        } else if (evt.type === "content_block_start" && evt.content_block?.type === "tool_use") {
          const idx = Number.isInteger(evt.index) ? evt.index : toolMap.size;
          toolMap.set(idx, {
            id: evt.content_block.id || `anthropic_call_${idx}_${Date.now()}`,
            name: evt.content_block.name,
            argumentsRaw: ""
          });
        } else if (evt.type === "content_block_delta") {
          if (evt.delta?.type === "text_delta" && typeof evt.delta.text === "string") {
            fullText += evt.delta.text;
            if (onChunk) onChunk(evt.delta.text);
          } else if (evt.delta?.type === "input_json_delta" && typeof evt.delta.partial_json === "string") {
            const idx = Number.isInteger(evt.index) ? evt.index : 0;
            const entry = toolMap.get(idx);
            if (entry) entry.argumentsRaw += evt.delta.partial_json;
          }
        } else if (evt.type === "message_delta") {
          if (evt.delta?.stop_reason) stopReason = evt.delta.stop_reason;
          if (evt.usage?.output_tokens) outputTokens = evt.usage.output_tokens;
        }
      } catch (_) {}
    }
  }

  const toolCalls = finalizeToolCallBuffer(toolMap);
  if (onToolCall && toolCalls.length > 0) {
    for (const tc of toolCalls) onToolCall(tc);
  }
  const rawUsage = { input_tokens: inputTokens, output_tokens: outputTokens };
  const tokensUsed = inputTokens + outputTokens || Math.ceil(fullText.length / 4);
  return {
    provider: "anthropic",
    model,
    content: fullText.trim(),
    toolCalls,
    finishReason: toolCalls.length > 0 ? "tool_calls" : (stopReason === "max_tokens" ? "length" : "stop"),
    tokensUsed,
    rawUsage,
    usage: normalizeUsage(rawUsage, "anthropic", model),
    rateLimits,
    costEstimateUSD: Number(((tokensUsed / 1_000_000) * 3.0).toFixed(6)),
    isMockFallback: false
  };
}

/**
 * Streams completion tokens from Cloudflare Workers AI (SSE with JSON fallback).
 */
async function streamCloudflare({
  model = "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  prompt = "",
  messages = null,
  systemPrompt = "",
  temperature = 0.2,
  maxTokens = 8192,
  onChunk = null,
  signal = undefined
}) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !accountId) return null;

  const builtMessages = ModelRouter._buildOpenAIMessages(prompt, messages, systemPrompt);
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify({
      messages: builtMessages,
      temperature,
      max_tokens: maxTokens || 2048,
      stream: true
    }),
    signal
  });

  const rateLimits = ModelRouter._extractRateLimitHeaders(res);

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    let errData = null;
    try { errData = JSON.parse(errText); } catch (_) {}
    const err = new Error(`CLOUDFLARE_HTTP_${res.status}: ${errData?.errors?.[0]?.message || errText.slice(0, 200) || res.statusText}`);
    if (rateLimits) err.rateLimits = rateLimits;
    throw err;
  }

  const contentType = res.headers?.get?.("content-type") || "";
  if (!res.body || typeof res.body.getReader !== "function" || (contentType.includes("application/json") && !contentType.includes("text/event-stream"))) {
    const data = JSON.parse(await res.text());
    const rawResp = data?.result?.response;
    const content = typeof rawResp === "string" ? rawResp : (rawResp ? JSON.stringify(rawResp) : "");
    if (content && onChunk) onChunk(content);
    const tokensUsed = data?.result?.usage?.total_tokens || Math.ceil(content.length / 4);
    return {
      provider: "cloudflare",
      model,
      content: content.trim(),
      toolCalls: [],
      finishReason: "stop",
      tokensUsed,
      rawUsage: data?.result?.usage || null,
      usage: normalizeUsage(data?.result?.usage, "cloudflare", model),
      rateLimits,
      costEstimateUSD: 0,
      isMockFallback: false
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf8");
  let fullText = "";
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const { dataLines, remaining } = parseSSELines(buffer);
    buffer = remaining;

    for (const data of dataLines) {
      if (data === "[DONE]") break;
      try {
        const json = JSON.parse(data);
        const tokenText = json.response ?? json.choices?.[0]?.delta?.content ?? "";
        if (typeof tokenText === "string" && tokenText.length > 0) {
          fullText += tokenText;
          if (onChunk) onChunk(tokenText);
        }
      } catch (_) {}
    }
  }

  buffer += decoder.decode();
  if (buffer.trim().startsWith("data:")) {
    const trailing = buffer.trim().replace(/^data:\s*/, "");
    if (trailing && trailing !== "[DONE]") {
      try {
        const json = JSON.parse(trailing);
        const tokenText = json.response ?? json.choices?.[0]?.delta?.content ?? "";
        if (typeof tokenText === "string" && tokenText.length > 0) {
          fullText += tokenText;
          if (onChunk) onChunk(tokenText);
        }
      } catch (_) {}
    }
  }

  const trimmed = fullText.trim();
  const tokensUsed = Math.ceil((String(prompt || "").length + trimmed.length) / 4);
  return {
    provider: "cloudflare",
    model,
    content: trimmed,
    toolCalls: [],
    finishReason: "stop",
    tokensUsed,
    rawUsage: null,
    usage: normalizeUsage(null, "cloudflare", model),
    rateLimits,
    costEstimateUSD: 0,
    isMockFallback: false
  };
}

/**
 * Streams completion tokens from local Ollama /api/chat via NDJSON.
 */
async function streamOllama({
  model = process.env.GARUDA_OLLAMA_MODEL || "qwen2.5-coder:3b",
  prompt = "",
  messages = null,
  systemPrompt = "",
  tools = null,
  temperature = 0.2,
  maxTokens = 8192,
  onChunk = null,
  onToolCall = null,
  signal = undefined
}) {
  if (process.env.GARUDA_OLLAMA_ENABLED === "false") return null;
  const baseUrl = String(process.env.GARUDA_OLLAMA_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");
  const builtMessages = ModelRouter._buildOpenAIMessages(prompt, messages, systemPrompt);
  const payload = {
    model,
    messages: builtMessages,
    stream: true,
    options: {
      temperature,
      num_predict: maxTokens || 8192
    }
  };
  const openAITools = ModelRouter._normalizeToolsOpenAI(tools);
  if (openAITools && openAITools.length > 0) {
    payload.tools = openAITools;
  }

  const res = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`OLLAMA_HTTP_${res.status}: ${errText.slice(0, 200) || res.statusText}`);
  }

  const contentType = res.headers?.get?.("content-type") || "";
  if (!res.body || typeof res.body.getReader !== "function" || (contentType.includes("application/json") && !contentType.includes("ndjson"))) {
    const data = JSON.parse(await res.text());
    const content = typeof data?.message?.content === "string" ? data.message.content : "";
    if (content && onChunk) onChunk(content);
    const toolCalls = [];
    if (Array.isArray(data?.message?.tool_calls)) {
      for (const tc of data.message.tool_calls) {
        const fn = tc.function || tc;
        if (fn?.name) {
          const normalized = {
            id: tc.id || `ollama_call_${toolCalls.length}_${Date.now()}`,
            name: fn.name,
            arguments: fn.arguments || {}
          };
          toolCalls.push(normalized);
          if (onToolCall) onToolCall(normalized);
        }
      }
    }
    const rawUsage = {
      prompt_eval_count: data?.prompt_eval_count || 0,
      eval_count: data?.eval_count || 0
    };
    const tokensUsed = rawUsage.prompt_eval_count + rawUsage.eval_count || Math.ceil(content.length / 4);
    return {
      provider: "ollama",
      model,
      content: content.trim(),
      toolCalls,
      finishReason: toolCalls.length > 0 ? "tool_calls" : "stop",
      tokensUsed,
      rawUsage,
      usage: normalizeUsage(rawUsage, "ollama", model),
      rateLimits: null,
      costEstimateUSD: 0,
      isMockFallback: false
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf8");
  let fullText = "";
  let buffer = "";
  let rawUsage = null;
  const toolCalls = [];

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const { jsonLines, remaining } = parseNDJSONLines(buffer);
    buffer = remaining;

    for (const line of jsonLines) {
      try {
        const json = JSON.parse(line);
        const contentPart = json.message?.content;
        if (typeof contentPart === "string" && contentPart.length > 0) {
          fullText += contentPart;
          if (onChunk) onChunk(contentPart);
        }
        if (Array.isArray(json.message?.tool_calls)) {
          for (const tc of json.message.tool_calls) {
            const fn = tc.function || tc;
            if (fn?.name) {
              const normalized = {
                id: tc.id || `ollama_call_${toolCalls.length}_${Date.now()}`,
                name: fn.name,
                arguments: fn.arguments || {}
              };
              toolCalls.push(normalized);
              if (onToolCall) onToolCall(normalized);
            }
          }
        }
        if (json.done) {
          rawUsage = {
            prompt_eval_count: json.prompt_eval_count || 0,
            eval_count: json.eval_count || 0
          };
        }
      } catch (_) {}
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    try {
      const json = JSON.parse(buffer.trim());
      const contentPart = json.message?.content;
      if (typeof contentPart === "string" && contentPart.length > 0) {
        fullText += contentPart;
        if (onChunk) onChunk(contentPart);
      }
      if (Array.isArray(json.message?.tool_calls)) {
        for (const tc of json.message.tool_calls) {
          const fn = tc.function || tc;
          if (fn?.name) {
            const normalized = {
              id: tc.id || `ollama_call_${toolCalls.length}_${Date.now()}`,
              name: fn.name,
              arguments: fn.arguments || {}
            };
            toolCalls.push(normalized);
            if (onToolCall) onToolCall(normalized);
          }
        }
      }
      if (json.done) {
        rawUsage = {
          prompt_eval_count: json.prompt_eval_count || 0,
          eval_count: json.eval_count || 0
        };
      }
    } catch (_) {}
  }

  const tokensUsed = (rawUsage?.prompt_eval_count || 0) + (rawUsage?.eval_count || 0) || Math.ceil(fullText.length / 4);
  return {
    provider: "ollama",
    model,
    content: fullText.trim(),
    toolCalls,
    finishReason: toolCalls.length > 0 ? "tool_calls" : "stop",
    tokensUsed,
    rawUsage,
    usage: normalizeUsage(rawUsage, "ollama", model),
    rateLimits: null,
    costEstimateUSD: 0,
    isMockFallback: false
  };
}

/**
 * Unified provider stream dispatcher used by ModelRouter.routeAndStream.
 */
async function streamProviderCall({
  provider,
  model,
  prompt = "",
  messages = null,
  systemPrompt = "",
  tools = null,
  temperature = 0.2,
  maxTokens = 8192,
  reasoningEffort = null,
  jsonMode = false,
  taskType = "CODE_GENERATION",
  onChunk = null,
  onToolCall = null,
  signal = undefined
}) {
  const key = String(provider || "").toLowerCase();
  if (OPENAI_COMPAT_ENDPOINTS[key]) {
    const apiKey = getProviderApiKey(key);
    if (!apiKey) return null;
    const cfg = OPENAI_COMPAT_ENDPOINTS[key];
    return streamOpenAICompatible({
      providerKey: key,
      endpoint: cfg.url,
      apiKey,
      model,
      prompt,
      messages,
      systemPrompt,
      tools,
      temperature,
      maxTokens,
      reasoningEffort,
      jsonMode,
      taskType,
      costPerMillionUSD: cfg.costPerMillionUSD,
      onChunk,
      onToolCall,
      signal
    });
  }
  if (key === "gemini") {
    return streamGemini(model, messages, systemPrompt, onChunk, signal, {
      prompt,
      tools,
      temperature,
      maxTokens,
      jsonMode,
      onToolCall,
      returnMeta: true
    });
  }
  if (key === "anthropic") {
    return streamAnthropic({ model, prompt, messages, systemPrompt, tools, temperature, maxTokens, onChunk, onToolCall, signal });
  }
  if (key === "cloudflare") {
    return streamCloudflare({ model, prompt, messages, systemPrompt, temperature, maxTokens, onChunk, signal });
  }
  if (key === "ollama") {
    return streamOllama({ model, prompt, messages, systemPrompt, tools, temperature, maxTokens, onChunk, onToolCall, signal });
  }
  return null;
}

/**
 * Master multi-tier LLM streaming coordinator unified with ModelRouter.
 */
async function callAgentLLMStream(conversation, systemPrompt, onChunk = null, options = {}) {
  const router = options.router || new ModelRouter({
    offlineMode: options.offlineMode,
    timeoutMs: options.timeoutMs,
    strictLive: options.strictLive
  });

  try {
    const result = await router.routeAndStream({
      taskType: options.taskType || "CODE_GENERATION",
      preferredProvider: options.preferredProvider || process.env.GARUDA_PREFERRED_PROVIDER || null,
      prompt: options.prompt,
      messages: conversation,
      tools: options.tools || null,
      context: {
        systemPrompt,
        temperature: options.temperature ?? 0.2,
        maxOutputTokens: options.maxOutputTokens ?? 8192,
        timeoutMs: options.timeoutMs,
        jsonMode: options.jsonMode
      },
      onChunk,
      onToolCall: options.onToolCall || null
    });

    if (!result || result.isMockFallback) {
      return null;
    }
    if (options.returnMeta) return result;
    return result.content && result.content.trim().length > 0 ? result.content : null;
  } catch (err) {
    if (options.verbose) {
      console.warn("[streamProvider] Streaming failed:", err?.message || err);
    }
    return null;
  }
}

module.exports = {
  callAgentLLMStream,
  streamProviderCall,
  streamOpenAICompatible,
  streamGroq,
  streamGemini,
  streamAnthropic,
  streamCloudflare,
  streamOllama,
  getProviderApiKey,
  parseSSELines,
  parseNDJSONLines
};
