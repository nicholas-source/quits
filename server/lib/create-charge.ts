import { CHARGE_TTL_S, encodeCharge, newReference, parseAddress, parseShopName, payLink } from './charge.js'
import { MAX_NAIRA, usdcMicroForNaira } from './money.js'
import type { NgnRate } from './rate.js'

/** The server refuses to price a sale on a Coingecko rate older than this. Same limit as the till. */
export const RATE_MAX_AGE_MS = 5 * 60_000

export type ChargeResult = {
  reference: string
  merchant: string
  /** The shop's name as signed into the link; '' when none was given. */
  shop: string
  naira: string
  usdcMicro: string
  ngnPerUsdc: string
  rateUpdatedAt: string
  /** Server time when the charge was signed; the app counts down from expiresAt - issuedAt. */
  issuedAt: string
  expiresAt: string
  link: string
}

export type ChargeFailure = { status: number; error: string; detail?: string }

export type Deps = {
  getRate: () => Promise<NgnRate>
  now: () => number
  origin: string
  env?: NodeJS.ProcessEnv
}

/** Prices a sale at the live rate and signs it into a Solana Pay link. Money is never a float here. */
export async function createCharge(input: unknown, deps: Deps): Promise<ChargeResult | ChargeFailure> {
  const body = (input ?? {}) as { merchant?: unknown; naira?: unknown; shop?: unknown }
  const merchant = parseAddress(body.merchant)
  if (!merchant) return { status: 400, error: 'bad_merchant' }
  const shop = parseShopName(body.shop)
  if (shop === null) return { status: 400, error: 'bad_shop' }
  if (typeof body.naira !== 'string' || !/^[1-9]\d{0,8}$/.test(body.naira))
    return { status: 400, error: 'bad_price' }
  const naira = BigInt(body.naira)
  if (naira > MAX_NAIRA) return { status: 400, error: 'bad_price' }

  let rate: NgnRate
  try {
    rate = await deps.getRate()
  } catch (error) {
    return { status: 502, error: 'rate_unavailable', detail: String(error) }
  }
  const now = deps.now()
  if (now - Date.parse(rate.updatedAt) > RATE_MAX_AGE_MS) {
    return { status: 409, error: 'rate_stale', detail: `Coingecko rate last updated ${rate.updatedAt}` }
  }

  const usdcMicro = usdcMicroForNaira(naira, rate.ngnPerUsdc)
  const reference = newReference()
  const expires = Math.floor(now / 1000) + CHARGE_TTL_S
  let token: string
  try {
    token = encodeCharge({ merchant, reference, naira, usdcMicro, expires, shop }, deps.env)
  } catch (error) {
    return { status: 500, error: 'not_configured', detail: String(error) }
  }
  return {
    reference,
    merchant,
    shop,
    naira: naira.toString(),
    usdcMicro: usdcMicro.toString(),
    ngnPerUsdc: rate.ngnPerUsdc,
    rateUpdatedAt: rate.updatedAt,
    issuedAt: new Date(now).toISOString(),
    expiresAt: new Date(expires * 1000).toISOString(),
    link: payLink(deps.origin, token),
  }
}
