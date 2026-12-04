#!/usr/bin/env bash
# TRIEAGLE TIMES — nightly office backup (Mac or Linux office computer).
# Copies, from the hosting server to the office NAS (WD My Cloud):
#   1. every photo, video, PDF and private original — only new/changed files after the first run;
#      files changed or deleted on the server are kept in files-history/ for KEEP_CHANGED_FILES_DAYS;
#   2. the nightly database dumps.
# The server never connects to the office: this computer connects OUT over SSH with a read-only login.
# Needs: rclone (free, https://rclone.org). Usage: ./office-pull.sh [--dry-run]
set -euo pipefail
cd "$(dirname "$0")"
CONF=${OFFICE_BACKUP_CONF:-./office-backup.conf}
[ -f "$CONF" ] || { echo "Missing $CONF (copy office-backup.conf.example and fill it in)." >&2; exit 2; }
get() { grep -E "^$1=" "$CONF" | tail -1 | cut -d= -f2- | tr -d '\r'; }
VPS_HOST=$(get VPS_HOST); VPS_PORT=$(get VPS_PORT); SSH_KEY=$(get SSH_KEY); NAS_DIR=$(get NAS_DIR)
KEEP_DB=$(get KEEP_DATABASE_DAYS); KEEP_HIST=$(get KEEP_CHANGED_FILES_DAYS)
VPS_PORT=${VPS_PORT:-22}; KEEP_DB=${KEEP_DB:-90}; KEEP_HIST=${KEEP_HIST:-30}
DRY=""; [ "${1:-}" = "--dry-run" ] && DRY="--dry-run"
for v in VPS_HOST SSH_KEY NAS_DIR; do [ -n "${!v}" ] || { echo "Set $v in $CONF" >&2; exit 2; }; done
command -v rclone >/dev/null || { echo "Install rclone first: https://rclone.org/install/" >&2; exit 2; }
[ -d "$NAS_DIR" ] || { echo "NAS folder not reachable: $NAS_DIR (is the share mounted?)" >&2; exit 3; }

STAMP=$(date +%Y-%m-%d_%H%M)
LOG_DIR="$NAS_DIR/logs"; mkdir -p "$LOG_DIR" "$NAS_DIR/files" "$NAS_DIR/database" "$NAS_DIR/files-history"
LOG="$LOG_DIR/backup-$STAMP.log"
say() { echo "$(date '+%F %T') $*" | tee -a "$LOG"; }
# First connection: remember the server's identity (rclone checks it against known_hosts).
mkdir -p "$HOME/.ssh"; touch "$HOME/.ssh/known_hosts"
ssh-keygen -F "$VPS_HOST" -f "$HOME/.ssh/known_hosts" >/dev/null 2>&1 || ssh-keyscan -p "$VPS_PORT" -t ed25519 "$VPS_HOST" >> "$HOME/.ssh/known_hosts" 2>/dev/null

# rclone remote from environment (nothing written to disk): the read-only SFTP login.
export RCLONE_CONFIG_TTSFTP_TYPE=sftp RCLONE_CONFIG_TTSFTP_HOST="$VPS_HOST" RCLONE_CONFIG_TTSFTP_PORT="$VPS_PORT" \
       RCLONE_CONFIG_TTSFTP_USER=trieagle-backup RCLONE_CONFIG_TTSFTP_KEY_FILE="$SSH_KEY" \
       RCLONE_CONFIG_TTSFTP_KNOWN_HOSTS_FILE="$HOME/.ssh/known_hosts" RCLONE_CONFIG_TTSFTP_SHELL_TYPE=none RCLONE_CONFIG_TTSFTP_DISABLE_HASHCHECK=true

STATUS=0
# 1) Files: mirror each storage folder; anything changed/deleted on the server is moved to files-history/<date>.
for b in trieagle-media trieagle-print trieagle-private; do
  say "Copying $b …"
  rclone sync "TTSFTP:/files/$b" "$NAS_DIR/files/$b" --backup-dir "$NAS_DIR/files-history/$STAMP/$b" \
    --transfers 4 --checkers 8 --retries 5 --low-level-retries 10 --stats-one-line --stats 60s --log-file "$LOG" --log-level INFO $DRY || { say "FAILED: $b"; STATUS=5; }
done
# 2) Database dumps (only complete ones; .part files are still being written).
say "Copying database dumps …"
rclone copy TTSFTP:/db "$NAS_DIR/database" --include 'db-*.dump' --max-age 8d --retries 5 --log-file "$LOG" --log-level INFO $DRY || { say "FAILED: database"; STATUS=6; }

# 3) Keep the NAS tidy.
if [ -z "$DRY" ]; then
  rclone delete "$NAS_DIR/database" --min-age "${KEEP_DB}d" --include 'db-*.dump' --log-file "$LOG" || true
  find "$NAS_DIR/files-history" -mindepth 1 -maxdepth 1 -type d -mtime +"$KEEP_HIST" -exec rm -rf {} + 2>/dev/null || true
  find "$LOG_DIR" -type f -name 'backup-*.log' -mtime +60 -delete 2>/dev/null || true
fi

# 4) Check: a database dump from the last ~30 hours must be on the NAS.
NEWEST=$(ls -t "$NAS_DIR"/database/db-*.dump 2>/dev/null | head -1 || true)
if [ -z "$DRY" ] && { [ -z "$NEWEST" ] || [ -n "$(find "$NEWEST" -mmin +1800 2>/dev/null)" ]; }; then
  say "WARNING: no database dump from the last 30 hours on the NAS. Check backup.sh on the server."
  if [ "$STATUS" = 0 ]; then STATUS=7; fi
fi
SIZE=$(du -sh "$NAS_DIR/files" 2>/dev/null | cut -f1 || echo '?')
RESULT=$([ "$STATUS" = 0 ] && echo OK || echo "PROBLEM (code $STATUS)")
printf 'Last run: %s\nResult: %s\nNewest database dump: %s\nFiles on NAS: %s\nLog: %s\n' "$(date '+%F %T')" "$RESULT" "$(basename "${NEWEST:-none}")" "$SIZE" "$LOG" > "$NAS_DIR/LAST_BACKUP.txt"
say "Finished: $RESULT"
exit "$STATUS"
