# GARUDA TradeOS — Cloudflare Worker AI Proxy (Option A)

Yeh Worker **GARUDA TradeOS** ke liye sovereign AI proxy hai — aapki API keys APK/browser mein kabhi expose nahi hoti, aur automatic failover chain server-side chalti hai.

## Failover Chain (Verified Live Models)
1. **Primary**: `GEMINI_API_KEY` → `gemini-2.5-flash` (Text + Vision + PDF)
2. **Fallback 1**: `OPENROUTER_API_KEY` → `google/gemini-2.5-flash-lite` (Text + Vision)
3. **Fallback 2**: `GROQ_API_KEY` → `qwen/qwen3.8-27b` (Fast Text only)

## Local Testing
```bash
cd D:\GARUDA-AI\trade-os\worker
copy .dev.vars.example .dev.vars
# .dev.vars mein apni keys bharein (git mein commit NA karein)
npx wrangler dev
```

Health check:
```bash
curl http://127.0.0.1:8787/health
```

## Production Setup (Jab Founder Deploy Approval De)
```bash
cd D:\GARUDA-AI\trade-os\worker
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put OPENROUTER_API_KEY
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put ACCESS_PIN   # optional shared PIN
npx wrangler deploy
```

Uske baad **GARUDA TradeOS → Settings → AI Connection** mein:
- **Proxy URL**: `https://garuda-tradeos-ai-proxy.<your-subdomain>.workers.dev`
- **Access PIN**: (agar set kiya ho)
- **Test Connection** dabakar verify karein.

## Security Rules
- Koi bhi raw secret `src/index.js`, `wrangler.toml`, client APK ya git mein mat daalein.
- Error responses mein secret values automatically `[REDACTED]` ho jaati hain.
- Request size limit default `20 MB` (`MAX_BODY_BYTES`).
