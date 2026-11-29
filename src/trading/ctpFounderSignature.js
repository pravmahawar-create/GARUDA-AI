/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-01.1)
 * Founder Sovereign Digital Signature Engine
 * Uses Asymmetric Ed25519 Public-Key Cryptography
 * Spec: Genuine Digital Signature (Not just a plain SHA-256 hash)
 */

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

class CtpFounderSignature {
  constructor(options = {}) {
    this.keyDir = options.keyDir || path.join(__dirname, "../../data/security");
    this.privateKeyPath = path.join(this.keyDir, "founder_ed25519_private.pem");
    this.publicKeyPath = path.join(this.keyDir, "founder_ed25519_public.pem");
    this.ensureKeypair();
  }

  ensureDirectory() {
    if (!fs.existsSync(this.keyDir)) {
      try {
        fs.mkdirSync(this.keyDir, { recursive: true });
      } catch (e) {}
    }
  }

  ensureKeypair() {
    this.ensureDirectory();

    if (fs.existsSync(this.privateKeyPath) && fs.existsSync(this.publicKeyPath)) {
      try {
        this.privateKeyPem = fs.readFileSync(this.privateKeyPath, "utf8");
        this.publicKeyPem = fs.readFileSync(this.publicKeyPath, "utf8");
        return;
      } catch (e) {}
    }

    const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519", {
      privateKeyEncoding: { type: "pkcs8", format: "pem" },
      publicKeyEncoding: { type: "spki", format: "pem" }
    });

    this.privateKeyPem = privateKey;
    this.publicKeyPem = publicKey;

    try {
      fs.writeFileSync(this.privateKeyPath, privateKey, { encoding: "utf8", mode: 0o600 });
      fs.writeFileSync(this.publicKeyPath, publicKey, { encoding: "utf8", mode: 0o644 });
    } catch (e) {}
  }

  getPublicKey() {
    return this.publicKeyPem;
  }

  getPublicKeyFingerprint() {
    return crypto.createHash("sha256").update(this.publicKeyPem).digest("hex");
  }

  /**
   * Cryptographically signs a commercial proposal using Founder Ed25519 Private Key.
   */
  signProposal({ proposalId, requestId, tenantId, scope = "", pricing = {}, founderNotes = "" }) {
    if (!proposalId || !requestId) {
      throw new Error("SIGNATURE_ERROR: proposalId and requestId required for digital signature.");
    }

    const timestamp = new Date().toISOString();
    const canonicalPayload = JSON.stringify({
      signer: "Praveen Mahawar, Founder — GARUDA OS",
      role: "platform_founder",
      proposalId,
      requestId,
      tenantId,
      scope,
      pricing,
      founderNotes,
      timestamp,
      algorithm: "Ed25519",
      publicKeyFingerprint: this.getPublicKeyFingerprint()
    });

    const signatureBuffer = crypto.sign(null, Buffer.from(canonicalPayload, "utf8"), this.privateKeyPem);
    const digitalSignature = signatureBuffer.toString("base64");

    return {
      isDigitalSignature: true,
      algorithm: "Ed25519",
      approved: true,
      approvedBy: "Praveen Mahawar, Founder — GARUDA OS",
      timestamp,
      canonicalPayload,
      digitalSignature,
      publicKeyFingerprint: this.getPublicKeyFingerprint(),
      founderNotes
    };
  }

  /**
   * Cryptographically verifies a Founder Digital Signature using the Public Key.
   */
  verifyProposalSignature({ canonicalPayload, digitalSignature, publicKeyPem = null }) {
    try {
      const pubKey = publicKeyPem || this.publicKeyPem;
      const signatureBuffer = Buffer.from(digitalSignature, "base64");
      const isValid = crypto.verify(null, Buffer.from(canonicalPayload, "utf8"), pubKey, signatureBuffer);

      let parsed = {};
      try {
        parsed = JSON.parse(canonicalPayload);
      } catch (e) {}

      return {
        valid: isValid,
        signer: parsed.signer || "Unknown",
        algorithm: parsed.algorithm || "Ed25519",
        timestamp: parsed.timestamp || null,
        proposalId: parsed.proposalId || null,
        fingerprintMatch: parsed.publicKeyFingerprint === crypto.createHash("sha256").update(pubKey).digest("hex")
      };
    } catch (err) {
      return {
        valid: false,
        error: err.message
      };
    }
  }
}

const defaultFounderSignature = new CtpFounderSignature();

module.exports = {
  CtpFounderSignature,
  defaultFounderSignature
};
