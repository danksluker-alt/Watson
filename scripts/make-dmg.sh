#!/usr/bin/env bash
# Packs the signed release/mac-arm64/Watson.app into release/Watson-<version>-arm64.dmg (Watson plus an
# Applications shortcut to drag it onto), then checks the copy inside: signature valid, helper inside,
# and no Kokoro voice model (that downloads on first launch).
set -euo pipefail
cd "$(dirname "$0")/.."
APP="release/mac-arm64/Watson.app"
[[ -d "$APP" ]] || { echo "No $APP — run npm run dist first." >&2; exit 1; }
codesign --verify --deep --strict "$APP"
VERSION="$(node -p "require('./package.json').version")"
DMG="release/Watson-$VERSION-arm64.dmg"
rm -f "$DMG"
npx electron-builder --mac dmg --arm64 --prepackaged "$APP" --publish never
[[ -f "$DMG" ]] || { echo "electron-builder did not write $DMG" >&2; exit 1; }

# Check what's inside, read-only.
MNT="$(mktemp -d /tmp/watson-dmg.XXXXXX)"
hdiutil attach "$DMG" -nobrowse -readonly -mountpoint "$MNT" -quiet
trap 'hdiutil detach "$MNT" -quiet || true; rmdir "$MNT" 2>/dev/null || true' EXIT
[[ -d "$MNT/Watson.app" ]] || { echo "Watson.app is missing from the disk image" >&2; exit 1; }
[[ -L "$MNT/Applications" ]] || { echo "The Applications shortcut is missing from the disk image" >&2; exit 1; }
codesign --verify --deep --strict "$MNT/Watson.app"
[[ -x "$MNT/Watson.app/Contents/Resources/watson-helper" ]] || { echo "The helper is missing" >&2; exit 1; }
if find "$MNT/Watson.app" \( -iname '*kokoro*' -o -iname '*.onnx' -o -iname 'voices*.bin' \) | grep -q .; then
  echo "The Kokoro voice model is bundled; it should download on first launch" >&2
  exit 1
fi
echo "Signed by: $(codesign -dvv "$MNT/Watson.app" 2>&1 | sed -n 's/^Authority=//p' | head -1 || true)"
echo "Built $DMG ($(du -h "$DMG" | cut -f1)): signature valid, helper inside, no voice model."
