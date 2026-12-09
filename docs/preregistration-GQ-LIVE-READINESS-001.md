# Pre-Registration: GQ-LIVE-READINESS-001 (Part B Extensions)

- **Date:** 2026-12-09
- **Holdout Status:** SEALED (`> 2025-12-05`, SHA `aaeba3f6cbbc55a51d08db22dca01052d2242b94b5b9575eba05c29b9e8bef1f`)

## 1. Regime Definitions (Fixed BEFORE Run)
- **OLD_REGIME_DEF (OR rule):** `TRENDING` if `|NIFTY_monthly_return_%| >= 2.5% OR monthly_avg_NIFTY_ADX14 >= 22`, else `CHOPPY`.
- **STRICT_REGIME_DEF (No-OR rule):** `TRENDING` if `monthly_avg_NIFTY_ADX14 >= 22`, else `CHOPPY`.

## 2. Same Capital Base Return Comparison
- **Capital Base:** `INR 100,000` (`startCap = 100000`) for all strategies (`BASELINE`, `SELECTIVE`, `TF_BREAKOUT`) and `NIFTY_BUY_AND_HOLD` comparison (`returnPct = (netPnl / 100000) * 100`).

## 3. VETO_COST_DRAG Pre-Registered Audit (TRAIN-Only)
- **Status:** daily swing mein inactive, intraday ke liye reserved.
- **Root Cause of 0 Fires:** Current rule `tpDist * qty < estCost.totalCost * 2.5` never triggers on daily swing setups because `tpDist = 2.0 * ATR` (typically `1.5%-4.0%`, gated by `ATR >= 0.6%`) while delivery round-trip cost is `~0.22%-0.28%` (`2.5x = ~0.70%`).
- **Pre-Registered Tighter Threshold (TRAIN-Only Test):** `costRatio > 0.15` (`tpDist * qty < estCost.totalCost * 6.67`, i.e., round-trip cost must not exceed 15% of expected TP reward). Strictly tested on `TRAIN` (`<= 2024-12-09`) only; `VAL` and `HOLDOUT` untouched.
