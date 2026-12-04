#!/usr/bin/env sh
# Run ONCE on the hosting server (VPS) as root:
#   sudo sh vps-setup-backup-login.sh "ssh-ed25519 AAAA… office-backup"
#
# Creates the login "trieagle-backup" for the office backup computer. It can ONLY:
#   · read the nightly database dumps (SFTP, read-only, locked inside /srv/trieagle-backups), and
#   · open a tunnel to the storage server on 127.0.0.1:9000 (where it signs in as the READ-ONLY
#     storage user, so it can copy files but never change or delete them).
# No shell, no password login, no other ports. Safe to run again (it updates the key).
set -eu
KEY="${1:-}"
[ "$(id -u)" = 0 ] || { echo "Run as root (sudo)." >&2; exit 1; }
case "$KEY" in ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-*) ;; *) echo "Give the office computer's PUBLIC key (one line starting with ssh-ed25519)." >&2; exit 1 ;; esac

USER_NAME=trieagle-backup
ROOT_DIR=/srv/trieagle-backups
id "$USER_NAME" >/dev/null 2>&1 || useradd --system --no-create-home --home-dir "$ROOT_DIR" --shell /usr/sbin/nologin "$USER_NAME"

# The chroot must be owned by root and not writable by others; dumps live in db/.
mkdir -p "$ROOT_DIR/db"
chown root:root "$ROOT_DIR" && chmod 755 "$ROOT_DIR"
chown root:root "$ROOT_DIR/db" && chmod 755 "$ROOT_DIR/db"

# Key in a root-owned place (the user cannot change it).
mkdir -p /etc/ssh/trieagle-backup
printf '%s\n' "$KEY" > /etc/ssh/trieagle-backup/authorized_keys
chown -R root:root /etc/ssh/trieagle-backup && chmod 755 /etc/ssh/trieagle-backup && chmod 644 /etc/ssh/trieagle-backup/authorized_keys

CONF=/etc/ssh/sshd_config.d/trieagle-backup.conf
mkdir -p /etc/ssh/sshd_config.d
cat > "$CONF" <<CONF
# TRIEAGLE TIMES office backup login (read-only SFTP + tunnel to local storage only)
Match User $USER_NAME
    AuthorizedKeysFile /etc/ssh/trieagle-backup/authorized_keys
    PasswordAuthentication no
    KbdInteractiveAuthentication no
    ChrootDirectory $ROOT_DIR
    ForceCommand internal-sftp -R
    AllowTcpForwarding local
    PermitOpen 127.0.0.1:9000
    X11Forwarding no
    AllowAgentForwarding no
    PermitTTY no
CONF
grep -q '^Include /etc/ssh/sshd_config.d/\*.conf' /etc/ssh/sshd_config || sed -i '1i Include /etc/ssh/sshd_config.d/*.conf' /etc/ssh/sshd_config

sshd -t || { echo "SSH configuration test failed; nothing was reloaded. Remove $CONF and check /etc/ssh/sshd_config." >&2; exit 1; }
systemctl reload ssh 2>/dev/null || systemctl reload sshd
echo "✓ Login $USER_NAME ready (read-only). Dumps for the office are written to $ROOT_DIR/db by backup.sh."
echo "  Check that BACKUP_EXPORT_DIR=$ROOT_DIR/db and MINIO_BACKUP_USER/PASSWORD are set in infrastructure/production/.env,"
echo "  then run: docker compose up -d minio minio-init   (creates the read-only storage user)"
