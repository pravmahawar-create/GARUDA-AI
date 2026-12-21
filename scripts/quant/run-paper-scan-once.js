/**
 * 🦅 GARUDA QUANT — ONE-SHOT DAILY PAPER SCANNER RUNNER
 * Runs PaperScanScheduler.runDailyCycle() once and exits cleanly.
 * - Strictly PAPER_ONLY.
 * - Holiday / weekend / outside market hours: skips new scan (still tracks open exits & writes daily hash anchor).
 * - Safe to invoke multiple times per day (idempotent: no duplicate opens, no duplicate daily hash anchor).
 */

const { PaperScanScheduler } = require('../../src/services/alphaQuant/paperScanScheduler');
const { verifyHashChain } = require('../../src/services/alphaQuant/math/hashChainedLog');

async function runOnce(options = {}) {
  const scheduler = options.scheduler || new PaperScanScheduler(options.schedulerOpts || {});
  const res = await scheduler.runDailyCycle({ now: options.now || new Date(), extraHolidays: options.extraHolidays || [] });
  const chain = verifyHashChain(scheduler.forwardLogPath);
  return { cycle: res, hashChain: chain };
}

if (require.main === module) {
  runOnce()
    .then(out => {
      console.log(JSON.stringify(out, null, 2));
      process.exitCode = 0;
    })
    .catch(err => {
      console.error('run-paper-scan-once failed:', err);
      process.exitCode = 1;
    });
}

module.exports = { runOnce };
