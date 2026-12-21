/**
 * 🦅 GARUDA QUANT — AWS Mumbai (ap-south-1) Ready PM2 Ecosystem Config
 *
 * STRICTLY PAPER-ONLY:
 *   LIVE_TRADING=false
 *   MOTILAL_LIVE_ENABLED=false
 *   DELTA_LIVE_ENABLED=false
 *
 * Notes for Founder before cloud deployment (DO NOT run on Sydney EC2):
 *   1. Launch an EC2 instance in AWS Mumbai (ap-south-1) with an Elastic IP.
 *   2. Whitelist that Mumbai Elastic IP in Motilal Oswal moAPI portal.
 *   3. Copy credentials into the server-local `.env` (never commit secrets here).
 *   4. Optional: Set DELTA_API_KEY / DELTA_API_SECRET only if private wallet/order read endpoints are needed.
 *   5. Start with: pm2 start ecosystem.quant.mumbai.config.cjs
 */

module.exports = {
  apps: [
    {
      name: 'garuda-quant-worker',
      script: 'scripts/quant/garuda-quant-worker.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      kill_timeout: 5000,
      restart_delay: 5000,
      env: {
        NODE_ENV: 'production',
        TZ: 'Asia/Kolkata',
        AWS_REGION_TARGET: 'ap-south-1',
        LIVE_TRADING: 'false',
        MOTILAL_LIVE_ENABLED: 'false',
        DELTA_LIVE_ENABLED: 'false',
        MOTILAL_LTP_UNIT: 'paise'
      }
    },
    {
      name: 'garuda-24x7-paper-runner',
      script: 'scripts/quant/garuda-24x7-paper-runner.js',
      args: '--daemon --interval 60',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      watch: false,
      max_memory_restart: '512M',
      kill_timeout: 5000,
      restart_delay: 5000,
      env: {
        NODE_ENV: 'production',
        TZ: 'Asia/Kolkata',
        AWS_REGION_TARGET: 'ap-south-1',
        LIVE_TRADING: 'false',
        MOTILAL_LIVE_ENABLED: 'false',
        DELTA_LIVE_ENABLED: 'false',
        MOTILAL_LTP_UNIT: 'paise',
        DELTA_BASE_URL: 'https://api.india.delta.exchange',
        RUNNER_24X7_INTERVAL_SEC: '60',
        INDIA_WATCH_SYMBOLS: 'TCS.NS,RELIANCE.NS,HDFCBANK.NS,ICICIBANK.NS',
        DELTA_CRYPTO_SYMBOLS: 'BTCUSD,ETHUSD,SOLUSD'
      }
    }
  ]
};
