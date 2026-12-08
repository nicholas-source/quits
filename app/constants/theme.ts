// Tokens from DESIGN.md (v3). Night is the default; day is for selling in direct sun.

export type Palette = {
  bg: string
  ink: string
  text2: string
  text3: string
  ember: string
  amber: string
  ok: string
  no: string
  tileTop: string
  tileBottom: string
  tileEdge: string
  keyPressed: string
  primaryBg: string
  primaryInk: string
  primarySub: string
  arrowBg: string
  arrowInk: string
  disabledBg: string
  disabledInk: string
  chipBg: string
  chipEdge: string
  avatarBg: string
  avatarInk: string
  banner: string
  bannerInk: string
}

export const night: Palette = {
  bg: '#080706',
  ink: '#F6F1E9',
  text2: '#D3CCC0',
  text3: '#A39C90',
  ember: '#FF5A1F',
  amber: '#FFB04A',
  ok: '#6BDB9E',
  no: '#FF5B4A',
  tileTop: '#1A1715',
  tileBottom: '#121010',
  tileEdge: 'rgba(255,255,255,0.06)',
  keyPressed: '#2B2622',
  primaryBg: '#F2ECE2',
  primaryInk: '#0E0D0C',
  primarySub: '#625B51',
  arrowBg: '#0E0D0C',
  arrowInk: '#F6F1E9',
  disabledBg: '#1D1A17',
  disabledInk: '#A39C90',
  chipBg: 'rgba(0,0,0,0.35)',
  chipEdge: 'rgba(255,255,255,0.12)',
  avatarBg: '#F2ECE2',
  avatarInk: '#111111',
  banner: 'rgba(255,176,74,0.14)',
  bannerInk: '#FFB04A',
}

export const day: Palette = {
  bg: '#F3EEE6',
  ink: '#15130F',
  text2: '#4E483F',
  text3: '#625B51',
  ember: '#D9480F',
  amber: '#C2410C',
  ok: '#1A7446',
  no: '#B5341F',
  tileTop: '#FFFDF9',
  tileBottom: '#F7F2EA',
  tileEdge: 'rgba(20,18,15,0.06)',
  keyPressed: '#FFFFFF',
  primaryBg: '#15130F',
  primaryInk: '#F6F1E9',
  primarySub: '#D3CCC0',
  arrowBg: '#F04E12',
  arrowInk: '#FFFFFF',
  disabledBg: '#E4DDD0',
  disabledInk: '#4E483F',
  chipBg: 'rgba(255,255,255,0.55)',
  chipEdge: 'rgba(20,18,15,0.08)',
  avatarBg: '#15130F',
  avatarInk: '#F3EEE6',
  banner: 'rgba(194,65,12,0.10)',
  bannerInk: '#9A3412',
}

// Android picks a face by family name, so each weight is its own family (no fontWeight alongside).
export const fonts = {
  light: 'Geist_300Light',
  regular: 'Geist_400Regular',
  medium: 'Geist_500Medium',
  semibold: 'Geist_600SemiBold',
  mono: 'GeistMono_500Medium',
} as const

export const light = {
  night: require('@/assets/images/light/night.webp'),
  day: require('@/assets/images/light/day.webp'),
  nightGrey: require('@/assets/images/light/night-grey.webp'),
  dayGrey: require('@/assets/images/light/day-grey.webp'),
}
