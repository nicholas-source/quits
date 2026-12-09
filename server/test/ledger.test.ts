import { getAssociatedTokenAddressSync } from '@solana/spl-token'
import { Keypair, PublicKey } from '@solana/web3.js'
import { describe, expect, it, vi } from 'vitest'
import { type Chain, type Holding, USDC, WSOL } from '../lib/build-payment.js'
import type { Charge } from '../lib/charge.js'
import type { MarketPrice } from '../lib/fairness.js'
import type { JupInstructions, JupQuote } from '../lib/jupiter.js'
import { type LedgerDeps, ledger, MAX_CHECKED, MAX_PRICED } from '../lib/ledger.js'

const NOW = 1_796_760_400_000
const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
const BONK = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
const key = () => Keypair.generate().publicKey.toBase58()
const customer = key()
const charge: Charge = {
  merchant: key(),
  reference: key(),
  naira: 7500n,
  usdcMicro: 5_485_514n,
  expires: NOW / 1000 + 120,
  shop: '',
}
const merchantAta = getAssociatedTokenAddressSync(
  new PublicKey(USDC),
  new PublicKey(charge.merchant),
  true,
).toBase58()
const fresh = NOW / 1000 - 30
const price = (usd: number): MarketPrice => ({ usd, volume24hUsd: 5e7, updatedAt: fresh })
const PRICES: Record<string, MarketPrice> = {
  [USDC]: price(1),
  [WIF]: price(0.121),
  [WSOL]: price(60),
  [BONK]: price(0.0000019),
}

const quote = (mint: string, inAmount: bigint): JupQuote => ({
  inputMint: mint,
  outputMint: USDC,
  inAmount: inAmount.toString(),
  outAmount: charge.usdcMicro.toString(),
  otherAmountThreshold: ((inAmount * 10_050n) / 10_000n).toString(),
  swapMode: 'ExactOut',
  routePlan: [{ swapInfo: { label: 'Test' } }],
})
const jupIxs = (): JupInstructions => ({
  computeBudgetInstructions: [],
  setupInstructions: [],
  swapInstruction: {
    programId: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
    accounts: [
      { pubkey: customer, isSigner: true, isWritable: true },
      { pubkey: merchantAta, isSigner: false, isWritable: true },
    ],
    data: Buffer.from([1]).toString('base64'),
  },
  cleanupInstruction: null,
  addressLookupTableAddresses: [],
})

const hold = (mint: string, amount: bigint, decimals = 6): Holding & { mint: string } => ({
  mint,
  account: key(),
  amount,
  decimals,
  frozen: false,
})

/** Exact market inAmounts, so a route is judged at 0 bps unless a test says otherwise. */
const fairIn: Record<string, bigint> = { [WIF]: 45_334_826n, [WSOL]: 91_425_234n, [BONK]: 2_887_112_631_579n }

function make(
  held: (Holding & { mint: string })[],
  o: {
    lamports?: bigint
    inAmount?: Record<string, bigint>
    prices?: LedgerDeps['prices']
    chain?: Partial<Chain>
  } = {},
) {
  const byMint = new Map(held.map((h) => [h.mint, h]))
  const chain: Chain = {
    referenceUsed: async () => false,
    lamports: async () => o.lamports ?? 0n,
    holding: async (_o, m) => byMint.get(m) ?? null,
    holdings: async () => held,
    accountExists: async () => true,
    tokenAccountRent: async () => 1_488_440n,
    lookupTables: async () => [],
    latestBlockhash: async () => key(),
    simulate: async () => ({ err: null, logs: [] }),
    ...o.chain,
  }
  const deps: LedgerDeps = {
    chain,
    quote: vi.fn(async (mint: string) => quote(mint, o.inAmount?.[mint] ?? fairIn[mint] ?? 1n)),
    instructions: vi.fn(async () => jupIxs()),
    price: async (m) => PRICES[m] ?? null,
    prices: o.prices ?? (async (ms) => new Map(ms.map((m) => [m, PRICES[m] ?? null]))),
    info: async () =>
      new Map([
        [WIF, { symbol: 'WIF', name: 'dogwifhat', image: 'https://coin-images.coingecko.com/wif.png' }],
      ]),
    now: () => NOW,
  }
  return deps
}

const SOL = 1_000_000_000n

describe('ledger', () => {
  it('prices every holding that can pay, through the same checks /pay runs', async () => {
    const deps = make([hold(WIF, 100_000_000n), hold(USDC, 10_000_000n)], { lamports: SOL })
    const r = await ledger(charge, customer, deps)
    if (!r.ok) throw new Error(r.message)
    expect(r.lines.map((l) => [l.symbol, l.verdict.ok])).toEqual([
      ['USDC', true],
      ['WIF', true],
      ['SOL', true],
    ])
    const wif = r.lines.find((l) => l.mint === WIF)
    expect(wif).toMatchObject({
      name: 'dogwifhat',
      held: '100000000',
      verdict: { ok: true, need: '45334826', premiumBps: 0 },
    })
    expect(wif?.verdict.message).toContain('The shop gets exactly 5.485514 USDC.')
  })

  it('puts the cheapest route against the market first', async () => {
    const deps = make([hold(WIF, 100_000_000n)], {
      lamports: SOL,
      inAmount: { [WIF]: ((fairIn[WIF] as bigint) * 1012n) / 1000n },
    })
    const r = await ledger(charge, customer, deps)
    if (!r.ok) throw new Error(r.message)
    expect(r.lines.map((l) => l.symbol)).toEqual(['SOL', 'WIF'])
    expect(r.lines[1]?.verdict).toMatchObject({ ok: true, premiumBps: 120 })
  })

  it('refuses a token Coingecko has no price for, without asking Jupiter', async () => {
    const odd = key()
    const deps = make([hold(odd, 5_000_000_000n, 9)], { lamports: SOL })
    const r = await ledger(charge, customer, deps)
    if (!r.ok) throw new Error(r.message)
    expect(r.lines.find((l) => l.mint === odd)?.verdict).toMatchObject({
      ok: false,
      reason: 'no_market_price',
    })
    expect(deps.quote).not.toHaveBeenCalledWith(odd, expect.anything(), expect.anything(), expect.anything())
  })

  it('refuses a holding clearly short of the price, in naira, without a route', async () => {
    const deps = make([hold(WIF, 20_000_000n)], { lamports: SOL })
    const r = await ledger(charge, customer, deps)
    if (!r.ok) throw new Error(r.message)
    const wif = r.lines.find((l) => l.mint === WIF)
    expect(wif?.verdict).toMatchObject({ ok: false, reason: 'insufficient_funds' })
    expect(wif?.verdict.message).toBe('You hold about ₦3,308 of WIF; this sale is ₦7,500.')
    expect(deps.quote).not.toHaveBeenCalledWith(WIF, expect.anything(), expect.anything(), expect.anything())
  })

  it('refuses a route too far above the market, with the reason from the fairness check', async () => {
    const deps = make([hold(WIF, 200_000_000n)], {
      lamports: SOL,
      inAmount: { [WIF]: ((fairIn[WIF] as bigint) * 103n) / 100n },
    })
    const r = await ledger(charge, customer, deps)
    if (!r.ok) throw new Error(r.message)
    expect(r.lines.find((l) => l.mint === WIF)?.verdict).toMatchObject({ ok: false, reason: 'unfair_route' })
  })

  it('stops when the sale is already paid, and when Coingecko is down', async () => {
    const paid = make([hold(WIF, 100_000_000n)], { chain: { referenceUsed: async () => true } })
    expect(await ledger(charge, customer, paid)).toMatchObject({ ok: false, error: 'already_paid' })
    const down = make([hold(WIF, 100_000_000n)], {
      prices: async () => {
        throw new Error('Coingecko 503')
      },
    })
    expect(await ledger(charge, customer, down)).toMatchObject({ ok: false, error: 'coingecko_unavailable' })
  })

  it('skips NFTs and checks only the largest holdings', async () => {
    const mints = Array.from({ length: MAX_CHECKED + 1 }, () => key())
    for (const m of mints) PRICES[m] = price(1)
    const deps = make(
      [...mints.map((m, i) => hold(m, BigInt(10_000_000 + i * 1_000_000))), hold(key(), 1n, 0)],
      {
        lamports: 0n,
      },
    )
    const r = await ledger(charge, customer, deps)
    if (!r.ok) throw new Error(r.message)
    expect(r.lines).toHaveLength(MAX_CHECKED + 1) // the NFT is not listed
    expect(
      r.lines.filter((l) => !l.verdict.ok && l.verdict.reason === 'not_checked').map((l) => l.mint),
    ).toEqual([mints[0]])
  })

  it('prices at most MAX_PRICED holdings, the well-known ones first', async () => {
    const many = Array.from({ length: MAX_PRICED + 40 }, () => hold(key(), 1_000_000n))
    const deps = make([...many, hold(WIF, 100_000_000n)], { lamports: SOL })
    const asked: string[][] = []
    const prices = deps.prices
    deps.prices = async (ms) => {
      asked.push(ms)
      return prices(ms)
    }
    const r = await ledger(charge, customer, deps)
    if (!r.ok) throw new Error(r.message)
    expect(asked).toHaveLength(1)
    const sent = asked[0] as string[]
    expect(sent.filter((m) => m !== USDC)).toHaveLength(MAX_PRICED)
    expect(sent).toEqual(expect.arrayContaining([WSOL, WIF]))
    expect(r.lines.find((l) => l.mint === WIF)?.verdict.ok).toBe(true)
  })

  describe('time budget', () => {
    const never = () => new Promise<never>(() => {})
    const timed = async (f: () => Promise<unknown>) => {
      const t = Date.now()
      const r = await f()
      return { r, ms: Date.now() - t }
    }

    it('answers on time, marking a route still being checked as not checked', async () => {
      const deps = make([hold(WIF, 100_000_000n), hold(USDC, 10_000_000n)], { lamports: SOL })
      const fast = deps.quote
      deps.quote = vi.fn((mint: string, out: string, amount: bigint, max: number) =>
        mint === WIF ? never() : fast(mint, out, amount, max),
      )
      const { r, ms } = await timed(() => ledger(charge, customer, { ...deps, budgetMs: 100 }))
      expect(ms).toBeLessThan(400)
      if (!(r as { ok: boolean }).ok) throw new Error('ledger failed')
      const lines = (
        r as {
          ok: true
          lines: { symbol: string; verdict: { ok: boolean; reason?: string; message: string } }[]
        }
      ).lines
      expect(lines.map((l) => [l.symbol, l.verdict.ok])).toEqual([
        ['USDC', true],
        ['SOL', true],
        ['WIF', false],
      ])
      expect(lines[2]?.verdict).toMatchObject({ reason: 'not_checked' })
      expect(lines[2]?.verdict.message).toBe('Not checked in time. Choose it to check its route.')
    })

    it('gives up on a wallet read or a price that takes too long, rather than hang', async () => {
      const slowWallet = make([hold(WIF, 100_000_000n)], { chain: { holdings: never } })
      const a = await timed(() => ledger(charge, customer, { ...slowWallet, budgetMs: 100 }))
      expect(a.ms).toBeLessThan(400)
      expect(a.r).toMatchObject({ ok: false, error: 'rpc_unavailable' })
      expect((a.r as { message: string }).message).toContain('took too long')

      const slowPrices = make([hold(WIF, 100_000_000n)], { lamports: SOL, prices: never })
      const b = await timed(() => ledger(charge, customer, { ...slowPrices, budgetMs: 100 }))
      expect(b.ms).toBeLessThan(400)
      expect(b.r).toMatchObject({ ok: false, error: 'coingecko_unavailable' })
    })

    it('still answers when token names are late, without the logos', async () => {
      const deps = make([hold(WIF, 100_000_000n)], { lamports: SOL })
      const r = await ledger(charge, customer, { ...deps, info: never, budgetMs: 100 })
      if (!r.ok) throw new Error(r.message)
      expect(r.lines.find((l) => l.mint === WIF)).toMatchObject({ symbol: 'WIF', image: null })
    })
  })
})
