#!/usr/bin/env sh
# Run ONCE on the hosting server (VPS) as root:
#   sudo sh vps-setup-backup-login.sh "ssh-ed25519 AAAA… office-backup"
#
# Creates the login "trieagle-backup" for the office backup computer. It can ONLY:
#   · read, over SFTP, locked inside /srv/trieagle-backups and READ-ONLY:
#       db/     the nightly database dumps, and
#       files/  every photo, video and PDF (the website's storage folder).
# It can never change or delete anything. No shell, no password login, no tunnels.
# Safe to run again (it updates the key).
set -eu
KEY="${1:-}"
[ "$(id -u)" = 0 ] || { echo "Run as root (sudo)." >&2; exit 1; }
case "$KEY" in ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-*) ;; *) echo "Give the office computer's PUBLIC key (one line starting with ssh-ed25519)." >&2; exit 1 ;; esac

USER_NAME=trieagle-backup
ROOT_DIR=/srv/trieagle-backups
id "$USER_NAME" >/dev/null 2>&1 || useradd --system --no-create-home --home-dir "$ROOT_DIR" --shell /usr/sbin/nologin "$USER_NAME"

# The chroot must be owned by root and not writable by others; dumps live in db/.
mkdir -p "$ROOT_DIR/db" "$ROOT_DIR/files/trieagle-media" "$ROOT_DIR/files/trieagle-print" "$ROOT_DIR/files/trieagle-private"
chown root:root "$ROOT_DIR" && chmod 755 "$ROOT_DIR"
chown root:root "$ROOT_DIR/db" && chmod 755 "$ROOT_DIR/db"
# files/ is the website's storage (written by the app as uid 10001). The backup login reads it
# through its group; setgid makes new folders and files inherit that group automatically.
chown -R 10001:"$USER_NAME" "$ROOT_DIR/files"
find "$ROOT_DIR/files" -type d -exec chmod 2750 {} +
find "$ROOT_DIR/files" -type f -exec chmod g+r,o-rwx {} +
# Existing database dumps: readable by root and this login only (backup.sh does the same for new ones).
find "$ROOT_DIR/db" -type f -name "*.dump" -exec chgrp "$USER_NAME" {} + -exec chmod 640 {} +

# Key in a root-owned place (the user cannot change it).
mkdir -p /etc/ssh/trieagle-backup
printf '%s\n' "$KEY" > /etc/ssh/trieagle-backup/authorized_keys
chown -R root:root /etc/ssh/trieagle-backup && chmod 755 /etc/ssh/trieagle-backup && chmod 644 /etc/ssh/trieagle-backup/authorized_keys

CONF=/etc/ssh/sshd_config.d/trieagle-backup.conf
mkdir -p /etc/ssh/sshd_config.d
cat > "$CONF" <<CONF
# TRIEAGLE TIMES office backup login (read-only SFTP only)
Match User $USER_NAME
    AuthorizedKeysFile /etc/ssh/trieagle-backup/authorized_keys
    PasswordAuthentication no
    KbdInteractiveAuthentication no
    ChrootDirectory $ROOT_DIR
    ForceCommand internal-sftp -R
    AllowTcpForwarding no
    X11Forwarding no
    AllowAgentForwarding no
    PermitTTY no
CONF
grep -q '^Include /etc/ssh/sshd_config.d/\*.conf' /etc/ssh/sshd_config || sed -i '1i Include /etc/ssh/sshd_config.d/*.conf' /etc/ssh/sshd_config

sshd -t || { echo "SSH configuration test failed; nothing was reloaded. Remove $CONF and check /etc/ssh/sshd_config." >&2; exit 1; }
systemctl reload ssh 2>/dev/null || systemctl reload sshd
echo "✓ Login $USER_NAME ready (read-only): $ROOT_DIR/db (database dumps from backup.sh) and $ROOT_DIR/files (photos, videos, PDFs)."
echo "  Check that BACKUP_EXPORT_DIR=$ROOT_DIR/db and STORAGE_DIR=$ROOT_DIR/files in infrastructure/production/.env."
