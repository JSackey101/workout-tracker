#!/usr/bin/env bash
# Builds a signed APK and publishes it as a GitHub release tagged v<package.json version>.
# Usage: npm run release            (bump "version" in package.json first)
set -euo pipefail
cd "$(dirname "$0")/.."
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"

V=$(node -p "require('./package.json').version")
[ -f android/keystore.properties ] || { echo "✗ android/keystore.properties missing (release signing key)"; exit 1; }
git diff --quiet && git diff --cached --quiet || { echo "✗ Commit your changes first"; exit 1; }
if gh release view "v$V" >/dev/null 2>&1; then echo "✗ v$V is already released. Bump version in package.json"; exit 1; fi

echo "→ Building v$V"
npm run sync --silent
(cd android && ./gradlew -q assembleRelease)
mkdir -p dist
cp android/app/build/outputs/apk/release/app-release.apk dist/workout-tracker.apk
"$(ls -d "$ANDROID_HOME"/build-tools/*/ | tail -1)apksigner" verify dist/workout-tracker.apk

echo "→ Publishing release v$V"
git push --quiet
gh release create "v$V" dist/workout-tracker.apk \
  --title "Workout Tracker v$V" \
  --notes "${RELEASE_NOTES:-Download **workout-tracker.apk** below on your Android phone and open it to install or update. Your data is kept when updating.}"
