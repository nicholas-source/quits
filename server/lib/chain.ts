import { getAssociatedTokenAddressSync, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import {
  type AddressLookupTableAccount,
  Connection,
  PublicKey,
  type VersionedTransaction,
} from '@solana/web3.js'
import { type Chain, type Holding, TOKEN_ACCOUNT_BYTES } from './build-payment.js'
import type { SalesDeps, ShopTx } from './sales.js'
import type { Paid, StatusDeps } from './status.js'

const PUBLIC_RPC = 'https://api.mainnet-beta.solana.com'
const TIMEOUT_MS = 8000

/** Every chain read gives up after TIMEOUT_MS, so a hung RPC becomes an error, never a stuck sale. */
export function timed<T>(p: Promise<T>, what: string, ms = TIMEOUT_MS): Promise<T> {
  let id: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    p,
    new Promise<T>((_, reject) => {
      id = setTimeout(() => reject(new Error(`${what} timed out after ${ms / 1000}s`)), ms)
    }),
  ]).finally(() => clearTimeout(id))
}

let rentCache: { lamports: bigint; at: number } | null = null

/** Mainnet reads through SOLANA_RPC_URL (the public endpoint is a rate-limited fallback). */
export function mainnetChain(env = process.env): Chain {
  const conn = new Connection(env.SOLANA_RPC_URL || PUBLIC_RPC, 'confirmed')
  return {
    async referenceUsed(reference) {
      const sigs = await timed(
        conn.getSignaturesForAddress(new PublicKey(reference), { limit: 1 }),
        'reference lookup',
      )
      return sigs.length > 0
    },
    async lamports(owner) {
      return BigInt(await timed(conn.getBalance(new PublicKey(owner)), 'balance'))
    },
    async holding(owner, mint) {
      const res = await timed(
        conn.getParsedTokenAccountsByOwner(new PublicKey(owner), { mint: new PublicKey(mint) }),
        'token accounts',
      )
      let best: Holding | null = null
      for (const { pubkey, account } of res.value) {
        const info = (account.data as { parsed?: { info?: Record<string, unknown> } }).parsed?.info
        const amt = info?.tokenAmount as { amount?: string; decimals?: number } | undefined
        if (!amt?.amount || typeof amt.decimals !== 'number') continue
        const h: Holding = {
          account: pubkey.toBase58(),
          amount: BigInt(amt.amount),
          decimals: amt.decimals,
          frozen: info?.state === 'frozen',
        }
        if (!best || h.amount > best.amount) best = h
      }
      return best
    },
    async holdings(owner) {
      const best = new Map<string, Holding & { mint: string }>()
      for (const programId of [TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID]) {
        const res = await timed(
          conn.getParsedTokenAccountsByOwner(new PublicKey(owner), { programId }),
          'token accounts',
        )
        for (const { pubkey, account } of res.value) {
          const info = (account.data as { parsed?: { info?: Record<string, unknown> } }).parsed?.info
          const amt = info?.tokenAmount as { amount?: string; decimals?: number } | undefined
          const mint = info?.mint
          if (typeof mint !== 'string' || !amt?.amount || typeof amt.decimals !== 'number') continue
          const h = {
            mint,
            account: pubkey.toBase58(),
            amount: BigInt(amt.amount),
            decimals: amt.decimals,
            frozen: info?.state === 'frozen',
          }
          const prev = best.get(mint)
          if (!prev || h.amount > prev.amount) best.set(mint, h)
        }
      }
      return [...best.values()]
    },
    async accountExists(address) {
      return (await timed(conn.getAccountInfo(new PublicKey(address)), 'account')) !== null
    },
    async tokenAccountRent() {
      // Rent changes rarely; one read per server instance per hour is enough.
      if (rentCache && Date.now() - rentCache.at < 3_600_000) return rentCache.lamports
      const lamports = BigInt(
        await timed(conn.getMinimumBalanceForRentExemption(TOKEN_ACCOUNT_BYTES), 'rent'),
      )
      rentCache = { lamports, at: Date.now() }
      return lamports
    },
    async lookupTables(addresses) {
      const out: AddressLookupTableAccount[] = []
      for (const a of addresses) {
        const r = await timed(conn.getAddressLookupTable(new PublicKey(a)), 'lookup table')
        if (!r.value) throw new Error(`lookup table ${a} not found`)
        out.push(r.value)
      }
      return out
    },
    async latestBlockhash() {
      return (await timed(conn.getLatestBlockhash('confirmed'), 'blockhash')).blockhash
    },
    async simulate(tx: VersionedTransaction) {
      const r = await timed(
        conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true }),
        'simulation',
      )
      return { err: r.value.err, logs: r.value.logs ?? [] }
    },
  }
}

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'
const WSOL_MINT = 'So11111111111111111111111111111111111111112'

type Balances =
  | { mint: string; owner?: string; uiTokenAmount: { amount: string; decimals?: number } }[]
  | null
  | undefined

/** Sum of an owner's balances of a mint in one pre/post token balance list. */
export function ownerTotal(list: Balances, owner: string, mint: string): bigint {
  let total = 0n
  for (const b of list ?? [])
    if (b.owner === owner && b.mint === mint) total += BigInt(b.uiTokenAmount.amount)
  return total
}

/** The parts of a confirmed transaction's meta the status check reads. */
export type SaleMeta = {
  err: unknown | null
  fee: number
  preBalances: number[]
  postBalances: number[]
  preTokenBalances?: Balances
  postTokenBalances?: Balances
  logMessages?: string[] | null
}

/**
 * What left the customer's wallet in a payment. A token payment is the drop in that token. A SOL
 * payment is the drop in lamports, less the network fee and the rent of every account the payment
 * opened (an account that held no lamports before and holds some after), so the figure is what the
 * swap itself took. The rent is read from the transaction, not assumed: it changes with the network.
 */
export function spentBy(meta: SaleMeta, payer: string): Paid | null {
  const mints = new Set(
    [...(meta.preTokenBalances ?? []), ...(meta.postTokenBalances ?? [])]
      .filter((b) => b.owner === payer)
      .map((b) => b.mint),
  )
  let best: Paid | null = null
  for (const mint of mints) {
    const drop =
      ownerTotal(meta.preTokenBalances, payer, mint) - ownerTotal(meta.postTokenBalances, payer, mint)
    if (drop <= 0n || (best && best.amount >= drop)) continue
    const entry = [...(meta.preTokenBalances ?? []), ...(meta.postTokenBalances ?? [])].find(
      (b) => b.owner === payer && b.mint === mint,
    )
    best = { mint, amount: drop, decimals: entry?.uiTokenAmount.decimals ?? 0 }
  }
  if (best) return best
  const pre = meta.preBalances[0]
  const post = meta.postBalances[0]
  if (pre === undefined || post === undefined) return null
  let rent = 0n
  for (let i = 1; i < meta.preBalances.length; i++)
    if (meta.preBalances[i] === 0 && (meta.postBalances[i] ?? 0) > 0)
      rent += BigInt(meta.postBalances[i] ?? 0)
  const lamports = BigInt(pre) - BigInt(post) - BigInt(meta.fee) - rent
  return lamports > 0n ? { mint: WSOL_MINT, amount: lamports, decimals: 9 } : null
}

/**
 * Coingecko's verdict, as the payment's memo recorded it: the route's premium over the market in
 * basis points, or null for a direct USDC payment or a transaction without a Quits memo.
 */
export function memoPremium(logs: string[] | null | undefined): number | null {
  for (const line of logs ?? []) {
    // The Memo program logs "Memo (len N)" and then the text on a line of its own; older runtimes
    // logged both on one line, quoted. Read either.
    const m = /(?:^Program log: |: ")Quits \d+NGN \S+ fair (-?\d+)bps"?$/.exec(line)
    if (m) return Number(m[1])
  }
  return null
}

/** Mainnet reads for the status check, at `confirmed` commitment. */
export function statusChain(env = process.env): Pick<StatusDeps, 'signatures' | 'usdcDelta'> {
  const conn = new Connection(env.SOLANA_RPC_URL || PUBLIC_RPC, 'confirmed')
  return {
    async signatures(reference) {
      const sigs = await timed(
        conn.getSignaturesForAddress(new PublicKey(reference), { limit: 10 }, 'confirmed'),
        'reference lookup',
      )
      return sigs.map((s) => ({ signature: s.signature, err: s.err, blockTime: s.blockTime ?? null }))
    },
    async usdcDelta(signature, owner) {
      const tx = await timed(
        conn.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }),
        'transaction',
      )
      if (!tx?.meta) return null
      const meta = tx.meta as SaleMeta
      const payer = tx.transaction.message.staticAccountKeys[0]?.toBase58() ?? ''
      return {
        delta:
          ownerTotal(meta.postTokenBalances, owner, USDC_MINT) -
          ownerTotal(meta.preTokenBalances, owner, USDC_MINT),
        payer,
        blockTime: tx.blockTime ?? null,
        err: meta.err,
        paid: spentBy(meta, payer),
        premiumBps: memoPremium(meta.logMessages),
      }
    },
  }
}

/** Mainnet reads for the shop's sales list, at `confirmed` commitment. */
export function salesChain(env = process.env): SalesDeps {
  const conn = new Connection(env.SOLANA_RPC_URL || PUBLIC_RPC, 'confirmed')
  return {
    async signatures(merchant, limit, before) {
      const ata = getAssociatedTokenAddressSync(new PublicKey(USDC_MINT), new PublicKey(merchant), true)
      const sigs = await timed(
        conn.getSignaturesForAddress(ata, before ? { limit, before } : { limit }, 'confirmed'),
        'sales lookup',
      )
      return sigs.map((s) => ({ signature: s.signature, err: s.err }))
    },
    async transactions(signatures) {
      const txs = await timed(
        conn.getTransactions(signatures, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }),
        'transactions',
      )
      return txs.map((tx, i): ShopTx | null =>
        tx?.meta
          ? {
              signature: signatures[i] ?? '',
              blockTime: tx.blockTime ?? null,
              payer: tx.transaction.message.staticAccountKeys[0]?.toBase58() ?? '',
              meta: tx.meta as SaleMeta,
            }
          : null,
      )
    },
  }
}
