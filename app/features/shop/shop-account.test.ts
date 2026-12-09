import { describe, expect, it } from 'vitest'
import { formatSol, parseShopAccount } from '@/features/shop/shop-account'

describe('parseShopAccount', () => {
  it('reads each answer of /api/shop-account', () => {
    expect(parseShopAccount({ state: 'open', account: 'x' })).toEqual({ state: 'open' })
    expect(parseShopAccount({ state: 'needed', account: 'x', rentLamports: '1488440', transaction: 'AQID' })).toEqual({
      state: 'needed',
      rentLamports: 1_488_440n,
      transaction: new Uint8Array([1, 2, 3]),
    })
    expect(
      parseShopAccount({
        state: 'needs_sol',
        account: 'x',
        rentLamports: '1488440',
        needLamports: '1688440',
        lamports: '5',
      }),
    ).toEqual({ state: 'needs_sol', needLamports: 1_688_440n, lamports: 5n })
    expect(parseShopAccount({ state: 'would_fail', account: 'x', message: 'm' })).toEqual({ state: 'would_fail' })
  })

  it('refuses a body it cannot trust', () => {
    expect(() => parseShopAccount({ state: 'needed', rentLamports: '1.5', transaction: 'AQID' })).toThrow()
    expect(() => parseShopAccount({ state: 'needed', rentLamports: '1488440' })).toThrow()
    expect(() => parseShopAccount({ state: 'needs_sol', needLamports: '-1', lamports: '0' })).toThrow()
    expect(() => parseShopAccount(null)).toThrow()
  })
})

describe('formatSol', () => {
  it('rounds up, never showing less than the wallet spends', () => {
    expect(formatSol(1_488_440n)).toBe('0.0015') // mainnet token account rent (E-006)
    expect(formatSol(1_000_000_000n)).toBe('1')
    expect(formatSol(1n)).toBe('0.0001')
    expect(formatSol(0n)).toBe('0')
  })
})
