import {
  type AddressLookupTableAccount,
  Connection,
  PublicKey,
  type VersionedTransaction,
} from '@solana/web3.js'
import type { Chain, Holding } from './build-payment.js'
import type { StatusDeps } from './status.js'

const PUBLIC_RPC = 'https://api.mainnet-beta.solana.com'
const TIMEOUT_MS = 8000

function timed<T>(p: Promise<T>, what: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`${what} timed out after ${TIMEOUT_MS / 1000}s`)), TIMEOUT_MS),
    ),
  ])
}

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
    async accountExists(address) {
      return (await timed(conn.getAccountInfo(new PublicKey(address)), 'account')) !== null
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

type Balances = { mint: string; owner?: string; uiTokenAmount: { amount: string } }[] | null | undefined

/** Sum of an owner's balances of a mint in one pre/post token balance list. */
export function ownerTotal(list: Balances, owner: string, mint: string): bigint {
  let total = 0n
  for (const b of list ?? [])
    if (b.owner === owner && b.mint === mint) total += BigInt(b.uiTokenAmount.amount)
  return total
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
      const delta =
        ownerTotal(tx.meta.postTokenBalances, owner, USDC_MINT) -
        ownerTotal(tx.meta.preTokenBalances, owner, USDC_MINT)
      return {
        delta,
        payer: tx.transaction.message.staticAccountKeys[0]?.toBase58() ?? '',
        blockTime: tx.blockTime ?? null,
        err: tx.meta.err,
      }
    },
  }
}
