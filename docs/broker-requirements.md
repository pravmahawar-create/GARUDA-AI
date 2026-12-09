# Indian Broker API Requirements (Read-Only Reference)

> **Scope:** Informational evaluation only. No API keys requested, no broker code wired, no orders placed. Items not directly confirmed in this session are explicitly marked **`unverified`**.

| Broker | Live Equity / Index Data | Option Chain API | Paper / Sandbox Mode | Account & Fee Requirements |
|---|---|---|---|---|
| **Dhan (DhanHQ)** | Yes (Market Quote + WebSocket) — `unverified` exact rate limits | Yes (Option Chain API documented by DhanHQ) — `unverified` live payload latency | **Sandbox:** `unverified` (no public free sandbox confirmed in this session) | Dhan Demat + Trading account; Data API subscription fee (`unverified` current ₹/month pricing) |
| **Upstox (v2 API)** | Yes (REST + WebSocket Market Data Feed) — `unverified` tick delay | Yes (Option Chain endpoint in Upstox v2) — `unverified` | **Sandbox:** Upstox documents a Sandbox environment for order testing (`unverified` current availability & limits) | Upstox Demat + Trading account; API access (`unverified` free vs paid tier) |
| **Zerodha (Kite Connect)** | Yes (Kite Historical + WebSocket Quote) — `unverified` | **No** native single-call full Option Chain endpoint (requires fetching NFO instruments + quotes) — `unverified` | **No** full free live-data sandbox (paper simulation must be local) — `unverified` | Zerodha Demat + Trading account; Kite Connect monthly fee (`unverified` current ₹/month, historically ₹2,000/mo + Historical add-on) |
| **Angel One (SmartAPI)** | Yes (SmartAPI LTP / Historical / WebSocket) — `unverified` | Limited / requires NFO instrument master + market data calls — `unverified` | **No** dedicated broker sandbox confirmed — `unverified` | Angel One Demat + Trading account; SmartAPI is typically free for account holders (`unverified` current terms) |

## Dhan (DhanHQ) — Explicit Unverified Items (Do Not Guess)
The following DhanHQ technical parameters have **not** been verified from live Dhan documentation/API in this session and remain **`unverified`**:
1. **Sandbox availability:** Whether DhanHQ provides a free paper/sandbox order-testing environment (`unverified`).
2. **Access token expiry:** Exact TTL/refresh cycle of `DHAN_ACCESS_TOKEN` (e.g., 24h vs static) (`unverified`).
3. **Order types (`SL`, `SL-M`, `Bracket`):** Exact enum values and whether Bracket/Cover orders are supported on equity delivery vs intraday (`unverified`).
4. **Rate limits:** Exact requests-per-second / orders-per-minute limits on DhanHQ v2 endpoints (`unverified`).

## Summary for GARUDA Quant (`GQ-LIVE-READINESS-001`)
- **Paper Phase (Current):** Yahoo Finance / NSE feed + local `PaperScanScheduler` (`mode: PAPER_ONLY`) — **no broker API needed** until Gate 1 (`60/60` closed forward paper trades) and Gate 2/3 (`PF >= 1.3`, `Expectancy > 0`) pass.
- **Next Verification Before Live Gate 6:** Founder to choose 1 broker (e.g., Dhan or Upstox) and confirm live account + current API pricing/sandbox docs before implementing `BROKER_SANDBOX_URL`.
