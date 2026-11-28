import React, { useState, useRef, useEffect, useCallback } from "react";
import { getAttributionPayload } from "../utils/attribution";
import { trackEvent } from "../utils/telemetry";

const LEAD_PROFILES = {
  "HOT_20_REBECCA_HEARTFLY_US": {
    name: "Rebecca Heartfly & Team",
    business: "Rebecca Heartfly Platform",
    requirement: "Automated Client Intake, Instant Booking Engine & Stripe PWA Rebuild ($3,000 Sprint)",
    deal: "$3,000 USD",
    focus: "eliminating client drop-offs, automating calendar scheduling, and deploying an instant mobile PWA container"
  },
  "HOT_11_THEDISTANCE_UK": {
    name: "The Distance App Developers",
    business: "The Distance UK",
    requirement: "Sovereign Engineering Sprint Node & Mobile Subcontracting (£3,500 GBP)"
  },
  "HOT_12_3SIDEDCUBE_UK": {
    name: "3SidedCube Tech Agency",
    business: "3SidedCube UK",
    requirement: "Rapid Subcontracting Node & Tech Stack Modernization (£3,800 GBP)"
  },
  "HOT_14_ZROPIXEL_DUBAI": {
    name: "Zropixel UAE",
    business: "Zropixel Dubai",
    requirement: "High-Velocity Web & AI Portal Subcontracting (16,500 AED)"
  },
  "HOT_18_SMOLICZ_US": {
    name: "Smolicz Solutions LLC",
    business: "Smolicz Solutions US",
    requirement: "Automated Client Intake & Custom SaaS MVP ($3,500 USD)"
  }
};

function resolveInitialGreeting() {
  try {
    const params = new URLSearchParams(window.location.search);
    const ref = params.get("ref");
    if (ref && LEAD_PROFILES[ref]) {
      const p = LEAD_PROFILES[ref];
      return {
        role: "model",
        text: `### 🦅 Welcome ${p.business} (${p.name})\n\nI am your Senior AI Solution Architect, operating directly under Founder Praveen Mahawar.\n\nI have your project dossier loaded for **${p.requirement}**.\n\nOur autonomous engineering node is configured to eliminate your operational bottlenecks by **${p.focus || "engineering your turnkey custom system with 48-72h velocity"}**.\n\nWould you like to review the milestone roadmap, inspect the tech stack specifications, or connect with Founder Praveen for an executive strategy session?`
      };
    }
  } catch (_) {}
  return GREETING;
}

const REQUEST_TIMEOUT_MS = 45000;

function formatInlineText(text) {
  if (!text) return null;
  const linkRegex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)|(https?:\/\/[^\s)]+)/g;
  const parts = [];
  let lastIndex = 0;
  let match;

  while ((match = linkRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    if (match[1] && match[2]) {
      parts.push(
        <a
          key={`link-${match.index}`}
          href={match[2]}
          target={match[2].startsWith("http") ? "_blank" : undefined}
          rel="noopener noreferrer"
          style={{ color: "#f59e0b", textDecoration: "underline", fontWeight: 600 }}
        >
          {match[1]}
        </a>
      );
    } else if (match[3]) {
      parts.push(
        <a
          key={`raw-${match.index}`}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          style={{ color: "#f59e0b", textDecoration: "underline", wordBreak: "break-all" }}
        >
          {match[3]}
        </a>
      );
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.map((part, pIdx) => {
    if (typeof part !== "string") return part;
    const boldParts = part.split(/(\*\*[^*]+\*\*)/g);
    return boldParts.map((bPart, bIdx) => {
      if (bPart.startsWith("**") && bPart.endsWith("**") && bPart.length > 4) {
        return <strong key={`b-${pIdx}-${bIdx}`} style={{ color: "#fff", fontWeight: 700 }}>{bPart.slice(2, -2)}</strong>;
      }
      return bPart;
    });
  });
}

function FormattedContent({ content }) {
  if (!content) return null;
  const lines = String(content).split("\n");

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
      {lines.map((line, lIdx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={`empty-${lIdx}`} style={{ height: "0.4rem" }} />;
        }
        if (trimmed.startsWith("### ")) {
          return (
            <div key={`h3-${lIdx}`} style={{ fontWeight: 800, color: "#d4af37", fontSize: "0.98rem", marginTop: "0.35rem", marginBottom: "0.15rem" }}>
              {formatInlineText(trimmed.slice(4))}
            </div>
          );
        }
        if (trimmed.startsWith("## ")) {
          return (
            <div key={`h2-${lIdx}`} style={{ fontWeight: 800, color: "#d4af37", fontSize: "1.05rem", marginTop: "0.4rem", marginBottom: "0.2rem" }}>
              {formatInlineText(trimmed.slice(3))}
            </div>
          );
        }
        if (trimmed.startsWith("• ") || trimmed.startsWith("- ") || trimmed.startsWith("* ")) {
          return (
            <div key={`bullet-${lIdx}`} style={{ display: "flex", gap: "0.45rem", paddingLeft: "0.35rem" }}>
              <span style={{ color: "#d4af37", flexShrink: 0 }}>•</span>
              <span style={{ flex: 1 }}>{formatInlineText(trimmed.slice(2))}</span>
            </div>
          );
        }
        const numMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
        if (numMatch) {
          return (
            <div key={`num-${lIdx}`} style={{ display: "flex", gap: "0.45rem", paddingLeft: "0.35rem" }}>
              <span style={{ color: "#d4af37", fontWeight: 700, flexShrink: 0 }}>{numMatch[1]}</span>
              <span style={{ flex: 1 }}>{formatInlineText(numMatch[2])}</span>
            </div>
          );
        }
        return <div key={`p-${lIdx}`}>{formatInlineText(line)}</div>;
      })}
    </div>
  );
}

const RENDER_CHAT_URL = "https://garuda-ai-xfif.onrender.com/api/public-chat";

async function sendMessage(message, history, conversationId, signal) {
  const attribution = getAttributionPayload();
  const payload = JSON.stringify({
    message,
    history: (history || []).map((m) => ({
      role: m.role === "user" ? "user" : "model",
      text: m.text
    })),
    conversationId: conversationId || null,
    attribution
  });

  // 1. Try primary endpoint (/api/public-chat) with an 8-second internal race timeout
  let primaryData = null;
  let primaryFailed = false;

  try {
    const primaryCtrl = new AbortController();
    const timer = setTimeout(() => primaryCtrl.abort(), 25000);
    const combinedSignal = signal ? anySignal([signal, primaryCtrl.signal]) : primaryCtrl.signal;

    const res = await fetch("/api/public-chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      signal: combinedSignal,
      body: payload
    });
    clearTimeout(timer);

    if (res.ok) {
      primaryData = await res.json().catch(() => null);
      if (primaryData && (primaryData.reply || primaryData.success)) {
        return primaryData;
      }
    } else {
      primaryFailed = true;
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    primaryFailed = true;
  }

  // 2. High-availability failover directly to active Render backend
  if (primaryFailed || !primaryData) {
    try {
      const renderRes = await fetch(RENDER_CHAT_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal,
        body: payload
      });

      if (renderRes.ok) {
        const renderData = await renderRes.json().catch(() => null);
        if (renderData && (renderData.reply || renderData.success)) {
          return renderData;
        }
      }
    } catch (renderErr) {
      if (renderErr?.name === "AbortError" || /abort/i.test(String(renderErr?.message))) throw renderErr;
    }
  }

  if (primaryData && primaryData.reply) return primaryData;
  throw new Error("Unable to connect to GARUDA. Please check your connection and try again.");
}

function anySignal(signals) {
  const controller = new AbortController();
  for (const s of signals) {
    if (!s) continue;
    if (s.aborted) {
      controller.abort();
      return controller.signal;
    }
    s.addEventListener("abort", () => controller.abort(), { once: true });
  }
  return controller.signal;
}

export default function ChatConsole({
  conversationId,
  onConversationId,
  compact = false,
  placeholder = "Ask GARUDA anything...",
  minHeight = 320
}) {
  const [messages, setMessages] = useState(() => [resolveInitialGreeting()]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [timedOut, setTimedOut] = useState(false);

  const endRef = useRef(null);
  const messagesContainerRef = useRef(null);

  const scrollToBottom = useCallback((smooth = true) => {
    requestAnimationFrame(() => {
      if (messagesContainerRef.current) {
        messagesContainerRef.current.scrollTo({
          top: messagesContainerRef.current.scrollHeight,
          behavior: smooth ? "smooth" : "auto"
        });
      }
      endRef.current?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "end" });
    });
  }, []);

  useEffect(() => {
    scrollToBottom(true);
  }, [messages, loading, error, scrollToBottom]);

  const handleSendRef = useRef();

  useEffect(() => {
    // 1. Direct URL query param execution
    try {
      const params = new URLSearchParams(window.location.search);
      const urlPrompt = params.get("prompt");
      if (urlPrompt) {
        handleSendRef.current?.(urlPrompt);
        window.history.replaceState({}, "", window.location.pathname);
      }
    } catch (_) {}

    // 2. Custom event listener
    const handler = (e) => {
      if (!e.detail) return;
      if (typeof e.detail === "string") {
        setInput(e.detail);
      } else if (e.detail && e.detail.text) {
        if (e.detail.autoSend) {
          handleSendRef.current?.(e.detail.text);
        } else {
          setInput(e.detail.text);
        }
      }
    };
    window.addEventListener("garuda:insertPrompt", handler);
    return () => window.removeEventListener("garuda:insertPrompt", handler);
  }, []);

  const handleSend = async (overrideText) => {
    const textToSend = String(overrideText || input).trim();
    if (!textToSend || loading) return;

    setError(null);
    setTimedOut(false);
    setInput("");

    const history = messages.filter((m) => m.text);
    const updated = [...history, { role: "user", text: textToSend }];
    setMessages(updated);
    setLoading(true);

    if (history.filter((m) => m.role === "user").length === 0) {
      trackEvent("chat_started", { messageLength: textToSend.length });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const data = await sendMessage(textToSend, history, conversationId, controller.signal);
      clearTimeout(timeoutId);
      if (data.conversationId && onConversationId) onConversationId(data.conversationId);
      setMessages((prev) => [
        ...prev,
        {
          role: "model",
          text: data.reply || "No response text received.",
          proposalUrl: data.proposalUrl || null,
          proposalId: data.proposalId || null,
          qualification: data.qualification || null,
          mode: data.mode || null
        }
      ]);
    } catch (err) {
      clearTimeout(timeoutId);
      const aborted = err && (err.name === "AbortError" || /abort/i.test(String(err.message)));
      setTimedOut(aborted);
      const rawMsg = String(err?.message || "");
      const isAuthErr = /jwt|token|expired|unauthorized|bearer/i.test(rawMsg);
      const message = aborted
        ? "GARUDA took too long to respond. Please try again."
        : isAuthErr
        ? "GARUDA AI is ready. How can I assist you today?"
        : (rawMsg || "An unexpected error occurred. Please try again.");
      setError(message);
      setMessages((prev) => [
        ...prev,
        { role: "model", text: message, isError: !isAuthErr }
      ]);
    } finally {
      setLoading(false);
    }
  };
  handleSendRef.current = handleSend;

  const handleKeyDown = (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const bubbleStyle = (isUser, isError) => ({
    maxWidth: "85%",
    padding: "0.75rem 1rem",
    borderRadius: 14,
    background: isUser
      ? "rgba(212,175,55,0.15)"
      : isError
      ? "rgba(239,68,68,0.12)"
      : "rgba(31,41,55,0.55)",
    border: isUser
      ? "1px solid rgba(212,175,55,0.35)"
      : isError
      ? "1px solid rgba(239,68,68,0.35)"
      : "1px solid rgba(255,255,255,0.08)",
    color: isError ? "#f87171" : "#f3f4f6",
    fontSize: "0.92rem",
    lineHeight: 1.55,
    wordBreak: "break-word"
  });

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        minHeight,
        maxHeight: compact ? 420 : undefined,
        flex: compact ? undefined : 1,
        border: "1px solid rgba(212,175,55,0.18)",
        borderRadius: 16,
        background: "rgba(11,15,22,0.75)",
        overflow: "hidden"
      }}
    >
      <div ref={messagesContainerRef} style={{ flex: 1, overflowY: "auto", padding: "1rem", display: "flex", flexDirection: "column", gap: "0.75rem" }}>
        {messages.map((msg, idx) => {
          const isUser = msg.role === "user";
          const isModel = msg.role === "model" && idx > 0 && !msg.isError;
          const isCommercial = Boolean(msg.qualification || msg.mode === "commercial_architect" || msg.proposalUrl);
          return (
            <div key={`${msg.role}-${idx}`} style={{ display: "flex", flexDirection: "column", alignItems: isUser ? "flex-end" : "flex-start" }}>
              <div style={bubbleStyle(isUser, msg.isError)}>
                <FormattedContent content={msg.text} />
              </div>
              {msg.proposalUrl && (
                <div style={{ marginTop: "0.5rem" }}>
                  <a
                    href={msg.proposalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.4rem",
                      background: "linear-gradient(135deg, #f5d76e 0%, #b8860b 100%)",
                      color: "#05070a",
                      padding: "0.55rem 1.1rem",
                      borderRadius: 8,
                      fontWeight: 800,
                      fontSize: "0.85rem",
                      textDecoration: "none",
                      boxShadow: "0 4px 15px rgba(245,215,110,0.25)"
                    }}
                  >
                    <span>◈</span> View & Accept Formal Proposal →
                  </a>
                </div>
              )}
              {isModel && isCommercial && !msg.proposalUrl && idx === messages.length - 1 && (
                <div style={{ marginTop: "0.5rem", display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                  <a
                    href="/#project-scope"
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "0.35rem",
                      background: "rgba(212,175,55,0.08)",
                      border: "1px solid rgba(212,175,55,0.3)",
                      color: "#d4af37",
                      padding: "0.35rem 0.8rem",
                      borderRadius: 6,
                      fontWeight: 700,
                      fontSize: "0.78rem",
                      textDecoration: "none"
                    }}
                  >
                    <span>📋</span> Request Formal Project Scope & Quote →
                  </a>
                </div>
              )}
            </div>
          );
        })}

        {loading && (
          <div style={{ display: "flex", justifyContent: "flex-start" }}>
            <div style={{ ...bubbleStyle(false, false), color: "#9ca3af" }}>
              <span style={{ animation: "pulse 1.4s infinite", display: "inline-block" }}>GARUDA is responding...</span>
            </div>
          </div>
        )}

        {error && (
          <div style={{ display: "flex", justifyContent: "center", marginTop: "0.25rem" }}>
            <button
              type="button"
              onClick={() => {
                const lastUser = [...messages].reverse().find((m) => m.role === "user");
                setMessages((prev) => prev.filter((m) => !m.isError));
                setError(null);
                if (lastUser) handleSend(lastUser.text);
              }}
              style={{
                background: "rgba(212,175,55,0.12)",
                border: "1px solid rgba(212,175,55,0.4)",
                color: "#d4af37",
                borderRadius: 999,
                padding: "0.45rem 1.1rem",
                fontWeight: 700,
                fontSize: "0.82rem",
                cursor: "pointer"
              }}
            >
              {timedOut ? "Try again" : "Retry"}
            </button>
          </div>
        )}

        <div ref={endRef} />
      </div>

      <div style={{ borderTop: "1px solid rgba(255,255,255,0.08)", padding: "0.75rem", display: "flex", gap: "0.6rem", background: "rgba(17,24,39,0.6)" }}>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          disabled={loading}
          style={{
            flex: 1,
            background: "rgba(31,41,55,0.7)",
            border: "1px solid rgba(255,255,255,0.15)",
            borderRadius: 10,
            padding: "0.7rem 1rem",
            color: "#ffffff",
            fontSize: "0.92rem",
            outline: "none",
            minWidth: 0
          }}
        />
        <button
          type="button"
          onClick={() => handleSend()}
          disabled={loading || !input.trim()}
          style={{
            background: loading || !input.trim() ? "rgba(212,175,55,0.3)" : "linear-gradient(135deg, #d4af37 0%, #aa820a 100%)",
            color: "#000",
            border: "none",
            borderRadius: 10,
            padding: "0.7rem 1.3rem",
            fontWeight: 700,
            fontSize: "0.92rem",
            cursor: loading || !input.trim() ? "not-allowed" : "pointer",
            flexShrink: 0
          }}
        >
          Send
        </button>
      </div>
    </div>
  );
}
