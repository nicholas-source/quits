// Coingecko referees every payment route: a token must trade enough to absorb the sale, and the
// route must not cost the customer much more than the token's market value. Integer maths only;
// a Coingecko price (a JSON number, sometimes in exponent form) is converted exactly to a decimal.

/** The most a route may cost above Coingecko's market value, in basis points. */
export const MAX_PREMIUM_BPS = 250
/** Jupiter slippage on the input side. The shop's USDC is exact (ExactOut); only the customer's cost moves. */
export const SLIPPAGE_BPS = 50
/** A token needs this much 24 h volume on Coingecko for Quits to accept it. */
export const MIN_VOLUME_USD = 100_000
/** A Coingecko price older than this is not used to referee a sale. */
export const PRICE_MAX_AGE_MS = 10 * 60_000

/** Whole dollars with thousands separators, as "32,349". Display only. */
const usd = (x: number): string => String(Math.round(x)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')

export type Dec = { int: bigint; scale: number }

/** A positive finite number as an exact decimal of its 15 significant digits. 1.8995e-6 → {18995…, 20}. */
export function decFromNumber(x: number): Dec {
  if (!Number.isFinite(x) || x <= 0) throw new Error(`not a positive price: ${x}`)
  const [mant, expStr] = x.toExponential(14).split('e') as [string, string]
  const digits = mant.replace('.', '')
  const exp = Number(expStr)
  // value = digits × 10^(exp − 14)
  const shift = exp - 14
  return shift >= 0
    ? { int: BigInt(digits) * 10n ** BigInt(shift), scale: 0 }
    : { int: BigInt(digits), scale: -shift }
}

export type MarketPrice = { usd: number; volume24hUsd: number; updatedAt: number /* unix s */ }

export type Verdict =
  | { ok: true; premiumBps: number }
  | { ok: false; reason: 'no_market_price' | 'price_stale' | 'thin_market' | 'unfair_route'; detail: string }

/**
 * Judges a route that takes `inAmount` base units of a token (with `decimals`) to deliver exactly
 * `usdcMicro` to the shop.
 */
export function judgeRoute(a: {
  inAmount: bigint
  decimals: number
  usdcMicro: bigint
  token: MarketPrice | null
  usdc: MarketPrice | null
  now: number
}): Verdict {
  if (!a.token || !a.usdc)
    return { ok: false, reason: 'no_market_price', detail: 'Coingecko has no price for this token' }
  for (const p of [a.token, a.usdc]) {
    if (a.now - p.updatedAt * 1000 > PRICE_MAX_AGE_MS) {
      return {
        ok: false,
        reason: 'price_stale',
        detail: `Coingecko price last updated ${new Date(p.updatedAt * 1000).toISOString()}`,
      }
    }
  }
  if (!(a.token.volume24hUsd >= MIN_VOLUME_USD)) {
    return {
      ok: false,
      reason: 'thin_market',
      detail: `24 h volume $${usd(a.token.volume24hUsd)} is under $${usd(MIN_VOLUME_USD)}`,
    }
  }
  const pIn = decFromNumber(a.token.usd)
  const pOut = decFromNumber(a.usdc.usd)
  // cost/value = (inAmount/10^dec × pIn) / (usdcMicro/10^6 × pOut)
  const num = a.inAmount * pIn.int * 10n ** 6n * 10n ** BigInt(pOut.scale)
  const den = 10n ** BigInt(a.decimals) * a.usdcMicro * pOut.int * 10n ** BigInt(pIn.scale)
  const ratioBps = (num * 10_000n + den - 1n) / den // rounded up: never flatter the route
  const premiumBps = Number(ratioBps - 10_000n)
  if (premiumBps > MAX_PREMIUM_BPS) {
    return {
      ok: false,
      reason: 'unfair_route',
      detail: `route costs ${(premiumBps / 100).toFixed(2)}% above the Coingecko price (limit ${MAX_PREMIUM_BPS / 100}%)`,
    }
  }
  return { ok: true, premiumBps }
}
