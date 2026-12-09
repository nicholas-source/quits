import { SeekerConnectError } from '@solana-mobile/seeker-connect-react-native'
import { useState } from 'react'
import { useSeekerWallet } from '@/components/seeker-wallet-provider'

const DECLINED = new Set(['request-declined', 'cancelled', 'authorization-declined'])

/** The wallet said no (or the person backed out), as opposed to an error on the way. */
export function isDeclined(e: unknown): boolean {
  return e instanceof SeekerConnectError && DECLINED.has(e.code)
}

export type ConnectState = 'idle' | 'opening' | 'declined' | 'failed'

/** Connects the wallet in place, from whichever screen asks, and keeps the outcome to show. */
export function useConnect() {
  const { connect } = useSeekerWallet()
  const [state, setState] = useState<ConnectState>('idle')
  const run = async () => {
    setState('opening')
    try {
      await connect()
      setState('idle')
    } catch (e) {
      setState(isDeclined(e) ? 'declined' : 'failed')
    }
  }
  return { state, run }
}

/** The connect button's second line: its purpose, or what went wrong last time. */
export function connectSub(state: ConnectState, purpose: string): string {
  return state === 'declined'
    ? 'You declined in your wallet. Tap to try again'
    : state === 'failed'
      ? 'Your wallet could not connect. Tap to try again'
      : purpose
}
