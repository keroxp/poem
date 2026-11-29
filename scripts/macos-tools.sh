#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
source=scripts/macos-tools.m
binary=.build/macos-tools
if [[ ! -x "$binary" || "$source" -nt "$binary" ]]; then
    mkdir -p .build
    temporary="$(mktemp .build/macos-tools.XXXXXXXX)"
    trap 'rm -f -- "$temporary"' EXIT
    xcrun clang -fobjc-arc -framework AppKit -o "$temporary" "$source"
    mv -f -- "$temporary" "$binary"
fi
exec "$binary" "$@"
