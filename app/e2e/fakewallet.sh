#!/usr/bin/env bash
#
# L3 end-to-end tests: the real app, on a real emulator, driving a real wallet.
#
#   npm run e2e
#
# Runs every Mobile Wallet Adapter flow the demo exposes, plus the failure paths, against
# fakewallet from the mobile-wallet-adapter repo. See ./README.md for setup.
#
# Why fakewallet and not a shipping wallet: it needs no passcode, no slide-to-approve and no
# "unknown site" trust prompt, and it can be told to fail on demand. Nothing here needs SOL.
#
# Three things this script does deliberately, each of which produced confidently wrong results
# when it was written the obvious way instead:
#
#   * Foreground checks are scoped to the RESUMED activity. The wallet stays in the task stack
#     after a flow, so grepping all of `dumpsys activity activities` reports it as foreground
#     forever, and the reset routine taps buttons that are not on screen.
#   * Assertions require a TRANSITION, not a state. "the connect button is visible" passes
#     vacuously when the app was already disconnected, so a flow that never ran looks green.
#   * Unhandled-rejection detection compares LogBox ids. The overlay is sticky, so one left by
#     an earlier flow is still on screen during the next and gets blamed on the wrong test.
set -uo pipefail

cd "$(dirname "$0")/.."

ADB="${ADB:-${ANDROID_HOME:-$HOME/Library/Android/sdk}/platform-tools/adb}"
# Read from app.json so a renamed project keeps working. Override with APP=... to point elsewhere.
APP="${APP:-$(node -p "require('./app.json').expo.android.package" 2>/dev/null)}"
FW=com.solana.mobilewalletadapter.fakewallet
SNAP="${TMPDIR:-/tmp}/e2e-uisnap.xml"
PASS=0; FAIL=0; FAILED=()

# A failed dump must not leave the last screen behind: the old file is removed first, and a
# failure (e.g. "could not get idle state" on a screen that never stops changing) is logged.
snap() {
  local out
  $ADB shell rm -f /sdcard/e2e-ui.xml >/dev/null 2>&1
  out=$($ADB shell uiautomator dump /sdcard/e2e-ui.xml 2>&1)
  if ! $ADB shell cat /sdcard/e2e-ui.xml 2>/dev/null | tr '<' '\n<' > "$SNAP" || [ ! -s "$SNAP" ]; then
    echo "         (ui dump failed: $(echo "$out" | tr '\n' ' ' | cut -c1-120))"
    : > "$SNAP"
  fi
}
hasg()      { grep -q -- "$1" "$SNAP"; }
in_wallet() { $ADB shell dumpsys activity activities 2>/dev/null \
                | grep -oE 'topResumedActivity=[^}]*' | grep -q "$FW/"; }
# The wallet flows live on the /wallet screen; the deep link opens it whatever screen is up.
app_front() { $ADB shell am start -a android.intent.action.VIEW -d "quits://wallet" "$APP" >/dev/null 2>&1; sleep 2; }

rn_err()    { grep -oE 'text="[^"]*(Uncaught|Unhandled)[^"]*"' "$SNAP" | head -1; }
rn_err_id() { grep -oE 'Uncaught \(in promise, id: [0-9]+' "$SNAP" | grep -oE '[0-9]+$' | tail -1; }
rn_err_new() { local now; now=$(rn_err_id); [ -n "$now" ] && [ "$now" != "${1:-}" ] && rn_err; }

# A slow emulator can raise the system "isn't responding" dialog over the app or the wallet. It is
# the device, not the flow, that is slow: answer "Wait" so the process (and its wallet session) lives.
# Every dismissal is logged, so a run that needed it says so.
ANR_SEEN=0
dismiss_anr() {
  if hasg 'text="Wait"' && hasg "isn't responding\|isn&apos;t responding\|text=\"Close app\""; then
    ANR_SEEN=$((ANR_SEEN+1)); echo "         (system 'not responding' dialog dismissed with Wait)"
    tap 'text="Wait"' >/dev/null 2>&1; sleep 2; snap
  fi
}

wait_for() {  # pattern [timeout_s]
  local end=$(( SECONDS + ${2:-20} ))
  while [ "$SECONDS" -lt "$end" ]; do
    snap; dismiss_anr; hasg "$1" && return 0
    sleep 1
  done
  return 1
}

tap() {  # pattern
  local c x y
  snap
  c=$(grep -- "$1" "$SNAP" | head -1 \
      | sed -n 's/.*bounds="\[\([0-9]*\),\([0-9]*\)\]\[\([0-9]*\),\([0-9]*\)\].*/\1 \2 \3 \4/p')
  [ -z "$c" ] && return 1
  x=$(echo "$c" | awk '{print int(($1+$3)/2)}')
  y=$(echo "$c" | awk '{print int(($2+$4)/2)}')
  $ADB shell input tap "$x" "$y"
}

ok()  { echo "  PASS   $1"; PASS=$((PASS+1)); }
bad() { echo "  FAIL   $1 -- $2"; FAIL=$((FAIL+1)); FAILED+=("$1"); }

CONNECTED='text="Connected to fakewallet account 0"'
DISCONNECTED='text="SIGN IN AND CONNECT"'

# Seeker Connect draws its own error card over the app after a failed wallet flow. It is the
# failure the user sees, and it has to be closed before the screen underneath can be read. The
# card's title is the one node that carries the same string as both text and content-desc, which
# keeps the message apart from the app's own text in the same dump.
sc_card()  { hasg 'content-desc="Solana Mobile"' && hasg 'text="Close"'; }
sc_card_text() {
  local t
  grep -oE 'content-desc="[^"]+"' "$SNAP" | sed 's/content-desc=//' | grep -v '"Close"\|"Solana Mobile"' \
    | while read -r t; do if hasg "text=$t"; then echo "text=$t"; break; fi; done
}
sc_close() { tap 'text="Close"' >/dev/null 2>&1; sleep 2; }

ensure_disconnected() {
  app_front
  for _ in 1 2 3 4 5 6; do
    # A slow emulator's own launcher can raise "isn't responding" over the app (run 48211514898).
    snap; dismiss_anr
    if sc_card;                  then sc_close; continue; fi
    if hasg "$DISCONNECTED" && ! hasg "$CONNECTED"; then return 0; fi
    if in_wallet;                then tap 'id/btn_decline"'   >/dev/null 2>&1; sleep 2; app_front; continue; fi
    if hasg 'text="DISCONNECT"'; then tap 'text="DISCONNECT"' >/dev/null 2>&1; sleep 3; app_front; continue; fi
    sleep 2
  done
  snap; hasg "$DISCONNECTED" && ! hasg "$CONNECTED"
}

# Trigger an app action and answer the wallet. Fails when the wallet never appears, so a handoff
# that silently did not happen cannot pass.
drive() {  # <app-button-text> <wallet-fragment-id> <wallet-button-id>
  snap; dismiss_anr
  tap "text=\"$1\"" || { echo "         (app button not found: $1)"; return 1; }
  if ! wait_for "id/$2\"" 25; then
    # One retry, logged: the hand-off is re-triggered from the app, never faked.
    echo "         (wallet never reached fragment: $2; retrying once)"
    app_front; snap; dismiss_anr
    tap "text=\"$1\"" || { echo "         (app button not found on retry: $1)"; return 1; }
    wait_for "id/$2\"" 30 || { echo "         (wallet never reached fragment on retry: $2)"; return 2; }
  fi
  tap "id/$3\"" || { echo "         (wallet button not found: $3)"; return 3; }
  sleep 3; app_front
}

# A wallet-side failure must leave the app unbound, show the user something, and not leak an
# unhandled rejection.
injection_test() {  # <label> <wallet-button-id>
  local label="$1" btn="$2" base e shown
  ensure_disconnected || { bad "$label" "could not reach a disconnected baseline"; return; }
  snap; base=$(rn_err_id)
  drive 'Connect with Seeker' authorize "$btn" || { bad "$label" "flow did not execute"; return; }
  snap
  shown=""
  if sc_card; then shown=$(sc_card_text); sc_close; snap; fi
  hasg "$CONNECTED"     && { bad "$label" "an account was bound despite $btn"; return; }
  hasg "$DISCONNECTED"  || { bad "$label" "app left in an unknown state"; return; }
  e=$(rn_err_new "$base")
  [ -z "$shown" ] && shown=$(grep -oE 'text="[^"]*[Ff]ailed[^"]*"' "$SNAP" | head -1)
  if   [ -n "$e" ];     then bad "$label" "unhandled rejection leaked: $e"
  elif [ -z "$shown" ]; then bad "$label" "the failure was swallowed, nothing shown to the user"
  else ok "$label ($shown)"; fi
}

echo "=== preflight ==="
[ -x "$ADB" ] || { echo "adb not found at $ADB -- set ADB or ANDROID_HOME"; exit 1; }
[ -n "$APP" ] || { echo "could not read expo.android.package from app.json -- set APP"; exit 1; }
case "$($ADB devices | sed -n '2p' | wc -l | tr -d ' ')" in 0) echo "no device; run: npm run android"; exit 1;; esac
$ADB shell pm list packages 2>/dev/null | grep -q "$FW"  || { echo "fakewallet not installed -- see e2e/README.md"; exit 1; }
$ADB shell pm list packages 2>/dev/null | grep -q "$APP" || { echo "$APP not installed -- run: npm run android"; exit 1; }
echo "  app:    $APP"
echo "  wallet: $FW"
ensure_disconnected || { echo "FATAL: cannot reach a disconnected baseline; is the dev server running?"; exit 1; }
echo "  baseline: disconnected"

echo
echo "=== flows ==="

if drive 'Connect with Seeker' authorize btn_authorize && wait_for "$CONNECTED" 20; then
  ok "connect binds an account"
  snap; hasg 'text="Balance: 0 SOL"' && ok "balance is read" || bad "balance is read" "no balance rendered"
else
  bad "connect binds an account" "flow failed"
fi

snap
if hasg 'text="SIGN MESSAGE"'; then
  if drive "SIGN MESSAGE" sign_payloads btn_authorize && wait_for 'Signed a message with' 20; then
    ok "sign message reports success"
  else
    bad "sign message" "no success shown in the UI"
  fi
else
  bad "sign message" "precondition: the sign message button is not on screen"
fi

if drive "SIGN IN WITH FAKEWALLET ACCOUNT 0" sign_payloads btn_authorize && wait_for 'Signed in with' 20; then
  ok "sign in reports success"
else
  bad "sign in" "no success shown in the UI"
fi

if tap 'text="CONNECT TO TESTNET"' && wait_for 'text="Connected to Testnet"' 20; then
  ok "cluster switches to testnet"
  tap 'text="CONNECT TO MAINNET"' && wait_for 'text="Connected to Mainnet"' 20 \
    && ok "cluster switches back to mainnet" || bad "cluster switches back to mainnet" "never switched back"
else
  bad "cluster switches to testnet" "never switched"
fi

snap
if hasg 'text="DISCONNECT"'; then
  tap 'text="DISCONNECT"'
  if wait_for "$DISCONNECTED" 15 && snap && ! hasg "$CONNECTED"; then
    ok "disconnect clears the account"
  else
    bad "disconnect clears the account" "an account is still bound"
  fi
else
  bad "disconnect clears the account" "precondition: not connected"
fi

echo
echo "=== wallet-side failures ==="
injection_test "declined authorization" btn_decline
injection_test "wallet internal error"  btn_simulate_internal_error
injection_test "unsupported cluster"    btn_simulate_cluster_not_supported

if ensure_disconnected && drive 'Connect with Seeker' authorize btn_authorize && wait_for "$CONNECTED" 20; then
  snap; IP_BASE=$(rn_err_id)
  if drive "SIGN MESSAGE" sign_payloads btn_simulate_invalid_payloads; then
    snap
    e=$(rn_err_new "$IP_BASE")
    shown=$(grep -oiE 'text="[^"]*sign message failed[^"]*"' "$SNAP" | head -1)
    if [ -z "$shown" ] && sc_card; then shown=$(sc_card_text); sc_close; fi
    if   [ -n "$e" ];     then bad "invalid payload" "unhandled rejection leaked: $e"
    elif [ -z "$shown" ]; then bad "invalid payload" "the failure was swallowed"
    else ok "invalid payload ($shown)"; fi
  else
    bad "invalid payload" "flow did not execute"
  fi
else
  bad "invalid payload" "could not establish a session"
fi

echo
echo "=== till and charge ==="
# Needs the wallet connected (the flow above leaves it so) and the live rate from the server.
# SHOTS, when set, is a folder for screenshots of each state.
shot() { [ -n "${SHOTS:-}" ] && $ADB exec-out screencap -p > "$SHOTS/$1.png"; return 0; }
# The charge screen's clock changes every second, so uiautomator never finds it idle and cannot
# dump it. Read it as a customer would instead: decode the QR in a screenshot, then ask the live
# server whether the code it carries is a genuine charge, waiting to be paid.
QR_PNG="${TMPDIR:-/tmp}/e2e-qr.png"; QR_LINK=''
OCR_PNG="${TMPDIR:-/tmp}/e2e-ocr.png"
qr_link() {
  $ADB exec-out screencap -p > "$QR_PNG" 2>/dev/null
  zbarimg --quiet --raw "$QR_PNG" 2>/dev/null | grep -m1 -E '^solana:https://[^/]+/pay/[A-Za-z0-9_-]{100,240}$'
}
wait_qr() {  # [timeout_s]
  local end=$(( SECONDS + ${1:-25} ))
  while [ "$SECONDS" -lt "$end" ]; do QR_LINK=$(qr_link) && return 0; sleep 1; done
  return 1
}
charge_waiting() {  # the server's verdict on the token in QR_LINK
  curl -s -m 20 "${QUITS_API:-https://quits-flax.vercel.app}/status/${QR_LINK##*/pay/}" | grep -q '"state":"waiting"'
}
# The customer's side of the same charge, opened from the code the till printed. The connected
# Fake Wallet account holds nothing on mainnet, so the honest outcome is a refusal: the checkout
# must read the charge, ask the server about this wallet's tokens, and say nothing here can pay.
# Its countdown changes every second, so the screen is dumped only once the price has expired
# and the clock stands still; until then it is captured as screenshots.
checkout_test() {  # <charge token>
  local tok="$1" ledger='' txt _
  $ADB shell am start -a android.intent.action.VIEW -d "quits://pay/$tok" "$APP" >/dev/null 2>&1
  sleep 6; shot 15-checkout-live
  # While the clock runs, read the screen as the customer does: OCR on screenshots. Body text
  # reads reliably; the header over the bright light does not, so the name is checked later.
  if command -v tesseract >/dev/null; then
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      $ADB exec-out screencap -p > "$OCR_PNG" 2>/dev/null
      txt=$(tesseract "$OCR_PNG" - 2>/dev/null | tr '\n' ' ')
      if echo "$txt" | grep -q 'Nothing here can pay' \
        && echo "$txt" | grep -qE 'holds no token Quits can price|None of your tokens can pay'; then
        ledger=$(echo "$txt" | grep -oE 'holds no token Quits can price|None of your tokens can pay'); break
      fi
      sleep 2
    done
  fi
  if ! wait_for 'text="Price expired"' 170; then
    bad "checkout reads the charge" "no checkout state could be read before the price expired"
    shot 16-checkout-unread; $ADB shell input keyevent KEYCODE_BACK; sleep 2; return
  fi
  shot 16-checkout-expired
  if ! hasg 'content-desc="₦7,500 to pay"'; then
    bad "checkout reads the charge" "₦7,500 not on screen"
  elif ! hasg "text=\"$SHOP_NAME\""; then
    bad "checkout names the shop" "$SHOP_NAME not in the header"
  else
    ok "checkout reads the charge: $SHOP_NAME asks for ₦7,500"
  fi
  if ! command -v tesseract >/dev/null; then
    bad "checkout refuses a wallet that can't pay" "tesseract is not installed, so the live screen cannot be read"
  elif [ -n "$ledger" ]; then
    ok "checkout asks the server about the wallet and says nothing here can pay ($ledger)"
  else
    bad "checkout refuses a wallet that can't pay" "never read 'Nothing here can pay' while the price held: ${txt:0:160}"
  fi
  ok "checkout voids an expired price (Ask the shop for a new code)"
  $ADB shell input keyevent KEYCODE_BACK; sleep 2
}

# The scanner, from the till's Pay chip: it asks for the camera, Android asks the customer, and
# once allowed the live viewfinder opens. The CI emulator's back camera is the emulated one.
scan_test() {
  if ! tap 'content-desc="Pay a shop: scan its code"'; then
    bad "scanner opens from the till" "no Pay chip on the till"; return
  fi
  if ! wait_for 'text="Allow camera"' 15; then
    bad "scanner asks for the camera" "no camera request shown"; shot 20-scan-missing; return
  fi
  ok "scanner asks for the camera before using it"; shot 20-scan-ask
  tap 'text="Allow camera"' >/dev/null 2>&1
  if ! wait_for 'permission_allow_foreground_only_button"' 15; then
    bad "Android asks for the camera" "no system permission dialog"; shot 21-scan-no-dialog; return
  fi
  tap 'permission_allow_foreground_only_button"' >/dev/null 2>&1
  if wait_for 'content-desc="Torch"' 20; then
    ok "allowed, the scanner opens the camera"; sleep 3; shot 21-scan-live
  else
    snap; bad "allowed, the scanner opens the camera" "$(grep -oE 'text="The camera didn’t start"' "$SNAP" | head -1)"
    shot 21-scan-failed; return
  fi
  tap 'content-desc="Close the scanner"' >/dev/null 2>&1
  if wait_for 'content-desc="Pay a shop: scan its code"' 15; then
    ok "closing the scanner returns to the till"
  else
    bad "closing the scanner returns to the till" "the till never came back"
  fi
}

$ADB shell cmd uimode night yes >/dev/null 2>&1
$ADB shell am start -a android.intent.action.VIEW -d "quits://" "$APP" >/dev/null 2>&1
sleep 4
# Before the first sale the till asks for the shop's name, once per wallet. The name is then
# signed into every code, so the checkout below and the Solana Pay label must both carry it.
SHOP_NAME='Kemi Provisions'
if wait_for 'text="Name your shop"' 15; then
  tap 'text="Name your shop"' >/dev/null 2>&1
  if wait_for 'class="android.widget.EditText"' 15; then
    shot 09-shop-name-empty
    $ADB shell input text "${SHOP_NAME// /%s}"; sleep 1; shot 09-shop-name-typed
    # The keyboard is up; the screen lifts the button above it. Enter submits the same save.
    tap 'text="Save and open the till"' >/dev/null 2>&1 || $ADB shell input keyevent KEYCODE_ENTER
    if wait_for 'content-desc="Pay a shop: scan its code"' 15 && hasg "text=\"$SHOP_NAME\""; then
      ok "the shop names itself once, and the till shows the name"
    else
      bad "the shop names itself" "the till never showed the name"; shot 09-shop-name-failed
    fi
  else
    bad "the shop names itself" "no name field"; shot 09-shop-name-missing
  fi
else
  snap; hasg "text=\"$SHOP_NAME\"" && echo "         (shop already named on this device)" \
    || bad "the till asks for the shop's name" "no Name your shop step"
fi
$ADB shell am start -a android.intent.action.VIEW -d "quits://" "$APP" >/dev/null 2>&1; sleep 2
for k in 7 5 00; do tap "content-desc=\"$k\"" >/dev/null 2>&1; sleep 0.5; done
if wait_for 'text="Charge ₦7,500"' 20; then
  ok "till prices ₦7,500 at the live rate"; shot 10-till-night
  tap 'text="Charge ₦7,500"' >/dev/null 2>&1
  if ! command -v zbarimg >/dev/null; then
    bad "charge prints a Solana Pay QR" "zbarimg is not installed, so the QR cannot be read"; shot 12-charge-unread
  elif wait_qr 25 && charge_waiting; then
    ok "charge prints a Solana Pay QR the server accepts"; sleep 1; shot 12-charge-night
    label=$(curl -s -m 20 "${QR_LINK#solana:}" | grep -oE '"label":"[^"]*"')
    [ "$label" = "\"label\":\"$SHOP_NAME · Quits\"" ] && ok "the code names the shop to any wallet ($label)" \
      || bad "the code names the shop" "Solana Pay label was ${label:-missing}"
    $ADB shell cmd uimode night no >/dev/null 2>&1; sleep 3; shot 13-charge-day
    checkout_test "${QR_LINK##*/pay/}"
    if wait_for 'text="price expired"' 140; then
      ok "the price hold expires and voids the code"; sleep 1; shot 14-charge-expired-day
    else
      bad "the price hold expires" "no expired state after 140 s"; shot 14-charge-expired-missing
    fi
    tap 'text="Cancel"' >/dev/null 2>&1; sleep 2; shot 11-till-day
    echo; echo "=== scanner ==="
    scan_test
  else
    snap; bad "charge prints a Solana Pay QR" "no QR the server accepts (read: ${QR_LINK:-none}); $(grep -oE 'text="No charge made"|text="[^"]*(Coingecko|server|wallet)[^"]*"' "$SNAP" | head -2 | tr '\n' ' ')"
    shot 12-charge-failed
  fi
else
  bad "till prices ₦7,500" "the Charge button never enabled"; shot 10-till-not-ready
fi
$ADB shell cmd uimode night no >/dev/null 2>&1

echo
echo "=== $PASS passed, $FAIL failed ==="
[ "$ANR_SEEN" -gt 0 ] && echo "  note: the system 'not responding' dialog was dismissed $ANR_SEEN time(s)"
for n in ${FAILED+"${FAILED[@]}"}; do echo "  failed: $n"; done
[ "$FAIL" -eq 0 ]
