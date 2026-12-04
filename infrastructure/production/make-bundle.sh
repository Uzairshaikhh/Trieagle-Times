#!/usr/bin/env sh
# Packs the project into one file for upload to the server (no node_modules, builds, local data or secrets).
# The file list comes from git (tracked files + new files that are not ignored), so source code is never
# dropped by a loose name pattern; then sample data, tests, secrets and keys are removed from that list.
set -eu
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:-$HOME/Desktop/trieagle-times-deploy.tar.gz}"
cd "$ROOT"
command -v git >/dev/null && git rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "Run this inside the project's git checkout." >&2; exit 1; }
LIST="$(mktemp)"
trap 'rm -f "$LIST"' EXIT
git ls-files -z --cached --others --exclude-standard \
  | tr '\0' '\n' \
  | grep -vE '^(tests/|samples/|reference-designs/|\.local-demo/|storage/|infrastructure/production/backups/)' \
  | grep -vE '(^|/)\.env$|(^|/)infrastructure/office-backup/office-backup\.conf$|trieagle-backup-key|\.pem$|\.key$|(^|/)\.DS_Store$' \
  | while IFS= read -r f; do [ -f "$f" ] && printf '%s\n' "$f"; done > "$LIST"
COPYFILE_DISABLE=1 tar -czf "$OUT" -T "$LIST"
echo "Bundle: $OUT ($(wc -l < "$LIST" | tr -d ' ') files, $(du -h "$OUT" | cut -f1))"
