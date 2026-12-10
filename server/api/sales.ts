import { salesChain } from '../lib/chain.js'
import { parseAddress } from '../lib/charge.js'
import { shopSales } from '../lib/sales.js'

// GET /api/sales?merchant=<address>[&before=<signature>]: the shop's sales, newest first, read
// from its USDC account on every call. Nothing is cached or stored.

const headers = { 'cache-control': 'no-store', 'access-control-allow-origin': '*' }

export async function GET(request: Request) {
  const url = new URL(request.url)
  const merchant = parseAddress(url.searchParams.get('merchant'))
  if (!merchant) return Response.json({ error: 'bad_merchant' }, { status: 400, headers })
  const before = url.searchParams.get('before') ?? undefined
  if (before !== undefined && !/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(before))
    return Response.json({ error: 'bad_cursor' }, { status: 400, headers })
  try {
    return Response.json(await shopSales(merchant, salesChain(), before), { headers })
  } catch (e) {
    return Response.json({ error: 'rpc_unavailable', message: String(e) }, { status: 502, headers })
  }
}
