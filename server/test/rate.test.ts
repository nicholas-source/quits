import { describe, expect, it } from 'vitest'
import { parseNgnRate } from '../lib/rate.js'

const now = new Date('2026-12-08T18:30:00Z')

describe('parseNgnRate', () => {
  it('returns the rate as a decimal string with both timestamps', () => {
    const r = parseNgnRate({ 'usd-coin': { ngn: 1367.2564963439627, last_updated_at: 1796756778 } }, now)
    expect(r.ngnPerUsdc).toBe('1367.2564963439627')
    expect(r.updatedAt).toBe(new Date(1796756778 * 1000).toISOString())
    expect(r.fetchedAt).toBe('2026-12-08T18:30:00.000Z')
  })
  it('refuses a missing coin', () => {
    expect(() => parseNgnRate({}, now)).toThrow(/no usable/)
  })
  it('refuses zero, negative and non-numeric prices', () => {
    for (const ngn of [0, -1, '1366', Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => parseNgnRate({ 'usd-coin': { ngn, last_updated_at: 1 } }, now)).toThrow()
    }
  })
  it('refuses a price without an update time', () => {
    expect(() => parseNgnRate({ 'usd-coin': { ngn: 1366.16 } }, now)).toThrow(/last_updated_at/)
  })
  it('refuses exponent notation rather than guessing', () => {
    expect(() => parseNgnRate({ 'usd-coin': { ngn: 1e-7, last_updated_at: 1 } }, now)).toThrow(
      /plain decimal/,
    )
  })
})
