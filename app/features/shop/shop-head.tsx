import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { fonts, Palette } from '@/constants/theme'

const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`

/**
 * Who is asking to be paid, as the customer sees it at the top of the checkout. The name is the
 * shop's own words, so the wallet address always stands beside it: that is what the money goes to.
 * The shop's name screen previews this same component.
 */
export function ShopHead({
  c,
  name,
  merchant,
  right,
  strong,
}: {
  c: Palette
  name: string
  merchant: string
  right?: ReactNode
  /** On the grey refusal light, secondary text is drawn in ink so it stays readable. */
  strong?: boolean
}) {
  const initial = name ? [...name][0]?.toLocaleUpperCase() : null
  return (
    <View style={styles.head}>
      <View style={[styles.sq, { backgroundColor: c.primaryBg }]} accessible={false}>
        <Text style={[styles.sqText, { color: c.primaryInk }]}>{initial ?? '₦'}</Text>
      </View>
      <View style={styles.shrink}>
        <Text style={[styles.name, { color: c.ink }]} numberOfLines={2}>
          {name || `Shop ${short(merchant)}`}
        </Text>
        <Text style={[styles.sub, { color: strong ? c.ink : c.text2 }]} numberOfLines={1}>
          {name ? (
            <>
              {'asks you to pay · '}
              <Text style={styles.addr}>{short(merchant)}</Text>
            </>
          ) : (
            'asks you to pay'
          )}
        </Text>
      </View>
      {right}
    </View>
  )
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sq: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  sqText: { fontFamily: fonts.semibold, fontSize: 18 },
  shrink: { flex: 1, minWidth: 0 },
  name: { fontFamily: fonts.semibold, fontSize: 15 },
  sub: { fontFamily: fonts.regular, fontSize: 13, marginTop: 2 },
  addr: { fontFamily: fonts.mono, fontSize: 12 },
})
