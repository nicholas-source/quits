import { BarcodeScanningResult, CameraView, useCameraPermissions } from 'expo-camera'
import * as Haptics from 'expo-haptics'
import { useIsFocused, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Linking, Pressable, StyleSheet, Text, useColorScheme, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { Primary, PrimaryButton } from '@/components/primary-button'
import { day, fonts, night, Palette } from '@/constants/theme'
import { readScan } from '@/features/scan/read-scan'

/** How long a "not a Quits code" note stays up while the camera keeps looking. */
const NOTE_MS = 3500
/** Over a live camera the chrome is always dark glass and white ink, whatever the time of day. */
const GLASS = 'rgba(12,10,9,0.62)'

/**
 * The customer's way into a checkout: point the camera at the code on the shop's till. Only a
 * Quits charge opens the checkout, which then checks the charge with the server. The camera runs
 * only while this screen is in front, and reads QR codes only.
 */
export function ScanScreen() {
  const c = useColorScheme() === 'light' ? day : night
  const router = useRouter()
  const focused = useIsFocused()
  const insets = useSafeAreaInsets()
  const { width } = useWindowDimensions()
  const [permission, requestPermission] = useCameraPermissions()
  const [torch, setTorch] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [mountError, setMountError] = useState<string | null>(null)
  const opened = useRef(false)
  const lastData = useRef<string | null>(null)

  useEffect(() => {
    if (!note) return
    const t = setTimeout(() => {
      lastData.current = null
      setNote(null)
    }, NOTE_MS)
    return () => clearTimeout(t)
  }, [note])

  function onScanned({ data }: BarcodeScanningResult) {
    // The camera reports the same code many times a second; act once per code.
    if (opened.current || data === lastData.current) return
    lastData.current = data
    const scan = readScan(data)
    if (scan.kind === 'pay') {
      opened.current = true
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
      router.replace({ pathname: '/pay/[token]', params: { token: scan.token } })
    } else {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
      setNote(scan.message)
    }
  }

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'))

  if (!permission) return <View style={[styles.screen, { backgroundColor: c.bg }]} />

  if (!permission.granted || mountError) {
    const blocked = !permission.granted && !permission.canAskAgain
    const primary: Primary = mountError
      ? { label: 'Try again', sub: 'Restart the camera', enabled: true, onPress: () => setMountError(null) }
      : blocked
        ? {
            label: 'Open settings',
            sub: 'Allow the camera for Quits',
            enabled: true,
            onPress: () => void Linking.openSettings(),
          }
        : {
            label: 'Allow camera',
            sub: 'Used only to read the code',
            enabled: true,
            onPress: () => void requestPermission(),
          }
    return (
      <View style={[styles.screen, { backgroundColor: c.bg, paddingTop: insets.top + 10 }]}>
        <View style={styles.bar}>
          <CloseButton c={c} onPress={close} glass={false} />
        </View>
        <View style={styles.askBody}>
          <Text style={[styles.askTitle, { color: c.ink }]}>
            {mountError ? 'The camera didn’t start' : blocked ? 'The camera is off for Quits' : 'Scan the shop’s code'}
          </Text>
          <Text style={[styles.askText, { color: c.text2 }]}>
            {mountError
              ? mountError
              : blocked
                ? 'Turn the camera on for Quits in Settings, or open the payment link the shop sent you.'
                : 'Quits uses the camera only to read the payment code on the shop’s till. Nothing is recorded or kept.'}
          </Text>
        </View>
        <View style={{ paddingHorizontal: 12, paddingBottom: insets.bottom + 12 }}>
          <PrimaryButton c={c} primary={primary} />
        </View>
      </View>
    )
  }

  const frame = Math.min(width - 80, 280)
  return (
    <View style={[styles.screen, styles.dark]}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        active={focused}
        enableTorch={torch}
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={onScanned}
        onMountError={(e) => setMountError(e.message)}
      />

      <View style={[styles.bar, { paddingTop: insets.top + 10 }]}>
        <CloseButton c={c} onPress={close} glass />
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: torch }}
          accessibilityLabel="Torch"
          onPress={() => setTorch((on) => !on)}
          hitSlop={8}
          style={[styles.round, { backgroundColor: torch ? c.ember : GLASS }]}
        >
          <Svg width={18} height={18} viewBox="0 0 18 18">
            <Path d="M10.2 1.5 4 10h4.4l-1.1 6.5L14 8H9.4l.8-6.5Z" fill="#fff" />
          </Svg>
        </Pressable>
      </View>

      <View style={styles.middle} pointerEvents="none">
        <Viewfinder size={frame} color={c.ember} />
        <View style={[styles.caption, { backgroundColor: GLASS }]}>
          <Text style={styles.title}>Scan the shop’s code</Text>
          <Text style={styles.sub}>
            Quits checks every token you hold against the Coingecko market before your wallet opens.
          </Text>
        </View>
      </View>

      {note ? (
        <View
          accessibilityLiveRegion="polite"
          style={[styles.note, { backgroundColor: c.tileTop, marginBottom: insets.bottom + 20 }]}
        >
          <Text style={[styles.noteText, { color: c.ink }]}>{note}</Text>
        </View>
      ) : null}
    </View>
  )
}

function CloseButton({ c, onPress, glass }: { c: Palette; onPress: () => void; glass: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Close the scanner"
      onPress={onPress}
      hitSlop={8}
      style={[
        styles.round,
        glass ? { backgroundColor: GLASS } : { backgroundColor: c.chipBg, borderColor: c.chipEdge, borderWidth: 1 },
      ]}
    >
      <Svg width={14} height={14} viewBox="0 0 14 14">
        <Path d="M2 2l10 10M12 2 2 12" stroke={glass ? '#fff' : c.ink} strokeWidth={1.8} strokeLinecap="round" />
      </Svg>
    </Pressable>
  )
}

/** Four corner brackets: the camera's aim, not a box drawn round the code. */
function Viewfinder({ size, color }: { size: number; color: string }) {
  const arm = 34
  const w = 4
  const d = (x: number, y: number, dx: number, dy: number) =>
    `M${x} ${y + dy * arm} V${y + dy * 8} Q${x} ${y} ${x + dx * 8} ${y} H${x + dx * arm}`
  const e = size - w / 2
  const s = w / 2
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {[d(s, s, 1, 1), d(e, s, -1, 1), d(s, e, 1, -1), d(e, e, -1, -1)].map((p) => (
        <Path key={p} d={p} stroke={color} strokeWidth={w} fill="none" strokeLinecap="round" />
      ))}
    </Svg>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  dark: { backgroundColor: '#000' },
  bar: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingBottom: 40 },
  caption: { marginTop: 24, borderRadius: 18, paddingHorizontal: 18, paddingVertical: 14, alignItems: 'center' },
  title: { color: '#fff', fontFamily: fonts.semibold, fontSize: 20, textAlign: 'center' },
  sub: {
    marginTop: 8,
    color: 'rgba(255,255,255,0.78)',
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 300,
  },
  note: { marginHorizontal: 16, borderRadius: 16, paddingHorizontal: 18, paddingVertical: 14 },
  noteText: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  askBody: { flex: 1, justifyContent: 'center', paddingHorizontal: 24 },
  askTitle: { fontFamily: fonts.semibold, fontSize: 26, letterSpacing: -0.4 },
  askText: { marginTop: 10, fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
})
