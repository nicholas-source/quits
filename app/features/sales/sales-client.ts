import type { PayStatus } from '@/features/charge/status-client'
import { QUITS_API } from '@/features/till/rate'

/** A Sales page reads up to 25 transactions and then their bodies; the chain can take a while. */
export const SALES_TIMEOUT_MS = 15_000

/** One sale, read from its transaction on chain. Amounts are integers in base units. */
export type Sale = {
  signature: string
  naira: bigint
  usdcMicro: bigint
  payer: string
  confirmedAt: string | null
  paid: { symbol: string; amount: bigint; decimals: number } | null
  premiumBps: number | null
}

export type SalesPage = { sales: Sale[]; next: string | null }

export class SalesError extends Error {
  constructor(readonly code: 'timeout' | 'network' | 'rejected' | 'unexpected') {
    super(code)
  }
}

const INT = /^\d+$/

/** One row of a /api/sales body, or null when any field is missing or malformed. */
export function readSale(v: unknown): Sale | null {
  const s = (v ?? {}) as Record<string, unknown>
  if (typeof s.signature !== 'string' || !s.signature) return null
  if (typeof s.naira !== 'string' || !INT.test(s.naira)) return null
  if (typeof s.usdcMicro !== 'string' || !INT.test(s.usdcMicro)) return null
  if (typeof s.payer !== 'string' || !s.payer) return null
  const usdcMicro = BigInt(s.usdcMicro)
  if (usdcMicro <= 0n) return null
  const at = typeof s.confirmedAt === 'string' && !Number.isNaN(Date.parse(s.confirmedAt)) ? s.confirmedAt : null
  return {
    signature: s.signature,
    naira: BigInt(s.naira),
    usdcMicro,
    payer: s.payer,
    confirmedAt: at,
    paid: readPaid(s.paid),
    premiumBps: typeof s.premiumBps === 'number' && Number.isInteger(s.premiumBps) ? s.premiumBps : null,
  }
}

function readPaid(v: unknown): Sale['paid'] {
  const p = (v ?? {}) as Record<string, unknown>
  if (typeof p.symbol !== 'string' || typeof p.amount !== 'string' || !INT.test(p.amount)) return null
  if (typeof p.decimals !== 'number' || !Number.isInteger(p.decimals) || p.decimals < 0 || p.decimals > 18) return null
  return { symbol: p.symbol, amount: BigInt(p.amount), decimals: p.decimals }
}

/** A /api/sales body. A malformed row is left out rather than shown wrong. */
export function parseSalesBody(body: unknown): SalesPage {
  const b = (body ?? {}) as Record<string, unknown>
  if (!Array.isArray(b.sales)) throw new SalesError('unexpected')
  const sales = b.sales.map(readSale).filter((s): s is Sale => s !== null)
  return { sales, next: typeof b.next === 'string' && b.next ? b.next : null }
}

export async function fetchSales(
  merchant: string,
  before?: string,
  base = QUITS_API,
  fetcher: typeof fetch = fetch,
  timeoutMs = SALES_TIMEOUT_MS,
): Promise<SalesPage> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const q = `merchant=${encodeURIComponent(merchant)}${before ? `&before=${encodeURIComponent(before)}` : ''}`
    let res: Response
    try {
      res = await fetcher(`${base}/api/sales?${q}`, { signal: controller.signal })
    } catch {
      throw new SalesError(controller.signal.aborted ? 'timeout' : 'network')
    }
    const body = await res.json().catch(() => null)
    if (res.status === 400) throw new SalesError('rejected')
    if (!res.ok) throw new SalesError('network')
    return parseSalesBody(body)
  } finally {
    clearTimeout(timer)
  }
}

/** One day of the till roll: its sales, newest first, and what they add up to. */
export type SalesDay = {
  /** Local calendar date, YYYY-MM-DD; '' for sales whose time the chain didn't give. */
  key: string
  sales: Sale[]
  naira: bigint
  usdcMicro: bigint
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

/** The local calendar date of an instant, YYYY-MM-DD. */
export function dayKey(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** Sales grouped by local day, in the order given (newest first), each day with its totals. */
export function byDay(sales: Sale[]): SalesDay[] {
  const days: SalesDay[] = []
  for (const s of sales) {
    const key = s.confirmedAt ? dayKey(s.confirmedAt) : ''
    let day = days.find((d) => d.key === key)
    if (!day) {
      day = { key, sales: [], naira: 0n, usdcMicro: 0n }
      days.push(day)
    }
    day.sales.push(s)
    day.naira += s.naira
    day.usdcMicro += s.usdcMicro
  }
  return days
}

const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']

/** "TODAY", "YESTERDAY", or the date as a till prints it: "TUE 8 DEC". */
export function dayLabel(key: string, now: Date): string {
  if (!key) return 'TIME NOT GIVEN'
  const today = dayKey(now.toISOString())
  if (key === today) return 'TODAY'
  const y = new Date(now)
  y.setDate(y.getDate() - 1)
  if (key === dayKey(y.toISOString())) return 'YESTERDAY'
  const [yy, mm, dd] = key.split('-').map(Number)
  const d = new Date(yy ?? 1970, (mm ?? 1) - 1, dd ?? 1)
  const label = `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
  return d.getFullYear() === now.getFullYear() ? label : `${label} ${d.getFullYear()}`
}

/** The local time of a sale, "14:30". */
export function timeOf(iso: string | null): string {
  if (!iso) return '--:--'
  const d = new Date(iso)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * The rate the sale settled at, naira per USDC to six places, from the two amounts on chain. The
 * Coingecko rate quoted at the till is not recorded on chain; this differs from it only by the
 * rounding of the USDC price to a whole micro-USDC.
 */
export function settledRate(naira: bigint, usdcMicro: bigint): string {
  const scaled = (naira * 10n ** 12n + usdcMicro / 2n) / usdcMicro
  const s = scaled.toString().padStart(7, '0')
  return `${s.slice(0, -6)}.${s.slice(-6)}`
}

/** The receipt's view of a sale. */
export function asConfirmed(s: Sale): Extract<PayStatus, { state: 'confirmed' }> {
  return {
    state: 'confirmed',
    signature: s.signature,
    usdcMicro: s.usdcMicro,
    payer: s.payer,
    confirmedAt: s.confirmedAt,
    paid: s.paid,
    premiumBps: s.premiumBps,
  }
}

/** A sale as a route parameter, and back. Amounts travel as integer strings. */
export function encodeSale(s: Sale): string {
  return JSON.stringify({
    ...s,
    naira: s.naira.toString(),
    usdcMicro: s.usdcMicro.toString(),
    paid: s.paid ? { ...s.paid, amount: s.paid.amount.toString() } : null,
  })
}

export function decodeSale(param: unknown): Sale | null {
  if (typeof param !== 'string') return null
  try {
    return readSale(JSON.parse(param))
  } catch {
    return null
  }
}

export function salesErrorText(code: SalesError['code']): string {
  switch (code) {
    case 'timeout':
      return 'Solana took too long to answer. Your sales are safe on chain; try again.'
    case 'network':
      return 'Couldn’t reach Quits to read your sales. Check the connection and try again.'
    case 'rejected':
      return 'This wallet address was refused. Reconnect the shop’s wallet.'
    default:
      return 'The sales list came back in a form Quits doesn’t read. Try again.'
  }
}
