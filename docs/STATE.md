# State
_Last verified: 2026-12-09 17:00 UTC_

**Thesis:** Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn't happen.
**Milestone:** M1 · Walking skeleton (due 2026-12-11 14:44 UTC). M0 closed 2026-12-09. **Deadline:** 2026-12-15T23:59:59Z (time left: the clock line)
**Next action:** stop Jupiter's setup from opening the payer's own USDC account (new M1 item in docs/PLAN.md); prove it with a mainnet simulation before changing /pay
**Blocked on:** nothing. Use the VPN for npm installs only (see CONTEXT traps)

## Works (verified this session)
| Capability | Verified by | Evidence |
|---|---|---|
| Atomic settle: any token → exact USDC into a fresh merchant account, one v0 tx | mainnet simulation, SOL/BONK/WIF/JUP | E-001 |
| CI green on `84aa68f`: app gate 97/97, release APK, emulator e2e 14/14 (MWA connect, sign, errors, till, charge QR the server accepts, price hold expiry) | run 48247808059 | E-004 |
| Pushed screens no longer crash (patched Seeker Connect) | logcat in E-004 | D-011 |
| Checkout ledger `/options` live: 3.35 s, 12 lines, frozen wallet refused on every token | curl 2026-12-09 | E-005 |
| Server health with the Coingecko pro key | `GET /api/health` 200, 2026-12-09 08:18 UTC | — |
| First sale from the app on mainnet: ₦100 paid in SOL, the shop got exactly 73,263 micro-USDC, one signer; receipt sealed on screen | tx 4duo8zHf…, slot 479459531 | E-006 |
| `/status` reads the SOL paid (1,172,818 lamports) and the memo's −13 bps after 7013ef0 | curl of the deployed status, 2026-12-09 | E-006 |
| E2E on push 25/25: checkout, scanner, shop name, decline, signed-not-sent, unseen send | run 48336509285 | PLAN M1 |

## Deployed
| What | Network or environment | Address / URL | Last checked |
|---|---|---|---|
| server (charge, pay, status, options, rate, health) | Vercel production, Root Directory `server` | https://quits-flax.vercel.app | 2026-12-09 |
| Repo + CI | GitHub, private | https://github.com/nicholas-source/quits | 2026-12-09 |

## Built but not verified on Android
- The receipt's "You paid" line after the 7013ef0 fix (the only capture predates it)
- Scanner reading a real QR through the camera (the e2e checks permission, torch and close only)

## Claims not yet verified
- C-1 is confirmed on chain for SOL only; WIF, BONK, JUP and USDC are simulated (E-001, E-003). C-2 verified (E-006)

## Open questions
- Where is the "Long Tail Builder Kit"? (ask in the builders Telegram)
- Demo burner funding (~$15 SOL) around 2026-12-12: user
