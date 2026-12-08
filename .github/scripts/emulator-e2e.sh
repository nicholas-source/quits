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

# Let the freshly booted system go quiet before timing anything: first-boot dexopt and package
# scans otherwise land in the middle of the first wallet hand-off.
$ADB shell cmd package bg-dexopt-job >/dev/null 2>&1 || true
sleep 20

$ADB logcat -c
# screenrecord stops at 180 s per file, so record back-to-back segments until told to stop.
(
  i=0
  while [ ! -f "$OUT/.stop-rec" ]; do
    i=$((i+1))
    $ADB shell screenrecord --bit-rate 6000000 --time-limit 170 "/sdcard/e2e-$(printf %02d $i).mp4"
  done
) &
REC=$!

$ADB shell am start -n "$APP/.MainActivity"
sleep 10
$ADB exec-out screencap -p > "$OUT/01-launch.png"

bash app/e2e/fakewallet.sh 2>&1 | tee "$OUT/e2e.log"
STATUS=${PIPESTATUS[0]}

$ADB exec-out screencap -p > "$OUT/99-end.png"

# The till, with a price typed in, at night and by day. Keys are found by their accessibility label.
tapdesc() {
  $ADB shell uiautomator dump /sdcard/till-ui.xml >/dev/null 2>&1
  local b
  b=$($ADB shell cat /sdcard/till-ui.xml | tr "<" "\n" | grep -F "content-desc=\"$1\"" | grep -oE "bounds=\"\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]\"" | head -1 | grep -oE "[0-9]+")
  [ -n "$b" ] || { echo "till key not found: $1"; return 1; }
  set -- $b
  $ADB shell input tap $(( ($1 + $3) / 2 )) $(( ($2 + $4) / 2 ))
}
$ADB shell cmd uimode night yes >/dev/null 2>&1
$ADB shell am start -a android.intent.action.VIEW -d "quits://" "$APP" >/dev/null 2>&1
sleep 4
for k in 7 5 00; do tapdesc "$k"; sleep 0.4; done
sleep 1
$ADB exec-out screencap -p > "$OUT/10-till-night.png"
$ADB shell cmd uimode night no >/dev/null 2>&1
sleep 4
$ADB exec-out screencap -p > "$OUT/11-till-day.png"
touch "$OUT/.stop-rec"
$ADB shell pkill -INT screenrecord >/dev/null 2>&1 || true
wait "$REC" 2>/dev/null
rm -f "$OUT/.stop-rec"
for f in $($ADB shell ls /sdcard/ | tr -d '\r' | grep -E '^e2e-[0-9]+\.mp4$'); do
  $ADB pull "/sdcard/$f" "$OUT/$f" || true
done
$ADB logcat -d > "$OUT/logcat.txt" || true

exit "$STATUS"
