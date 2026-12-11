import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { Linking, Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { connectSub, isDeclined, useConnect } from '@/components/use-connect'
import { day, fonts, light, night, Palette } from '@/constants/theme'
import { RateStatus } from '@/features/till/rate'
import { TillKeypad } from '@/features/till/till-keypad'
import { useNgnRate } from '@/features/till/use-ngn-rate'
import { fetchShopAccount, formatSol, useShopAccount } from '@/features/shop/shop-account'
import { useShopName } from '@/features/shop/shop-name'
import { Primary, PrimaryButton } from '@/components/primary-button'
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

export function TillScreen() {
  const scheme = useColorScheme()
  const isDay = scheme === 'light'
  const c = isDay ? day : night
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { account, chain, signAndSendBuilt } = useSeekerWallet()
  const shopName = useShopName(account?.address)
  const rate = useNgnRate()
  const [entry, setEntry] = useState('')
  const wallet = useConnect()
  const shopAccount = useShopAccount(account?.address)
  // Opening the shop's USDC account: idle, fetching a fresh transaction, in the wallet, sent
  // (waiting for the chain), declined in the wallet, or failed on the way.
  const [opening, setOpening] = useState<'idle' | 'preparing' | 'signing' | 'sent' | 'slow' | 'declined' | 'failed'>(
    'idle',
  )
  const openAccount = async () => {
    if (!account) return
    // The transaction is built again at the tap: one read when the till loaded carries a blockhash
    // that Solana stops accepting about a minute later (BlockhashNotFound, run 48378297505).
    setOpening('preparing')
    let fresh
    try {
      fresh = await fetchShopAccount(account.address)
    } catch {
      setOpening('failed')
      return
    }
    if (fresh.state !== 'needed') {
      // Opened meanwhile, or no longer affordable: show what the chain says now.
      setOpening('idle')
      shopAccount.refresh()
      return
    }
    setOpening('signing')
    try {
      await signAndSendBuilt(fresh.transaction)
      setOpening('sent')
    } catch (e) {
      setOpening(isDeclined(e) ? 'declined' : 'failed')
    }
  }
  const sa = shopAccount.view
  const accountOpen = sa.kind === 'ready' && sa.account.state === 'open'
  // Once sent, read the chain again until the account shows up, for a minute at most.
  const waiting = opening === 'sent' && !accountOpen
  useEffect(() => {
    if (!waiting) return
    const id = setInterval(shopAccount.refresh, 2_000)
    const stop = setTimeout(() => setOpening('slow'), 60_000)
    return () => {
      clearInterval(id)
      clearTimeout(stop)
    }
  }, [waiting, shopAccount.refresh])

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
        label: wallet.state === 'opening' ? 'Opening your wallet…' : 'Connect wallet',
        sub: connectSub(wallet.state, 'USDC from every sale lands here'),
        enabled: wallet.state !== 'opening',
        onPress: () => void wallet.run(),
      }
    : shopName === null
      ? {
          label: 'Name your shop',
          sub: 'Customers see it before they pay',
          enabled: true,
          onPress: () => router.push('/shop'),
        }
      : !accountOpen
        ? accountStep()
        : rate.kind === 'down'
          ? { label: 'Can’t charge: no rate', sub: 'Coingecko is unreachable', enabled: false }
          : rate.kind === 'stale'
            ? { label: 'Can’t charge: old rate', sub: `The naira rate is ${rate.minutes} min old`, enabled: false }
            : rate.kind === 'loading'
              ? { label: 'Getting the rate…', enabled: false }
              : naira === 0n
                ? { label: 'Enter a price', sub: 'Customer pays with any Solana token', enabled: false }
                : {
                    label: `Charge ${formatNaira(naira)}`,
                    sub: 'Customer pays with any Solana token',
                    enabled: true,
                    onPress: () => router.push({ pathname: '/charge', params: { naira: entry } }),
                  }

  function accountStep(): Primary {
    if (opening === 'preparing')
      return { label: 'Preparing…', sub: 'Building the transaction for your wallet', enabled: false }
    if (opening === 'signing')
      return { label: 'Approve in your wallet', sub: 'Opening your USDC account', enabled: false }
    if (opening === 'sent') return { label: 'Opening your USDC account…', sub: 'Waiting for Solana', enabled: false }
    if (opening === 'slow' && !accountOpen)
      return {
        label: 'Not open yet',
        sub: 'Solana hasn’t shown it after a minute. Tap to check again',
        enabled: true,
        onPress: () => {
          setOpening('idle')
          shopAccount.refresh()
        },
        icon: 'retry',
      }
    if (sa.kind === 'checking') return { label: 'Checking your USDC account…', enabled: false }
    if (sa.kind === 'unreachable')
      return {
        label: 'Try again',
        sub: 'Couldn’t check your USDC account',
        enabled: true,
        onPress: shopAccount.refresh,
        icon: 'retry',
      }
    const a = sa.account
    if (a.state === 'needed')
      return {
        label: 'Open your USDC account',
        sub:
          opening === 'declined'
            ? 'You declined in your wallet. Tap to try again'
            : opening === 'failed'
              ? 'It didn’t go through. Tap to try again'
              : `A one-time ${formatSol(a.rentLamports)} SOL deposit`,
        enabled: true,
        onPress: () => void openAccount(),
      }
    if (a.state === 'needs_sol')
      return {
        label: 'Add SOL first',
        sub: `Your USDC account needs ${formatSol(a.needLamports)} SOL; you have ${formatSol(a.lamports)}`,
        enabled: true,
        onPress: shopAccount.refresh,
        icon: 'retry',
      }
    return {
      label: 'Try again',
      sub: 'Solana would reject opening your USDC account',
      enabled: true,
      onPress: shopAccount.refresh,
      icon: 'retry',
    }
  }

  const grey = rate.kind === 'down' || rate.kind === 'stale'
  const lightImage = isDay ? (grey ? light.dayGrey : light.day) : grey ? light.nightGrey : light.night

  return (
    <View style={[styles.screen, { backgroundColor: c.bg }]}>
      <Image source={lightImage} style={styles.light} contentFit="cover" accessible={false} transition={300} />

      <View style={[styles.top, { paddingTop: insets.top + 10 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            account
              ? `${shopName ? `Shop ${shopName}` : 'Name your shop'}, paid into ${account.address}`
              : 'Connect a wallet'
          }
          onPress={() => (account ? router.push('/shop') : void wallet.run())}
          style={[styles.chip, { backgroundColor: c.chipBg, borderColor: c.chipEdge }]}
        >
          <View style={[styles.avatar, { backgroundColor: c.avatarBg }]}>
            <Text style={[styles.avatarText, { color: c.avatarInk }]}>
              {shopName ? [...shopName][0]?.toLocaleUpperCase() : 'Q'}
            </Text>
          </View>
          {account && shopName ? (
            // Two wallets can carry the same name; the address says which one the money goes to.
            <View style={styles.chipName}>
              <Text style={[styles.chipText, styles.chipTight, { color: c.ink }]} numberOfLines={1}>
                {shopName}
              </Text>
              <Text style={[styles.chipAddr, { color: c.text2 }]} numberOfLines={1}>
                {ellipsify(account.address, 4, '…')}
              </Text>
            </View>
          ) : (
            <Text style={[styles.chipText, { color: c.ink }]} numberOfLines={1}>
              {!account ? 'No wallet yet' : ellipsify(account.address, 4, '…')}
            </Text>
          )}
          {chain.includes('devnet') ? (
            <Text style={[styles.net, { color: c.bannerInk, backgroundColor: c.banner }]}>DEVNET</Text>
          ) : null}
        </Pressable>
        <View style={styles.right}>
          {account ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Sales: this shop's past sales and receipts"
              onPress={() => router.push('/sales')}
              style={[styles.chip, styles.payChip, { backgroundColor: c.chipBg, borderColor: c.chipEdge }]}
            >
              <Svg width={16} height={16} viewBox="0 0 16 16">
                <Path
                  d="M3.5 1.5h9v13l-1.5-1-1.5 1-1.5-1-1.5 1-1.5-1-1.5 1zM6 5h4M6 8h4M6 11h2"
                  stroke={c.ink}
                  strokeWidth={1.4}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </Svg>
              <Text style={[styles.chipText, { color: c.ink }]}>Sales</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Pay a shop: scan its code"
            onPress={() => router.push('/scan')}
            style={[styles.chip, styles.payChip, { backgroundColor: c.chipBg, borderColor: c.chipEdge }]}
          >
            <Svg width={16} height={16} viewBox="0 0 16 16">
              <Path
                d="M1.5 5V3a1.5 1.5 0 0 1 1.5-1.5h2M11 1.5h2A1.5 1.5 0 0 1 14.5 3v2M14.5 11v2a1.5 1.5 0 0 1-1.5 1.5h-2M5 14.5H3A1.5 1.5 0 0 1 1.5 13v-2M4.5 8h7"
                stroke={c.ink}
                strokeWidth={1.5}
                fill="none"
                strokeLinecap="round"
              />
            </Svg>
            <Text style={[styles.chipText, { color: c.ink }]}>Pay</Text>
          </Pressable>
        </View>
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
        {'Data\u00a0by\u00a0Coingecko'}
      </Text>
    </Text>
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
    height: 44,
    paddingLeft: 8,
    paddingRight: 12,
    borderRadius: 99,
    borderWidth: 1,
    flexShrink: 1,
  },
  avatar: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.semibold, fontSize: 13 },
  chipText: { fontFamily: fonts.medium, fontSize: 14, flexShrink: 1 },
  chipName: { flexShrink: 1 },
  chipTight: { lineHeight: 17 },
  chipAddr: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 15 },
  net: {
    fontFamily: fonts.mono,
    fontSize: 12,
    letterSpacing: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: 'hidden',
  },
  payChip: { paddingLeft: 12, paddingRight: 14 },
  right: { flexDirection: 'row', gap: 8, marginLeft: 8 },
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
})
