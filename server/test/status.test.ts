import { Keypair } from '@solana/web3.js'
import { describe, expect, it } from 'vitest'
import { memoPremium, ownerTotal, type SaleMeta, spentBy } from '../lib/chain.js'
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
  shop: '',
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
      paid: null,
      premiumBps: null,
    })
  })

  it('names what the customer paid with and the market check from the memo', async () => {
    const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
    const d = { ...paid(5_489_623n), paid: { mint: WIF, amount: 45_020_311n, decimals: 6 }, premiumBps: 31 }
    const r = await chargeStatus(charge, deps([ok('A')], { A: d }))
    expect(r).toMatchObject({
      state: 'confirmed',
      paid: { mint: WIF, symbol: 'WIF', amount: '45020311', decimals: 6 },
      premiumBps: 31,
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

describe('spentBy', () => {
  const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
  const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
  const shop = key()
  const bal = (mint: string, owner: string, amount: string, decimals = 6) => ({
    mint,
    owner,
    uiTokenAmount: { amount, decimals },
  })
  const base: SaleMeta = {
    err: null,
    fee: 5_000,
    preBalances: [1_000_000_000],
    postBalances: [1_000_000_000],
  }

  it('reads a token payment as the drop in that token', () => {
    const meta: SaleMeta = {
      ...base,
      preTokenBalances: [bal(WIF, payer, '100000000'), bal(USDC, shop, '0')],
      postTokenBalances: [bal(WIF, payer, '54979689'), bal(USDC, shop, '5489623')],
    }
    expect(spentBy(meta, payer)).toEqual({ mint: WIF, amount: 45_020_311n, decimals: 6 })
  })

  it('reads a SOL payment less the fee, and less the rent when it opened the shop account', () => {
    const swap = 40_000_000n
    const kept = {
      ...base,
      preTokenBalances: [bal(USDC, shop, '0')],
      postTokenBalances: [bal(USDC, shop, '5489623')],
    }
    expect(spentBy({ ...kept, postBalances: [1_000_000_000 - 5_000 - Number(swap)] }, payer)).toEqual({
      mint: 'So11111111111111111111111111111111111111112',
      amount: swap,
      decimals: 9,
    })
    const opened = {
      ...base,
      preBalances: [1_000_000_000, 0],
      preTokenBalances: [],
      postTokenBalances: [bal(USDC, shop, '5489623')],
    }
    expect(
      spentBy(
        { ...opened, postBalances: [1_000_000_000 - 5_000 - 2_039_280 - Number(swap), 2_039_280] },
        payer,
      ),
    ).toMatchObject({ amount: swap })
  })

  it('takes the rent of each account the payment opened from the chain, not from a constant', () => {
    // Mainnet sale 4duo8zHf… (slot 479459531): the payment opened the shop's USDC account and
    // Jupiter's setup opened the payer's, each holding 1,488,440 lamports of rent. The pool took
    // 1,172,818 lamports. Balances of the untouched accounts are trimmed.
    const sale: SaleMeta = {
      err: null,
      fee: 5_000,
      preBalances: [33_400_000, 0, 0, 0, 1_488_943, 13_303_330_975],
      postBalances: [29_245_302, 1_488_440, 0, 1_488_440, 1_488_943, 13_304_503_793],
      preTokenBalances: [],
      postTokenBalances: [bal(USDC, shop, '73263'), bal(USDC, payer, '0')],
    }
    expect(spentBy(sale, payer)).toEqual({
      mint: 'So11111111111111111111111111111111111111112',
      amount: 1_172_818n,
      decimals: 9,
    })
  })
})

describe('memoPremium', () => {
  it('reads the verdict the payment memo recorded', () => {
    expect(memoPremium(['Program log: Memo (len 34): "Quits 7500NGN GWRX7phL fair 31bps"'])).toBe(31)
    expect(memoPremium(['Program log: Memo (len 35): "Quits 7500NGN GWRX7phL fair -12bps"'])).toBe(-12)
    expect(memoPremium(['Program log: Memo (len 27): "Quits 7500NGN GWRX7phL usdc"'])).toBeNull()
    expect(memoPremium(null)).toBeNull()
  })

  it('reads the memo as mainnet logs it, the text on its own line', () => {
    const logs = [
      'Program Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH invoke [1]',
      'Program log: Memo (len 33)',
      'Program log: Quits 100NGN FcDrqDyS fair -13bps',
      'Program Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH success',
    ]
    expect(memoPremium(logs)).toBe(-13)
    expect(memoPremium(['Program log: Quits 100NGN FcDrqDyS fair 8bps'])).toBe(8)
    expect(memoPremium(['Program log: Quits 100NGN FcDrqDyS usdc'])).toBeNull()
    expect(memoPremium(['Program log: Someone else: Quits 1NGN x fair 5bps'])).toBeNull()
  })
})
