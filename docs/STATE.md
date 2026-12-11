# State
_Last verified: 2026-12-11 18:45 UTC_

**Thesis:** Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn't happen.
**Milestone:** M1 · Walking skeleton (due 2026-12-11 14:44 UTC): every M1 item ticked; M3 under way. **Deadline:** 2026-12-15T23:59:59Z (time left: the clock line)
**Next action:** submitted 2026-12-11 (E-014); the repo is judged as tagged `submission` (c089fd1). Keep the server up through judging (results 2026-12-22). After judging: sweep the test wallets (burner GKnt…, test shop GUoR…, and the customer account's leftovers) into one wallet the user names, then delete the burner key here and in GitHub secrets.
**Blocked on:** nothing. The phone dev loop works (CONTEXT, traps of 2026-12-10).

## Works (verified this session)
| Capability | Verified by | Evidence |
|---|---|---|
| Real sales on a real phone with Solflare, paid inside Quits: ₦100 in SOL twice, exact USDC to the shop, the customer the only signer | tx 3UdDvx…9jjp, iuRv…3cQN | E-010, E-011 |
| The shop opens its USDC account from the till | tx M8ZxWE…6n | E-010 |
| Sales screen reads the shop's sales from the chain; a row reopens its receipt | phone, and e2e "TOTAL · 1 SALE" | E-010, run 48612204387 |
| Paid chime fires on confirmation (audio log); the remade chime approved by ear | phone | E-011 |
| Share on the receipt opens Android's share sheet | phone | E-011 |
| The till keeps a printed charge when the phone's wallet changes; the shop's receipt appears | phone | E-011, 25bf140 |
| Own-shop refusal, and the price clock keeps running on refusals | e2e | run 48612204387 |
| E2E on push 27/27 (connect, errors, till, charge QR the server accepts, checkout refusal, expiry, scanner, Sales, decline, signed-not-sent, unseen send) | run 48735774174 | — |
| UI pass: every screen at 360 and 412 dp, night and day, reviewed twice and fixed; amounts on screen agree with the exact figures | CI runs 48735773885, 48735774174 (27/27) | E-012, D-022 |
| Landing page shows both mainnet sales, the limits and a preview image; Android test build published | live page, release v0.1.0, sales re-read over RPC | C-4 to C-8 |
| A ₦7,500 sale paid in WIF on mainnet, exact USDC to the shop; JOBCOIN refused for thin volume; both filmed | tx 34KoQV…sVd7, phone recording | E-013 |
| Server: RPC calls time out at 8 s (tested) | `server/test/chain-timeout.test.ts` | d9596ae |

## Deployed
| What | Network or environment | Address / URL | Last checked |
|---|---|---|---|
| server (charge, pay, status, options, rate, sales, health) | Vercel production, Root Directory `server`; QR origin `PUBLIC_ORIGIN` | https://quits-flax.vercel.app (also quits-till.vercel.app) | 2026-12-10 |
| Repo + CI | GitHub, public | https://github.com/nicholas-source/quits | 2026-12-11 |
| Android test build | GitHub release (prerelease) | https://github.com/nicholas-source/quits/releases/tag/v0.1.0 | 2026-12-11 |

## Known limits (recorded)
- Solflare's own Solana Pay scanner blocks Quits' payment link as a scam site on both vercel.app addresses (D-021). Customers pay through Quits; the slip says "Scan with Quits to pay".
- Phantom connects but never shows Quits' payment requests on Android (D-018).
- The remade chime has not yet played on a sale (the first one fired but was too quiet; E-011).

## Built but not verified on Android
- A sent payment failing on chain, and the slow-confirmation exit on the checkout
- Scanner reading a real QR through the camera (the e2e checks permission, torch and close only)

## Claims not yet verified
- C-1 is confirmed on chain for SOL and WIF (E-013); BONK, JUP and USDC are simulated (E-001, E-003). C-2 verified (E-006).

## Open questions
- README written 2026-12-11 (a0c285d); its demo-video link waits for the upload. On this laptop's network the system resolver returned stale addresses for quits-flax.vercel.app that timed out (2026-12-11 ~15:30 UTC) while public DNS and quits-till.vercel.app worked: watch for it at submission.
- Demo burner funding (~$15 SOL) around 2026-12-12, for the filmed non-SOL sale: user
