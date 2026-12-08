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

### E-001 output (2026-12-08, re-run)
~~~text
WIF  ['Whirlpool', 'PancakeSwap']  905 bytes  simError None  merchantUsdcAfter 5.48
BONK ['Whirlpool', 'Whirlpool']    994 bytes  simError None  merchantUsdcAfter 5.48
earlier the same day: SOL 869 B, JUP 947 B, WIF (3-hop) 1036 B; all 5.48, no errors
re-run: PAYER=<holder> node scripts/settle-sim.mjs <SYMBOL> <MINT> 5480000
~~~
