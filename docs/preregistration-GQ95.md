# Pre-Registration Protocol: GQ-95-SELECTIVE-PRECISION-001

**Mission ID:** GQ-95-SELECTIVE-PRECISION-001  
**Mode:** AQ-004 PAPER ONLY (Zero Live Orders, RiskSentinel Limits Unchanged)  
**Pre-Registered Before:** Strategy/filter code implementation and dataset holdout evaluation.

## 1. Definition of Accuracy & Costs
- **Win Definition**: A trade is a WIN if and only if `netPnl > 0` **after** all realistic friction:
  - Brokerage: `min(₹20/order, 0.03% turnover)` per side (`max ₹40` round-trip)
  - STT: `0.10%` on both buy & sell for CNC Delivery (`0.025%` sell-side for MIS Intraday)
  - Exchange + SEBI fees: `0.0035%` turnover
  - Stamp Duty: `0.015%` buy-side (CNC) / `0.003%` (MIS)
  - GST: `18%` on brokerage + exchange fees
  - Slippage: **minimum `0.05%` per side** (`0.10%` round-trip)
- **Precision vs Coverage**:
  - **Precision (Win Rate on Taken Trades)**: `wins / takenTrades`
  - **Coverage**: `uniqueTradeDays / totalTradingDays`

## 2. Mandatory Pass Gates (ALL Must Pass)
| Gate | Metric | Threshold |
|---|---|---|
| (a) | Win Rate Point Estimate & Wilson 95% Lower Bound | Point `>= 95.0%` AND Wilson 95% LB `>= 90.0%` |
| (b) | Profit Factor (after all costs) | `>= 1.50` |
| (c) | Net Expectancy per Trade (after all costs) | `> ₹0` |
| (d) | Payoff Ratio (`Avg Win / Avg Loss`) | `>= 0.50` (prevents tiny-target / huge-SL distortion) |
| (e) | Max Equity Drawdown | `<= 10.0%` |
| (f) | Minimum Sample Size on Holdout | `N >= 60` trades |
| (g) | Coverage | Explicitly reported (`tradeDays / totalDays`) |

## 3. Search Budget & Multiple-Testing Correction
- **Maximum Experiment Budget**: `K = 12` pre-specified configurations evaluated on Train (60%) / Validation (20%) only.
- **Multiple-Testing Correction**: Bonferroni-adjusted significance level `alpha_adj = 0.05 / 12 = 0.00417` for binomial / Wilson confidence checks and deflated expectation checks.
- **Data Split**: Chronological `60% Train / 20% Validation / 20% FINAL HOLDOUT` with boundary purge & embargo (no overlapping trade leakage).
- **Holdout Lock**: Holdout SHA-256 hash is committed in Phase 1 before opening Holdout. Holdout is opened at most **once**.

## 4. Stop Rule (Non-Negotiable)
- If the selective engine fails any Pass Gate on Validation (or fails Robustness / Ablation), **STOP immediately**.
- Do **NOT** retune parameters, do **NOT** loosen `Avg Win / Avg Loss >= 0.50`, and do **NOT** burn Holdout with iterative tuning.
- Report final verdict as **`NOT ACHIEVED`** with the best honestly observed Validation/Holdout metrics and root-cause limitations.
