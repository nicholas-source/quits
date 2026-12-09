import { mainnetChain } from '../lib/chain.js'
import { parseAddress } from '../lib/charge.js'
import { shopAccount } from '../lib/shop-account.js'

// GET /api/shop-account?merchant=<address>: is the shop's USDC account open? When it isn't, the
// answer carries the transaction the merchant signs to open it, built and simulated on mainnet.

const headers = { 'cache-control': 'no-store', 'access-control-allow-origin': '*' }

export async function GET(request: Request) {
  const merchant = parseAddress(new URL(request.url).searchParams.get('merchant'))
  if (!merchant) return Response.json({ error: 'bad_merchant' }, { status: 400, headers })
  try {
    return Response.json(await shopAccount(merchant, mainnetChain()), { headers })
  } catch (e) {
    return Response.json({ error: 'rpc_unavailable', message: String(e) }, { status: 502, headers })
  }
}
