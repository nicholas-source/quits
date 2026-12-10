import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, useColorScheme, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Line, Path } from 'react-native-svg'
import { Primary, PrimaryButton } from '@/components/primary-button'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { day, fonts, light, night, type Palette } from '@/constants/theme'
import { INK, INK2, INK3, Paper } from '@/features/charge/paper'
import {
  byDay,
  dayLabel,
  encodeSale,
  fetchSales,
  type Sale,
  type SalesDay,
  SalesError,
  salesErrorText,
  timeOf,
} from '@/features/sales/sales-client'
import { useShopName } from '@/features/shop/shop-name'
import { formatNaira, formatUsdc } from '@/utils/money'

type State =
  | { kind: 'loading' }
  | { kind: 'failed'; code: SalesError['code'] }
  | { kind: 'ready'; sales: Sale[]; next: string | null; readAt: Date; more: 'idle' | 'loading' | 'failed' }

const code = (e: unknown): SalesError['code'] => (e instanceof SalesError ? e.code : 'unexpected')
const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`

/**
 * The shop's till roll: every sale the chain confirmed into its USDC account, newest first,
 * grouped by day with the day's total at the foot, the way a till prints its end-of-day report.
 * Nothing here is stored by Quits; each row is a transaction, and opens that sale's receipt.
 */
export function SalesScreen() {
  const isDay = useColorScheme() === 'light'
  const c = isDay ? day : night
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { account } = useSeekerWallet()
  const shopName = useShopName(account?.address)
  const merchant = account?.address
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [refreshing, setRefreshing] = useState(false)

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'))

  const load = useCallback(async (shop: string) => {
    try {
      const page = await fetchSales(shop)
      setState({ kind: 'ready', sales: page.sales, next: page.next, readAt: new Date(), more: 'idle' })
    } catch (e) {
      setState({ kind: 'failed', code: code(e) })
    }
  }, [])

  // The screen opens in 'loading'; a pull to refresh keeps the roll on screen while it reads.
  useEffect(() => {
    if (!merchant) return
    let live = true
    fetchSales(merchant)
      .then((page) => {
        if (live) setState({ kind: 'ready', sales: page.sales, next: page.next, readAt: new Date(), more: 'idle' })
      })
      .catch((e: unknown) => {
        if (live) setState({ kind: 'failed', code: code(e) })
      })
    return () => {
      live = false
    }
  }, [merchant])

  const refresh = async () => {
    if (!merchant) return
    setRefreshing(true)
    await load(merchant)
    setRefreshing(false)
  }

  const older = async () => {
    if (!merchant || state.kind !== 'ready' || !state.next || state.more === 'loading') return
    const cursor = state.next
    setState({ ...state, more: 'loading' })
    try {
      const page = await fetchSales(merchant, cursor)
      setState((s) =>
        s.kind === 'ready' ? { ...s, sales: [...s.sales, ...page.sales], next: page.next, more: 'idle' } : s,
      )
    } catch {
      setState((s) => (s.kind === 'ready' ? { ...s, more: 'failed' } : s))
    }
  }

  const open = (sale: Sale) => {
    void Haptics.selectionAsync()
    router.push({ pathname: '/sale', params: { sale: encodeSale(sale) } })
  }

  const primary: Primary =
    state.kind === 'failed'
      ? {
          label: 'Try again',
          sub: 'Read the sales from Solana again',
          enabled: true,
          icon: 'retry',
          onPress: () => void refresh(),
        }
      : { label: 'New sale', sub: 'Back to the till', enabled: true, icon: 'back', onPress: leave }

  return (
    <View style={[styles.screen, { backgroundColor: c.bg }]}>
      <Image source={isDay ? light.day : light.night} style={styles.light} contentFit="cover" accessible={false} />
      <View style={[styles.bar, { paddingTop: insets.top + 10 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back to the till"
          onPress={leave}
          hitSlop={8}
          style={[styles.round, { backgroundColor: c.chipBg, borderColor: c.chipEdge }]}
        >
          <Svg width={14} height={14} viewBox="0 0 14 14">
            <Path d="M2 2l10 10M12 2 2 12" stroke={c.ink} strokeWidth={1.8} strokeLinecap="round" />
          </Svg>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={[styles.body, { paddingBottom: 24 }]}
        refreshControl={
          merchant ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              tintColor={c.ink}
              colors={[c.ember]}
            />
          ) : undefined
        }
      >
        <Text style={[styles.title, { color: c.ink }]} accessibilityRole="header">
          Sales
        </Text>
        <Text style={[styles.sub, { color: c.text2 }]} numberOfLines={1}>
          {merchant ? `${shopName || 'Your shop'} · paid into ${short(merchant)}` : 'No wallet connected'}
        </Text>

        {!merchant ? (
          <Text style={[styles.note, { color: c.text2 }]}>
            Connect the shop’s wallet on the till first. Its sales are read from that wallet’s USDC account.
          </Text>
        ) : state.kind === 'failed' ? (
          <View style={[styles.failed, { borderColor: c.tileEdge, backgroundColor: c.tileTop }]}>
            <Text style={[styles.failedTitle, { color: c.no }]}>Sales not read</Text>
            <Text style={[styles.failedText, { color: c.text2 }]}>{salesErrorText(state.code)}</Text>
          </View>
        ) : (
          <View style={styles.roll}>
            <Paper isDay={isDay} style={styles.paper}>
              <Heads />
              {state.kind === 'loading' ? (
                <Reading />
              ) : state.sales.length === 0 ? (
                <View style={styles.empty}>
                  <Text style={styles.emptyTitle}>No sales yet</Text>
                  <Text style={styles.emptyText}>
                    A sale prints here once Solana confirms the USDC in the shop’s account.
                  </Text>
                </View>
              ) : (
                byDay(state.sales).map((d, i, all) => (
                  <Day
                    key={d.key || 'undated'}
                    day={d}
                    now={state.readAt}
                    first={i === 0}
                    // The oldest day shown may go on past this page: its total says so.
                    partial={i === all.length - 1 && state.next !== null}
                    onOpen={open}
                  />
                ))
              )}
            </Paper>
            {state.kind === 'ready' ? <Below c={c} state={state} onOlder={() => void older()} /> : null}
          </View>
        )}
      </ScrollView>

      <View style={[styles.foot, { paddingBottom: insets.bottom + 14 }]}>
        <PrimaryButton c={c} primary={primary} />
      </View>
    </View>
  )
}

function Heads() {
  return (
    <View style={styles.heads} accessible={false} importantForAccessibility="no-hide-descendants">
      <Text style={[styles.head, styles.colTime]}>TIME</Text>
      <Text style={[styles.head, styles.colPrice]}>PRICE</Text>
      <Text style={[styles.head, styles.colUsdc]}>SHOP GOT, USDC</Text>
    </View>
  )
}

/** Blank lines where the rows will print, while the chain is read. */
function Reading() {
  return (
    <View accessible accessibilityLabel="Reading sales from Solana">
      <Text style={styles.reading}>Reading sales from Solana…</Text>
      {[0.82, 0.64, 0.74].map((w) => (
        <View key={w} style={styles.blankRow}>
          <View style={[styles.blank, { width: 36 }]} />
          <View style={[styles.blank, { flex: w }]} />
          <View style={[styles.blank, { width: 64 }]} />
        </View>
      ))}
    </View>
  )
}

function Day({
  day,
  now,
  first,
  partial,
  onOpen,
}: {
  day: SalesDay
  now: Date
  first: boolean
  partial: boolean
  onOpen: (s: Sale) => void
}) {
  const n = day.sales.length
  return (
    <View style={!first && styles.dayGap}>
      <Text style={styles.dayLabel}>{dayLabel(day.key, now)}</Text>
      {day.sales.map((s) => (
        <Row key={s.signature} sale={s} onOpen={onOpen} />
      ))}
      <Dashes />
      <View
        style={styles.total}
        accessible
        accessibilityLabel={`${partial ? 'Total so far' : 'Total'}, ${n} ${n === 1 ? 'sale' : 'sales'}: ${formatNaira(day.naira)}, the shop got ${formatUsdc(day.usdcMicro)} USDC`}
      >
        <View style={styles.colTimePrice}>
          <Text style={styles.totalLabel}>
            {partial ? 'TOTAL SO FAR' : 'TOTAL'} · {n} {n === 1 ? 'SALE' : 'SALES'}
          </Text>
          <Text style={styles.totalNaira}>{formatNaira(day.naira)}</Text>
        </View>
        <Text style={[styles.totalUsdc, styles.colUsdc]}>{formatUsdc(day.usdcMicro)}</Text>
      </View>
    </View>
  )
}

function Row({ sale, onOpen }: { sale: Sale; onOpen: (s: Sale) => void }) {
  const token = sale.paid?.symbol ?? 'USDC'
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${timeOf(sale.confirmedAt)}, ${formatNaira(sale.naira)} paid in ${token}, the shop got ${formatUsdc(sale.usdcMicro)} USDC. Open the receipt`}
      onPress={() => onOpen(sale)}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <Text style={[styles.time, styles.colTime]}>{timeOf(sale.confirmedAt)}</Text>
      <View style={styles.colPrice}>
        <Text style={styles.naira} numberOfLines={1}>
          {formatNaira(sale.naira)}
        </Text>
        <Text style={styles.token} numberOfLines={1}>
          paid in {token}
        </Text>
      </View>
      <Text style={[styles.usdc, styles.colUsdc]} numberOfLines={1}>
        {formatUsdc(sale.usdcMicro)}
      </Text>
      <Svg width={8} height={12} viewBox="0 0 8 12" style={styles.chev}>
        <Path d="M2 2l4 4-4 4" stroke={INK3} strokeWidth={1.5} fill="none" strokeLinecap="round" />
      </Svg>
    </Pressable>
  )
}

/** The till's tear line above a total. */
function Dashes() {
  const [w, setW] = useState(0)
  return (
    <View style={styles.dashes} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 ? (
        <Svg width={w} height={2}>
          <Line x1={0} y1={1} x2={w} y2={1} stroke={INK3} strokeWidth={1} strokeDasharray="4 4" />
        </Svg>
      ) : null}
    </View>
  )
}

function Below({ c, state, onOlder }: { c: Palette; state: Extract<State, { kind: 'ready' }>; onOlder: () => void }) {
  return (
    <View style={styles.below}>
      <Text style={[styles.readAt, { color: c.text3 }]}>
        READ FROM SOLANA AT {timeOf(state.readAt.toISOString())}
      </Text>
      {state.next ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ busy: state.more === 'loading' }}
          onPress={onOlder}
          disabled={state.more === 'loading'}
          style={({ pressed }) => [
            styles.older,
            { borderColor: c.tileEdge, backgroundColor: pressed ? c.tileTop : 'transparent' },
          ]}
        >
          <Text style={[styles.olderText, { color: c.ink }]}>
            {state.more === 'loading' ? 'Reading older sales…' : 'Older sales'}
          </Text>
          {state.more === 'failed' ? (
            <Text style={[styles.olderFail, { color: c.no }]}>Couldn’t read them. Tap to try again.</Text>
          ) : null}
        </Pressable>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  light: { position: 'absolute', top: 0, left: 0, right: 0, aspectRatio: 1, opacity: 0.6 },
  bar: { flexDirection: 'row', paddingHorizontal: 16 },
  round: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { paddingHorizontal: 16, paddingTop: 16 },
  title: { marginHorizontal: 8, fontFamily: fonts.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.4 },
  sub: { marginHorizontal: 8, marginTop: 4, fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  note: { marginHorizontal: 8, marginTop: 24, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  failed: { marginTop: 24, borderWidth: 1, borderRadius: 18, padding: 18, gap: 6 },
  failedTitle: { fontFamily: fonts.semibold, fontSize: 16 },
  failedText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
  roll: { marginTop: 22 },
  paper: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 18 },
  heads: { flexDirection: 'row', paddingBottom: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: INK3 },
  head: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1, color: INK3 },
  colTime: { width: 52 },
  colPrice: { flex: 1, paddingRight: 8 },
  colTimePrice: { flex: 1, paddingRight: 8 },
  colUsdc: { textAlign: 'right' },
  dayGap: { marginTop: 18 },
  dayLabel: { marginTop: 14, marginBottom: 2, fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.5, color: INK2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingVertical: 8,
    marginHorizontal: -8,
    paddingHorizontal: 8,
    borderRadius: 8,
  },
  rowPressed: { backgroundColor: 'rgba(20,18,15,0.06)' },
  time: { fontFamily: fonts.mono, fontSize: 13, color: INK2 },
  naira: { fontFamily: fonts.medium, fontSize: 17, color: INK, fontVariant: ['tabular-nums'] },
  token: { marginTop: 2, fontFamily: fonts.regular, fontSize: 12, color: INK3 },
  usdc: { fontFamily: fonts.mono, fontSize: 13, color: INK },
  chev: { marginLeft: 8 },
  dashes: { marginTop: 6, height: 2 },
  total: { flexDirection: 'row', alignItems: 'flex-end', paddingTop: 10 },
  totalLabel: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1, color: INK2 },
  totalNaira: { marginTop: 4, fontFamily: fonts.semibold, fontSize: 20, color: INK, fontVariant: ['tabular-nums'] },
  totalUsdc: { fontFamily: fonts.mono, fontSize: 14, color: INK, marginRight: 16 },
  reading: { marginTop: 14, fontFamily: fonts.regular, fontSize: 14, color: INK2 },
  blankRow: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 44 },
  blank: { height: 10, borderRadius: 5, backgroundColor: 'rgba(20,18,15,0.08)' },
  empty: { paddingTop: 18, gap: 6 },
  emptyTitle: { fontFamily: fonts.semibold, fontSize: 17, color: INK },
  emptyText: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20, color: INK2 },
  below: { marginTop: 18, marginHorizontal: 8, gap: 14 },
  readAt: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1, lineHeight: 18 },
  older: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 24,
    paddingHorizontal: 18,
    paddingVertical: 12,
    alignSelf: 'flex-start',
  },
  olderText: { fontFamily: fonts.medium, fontSize: 15 },
  olderFail: { marginTop: 4, fontFamily: fonts.regular, fontSize: 13 },
  foot: { paddingHorizontal: 12, paddingTop: 8 },
})
