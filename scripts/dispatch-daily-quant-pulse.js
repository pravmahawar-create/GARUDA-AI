/**
 * 🦅 GARUDA Alpha-Quant: Daily Hindi Market Plan Dispatcher
 * Dispatches simple Hindi/Hinglish daily action plan directly to Founder Praveen on Telegram
 */

require('dotenv').config();
const { DailyMarketAdvisor } = require('../src/services/alphaQuant/dailyMarketAdvisor');
const { TelegramQuantNotifier } = require('../src/services/alphaQuant/telegramQuantNotifier');

async function generateAndDispatchPulse() {
  console.log('🦅 Generating Simple Hindi Daily Market Plan (AQ-004 Paper Advisory)...');

  const notifier = new TelegramQuantNotifier();
  const advisor = new DailyMarketAdvisor();
  const { plan, message } = await advisor.generateDailyPlan();

  const gate = notifier.evaluateRealDataAlertGate({
    decision: plan.decision,
    dataSource: plan.dataSource,
    dataFreshness: plan.freshnessLabel,
    isLive: plan.isLive,
    isFallback: plan.isFallback,
    isSynthetic: plan.isSynthetic,
    allowTelegramAlert: plan.allowTelegramAlert,
    vixData: plan.vixIsFallback ? { isFallback: true, isLive: false, dataSource: 'VIX_FALLBACK_DEFAULT' } : { isFallback: false, isLive: true, dataSource: 'YAHOO_INDIAVIX' }
  }, {
    requireVerifiedLiveSource: true,
    requireActionableSignal: true
  });

  if (!gate.allowed) {
    console.log(`🚫 [DailyPulse] Telegram dispatch suppressed by strict real-data gate (${gate.reason} | decision=${plan.decision} | data=${plan.freshnessLabel}). Logged locally only.`);
    return {
      success: true,
      suppressed: true,
      blockedByRealDataGate: true,
      reason: gate.reason,
      plan
    };
  }

  console.log(`Dispatching verified Daily Market Plan (${plan.decision} | Data: ${plan.freshnessLabel} | Source: ${plan.dataSource}) to Telegram...`);
  const res = await notifier.sendMessage(message, false);
  console.log('Dispatch result:', JSON.stringify(res));
  return { ...res, plan };
}

if (require.main === module) {
  generateAndDispatchPulse().then(() => process.exit(0)).catch(err => {
    console.error('Fatal dispatch error:', err);
    process.exit(1);
  });
}

module.exports = { generateAndDispatchPulse };
