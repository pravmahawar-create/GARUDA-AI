/**
 * 🦅 GARUDA QUANT — LIVE READINESS SMOKE TEST (READ-ONLY / PAPER-SAFE)
 * Prints IST timestamp and NSE market open/closed status on every run.
 * If market is closed, labels result as "post-close, not valid for 10-min rule"
 * and instructs a re-run during NSE market hours (09:15-15:30 IST).
 */

const { getMarketSessionStatus, DailyMarketAdvisor } = require('../../src/services/alphaQuant/dailyMarketAdvisor');
const { evaluateLiveReadiness } = require('../../src/services/alphaQuant/liveReadinessChecklist');

function formatIstTimestamp(date = new Date()) {
  const ist = new Date(date.getTime() + 330 * 60000);
  const iso = ist.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} IST`;
}

async function runSmokeTest() {
  const now = new Date();
  const istTime = formatIstTimestamp(now);
  const sessionStatus = getMarketSessionStatus(now);
  const marketOpenClosed = sessionStatus.isMarketHours ? 'OPEN' : 'CLOSED';
  const validityLabel = sessionStatus.isMarketHours
    ? 'in-hours, valid for 10-min rule'
    : 'post-close, not valid for 10-min rule';

  console.log('=== GARUDA QUANT LIVE READINESS SMOKE TEST ===');
  console.log(`IST Time       : ${istTime}`);
  console.log(`Market Status  : ${marketOpenClosed} (${sessionStatus.session} — ${sessionStatus.label})`);
  console.log(`10-Min Rule    : ${validityLabel}`);
  if (!sessionStatus.isMarketHours) {
    console.log('NOTE           : Market abhi band hai — 10-min freshness rule verify karne ke liye ise NSE market hours (09:15-15:30 IST) mein ek baar dobara chalayein.');
  }
  console.log('');

  const advisor = new DailyMarketAdvisor();
  const planRes = await advisor.generateDailyPlan({ now });
  const readiness = await evaluateLiveReadiness();

  console.log('--- SMOKE RESULT ---');
  console.log(JSON.stringify({
    istTime,
    marketStatus: marketOpenClosed,
    session: sessionStatus.session,
    validityLabel,
    planDecision: planRes.plan?.decision,
    planRegime: planRes.plan?.regime,
    freshnessLabel: planRes.plan?.freshnessLabel,
    readinessVerdict: readiness.verdict,
    liveAllowed: readiness.liveAllowed,
    gatesPassed: `${readiness.gates.filter(g => g.passed).length}/${readiness.gates.length}`
  }, null, 2));
}

runSmokeTest().catch(err => {
  console.error('Smoke test failed:', err);
  process.exit(1);
});
