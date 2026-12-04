# TRIEAGLE TIMES — nightly office backup (Windows 10/11 office computer).
# Copies, from the hosting server to the office NAS (WD My Cloud EX2 Ultra):
#   1. every photo, video, PDF and private original — only new/changed files after the first run;
#      files changed or deleted on the server are kept in files-history\ for KEEP_CHANGED_FILES_DAYS;
#   2. the nightly database dumps.
# The server never connects to the office: this computer connects OUT over SSH with a read-only login.
# Needs: Windows' built-in OpenSSH client and rclone (free, https://rclone.org, put rclone.exe next to this script).
# Usage:  powershell -ExecutionPolicy Bypass -File office-pull.ps1 [-DryRun]
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$confPath = if ($env:OFFICE_BACKUP_CONF) { $env:OFFICE_BACKUP_CONF } else { Join-Path $PSScriptRoot 'office-backup.conf' }
if (-not (Test-Path -LiteralPath $confPath)) { Write-Error "Missing $confPath (copy office-backup.conf.example and fill it in)."; exit 2 }
$conf = @{}
Get-Content -LiteralPath $confPath | Where-Object { $_ -match '^[A-Z_]+=' } | ForEach-Object { $k, $v = $_ -split '=', 2; $conf[$k] = $v.Trim() }
foreach ($k in 'VPS_HOST', 'SSH_KEY', 'NAS_DIR', 'MINIO_BACKUP_USER', 'MINIO_BACKUP_PASSWORD') { if (-not $conf[$k]) { Write-Error "Set $k in $confPath"; exit 2 } }
$port = if ($conf['VPS_PORT']) { $conf['VPS_PORT'] } else { '22' }
$keepDb = if ($conf['KEEP_DATABASE_DAYS']) { [int]$conf['KEEP_DATABASE_DAYS'] } else { 90 }
$keepHist = if ($conf['KEEP_CHANGED_FILES_DAYS']) { [int]$conf['KEEP_CHANGED_FILES_DAYS'] } else { 30 }
$nas = $conf['NAS_DIR']
$rclone = if (Test-Path (Join-Path $PSScriptRoot 'rclone.exe')) { Join-Path $PSScriptRoot 'rclone.exe' } else { 'rclone' }
if (-not (Get-Command $rclone -ErrorAction SilentlyContinue)) { Write-Error 'Install rclone first (https://rclone.org) or put rclone.exe next to this script.'; exit 2 }
if (-not (Test-Path -LiteralPath $nas)) { Write-Error "NAS folder not reachable: $nas"; exit 3 }

$stamp = Get-Date -Format 'yyyy-MM-dd_HHmm'
foreach ($d in 'logs', 'files', 'database', 'files-history') { New-Item -ItemType Directory -Force -Path (Join-Path $nas $d) | Out-Null }
$log = Join-Path $nas "logs\backup-$stamp.log"
function Say($m) { $line = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m"; Write-Host $line; Add-Content -LiteralPath $log -Value $line }
$localPort = 19000

# 1) Encrypted tunnel to the server's storage (127.0.0.1:9000 there -> 127.0.0.1:19000 here).
$tunnel = Start-Process -FilePath 'ssh' -PassThru -WindowStyle Hidden -ArgumentList @('-i', $conf['SSH_KEY'], '-p', $port, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=30', '-N', '-L', "${localPort}:127.0.0.1:9000", "trieagle-backup@$($conf['VPS_HOST'])")
$status = 0
try {
  $open = $false
  for ($i = 0; $i -lt 30 -and -not $open; $i++) { Start-Sleep -Seconds 1; $open = (Test-NetConnection -ComputerName 127.0.0.1 -Port $localPort -WarningAction SilentlyContinue).TcpTestSucceeded }
  if (-not $open) { Say "FAILED: could not open the tunnel to $($conf['VPS_HOST'])"; exit 4 }

  # rclone remotes from environment variables (nothing written to disk).
  $env:RCLONE_CONFIG_TTS3_TYPE = 's3'; $env:RCLONE_CONFIG_TTS3_PROVIDER = 'Minio'; $env:RCLONE_CONFIG_TTS3_ENDPOINT = "http://127.0.0.1:$localPort"
  $env:RCLONE_CONFIG_TTS3_ACCESS_KEY_ID = $conf['MINIO_BACKUP_USER']; $env:RCLONE_CONFIG_TTS3_SECRET_ACCESS_KEY = $conf['MINIO_BACKUP_PASSWORD']
  $env:RCLONE_CONFIG_TTSFTP_TYPE = 'sftp'; $env:RCLONE_CONFIG_TTSFTP_HOST = $conf['VPS_HOST']; $env:RCLONE_CONFIG_TTSFTP_PORT = $port
  $env:RCLONE_CONFIG_TTSFTP_USER = 'trieagle-backup'; $env:RCLONE_CONFIG_TTSFTP_KEY_FILE = $conf['SSH_KEY']
  $env:RCLONE_CONFIG_TTSFTP_KNOWN_HOSTS_FILE = Join-Path $env:USERPROFILE '.ssh\known_hosts'; $env:RCLONE_CONFIG_TTSFTP_SHELL_TYPE = 'none'; $env:RCLONE_CONFIG_TTSFTP_DISABLE_HASHCHECK = 'true'
  $dry = @(); if ($DryRun) { $dry = @('--dry-run') }

  # 2) Files: mirror each bucket; anything changed/deleted on the server goes to files-history\<date>.
  foreach ($b in 'trieagle-media', 'trieagle-print', 'trieagle-private') {
    Say "Copying $b ..."
    & $rclone sync "TTS3:$b" (Join-Path $nas "files\$b") --backup-dir (Join-Path $nas "files-history\$stamp\$b") --transfers 4 --checkers 8 --retries 5 --low-level-retries 10 --stats-one-line --stats 60s --log-file $log --log-level INFO @dry
    if ($LASTEXITCODE -ne 0) { Say "FAILED: $b"; $status = 5 }
  }
  # 3) Database dumps (only complete ones).
  Say 'Copying database dumps ...'
  & $rclone copy 'TTSFTP:/db' (Join-Path $nas 'database') --include 'db-*.dump' --max-age 8d --retries 5 --log-file $log --log-level INFO @dry
  if ($LASTEXITCODE -ne 0) { Say 'FAILED: database'; $status = 6 }

  # 4) Keep the NAS tidy.
  if (-not $DryRun) {
    Get-ChildItem -LiteralPath (Join-Path $nas 'database') -Filter 'db-*.dump' -File | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$keepDb) } | Remove-Item -Force
    Get-ChildItem -LiteralPath (Join-Path $nas 'files-history') -Directory | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-$keepHist) } | Remove-Item -Recurse -Force
    Get-ChildItem -LiteralPath (Join-Path $nas 'logs') -Filter 'backup-*.log' -File | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-60) } | Remove-Item -Force
  }

  # 5) Check: a database dump from the last ~30 hours must be on the NAS.
  $newest = Get-ChildItem -LiteralPath (Join-Path $nas 'database') -Filter 'db-*.dump' -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
  if (-not $DryRun -and (-not $newest -or $newest.LastWriteTime -lt (Get-Date).AddHours(-30))) {
    Say 'WARNING: no database dump from the last 30 hours on the NAS. Check backup.sh on the server.'
    if ($status -eq 0) { $status = 7 }
  }
  $result = if ($status -eq 0) { 'OK' } else { "PROBLEM (code $status)" }
  $newestName = if ($newest) { $newest.Name } else { 'none' }
  Set-Content -LiteralPath (Join-Path $nas 'LAST_BACKUP.txt') -Value @("Last run: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')", "Result: $result", "Newest database dump: $newestName", "Log: $log")
  Say "Finished: $result"
}
finally {
  if ($tunnel -and -not $tunnel.HasExited) { Stop-Process -Id $tunnel.Id -Force }
}
exit $status
