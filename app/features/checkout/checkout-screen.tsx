import { SeekerConnectError } from '@solana-mobile/seeker-connect-react-native'
import { getBase58Decoder } from '@solana/kit'
import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Linking, Pressable, ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { Primary, PrimaryButton } from '@/components/primary-button'
import { useSeekerWallet, WrongAccountError } from '@/components/seeker-wallet-provider'
import { day, fonts, light, night, Palette } from '@/constants/theme'
import { INK, INK2, INK3, Paper, PAPER_OK, Perforation, Stamp, WHY_BG, WHY_INK } from '@/features/charge/paper'
import { fetchStatus, LATE_MS, PayStatus, POLL_MS } from '@/features/charge/status-client'
import {
  CheckoutError,
  CheckoutErrorCode,
  checkoutErrorText,
  fetchLedger,
  Ledger,
  ledgerMayLand,
  Line,
  previewCharge,
  refusalText,
  requestPayment,
} from '@/features/checkout/checkout-client'
import { Receipt } from '@/features/receipt/receipt'
import { ShopHead } from '@/features/shop/shop-head'
import { formatBound, formatNaira, formatPremium, formatToken, formatUsdc } from '@/utils/money'

const COINGECKO = 'https://www.coingecko.com/en/api'

type Phase =
  | { kind: 'loading' }
  | { kind: 'ledger'; ledger: Ledger; note?: Note }
  | { kind: 'failed'; code: CheckoutErrorCode | 'connect'; detail?: string }
  | { kind: 'preparing'; ledger: Ledger; line: Line }
  | { kind: 'refused'; ledger: Ledger; line: Line; message: string }
  | { kind: 'signing'; ledger: Ledger; line: Line }
  | { kind: 'sent'; ledger: Ledger; line: Line; signature: string; sentAt: number; slow: boolean }
  | { kind: 'settled'; ledger: Ledger; status: Extract<PayStatus, { state: 'confirmed' | 'short' }> }

/** Why the customer is back at the ledger: a stamp word and the sentence under it. */
type Note = { stamp: string; text: string }

const DECLINED = new Set(['request-declined', 'cancelled', 'authorization-declined'])

function short(s: string): string {
  return `${s.slice(0, 4)}…${s.slice(-4)}`
}

function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The first line the customer would pay with: the cheapest fair route, else one still to check. */
function defaultLine(lines: Line[]): Line | null {
  return (
    lines.find((l) => l.verdict.ok) ?? lines.find((l) => !l.verdict.ok && l.verdict.reason === 'not_checked') ?? null
  )
}

function selectable(l: Line): boolean {
  return l.verdict.ok || l.verdict.reason === 'not_checked'
}

/**
 * The customer's side of a sale. Their own wallet connects, Quits lists every token it holds
 * priced for this charge (payable, or refused with the reason), and one signature pays. The
 * screen says paid only when the chain shows the shop's USDC arrived.
 */
export function CheckoutScreen({ token }: { token: string }) {
  const c = useColorScheme() === 'light' ? day : night
  const isDay = c === day
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { account, connect, disconnect, signAndSendBuilt } = useSeekerWallet()
  const preview = useMemo(() => previewCharge(token, (b) => getBase58Decoder().decode(b)), [token])

  const [attempt, setAttempt] = useState(0)
  const [stored, setPhase] = useState<Phase>({ kind: 'loading' })
  const [pick, setPick] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [connecting, setConnecting] = useState(false)

  // The ledger is read for the connected wallet, and again on retry. It is keyed on the address,
  // not the account object: the wallet hands back a fresh authorization after every payment, and a
  // re-read then would put the Pay button back over a sale already sent.
  const payer = account?.address
  // The shop's own wallet can't pay its own sale; nothing is asked of the server for it.
  const ownShop = !!payer && !!preview && payer === preview.merchant
  const phase: Phase = ownShop && ledgerMayLand(stored.kind) ? { kind: 'failed', code: 'own_shop' } : stored
  useEffect(() => {
    if (!payer || !preview || payer === preview.merchant) return
    let live = true
    fetchLedger(token, payer)
      .then((ledger) => {
        if (!live) return
        setPhase((p) => (ledgerMayLand(p.kind) ? { kind: 'ledger', ledger } : p))
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
      })
      .catch((e: unknown) => {
        if (!live) return
        setPhase((p) =>
          ledgerMayLand(p.kind) ? { kind: 'failed', code: e instanceof CheckoutError ? e.code : 'unexpected' } : p,
        )
      })
    return () => {
      live = false
    }
  }, [payer, preview, token, attempt])

  // The price runs out whatever else the screen says, so its clock stops only on a settled sale.
  const ticking = phase.kind !== 'settled'
  useEffect(() => {
    if (!ticking) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [ticking])

  // Once sent, ask the chain until the shop's USDC is read back (or it's clearly not coming).
  const sent = phase.kind === 'sent' ? phase : null
  useEffect(() => {
    if (!sent) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      try {
        const s = await fetchStatus(token, sent.ledger.usdcMicro)
        if (!live) return
        if (s.state === 'confirmed' || s.state === 'short') {
          setPhase({ kind: 'settled', ledger: sent.ledger, status: s })
          void Haptics.notificationAsync(
            s.state === 'confirmed' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error,
          )
          return
        }
        if (s.failedSignature === sent.signature) {
          // It landed and failed: the swap's checks stopped it, so no USDC moved. The ledger comes
          // back so the customer can try again while the price holds.
          setPhase({
            kind: 'ledger',
            ledger: sent.ledger,
            note: {
              stamp: 'FAILED ON SOLANA',
              text: 'Nothing reached the shop. Only the network fee was spent.',
            },
          })
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
          return
        }
      } catch {
        // A missed check is retried; the screen says "slow" if nothing lands in time.
      }
      if (!live) return
      if (!sent.slow && Date.now() - sent.sentAt > LATE_MS) setPhase({ ...sent, slow: true })
      timer = setTimeout(tick, POLL_MS)
    }
    timer = setTimeout(tick, POLL_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [sent, token])

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'))

  if (!preview) {
    return (
      <Frame c={c} isDay={isDay} grey>
        <Notice c={c} title="Not a Quits code" text={checkoutErrorText('malformed')} />
        <Foot c={c} primary={{ label: 'Back', enabled: true, onPress: back }} />
      </Frame>
    )
  }

  if (phase.kind === 'settled' && phase.status.state === 'confirmed') {
    return (
      <Frame c={c} isDay={isDay}>
        <Receipt
          c={c}
          naira={phase.ledger.naira}
          merchant={phase.ledger.merchant}
          ngnPerUsdc={phase.ledger.ngnPerUsdc}
          status={phase.status}
          action={{ label: 'Done', sub: 'Your receipt stays on chain', onPress: () => router.replace('/') }}
        />
      </Frame>
    )
  }

  const ledger = 'ledger' in phase ? phase.ledger : null
  const expiresAt = ledger?.expiresAt ?? preview.expiresAt
  const leftMs = expiresAt - now
  const inFlight = phase.kind === 'signing' || phase.kind === 'sent'
  const expired = leftMs <= 0 && !inFlight && phase.kind !== 'settled'
  const naira = ledger?.naira ?? preview.naira
  const usdcMicro = ledger?.usdcMicro ?? preview.usdcMicro
  const lines = ledger?.lines ?? []
  const chosen =
    phase.kind === 'preparing' || phase.kind === 'signing' || phase.kind === 'sent' || phase.kind === 'refused'
      ? phase.line
      : (lines.find((l) => l.mint === pick && selectable(l)) ?? defaultLine(lines))

  const retry = () => {
    setPhase({ kind: 'loading' })
    setAttempt((n) => n + 1)
  }

  const doConnect = async () => {
    setConnecting(true)
    try {
      await connect()
    } catch (e) {
      const declined = e instanceof SeekerConnectError && DECLINED.has(e.code)
      setPhase({
        kind: 'failed',
        code: 'connect',
        detail: declined ? 'You declined in your wallet.' : 'Your wallet could not connect.',
      })
    } finally {
      setConnecting(false)
    }
  }

  const pay = async (l: Line) => {
    if (!account || !ledger) return
    setPhase({ kind: 'preparing', ledger, line: l })
    let tx: Uint8Array
    try {
      const p = await requestPayment(token, account.address, l.mint)
      if (!p.ok) {
        setPhase({ kind: 'refused', ledger, line: l, message: p.message })
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
        return
      }
      tx = p.transaction
    } catch (e) {
      setPhase({ kind: 'failed', code: e instanceof CheckoutError ? e.code : 'unexpected' })
      return
    }
    setPhase({ kind: 'signing', ledger, line: l })
    try {
      const signature = await signAndSendBuilt(tx)
      setPhase({ kind: 'sent', ledger, line: l, signature, sentAt: Date.now(), slow: false })
    } catch (e) {
      const declined = e instanceof SeekerConnectError && DECLINED.has(e.code)
      if (e instanceof WrongAccountError) {
        setPhase({
          kind: 'ledger',
          ledger,
          note: {
            stamp: 'OTHER WALLET',
            text: `Your wallet answered with ${short(e.answered)}, not ${short(e.expected)}. Nothing was sent.`,
          },
        })
        return
      }
      setPhase({
        kind: 'ledger',
        ledger,
        // Seeker Connect reports a refusal and a wallet that signed but didn't submit with the same
        // code (request-declined, seen with Fake Wallet), so the words must be true of both.
        note: declined
          ? { stamp: 'NOT SENT', text: 'Your wallet didn’t send it. Nothing left your wallet.' }
          : { stamp: 'WALLET ERROR', text: 'Your wallet stopped with an error. Check it before trying again.' },
      })
    }
  }

  // The one primary action, decided top-down like the till's.
  let primary: Primary
  if (!account) {
    primary = {
      label: connecting ? 'Opening your wallet…' : 'Connect wallet',
      sub: 'See which of your tokens can pay',
      enabled: !connecting,
      onPress: doConnect,
    }
  } else if (expired) {
    primary = { label: 'Back', sub: 'Ask the shop for a new code', enabled: true, onPress: back, icon: 'back' }
  } else if (phase.kind === 'failed') {
    primary =
      phase.code === 'connect'
        ? { label: 'Connect wallet', sub: 'See which of your tokens can pay', enabled: true, onPress: doConnect }
        : phase.code === 'own_shop'
          ? {
              label: 'Use a different wallet',
              sub: 'Connect the customer’s wallet',
              enabled: !connecting,
              onPress: () => void disconnect().then(doConnect),
            }
          : phase.code === 'already_paid' || phase.code === 'forged' || phase.code === 'malformed'
            ? { label: 'Back', enabled: true, onPress: back, icon: 'back' }
            : { label: 'Try again', enabled: true, onPress: retry, icon: 'retry' }
  } else if (phase.kind === 'loading') {
    primary = { label: 'Checking your tokens…', sub: 'Coingecko prices, Jupiter routes', enabled: false }
  } else if (phase.kind === 'preparing') {
    primary = { label: 'Preparing the payment…', sub: 'Checking the route once more', enabled: false }
  } else if (phase.kind === 'signing') {
    primary = { label: 'Approve in your wallet', sub: 'One signature', enabled: false }
  } else if (phase.kind === 'sent') {
    primary = phase.slow
      ? {
          // Never strand the customer: they can leave, and the transaction link stays the proof.
          label: 'Not confirmed yet',
          sub: 'Leave now and check the transaction on Explorer',
          enabled: true,
          onPress: back,
          icon: 'back',
        }
      : { label: 'Sent. Confirming…', sub: 'The shop’s USDC is read back from the chain', enabled: false }
  } else if (phase.kind === 'settled') {
    primary = { label: 'Back', sub: 'This sale is not complete', enabled: true, onPress: back, icon: 'back' }
  } else if (phase.kind === 'refused') {
    primary = { label: 'Choose another token', enabled: true, onPress: retry, icon: 'retry' }
  } else if (!chosen) {
    primary = { label: 'Back', sub: 'Nothing left your wallet', enabled: true, onPress: back, icon: 'back' }
  } else {
    const amount = chosen.verdict.ok
      ? `${formatToken(chosen.verdict.need, chosen.decimals)} ${chosen.symbol}`
      : chosen.symbol
    primary = {
      label: chosen.verdict.ok ? `Pay ${amount}` : `Check and pay with ${amount}`,
      sub: 'Opens your wallet · one signature',
      enabled: true,
      onPress: () => void pay(chosen),
    }
  }

  // Refusals take the grey light, as on the till: expired, failed, refused, settled short, and a
  // wallet with nothing that can pay.
  const nothingPays = phase.kind === 'ledger' && !chosen
  const grey = expired || nothingPays || phase.kind === 'failed' || phase.kind === 'refused' || phase.kind === 'settled'
  // Whether a slip or the token list is on screen: each carries its own Coingecko credit.
  const listsTokens =
    !!account &&
    !expired &&
    (phase.kind === 'ledger' ||
      ((phase.kind === 'preparing' || phase.kind === 'signing' || phase.kind === 'sent') && !!chosen))

  return (
    <Frame c={c} isDay={isDay} grey={grey}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 14 }]}>
        <ShopHead
          c={c}
          name={preview.shop}
          merchant={ledger?.merchant ?? preview.merchant}
          strong={grey}
          right={
            !inFlight && phase.kind !== 'settled' ? (
              <Text style={[styles.hold, { color: grey ? c.ink : c.text2 }]}>
                {expired ? 'expired' : clock(leftMs)}
              </Text>
            ) : null
          }
        />

        <View style={styles.amountRow} accessible accessibilityLabel={`${formatNaira(naira)} to pay`}>
          <Text style={[styles.cur, { color: c.text2 }]}>₦</Text>
          <Text style={[styles.amount, { color: c.ink, fontSize: naira > 9_999_999n ? 46 : 64 }]} numberOfLines={1}>
            {formatNaira(naira).slice(1)}
          </Text>
        </View>
        <Text style={[styles.promise, { color: c.text2 }]}>
          The shop gets exactly{' '}
          <Text style={{ color: c.ink, fontFamily: fonts.semibold }}>{`${formatUsdc(usdcMicro)} USDC`}</Text>. If it
          can’t, nothing leaves your wallet.
        </Text>
        {listsTokens ? null : (
          // The USDC figure is the naira price at Coingecko's rate; when no slip carries the credit, this line does.
          <Text
            accessibilityRole="link"
            onPress={() => void Linking.openURL(COINGECKO)}
            style={[styles.credit, { color: grey ? c.ink : c.text2 }]}
          >
            {'Naira converted at the Coingecko rate · '}
            <Text style={styles.creditLink}>{'Data\u00a0by\u00a0Coingecko'}</Text>
          </Text>
        )}

        {phase.kind === 'failed' && !(expired && phase.code === 'own_shop') ? (
          <Notice
            c={c}
            title={
              phase.code === 'already_paid'
                ? 'Already paid'
                : phase.code === 'own_shop'
                  ? 'This is the shop’s wallet'
                  : 'Can’t check your tokens'
            }
            text={phase.code === 'connect' ? (phase.detail ?? '') : checkoutErrorText(phase.code)}
          />
        ) : expired ? (
          <PaperNotice
            isDay={isDay}
            stamp="EXPIRED"
            title="This price no longer holds"
            text="The shop can charge again with a fresh Coingecko rate."
          />
        ) : phase.kind === 'settled' && phase.status.state === 'short' ? (
          <Notice
            c={c}
            title="Paid short"
            text={`Only ${formatUsdc(phase.status.usdcMicro)} of ${formatUsdc(phase.status.expectedMicro)} USDC reached the shop. This sale is not complete.`}
          />
        ) : !account ? null : phase.kind === 'loading' ? (
          <Skeleton c={c} />
        ) : phase.kind === 'refused' ? (
          <NotTaken isDay={isDay} line={phase.line} message={phase.message} />
        ) : chosen ? (
          <>
            <PaySlip isDay={isDay} line={chosen} note={phase.kind === 'ledger' ? phase.note : undefined} />
            {phase.kind === 'sent' ? (
              <Pressable
                accessibilityRole="link"
                onPress={() => void Linking.openURL(`https://explorer.solana.com/tx/${phase.signature}`)}
                style={styles.sentRow}
              >
                <Text style={[styles.sentText, { color: c.text2 }]}>
                  {`Sent as ${short(phase.signature)} · `}
                  <Text style={{ color: c.amber }}>view on Explorer</Text>
                </Text>
              </Pressable>
            ) : null}
            {phase.kind === 'ledger' ? (
              <Others c={c} lines={lines.filter((l) => l.mint !== chosen.mint)} onPick={setPick} />
            ) : null}
          </>
        ) : phase.kind === 'ledger' ? (
          <>
            <PaperNotice
              isDay={isDay}
              stamp="NOT TAKEN"
              title="Nothing here can pay"
              text={
                lines.length === 0
                  ? 'This wallet holds no token Quits can price. Nothing will leave it.'
                  : 'None of your tokens can pay this sale. Each one says why below.'
              }
            />
            <Others c={c} lines={lines} onPick={setPick} />
          </>
        ) : null}
      </ScrollView>
      <Foot c={c} primary={primary} />
    </Frame>
  )
}

function Frame({
  c,
  isDay,
  grey,
  children,
}: {
  c: Palette
  isDay: boolean
  grey?: boolean
  children: React.ReactNode
}) {
  const img = isDay ? (grey ? light.dayGrey : light.day) : grey ? light.nightGrey : light.night
  return (
    <View style={[styles.screen, { backgroundColor: c.bg }]}>
      <Image source={img} style={styles.light} contentFit="cover" accessible={false} transition={300} />
      {children}
    </View>
  )
}

const FADE = 28

function Foot({ c, primary }: { c: Palette; primary: Primary }) {
  const insets = useSafeAreaInsets()
  return (
    <View style={[styles.foot, { paddingBottom: insets.bottom + 14 }]}>
      {/* Content scrolls under the footer: a short fade says there is more, instead of a hard cut. */}
      <Svg style={styles.fade} width="100%" height={FADE} pointerEvents="none">
        <Defs>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={c.bg} stopOpacity={0} />
            <Stop offset="1" stopColor={c.bg} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={FADE} fill="url(#fade)" />
      </Svg>
      <PrimaryButton c={c} primary={primary} />
    </View>
  )
}

/** A token's logo, or its first letter. `c` puts it on a screen tile; without it, it sits on paper. */
function TokenMark({ line, size, c }: { line: Line; size: number; c?: Palette }) {
  const round = { width: size, height: size, borderRadius: size / 2 }
  const bg = c ? { backgroundColor: c.tileEdge } : styles.markBg
  return line.image ? (
    <Image source={{ uri: line.image }} style={[round, bg]} accessible={false} />
  ) : (
    <View style={[round, bg, styles.markFallback]}>
      <Text style={[styles.markText, c && { color: c.ink }]}>{line.symbol.slice(0, 1)}</Text>
    </View>
  )
}

/**
 * The customer's slip: the same paper the till printed, now showing what leaves their wallet. The
 * price, the most it can take, and the Coingecko check, split by a perforation. A note from the
 * last attempt (declined, failed on Solana) is stamped across its head.
 */
function PaySlip({ isDay, line, note }: { isDay: boolean; line: Line; note?: Note }) {
  const v = line.verdict
  const bound = v.ok && v.maxIn > v.need ? formatBound(v.need, v.maxIn, line.decimals) : null
  return (
    <Paper isDay={isDay} style={styles.slip}>
      {note ? (
        <View style={styles.noteRow} accessible accessibilityLabel={`${note.stamp}. ${note.text}`}>
          <Stamp text={note.stamp} tilt={-3} />
          <Text style={styles.noteText}>{note.text}</Text>
        </View>
      ) : null}
      <View style={styles.slipHead}>
        <Text style={styles.slipLabel}>{`PAYING WITH ${line.symbol}`}</Text>
        <TokenMark line={line} size={28} />
      </View>
      <Text style={styles.slipHeld}>{`You hold ${formatToken(line.held, line.decimals)}`}</Text>
      {v.ok ? (
        <>
          <View style={styles.payRow}>
            <Text style={styles.pay} numberOfLines={1} adjustsFontSizeToFit>
              {formatToken(v.need, line.decimals)}
            </Text>
            <Text style={styles.payUnit}>{line.symbol}</Text>
          </View>
          {bound ? (
            <Text style={styles.atMost}>{`At most ${bound.amount} (${bound.pct} more) if the price moves`}</Text>
          ) : null}
          <Perforation />
          <View style={styles.fair}>
            <View style={styles.okDot}>
              <Svg width={12} height={12} viewBox="0 0 12 12">
                <Path d="M2.5 6.2 5 8.6l4.6-5" stroke="#FFFCF7" strokeWidth={1.8} fill="none" strokeLinecap="round" />
              </Svg>
            </View>
            <View style={styles.shrink}>
              <Text style={styles.fairText}>
                <Text style={styles.fairLead}>{line.symbol === 'USDC' ? 'Straight in USDC.' : 'Fair price.'}</Text>
                {line.symbol === 'USDC'
                  ? ' No swap needed.'
                  : v.premiumBps === 0
                    ? ' At the Coingecko market price.'
                    : ` ${formatPremium(v.premiumBps)} the Coingecko market.`}
              </Text>
              <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(COINGECKO)} hitSlop={8}>
                <Text style={styles.slipAttr}>
                  {line.symbol === 'USDC' ? '' : 'Route by Jupiter · '}
                  <Text style={styles.underline}>Data by Coingecko</Text>
                </Text>
              </Pressable>
            </View>
          </View>
        </>
      ) : (
        <>
          <Perforation />
          <Text style={[styles.fairText, styles.unchecked]}>
            Quits will find a route and check it against the Coingecko market before your wallet opens.
          </Text>
        </>
      )}
    </Paper>
  )
}

function Others({ c, lines, onPick }: { c: Palette; lines: Line[]; onPick: (mint: string) => void }) {
  if (lines.length === 0) return null
  return (
    <View style={[styles.others, { backgroundColor: c.tileTop, borderColor: c.tileEdge }]}>
      {lines.map((l, i) => {
        const v = l.verdict
        const can = selectable(l)
        const refusal = refusalText(l)
        const sub = v.ok
          ? l.symbol === 'USDC'
            ? 'No swap'
            : v.premiumBps === 0
              ? 'At market'
              : `${formatPremium(v.premiumBps)} market`
          : v.reason === 'not_checked'
            ? 'Not checked yet · tap to check'
            : refusal.text
        return (
          <Pressable
            key={l.mint}
            disabled={!can}
            onPress={() => onPick(l.mint)}
            accessibilityRole={can ? 'button' : 'text'}
            accessibilityLabel={`${l.symbol}. ${sub}`}
            style={({ pressed }) => [
              styles.other,
              i > 0 && { borderTopWidth: 1, borderTopColor: c.tileEdge },
              pressed && { opacity: 0.7 },
            ]}
          >
            <TokenMark line={l} size={28} c={c} />
            <View style={styles.shrink}>
              <Text style={[styles.oSym, { color: can ? c.ink : c.text2 }]}>{l.symbol}</Text>
              <Text
                style={[styles.oSub, { color: v.ok || can || !refusal.serious ? c.text2 : c.no }]}
                numberOfLines={v.ok ? 1 : 5}
              >
                {sub}
              </Text>
            </View>
            {v.ok ? (
              <Text style={[styles.oRight, { color: c.ink }]}>{formatToken(v.need, l.decimals)}</Text>
            ) : can ? (
              <Svg width={16} height={16} viewBox="0 0 16 16" accessible={false}>
                <Path d="M6 3.5 10.5 8 6 12.5" stroke={c.text2} strokeWidth={1.6} fill="none" strokeLinecap="round" />
              </Svg>
            ) : (
              <Stamp text="NOT TAKEN" tilt={-4} />
            )}
          </Pressable>
        )
      })}
      {/* Prices, market checks and the naira values in refusals all come from Coingecko. */}
      <Pressable
        accessibilityRole="link"
        onPress={() => void Linking.openURL(COINGECKO)}
        hitSlop={8}
        style={[styles.othersAttr, { borderTopColor: c.tileEdge }]}
      >
        <Text style={[styles.attr, { color: c.text3 }]}>
          Prices and market checks: <Text style={styles.underline}>Data by Coingecko</Text>
        </Text>
      </Pressable>
    </View>
  )
}

/** A token refused at signing time: the slip takes the NOT TAKEN stamp, the reason, and the reassurance. */
function NotTaken({ isDay, line, message }: { isDay: boolean; line: Line; message: string }) {
  return (
    <Paper isDay={isDay} style={styles.slip}>
      <View style={styles.slipHead}>
        <Text style={styles.slipLabel}>{`PAYING WITH ${line.symbol}`}</Text>
        <Stamp text="NOT TAKEN" size="large" tilt={6} />
      </View>
      <View style={styles.why}>
        <Text style={styles.whyText}>{message}</Text>
      </View>
      <Text style={styles.safe}>Your wallet is untouched. Nothing was signed or sent.</Text>
    </Paper>
  )
}

/** A dead end on paper: the slip stamped (EXPIRED, NOT TAKEN), what happened, and what holds. */
function PaperNotice({ isDay, stamp, title, text }: { isDay: boolean; stamp: string; title: string; text: string }) {
  return (
    <Paper isDay={isDay} style={styles.slip}>
      <Stamp text={stamp} size="large" tilt={-5} />
      <Text style={styles.noticeHead}>{title}</Text>
      <Text style={styles.noticeBody}>{text}</Text>
    </Paper>
  )
}

function Notice({ c, title, text }: { c: Palette; title: string; text: string }) {
  return (
    <View style={[styles.notice, { backgroundColor: c.tileTop, borderColor: c.tileEdge }]}>
      <Text style={[styles.noticeTitle, { color: c.no }]}>{title}</Text>
      <Text style={[styles.noticeText, { color: c.text2 }]}>{text}</Text>
    </View>
  )
}

function Skeleton({ c }: { c: Palette }) {
  return (
    <View
      style={[styles.sel, styles.skeleton, { backgroundColor: c.tileTop, borderColor: c.tileEdge }]}
      accessible
      accessibilityLabel="Checking your tokens"
    >
      <Text style={[styles.fairText, { color: c.text2 }]}>
        Reading your wallet, pricing each token with Coingecko and finding Jupiter routes.
      </Text>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  light: { position: 'absolute', top: 0, left: 0, right: 0, aspectRatio: 1 },
  scroll: { paddingHorizontal: 18, paddingBottom: 18 },
  shrink: { flex: 1, minWidth: 0 },
  hold: { fontFamily: fonts.mono, fontSize: 14 },
  amountRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 22 },
  cur: { fontFamily: fonts.light, fontSize: 32, marginTop: 8, marginRight: 2 },
  amount: { fontFamily: fonts.medium, letterSpacing: -3, includeFontPadding: false, flexShrink: 1 },
  promise: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, marginTop: 8 },
  credit: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, marginTop: 6 },
  creditLink: { textDecorationLine: 'underline' },
  sel: { marginTop: 20, padding: 18, borderRadius: 28, borderWidth: 1.5 },
  skeleton: { borderWidth: 1, minHeight: 120, justifyContent: 'center' },
  slip: { marginTop: 20, paddingHorizontal: 18, paddingTop: 16, paddingBottom: 16 },
  noteRow: { gap: 8, paddingBottom: 14, marginBottom: 14, borderBottomWidth: 1, borderBottomColor: WHY_BG },
  noteText: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: WHY_INK },
  slipHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 28 },
  slipLabel: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.4, color: INK3 },
  slipHeld: { fontFamily: fonts.regular, fontSize: 12, color: INK3, marginTop: 2 },
  payRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 12, gap: 8 },
  pay: { fontFamily: fonts.medium, fontSize: 46, letterSpacing: -2.2, flexShrink: 1, color: INK },
  payUnit: { fontFamily: fonts.medium, fontSize: 20, color: INK2 },
  atMost: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, marginTop: 4, color: INK3 },
  fair: { flexDirection: 'row', gap: 10, marginTop: 14 },
  okDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: PAPER_OK,
  },
  fairText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19, color: INK2 },
  fairLead: { fontFamily: fonts.semibold, color: INK },
  slipAttr: { fontFamily: fonts.regular, fontSize: 12, marginTop: 4, color: INK3 },
  unchecked: { marginTop: 14 },
  attr: { fontFamily: fonts.regular, fontSize: 12, marginTop: 4 },
  underline: { textDecorationLine: 'underline' },
  othersAttr: { borderTopWidth: 1, paddingVertical: 10 },
  sentRow: { marginTop: 12, alignSelf: 'flex-start' },
  sentText: { fontFamily: fonts.mono, fontSize: 12 },
  others: { marginTop: 12, borderRadius: 24, borderWidth: 1, paddingHorizontal: 16 },
  other: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, minHeight: 56 },
  oSym: { fontFamily: fonts.semibold, fontSize: 14 },
  oSub: { fontFamily: fonts.regular, fontSize: 12, marginTop: 2, lineHeight: 16 },
  oRight: { fontFamily: fonts.mono, fontSize: 13 },
  markBg: { backgroundColor: 'rgba(20,18,15,0.08)' },
  markFallback: { alignItems: 'center', justifyContent: 'center' },
  markText: { fontFamily: fonts.semibold, fontSize: 13, color: INK },
  why: { marginTop: 14, borderRadius: 14, padding: 14, backgroundColor: WHY_BG },
  whyText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: WHY_INK },
  safe: { fontFamily: fonts.medium, fontSize: 14, marginTop: 12, color: PAPER_OK },
  noticeHead: { fontFamily: fonts.semibold, fontSize: 17, color: INK, marginTop: 14 },
  noticeBody: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22, color: INK2, marginTop: 6 },
  notice: { marginTop: 20, borderRadius: 24, borderWidth: 1, padding: 20, gap: 8 },
  noticeTitle: { fontFamily: fonts.semibold, fontSize: 17 },
  noticeText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  foot: { paddingHorizontal: 12, paddingTop: 8 },
  fade: { position: 'absolute', top: -FADE, left: 0, right: 0 },
})
