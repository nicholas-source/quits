# State
_Last verified: 2026-12-08 18:06 UTC at (foundation commit)_

**Thesis:** Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn't happen.
**Milestone:** M0 · Rigged (checkpoint 2026-12-09 10:06 UTC) · **Deadline:** 2026-12-15T23:59:59Z (time left: the clock line)
**Next action:** create the private GitHub repo `nicholas-source/quits`, push, and add CI running the app gate (M0)
**Blocked on:** nothing. npm installs need the VPN on (see CONTEXT traps)

## Works (verified this session)
| Capability | Verified by | Evidence |
|---|---|---|
| Atomic settle: any token → exact USDC into a fresh merchant ATA, one v0 tx | mainnet simulation, SOL/BONK/WIF/JUP | E-001 |
| App template installs; tsc clean, lint clean, 56/56 tests | ran in `app/` | — |

## Deployed
| What | Network or environment | Address / URL | Last checked |
|---|---|---|---|
| nothing yet | | | |

## Broken or unverified
- APK build, emulator and MWA signing: not yet run (M0/M1, the kill gate is 2026-12-10 12:00 UTC)
- Emulator test wallet loading a fixed burner key for the mainnet video take: unverified (D-005)

## Claims not yet verified
- C-1, C-2: need a confirmed mainnet sale from the app

## Open questions
- Coingecko Analyst key claimed? (user, by 2026-12-12 23:59 UTC)
- Where is the "Long Tail Builder Kit"? (ask in the builders Telegram)
