import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { fonts, Palette } from '@/constants/theme'

export type Primary = {
  label: string
  sub?: string
  enabled: boolean
  onPress?: () => void
  /** The glyph in the square: forward (default), retry, or back. */
  icon?: 'arrow' | 'retry' | 'back'
}

const GLYPH = {
  arrow: 'M4 10h12m-5-5 5 5-5 5',
  retry: 'M16 10a6 6 0 1 1-1.8-4.3M16 4v3.4h-3.4',
  back: 'M16 10H4m5-5-5 5 5 5',
}

/** The one primary action on a screen: 74 dp, label and reason, an arrow square when it can act. */
export function PrimaryButton({ c, primary }: { c: Palette; primary: Primary }) {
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
      <View style={styles.text}>
        <Text style={[styles.label, { color: on ? c.primaryInk : c.disabledInk }]} numberOfLines={1}>
          {primary.label}
        </Text>
        {primary.sub ? (
          <Text style={[styles.sub, { color: on ? c.primarySub : c.disabledInk }]} numberOfLines={1}>
            {primary.sub}
          </Text>
        ) : null}
      </View>
      {on ? (
        <View style={[styles.square, { backgroundColor: c.arrowBg }]}>
          <Svg width={20} height={20} viewBox="0 0 20 20">
            <Path
              d={GLYPH[primary.icon ?? 'arrow']}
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
  primary: {
    height: 74,
    borderRadius: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 24,
    paddingRight: 10,
  },
  text: { flexShrink: 1 },
  label: { fontFamily: fonts.semibold, fontSize: 18 },
  sub: { fontFamily: fonts.medium, fontSize: 12, marginTop: 2 },
  square: { width: 54, height: 54, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
})
