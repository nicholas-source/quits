// Money is integer base units everywhere. Naira is whole naira (the till takes no kobo), USDC is
// micro-USDC (6 decimals), and a rate travels as a decimal string. No float touches an amount.

export const USDC_DECIMALS = 6
/** ₦999,999,999 is the largest price the till accepts. */
export const MAX_NAIRA_DIGITS = 9

const DECIMAL = /^(\d+)(?:\.(\d+))?$/

/** A non-negative decimal string as an integer plus a power-of-ten scale. Throws on anything else. */
export function parseDecimal(value: string): { int: bigint; scale: number } {
  const m = DECIMAL.exec(value)
  if (!m) throw new Error(`not a plain decimal: ${value}`)
  const frac = m[2] ?? ''
  return { int: BigInt(m[1] + frac), scale: frac.length }
}

/**
 * The micro-USDC the shop must receive for a naira price at `ngnPerUsdc` naira per USDC.
 * Rounded up, so the shop is never short by a fraction of a cent.
 */
export function usdcMicroForNaira(naira: bigint, ngnPerUsdc: string): bigint {
  if (naira < 0n) throw new Error('negative price')
  const { int, scale } = parseDecimal(ngnPerUsdc)
  if (int === 0n) throw new Error('rate is zero')
  if (naira === 0n) return 0n
  const num = naira * 10n ** BigInt(USDC_DECIMALS) * 10n ** BigInt(scale)
  return (num + int - 1n) / int
}

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** "₦7,500". */
export function formatNaira(naira: bigint): string {
  return `₦${group(naira.toString())}`
}

/** Micro-USDC as "5.489840": every base unit shown, nothing rounded away. */
export function formatUsdc(micro: bigint): string {
  const s = micro.toString().padStart(USDC_DECIMALS + 1, '0')
  return `${group(s.slice(0, -USDC_DECIMALS))}.${s.slice(-USDC_DECIMALS)}`
}

/** A rate string shown to two places, rounded half up, as "1,367.26". Display only. */
export function formatRate(ngnPerUsdc: string): string {
  const { int, scale } = parseDecimal(ngnPerUsdc)
  const hundredths =
    scale <= 2 ? int * 10n ** BigInt(2 - scale) : (int + 5n * 10n ** BigInt(scale - 3)) / 10n ** BigInt(scale - 2)
  const s = hundredths.toString().padStart(3, '0')
  return `${group(s.slice(0, -2))}.${s.slice(-2)}`
}

/**
 * How many decimals a token amount needs so it agrees with the exact figures beside it: up to 6
 * (every base unit of a 6-decimal token) for 1 or more, five significant digits below 1.
 */
export function tokenPlaces(amount: bigint, decimals: number): number {
  const one = 10n ** BigInt(decimals)
  if (amount >= one || amount <= 0n) return Math.min(6, decimals)
  const zeros = decimals - amount.toString().length
  return Math.min(decimals, zeros + 5)
}

/**
 * A token amount in base units as "45.020311": up to `places` decimals (by default `tokenPlaces`),
 * rounded half up, trailing zeros dropped. An amount too small to show at that precision is shown
 * in full instead of as 0.
 */
export function formatToken(amount: bigint, decimals: number, places?: number): string {
  const shown = Math.min(places ?? tokenPlaces(amount, decimals), decimals)
  const unit = 10n ** BigInt(decimals - shown)
  let units = shown < decimals ? (amount + unit / 2n) / unit : amount
  let d = shown
  if (units === 0n && amount > 0n) {
    units = amount
    d = decimals
  }
  const s = units.toString().padStart(d + 1, '0')
  const frac = d > 0 ? s.slice(-d).replace(/0+$/, '') : ''
  const int = group(d > 0 ? s.slice(0, -d) : s)
  return frac ? `${int}.${frac}` : int
}

/**
 * The most a payment can take, shown so it reads differently from the quote: "0.0012061" next to
 * "0.0012", at the first precision where the two differ (at least the quote's own, rounded up), and the margin over
 * the quote as a percentage rounded up, "0.50%".
 */
export function formatBound(need: bigint, maxIn: bigint, decimals: number): { amount: string; pct: string } {
  let places = tokenPlaces(need, decimals)
  while (places < decimals && formatToken(need, decimals, places) === formatToken(maxIn, decimals, places)) places++
  const bps = need > 0n ? ((maxIn - need) * 10_000n + need - 1n) / need : 0n
  // Rounded up, so the bound shown is never less than what the payment may take.
  const unit = 10n ** BigInt(decimals - places)
  const up = ((maxIn + unit - 1n) / unit) * unit
  return { amount: formatToken(up, decimals, places), pct: `${bps / 100n}.${String(bps % 100n).padStart(2, '0')}%` }
}

/** A route's premium over the market, in basis points, as "0.31% above" (or "at market"). */
export function formatPremium(bps: number): string {
  if (bps === 0) return 'at market'
  const abs = Math.abs(bps)
  const pct = `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}%`
  return `${pct} ${bps > 0 ? 'above' : 'below'}`
}

export type KeyPress = { kind: 'digit'; digit: string } | { kind: 'double-zero' } | { kind: 'delete' }

/**
 * The till's entry, as a digit string. Returns null when the press is refused (too many digits, or
 * a zero with nothing before it), so the keypad can answer with a warning haptic.
 */
export function pressKey(entry: string, press: KeyPress): string | null {
  if (press.kind === 'delete') return entry === '' ? null : entry.slice(0, -1)
  const add = press.kind === 'digit' ? press.digit : '00'
  if (!/^\d{1,2}$/.test(add)) return null
  if (entry === '' && add.startsWith('0')) return null
  const next = entry + add
  return next.length > MAX_NAIRA_DIGITS ? null : next
}
