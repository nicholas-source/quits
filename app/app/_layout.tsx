import { Geist_300Light, Geist_400Regular, Geist_500Medium, Geist_600SemiBold } from '@expo-google-fonts/geist'
import { GeistMono_500Medium } from '@expo-google-fonts/geist-mono'
import { useFonts } from 'expo-font'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import 'react-native-reanimated'
import { AppProviders } from '@/components/app-providers'

export default function RootLayout() {
  // On a font failure the app still renders, in the system face, rather than hang on a blank screen.
  const [loaded, error] = useFonts({
    Geist_300Light,
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    GeistMono_500Medium,
  })
  if (!loaded && !error) return null

  return (
    <AppProviders>
      <Stack>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="charge" options={{ headerShown: false }} />
        <Stack.Screen name="pay/[token]" options={{ headerShown: false }} />
        <Stack.Screen name="scan" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="shop" options={{ headerShown: false }} />
        <Stack.Screen name="sales" options={{ headerShown: false }} />
        <Stack.Screen name="sale" options={{ headerShown: false }} />
        <Stack.Screen name="wallet" options={{ title: 'Wallet' }} />
      </Stack>
      <StatusBar style="auto" />
    </AppProviders>
  )
}
