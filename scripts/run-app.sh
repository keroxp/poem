#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/app-identity.sh

case "${1:-}" in
    "") action=activate ;;
    --restart) action=quit ;;
    *) printf 'Usage: %s [--restart]\n' "$0" >&2; exit 2 ;;
esac

result="$(swift scripts/RunningApp.swift "$action" "$bundle" "$bundle_id")"
if [[ "$result" == activated ]]; then
    printf '%s\n' "$bundle"
    exit 0
fi
scripts/build-app.sh
result="$(swift scripts/RunningApp.swift activate "$bundle" "$bundle_id")"
if [[ "$result" != activated ]]; then
    open -n "$bundle"
fi
