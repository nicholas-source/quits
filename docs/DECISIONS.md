# Decisions
Append-only. To change a decision, add a new entry that supersedes it.

## D-001 · Build Quits, a native Android POS, for the Seeker Mobile Apps track · 2026-12-08 · accepted
**Context:** Long Tail (Coingecko API × Superteam) has five tracks with the same USDC for places 1–3. One project may enter one track.
**Decision:** A native Android point-of-sale app. The merchant prices a sale in local fiat; the customer pays with any Solana token; one transaction swaps through Jupiter (ExactOut) and delivers the exact USDC price into the merchant's token account. Coingecko supplies the fiat rate, the liquidity gate and the market price the route is checked against.
**Alternatives:** The same backend behind a web POS (Consumer Apps track). Rejected as the primary because a native app uses the phone itself as the terminal (camera, haptics, notifications, wallet in the pocket). It stays the fallback, since the server and Coingecko logic carry over unchanged.
**Consequences:** Native Android, built from the official Solana Mobile template; MWA signing; no API key in the APK (server proxy). Revisit if the kill gate fails: no debug APK that connects and signs through MWA on an emulator by 2026-12-10 12:00 UTC → switch to the web POS.
**Evidence:** E-001 (settlement simulation). Track rules: https://superteam.fun/earn/listing/long-tail-seeker-mobile-apps-with-coingecko-data

## D-002 · Name "Quits" and the one-line claim · 2026-12-08 · accepted
**Decision:** Name: Quits. Claim, verbatim everywhere: "Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn't happen."
**Alternatives:** Tare (obscure word), Kilter (close to the KILT protocol). Sanwo, Kowri and Owo were taken in the same category (payments, finance, a Solana token).
**Consequences:** "Full price" is defined by Coingecko's rate at quote time. That's stated in the subtitle. A failed transaction still costs the customer a network fee, so the claim says "the sale doesn't happen", not "nothing moves".
**Evidence:** name search on GitHub, the Coingecko token search and the web, 2026-12-08.

## D-003 · Expo (template expo-kit-minimal) over Kotlin · 2026-12-08 · accepted
**Decision:** Start from `npx solana-mobile@0.6.0 create --template expo-kit-minimal`: Expo SDK 58, React Native 0.88, Solana Kit 8, Seeker Connect. The unmodified template is the first app commit, so anyone can diff our work against it.
**Alternatives:** kotlin-compose-minimal. Rejected: TypeScript shares types with the server, and the Remotion video tooling is React too.
**Consequences:** Expo prebuild produces the native Android project; APKs are built in CI, so the dev machine needs no Android SDK.

## D-004 · The server builds the transaction; the app only signs it · 2026-12-08 · accepted
**Decision:** `server/` (Vercel) gets the Jupiter ExactOut quote and `/swap-instructions` with `destinationTokenAccount` = the merchant's USDC ATA. It adds an idempotent ATA-create instruction (carrying the Solana Pay reference key as a read-only account) and a memo, then compiles a v0 transaction with the route's lookup tables. The app receives it base64, the customer signs through MWA, and the app or server sends it.
**Why:** The Coingecko key stays on the server. The fair-price and liquidity checks run where the transaction is built, so a refused token can never produce a signable transaction.
**Evidence:** E-001. The Memo program rejects non-signer accounts (MissingRequiredSignature), so the reference key cannot go in the memo (see CONTEXT traps).

## D-005 · Demo video produced without the user on camera · 2026-12-08 · accepted
**Decision:** Captures come from a GitHub Actions Android emulator driven by a script, with Fake Wallet. The film is composed in Remotion, voiced with ElevenLabs and finished with ffmpeg. A mainnet sale uses a burner wallet the user funds (~$15); leftovers are swept back after filming. The user uploads the video and submits the form.
**Consequences:** The emulator test wallet must load a fixed burner key for the mainnet take. That is unverified (open question in STATE). Fallback: devnet app flow plus a mainnet sale sent from the same server path, labelled as such.

## D-006 · Customer flow: Quits checkout plus any-wallet fallback · 2026-12-08 · accepted
**Decision:** The merchant's QR carries a Solana Pay transaction-request link. Opened in the Quits app on the customer's phone, it shows the token ledger (each held token priced in what it pays, checked against Coingecko, refusals with the reason), and the customer signs once through MWA in their own wallet. Scanned by any other Solana Pay wallet, the server picks the cheapest fair token the customer holds and returns that transaction directly. The demo video shows the Quits checkout.
**Alternatives:** A, Quits on both phones only (excludes customers without the app). B, plain Solana Pay only (loses the token list and the visible refusal).
**Consequences:** One server path builds both. The design shows a refusal at sign time (price moved), since the ledger already hides refused tokens before the customer chooses.
**Evidence:** independent design review, 2026-12-08 (flagged that a Solana Pay QR opens the wallet, not our token list); user chose C.

## D-007 · Design direction locked: v3 "till that prints" · 2026-12-08 · accepted
**Decision:** The v3 comp (kept outside the repo) is the design. Its system is in `DESIGN.md`: obsidian and molten light at night, warm paper by day, Geist numerals, one ember accent, and the paper slip as the signature (the QR prints on it, it becomes the sealed receipt, and a refusal stamps it NOT TAKEN).
**Alternatives:** v1 (receipt-book skeuomorph, not premium enough in review) and v2 (darker card stacks, which read as a generic crypto wallet).
**Consequences:** The slip motion (print, seal, tear) is built early, because the design review flagged it as unproven. The till keypad must not read as a wallet's send screen: the slip and the light carry the identity there.
**Evidence:** independent design review, 2026-12-08, v3 scores: thesis visible 9, first screen 7.5, premium 7.5. All of its findings were fixed in the comp. The render is kept outside the repo.

## D-008 · A plain wallet pays with the first fair token, not the cheapest · 2026-12-08 · accepted
**Decision:** When a wallet other than Quits scans the code and sends only its account, the server tries the customer's tokens in a fixed order (USDC, SOL, BONK, WIF, JUP, SKR, POPCAT), at most three, and returns the first that passes every check: Coingecko fairness (within 2.5% of market, $100k 24 h volume, price under 10 min old), balance, and a mainnet simulation. The Quits checkout still lets the customer choose.
**Alternatives:** The cheapest fair token across everything held (D-006's wording). It needs a Coingecko price per held token, and keyless Coingecko allows one address per call and returned 429 on the fourth call in a minute.
**Consequences:** Partly supersedes D-006's "cheapest fair token". Revisit once the Analyst key is in Vercel: then the server can price every held token and pick the cheapest.
**Evidence:** keyless token_price limit and the 429, curl 2026-12-08; E-002.

## D-009 · The app's default network is mainnet · 2026-12-08 · accepted
**Decision:** The app's network list starts with Solana mainnet (`api.mainnet-beta.solana.com`), then devnet, localnet and testnet. The till, the checkout and the status read-back all act on mainnet.
**Alternatives:** Keep the template's devnet default. Every payment the server builds is a mainnet transaction (Jupiter routes and mainnet USDC exist only there), so a wallet left on devnet would be asked to sign for the wrong cluster.
**Consequences:** The e2e cluster step now switches back to mainnet instead of devnet. Balance reads in CI use the public mainnet RPC, which is rate-limited; if that flakes, give CI its own RPC through an env var, never a bundled key.
**Evidence:** app gate 2026-12-08 (vitest 91/91, lint and tsc clean), commit c21fac5.

## D-010 · The checkout ledger answers within 10 s and prices at most 50 holdings · 2026-12-09 · accepted
**Decision:** `/options` runs every step against one 10 s deadline. Known tokens (USDC, SOL and the D-008 order) are priced first, then other holdings up to 50 in total; Coingecko batches go out in parallel. Anything not reached in time is shown as "Not checked", never as refused or fair.
**Alternatives:** Price every holding. Wallets with hundreds of tokens took 14–39 s because the batches ran one after another, past what a customer at a till will wait.
**Consequences:** A long-tail token past the 50th is not offered until the customer chooses it. Revisit if a demo wallet needs it.
**Evidence:** E-005; server tests 69/69 (commits 51933be, 3beb848).

## D-011 · Patch Seeker Connect 0.2.0 instead of waiting for upstream · 2026-12-09 · accepted
**Decision:** `app/patches/@solana-mobile+seeker-connect-react-native+0.2.0.patch`, applied by `postinstall: patch-package --error-on-fail`, wraps the Compose button in a FrameLayout that adds the ComposeView only while attached to a window.
**Alternatives:** Drop the Seeker Connect button for a plain one, which loses the native Seeker sign-in; or wait for an upstream fix with no date.
**Consequences:** Pinned to 0.2.0: an upgrade must re-check or drop the patch. The pushed checkout screen no longer crashes with "Cannot locate windowRecomposer".
**Evidence:** E-004 (logcat clean), commits b58349f, d8d7c35.

## D-012 · The signing e2e runs on a burner key and never sends · 2026-12-09 · accepted
**Decision:** CI builds Fake Wallet v2.1.1 from source with the burner key (secret `QUITS_BURNER_KEY`). The e2e pays a fresh ₦100 charge for another shop and answers the wallet three ways: decline, sign but fail to submit, and sign and claim a send that never happened. The checkout must say nothing was sent, show the wallet's error, and keep the claimed send unconfirmed with no receipt while the server still reads the charge as waiting. Nothing reaches the chain. Without the secret, the stock wallet is used and the section prints SKIP rather than passing.
**Alternatives:** Send a real payment each run: it would spend funds every push and add nothing a single filmed sale doesn't prove. Patch Fake Wallet's database with `run-as`: it relies on the Room schema, not a supported input.
**Consequences:** Partly answers D-005's open question: the emulator wallet can load the burner key, which the mainnet video take also needs. The burner needs about $1 of SOL for CI; the user tops it up to ~$15 for the video.
**Evidence:** Fake Wallet source at v2.1.1 (`build.gradle`, `MobileWalletAdapterViewModel.kt` `getKeypair`); the CI run is pending.

## D-013 · Customers never pay account rent: the shop opens its own USDC account, a SOL payer's is closed after the swap · 2026-12-09 · accepted
**Decision:** The till asks the merchant to open the shop's USDC account once (after naming the shop, before the first charge), paid from the merchant's wallet through `GET /api/shop-account`. For a SOL payment that opens the payer's own USDC account (Jupiter's swap requires it), /pay closes it after the swap so the rent returns to the payer. Token payments keep Jupiter's setup as is.
**Alternatives:** The first customer pays the shop's account (the old behaviour: on a ₦100 sale it cost the customer more than the swap). Drop the payer's account creation (fails: Jupiter error 6025, E-007). Close it for every token (unproven: no token payer without a USDC account was found to simulate).
**Consequences:** A merchant needs about 0.0017 SOL before the first charge; without it the till says how much is missing and won't charge. The payment transaction still carries the idempotent create for the shop's account, because the reference key rides on it. Rent is read from the chain, never a constant.
**Evidence:** E-006 (the sale's balances), E-007 (simulations and /pay's own code on mainnet), `server/test/mainnet-pay.test.ts`.

## D-014 · Design-review dispositions for M1 · 2026-12-09 · accepted
**Decision:** Fixed now: merchant connect inline (the template wallet screen stays, reachable only by its deep link, for the wallet-protocol e2e); a payment that fails on chain returns the customer to the ledger, and a slow confirmation can be left; the Scan/Sign/Settled bar is removed (the till only sees confirmed transactions, so Sign could never light); Coingecko attribution is linked on the slip and under the token list; the shop's receipt is worded for the shop. Deferred to the UI pass (M3): the customer slip and NOT TAKEN rows, the day slip edge, the "at most" bound, distinct declined/not-submitted shapes, the name screen's keyboard clipping, empty and expired actions, captures at 360 dp.
**Exception (DESIGN.md):** USDC shows all six decimals on the till, slip and checkout, not two. "Exactly 0.073263 USDC" is the claim; rounding it would hide what is exact.
**Evidence:** the review report (14 findings) in this session; commits 35faa1f, 071f34a, fb5de37, 4fe8364.

## D-015 · The repo is public from 2026-12-09 · 2026-12-09 · accepted
**Decision:** The user made `nicholas-source/quits` public, ahead of judging, so Actions minutes on standard runners stop counting against the private-repo allowance ($6.55 of $12 used in nine days).
**Checked first:** a scan of all commits found no keys, no `internal/` files and no AI attribution; three messages were reworded for accuracy (map in `docs/evidence/sha-map.txt`). No workflow runs on pull requests, so a fork can't reach the secrets; secret-using runs need write access (push to main, workflow_dispatch); the workflow token is read-only. CI artifacts are now downloadable by anyone: the logcat and e2e logs of runs 48336582941, 48363540666 and 48336509285 contain no part of the burner key.
**Consequences:** competitors can read the code before the deadline. Every commit message, doc and evidence file is public from now on.

## D-016 · UI work moves to the user's phone over wireless debugging · 2026-12-09 · accepted
**Decision:** The UI pass and the video capture use the user's Redmi Note 11 (Android 13, HyperOS) running a development build over Wireless debugging, with the Mac and the phone both on an MTN MiFi. CI stays the gate and the 360/412 dp capture.
**Why:** a CI look costs 30–40 min; a dev build reloads a screen change in seconds, and real hardware is what the video should show. No cable fits the Mac (USB-C only) and the phone's hotspot can't host Wireless debugging. A local emulator was ruled out: about 8–10 GB on a disk with 39 GB free.
**Evidence:** run times of 48384050895 and 48391218147; adb 1.0.41 installed (Homebrew `android-platform-tools`).

## D-017 · Add a Sales screen for the shop · 2026-12-10 · accepted
**Decision (user, 2026-12-10):** Scope addition. The shop gets a Sales screen listing its past sales, newest first, with the day's totals. Each row shows the naira price, the token paid with, the exact USDC received and the time; a row reopens that sale's receipt with its Verify link. The till gets one entry point, kept away from the keypad and the charge button.
**Why:** each receipt showed once and was gone after Done, so a shop had no record of what it took. A point-of-sale app without one isn't usable for a day of trading.
**Source of truth:** the chain only. Rows come from the transactions into the shop's USDC account and their Quits memo. Nothing is stored on the server or the phone, so no row can exist without a transaction behind it.
**Not added:** a customer-side history. The customer's wallet already lists the payment, and their receipt links to it.

## D-018 · Phantom is a known limit; Solflare is the verified wallet · 2026-12-10 · accepted
**Decision (user, 2026-12-10):** Stop work on Phantom for the hackathon and record it as a limit. Quits is verified with Solflare (E-010). Revisit after judging.
**What was tried, on a Redmi Note 11 with HyperOS:** Phantom approves Quits' connection every time. A sign-and-send that followed about 50 ms after it was never received. With a 1.2 s pause inside the session (9597b87) Phantom received it (`onSignAndSendTransactionsRequest`, 15:51:59 UTC+1) and showed nothing, neither a signing sheet nor a decline, until the session dropped 90 s later. A sign-only request (`onSignTransactionsRequest`, 15:59:25) went the same way. Nothing was signed or spent. Separately, Phantom blocks quits-flax.vercel.app and quits-till.vercel.app as Solana Pay request origins ("Request blocked").
**Kept:** the pause, because it is what got the request delivered, and the emulator e2e passes with it (25/25, run on 1a7d260). The sign-only experiment was not committed.
**Consequences:** the demo and video use Solflare. The README states that Phantom does not yet show Quits' payment requests on Android.

## D-019 · The charge QR uses the free quits-till.vercel.app alias; no paid domain · 2026-12-10 · accepted
**Decision (user, 2026-12-10):** No paid domain. The server answers on a second free Vercel alias, quits-till.vercel.app, and the QR's link origin comes from the `PUBLIC_ORIGIN` env var. The old origin keeps working for codes already printed.
**Why:** Solflare showed a scam warning for quits-flax.vercel.app (E-010). A new alias has no history with the wallet's blocklist.
**Open:** whether Solflare scans the new alias without a warning (PLAN, M3 QR item).

## D-020 · The paid chime is muted by the ringer switch, not by do-not-disturb · 2026-12-10 · accepted
**Decision:** The till plays its paid chime through expo-audio with `playsInSilentMode: false`. A ringer on silent or vibrate keeps it quiet, and the vibration still fires. The chime plays only when the chain confirms the shop's USDC. A short payment keeps its error vibration and stays silent.
**Changes the plan:** the plan item said "silent under do-not-disturb". expo-audio exposes no do-not-disturb control, and whether Android's do-not-disturb mutes media sound depends on the phone's settings. Following the ringer is the nearest honest behaviour without a notification channel. Revisit if the user wants do-not-disturb specifically.
**Also:** Share appears on the shop's copy of a receipt too, not only the customer's, so a shopkeeper can send a receipt to a customer who asks.

## D-021 · Customers pay through Quits; Solflare's own scanner is a known limit · 2026-12-10 · accepted
**Decision (user, 2026-12-10):** The charge slip says "Scan with Quits to pay", no longer "or any Solana wallet". The demo and the video use the in-app path: the customer opens the charge in Quits, and their wallet signs over Mobile Wallet Adapter. The README names the limit. No paid domain (D-019), and no waiting on a report to Solflare.
**Why:** Solflare's own Solana Pay flow blocks the payment link as "Scam site detected" on quits-till.vercel.app too, on its first use (E-010 `solflare-scam-block-quits-till.png`), after it had blocked quits-flax.vercel.app. A new alias didn't help, so the block isn't tied to one address's history; its cause is unknown. The in-app path signed and confirmed a real sale with Solflare the same day (E-010, tx 3UdDvx…9jjp), so the claim holds where it is shown.
**Supersedes:** D-019's open question. The QR item in PLAN closes as a recorded limit.

## D-022 · The UI is approved after an independent design review, on the user's delegation · 2026-12-11 · accepted
**Decision (user, 2026-12-11):** The user handed the approval of the UI gallery to a reviewer subagent and to me: "let the subagent handle what you think I should here and fix or move on." An independent design reviewer (subagent, cold) read every captured screen at 360 and 412 dp against DESIGN-RULES.md and DESIGN.md and ranked 8 fixes. The three that broke the build rules (amounts that disagree with the exact figures, contrast on the grey light, a Coingecko figure without its credit) and four smaller ones were fixed and re-captured (E-012). With those in, the UI is approved and the cold judge comes next.
**Not fixed, on purpose:** the own-shop refusal stays a plain card rather than a stamped slip (cosmetic, and CI is the only place a customer pays with the shop's own wallet); the Coingecko link's underline is inconsistent between screens, and the reviewer's cause (Android dropping it on nested text) doesn't explain why the same code underlines on one screen and not another.
**Changes how money reads:** token amounts on screen and in shared receipts show every base unit up to 6 places, and 5 significant digits below 1, instead of 4 places. The "at most" bound is shown at least as precisely as the quote. Amounts in transactions are unchanged (integer base units).

