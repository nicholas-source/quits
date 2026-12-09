import { useState } from 'react'
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native'
import Svg, { Line, Path } from 'react-native-svg'
import { fonts } from '@/constants/theme'

// The till's paper. It is always light, on night and day alike: the slip the till prints, the
// customer's slip at checkout and the receipt are the same material.

/** Paper on a night screen, and on a day screen (whiter, so it stands off the warm background). */
export const PAPER = { night: '#F6F1E8', day: '#FFFCF7' }
/** On day, paper sits on paper: a hairline gives it an edge. Night needs none. */
export const PAPER_EDGE = 'rgba(20,18,15,0.14)'
export const INK = '#141210'
export const INK2 = '#3B3731'
export const INK3 = '#625B51'
export const STAMP = '#C8361C'
/** The fair-price green, darkened for light paper (the day `ok`). */
export const PAPER_OK = '#1A7446'
/** A refusal's reason sits on a pale stamp-red wash. */
export const WHY_BG = '#F6DED6'
export const WHY_INK = '#9E2A17'

const TOOTH = 14

/**
 * A strip of paper with the torn zigzag bottom edge. Children are laid out on the paper; the edge
 * is drawn once the width is known.
 */
export function Paper({
  isDay,
  style,
  children,
}: {
  isDay: boolean
  style?: StyleProp<ViewStyle>
  children: React.ReactNode
}) {
  const [width, setWidth] = useState(0)
  const fill = isDay ? PAPER.day : PAPER.night
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View
        style={[
          styles.paper,
          { backgroundColor: fill },
          isDay && { borderColor: PAPER_EDGE, borderWidth: StyleSheet.hairlineWidth, borderBottomWidth: 0 },
          style,
        ]}
      >
        {children}
      </View>
      {width > 0 ? <Zigzag width={width} fill={fill} edge={isDay ? PAPER_EDGE : null} /> : null}
    </View>
  )
}

function Zigzag({ width, fill, edge }: { width: number; fill: string; edge: string | null }) {
  const h = TOOTH / 2
  const teeth = Array.from(
    { length: Math.ceil(width / TOOTH) },
    (_, i) => `L${i * TOOTH + TOOTH / 2} ${h}L${Math.min(width, (i + 1) * TOOTH)} 0`,
  ).join('')
  return (
    <Svg width={width} height={h + 1} viewBox={`0 0 ${width} ${h + 1}`}>
      <Path fill={fill} d={`M0 0${teeth}Z`} />
      {edge ? <Path d={`M0 0${teeth}`} stroke={edge} strokeWidth={1} fill="none" /> : null}
    </Svg>
  )
}

/** The red rubber stamp: NOT TAKEN, NOT SENT, EXPIRED. Ink, a border and a slight tilt. */
export function Stamp({ text, size = 'small', tilt = -4 }: { text: string; size?: 'small' | 'large'; tilt?: number }) {
  const large = size === 'large'
  return (
    <View
      style={[styles.stamp, large ? styles.stampLarge : styles.stampSmall, { transform: [{ rotate: `${tilt}deg` }] }]}
    >
      <Text style={[styles.stampText, large ? styles.stampTextLarge : styles.stampTextSmall]}>{text}</Text>
    </View>
  )
}

/** A perforation across the paper: the line between the price and its checks. */
export function Perforation() {
  return (
    <Svg width="100%" height={2} style={styles.perf}>
      <Line x1="0" y1="1" x2="100%" y2="1" stroke="rgba(20,18,15,0.24)" strokeWidth={1.5} strokeDasharray="5 4" />
    </Svg>
  )
}

const styles = StyleSheet.create({
  paper: { borderTopLeftRadius: 20, borderTopRightRadius: 20 },
  stamp: { borderColor: STAMP, alignSelf: 'flex-start' },
  stampSmall: { borderWidth: 1.5, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 },
  stampLarge: { borderWidth: 2.5, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  stampText: { fontFamily: fonts.semibold, color: STAMP },
  stampTextSmall: { fontSize: 12, letterSpacing: 1.2 },
  stampTextLarge: { fontSize: 16, letterSpacing: 2 },
  perf: { marginTop: 16 },
})
