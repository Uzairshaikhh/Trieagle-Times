#!/usr/bin/env sh
# Fills empty secret values in ./.env with fresh random ones. Never overwrites a value already set.
set -eu
cd "$(dirname "$0")"
[ -f .env ] || cp .env.production.example .env
rand() { openssl rand -hex "$1"; }
fill() {
  key="$1"; value="$2"
  if grep -q "^$key=$" .env; then
    sed -i.bak "s|^$key=$|$key=$value|" .env && rm -f .env.bak
    echo "  set $key"
  elif ! grep -q "^$key=" .env; then
    printf '%s=%s\n' "$key" "$value" >> .env   # new setting added by an update
    echo "  added $key"
  fi
}
fill POSTGRES_PASSWORD "$(rand 24)"
fill REDIS_PASSWORD "$(rand 24)"
fill JWT_ACCESS_SECRET "$(rand 48)"
fill JWT_MFA_CHALLENGE_SECRET "$(rand 48)"
fill FIELD_ENCRYPTION_KEY "$(openssl rand -base64 32)"
fill INTERNAL_SSR_TOKEN "$(rand 32)"
fill SEED_SUPERADMIN_PASSWORD "$(openssl rand -base64 18 | tr -d '/+=')-Tt1"
chmod 600 .env
echo "Done. Edit the domains and emails in $(pwd)/.env, then: docker compose up -d --build"
grep '^SEED_SUPERADMIN_PASSWORD=' .env | sed 's/^/First Super Admin password → /'
