# State
_Last verified: 2026-12-09 21:10 UTC_

**Thesis:** Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn't happen.
**Milestone:** M1 · Walking skeleton (due 2026-12-11 14:44 UTC). M0 closed 2026-12-09. **Deadline:** 2026-12-15T23:59:59Z (time left: the clock line)
**Next action:** pair the user's Redmi over Wireless debugging (both on the MTN MiFi, VPN paused; steps in D-016 and CONTEXT), build a dev client once on CI, then continue the M3 UI pass on the phone. Then re-run `open_account` (fix c759f12) and the `narrow` 360 dp run, one dispatch at a time (dispatches share a concurrency group)
**Blocked on:** nothing. Use the VPN for npm installs only (see CONTEXT traps)

## Works (verified this session)
| Capability | Verified by | Evidence |
|---|---|---|
| Atomic settle: any token → exact USDC into a fresh merchant account, one v0 tx | mainnet simulation, SOL/BONK/WIF/JUP | E-001 |
| CI green on `6547cad`: app gate 97/97, release APK, emulator e2e 14/14 (MWA connect, sign, errors, till, charge QR the server accepts, price hold expiry) | run 48247808059 | E-004 |
| Pushed screens no longer crash (patched Seeker Connect) | logcat in E-004 | D-011 |
| Checkout ledger `/options` live: 3.35 s, 12 lines, frozen wallet refused on every token | curl 2026-12-09 | E-005 |
| Server health with the Coingecko pro key | `GET /api/health` 200, 2026-12-09 08:18 UTC | — |
| First sale from the app on mainnet: ₦100 paid in SOL, the shop got exactly 73,263 micro-USDC, one signer; receipt sealed on screen | tx 4duo8zHf…, slot 479459531 | E-006 |
| `/status` reads the SOL paid (1,172,818 lamports) and the memo's −13 bps after bc5f260 | curl of the deployed status, 2026-12-09 | E-006 |
| E2E on push 25/25: checkout, scanner, shop name, decline, signed-not-sent, unseen send | run 48363522428 | PLAN M1 |
| UI pass batch 1: customer slip on paper, NOT TAKEN / NOT SENT / EXPIRED stamps, Back on dead ends, bound with %, day slip edge, name preview above keyboard; 25/25 | run 48384050895 | E-009 |
| Both receipts on a confirmed sale: customer copy on the checkout, the shop's receipt on the till, corrected "paid" and market check | tx 38Lfyf…, slot 479495844 | E-008 |

## Deployed
| What | Network or environment | Address / URL | Last checked |
|---|---|---|---|
| server (charge, pay, status, options, rate, health) | Vercel production, Root Directory `server` | https://quits-flax.vercel.app | 2026-12-09 |
| Repo + CI | GitHub, public since 2026-12-09 | https://github.com/nicholas-source/quits | 2026-12-09 |

## Built but not verified on Android
- The till's "Open your USDC account" step: first run failed on a stale blockhash, nothing spent (E-009); fixed in c759f12, not re-run
- A sent payment failing on chain, and the slow-confirmation exit on the checkout
- Scanner reading a real QR through the camera (the e2e checks permission, torch and close only)

## Claims not yet verified
- C-1 is confirmed on chain for SOL only; WIF, BONK, JUP and USDC are simulated (E-001, E-003). C-2 verified (E-006)

## Open questions
- README: written last, when the build is complete, before or after submitting (user, 2026-12-09). Until then the repo shows no README.
- Where is the "Long Tail Builder Kit"? (ask in the builders Telegram)
- Demo burner funding (~$15 SOL) around 2026-12-12: user
