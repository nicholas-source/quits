import { useEffect, useMemo } from 'react'
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Path } from 'react-native-svg'
import { fonts } from '@/constants/theme'
import { INK, INK2, INK3, PAPER, Paper, STAMP } from '@/features/charge/paper'
import { qrMatrix, qrPath } from '@/features/charge/qr'

const QR = 196
const COINGECKO = 'https://www.coingecko.com/en/api'

/**
 * The paper slip the till prints: the QR for the customer, the USDC the shop gets, and the rate it
 * was priced at. It prints down from the top of the screen once. Once the code can't be paid (the
 * hold ended, or the sale settled) it fades so nobody scans it; an expired slip is also stamped.
 */
export function Slip({
  link,
  header,
  attribution,
  caption,
  dead,
  stamp: stampText,
  isDay,
}: {
  link: string
  header: string
  attribution: string
  caption: string
  /** The code can no longer be paid. */
  dead: boolean
  stamp: string | null
  isDay: boolean
}) {
  const reduce = useReducedMotion()
  const d = useMemo(() => {
    const m = qrMatrix(link)
    return { size: m.size, path: qrPath(m) }
  }, [link])
  const height = useSharedValue(0)
  const printed = useSharedValue(0)
  const stamp = useSharedValue(stampText ? 1 : 0)

  useEffect(() => {
    stamp.set(withTiming(stampText ? 1 : 0, { duration: reduce ? 150 : 200, easing: Easing.out(Easing.back(2)) }))
  }, [stampText, reduce, stamp])

  const paper = useAnimatedStyle(() =>
    reduce ? { opacity: printed.value } : { transform: [{ translateY: -(1 - printed.value) * (height.value + 40) }] },
  )
  const stampStyle = useAnimatedStyle(() => ({
    opacity: stamp.value,
    transform: [{ rotate: '-8deg' }, { scale: reduce ? 1 : 1.3 - 0.3 * stamp.value }],
  }))

  return (
    <View style={styles.clip}>
      <Animated.View
        style={paper}
        onLayout={(e) => {
          if (height.get() === 0) {
            height.set(e.nativeEvent.layout.height)
            printed.set(withTiming(1, { duration: reduce ? 150 : 420, easing: Easing.out(Easing.cubic) }))
          }
        }}
      >
        <Paper isDay={isDay} style={styles.paper}>
          <Text style={styles.header} numberOfLines={1}>
            {header}
          </Text>
          <View style={[styles.qr, dead && styles.dead]} accessible accessibilityLabel="Payment QR code">
            <Svg width={QR} height={QR} viewBox={`-2 -2 ${d.size + 4} ${d.size + 4}`}>
              <Path d={d.path} fill={INK} />
            </Svg>
            <View style={[styles.logo, { borderColor: isDay ? PAPER.day : PAPER.night }]}>
              <Text style={styles.logoText}>Q</Text>
            </View>
          </View>
          <Text style={styles.caption}>{caption}</Text>
          <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(COINGECKO)} hitSlop={8}>
            <Text style={styles.attr}>
              {`${attribution} · `}
              <Text style={styles.attrLink}>{'Data\u00a0by\u00a0Coingecko'}</Text>
            </Text>
          </Pressable>
          <Animated.View pointerEvents="none" style={[styles.stamp, stampStyle]}>
            <Text style={styles.stampText}>{stampText ?? ''}</Text>
          </Animated.View>
        </Paper>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  clip: { overflow: 'hidden', paddingBottom: 24, marginBottom: -24 },
  paper: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 14,
    alignItems: 'center',
  },
  header: { alignSelf: 'stretch', fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1, color: INK3 },
  qr: { width: QR, height: QR, marginTop: 14, marginBottom: 10, alignItems: 'center', justifyContent: 'center' },
  dead: { opacity: 0.18 },
  logo: {
    position: 'absolute',
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: INK,
    borderWidth: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { fontFamily: fonts.semibold, fontSize: 18, color: '#F2ECE2' },
  caption: { fontFamily: fonts.medium, fontSize: 14, color: INK2, textAlign: 'center' },
  attr: { fontFamily: fonts.regular, fontSize: 12, color: INK3, textAlign: 'center', marginTop: 6 },
  attrLink: { textDecorationLine: 'underline' },
  stamp: {
    position: 'absolute',
    top: '40%',
    borderWidth: 3,
    borderColor: STAMP,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 4,
  },
  stampText: { fontFamily: fonts.semibold, fontSize: 32, letterSpacing: 4, color: STAMP },
})
