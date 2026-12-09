import { SeekerConnectError } from '@solana-mobile/seeker-connect-react-native'
import { getBase58Decoder } from '@solana/kit'
import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Linking, Pressable, ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { Primary, PrimaryButton } from '@/components/primary-button'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { day, fonts, light, night, Palette } from '@/constants/theme'
import { fetchStatus, LATE_MS, PayStatus, POLL_MS } from '@/features/charge/status-client'
import {
  CheckoutError,
  CheckoutErrorCode,
  checkoutErrorText,
  fetchLedger,
  Ledger,
  Line,
  previewCharge,
  refusalText,
  requestPayment,
} from '@/features/checkout/checkout-client'
import { Receipt } from '@/features/receipt/receipt'
import { ShopHead } from '@/features/shop/shop-head'
import { formatNaira, formatPremium, formatToken, formatUsdc } from '@/utils/money'

const COINGECKO = 'https://www.coingecko.com/en/api'

type Phase =
  | { kind: 'loading' }
  | { kind: 'ledger'; ledger: Ledger; note?: string }
  | { kind: 'failed'; code: CheckoutErrorCode | 'connect'; detail?: string }
  | { kind: 'preparing'; ledger: Ledger; line: Line }
  | { kind: 'refused'; ledger: Ledger; line: Line; message: string }
  | { kind: 'signing'; ledger: Ledger; line: Line }
  | { kind: 'sent'; ledger: Ledger; line: Line; signature: string; sentAt: number; slow: boolean }
  | { kind: 'settled'; ledger: Ledger; status: Extract<PayStatus, { state: 'confirmed' | 'short' }> }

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
  const { account, connect, signAndSendBuilt } = useSeekerWallet()
  const preview = useMemo(() => previewCharge(token, (b) => getBase58Decoder().decode(b)), [token])

  const [attempt, setAttempt] = useState(0)
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' })
  const [pick, setPick] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [connecting, setConnecting] = useState(false)

  // The ledger is read for the connected wallet, and again on retry.
  useEffect(() => {
    if (!account || !preview) return
    let live = true
    fetchLedger(token, account.address)
      .then((ledger) => {
        if (!live) return
        setPhase({ kind: 'ledger', ledger })
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
      })
      .catch((e: unknown) => {
        if (!live) return
        setPhase({ kind: 'failed', code: e instanceof CheckoutError ? e.code : 'unexpected' })
      })
    return () => {
      live = false
    }
  }, [account, preview, token, attempt])

  const ticking = phase.kind !== 'settled' && phase.kind !== 'failed'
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
            note: 'That payment failed on Solana. Nothing reached the shop; only the network fee was spent.',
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
      setPhase({
        kind: 'ledger',
        ledger,
        // Seeker Connect reports a refusal and a wallet that signed but didn't submit with the same
        // code (request-declined, seen with Fake Wallet), so the words must be true of both.
        note: declined
          ? 'Your wallet turned it down. Nothing was sent.'
          : 'Your wallet stopped with an error. Check it before trying again.',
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
    primary = {
      label: 'Price expired',
      sub: 'Ask the shop for a new code',
      enabled: true,
      onPress: back,
      icon: 'retry',
    }
  } else if (phase.kind === 'failed') {
    primary =
      phase.code === 'connect'
        ? { label: 'Connect wallet', sub: 'See which of your tokens can pay', enabled: true, onPress: doConnect }
        : phase.code === 'already_paid' || phase.code === 'forged' || phase.code === 'malformed'
          ? { label: 'Back', enabled: true, onPress: back }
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
        }
      : { label: 'Sent. Confirming…', sub: 'The shop’s USDC is read back from the chain', enabled: false }
  } else if (phase.kind === 'settled') {
    primary = { label: 'Back', sub: 'This sale is not complete', enabled: true, onPress: back }
  } else if (phase.kind === 'refused') {
    primary = { label: 'Choose another token', enabled: true, onPress: retry, icon: 'retry' }
  } else if (!chosen) {
    primary = { label: 'Nothing here can pay', sub: 'Every token is shown with the reason', enabled: false }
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

  const grey = expired || phase.kind === 'failed' || phase.kind === 'refused' || phase.kind === 'settled'

  return (
    <Frame c={c} isDay={isDay} grey={grey}>
      <ScrollView contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 14 }]}>
        <ShopHead
          c={c}
          name={preview.shop}
          merchant={ledger?.merchant ?? preview.merchant}
          right={
            !inFlight && phase.kind !== 'settled' ? (
              <Text style={[styles.hold, { color: expired ? c.no : c.text2 }]}>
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

        {phase.kind === 'failed' ? (
          <Notice
            c={c}
            title={phase.code === 'already_paid' ? 'Already paid' : 'Can’t check your tokens'}
            text={phase.code === 'connect' ? (phase.detail ?? '') : checkoutErrorText(phase.code)}
          />
        ) : expired ? (
          <Notice c={c} title="Price expired" text="This price no longer holds. Ask the shop to charge again." />
        ) : phase.kind === 'settled' && phase.status.state === 'short' ? (
          <Notice
            c={c}
            title="Paid short"
            text={`Only ${formatUsdc(phase.status.usdcMicro)} of ${formatUsdc(phase.status.expectedMicro)} USDC reached the shop. This sale is not complete.`}
          />
        ) : !account ? null : phase.kind === 'loading' ? (
          <Skeleton c={c} />
        ) : phase.kind === 'refused' ? (
          <NotTaken c={c} line={phase.line} message={phase.message} />
        ) : chosen ? (
          <>
            {phase.kind === 'ledger' && phase.note ? (
              <Text style={[styles.note, { color: c.no }]}>{phase.note}</Text>
            ) : null}
            <Chosen c={c} line={chosen} />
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
            <Notice
              c={c}
              title="Nothing here can pay"
              text={
                lines.length === 0
                  ? 'This wallet holds no token Quits can price. Nothing will leave it.'
                  : 'None of your tokens can pay this sale. Each one says why.'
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

function Foot({ c, primary }: { c: Palette; primary: Primary }) {
  const insets = useSafeAreaInsets()
  return (
    <View style={[styles.foot, { paddingBottom: insets.bottom + 14 }]}>
      <PrimaryButton c={c} primary={primary} />
    </View>
  )
}

function TokenMark({ c, line, size }: { c: Palette; line: Line; size: number }) {
  const round = { width: size, height: size, borderRadius: size / 2 }
  return line.image ? (
    <Image source={{ uri: line.image }} style={[round, { backgroundColor: c.tileEdge }]} accessible={false} />
  ) : (
    <View style={[round, styles.markFallback, { backgroundColor: c.tileEdge }]}>
      <Text style={[styles.markText, { color: c.ink }]}>{line.symbol.slice(0, 1)}</Text>
    </View>
  )
}

function Chosen({ c, line }: { c: Palette; line: Line }) {
  const v = line.verdict
  return (
    <View style={[styles.sel, { backgroundColor: c.tileTop, borderColor: c.ember }]}>
      <View style={styles.tokRow}>
        <TokenMark c={c} line={line} size={32} />
        <View style={styles.shrink}>
          <Text style={[styles.tokSym, { color: c.ink }]}>{line.symbol}</Text>
          <Text
            style={[styles.tokHeld, { color: c.text2 }]}
          >{`You hold ${formatToken(line.held, line.decimals)}`}</Text>
        </View>
      </View>
      {v.ok ? (
        <>
          <View style={styles.payRow}>
            <Text style={[styles.pay, { color: c.ink }]} numberOfLines={1}>
              {formatToken(v.need, line.decimals)}
            </Text>
            <Text style={[styles.payUnit, { color: c.text2 }]}>{line.symbol}</Text>
          </View>
          {v.maxIn > v.need && (
            <Text style={[styles.atMost, { color: c.text3 }]}>
              {`At most ${formatToken(v.maxIn, line.decimals)} if the price moves while you sign`}
            </Text>
          )}
          <View style={[styles.fair, { borderTopColor: c.tileEdge }]}>
            <View style={[styles.okDot, { backgroundColor: c.ok }]}>
              <Svg width={12} height={12} viewBox="0 0 12 12">
                <Path d="M2.5 6.2 5 8.6l4.6-5" stroke={c.bg} strokeWidth={1.8} fill="none" strokeLinecap="round" />
              </Svg>
            </View>
            <View style={styles.shrink}>
              <Text style={[styles.fairText, { color: c.text2 }]}>
                <Text style={{ color: c.ink, fontFamily: fonts.semibold }}>
                  {line.symbol === 'USDC' ? 'Straight in USDC.' : 'Fair price.'}
                </Text>
                {line.symbol === 'USDC'
                  ? ' No swap needed.'
                  : v.premiumBps === 0
                    ? ' At the Coingecko market price.'
                    : ` ${formatPremium(v.premiumBps)} the Coingecko market.`}
              </Text>
              <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(COINGECKO)} hitSlop={8}>
                <Text style={[styles.attr, { color: c.text3 }]}>
                  {line.symbol === 'USDC' ? '' : 'Route by Jupiter · '}
                  <Text style={styles.underline}>Data by Coingecko</Text>
                </Text>
              </Pressable>
            </View>
          </View>
        </>
      ) : (
        <Text style={[styles.fairText, styles.unchecked, { color: c.text2 }]}>
          Quits will find a route and check it against the Coingecko market before your wallet opens.
        </Text>
      )}
    </View>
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
            <TokenMark c={c} line={l} size={28} />
            <View style={styles.shrink}>
              <Text style={[styles.oSym, { color: can ? c.ink : c.text2 }]}>{l.symbol}</Text>
              <Text
                style={[styles.oSub, { color: v.ok || can || !refusal.serious ? c.text2 : c.no }]}
                numberOfLines={v.ok ? 1 : 3}
              >
                {sub}
              </Text>
            </View>
            <Text style={[styles.oRight, { color: v.ok ? c.ink : c.text3 }]}>
              {v.ok ? formatToken(v.need, l.decimals) : can ? '›' : '✕'}
            </Text>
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

/** A token refused at signing time: the slip's NOT TAKEN stamp, the reason, and the reassurance. */
function NotTaken({ c, line, message }: { c: Palette; line: Line; message: string }) {
  return (
    <View style={styles.paper}>
      <View style={styles.paperHead}>
        <Text style={styles.paperLabel}>{`PAYING WITH ${line.symbol}`}</Text>
        <View style={styles.stamp}>
          <Text style={styles.stampText}>NOT TAKEN</Text>
        </View>
      </View>
      <View style={styles.why}>
        <Text style={styles.whyText}>{message}</Text>
      </View>
      <Text style={[styles.safe, { color: '#1A7446' }]}>Your wallet is untouched. Nothing was signed or sent.</Text>
    </View>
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

const PAPER = '#F6F1E8'
const STAMP = '#C8361C'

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
  note: { fontFamily: fonts.medium, fontSize: 14, marginTop: 16 },
  sel: { marginTop: 20, padding: 18, borderRadius: 28, borderWidth: 1.5 },
  skeleton: { borderWidth: 1, minHeight: 120, justifyContent: 'center' },
  tokRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  tokSym: { fontFamily: fonts.semibold, fontSize: 15 },
  tokHeld: { fontFamily: fonts.regular, fontSize: 12, marginTop: 1 },
  payRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 16, gap: 8 },
  pay: { fontFamily: fonts.medium, fontSize: 46, letterSpacing: -2.2, flexShrink: 1 },
  payUnit: { fontFamily: fonts.medium, fontSize: 20 },
  atMost: { fontFamily: fonts.regular, fontSize: 12, marginTop: 4 },
  fair: { flexDirection: 'row', gap: 10, marginTop: 14, paddingTop: 14, borderTopWidth: 1 },
  okDot: { width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  fairText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 19 },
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
  markFallback: { alignItems: 'center', justifyContent: 'center' },
  markText: { fontFamily: fonts.semibold, fontSize: 13 },
  paper: { marginTop: 20, backgroundColor: PAPER, borderRadius: 22, padding: 18 },
  paperHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  paperLabel: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.2, color: '#625B51' },
  stamp: {
    borderWidth: 2.5,
    borderColor: STAMP,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    transform: [{ rotate: '6deg' }],
  },
  stampText: { fontFamily: fonts.semibold, fontSize: 16, letterSpacing: 2, color: STAMP },
  why: { marginTop: 14, borderRadius: 14, padding: 14, backgroundColor: '#F6DED6' },
  whyText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: '#9E2A17' },
  safe: { fontFamily: fonts.medium, fontSize: 14, marginTop: 12 },
  notice: { marginTop: 20, borderRadius: 24, borderWidth: 1, padding: 20, gap: 8 },
  noticeTitle: { fontFamily: fonts.semibold, fontSize: 17 },
  noticeText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  foot: { paddingHorizontal: 12, paddingTop: 8 },
})
