# GARUDA Quant — Go-Live Execution Runbook

> **Current Status:** `LIVE_BLOCKED` (`LIVE_TRADING=false` by default). Do NOT enable live capital until all 7 gates in `liveReadinessChecklist.js` pass (`60/60` forward paper trades, `PF >= 1.3`, `Expectancy > 0`).

## 1. Broker Setup Steps (Dhan / Selected Broker)
1. Complete Demat + Trading account activation and API subscription with the chosen broker (see `docs/broker-requirements.md`).
2. Store credentials **strictly in local `.env`** (never in git, logs, or scripts):
   - `DHAN_CLIENT_ID=...`
   - `DHAN_ACCESS_TOKEN=...`
   - `BROKER_SANDBOX_URL=...`
   - `BROKER_SANDBOX_API_KEY=...`
3. Keep `LIVE_TRADING=false` during sandbox testing.

## 2. Sandbox Test Checklist (Gate 6)
- [ ] Verify `DryRunBroker` test suite passes (`tests/gq_execution_build.test.js`).
- [ ] Verify `checkBrokerSandbox()` returns `passed: true` against broker sandbox endpoint.
- [ ] Test 1-share limit/SL order placement, status polling, and cancellation in sandbox.
- [ ] Verify 5-min `reconcileBrokerState()` matches broker positions with `order-audit-log.jsonl`.

## 3. Day-1 Risk Limits Formula
- **Daily Max Loss Limit:** `maxLossPerDayInr = 0.01 * accountCapitalInr` (**max 1% of account equity**; e.g., on `₹100,000` capital, max daily loss = `₹1,000`–`₹3,000` per `executionRiskCaps.json`).
- **Per-Trade Max Loss:** `<= 0.5% * accountCapitalInr` (with mandatory Stop Loss order placed alongside every entry).
- **Max Open Positions:** `5` concurrent positions; **Naked Options:** `REJECTED`.
- **Kill-Switch:** Auto-engages immediately when `dailyLossInr >= maxLossPerDayInr`.

## 4. Rollback & Emergency Stop
1. **Instant Kill-Switch:** Set `LIVE_TRADING=false` in `.env` and delete `data/aq003v2/live-approval.token`.
2. **Cancel Scheduled Tasks (if needed):**
   ```powershell
   schtasks /Delete /TN "GARUDA_Smoke_Monitor" /F
   schtasks /Delete /TN "GARUDA_Paper_Scan_Daily" /F
   schtasks /Delete /TN "GARUDA_Intraday_Archiver" /F
   schtasks /Delete /TN "GARUDA_Missed_Run_Guard" /F
   ```
3. Verify `verifyHashChain('data/aq003v2/order-audit-log.jsonl')` and reconcile open broker positions manually in broker terminal.
