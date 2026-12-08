import { statusChain } from '../lib/chain.js'
import { ChargeError, readCharge } from '../lib/charge.js'
import { chargeStatus } from '../lib/status.js'

// GET /status/<token> (rewritten to /api/status?token=): has this charge been paid in full?
// Read from the chain on every call; nothing is cached or stored.

const headers = { 'cache-control': 'no-store', 'access-control-allow-origin': '*' }

export async function GET(request: Request) {
  const url = new URL(request.url)
  const token = url.searchParams.get('token') ?? url.pathname.split('/').pop() ?? ''
  let charge: ReturnType<typeof readCharge>
  try {
    charge = readCharge(token)
  } catch (e) {
    const code = e instanceof ChargeError ? e.code : 'malformed'
    return Response.json({ error: code }, { status: 400, headers })
  }
  try {
    const status = await chargeStatus(charge, { ...statusChain(), now: Date.now })
    return Response.json(status, { headers })
  } catch (e) {
    return Response.json({ error: 'rpc_unavailable', message: String(e) }, { status: 502, headers })
  }
}
