/**
 * 🦅 GARUDA Alpha-Quant: Broker OAuth/Callback & Status Routes
 * Mounted at /api/broker
 */

const crypto = require('crypto');
const express = require('express');
const router = express.Router();
const { MotilalOswalBrokerAdapter, DeltaExchangeBrokerAdapter } = require('../services/alphaQuant/execution/brokerAdapter');

const motilalAdapter = new MotilalOswalBrokerAdapter();
const deltaAdapter = new DeltaExchangeBrokerAdapter();
let lastMotilalCallbackMeta = null;

function _safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function _isAuthorizedCallbackMutation(req, payload) {
  const configuredSecret = process.env.MOTILAL_CALLBACK_SECRET || process.env.GARUDA_ADMIN_SECRET || '';
  const authHeader = String(req.headers?.authorization || '');
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const providedSecret = String(
    req.headers?.['x-callback-secret'] ||
    req.headers?.['x-admin-secret'] ||
    bearer ||
    payload.secret ||
    ''
  );

  if (configuredSecret) {
    return _safeEqual(providedSecret, configuredSecret);
  }

  const remoteAddr = String(req.ip || req.socket?.remoteAddress || '');
  return remoteAddr === '127.0.0.1' || remoteAddr === '::1' || remoteAddr === '::ffff:127.0.0.1';
}

function handleMotilalCallback(req, res) {
  const payload = { ...(req.query || {}), ...(req.body || {}) };
  const authToken = payload.authToken || payload.authtoken || payload.requestToken || payload.token || null;
  const clientCode = payload.clientcode || payload.clientCode || process.env.MOTILAL_CLIENT_CODE || null;

  if (authToken) {
    if (!_isAuthorizedCallbackMutation(req, payload)) {
      return res.status(401).json({
        success: false,
        broker: 'MOTILAL_OSWAL',
        error: 'UNAUTHORIZED_CALLBACK_TOKEN_MUTATION'
      });
    }
    motilalAdapter.setAuthToken(String(authToken));
  }

  lastMotilalCallbackMeta = {
    receivedAt: new Date().toISOString(),
    hasAuthToken: Boolean(authToken),
    clientCodePresent: Boolean(clientCode),
    status: authToken ? 'TOKEN_CAPTURED' : 'CALLBACK_PING_OK'
  };

  if (req.accepts('html') && !req.query.format) {
    return res.status(200).send(
      `<!DOCTYPE html><html><body style="font-family:sans-serif;background:#0b0f17;color:#e2e8f0;padding:32px;">` +
      `<h2>🦅 GARUDA × Motilal Oswal (moAPI)</h2>` +
      `<p>Status: <strong>${lastMotilalCallbackMeta.status}</strong></p>` +
      `<p>Auth Token Received: <strong>${lastMotilalCallbackMeta.hasAuthToken ? 'YES' : 'NO'}</strong></p>` +
      `<p>Timestamp: ${lastMotilalCallbackMeta.receivedAt}</p>` +
      `</body></html>`
    );
  }

  return res.status(200).json({
    success: true,
    broker: 'MOTILAL_OSWAL',
    ...lastMotilalCallbackMeta
  });
}

router.get('/motilal/callback', handleMotilalCallback);
router.post('/motilal/callback', handleMotilalCallback);

router.get('/motilal/status', (req, res) => {
  const hasApiKey = Boolean(process.env.MOTILAL_API_KEY);
  const hasApiSecret = Boolean(process.env.MOTILAL_API_SECRET);
  const hasTotpSecret = Boolean(process.env.MOTILAL_TOTP_SECRET);
  const hasClientCode = Boolean(process.env.MOTILAL_CLIENT_CODE);
  const hasEnvToken = Boolean(process.env.MOTILAL_AUTH_TOKEN);
  const hasRuntimeToken = Boolean(motilalAdapter._runtimeAuthToken || MotilalOswalBrokerAdapter._sharedRuntimeAuthToken);

  return res.status(200).json({
    success: true,
    broker: 'MOTILAL_OSWAL_MOAPI',
    configured: {
      apiKey: hasApiKey,
      apiSecret: hasApiSecret,
      totpSecret: hasTotpSecret,
      clientCode: hasClientCode,
      authToken: hasEnvToken || hasRuntimeToken,
      liveOrdersEnabled: String(process.env.MOTILAL_LIVE_ENABLED || 'false').toLowerCase() === 'true'
    },
    lastCallback: lastMotilalCallbackMeta
  });
});

router.get('/delta/status', async (req, res) => {
  const hasApiKey = Boolean(process.env.DELTA_API_KEY);
  const hasApiSecret = Boolean(process.env.DELTA_API_SECRET);
  const liveOrdersEnabled = String(process.env.DELTA_LIVE_ENABLED || 'false').toLowerCase() === 'true';

  const payload = {
    success: true,
    broker: 'DELTA_EXCHANGE_INDIA',
    baseUrl: deltaAdapter.baseUrl,
    marketHours: '24x7',
    configured: {
      apiKey: hasApiKey,
      apiSecret: hasApiSecret,
      liveOrdersEnabled
    }
  };

  if (String(req.query?.probe || '').toLowerCase() === 'true') {
    const symbol = String(req.query?.symbol || 'BTCUSD').trim().toUpperCase();
    try {
      const quote = await deltaAdapter.getQuote(symbol);
      payload.publicFeed = {
        connected: true,
        symbol: quote.symbol,
        ltp: quote.ltp,
        markPrice: quote.markPrice
      };
    } catch (err) {
      payload.publicFeed = {
        connected: false,
        symbol,
        error: err.message
      };
    }
  }

  return res.status(200).json(payload);
});

module.exports = router;
module.exports.motilalAdapter = motilalAdapter;
module.exports.deltaAdapter = deltaAdapter;
