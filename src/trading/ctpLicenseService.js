/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-01.1)
 * Client-Hosted Licensing & Binary Protection Engine
 * Manages asymmetric license signing, offline verification, hardware binding & revocation
 */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { defaultFounderSignature } = require("./ctpFounderSignature");

class CtpLicenseService {
  constructor(options = {}) {
    this.signatureEngine = options.signatureEngine || defaultFounderSignature;
    this.revocationFilePath =
      options.revocationFilePath ||
      path.join(__dirname, "../../data/trading/license-revocations.json");
    this.revokedLicenseIds = new Set();
    this.hydrateRevocations();
  }

  hydrateRevocations() {
    if (fs.existsSync(this.revocationFilePath)) {
      try {
        const raw = fs.readFileSync(this.revocationFilePath, "utf8");
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          this.revokedLicenseIds = new Set(list);
        }
      } catch (e) {}
    }
  }

  persistRevocations() {
    try {
      const dir = path.dirname(this.revocationFilePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        this.revocationFilePath,
        JSON.stringify(Array.from(this.revokedLicenseIds), null, 2),
        "utf8"
      );
    } catch (e) {}
  }

  /**
   * Generates a cryptographically signed client-hosted software license.
   */
  generateLicense({
    tenantId,
    customerId,
    organization,
    allowedProducts = ["bot_studio"],
    maxSeats = 5,
    validityDays = 365,
    hardwareFingerprint = null,
    customEntitlements = {}
  }) {
    if (!tenantId || !organization) {
      throw new Error("LICENSE_GEN_ERROR: tenantId and organization are required.");
    }

    const licenseId = `garuda_lic_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const issuedAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000).toISOString();

    const licensePayload = {
      licenseId,
      issuer: "GARUDA OS Sovereign Licensing Authority",
      tenantId,
      customerId: customerId || "unspecified",
      organization,
      allowedProducts,
      maxSeats,
      issuedAt,
      expiresAt,
      hardwareFingerprint: hardwareFingerprint || "ANY",
      deploymentModel: "CLIENT_HOSTED_LICENSED_RUNTIME",
      invariants: {
        coreIpProtected: true,
        sourceCodeAccess: false, // Binary runtime only; zero source code exposure
        liveOrderRoutingBlocked: true, // Permanent invariant: live execution disabled
        subLicensingProhibited: true
      },
      customEntitlements
    };

    const canonicalString = JSON.stringify(licensePayload);
    const signatureBuffer = crypto.sign(
      null,
      Buffer.from(canonicalString, "utf8"),
      this.signatureEngine.privateKeyPem
    );
    const digitalSignature = signatureBuffer.toString("base64");

    const fullLicensePackage = {
      format: "GARUDA_SOVEREIGN_LICENSE_V1",
      payload: licensePayload,
      signature: digitalSignature,
      publicKeyFingerprint: this.signatureEngine.getPublicKeyFingerprint()
    };

    return {
      success: true,
      licenseId,
      licenseToken: Buffer.from(JSON.stringify(fullLicensePackage), "utf8").toString("base64"),
      licensePackage: fullLicensePackage
    };
  }

  /**
   * Validates a client license token (runs offline in client-hosted environments).
   */
  validateLicense(licenseTokenOrPackage, options = {}) {
    try {
      let licenseObj;
      if (typeof licenseTokenOrPackage === "string") {
        const decoded = Buffer.from(licenseTokenOrPackage, "base64").toString("utf8");
        licenseObj = JSON.parse(decoded);
      } else {
        licenseObj = licenseTokenOrPackage;
      }

      if (!licenseObj || !licenseObj.payload || !licenseObj.signature) {
        return { valid: false, reason: "MALFORMED_LICENSE_PACKAGE" };
      }

      const { payload, signature } = licenseObj;

      // 1. Check Revocation List
      if (this.revokedLicenseIds.has(payload.licenseId)) {
        return { valid: false, reason: "LICENSE_REVOKED", licenseId: payload.licenseId };
      }

      // 2. Cryptographic Digital Signature Verification
      const canonicalString = JSON.stringify(payload);
      const signatureBuffer = Buffer.from(signature, "base64");
      const isSignatureValid = crypto.verify(
        null,
        Buffer.from(canonicalString, "utf8"),
        this.signatureEngine.publicKeyPem,
        signatureBuffer
      );

      if (!isSignatureValid) {
        return { valid: false, reason: "TAMPERED_OR_INVALID_DIGITAL_SIGNATURE" };
      }

      // 3. Expiration Check
      const now = new Date();
      const expiry = new Date(payload.expiresAt);
      if (now > expiry) {
        return { valid: false, reason: "LICENSE_EXPIRED", expiresAt: payload.expiresAt };
      }

      // 4. Target Product Entitlement Check
      if (options.targetProduct && !payload.allowedProducts.includes(options.targetProduct)) {
        return {
          valid: false,
          reason: "PRODUCT_NOT_ENTITLED",
          allowedProducts: payload.allowedProducts,
          requestedProduct: options.targetProduct
        };
      }

      // 5. Hardware Fingerprint Binding Check
      if (
        payload.hardwareFingerprint !== "ANY" &&
        options.currentHardwareFingerprint &&
        payload.hardwareFingerprint !== options.currentHardwareFingerprint
      ) {
        return { valid: false, reason: "HARDWARE_FINGERPRINT_MISMATCH" };
      }

      return {
        valid: true,
        licenseId: payload.licenseId,
        tenantId: payload.tenantId,
        organization: payload.organization,
        allowedProducts: payload.allowedProducts,
        maxSeats: payload.maxSeats,
        expiresAt: payload.expiresAt,
        coreIpProtected: payload.invariants.coreIpProtected,
        liveExecutionBlocked: payload.invariants.liveOrderRoutingBlocked
      };
    } catch (err) {
      return { valid: false, reason: "VALIDATION_EXCEPTION", error: err.message };
    }
  }

  /**
   * Revokes a license key (e.g. on contract breach or termination).
   */
  revokeLicense(licenseId, reason = "Founder administrative revocation") {
    this.revokedLicenseIds.add(licenseId);
    this.persistRevocations();
    return {
      success: true,
      licenseId,
      revoked: true,
      reason,
      revokedAt: new Date().toISOString()
    };
  }
}

const defaultLicenseService = new CtpLicenseService();

module.exports = {
  CtpLicenseService,
  defaultLicenseService
};
