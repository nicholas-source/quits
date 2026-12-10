import { formatNaira } from '@/utils/money'
import { QUITS_API } from '@/features/till/rate'

/** The ledger checks up to six routes and simulates each, so it gets longer than a plain call. */
export const LEDGER_TIMEOUT_MS = 20_000
export const PAY_TIMEOUT_MS = 20_000

const INT = /^\d+$/
const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/

export type LineVerdict =
  { ok: true; need: bigint; maxIn: bigint; premiumBps: number } | { ok: false; reason: string; message: string }

/** One token the customer holds, and whether it can pay this charge. Amounts stay integers. */
export type Line = {
  mint: string
  symbol: string
  name: string
  image: string | null
  decimals: number
  held: bigint
  heldNaira: bigint | null
  verdict: LineVerdict
}

export type Ledger = {
  naira: bigint
  usdcMicro: bigint
  merchant: string
  ngnPerUsdc: string
  expiresAt: number
  lines: Line[]
}

export type CheckoutErrorCode =
  'expired' | 'forged' | 'malformed' | 'already_paid' | 'own_shop' | 'upstream' | 'timeout' | 'network' | 'unexpected'

export class CheckoutError extends Error {
  constructor(
    readonly code: CheckoutErrorCode,
    readonly detail?: string,
  ) {
    super(code)
  }
}

function readLine(v: unknown): Line | null {
  const l = (v ?? {}) as Record<string, unknown>
  const s = (k: string) => (typeof l[k] === 'string' ? (l[k] as string) : '')
  if (!ADDRESS.test(s('mint')) || !s('symbol') || !INT.test(s('held'))) return null
  if (typeof l.decimals !== 'number' || !Number.isInteger(l.decimals) || l.decimals < 0 || l.decimals > 18) return null
  const v2 = (l.verdict ?? {}) as Record<string, unknown>
  let verdict: LineVerdict
  if (v2.ok === true) {
    if (typeof v2.need !== 'string' || !INT.test(v2.need) || typeof v2.maxIn !== 'string' || !INT.test(v2.maxIn))
      return null
    if (typeof v2.premiumBps !== 'number' || !Number.isInteger(v2.premiumBps)) return null
    verdict = { ok: true, need: BigInt(v2.need), maxIn: BigInt(v2.maxIn), premiumBps: v2.premiumBps }
  } else if (v2.ok === false && typeof v2.reason === 'string' && typeof v2.message === 'string') {
    verdict = { ok: false, reason: v2.reason, message: v2.message }
  } else return null
  const image = s('image')
  return {
    mint: s('mint'),
    symbol: s('symbol'),
    name: s('name') || s('symbol'),
    image: image.startsWith('https://') ? image : null,
    decimals: l.decimals,
    held: BigInt(s('held')),
    heldNaira: INT.test(s('heldNaira')) ? BigInt(s('heldNaira')) : null,
    verdict,
  }
}

/** Reads a /options body. A line that doesn't parse is dropped; the rest of the ledger still shows. */
export function parseLedger(body: unknown): Ledger {
  const b = (body ?? {}) as Record<string, unknown>
  const expiresAt = typeof b.expiresAt === 'string' ? Date.parse(b.expiresAt) : Number.NaN
  if (
    typeof b.naira !== 'string' ||
    !INT.test(b.naira) ||
    typeof b.usdcMicro !== 'string' ||
    !INT.test(b.usdcMicro) ||
    Number.isNaN(expiresAt) ||
    typeof b.merchant !== 'string' ||
    !ADDRESS.test(b.merchant) ||
    typeof b.ngnPerUsdc !== 'string' ||
    !/^\d+(\.\d+)?$/.test(b.ngnPerUsdc) ||
    !Array.isArray(b.lines)
  )
    throw new CheckoutError('unexpected')
  return {
    naira: BigInt(b.naira),
    usdcMicro: BigInt(b.usdcMicro),
    merchant: b.merchant,
    ngnPerUsdc: b.ngnPerUsdc,
    expiresAt,
    lines: b.lines.map(readLine).filter((l): l is Line => l !== null),
  }
}

async function call(url: string, init: RequestInit, timeoutMs: number, fetcher: typeof fetch) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    let res: Response
    try {
      res = await fetcher(url, { ...init, signal: controller.signal })
    } catch {
      throw new CheckoutError(controller.signal.aborted ? 'timeout' : 'network')
    }
    const body = (await res.json().catch(() => null)) as Record<string, unknown> | null
    return { res, body }
  } finally {
    clearTimeout(timer)
  }
}

function failure(status: number, body: Record<string, unknown> | null): CheckoutError {
  const error = typeof body?.error === 'string' ? body.error : ''
  const message = typeof body?.message === 'string' ? body.message : undefined
  if (status === 410 || error === 'expired') return new CheckoutError('expired', message)
  if (error === 'forged') return new CheckoutError('forged', message)
  if (error === 'own_shop') return new CheckoutError('own_shop', message)
  if (status === 400) return new CheckoutError('malformed', message)
  if (status === 409 || error === 'already_paid') return new CheckoutError('already_paid', message)
  if (status === 502) return new CheckoutError('upstream', message)
  return new CheckoutError('unexpected', message)
}

/** The token ledger for this customer and this charge. */
export async function fetchLedger(
  token: string,
  account: string,
  base = QUITS_API,
  fetcher: typeof fetch = fetch,
  timeoutMs = LEDGER_TIMEOUT_MS,
): Promise<Ledger> {
  const { res, body } = await call(
    `${base}/options/${token}?account=${encodeURIComponent(account)}`,
    {},
    timeoutMs,
    fetcher,
  )
  if (!res.ok) throw failure(res.status, body)
  return parseLedger(body)
}

export type Payment =
  | { ok: true; transaction: Uint8Array; message: string; maxIn: bigint }
  /** The server refused this token at signing time (the price moved, a balance changed): nothing was sent. */
  | { ok: false; reason: string; message: string }

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

/** Base64 to bytes, without relying on atob (absent on some React Native runtimes). */
export function fromBase64(s: string): Uint8Array {
  const clean = s.replace(/=+$/, '')
  if (!/^[A-Za-z0-9+/]*$/.test(clean)) throw new CheckoutError('unexpected')
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4))
  let bits = 0
  let acc = 0
  let i = 0
  for (const ch of clean) {
    acc = (acc << 6) | B64.indexOf(ch)
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out[i++] = (acc >> bits) & 0xff
    }
  }
  return out
}

/** Asks /pay for the transaction that pays this charge with `mint`, for this customer to sign. */
export async function requestPayment(
  token: string,
  account: string,
  mint: string,
  base = QUITS_API,
  fetcher: typeof fetch = fetch,
  timeoutMs = PAY_TIMEOUT_MS,
): Promise<Payment> {
  const { res, body } = await call(
    `${base}/pay/${token}`,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account, mint }) },
    timeoutMs,
    fetcher,
  )
  if (res.status === 422 && typeof body?.error === 'string' && typeof body.message === 'string')
    return { ok: false, reason: body.error, message: body.message }
  if (!res.ok) throw failure(res.status, body)
  if (
    typeof body?.transaction !== 'string' ||
    typeof body.message !== 'string' ||
    typeof body.maxIn !== 'string' ||
    !INT.test(body.maxIn)
  )
    throw new CheckoutError('unexpected')
  return { ok: true, transaction: fromBase64(body.transaction), message: body.message, maxIn: BigInt(body.maxIn) }
}

/** The charge token from a Quits pay link or a bare token. */
export function tokenFromLink(link: string): string | null {
  const m = /^(?:solana:)?https:\/\/[^/]+\/pay\/([A-Za-z0-9_-]{100,240})$/.exec(link.trim())
  if (m) return m[1] ?? null
  return /^[A-Za-z0-9_-]{100,240}$/.test(link.trim()) ? link.trim() : null
}

/** What the customer is told when the checkout can't go on. */
export function checkoutErrorText(code: CheckoutErrorCode): string {
  switch (code) {
    case 'expired':
      return 'This price has expired. Ask the shop for a new code.'
    case 'forged':
      return 'This payment code has been altered. Don’t pay with it.'
    case 'malformed':
      return 'This is not a Quits payment code.'
    case 'already_paid':
      return 'This sale has already been paid.'
    case 'own_shop':
      return 'This is the shop’s own wallet, so it can’t pay its own sale. Connect the customer’s wallet.'
    case 'upstream':
      return 'Quits couldn’t reach Coingecko, Jupiter or the chain to check your tokens.'
    case 'timeout':
      return 'The Quits server took too long to answer.'
    case 'network':
      return 'No connection to the Quits server. Check your data.'
    case 'unexpected':
      return 'The Quits server answered with something unexpected.'
  }
}

/** What the code says before the server has checked it: shown while the customer connects, never trusted. */
export type ChargePreview = {
  merchant: string
  naira: bigint
  usdcMicro: bigint
  expiresAt: number
  /** The name the shop gave itself, '' if none. The shop's own words, shown beside its address. */
  shop: string
}

function utf8(bytes: Uint8Array): string | null {
  try {
    return decodeURIComponent(Array.from(bytes, (b) => `%${b.toString(16).padStart(2, '0')}`).join(''))
  } catch {
    return null
  }
}

/**
 * Reads the public fields of a charge token: version 1 (merchant, reference, naira, micro-USDC,
 * expiry) or version 2 (the same, then the shop's name), then a MAC only the server can check.
 * For display before connecting; the ledger and /pay authenticate the token on every call.
 */
export function previewCharge(token: string, toBase58: (bytes: Uint8Array) => string): ChargePreview | null {
  let raw: Uint8Array
  try {
    raw = fromBase64(token.replace(/-/g, '+').replace(/_/g, '/'))
  } catch {
    return null
  }
  let shop = ''
  if (raw[0] === 1) {
    if (raw.length !== 101) return null
  } else if (raw[0] === 2 && raw.length > 86) {
    const len = raw[85] ?? 0
    if (len > 64 || raw.length !== 86 + len + 16) return null
    const name = utf8(raw.slice(86, 86 + len))
    if (name === null) return null
    shop = name
  } else {
    return null
  }
  const u64 = (at: number) => raw.slice(at, at + 8).reduce((n, b) => (n << 8n) | BigInt(b), 0n)
  const expires = raw.slice(81, 85).reduce((n, b) => n * 256 + b, 0)
  return {
    merchant: toBase58(raw.slice(1, 33)),
    naira: u64(65),
    usdcMicro: u64(73),
    expiresAt: expires * 1000,
    shop,
  }
}

/**
 * What a refused line says in the list. Too small a balance is ordinary, so it is short and not
 * marked serious; a refusal for a reason (no market, a route worse than market) keeps the server's
 * words and is marked serious.
 */
export function refusalText(line: Pick<Line, 'heldNaira' | 'verdict'>): { text: string; serious: boolean } {
  const v = line.verdict
  if (v.ok) return { text: '', serious: false }
  if (v.reason === 'insufficient_funds')
    return line.heldNaira === null
      ? { text: `Can’t pay: ${v.message}`, serious: false }
      : { text: `Only ${formatNaira(line.heldNaira)} held`, serious: false }
  return { text: `Can’t pay: ${v.message}`, serious: true }
}

/**
 * Whether a ledger read may replace the checkout's current phase. Only before a payment starts:
 * a read that lands over a sale being signed, sent or settled would offer Pay again for a charge
 * already paid.
 */
export function ledgerMayLand(phase: string): boolean {
  return phase === 'loading' || phase === 'ledger' || phase === 'failed'
}
