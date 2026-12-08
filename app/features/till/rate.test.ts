import { describe, expect, it, vi } from 'vitest'
import { fetchNgnRate, parseRateBody, RATE_MAX_AGE_MS, rateStatus } from '@/features/till/rate'

const body = {
  pair: 'USDC/NGN',
  ngnPerUsdc: '1367.2312030306864',
  updatedAt: '2026-12-08T20:18:00.000Z',
  fetchedAt: '2026-12-08T20:18:07.000Z',
  source: 'coingecko',
}

function respond(status: number, json: unknown): typeof fetch {
  return vi.fn(async () => new Response(JSON.stringify(json), { status })) as unknown as typeof fetch
}

describe('parseRateBody', () => {
  it('keeps the rate as a string', () => {
    expect(parseRateBody(body)).toEqual({ ngnPerUsdc: '1367.2312030306864', updatedAt: '2026-12-08T20:18:00.000Z' })
  })

  it('refuses a body that is not the server rate', () => {
    expect(() => parseRateBody(null)).toThrow()
    expect(() => parseRateBody({ ...body, pair: 'USDT/NGN' })).toThrow()
    expect(() => parseRateBody({ ...body, source: 'other' })).toThrow()
  })

  it('refuses a numeric, zero or exponent rate', () => {
    expect(() => parseRateBody({ ...body, ngnPerUsdc: 1367.23 })).toThrow('bad rate')
    expect(() => parseRateBody({ ...body, ngnPerUsdc: '0' })).toThrow('bad rate')
    expect(() => parseRateBody({ ...body, ngnPerUsdc: '1.3e3' })).toThrow()
  })

  it('refuses a missing or unreadable update time', () => {
    expect(() => parseRateBody({ ...body, updatedAt: undefined })).toThrow('bad update time')
    expect(() => parseRateBody({ ...body, updatedAt: 'yesterday' })).toThrow('bad update time')
  })
})

describe('fetchNgnRate', () => {
  it('reads /api/rate from the server', async () => {
    const fetcher = respond(200, body)
    await expect(fetchNgnRate('https://srv.test', fetcher)).resolves.toEqual(parseRateBody(body))
    expect(fetcher).toHaveBeenCalledWith('https://srv.test/api/rate', expect.anything())
  })

  it('fails on the server reporting Coingecko unavailable', async () => {
    await expect(fetchNgnRate('https://srv.test', respond(502, { error: 'rate_unavailable' }))).rejects.toThrow(
      'rate unavailable (502)',
    )
  })

  it('times out instead of hanging', async () => {
    const hang = ((_: string, init: RequestInit) =>
      new Promise((_resolve, reject) =>
        init.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      )) as unknown as typeof fetch
    await expect(fetchNgnRate('https://srv.test', hang, 20)).rejects.toThrow('rate timed out after 0.02s')
  })

  it('fails on a network error', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('Network request failed')
    }) as unknown as typeof fetch
    await expect(fetchNgnRate('https://srv.test', offline)).rejects.toThrow('Network request failed')
  })
})

describe('rateStatus', () => {
  const rate = parseRateBody(body)
  const at = Date.parse(rate.updatedAt)

  it('is loading before the first answer and down after a failure with no rate', () => {
    expect(rateStatus(undefined, false, at)).toEqual({ kind: 'loading' })
    expect(rateStatus(undefined, true, at)).toEqual({ kind: 'down' })
  })

  it('is live up to the maximum age', () => {
    expect(rateStatus(rate, false, at + RATE_MAX_AGE_MS).kind).toBe('live')
  })

  it('keeps a live rate through a failed refresh', () => {
    expect(rateStatus(rate, true, at + 60_000).kind).toBe('live')
  })

  it('goes stale past the maximum age, with the age in minutes', () => {
    expect(rateStatus(rate, true, at + 7 * 60_000 + 5_000)).toEqual({ kind: 'stale', rate, minutes: 7 })
  })
})
