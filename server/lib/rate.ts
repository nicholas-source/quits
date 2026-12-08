// The USDC price in naira, as Coingecko reports it. The rate leaves the server as a decimal
// string so no client ever does money arithmetic on a float.

export type NgnRate = {
  pair: 'USDC/NGN'
  /** Naira per 1 USDC, a positive decimal string, e.g. "1367.2564963439627". */
  ngnPerUsdc: string
  /** When Coingecko last updated the price (ISO 8601). */
  updatedAt: string
  /** When this server read it (ISO 8601). */
  fetchedAt: string
  source: 'coingecko'
}

const DECIMAL = /^\d+(\.\d+)?$/

/** Parse Coingecko's /simple/price body for usd-coin in ngn. Throws on anything unusable. */
export function parseNgnRate(body: unknown, now = new Date()): NgnRate {
  const row = (body as { 'usd-coin'?: { ngn?: unknown; last_updated_at?: unknown } })?.['usd-coin']
  const ngn = row?.ngn
  const updated = row?.last_updated_at
  if (typeof ngn !== 'number' || !Number.isFinite(ngn) || ngn <= 0) {
    throw new Error(`Coingecko returned no usable USDC/NGN price: ${JSON.stringify(body)?.slice(0, 120)}`)
  }
  if (typeof updated !== 'number' || !Number.isFinite(updated) || updated <= 0) {
    throw new Error('Coingecko returned no last_updated_at for USDC/NGN')
  }
  const text = String(ngn)
  if (!DECIMAL.test(text)) throw new Error(`USDC/NGN price is not a plain decimal: ${text}`)
  return {
    pair: 'USDC/NGN',
    ngnPerUsdc: text,
    updatedAt: new Date(updated * 1000).toISOString(),
    fetchedAt: now.toISOString(),
    source: 'coingecko',
  }
}

export const NGN_RATE_PATH =
  '/simple/price?ids=usd-coin&vs_currencies=ngn&include_last_updated_at=true&precision=full'
