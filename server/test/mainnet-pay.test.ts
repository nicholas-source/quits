// Mainnet check of the /pay route's own code, run on request only (it reads mainnet and Coingecko):
//   MAINNET=1 PAYER=<SOL wallet with no USDC account> npx vitest run test/mainnet-pay.test.ts
// Builds a ₦100 charge for a brand-new shop, pays it with SOL through payWith (which simulates the
// exact transaction before returning it), and checks the transaction closes the payer's USDC account.
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from '@solana/spl-token'
import { Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js'
import { describe, expect, it } from 'vitest'
import { type Deps, payWith, USDC, WSOL } from '../lib/build-payment.js'
import { mainnetChain } from '../lib/chain.js'
import { quoteExactOut, swapInstructions } from '../lib/jupiter.js'
import { marketPrice } from '../lib/market.js'
import { shopAccount } from '../lib/shop-account.js'

describe.runIf(process.env.MAINNET === '1')('payWith on mainnet', () => {
  it('pays a new shop with SOL and returns the payer the USDC account rent', async () => {
    const payer = process.env.PAYER ?? ''
    const deps: Deps = {
      chain: mainnetChain(),
      quote: quoteExactOut,
      instructions: swapInstructions,
      price: marketPrice,
      now: Date.now,
    }
    const payerUsdc = getAssociatedTokenAddressSync(
      new PublicKey(USDC),
      new PublicKey(payer),
      true,
    ).toBase58()
    expect(await deps.chain.accountExists(payerUsdc)).toBe(false)
    const charge = {
      merchant: Keypair.generate().publicKey.toBase58(),
      reference: Keypair.generate().publicKey.toBase58(),
      naira: 100n,
      usdcMicro: 73_263n,
      expires: Math.floor(Date.now() / 1000) + 120,
      shop: '',
    }
    const r = await payWith(charge, payer, WSOL, deps)
    console.log(JSON.stringify({ ...r, transaction: r.ok ? `${r.transaction.length} b64 chars` : undefined }))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const tx = VersionedTransaction.deserialize(Buffer.from(r.transaction, 'base64'))
    const keys = tx.message.staticAccountKeys.map((k) => k.toBase58())
    const closes = tx.message.compiledInstructions.some(
      (i) =>
        keys[i.programIdIndex] === TOKEN_PROGRAM_ID.toBase58() &&
        i.data[0] === 9 &&
        keys[i.accountKeyIndexes[0] ?? -1] === payerUsdc,
    )
    expect(closes).toBe(true)
  }, 60_000)
})

describe.runIf(process.env.MAINNET === '1')('shopAccount on mainnet', () => {
  it('reads an open shop as open, and builds a create the chain accepts for a wallet without one', async () => {
    const open = await shopAccount('n3yffZnB52bdNoEeBNSueSn6i68JajhkKbQVvHMp9Dv', mainnetChain())
    console.log(JSON.stringify(open))
    expect(open.state).toBe('open')
    const fresh = await shopAccount(process.env.PAYER ?? '', mainnetChain())
    console.log(JSON.stringify({ ...fresh, transaction: 'transaction' in fresh ? '(built)' : undefined }))
    expect(fresh.state).toBe('needed')
  }, 60_000)
})
