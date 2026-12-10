import { setAudioModeAsync, useAudioPlayer } from 'expo-audio'
import { useCallback, useEffect } from 'react'

const CHIME = require('@/assets/sounds/paid.m4a')

/**
 * The till's "paid" sound. It plays only when the caller says the chain confirmed the shop's USDC.
 * A ringer on silent or vibrate keeps it quiet, and it mixes with other audio without pausing it.
 */
export function usePaidChime(): () => void {
  const player = useAudioPlayer(CHIME)
  useEffect(() => {
    void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {})
  }, [])
  return useCallback(() => {
    void player
      .seekTo(0)
      .then(() => player.play())
      .catch(() => {})
  }, [player])
}
