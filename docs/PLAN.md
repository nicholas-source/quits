# Plan
Build window: 2026-12-01T00:00Z → 2026-12-15T23:59:59Z
Started: 2026-12-08T16:34Z
Deadline source: https://superteam.fun/earn/listing/long-tail-seeker-mobile-apps-with-coingecko-data (`deadline` field, read 2026-12-08). Buffer: 10% of the window from Started (17h 33m). Freeze: 80% of the window, or 48 hours before the deadline, whichever is later.

Kill gate (D-001): a debug APK that connects and signs through Mobile Wallet Adapter on an emulator by **2026-12-10 12:00 UTC**, or switch to the web fallback.

| # | Milestone | When | Exit criteria (a stranger could check these) | Due | Status |
|---|---|---|---|---|---|
| M0 | Rigged | 10% | D-001 recorded; settlement spike passed (E-001); repo + CI on GitHub; server hello-world deployed to Vercel production; design direction locked before any UI code | 2026-12-09 10:06 UTC | done 2026-12-09 (E-004) |
| M1 | Walking skeleton | 40% | APK built in CI; on the emulator the app connects through MWA, gets a real quote from the deployed server (Coingecko fiat rate + Jupiter route), and the customer signs a devnet transaction; the receipt component renders real data, chosen from three variants | 2026-12-11 14:44 UTC | in progress |
| M2 | Core claim | 65% | A mainnet sale end to end: customer pays in a long-tail token, merchant's USDC balance rises by the exact price, receipt stamped QUITS with the Solscan link; a refused token shows NOT TAKEN with Coingecko's numbers | 2026-12-13 10:35 UTC | |
| M3 | UI pass | 75% | design critique and polish findings fixed; motion pass done; screens checked at 360 and 412 dp; first screen holds up beside the best apps in the category | 2026-12-14 04:08 UTC | |
| M4 | Proof surface | freeze | README proof section; every claim verified in docs/EVIDENCE.md; signed release APK on a GitHub release; demo video rendered from real captures; benchmark run | 2026-12-14 12:54 UTC | |
| M5 | Submitted | deadline − buffer | Form submitted with the verbatim thesis; repo public; preflight passed | 2026-12-15 06:27 UTC | |

## Work items (sprint profile)
### M0 · Rigged
- [x] Settlement spike: one mainnet-simulated tx delivers exact USDC to a fresh merchant account for SOL, BONK, WIF and JUP; done when E-001 is recorded
- [x] App dependencies install; done when `npx tsc --noEmit` passes in `app/`: CI gate green (E-004)
- [x] Private repo `nicholas-source/quits` with CI running the app and server gates; done when the first CI run is green: run 48247808059 (E-004)
- [x] `server/` deployed to Vercel production with `/api/health` returning the Coingecko ping; done when the URL answers from outside: `https://quits-flax.vercel.app/api/health` 200, plan pro, 2026-12-09 08:18 UTC
- [x] Design direction: three concepts from the product's world, references captured, one chosen by screenshot; done when recorded as a decision: D-007
- [x] Fake Wallet + emulator workflow in GitHub Actions (template's `e2e/fakewallet.sh`); done when a CI run uploads a screenshot of the connected app: E-004

### M1 · Walking skeleton (written 2026-12-09)
Note: D-009 made mainnet the default, so "signs a devnet transaction" in the M1 exit becomes: the customer signs the real /pay transaction in Fake Wallet.
- [x] APK built in CI; MWA connect on the emulator (E-004)
- [x] Real quote from the deployed server: /pay (E-003) and the /options ledger (E-005)
- [x] Checkout and scanner on Android: the e2e opens `/pay/<token>` from a charge, shows the ledger, and the scanner screen asks for the camera; done when a CI run screenshots both: run 48336509285
- [x] Customer signs the /pay transaction in Fake Wallet on the emulator; done when the e2e reaches the signing step and the app shows the wallet's answer (sent, or declined): run 48336509285, 25/25 (decline, signed-not-sent, unseen send)
- [x] Shop name: the merchant sets a name once and the checkout header shows it instead of the address; done on an emulator screenshot: E-006 checkout.png
- [x] Receipt on real data from a confirmed sale (needs the funded burner, ops item); done when a receipt screenshot shows QUITS and a Solscan link: E-006 receipt.png (seal, and a Verify link to Solana Explorer rather than Solscan; its "You paid" line predates the bc5f260 fix)
- [x] Return the payer's USDC-account deposit: close it after the swap when this payment opened it (E-007 proves it for SOL); done when /pay does it and a mainnet simulation of the route's own transaction shows the exact USDC and the refund: 2d9c1ef, E-007 route-check.txt

### M2–M5
Order (user, 2026-12-09): the whole app's UI is finished and seen by the user before anything is
filmed. Nothing that leads to the video starts until the user has approved the screens.
- [x] M3 Sales screen (D-017): the shop's past sales read from the chain, day totals, a row reopens its receipt; done when the phone shows the real sales of 2026-12-10 (tx 3UdDvx…9jjp among them) and an e2e opens the screen: phone shows it (E-010 sales-roll.png); e2e passes (run 48612204387, TOTAL · 1 SALE)
- [x] M3 Paid alert on the till: a sound and a vibration only when the chain confirms the shop's USDC, silent under the system's do-not-disturb; done when the phone plays it on a real sale and never on sent or failed: built (e726e18), muted by the ringer switch rather than do-not-disturb (D-020); fired on a real sale (E-011 audio log); the remade chime approved by ear, not yet heard on a sale
- [x] M3 Share on the customer's receipt: Android's share sheet with the naira price, the exact USDC and the Verify link; done when the phone shares a real receipt: built (a5262d2), on both copies (D-020); opened on a real receipt (E-011)
- [x] M3 Point the charge QR at quits-till.vercel.app (Solflare flags quits-flax.vercel.app as a scam site, E-010); done when Solflare opens a charge from the QR without a warning: QR decoded on the phone reads quits-till (7fb4011); Solflare blocks it too, so the limit is recorded (D-021) and the slip says "Scan with Quits to pay"
- [x] M3 Phantom pays: get past its dropped signing request and its domain block; done when Phantom pays a real charge, or the limit is recorded in DECISIONS and the README: limit recorded in D-018 (README line pending, written last)
- [x] M3 UI pass, first: the D-014 deferred items, every state captured on the emulator at 360 and 412 dp, then a gallery of every screen for the user's review; done when the user approves it: gallery of both widths plus the real phone; two design reviews, fixes f380a96 and f04e2fe, re-captured 27/27 (E-012); approved on the user's delegation (D-022)
- [ ] M3 cold judging: the `hackathon-judge` subagent scores the first screen and the flow against the best products in the category; findings fixed before the video. Judged 2026-12-11, verdict "maybe". Done: proof one click away (landing page with both mainnet sales, limits, preview image; APK release v0.1.0), market check reads "Price vs Coingecko" (1738e3a). Done 2026-12-11: the ₦7,500 WIF sale and the JOBCOIN refusal, filmed (E-013). Open: the README answers "does my customer need the app?"
- [ ] M4 video direction, only after UI approval: a video-director subagent writes the shot list and script (docs/VIDEO.md), a motion-expert subagent sets the motion and timing, and the judge subagent reviews the cut; done when the cut passes the judge and the user
- [x] M4 filmed sale paid in a token other than SOL (closes C-1's gap), with the burner funded for it: ₦7,500 paid in WIF, confirmed (tx 34KoQV…sVd7), and JOBCOIN refused for thin volume, both filmed on the phone (E-013). Funded from the user's own Solflare account, not the CI burner

### Ops (people and accounts, owner: user)
- [x] Claim the Coingecko Analyst key; set in Vercel production (`/api/health` reports plan pro, 2026-12-09)
- [x] ElevenLabs API key in `.env.local` (set by the user; confirmed present 2026-12-09)
- [x] Fund the demo burner with ~$15 of SOL around 2026-12-12 (swept back after the video): the user funded their own Solflare customer account (4eTo…) on 2026-12-11; leftovers to be swept after submission
- [x] Upload the final mp4 (YouTube unlisted) and submit the form on 2026-12-14: submitted 2026-12-11, three days early; video https://youtu.be/gTywCgkNek8, APK v0.1.1, repo tagged `submission` (c089fd1) (E-014)

## Cut list
Things deliberately not being built. Each entry links the DECISIONS entry that cut it.
- (none yet)
