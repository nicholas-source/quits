import { describe, expect, it, vi } from 'vitest'
import { chargeToken, fetchStatus, parseStatusBody, StatusError } from '@/features/charge/status-client'

const link =
  'solana:https://quits-flax.vercel.app/pay/AeKExn4W3CxkCX6lvkMQT_Te5yRVFfwKs0v5jFUOouE25mjfExK1_ccYaIS51jIGEAZFukW4g-F83e9SFEx5lwkAAAAAAAAdTAAAAAAAU7QhaxhhExP7fwadU1TZ0jU9eQWfREw'
const token = link.split('/pay/')[1]
const sig = '3ixcWxvxEuw1tJx5swwq6RekffqR6RNUga4ZAmqMmpKSVY4RBRTHxmkXS6WiTuoHzeshRHAJLfQaiEC3deWfi8uQ'
const price = 5_485_601n
const confirmed = {
  state: 'confirmed',
  signature: sig,
  usdcMicro: '5485601',
  payer: '2Vnno1tnQiVErfu8c1XFdw932Zeb8Zz3Qy7H17T65TsJ',
  confirmedAt: '2026-12-08T20:07:40.000Z',
}

async function codeOf(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    return e instanceof StatusError ? e.code : `other: ${String(e)}`
  }
  return 'resolved'
}

describe('parseStatusBody', () => {
  it('reads waiting and expired, flagging a failed attempt', () => {
    expect(parseStatusBody({ state: 'waiting', expiresAt: 'x' }, price)).toEqual({
      state: 'waiting',
      failed: false,
      failedSignature: null,
    })
    expect(
      parseStatusBody({ state: 'expired', expiresAt: 'x', lastFailure: { signature: sig, reason: '{}' } }, price),
    ).toEqual({ state: 'expired', failed: true, failedSignature: sig })
  })

  it('confirms only when the USDC that landed covers this charge', () => {
    const s = parseStatusBody(confirmed, price)
    expect(s).toMatchObject({ state: 'confirmed', usdcMicro: 5_485_601n })
    // The server says confirmed but less than the till asked for arrived: not paid.
    expect(parseStatusBody({ ...confirmed, usdcMicro: '5485600' }, price)).toEqual({
      state: 'short',
      signature: sig,
      usdcMicro: 5_485_600n,
      expectedMicro: price,
    })
  })

  it('reads what the customer paid with and the market check, and tolerates their absence', () => {
    const full = parseStatusBody(
      {
        ...confirmed,
        paid: { mint: 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm', symbol: 'WIF', amount: '45020311', decimals: 6 },
        premiumBps: 31,
      },
      price,
    )
    expect(full).toMatchObject({ paid: { symbol: 'WIF', amount: 45_020_311n, decimals: 6 }, premiumBps: 31 })
    // A malformed or missing detail drops the line, never the confirmed sale.
    const bare = parseStatusBody(
      { ...confirmed, paid: { symbol: 'WIF', amount: '45.02', decimals: 6 }, premiumBps: 0.5 },
      price,
    )
    expect(bare).toMatchObject({ state: 'confirmed', paid: null, premiumBps: null })
  })

  it('keeps a short payment short', () => {
    expect(
      parseStatusBody({ state: 'short', signature: sig, usdcMicro: '100', expectedMicro: '5485601' }, price),
    ).toMatchObject({ state: 'short', usdcMicro: 100n })
  })

  it('refuses a float amount, a missing signature or payer, or an unknown state', () => {
    for (const b of [
      { ...confirmed, usdcMicro: '5.48' },
      { ...confirmed, signature: '' },
      { ...confirmed, payer: undefined },
      { state: 'paid' },
      null,
    ]) {
      expect(() => parseStatusBody(b, price)).toThrow(StatusError)
    }
  })
})

describe('fetchStatus', () => {
  it('asks /status with the token from the pay link', async () => {
    expect(chargeToken(link)).toBe(token)
    const f = vi.fn(async () => new Response(JSON.stringify(confirmed))) as unknown as typeof fetch
    const s = await fetchStatus(link, price, 'https://api.test', f)
    expect(s.state).toBe('confirmed')
    expect((f as unknown as { mock: { calls: string[][] } }).mock.calls[0][0]).toBe(`https://api.test/status/${token}`)
  })

  it('reports a refused token, a failed chain read, a dead network and a timeout', async () => {
    const reply = (status: number) =>
      vi.fn(async () => new Response('{"error":"x"}', { status })) as unknown as typeof fetch
    expect(await codeOf(fetchStatus(link, price, 'https://api.test', reply(400)))).toBe('rejected')
    expect(await codeOf(fetchStatus(link, price, 'https://api.test', reply(502)))).toBe('network')
    const down = vi.fn(async () => {
      throw new TypeError('Network request failed')
    }) as unknown as typeof fetch
    expect(await codeOf(fetchStatus(link, price, 'https://api.test', down))).toBe('network')
    const hang = ((_: string, init: RequestInit) =>
      new Promise((_r, reject) =>
        init.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      )) as typeof fetch
    expect(await codeOf(fetchStatus(link, price, 'https://api.test', hang, 20))).toBe('timeout')
  })
})
