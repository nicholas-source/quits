import { describe, expect, it, vi } from 'vitest'
import {
  ChargeError,
  chargeErrorText,
  chargeToken,
  createCharge,
  parseChargeBody,
} from '@/features/charge/charge-client'
import { qrMatrix, qrPath } from '@/features/charge/qr'

const body = {
  reference: 'GWRX7phL9s6dQib2njudM1AgXHiF2KHCrmnasgj3bTTE',
  merchant: 'GFEZt3NYDiG2yYq7LC5aprtr2TbswEqadLwZ3HsWs5ty',
  naira: '7500',
  usdcMicro: '5485601',
  ngnPerUsdc: '1367.2159146817778',
  rateUpdatedAt: '2026-12-08T19:54:56.000Z',
  issuedAt: '2026-12-08T19:55:07.000Z',
  expiresAt: '2026-12-08T19:57:07.000Z',
  link: 'solana:https://quits-flax.vercel.app/pay/AeKExn4W3CxkCX6lvkMQT_Te5yRVFfwKs0v5jFUOouE25mjfExK1_ccYaIS51jIGEAZFukW4g-F83e9SFEx5lwkAAAAAAAAdTAAAAAAAU7QhaxhhExP7fwadU1TZ0jU9eQWfREw',
}

const reply = (status: number, json: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(json), { status })) as unknown as typeof fetch

async function codeOf(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    return e instanceof ChargeError ? e.code : `other: ${String(e)}`
  }
  return 'resolved'
}

describe('parseChargeBody', () => {
  it('keeps amounts as integers and the hold from the server clock', () => {
    const c = parseChargeBody(body)
    expect(c.naira).toBe(7500n)
    expect(c.usdcMicro).toBe(5_485_601n)
    expect(c.holdMs).toBe(120_000)
  })

  it('refuses a float amount, a non-Solana-Pay link, or an expiry before issue', () => {
    expect(() => parseChargeBody({ ...body, usdcMicro: '5.48' })).toThrow(ChargeError)
    expect(() => parseChargeBody({ ...body, naira: 7500 })).toThrow(ChargeError)
    expect(() => parseChargeBody({ ...body, link: 'https://evil.test' })).toThrow(ChargeError)
    expect(() => parseChargeBody({ ...body, expiresAt: body.issuedAt })).toThrow(ChargeError)
    expect(() => parseChargeBody(null)).toThrow(ChargeError)
  })
})

describe('createCharge', () => {
  it('posts merchant, naira as a string, and the shop name', async () => {
    const fetcher = reply(200, body)
    await createCharge(body.merchant, 7500n, 'Chika Barbers', 'https://srv.test', fetcher)
    expect(fetcher).toHaveBeenCalledWith(
      'https://srv.test/api/charge',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ merchant: body.merchant, naira: '7500', shop: 'Chika Barbers' }),
      }),
    )
  })

  it('passes the server refusal through', async () => {
    for (const [status, error] of [
      [502, 'rate_unavailable'],
      [409, 'rate_stale'],
      [400, 'bad_merchant'],
      [400, 'bad_shop'],
      [400, 'bad_price'],
    ] as const) {
      expect(await codeOf(createCharge(body.merchant, 1n, '', 'https://s', reply(status, { error })))).toBe(error)
    }
  })

  it('maps an unknown failure, a non-JSON error page and a malformed success to unexpected', async () => {
    expect(await codeOf(createCharge(body.merchant, 1n, '', 'https://s', reply(500, { error: 'boom' })))).toBe(
      'unexpected',
    )
    const html = vi.fn(async () => new Response('<html>', { status: 500 })) as unknown as typeof fetch
    expect(await codeOf(createCharge(body.merchant, 1n, '', 'https://s', html))).toBe('unexpected')
    expect(await codeOf(createCharge(body.merchant, 1n, '', 'https://s', reply(200, { ok: true })))).toBe('unexpected')
  })

  it('reports a network failure and a timeout distinctly', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('Network request failed')
    }) as unknown as typeof fetch
    expect(await codeOf(createCharge(body.merchant, 1n, '', 'https://s', offline))).toBe('network')
    const hang = ((_: string, init: RequestInit) =>
      new Promise((_r, reject) =>
        init.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      )) as unknown as typeof fetch
    expect(await codeOf(createCharge(body.merchant, 1n, '', 'https://s', hang, 20))).toBe('timeout')
  })

  it('has words for every failure', () => {
    for (const code of [
      'rate_unavailable',
      'rate_stale',
      'timeout',
      'network',
      'bad_merchant',
      'bad_price',
      'not_configured',
      'unexpected',
    ] as const) {
      expect(chargeErrorText(code).length).toBeGreaterThan(10)
    }
  })
})

describe('qr', () => {
  it('encodes the live link at a scannable size with the three finder patterns', () => {
    const m = qrMatrix(body.link)
    expect(m.size).toBeGreaterThanOrEqual(41)
    expect(m.size).toBeLessThanOrEqual(61)
    for (const [r, c] of [
      [0, 0],
      [0, m.size - 7],
      [m.size - 7, 0],
    ]) {
      expect(m.dark(r, c) && m.dark(r + 6, c + 6) && !m.dark(r + 1, c + 1) && m.dark(r + 3, c + 3)).toBe(true)
    }
  })

  it('draws one path of unit squares', () => {
    const d = qrPath({ size: 3, dark: (r, c) => r === 1 && c > 0 })
    expect(d).toBe('M1 1h2v1h-2z')
  })
})

describe('chargeToken', () => {
  it('takes the token from a charge link', () => {
    expect(chargeToken('solana:https://quits-till.vercel.app/pay/Al-qCEL_Ax47aSR_ZHsLX')).toBe('Al-qCEL_Ax47aSR_ZHsLX')
  })
  it('refuses a link without one', () => {
    expect(chargeToken('solana:https://quits-till.vercel.app/')).toBeNull()
    expect(chargeToken('solana:https://quits-till.vercel.app/pay/bad token')).toBeNull()
  })
})
