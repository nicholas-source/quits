import { Keypair } from '@solana/web3.js'
import { describe, expect, it } from 'vitest'
import { ownerTotal } from '../lib/chain.js'
import type { Charge } from '../lib/charge.js'
import { chargeStatus, type RefSignature, type StatusDeps, type UsdcDelta } from '../lib/status.js'

const key = () => Keypair.generate().publicKey.toBase58()
const NOW = 1_796_760_400_000
const charge: Charge = {
  merchant: key(),
  reference: key(),
  naira: 7500n,
  usdcMicro: 5_489_623n,
  expires: NOW / 1000 + 60,
}
const payer = key()

function deps(sigs: RefSignature[], deltas: Record<string, UsdcDelta | null>, now = NOW): StatusDeps {
  return { signatures: async () => sigs, usdcDelta: async (sig) => deltas[sig] ?? null, now: () => now }
}
const ok = (signature: string): RefSignature => ({ signature, err: null, blockTime: 1_796_760_390 })
const bad = (signature: string): RefSignature => ({
  signature,
  err: { InstructionError: [3, { Custom: 6001 }] },
  blockTime: null,
})
const paid = (delta: bigint): UsdcDelta => ({ delta, payer, blockTime: 1_796_760_390, err: null })

describe('chargeStatus', () => {
  it('waits while nothing carries the reference', async () => {
    expect(await chargeStatus(charge, deps([], {}))).toEqual({
      state: 'waiting',
      expiresAt: '2026-12-08T20:07:40.000Z',
    })
  })

  it('confirms only when the shop received the full price, read from the transaction', async () => {
    const r = await chargeStatus(charge, deps([ok('A')], { A: paid(5_489_623n) }))
    expect(r).toEqual({
      state: 'confirmed',
      signature: 'A',
      usdcMicro: '5489623',
      payer,
      confirmedAt: '2026-12-08T20:06:30.000Z',
    })
  })

  it('reports a short payment instead of confirming it', async () => {
    const r = await chargeStatus(charge, deps([ok('A')], { A: paid(5_489_622n) }))
    expect(r).toEqual({ state: 'short', signature: 'A', usdcMicro: '5489622', expectedMicro: '5489623' })
  })

  it('keeps waiting after a failed attempt, and names it', async () => {
    const r = await chargeStatus(charge, deps([bad('F')], {}))
    expect(r).toMatchObject({ state: 'waiting', lastFailure: { signature: 'F' } })
  })

  it('finds a success behind a newer failure', async () => {
    const r = await chargeStatus(charge, deps([bad('F'), ok('A')], { A: paid(5_489_623n) }))
    expect(r).toMatchObject({ state: 'confirmed', signature: 'A' })
  })

  it('does not confirm a transaction it cannot read yet', async () => {
    expect(await chargeStatus(charge, deps([ok('A')], { A: null }))).toMatchObject({ state: 'waiting' })
  })

  it('expires when nothing succeeded in time, but a late confirmation still counts', async () => {
    const later = NOW + 61_000
    expect(await chargeStatus(charge, deps([], {}, later))).toMatchObject({ state: 'expired' })
    expect(await chargeStatus(charge, deps([ok('A')], { A: paid(5_489_623n) }, later))).toMatchObject({
      state: 'confirmed',
    })
  })
})

describe('ownerTotal', () => {
  const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
  it('sums only the owner’s balances of the mint', () => {
    const shop = key()
    const list = [
      { mint: USDC, owner: shop, uiTokenAmount: { amount: '5489623' } },
      { mint: USDC, owner: key(), uiTokenAmount: { amount: '999' } },
      { mint: 'other', owner: shop, uiTokenAmount: { amount: '7' } },
    ]
    expect(ownerTotal(list, shop, USDC)).toBe(5_489_623n)
    expect(ownerTotal(undefined, shop, USDC)).toBe(0n)
  })
})
