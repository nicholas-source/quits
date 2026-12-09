import { describe, expect, it } from 'vitest'
import { readScan } from '@/features/scan/read-scan'

const token =
  'AeKExn4W3CxkCX6lvkMQT_Te5yRVFfwKs0v5jFUOouE25mjfExK1_ccYaIS51jIGEAZFukW4g-F83e9SFEx5lwkAAAAAAAAdTAAAAAAAU7QhaxhhExP7fwadU1TZ0jU9eQWfREw'

describe('readScan', () => {
  it('opens the checkout for a Quits till code', () => {
    expect(readScan(`solana:https://quits-flax.vercel.app/pay/${token}`)).toEqual({ kind: 'pay', token })
    expect(readScan(` https://quits-flax.vercel.app/pay/${token}\n`)).toEqual({ kind: 'pay', token })
  })

  it('names another app’s Solana Pay code instead of opening it', () => {
    const r = readScan('solana:GFEZ1111111111111111111111111111111111111?amount=1&spl-token=EPjF')
    expect(r).toMatchObject({ kind: 'other' })
    expect(r.kind === 'other' && r.message).toContain('Solana Pay code from another app')
  })

  it('says so when the code is not a payment at all', () => {
    expect(readScan('https://example.com/menu')).toMatchObject({ kind: 'other' })
    expect(readScan('')).toMatchObject({ kind: 'other' })
  })
})
