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
