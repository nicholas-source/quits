import { coingecko, coingeckoPlan } from '../lib/coingecko.js'

// Health: proves the deployed server can reach Coingecko, and says which plan it is using.
export async function GET() {
  const started = Date.now()
  try {
    const ping = await coingecko<{ gecko_says?: string }>('/ping')
    return Response.json({
      ok: true,
      coingecko: { plan: coingeckoPlan(), says: ping.gecko_says ?? null, ms: Date.now() - started },
      checkedAt: new Date().toISOString(),
    })
  } catch (error) {
    return Response.json(
      {
        ok: false,
        coingecko: { plan: coingeckoPlan(), error: String(error) },
        checkedAt: new Date().toISOString(),
      },
      { status: 502 },
    )
  }
}
