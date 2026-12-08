import { useLocalSearchParams } from 'expo-router'
import { CheckoutScreen } from '@/features/checkout/checkout-screen'

export default function Pay() {
  const { token } = useLocalSearchParams<{ token: string }>()
  // A bad or missing token still reaches the screen, which says so instead of rendering nothing.
  return <CheckoutScreen token={typeof token === 'string' ? token : ''} />
}
