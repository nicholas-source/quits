import { getAssociatedTokenAddressSync } from '@solana/spl-token'
import { Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js'
import { describe, expect, it } from 'vitest'
import { FEE_RESERVE, USDC } from '../lib/build-payment.js'
import { shopAccount } from '../lib/shop-account.js'

const RENT = 1_488_440n // mainnet token account rent, read from the E-006 sale
const merchant = Keypair.generate().publicKey.toBase58()
const ata = getAssociatedTokenAddressSync(new PublicKey(USDC), new PublicKey(merchant), true).toBase58()

function chain(o: { exists?: boolean; lamports?: bigint; err?: unknown } = {}) {
  return {
    accountExists: async () => o.exists ?? false,
    lamports: async () => o.lamports ?? 10_000_000n,
    tokenAccountRent: async () => RENT,
    latestBlockhash: async () => Keypair.generate().publicKey.toBase58(),
    simulate: async () => ({ err: o.err ?? null, logs: [] }),
  }
}

describe('shopAccount', () => {
  it('says open when the shop already has its USDC account', async () => {
    expect(await shopAccount(merchant, chain({ exists: true }))).toEqual({ state: 'open', account: ata })
  })

  it('builds the merchant-paid create when it is missing', async () => {
    const r = await shopAccount(merchant, chain())
    expect(r).toMatchObject({ state: 'needed', account: ata, rentLamports: RENT.toString() })
    if (r.state !== 'needed') return
    const tx = VersionedTransaction.deserialize(Buffer.from(r.transaction, 'base64'))
    const keys = tx.message.staticAccountKeys.map((k) => k.toBase58())
    expect(keys[0]).toBe(merchant) // the shop pays, and is the only signer
    expect(tx.message.header.numRequiredSignatures).toBe(1)
    expect(keys).toContain(ata)
    expect(tx.message.compiledInstructions).toHaveLength(1)
  })

  it('says how much SOL is needed when the wallet cannot cover the rent and fee', async () => {
    const r = await shopAccount(merchant, chain({ lamports: RENT }))
    expect(r).toEqual({
      state: 'needs_sol',
      account: ata,
      rentLamports: RENT.toString(),
      needLamports: (RENT + FEE_RESERVE).toString(),
      lamports: RENT.toString(),
    })
  })

  it('refuses a create the simulation rejects', async () => {
    expect(await shopAccount(merchant, chain({ err: { InstructionError: [0, 'x'] } }))).toMatchObject({
      state: 'would_fail',
    })
  })
})
