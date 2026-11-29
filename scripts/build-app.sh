#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
source scripts/app-identity.sh

if [[ "${1:-}" == --electron ]]; then
    source scripts/electron-identity.sh
    npm --prefix desktop run --silent package -- "$app_name" "$bundle_id" "$worktree_id" "$branch" "$commit" "$dirty" "$icon_label"
    exit
fi

swift build "$@" >&2
bin_dir="$(swift build "$@" --show-bin-path)"
mkdir -p .build
staging="$(mktemp -d "$root/.build/app.XXXXXXXX")"
trap 'rm -rf -- "$staging"' EXIT
app="$staging/$app_name.app"
mkdir -p "$app/Contents/"{MacOS,Resources}
cp "$bin_dir/Narrative" "$app/Contents/MacOS/Narrative"

swift scripts/AppIcon.swift "$staging/Narrative.iconset" "$worktree_id" "$icon_label"
iconutil -c icns "$staging/Narrative.iconset" -o "$app/Contents/Resources/Narrative.icns"

plist="$app/Contents/Info.plist"
plutil -create xml1 "$plist"
plutil -insert CFBundleName -string "$app_name" "$plist"
plutil -insert CFBundleDisplayName -string "$app_name" "$plist"
plutil -insert CFBundleExecutable -string Narrative "$plist"
plutil -insert CFBundleIdentifier -string "$bundle_id" "$plist"
plutil -insert CFBundleIconFile -string Narrative.icns "$plist"
plutil -insert CFBundlePackageType -string APPL "$plist"
plutil -insert CFBundleVersion -string 1 "$plist"
plutil -insert CFBundleShortVersionString -string 0.1.0 "$plist"
plutil -insert LSMinimumSystemVersion -string 26.0 "$plist"
plutil -insert NarrativeBranch -string "$branch" "$plist"
plutil -insert NarrativeCommit -string "$commit" "$plist"
plutil -insert NarrativeDirty -bool "$dirty" "$plist"
if [[ -n "$worktree_id" ]]; then
    plutil -insert NarrativeWorktreeID -string "$worktree_id" "$plist"
fi

codesign --force --sign - "$app"
# Publish the fully built bundle only after signing succeeds.
if [[ -e "$bundle" ]]; then mv -- "$bundle" "$staging/previous.app"; fi
if ! mv -- "$app" "$bundle"; then
    if [[ -e "$staging/previous.app" ]]; then
        mv -- "$staging/previous.app" "$bundle" || {
            trap - EXIT
            printf 'Previous app bundle is at %s\n' "$staging/previous.app" >&2
        }
    fi
    exit 1
fi
printf '%s\n' "$bundle"
