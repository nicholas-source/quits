import { describe, expect, it, vi } from 'vitest'
import {
  CheckoutError,
  fetchLedger,
  fromBase64,
  ledgerMayLand,
  parseLedger,
  refusalText,
  previewCharge,
  requestPayment,
  tokenFromLink,
} from '@/features/checkout/checkout-client'

const token =
  'AeKExn4W3CxkCX6lvkMQT_Te5yRVFfwKs0v5jFUOouE25mjfExK1_ccYaIS51jIGEAZFukW4g-F83e9SFEx5lwkAAAAAAAAdTAAAAAAAU7QhaxhhExP7fwadU1TZ0jU9eQWfREw'
const WIF = 'EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm'
const POPCAT = '7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr'
const customer = '2Vnno1tnQiVErfu8c1XFdw932Zeb8Zz3Qy7H17T65TsJ'
const wif = {
  mint: WIF,
  symbol: 'WIF',
  name: 'dogwifhat',
  image: 'https://coin-images.coingecko.com/wif.png',
  decimals: 6,
  held: '120400000',
  heldNaira: '20028',
  verdict: { ok: true, need: '44860708', maxIn: '45085011', premiumBps: 45, message: 'Pay ₦7,500 …' },
}
const popcat = {
  ...wif,
  mint: POPCAT,
  symbol: 'POPCAT',
  verdict: { ok: false, reason: 'unfair_route', message: "Quits won't take POPCAT for this sale: …" },
}
const body = {
  naira: '7500',
  usdcMicro: '5464187',
  merchant: 'GFEZt3NYDiG2yYq7LC5aprtr2TbswEqadLwZ3HsWs5ty',
  ngnPerUsdc: '1372.5717',
  expiresAt: '2026-12-08T21:22:39.000Z',
  lines: [wif, popcat],
}
const reply = (status: number, json: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(json), { status })) as unknown as typeof fetch

async function codeOf(p: Promise<unknown>) {
  try {
    await p
  } catch (e) {
    return e instanceof CheckoutError ? e.code : `other: ${String(e)}`
  }
  return 'resolved'
}

describe('parseLedger', () => {
  it('keeps amounts as integers and each verdict as the server gave it', () => {
    const l = parseLedger(body)
    expect(l.naira).toBe(7500n)
    expect(l.lines[0]).toMatchObject({ symbol: 'WIF', held: 120_400_000n, heldNaira: 20_028n })
    expect(l.lines[0]?.verdict).toEqual({ ok: true, need: 44_860_708n, maxIn: 45_085_011n, premiumBps: 45 })
    expect(l.lines[1]?.verdict).toMatchObject({ ok: false, reason: 'unfair_route' })
  })

  it('drops a malformed line but keeps the ledger', () => {
    const bad = [
      { ...wif, held: '1.5' },
      { ...wif, mint: 'not-an-address' },
      { ...wif, verdict: { ok: true, need: '4.4', maxIn: '1', premiumBps: 1 } },
      { ...wif, image: 'http://insecure.test/x.png' },
    ]
    const l = parseLedger({ ...body, lines: bad })
    expect(l.lines).toHaveLength(1)
    expect(l.lines[0]?.image).toBeNull()
  })

  it('refuses a body without the charge', () => {
    expect(() => parseLedger({ ...body, naira: 7500 })).toThrow(CheckoutError)
    expect(() => parseLedger({ ...body, lines: null })).toThrow(CheckoutError)
  })
})

describe('fetchLedger', () => {
  it('asks /options with the charge token and the customer', async () => {
    const f = reply(200, body)
    await fetchLedger(token, customer, 'https://api.test', f)
    expect((f as unknown as { mock: { calls: string[][] } }).mock.calls[0]?.[0]).toBe(
      `https://api.test/options/${token}?account=${customer}`,
    )
  })

  it('names an expired code, an altered one, a paid sale, an upstream failure and a dead network', async () => {
    expect(await codeOf(fetchLedger(token, customer, 'x', reply(410, { error: 'expired' })))).toBe('expired')
    expect(await codeOf(fetchLedger(token, customer, 'x', reply(400, { error: 'forged' })))).toBe('forged')
    expect(await codeOf(fetchLedger(token, customer, 'x', reply(409, { error: 'already_paid' })))).toBe('already_paid')
    expect(await codeOf(fetchLedger(token, customer, 'x', reply(502, { error: 'rpc_unavailable' })))).toBe('upstream')
    const down = vi.fn(async () => {
      throw new TypeError('Network request failed')
    }) as unknown as typeof fetch
    expect(await codeOf(fetchLedger(token, customer, 'x', down))).toBe('network')
    const hang = ((_: string, init: RequestInit) =>
      new Promise((_r, reject) =>
        init.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      )) as typeof fetch
    expect(await codeOf(fetchLedger(token, customer, 'x', hang, 20))).toBe('timeout')
  })
})

describe('requestPayment', () => {
  it('returns the transaction bytes to sign', async () => {
    const tx = Buffer.from([1, 2, 3, 250, 251]).toString('base64')
    const r = await requestPayment(
      token,
      customer,
      WIF,
      'x',
      reply(200, { transaction: tx, message: 'Pay', maxIn: '45085011' }),
    )
    expect(r).toEqual({
      ok: true,
      transaction: new Uint8Array([1, 2, 3, 250, 251]),
      message: 'Pay',
      maxIn: 45_085_011n,
    })
  })

  it('reports a refusal at signing time as not taken, not as an error', async () => {
    const r = await requestPayment(
      token,
      customer,
      WIF,
      'x',
      reply(422, {
        error: 'unfair_route',
        message: "Quits won't take WIF for this sale: the route is 3.1% above the market.",
      }),
    )
    expect(r).toMatchObject({ ok: false, reason: 'unfair_route' })
  })

  it('refuses a reply without a usable transaction', async () => {
    expect(await codeOf(requestPayment(token, customer, WIF, 'x', reply(200, { message: 'Pay' })))).toBe('unexpected')
  })
})

describe('fromBase64', () => {
  it('decodes like Buffer does', () => {
    for (const n of [0, 1, 2, 3, 64, 935]) {
      const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) % 256)
      expect(fromBase64(Buffer.from(bytes).toString('base64'))).toEqual(bytes)
    }
  })
})

describe('tokenFromLink', () => {
  it('reads the token from a Quits link, a bare token, and nothing else', () => {
    expect(tokenFromLink(`solana:https://quits-flax.vercel.app/pay/${token}`)).toBe(token)
    expect(tokenFromLink(token)).toBe(token)
    expect(tokenFromLink('solana:7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr?amount=1')).toBeNull()
    expect(tokenFromLink('https://evil.test/steal')).toBeNull()
  })
})

describe('previewCharge', () => {
  it('reads the amount, the shop and the expiry from a live token', async () => {
    const { getBase58Decoder } = await import('@solana/kit')
    const p = previewCharge(token, (b) => getBase58Decoder().decode(b))
    expect(p).toEqual({
      merchant: 'GFEZt3NYDiG2yYq7LC5aprtr2TbswEqadLwZ3HsWs5ty',
      naira: 7500n,
      usdcMicro: 5_485_601n,
      expiresAt: Date.parse('2026-12-08T19:57:07.000Z'),
      shop: '',
    })
    expect(previewCharge('short', (b) => String(b.length))).toBeNull()
  })

  it('reads the shop name from a version 2 token', async () => {
    const { getBase58Decoder } = await import('@solana/kit')
    const v1 = fromBase64(token.replace(/-/g, '+').replace(/_/g, '/'))
    const name = new TextEncoder().encode('Iya Bọ́lá Foods')
    const v2 = new Uint8Array([2, ...v1.slice(1, 85), name.length, ...name, ...new Uint8Array(16)])
    const b64 = btoa(String.fromCharCode(...v2))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')
    expect(previewCharge(b64, (b) => getBase58Decoder().decode(b))).toMatchObject({
      merchant: 'GFEZt3NYDiG2yYq7LC5aprtr2TbswEqadLwZ3HsWs5ty',
      naira: 7500n,
      shop: 'Iya Bọ́lá Foods',
    })
    expect(tokenFromLink(`solana:https://quits-flax.vercel.app/pay/${b64}`)).toBe(b64)
    const lying = v2.slice()
    lying[85] = 200 // a length past the end of the token
    expect(previewCharge(btoa(String.fromCharCode(...lying)), (b) => String(b.length))).toBeNull()
  })
})

describe('refusalText', () => {
  const line = (reason: string, heldNaira: bigint | null, message = 'No market can swap X.') =>
    ({ heldNaira, verdict: { ok: false as const, reason, message } }) as Parameters<typeof refusalText>[0]

  it('says a small balance briefly and quietly, without repeating the price', () => {
    expect(refusalText(line('insufficient_funds', 49n))).toEqual({ text: 'Only ₦49 held', serious: false })
  })

  it('keeps the server’s reason, marked serious, for a real refusal', () => {
    expect(refusalText(line('no_route', 120_000n))).toEqual({ text: 'Can’t pay: No market can swap X.', serious: true })
  })

  it('falls back to the server’s reason when the naira value is unknown', () => {
    expect(refusalText(line('insufficient_funds', null, 'Not enough.'))).toEqual({
      text: 'Can’t pay: Not enough.',
      serious: false,
    })
  })
})

describe('ledgerMayLand', () => {
  it('lets a ledger read land before a payment starts', () => {
    for (const k of ['loading', 'ledger', 'failed']) expect(ledgerMayLand(k)).toBe(true)
  })
  it('never lets a late read put Pay back over a sale in flight or done', () => {
    for (const k of ['preparing', 'refused', 'signing', 'sent', 'settled']) expect(ledgerMayLand(k)).toBe(false)
  })
})

describe('own shop', () => {
  it('reads the server refusing a shop that pays its own sale', async () => {
    const res = new Response(JSON.stringify({ error: 'own_shop' }), { status: 400 })
    const err = await fetchLedger('t', 'shop', 'https://q', (async () => res) as unknown as typeof fetch).catch(
      (e) => e,
    )
    expect(err).toMatchObject({ code: 'own_shop' })
  })
})
