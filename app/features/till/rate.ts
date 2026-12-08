import { parseDecimal } from '@/utils/money'

/** The server's /api/rate body: naira per one USDC, from Coingecko. */
export type NgnRate = {
  ngnPerUsdc: string
  /** When Coingecko last updated the price (ISO). */
  updatedAt: string
}

export const QUITS_API = process.env.EXPO_PUBLIC_QUITS_API ?? 'https://quits-flax.vercel.app'
export const RATE_TIMEOUT_MS = 8_000
/** Coingecko refreshes this price about once a minute; past five minutes the till stops charging. */
export const RATE_MAX_AGE_MS = 5 * 60_000

export function parseRateBody(body: unknown): NgnRate {
  const b = body as Partial<Record<'pair' | 'ngnPerUsdc' | 'updatedAt' | 'source', unknown>> | null
  if (!b || b.pair !== 'USDC/NGN' || b.source !== 'coingecko') throw new Error('unexpected rate body')
  if (typeof b.ngnPerUsdc !== 'string' || parseDecimal(b.ngnPerUsdc).int === 0n) throw new Error('bad rate')
  if (typeof b.updatedAt !== 'string' || Number.isNaN(Date.parse(b.updatedAt))) throw new Error('bad update time')
  return { ngnPerUsdc: b.ngnPerUsdc, updatedAt: b.updatedAt }
}

export async function fetchNgnRate(
  base = QUITS_API,
  fetcher: typeof fetch = fetch,
  timeoutMs = RATE_TIMEOUT_MS,
): Promise<NgnRate> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetcher(`${base}/api/rate`, { signal: controller.signal })
    if (!res.ok) throw new Error(`rate unavailable (${res.status})`)
    return parseRateBody(await res.json())
  } catch (error) {
    if (controller.signal.aborted) throw new Error(`rate timed out after ${timeoutMs / 1000}s`)
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export type RateStatus =
  | { kind: 'loading' }
  | { kind: 'live'; rate: NgnRate }
  | { kind: 'stale'; rate: NgnRate; minutes: number }
  | { kind: 'down' }

/** What the till may do with the rate it holds. Only a live rate can price a sale. */
export function rateStatus(rate: NgnRate | undefined, failed: boolean, now: number): RateStatus {
  if (!rate) return failed ? { kind: 'down' } : { kind: 'loading' }
  const age = now - Date.parse(rate.updatedAt)
  if (age > RATE_MAX_AGE_MS) return { kind: 'stale', rate, minutes: Math.floor(age / 60_000) }
  return { kind: 'live', rate }
}
