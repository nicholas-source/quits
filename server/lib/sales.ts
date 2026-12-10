// The shop's past sales, read from the chain alone. A sale is a confirmed transaction that raised
// the shop's USDC balance and carries a Quits memo. Nothing is stored: every row has a
// transaction behind it, and the list is only as long as the chain says.

import { symbolOf } from './build-payment.js'
import { ownerTotal, type SaleMeta, spentBy } from './chain.js'

const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'

/** What the payment's memo recorded: the naira price and Coingecko's verdict on the route. */
export type QuitsMemo = { naira: bigint; premiumBps: number | null }

/**
 * The Quits memo in a transaction's logs: "Quits <naira>NGN <ref> usdc" for a direct USDC
 * payment, "Quits <naira>NGN <ref> fair <bps>bps" for a swap. Null when there is none.
 */
export function quitsMemo(logs: string[] | null | undefined): QuitsMemo | null {
  for (const line of logs ?? []) {
    // The Memo program logs the text on a line of its own; older runtimes quoted it after "Memo".
    const m = /(?:^Program log: |: ")Quits (\d+)NGN \S+ (?:usdc|fair (-?\d+)bps)"?$/.exec(line)
    if (m?.[1]) return { naira: BigInt(m[1]), premiumBps: m[2] === undefined ? null : Number(m[2]) }
  }
  return null
}

/** One confirmed transaction that touched the shop's USDC account. */
export type ShopTx = {
  signature: string
  blockTime: number | null
  /** The fee payer: the customer, for a Quits payment. */
  payer: string
  meta: SaleMeta
}

/** A sale as the receipt shows it. Amounts are integer strings in base units. */
export type Sale = {
  signature: string
  naira: string
  usdcMicro: string
  payer: string
  confirmedAt: string | null
  paid: { mint: string; symbol: string; amount: string; decimals: number } | null
  premiumBps: number | null
}

/** The sale in a transaction, or null when it is not one: failed, no memo, or no USDC to the shop. */
export function saleOf(tx: ShopTx, merchant: string): Sale | null {
  if (tx.meta.err !== null) return null
  const memo = quitsMemo(tx.meta.logMessages)
  if (!memo) return null
  const usdc =
    ownerTotal(tx.meta.postTokenBalances, merchant, USDC_MINT) -
    ownerTotal(tx.meta.preTokenBalances, merchant, USDC_MINT)
  if (usdc <= 0n) return null
  const paid = spentBy(tx.meta, tx.payer)
  return {
    signature: tx.signature,
    naira: memo.naira.toString(),
    usdcMicro: usdc.toString(),
    payer: tx.payer,
    confirmedAt: tx.blockTime === null ? null : new Date(tx.blockTime * 1000).toISOString(),
    paid: paid
      ? {
          mint: paid.mint,
          symbol: symbolOf(paid.mint),
          amount: paid.amount.toString(),
          decimals: paid.decimals,
        }
      : null,
    premiumBps: memo.premiumBps,
  }
}

export type SalesDeps = {
  /** Signatures on the shop's USDC account, newest first, `limit` at most, older than `before`. */
  signatures(
    merchant: string,
    limit: number,
    before?: string,
  ): Promise<{ signature: string; err: unknown | null }[]>
  /** The confirmed transactions, null where one can't be read yet. */
  transactions(signatures: string[]): Promise<(ShopTx | null)[]>
}

export const PAGE = 25

/**
 * One page of the shop's sales, newest first. `next` is the signature to pass as `before` for the
 * page after, or null at the end of the account's history.
 */
export async function shopSales(
  merchant: string,
  deps: SalesDeps,
  before?: string,
): Promise<{ sales: Sale[]; next: string | null }> {
  const sigs = await deps.signatures(merchant, PAGE, before)
  const ok = sigs.filter((s) => s.err === null).map((s) => s.signature)
  const txs = ok.length ? await deps.transactions(ok) : []
  const sales: Sale[] = []
  for (const tx of txs) {
    const sale = tx ? saleOf(tx, merchant) : null
    if (sale) sales.push(sale)
  }
  return { sales, next: sigs.length === PAGE ? (sigs[sigs.length - 1]?.signature ?? null) : null }
}
