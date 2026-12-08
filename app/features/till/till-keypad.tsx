import * as Haptics from 'expo-haptics'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Path } from 'react-native-svg'
import { fonts, Palette } from '@/constants/theme'
import { KeyPress } from '@/utils/money'

const KEYS: { label: string; press: KeyPress; fn?: boolean }[] = [
  ...['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => ({
    label: d,
    press: { kind: 'digit', digit: d } as KeyPress,
  })),
  { label: '00', press: { kind: 'double-zero' }, fn: true },
  { label: '0', press: { kind: 'digit', digit: '0' } },
  { label: 'Delete', press: { kind: 'delete' }, fn: true },
]

/** 3×4 till keypad. `onPress` returns false when the press was refused, which buzzes a warning. */
export function TillKeypad({ c, onPress }: { c: Palette; onPress: (press: KeyPress) => boolean }) {
  return (
    <View style={styles.grid}>
      {KEYS.map((k) => (
        <Pressable
          key={k.label}
          accessibilityRole="button"
          accessibilityLabel={k.label}
          onPress={() => {
            const ok = onPress(k.press)
            if (ok) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
            else void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
          }}
          style={({ pressed }) => [
            styles.key,
            !k.fn && { backgroundColor: pressed ? c.keyPressed : c.tileTop, borderTopColor: c.tileEdge },
            k.fn && pressed && { backgroundColor: c.tileTop },
            pressed && { borderColor: c.ember },
          ]}
        >
          {k.press.kind === 'delete' ? (
            <Svg width={24} height={18} viewBox="0 0 24 18">
              <Path
                d="M8 1h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H8L1 9z"
                fill="none"
                stroke={c.text3}
                strokeWidth={1.6}
                strokeLinejoin="round"
              />
              <Path d="M12 6l6 6m0-6-6 6" stroke={c.text3} strokeWidth={1.6} strokeLinecap="round" />
            </Svg>
          ) : (
            <Text style={[styles.label, { color: k.fn ? c.text3 : c.ink }, k.fn && styles.fnLabel]}>{k.label}</Text>
          )}
        </Pressable>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  key: {
    width: '31.9%',
    flexGrow: 1,
    height: 62,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 1,
    borderTopColor: 'transparent',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  label: { fontFamily: fonts.regular, fontSize: 28, letterSpacing: -0.5 },
  fnLabel: { fontSize: 22 },
})
