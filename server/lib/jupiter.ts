// Jupiter Swap API (keyless lite host). Calls and fields verified in E-001 and docs/CONTEXT.md.
import { SLIPPAGE_BPS } from './fairness.js'

const BASE = 'https://lite-api.jup.ag/swap/v1'
const TIMEOUT_MS = 8000

export type JupQuote = {
  inputMint: string
  outputMint: string
  inAmount: string
  outAmount: string
  /** The most input the swap may take after slippage. */
  otherAmountThreshold: string
  swapMode: 'ExactOut'
  routePlan: { swapInfo: { label?: string } }[]
  [k: string]: unknown
}

export type JupIx = {
  programId: string
  accounts: { pubkey: string; isSigner: boolean; isWritable: boolean }[]
  data: string
}

export type JupInstructions = {
  computeBudgetInstructions: JupIx[]
  setupInstructions: JupIx[]
  swapInstruction: JupIx
  cleanupInstruction?: JupIx | null
  addressLookupTableAddresses: string[]
}

export class JupiterError extends Error {
  constructor(
    readonly code: 'no_route' | 'jupiter_unavailable',
    detail: string,
  ) {
    super(detail)
  }
}

/** ExactOut: the output (the shop's USDC) is exact; the input is what the route costs. */
export async function quoteExactOut(
  inputMint: string,
  outputMint: string,
  amount: bigint,
  maxAccounts: number,
): Promise<JupQuote> {
  const url =
    `${BASE}/quote?inputMint=${inputMint}&outputMint=${outputMint}&amount=${amount}` +
    `&swapMode=ExactOut&slippageBps=${SLIPPAGE_BPS}&maxAccounts=${maxAccounts}`
  let res: Response
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (e) {
    throw new JupiterError('jupiter_unavailable', String(e))
  }
  const body = (await res.json().catch(() => null)) as
    | (JupQuote & { error?: string; errorCode?: string })
    | null
  if (!res.ok || !body || body.error) {
    const detail = body?.error ?? `HTTP ${res.status}`
    throw new JupiterError(res.status >= 500 || !body ? 'jupiter_unavailable' : 'no_route', detail)
  }
  if (body.swapMode !== 'ExactOut' || body.outAmount !== amount.toString() || !/^\d+$/.test(body.inAmount)) {
    throw new JupiterError('no_route', 'quote does not deliver the exact amount')
  }
  return body
}

export async function swapInstructions(
  quote: JupQuote,
  user: string,
  destinationTokenAccount: string,
): Promise<JupInstructions> {
  let res: Response
  try {
    res = await fetch(`${BASE}/swap-instructions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        quoteResponse: quote,
        userPublicKey: user,
        destinationTokenAccount,
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (e) {
    throw new JupiterError('jupiter_unavailable', String(e))
  }
  const body = (await res.json().catch(() => null)) as (JupInstructions & { error?: string }) | null
  if (!res.ok || !body || body.error || !body.swapInstruction) {
    throw new JupiterError(
      res.status >= 500 ? 'jupiter_unavailable' : 'no_route',
      body?.error ?? `HTTP ${res.status}`,
    )
  }
  return body
}
