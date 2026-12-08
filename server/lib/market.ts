import { coingecko } from './coingecko.js'
import type { MarketPrice } from './fairness.js'

// Coingecko's keyless tier takes one contract address per call and few calls a minute, so each
// warm function instance keeps a price for 30 s. A cached price still carries its own update time,
// and the fairness check refuses one that is too old.
const TTL_MS = 30_000
const cache = new Map<string, { at: number; price: MarketPrice | null }>()

export function parseTokenPrice(body: unknown, mint: string): MarketPrice | null {
  const row = (body as Record<string, { usd?: unknown; usd_24h_vol?: unknown; last_updated_at?: unknown }>)?.[
    mint
  ]
  if (!row) return null
  const { usd, usd_24h_vol: vol, last_updated_at: at } = row
  if (typeof usd !== 'number' || !(usd > 0) || typeof at !== 'number' || !(at > 0)) return null
  return { usd, volume24hUsd: typeof vol === 'number' && vol >= 0 ? vol : 0, updatedAt: at }
}

/** Coingecko's USD price and 24 h volume for a Solana mint; null when Coingecko doesn't list it. Throws if Coingecko fails. */
export async function marketPrice(mint: string, now = Date.now()): Promise<MarketPrice | null> {
  const hit = cache.get(mint)
  if (hit && now - hit.at < TTL_MS) return hit.price
  const body = await coingecko<unknown>(
    `/simple/token_price/solana?contract_addresses=${mint}&vs_currencies=usd&include_24hr_vol=true&include_last_updated_at=true&precision=full`,
  )
  const price = parseTokenPrice(body, mint)
  cache.set(mint, { at: now, price })
  return price
}

const BATCH = 25

/**
 * Prices for many mints in one Coingecko call per 25 (the Analyst plan takes several addresses per
 * call). Each answer also seeds the per-mint cache, so /pay judges a route with the same price the
 * checkout showed. Throws if Coingecko fails.
 */
function chunks<T>(xs: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size))
  return out
}

export async function marketPrices(
  mints: string[],
  now = Date.now(),
): Promise<Map<string, MarketPrice | null>> {
  const out = new Map<string, MarketPrice | null>()
  const missing: string[] = []
  for (const m of new Set(mints)) {
    const hit = cache.get(m)
    if (hit && now - hit.at < TTL_MS) out.set(m, hit.price)
    else missing.push(m)
  }
  // The batches go out together: one round trip, not one per 25 tokens.
  const groups = chunks(missing, BATCH)
  const bodies = await Promise.all(
    groups.map((group) =>
      coingecko<unknown>(
        `/simple/token_price/solana?contract_addresses=${group.join(',')}&vs_currencies=usd&include_24hr_vol=true&include_last_updated_at=true&precision=full`,
      ),
    ),
  )
  for (const [i, group] of groups.entries()) {
    for (const m of group) {
      const price = parseTokenPrice(bodies[i], m)
      cache.set(m, { at: now, price })
      out.set(m, price)
    }
  }
  return out
}

export type TokenInfo = { symbol: string; name: string; image: string | null }

/** Symbol, name and logo from Coingecko's onchain token data; symbols lose a leading "$". */
export function parseTokenInfo(body: unknown): Map<string, TokenInfo> {
  const out = new Map<string, TokenInfo>()
  const rows = (body as { data?: { attributes?: Record<string, unknown> }[] })?.data
  for (const row of Array.isArray(rows) ? rows : []) {
    const a = row.attributes ?? {}
    if (typeof a.address !== 'string' || typeof a.symbol !== 'string' || !a.symbol) continue
    const image = typeof a.image_url === 'string' && a.image_url.startsWith('https://') ? a.image_url : null
    out.set(a.address, {
      symbol: a.symbol.replace(/^\$/, '').slice(0, 12),
      name: typeof a.name === 'string' ? a.name.slice(0, 40) : a.symbol,
      image,
    })
  }
  return out
}

const infoCache = new Map<string, TokenInfo>()

/** Token names and logos, kept for the life of the instance (they don't change between sales). */
export async function tokenInfo(mints: string[]): Promise<Map<string, TokenInfo>> {
  const out = new Map<string, TokenInfo>()
  const missing = [...new Set(mints)].filter((m) => {
    const hit = infoCache.get(m)
    if (hit) out.set(m, hit)
    return !hit
  })
  const bodies = await Promise.all(
    chunks(missing, 30).map((group) =>
      coingecko<unknown>(`/onchain/networks/solana/tokens/multi/${group.join(',')}`),
    ),
  )
  for (const body of bodies) {
    for (const [m, info] of parseTokenInfo(body)) {
      infoCache.set(m, info)
      out.set(m, info)
    }
  }
  return out
}
