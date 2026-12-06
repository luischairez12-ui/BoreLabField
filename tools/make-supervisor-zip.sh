#!/bin/sh
# Builds a stand-alone BoreLabs Supervisor project (only the Supervisor, as the ':app' module) for
# building the APK on a phone build app or Android Studio from a zip. A zip of the whole repo would
# build the Field app instead, because ':app' there is BoreLab Field.
# Usage: sh tools/make-supervisor-zip.sh <output.zip>
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
TMP=$(mktemp -d)
P="$TMP/BoreLabsSupervisor"
mkdir -p "$P/app" "$P/.github/workflows"
cp -r "$ROOT/supervisor/src" "$P/app/src"
cp -r "$ROOT/supervisor/web" "$P/web"
cp "$ROOT/supervisor/README.md" "$P/README.md"
cp "$ROOT/gradle.properties" "$ROOT/.gitignore" "$P/"
sed 's#from("$projectDir/web")#from("$rootDir/web")#' "$ROOT/supervisor/build.gradle" > "$P/app/build.gradle"
cp "$ROOT/build.gradle" "$P/build.gradle"
sed -e "s/rootProject.name = 'BoreLabField'/rootProject.name = 'BoreLabsSupervisor'/" -e "/include ':supervisor'/d" "$ROOT/settings.gradle" > "$P/settings.gradle"
VER=$(sed -n "s/.*versionName '\(.*\)'.*/\1/p" "$ROOT/supervisor/build.gradle")
cat > "$P/.github/workflows/build-apk.yml" <<YML
name: Build BoreLabs Supervisor Android APK
on:
  push:
  workflow_dispatch:
jobs:
  debug-apk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with: { distribution: temurin, java-version: '17' }
      - uses: android-actions/setup-android@v4
        with: { packages: 'platform-tools' }
      - run: sdkmanager "platforms;android-35" "build-tools;35.0.0"
      - uses: gradle/actions/setup-gradle@v4
        with: { gradle-version: '8.9' }
      - run: gradle --no-daemon :app:assembleDebug --stacktrace
      - uses: actions/upload-artifact@v4
        with: { name: BoreLabs-Supervisor-v$VER-Debug-APK, path: app/build/outputs/apk/debug/app-debug.apk }
YML
rm -f "$OUT"
(cd "$P" && zip -qr "$OUT" . -x '*/build/*')
rm -rf "$TMP"
echo "$OUT"
