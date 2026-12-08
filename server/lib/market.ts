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
