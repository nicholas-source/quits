import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { Linking, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Circle, Path } from 'react-native-svg'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { day, fonts, light, night, Palette } from '@/constants/theme'
import { RateStatus } from '@/features/till/rate'
import { TillKeypad } from '@/features/till/till-keypad'
import { useNgnRate } from '@/features/till/use-ngn-rate'
import { ellipsify } from '@/utils/ellipsify'
import { formatNaira, formatRate, formatUsdc, KeyPress, pressKey, usdcMicroForNaira } from '@/utils/money'

const COINGECKO_API = 'https://www.coingecko.com/en/api'

/** Hero numeral size by the printed length, so ₦999,999,999 still fits 360 dp on one line. */
function amountSize(printed: string): number {
  if (printed.length <= 6) return 96
  if (printed.length <= 8) return 76
  if (printed.length <= 10) return 60
  return 52
}

function hhmm(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

type Primary = { label: string; sub?: string; enabled: boolean; onPress?: () => void }

export function TillScreen() {
  const scheme = useColorScheme()
  const isDay = scheme === 'light'
  const c = isDay ? day : night
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { account, chain } = useSeekerWallet()
  const rate = useNgnRate()
  const [entry, setEntry] = useState('')

  const naira = entry === '' ? 0n : BigInt(entry)
  const live = rate.kind === 'live'
  const micro = live && naira > 0n ? usdcMicroForNaira(naira, rate.rate.ngnPerUsdc) : undefined
  const printed = formatNaira(naira).slice(1)
  const size = amountSize(printed)

  const onKey = (press: KeyPress) => {
    const next = pressKey(entry, press)
    if (next === null) return false
    setEntry(next)
    return true
  }

  const primary: Primary = !account
    ? {
        label: 'Connect wallet',
        sub: 'USDC from every sale lands here',
        enabled: true,
        onPress: () => router.push('/wallet'),
      }
    : rate.kind === 'down'
      ? { label: 'Can’t charge: no rate', sub: 'Coingecko is unreachable', enabled: false }
      : rate.kind === 'stale'
        ? { label: 'Can’t charge: old rate', sub: `The naira rate is ${rate.minutes} min old`, enabled: false }
        : rate.kind === 'loading'
          ? { label: 'Getting the rate…', enabled: false }
          : naira === 0n
            ? { label: 'Enter a price', sub: 'Customer pays with any Solana token', enabled: false }
            : { label: `Charge ${formatNaira(naira)}`, sub: 'Customer pays with any Solana token', enabled: true }

  const grey = rate.kind === 'down' || rate.kind === 'stale'
  const lightImage = isDay ? (grey ? light.dayGrey : light.day) : grey ? light.nightGrey : light.night

  return (
    <View style={[styles.screen, { backgroundColor: c.bg }]}>
      <Image source={lightImage} style={styles.light} contentFit="cover" accessible={false} transition={300} />

      <View style={[styles.top, { paddingTop: insets.top + 10 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={account ? `Wallet ${account.address}` : 'Connect a wallet'}
          onPress={() => router.push('/wallet')}
          style={[styles.chip, { backgroundColor: c.chipBg, borderColor: c.chipEdge }]}
        >
          <View style={[styles.avatar, { backgroundColor: c.avatarBg }]}>
            <Text style={[styles.avatarText, { color: c.avatarInk }]}>Q</Text>
          </View>
          <Text style={[styles.chipText, { color: c.ink }]}>
            {account ? ellipsify(account.address, 4, '…') : 'No wallet yet'}
          </Text>
          {chain.includes('devnet') ? (
            <Text style={[styles.net, { color: c.bannerInk, backgroundColor: c.banner }]}>DEVNET</Text>
          ) : null}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Wallet and settings"
          onPress={() => router.push('/wallet')}
          style={[styles.round, { backgroundColor: c.chipBg, borderColor: c.chipEdge }]}
        >
          <Svg width={16} height={16} viewBox="0 0 16 16">
            <Circle cx={3} cy={8} r={1.4} fill={c.ink} />
            <Circle cx={8} cy={8} r={1.4} fill={c.ink} />
            <Circle cx={13} cy={8} r={1.4} fill={c.ink} />
          </Svg>
        </Pressable>
      </View>

      <View style={styles.amountBlock}>
        <Text style={[styles.label, { color: c.text2 }]}>NEW SALE</Text>
        <View style={styles.amountRow} accessible accessibilityLabel={`Price ${formatNaira(naira)}`}>
          <Text style={[styles.currency, { color: c.text2, fontSize: size * 0.52 }]}>₦</Text>
          <Text
            style={[
              styles.amount,
              {
                color: naira === 0n ? c.text3 : c.ink,
                fontSize: size,
                lineHeight: size * 1.02,
                letterSpacing: -size * 0.05,
              },
            ]}
            numberOfLines={1}
          >
            {printed}
          </Text>
        </View>
        <Receives c={c} rate={rate} micro={micro} />
        <Attribution c={c} rate={rate} />
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + 14 }]}>
        <TillKeypad c={c} onPress={onKey} />
        <PrimaryButton c={c} primary={primary} />
      </View>
    </View>
  )
}

function Receives({ c, rate, micro }: { c: Palette; rate: RateStatus; micro?: bigint }) {
  if (rate.kind !== 'live') return null
  return (
    <View style={styles.recv}>
      <Image source={require('@/assets/images/usdc.png')} style={styles.usdc} accessible={false} />
      <Text style={[styles.recvText, { color: c.text2 }]}>
        {micro === undefined ? 'Shop gets the full price in USDC' : 'Shop receives '}
        {micro === undefined ? null : (
          <Text style={{ color: c.ink, fontFamily: fonts.semibold }}>{formatUsdc(micro)} USDC</Text>
        )}
      </Text>
    </View>
  )
}

function Attribution({ c, rate }: { c: Palette; rate: RateStatus }) {
  const text =
    rate.kind === 'live'
      ? `₦${formatRate(rate.rate.ngnPerUsdc)} per USDC · updated ${hhmm(rate.rate.updatedAt)} · `
      : rate.kind === 'stale'
        ? `Last rate ₦${formatRate(rate.rate.ngnPerUsdc)}, ${rate.minutes} min old · `
        : rate.kind === 'down'
          ? 'No naira rate right now. Retrying every 30 s · '
          : 'Getting the naira rate · '
  return (
    <Text style={[styles.attr, { color: c.text3 }]}>
      {text}
      <Text
        accessibilityRole="link"
        onPress={() => void Linking.openURL(COINGECKO_API)}
        style={{ color: c.text2, textDecorationLine: 'underline' }}
      >
        Data by Coingecko
      </Text>
    </Text>
  )
}

function PrimaryButton({ c, primary }: { c: Palette; primary: Primary }) {
  const on = primary.enabled
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !on }}
      disabled={!on}
      onPress={primary.onPress}
      style={({ pressed }) => [
        styles.primary,
        { backgroundColor: on ? c.primaryBg : c.disabledBg, opacity: pressed ? 0.9 : 1 },
        on && {
          shadowColor: c.ember,
          shadowOpacity: 0.45,
          shadowRadius: 20,
          shadowOffset: { width: 0, height: 12 },
          elevation: 10,
        },
      ]}
    >
      <View style={styles.primaryText}>
        <Text style={[styles.primaryLabel, { color: on ? c.primaryInk : c.disabledInk }]} numberOfLines={1}>
          {primary.label}
        </Text>
        {primary.sub ? (
          <Text style={[styles.primarySub, { color: on ? c.primarySub : c.disabledInk }]} numberOfLines={1}>
            {primary.sub}
          </Text>
        ) : null}
      </View>
      {on ? (
        <View style={[styles.arrow, { backgroundColor: c.arrowBg }]}>
          <Svg width={20} height={20} viewBox="0 0 20 20">
            <Path
              d="M4 10h12m-5-5 5 5-5 5"
              stroke={c.arrowInk}
              strokeWidth={2}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </Svg>
        </View>
      ) : null}
    </Pressable>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  light: { position: 'absolute', top: 0, left: 0, right: 0, aspectRatio: 1 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingLeft: 6,
    paddingRight: 12,
    borderRadius: 99,
    borderWidth: 1,
    flexShrink: 1,
  },
  avatar: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.semibold, fontSize: 13 },
  chipText: { fontFamily: fonts.medium, fontSize: 14, flexShrink: 1 },
  net: {
    fontFamily: fonts.mono,
    fontSize: 12,
    letterSpacing: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  round: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  amountBlock: { paddingHorizontal: 24, paddingTop: 44 },
  label: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.5 },
  amountRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 12 },
  currency: { fontFamily: fonts.light, marginTop: 6, marginRight: 4 },
  amount: { fontFamily: fonts.medium, flexShrink: 1, includeFontPadding: false },
  recv: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18 },
  usdc: { width: 22, height: 22, borderRadius: 11 },
  recvText: { fontFamily: fonts.medium, fontSize: 17, flexShrink: 1 },
  attr: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 17, marginTop: 10 },
  bottom: { position: 'absolute', left: 12, right: 12, bottom: 0, gap: 12 },
  primary: {
    height: 74,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 24,
    paddingRight: 10,
  },
  primaryText: { flexShrink: 1 },
  primaryLabel: { fontFamily: fonts.semibold, fontSize: 18 },
  primarySub: { fontFamily: fonts.medium, fontSize: 12, marginTop: 2 },
  arrow: { width: 54, height: 54, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
})
