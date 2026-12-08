#!/usr/bin/env bash
# Runs inside reactivecircus/android-emulator-runner. Installs the release APK and Fake Wallet,
# records the screen, runs the app's end-to-end flows, and leaves the recording, screenshots and
# logcat in e2e-out/ for the workflow to upload.
set -uo pipefail

OUT="$PWD/e2e-out"
mkdir -p "$OUT"
ADB="${ANDROID_HOME}/platform-tools/adb"
export ADB

$ADB wait-for-device
$ADB install -r build/fakewallet-v1-debug.apk
$ADB install -r build/app-release.apk

APP=$(node -p "require('./app/app.json').expo.android.package")
export APP
echo "app package: $APP"

$ADB logcat -c
# screenrecord stops at 180 s; the flows finish well inside that.
$ADB shell screenrecord --bit-rate 6000000 --time-limit 180 /sdcard/e2e.mp4 &
REC=$!

$ADB shell am start -n "$APP/.MainActivity"
sleep 8
$ADB exec-out screencap -p > "$OUT/01-launch.png"

bash app/e2e/fakewallet.sh 2>&1 | tee "$OUT/e2e.log"
STATUS=${PIPESTATUS[0]}

$ADB exec-out screencap -p > "$OUT/99-end.png"
kill -INT "$REC" 2>/dev/null
sleep 4
$ADB pull /sdcard/e2e.mp4 "$OUT/e2e.mp4" || true
$ADB logcat -d > "$OUT/logcat.txt" || true

exit "$STATUS"
