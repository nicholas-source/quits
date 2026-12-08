import { describe, expect, it } from 'vitest'
import { coingeckoPlan, coingeckoRequest } from '../lib/coingecko.js'

describe('coingeckoRequest', () => {
  it('uses the pro host and pro header for an Analyst key', () => {
    const r = coingeckoRequest('/ping', { COINGECKO_API_KEY: 'k' })
    expect(r.url).toBe('https://pro-api.coingecko.com/api/v3/ping')
    expect(r.headers['x-cg-pro-api-key']).toBe('k')
  })
  it('uses the public host and demo header for a demo key', () => {
    const r = coingeckoRequest('/ping', { COINGECKO_API_KEY: 'k', COINGECKO_API_PLAN: 'demo' })
    expect(r.url).toBe('https://api.coingecko.com/api/v3/ping')
    expect(r.headers['x-cg-demo-api-key']).toBe('k')
    expect(r.headers['x-cg-pro-api-key']).toBeUndefined()
  })
  it('sends no key header without a key', () => {
    expect(coingeckoPlan({})).toBe('none')
    const r = coingeckoRequest('/ping', {})
    expect(Object.keys(r.headers)).toEqual(['accept'])
  })
})
