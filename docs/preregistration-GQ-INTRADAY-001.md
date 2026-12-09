# Pre-Registration: GQ-INTRADAY-001 (Research-Only Study)

- **Date:** 2026-12-10
- **Scope:** Research-only backtest on available local intraday data (`data/intraday/` & `data/historical/gq95_60d_intraday_universe.json`). Zero strategy tuning, zero live signals.
- **Holdout:** Strictly SEALED (`> 2025-12-05`).

## 1. Execution & Data Rules (Fixed BEFORE Run)
- **Entry:** Next 5m bar's `open` immediately after the signal 5m bar closes.
- **ATR Period:** `14` (on 5m bars).
- **Max Trades:** `1` trade per symbol per trading day.
- **Flat Exit:** Mandatory square-off at `15:15 IST` (if neither SL nor TP hit earlier).
- **Same-Bar Ambiguity:** If both SL and TP are touched inside the same 5m bar, **SL is triggered first** (conservative fill).
- **Capital Base:** `INR 100,000` (`max 1000` INR risk per trade, `max 25,000` INR notional per trade).
- **Multiple Testing Disclosure:** `3` strategies × `21` symbols (`^NSEI` + `20` liquid NSE stocks) = **`63` strategy-symbol combinations** tested.
- **Minimum Sample Gate:** If `< 60` trading days of 5m data are available -> label **`NO VERDICT`** (`"abhi kam data"`).

## 2. Three Pre-Registered Setups
1. **ORB (`09:15–09:30` IST Breakout):**
   - Opening range = High/Low of first 3 five-minute bars (`09:15`, `09:20`, `09:25` IST).
   - Confirmation candle: `09:30` IST or later 5m bar closes strictly above `OR_High` (LONG) or below `OR_Low` (SHORT) with `close != open`.
   - SL = opposite range edge (`OR_Low` for LONG, `OR_High` for SHORT); TP = `entry +/- 1.5 * (OR_High - OR_Low)`.
2. **Pivot `R1/S1` Reversal:**
   - Classic floor pivots (`P, R1, S1`) computed from the **previous closed trading day's** High/Low/Close.
   - Confirmation candle:
     - SHORT at `R1`: bar `high >= R1` AND `close < R1` AND `close < open` (bearish rejection).
     - LONG at `S1`: bar `low <= S1` AND `close > S1` AND `close > open` (bullish rejection).
   - SL = `R1 + 0.5 * ATR14` (SHORT) / `S1 - 0.5 * ATR14` (LONG); TP = `P` (Pivot).
3. **VWAP Pullback:**
   - Session cumulative VWAP computed from `09:15 IST`.
   - Confirmation candle:
     - LONG: prior bar `close > VWAP`, current bar `low <= VWAP` and `close > VWAP` and `close > open`.
     - SHORT: prior bar `close < VWAP`, current bar `high >= VWAP` and `close < VWAP` and `close < open`.
   - SL = current bar `low - 0.5 * ATR14` (LONG) / `high + 0.5 * ATR14` (SHORT); TP = `entry +/- 1.5 * riskDist`.

## 3. Intraday MIS Cost Formula (`intradayCostModel.js`)
- **Brokerage:** `min(20, 0.0003 * buyVal) + min(20, 0.0003 * sellVal)`
- **STT:** `0.00025 * sellVal` *(sell side only)*
- **Exchange Txn:** `0.0000325 * (buyVal + sellVal)`
- **SEBI:** `0.000001 * (buyVal + sellVal)`
- **Stamp Duty:** `0.00003 * buyVal` *(buy side only)*
- **GST:** `0.18 * (brokerage + exchangeTxn + sebi)`
- **Slippage:** `0.0005 * (buyVal + sellVal)` *(0.05% per side)*
