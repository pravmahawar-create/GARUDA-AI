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
- **Offsite weekly download (from Laptop):**
```powershell
# PowerShell (Windows laptop via scp)
.\scripts\quant\download-vps-backup.ps1 -VpsUser ubuntu -VpsHost YOUR_VPS_IP
# Or WSL / Linux / macOS via rsync:
rsync -avz -e "ssh -i ~/.ssh/id_ed25519" ubuntu@YOUR_VPS_IP:/var/lib/garuda-quant-data/backups/ ./quant-offsite-backups/
```
- **Restore command:**
```bash
mkdir -p /var/lib/garuda-quant-data
tar -xzf /var/lib/garuda-quant-data/backups/garuda-data-YYYY-MM-DDTHH-MM-SS-SSSZ.tar.gz -C /var/lib/garuda-quant-data
```

## 8. Laptop-to-VPS Cutover Order (Strict Sequence)
Execute in this exact order so no duplicate alerts or split-brain writes happen:

### (a) Delete the 4 Laptop Windows `schtasks`
```powershell
schtasks /Delete /TN "GARUDA_Smoke_Probe" /F
schtasks /Delete /TN "GARUDA_Copilot_Scan" /F
schtasks /Delete /TN "GARUDA_Paper_Scanner" /F
schtasks /Delete /TN "GARUDA_Daily_Archiver" /F
schtasks /Query /FO LIST | Select-String "GARUDA"
```

### (b) Create Final Compressed Backup of Laptop `DATA_DIR`
```powershell
node -e "const { backupDataDir } = require('./src/services/alphaQuant/copilot/dataDirManager'); console.log(JSON.stringify(backupDataDir('./data'), null, 2));"
```

### (c) Upload & Restore on VPS + Verify Hash Chain
```bash
scp -i ~/.ssh/id_ed25519 ./data/backups/garuda-data-*.tar.gz ubuntu@YOUR_VPS_IP:/tmp/final-laptop-data.tar.gz
# On VPS:
mkdir -p /var/lib/garuda-quant-data
tar -xzf /tmp/final-laptop-data.tar.gz -C /var/lib/garuda-quant-data
cd /opt/garuda-ai
node -e "const { verifyHashChain } = require('./src/services/alphaQuant/copilot/alertLedger'); console.log(JSON.stringify(verifyHashChain('/var/lib/garuda-quant-data/logs/telegram_sent.jsonl')));"
```

### (d) Start Headless Worker on VPS
```bash
cd /opt/garuda-ai
pm2 start ecosystem.quant.config.cjs
pm2 save
```

### (e) Daily Hash-Chain Verification for 3 Consecutive Days
```bash
# Run once daily for Day 1, Day 2, Day 3 on VPS:
node -e "const { verifyHashChain } = require('/opt/garuda-ai/src/services/alphaQuant/copilot/alertLedger'); console.log(new Date().toISOString(), JSON.stringify(verifyHashChain('/var/lib/garuda-quant-data/logs/telegram_sent.jsonl')));"
```

