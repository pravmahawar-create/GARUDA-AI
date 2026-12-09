# KUBER-OUTREACH-AUDIT-001 (Audit & Dry-Run Only)

> **Scope:** Read-only deliverability & message audit. Zero emails or WhatsApp messages sent.

## 1. Deliverability Audit (`garudaos.in`)
- **SPF (`nslookup -type=TXT garudaos.in 8.8.8.8`):** `"v=spf1 include:zoho.in ~all"` -> **PRESENT** (softfail `~all`).
- **DKIM (`zoho._domainkey.garudaos.in`):** `"v=DKIM1; k=rsa; p=MIIBIj..."` -> **PRESENT**. (`zmail._domainkey.garudaos.in` -> `Non-existent domain`).
- **DMARC (`_dmarc.garudaos.in`):** `"v=DMARC1; p=none; rua=mailto:founder@garudaos.in"` -> **PRESENT**, but **`p=none`** (no quarantine/reject enforcement).

### Dispatch Log Counts (Observed on Disk)
| Log File | Total Entries | Breakdown |
|---|---:|---|
| `data/radar/zoho_outreach_dispatched.jsonl` | 3 | `SENT: 3` |
| `data/leads/email_outreach_ledger.jsonl` | 5 | `DELIVERED: 5` |
| `data/leads/outreach_dispatch_log.jsonl` | 153 | `SUCCESS: 120`, `unknown: 33` |
| `data/active-buyer-dispatch-log.json` | 12 | `DELIVERED: 12` |
| `data/hot-10-dispatch-log.json` | 10 | `DELIVERED: 10` |
| `data/dispatched_wa_log.json` | 33 | `DELIVERED: 33` |
| `data/radar/suppression_list.json` | 28 | `suppressed / unsubscribed entries: 28` |

- **Replies & Bounces:** Not tracked in a unified sheet across legacy logs (`0` structured reply/bounce rows recorded in `outreach_dispatch_log.jsonl` — `unknown/untracked`).
- **Zoho SMTP Daily Limit:** Code (`kuberSequenceEngine.js` / `kuberDispatchWorker.js`) enforces `DAILY_CAP_REACHED` & per-lead 24h spacing (`limit = 10` default cycle cap); exact Zoho plan daily quota (`unverified` from Zoho admin panel).

### Fix List
1. Upgrade DMARC policy from `p=none` to `p=quarantine; pct=25` (and later `p=reject`) after checking `rua` reports.
2. Tighten SPF from `~all` to `-all` once all sending IPs/services are confirmed.
3. Unify all future sends into `data/kuber/outreach_tracking_sheet.csv` with explicit `sent / opened / replied / booked_call / bounced / unsubscribed` states.

## 2. Message Audit (3 Sample Messages)
1. **Sample 1 (`zoho_outreach_dispatched.jsonl`):** Subject `"AI Agent Developer — Production Sample & Autonomous Architecture"`
   - (a) Specific problem? **No** — broad capability pitch.
   - (b) Clear offer + price? **No** — no fixed scope or price.
   - (c) Single simple CTA? **No** — multiple links/options.
2. **Sample 2 (`email_outreach_ledger.jsonl`):** Subject `"Figma-to-Code & Comic Web Platform Build [GARUDA OS]"`
   - (a) Specific problem? **Partial** (topic match, but no site-specific observation).
   - (b) Clear offer + price? **No** — no fixed price.
   - (c) Single simple CTA? **No**.
3. **Sample 3 (`kuberProblemForensic.js` HTML Brief Template):**
   - (a) Specific problem? **Template-dependent** (`${safeHypothesis}` / `${safeBottleneck}`).
   - (b) Clear offer + price? **No** — missing fixed starter price.
   - (c) Single simple CTA? **Partial** (scoping chat + email reply).

## 3. WhatsApp Recommendation
- **Stop Unsolicited Bulk WhatsApp:** Immediately halt cold bulk WhatsApp blasts (`dispatched_wa_log.json` had 33 sends). Cold WA blasts risk instant number bans, hurt brand trust, and violate opt-in norms.
- **Recommended Alternatives:**
  1. **1-to-1 Personalized Email** (`praveen@garudaos.in`, max 10–15/day, 3 verified observations + 1 fixed offer + 1 question CTA).
  2. **LinkedIn Company / Warm Engagement** (commenting genuinely on prospect posts via `@garudaos.ai` / company page, followed by opt-in DM).
  3. **Warm Referrals & Inbound Scoping Chat** (`https://www.garudaos.in/chat`).
