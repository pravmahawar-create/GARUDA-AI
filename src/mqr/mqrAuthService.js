/**
 * 🦅 GARUDA OS — MQR OPERATOR AUTHENTICATION & DEVICE-BINDING SERVICE
 * - Admin-issued operator PIN hashing (scrypt + timingSafeEqual)
 * - Hardware-bound device registration & challenge-nonce / Keystore signature verification
 * - Configurable max bound devices per merchant (default: 3)
 * - Short-lived HMAC-SHA256 Operator JWTs + per-request kill-switch & revocation enforcement
 */

const crypto = require("crypto");
const { MqrMerchant, MqrOperator, MqrDevice } = require("./models");

const DEFAULT_MAX_BOUND_DEVICES = 3;
const DEFAULT_OPERATOR_JWT_TTL_SECONDS = 900; // 15 minutes
const EPHEMERAL_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

class MqrAuthError extends Error {
  constructor(message, errorCode = "MQR_AUTH_ERROR", httpStatus = 401, details = {}) {
    super(`[MQR_AUTH] ${message} (${errorCode})`);
    this.name = "MqrAuthError";
    this.errorCode = errorCode;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(str) {
  const normalized = String(str).replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, "base64");
}

function safeTimingEqual(a, b) {
  const bufA = Buffer.isBuffer(a) ? a : Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.isBuffer(b) ? b : Buffer.from(String(b || ""), "utf8");
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashPin(pin) {
  const raw = String(pin || "").trim();
  if (!/^\d{4,8}$/.test(raw)) {
    throw new MqrAuthError("Operator PIN must be 4 to 8 digits", "INVALID_PIN_FORMAT", 400);
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(raw, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

function verifyPin(pin, storedHash) {
  const raw = String(pin || "").trim();
  if (!raw || !storedHash || typeof storedHash !== "string") return false;
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(raw, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function verifyDeviceSignature(secretOrPem, nonce, signature) {
  if (!secretOrPem || !nonce || !signature) return false;
  const keyStr = String(secretOrPem).trim();
  const sigStr = String(signature).trim();
  const msgBuf = Buffer.from(String(nonce), "utf8");

  if (keyStr.startsWith("-----BEGIN")) {
    try {
      const sigBuf = /^[0-9a-fA-F]+$/.test(sigStr) && sigStr.length % 2 === 0
        ? Buffer.from(sigStr, "hex")
        : Buffer.from(sigStr, "base64");
      return crypto.verify("sha256", msgBuf, keyStr, sigBuf);
    } catch {
      return false;
    }
  }

  const expectedHex = crypto.createHmac("sha256", keyStr).update(msgBuf).digest("hex");
  const expectedB64 = crypto.createHmac("sha256", keyStr).update(msgBuf).digest("base64");
  return safeTimingEqual(sigStr.toLowerCase(), expectedHex) || safeTimingEqual(sigStr, expectedB64);
}

class MqrAuthService {
  /**
   * @param {object} options
   * @param {object} [options.merchantModel]
   * @param {object} [options.operatorModel]
   * @param {object} [options.deviceModel]
   * @param {object} [options.auditService]
   * @param {object} [options.killSwitchState]
   * @param {string} [options.jwtSecret]
   * @param {number} [options.jwtTtlSeconds]
   * @param {number} [options.defaultMaxBoundDevices]
   * @param {Function} [options.nowFn]
   */
  constructor(options = {}) {
    this.merchantModel = options.merchantModel || MqrMerchant;
    this.operatorModel = options.operatorModel || MqrOperator;
    this.deviceModel = options.deviceModel || MqrDevice;
    this.auditService = options.auditService || null;
    this.killSwitchState = options.killSwitchState || { globalPaused: false, reason: null };
    this.jwtSecret =
      options.jwtSecret ||
      process.env.MQR_OPERATOR_JWT_SECRET ||
      process.env.FOUNDER_SESSION_SECRET ||
      EPHEMERAL_FALLBACK_SECRET;
    this.jwtTtlSeconds = Number(options.jwtTtlSeconds || DEFAULT_OPERATOR_JWT_TTL_SECONDS);
    this.defaultMaxBoundDevices = Number(options.defaultMaxBoundDevices || DEFAULT_MAX_BOUND_DEVICES);
    this.nowFn = typeof options.nowFn === "function" ? options.nowFn : () => new Date();
  }

  async _findOne(model, filter) {
    const q = model.findOne(filter);
    return typeof q?.lean === "function" ? await q.lean() : await q;
  }

  async _findMany(model, filter) {
    const q = model.find(filter);
    return typeof q?.lean === "function" ? await q.lean() : await q;
  }

  async _findMerchantById(merchantId) {
    const clean = String(merchantId || "").trim();
    if (!clean) return null;
    const exact = await this._findOne(this.merchantModel, { merchantId: clean });
    if (exact) return exact;
    const all = await this._findMany(this.merchantModel, {});
    const target = clean.toLowerCase();
    return (all || []).find((m) => String(m.merchantId || "").trim().toLowerCase() === target) || null;
  }

  async _findOperatorById(merchantId, operatorId) {
    const cleanMerchant = String(merchantId || "").trim();
    const cleanOp = String(operatorId || "").trim();
    if (!cleanMerchant || !cleanOp) return null;
    const exact = await this._findOne(this.operatorModel, {
      merchantId: cleanMerchant,
      operatorId: cleanOp
    });
    if (exact) return exact;
    const allForMerchant = await this._findMany(this.operatorModel, { merchantId: cleanMerchant });
    const target = cleanOp.toLowerCase();
    return (allForMerchant || []).find((o) => String(o.operatorId || "").trim().toLowerCase() === target) || null;
  }

  isGlobalKillSwitchActive() {
    return Boolean(this.killSwitchState && this.killSwitchState.globalPaused === true);
  }

  _getMaxBoundDevices(merchant) {
    const configured =
      merchant?.maxBoundDevicesPerMerchant ??
      merchant?.whiteLabelConfig?.maxBoundDevicesPerMerchant ??
      this.defaultMaxBoundDevices;
    const num = Number(configured);
    return Number.isInteger(num) && num >= 1 ? num : DEFAULT_MAX_BOUND_DEVICES;
  }

  /**
   * Registers an operator device in PENDING_APPROVAL state (requires Founder approval to BIND).
   */
  async registerDevice({
    merchantId,
    operatorId,
    deviceId,
    hardwareFingerprint,
    devicePublicKeyOrSecretHash,
    appVersion = ""
  }) {
    const cleanMerchantId = String(merchantId || "").trim();
    const cleanOperatorId = String(operatorId || "").trim();
    if (!cleanMerchantId || !cleanOperatorId || !hardwareFingerprint || !devicePublicKeyOrSecretHash) {
      throw new MqrAuthError(
        "merchantId, operatorId, hardwareFingerprint, and devicePublicKeyOrSecretHash are required",
        "MISSING_DEVICE_FIELDS",
        400
      );
    }

    const merchant = await this._findMerchantById(cleanMerchantId);
    if (!merchant) {
      throw new MqrAuthError(`Merchant "${cleanMerchantId}" not found`, "MERCHANT_NOT_FOUND", 404);
    }
    if (merchant.status !== "ACTIVE") {
      throw new MqrAuthError(`Merchant "${merchant.merchantId}" is not ACTIVE`, "MERCHANT_NOT_ACTIVE", 403);
    }
    if (merchant.founderLocked || merchant.serviceHold) {
      throw new MqrAuthError(
        `Merchant "${merchant.merchantId}" is temporarily unavailable due to System Maintenance`,
        "SERVICE_HOLD",
        423
      );
    }

    const operator = await this._findOperatorById(merchant.merchantId, cleanOperatorId);
    if (!operator) {
      throw new MqrAuthError(`Operator "${cleanOperatorId}" not found for merchant`, "OPERATOR_NOT_FOUND", 404);
    }
    if (operator.status !== "ACTIVE") {
      throw new MqrAuthError(`Operator "${operator.operatorId}" is not ACTIVE`, "OPERATOR_NOT_ACTIVE", 403);
    }

    const resolvedMerchantId = merchant.merchantId;
    const resolvedOperatorId = operator.operatorId;
    const resolvedDeviceId =
      deviceId || `dev_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

    const existing = await this._findOne(this.deviceModel, { deviceId: resolvedDeviceId });
    if (existing) {
      if (existing.bindStatus === "REVOKED") {
        throw new MqrAuthError(`Device "${resolvedDeviceId}" is REVOKED`, "DEVICE_REVOKED", 403);
      }
      if (existing.merchantId !== resolvedMerchantId || existing.operatorId !== resolvedOperatorId) {
        throw new MqrAuthError(
          `Device "${resolvedDeviceId}" belongs to another operator/merchant`,
          "DEVICE_OWNERSHIP_CONFLICT",
          409
        );
      }
      return {
        deviceId: existing.deviceId,
        merchantId: existing.merchantId,
        operatorId: existing.operatorId,
        bindStatus: existing.bindStatus,
        appVersion: existing.appVersion
      };
    }

    const now = this.nowFn();
    const doc = {
      deviceId: resolvedDeviceId,
      operatorId: resolvedOperatorId,
      merchantId: resolvedMerchantId,
      hardwareFingerprint: String(hardwareFingerprint),
      devicePublicKeyOrSecretHash: String(devicePublicKeyOrSecretHash),
      challengeNonce: null,
      bindStatus: "PENDING_APPROVAL",
      appVersion: String(appVersion || ""),
      lastSeenAt: now
    };

    const created = await this.deviceModel.create(doc);
    const result = typeof created.toObject === "function" ? created.toObject() : created;

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId: resolvedMerchantId,
        actorType: "OPERATOR",
        actorId: resolvedOperatorId,
        deviceId: resolvedDeviceId,
        action: "DEVICE_REGISTERED_PENDING",
        entityType: "DEVICE",
        entityId: resolvedDeviceId,
        oldState: null,
        newState: { bindStatus: "PENDING_APPROVAL", appVersion: doc.appVersion }
      });
    }

    return {
      deviceId: result.deviceId,
      merchantId: result.merchantId,
      operatorId: result.operatorId,
      bindStatus: result.bindStatus,
      appVersion: result.appVersion
    };
  }

  /**
   * Issues a one-time cryptographic challenge nonce for device login.
   */
  async issueDeviceChallenge({ merchantId, operatorId, deviceId }) {
    const cleanMerchantId = String(merchantId || "").trim();
    const cleanOperatorId = String(operatorId || "").trim();
    const cleanDeviceId = String(deviceId || "").trim();
    if (!cleanMerchantId || !cleanOperatorId || !cleanDeviceId) {
      throw new MqrAuthError(
        "merchantId, operatorId, and deviceId are required",
        "MISSING_CHALLENGE_FIELDS",
        400
      );
    }

    let device = await this._findOne(this.deviceModel, {
      merchantId: cleanMerchantId,
      operatorId: cleanOperatorId,
      deviceId: cleanDeviceId
    });
    if (!device) {
      const merchant = await this._findMerchantById(cleanMerchantId);
      const operator = merchant ? await this._findOperatorById(merchant.merchantId, cleanOperatorId) : null;
      if (merchant && operator) {
        device = await this._findOne(this.deviceModel, {
          merchantId: merchant.merchantId,
          operatorId: operator.operatorId,
          deviceId: cleanDeviceId
        });
      }
    }
    if (!device) {
      throw new MqrAuthError(`Device "${cleanDeviceId}" not found`, "DEVICE_NOT_FOUND", 404);
    }
    if (device.bindStatus === "REVOKED") {
      throw new MqrAuthError(`Device "${device.deviceId}" is REVOKED`, "DEVICE_REVOKED", 403);
    }

    const challengeNonce = crypto.randomBytes(24).toString("hex");
    await this.deviceModel.findOneAndUpdate(
      { deviceId: device.deviceId, merchantId: device.merchantId, operatorId: device.operatorId },
      { $set: { challengeNonce, lastSeenAt: this.nowFn() } },
      { new: true }
    );

    return {
      deviceId: device.deviceId,
      challengeNonce,
      bindStatus: device.bindStatus
    };
  }

  /**
   * Founder-only device bind / revoke transition with configurable max bound devices enforcement.
   */
  async approveOrRevokeDevice({ deviceId, action, actorId = "FOUNDER" }) {
    if (!deviceId || !action) {
      throw new MqrAuthError("deviceId and action are required", "MISSING_FIELDS", 400);
    }

    const device = await this._findOne(this.deviceModel, { deviceId });
    if (!device) {
      throw new MqrAuthError(`Device "${deviceId}" not found`, "DEVICE_NOT_FOUND", 404);
    }

    const normalizedAction = String(action).trim().toUpperCase();
    let targetStatus;
    if (["BIND", "BOUND", "APPROVE"].includes(normalizedAction)) {
      targetStatus = "BOUND";
    } else if (["REVOKE", "REVOKED"].includes(normalizedAction)) {
      targetStatus = "REVOKED";
    } else {
      throw new MqrAuthError(`Invalid device action "${action}"`, "INVALID_DEVICE_ACTION", 400);
    }

    if (targetStatus === "BOUND" && device.bindStatus !== "BOUND") {
      if (device.bindStatus === "REVOKED") {
        throw new MqrAuthError(
          `Cannot bind a REVOKED device "${deviceId}"`,
          "DEVICE_REVOKED",
          409
        );
      }
      const merchant = await this._findOne(this.merchantModel, { merchantId: device.merchantId });
      if (!merchant) {
        throw new MqrAuthError(`Merchant "${device.merchantId}" not found`, "MERCHANT_NOT_FOUND", 404);
      }
      const maxBound = this._getMaxBoundDevices(merchant);
      const boundDevices = await this._findMany(this.deviceModel, {
        merchantId: device.merchantId,
        bindStatus: "BOUND"
      });
      if ((boundDevices || []).length >= maxBound) {
        throw new MqrAuthError(
          `Merchant "${device.merchantId}" reached max bound devices limit (${maxBound})`,
          "MAX_BOUND_DEVICES_REACHED",
          409,
          { maxBoundDevices: maxBound, currentBoundDevices: boundDevices.length }
        );
      }
    }

    const prevStatus = device.bindStatus;
    const updated = await this.deviceModel.findOneAndUpdate(
      { deviceId },
      { $set: { bindStatus: targetStatus } },
      { new: true }
    );
    const result = updated && typeof updated.toObject === "function" ? updated.toObject() : updated;

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId: device.merchantId,
        actorType: "FOUNDER",
        actorId,
        deviceId,
        action: targetStatus === "BOUND" ? "DEVICE_BOUND" : "DEVICE_REVOKED",
        entityType: "DEVICE",
        entityId: deviceId,
        oldState: { bindStatus: prevStatus },
        newState: { bindStatus: targetStatus }
      });
    }

    return {
      deviceId: result.deviceId,
      merchantId: result.merchantId,
      operatorId: result.operatorId,
      bindStatus: result.bindStatus
    };
  }

  issueOperatorJwt({ operatorId, merchantId, deviceId, ttlSeconds = this.jwtTtlSeconds }) {
    const nowSec = Math.floor(this.nowFn().getTime() / 1000);
    const expSec = nowSec + Number(ttlSeconds || DEFAULT_OPERATOR_JWT_TTL_SECONDS);
    const header = { alg: "HS256", typ: "JWT" };
    const payload = {
      jti: `mqrjwt_${crypto.randomBytes(8).toString("hex")}`,
      sub: operatorId,
      operatorId,
      merchantId,
      deviceId,
      role: "MQR_OPERATOR",
      iat: nowSec,
      exp: expSec
    };

    const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
    const sig = crypto.createHmac("sha256", this.jwtSecret).update(signingInput).digest();
    return {
      token: `${signingInput}.${base64UrlEncode(sig)}`,
      expiresInSeconds: expSec - nowSec,
      expiresAt: new Date(expSec * 1000).toISOString()
    };
  }

  issueManagerJwt({ managerId, merchantId, managerName = "", ttlSeconds = 3600 }) {
    const nowSec = Math.floor(this.nowFn().getTime() / 1000);
    const expSec = nowSec + Number(ttlSeconds || 3600);
    const header = { alg: "HS256", typ: "JWT" };
    const payload = {
      jti: `mqrmgr_${crypto.randomBytes(8).toString("hex")}`,
      sub: managerId,
      managerId,
      managerName,
      merchantId,
      role: "MQR_MANAGER",
      iat: nowSec,
      exp: expSec
    };

    const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(payload))}`;
    const sig = crypto.createHmac("sha256", this.jwtSecret).update(signingInput).digest();
    return {
      token: `${signingInput}.${base64UrlEncode(sig)}`,
      expiresInSeconds: expSec - nowSec,
      expiresAt: new Date(expSec * 1000).toISOString()
    };
  }

  verifyManagerJwtToken(token) {
    const raw = String(token || "").trim();
    const parts = raw.split(".");
    if (parts.length !== 3) {
      throw new MqrAuthError("Malformed manager token", "INVALID_TOKEN", 401);
    }
    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const expectedSig = base64UrlEncode(
      crypto.createHmac("sha256", this.jwtSecret).update(signingInput).digest()
    );
    if (!safeTimingEqual(sigB64, expectedSig)) {
      throw new MqrAuthError("Invalid manager token signature", "INVALID_TOKEN_SIGNATURE", 401);
    }

    let payload;
    try {
      payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf8"));
    } catch {
      throw new MqrAuthError("Corrupted manager token payload", "INVALID_TOKEN_PAYLOAD", 401);
    }

    const nowSec = Math.floor(this.nowFn().getTime() / 1000);
    if (!payload.exp || nowSec >= Number(payload.exp)) {
      throw new MqrAuthError("Manager token has expired", "TOKEN_EXPIRED", 401);
    }
    if (payload.role !== "MQR_MANAGER" || !payload.managerId || !payload.merchantId) {
      throw new MqrAuthError("Invalid manager token claims", "INVALID_TOKEN_CLAIMS", 401);
    }
    return payload;
  }

  verifyJwtToken(token) {
    const raw = String(token || "").trim();
    const parts = raw.split(".");
    if (parts.length !== 3) {
      throw new MqrAuthError("Malformed operator token", "INVALID_TOKEN", 401);
    }
    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const expectedSig = base64UrlEncode(
      crypto.createHmac("sha256", this.jwtSecret).update(signingInput).digest()
    );
    if (!safeTimingEqual(sigB64, expectedSig)) {
      throw new MqrAuthError("Invalid operator token signature", "INVALID_TOKEN_SIGNATURE", 401);
    }

    let payload;
    try {
      payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf8"));
    } catch {
      throw new MqrAuthError("Corrupted operator token payload", "INVALID_TOKEN_PAYLOAD", 401);
    }

    const nowSec = Math.floor(this.nowFn().getTime() / 1000);
    if (!payload.exp || nowSec >= Number(payload.exp)) {
      throw new MqrAuthError("Operator token has expired", "TOKEN_EXPIRED", 401);
    }
    if (payload.role !== "MQR_OPERATOR" || !payload.operatorId || !payload.merchantId || !payload.deviceId) {
      throw new MqrAuthError("Invalid operator token claims", "INVALID_TOKEN_CLAIMS", 401);
    }
    return payload;
  }

  /**
   * Authenticates operator PIN + bound device + challenge-nonce signature and issues short-lived JWT.
   */
  async loginOperator({
    merchantId,
    operatorId,
    pin,
    deviceId,
    hardwareFingerprint,
    challengeNonce,
    signature
  }) {
    if (this.isGlobalKillSwitchActive()) {
      throw new MqrAuthError("Global MQR kill switch is active", "GLOBAL_KILL_SWITCH_ACTIVE", 423);
    }

    const cleanMerchantId = String(merchantId || "").trim();
    const cleanOperatorId = String(operatorId || "").trim();
    const cleanDeviceId = String(deviceId || "").trim();

    if (!cleanMerchantId || !cleanOperatorId || !pin || !cleanDeviceId || !challengeNonce || !signature) {
      throw new MqrAuthError(
        "merchantId, operatorId, pin, deviceId, challengeNonce, and signature are required",
        "MISSING_LOGIN_FIELDS",
        400
      );
    }

    const merchant = await this._findMerchantById(cleanMerchantId);
    if (!merchant) {
      throw new MqrAuthError("Invalid operator credentials", "INVALID_CREDENTIALS", 401);
    }
    if (merchant.killSwitchPaused) {
      throw new MqrAuthError(
        `Merchant "${merchant.merchantId}" is paused by kill switch`,
        "MERCHANT_KILL_SWITCH_ACTIVE",
        423
      );
    }
    if (merchant.status !== "ACTIVE") {
      throw new MqrAuthError(`Merchant "${merchant.merchantId}" is not ACTIVE`, "MERCHANT_NOT_ACTIVE", 403);
    }
    if (merchant.founderLocked || merchant.serviceHold) {
      throw new MqrAuthError(
        `Merchant "${merchant.merchantId}" is temporarily unavailable due to System Maintenance`,
        "SERVICE_HOLD",
        423
      );
    }

    const operator = await this._findOperatorById(merchant.merchantId, cleanOperatorId);
    if (!operator || !verifyPin(pin, operator.pinHash)) {
      throw new MqrAuthError("Invalid operator PIN or ID", "INVALID_CREDENTIALS", 401);
    }
    if (operator.status !== "ACTIVE") {
      throw new MqrAuthError(
        `Operator "${operator.operatorId}" is ${operator.status}`,
        "OPERATOR_NOT_ACTIVE",
        403
      );
    }

    const resolvedMerchantId = merchant.merchantId;
    const resolvedOperatorId = operator.operatorId;

    const device = await this._findOne(this.deviceModel, {
      merchantId: resolvedMerchantId,
      operatorId: resolvedOperatorId,
      deviceId: cleanDeviceId
    });
    if (!device) {
      throw new MqrAuthError(`Device "${cleanDeviceId}" not registered`, "DEVICE_NOT_FOUND", 403);
    }
    if (device.bindStatus === "REVOKED") {
      throw new MqrAuthError(`Device "${cleanDeviceId}" has been REVOKED`, "DEVICE_REVOKED", 403);
    }
    if (device.bindStatus !== "BOUND") {
      throw new MqrAuthError(
        `Device "${cleanDeviceId}" is ${device.bindStatus} and awaiting Founder approval`,
        "DEVICE_NOT_BOUND",
        403
      );
    }

    if (
      hardwareFingerprint &&
      !safeTimingEqual(String(hardwareFingerprint), String(device.hardwareFingerprint))
    ) {
      throw new MqrAuthError("Hardware fingerprint mismatch", "HARDWARE_FINGERPRINT_MISMATCH", 403);
    }

    if (!device.challengeNonce || !safeTimingEqual(challengeNonce, device.challengeNonce)) {
      throw new MqrAuthError("Invalid or expired challenge nonce", "INVALID_CHALLENGE_NONCE", 401);
    }

    if (!verifyDeviceSignature(device.devicePublicKeyOrSecretHash, challengeNonce, signature)) {
      throw new MqrAuthError("Invalid device cryptographic signature", "INVALID_DEVICE_SIGNATURE", 401);
    }

    const now = this.nowFn();
    await this.deviceModel.findOneAndUpdate(
      { deviceId: device.deviceId, merchantId: resolvedMerchantId, operatorId: resolvedOperatorId },
      { $set: { challengeNonce: null, lastSeenAt: now } },
      { new: true }
    );
    await this.operatorModel.findOneAndUpdate(
      { operatorId: resolvedOperatorId, merchantId: resolvedMerchantId },
      { $set: { lastActiveAt: now } },
      { new: true }
    );

    const jwt = this.issueOperatorJwt({
      operatorId: resolvedOperatorId,
      merchantId: resolvedMerchantId,
      deviceId: device.deviceId
    });

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId: resolvedMerchantId,
        actorType: "OPERATOR",
        actorId: resolvedOperatorId,
        deviceId: device.deviceId,
        action: "OPERATOR_LOGIN_SUCCESS",
        entityType: "OPERATOR",
        entityId: resolvedOperatorId,
        oldState: null,
        newState: { deviceId: device.deviceId, bindStatus: device.bindStatus }
      });
    }

    return {
      accessToken: jwt.token,
      tokenType: "Bearer",
      expiresInSeconds: jwt.expiresInSeconds,
      expiresAt: jwt.expiresAt,
      operator: {
        operatorId: operator.operatorId,
        merchantId: operator.merchantId,
        name: operator.name
      },
      device: {
        deviceId: device.deviceId,
        bindStatus: device.bindStatus
      }
    };
  }

  /**
   * Verifies Operator JWT + performs live per-request kill-switch, operator status,
   * and device revocation checks.
   */
  async verifyOperatorRequest(token) {
    if (this.isGlobalKillSwitchActive()) {
      throw new MqrAuthError("Global MQR kill switch is active", "GLOBAL_KILL_SWITCH_ACTIVE", 423);
    }

    const claims = this.verifyJwtToken(token);

    const merchant = await this._findOne(this.merchantModel, { merchantId: claims.merchantId });
    if (!merchant) {
      throw new MqrAuthError("Merchant not found", "MERCHANT_NOT_FOUND", 401);
    }
    if (merchant.killSwitchPaused) {
      throw new MqrAuthError(
        `Merchant "${merchant.merchantId}" is paused by kill switch`,
        "MERCHANT_KILL_SWITCH_ACTIVE",
        423
      );
    }
    if (merchant.status !== "ACTIVE") {
      throw new MqrAuthError(`Merchant "${merchant.merchantId}" is ${merchant.status}`, "MERCHANT_NOT_ACTIVE", 403);
    }
    if (merchant.founderLocked || merchant.serviceHold) {
      throw new MqrAuthError(
        `Merchant "${merchant.merchantId}" is temporarily unavailable due to System Maintenance`,
        "SERVICE_HOLD",
        423
      );
    }

    const operator = await this._findOne(this.operatorModel, {
      merchantId: claims.merchantId,
      operatorId: claims.operatorId
    });
    if (!operator || operator.status !== "ACTIVE") {
      throw new MqrAuthError("Operator is paused or revoked", "OPERATOR_NOT_ACTIVE", 403);
    }

    const device = await this._findOne(this.deviceModel, {
      merchantId: claims.merchantId,
      operatorId: claims.operatorId,
      deviceId: claims.deviceId
    });
    if (!device || device.bindStatus !== "BOUND") {
      throw new MqrAuthError(
        `Device "${claims.deviceId}" is ${device ? device.bindStatus : "MISSING"}`,
        device && device.bindStatus === "REVOKED" ? "DEVICE_REVOKED" : "DEVICE_NOT_BOUND",
        403
      );
    }

    return { claims, merchant, operator, device };
  }

  /**
   * Express middleware enforcing Operator JWT + live kill-switch & device binding checks.
   */
  requireOperatorAuth() {
    return async (req, res, next) => {
      try {
        const authHeader = String(req.headers?.authorization || "").trim();
        if (!authHeader.startsWith("Bearer ")) {
          return res.status(401).json({
            success: false,
            error: "OPERATOR_TOKEN_REQUIRED",
            message: "Bearer operator token is required"
          });
        }
        const token = authHeader.slice(7).trim();
        const context = await this.verifyOperatorRequest(token);
        req.mqrOperatorContext = context;
        return next();
      } catch (err) {
        const status = err.httpStatus || 401;
        return res.status(status).json({
          success: false,
          error: err.errorCode || "OPERATOR_AUTH_FAILED",
          message: err.message
        });
      }
    };
  }

  async loginManager({ merchantId, managerId, pin }) {
    if (this.isGlobalKillSwitchActive()) {
      throw new MqrAuthError("Global MQR kill switch is active", "GLOBAL_KILL_SWITCH_ACTIVE", 423);
    }
    const cleanMerchantId = String(merchantId || "").trim();
    const cleanManagerId = String(managerId || "").trim();
    if (!cleanMerchantId || !cleanManagerId || !pin) {
      throw new MqrAuthError(
        "merchantId, managerId, and pin are required",
        "MISSING_MANAGER_LOGIN_FIELDS",
        400
      );
    }

    const merchant = await this._findMerchantById(cleanMerchantId);
    if (!merchant || !merchant.managerId || !merchant.managerPinHash) {
      throw new MqrAuthError("Invalid manager credentials", "INVALID_CREDENTIALS", 401);
    }
    if (merchant.status !== "ACTIVE") {
      throw new MqrAuthError(`Merchant "${merchant.merchantId}" is not ACTIVE`, "MERCHANT_NOT_ACTIVE", 403);
    }
    if (merchant.founderLocked || merchant.serviceHold) {
      throw new MqrAuthError(
        `Merchant "${merchant.merchantId}" is temporarily unavailable due to System Maintenance`,
        "SERVICE_HOLD",
        423
      );
    }
    if (String(merchant.managerId).trim().toLowerCase() !== cleanManagerId.toLowerCase()) {
      throw new MqrAuthError("Invalid manager credentials", "INVALID_CREDENTIALS", 401);
    }
    if (!verifyPin(pin, merchant.managerPinHash)) {
      throw new MqrAuthError("Invalid manager credentials", "INVALID_CREDENTIALS", 401);
    }

    const jwt = this.issueManagerJwt({
      managerId: merchant.managerId,
      merchantId: merchant.merchantId,
      managerName: merchant.managerName || "Manager"
    });

    if (this.auditService) {
      await this.auditService.logEvent({
        merchantId: merchant.merchantId,
        actorType: "MANAGER",
        actorId: merchant.managerId,
        action: "MANAGER_LOGIN_SUCCESS",
        entityType: "MERCHANT",
        entityId: merchant.merchantId,
        oldState: null,
        newState: { managerId: merchant.managerId }
      });
    }

    return {
      accessToken: jwt.token,
      tokenType: "Bearer",
      expiresInSeconds: jwt.expiresInSeconds,
      expiresAt: jwt.expiresAt,
      manager: {
        managerId: merchant.managerId,
        managerName: merchant.managerName || "Manager",
        merchantId: merchant.merchantId
      }
    };
  }

  async verifyManagerRequest(token) {
    if (this.isGlobalKillSwitchActive()) {
      throw new MqrAuthError("Global MQR kill switch is active", "GLOBAL_KILL_SWITCH_ACTIVE", 423);
    }
    const claims = this.verifyManagerJwtToken(token);
    const merchant = await this._findOne(this.merchantModel, { merchantId: claims.merchantId });
    if (!merchant) {
      throw new MqrAuthError("Merchant not found", "MERCHANT_NOT_FOUND", 401);
    }
    if (merchant.status !== "ACTIVE") {
      throw new MqrAuthError(`Merchant "${merchant.merchantId}" is ${merchant.status}`, "MERCHANT_NOT_ACTIVE", 403);
    }
    if (merchant.founderLocked || merchant.serviceHold) {
      throw new MqrAuthError(
        `Merchant "${merchant.merchantId}" is temporarily unavailable due to System Maintenance`,
        "SERVICE_HOLD",
        423
      );
    }
    if (!merchant.managerId || String(merchant.managerId).trim().toLowerCase() !== String(claims.managerId).trim().toLowerCase()) {
      throw new MqrAuthError("Manager credentials revoked or rotated", "MANAGER_REVOKED", 401);
    }
    return { claims, merchant };
  }

  requireManagerAuth() {
    return async (req, res, next) => {
      try {
        const authHeader = String(req.headers?.authorization || "").trim();
        if (!authHeader.startsWith("Bearer ")) {
          return res.status(401).json({
            success: false,
            error: "MANAGER_TOKEN_REQUIRED",
            message: "Bearer manager token is required"
          });
        }
        const token = authHeader.slice(7).trim();
        const context = await this.verifyManagerRequest(token);
        req.mqrManagerContext = context;
        return next();
      } catch (err) {
        const status = err.httpStatus || 401;
        return res.status(status).json({
          success: false,
          error: err.errorCode || "MANAGER_AUTH_FAILED",
          message: err.message
        });
      }
    };
  }
}

module.exports = {
  MqrAuthService,
  MqrAuthError,
  hashPin,
  verifyPin,
  verifyDeviceSignature,
  DEFAULT_MAX_BOUND_DEVICES,
  DEFAULT_OPERATOR_JWT_TTL_SECONDS
};
