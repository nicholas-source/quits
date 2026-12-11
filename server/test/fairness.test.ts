import { describe, expect, it } from 'vitest'
import { decFromNumber, judgeRoute, MAX_PREMIUM_BPS, MIN_VOLUME_USD } from '../lib/fairness.js'

const NOW = 1_796_760_400_000
const fresh = NOW / 1000 - 60
const usdc = { usd: 1, volume24hUsd: 1e10, updatedAt: fresh }
const wif = { usd: 0.121, volume24hUsd: 5e7, updatedAt: fresh }

describe('decFromNumber', () => {
  it('converts plain and exponent prices exactly to 15 significant digits', () => {
    expect(decFromNumber(59.987140330695475)).toEqual({ int: 599871403306955n, scale: 13 })
    expect(decFromNumber(1.8995755932446645e-6)).toEqual({ int: 189957559324466n, scale: 20 })
    expect(decFromNumber(1)).toEqual({ int: 100000000000000n, scale: 14 })
    expect(decFromNumber(1.5e20)).toEqual({ int: 150000000000000000000n, scale: 0 })
  })

  it('refuses zero, negative and non-finite prices', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(() => decFromNumber(bad)).toThrow()
  })
})

describe('judgeRoute', () => {
  // 5.485514 USDC at $0.121/WIF (6 decimals) is 45.3348… WIF at market.
  const base = { decimals: 6, usdcMicro: 5_485_514n, token: wif, usdc, now: NOW }

  it('accepts a route at the market price, reporting the premium', () => {
    expect(judgeRoute({ ...base, inAmount: 45_334_826n })).toEqual({ ok: true, premiumBps: 0 })
  })

  it('accepts a route just inside the limit and refuses one just past it', () => {
    const atLimit = (45_334_826n * BigInt(10_000 + MAX_PREMIUM_BPS)) / 10_000n
    expect(judgeRoute({ ...base, inAmount: atLimit })).toMatchObject({ ok: true })
    const over = (45_334_826n * BigInt(10_000 + MAX_PREMIUM_BPS + 5)) / 10_000n
    expect(judgeRoute({ ...base, inAmount: over })).toMatchObject({ ok: false, reason: 'unfair_route' })
  })

  it('accepts a route cheaper than market (negative premium)', () => {
    const v = judgeRoute({ ...base, inAmount: 44_000_000n })
    expect(v.ok && v.premiumBps < 0).toBe(true)
  })

  it('handles a sub-cent token priced in exponent form (BONK)', () => {
    const bonk = { usd: 1.8995755932446645e-6, volume24hUsd: 1.6e7, updatedAt: fresh }
    // 5.485514 / 1.8995755932446645e-6 = 2,887,800.5… BONK, 5 decimals
    const v = judgeRoute({ ...base, decimals: 5, token: bonk, inAmount: 288_780_100_000n })
    expect(v).toMatchObject({ ok: true })
  })

  it('refuses a thin market', () => {
    const thin = { ...wif, volume24hUsd: MIN_VOLUME_USD - 1 }
    expect(judgeRoute({ ...base, token: thin, inAmount: 45_334_826n })).toMatchObject({
      ok: false,
      reason: 'thin_market',
    })
  })

  it('names the volume and the minimum in readable dollars', () => {
    const thin = { ...wif, volume24hUsd: 32_349.4 }
    expect(judgeRoute({ ...base, token: thin, inAmount: 45_334_826n })).toMatchObject({
      detail: '24 h volume $32,349 is under $100,000',
    })
  })

  it('refuses when Coingecko has no price, or a stale one', () => {
    expect(judgeRoute({ ...base, token: null, inAmount: 1n })).toMatchObject({
      ok: false,
      reason: 'no_market_price',
    })
    const old = { ...wif, updatedAt: NOW / 1000 - 11 * 60 }
    expect(judgeRoute({ ...base, token: old, inAmount: 45_334_826n })).toMatchObject({
      ok: false,
      reason: 'price_stale',
    })
    const oldUsdc = { ...usdc, updatedAt: NOW / 1000 - 11 * 60 }
    expect(judgeRoute({ ...base, usdc: oldUsdc, inAmount: 45_334_826n })).toMatchObject({
      ok: false,
      reason: 'price_stale',
    })
  })
})
