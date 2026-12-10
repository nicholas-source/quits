import { Image } from 'expo-image'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { StyleSheet, Text, useColorScheme, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { PrimaryButton } from '@/components/primary-button'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { day, fonts, light, night } from '@/constants/theme'
import { Receipt } from '@/features/receipt/receipt'
import { asConfirmed, decodeSale, settledRate } from '@/features/sales/sales-client'

/**
 * A past sale's receipt, reopened from the Sales roll. Every figure is the one read from that
 * sale's transaction; the rate is the one it settled at (naira over the USDC received).
 */
export function SaleReceiptScreen() {
  const isDay = useColorScheme() === 'light'
  const c = isDay ? day : night
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { account } = useSeekerWallet()
  const { sale: param } = useLocalSearchParams<{ sale: string }>()
  const sale = decodeSale(param)
  const back = () => (router.canGoBack() ? router.back() : router.replace('/sales'))

  if (!sale || !account) {
    return (
      <View style={[styles.screen, { backgroundColor: c.bg, paddingTop: insets.top + 24 }]}>
        <View style={styles.missing}>
          <Text style={[styles.title, { color: c.ink }]}>Receipt not available</Text>
          <Text style={[styles.text, { color: c.text2 }]}>
            {account ? 'Open it again from the Sales list.' : 'Connect the shop’s wallet to see its receipts.'}
          </Text>
        </View>
        <View style={[styles.foot, { paddingBottom: insets.bottom + 14 }]}>
          <PrimaryButton c={c} primary={{ label: 'Back', enabled: true, icon: 'back', onPress: back }} />
        </View>
      </View>
    )
  }

  return (
    <View style={[styles.screen, { backgroundColor: c.bg }]}>
      <Image source={isDay ? light.day : light.night} style={styles.light} contentFit="cover" accessible={false} />
      <Receipt
        c={c}
        naira={sale.naira}
        merchant={account.address}
        ngnPerUsdc={settledRate(sale.naira, sale.usdcMicro)}
        status={asConfirmed(sale)}
        action={{ label: 'Back to sales', sub: 'This receipt stays on chain', onPress: back, icon: 'back' }}
        side="shop"
        rate="settled"
      />
    </View>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  light: { position: 'absolute', top: 0, left: 0, right: 0, aspectRatio: 1 },
  missing: { flex: 1, paddingHorizontal: 24, gap: 8 },
  title: { fontFamily: fonts.semibold, fontSize: 22 },
  text: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  foot: { paddingHorizontal: 12 },
})
