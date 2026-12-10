# Next Hypotheses (`GQ-INTRADAY-DIAGNOSE-001` — Document Only, Not Executed)

> **Strict Rule:** Do NOT tune parameters on the 60-day Yahoo cache. Keep the Daily Swing forward paper test running (`PAPER_ONLY`). Any new hypothesis below requires a **separate pre-registration document** and **fresh forward/broker data** before testing.

## Why Intraday Failed: Structural Cost Drag
- In `GQ-INTRADAY-DIAGNOSE-001`, MIS friction (`₹49.64–₹52.91/trade`, or `~₹27/trade` even at `0%` slippage) exceeded the small per-trade gross edge (`₹0.46–₹19.94/trade`).
- Solution space must reduce trade frequency and increase gross R-multiple / holding horizon so expected gross move is `>= 4x–5x` transaction cost.

---

## Hypothesis 1: 1–3 Day Short-Term Swing Continuation (Post-15:15 Close / Next-Open Entry)
- **Idea:** Replace same-day 15:15 square-off with a 1–3 trading day hold on top-decile relative-strength NSE 50 stocks breaking 10-day high on `>= 1.5x` 20-day average volume.
- **Cost Reduction:** Cuts trade count by `~75%` and increases average holding move, targeting `>= ₹180+` gross edge per trade vs `~₹50` delivery/BTST friction.
- **Pre-Registered Pass/Fail Gate:**
  - `N >= 60` closed trades on fresh out-of-sample data
  - Net Profit Factor `>= 1.25` after full delivery/STT/slippage costs
  - 95% daily-bootstrap CI lower bound `> 0`
  - Outperforms `NIFTY_BUY_AND_HOLD` risk-adjusted (Calmar / Max DD)
- **Fresh Data Required:** 1–3 years of clean NSE daily + 1h bars from DhanHQ / Kite Connect (not 60-day Yahoo cache).

## Hypothesis 2: Single-Trade-Per-Day Opening-Hour Trend Filter (`09:30–10:30` Only, Regime-Gated)
- **Idea:** Allow at most `1` ORB trade across the entire portfolio per day, ONLY when `NIFTY` is aligned with 20-DMA trend AND `India VIX` is in `12–18` (avoiding chop/expiry whip).
- **Cost Reduction:** Reduces `N` from `1,210` trades/60d to `<= 30–40` high-conviction trades/60d, eliminating ~95% of statutory/brokerage churn.
- **Pre-Registered Pass/Fail Gate:**
  - `N >= 60` forward or fresh broker-API 5m days
  - Gross edge/trade `>= 3.0x` MIS cost/trade (`>= ₹150/trade` gross)
  - Net PF `>= 1.30`, Max DD `< 10%`
- **Fresh Data Required:** Minimum `1` year of 5m bars from DhanHQ (`₹499/mo`) or Kite Connect (`₹500/mo`) + India VIX daily series.

## Hypothesis 3: High-R-Multiple (`>= 2.5R`) Pullback with Strict `1x` Trailing Stop
- **Idea:** Instead of `1.5R` fixed target (which caps winners while friction eats `~0.1R–0.2R` per trade), use `2.5R` target or `1.0x ATR` trailing stop on 15m/60m bars over 1–2 days.
- **Cost Reduction:** Same friction per trade, but larger winner tail (`2.5R+`) offsets MIS/delivery costs.
- **Pre-Registered Pass/Fail Gate:**
  - `N >= 50` closed forward/out-of-sample trades
  - Net Expectancy `> +₹60/trade` on `₹20,000`–`₹25,000` notional
  - 95% bootstrap CI lower bound `> 0`
- **Fresh Data Required:** 1–2 years of 15m/60m NSE bars via DhanHQ / Kite Connect.

## Hypothesis 4: Daily Swing Forward Paper Continuation (Already Active)
- **Idea:** Continue running the existing 3 Daily Swing strategies (`BASELINE`, `SELECTIVE`, `TF_BREAKOUT`) in `PAPER_ONLY` mode without modification until `60` forward trades close.
- **Pre-Registered Pass/Fail Gate:** Defined in `docs/preregistration-GQ-EXPECTANCY-001.md` (`N >= 60` closed forward trades, net PF `> 1.15`, beat or match `NIFTY_BUY_AND_HOLD` drawdown-adjusted).
- **Fresh Data Required:** Daily EOD Yahoo/NSE bars collected live going forward (`data/aq003v2/`).
