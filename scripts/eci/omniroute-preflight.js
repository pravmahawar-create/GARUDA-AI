"use strict";
/**
 * GARUDA OmniRoute Security Preflight (GARUDA-ECI-002)
 * Validates every mandatory security prerequisite before starting an isolated OmniRoute pilot.
 */

function validateOmniRouteConfig(cfg = {}) {
  const errors = [];
  const bindHost = String(cfg.bindHost || "127.0.0.1").trim();
  if (bindHost !== "127.0.0.1" && bindHost !== "localhost") {
    errors.push(`BIND_EXPOSURE: bindHost must be 127.0.0.1/localhost (got ${bindHost})`);
  }
  const encKey = String(cfg.storageEncryptionKey || "");
  if (encKey.length < 32) {
    errors.push("WEAK_ENCRYPTION_KEY: STORAGE_ENCRYPTION_KEY must be >= 32 chars for AES-256-GCM");
  }
  const adminToken = String(cfg.managementToken || "");
  if (adminToken.length < 24 || /^(admin|default|changeme|123456|omniroute)/i.test(adminToken)) {
    errors.push("WEAK_MANAGEMENT_TOKEN: non-default managementToken (>= 24 chars) required");
  }
  if (cfg.piiMasking !== true) errors.push("GUARDRAIL_OFF: piiMasking must be true");
  if (cfg.ssrfProtection !== true) errors.push("GUARDRAIL_OFF: ssrfProtection must be true");
  if (cfg.promptInjectionFilter !== true) errors.push("GUARDRAIL_OFF: promptInjectionFilter must be true");

  return {
    ready: errors.length === 0,
    errors,
    checkedAt: new Date().toISOString()
  };
}

module.exports = { validateOmniRouteConfig };
