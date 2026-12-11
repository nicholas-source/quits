import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, Text, useColorScheme, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { Primary, PrimaryButton } from '@/components/primary-button'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { day, fonts, light, night, Palette } from '@/constants/theme'
import {
  Charge,
  ChargeError,
  chargeErrorText,
  ChargeErrorCode,
  chargeToken,
  createCharge,
} from '@/features/charge/charge-client'
import { useShopName } from '@/features/shop/shop-name'
import { HoldDial } from '@/features/charge/hold-dial'
import { usePaidChime } from '@/features/charge/paid-chime'
import { Slip } from '@/features/charge/slip'
import { fetchStatus, LATE_MS, PayStatus, POLL_MS } from '@/features/charge/status-client'
import { Receipt } from '@/features/receipt/receipt'
import { formatNaira, formatRate, formatUsdc, MAX_NAIRA_DIGITS } from '@/utils/money'

type State =
  | { kind: 'pricing' }
  | { kind: 'ready'; charge: Charge; deadline: number }
  | { kind: 'failed'; code: ChargeErrorCode | 'no_wallet' | 'bad_entry' }

type Priced = { charge: Charge; deadline: number }
/** The chain's last word on this sale: settled in full, or a payment that landed short. */
type Settled = { charge: Charge; status: Extract<PayStatus, { state: 'confirmed' | 'short' }> }

/** Chain checks that fail in a row before the merchant is told the check is down. */
const MISSES_SHOWN = 3

function clock(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export function ChargeScreen() {
  const c = useColorScheme() === 'light' ? day : night
  const isDay = c === day
  const insets = useSafeAreaInsets()
  const { width, height } = useWindowDimensions()
  const router = useRouter()
  const { account } = useSeekerWallet()
  // The shop this sale pays into, fixed by its first charge. A wallet connected afterwards (a
  // customer paying on the same phone) neither drops the charge nor re-prices it for itself.
  const [shop, setShop] = useState<string | null>(null)
  const payTo = shop ?? account?.address ?? null
  // The name is signed into the code, so the charge waits until it has been read from the phone.
  const shopName = useShopName(payTo ?? undefined)
  const { naira: entry } = useLocalSearchParams<{ naira?: string }>()
  const valid = typeof entry === 'string' && new RegExp(`^[1-9]\\d{0,${MAX_NAIRA_DIGITS - 1}}$`).test(entry)
  const naira = valid ? BigInt(entry) : 0n

  const [attempt, setAttempt] = useState(0)
  const [priced, setPriced] = useState<State>({ kind: 'pricing' })
  const [now, setNow] = useState(() => Date.now())
  // Charges this sale already showed, still watched until a late payment can no longer land.
  const [earlier, setEarlier] = useState<Priced[]>([])
  const [settled, setSettled] = useState<Settled | null>(null)
  const [failedOnChain, setFailedOnChain] = useState(false)
  const [misses, setMisses] = useState(0)
  const chime = usePaidChime()
  // Nothing to ask the server when the price is unreadable or there's no wallet to pay into.
  const precheck = !valid ? 'bad_entry' : !payTo ? 'no_wallet' : null
  const state: State = precheck ? { kind: 'failed', code: precheck } : priced

  useEffect(() => {
    if (precheck || !payTo || shopName === undefined) return
    let live = true
    createCharge(payTo, naira, shopName ?? '')
      .then((charge) => {
        if (!live) return
        setShop(charge.merchant)
        setPriced({ kind: 'ready', charge, deadline: Date.now() + charge.holdMs })
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)
      })
      .catch((e: unknown) => {
        if (!live) return
        setPriced({ kind: 'failed', code: e instanceof ChargeError ? e.code : 'unexpected' })
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
      })
    return () => {
      live = false
    }
    // naira is derived from entry; a retry bumps attempt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, payTo, entry, precheck, shopName])

  const current = state.kind === 'ready' ? state : null
  const short = settled?.status.state === 'short'
  const ready = current !== null && !settled
  // The clock shows whole seconds, so wake once a second, just as the shown second changes: the
  // screen then sits still between ticks (cheaper, and lets accessibility tools read it).
  const deadline = current?.deadline
  useEffect(() => {
    if (!ready || deadline === undefined) return
    let id: ReturnType<typeof setTimeout>
    const tick = () => {
      const t = Date.now()
      setNow(t)
      const left = deadline - t
      id = setTimeout(tick, left > 0 ? (left % 1000 || 1000) + 5 : 1000)
    }
    id = setTimeout(tick, 0)
    return () => clearTimeout(id)
  }, [ready, deadline])

  // Ask the chain every few seconds whether this sale was paid: the live charge, plus any earlier
  // charge whose customer may have signed just before its price ran out.
  useEffect(() => {
    if (settled) return
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      const watch = [...(current ? [current] : []), ...earlier].filter((p) => Date.now() < p.deadline + LATE_MS)
      if (watch.length === 0) return
      let missed = false
      for (const p of watch) {
        try {
          const s = await fetchStatus(p.charge.link, p.charge.usdcMicro)
          if (!live) return
          if (s.state === 'confirmed' || s.state === 'short') {
            setSettled({ charge: p.charge, status: s })
            if (s.state === 'confirmed') chime()
            void Haptics.notificationAsync(
              s.state === 'confirmed'
                ? Haptics.NotificationFeedbackType.Success
                : Haptics.NotificationFeedbackType.Error,
            )
            return
          }
          if (p === current) setFailedOnChain(s.failed)
        } catch {
          missed = true
        }
      }
      if (!live) return
      setMisses((m) => (missed ? m + 1 : 0))
      timer = setTimeout(tick, POLL_MS)
    }
    timer = setTimeout(tick, POLL_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [current, earlier, settled, chime])

  const leftMs = current ? current.deadline - now : 0
  const expired = current !== null && !settled && leftMs <= 0
  const payHere = state.kind === 'ready' && !expired && !settled ? chargeToken(state.charge.link) : null
  useEffect(() => {
    if (expired) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
  }, [expired])

  const again = () => {
    if (current) setEarlier((e) => [...e, current])
    setFailedOnChain(false)
    setMisses(0)
    setPriced({ kind: 'pricing' })
    setAttempt((n) => n + 1)
  }
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'))
  // The slip and the footer need about 580 dp below the dial; on a short screen the dial gives way,
  // or an expired slip runs under Cancel (seen at 360 x 800 dp).
  const dial = Math.max(220, Math.min(300, width - 60, height - 580))
  const trouble = state.kind === 'ready' && (misses >= MISSES_SHOWN || failedOnChain)
  const grey = state.kind === 'failed' || expired || short
  const lightImage = isDay ? (grey ? light.dayGrey : light.day) : grey ? light.nightGrey : light.night

  if (settled?.status.state === 'confirmed') {
    return (
      <View style={[styles.screen, { backgroundColor: c.bg }]}>
        <Image source={lightImage} style={styles.light} contentFit="cover" accessible={false} transition={300} />
        <Receipt
          c={c}
          naira={naira}
          merchant={settled.charge.merchant}
          ngnPerUsdc={settled.charge.ngnPerUsdc}
          status={settled.status}
          action={{ label: 'New sale', sub: 'Back to the till', onPress: () => router.replace('/') }}
          side="shop"
        />
      </View>
    )
  }

  const primary: Primary | null = short
    ? { label: 'Back to the till', sub: 'This sale is not complete', enabled: true, onPress: back }
    : expired
      ? {
          label: 'Get a new price',
          sub: `Same ${formatNaira(naira)}, fresh Coingecko rate`,
          enabled: true,
          onPress: again,
          icon: 'retry',
        }
      : state.kind === 'failed'
        ? state.code === 'no_wallet'
          ? {
              label: 'Back to the till',
              sub: 'Connect the wallet sales are paid into',
              enabled: true,
              onPress: back,
            }
          : state.code === 'bad_entry' || state.code === 'bad_price'
            ? { label: 'Back to the till', enabled: true, onPress: back }
            : { label: 'Try again', sub: `Same ${formatNaira(naira)}`, enabled: true, onPress: again, icon: 'retry' }
        : null

  return (
    <View style={[styles.screen, { backgroundColor: c.bg }]}>
      <Image source={lightImage} style={styles.light} contentFit="cover" accessible={false} transition={300} />

      <View style={[styles.head, { marginTop: insets.top + 8, height: dial }]}>
        <View style={styles.dial}>
          <HoldDial c={c} size={dial} left={current && !settled ? leftMs / current.charge.holdMs : 0} />
        </View>
        {/* On the grey light text2 is too faint (about 4:1); a finished charge also stops saying CHARGING. */}
        <Text style={[styles.label, { color: grey ? c.ink : c.text2 }]}>{expired ? 'CHARGE ENDED' : 'CHARGING'}</Text>
        <View style={styles.amountRow} accessible accessibilityLabel={`Charging ${formatNaira(naira)}`}>
          <Text style={[styles.currency, { color: c.text2 }]}>₦</Text>
          <Text style={[styles.amount, { color: c.ink }]} numberOfLines={1} adjustsFontSizeToFit>
            {formatNaira(naira).slice(1)}
          </Text>
        </View>
        <Hold c={c} state={state} leftMs={leftMs} settled={settled} />
      </View>

      <View style={styles.slipArea}>
        {short && settled?.status.state === 'short' ? (
          <View style={[styles.failed, { backgroundColor: c.tileTop, borderColor: c.tileEdge }]}>
            <Text style={[styles.failedTitle, { color: c.no }]}>Paid short</Text>
            <Text style={[styles.failedText, { color: c.text2 }]}>
              {`Only ${formatUsdc(settled.status.usdcMicro)} of ${formatUsdc(settled.status.expectedMicro)} USDC reached the shop. This sale is not complete.`}
            </Text>
          </View>
        ) : state.kind === 'ready' ? (
          <Slip
            link={state.charge.link}
            dead={expired}
            stamp={expired ? 'EXPIRED' : null}
            isDay={isDay}
            header={`SHOP GETS ${formatUsdc(state.charge.usdcMicro)} USDC`}
            caption={expired ? 'This code no longer works' : 'Scan with Quits to pay'}
            attribution={`At ₦${formatRate(state.charge.ngnPerUsdc)} per USDC`}
          />
        ) : state.kind === 'failed' ? (
          <View style={[styles.failed, { backgroundColor: c.tileTop, borderColor: c.tileEdge }]}>
            <Text style={[styles.failedTitle, { color: c.no }]}>No charge made</Text>
            <Text style={[styles.failedText, { color: c.text2 }]}>
              {state.code === 'no_wallet'
                ? 'Connect the wallet the USDC should go to, then charge again.'
                : state.code === 'bad_entry'
                  ? 'This price could not be read. Enter it again on the till.'
                  : chargeErrorText(state.code)}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={[styles.foot, { paddingBottom: insets.bottom + 14 }]}>
        {primary ? (
          <>
            <Pressable accessibilityRole="button" onPress={back} hitSlop={12} style={styles.cancelAbove}>
              <Text style={[styles.cancel, { color: c.text2 }]}>Cancel</Text>
            </Pressable>
            <PrimaryButton c={c} primary={primary} />
          </>
        ) : (
          <>
            {/* The customer can pay on this phone too: the same checkout a scanned code opens, for this charge. */}
            {payHere ? (
              <Pressable
                accessibilityRole="button"
                accessibilityHint="Opens the checkout for this charge on this phone"
                onPress={() => router.push(`/pay/${payHere}`)}
                hitSlop={8}
                style={styles.payHere}
              >
                <Text style={[styles.payHereText, { color: c.ink }]}>Pay on this phone</Text>
                <Svg width={14} height={14} viewBox="0 0 14 14" accessible={false}>
                  <Path
                    d="M3 7h8M7.5 3.5 11 7l-3.5 3.5"
                    stroke={c.ink}
                    strokeWidth={1.6}
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </Svg>
              </Pressable>
            ) : null}
            <View style={styles.waitRow}>
              <View style={styles.live}>
                <View
                  style={[
                    styles.dot,
                    { backgroundColor: trouble ? c.no : c.amber, shadowColor: trouble ? c.no : c.amber },
                  ]}
                />
                <Text style={[styles.waitText, { color: c.ink }]} numberOfLines={1}>
                  {state.kind === 'pricing'
                    ? 'Pricing at the live rate'
                    : misses >= MISSES_SHOWN
                      ? 'Can’t reach the chain. Still checking'
                      : failedOnChain
                        ? 'A payment failed on chain. Waiting'
                        : 'Waiting for the customer'}
                </Text>
              </View>
              <Pressable accessibilityRole="button" onPress={back} hitSlop={12}>
                <Text style={[styles.cancel, { color: c.text2 }]}>Cancel</Text>
              </Pressable>
            </View>
          </>
        )}
      </View>
    </View>
  )
}

function Hold({ c, state, leftMs, settled }: { c: Palette; state: State; leftMs: number; settled: Settled | null }) {
  if (settled) {
    return (
      <View style={styles.hold}>
        <Text style={[styles.holdClock, { color: c.no }]}>SHORT</Text>
        <Text style={[styles.holdText, { color: c.text2 }]}>not complete</Text>
      </View>
    )
  }
  if (state.kind !== 'ready') return <Text style={[styles.holdText, { color: c.text2 }]}> </Text>
  const out = leftMs <= 0
  return (
    <View style={styles.hold}>
      <Text style={[styles.holdClock, { color: out ? c.no : c.ink }]}>{clock(leftMs)}</Text>
      <Text style={[styles.holdText, { color: c.text2 }]}>{out ? 'price expired' : 'price holds'}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  light: { position: 'absolute', top: 0, left: 0, right: 0, aspectRatio: 1 },
  head: { alignItems: 'center', justifyContent: 'center' },
  dial: { position: 'absolute', top: 0 },
  label: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.5 },
  amountRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 6, maxWidth: 220 },
  currency: { fontFamily: fonts.light, fontSize: 32, marginTop: 6, marginRight: 2 },
  amount: { fontFamily: fonts.medium, fontSize: 60, letterSpacing: -3, includeFontPadding: false, flexShrink: 1 },
  hold: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 8 },
  holdClock: { fontFamily: fonts.mono, fontSize: 22, letterSpacing: -0.4 },
  holdText: { fontFamily: fonts.medium, fontSize: 15 },
  slipArea: { flex: 1, paddingHorizontal: 30, paddingTop: 14 },
  failed: { borderRadius: 24, borderWidth: 1, padding: 20, gap: 8 },
  failedTitle: { fontFamily: fonts.semibold, fontSize: 17 },
  failedText: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  foot: { paddingHorizontal: 12, gap: 14 },
  cancelAbove: { alignSelf: 'center' },
  payHere: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 16,
  },
  payHereText: { fontFamily: fonts.medium, fontSize: 15 },
  cancel: { fontFamily: fonts.medium, fontSize: 15, paddingVertical: 6 },
  waitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 6,
  },
  live: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 8, height: 8, borderRadius: 4, shadowOpacity: 1, shadowRadius: 6, elevation: 3 },
  waitText: { fontFamily: fonts.medium, fontSize: 14 },
})
