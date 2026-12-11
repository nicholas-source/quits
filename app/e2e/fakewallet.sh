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
    ANR_SEEN=$((ANR_SEEN+1))
    # The home screen (Quickstep) is never part of a flow: the app is opened by deep link. Waiting
    # on it brings the dialog back over every screen (runs 48280419451, 48292665710), so it is
    # closed, and Android restarts it. Anything else (the app, the wallet) is waited on.
    if hasg 'Quickstep\|Launcher3\|Pixel Launcher'; then
      echo "         (system 'not responding' dialog for the home screen: closed it)"
      tap 'text="Close app"' >/dev/null 2>&1
    else
      echo "         (system 'not responding' dialog dismissed with Wait)"
      tap 'text="Wait"' >/dev/null 2>&1
    fi
    sleep 2; snap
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
  # Right after the hand-back the window can be mid-transition ("null root node"): read until the
  # screen settles on the card, the connect button or an account, rather than trust one dump.
  wait_for 'content-desc="Solana Mobile"\|text="SIGN IN AND CONNECT"\|Connected to fakewallet' 15 || snap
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
# DENSITY=480 turns the Pixel 6's 1080 px into a 360 dp wide screen: the narrow phone every
# screen is designed for first. The default (420) is 411 dp.
if [ -n "${DENSITY:-}" ]; then $ADB shell wm density "$DENSITY"; echo "  density: $DENSITY"; sleep 2; fi
ensure_disconnected || { echo "FATAL: cannot reach a disconnected baseline; is the dev server running?"; exit 1; }
echo "  baseline: disconnected"


# Shared by the checkout, signing and real-sale sections.
shot() { [ -n "${SHOTS:-}" ] && $ADB exec-out screencap -p > "$SHOTS/$1.png"; return 0; }
OCR_PNG="${TMPDIR:-/tmp}/e2e-ocr.png"
SHOP_NAME='Kemi Provisions'
SIGN_SHOP=GFEZt3NYDiG2yYq7LC5aprtr2TbswEqadLwZ3HsWs5ty   # another wallet: the customer never pays itself
ocr_text() {
  $ADB exec-out screencap -p > "$OCR_PNG" 2>/dev/null
  tesseract "$OCR_PNG" - 2>/dev/null | tr '\n' ' '
}
# Seeker Connect shows its own result card over the app, a moment after the wallet hands back.
# Whenever one is up while the screen is watched, its words are kept and it is closed.
CARD_RE='Request declined|in your Seeker Wallet|Something went wrong'
CARD_SEEN=''
wait_ocr() {  # <extended regex> [timeout_s]: the checkout's clock ticks, so it is read by OCR
  local end=$(( SECONDS + ${2:-30} ))
  while [ "$SECONDS" -lt "$end" ]; do
    OCR_SEEN=$(ocr_text)
    if echo "$OCR_SEEN" | grep -qE "$CARD_RE"; then
      CARD_SEEN=$(echo "$OCR_SEEN" | grep -oE "$CARD_RE" | head -1)
      echo "         (Seeker Connect card: $CARD_SEEN; closed)"
      # At 360 dp OCR can read the card's text but miss its Close button; Back closes it too.
      tap_button '^Close$' >/dev/null 2>&1 || $ADB shell input keyevent KEYCODE_BACK
      sleep 2; continue
    fi
    echo "$OCR_SEEN" | grep -qE "$1" && return 0
    sleep 2
  done
  return 1
}
tap_button() {  # taps the screen's primary button, found by the first word of its label (the lowest match)
  local c
  $ADB exec-out screencap -p > "$OCR_PNG" 2>/dev/null
  c=$(tesseract "$OCR_PNG" - tsv 2>/dev/null | awk -F'\t' -v re="$1" 'NR>1 && $12 ~ re {print $7, $8, $9, $10}' | tail -1)
  [ -z "$c" ] && return 1
  set -- $c
  $ADB shell input tap $(( $1 + $3 / 2 )) $(( $2 + $4 / 2 ))
}
close_wallet_dialog() {  # a Seeker Connect card left over from the last round would cover the next checkout
  if ocr_text | grep -qE "$CARD_RE|Connection lost"; then
    tap_button '^Close$' >/dev/null 2>&1 || $ADB shell input keyevent KEYCODE_BACK
    sleep 1
  fi
}

new_checkout() {  # a fresh ₦100 charge from the live server, opened in the checkout
  close_wallet_dialog
  local link
  link=$(curl -s -m 20 -X POST "${QUITS_API:-https://quits-flax.vercel.app}/api/charge" -H 'content-type: application/json' \
    -d "{\"merchant\":\"$SIGN_SHOP\",\"naira\":\"100\",\"shop\":\"$SHOP_NAME\"}" | grep -oE 'solana:https://[^"]+')
  [ -z "$link" ] && return 1
  SIGN_TOKEN=${link##*/pay/}
  $ADB shell am start -a android.intent.action.VIEW -d "quits://pay/$SIGN_TOKEN" "$APP" >/dev/null 2>&1
  wait_ocr 'Opens your wallet|Nothing here can pay|Can.t check your tokens' 40
}
# Each payment authorizes afresh (Phantom declines reauthorize for this app), so the wallet shows
# its connect screen before the signing screen. Approve the first, then wait for the second.
past_authorize() {  # [timeout_s]
  local end=$(( SECONDS + ${1:-40} ))
  while [ "$SECONDS" -lt "$end" ]; do
    snap
    if hasg 'id/sign_payloads"'; then return 0; fi
    if hasg 'id/authorize"'; then tap 'id/btn_authorize"' >/dev/null 2>&1; sleep 2; continue; fi
    sleep 1
  done
  return 1
}
to_wallet() {  # Pay → the wallet's signing screen
  tap_button '^(Pay|Check)$' || return 1
  past_authorize 40
}
sign_round() {  # <label> <wallet steps…>: one payment attempt
  local label="$1"; shift
  if ! new_checkout; then bad "$label" "no checkout for a fresh ₦100 charge"; return 1; fi
  if echo "$OCR_SEEN" | grep -q 'Nothing here can pay'; then return 2; fi
  if ! echo "$OCR_SEEN" | grep -q 'Opens your wallet'; then
    bad "$label" "the checkout could not offer a token: ${OCR_SEEN:0:160}"; shot "30-sign-no-ledger"; return 1
  fi
  if ! to_wallet; then bad "$label" "the wallet's signing screen never opened"; shot "30-sign-$label"; return 1; fi
  shot "30-sign-wallet"
  local step; for step in "$@"; do
    if ! wait_for "id/$step\"" 20 || ! tap "id/$step\""; then
      bad "$label" "wallet button $step never appeared"; shot "30-sign-stuck"; return 1
    fi
    sleep 2
  done
  # The wallet hands back to the checkout by itself. Re-opening the link would start a new
  # checkout and lose the state under test, so only the task is brought forward if it doesn't.
  local end=$(( SECONDS + 15 ))
  while in_wallet && [ "$SECONDS" -lt "$end" ]; do sleep 1; done
  if in_wallet; then $ADB shell am start -n "$APP/.MainActivity" >/dev/null 2>&1; sleep 2; fi
  return 0
}

# One real ₦100 sale, run only by hand (workflow_dispatch with real_sale). The burner pays the test
# shop for real: the wallet sends the transaction to mainnet, and the receipt must appear only after
# the server reads the shop's USDC back from the chain.
real_sale() {
  SIGN_SHOP="${QUITS_TEST_SHOP:?set QUITS_TEST_SHOP to the shop that receives the sale}"
  if ! new_checkout; then bad "real sale" "no checkout for a fresh ₦100 charge"; return; fi
  if ! echo "$OCR_SEEN" | grep -q 'Opens your wallet'; then
    bad "real sale" "the burner cannot pay: ${OCR_SEEN:0:160}"; shot 40-sale-cannot-pay; return
  fi
  echo "         charge: ${QUITS_API:-https://quits-flax.vercel.app}/status/$SIGN_TOKEN"
  shot 40-sale-checkout
  if ! to_wallet; then bad "real sale" "the wallet's signing screen never opened"; shot 41-sale-no-wallet; return; fi
  shot 41-sale-wallet
  if ! tap 'id/btn_authorize"'; then bad "real sale" "no sign button"; return; fi
  if ! wait_for 'id/btn_send_transaction_to_cluster"' 20; then bad "real sale" "no send screen"; shot 42-sale-no-send; return; fi
  shot 42-sale-send
  tap 'id/btn_send_transaction_to_cluster"' >/dev/null 2>&1
  local end=$(( SECONDS + 30 )) status='' i
  while in_wallet && [ "$SECONDS" -lt "$end" ]; do sleep 1; done
  for i in $(seq 1 60); do
    status=$(curl -s -m 20 "${QUITS_API:-https://quits-flax.vercel.app}/status/$SIGN_TOKEN")
    echo "$status" | grep -qE '"state":"(confirmed|short)"' && break
    sleep 3
  done
  echo "         status: $status"
  if ! echo "$status" | grep -q '"state":"confirmed"'; then
    bad "real sale confirmed on chain" "the server never read it as confirmed"; shot 43-sale-unconfirmed; return
  fi
  ok "real sale confirmed on chain: $(echo "$status" | grep -oE '"signature":"[^"]+"')"
  # OCR can miss the large title; the two copies' labels only exist on a sealed receipt.
  if wait_ocr 'Paid in full|CUSTOMER COPY|SHOP COPY' 60; then
    ok "the checkout seals the receipt only after the USDC is read back"; sleep 2; shot 43-sale-receipt
  else
    bad "the receipt" "no sealed receipt on screen: ${OCR_SEEN:0:160}"; shot 43-sale-no-receipt
  fi
}

QR_PNG="${TMPDIR:-/tmp}/e2e-qr.png"; QR_LINK=''
qr_link() {
  $ADB exec-out screencap -p > "$QR_PNG" 2>/dev/null
  # A dense QR (the link carries the shop's name) can defeat zbar at full size; half size reads it.
  { zbarimg --quiet --raw "$QR_PNG" 2>/dev/null \
      || { convert "$QR_PNG" -resize 50% "$QR_PNG.half.png" 2>/dev/null && zbarimg --quiet --raw "$QR_PNG.half.png" 2>/dev/null; }; } \
    | grep -m1 -E '^solana:https://[^/]+/pay/[A-Za-z0-9_-]{100,240}$'
}
wait_qr() {  # [timeout_s]
  local end=$(( SECONDS + ${1:-25} ))
  while [ "$SECONDS" -lt "$end" ]; do QR_LINK=$(qr_link) && return 0; sleep 1; done
  return 1
}
charge_waiting() {  # the server's verdict on the token in QR_LINK
  curl -s -m 20 "${QUITS_API:-https://quits-flax.vercel.app}/status/${QR_LINK##*/pay/}" | grep -q '"state":"waiting"'
}
# One real ₦100 sale where the burner is both shop and customer, run only by hand (workflow_dispatch
# with self_sale). The till charges, the same phone pays from the checkout, and once the chain has
# it both receipts must appear: the customer's on the checkout, the shop's on the till's charge
# screen underneath (Android back pops the checkout; the charge screen kept asking the chain).
self_sale() {
  $ADB shell am start -a android.intent.action.VIEW -d "quits://" "$APP" >/dev/null 2>&1; sleep 4
  if wait_for 'text="Name your shop"' 15; then
    tap 'text="Name your shop"' >/dev/null 2>&1
    wait_for 'class="android.widget.EditText"' 15 && $ADB shell input text "${SHOP_NAME// /%s}"; sleep 1
    tap 'text="Save and open the till"' >/dev/null 2>&1 || $ADB shell input keyevent KEYCODE_ENTER
    sleep 3
  fi
  $ADB shell am start -a android.intent.action.VIEW -d "quits://" "$APP" >/dev/null 2>&1; sleep 2
  for k in 1 00; do tap "content-desc=\"$k\"" >/dev/null 2>&1; sleep 0.5; done
  if ! wait_for 'text="Charge ₦100"' 30; then
    snap; bad "self sale: till charges ₦100" "$(grep -oE 'text="[^"]*(account|SOL|rate|Connect)[^"]*"' "$SNAP" | head -3 | tr '\n' ' ')"
    shot 50-self-till-not-ready; return
  fi
  shot 50-self-till
  tap 'text="Charge ₦100"' >/dev/null 2>&1
  if ! wait_qr 25 || ! charge_waiting; then bad "self sale: charge QR" "no QR the server accepts"; shot 51-self-no-qr; return; fi
  SIGN_TOKEN=${QR_LINK##*/pay/}
  echo "         charge: ${QUITS_API:-https://quits-flax.vercel.app}/status/$SIGN_TOKEN"
  shot 51-self-charge
  $ADB shell am start -a android.intent.action.VIEW -d "quits://pay/$SIGN_TOKEN" "$APP" >/dev/null 2>&1
  if ! wait_ocr 'Opens your wallet' 40; then bad "self sale: checkout offers a token" "${OCR_SEEN:0:160}"; shot 52-self-cannot-pay; return; fi
  shot 52-self-checkout
  if ! to_wallet; then bad "self sale" "the wallet's signing screen never opened"; return; fi
  if ! tap 'id/btn_authorize"'; then bad "self sale" "no sign button"; return; fi
  if ! wait_for 'id/btn_send_transaction_to_cluster"' 20; then bad "self sale" "no send screen"; shot 53-self-no-send; return; fi
  tap 'id/btn_send_transaction_to_cluster"' >/dev/null 2>&1
  local end=$(( SECONDS + 30 )) status='' i
  while in_wallet && [ "$SECONDS" -lt "$end" ]; do sleep 1; done
  for i in $(seq 1 60); do
    status=$(curl -s -m 20 "${QUITS_API:-https://quits-flax.vercel.app}/status/$SIGN_TOKEN")
    echo "$status" | grep -qE '"state":"(confirmed|short)"' && break
    sleep 3
  done
  echo "         status: $status"
  if ! echo "$status" | grep -q '"state":"confirmed"'; then bad "self sale confirmed on chain" "never read as confirmed"; shot 54-self-unconfirmed; return; fi
  ok "self sale confirmed on chain: $(echo "$status" | grep -oE '"signature":"[^"]+"')"
  if wait_ocr 'Paid in full|CUSTOMER COPY|SHOP COPY' 60; then
    ok "the customer's receipt seals on the checkout"; sleep 2; shot 54-self-customer-receipt
  else
    bad "the customer's receipt" "${OCR_SEEN:0:160}"; shot 54-self-no-customer-receipt
  fi
  $ADB shell input keyevent KEYCODE_BACK; sleep 3
  if wait_ocr 'CUSTOMER.S PAYMENT|Customer paid|New sale' 60; then
    ok "the till's charge screen turns into the shop's receipt"; sleep 2; shot 55-self-shop-receipt
  else
    bad "the shop's receipt" "${OCR_SEEN:0:160}"; shot 55-self-no-shop-receipt
  fi
}

# The shop opens its own USDC account, run only by hand (workflow_dispatch with open_account). The
# connected wallet is the merchant test wallet: it holds SOL and has no USDC account, so after the
# shop is named the till must ask for the one-time deposit, the wallet signs the create, and the
# till must move on to taking a price only once the chain shows the account.
open_account() {
  $ADB shell am start -a android.intent.action.VIEW -d "quits://" "$APP" >/dev/null 2>&1; sleep 4
  if wait_for 'text="Name your shop"' 15; then
    tap 'text="Name your shop"' >/dev/null 2>&1
    wait_for 'class="android.widget.EditText"' 15 && $ADB shell input text "${SHOP_NAME// /%s}"; sleep 1
    tap 'text="Save and open the till"' >/dev/null 2>&1 || $ADB shell input keyevent KEYCODE_ENTER
    sleep 3
  fi
  $ADB shell am start -a android.intent.action.VIEW -d "quits://" "$APP" >/dev/null 2>&1; sleep 2
  if ! wait_for 'text="Open your USDC account"' 30; then
    snap; bad "the till asks the shop to open its USDC account" "$(grep -oE 'text="[^"]*(account|SOL|rate|price|Connect)[^"]*"' "$SNAP" | head -3 | tr '\n' ' ')"
    shot 60-open-missing; return
  fi
  snap
  # The deposit is the chain's rent for a token account, read live (it fell from 0.0015 to under
  # 0.0008 SOL in December 2026), so only its shape is checked.
  if hasg 'text="A one-time 0\.[0-9][0-9]* SOL deposit"'; then
    ok "the till asks the shop to open its USDC account, with the deposit read from the chain"
  else
    bad "the deposit line" "$(grep -oE 'text="A one-time[^"]*"' "$SNAP" | head -1)"
  fi
  shot 60-open-ask
  tap 'text="Open your USDC account"' >/dev/null 2>&1
  if ! past_authorize 40; then bad "open account: the wallet's signing screen" "never opened"; shot 61-open-no-wallet; return; fi
  shot 61-open-wallet
  if ! tap 'id/btn_authorize"'; then bad "open account" "no sign button"; return; fi
  if ! wait_for 'id/btn_send_transaction_to_cluster"' 20; then bad "open account" "no send screen"; shot 62-open-no-send; return; fi
  tap 'id/btn_send_transaction_to_cluster"' >/dev/null 2>&1
  local end=$(( SECONDS + 30 )) state='' i
  while in_wallet && [ "$SECONDS" -lt "$end" ]; do sleep 1; done
  if in_wallet; then $ADB shell am start -n "$APP/.MainActivity" >/dev/null 2>&1; sleep 2; fi
  for i in $(seq 1 40); do
    state=$(curl -s -m 20 "${QUITS_API:-https://quits-flax.vercel.app}/api/shop-account?merchant=$MERCHANT" | grep -oE '"state":"[a-z_]+"')
    [ "$state" = '"state":"open"' ] && break
    sleep 3
  done
  if [ "$state" = '"state":"open"' ]; then ok "the shop's USDC account is open on chain"; else bad "the shop's USDC account opens" "server still reads ${state:-nothing}"; shot 62-open-not-open; return; fi
  if wait_for 'text="Enter a price"' 40; then
    ok "the till moves on to taking a price once the account is open"; shot 63-open-done
  else
    snap; bad "the till moves on" "$(grep -oE 'text="[^"]*(account|Solana|wallet)[^"]*"' "$SNAP" | head -2 | tr '\n' ' ')"; shot 63-open-stuck
  fi
}

echo
echo "=== flows ==="

if drive 'Connect with Seeker' authorize btn_authorize && wait_for "$CONNECTED" 20; then
  ok "connect binds an account"
  if [ "${REAL_SALE:-}" = open_account ]; then
    echo; echo "=== the shop opens its USDC account ==="
    MERCHANT=GUoRK3XdTULbj1Z3XCdsB49hBSMVbWjLc7Bg7T3YHT8T  # the merchant test wallet (docs/CONTEXT.md)
    open_account
    echo; echo "=== $PASS passed, $FAIL failed ==="
    [ "$FAIL" -eq 0 ]; exit
  fi
  if [ "${REAL_SALE:-}" = self ]; then
    echo; echo "=== one real sale to itself ==="
    self_sale
    echo; echo "=== $PASS passed, $FAIL failed ==="
    [ "$FAIL" -eq 0 ]; exit
  fi
  if [ "${REAL_SALE:-}" = 1 ]; then
    echo; echo "=== one real sale ==="
    real_sale
    echo; echo "=== $PASS passed, $FAIL failed ==="
    [ "$FAIL" -eq 0 ]; exit
  fi
  # Any balance: a stock Fake Wallet makes an empty account, the burner build (CI) holds a little SOL.
  snap; hasg 'text="Balance: [0-9][0-9.,]* SOL"' && ok "balance is read" || bad "balance is read" "no balance rendered"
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
# The charge screen's clock changes every second, so uiautomator never finds it idle and cannot
# dump it. Read it as a customer would instead: decode the QR in a screenshot, then ask the live
# server whether the code it carries is a genuine charge, waiting to be paid.
# The customer's side of the same charge, opened from the code the till printed. The connected
# Fake Wallet account is the burner, which is also the shop that printed the code, so the honest
# outcome is a refusal: the checkout must read the charge and refuse to let the shop pay its own
# sale (a wallet holding nothing it can pay with is refused too, and named as such).
# Its countdown changes every second, so the screen is dumped only once the price has expired
# and the clock stands still; until then it is captured as screenshots.
checkout_test() {  # <charge token>
  local tok="$1" ledger='' txt _
  # Open it as one phone does: "Pay on this phone" on the till's slip, found by OCR because the
  # ticking clock keeps the charge screen from being dumped. The link is the one route a judge
  # with a single phone has from the till to the checkout.
  if tap_button '^phone$' && wait_ocr 'The shop gets exactly' 25; then
    ok "Pay on this phone opens the checkout for this charge"
  else
    bad "Pay on this phone" "the checkout did not open from the till: ${OCR_SEEN:0:120}"
    $ADB shell am start -a android.intent.action.VIEW -d "quits://pay/$tok" "$APP" >/dev/null 2>&1
  fi
  sleep 4; shot 15-checkout-live
  # While the clock runs, read the screen as the customer does: OCR on screenshots. Body text
  # reads reliably; the header over the bright light does not, so the name is checked later.
  if command -v tesseract >/dev/null; then
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      $ADB exec-out screencap -p > "$OCR_PNG" 2>/dev/null
      txt=$(tesseract "$OCR_PNG" - 2>/dev/null | tr '\n' ' ')
      if echo "$txt" | grep -qE 'This is the shop.s wallet' && echo "$txt" | grep -q 'pay its own sale'; then
        ledger="the shop's own wallet"; break
      fi
      if echo "$txt" | grep -q 'Nothing here can pay' \
        && echo "$txt" | grep -qE 'holds no token Quits can price|None of your tokens can pay'; then
        ledger=$(echo "$txt" | grep -oE 'holds no token Quits can price|None of your tokens can pay'); break
      fi
      sleep 2
    done
  fi
  if ! wait_for 'text="EXPIRED"' 170; then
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
    ok "checkout refuses a wallet that can't pay this charge ($ledger)"
  else
    bad "checkout refuses a wallet that can't pay" "never read a refusal while the price held: ${txt:0:160}"
  fi
  ok "checkout voids an expired price (Ask the shop for a new code)"
  $ADB shell input keyevent KEYCODE_BACK; sleep 2
}

# The shop's past sales, from the till's Sales chip: read from the chain for the connected wallet,
# so the burner shop shows its real sales or says it has none. Either is honest; a read that fails
# or never finishes is not. Back returns to the till.
sales_test() {
  local got
  if ! tap 'content-desc="Sales: this shop'; then
    bad "sales opens from the till" "no Sales chip on the till"; return
  fi
  local end=$(( SECONDS + 40 ))
  while [ "$SECONDS" -lt "$end" ]; do
    snap
    got=$(grep -oE 'text="No sales yet"|text="TOTAL[^"]*"|text="Sales not read"' "$SNAP" | head -1)
    [ -n "$got" ] && break
    sleep 2
  done
  shot 22-sales
  if [ -z "$got" ]; then
    bad "sales reads the shop's sales from Solana" "no list, empty state or failure after 40 s"
  elif [ "$got" = 'text="Sales not read"' ]; then
    bad "sales reads the shop's sales from Solana" "the read failed: $(grep -oE 'text="[^"]*(RPC|server|Solana|again)[^"]*"' "$SNAP" | head -1)"
  elif ! hasg 'paid into '; then
    bad "sales names the wallet it reads" "no 'paid into' line under the title"
  else
    ok "sales reads the shop's sales from Solana (${got#text=})"
  fi
  tap 'content-desc="Back to the till"' >/dev/null 2>&1 || $ADB shell input keyevent KEYCODE_BACK
  if wait_for 'content-desc="Pay a shop: scan its code"' 15; then
    ok "sales returns to the till"
  else
    bad "sales returns to the till" "the till never came back"
  fi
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
  # The tap finds the button through a UI dump, which a busy emulator can refuse ("could not get
  # idle state", the 360 dp run 48575267791), so it is tried again until the charge's QR shows.
  got_qr=1
  for _ in 1 2 3; do
    tap 'text="Charge ₦7,500"' >/dev/null 2>&1
    if wait_qr 20; then got_qr=0; break; fi
  done
  if ! command -v zbarimg >/dev/null; then
    bad "charge prints a Solana Pay QR" "zbarimg is not installed, so the QR cannot be read"; shot 12-charge-unread
  elif [ "$got_qr" -eq 0 ] && charge_waiting; then
    ok "charge prints a Solana Pay QR the server accepts"; sleep 1; shot 12-charge-night
    label=$(curl -s -m 20 "${QR_LINK#solana:}" | grep -oE '"label":"[^"]*"')
    [ "$label" = "\"label\":\"$SHOP_NAME · Quits\"" ] && ok "the code names the shop in its Solana Pay label ($label)" \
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
    echo; echo "=== sales ==="
    sales_test
  else
    snap; bad "charge prints a Solana Pay QR" "no QR the server accepts (read: ${QR_LINK:-none}); $(grep -oE 'text="No charge made"|text="[^"]*(Coingecko|server|wallet)[^"]*"' "$SNAP" | head -2 | tr '\n' ' ')"
    shot 12-charge-failed
  fi
else
  bad "till prices ₦7,500" "the Charge button never enabled"; shot 10-till-not-ready
fi
$ADB shell cmd uimode night no >/dev/null 2>&1

echo
echo "=== signing ==="
# The customer's one signature, answered three ways by the wallet. Nothing is ever sent to the
# chain: the wallet declines, fails to submit, or claims a send it never made. The checkout must
# say so each time, and must never seal a sale the chain did not confirm.
#
# It needs a customer wallet that holds a token able to pay ₦100. In CI, Fake Wallet is built with
# the burner key (secret QUITS_BURNER_KEY); a stock Fake Wallet's account is empty, and then this
# section says it was skipped instead of passing.

if ! command -v tesseract >/dev/null; then
  bad "signing" "tesseract is not installed, so the checkout cannot be read"
else
  sign_round "declined in the wallet" btn_decline; r=$?
  if [ "$r" -eq 2 ]; then
    echo "  SKIP   signing: the connected wallet holds no token that can pay ₦100 (stock Fake Wallet; set QUITS_BURNER_KEY)"
    shot 30-sign-skipped
  elif [ "$r" -eq 0 ]; then
    wait_ocr 'Your wallet didn.t send it\. Nothing left your wallet' 20 \
      && ok "declined in the wallet: the checkout says nothing was sent" \
      || bad "declined in the wallet" "not shown: ${OCR_SEEN:0:160}"
    shot 31-sign-declined

    # Seeker Connect reports "signed but not submitted" with the same code as a refusal
    # (request-declined), so the checkout can only say what is true of both: nothing was sent.
    if sign_round "wallet signs but does not submit" btn_authorize btn_simulate_transactions_not_submitted; then
      if wait_ocr 'Your wallet didn.t send it\. Nothing left your wallet|Your wallet stopped with an error' 20; then
        state=$(curl -s -m 20 "${QUITS_API:-https://quits-flax.vercel.app}/status/$SIGN_TOKEN" | grep -oE '"state":"[a-z_]+"')
        [ "$state" = '"state":"waiting"' ] \
          && ok "the wallet signs but does not submit: the checkout says nothing was sent, the server still waits" \
          || bad "wallet signs but does not submit" "the server read the charge as $state"
      else
        bad "wallet signs but does not submit" "not shown: ${OCR_SEEN:0:160}"
      fi
      shot 32-sign-not-submitted
    fi

    # The wallet answers with a signature it never sent. The app may only say it is confirming:
    # the chain never shows the shop's USDC, so no receipt can appear.
    if sign_round "wallet claims a send" btn_authorize btn_simulate_transactions_submitted; then
      if wait_ocr 'Sent\. Confirming|Still waiting for Solana' 20; then
        sleep 20; seen=$(ocr_text); shot 33-sign-claimed
        state=$(curl -s -m 20 "${QUITS_API:-https://quits-flax.vercel.app}/status/$SIGN_TOKEN" | grep -oE '"state":"[a-z_]+"')
        if echo "$seen" | grep -qE 'QUITS|Paid|receipt'; then
          bad "a send the chain never saw" "the checkout showed a sale as done: ${seen:0:160}"
        elif [ "$state" != '"state":"waiting"' ]; then
          bad "a send the chain never saw" "the server read the charge as $state"
        else
          ok "a send the chain never saw stays unconfirmed: no receipt, the server still waits"
        fi
      else
        bad "wallet claims a send" "no sent state: ${OCR_SEEN:0:160}"
      fi
    fi
  fi
fi

echo
echo "=== $PASS passed, $FAIL failed ==="
[ "$ANR_SEEN" -gt 0 ] && echo "  note: the system 'not responding' dialog was dismissed $ANR_SEEN time(s)"
for n in ${FAILED+"${FAILED[@]}"}; do echo "  failed: $n"; done
[ "$FAIL" -eq 0 ]
