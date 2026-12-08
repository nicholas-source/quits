// Coingecko client. The key lives only here, in server env vars; it never reaches the app.
// Analyst (paid) keys use the pro host and the pro header; demo keys use the public host.
// With no key, only keyless endpoints work (onchain endpoints return 401).

const TIMEOUT_MS = 8000

type Plan = 'pro' | 'demo' | 'none'

export function coingeckoPlan(env = process.env): Plan {
  if (!env.COINGECKO_API_KEY) return 'none'
  return env.COINGECKO_API_PLAN === 'demo' ? 'demo' : 'pro'
}

export function coingeckoRequest(
  path: string,
  env = process.env,
): { url: string; headers: Record<string, string> } {
  const plan = coingeckoPlan(env)
  const base = plan === 'pro' ? 'https://pro-api.coingecko.com/api/v3' : 'https://api.coingecko.com/api/v3'
  const headers: Record<string, string> = { accept: 'application/json' }
  if (plan === 'pro') headers['x-cg-pro-api-key'] = env.COINGECKO_API_KEY as string
  if (plan === 'demo') headers['x-cg-demo-api-key'] = env.COINGECKO_API_KEY as string
  return { url: `${base}${path}`, headers }
}

export class CoingeckoError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
    message: string,
  ) {
    super(message)
  }
}

export async function coingecko<T>(path: string, env = process.env): Promise<T> {
  const { url, headers } = coingeckoRequest(path, env)
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) {
    const body = await res.text().catch(() => '')
    throw new CoingeckoError(res.status, path, `Coingecko ${res.status} on ${path}: ${body.slice(0, 200)}`)
  }
  return (await res.json()) as T
}
