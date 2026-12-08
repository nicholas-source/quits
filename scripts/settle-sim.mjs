// Mainnet simulation (no signatures, no funds): customer pays with TOKEN, merchant receives exactly N USDC.
import { Connection, PublicKey, Keypair, TransactionInstruction, TransactionMessage, VersionedTransaction, SystemProgram } from '@solana/web3.js';
import { getAssociatedTokenAddressSync, createAssociatedTokenAccountIdempotentInstruction, TOKEN_PROGRAM_ID } from '@solana/spl-token';

const RPC = 'https://api.mainnet-beta.solana.com';
const USDC = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v');
const MEMO = new PublicKey('Memo4c2pN8afCj432Lb7RMVKi9PbQnnW7ewFFaV3oAH');
const [,, symbol = 'WIF', mintStr = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', usdcOut = '5000000'] = process.argv;
const MINT = new PublicKey(mintStr);
const conn = new Connection(RPC, 'confirmed');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// 1. Find a real holder of the token whose owner is a plain wallet (can pay fees).
let payer = process.env.PAYER ? new PublicKey(process.env.PAYER) : null;
const largest = payer ? { value: [] } : await conn.getTokenLargestAccounts(MINT);
for (const a of largest.value.slice(0, 20)) {
  const info = await conn.getParsedAccountInfo(a.address); await sleep(150);
  const owner = new PublicKey(info.value.data.parsed.info.owner);
  const oi = await conn.getAccountInfo(owner); await sleep(150);
  if (oi && oi.owner.equals(SystemProgram.programId) && oi.lamports > 0.02e9) { payer = owner; break; }
}
if (!payer) throw new Error('no wallet-owned holder found');
const merchant = Keypair.generate().publicKey;            // brand-new merchant, no USDC account yet
const merchantAta = getAssociatedTokenAddressSync(USDC, merchant);
const reference = Keypair.generate().publicKey;           // Solana Pay reference key

// 2. Jupiter ExactOut quote + instructions, delivered straight to the merchant's USDC account.
const q = await (await fetch(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${MINT}&outputMint=${USDC}&amount=${usdcOut}&swapMode=ExactOut&slippageBps=100${process.env.EXCLUDE ? "&excludeDexes=" + encodeURIComponent(process.env.EXCLUDE) : ""}`)).json();
if (q.error) throw new Error(q.error);
const si = await (await fetch('https://lite-api.jup.ag/swap/v1/swap-instructions', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ quoteResponse: q, userPublicKey: payer.toBase58(), destinationTokenAccount: merchantAta.toBase58(), wrapAndUnwrapSol: true, dynamicComputeUnitLimit: true }),
})).json();
if (si.error) throw new Error(JSON.stringify(si));
const ix = (i) => new TransactionInstruction({ programId: new PublicKey(i.programId), keys: i.accounts.map(k => ({ pubkey: new PublicKey(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })), data: Buffer.from(i.data, 'base64') });
const memo = new TransactionInstruction({ programId: MEMO, keys: [{ pubkey: payer, isSigner: true, isWritable: false }], data: Buffer.from(`pos:sale:7500NGN:${symbol}`) });
const ixs = [
  ...si.computeBudgetInstructions.map(ix),
  (() => { const c = createAssociatedTokenAccountIdempotentInstruction(payer, merchantAta, merchant, USDC); c.keys.push({ pubkey: reference, isSigner: false, isWritable: false }); return c; })(),
  ...si.setupInstructions.map(ix),
  ix(si.swapInstruction),
  ...(si.cleanupInstruction ? [ix(si.cleanupInstruction)] : []),
  memo,
];
const alts = (await Promise.all(si.addressLookupTableAddresses.map(a => conn.getAddressLookupTable(new PublicKey(a))))).map(r => r.value);
const { blockhash } = await conn.getLatestBlockhash();
const msg = new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(alts);
const tx = new VersionedTransaction(msg);
const size = tx.serialize().length;

// 3. Simulate and read the merchant's USDC balance after the transaction.
const sim = await conn.simulateTransaction(tx, { sigVerify: false, replaceRecentBlockhash: true, accounts: { addresses: [merchantAta.toBase58()], encoding: 'base64' } });
const acct = sim.value.accounts?.[0];
const amount = acct ? Buffer.from(acct.data[0], 'base64').readBigUInt64LE(64) : null;
console.log(JSON.stringify({
  token: symbol, payer: payer.toBase58(), merchant: merchant.toBase58(),
  quoteIn: q.inAmount, route: q.routePlan.map(r => r.swapInfo.label), txBytes: size, maxTxBytes: 1232,
  simError: sim.value.err, unitsConsumed: sim.value.unitsConsumed,
  merchantUsdcAfter: amount === null ? null : Number(amount) / 1e6,
  logsTail: sim.value.err ? sim.value.logs.filter(l=>/rror|frozen/.test(l)) : undefined,
}, null, 2));
