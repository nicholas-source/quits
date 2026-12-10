import { type Deps, payWith, payWithAny } from '../lib/build-payment.js'
import { mainnetChain } from '../lib/chain.js'
import { ChargeError, decodeCharge, parseAddress } from '../lib/charge.js'
import { quoteExactOut, swapInstructions } from '../lib/jupiter.js'
import { marketPrice } from '../lib/market.js'

// Solana Pay transaction request for one charge: /pay/<token> (rewritten to /api/pay?token=).
// GET names the request; POST {account, mint?} returns the transaction for that customer to sign.
// The Quits checkout sends the token the customer chose as `mint`; any other wallet sends only
// `account`, and the server picks a token the customer holds.

const headers = { 'cache-control': 'no-store', 'access-control-allow-origin': '*' }

function tokenOf(request: Request): string {
  const url = new URL(request.url)
  return url.searchParams.get('token') ?? url.pathname.split('/').pop() ?? ''
}

function chargeFrom(request: Request) {
  try {
    return { charge: decodeCharge(tokenOf(request)) }
  } catch (e) {
    const code = e instanceof ChargeError ? e.code : 'malformed'
    const message =
      code === 'expired'
        ? 'This price has expired. Ask the shop for a new code.'
        : code === 'forged'
          ? 'This payment code has been altered.'
          : 'This is not a Quits payment code.'
    return {
      failure: Response.json({ error: code, message }, { status: code === 'expired' ? 410 : 400, headers }),
    }
  }
}

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      ...headers,
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type',
    },
  })
}

export function GET(request: Request) {
  const { charge, failure } = chargeFrom(request)
  if (failure) return failure
  const origin = process.env.PUBLIC_ORIGIN ?? new URL(request.url).origin
  // The wallet shows the label as who is asking: the shop's own name, else Quits.
  const label = charge.shop ? `${charge.shop} · Quits` : 'Quits'
  return Response.json({ label, icon: `${origin}/quits-icon.png` }, { headers })
}

const STATUS: Record<string, number> = {
  already_paid: 409,
  coingecko_unavailable: 502,
  jupiter_unavailable: 502,
  rpc_unavailable: 502,
}

export async function POST(request: Request) {
  const { charge, failure } = chargeFrom(request)
  if (failure) return failure
  const body = (await request.json().catch(() => null)) as { account?: unknown; mint?: unknown } | null
  const account = parseAddress(body?.account)
  if (!account)
    return Response.json(
      { error: 'bad_account', message: 'No valid wallet address was sent.' },
      { status: 400, headers },
    )
  // A shop paying its own charge would show a sale that no customer made.
  if (account === charge.merchant)
    return Response.json(
      { error: 'own_shop', message: 'This is the shop’s own wallet. The customer pays from theirs.' },
      { status: 400, headers },
    )
  const mint = body?.mint === undefined ? null : parseAddress(body.mint)
  if (body?.mint !== undefined && !mint) {
    return Response.json(
      { error: 'bad_mint', message: 'That token address is not valid.' },
      { status: 400, headers },
    )
  }

  const deps: Deps = {
    chain: mainnetChain(),
    quote: quoteExactOut,
    instructions: swapInstructions,
    price: marketPrice,
    now: Date.now,
  }
  const r = mint ? await payWith(charge, account, mint, deps) : await payWithAny(charge, account, deps)
  if (!r.ok)
    return Response.json({ error: r.error, message: r.message }, { status: STATUS[r.error] ?? 422, headers })
  return Response.json(
    {
      transaction: r.transaction,
      message: r.message,
      mint: r.mint,
      inAmount: r.inAmount,
      maxIn: r.maxIn,
      premiumBps: r.premiumBps,
    },
    { headers },
  )
}
