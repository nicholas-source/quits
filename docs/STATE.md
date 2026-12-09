# State
_Last verified: 2026-12-09 08:25 UTC (handoff commit)_

**Thesis:** Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn't happen.
**Milestone:** M1 · Walking skeleton (due 2026-12-11 14:44 UTC). M0 closed 2026-12-09. **Deadline:** 2026-12-15T23:59:59Z (time left: the clock line)
**Next action:** add the checkout and the scanner to the Android e2e (M1 item 3 in docs/PLAN.md), so CI screenshots them on a real emulator
**Blocked on:** nothing. Use the VPN for npm installs only (see CONTEXT traps)

## Works (verified this session)
| Capability | Verified by | Evidence |
|---|---|---|
| Atomic settle: any token → exact USDC into a fresh merchant account, one v0 tx | mainnet simulation, SOL/BONK/WIF/JUP | E-001 |
| CI green on `84aa68f`: app gate 97/97, release APK, emulator e2e 14/14 (MWA connect, sign, errors, till, charge QR the server accepts, price hold expiry) | run 48247808059 | E-004 |
| Pushed screens no longer crash (patched Seeker Connect) | logcat in E-004 | D-011 |
| Checkout ledger `/options` live: 3.35 s, 12 lines, frozen wallet refused on every token | curl 2026-12-09 | E-005 |
| Server health with the Coingecko pro key | `GET /api/health` 200, 2026-12-09 08:18 UTC | — |

## Deployed
| What | Network or environment | Address / URL | Last checked |
|---|---|---|---|
| server (charge, pay, status, options, rate, health) | Vercel production, Root Directory `server` | https://quits-flax.vercel.app | 2026-12-09 |
| Repo + CI | GitHub, private | https://github.com/nicholas-source/quits | 2026-12-09 |

## Built but not verified on Android
- Customer checkout at `/pay/[token]` and the QR scanner (`/scan`, expo-camera): rendered in a browser only
- Receipt: never shown for a confirmed sale (needs a funded burner)
- Checkout header shows "Shop 5Q54…" instead of a shop name (no onboarding yet)

## Claims not yet verified
- C-1, C-2: need a confirmed mainnet sale from the app (M2)

## Open questions
- Where is the "Long Tail Builder Kit"? (ask in the builders Telegram)
- Demo burner funding (~$15 SOL) around 2026-12-12: user
