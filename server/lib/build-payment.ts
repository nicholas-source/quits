// Builds the one transaction a customer signs to pay a charge: it creates the shop's USDC account
// if needed (carrying the Solana Pay reference as a read-only key), swaps the customer's token
// through Jupiter ExactOut straight into that account, and adds a memo. Coingecko referees the
// route first, and the finished transaction is simulated, so a payment that would fail or cost
// too much is refused before the customer is ever asked to sign.

import {
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import {
  type AddressLookupTableAccount,
  PublicKey,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js'
import type { Charge } from './charge.js'
import { judgeRoute, type MarketPrice } from './fairness.js'
import { type JupInstructions, type JupIx, JupiterError, type JupQuote } from './jupiter.js'

export const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
export const WSOL = 'So11111111111111111111111111111111111111112'
export const MEMO = 'Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH'
const MAX_TX_BYTES = 1232
/** Size of an SPL token account, whose rent the chain reports (`Chain.tokenAccountRent`). */
export const TOKEN_ACCOUNT_BYTES = 165
/** Network fee headroom: base fee plus Jupiter's compute-budget priority fee. */
export const FEE_RESERVE = 200_000n

/** Tokens a plain Solana Pay wallet's customer is tried with, in order, when they don't choose one. */
export const FALLBACK_ORDER: { mint: string; symbol: string }[] = [
  { mint: USDC, symbol: 'USDC' },
  { mint: WSOL, symbol: 'SOL' },
  { mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', symbol: 'BONK' },
  { mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', symbol: 'WIF' },
  { mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', symbol: 'JUP' },
  { mint: 'SKRbvo6Gf7GondiT3BbTfuRDPqLWei4j2Qy2NPGZhW3', symbol: 'SKR' },
  { mint: '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr', symbol: 'POPCAT' },
]
const SYMBOL = new Map(FALLBACK_ORDER.map((t) => [t.mint, t.symbol]))

export type Holding = { account: string; amount: bigint; decimals: number; frozen: boolean }

export type Chain = {
  referenceUsed(reference: string): Promise<boolean>
  lamports(owner: string): Promise<bigint>
  /** The owner's largest account for this SPL mint, or null. */
  holding(owner: string, mint: string): Promise<Holding | null>
  /** Every SPL and Token-2022 mint the owner holds, each with its largest account. */
  holdings(owner: string): Promise<(Holding & { mint: string })[]>
  accountExists(address: string): Promise<boolean>
  /** Lamports a new token account must hold, as the chain reports it now (it changes with the network). */
  tokenAccountRent(): Promise<bigint>
  lookupTables(addresses: string[]): Promise<AddressLookupTableAccount[]>
  latestBlockhash(): Promise<string>
  simulate(tx: VersionedTransaction): Promise<{ err: unknown; logs: string[] }>
}

export type Deps = {
  chain: Chain
  quote(inputMint: string, outputMint: string, amount: bigint, maxAccounts: number): Promise<JupQuote>
  instructions(quote: JupQuote, user: string, destination: string): Promise<JupInstructions>
  price(mint: string): Promise<MarketPrice | null>
  now(): number
}

export type Refusal =
  | 'already_paid'
  | 'insufficient_funds'
  | 'no_sol_for_fees'
  | 'account_frozen'
  | 'no_route'
  | 'no_market_price'
  | 'price_stale'
  | 'thin_market'
  | 'unfair_route'
  | 'route_too_large'
  | 'would_fail'
  | 'nothing_to_pay_with'

export type Upstream = 'coingecko_unavailable' | 'jupiter_unavailable' | 'rpc_unavailable'

export type PayResult =
  | {
      ok: true
      transaction: string
      message: string
      mint: string
      inAmount: string
      maxIn: string
      premiumBps: number
    }
  | { ok: false; error: Refusal | Upstream; message: string }

const refuse = (error: Refusal | Upstream, message: string): PayResult => ({ ok: false, error, message })

/** Serialized size, or Infinity: web3.js throws (RangeError) rather than serialize an oversized transaction. */
function txBytes(tx: VersionedTransaction): number {
  try {
    return tx.serialize().length
  } catch {
    return Number.POSITIVE_INFINITY
  }
}

function toIx(i: JupIx): TransactionInstruction {
  return new TransactionInstruction({
    programId: new PublicKey(i.programId),
    keys: i.accounts.map((k) => ({
      pubkey: new PublicKey(k.pubkey),
      isSigner: k.isSigner,
      isWritable: k.isWritable,
    })),
    data: Buffer.from(i.data, 'base64'),
  })
}

/** Base units as a short decimal, rounded up (a customer is never shown less than they pay). */
export function formatUnits(amount: bigint, decimals: number, places = 4): string {
  const shown = Math.min(places, decimals)
  const unit = 10n ** BigInt(decimals - shown)
  const up = (amount + unit - 1n) / unit
  const s = up.toString().padStart(shown + 1, '0')
  const whole = s.slice(0, s.length - shown)
  const frac = s.slice(s.length - shown).replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : whole
}

export function symbolOf(mint: string): string {
  return SYMBOL.get(mint) ?? `${mint.slice(0, 4)}…${mint.slice(-4)}`
}

function naira(n: bigint): string {
  return `₦${n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`
}

/** Pays a charge with one chosen token. */
export async function payWith(
  charge: Charge,
  account: string,
  mint: string,
  deps: Deps,
  /** The token's name in messages; Coingecko's symbol for a long-tail token. */
  sym = symbolOf(mint),
): Promise<PayResult> {
  const { chain } = deps
  const merchant = new PublicKey(charge.merchant)
  const payer = new PublicKey(account)
  const usdcMint = new PublicKey(USDC)
  const merchantAta = getAssociatedTokenAddressSync(usdcMint, merchant, true)
  const reference = new PublicKey(charge.reference)
  const usdcText = `${(charge.usdcMicro / 1_000_000n).toString()}.${(charge.usdcMicro % 1_000_000n).toString().padStart(6, '0')} USDC`

  const isSol = mint === WSOL
  // Jupiter's swap needs the payer's own USDC account even though the USDC goes to the shop (it
  // fails with error 6025 without it), and its setup opens one. For SOL, when this payment opens
  // it, it is closed again after the swap, so its rent returns to the payer (E-007).
  const payerUsdc = getAssociatedTokenAddressSync(usdcMint, payer, true)

  let lamports: bigint
  let ataExists: boolean
  let payerUsdcExists = true
  let accountRent: bigint
  try {
    if (await chain.referenceUsed(charge.reference))
      return refuse('already_paid', 'This sale has already been paid.')
    ;[lamports, ataExists, payerUsdcExists, accountRent] = await Promise.all([
      chain.lamports(account),
      chain.accountExists(merchantAta.toBase58()),
      isSol ? chain.accountExists(payerUsdc.toBase58()) : Promise.resolve(true),
      chain.tokenAccountRent(),
    ])
  } catch (e) {
    return refuse('rpc_unavailable', `Could not read the chain: ${String(e)}`)
  }
  const rent = ataExists ? 0n : accountRent
  const closePayerUsdc = isSol && !payerUsdcExists

  // The ATA-create carries the reference, so the shop finds this payment by it.
  const createAta = createAssociatedTokenAccountIdempotentInstruction(payer, merchantAta, merchant, usdcMint)
  createAta.keys.push({ pubkey: reference, isSigner: false, isWritable: false })
  // The memo records Coingecko's verdict on chain, so the receipt's market check can be read back
  // from the transaction itself: "usdc" for a direct payment, "fair <bps>bps" for a swap.
  const memoFor = (note: string) =>
    new TransactionInstruction({
      programId: new PublicKey(MEMO),
      keys: [{ pubkey: payer, isSigner: true, isWritable: false }],
      data: Buffer.from(`Quits ${charge.naira}NGN ${charge.reference.slice(0, 8)} ${note}`),
    })

  let instructions: TransactionInstruction[]
  let tables: AddressLookupTableAccount[] = []
  let inAmount = 0n
  let maxIn = 0n
  let premiumBps = 0
  let decimals: number

  if (mint === USDC) {
    let held: Holding | null
    try {
      held = await chain.holding(account, USDC)
    } catch (e) {
      return refuse('rpc_unavailable', `Could not read the chain: ${String(e)}`)
    }
    if (!held || held.amount < charge.usdcMicro)
      return refuse('insufficient_funds', `You need ${usdcText} in this wallet.`)
    if (held.frozen) return refuse('account_frozen', 'Your USDC account is frozen, so it cannot pay.')
    if (lamports < rent + FEE_RESERVE)
      return refuse('no_sol_for_fees', 'You need a little SOL in this wallet for the network fee.')
    inAmount = maxIn = charge.usdcMicro
    decimals = 6
    instructions = [
      createAta,
      createTransferCheckedInstruction(
        new PublicKey(held.account),
        usdcMint,
        merchantAta,
        payer,
        charge.usdcMicro,
        6,
      ),
      memoFor('usdc'),
    ]
  } else {
    let held: Holding | null = null
    try {
      if (!isSol) held = await chain.holding(account, mint)
    } catch (e) {
      return refuse('rpc_unavailable', `Could not read the chain: ${String(e)}`)
    }
    if (!isSol && !held) return refuse('insufficient_funds', `This wallet holds no ${sym}.`)
    if (held?.frozen) return refuse('account_frozen', `Your ${sym} account is frozen, so it cannot pay.`)
    decimals = isSol ? 9 : (held as Holding).decimals

    let built: {
      ixs: TransactionInstruction[]
      tables: AddressLookupTableAccount[]
      quote: JupQuote
    } | null = null
    for (const maxAccounts of [40, 24]) {
      let quote: JupQuote
      let jix: JupInstructions
      try {
        quote = await deps.quote(mint, USDC, charge.usdcMicro, maxAccounts)
      } catch (e) {
        if (e instanceof JupiterError && e.code === 'no_route') {
          return refuse('no_route', `No market can swap ${sym} into ${usdcText} right now.`)
        }
        return refuse('jupiter_unavailable', `Jupiter did not answer: ${String(e)}`)
      }
      inAmount = BigInt(quote.inAmount)
      maxIn = BigInt(quote.otherAmountThreshold)

      // Coingecko referees before anything is built.
      let token: MarketPrice | null
      let usdc: MarketPrice | null
      try {
        ;[token, usdc] = await Promise.all([deps.price(mint), deps.price(USDC)])
      } catch (e) {
        return refuse(
          'coingecko_unavailable',
          `Coingecko did not answer, so the price can't be checked: ${String(e)}`,
        )
      }
      const verdict = judgeRoute({
        inAmount,
        decimals,
        usdcMicro: charge.usdcMicro,
        token,
        usdc,
        now: deps.now(),
      })
      if (!verdict.ok)
        return refuse(verdict.reason, `Quits won't take ${sym} for this sale: ${verdict.detail}.`)
      premiumBps = verdict.premiumBps

      // SOL also funds, for the length of the transaction, the wrapped-SOL account and (when it is
      // new) its own USDC account; both are closed back to it.
      const need = isSol
        ? maxIn + rent + accountRent + (closePayerUsdc ? accountRent : 0n) + FEE_RESERVE
        : rent + FEE_RESERVE
      if (isSol && lamports < need) {
        return refuse('insufficient_funds', `You need about ${formatUnits(need, 9)} SOL in this wallet.`)
      }
      if (!isSol && (held as Holding).amount < maxIn) {
        return refuse(
          'insufficient_funds',
          `You need up to ${formatUnits(maxIn, decimals)} ${sym} in this wallet.`,
        )
      }
      if (!isSol && lamports < need)
        return refuse('no_sol_for_fees', 'You need a little SOL in this wallet for the network fee.')

      try {
        jix = await deps.instructions(quote, account, merchantAta.toBase58())
      } catch (e) {
        if (e instanceof JupiterError && e.code === 'no_route')
          return refuse('no_route', `Jupiter could not build the swap: ${e.message}`)
        return refuse('jupiter_unavailable', `Jupiter did not answer: ${String(e)}`)
      }
      const ixs = [
        ...jix.computeBudgetInstructions.map(toIx),
        createAta,
        ...jix.setupInstructions.map(toIx),
        toIx(jix.swapInstruction),
        ...(jix.cleanupInstruction ? [toIx(jix.cleanupInstruction)] : []),
        ...(closePayerUsdc ? [createCloseAccountInstruction(payerUsdc, payer, payer)] : []),
        memoFor(`fair ${premiumBps}bps`),
      ]
      let alts: AddressLookupTableAccount[]
      try {
        alts = await chain.lookupTables(jix.addressLookupTableAddresses)
      } catch (e) {
        return refuse('rpc_unavailable', `Could not read the route's lookup tables: ${String(e)}`)
      }
      const probe = new VersionedTransaction(
        new TransactionMessage({
          payerKey: payer,
          recentBlockhash: PublicKey.default.toBase58(),
          instructions: ixs,
        }).compileToV0Message(alts),
      )
      if (txBytes(probe) <= MAX_TX_BYTES) {
        built = { ixs, tables: alts, quote }
        break
      }
    }
    if (!built) return refuse('route_too_large', `The ${sym} route is too large for one transaction.`)
    instructions = built.ixs
    tables = built.tables
  }

  let blockhash: string
  try {
    blockhash = await chain.latestBlockhash()
  } catch (e) {
    return refuse('rpc_unavailable', `Could not read the chain: ${String(e)}`)
  }
  const tx = new VersionedTransaction(
    new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions }).compileToV0Message(
      tables,
    ),
  )
  if (txBytes(tx) > MAX_TX_BYTES)
    return refuse('route_too_large', 'This payment is too large for one transaction.')

  // Simulate the exact transaction: a payment that would fail is refused here, not after signing.
  let sim: { err: unknown; logs: string[] }
  try {
    sim = await chain.simulate(tx)
  } catch (e) {
    return refuse('rpc_unavailable', `Could not check the payment: ${String(e)}`)
  }
  if (sim.err) {
    const logs = sim.logs.join('\n')
    if (/custom program error: 0x11\b/.test(logs))
      return refuse('account_frozen', 'A token account in this payment is frozen.')
    if (/insufficient (funds|lamports)|custom program error: 0x1\b/.test(logs)) {
      return refuse('insufficient_funds', `This wallet doesn't hold enough to pay ${naira(charge.naira)}.`)
    }
    return refuse(
      'would_fail',
      `This payment would fail on chain (${JSON.stringify(sim.err)}), so it was not sent to you to sign.`,
    )
  }

  const pay =
    mint === USDC
      ? `${usdcText}`
      : `about ${formatUnits(inAmount, decimals)} ${sym} (at most ${formatUnits(maxIn, decimals)})`
  return {
    ok: true,
    transaction: Buffer.from(tx.serialize()).toString('base64'),
    message: `Pay ${naira(charge.naira)} with ${pay}. The shop gets exactly ${usdcText}.`,
    mint,
    inAmount: inAmount.toString(),
    maxIn: maxIn.toString(),
    premiumBps,
  }
}

/**
 * For a wallet that only sends its account (plain Solana Pay): try the customer's tokens in
 * FALLBACK_ORDER and pay with the first one that passes every check.
 */
export async function payWithAny(charge: Charge, account: string, deps: Deps): Promise<PayResult> {
  let first: PayResult | null = null
  let tried = 0
  for (const { mint } of FALLBACK_ORDER) {
    if (tried >= 3) break
    let has: boolean
    try {
      has =
        mint === WSOL
          ? (await deps.chain.lamports(account)) > FEE_RESERVE + (await deps.chain.tokenAccountRent())
          : ((await deps.chain.holding(account, mint))?.amount ?? 0n) > 0n
    } catch (e) {
      return refuse('rpc_unavailable', `Could not read the chain: ${String(e)}`)
    }
    if (!has) continue
    tried++
    const r = await payWith(charge, account, mint, deps)
    if (r.ok || r.error === 'already_paid') return r
    first ??= r
  }
  return first ?? refuse('nothing_to_pay_with', 'This wallet holds none of the tokens Quits can take.')
}
