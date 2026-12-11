import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import { useEffect } from 'react'
import { Linking, Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { PrimaryButton } from '@/components/primary-button'
import { fonts, Palette } from '@/constants/theme'
import { PayStatus } from '@/features/charge/status-client'
import { explorerTx, shareText } from '@/features/receipt/receipt-share'
import { formatNaira, formatPremium, formatRate, formatToken, formatUsdc } from '@/utils/money'

const PAPER = '#F6F1E8'
const INK = '#141210'
const INK3 = '#625B51'
const CARBON = '#E9E4F0'
const CARBON_INK = '#26339A'
const CARBON_LABEL = '#4A54A8'
const SEAL = require('@/assets/images/seal.webp')
const COINGECKO = 'https://www.coingecko.com/en/api'
/** The seal presses only once the receipt is on screen, so the press reads as the confirmation. */
const SEAL_DELAY = 320
const SIDE = 18
const PERF = 16

type Confirmed = Extract<PayStatus, { state: 'confirmed' }>

/** The hero amount shrinks with its digit count and never wraps (DESIGN.md). */
function amountSize(naira: bigint): number {
  const digits = naira.toString().length
  return digits <= 6 ? 50 : digits <= 8 ? 42 : 36
}

function short(s: string): string {
  return `${s.slice(0, 4)}…${s.slice(-4)}`
}

function clockOf(iso: string | null): string | null {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * The receipt: the charge slip as the customer's copy over the shop's carbon copy, joined by a
 * perforation. Every line on it is read from the confirmed transaction or the charge it paid. The
 * gold seal is pressed on last, because this screen only exists once the shop's USDC was read back.
 */
export function Receipt({
  c,
  naira,
  merchant,
  ngnPerUsdc,
  status,
  action,
  side = 'customer',
  rate = 'quoted',
}: {
  c: Palette
  naira: bigint
  /** The shop's wallet, where the USDC landed. */
  merchant: string
  /** The rate the charge was priced at, or for a reopened sale the rate it settled at. */
  ngnPerUsdc: string
  status: Confirmed
  /** The screen's one primary action: a new sale for the shop, done for the customer. */
  action: { label: string; sub: string; onPress: () => void; icon?: 'arrow' | 'back' }
  /** Whose phone shows it: the wording follows the reader, the copies stay where they are. */
  side?: 'customer' | 'shop'
  /**
   * 'quoted': the Coingecko rate the till priced the charge at. 'settled': naira over the USDC the
   * shop received, for a sale reopened from the chain, where the quoted rate isn't recorded.
   */
  rate?: 'quoted' | 'settled'
}) {
  const settled = rate === 'settled'
  const shop = side === 'shop'
  const insets = useSafeAreaInsets()
  const reduce = useReducedMotion()
  const at = clockOf(status.confirmedAt)
  const viaUsdc = status.paid?.symbol === 'USDC'

  const seal = useSharedValue(0)
  useEffect(() => {
    const duration = reduce ? 150 : 260
    seal.set(withDelay(SEAL_DELAY, withTiming(1, { duration, easing: Easing.out(Easing.cubic) })))
    const t = setTimeout(
      () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy),
      SEAL_DELAY + (reduce ? 0 : duration - 40),
    )
    return () => clearTimeout(t)
  }, [reduce, seal])
  const sealStyle = useAnimatedStyle(() => ({
    opacity: seal.value,
    transform: [{ rotate: '-10deg' }, { scale: reduce ? 1 : 1.5 - 0.5 * seal.value }],
  }))

  return (
    <View style={styles.fill}>
      <ScrollView
        contentContainerStyle={[styles.scroll, { paddingTop: insets.top + 18 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headRow}>
          <View style={styles.head} accessible accessibilityRole="header">
            <View style={[styles.okDot, { backgroundColor: c.ok }]}>
              <Svg width={14} height={14} viewBox="0 0 12 12">
                <Path
                  d="M2.5 6.2 5 8.6l4.6-5"
                  stroke={c.bg}
                  strokeWidth={1.8}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
            </View>
            <Text style={[styles.title, { color: c.ink }]}>Paid in full</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Share receipt"
            accessibilityHint="Sends the price, the USDC and the Verify link to another app"
            hitSlop={6}
            onPress={() => {
              void Haptics.selectionAsync()
              void Share.share({ message: shareText(naira, status, at) }).catch(() => {})
            }}
            style={({ pressed }) => [
              styles.share,
              { backgroundColor: c.tileTop, borderColor: c.tileEdge, opacity: pressed ? 0.85 : 1 },
            ]}
          >
            <Svg width={16} height={16} viewBox="0 0 20 20">
              <Path
                d="M10 12.5V3M6.5 6.5 10 3l3.5 3.5M5 9.5H4v7.5h12V9.5h-1"
                stroke={c.ink}
                strokeWidth={1.8}
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </Svg>
            <Text style={[styles.shareText, { color: c.ink }]}>Share</Text>
          </Pressable>
        </View>
        <Text style={[styles.sub, { color: c.text2 }]}>
          {`Confirmed on Solana${at ? ` at ${at}` : ''}. ${shop ? 'Your' : 'The shop’s'} USDC was read back from the transaction.`}
        </Text>

        <View>
          <View style={[styles.sheet, styles.top]}>
            <View style={styles.rh}>
              <Text style={styles.rhText}>{shop ? 'CUSTOMER’S PAYMENT' : 'CUSTOMER COPY'}</Text>
              {at ? <Text style={styles.rhText}>{at}</Text> : null}
            </View>
            <View style={styles.amountRow} accessible accessibilityLabel={`${formatNaira(naira)} paid`}>
              <Text style={styles.cur}>₦</Text>
              <Text style={[styles.amount, { fontSize: amountSize(naira) }]} numberOfLines={1}>
                {formatNaira(naira).slice(1)}
              </Text>
            </View>
            {status.paid ? (
              <Row
                k={shop ? 'Customer paid' : 'You paid'}
                v={`${formatToken(status.paid.amount, status.paid.decimals)} ${status.paid.symbol}`}
              />
            ) : null}
            {viaUsdc ? (
              <Row k="Price vs Coingecko" v="USDC, no swap" />
            ) : status.premiumBps !== null ? (
              <Row k="Price vs Coingecko" v={`${formatPremium(status.premiumBps)} · fair`} />
            ) : null}
            <Row k={settled ? 'Settled rate' : 'Rate'} v={`₦${formatRate(ngnPerUsdc)} / USDC`} last />
            {settled && (viaUsdc || status.premiumBps === null) ? null : (
              <Pressable
                accessibilityRole="link"
                onPress={() => void Linking.openURL(COINGECKO)}
                hitSlop={8}
                style={styles.attrWrap}
              >
                <Text style={styles.attr}>
                  {settled ? 'Market price: ' : 'Rate and market price: '}
                  <Text style={styles.attrLink}>Data by Coingecko</Text>
                </Text>
              </Pressable>
            )}
          </View>

          <Perforation bg={c.bg} />

          <View style={[styles.sheet, styles.stub]}>
            <Text style={[styles.rhText, { color: CARBON_LABEL }]}>SHOP COPY</Text>
            <Text style={[styles.got, naira >= 1_000_000n && styles.gotLong]}>{`${formatNaira(naira)} received`}</Text>
            <Text style={styles.gotu}>{`${formatUsdc(status.usdcMicro)} USDC`}</Text>
            <Text style={[styles.gotNote]}>read from chain</Text>
            <Row k="Into" v={short(merchant)} carbon />
            <Row k="Signature" v={short(status.signature)} carbon last />
            <Animated.View
              style={[styles.seal, sealStyle]}
              accessible
              accessibilityLabel="Quits seal: paid in full, confirmed on Solana"
            >
              <Image source={SEAL} style={styles.sealImg} contentFit="contain" />
            </Animated.View>
          </View>
        </View>
      </ScrollView>

      <View style={[styles.actions, { paddingBottom: insets.bottom + 14 }]}>
        <Pressable
          accessibilityRole="link"
          accessibilityHint="Opens the transaction in the Solana Explorer"
          onPress={() => void Linking.openURL(explorerTx(status.signature))}
          style={({ pressed }) => [
            styles.verify,
            { backgroundColor: c.tileTop, borderColor: c.tileEdge, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={[styles.verifyText, { color: c.ink }]}>Verify</Text>
          <Svg width={14} height={14} viewBox="0 0 14 14">
            <Path d="M4 10 10 4M5 4h5v5" stroke={c.amber} strokeWidth={1.6} fill="none" strokeLinecap="round" />
          </Svg>
        </Pressable>
        <View style={styles.fill}>
          <PrimaryButton c={c} primary={{ ...action, enabled: true }} />
        </View>
      </View>
    </View>
  )
}

function Row({ k, v, carbon, last }: { k: string; v: string; carbon?: boolean; last?: boolean }) {
  return (
    <View
      style={[
        styles.row,
        !last && { borderBottomWidth: 1, borderBottomColor: carbon ? 'rgba(38,51,154,0.2)' : 'rgba(20,18,16,0.15)' },
      ]}
    >
      <Text style={[styles.k, carbon && { color: CARBON_LABEL }]} numberOfLines={1}>
        {k}
      </Text>
      <Text style={[styles.v, carbon && { color: CARBON_INK }]} numberOfLines={1}>
        {v}
      </Text>
    </View>
  )
}

/** The tear line between the two copies: punched notches at each edge and a dashed rule. */
// Enough dashes for the widest phone; the rule clips them to the paper.
const DASHES = Array.from({ length: 80 }, (_, n) => n)

function Perforation({ bg }: { bg: string }) {
  return (
    <View style={styles.perf}>
      <View style={[styles.perfHalf, { backgroundColor: PAPER }]} />
      <View style={[styles.perfHalf, { backgroundColor: CARBON }]} />
      <View style={[styles.notch, { left: -8, backgroundColor: bg }]} />
      <View style={[styles.notch, { right: -8, backgroundColor: bg }]} />
      <View style={styles.dashes}>
        {DASHES.map((n) => (
          <View key={n} style={styles.dash} />
        ))}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  scroll: { paddingHorizontal: SIDE, paddingBottom: 18 },
  headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 },
  okDot: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.semibold, fontSize: 30, letterSpacing: -0.6 },
  sub: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, marginTop: 10, marginBottom: 20 },
  sheet: { paddingHorizontal: 20 },
  top: { backgroundColor: PAPER, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 18, paddingBottom: 12 },
  rh: { flexDirection: 'row', justifyContent: 'space-between' },
  rhText: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.4, color: INK3 },
  amountRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 10, marginBottom: 8 },
  cur: { fontFamily: fonts.light, fontSize: 26, color: INK, marginTop: 4, marginRight: 2 },
  amount: { fontFamily: fonts.medium, fontSize: 50, letterSpacing: -2.6, color: INK, includeFontPadding: false },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, gap: 12 },
  k: { fontFamily: fonts.regular, fontSize: 13, color: INK3, flexShrink: 0 },
  v: { fontFamily: fonts.mono, fontSize: 13, color: INK, flexShrink: 1 },
  attrWrap: { marginTop: 6, alignSelf: 'flex-start' },
  attr: { fontFamily: fonts.regular, fontSize: 12, color: INK3 },
  attrLink: { textDecorationLine: 'underline', color: INK },
  stub: {
    backgroundColor: CARBON,
    borderBottomLeftRadius: 22,
    borderBottomRightRadius: 22,
    paddingTop: 14,
    paddingBottom: 10,
  },
  // Room on the right for the seal, so it never sits on the amount the shop received.
  got: {
    fontFamily: fonts.semibold,
    fontSize: 26,
    letterSpacing: -1,
    color: CARBON_INK,
    marginTop: 8,
    marginRight: 104,
  },
  gotLong: { fontSize: 22 },
  gotu: { fontFamily: fonts.mono, fontSize: 14, color: CARBON_INK, marginTop: 4 },
  gotNote: { fontFamily: fonts.mono, fontSize: 12, color: CARBON_LABEL, marginBottom: 6 },
  seal: { position: 'absolute', right: 10, top: 6, width: 108, height: 108 },
  sealImg: { width: '100%', height: '100%' },
  perf: { height: PERF, overflow: 'hidden' },
  perfHalf: { flex: 1 },
  dashes: {
    position: 'absolute',
    left: 14,
    right: 14,
    top: PERF / 2 - 0.75,
    flexDirection: 'row',
    gap: 4,
    overflow: 'hidden',
  },
  dash: { width: 5, height: 1.5, backgroundColor: 'rgba(20,18,16,0.35)' },
  notch: { position: 'absolute', top: 0, width: PERF, height: PERF, borderRadius: PERF / 2 },
  actions: { flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 8 },
  verify: {
    width: 116,
    height: 74,
    borderRadius: 24,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  verifyText: { fontFamily: fonts.semibold, fontSize: 16 },
  share: {
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  shareText: { fontFamily: fonts.semibold, fontSize: 15 },
})
