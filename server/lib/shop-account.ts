// The shop's USDC account, opened once by the shop itself, so no customer ever pays its rent.
// Answers whether it is open; when it isn't, builds and simulates the one-instruction transaction
// the merchant signs to open it (an idempotent create, so a second send is harmless).

import {
  createAssociatedTokenAccountIdempotentInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token'
import { PublicKey, TransactionMessage, VersionedTransaction } from '@solana/web3.js'
import { type Chain, FEE_RESERVE, USDC } from './build-payment.js'

export type ShopAccount =
  | { state: 'open'; account: string }
  | { state: 'needed'; account: string; rentLamports: string; transaction: string }
  | { state: 'needs_sol'; account: string; rentLamports: string; needLamports: string; lamports: string }
  | { state: 'would_fail'; account: string; message: string }

type Reads = Pick<Chain, 'accountExists' | 'lamports' | 'tokenAccountRent' | 'latestBlockhash' | 'simulate'>

export async function shopAccount(merchant: string, chain: Reads): Promise<ShopAccount> {
  const owner = new PublicKey(merchant)
  const usdc = new PublicKey(USDC)
  const account = getAssociatedTokenAddressSync(usdc, owner, true)
  const address = account.toBase58()
  if (await chain.accountExists(address)) return { state: 'open', account: address }

  const [rent, lamports] = await Promise.all([chain.tokenAccountRent(), chain.lamports(merchant)])
  const need = rent + FEE_RESERVE
  if (lamports < need) {
    return {
      state: 'needs_sol',
      account: address,
      rentLamports: rent.toString(),
      needLamports: need.toString(),
      lamports: lamports.toString(),
    }
  }

  const tx = new VersionedTransaction(
    new TransactionMessage({
      payerKey: owner,
      recentBlockhash: await chain.latestBlockhash(),
      instructions: [createAssociatedTokenAccountIdempotentInstruction(owner, account, owner, usdc)],
    }).compileToV0Message(),
  )
  const sim = await chain.simulate(tx)
  if (sim.err) return { state: 'would_fail', account: address, message: JSON.stringify(sim.err) }
  return {
    state: 'needed',
    account: address,
    rentLamports: rent.toString(),
    transaction: Buffer.from(tx.serialize()).toString('base64'),
  }
}
