# Evidence
Every public claim, and the proof behind it. Proofs are append-only. Claims are re-checked
against live state before anything is published.

## Claims
| # | Claim (verbatim) | Appears in | Proof | Status | Checked |
|---|---|---|---|---|---|
| C-1 | Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn't happen. | README h1, repo description, form, video close | E-001 (simulation only) | unverified: needs a confirmed mainnet sale from the app (M2) | 2026-12-08 |
| C-2 | One signature: the customer signs one transaction that both swaps and pays the shop. | README, video | E-001 | unverified until shown from the app | 2026-12-08 |

## Proofs
| # | Date | Claim | Proof | Commit |
|---|---|---|---|---|
| E-001 | 2026-12-08 | One v0 transaction swaps the customer's token through Jupiter (ExactOut) and delivers exactly 5.48 USDC into a newly created merchant USDC account: SOL, BONK, WIF and JUP all pass. Mainnet `simulateTransaction`, signatures not verified, payer is a real holder of each token. | `scripts/settle-sim.mjs` · `docs/evidence/E-001-settle-sim-WIF.json` · `docs/evidence/E-001-settle-sim-BONK.json` | (foundation commit) |
| E-002 | 2026-12-08 | The /pay route's own code builds and simulates on mainnet a payment of a ₦7,500 charge (5.485514 USDC to a brand-new shop) for a real holder paying with WIF, BONK, SOL and USDC, and with no token chosen (picks USDC). Every route was within 0.3% of the Coingecko price; transactions 478–995 bytes; the customer is the only signer. Run locally against the public RPC (the deployed route needs a keyed RPC, see CONTEXT). | `docs/evidence/E-002-pay-route-sim.txt` · `server/lib/build-payment.ts` | (this commit) |

| E-003 | 2026-12-08 | The deployed route `https://quits-flax.vercel.app/pay/<token>` answers a live ₦7,500 charge (5.489623 USDC) for a real mainnet holder with a built, Coingecko-refereed and simulated transaction for WIF, BONK, SOL and USDC, and picks USDC when no token is named. 0.9–1.3 s per request; −0.05% to +0.15% against the Coingecko price; 478–995 bytes. Chain reads through Helius, prices through the Coingecko Analyst key. | `docs/evidence/E-003-pay-route-live.txt` | (this commit) |
### E-001 output (2026-12-08, re-run)
~~~text
WIF  ['Whirlpool', 'PancakeSwap']  905 bytes  simError None  merchantUsdcAfter 5.48
BONK ['Whirlpool', 'Whirlpool']    994 bytes  simError None  merchantUsdcAfter 5.48
earlier the same day: SOL 869 B, JUP 947 B, WIF (3-hop) 1036 B; all 5.48, no errors
re-run: PAYER=<holder> node scripts/settle-sim.mjs <SYMBOL> <MINT> 5480000
~~~
