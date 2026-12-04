#!/usr/bin/env sh
# Run ONCE on the hosting server (VPS) as root:
#   sudo sh vps-setup-wireguard.sh "<office PC WireGuard PUBLIC key>"
#
# Creates a private, encrypted link (WireGuard, free and open source) between this server
# (10.88.0.1) and the office AI computer (10.88.0.2). The office PC connects OUT to this server,
# so nothing is opened on the office router. Only these two addresses use the link; the office's
# normal internet and this server's website traffic are unaffected. Safe to run again.
set -eu
PEER_KEY="${1:-}"
[ "$(id -u)" = 0 ] || { echo "Run as root (sudo)." >&2; exit 1; }
printf '%s' "$PEER_KEY" | grep -Eq '^[A-Za-z0-9+/]{42,43}=$' || { echo "Give the office PC's WireGuard PUBLIC key (44 characters ending in =)." >&2; exit 1; }

command -v wg >/dev/null || { apt-get update -qq && apt-get install -y -qq wireguard; }
umask 077
mkdir -p /etc/wireguard
[ -f /etc/wireguard/server.key ] || wg genkey > /etc/wireguard/server.key
wg pubkey < /etc/wireguard/server.key > /etc/wireguard/server.pub

cat > /etc/wireguard/wg0.conf <<CONF
# TRIEAGLE TIMES — private link to the office AI computer
[Interface]
Address = 10.88.0.1/24
ListenPort = 51820
PrivateKey = $(cat /etc/wireguard/server.key)

[Peer]
# Office AI computer
PublicKey = $PEER_KEY
AllowedIPs = 10.88.0.2/32
CONF

systemctl enable wg-quick@wg0 >/dev/null 2>&1
systemctl restart wg-quick@wg0
if command -v ufw >/dev/null && ufw status | grep -q 'Status: active'; then ufw allow 51820/udp >/dev/null && echo "  firewall: opened UDP 51820 for the link"; fi

echo "✓ Private link ready on this server (10.88.0.1, UDP port 51820)."
echo "  If your provider has its own firewall (e.g. Hostinger VPS → Firewall), allow UDP 51820 there too."
echo
echo "Server PUBLIC key for the office PC's WireGuard tunnel:"
cat /etc/wireguard/server.pub
