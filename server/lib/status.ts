// Has this charge been paid? The chain is the only authority: a sale counts only when a confirmed
// transaction carrying the charge's reference raised the shop's USDC balance by the full price,
// read back from that transaction's own balance changes.

import { symbolOf } from './build-payment.js'
import type { Charge } from './charge.js'

export type RefSignature = { signature: string; err: unknown | null; blockTime: number | null }

/** What left the customer's wallet, in that token's base units. */
export type Paid = { mint: string; amount: bigint; decimals: number }

/** The shop's USDC balance change in one transaction, or null when the transaction can't be read yet. */
export type UsdcDelta = {
  delta: bigint
  payer: string
  blockTime: number | null
  err: unknown | null
  paid?: Paid | null
  /** The route's premium over the Coingecko market price, from the payment's memo. */
  premiumBps?: number | null
}

export type StatusDeps = {
  /** Confirmed transactions that include the reference key, newest first. */
  signatures(reference: string): Promise<RefSignature[]>
  usdcDelta(signature: string, owner: string): Promise<UsdcDelta | null>
  now(): number
}

export type Status =
  | { state: 'waiting'; expiresAt: string; lastFailure?: { signature: string; reason: string } }
  | { state: 'expired'; expiresAt: string; lastFailure?: { signature: string; reason: string } }
  | {
      state: 'confirmed'
      signature: string
      usdcMicro: string
      payer: string
      confirmedAt: string | null
      paid: { mint: string; symbol: string; amount: string; decimals: number } | null
      premiumBps: number | null
    }
  | { state: 'short'; signature: string; usdcMicro: string; expectedMicro: string }

function iso(seconds: number | null): string | null {
  return seconds === null ? null : new Date(seconds * 1000).toISOString()
}

export async function chargeStatus(charge: Charge, deps: StatusDeps): Promise<Status> {
  const sigs = await deps.signatures(charge.reference)
  const expiresAt = new Date(charge.expires * 1000).toISOString()

  for (const s of sigs) {
    if (s.err !== null) continue
    const d = await deps.usdcDelta(s.signature, charge.merchant)
    if (!d || d.err !== null) continue
    if (d.delta >= charge.usdcMicro) {
      return {
        state: 'confirmed',
        signature: s.signature,
        usdcMicro: d.delta.toString(),
        payer: d.payer,
        confirmedAt: iso(d.blockTime ?? s.blockTime),
        paid: d.paid
          ? {
              mint: d.paid.mint,
              symbol: symbolOf(d.paid.mint),
              amount: d.paid.amount.toString(),
              decimals: d.paid.decimals,
            }
          : null,
        premiumBps: d.premiumBps ?? null,
      }
    }
    return {
      state: 'short',
      signature: s.signature,
      usdcMicro: d.delta.toString(),
      expectedMicro: charge.usdcMicro.toString(),
    }
  }

  const failed = sigs.find((s) => s.err !== null)
  const lastFailure = failed ? { signature: failed.signature, reason: JSON.stringify(failed.err) } : undefined
  // A late confirmation of a transaction signed in time is still found above, so expiry only
  // applies once nothing succeeded.
  const state = deps.now() / 1000 > charge.expires ? 'expired' : 'waiting'
  return lastFailure ? { state, expiresAt, lastFailure } : { state, expiresAt }
}
