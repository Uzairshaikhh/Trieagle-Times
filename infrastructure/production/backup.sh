#!/usr/bin/env sh
# Nightly backup on the server.
#  · Database dump every night (kept 14 days here). If BACKUP_EXPORT_DIR is set, the newest dumps are
#    also copied there for the office backup (read-only SFTP login; see OFFICE_BACKUP.md).
#  · Photos, videos and PDFs (in STORAGE_DIR): the office copies them incrementally, so a full
#    archive on this server is optional (BACKUP_FILES_ARCHIVE=1), e.g. if you have no office copy.
# Cron (02:00 daily):  0 2 * * * /opt/trieagle/infrastructure/production/backup.sh >> /var/log/trieagle-backup.log 2>&1
# A backup kept only on the same machine is not a backup: make sure the office copy runs.
set -eu
umask 077   # dumps hold every account and story: readable by root only by default
cd "$(dirname "$0")"
# Read settings from .env without executing it.
val() { grep -E "^$1=" .env 2>/dev/null | tail -1 | cut -d= -f2-; }
EXPORT_DIR="${BACKUP_EXPORT_DIR:-$(val BACKUP_EXPORT_DIR)}"
FILES_ARCHIVE="${BACKUP_FILES_ARCHIVE:-$(val BACKUP_FILES_ARCHIVE)}"
stamp=$(date +%Y%m%d-%H%M)
mkdir -p backups
docker compose exec -T postgres pg_dump -U trieagle -Fc trieagle_times > "backups/db-$stamp.dump.part"
mv "backups/db-$stamp.dump.part" "backups/db-$stamp.dump"   # never leave a half-written dump looking complete
if [ "${FILES_ARCHIVE:-0}" = "1" ]; then
  STORAGE_DIR="${STORAGE_DIR:-$(val STORAGE_DIR)}"; STORAGE_DIR="${STORAGE_DIR:-/srv/trieagle-backups/files}"
  tar -czf "backups/files-$stamp.tar.gz.part" -C "$STORAGE_DIR" . && mv "backups/files-$stamp.tar.gz.part" "backups/files-$stamp.tar.gz"
fi
if [ -n "$EXPORT_DIR" ] && [ -d "$EXPORT_DIR" ]; then
  cp "backups/db-$stamp.dump" "$EXPORT_DIR/db-$stamp.dump.part" && mv "$EXPORT_DIR/db-$stamp.dump.part" "$EXPORT_DIR/db-$stamp.dump"
  # Only root and the read-only office-backup login (if it has been set up) may read the dump.
  if getent group trieagle-backup >/dev/null 2>&1; then
    chgrp trieagle-backup "$EXPORT_DIR/db-$stamp.dump" && chmod 640 "$EXPORT_DIR/db-$stamp.dump"
  else
    chmod 600 "$EXPORT_DIR/db-$stamp.dump"
  fi
  find "$EXPORT_DIR" -type f -name 'db-*.dump' -mtime +7 -delete
fi
# Keep 14 days on the server
find backups -type f -mtime +14 -delete
echo "$(date -Iseconds) backup ok: db-$stamp.dump${EXPORT_DIR:+ (exported for the office)}"
