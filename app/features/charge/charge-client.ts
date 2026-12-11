import { QUITS_API } from '@/features/till/rate'

export const CHARGE_TIMEOUT_MS = 10_000

/** A priced, signed charge from POST /api/charge. Amounts stay integer strings until display. */
export type Charge = {
  reference: string
  merchant: string
  /** The shop name signed into the link, '' if none. */
  shop: string
  naira: bigint
  usdcMicro: bigint
  ngnPerUsdc: string
  rateUpdatedAt: string
  /** How long the price holds, from the server's own clock (immune to a wrong phone clock). */
  holdMs: number
  /** The Solana Pay transaction-request link the QR carries. */
  link: string
}

export type ChargeErrorCode =
  | 'rate_unavailable'
  | 'rate_stale'
  | 'bad_price'
  | 'bad_merchant'
  | 'bad_shop'
  | 'not_configured'
  | 'timeout'
  | 'network'
  | 'unexpected'

export class ChargeError extends Error {
  constructor(readonly code: ChargeErrorCode) {
    super(code)
  }
}

const INT = /^\d+$/

export function parseChargeBody(body: unknown): Charge {
  const b = (body ?? {}) as Record<string, unknown>
  const str = (k: string) => (typeof b[k] === 'string' ? (b[k] as string) : '')
  const issued = Date.parse(str('issuedAt'))
  const expires = Date.parse(str('expiresAt'))
  if (
    !INT.test(str('naira')) ||
    !INT.test(str('usdcMicro')) ||
    !str('link').startsWith('solana:https://') ||
    !str('reference') ||
    !str('merchant') ||
    Number.isNaN(issued) ||
    Number.isNaN(expires) ||
    expires <= issued
  ) {
    throw new ChargeError('unexpected')
  }
  return {
    reference: str('reference'),
    merchant: str('merchant'),
    shop: str('shop'),
    naira: BigInt(str('naira')),
    usdcMicro: BigInt(str('usdcMicro')),
    ngnPerUsdc: str('ngnPerUsdc'),
    rateUpdatedAt: str('rateUpdatedAt'),
    holdMs: expires - issued,
    link: str('link'),
  }
}

const KNOWN: ChargeErrorCode[] = [
  'rate_unavailable',
  'rate_stale',
  'bad_price',
  'bad_merchant',
  'bad_shop',
  'not_configured',
]

/** The token at the end of a charge's link, which the checkout route takes: `/pay/<token>`. Null if absent. */
export function chargeToken(link: string): string | null {
  const m = /\/pay\/([A-Za-z0-9_-]+)$/.exec(link)
  return m ? (m[1] ?? null) : null
}

export async function createCharge(
  merchant: string,
  naira: bigint,
  shop: string,
  base = QUITS_API,
  fetcher: typeof fetch = fetch,
  timeoutMs = CHARGE_TIMEOUT_MS,
): Promise<Charge> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let res: Response
    try {
      res = await fetcher(`${base}/api/charge`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ merchant, naira: naira.toString(), shop }),
        signal: controller.signal,
      })
    } catch {
      throw new ChargeError(controller.signal.aborted ? 'timeout' : 'network')
    }
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    if (!res.ok) {
      const code = KNOWN.find((k) => k === body?.error)
      throw new ChargeError(code ?? 'unexpected')
    }
    return parseChargeBody(body)
  } finally {
    clearTimeout(timer)
  }
}

/** What the merchant is told when a charge can't be made. */
export function chargeErrorText(code: ChargeErrorCode): string {
  switch (code) {
    case 'rate_unavailable':
      return 'Coingecko is unreachable, so there is no fair price to charge.'
    case 'rate_stale':
      return 'Coingecko’s naira rate is out of date. Try again in a minute.'
    case 'timeout':
      return 'The Quits server took too long to answer.'
    case 'network':
      return 'No connection to the Quits server. Check the phone’s data.'
    case 'bad_merchant':
      return 'This wallet address was refused. Reconnect your wallet.'
    case 'bad_shop':
      return 'The shop name was refused. Change it from the till, then charge again.'
    case 'bad_price':
      return 'That price was refused. Go back and enter it again.'
    case 'not_configured':
    case 'unexpected':
      return 'The Quits server answered with something unexpected.'
  }
}
