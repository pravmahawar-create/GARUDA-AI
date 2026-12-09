# Strategy Status — Honest Benchmark Comparison

All three strategies (`BASELINE`, `SELECTIVE`, `TF_BREAKOUT`) are currently **behind NIFTY Buy & Hold** on portfolio-capped (`MAX_OPEN_POSITIONS = 5`, `MAX_TOTAL_EXPOSURE = ₹100,000`) backtests. The 60-trade live forward paper test (`PAPER_ONLY`) is their real exam.

## Portfolio-Capped Backtest vs NIFTY Buy & Hold (`Capital Base = ₹100,000`)

| Split | Strategy / Benchmark | N | Win% | PF | Net P&L (INR) | P&L / 100k % | Max DD % |
|---|---|---:|---:|---:|---:|---:|---:|
| **TRAIN** (`2021-12-08` to `2024-12-09`) | `BASELINE` (Capped) | 338 | 53.85% | 1.07 | +10,607.64 | +10.61% | 21.31% |
| **TRAIN** | `SELECTIVE` (Capped) | 145 | 53.10% | 0.98 | -1,309.61 | -1.31% | 15.92% |
| **TRAIN** | `TF_BREAKOUT` (Capped) | 169 | 43.20% | 1.23 | +20,009.82 | +20.01% | 11.26% |
| **TRAIN** | `NIFTY_BUY_AND_HOLD` | — | — | — | — | **+40.92%** | 16.47% |
| **VAL** (`2024-12-10` to `2025-12-05`) | `BASELINE` (Capped) | 113 | 53.10% | 0.92 | -3,820.93 | -3.82% | 14.87% |
| **VAL** | `SELECTIVE` (Capped) | 39 | 58.97% | 1.23 | +2,774.32 | +2.77% | 5.93% |
| **VAL** | `TF_BREAKOUT` (Capped) | 36 | 30.56% | 0.61 | -7,251.42 | -7.25% | 12.04% |
| **VAL** | `NIFTY_BUY_AND_HOLD` | — | — | — | — | **+6.41%** | 10.84% |

- **Current Verdict:** `NOT READY` for live capital. Forward paper test (`0/60` closed) is active in `PAPER_ONLY` mode.
