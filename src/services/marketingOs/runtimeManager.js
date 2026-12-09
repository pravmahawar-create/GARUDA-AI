/**
 * 🦅 GARUDA MARKETING OS — SHARED RUNTIME MANAGER & STARTUP RECOVERY GATE
 * Ensures recoverOnStartupAsync() completes after MongoDB connection
 * and BEFORE any background worker processes Marketing OS jobs.
 */

const { MarketingOsService } = require('./marketingOsService');

const sharedMarketingOs = new MarketingOsService();
let startupRecoveryDone = false;
let lastRecoveryResult = null;

async function bootMarketingOs(options = {}) {
  const svc = options.service || sharedMarketingOs;
  lastRecoveryResult = await svc.recoverOnStartupAsync(options);
  startupRecoveryDone = true;
  return lastRecoveryResult;
}

function isStartupRecoveryDone() {
  return startupRecoveryDone;
}

function getLastRecoveryResult() {
  return lastRecoveryResult;
}

module.exports = {
  sharedMarketingOs,
  bootMarketingOs,
  isStartupRecoveryDone,
  getLastRecoveryResult
};
