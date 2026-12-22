const assert = require("assert");
const {
  parseSSELines,
  parseNDJSONLines,
  getProviderApiKey,
  streamOpenAICompatible,
  streamGemini,
  streamAnthropic,
  streamCloudflare,
  streamOllama,
  callAgentLLMStream
} = require("./streamProvider");

console.log("\n=== GARUDA CLI STREAM PROVIDER TESTS ===\n");

let passed = 0;
let failed = 0;
const asyncTests = [];

function test(name, fn) {
  try {
    fn();
    console.log(`  ✔ ok  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✖ FAIL ${name}:`, err.message);
    failed++;
  }
}

function testAsync(name, fn) {
  asyncTests.push({ name, fn });
}

function makeSSEStreamResponse(chunks, headers = { "content-type": "text/event-stream" }) {
  const encoder = new TextEncoder();
  let idx = 0;
  return {
    ok: true,
    status: 200,
    headers: {
      get: (k) => headers[String(k).toLowerCase()] || null
    },
    body: {
      getReader: () => ({
        read: async () => {
          if (idx >= chunks.length) return { done: true, value: undefined };
          const value = encoder.encode(chunks[idx++]);
          return { done: false, value };
        }
      })
    }
  };
}

test("parses single data line from SSE chunk", () => {
  const chunk = 'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n';
  const { dataLines, remaining } = parseSSELines(chunk);
  assert.strictEqual(dataLines.length, 1);
  assert.strictEqual(dataLines[0], '{"choices":[{"delta":{"content":"Hello"}}]}');
  assert.strictEqual(remaining, "");
});

test("buffers incomplete SSE lines across chunk boundaries", () => {
  const chunk1 = 'data: {"choic';
  const chunk2 = 'es":[{"delta":{"content":"World"}}]}\n\n';

  const r1 = parseSSELines(chunk1);
  assert.strictEqual(r1.dataLines.length, 0);
  assert.strictEqual(r1.remaining, 'data: {"choic');

  const r2 = parseSSELines(r1.remaining + chunk2);
  assert.strictEqual(r2.dataLines.length, 1);
  assert.ok(r2.dataLines[0].includes("World"));
});

test("handles [DONE] token termination line", () => {
  const chunk = 'data: [DONE]\n\n';
  const { dataLines } = parseSSELines(chunk);
  assert.strictEqual(dataLines[0], "[DONE]");
});

testAsync("reads API keys dynamically at call time (never stale module-load constants)", async () => {
  const prevOpenAI = process.env.OPENAI_API_KEY;
  const prevGroq = process.env.GROQ_API_KEY;
  try {
    delete process.env.OPENAI_API_KEY;
    assert.strictEqual(getProviderApiKey("openai"), null);

    process.env.OPENAI_API_KEY = "sk-dynamic-test-123";
    assert.strictEqual(getProviderApiKey("openai"), "sk-dynamic-test-123");

    process.env.GROQ_API_KEY = "gsk-dynamic-test-456";
    assert.strictEqual(getProviderApiKey("groq"), "gsk-dynamic-test-456");
  } finally {
    if (prevOpenAI === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prevOpenAI;
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = prevGroq;
  }
});

testAsync("streams OpenAI-compatible tokens and accumulates chunked tool_calls", async () => {
  const origFetch = global.fetch;
  const chunks = [];
  const toolCalls = [];
  global.fetch = async () => makeSSEStreamResponse([
    'data: {"choices":[{"delta":{"content":"Hello "}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"Praveen ji","tool_calls":[{"index":0,"id":"call_1","function":{"name":"grep_search","arguments":"{\\"query\\":\\""}}]}}]}\n\n',
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"ModelRouter\\"}"}}]},"finish_reason":"tool_calls"}],"usage":{"prompt_tokens":10,"completion_tokens":5,"total_tokens":15}}\n\n',
    'data: [DONE]\n\n'
  ], {
    "content-type": "text/event-stream",
    "x-ratelimit-remaining-requests": "99"
  });

  try {
    const res = await streamOpenAICompatible({
      providerKey: "nvidia",
      endpoint: "https://integrate.api.nvidia.com/v1/chat/completions",
      apiKey: "nvapi-test",
      model: "mistralai/mistral-large-4-1t-a52b",
      messages: [{ role: "user", content: "search" }],
      onChunk: (c) => chunks.push(c),
      onToolCall: (tc) => toolCalls.push(tc)
    });
    assert.strictEqual(res.provider, "nvidia");
    assert.strictEqual(chunks.join(""), "Hello Praveen ji");
    assert.strictEqual(res.content, "Hello Praveen ji");
    assert.strictEqual(res.toolCalls.length, 1);
    assert.strictEqual(res.toolCalls[0].name, "grep_search");
    assert.strictEqual(res.toolCalls[0].arguments.query, "ModelRouter");
    assert.strictEqual(toolCalls.length, 1);
    assert.strictEqual(res.rateLimits["x-ratelimit-remaining-requests"], "99");
  } finally {
    global.fetch = origFetch;
  }
});

testAsync("streams Gemini SSE ignoring thought parts and capturing functionCall", async () => {
  const origFetch = global.fetch;
  const prevGemini = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "gem-dyn-key";
  const chunks = [];
  global.fetch = async (url) => {
    assert.ok(url.includes("streamGenerateContent?alt=sse"));
    return makeSSEStreamResponse([
      'data: {"candidates":[{"content":{"parts":[{"text":"hidden","thought":true},{"text":"Namaste "}]}}]}\n\n',
      'data: {"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":"Ji"},{"functionCall":{"name":"system_status","args":{}}}]}}],"usageMetadata":{"promptTokenCount":4,"candidatesTokenCount":3,"totalTokenCount":7}}\n\n'
    ]);
  };
  try {
    const res = await streamGemini("gemini-2.5-flash", [{ role: "user", content: "status" }], "sys", (c) => chunks.push(c), undefined, { returnMeta: true });
    assert.strictEqual(chunks.join(""), "Namaste Ji");
    assert.strictEqual(res.content, "Namaste Ji");
    assert.strictEqual(res.toolCalls.length, 1);
    assert.strictEqual(res.toolCalls[0].name, "system_status");
  } finally {
    global.fetch = origFetch;
    if (prevGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prevGemini;
  }
});

testAsync("streams Anthropic SSE text_delta and input_json_delta tool_use", async () => {
  const origFetch = global.fetch;
  const prevAnthropic = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = "ant-dyn-key";
  const chunks = [];
  global.fetch = async () => makeSSEStreamResponse([
    'data: {"type":"message_start","message":{"usage":{"input_tokens":12}}}\n\n',
    'data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Checking "}}\n\n',
    'data: {"type":"content_block_start","index":1,"content_block":{"type":"tool_use","id":"toolu_1","name":"view_file"}}\n\n',
    'data: {"type":"content_block_delta","index":1,"delta":{"type":"input_json_delta","partial_json":"{\\"filePath\\":\\"server.js\\"}"}}\n\n',
    'data: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":9}}\n\n'
  ]);
  try {
    const res = await streamAnthropic({
      model: "claude-3-5-sonnet-latest",
      messages: [{ role: "user", content: "view" }],
      onChunk: (c) => chunks.push(c)
    });
    assert.strictEqual(chunks.join(""), "Checking ");
    assert.strictEqual(res.toolCalls.length, 1);
    assert.strictEqual(res.toolCalls[0].name, "view_file");
    assert.strictEqual(res.toolCalls[0].arguments.filePath, "server.js");
    assert.strictEqual(res.tokensUsed, 21);
  } finally {
    global.fetch = origFetch;
    if (prevAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = prevAnthropic;
  }
});

testAsync("streams Cloudflare SSE and Ollama NDJSON", async () => {
  const origFetch = global.fetch;
  const prevCfTok = process.env.CLOUDFLARE_API_TOKEN;
  const prevCfAcc = process.env.CLOUDFLARE_ACCOUNT_ID;
  process.env.CLOUDFLARE_API_TOKEN = "cf-tok";
  process.env.CLOUDFLARE_ACCOUNT_ID = "cf-acc";
  try {
    global.fetch = async () => makeSSEStreamResponse([
      'data: {"response":"CF "}\n\n',
      'data: {"response":"Stream"}\n\n',
      'data: [DONE]\n\n'
    ]);
    const cfChunks = [];
    const cfRes = await streamCloudflare({ prompt: "hi", onChunk: (c) => cfChunks.push(c) });
    assert.strictEqual(cfChunks.join(""), "CF Stream");
    assert.strictEqual(cfRes.content, "CF Stream");

    global.fetch = async () => makeSSEStreamResponse([
      '{"message":{"role":"assistant","content":"Local "},"done":false}\n',
      '{"message":{"role":"assistant","content":"Ollama","tool_calls":[{"function":{"name":"find_files","arguments":{"query":"cli"}}}]},"done":true,"prompt_eval_count":5,"eval_count":4}\n'
    ], { "content-type": "application/x-ndjson" });
    const olChunks = [];
    const olRes = await streamOllama({ prompt: "hi", onChunk: (c) => olChunks.push(c) });
    assert.strictEqual(olChunks.join(""), "Local Ollama");
    assert.strictEqual(olRes.toolCalls[0].name, "find_files");
    assert.strictEqual(olRes.tokensUsed, 9);
  } finally {
    global.fetch = origFetch;
    if (prevCfTok === undefined) delete process.env.CLOUDFLARE_API_TOKEN; else process.env.CLOUDFLARE_API_TOKEN = prevCfTok;
    if (prevCfAcc === undefined) delete process.env.CLOUDFLARE_ACCOUNT_ID; else process.env.CLOUDFLARE_ACCOUNT_ID = prevCfAcc;
  }
});

testAsync("callAgentLLMStream unifies with ModelRouter and respects preferredProvider", async () => {
  const origFetch = global.fetch;
  const prevCerebras = process.env.CEREBRAS_API_KEY;
  process.env.CEREBRAS_API_KEY = "cer-dyn-key";
  let calledUrl = "";
  global.fetch = async (url) => {
    calledUrl = url;
    return makeSSEStreamResponse([
      'data: {"choices":[{"delta":{"content":"Cerebras OK"},"finish_reason":"stop"}]}\n\n',
      'data: [DONE]\n\n'
    ]);
  };
  try {
    const streamed = [];
    const text = await callAgentLLMStream(
      [{ role: "user", content: "hello" }],
      "sys",
      (c) => streamed.push(c),
      { preferredProvider: "cerebras", strictLive: true }
    );
    assert.ok(calledUrl.includes("api.cerebras.ai"));
    assert.strictEqual(text, "Cerebras OK");
    assert.strictEqual(streamed.join(""), "Cerebras OK");
  } finally {
    global.fetch = origFetch;
    if (prevCerebras === undefined) delete process.env.CEREBRAS_API_KEY; else process.env.CEREBRAS_API_KEY = prevCerebras;
  }
});

testAsync("handles trailing SSE/NDJSON lines without newline and Anthropic non-streaming JSON fallback", async () => {
  const origFetch = global.fetch;
  const prevOpenAI = process.env.OPENAI_API_KEY;
  const prevAnthropic = process.env.ANTHROPIC_API_KEY;
  process.env.OPENAI_API_KEY = "sk-trail";
  process.env.ANTHROPIC_API_KEY = "ant-trail";

  try {
    // 1. OpenAI-compat trailing line without newline containing tool_calls
    global.fetch = async () => makeSSEStreamResponse([
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"tc_tail","function":{"name":"read_file","arguments":"{\\"path\\":\\"a.js\\"}"}}]},"finish_reason":"tool_calls"}]}'
    ]);
    const oai = await streamOpenAICompatible({
      providerKey: "openai",
      endpoint: "https://api.openai.com/v1/chat/completions",
      apiKey: "sk-trail",
      model: "gpt-4o",
      prompt: "read a.js"
    });
    assert.strictEqual(oai.toolCalls.length, 1);
    assert.strictEqual(oai.toolCalls[0].name, "read_file");
    assert.strictEqual(oai.toolCalls[0].arguments.path, "a.js");
    assert.strictEqual(oai.finishReason, "tool_calls");

    // 2. Anthropic non-streaming application/json fallback
    global.fetch = async () => ({
      ok: true,
      status: 200,
      headers: { get: (k) => (String(k).toLowerCase() === "content-type" ? "application/json" : null) },
      text: async () => JSON.stringify({
        content: [
          { type: "text", text: "Anthropic JSON" },
          { type: "tool_use", id: "tu_1", name: "grep_search", input: { query: "abc" } }
        ],
        stop_reason: "tool_use",
        usage: { input_tokens: 5, output_tokens: 6 }
      })
    });
    const ant = await streamAnthropic({ prompt: "search abc" });
    assert.strictEqual(ant.content, "Anthropic JSON");
    assert.strictEqual(ant.toolCalls.length, 1);
    assert.strictEqual(ant.toolCalls[0].name, "grep_search");

    // 3. Ollama passes tools + handles trailing NDJSON line without newline
    let ollamaPayload = null;
    global.fetch = async (_url, init) => {
      ollamaPayload = JSON.parse(init.body);
      return makeSSEStreamResponse([
        '{"message":{"role":"assistant","content":"Tail"},"done":true,"prompt_eval_count":3,"eval_count":2}'
      ], { "content-type": "application/x-ndjson" });
    };
    const ol = await streamOllama({
      prompt: "hi",
      tools: [{ name: "status", description: "status", parameters: { type: "object", properties: {} } }]
    });
    assert.ok(Array.isArray(ollamaPayload.tools) && ollamaPayload.tools.length === 1);
    assert.strictEqual(ol.content, "Tail");
    assert.strictEqual(ol.tokensUsed, 5);
  } finally {
    global.fetch = origFetch;
    if (prevOpenAI === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = prevOpenAI;
    if (prevAnthropic === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = prevAnthropic;
  }
});

(async () => {
  for (const t of asyncTests) {
    try {
      await t.fn();
      console.log(`  ✔ ok  ${t.name}`);
      passed++;
    } catch (err) {
      console.error(`  ✖ FAIL ${t.name}:`, err.message);
      failed++;
    }
  }

  console.log(`\n=== Summary ===`);
  console.log(`  passed: ${passed}`);
  console.log(`  failed: ${failed}`);
  console.log(`  total:  ${passed + failed}\n`);

  if (failed > 0) process.exit(1);
})();
