/**
 * 🦅 GARUDA QUANT — GQ-COPILOT-002 Constant-Time PIN Auth + 15-Min Lockout
 * - No hardcoded PINs (reads strictly from env)
 * - Constant-time compare via SHA-256 + crypto.timingSafeEqual
 * - 5 failed attempts -> 15-minute lock
 * - Never logs the PIN
 */

const crypto = require('crypto');

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

function sha256Buf(val) {
  return crypto.createHash('sha256').update(String(val || ''), 'utf8').digest();
}

function constantTimeCompare(a, b) {
  if (!a || !b) return false;
  return crypto.timingSafeEqual(sha256Buf(a), sha256Buf(b));
}

function createPinAuthenticator({
  getExpectedPin = () => process.env.GQ_COPILOT_OWNER_PIN || process.env.FOUNDER_ACCESS_PASSWORD || '',
  nowFn = () => Date.now()
} = {}) {
  const attemptsByKey = new Map();

  function getKey(req) {
    return (req && (req.ip || (req.headers && req.headers['x-forwarded-for']))) || 'default_owner';
  }

  function verifyPin(providedPin, key = 'default_owner') {
    const now = nowFn();
    const state = attemptsByKey.get(key) || { failures: 0, lockUntilMs: 0 };

    if (state.lockUntilMs && now < state.lockUntilMs) {
      return {
        ok: false,
        status: 429,
        error: 'AUTH_LOCKED_15_MIN',
        retryAfterSec: Math.ceil((state.lockUntilMs - now) / 1000)
      };
    }

    if (state.lockUntilMs && now >= state.lockUntilMs) {
      state.failures = 0;
      state.lockUntilMs = 0;
    }

    const expectedPin = getExpectedPin();
    if (!expectedPin) {
      return { ok: false, status: 401, error: 'OWNER_PIN_NOT_CONFIGURED' };
    }

    if (providedPin && constantTimeCompare(providedPin, expectedPin)) {
      attemptsByKey.delete(key);
      return { ok: true, status: 200 };
    }

    state.failures += 1;
    if (state.failures >= MAX_FAILED_ATTEMPTS) {
      state.lockUntilMs = now + LOCK_DURATION_MS;
    }
    attemptsByKey.set(key, state);

    if (state.lockUntilMs > now) {
      return {
        ok: false,
        status: 429,
        error: 'AUTH_LOCKED_15_MIN',
        retryAfterSec: Math.ceil((state.lockUntilMs - now) / 1000)
      };
    }

    return {
      ok: false,
      status: 401,
      error: 'UNAUTHORIZED_OWNER_REQUIRED',
      attemptsRemaining: Math.max(0, MAX_FAILED_ATTEMPTS - state.failures)
    };
  }

  function middleware(authRouter) {
    return async (req, res, next) => {
      if (authRouter && authRouter.hasValidSession && authRouter.hasValidSession(req)) {
        return next();
      }
      const pin = req.headers['x-founder-pin'] || req.headers['x-founder-key'] || (req.query && req.query.founderPin) || '';
      const result = verifyPin(pin, getKey(req));
      if (result.ok) return next();
      return res.status(result.status).json({
        success: false,
        error: result.error,
        message: result.status === 429
          ? 'Too many invalid PIN attempts. Locked for 15 minutes.'
          : 'Authentication required (401). Public access to copilot signals is disabled.'
      });
    };
  }

  return { verifyPin, middleware, MAX_FAILED_ATTEMPTS, LOCK_DURATION_MS };
}

module.exports = {
  MAX_FAILED_ATTEMPTS,
  LOCK_DURATION_MS,
  constantTimeCompare,
  createPinAuthenticator
};
