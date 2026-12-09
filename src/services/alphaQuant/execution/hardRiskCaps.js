/**
 * 🦅 GARUDA QUANT — HARD RISK CAPS, FUNDS-BASED LIMITS & PERSISTENT KILL-SWITCH
 * - Effective per-trade cap = min(config fixed cap, 0.5% of broker availableBalance)
 * - Effective daily cap     = min(config fixed cap, 1.0% of broker availableBalance)
 * - Kill-switch state is persisted to disk; survives restarts; only manualUnlock() turns it OFF.
 */

const fs = require('fs');
const path = require('path');
const { RiskSentinel } = require('../../../trading/agents/riskSentinel');

const CAPS_PATH = path.join(__dirname, '..', '..', '..', 'config', 'executionRiskCaps.json');
const DEFAULT_KILL_SWITCH_PATH = path.join(__dirname, '..', '..', '..', '..', 'data', 'aq003v2', 'kill-switch.json');

function loadFrozenCaps(capsPath = CAPS_PATH) {
  const raw = JSON.parse(fs.readFileSync(capsPath, 'utf8'));
  return Object.freeze({
    maxLossPerTradeInr: Number(raw.maxLossPerTradeInr),
    maxLossPerDayInr: Number(raw.maxLossPerDayInr),
    maxOpenPositions: Number(raw.maxOpenPositions),
    maxOrderValueInr: Number(raw.maxOrderValueInr),
    rejectNakedOptions: Boolean(raw.rejectNakedOptions),
    confirmationTtlMs: Number(raw.confirmationTtlMs || 60000)
  });
}

class HardRiskGuard {
  constructor(options = {}) {
    this.caps = loadFrozenCaps(options.capsPath);
    this.sentinel = options.riskSentinel || new RiskSentinel();
    this.killSwitchPath = options.killSwitchPath || DEFAULT_KILL_SWITCH_PATH;
    this.dailyLossInr = Number(options.initialDailyLossInr || 0);
    this.killSwitchEngaged = false;
    this._loadKillSwitchState();
  }

  _loadKillSwitchState() {
    if (this.killSwitchPath && fs.existsSync(this.killSwitchPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(this.killSwitchPath, 'utf8'));
        if (data && data.engaged === true) {
          this.killSwitchEngaged = true;
          if (this.sentinel && this.sentinel.policy) {
            this.sentinel.policy.dailyLossLocked = true;
          }
        }
      } catch {
        // fail-closed: corrupt kill-switch file keeps kill-switch engaged
        this.killSwitchEngaged = true;
      }
    }
  }

  engageKillSwitch(reason = 'MANUAL_OR_RISK_TRIGGER') {
    this.killSwitchEngaged = true;
    if (this.sentinel && this.sentinel.policy) {
      this.sentinel.policy.dailyLossLocked = true;
    }
    if (this.killSwitchPath) {
      fs.mkdirSync(path.dirname(this.killSwitchPath), { recursive: true });
      fs.writeFileSync(this.killSwitchPath, JSON.stringify({
        engaged: true,
        reason,
        engagedAt: new Date().toISOString()
      }, null, 2), 'utf8');
    }
  }

  manualUnlock(unlockToken) {
    if (typeof unlockToken !== 'string' || !/^UNLOCK-KILLSWITCH-[A-F0-9]{6,}$/.test(unlockToken)) {
      return { unlocked: false, reason: 'INVALID_UNLOCK_TOKEN' };
    }
    this.killSwitchEngaged = false;
    this.dailyLossInr = 0;
    if (this.sentinel && this.sentinel.policy) {
      this.sentinel.policy.dailyLossLocked = false;
    }
    if (this.killSwitchPath) {
      fs.mkdirSync(path.dirname(this.killSwitchPath), { recursive: true });
      fs.writeFileSync(this.killSwitchPath, JSON.stringify({
        engaged: false,
        unlockedAt: new Date().toISOString()
      }, null, 2), 'utf8');
    }
    return { unlocked: true };
  }

  recordRealizedLoss(pnlInr, availableBalanceInr = null) {
    if (pnlInr < 0) {
      this.dailyLossInr += Math.abs(pnlInr);
      const effectiveDailyCap = Number.isFinite(availableBalanceInr) && availableBalanceInr > 0
        ? Math.min(this.caps.maxLossPerDayInr, availableBalanceInr * 0.01)
        : this.caps.maxLossPerDayInr;
      if (this.dailyLossInr >= effectiveDailyCap) {
        this.engageKillSwitch('DAILY_LOSS_CAP_HIT');
      }
    }
    return { dailyLossInr: this.dailyLossInr, killSwitchEngaged: this.killSwitchEngaged };
  }

  validateOrder(order, currentOpenPositionsCount = 0, availableBalanceInr = null) {
    if (this.killSwitchEngaged || this.sentinel?.policy?.dailyLossLocked) {
      this.killSwitchEngaged = true;
      return { allowed: false, reason: 'KILL_SWITCH_ENGAGED' };
    }
    if (!Number.isFinite(availableBalanceInr) || availableBalanceInr <= 0) {
      return { allowed: false, reason: 'FUNDS_UNAVAILABLE_OR_INVALID' };
    }
    if (this.caps.rejectNakedOptions && order.isOption) {
      return { allowed: false, reason: 'NAKED_OPTIONS_REJECTED' };
    }
    if (!Number.isFinite(order.stopLoss) || order.stopLoss <= 0 || order.stopLoss >= order.entry) {
      return { allowed: false, reason: 'MISSING_OR_INVALID_STOP_LOSS' };
    }
    if (currentOpenPositionsCount >= this.caps.maxOpenPositions) {
      return { allowed: false, reason: 'MAX_OPEN_POSITIONS_REACHED' };
    }
    const orderValue = Number(order.entry) * Number(order.qty);
    if (orderValue > this.caps.maxOrderValueInr) {
      return { allowed: false, reason: 'MAX_ORDER_VALUE_EXCEEDED' };
    }

    const effectiveTradeCap = Math.min(this.caps.maxLossPerTradeInr, availableBalanceInr * 0.005);
    const effectiveDailyCap = Math.min(this.caps.maxLossPerDayInr, availableBalanceInr * 0.01);

    const maxLossTrade = (Number(order.entry) - Number(order.stopLoss)) * Number(order.qty);
    if (maxLossTrade > effectiveTradeCap) {
      return { allowed: false, reason: 'MAX_LOSS_PER_TRADE_EXCEEDED', effectiveTradeCap };
    }
    if (this.dailyLossInr + maxLossTrade > effectiveDailyCap) {
      return { allowed: false, reason: 'MAX_DAILY_LOSS_CAP_WOULD_EXCEED', effectiveDailyCap };
    }
    return {
      allowed: true,
      maxLossTrade: Number(maxLossTrade.toFixed(2)),
      orderValue: Number(orderValue.toFixed(2)),
      effectiveTradeCap: Number(effectiveTradeCap.toFixed(2)),
      effectiveDailyCap: Number(effectiveDailyCap.toFixed(2))
    };
  }
}

module.exports = { HardRiskGuard, loadFrozenCaps, CAPS_PATH, DEFAULT_KILL_SWITCH_PATH };
