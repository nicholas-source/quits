import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js'
import { describe, expect, it, vi } from 'vitest'
import {
  type Chain,
  type Deps,
  FEE_RESERVE,
  formatUnits,
  type Holding,
  payWith,
  payWithAny,
  USDC,
  WSOL,
} from '../lib/build-payment.js'
import type { Charge } from '../lib/charge.js'
import { type JupInstructions, JupiterError, type JupQuote } from '../lib/jupiter.js'

const NOW = 1_796_760_400_000
/** Token account rent on mainnet, as read from the E-006 sale's balances. */
const ATA_RENT = 1_488_440n
const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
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
const prices: Record<string, { usd: number; volume24hUsd: number; updatedAt: number }> = {
  [USDC]: { usd: 1, volume24hUsd: 1e10, updatedAt: fresh },
  [WIF]: { usd: 0.121, volume24hUsd: 5e7, updatedAt: fresh },
  [WSOL]: { usd: 60, volume24hUsd: 3e8, updatedAt: fresh },
}

function quote(mint: string, inAmount: bigint): JupQuote {
  return {
    inputMint: mint,
    outputMint: USDC,
    inAmount: inAmount.toString(),
    outAmount: charge.usdcMicro.toString(),
    otherAmountThreshold: ((inAmount * 10_050n) / 10_000n).toString(),
    swapMode: 'ExactOut',
    routePlan: [{ swapInfo: { label: 'Test' } }],
  }
}

// A stand-in for Jupiter's swap instruction: one program call that writes the merchant's USDC account.
function jupIxs(extraAccounts = 0): JupInstructions {
  const ix = (accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]) => ({
    programId: 'JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4',
    accounts,
    data: Buffer.from([1, 2, 3]).toString('base64'),
  })
  return {
    computeBudgetInstructions: [],
    setupInstructions: [],
    swapInstruction: ix([
      { pubkey: customer, isSigner: true, isWritable: true },
      { pubkey: merchantAta, isSigner: false, isWritable: true },
      ...Array.from({ length: extraAccounts }, () => ({ pubkey: key(), isSigner: false, isWritable: true })),
    ]),
    cleanupInstruction: null,
    addressLookupTableAddresses: [],
  }
}

type Over = {
  chain?: Partial<Chain>
  holdings?: Record<string, Holding | null>
  lamports?: bigint
  wifIn?: bigint
  deps?: Partial<Deps>
}

function make(o: Over = {}) {
  const holdings = o.holdings ?? {}
  const chain: Chain = {
    referenceUsed: async () => false,
    lamports: async () => o.lamports ?? 50_000_000n,
    holding: async (_owner, mint) => holdings[mint] ?? null,
    holdings: async () => [],
    accountExists: async () => false,
    tokenAccountRent: async () => ATA_RENT,
    lookupTables: async () => [],
    latestBlockhash: async () => Keypair.generate().publicKey.toBase58(),
    simulate: async () => ({ err: null, logs: [] }),
    ...o.chain,
  }
  const deps: Deps = {
    chain,
    quote: vi.fn(async (mint: string) => quote(mint, mint === WSOL ? 91_500_000n : (o.wifIn ?? 45_334_826n))),
    instructions: vi.fn(async () => jupIxs()),
    price: vi.fn(async (mint: string) => prices[mint] ?? null),
    now: () => NOW,
    ...o.deps,
  }
  return deps
}

const usdcHeld: Holding = { account: key(), amount: 10_000_000n, decimals: 6, frozen: false }
const wifHeld: Holding = { account: key(), amount: 100_000_000n, decimals: 6, frozen: false }

function decode(b64: string) {
  const tx = VersionedTransaction.deserialize(Buffer.from(b64, 'base64'))
  const keys = tx.message.staticAccountKeys.map((k) => k.toBase58())
  return { tx, keys, signers: keys.slice(0, tx.message.header.numRequiredSignatures) }
}

describe('payWith USDC', () => {
  it('builds a direct transfer the customer alone signs, carrying the reference', async () => {
    const r = await payWith(charge, customer, USDC, make({ holdings: { [USDC]: usdcHeld } }))
    if (!r.ok) throw new Error(r.message)
    const { signers, keys } = decode(r.transaction)
    expect(signers).toEqual([customer]) // fee payer and only signer
    expect(keys).toContain(charge.reference)
    expect(keys).toContain(merchantAta)
    expect(r.message).toBe('Pay ₦7,500 with 5.485514 USDC. The shop gets exactly 5.485514 USDC.')
    expect(r.premiumBps).toBe(0)
  })

  it('refuses too little USDC, a frozen account and no SOL for the fee', async () => {
    const low = { ...usdcHeld, amount: charge.usdcMicro - 1n }
    expect(await payWith(charge, customer, USDC, make({ holdings: { [USDC]: low } }))).toMatchObject({
      error: 'insufficient_funds',
    })
    const frozen = { ...usdcHeld, frozen: true }
    expect(await payWith(charge, customer, USDC, make({ holdings: { [USDC]: frozen } }))).toMatchObject({
      error: 'account_frozen',
    })
    const broke = make({ holdings: { [USDC]: usdcHeld }, lamports: ATA_RENT + FEE_RESERVE - 1n })
    expect(await payWith(charge, customer, USDC, broke)).toMatchObject({ error: 'no_sol_for_fees' })
  })
})

describe('payWith a swapped token', () => {
  it('swaps through Jupiter into the shop account, refereed by Coingecko', async () => {
    const deps = make({ holdings: { [WIF]: wifHeld } })
    const r = await payWith(charge, customer, WIF, deps)
    if (!r.ok) throw new Error(r.message)
    expect(deps.quote).toHaveBeenCalledWith(WIF, USDC, charge.usdcMicro, 40)
    expect(deps.instructions).toHaveBeenCalledWith(expect.anything(), customer, merchantAta)
    const { signers, keys } = decode(r.transaction)
    expect(signers).toEqual([customer])
    expect(keys).toContain(charge.reference)
    expect(r.message).toBe(
      'Pay ₦7,500 with about 45.3349 WIF (at most 45.5615). The shop gets exactly 5.485514 USDC.',
    )
  })

  it('refuses an unfair route before asking Jupiter to build it', async () => {
    const deps = make({ holdings: { [WIF]: wifHeld }, wifIn: 47_000_000n }) // ~3.7% over market
    expect(await payWith(charge, customer, WIF, deps)).toMatchObject({ error: 'unfair_route' })
    expect(deps.instructions).not.toHaveBeenCalled()
  })

  it('refuses a thin market and a token Coingecko does not price', async () => {
    const thin = make({
      holdings: { [WIF]: wifHeld },
      deps: {
        price: async (m) =>
          m === WIF ? { ...(prices[WIF] as (typeof prices)[string]), volume24hUsd: 10 } : (prices[m] ?? null),
      },
    })
    expect(await payWith(charge, customer, WIF, thin)).toMatchObject({ error: 'thin_market' })
    const unknown = make({
      holdings: { [WIF]: wifHeld },
      deps: { price: async (m) => (m === WIF ? null : (prices[m] ?? null)) },
    })
    expect(await payWith(charge, customer, WIF, unknown)).toMatchObject({ error: 'no_market_price' })
  })

  it('refuses when the customer holds too little, holds none, or the account is frozen', async () => {
    const low = { ...wifHeld, amount: 45_400_000n } // above the quote, below the slippage maximum
    expect(await payWith(charge, customer, WIF, make({ holdings: { [WIF]: low } }))).toMatchObject({
      error: 'insufficient_funds',
    })
    expect(await payWith(charge, customer, WIF, make())).toMatchObject({ error: 'insufficient_funds' })
    expect(
      await payWith(charge, customer, WIF, make({ holdings: { [WIF]: { ...wifHeld, frozen: true } } })),
    ).toMatchObject({
      error: 'account_frozen',
    })
  })

  it('pays with SOL only when the balance covers the swap, the rents it funds and the fee', async () => {
    // The shop's account, the wrapped-SOL account and the payer's own USDC account (closed after).
    const enough = 91_957_500n + 3n * ATA_RENT + FEE_RESERVE
    expect((await payWith(charge, customer, WSOL, make({ lamports: enough }))).ok).toBe(true)
    expect(await payWith(charge, customer, WSOL, make({ lamports: enough - 1n }))).toMatchObject({
      error: 'insufficient_funds',
    })
  })

  it("closes the payer's USDC account after a SOL swap only when this payment opened it", async () => {
    const payerUsdc = getAssociatedTokenAddressSync(
      new PublicKey(USDC),
      new PublicKey(customer),
      true,
    ).toBase58()
    const closes = (b64: string) => {
      const tx = VersionedTransaction.deserialize(Buffer.from(b64, 'base64'))
      const keys = tx.message.staticAccountKeys.map((k) => k.toBase58())
      return tx.message.compiledInstructions.some(
        (i) =>
          keys[i.programIdIndex] === TOKEN_PROGRAM_ID.toBase58() &&
          i.data[0] === 9 && // CloseAccount
          keys[i.accountKeyIndexes[0] ?? -1] === payerUsdc,
      )
    }
    const opened = await payWith(charge, customer, WSOL, make({ lamports: 1_000_000_000n }))
    expect(opened.ok && closes(opened.transaction)).toBe(true)
    const had = await payWith(
      charge,
      customer,
      WSOL,
      make({ lamports: 1_000_000_000n, chain: { accountExists: async (a) => a === payerUsdc } }),
    )
    expect(had.ok && !closes(had.transaction)).toBe(true)
    const wif = await payWith(charge, customer, WIF, make({ holdings: { [WIF]: wifHeld } }))
    expect(wif.ok && !closes(wif.transaction)).toBe(true)
  })

  it('reports no route, Jupiter down and Coingecko down as distinct failures', async () => {
    const noRoute = make({
      holdings: { [WIF]: wifHeld },
      deps: { quote: async () => Promise.reject(new JupiterError('no_route', 'x')) },
    })
    expect(await payWith(charge, customer, WIF, noRoute)).toMatchObject({ error: 'no_route' })
    const jupDown = make({
      holdings: { [WIF]: wifHeld },
      deps: { quote: async () => Promise.reject(new JupiterError('jupiter_unavailable', 'x')) },
    })
    expect(await payWith(charge, customer, WIF, jupDown)).toMatchObject({ error: 'jupiter_unavailable' })
    const cgDown = make({
      holdings: { [WIF]: wifHeld },
      deps: { price: async () => Promise.reject(new Error('429')) },
    })
    expect(await payWith(charge, customer, WIF, cgDown)).toMatchObject({ error: 'coingecko_unavailable' })
  })

  it('retries a route too large for one transaction with fewer accounts, then refuses', async () => {
    const big = make({ holdings: { [WIF]: wifHeld }, deps: { instructions: vi.fn(async () => jupIxs(40)) } })
    expect(await payWith(charge, customer, WIF, big)).toMatchObject({ error: 'route_too_large' })
    expect(big.quote).toHaveBeenCalledTimes(2)
    expect(big.quote).toHaveBeenLastCalledWith(WIF, USDC, charge.usdcMicro, 24)
  })
})

describe('safety checks', () => {
  it('refuses a charge that is already paid', async () => {
    const r = await payWith(charge, customer, USDC, make({ chain: { referenceUsed: async () => true } }))
    expect(r).toMatchObject({ error: 'already_paid' })
  })

  it('refuses a payment whose simulation fails, naming a frozen account', async () => {
    const frozen = make({
      holdings: { [WIF]: wifHeld },
      chain: {
        simulate: async () => ({
          err: { InstructionError: [3, { Custom: 17 }] },
          logs: ['Program failed: custom program error: 0x11'],
        }),
      },
    })
    expect(await payWith(charge, customer, WIF, frozen)).toMatchObject({ error: 'account_frozen' })
    const other = make({
      holdings: { [WIF]: wifHeld },
      chain: { simulate: async () => ({ err: 'BlockhashNotFound', logs: [] }) },
    })
    expect(await payWith(charge, customer, WIF, other)).toMatchObject({ error: 'would_fail' })
  })

  it('reports an RPC failure instead of throwing', async () => {
    const down = make({ chain: { referenceUsed: async () => Promise.reject(new Error('timed out')) } })
    expect(await payWith(charge, customer, USDC, down)).toMatchObject({ error: 'rpc_unavailable' })
  })
})

describe('payWithAny (plain Solana Pay wallets)', () => {
  it('uses USDC first when the customer holds it', async () => {
    const r = await payWithAny(charge, customer, make({ holdings: { [USDC]: usdcHeld, [WIF]: wifHeld } }))
    expect(r).toMatchObject({ ok: true, mint: USDC })
  })

  it('falls through to the next held token when one is refused', async () => {
    const poor = { ...usdcHeld, amount: 1n }
    const r = await payWithAny(
      charge,
      customer,
      make({ holdings: { [USDC]: poor, [WIF]: wifHeld }, lamports: FEE_RESERVE + ATA_RENT }),
    )
    expect(r).toMatchObject({ ok: true, mint: WIF })
  })

  it('returns the first refusal when nothing passes, and says so when nothing is held', async () => {
    const poor = { ...usdcHeld, amount: 1n }
    expect(
      await payWithAny(charge, customer, make({ holdings: { [USDC]: poor }, lamports: 0n })),
    ).toMatchObject({
      error: 'insufficient_funds',
    })
    expect(await payWithAny(charge, customer, make({ lamports: 0n }))).toMatchObject({
      error: 'nothing_to_pay_with',
    })
  })
})

describe('formatUnits', () => {
  it('rounds up to four places and trims zeros', () => {
    expect(formatUnits(45_334_826n, 6)).toBe('45.3349')
    expect(formatUnits(45_000_000n, 6)).toBe('45')
    expect(formatUnits(1n, 9)).toBe('0.0001')
    expect(formatUnits(288_780_100_000n, 5)).toBe('2887801')
  })
})
