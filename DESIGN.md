# Quits design system (v3, locked 2026-12-08)

The reference comp and its render are kept outside the repo. This file is the design system the app is built to.

**World:** a shop till that prints on paper. Night is the default: dark obsidian with molten light.
Day is warm paper for selling in direct sunlight. The paper slip is the product's material. The QR
prints on it, the same paper becomes the receipt, and a refusal tears it.

## Tokens

| Token | Night | Day | Use |
|---|---|---|---|
| `bg` | `#080706` obsidian | `#F3EEE6` paper | screen |
| `ink` | `#F6F1E9` | `#15130F` | primary text, numerals |
| `text2` | `#D3CCC0` | `#4E483F` | secondary text, linked attribution |
| `text3` | `#A39C90` | `#625B51` | captions, labels (lowest allowed, ≥4.5:1) |
| `ember` | `#FF5A1F` | `#D9480F` | the one accent: the arrow square, active steps, the focus ring |
| `amber` | `#FFB04A` | `#C2410C` | "live" dot, verify link |
| `bone` | `#F2ECE2` | `#15130F` | avatar squares, the primary button (night) |
| `ok` | `#6BDB9E` | `#1A7446` | fair-price check |
| `no` | `#FF5B4A` | `#B5341F` | refusal, expired countdown |
| `stamp` | `#C8361C` | `#C8361C` | NOT TAKEN / VOID ink |
| `paper` | `#F6F1E8` | `#FFFCF7` | slip and receipt paper (always light) |
| `carbon` | `#E9E4F0` bg, `#26339A` ink | same | the shop's carbon copy |

Tiles: a vertical gradient `#1D1A17 → #131110` (night) or `#FFFDF9` (day), with a 1 px top highlight.
No drop shadows on night tiles. No backdrop blur anywhere in the app.

## Type

- **Geist** for UI and numerals. **Geist Mono** for labels, hashes, countdowns and rates.
- **Instrument Serif** appears only in the wordmark, the seal and marketing. It never appears on a working screen.
- The hero amount is Geist 500 at 96 sp, tracking −5.5%, with a "₦" in Geist 300 at about half the size.
  The awaiting screen uses 64 sp. Reduce the size for 7+ digit amounts and never wrap.
- "Shop receives X USDC" is 17 sp Geist 500. Labels are Geist Mono 12 sp, uppercase, tracking 12%.
- **Minimum text is 12 sp at ≥4.5:1 contrast.** Decimals are never dimmed. Naira shows no decimals,
  and USDC shows two places (the full six on the receipt line).

## Layout (360 dp first, checked at 412)

- The till runs top to bottom: the shop chip and menu, the label, the amount, the USDC line and attribution,
  the keypad (3×4, 62 dp keys, 7 dp gap, 12 dp side margin), and the primary button (74 dp, 24 radius) above
  the gesture bar.
- Each screen has one primary action, light on night and ink on day, with a 54 dp arrow square on the
  right (ember on day).
- The molten light fills the top ~40% of the screen behind the amount, then fades into `bg`.

## State carries the light

| State | Light | Primary action |
|---|---|---|
| Rate live | warm ember/amber molten | enabled once the amount is above 0 |
| Rate stale (>2 min) or loading | warm, "updated Xs ago" in `text3` | enabled if under 2 min, else disabled |
| No rate | grey (desaturated light image) | disabled, and the reason is shown on the button |
| First run | warm | "Connect wallet" setup steps, devnet banner |

## Signature: the slip

1. **Charge:** a paper slip with a zigzag bottom edge prints down from the top, carrying the QR, the amount and the countdown.
2. **Confirmed:** the same slip becomes the customer copy over a carbon shop copy, joined by a perforation.
   The gold guilloche "Quits" seal presses on only after the merchant's USDC balance change has been read back.
3. **Refused or expired:** the slip takes a red NOT TAKEN (or VOID) stamp with the reason, and the
   "Your money stayed in your wallet" line in `ok`.

Motion: print 420 ms ease-out, seal press 260 ms with a heavy haptic, tear 320 ms. Under reduce-motion
these become 150 ms cross-fades with the haptic kept.

## React Native build notes

- Ship the molten light (night, day and grey), the grain and the seal as pre-rendered images. Don't render them as runtime filters.
- Draw zigzag edges, the dial ticks and the stamp as `react-native-svg` paths. Run motion on Reanimated worklets.
- Every Coingecko number carries "Data by Coingecko", linked to https://www.coingecko.com/en/api.
- The keypad gives a light haptic on each key and a warning haptic when a press is refused (max digits, or a leading zero).
