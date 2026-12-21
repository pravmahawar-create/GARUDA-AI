# Strategy Status — Unified Benchmark Comparison (`PAPER ONLY`)

> **Policy:** `LIVE_TRADING=false` (paper default unless broker adapter enabled), `GQ-INTRADAY-002` Intraday 3m/5m Agents **`ACTIVE`** (`maxTradesPerDay=3`, `minConfidenceThreshold=75`, closed-candle + RSI exhaustion veto + ADX>=22).
> Daily Swing strategies are running in `PAPER_ONLY` forward test. Legacy `GQ-INTRADAY-001` setups (`ORB_0915_0930`, `PIVOT_R1_S1`, `VWAP_PULLBACK`) remain archived in `NEGATIVE_60D` for historical reference while upgraded `GQ-INTRADAY-002` (`docs/preregistration-GQ-INTRADAY-002.md`) is active.

## Unified Performance Table (`Daily Swing` + `Intraday 5m` vs `NIFTY Buy & Hold`)

| Track & Split | Strategy / Benchmark | N | Win% | PF | Gross P&L (INR) | Total Cost (INR) | Net P&L (INR) | Status |
|---|---|---:|---:|---:|---:|---:|---:|---|
| **Daily Swing — TRAIN** (`2021-12-08` to `2024-12-09`) | `BASELINE` (Capped) | 338 | 53.85% | 1.07 | — | — | +10,607.64 | `PAPER_FORWARD_ACTIVE` |
| **Daily Swing — TRAIN** | `SELECTIVE` (Capped) | 145 | 53.10% | 0.98 | — | — | -1,309.61 | `PAPER_FORWARD_ACTIVE` |
| **Daily Swing — TRAIN** | `TF_BREAKOUT` (Capped) | 169 | 43.20% | 1.23 | — | — | +20,009.82 | `PAPER_FORWARD_ACTIVE` |
| **Daily Swing — TRAIN** | `NIFTY_BUY_AND_HOLD` | — | — | — | — | — | **+40.92%** | Benchmark |
| **Daily Swing — VAL** (`2024-12-10` to `2025-12-05`) | `BASELINE` (Capped) | 113 | 53.10% | 0.92 | — | — | -3,820.93 | `PAPER_FORWARD_ACTIVE` |
| **Daily Swing — VAL** | `SELECTIVE` (Capped) | 39 | 58.97% | 1.23 | — | — | +2,774.32 | `PAPER_FORWARD_ACTIVE` |
| **Daily Swing — VAL** | `TF_BREAKOUT` (Capped) | 36 | 30.56% | 0.61 | — | — | -7,251.42 | `PAPER_FORWARD_ACTIVE` |
| **Daily Swing — VAL** | `NIFTY_BUY_AND_HOLD` | — | — | — | — | — | **+6.41%** | Benchmark |
| **Intraday 5m — 60D** (`2026-09-11` to `2026-12-10`) | `ORB_0915_0930` | 1,210 | 44.05% | 0.67 | +24,125.34 | 64,020.87 | -39,895.53 | `NEGATIVE_60D` (Locked) |
| **Intraday 5m — 60D** | `PIVOT_R1_S1` | 591 | 22.50% | 0.31 | +1,523.34 | 31,144.55 | -29,621.21 | `NEGATIVE_60D` (Locked) |
| **Intraday 5m — 60D** | `VWAP_PULLBACK` *(stocks only)* | 858 | 35.66% | 0.28 | +396.86 | 42,591.93 | -42,195.07 | `NEGATIVE_60D` (Locked) |
| **Intraday 5m — 60D** | `NIFTY_BUY_AND_HOLD` | — | — | — | — | — | **+11.19%** (`+2,603.55 pts`) | Benchmark |

## Key Diagnosis (`GQ-INTRADAY-DIAGNOSE-001`)
1. `ORB_0915_0930` shows small positive gross edge (`+₹19.94/trade`), but MIS cost drag (`₹52.91/trade` incl. `0.05%` slippage, or `₹27.32/trade` even at `0%` slippage) wipes it out (`-₹8,925.90` at `0%` slippage).
2. `PIVOT_R1_S1` (`+₹2.58/trade`) and `VWAP_PULLBACK` (`+₹0.46/trade`) have near-zero gross edge before costs.
3. All 3 intraday setups remain **`NEGATIVE_60D` locked** (`INFO_ONLY` mode) until a new pre-registration document and `>= 30` fresh forward-collected trades justify re-evaluation.
