#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
swift build "$@"
bin_dir="$(swift build "$@" --show-bin-path)"
bundle=".build/Narrative.app"
mkdir -p "$bundle/Contents/MacOS"
cp "$bin_dir/Narrative" "$bundle/Contents/MacOS/Narrative.new"
mv -f "$bundle/Contents/MacOS/Narrative.new" "$bundle/Contents/MacOS/Narrative"
cat > "$bundle/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleName</key><string>Narrative</string>
    <key>CFBundleExecutable</key><string>Narrative</string>
    <key>CFBundleIdentifier</key><string>local.narrative.prototype</string>
    <key>CFBundlePackageType</key><string>APPL</string>
    <key>CFBundleVersion</key><string>1</string>
    <key>CFBundleShortVersionString</key><string>0.1.0</string>
    <key>LSMinimumSystemVersion</key><string>14.0</string>
</dict>
</plist>
PLIST
codesign --force --sign - "$bundle"
printf '%s\n' "$PWD/$bundle"
