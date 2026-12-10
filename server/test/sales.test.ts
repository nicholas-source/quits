import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { SaleMeta } from '../lib/chain.js'
import { PAGE, quitsMemo, type SalesDeps, type ShopTx, saleOf, shopSales } from '../lib/sales.js'

// The first sale from the app with a real wallet (E-010): NGN 100 paid in SOL with Solflare.
const raw = JSON.parse(
  readFileSync(new URL('../../docs/evidence/E-010-real-wallet/sale-tx.json', import.meta.url), 'utf8'),
).result
const SHOP = '7SS7'
const shop: string = raw.meta.postTokenBalances.find((b: { owner: string }) => b.owner.startsWith(SHOP)).owner
const real: ShopTx = {
  signature: raw.transaction.signatures[0],
  blockTime: raw.blockTime,
  payer: raw.transaction.message.accountKeys[0].pubkey,
  meta: raw.meta as SaleMeta,
}

describe('quitsMemo', () => {
  it('reads the price and the verdict of a swap', () => {
    expect(quitsMemo(['Program log: Quits 7500NGN 3G9pULSK fair -20bps'])).toEqual({
      naira: 7500n,
      premiumBps: -20,
    })
  })
  it('reads a direct USDC payment, which has no verdict', () => {
    expect(quitsMemo(['Program log: Quits 100NGN abcdefgh usdc'])).toEqual({ naira: 100n, premiumBps: null })
  })
  it('reads the older quoted form', () => {
    expect(quitsMemo(['Program Memo... log: Memo (len 30): "Quits 250NGN abcdefgh fair 13bps"'])).toEqual({
      naira: 250n,
      premiumBps: 13,
    })
  })
  it('ignores other memos', () => {
    expect(quitsMemo(['Program log: hello', 'Program log: Quits abcNGN x usdc'])).toBeNull()
  })
})

describe('saleOf', () => {
  it('turns the real sale into a receipt row', () => {
    expect(saleOf(real, shop)).toEqual({
      signature: real.signature,
      naira: '100',
      usdcMicro: '73105',
      payer: '4eTo1EPGCPUfFdneNy9djn7wtpQJqsrHf9dEzgqgBptx',
      confirmedAt: new Date(raw.blockTime * 1000).toISOString(),
      paid: {
        mint: 'So11111111111111111111111111111111111111112',
        symbol: 'SOL',
        amount: '1207193',
        decimals: 9,
      },
      premiumBps: -20,
    })
  })
  it('is no sale for anyone but the shop that was paid', () => {
    expect(saleOf(real, real.payer)).toBeNull()
  })
  it('is no sale when the transaction failed', () => {
    expect(
      saleOf({ ...real, meta: { ...real.meta, err: { InstructionError: [3, 'Custom'] } } }, shop),
    ).toBeNull()
  })
  it('is no sale without a Quits memo (a plain USDC transfer to the shop)', () => {
    expect(
      saleOf({ ...real, meta: { ...real.meta, logMessages: ['Program log: Transfer'] } }, shop),
    ).toBeNull()
  })
})

describe('shopSales', () => {
  const deps = (
    sigs: { signature: string; err: unknown | null }[],
    txs: Record<string, ShopTx | null>,
  ): SalesDeps => ({
    signatures: async () => sigs,
    transactions: async (list) => list.map((s) => txs[s] ?? null),
  })

  it('lists only confirmed sales and skips failed or unreadable transactions', async () => {
    const out = await shopSales(
      shop,
      deps(
        [
          { signature: 'failed', err: { InstructionError: [0, 'x'] } },
          { signature: real.signature, err: null },
          { signature: 'unreadable', err: null },
        ],
        { [real.signature]: real },
      ),
    )
    expect(out.sales.map((s) => s.signature)).toEqual([real.signature])
    expect(out.next).toBeNull()
  })

  it('gives a cursor when the page is full', async () => {
    const sigs = Array.from({ length: PAGE }, (_, i) => ({ signature: `s${i}`, err: null }))
    const out = await shopSales(shop, deps(sigs, {}))
    expect(out.next).toBe(`s${PAGE - 1}`)
  })

  it('does not ask for transactions when every signature failed', async () => {
    let asked = false
    const out = await shopSales(shop, {
      signatures: async () => [{ signature: 'f', err: 'x' }],
      transactions: async () => {
        asked = true
        return []
      },
    })
    expect(out.sales).toEqual([])
    expect(asked).toBe(false)
  })
})
