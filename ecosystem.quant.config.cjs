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
      env: {
        NODE_ENV: 'production',
        TZ: 'Asia/Kolkata',
        LIVE_TRADING: 'false'
      }
    }
  ]
};
