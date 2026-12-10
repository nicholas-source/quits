# Context
Verified facts about everything this project depends on. Each entry says how it was
verified, so no session has to re-derive it or trust training data. Read before
touching an integration.

## Platforms and environments
| Name | Kind | ID | Endpoint (env var) | Explorer | Verified |
|---|---|---|---|---|---|
| Solana mainnet-beta | chain | mainnet | `SOLANA_RPC_URL` (public `https://api.mainnet-beta.solana.com` is rate-limited: 429 on `getTokenLargestAccounts`) | https://solscan.io | 2026-12-08, simulateTransaction |
| Vercel | cloud | account `nicholas-source` | — | — | `vercel whoami` 2026-12-08 |
| GitHub | repo + CI | account `nicholas-source` (scopes repo, workflow) | — | — | `gh auth status` 2026-12-08 |

## SDKs and APIs
| Package / API | Pinned version | Calls we use | Verified in |
|---|---|---|---|
| Jupiter Swap API (keyless) | `https://lite-api.jup.ag/swap/v1` | `GET /quote?inputMint&outputMint&amount&swapMode=ExactOut&slippageBps` · `POST /swap-instructions {quoteResponse, userPublicKey, destinationTokenAccount, wrapAndUnwrapSol, dynamicComputeUnitLimit}` returns computeBudgetInstructions, setupInstructions, swapInstruction, cleanupInstruction, addressLookupTableAddresses, simulationError | E-001; rate-limit headers `x-ratelimit-remaining`, CORS `*` |
| Coingecko `/simple/price` | v3 | `ids=solana,usd-coin,bonk&vs_currencies=ngn,php,usd` works keyless (SOL = ₦80,700 on 2026-12-08) | curl 2026-12-08 |
| Coingecko onchain token price, pools | v3 | `/onchain/simple/networks/solana/token_price/{addresses}`: **401 without a key** ("Requests without API key are not allowed") | curl 2026-12-08 |
| `@solana/web3.js` (server) | 1.99.0 | `TransactionMessage.compileToV0Message(alts)`, `simulateTransaction(vtx, {sigVerify:false, replaceRecentBlockhash:true, accounts})` | E-001 |
| `@solana/spl-token` (server) | 0.4.x | `getAssociatedTokenAddressSync`, `createAssociatedTokenAccountIdempotentInstruction` | E-001 |
| Solana Mobile template | `solana-mobile@0.6.0`, `expo-kit-minimal` | template gate: tsc clean, lint clean, 56/56 tests | 2026-12-08 |

## Mints and programs (mainnet)
| Name | Address | Source | Verified how |
|---|---|---|---|
| USDC | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | Circle | Jupiter quote + E-001; freeze authority `7dGbd2QZcCKcTndnHcTL8q7SMVXAkp688NTQYwrRCrar` |
| wSOL | `So11111111111111111111111111111111111111112` | native | E-001 |
| BONK | `DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263` | | E-001 |
| WIF | `EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm` | | E-001 |
| JUP | `JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN` | | E-001 |
| SKR | `SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3` | | Jupiter ExactOut quote 2026-12-08 |
| POPCAT | `7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr` | | Jupiter ExactOut quote 2026-12-08 |
| Jupiter v6 program | `JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4` | swap-instructions response | E-001 |
| SPL Memo | `Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH` | `@solana/spl-memo` MEMO_PROGRAM_ID | on-chain: executable, BPF upgradeable loader |

## Traps
- **The SPL Memo program requires every account passed to it to be a signer.** Putting the Solana Pay reference key on the memo fails with `MissingRequiredSignature`. Attach the reference as an extra read-only key on the ATA-create instruction instead (source: E-001 run, 2026-12-08).
- **USDC accounts can be frozen by Circle.** A payer whose USDC account is frozen makes the swap fail with token error `0x11` (AccountFrozen), even when the output goes to someone else's account. Show it as a refusal, never a crash (seen with payer `5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9`, 2026-12-08).
- **Transaction size margin is thin on 3-hop routes:** WIF 3-hop was 1,036 of 1,232 bytes. Cap the route with the quote's `maxAccounts` parameter.
- **The memo program ID in training data is wrong.** Use the one above.
- **Public RPC `getTokenLargestAccounts` is rate-limited and publicnode blocks it.** Don't depend on it.
- **Mainnet now carries version 1 transactions.** `getTransaction` with `maxSupportedTransactionVersion: 0` throws on them (`-32015`). Quits' own payments are v0, so the status check reads them fine; a scan over other programs' history must catch and skip (2026-12-08).
- **The status check reads a sale back from the transaction itself:** the shop's USDC rise from the pre/post token balances, what the customer paid from their own balance drop (for SOL: the lamport drop less the fee and the rent of every account the transaction opened, read from pre/post balances), and Coingecko's verdict from the memo (`Quits <naira>NGN <ref8> fair <bps>bps`, or `usdc`). Both checked against the confirmed sale in E-006 (2026-12-09).
- **This network drops long downloads** (npm `ERR_SSL_BAD_DECRYPT`, curl exit 56). Install over the VPN (2026-12-08).

## Environment
| Var | Purpose | Where to get it |
|---|---|---|
| `COINGECKO_API_KEY` | server-side Coingecko calls (Analyst plan: pro host, several addresses per call, onchain endpoints) | https://tally.so/r/4arjxO → emailed key; set in Vercel production with `COINGECKO_API_PLAN=pro` 2026-12-08 |
| `SOLANA_RPC_URL` | server-side mainnet RPC | Helius free tier (`mainnet.helius-rpc.com`); set in Vercel production 2026-12-08, verified by E-003 |
| `ELEVENLABS_API_KEY` | video voiceover (local only) | the user |

## Solana Pay transaction requests (verified 2026-12-08 against solana-foundation/solana-pay `typescript/packages/solana-pay/spec/SPEC.md`)
- Link is `solana:<link>`, where link is an absolute HTTPS URL. **If it has query parameters it must be URL-encoded; if not, it should not be** (a shorter link makes a less dense QR). So Quits puts the charge token in the path: `solana:https://quits-flax.vercel.app/pay/<token>`.
- GET → `{"label","icon"}`; icon must be an absolute URL to an SVG, PNG or WebP file.
- POST body `{"account":"<base58>"}` → `{"transaction":"<base64 serialized>","message"?}`. With no signatures, the wallet sets feePayer = account and the latest blockhash itself; any signature expected from someone other than `account` makes the wallet reject it as malicious.

## Trap: @solana/web3.js 1.99 crashes on Vercel's Node runtime (found 2026-12-08)
`rpc-websockets@9.3.9` (a web3.js dependency) `require()`s `uuid@14`, which is ESM-only. Local Node 26 accepts it; Vercel's runtime throws `ERR_REQUIRE_ESM` and every function importing web3.js fails with FUNCTION_INVOCATION_FAILED. Fix: `"overrides": {"rpc-websockets": {"uuid": "11.1.1"}}` in server/package.json (uuid 11 still ships CommonJS). Verified by a live POST /api/charge after redeploying.

## Trap: the /pay route needs a keyed mainnet RPC (found 2026-12-08)
- `api.mainnet-beta.solana.com` answers from a laptop (1–4.5 s) but **timed out (8 s) from Vercel fra1** on `getSignaturesForAddress`, every time.
- `solana-rpc.publicnode.com` answers plain calls but refuses `getTokenAccountsByOwner` with 403 "Indexed requests require a personal token".
- So `SOLANA_RPC_URL` (Helius or similar) must be set in Vercel before /pay works live. Until then the route answers 502 `rpc_unavailable` with the reason; it never builds a transaction it couldn't check.
- Keyless Coingecko `/simple/token_price/solana` takes **one** contract address per call and returned 429 on the 4th call within a minute. BONK's price arrives in exponent form (`1.8995e-06`): `lib/fairness.ts` converts it exactly.

## Traps found 2026-12-09
- **Seeker Connect 0.2.0 crashes on a pushed screen:** Fabric measures its ComposeView before it is attached, and Compose throws "Cannot locate windowRecomposer". Fixed by the patch in D-011; a clean `npm ci` must print that the patch applied.
- **`uiautomator dump` fails ("could not get idle state") on any screen that changes every second**, such as the charge countdown. The e2e reads that screen from a screenshot with `zbarimg` (installed in CI from `zbar-tools`) instead.
- **The CI emulator sometimes throws launcher ANR dialogs** (`com.android.launcher3`). The e2e dismisses them; a run with a dozen of them is an emulator flake, so re-run the failed job before debugging.
- **`/api/charge` wants `naira` as a string** (`"7500"`), or it answers `bad_price`.
- **Vercel:** the project's Root Directory is `server`, so CLI deploys run from the repo root (with `.vercel/` copied there, gitignored). Running `vercel deploy` from `server/` fails with "server/server does not exist".
- **`/api/rate` sends no CORS header**, so the till shows "no rate" in a browser render. Android isn't affected.
- **expo-camera 58.0.14** (SDK 58's version): `CameraView` with `barcodeScannerSettings={{barcodeTypes:['qr']}}`, `onBarcodeScanned`, `active`, `enableTorch`, `onMountError`; `useCameraPermissions()` returns `[status, request]`. The config plugin takes `cameraPermission`, `microphonePermission: false`, `recordAudioAndroid: false`.
- **The VPN doesn't explain slow server calls:** with it on, the connect alone took 1.5–4 s. Keep it on for npm installs only.

## Burner wallet and Fake Wallet with a fixed key (2026-12-09)
- **Burner:** `GKntGsNcSwiUPmtrz6LnHfBugdykJ2ewR5Vsh6n43qxe`. The secret lives only in `~/.config/quits/burner.json` (Solana CLI format) and `burner.b58` on the builder's Mac (mode 600), and in the GitHub Actions secret `QUITS_BURNER_KEY`. Never in the repo, never printed.
- **Test shop:** `n3yffZnB52bdNoEeBNSueSn6i68JajhkKbQVvHMp9Dv`, the receiver of the manual real-sale run (`workflow_dispatch` with `real_sale`). Its key is only in `~/.config/quits/shop.json` (mode 600).
- **Merchant test wallet:** `GUoRK3XdTULbj1Z3XCdsB49hBSMVbWjLc7Bg7T3YHT8T`, created 2026-12-09 for the manual `open_account` run: it held 0.004 SOL (sent from the burner, tx `ffwa6VgCDTenohEPnzuuz5tks6bao7JWc2rMPDvheXzCeNnGwChHgVLTDQV44dSFG1Pf7gmFjk7GaZiBR45UCEo`) and no USDC account. Its key is only in `~/.config/quits/merchant.json` and `merchant.b58` (mode 600) and the GitHub secret `QUITS_MERCHANT_KEY`.
- **Fake Wallet v2.1.1 takes a fixed key at build time:** `android/fakewallet/build.gradle` reads `privateKey` from `fakewallet/local.properties` into `BuildConfig.PRIVATE_KEY`, and `authorize` uses it for account 0 (`getOrInsertKeypair`). A base58 64-byte Solana secret works; it reads the first 32 bytes. Flavors: `v1` and `legacy`; build `:fakewallet:assembleV1Debug` with JDK 17 from `android/`.
- **The key-carrying Fake Wallet APK must never be uploaded** as a CI artifact; the workflow keeps it in `build/`.
- **Seeker Connect 0.2.0 reports a wallet that signed but did not submit as `request-declined`**, the same code as a refusal (seen with Fake Wallet's "simulate transactions not submitted", run 48323844923), and shows its own "Request declined" card a moment after the hand-back. The checkout's words for that code must be true of both: "Your wallet turned it down. Nothing was sent."
- **Token account rent on mainnet is 1,488,440 lamports, not 2,039,280.** Read from the E-006 sale's balances (2026-12-09). Never hard-code rent; read it from the transaction or `getMinimumBalanceForRentExemption`.
- **The Memo program logs two lines:** `Program log: Memo (len 33)` and then `Program log: <text>`, unquoted. Parsers that expect `Memo (len N): "<text>"` read nothing (E-006).
- **Jupiter's swap needs the payer's own USDC account even when `destinationTokenAccount` is the shop's.** The swap instruction lists it (account 3 of ~26), with shared accounts on or off; without it Jupiter fails with custom error 6025. Corrects an earlier line here that said the swap never touched it. It is empty after the swap, so a `closeAccount` appended after the swap returns its 1,488,440 lamports to the payer in the same transaction, and the shop still gets the exact USDC: verified for SOL input only (E-007). Unverified for token inputs: no recent WIF/BONK/JUP signer lacked a USDC account.

## Traps found 2026-12-09 (UI pass)
- **A transaction read at screen load goes stale.** A blockhash is accepted for about a minute; the till's open-account step signed one fetched at load and Solana refused it (`BlockhashNotFound`, run 48378297505). Fetch the transaction at the tap, as the checkout does.
- **Android draws a one-side dashed border unreliably.** Draw dashes as an SVG line (`Perforation` in `app/features/charge/paper.tsx`).
- **Wireless debugging needs the phone on Wi-Fi.** A phone sharing its own hotspot can't use it. On Xiaomi HyperOS: Developer options open by tapping "OS version" 7 times; they live under Settings → Additional settings; "Install via USB" and "USB debugging (Security settings)" may require a Mi account.
- **Mainnet rent fell (seen 2026-12-10, epoch 1110).** `getMinimumBalanceForRentExemption(165)` returns 754,475 lamports (was 1,488,440 on 2026-12-08); `(0)` returns 329,600. The server reads rent live (D-013), so the shop's deposit and the payer's SOL needs adapt; the 1,488,440 in server tests is a fixture, not the chain.

## Traps found 2026-12-10 (real phone, real wallets)
- **HyperOS refuses `adb install`** (`INSTALL_FAILED_USER_RESTRICTED`) without a Mi account. Push the APK to `/sdcard/Download` and install it from the Files app.
- **HyperOS freezes background apps.** The dev client loses Metro and falls back to its launcher. Re-run `adb reverse tcp:8081 tcp:8081` and reopen `quits://expo-development-client/?url=http%3A%2F%2Flocalhost%3A8081`.
- **Phantom on Android connects but never shows Quits' signing requests** (D-018), and it blocks both vercel.app origins for Solana Pay.
- **Solflare flags domains it doesn't know.** It showed a scam warning for quits-flax.vercel.app (D-019). It also shows "No change" in its preview for unverified domains and for transactions it can't sign.
- **Android's wallet chooser can hand back a different account** from the one connected. Payments check the answering account and say so (`WrongAccountError`, f4f0ef8).
- **Seeker Connect shows its own dialogs** ("Request declined", "Connection lost") over the app. The e2e closes them with Close, or with Back when OCR misses the button.
- **A charge QR that carries the shop's name is dense.** zbar can't read it from a full-size 1080 px emulator screenshot, but reads it at half size (run 48586193645).
- **expo-audio's config plugin adds RECORD_AUDIO and foreground-service permissions by default.** Pass `recordAudioAndroid: false, enableBackgroundPlayback: false`.

