import { coingecko } from '../lib/coingecko.js'
import { NGN_RATE_PATH, parseNgnRate } from '../lib/rate.js'

// GET /api/rate: the live USDC/NGN rate from Coingecko. On failure it answers 502 with the reason;
// it never serves a remembered or default rate.
export async function GET() {
  try {
    const rate = parseNgnRate(await coingecko<unknown>(NGN_RATE_PATH))
    return Response.json(rate, { headers: { 'cache-control': 'public, s-maxage=15' } })
  } catch (error) {
    return Response.json(
      { error: 'rate_unavailable', detail: String(error), fetchedAt: new Date().toISOString() },
      { status: 502, headers: { 'cache-control': 'no-store' } },
    )
  }
}
