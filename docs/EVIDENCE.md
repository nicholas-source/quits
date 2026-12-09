# Evidence
Every public claim, and the proof behind it. Proofs are append-only. Claims are re-checked
against live state before anything is published.

## Claims
| # | Claim (verbatim) | Appears in | Proof | Status | Checked |
|---|---|---|---|---|---|
| C-1 | Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn't happen. | README h1, repo description, form, video close | E-006 (one confirmed mainnet sale from the app, paid in SOL) · E-001, E-003 (WIF, BONK, JUP, USDC in mainnet simulation) · E-005 and the e2e refusals | partly verified: confirmed on chain for SOL only; the other tokens are simulated | 2026-12-09 |
| C-2 | One signature: the customer signs one transaction that both swaps and pays the shop. | README, video | E-006: one signer (the customer), the swap and the shop's USDC in the same transaction | verified | 2026-12-09 |

## Proofs
| # | Date | Claim | Proof | Commit |
|---|---|---|---|---|
| E-001 | 2026-12-08 | One v0 transaction swaps the customer's token through Jupiter (ExactOut) and delivers exactly 5.48 USDC into a newly created merchant USDC account: SOL, BONK, WIF and JUP all pass. Mainnet `simulateTransaction`, signatures not verified, payer is a real holder of each token. | `scripts/settle-sim.mjs` · `docs/evidence/E-001-settle-sim-WIF.json` · `docs/evidence/E-001-settle-sim-BONK.json` | (foundation commit) |
| E-002 | 2026-12-08 | The /pay route's own code builds and simulates on mainnet a payment of a ₦7,500 charge (5.485514 USDC to a brand-new shop) for a real holder paying with WIF, BONK, SOL and USDC, and with no token chosen (picks USDC). Every route was within 0.3% of the Coingecko price; transactions 478–995 bytes; the customer is the only signer. Run locally against the public RPC (the deployed route needs a keyed RPC, see CONTEXT). | `docs/evidence/E-002-pay-route-sim.txt` · `server/lib/build-payment.ts` | (this commit) |

| E-003 | 2026-12-08 | The deployed route `https://quits-flax.vercel.app/pay/<token>` answers a live ₦7,500 charge (5.489623 USDC) for a real mainnet holder with a built, Coingecko-refereed and simulated transaction for WIF, BONK, SOL and USDC, and picks USDC when no token is named. 0.9–1.3 s per request; −0.05% to +0.15% against the Coingecko price; 478–995 bytes. Chain reads through Helius, prices through the Coingecko Analyst key. | `docs/evidence/E-003-pay-route-live.txt` | (this commit) |
| E-004 | 2026-12-09 | CI run 48247808059 on `84aa68f` (attempt 2; attempt 1 lost 13 launcher ANRs to the emulator): app gate 97/97 tests, release APK built, and the emulator e2e 14/14 with Fake Wallet. MWA connect, sign message, sign in, cluster switch, disconnect, four wallet-error paths, the till pricing ₦7,500 at the live rate, the charge QR decoded from a screenshot and accepted by the deployed server (`"state":"waiting"`), and the price hold expiring. Logcat: no `windowRecomposer` crash, no FATAL. | `docs/evidence/E-004-ci-48247808059/` (screenshots, e2e-log.txt) · run artifacts expire 2026-12-23 | 84aa68f |
| E-005 | 2026-12-09 | The deployed ledger `GET /options/<token>?account=` answered a live ₦7,500 charge in 3.35 s with 12 lines for a public wallet whose USDC account is frozen, and refused it on every token (`account_frozen`, `no_route`). The ledger has a 10 s budget and prices at most 50 holdings. | `docs/evidence/E-005-options-live.json.txt` | (this commit) |
| E-006 | 2026-12-09 | First sale from the app on mainnet. CI run 48336582941 (manual, `real_sale`) charged ₦100 for the test shop `n3yf…p9Dv` ("Kemi Provisions"), and the burner paid it in SOL from the checkout through Fake Wallet. Transaction `4duo8zHfxPBjgxtZEKX1zFVVpSiyRwYLnS7caMeZ4GSxDkgEhhttauqhZHVRD2XaZiXKPJ4xwuejZ6Bnw7KYbjmi`, slot 479459531, `err` null, one signer. The shop's new USDC account received exactly 73,263 micro-USDC (₦100 at ₦1,364.95/USDC); the swap took 1,172,818 lamports; the memo reads `Quits 100NGN FcDrqDyS fair -13bps`. The app showed the sealed receipt (both copies). Two defects found in it: the receipt said "You paid 0.0021 SOL" (an outdated rent constant, and the payer's own USDC account that Jupiter's setup opened) and had no fair-price verdict (the memo parser expected the wrong log format). Both fixed in 7013ef0; the deployed `/status` now reads 1,172,818 lamports and −13 bps. The e2e's receipt check failed only on OCR of the title, broadened in the same commit. | `docs/evidence/E-006-first-mainnet-sale/` (transaction.json, status-after-fix.json.txt, checkout.png, wallet.png, receipt.png taken before the fix, e2e-log.txt) · https://solscan.io/tx/4duo8zHfxPBjgxtZEKX1zFVVpSiyRwYLnS7caMeZ4GSxDkgEhhttauqhZHVRD2XaZiXKPJ4xwuejZ6Bnw7KYbjmi | 7013ef0 |
### E-001 output (2026-12-08, re-run)
~~~text
WIF  ['Whirlpool', 'PancakeSwap']  905 bytes  simError None  merchantUsdcAfter 5.48
BONK ['Whirlpool', 'Whirlpool']    994 bytes  simError None  merchantUsdcAfter 5.48
earlier the same day: SOL 869 B, JUP 947 B, WIF (3-hop) 1036 B; all 5.48, no errors
re-run: PAYER=<holder> node scripts/settle-sim.mjs <SYMBOL> <MINT> 5480000
~~~
