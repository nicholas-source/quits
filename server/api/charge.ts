import { coingecko } from '../lib/coingecko.js'
import { createCharge } from '../lib/create-charge.js'
import { NGN_RATE_PATH, parseNgnRate } from '../lib/rate.js'

// POST /api/charge {merchant, naira}: prices the sale at the live Coingecko rate and returns the
// signed Solana Pay link for the QR. Nothing is stored; the link carries the charge.
export async function POST(request: Request) {
  let input: unknown
  try {
    input = await request.json()
  } catch {
    return Response.json({ error: 'bad_json' }, { status: 400, headers: { 'cache-control': 'no-store' } })
  }
  const result = await createCharge(input, {
    getRate: async () => parseNgnRate(await coingecko<unknown>(NGN_RATE_PATH)),
    now: () => Date.now(),
    origin: process.env.PUBLIC_ORIGIN ?? new URL(request.url).origin,
  })
  const status = 'status' in result ? result.status : 200
  return Response.json(result, { status, headers: { 'cache-control': 'no-store' } })
}
