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

class MotilalOswalBrokerAdapter extends BrokerAdapter {
  constructor(options = {}) {
    super();
    this.mode = 'MOTILAL_MOAPI';
    this.baseUrl = (options.baseUrl || process.env.MOTILAL_BASE_URL || 'https://openapi.motilaloswal.com').replace(/\/+$/, '');
    this._runtimeAuthToken = options.authToken || null;
  }

  setAuthToken(token) {
    this._runtimeAuthToken = token || null;
    MotilalOswalBrokerAdapter._sharedRuntimeAuthToken = token || null;
  }

  static _base32Decode(secret) {
    const cleaned = String(secret || '').toUpperCase().replace(/[\s=-]+/g, '');
    if (!cleaned) {
      throw new Error('INVALID_TOTP_SECRET: Empty base32 secret');
    }
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0;
    let value = 0;
    const bytes = [];
    for (let i = 0; i < cleaned.length; i++) {
      const idx = alphabet.indexOf(cleaned[i]);
      if (idx === -1) {
        throw new Error('INVALID_TOTP_SECRET: Non-base32 character encountered');
      }
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        bytes.push((value >>> (bits - 8)) & 0xff);
        bits -= 8;
      }
    }
    return Buffer.from(bytes);
  }

  static generateTotp(secret, options = {}) {
    const key = MotilalOswalBrokerAdapter._base32Decode(secret);
    const step = options.step !== undefined ? Number(options.step) : 30;
    const digits = options.digits !== undefined ? Number(options.digits) : 6;
    const algorithm = options.algorithm || 'sha1';
    const timestampMs = options.timestampMs !== undefined ? Number(options.timestampMs) : Date.now();

    if (!Number.isFinite(step) || step <= 0) {
      throw new Error('INVALID_TOTP_PARAMS: step must be a positive number');
    }
    if (!Number.isInteger(digits) || digits < 4 || digits > 10) {
      throw new Error('INVALID_TOTP_PARAMS: digits must be an integer between 4 and 10');
    }
    if (!Number.isFinite(timestampMs) || timestampMs < 0) {
      throw new Error('INVALID_TOTP_PARAMS: timestampMs must be a non-negative finite number');
    }

    const counter = Math.floor(timestampMs / 1000 / step);

    const counterBuf = Buffer.alloc(8);
    counterBuf.writeBigUInt64BE(BigInt(counter), 0);

    const hmac = crypto.createHmac(algorithm, key).update(counterBuf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff);

    return String(binary % (10 ** digits)).padStart(digits, '0');
  }

  async loginWithTotp(options = {}) {
    const apiKey = options.apiKey || process.env.MOTILAL_API_KEY;
    const apiSecret = options.apiSecret || process.env.MOTILAL_API_SECRET || '';
    const clientCode = options.clientCode || process.env.MOTILAL_CLIENT_CODE;
    const password = options.password || process.env.MOTILAL_PASSWORD;
    const twoFactor = options.twoFactor || process.env.MOTILAL_2FA_DOB_OR_PAN;
    const totpSecret = options.totpSecret || process.env.MOTILAL_TOTP_SECRET;
    const totp = options.totp || (totpSecret ? MotilalOswalBrokerAdapter.generateTotp(totpSecret, { timestampMs: options.timestampMs }) : null);

    if (!apiKey || !clientCode || !password || !twoFactor || !totp) {
      throw new Error('MISSING_MOTILAL_LOGIN_CREDENTIALS: MOTILAL_API_KEY, MOTILAL_CLIENT_CODE, MOTILAL_PASSWORD, MOTILAL_2FA_DOB_OR_PAN, and MOTILAL_TOTP_SECRET must be set');
    }

    const vendorCode = options.vendorCode || process.env.MOTILAL_VENDOR_CODE || clientCode;
    const sourceId = options.sourceId || process.env.MOTILAL_SOURCE_ID || 'WEB';
    const hashedPassword = crypto.createHash('sha256').update(`${password}${apiKey}`).digest('hex');

    const headers = this._buildHeaders({
      apiKey,
      apiSecret,
      clientCode,
      authToken: '',
      vendorCode,
      sourceId
    });
    delete headers.Authorization;

    const fetchFn = options.fetchImpl || global.fetch;
    const res = await fetchFn(`${this.baseUrl}/rest/login/v7/authdirectapi`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        userid: clientCode,
        password: hashedPassword,
        '2FA': twoFactor,
        totp: String(totp)
      }),
      signal: AbortSignal.timeout(15000)
    });

    const data = await res.json().catch(() => ({}));
    const authToken = data.AuthToken || data.authToken || data.data?.AuthToken || data.data?.authToken || null;
    if (!res.ok || data.status === 'ERROR' || !authToken) {
      throw new Error(`MOTILAL_LOGIN_ERROR (${res.status}): ${data.message || data.error || 'Authentication failed'}`);
    }

    this.setAuthToken(String(authToken));
    return {
      success: true,
      status: data.status || 'SUCCESS',
      message: data.message || 'LOGIN_OK',
      tokenSet: true
    };
  }

  async ensureAuthenticated(options = {}) {
    const apiKey = options.apiKey || process.env.MOTILAL_API_KEY;
    const clientCode = options.clientCode || process.env.MOTILAL_CLIENT_CODE;
    if (!apiKey || !clientCode) {
      return { authenticated: false, reason: 'MISSING_MOTILAL_CREDENTIALS' };
    }

    const existingToken = this._runtimeAuthToken || MotilalOswalBrokerAdapter._sharedRuntimeAuthToken || process.env.MOTILAL_AUTH_TOKEN;
    if (existingToken && !options.force) {
      this._runtimeAuthToken = existingToken;
      return { authenticated: true, source: 'EXISTING_TOKEN' };
    }

    const password = options.password || process.env.MOTILAL_PASSWORD;
    const twoFactor = options.twoFactor || process.env.MOTILAL_2FA_DOB_OR_PAN;
    const totpSecret = options.totpSecret || process.env.MOTILAL_TOTP_SECRET;
    if (!password || !twoFactor || (!totpSecret && !options.totp)) {
      return { authenticated: false, reason: 'MISSING_MOTILAL_LOGIN_CREDENTIALS' };
    }

    if (MotilalOswalBrokerAdapter._loginInFlight && !options.force) {
      return MotilalOswalBrokerAdapter._loginInFlight;
    }

    const runLogin = async () => {
      const parsedRetries = Number(options.retries);
      const retries = Number.isFinite(parsedRetries) ? parsedRetries : 2;
      const maxAttempts = Math.max(1, retries + 1);
      const parsedDelay = Number(options.retryDelayMs);
      const retryDelayMs = Number.isFinite(parsedDelay) && parsedDelay >= 0 ? parsedDelay : 1500;
      let lastErr = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        try {
          const res = await this.loginWithTotp(options);
          return { authenticated: true, source: 'TOTP_LOGIN', attempt, status: res.status };
        } catch (err) {
          lastErr = err;
          if (attempt < maxAttempts && retryDelayMs > 0) {
            await new Promise(r => setTimeout(r, retryDelayMs));
          }
        }
      }
      return { authenticated: false, reason: lastErr ? lastErr.message : 'LOGIN_FAILED' };
    };

    const p = runLogin().finally(() => {
      if (MotilalOswalBrokerAdapter._loginInFlight === p) {
        MotilalOswalBrokerAdapter._loginInFlight = null;
      }
    });
    MotilalOswalBrokerAdapter._loginInFlight = p;
    return p;
  }

  _requireCredentials() {
    const apiKey = process.env.MOTILAL_API_KEY;
    const clientCode = process.env.MOTILAL_CLIENT_CODE;
    const authToken = this._runtimeAuthToken || MotilalOswalBrokerAdapter._sharedRuntimeAuthToken || process.env.MOTILAL_AUTH_TOKEN;
    if (!apiKey || !clientCode || !authToken) {
      throw new Error('MISSING_MOTILAL_CREDENTIALS: MOTILAL_API_KEY, MOTILAL_CLIENT_CODE, and MOTILAL_AUTH_TOKEN (or callback token) must be set');
    }
    return {
      apiKey,
      apiSecret: process.env.MOTILAL_API_SECRET || '',
      clientCode,
      authToken,
      vendorCode: process.env.MOTILAL_VENDOR_CODE || clientCode,
      sourceId: process.env.MOTILAL_SOURCE_ID || 'WEB'
    };
  }

  _buildHeaders(creds) {
    const apiSecret = creds.apiSecret || process.env.MOTILAL_API_SECRET;
    const headers = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'User-Agent': 'MOSL/V.1.1.0',
      'ApiKey': creds.apiKey,
      'ClientLocalIp': process.env.MOTILAL_LOCAL_IP || '127.0.0.1',
      'ClientPublicIp': process.env.MOTILAL_PUBLIC_IP || '127.0.0.1',
      'MacAddress': process.env.MOTILAL_MAC_ADDRESS || '00:00:00:00:00:00',
      'SourceId': creds.sourceId,
      'vendorinfo': creds.vendorCode,
      'osname': 'Windows',
      'osversion': '10',
      'browsername': process.env.MOTILAL_BROWSER_NAME || 'Chrome',
      'browserversion': process.env.MOTILAL_BROWSER_VERSION || '120.0',
      'devicemodel': 'GARUDA-SERVER',
      'manufacturer': 'GARUDA-AI',
      'productname': 'moAPI',
      'productversion': '1.0',
      'Authorization': creds.authToken
    };
    if (apiSecret) {
      headers.ApiSecretKey = apiSecret;
    }
    return headers;
  }

  async _request(endpoint, body = {}, options = {}) {
    const creds = this._requireCredentials();
    const requireLiveEnabled = options.requireLiveEnabled !== false;
    if (requireLiveEnabled && String(process.env.MOTILAL_LIVE_ENABLED || 'false').toLowerCase() !== 'true') {
      throw new Error('MOTILAL_LIVE_ORDER_DISABLED: Set MOTILAL_LIVE_ENABLED=true in .env after static IP whitelisting to execute live orders');
    }
    const payload = String(process.env.MOTILAL_INCLUDE_CLIENT_CODE || 'false').toLowerCase() === 'true'
      ? { clientcode: creds.clientCode, ...body }
      : { ...body };
    const res = await fetch(`${this.baseUrl}${endpoint}`, {
      method: 'POST',
      headers: this._buildHeaders(creds),
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.status === 'ERROR') {
      const errMsg = data.message || data.error || 'Unknown error';
      const isAuthFailure = res.status === 401 || /invalid\s*token|token\s*expired|unauthorized/i.test(String(errMsg));
      if (isAuthFailure && options._retriedAuth !== true && process.env.MOTILAL_TOTP_SECRET) {
        const refreshed = await this.ensureAuthenticated({ force: true, retries: 0 });
        if (refreshed.authenticated) {
          return this._request(endpoint, body, { ...options, _retriedAuth: true });
        }
      }
      throw new Error(`MOTILAL_API_ERROR (${res.status}): ${errMsg}`);
    }
    return data;
  }

  async placeOrder(order) {
    if (!order || !order.symbol || !order.qty || order.qty <= 0) {
      throw new Error('INVALID_ORDER_PARAMS');
    }
    return this._request('/rest/trans/v1/placeorder', {
      exchange: order.exchange || 'NSEFO',
      symboltoken: order.symbolToken || order.symbol,
      buyorsell: (order.side || 'BUY').toUpperCase(),
      ordertype: order.orderType || 'MARKET',
      producttype: order.productType || 'NORMAL',
      orderduration: order.validity || 'DAY',
      price: Number(order.price || 0),
      triggerprice: Number(order.triggerPrice || 0),
      quantityinlot: Number(order.lots || 1),
      disclosedquantity: 0,
      amoorder: 'N',
      tag: order.clientOrderId || `GARUDA-${Date.now()}`
    }, { requireLiveEnabled: true });
  }

  async cancelOrder(orderId) {
    return this._request('/rest/trans/v1/cancelorder', { uniqueorderid: orderId }, { requireLiveEnabled: true });
  }

  async getOrderStatus(orderId) {
    if (orderId === undefined || orderId === null || String(orderId).trim() === '') {
      throw new Error('INVALID_ORDER_ID');
    }
    return this._request('/rest/book/v4/getorderdetailbyuniqueorderid', {
      uniqueorderid: String(orderId).trim()
    }, { requireLiveEnabled: false });
  }

  async getOrderBook() {
    return this._request('/rest/book/v4/getorderbook', {}, { requireLiveEnabled: false });
  }

  async getPositions() {
    return this._request('/rest/book/v4/getposition', {}, { requireLiveEnabled: false });
  }

  async getFunds() {
    const res = await this._request('/rest/report/v3/getreportmarginsummary', {}, { requireLiveEnabled: false });
    if (res && Array.isArray(res.data)) {
      const fnoRow = res.data.find(r => Number(r.srno) === 103 || /for fno/i.test(String(r.particulars || '')));
      const cashRow = res.data.find(r => Number(r.srno) === 102 || /for cash/i.test(String(r.particulars || '')));
      const fnoAvail = fnoRow ? Number(fnoRow.amount || 0) : 0;
      const cashAvail = cashRow ? Number(cashRow.amount || 0) : 0;
      return {
        ...res,
        availableBalance: fnoAvail > 0 ? fnoAvail : cashAvail,
        fnoAvailableBalance: fnoAvail,
        cashAvailableBalance: cashAvail,
        currency: 'INR'
      };
    }
    return res;
  }

  async getQuote(symbol) {
    if (!symbol) throw new Error('INVALID_SYMBOL');
    const isObj = typeof symbol === 'object';
    const rawToken = isObj ? (symbol.token ?? symbol.symbolToken ?? symbol.scripcode ?? symbol.symbol) : symbol;
    if (rawToken === undefined || rawToken === null || String(rawToken).trim() === '') {
      throw new Error('INVALID_SYMBOL');
    }
    const trimmed = String(rawToken).trim();
    const scripcode = /^\d+$/.test(trimmed) ? Number(trimmed) : trimmed;
    return this._request('/rest/report/v3/getltpdata', {
      exchange: (isObj && symbol.exchange) || 'NSE',
      scripcode
    }, { requireLiveEnabled: false });
  }

  async getIndexQuote(symbol) {
    if (!symbol) throw new Error('INVALID_SYMBOL');
    const isObj = typeof symbol === 'object';
    const rawToken = isObj ? (symbol.token ?? symbol.symbolToken ?? symbol.scripcode ?? symbol.symbol) : symbol;
    if (rawToken === undefined || rawToken === null || String(rawToken).trim() === '') {
      throw new Error('INVALID_SYMBOL');
    }
    return this._request('/rest/report/v3/getindexltpdata', {
      exchangename: (isObj && symbol.exchange) || 'NSE',
      scripcode: String(rawToken).trim()
    }, { requireLiveEnabled: false });
  }
}
MotilalOswalBrokerAdapter._sharedRuntimeAuthToken = null;
MotilalOswalBrokerAdapter._loginInFlight = null;

class DeltaExchangeBrokerAdapter extends BrokerAdapter {
  constructor(options = {}) {
    super();
    this.mode = 'DELTA_EXCHANGE';
    this.baseUrl = (options.baseUrl || process.env.DELTA_BASE_URL || 'https://api.india.delta.exchange').replace(/\/+$/, '');
    this._apiKey = options.apiKey || null;
    this._apiSecret = options.apiSecret || null;
    this._fetchImpl = options.fetchImpl || null;
  }

  _requireCredentials() {
    const apiKey = this._apiKey || process.env.DELTA_API_KEY;
    const apiSecret = this._apiSecret || process.env.DELTA_API_SECRET;
    if (!apiKey || !apiSecret) {
      throw new Error('MISSING_DELTA_CREDENTIALS: DELTA_API_KEY and DELTA_API_SECRET must be set in .env');
    }
    return { apiKey, apiSecret };
  }

  _signRequest({ method, path, queryString = '', payload = '', apiSecret, timestamp }) {
    const ts = timestamp !== undefined ? String(timestamp) : String(Math.floor(Date.now() / 1000));
    const upperMethod = String(method || 'GET').toUpperCase();
    const prehash = `${upperMethod}${ts}${path}${queryString}${payload}`;
    const signature = crypto.createHmac('sha256', apiSecret).update(prehash).digest('hex');
    return { timestamp: ts, signature };
  }

  async _privateRequest(method, path, { query = null, body = null, requireLiveEnabled = false, fetchImpl = null } = {}) {
    const creds = this._requireCredentials();
    if (requireLiveEnabled && String(process.env.DELTA_LIVE_ENABLED || 'false').toLowerCase() !== 'true') {
      throw new Error('DELTA_LIVE_ORDER_DISABLED: Set DELTA_LIVE_ENABLED=true in .env to execute live Delta Exchange orders');
    }

    const upperMethod = String(method || 'GET').toUpperCase();
    const queryString = query && Object.keys(query).length > 0
      ? `?${new URLSearchParams(query).toString()}`
      : '';
    const payload = body !== null && body !== undefined ? JSON.stringify(body) : '';
    const { timestamp, signature } = this._signRequest({
      method: upperMethod,
      path,
      queryString,
      payload,
      apiSecret: creds.apiSecret
    });

    const fetchFn = fetchImpl || this._fetchImpl || global.fetch;
    const res = await fetchFn(`${this.baseUrl}${path}${queryString}`, {
      method: upperMethod,
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': 'GARUDA-QUANT/1.0',
        'api-key': creds.apiKey,
        'timestamp': timestamp,
        'signature': signature
      },
      body: payload || undefined,
      signal: AbortSignal.timeout(15000)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      const errMsg = data.error?.message || data.error?.code || data.message || 'Unknown error';
      throw new Error(`DELTA_API_ERROR (${res.status}): ${errMsg}`);
    }
    return data;
  }

  async getQuote(symbol, options = {}) {
    if (!symbol) throw new Error('INVALID_SYMBOL');
    const raw = typeof symbol === 'object' && symbol !== null ? (symbol.symbol || symbol.ticker) : symbol;
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      throw new Error('INVALID_SYMBOL');
    }
    const sym = String(raw).trim().toUpperCase().replace(/^BINANCE:/, '');
    const fetchFn = options.fetchImpl || this._fetchImpl || global.fetch;
    const res = await fetchFn(`${this.baseUrl}/v2/tickers/${encodeURIComponent(sym)}`, {
      method: 'GET',
      headers: {
        'Accept': 'application/json',
        'User-Agent': 'GARUDA-QUANT/1.0'
      },
      signal: AbortSignal.timeout(15000)
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) {
      const errMsg = data.error?.message || data.error?.code || data.message || 'Ticker fetch failed';
      throw new Error(`DELTA_API_ERROR (${res.status}): ${errMsg}`);
    }

    const result = data.result || {};
    const ltp = Number(result.close ?? result.mark_price ?? result.spot_price ?? 0);
    return {
      ...data,
      symbol: result.symbol || sym,
      ltp,
      markPrice: Number(result.mark_price || 0),
      spotPrice: Number(result.spot_price || 0),
      result
    };
  }

  async getFunds() {
    const res = await this._privateRequest('GET', '/v2/wallet/balances', { requireLiveEnabled: false });
    const balances = Array.isArray(res.result) ? res.result : [];
    const usdRow = balances.find(b => ['USD', 'USDT', 'USDC'].includes(String(b.asset_symbol || '').toUpperCase()));
    const availableBalance = usdRow
      ? Number(usdRow.available_balance ?? usdRow.balance ?? 0)
      : balances.reduce((acc, b) => acc + Number(b.available_balance || 0), 0);
    return {
      ...res,
      availableBalance,
      currency: usdRow?.asset_symbol || 'USD',
      balances
    };
  }

  async getPositions() {
    const res = await this._privateRequest('GET', '/v2/positions/margined', { requireLiveEnabled: false });
    const positions = Array.isArray(res.result) ? res.result : [];
    return {
      ...res,
      data: positions
    };
  }

  async getOrderStatus(orderId) {
    if (orderId === undefined || orderId === null || String(orderId).trim() === '') {
      throw new Error('INVALID_ORDER_ID');
    }
    return this._privateRequest('GET', `/v2/orders/${encodeURIComponent(String(orderId).trim())}`, {
      requireLiveEnabled: false
    });
  }

  async placeOrder(order) {
    if (!order || (!order.symbol && !order.product_id) || !order.qty || Number(order.qty) <= 0) {
      throw new Error('INVALID_ORDER_PARAMS');
    }
    const isMarket = String(order.orderType || 'MARKET').toUpperCase() === 'MARKET';
    const body = {
      ...(order.product_id
        ? { product_id: Number(order.product_id) }
        : { product_symbol: String(order.symbol).trim().toUpperCase().replace(/^BINANCE:/, '') }),
      size: Number(order.qty),
      side: String(order.side || 'BUY').toLowerCase(),
      order_type: isMarket ? 'market_order' : 'limit_order'
    };
    if (!isMarket && order.price !== undefined) {
      body.limit_price = String(order.price);
    }
    if (order.clientOrderId) {
      body.client_order_id = String(order.clientOrderId);
    }
    return this._privateRequest('POST', '/v2/orders', { body, requireLiveEnabled: true });
  }

  async cancelOrder(orderId, options = {}) {
    if (orderId === undefined || orderId === null || String(orderId).trim() === '') {
      throw new Error('INVALID_ORDER_ID');
    }
    const trimmed = String(orderId).trim();
    const body = {
      id: /^\d+$/.test(trimmed) ? Number(trimmed) : trimmed
    };
    if (options.product_id !== undefined) {
      body.product_id = Number(options.product_id);
    }
    return this._privateRequest('DELETE', '/v2/orders', { body, requireLiveEnabled: true });
  }
}

module.exports = {
  BrokerAdapter,
  DryRunBroker,
  DhanBrokerAdapter,
  MotilalOswalBrokerAdapter,
  DeltaExchangeBrokerAdapter
};
