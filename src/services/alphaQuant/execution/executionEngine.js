/**
 * 🦅 GARUDA QUANT — HARDENED SAFE EXECUTION ENGINE
 * - Funds-based dynamic risk caps (0.5% trade, 1% day) via broker.getFunds()
 * - Telegram CONFIRM/REJECT restricted to ALLOWED_TELEGRAM_USER_IDS
 * - Idempotent clientOrderId (checks getOrderStatus before retry) & partial-fill SL sizing
 * - SL fail-safe: if SL placement fails after entry fill -> immediate market exit + kill-switch ON
 * - 4-Lock LiveTradingGate + 5-min Reconciliation + Hash-chained JSONL audit log
 */

const path = require('path');
const crypto = require('crypto');
const { appendHashChainedEntry } = require('../math/hashChainedLog');
const { checkLiveTradingLock } = require('./liveTradingGate');
const { HardRiskGuard } = require('./hardRiskCaps');
const { DryRunBroker, MotilalOswalBrokerAdapter, DeltaExchangeBrokerAdapter } = require('./brokerAdapter');

const DEFAULT_ORDER_AUDIT_LOG = path.join(__dirname, '..', '..', '..', '..', 'data', 'aq003v2', 'order-audit-log.jsonl');

function parseAllowedTelegramIds(rawIds = process.env.ALLOWED_TELEGRAM_USER_IDS) {
  if (!rawIds || typeof rawIds !== 'string') return new Set();
  return new Set(rawIds.split(',').map(s => s.trim()).filter(Boolean));
}

function isCryptoSymbol(symbol) {
  const s = String(symbol || '').trim().toUpperCase().replace(/^BINANCE:/, '');
  if (!s || s.includes('USDINR') || s.includes('EURINR') || s.includes('GBPINR') || s.includes('JPYINR')) {
    return false;
  }
  return /^(BTC|ETH|SOL|XRP|DOGE|BNB|AVAX|ADA|DOT|MATIC|LINK|LTC)(USD|USDT)?$/.test(s) || s.endsWith('USDT');
}

function selectDefaultBroker(options = {}) {
  if (options.broker) return options.broker;
  if (options.brokerMode === 'DRY_RUN' || options.brokerType === 'dry_run') return new DryRunBroker(options.dryRunOptions);
  if (options.brokerType === 'delta' || options.brokerMode === 'DELTA_EXCHANGE') {
    return new DeltaExchangeBrokerAdapter(options.deltaOptions);
  }
  const hasDelta = Boolean(process.env.DELTA_API_KEY && process.env.DELTA_API_SECRET);
  if (options.symbol && isCryptoSymbol(options.symbol) && (hasDelta || options.preferDelta)) {
    return new DeltaExchangeBrokerAdapter(options.deltaOptions);
  }
  const hasMotilal = Boolean(process.env.MOTILAL_API_KEY && process.env.MOTILAL_CLIENT_CODE);
  if (options.brokerMode === 'MOTILAL_MOAPI' || options.brokerType === 'motilal' || hasMotilal) {
    return new MotilalOswalBrokerAdapter(options.motilalOptions);
  }
  return new DryRunBroker(options.dryRunOptions);
}

function extractAvailableBalance(funds) {
  if (funds && Number.isFinite(Number(funds.availableBalance))) {
    return Number(funds.availableBalance);
  }
  if (funds && Array.isArray(funds.data)) {
    const fnoRow = funds.data.find(r => Number(r.srno) === 103 || /for fno/i.test(String(r.particulars || '')));
    const cashRow = funds.data.find(r => Number(r.srno) === 102 || /for cash/i.test(String(r.particulars || '')));
    const fnoAvail = fnoRow ? Number(fnoRow.amount || 0) : 0;
    const cashAvail = cashRow ? Number(cashRow.amount || 0) : 0;
    return fnoAvail > 0 ? fnoAvail : cashAvail;
  }
  return NaN;
}

class SafeExecutionEngine {
  constructor(options = {}) {
    this.broker = selectDefaultBroker(options);
    this.riskGuard = options.riskGuard || new HardRiskGuard();
    this.auditLogPath = options.auditLogPath || DEFAULT_ORDER_AUDIT_LOG;
    this.isLiveMode = options.isLiveMode === true || (
      this.broker instanceof MotilalOswalBrokerAdapter &&
      String(process.env.MOTILAL_LIVE_ENABLED || 'false').toLowerCase() === 'true'
    ) || (
      this.broker instanceof DeltaExchangeBrokerAdapter &&
      String(process.env.DELTA_LIVE_ENABLED || 'false').toLowerCase() === 'true'
    );
    this.liveGateOptions = options.liveGateOptions || {};
    this.allowedTelegramUserIds = options.allowedTelegramUserIds
      ? new Set(options.allowedTelegramUserIds.map(String))
      : parseAllowedTelegramIds();
    this.pendingConfirmations = new Map();
    this.usedTokens = new Set();
    this.localPositions = new Map();
    this.reconciliationBlocked = false;
    this.reconcileTimer = null;
  }

  _audit(event, payload) {
    return appendHashChainedEntry(this.auditLogPath, {
      event,
      brokerMode: this.broker.mode || 'UNKNOWN',
      ...payload,
      ts: new Date().toISOString()
    });
  }

  async createPendingConfirmation(signal, options = {}) {
    const nowMs = (options.now ? new Date(options.now) : new Date()).getTime();
    if (this.reconciliationBlocked) {
      this._audit('ORDER_BLOCKED_RECONCILIATION', { signalId: signal.signalId, symbol: signal.symbol });
      return { created: false, reason: 'RECONCILIATION_MISMATCH_BLOCKED' };
    }

    let availableBalance = null;
    try {
      if (typeof this.broker.ensureAuthenticated === 'function') {
        await this.broker.ensureAuthenticated();
      }
      const funds = await this.broker.getFunds();
      availableBalance = extractAvailableBalance(funds);
    } catch (err) {
      this._audit('ORDER_BLOCKED_FUNDS_FETCH_FAIL', { signalId: signal.signalId, error: err.message });
      return { created: false, reason: 'FUNDS_FETCH_FAILED' };
    }
    if (!Number.isFinite(availableBalance) || availableBalance <= 0) {
      this._audit('ORDER_BLOCKED_FUNDS_INVALID', { signalId: signal.signalId, availableBalance });
      return { created: false, reason: 'FUNDS_FETCH_FAILED' };
    }

    const riskCheck = this.riskGuard.validateOrder(signal, this.localPositions.size, availableBalance);
    if (!riskCheck.allowed) {
      this._audit('ORDER_REJECTED_RISK', { signalId: signal.signalId, symbol: signal.symbol, reason: riskCheck.reason });
      return { created: false, reason: riskCheck.reason };
    }

    const confirmToken = `ORD-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const expiresAtMs = nowMs + this.riskGuard.caps.confirmationTtlMs;
    const pending = {
      signalId: signal.signalId,
      symbol: signal.symbol,
      side: signal.action || 'BUY',
      qty: signal.qty,
      entry: signal.entry,
      stopLoss: signal.stopLoss,
      target: signal.target,
      maxLossRs: riskCheck.maxLossTrade,
      confirmToken,
      expiresAtMs,
      status: 'PENDING_CONFIRM'
    };
    this.pendingConfirmations.set(signal.signalId, pending);

    const telegramPayload = {
      text: [
        `🛡️ [EXECUTION CONFIRMATION]`,
        `Instrument: ${signal.symbol}`,
        `Qty: ${signal.qty} | Entry: Rs ${signal.entry}`,
        `SL: Rs ${signal.stopLoss} | Target: Rs ${signal.target}`,
        `Max Loss: Rs ${riskCheck.maxLossTrade}`,
        `Expires in 60s`
      ].join('\n'),
      inline_keyboard: [[
        { text: '✅ CONFIRM', callback_data: `CONFIRM:${signal.signalId}:${confirmToken}` },
        { text: '❌ REJECT', callback_data: `REJECT:${signal.signalId}:${confirmToken}` }
      ]]
    };

    this._audit('ORDER_CONFIRM_REQUESTED', { signalId: signal.signalId, symbol: signal.symbol, maxLossRs: riskCheck.maxLossTrade });
    return { created: true, confirmToken, expiresAtMs, telegramPayload };
  }

  async _placeIdempotentOrder(orderPayload) {
    try {
      const existing = await this.broker.getOrderStatus(orderPayload.clientOrderId);
      if (existing && existing.orderId) {
        return { order: existing, deduplicated: true };
      }
    } catch {
      // Not found -> place new order
    }
    const placed = await this.broker.placeOrder(orderPayload);
    return { order: placed, deduplicated: false };
  }

  async handleConfirmation({ signalId, confirmToken, action, telegramUserId, now }) {
    if (this.allowedTelegramUserIds.size > 0) {
      if (!telegramUserId || !this.allowedTelegramUserIds.has(String(telegramUserId))) {
        this._audit('UNAUTHORIZED_TELEGRAM_USER_ALERT', { signalId, telegramUserId: telegramUserId || null, action });
        return { executed: false, alert: true, reason: 'UNAUTHORIZED_TELEGRAM_USER' };
      }
    } else if (telegramUserId !== undefined) {
      // If ALLOWED_TELEGRAM_USER_IDS is empty/unset, fail-closed on Telegram callbacks
      this._audit('UNAUTHORIZED_TELEGRAM_USER_ALERT', { signalId, telegramUserId, reason: 'ALLOWLIST_EMPTY' });
      return { executed: false, alert: true, reason: 'UNAUTHORIZED_TELEGRAM_USER' };
    }

    const nowMs = (now ? new Date(now) : new Date()).getTime();
    const pending = this.pendingConfirmations.get(signalId);

    if (!pending || pending.confirmToken !== confirmToken || this.usedTokens.has(confirmToken)) {
      this._audit('ORDER_CONFIRM_INVALID_OR_DUPLICATE', { signalId, action });
      return { executed: false, reason: 'INVALID_OR_DUPLICATE_CONFIRM_TOKEN' };
    }

    if (nowMs > pending.expiresAtMs) {
      this.usedTokens.add(confirmToken);
      pending.status = 'EXPIRED';
      this._audit('ORDER_CONFIRM_EXPIRED', { signalId, symbol: pending.symbol });
      return { executed: false, reason: 'CONFIRMATION_EXPIRED' };
    }

    if (action === 'REJECT') {
      this.usedTokens.add(confirmToken);
      pending.status = 'REJECTED';
      this._audit('ORDER_REJECTED_BY_USER', { signalId, symbol: pending.symbol });
      return { executed: false, reason: 'USER_REJECTED' };
    }

    if (this.reconciliationBlocked) {
      this._audit('ORDER_BLOCKED_RECONCILIATION', { signalId, symbol: pending.symbol });
      return { executed: false, reason: 'RECONCILIATION_MISMATCH_BLOCKED' };
    }

    if (this.isLiveMode) {
      const gate = await checkLiveTradingLock(this.liveGateOptions);
      if (!gate.allowed) {
        this._audit('LIVE_ORDER_BLOCKED', { signalId, symbol: pending.symbol, missing: gate.missing });
        return { executed: false, reason: 'LIVE_BLOCKED', missing: gate.missing };
      }
    }

    const entryClientOrderId = `GQ-${signalId}-ENTRY`;
    const entryRes = await this._placeIdempotentOrder({
      clientOrderId: entryClientOrderId,
      symbol: pending.symbol,
      side: pending.side,
      qty: pending.qty,
      orderType: 'MARKET',
      price: pending.entry
    });
    const entryOrder = entryRes.order;
    const filledQty = Number(entryOrder.filledQty ?? entryOrder.qty ?? pending.qty);

    // Consume token once entry order is confirmed/placed
    this.usedTokens.add(confirmToken);

    let slOrder;
    try {
      const slClientOrderId = `GQ-${signalId}-SL`;
      const slRes = await this._placeIdempotentOrder({
        clientOrderId: slClientOrderId,
        symbol: pending.symbol,
        side: pending.side === 'BUY' ? 'SELL' : 'BUY',
        qty: filledQty,
        orderType: 'SL',
        triggerPrice: pending.stopLoss,
        price: pending.stopLoss
      });
      slOrder = slRes.order;
    } catch (slErr) {
      // SL FAIL-SAFE: emergency market exit + alert + persistent kill-switch ON
      let emergencyExit = null;
      try {
        emergencyExit = await this.broker.placeOrder({
          clientOrderId: `GQ-${signalId}-EMERGENCY-EXIT`,
          symbol: pending.symbol,
          side: pending.side === 'BUY' ? 'SELL' : 'BUY',
          qty: filledQty,
          orderType: 'MARKET',
          price: pending.entry
        });
      } catch {
        // recorded in audit
      }
      this.riskGuard.engageKillSwitch(`SL_FAILED_FOR_${signalId}`);
      this._audit('SL_FAILED_EMERGENCY_EXIT_KILL_SWITCH', {
        signalId,
        symbol: pending.symbol,
        filledQty,
        slError: slErr.message,
        emergencyExitOrderId: emergencyExit?.orderId || null
      });
      return {
        executed: false,
        alert: true,
        killSwitchEngaged: true,
        reason: 'SL_FAILED_EMERGENCY_EXIT',
        emergencyExit
      };
    }

    const signedQty = pending.side === 'BUY' ? filledQty : -filledQty;
    this.localPositions.set(pending.symbol, (this.localPositions.get(pending.symbol) || 0) + signedQty);
    pending.status = 'EXECUTED';

    this._audit('ORDER_PLACED_WITH_SL', {
      signalId,
      symbol: pending.symbol,
      requestedQty: pending.qty,
      filledQty,
      entryOrderId: entryOrder.orderId,
      slOrderId: slOrder.orderId,
      stopLoss: pending.stopLoss,
      deduplicated: entryRes.deduplicated
    });

    return { executed: true, filledQty, entryOrder, slOrder };
  }

  async reconcileBrokerState() {
    if (typeof this.broker.ensureAuthenticated === 'function') {
      await this.broker.ensureAuthenticated();
    }
    const rawPositions = await this.broker.getPositions();
    const brokerPositions = Array.isArray(rawPositions)
      ? rawPositions
      : Array.isArray(rawPositions?.data)
        ? rawPositions.data.map(p => ({
            symbol: p.symbol || p.product_symbol || p.tradingSymbol || p.scripname || String(p.symboltoken || ''),
            qty: Number(p.netquantity ?? p.size ?? ((p.buyquantity || 0) - (p.sellquantity || 0)) ?? p.qty ?? 0)
          }))
        : [];
    const brokerMap = new Map(brokerPositions.map(p => [p.symbol, p.qty]));
    const mismatches = [];

    for (const [sym, localQty] of this.localPositions.entries()) {
      const bQty = brokerMap.get(sym) || 0;
      if (bQty !== localQty) {
        mismatches.push({ symbol: sym, localQty, brokerQty: bQty, type: 'QTY_MISMATCH' });
      }
    }
    for (const [sym, bQty] of brokerMap.entries()) {
      if (!this.localPositions.has(sym) && bQty !== 0) {
        mismatches.push({ symbol: sym, localQty: 0, brokerQty: bQty, type: 'UNKNOWN_BROKER_POSITION' });
      }
    }

    if (mismatches.length > 0) {
      this.reconciliationBlocked = true;
      this._audit('RECONCILIATION_MISMATCH_ALERT', { mismatches });
      return { matched: false, alert: true, blocked: true, mismatches };
    }
    return { matched: true, alert: false, blocked: false, mismatches: [] };
  }

  startReconciliation(intervalMs = 5 * 60 * 1000) {
    if (this.reconcileTimer) return;
    this.reconcileTimer = setInterval(() => {
      this.reconcileBrokerState().catch(() => {});
    }, intervalMs);
    if (this.reconcileTimer.unref) this.reconcileTimer.unref();
  }

  stopReconciliation() {
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
    this.reconcileTimer = null;
  }
}

module.exports = { SafeExecutionEngine, DEFAULT_ORDER_AUDIT_LOG, parseAllowedTelegramIds, selectDefaultBroker, isCryptoSymbol };
