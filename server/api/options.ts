import { mainnetChain } from '../lib/chain.js'
import { ChargeError, decodeCharge, parseAddress } from '../lib/charge.js'
import { quoteExactOut, swapInstructions } from '../lib/jupiter.js'
import { ledger } from '../lib/ledger.js'
import { marketPrice, marketPrices, tokenInfo } from '../lib/market.js'

// GET /options/<token>?account=<customer> (rewritten to /api/options?token=): the Quits checkout's
// token ledger. Every token the customer holds, priced for this charge, payable or refused with
// the reason. Nothing is signed or stored here; the chosen token is paid through /pay.

function rate4(naira: bigint, usdcMicro: bigint): string {
  const x = (naira * 10_000_000_000n) / usdcMicro
  return `${x / 10_000n}.${(x % 10_000n).toString().padStart(4, '0')}`
}

const headers = { 'cache-control': 'no-store', 'access-control-allow-origin': '*' }

export async function GET(request: Request) {
  const url = new URL(request.url)
  let charge: ReturnType<typeof decodeCharge>
  try {
    charge = decodeCharge(url.searchParams.get('token') ?? '')
  } catch (e) {
    const code = e instanceof ChargeError ? e.code : 'malformed'
    return Response.json({ error: code }, { status: code === 'expired' ? 410 : 400, headers })
  }
  const account = parseAddress(url.searchParams.get('account'))
  if (!account) return Response.json({ error: 'bad_account' }, { status: 400, headers })
  if (account === charge.merchant) return Response.json({ error: 'own_shop' }, { status: 400, headers })

  const r = await ledger(charge, account, {
    chain: mainnetChain(),
    quote: quoteExactOut,
    instructions: swapInstructions,
    price: marketPrice,
    prices: marketPrices,
    info: tokenInfo,
    now: Date.now,
  })
  if (!r.ok)
    return Response.json(
      { error: r.error, message: r.message },
      { status: r.error === 'already_paid' ? 409 : 502, headers },
    )
  return Response.json(
    {
      naira: charge.naira.toString(),
      usdcMicro: charge.usdcMicro.toString(),
      merchant: charge.merchant,
      // The charge's own rate (its naira over its USDC), to four places: Coingecko's rate, as priced.
      ngnPerUsdc: rate4(charge.naira, charge.usdcMicro),
      expiresAt: new Date(charge.expires * 1000).toISOString(),
      lines: r.lines,
    },
    { headers },
  )
}
