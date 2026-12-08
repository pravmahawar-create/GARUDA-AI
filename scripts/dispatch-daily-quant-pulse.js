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

  console.log(`Dispatching Daily Market Plan (${plan.decision} | Data: ${plan.freshnessLabel}) to Telegram...`);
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
