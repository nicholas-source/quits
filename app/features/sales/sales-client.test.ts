import { describe, expect, it } from 'vitest'
import {
  asConfirmed,
  byDay,
  dayLabel,
  decodeSale,
  encodeSale,
  fetchSales,
  parseSalesBody,
  type Sale,
  SalesError,
  settledRate,
  timeOf,
} from '@/features/sales/sales-client'

// The live /api/sales body for the shop of the first real-wallet sale (E-010), 2026-12-10.
const LIVE = {
  sales: [
    {
      signature: '3UdDvxB5kr22xknJRCMaTKxs5DZLCwCqFRZdijvevXYr4QbU2oEMUnJ8kLzAdmeLkxHRdYCGHRgz6VqPGQEW9jjp',
      naira: '100',
      usdcMicro: '73105',
      payer: '4eTo1EPGCPUfFdneNy9djn7wtpQJqsrHf9dEzgqgBptx',
      confirmedAt: '2026-12-10T13:30:12.000Z',
      paid: { mint: 'So11111111111111111111111111111111111111112', symbol: 'SOL', amount: '1207193', decimals: 9 },
      premiumBps: -20,
    },
  ],
  next: null,
}

const sale = (over: Partial<Sale> = {}): Sale => ({
  signature: 'sig',
  naira: 100n,
  usdcMicro: 73_105n,
  payer: 'payer',
  confirmedAt: '2026-12-10T13:30:12.000Z',
  paid: null,
  premiumBps: null,
  ...over,
})

describe('parseSalesBody', () => {
  it('reads the live body with integer amounts', () => {
    const { sales, next } = parseSalesBody(LIVE)
    expect(next).toBeNull()
    expect(sales[0]).toMatchObject({ naira: 100n, usdcMicro: 73_105n, premiumBps: -20 })
    expect(sales[0]?.paid).toEqual({ symbol: 'SOL', amount: 1_207_193n, decimals: 9 })
  })
  it('leaves out a malformed row rather than show it wrong', () => {
    const body = { sales: [{ ...LIVE.sales[0], usdcMicro: '0.07' }, { ...LIVE.sales[0], naira: 100 }, LIVE.sales[0]] }
    expect(parseSalesBody(body).sales).toHaveLength(1)
  })
  it('refuses a body without a list', () => {
    expect(() => parseSalesBody({ error: 'x' })).toThrow(SalesError)
  })
})

describe('fetchSales', () => {
  const ok = (body: unknown, status = 200) =>
    (async () => new Response(JSON.stringify(body), { status })) as typeof fetch
  it('asks for the page after the cursor', async () => {
    let url = ''
    await fetchSales('shop', 'cursor', 'https://q', (async (u: string) => {
      url = u
      return new Response(JSON.stringify(LIVE))
    }) as unknown as typeof fetch)
    expect(url).toBe('https://q/api/sales?merchant=shop&before=cursor')
  })
  it('says rejected on a 400 and network on a 502', async () => {
    await expect(fetchSales('shop', undefined, 'https://q', ok({ error: 'bad_merchant' }, 400))).rejects.toMatchObject({
      code: 'rejected',
    })
    await expect(
      fetchSales('shop', undefined, 'https://q', ok({ error: 'rpc_unavailable' }, 502)),
    ).rejects.toMatchObject({
      code: 'network',
    })
  })
  it('times out instead of hanging', async () => {
    const hang = ((_: string, init: RequestInit) =>
      new Promise((_, reject) =>
        init.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      )) as unknown as typeof fetch
    await expect(fetchSales('shop', undefined, 'https://q', hang, 10)).rejects.toMatchObject({ code: 'timeout' })
  })
})

describe('byDay', () => {
  it('groups by local day, newest first, and totals each day exactly', () => {
    const a = sale({ signature: 'a', naira: 2_500n, usdcMicro: 1_827_625n, confirmedAt: '2026-12-10T15:00:00' })
    const b = sale({ signature: 'b', naira: 100n, usdcMicro: 73_105n, confirmedAt: '2026-12-10T09:00:00' })
    const c = sale({ signature: 'c', naira: 750n, usdcMicro: 548_962n, confirmedAt: '2026-12-09T18:00:00' })
    const days = byDay([a, b, c])
    expect(days.map((d) => [d.key, d.sales.length, d.naira, d.usdcMicro])).toEqual([
      ['2026-12-10', 2, 2_600n, 1_900_730n],
      ['2026-12-09', 1, 750n, 548_962n],
    ])
  })
  it('keeps a sale the chain gave no time for in its own group', () => {
    expect(byDay([sale({ confirmedAt: null })])[0]?.key).toBe('')
  })
})

describe('labels', () => {
  const now = new Date(2026, 11, 10, 16, 0)
  it('names today, yesterday and older days the way a till prints them', () => {
    expect(dayLabel('2026-12-10', now)).toBe('TODAY')
    expect(dayLabel('2026-12-09', now)).toBe('YESTERDAY')
    expect(dayLabel('2026-12-08', now)).toBe('TUE 8 DEC')
    expect(dayLabel('2025-12-08', now)).toBe('MON 8 DEC 2025')
  })
  it('prints the local time', () => {
    expect(timeOf('2026-12-10T09:05:00')).toBe('09:05')
    expect(timeOf(null)).toBe('--:--')
  })
})

describe('settledRate', () => {
  it('is naira per USDC from the two amounts on chain', () => {
    expect(settledRate(100n, 73_105n)).toBe('1367.895493')
    expect(settledRate(7_500n, 5_489_623n)).toBe('1366.214037')
  })
})

describe('route parameter', () => {
  it('round-trips a sale', () => {
    const s = parseSalesBody(LIVE).sales[0] as Sale
    expect(decodeSale(encodeSale(s))).toEqual(s)
    expect(asConfirmed(s)).toMatchObject({ state: 'confirmed', usdcMicro: 73_105n })
  })
  it('refuses a tampered or missing parameter', () => {
    expect(decodeSale('{')).toBeNull()
    expect(decodeSale(undefined)).toBeNull()
  })
})
