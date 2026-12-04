#!/usr/bin/env sh
# Packs the project into one file for upload to the server (no node_modules, builds, local data or secrets).
set -eu
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:-$HOME/Desktop/trieagle-times-deploy.tar.gz}"
cd "$ROOT"
COPYFILE_DISABLE=1 tar -czf "$OUT" \
  --exclude='./node_modules' --exclude='*/node_modules' --exclude='*/.next' --exclude='*/dist' --exclude='*/.turbo' \
  --exclude='./.turbo' --exclude='./.local-demo' --exclude='./storage' --exclude='./.git' --exclude='./.env' \
  --exclude='./infrastructure/production/.env' --exclude='./infrastructure/production/backups' --exclude='*/public/brand' \
  --exclude='.DS_Store' --exclude='*.tsbuildinfo' --exclude='./tests' \
  --exclude='./infrastructure/office-backup/office-backup.conf' --exclude='*trieagle-backup-key*' --exclude='./samples' --exclude='./reference-designs' .
echo "Bundle: $OUT ($(du -h "$OUT" | cut -f1))"
