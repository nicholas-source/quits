import { QUITS_API } from '@/features/till/rate'

export const STATUS_TIMEOUT_MS = 8_000
/** How often the till asks the chain whether the charge was paid. */
export const POLL_MS = 2_000
/**
 * How long the till keeps asking after the price hold ends. A customer who signed just before the
 * hold ended can still land: the transaction's blockhash stays valid for roughly a minute after.
 */
export const LATE_MS = 90_000

/** What the chain says about one charge. Amounts stay integers. */
export type PayStatus =
  | {
      state: 'waiting' | 'expired'
      failed: boolean
      /** The latest transaction carrying this charge's reference that failed on chain, if any. */
      failedSignature: string | null
    }
  | {
      state: 'confirmed'
      signature: string
      usdcMicro: bigint
      payer: string
      confirmedAt: string | null
      /** What left the customer's wallet, read from the transaction. */
      paid: { symbol: string; amount: bigint; decimals: number } | null
      /** The route's premium over the Coingecko market price, from the payment memo; null when paid in USDC. */
      premiumBps: number | null
    }
  | { state: 'short'; signature: string; usdcMicro: bigint; expectedMicro: bigint }

export class StatusError extends Error {
  constructor(readonly code: 'timeout' | 'network' | 'rejected' | 'unexpected') {
    super(code)
  }
}

const INT = /^\d+$/

/** The charge token is the last path segment of the Solana Pay link. */
export function chargeToken(link: string): string {
  return link.slice(link.lastIndexOf('/') + 1)
}

/**
 * Reads a /status body. `expectedMicro` is this till's own price for the charge: a "confirmed" that
 * landed less than that is treated as short, so the server alone can't make the till say paid.
 */
export function parseStatusBody(body: unknown, expectedMicro: bigint): PayStatus {
  const b = (body ?? {}) as Record<string, unknown>
  const str = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : '')
  switch (b.state) {
    case 'waiting':
    case 'expired': {
      const f = (b.lastFailure ?? null) as { signature?: unknown } | null
      const failedSignature = f && typeof f.signature === 'string' ? f.signature : null
      return { state: b.state, failed: f !== null && typeof f === 'object', failedSignature }
    }
    case 'confirmed':
    case 'short': {
      if (!str('signature') || !INT.test(str('usdcMicro'))) break
      if (b.state === 'confirmed' && !str('payer')) break
      const usdcMicro = BigInt(str('usdcMicro'))
      if (b.state === 'confirmed' && usdcMicro >= expectedMicro) {
        return {
          state: 'confirmed',
          signature: str('signature'),
          usdcMicro,
          payer: str('payer'),
          confirmedAt: str('confirmedAt') || null,
          paid: readPaid(b.paid),
          premiumBps: typeof b.premiumBps === 'number' && Number.isInteger(b.premiumBps) ? b.premiumBps : null,
        }
      }
      return { state: 'short', signature: str('signature'), usdcMicro, expectedMicro }
    }
  }
  throw new StatusError('unexpected')
}

function readPaid(v: unknown): { symbol: string; amount: bigint; decimals: number } | null {
  const p = (v ?? {}) as Record<string, unknown>
  if (typeof p.symbol !== 'string' || typeof p.amount !== 'string' || !INT.test(p.amount)) return null
  if (typeof p.decimals !== 'number' || !Number.isInteger(p.decimals) || p.decimals < 0 || p.decimals > 18) return null
  return { symbol: p.symbol, amount: BigInt(p.amount), decimals: p.decimals }
}

export async function fetchStatus(
  link: string,
  expectedMicro: bigint,
  base = QUITS_API,
  fetcher: typeof fetch = fetch,
  timeoutMs = STATUS_TIMEOUT_MS,
): Promise<PayStatus> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let res: Response
    try {
      res = await fetcher(`${base}/status/${chargeToken(link)}`, { signal: controller.signal })
    } catch {
      throw new StatusError(controller.signal.aborted ? 'timeout' : 'network')
    }
    const body = await res.json().catch(() => null)
    // 400 means the server refused this charge's token outright; 502 is a chain read that failed.
    if (res.status === 400) throw new StatusError('rejected')
    if (!res.ok) throw new StatusError('network')
    return parseStatusBody(body, expectedMicro)
  } finally {
    clearTimeout(timer)
  }
}
