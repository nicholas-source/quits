import { useCallback, useEffect, useState } from 'react'
import { fromBase64 } from '@/features/checkout/checkout-client'
import { QUITS_API } from '@/features/till/rate'

export const SHOP_ACCOUNT_TIMEOUT_MS = 10_000

/** The shop's USDC account, as GET /api/shop-account reads it from the chain. Lamports stay integers. */
export type ShopAccount =
  | { state: 'open' }
  | { state: 'needed'; rentLamports: bigint; transaction: Uint8Array }
  | { state: 'needs_sol'; needLamports: bigint; lamports: bigint }
  | { state: 'would_fail' }

const INT = /^\d+$/

export function parseShopAccount(body: unknown): ShopAccount {
  const b = (body ?? {}) as Record<string, unknown>
  const int = (k: string) => (typeof b[k] === 'string' && INT.test(b[k] as string) ? BigInt(b[k] as string) : null)
  switch (b.state) {
    case 'open':
      return { state: 'open' }
    case 'needed': {
      const rent = int('rentLamports')
      if (rent !== null && typeof b.transaction === 'string' && b.transaction.length > 0)
        return { state: 'needed', rentLamports: rent, transaction: fromBase64(b.transaction) }
      break
    }
    case 'needs_sol': {
      const need = int('needLamports')
      const have = int('lamports')
      if (need !== null && have !== null) return { state: 'needs_sol', needLamports: need, lamports: have }
      break
    }
    case 'would_fail':
      return { state: 'would_fail' }
  }
  throw new Error('unexpected')
}

export async function fetchShopAccount(
  merchant: string,
  base = QUITS_API,
  fetcher: typeof fetch = fetch,
  timeoutMs = SHOP_ACCOUNT_TIMEOUT_MS,
): Promise<ShopAccount> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetcher(`${base}/api/shop-account?merchant=${encodeURIComponent(merchant)}`, {
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`status ${res.status}`)
    return parseShopAccount(await res.json())
  } finally {
    clearTimeout(timer)
  }
}

/** SOL for a lamport amount, rounded up to 4 places: never less than the wallet will spend. */
export function formatSol(lamports: bigint): string {
  const unit = 100_000n
  const up = (lamports + unit - 1n) / unit
  const whole = up / 10_000n
  const frac = (up % 10_000n).toString().padStart(4, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : whole.toString()
}

export type ShopAccountView = { kind: 'checking' } | { kind: 'unreachable' } | { kind: 'ready'; account: ShopAccount }

/** Reads the shop's USDC account for the connected wallet; `refresh` reads it again. */
export function useShopAccount(address: string | undefined) {
  const [attempt, setAttempt] = useState(0)
  // Each answer is kept with the read it belongs to, so a new wallet or a new read starts as checking.
  const [result, setResult] = useState<{ key: string; view: ShopAccountView } | null>(null)
  const key = `${address ?? ''}#${attempt}`
  useEffect(() => {
    if (!address) return
    let live = true
    fetchShopAccount(address)
      .then((account) => live && setResult({ key, view: { kind: 'ready', account } }))
      .catch(() => live && setResult({ key, view: { kind: 'unreachable' } }))
    return () => {
      live = false
    }
  }, [address, key])
  const refresh = useCallback(() => setAttempt((n) => n + 1), [])
  const view: ShopAccountView = result?.key === key ? result.view : { kind: 'checking' }
  return { view, refresh }
}
