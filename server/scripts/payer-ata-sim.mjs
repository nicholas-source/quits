// Mainnet simulation (no signatures, no funds moved). Does a payment still deliver the exact USDC
// when Jupiter's setup is not allowed to open token accounts the swap never touches?
//
// For each input token: find a real wallet that holds it and has NO USDC account of its own, get
// one ExactOut quote and one set of swap instructions with destinationTokenAccount = a brand-new
// shop's USDC account, then simulate the same transaction twice: with Jupiter's setup as given,
// and with the unreferenced account creations removed. Reports, for each: error, the shop's USDC
// after, the payer's lamport change, and whether the payer's own USDC account exists after.
//
// Run from server/: node scripts/payer-ata-sim.mjs [usdcMicro]
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  TransactionInstruction,
  TransactionMessage,
  VersionedTransaction,
} from '@solana/web3.js'
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountIdempotentInstruction,
  createCloseAccountInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token'

const RPC = process.env.RPC_URL || 'https://api.mainnet-beta.solana.com'
const USDC = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')
const WSOL = 'So11111111111111111111111111111111111111112'
const TOKENS = {
  SOL: WSOL,
  WIF: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm',
  BONK: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263',
  JUP: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
}
const usdcOut = process.argv[2] || '73263'
const conn = new Connection(RPC, 'confirmed')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** A wallet-owned holder of `mint` with enough SOL for fees and no USDC account of its own. */
// The public RPC refuses getTokenLargestAccounts, so candidates are the fee payers of the mint's
// recent transactions: real wallets that just traded the token.
async function findPayer(mint) {
  const sigs = await conn.getSignaturesForAddress(new PublicKey(mint === WSOL ? TOKENS.WIF : mint), { limit: Number(process.env.SIGNERS || 25) })
  const seen = new Set()
  for (const s of sigs) {
    if (s.err) continue
    await sleep(300)
    // Raw call: web3.js 1.99 can't decode version-1 transactions, and only the fee payer is needed.
    const r = await (
      await fetch(RPC, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'getTransaction',
          params: [s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1 }],
        }),
      })
    ).json()
    const first = r.result?.transaction?.message?.accountKeys?.[0]
    const owner = first ? new PublicKey(typeof first === 'string' ? first : first.pubkey) : null
    if (!owner || seen.has(owner.toBase58())) continue
    seen.add(owner.toBase58())
    await sleep(300)
    const oi = await conn.getAccountInfo(owner)
    if (!oi || !oi.owner.equals(SystemProgram.programId) || oi.lamports < 0.05e9) continue
    await sleep(300)
    if (await conn.getAccountInfo(getAssociatedTokenAddressSync(USDC, owner, true))) continue
    if (mint !== WSOL) {
      await sleep(300)
      const held = await conn.getParsedTokenAccountsByOwner(owner, { mint: new PublicKey(mint) })
      const amount = held.value.reduce((n, a) => n + BigInt(a.account.data.parsed.info.tokenAmount.amount), 0n)
      if (amount === 0n) continue
    }
    return owner
  }
  return null
}

const toIx = (i) =>
  new TransactionInstruction({
    programId: new PublicKey(i.programId),
    keys: i.accounts.map((k) => ({ pubkey: new PublicKey(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })),
    data: Buffer.from(i.data, 'base64'),
  })

/** The rule under test: drop an associated-token-account creation whose new account no later swap
 * or cleanup instruction references. */
function trimSetup(si) {
  const used = new Set(
    [si.swapInstruction, si.cleanupInstruction].filter(Boolean).flatMap((i) => i.accounts.map((k) => k.pubkey)),
  )
  const kept = []
  const dropped = []
  for (const i of si.setupInstructions) {
    const creates = i.programId === ASSOCIATED_TOKEN_PROGRAM_ID.toBase58()
    const account = i.accounts[1]?.pubkey
    if (creates && account && !used.has(account)) dropped.push(account)
    else kept.push(i)
  }
  return { kept, dropped }
}

async function simulate(payer, merchantAta, merchant, si, setup, alts, closePayerUsdc = false) {
  const ixs = [
    ...si.computeBudgetInstructions.map(toIx),
    createAssociatedTokenAccountIdempotentInstruction(payer, merchantAta, merchant, USDC),
    ...setup.map(toIx),
    toIx(si.swapInstruction),
    ...(si.cleanupInstruction ? [toIx(si.cleanupInstruction)] : []),
    ...(closePayerUsdc
      ? [createCloseAccountInstruction(getAssociatedTokenAddressSync(USDC, payer, true), payer, payer)]
      : []),
  ]
  const { blockhash } = await conn.getLatestBlockhash()
  const tx = new VersionedTransaction(
    new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(alts),
  )
  const payerUsdc = getAssociatedTokenAddressSync(USDC, payer, true)
  const before = await conn.getBalance(payer)
  const sim = await conn.simulateTransaction(tx, {
    sigVerify: false,
    replaceRecentBlockhash: true,
    accounts: { addresses: [merchantAta.toBase58(), payer.toBase58(), payerUsdc.toBase58()], encoding: 'base64' },
  })
  const [shop, payerAfter, payerUsdcAfter] = sim.value.accounts ?? []
  return {
    err: sim.value.err,
    bytes: tx.serialize().length,
    shopUsdcMicro: shop ? Buffer.from(shop.data[0], 'base64').readBigUInt64LE(64).toString() : null,
    payerLamportChange: payerAfter ? payerAfter.lamports - before : null,
    payerUsdcAccountAfter: payerUsdcAfter ? `exists, ${payerUsdcAfter.lamports} lamports` : 'none',
    errLogs: sim.value.err ? sim.value.logs?.filter((l) => /rror|failed/i.test(l)).slice(0, 4) : undefined,
  }
}

for (const [symbol, mint] of Object.entries(TOKENS)) {
  try {
    const payer = await findPayer(mint)
    if (!payer) {
      console.log(JSON.stringify({ token: symbol, skipped: 'no recent signer holds it without a USDC account' }))
      continue
    }
    const merchant = Keypair.generate().publicKey
    const merchantAta = getAssociatedTokenAddressSync(USDC, merchant)
    const q = await (
      await fetch(
        `https://lite-api.jup.ag/swap/v1/quote?inputMint=${mint}&outputMint=${USDC}&amount=${usdcOut}&swapMode=ExactOut&slippageBps=100`,
      )
    ).json()
    if (q.error) throw new Error(q.error)
    const si = await (
      await fetch('https://lite-api.jup.ag/swap/v1/swap-instructions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          quoteResponse: q,
          userPublicKey: payer.toBase58(),
          destinationTokenAccount: merchantAta.toBase58(),
          wrapAndUnwrapSol: true,
          dynamicComputeUnitLimit: true,
          ...(process.env.SHARED === 'false' ? { useSharedAccounts: false } : {}),
        }),
      })
    ).json()
    if (si.error) throw new Error(JSON.stringify(si))
    const alts = (
      await Promise.all(si.addressLookupTableAddresses.map((a) => conn.getAddressLookupTable(new PublicKey(a))))
    ).map((r) => r.value)
    const { kept, dropped } = trimSetup(si)
    const asGiven = await simulate(payer, merchantAta, merchant, si, si.setupInstructions, alts)
    await sleep(500)
    const trimmed = await simulate(payer, merchantAta, merchant, si, kept, alts)
    await sleep(500)
    // Forced: also drop the creation of the payer's own USDC account, even when the swap lists it.
    const payerUsdc = getAssociatedTokenAddressSync(USDC, payer, true).toBase58()
    const forcedSetup = si.setupInstructions.filter(
      (i) => !(i.programId === ASSOCIATED_TOKEN_PROGRAM_ID.toBase58() && i.accounts[1]?.pubkey === payerUsdc),
    )
    const forced = await simulate(payer, merchantAta, merchant, si, forcedSetup, alts)
    await sleep(500)
    // Closed: Jupiter's setup as given, then the payer's (now empty) USDC account closed back to them.
    const closed = await simulate(payer, merchantAta, merchant, si, si.setupInstructions, alts, true)
    const swapIndex = si.swapInstruction.accounts.findIndex((k) => k.pubkey === payerUsdc)
    console.log(
      JSON.stringify({
        token: symbol,
        payer: payer.toBase58(),
        usdcOut,
        quoteIn: q.inAmount,
        route: q.routePlan.map((r) => r.swapInfo.label),
        setupCount: si.setupInstructions.length,
        droppedAccounts: dropped,
        payerUsdcAta: getAssociatedTokenAddressSync(USDC, payer, true).toBase58(),
        setup: si.setupInstructions.map((i) => `${i.programId.slice(0, 6)}:${i.accounts[1]?.pubkey.slice(0, 6)}`),
        payerUsdcInSwapAt: swapIndex,
        swapAccounts: si.swapInstruction.accounts.length,
        asGiven,
        trimmed,
        forced,
        closed,
      }),
    )
  } catch (e) {
    console.log(JSON.stringify({ token: symbol, error: String(e) }))
  }
  await sleep(1000)
}
