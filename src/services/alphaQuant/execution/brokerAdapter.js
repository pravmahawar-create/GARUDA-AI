/**
 * 🦅 GARUDA QUANT — BROKER ADAPTER INTERFACE + DRY-RUN & DHAN ADAPTERS
 * Strictly no hardcoded credentials; DhanBrokerAdapter reads ONLY from process.env.
 */

const crypto = require('crypto');

class BrokerAdapter {
  async placeOrder(_order) { throw new Error('NOT_IMPLEMENTED: placeOrder'); }
  async cancelOrder(_orderId) { throw new Error('NOT_IMPLEMENTED: cancelOrder'); }
  async getOrderStatus(_orderId) { throw new Error('NOT_IMPLEMENTED: getOrderStatus'); }
  async getPositions() { throw new Error('NOT_IMPLEMENTED: getPositions'); }
  async getFunds() { throw new Error('NOT_IMPLEMENTED: getFunds'); }
  async getQuote(_symbol) { throw new Error('NOT_IMPLEMENTED: getQuote'); }
}

class DryRunBroker extends BrokerAdapter {
  constructor(options = {}) {
    super();
    this.mode = 'DRY_RUN';
    this.availableFunds = Number(options.initialFunds ?? 100000);
    this.orders = new Map();
    this.positions = new Map();
    this.quotes = new Map(Object.entries(options.quotes || {}));
  }

  async placeOrder(order) {
    if (!order || !order.symbol || !order.qty || order.qty <= 0) {
      throw new Error('INVALID_ORDER_PARAMS');
    }
    const orderId = order.clientOrderId || `DRY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    if (this.orders.has(orderId)) {
      return this.orders.get(orderId);
    }
    const isSlOrder = order.orderType === 'SL' || order.orderType === 'SL-M';
    const status = isSlOrder ? 'TRIGGER_PENDING' : 'COMPLETE';
    const filledQty = isSlOrder ? 0 : Number(order.filledQty ?? order.qty);
    const rec = {
      orderId,
      clientOrderId: order.clientOrderId || orderId,
      symbol: order.symbol,
      side: order.side || 'BUY',
      qty: order.qty,
      filledQty,
      orderType: order.orderType || 'MARKET',
      price: Number(order.price || 0),
      triggerPrice: Number(order.triggerPrice || 0),
      status,
      simulated: true,
      placedAt: new Date().toISOString()
    };
    this.orders.set(orderId, rec);

    if (!isSlOrder && filledQty > 0) {
      const prev = this.positions.get(order.symbol) || { symbol: order.symbol, qty: 0, avgPrice: 0 };
      const signedQty = rec.side === 'BUY' ? filledQty : -filledQty;
      const newQty = prev.qty + signedQty;
      if (newQty === 0) {
        this.positions.delete(order.symbol);
      } else {
        this.positions.set(order.symbol, {
          symbol: order.symbol,
          qty: newQty,
          avgPrice: rec.price || prev.avgPrice
        });
      }
    }
    return rec;
  }

  async cancelOrder(orderId) {
    const ord = this.orders.get(orderId);
    if (!ord) throw new Error(`ORDER_NOT_FOUND: ${orderId}`);
    ord.status = 'CANCELLED';
    return ord;
  }

  async getOrderStatus(orderId) {
    const ord = this.orders.get(orderId);
    if (!ord) throw new Error(`ORDER_NOT_FOUND: ${orderId}`);
    return ord;
  }

  async getPositions() {
    return Array.from(this.positions.values());
  }

  async getFunds() {
    return { availableBalance: this.availableFunds, currency: 'INR', simulated: true };
  }

  async getQuote(symbol) {
    return this.quotes.get(symbol) || { symbol, ltp: 1000, simulated: true };
  }
}

class DhanBrokerAdapter extends BrokerAdapter {
  constructor(options = {}) {
    super();
    this.mode = 'DHAN_LIVE';
    this.baseUrl = options.baseUrl || 'https://api.dhan.co/v2';
  }

  _requireCredentials() {
    const clientId = process.env.DHAN_CLIENT_ID;
    const accessToken = process.env.DHAN_ACCESS_TOKEN;
    if (!clientId || !accessToken) {
      throw new Error('MISSING_BROKER_CREDENTIALS: DHAN_CLIENT_ID and DHAN_ACCESS_TOKEN must be set in .env');
    }
    return { clientId, accessToken };
  }

  async placeOrder(_order) {
    this._requireCredentials();
    throw new Error('DHAN_HTTP_NOT_ENABLED_IN_PAPER_PHASE');
  }
  async cancelOrder(_orderId) {
    this._requireCredentials();
    throw new Error('DHAN_HTTP_NOT_ENABLED_IN_PAPER_PHASE');
  }
  async getOrderStatus(_orderId) {
    this._requireCredentials();
    throw new Error('DHAN_HTTP_NOT_ENABLED_IN_PAPER_PHASE');
  }
  async getPositions() {
    this._requireCredentials();
    throw new Error('DHAN_HTTP_NOT_ENABLED_IN_PAPER_PHASE');
  }
  async getFunds() {
    this._requireCredentials();
    throw new Error('DHAN_HTTP_NOT_ENABLED_IN_PAPER_PHASE');
  }
  async getQuote(_symbol) {
    this._requireCredentials();
    throw new Error('DHAN_HTTP_NOT_ENABLED_IN_PAPER_PHASE');
  }
}

module.exports = { BrokerAdapter, DryRunBroker, DhanBrokerAdapter };
