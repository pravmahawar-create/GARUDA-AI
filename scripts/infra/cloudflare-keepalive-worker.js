/**
 * GARUDA OS — 24/7 Render Keep-Alive Cloudflare Worker
 * Runs every 5 minutes via Cloudflare Cron Trigger (exact clock, zero GitHub delay)
 * Keeps Render backend awake so 24/7 trading agents & Telegram alerts never sleep.
 */

const TARGETS = [
  "https://garuda-ai-xfif.onrender.com/api/health",
  "https://garuda-ai-xfif.onrender.com/api/pawan/status"
];

async function pingTargets() {
  const results = [];
  for (const url of TARGETS) {
    const t0 = Date.now();
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "GARUDA-Cloudflare-KeepAlive/1.0" }
      });
      results.push({ url, status: res.status, ok: res.ok, ms: Date.now() - t0 });
    } catch (err) {
      results.push({ url, status: 0, ok: false, error: err.message, ms: Date.now() - t0 });
    }
  }
  return results;
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(pingTargets());
  },

  async fetch(request) {
    const results = await pingTargets();
    return new Response(JSON.stringify({
      service: "garuda-keep-alive",
      timestamp: new Date().toISOString(),
      results
    }, null, 2), {
      headers: { "content-type": "application/json" }
    });
  }
};
