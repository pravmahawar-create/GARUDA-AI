# Offsite Weekly Backup Download (Run on Laptop)
# Usage: .\scripts\quant\download-vps-backup.ps1 -VpsUser ubuntu -VpsHost YOUR_VPS_IP
param(
  [string]$VpsUser = "ubuntu",
  [Parameter(Mandatory=$true)][string]$VpsHost,
  [string]$RemoteBackupDir = "/var/lib/garuda-quant-data/backups",
  [string]$LocalDestDir = "D:\GARUDA-BACKUP\quant-offsite"
)

New-Item -ItemType Directory -Force -Path $LocalDestDir | Out-Null
Write-Host "Downloading latest backups from ${VpsUser}@${VpsHost}:${RemoteBackupDir} ..."
scp -i "$env:USERPROFILE\.ssh\id_ed25519" "${VpsUser}@${VpsHost}:${RemoteBackupDir}/*.tar.gz" "$LocalDestDir\"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Get-ChildItem $LocalDestDir -Filter "*.tar.gz" | Sort-Object LastWriteTime -Descending | Select-Object -First 5 Name, Length, LastWriteTime
