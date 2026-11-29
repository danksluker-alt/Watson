#!/usr/bin/env bash
# Publishes the built DMG as a GitHub release of danksluker-alt/Watson, which Watson's update check reads
# (src/main/updates.ts). Run `npm run dist` first, bump "version" in package.json before that.
#   npm run release                 # tag v<version>, notes from the last commits
#   npm run release -- notes.md     # notes from a file
# Needs the GitHub CLI signed in (gh auth login). Nothing is uploaded until gh asks no more questions.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="$(node -p "require('./package.json').version")"
DMG="release/Watson-$VERSION-arm64.dmg"
REPO="danksluker-alt/Watson"
[ -f "$DMG" ] || { echo "No $DMG: run npm run dist first." >&2; exit 1; }
if [ "${1:-}" ]; then
  NOTES=(--notes-file "$1")
else
  NOTES=(--notes "$(git log -15 --pretty='- %s' --no-merges)")
fi
gh release create "v$VERSION" "$DMG" --repo "$REPO" --title "Watson $VERSION" "${NOTES[@]}"
