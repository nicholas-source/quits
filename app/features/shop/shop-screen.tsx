import * as Haptics from 'expo-haptics'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import {
  Keyboard,
  Linking,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
} from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Svg, { Path } from 'react-native-svg'
import { Primary, PrimaryButton } from '@/components/primary-button'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'
import { connectSub, useConnect } from '@/components/use-connect'
import { day, fonts, light, night } from '@/constants/theme'
import { ShopHead } from '@/features/shop/shop-head'
import { cleanShopName, saveShopName, SHOP_MAX_CHARS, useShopName } from '@/features/shop/shop-name'

const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`

/**
 * The shop names itself once, per wallet. The name is signed into every code the till prints and
 * heads the customer's checkout, beside the wallet address the money goes to. The preview below
 * the field is that same header, so the merchant sees exactly what the customer will.
 */
export function ShopScreen() {
  const isDay = useColorScheme() === 'light'
  const c = isDay ? day : night
  const insets = useSafeAreaInsets()
  const router = useRouter()
  const { account, disconnect } = useSeekerWallet()
  const wallet = useConnect()
  const saved = useShopName(account?.address)
  // Untouched, the field shows the saved name; the first keystroke makes it the merchant's draft.
  const [draft, setDraft] = useState<string | null>(null)
  const [focused, setFocused] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [keyboard, setKeyboard] = useState(false)
  const scroll = useRef<ScrollViewInstance>(null)
  const reduceMotion = useReducedMotion()

  // With the keyboard up there is little room: the note folds away and the preview of what
  // customers see is scrolled into view once the screen has shrunk above the keyboard.
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true))
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  const keepPreviewInView = () => {
    if (keyboard) scroll.current?.scrollToEnd({ animated: !reduceMotion })
  }

  const text = draft ?? saved ?? ''
  const clean = cleanShopName(text)
  const count = [...text.replace(/\s+/g, ' ').trim()].length
  const first = saved === null
  const unchanged = clean.ok && clean.name === saved

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/'))

  // A shop that changes wallets forgets this one here; the till then asks to connect the next.
  const [switching, setSwitching] = useState(false)
  const switchWallet = async () => {
    if (switching) return
    setSwitching(true)
    try {
      await disconnect()
      router.replace('/')
    } finally {
      setSwitching(false)
    }
  }

  const save = async () => {
    if (!account || !clean.ok || saving) return
    setSaving(true)
    setFailed(false)
    try {
      await saveShopName(account.address, clean.name)
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
      leave()
    } catch {
      setFailed(true)
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
    } finally {
      setSaving(false)
    }
  }

  const primary: Primary = !account
    ? {
        label: wallet.state === 'opening' ? 'Opening your wallet…' : 'Connect wallet',
        sub: connectSub(wallet.state, 'The name belongs to the wallet paid'),
        enabled: wallet.state !== 'opening',
        onPress: () => void wallet.run(),
      }
    : saving
      ? { label: 'Saving…', enabled: false }
      : !clean.ok
        ? { label: first ? 'Name your shop' : 'Save name', sub: 'Type a name first', enabled: false }
        : unchanged
          ? { label: 'Done', sub: 'Name unchanged', enabled: true, onPress: leave }
          : {
              label: first ? 'Save and open the till' : 'Save name',
              sub: 'Printed on every code you show',
              enabled: true,
              onPress: () => void save(),
            }

  const hint = failed
    ? { text: 'This phone wouldn’t save the name. Try again.', bad: true }
    : !clean.ok && text.trim() !== ''
      ? { text: clean.reason, bad: true }
      : { text: 'The name on your signboard works best.', bad: false }

  return (
    <KeyboardAvoidingView behavior="padding" style={[styles.screen, { backgroundColor: c.bg }]}>
      <Image
        source={isDay ? light.day : light.night}
        style={styles.light}
        contentFit="cover"
        accessible={false}
        transition={300}
      />
      <View style={[styles.bar, { paddingTop: insets.top + 10 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={first ? 'Back to the till' : 'Close without saving'}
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
        ref={scroll}
        contentContainerStyle={styles.body}
        keyboardShouldPersistTaps="handled"
        onLayout={keepPreviewInView}
        onContentSizeChange={keepPreviewInView}
      >
        <Text style={[styles.title, { color: c.ink }]}>What do customers call your shop?</Text>

        <TextInput
          accessibilityLabel="Shop name"
          value={text}
          onChangeText={(t) => {
            setDraft(t)
            setFailed(false)
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onSubmitEditing={() => void save()}
          placeholder="Shop name"
          placeholderTextColor={c.text3}
          autoFocus={first}
          autoCapitalize="words"
          autoCorrect={false}
          returnKeyType="done"
          maxLength={SHOP_MAX_CHARS + 8}
          selectionColor={c.ember}
          style={[
            styles.field,
            {
              color: c.ink,
              backgroundColor: c.tileTop,
              borderColor: focused ? c.ember : c.tileEdge,
              borderWidth: focused ? 2 : 1,
              paddingHorizontal: focused ? 17 : 18,
            },
          ]}
        />
        <View style={styles.under}>
          <Text style={[styles.hint, { color: hint.bad ? c.no : c.text3 }]}>{hint.text}</Text>
          <Text style={[styles.count, { color: count > SHOP_MAX_CHARS ? c.no : c.text3 }]}>
            {`${count}/${SHOP_MAX_CHARS}`}
          </Text>
        </View>

        {account ? (
          <>
            <Text style={[styles.label, styles.seeLabel, { color: c.text3 }]}>WHAT CUSTOMERS SEE</Text>
            <View style={[styles.preview, { backgroundColor: c.tileTop, borderColor: c.tileEdge }]}>
              <ShopHead c={c} name={clean.ok ? clean.name : ''} merchant={account.address} />
            </View>
            {keyboard ? null : (
              <Text style={[styles.note, { color: c.text2 }]}>
                Your wallet address stays beside the name, so a customer can check who they are paying. Sales land in{' '}
                <Text
                  accessibilityRole="link"
                  onPress={() => void Linking.openURL(`https://explorer.solana.com/address/${account.address}`)}
                  style={{ color: c.ink, fontFamily: fonts.mono, fontSize: 13, textDecorationLine: 'underline' }}
                >
                  {short(account.address)}
                </Text>
                .
              </Text>
            )}
            {keyboard ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Use a different wallet"
                accessibilityState={{ disabled: switching }}
                disabled={switching}
                onPress={() => void switchWallet()}
                hitSlop={4}
                style={({ pressed }) => [
                  styles.switch,
                  { borderColor: c.tileEdge, backgroundColor: pressed ? c.tileTop : 'transparent' },
                ]}
              >
                <Text style={[styles.switchText, { color: c.ink }]}>
                  {switching ? 'Disconnecting…' : 'Use a different wallet'}
                </Text>
              </Pressable>
            )}
          </>
        ) : null}
      </ScrollView>

      <View style={[styles.foot, { paddingBottom: insets.bottom + 14 }]}>
        <PrimaryButton c={c} primary={primary} />
      </View>
    </KeyboardAvoidingView>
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
  body: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 16 },
  label: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 1.5 },
  title: { marginTop: 6, fontFamily: fonts.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.4 },
  field: {
    marginTop: 24,
    height: 64,
    borderRadius: 18,
    fontFamily: fonts.medium,
    fontSize: 22,
  },
  under: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, marginTop: 10 },
  hint: { flex: 1, fontFamily: fonts.regular, fontSize: 13, lineHeight: 18 },
  count: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 18 },
  seeLabel: { marginTop: 24 },
  preview: { marginTop: 10, borderRadius: 18, borderWidth: 1, padding: 14 },
  note: { marginTop: 14, fontFamily: fonts.regular, fontSize: 14, lineHeight: 21 },
  foot: { paddingHorizontal: 12, paddingTop: 8 },
  switch: {
    marginTop: 18,
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 22,
    borderWidth: 1,
    justifyContent: 'center',
  },
  switchText: { fontFamily: fonts.medium, fontSize: 15 },
})
