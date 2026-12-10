# GARUDA Quant Cloud Worker — Ubuntu VPS Runbook (`GQ-CLOUD-WORKER-001`)

> **Policy:** PAPER ONLY (`LIVE_TRADING=false`, `OPTIONS=NO_TRADE`, `holdout SEALED`). No live broker API keys on VPS. Secrets stay in `.env` (never in git).

## 1. Initial Ubuntu Hardening (SSH Key Only + Firewall + IST Timezone)
```bash
# Set system timezone to Asia/Kolkata
sudo timedatectl set-timezone Asia/Kolkata
timedatectl

# Configure UFW firewall (SSH only; worker makes outbound HTTPS only)
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
sudo ufw enable
sudo ufw status

# Enforce SSH key-only login (disable password auth)
sudo sed -i 's/^#*PasswordAuthentication.*/PasswordAuthentication no/' /etc/ssh/sshd_config
sudo systemctl restart ssh
```

## 2. Install Node.js 20 LTS & PM2
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs git tar
node -v
sudo npm install -g pm2
```

## 3. Clone Repo & Install Dependencies
```bash
sudo mkdir -p /opt/garuda-ai /var/lib/garuda-quant-data
sudo chown -R $USER:$USER /opt/garuda-ai /var/lib/garuda-quant-data
git clone https://github.com/pravmahawar-create/GARUDA-AI.git /opt/garuda-ai
cd /opt/garuda-ai
git checkout gq-live-readiness-001
npm ci --omit=dev
```

## 4. Configure `.env` (Never Commit `.env` to Git)
```bash
cat <<'EOF' > /opt/garuda-ai/.env
NODE_ENV=production
TZ=Asia/Kolkata
LIVE_TRADING=false
GQ_DATA_DIR=/var/lib/garuda-quant-data
GQ_COPILOT_VIRTUAL_CAPITAL_INR=20000
GQ_COPILOT_MAX_LOSS_PER_TRADE_INR=100
GQ_COPILOT_MAX_DAILY_LOSS_INR=200
GQ_COPILOT_OWNER_PIN=CHANGE_ME_STRONG_PIN
TELEGRAM_BOT_TOKEN=YOUR_BOT_TOKEN
TELEGRAM_FOUNDER_CHAT_ID=YOUR_OWNER_CHAT_ID
EOF
chmod 600 /opt/garuda-ai/.env
```

## 5. Migrate Existing Hash-Chained `DATA_DIR` & Verify Chain
```bash
node -e "
const { migrateHashChainFiles } = require('./src/services/alphaQuant/copilot/dataDirManager');
console.log(JSON.stringify(migrateHashChainFiles('./data', process.env.GQ_DATA_DIR || '/var/lib/garuda-quant-data'), null, 2));
"
```

## 6. Start Worker with PM2 & Enable Auto-Restart on Reboot
```bash
cd /opt/garuda-ai
pm2 start ecosystem.quant.config.cjs
pm2 save
pm2 startup systemd
# Run the sudo command printed by pm2 startup
pm2 status
pm2 logs garuda-quant-worker --lines 30
```
*(Alternative: copy `docs/garuda-quant-worker.service` to `/etc/systemd/system/` and run `sudo systemctl enable --now garuda-quant-worker`.)*

## 7. Health Check, Backup & Restore
- **Health file:** `/var/lib/garuda-quant-data/worker-health.json` (`lastHeartbeatMs` updates every 60s).
- **Daily compressed backup (16:10 IST):** `/var/lib/garuda-quant-data/backups/garuda-data-<timestamp>.tar.gz` (latest 14 retained).
- **Restore command:**
```bash
mkdir -p /var/lib/garuda-quant-data
tar -xzf /var/lib/garuda-quant-data/backups/garuda-data-YYYY-MM-DDTHH-MM-SS-SSSZ.tar.gz -C /var/lib/garuda-quant-data
```
