# Pre-Registration: `GQ-INTRADAY-002` (3m/5m High-Conviction Intraday & Options Sniper)

- **Effective Date**: 2026-12-17
- **Status**: `ACTIVE` (Intraday Agents Enabled)
- **Supported Timeframes**: `3m`, `5m` (Closed-candle confirmation only)
- **Max Trades / Day**: `3` (High-conviction setups only; `Score >= 75%`)
- **Daily Loss Guard**: `4.5%` (`₹900` on `₹20,000` capital) | **Daily Profit Lock**: `9.0%` (`₹1,800`)

## Architectural Upgrades Over `GQ-INTRADAY-001`
1. **Closed-Candle Discipline**: Never evaluates an unclosed forming candle for fresh entry; Big-3 heavyweights (`HDFCBANK.NS`, `RELIANCE.NS`, `ICICIBANK.NS`) are timestamp-aligned to the closed candle.
2. **RSI Exhaustion Veto**: Hard-blocks Call entries when `RSI > 75` and Put entries when `RSI < 25`.
3. **ADX Chop Guard**: Hard-veto when `ADX < 22`.
4. **Spot Index Range-Activity & SRWAP**: Fixes zero-volume `^NSEI` feed (`Volume = 0`, `vwap === close`) via session range-weighted average price (`SRWAP`) and 20-period range expansion ratio.
5. **IST Clock Enforcement**: Weekend and NSE market-hour guards strictly use Asia/Kolkata (`IST`).
