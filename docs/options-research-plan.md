# Options Research Design Plan (Design-Only, Zero Live Signals)

> **Status:** Design document only. No options strategy, backtest, or trade signal is permitted until reliable Option Chain, IV, and OI historical/live data is collected. Naked option selling is permanently prohibited.

## 1. Data Source Requirements
- **Primary Source:** Authenticated Indian Broker API (DhanHQ v2 / Upstox v2 — see `docs/broker-requirements.md`), NOT unauthenticated web scraping (`nseindia.com` returns `HTTP 404` without session cookies).
- **Required Fields per Snapshot:**
  - Underlying spot (`^NSEI`, `^NSEBANK`) + timestamp (IST)
  - Strike price, Expiry date, Option type (`CE` / `PE`)
  - `LTP`, `Bid`, `Ask`, `Volume`, `Open Interest (OI)`, `Change in OI`, `Implied Volatility (IV)`, and `PCR`

## 2. Permitted Structures (Defined-Risk Only)
1. **Long Option (Buyer):** Long ATM/slightly ITM Call or Put — max loss strictly capped at `premium_paid * qty`.
2. **Vertical Debit Spread (Bull Call Spread / Bear Put Spread):** Buy 1 leg + Sell 1 further OTM leg of same expiry — max loss strictly capped at `net_debit * qty`.
3. **Prohibited:** Naked short calls/puts, straddles/strangles without protective wings, or undefined-risk structures (`rejectNakedOptions: true` in `executionRiskCaps.json`).

## 3. Lot Size & Margin Verification
- **NIFTY / BANKNIFTY Lot Sizes:** **`unverified, NSE circular se check karo`** (do not hardcode lot sizes; fetch from broker instrument master / latest NSE F&O circular before any paper simulation).
- **Margin Requirements (SPAN + Exposure for Spreads):** **`unverified, NSE circular se check karo`** (verify via broker margin calculator API before enabling paper options).
