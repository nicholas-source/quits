import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  ChargeError,
  decodeCharge,
  encodeCharge,
  newReference,
  parseAddress,
  parseShopName,
  payLink,
  readCharge,
} from '../lib/charge.js'
import { createCharge, type Deps } from '../lib/create-charge.js'
import { usdcMicroForNaira } from '../lib/money.js'

const env = { CHARGE_SECRET: 'test-secret-that-is-at-least-32-characters-long' }
const MERCHANT = 'GFEZt3NYDiG2yYq7LC5aprtr2TbswEqadLwZ3HsWs5ty' // a random valid address
const NOW = Date.parse('2026-12-08T20:00:00Z')
const rate = {
  pair: 'USDC/NGN' as const,
  ngnPerUsdc: '1367.2564963439627',
  updatedAt: '2026-12-08T19:59:30.000Z',
  fetchedAt: '2026-12-08T19:59:40.000Z',
  source: 'coingecko' as const,
}
const deps = (over: Partial<Deps> = {}): Deps => ({
  getRate: async () => rate,
  now: () => NOW,
  origin: 'https://quits.test',
  env,
  ...over,
})

describe('charge token', () => {
  const charge = {
    merchant: parseAddress(MERCHANT) as string,
    reference: newReference(),
    naira: 7500n,
    usdcMicro: 5_485_438n,
    expires: NOW / 1000 + 120,
    shop: '',
  }

  it('round-trips every field and stays short', () => {
    const token = encodeCharge(charge, env)
    expect(token.length).toBe(136)
    expect(decodeCharge(token, NOW, env)).toEqual(charge)
  })

  it('carries the shop name under the seal', () => {
    const named = { ...charge, shop: 'Mama Ngozi Provisions' }
    const token = encodeCharge(named, env)
    expect(decodeCharge(token, NOW, env)).toEqual(named)
    const raw = Buffer.from(token, 'base64url')
    raw[86] = 'N'.charCodeAt(0) // rename the shop without the secret
    expect(() => decodeCharge(raw.toString('base64url'), NOW, env)).toThrow(new ChargeError('forged'))
  })

  it('keeps the longest name within a QR-friendly length', () => {
    const shop = 'é'.repeat(31) + 'a' // 32 characters, 63 bytes
    expect(parseShopName(shop)).toBe(shop)
    expect(parseShopName('Ọ'.repeat(22))).toBeNull() // 22 characters, but 66 bytes
    expect(encodeCharge({ ...charge, shop }, env).length).toBeLessThanOrEqual(222)
  })

  it('still reads a version 1 token, without a name', () => {
    const body = Buffer.alloc(85)
    body.writeUInt8(1, 0)
    Buffer.from(encodeCharge(charge, env), 'base64url').subarray(1, 85).copy(body, 1)
    const mac = createHmac('sha256', env.CHARGE_SECRET).update(body).digest().subarray(0, 16)
    expect(readCharge(Buffer.concat([body, mac]).toString('base64url'), env)).toEqual(charge)
  })

  it('refuses a token whose price was changed', () => {
    const raw = Buffer.from(encodeCharge(charge, env), 'base64url')
    raw.writeBigUInt64BE(1n, 73) // pay 1 micro-USDC instead
    expect(() => decodeCharge(raw.toString('base64url'), NOW, env)).toThrow(new ChargeError('forged'))
  })

  it('refuses a token signed with another secret', () => {
    const token = encodeCharge(charge, { CHARGE_SECRET: 'another-secret-that-is-also-32-characters' })
    expect(() => decodeCharge(token, NOW, env)).toThrow(new ChargeError('forged'))
  })

  it('refuses an expired charge', () => {
    const token = encodeCharge(charge, env)
    expect(() => decodeCharge(token, (charge.expires + 1) * 1000, env)).toThrow(new ChargeError('expired'))
  })

  it('refuses malformed tokens', () => {
    for (const bad of ['', 'abc', 'not a token!', 'A'.repeat(135)]) {
      expect(() => decodeCharge(bad, NOW, env)).toThrow(ChargeError)
    }
  })

  it('cleans a shop name, and refuses one it cannot print', () => {
    expect(parseShopName(undefined)).toBe('')
    expect(parseShopName('   ')).toBe('')
    expect(parseShopName('  Chika   Barbers ')).toBe('Chika Barbers')
    expect(parseShopName('Iya Bọ́lá Foods')).toBe('Iya Bọ́lá Foods'.normalize('NFC'))
    expect(parseShopName('a'.repeat(33))).toBeNull()
    expect(parseShopName('Shop\u202Eevil')).toBeNull()
    expect(parseShopName('Shop\u0000')).toBeNull()
    expect(parseShopName(42)).toBeNull()
  })

  it('will not sign without a configured secret', () => {
    expect(() => encodeCharge(charge, {})).toThrow('CHARGE_SECRET is not configured')
    expect(() => encodeCharge(charge, { CHARGE_SECRET: 'short' })).toThrow('CHARGE_SECRET is not configured')
  })

  it('builds an unencoded transaction-request link (no query string)', () => {
    expect(payLink('https://quits.test', 'tok_en')).toBe('solana:https://quits.test/pay/tok_en')
  })
})

describe('createCharge', () => {
  it('prices the sale at the live rate and signs it', async () => {
    const r = await createCharge({ merchant: MERCHANT, naira: '7500' }, deps())
    if ('error' in r) throw new Error(r.error)
    expect(r.usdcMicro).toBe(usdcMicroForNaira(7500n, rate.ngnPerUsdc).toString())
    expect(r.usdcMicro).toBe('5485438')
    expect(r.expiresAt).toBe('2026-12-08T20:02:00.000Z')
    expect(r.issuedAt).toBe('2026-12-08T20:00:00.000Z')
    const token = r.link.replace('solana:https://quits.test/pay/', '')
    const decoded = decodeCharge(token, NOW, env)
    expect(decoded).toMatchObject({
      merchant: MERCHANT,
      reference: r.reference,
      naira: 7500n,
      usdcMicro: 5_485_438n,
    })
  })

  it('signs the shop name into the link, and refuses one it cannot print', async () => {
    const r = await createCharge({ merchant: MERCHANT, naira: '7500', shop: ' Chika  Barbers ' }, deps())
    if ('error' in r) throw new Error(r.error)
    expect(r.shop).toBe('Chika Barbers')
    expect(decodeCharge(r.link.replace('solana:https://quits.test/pay/', ''), NOW, env).shop).toBe(
      'Chika Barbers',
    )
    expect(
      await createCharge({ merchant: MERCHANT, naira: '7500', shop: 'x'.repeat(40) }, deps()),
    ).toMatchObject({
      status: 400,
      error: 'bad_shop',
    })
  })

  it('gives every charge its own reference', async () => {
    const a = await createCharge({ merchant: MERCHANT, naira: '100' }, deps())
    const b = await createCharge({ merchant: MERCHANT, naira: '100' }, deps())
    expect('reference' in a && 'reference' in b && a.reference !== b.reference).toBe(true)
  })

  it('refuses a bad merchant address', async () => {
    for (const merchant of [undefined, '', 'not-an-address', 42, `${MERCHANT}x`]) {
      expect(await createCharge({ merchant, naira: '100' }, deps())).toMatchObject({
        status: 400,
        error: 'bad_merchant',
      })
    }
  })

  it('refuses a price that is not whole naira between 1 and 999,999,999', async () => {
    for (const naira of [undefined, 100, '0', '-5', '1.5', '01', '1000000000', '1e3']) {
      expect(await createCharge({ merchant: MERCHANT, naira }, deps())).toMatchObject({
        status: 400,
        error: 'bad_price',
      })
    }
  })

  it('answers 502 when Coingecko is unreachable, and never prices on a default rate', async () => {
    const r = await createCharge(
      { merchant: MERCHANT, naira: '100' },
      deps({
        getRate: async () => {
          throw new Error('timeout')
        },
      }),
    )
    expect(r).toMatchObject({ status: 502, error: 'rate_unavailable' })
  })

  it('refuses a stale rate', async () => {
    const r = await createCharge({ merchant: MERCHANT, naira: '100' }, deps({ now: () => NOW + 6 * 60_000 }))
    expect(r).toMatchObject({ status: 409, error: 'rate_stale' })
  })

  it('answers 500 not_configured without a secret', async () => {
    const r = await createCharge({ merchant: MERCHANT, naira: '100' }, deps({ env: {} }))
    expect(r).toMatchObject({ status: 500, error: 'not_configured' })
  })
})
