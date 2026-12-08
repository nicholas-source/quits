// Integer money only. Naira is whole naira; USDC is micro-USDC (6 decimals); a rate is a decimal string.

export const USDC_DECIMALS = 6
export const MAX_NAIRA = 999_999_999n

const DECIMAL = /^(\d+)(?:\.(\d+))?$/

export function parseDecimal(value: string): { int: bigint; scale: number } {
  const m = DECIMAL.exec(value)
  if (!m) throw new Error(`not a plain decimal: ${value}`)
  const frac = m[2] ?? ''
  return { int: BigInt(m[1] + frac), scale: frac.length }
}

/** Micro-USDC for a naira price, rounded up so the shop is never short. */
export function usdcMicroForNaira(naira: bigint, ngnPerUsdc: string): bigint {
  if (naira < 0n) throw new Error('negative price')
  const { int, scale } = parseDecimal(ngnPerUsdc)
  if (int === 0n) throw new Error('rate is zero')
  if (naira === 0n) return 0n
  const num = naira * 10n ** BigInt(USDC_DECIMALS) * 10n ** BigInt(scale)
  return (num + int - 1n) / int
}
