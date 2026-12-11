# Quits

<p>
  <img src="docs/evidence/E-012-ui-pass/w412/10-till-night.jpg" width="190" alt="The till charging 7,500 naira, showing the exact USDC the shop receives at the Coingecko rate">
  <img src="docs/evidence/E-013-wif-sale-refusal/jobcoin-refused.png" width="190" alt="The checkout refusing JOBCOIN: 24 h volume $42,750 is under $100,000">
  <img src="docs/evidence/E-013-wif-sale-refusal/customer-receipt.png" width="190" alt="The receipt after a 7,500 naira sale paid in WIF: 5.474943 USDC read back from the chain">
  <img src="docs/evidence/E-013-wif-sale-refusal/explorer-token-balances.png" width="190" alt="Solana Explorer: the shop's USDC up 5.474943, the customer's WIF down 47.524094">
</p>

[![android](https://github.com/nicholas-source/quits/actions/workflows/android.yml/badge.svg)](https://github.com/nicholas-source/quits/actions/workflows/android.yml)
[![server](https://github.com/nicholas-source/quits/actions/workflows/server.yml/badge.svg)](https://github.com/nicholas-source/quits/actions/workflows/server.yml)
[![APK](https://img.shields.io/badge/APK-v0.1.1-ff5a1f)](https://github.com/nicholas-source/quits/releases/tag/v0.1.1)
[![mainnet sale](https://img.shields.io/badge/mainnet-%E2%82%A67%2C500%20paid%20in%20WIF-15130f)](https://explorer.solana.com/tx/34KoQVfTZ3pGgJjuMoxfbb3Eeru5zoW66PgXfhsLp9Yavdw6HQTpsHrc7NptitsxNDJbi1uEVjFNL1rmgp6VsVd7)

## Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn't happen.

Quits is an Android till for a shop that prices in naira. The customer pays with a Solana token they already hold. In the one transaction they sign, a Jupiter ExactOut swap delivers the exact USDC amount into the shop's own account. If the route can't deliver that amount, or Coingecko says the token's market is too thin or the route is too far from the market price, Quits refuses before anything is signed.

The hard part is the shop's side. A shop that accepts a volatile token carries the price risk and the swap. With ExactOut the shop's amount is fixed and only the customer's side can move, and Coingecko refuses the routes that would make that unfair to the customer.

**Links:** [demo video (2:14)](https://youtu.be/gTywCgkNek8) · [Android test build (APK)](https://github.com/nicholas-source/quits/releases/tag/v0.1.1) · [try it yourself](#try-it-yourself) · [landing page](https://quits-flax.vercel.app) · [run it locally](#run-it-locally) · [evidence and claims](docs/EVIDENCE.md)

## Proof: nothing here is a mockup

Every figure below came from mainnet and can be checked without trusting this file.

- **₦7,500 paid in WIF.** The customer paid 47.524094 WIF and the shop's USDC account received exactly 5.474943 USDC, in one transaction the customer signed alone. The memo reads `Quits 7500NGN FcRFqj2M fair 13bps`. [Explorer](https://explorer.solana.com/tx/34KoQVfTZ3pGgJjuMoxfbb3Eeru5zoW66PgXfhsLp9Yavdw6HQTpsHrc7NptitsxNDJbi1uEVjFNL1rmgp6VsVd7) · [raw transaction](docs/evidence/E-013-wif-sale-refusal/sale-tx.json)
- **₦100 paid in SOL, twice.** 0.073105 USDC to the shop, memo `fair -20bps` ([Explorer](https://explorer.solana.com/tx/3UdDvxB5kr22xknJRCMaTKxs5DZLCwCqFRZdijvevXYr4QbU2oEMUnJ8kLzAdmeLkxHRdYCGHRgz6VqPGQEW9jjp)); 0.073137 USDC, memo `fair 10bps` ([Explorer](https://explorer.solana.com/tx/iuRveGXzsja6MMPHDCwksYzUU4cocZepTEGAVehjRsXkAgNYYjcaub8gfJpgF61d7bZRsZXdxkFD6SRjzWb3cQN)).
- **A thin token refused.** The checkout lists JOBCOIN as NOT TAKEN: "Quits won't take jobcoin for this sale: 24 h volume $42,750 is under $100,000." Nothing was signed. [Screenshot](docs/evidence/E-013-wif-sale-refusal/jobcoin-refused.png)
- **The app, end to end, on every push.** CI builds the release APK and drives it on an Android emulator with a test wallet: connect, charge, checkout refusals, expiry, the scanner, Sales, a declined signature, a signed-but-unsent payment. 27 checks. [android workflow](https://github.com/nicholas-source/quits/actions/workflows/android.yml)
- **The build a judge can install.** [Release v0.1.1](https://github.com/nicholas-source/quits/releases/tag/v0.1.1), built by that CI run. The APK holds no API key: Coingecko and RPC keys stay on the server.

### Verify without trusting this README

No wallet and no keys needed.

```bash
# The live naira rate the till uses, straight from the server (source: coingecko)
curl -s https://quits-flax.vercel.app/api/rate

# The WIF sale, read from public mainnet RPC. Prints: err null, the memo, shop_usdc_change 5474943
SHOP=7SS7JdtvV7Dj6h9BppNQG3wofxxVUkjo3uCKNsqR5r67 USDC=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
curl -s https://api.mainnet-beta.solana.com -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"getTransaction","params":["34KoQVfTZ3pGgJjuMoxfbb3Eeru5zoW66PgXfhsLp9Yavdw6HQTpsHrc7NptitsxNDJbi1uEVjFNL1rmgp6VsVd7",{"encoding":"jsonParsed","maxSupportedTransactionVersion":0}]}' \
  | jq --arg s $SHOP --arg u $USDC '.result.meta as $m
      | [$m.preTokenBalances, $m.postTokenBalances]
      | map(.[] | select(.owner==$s and .mint==$u) | .uiTokenAmount.amount | tonumber) as [$pre, $post]
      | {err: $m.err, memo: [$m.logMessages[] | select(test("Quits"))], shop_usdc_change: ($post - $pre)}'
```

The tests run from a clean clone with no keys:

```bash
git clone https://github.com/nicholas-source/quits && cd quits
cd server && npm ci && npm test   # 96 tests (2 more run against mainnet with MAINNET=1)
cd ../app && npm ci && npm test   # 128 tests
```

## Try it yourself

One Android phone and one wallet app are enough. You need two accounts in the wallet (tested with Solflare): one for the shop and one for the customer, each with a little SOL.

1. Install the [APK](https://github.com/nicholas-source/quits/releases/tag/v0.1.1). With the shop account active in your wallet, open Quits, tap **Connect a wallet**, and name the shop.
2. If the till asks, tap **Open your USDC account**: one signature, a one-time SOL deposit for the shop's USDC account.
3. Switch your wallet's active account to the customer account.
4. On the till, type **100** (₦100, about 0.07 USD) and tap **Charge**.
5. Tap **Pay on this phone** under the slip, then **Use a different wallet**, and approve: Quits connects the customer account.
6. Pick a token that passes (SOL works) and tap **Pay**. Approve the one signature. The receipt appears once Solana confirms, with the shop's USDC read back from the transaction.

## How a sale works

1. **The shop names a price in naira.** The till turns it into an exact USDC amount at Coingecko's rate and prints a payment code. The price holds for two minutes.
2. **The customer opens it in Quits and connects their wallet.** Quits reads the wallet and prices each token against the Coingecko market. A token the market can't absorb, or whose route costs too much above the market price, is refused with its reason.
3. **One transaction, signed once.** The customer picks a token and signs. Jupiter's ExactOut swap delivers the exact USDC into the shop's account. The slip shows the most the token side can cost.
4. **Paid in full, only after the chain confirms.** The till and the customer read the shop's USDC back from the confirmed transaction before either says paid. Quoted, signing, sent, confirmed, failed and refused are separate states.

```
till (shop)                server (Vercel)                       chain
 ₦ price ──▶ /api/charge ──▶ Coingecko: USDC/NGN rate ──▶ signed charge token (2 min)
customer ──▶ /pay/<token> ─▶ Coingecko: token price + 24 h volume
                            Jupiter: ExactOut quote, destination = shop's USDC account
                            referee: volume ≥ $100,000, route ≤ 2.5% above market
                            simulate the exact transaction ─────────────────▶ (no signature)
wallet  ◀── one transaction to sign (Mobile Wallet Adapter) ── send ──────────▶ confirmed
till    ◀── /api/status: the shop's USDC change, read from the transaction ◀───────┘
```

## How the Coingecko API is used

Coingecko is the referee of every sale, through the server (the key never leaves it):

- **The naira rate.** `/simple/price` for USDC in NGN sets the till's price, the slip, the checkout and the receipt. The rate leaves the server as a decimal string, so no client does money arithmetic on a float.
- **Each token's market price and 24 h volume.** `/simple/token_price/solana` with `include_24hr_vol` gives the price Quits checks every route against and the volume it uses to refuse thin markets. A price older than 10 minutes is not used.
- **Token names and logos.** `/onchain/networks/solana/tokens/multi` labels the customer's holdings.
- **The verdict on chain.** The route's premium over the Coingecko price is written into the transaction's memo (`fair 13bps`), so a receipt can show it later from the chain alone.

The rules live in [`server/lib/fairness.ts`](server/lib/fairness.ts): a token needs $100,000 of 24 h volume, and a route may cost at most 2.5% above Coingecko's market value. Every Coingecko figure on screen carries "Data by Coingecko".

## How Solana is used

- **Wallet:** Solana Mobile's Seeker Connect over Mobile Wallet Adapter. The customer signs one transaction in their own wallet; tested with Solflare.
- **Settlement:** a v0 transaction with Jupiter's ExactOut swap (`/swap/v1/quote` and `/swap-instructions`) whose `destinationTokenAccount` is the shop's USDC account. USDC itself is paid with a direct `transferChecked`. A memo records the sale and Coingecko's verdict.
- **Refused before signing:** the server simulates the exact transaction first. A payment that would fail is refused there, not after the customer signs.
- **Read back, not trusted:** "paid" comes from the confirmed transaction's token balances. The Sales screen lists the shop's sales from the chain, not from a database.
- **Mainnet only.** USDC, the Jupiter routes and the server all live there.

## Does my customer need the Quits app?

Today, yes. The charge is a standard Solana Pay transaction request, and any wallet could in principle open it from the QR code. In practice, on 10 December, Solflare's own scanner blocked the payment link as a suspected scam site, on both of the server's addresses, and Phantom on Android connected but never showed Quits' payment request. So customers pay inside Quits, which connects their wallet over Mobile Wallet Adapter, and the slip says "Scan with Quits to pay".

What would change it is the wallets accepting the server's domain. For the same reason, the app presents itself to wallets under the repository's address rather than the server's.

## Limits

- Tested on a Redmi Note 11 (Android) with Solflare. Not yet run on a Seeker device.
- Paid on mainnet so far: SOL and WIF. On 8 December, BONK, JUP and USDC payments passed in mainnet simulation.
- Customers pay inside Quits (see above). Phantom on Android does not show Quits' payment requests.
- Naira only for now. Coingecko already prices the South African rand, Philippine peso, Indian rupee, Indonesian rupiah, Vietnamese dong, Pakistani rupee, Brazilian real, Argentine peso and Turkish lira.
- The code has not been audited. The APK is a test build signed with a development key.

## Run it locally

**Server** (Vercel functions in `server/`). Set the variables from [`.env.example`](.env.example) in the Vercel project or a local `.env`: `COINGECKO_API_KEY`, `SOLANA_RPC_URL`, and `CHARGE_SECRET` (32 or more random characters).

```bash
cd server && npm ci
npm run lint && npm run typecheck && npm test
```

**App** (Expo SDK 58, React Native 0.88, from the Solana Mobile template). It needs an Android device or emulator and a Mobile Wallet Adapter wallet.

```bash
cd app && npm ci
npm run lint:check && npx tsc --noEmit && npm test
npm run android        # builds and installs a development build
```

## Repository

```
app/      the Android app (till, checkout, receipts, Sales)
server/   Vercel functions: rate, charge, pay, status, options, sales, shop-account, health
video/    the demo video, composed in Remotion from the phone recordings
docs/     STATE, PLAN, DECISIONS, EVIDENCE (every public claim and its proof), CONTEXT
.github/  CI: server gate; Android gate, release APK and emulator end-to-end run
```

Naira and token prices: data by [Coingecko](https://www.coingecko.com/en/api). Swaps routed by Jupiter. Payments settle on Solana mainnet.
