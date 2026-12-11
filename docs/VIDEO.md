# Video: shot list and narration
_Draft 1, 2026-12-11. Director pass. Motion and timing pass next, then the judge._

**Intent:** show one real ₦7,500 sale paid in WIF on mainnet, and one real token Coingecko refuses, so a judge sees "any token, exact USDC, or no sale" happen on a phone, not described.

**Length:** target 2:48 (hard limit 3:00). App on screen at 0:06. Wallet flow at 1:18–1:34.

**Sources:** **P** = phone screen recording filmed today (Redmi Note 11, Solflare, mainnet). **PS** = existing real-phone screenshot (E-010, E-011). **CI** = CI emulator footage or screenshot (E-012, runs 48735773885 / 48735774174). **B** = stock B-roll. **G** = title card or caption only, no app picture.

**Claim status:** every narration line and caption maps to a row in the EVIDENCE claims table, or is marked **[pending: filmed today]** (true only once today's footage shows it) or **[needs claim row]** (true in the code, but no claims-table row yet; add the row before publishing). Square brackets like `[5.48xxxx]` are figures read off today's footage. Never type them in ahead of time.

## Beats

| # | Time | Picture | Src | Narration (VO) | On-screen caption (for muted viewers) |
|---|---|---|---|---|---|
| 1 | 0:00–0:06 | Lagos market stall, a shopkeeper handing over goods, a phone on the counter. No phone screen visible. | B | A shop in Lagos prices everything in naira. Its customer holds WIF, not dollars. | A shop prices in naira. The customer holds crypto. |
| 2 | 0:06–0:16 | Hard cut to the till: keypad, thumb types 7 5 0 0. The naira figure grows. | P | This is Quits, a till for Android. Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn't happen. | **Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn't happen.** (C-1) |
| 3 | 0:16–0:26 | Tap Charge. The dial starts and the slip prints: SHOP GETS [5.48xxxx] USDC, QR, "At ₦[1,36x.xx] per USDC · Data by Coingecko", clock counting down from 2:00. | P | Coingecko's naira rate turns the price into an exact USDC amount. The price holds for two minutes. | ₦7,500 → [5.48xxxx] USDC, fixed · Data by Coingecko [pending: filmed today] · price holds 2:00 [needs claim row] |
| 4 | 0:26–0:38 | Customer side: Quits scanner reads the slip. The checkout loads: "Kemi Provisions asks you to pay ₦7,500", then the token list priced line by line. | P | The customer scans it with Quits. Quits reads their wallet and prices every token they hold. | Scanned with Quits. Customers pay inside the app today. (C-5) |
| 5 | 0:38–1:04 | **Slow.** Customer taps `[THIN]`. Hold 2 s on the line. The NOT TAKEN stamp lands. Push in on the reason: "Can't pay: 24 h volume $[x] is under $100000". Hold 3 s. Then pull back to the list, nothing signed, Pay not offered for it. | P | First they try `[THIN]`. *(pause 1 s)* Quits says no. *(pause 1 s)* Coingecko shows `[x]` dollars traded in the last day. Quits wants a hundred thousand before a token can pay. *(pause)* Nothing was signed. Nothing left the wallet. | NOT TAKEN · `[THIN]` traded $[x] in 24 h · minimum $100,000 · Data by Coingecko [pending: filmed today] |
| 6 | 1:04–1:18 | Customer taps WIF. The slip tears in: PAYING WITH WIF, [amount] WIF, "At most [y] ([z]% more) if the price moves", green "Fair price. [p]% [above/below] the Coingecko market. Route by Jupiter". | P | WIF passes. Jupiter's route is within `[p]` percent of the Coingecko price. The shop's amount is fixed. Only the WIF can move, and the slip shows the most it can be. | Fair price: [p]% vs Coingecko · Route by Jupiter · a route over 2.5% above market is refused [pending: filmed today; 2.5% needs claim row] |
| 7 | 1:18–1:34 | Thumb on "Pay [amount] WIF · Opens your wallet · one signature". Solflare's signing sheet over Quits. Approve. Back in Quits: sending, then waiting for the chain. | P | One tap opens their wallet. Solflare asks for one signature. That one transaction swaps the WIF and pays the shop. | Solflare · Mobile Wallet Adapter · one signature (C-2) |
| 8 | 1:34–1:50 | The till: the dial turns to "Paid in full" with the chime (sound up in the mix) and the gold seal. Receipt: ₦7,500 received, [5.48xxxx] USDC read from chain, Customer paid [amount] WIF, Price vs Coingecko [p]% · fair. | P | The till waits for Solana to confirm. Then it chimes. The receipt shows the USDC the shop's account actually received. | Confirmed on Solana · ₦7,500 received · [5.48xxxx] USDC, read from chain [pending: filmed today] |
| 9 | 1:50–1:56 | Back to the Sales screen: today's total, the WIF sale on top of the two ₦100 SOL sales. | P | The sales list is read from the chain too. | Sales, read from Solana (E-010) |
| 10 | 1:56–2:08 | Three stamped slips, 4 s each: EXPIRED ("This price no longer holds"), NOT SENT ("Your wallet didn't send it. Nothing left your wallet."), signed but not sent. | CI | If the price runs out, or the wallet doesn't send, the slip says so. A sale never shows as paid until it is. | Emulator footage, CI run 48735774174 · Expired · Not sent · Signed, not sent |
| 11 | 2:08–2:28 | Simple diagram card over a dimmed receipt: naira → Coingecko rate → USDC; token → Jupiter ExactOut → shop's USDC account; wallet ↔ app over MWA. Logos as text, no animation tricks. | G | How it's built. Coingecko gives the naira rate, each token's price, and the trading volume. Jupiter's ExactOut swap fixes what the shop receives, so only the customer's side moves. The wallet connects over Solana Mobile Wallet Adapter and Seeker Connect. The keys stay on our server, not in the app. | Coingecko: rate, prices, volume · Jupiter ExactOut · Solana MWA + Seeker Connect · no API key in the APK (C-8) |
| 12 | 2:28–2:36 | Card: currency list (rand, peso, rupee, rupiah, dong, lira, real…) and the limits line. | G | Next: more currencies than naira. Coingecko already prices the rand, the rupee and the peso. | Next: ZAR, PHP, INR, IDR, VND, PKR, BRL, ARS, TRY (C-3) · Today: pay inside Quits, Solflare only, not audited (C-5, C-7) |
| 13 | 2:36–2:48 | Solana Explorer on the phone or desktop: today's WIF transaction, success, the shop's USDC account +[5.48xxxx], memo `Quits 7500NGN … fair [n]bps` highlighted. End on the thesis over it. | P (or desktop capture) | On Solana, the memo says fair, and the shop got [five point four eight] USDC. Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn't happen. | memo: fair [n]bps · shop +[5.48xxxx] USDC [pending: filmed today] · then the thesis (C-1) · github.com/nicholas-source/quits |

Mix notes: no music under beat 5; let the stamp and the silence carry it. The chime in beat 8 is the only sound effect. Captions sit above the phone, never over the numbers they repeat.

## Narration
**Words:** about 313 (beats 1–13, figures spoken as words; the exact count moves with the filmed figures). **At 150 wpm:** about 2:05 of speech, leaving about 43 s for the beat-5 pauses, the chime, and the hold on the Explorer memo. Re-time against the ElevenLabs render; if it runs long, cut beat 9's line first, then beat 10's second sentence.

ElevenLabs: one steady, unhurried voice, no "announcer" lift. Generate beat 5 as its own clip so the pauses are exact.

## Shoot today on the phone (in this order)
Screen record at native resolution, do-not-disturb on with media sound allowed, so no notification shows; ringer on and media volume up (D-020: a silent ringer mutes the chime), battery over 50%, clock visible. Record the till and the customer as separate takes; keep every take whole.

1. **Till, charge ₦7,500.** Keypad from empty → 7500 → Charge. Visible: the naira figure, the dial and clock, SHOP GETS [USDC] on the slip, "At ₦… per USDC · Data by Coingecko", "Scan with Quits to pay".
2. **Customer scans in Quits.** The scanner reading the till's slip (film the till phone's screen through the customer device, or see open question 1). Visible: checkout header "Kemi Provisions asks you to pay", ₦7,500, "The shop gets exactly … USDC", the token list with prices, the clock.
3. **Refusal of `[THIN]`.** Tap it; hold the frame 3 s after the stamp. Visible: NOT TAKEN, and the reason with numbers ("24 h volume $… is under $100000"). Do not pay. If the reason reads "Coingecko has no price for this token", it is the wrong token for this beat (no numbers): stop and pick another.
4. **WIF selected.** Visible: PAYING WITH WIF, amount, "At most … if the price moves", "Fair price. …% … the Coingecko market", "Route by Jupiter · Data by Coingecko", the Pay button.
5. **Wallet.** Tap Pay; Solflare's sheet; approve. Visible: Solflare's sheet over Quits, one transaction. Keep the seed phrase, PIN and any balances outside Quits off screen.
6. **Till confirms.** The till recording running across the confirmation, sound on. Visible: Paid in full, the chime (audible in the recording; also log it, it closes the E-011 open item), the receipt with ₦7,500 received, the USDC read from chain, Customer paid … WIF, Price vs Coingecko … fair.
7. **Customer copy.** The customer's receipt and Share (2 s, cut if unused).
8. **Sales screen.** The WIF sale at the top, the total.
9. **Explorer.** Tap Verify on the receipt (or open the signature on explorer.solana.com). Visible: Success, the shop's USDC account balance change, the memo line `Quits 7500NGN … fair …bps`. Scroll slowly; hold 3 s on the memo.
10. **Safety take.** If time allows, a second ₦7,500 sale in BONK, same shots 2–6, in case the WIF take has a flaw.

After the shoot: save the signatures, the reason text and the receipt figures into a new EVIDENCE entry, and update C-1 and C-6 before the video is published.

## Open questions
1. **One phone or two?** The E-010/E-011 sales ran on one Redmi with two Solflare accounts. Beat 4 needs the customer to scan the till's slip. A second Android phone for the customer (or the till on a second device) makes beats 2–8 real without cuts. Which device is available?
2. **Which thin token `[THIN]`?** It has to be listed on Coingecko with under $100,000 of 24 h volume, sit among the wallet's first 50 holdings, and be bought into the customer's Solflare account before the shoot (a small amount from the burner budget). User picks and approves the spend.
3. **WIF or BONK** as the hero token? WIF is the draft. The burner needs enough of it for ~$5.50 plus the "at most" margin and fees.
4. **Claims rows to add** before publishing: the $100,000 volume minimum, the 2.5% route limit, the 2:00 price hold (all in code: `server/lib/fairness.ts`, `charge-client`), and today's sale and refusal.
5. **Beat 12 limits line:** the brief allows leaving D-021 out unless it is shown. Beat 4 shows Quits scanning, so the draft names it in captions only, not in the voice. Keep, or also say it aloud?
