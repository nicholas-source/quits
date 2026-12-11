import { describe, expect, it } from 'vitest'
import {
  formatNaira,
  formatPremium,
  formatRate,
  formatBound,
  formatToken,
  formatUsdc,
  MAX_NAIRA_DIGITS,
  parseDecimal,
  pressKey,
  usdcMicroForNaira,
} from '@/utils/money'

describe('parseDecimal', () => {
  it('splits a decimal into integer and scale', () => {
    expect(parseDecimal('1367.2564963439627')).toEqual({ int: 13672564963439627n, scale: 13 })
    expect(parseDecimal('1500')).toEqual({ int: 1500n, scale: 0 })
  })

  it('refuses exponents, signs, blanks and stray characters', () => {
    for (const bad of ['1e3', '-5', '', '.5', '5.', '1,500', ' 5', 'NaN']) {
      expect(() => parseDecimal(bad)).toThrow()
    }
  })
})

describe('usdcMicroForNaira', () => {
  it('converts at the live rate shape Coingecko returns', () => {
    // 7500 / 1367.2564963439627 = 5.4854379…  → rounded up to the micro
    expect(usdcMicroForNaira(7500n, '1367.2564963439627')).toBe(5_485_438n)
  })

  it('is exact when the division is exact', () => {
    expect(usdcMicroForNaira(1500n, '1500')).toBe(1_000_000n)
    expect(usdcMicroForNaira(3000n, '1500.0')).toBe(2_000_000n)
  })

  it('rounds up, so the shop is never short', () => {
    // 1 / 3 USDC = 0.333333… → 333,334 micro
    expect(usdcMicroForNaira(1n, '3')).toBe(333_334n)
    expect(usdcMicroForNaira(1n, '3') * 3n).toBeGreaterThanOrEqual(1_000_000n)
  })

  it('handles the largest price the till accepts without losing precision', () => {
    const max = BigInt('9'.repeat(MAX_NAIRA_DIGITS))
    expect(usdcMicroForNaira(max, '1367.2564963439627')).toBe(731_391_660_361n)
  })

  it('returns zero for a zero price', () => {
    expect(usdcMicroForNaira(0n, '1367.25')).toBe(0n)
  })

  it('refuses a zero rate, a negative price and a malformed rate', () => {
    expect(() => usdcMicroForNaira(100n, '0')).toThrow('rate is zero')
    expect(() => usdcMicroForNaira(100n, '0.000')).toThrow('rate is zero')
    expect(() => usdcMicroForNaira(-1n, '1500')).toThrow('negative price')
    expect(() => usdcMicroForNaira(100n, '1.5e3')).toThrow()
  })
})

describe('formatting', () => {
  it('formats naira with grouping and no decimals', () => {
    expect(formatNaira(0n)).toBe('₦0')
    expect(formatNaira(7500n)).toBe('₦7,500')
    expect(formatNaira(999_999_999n)).toBe('₦999,999,999')
  })

  it('formats every micro-USDC, padding small amounts', () => {
    expect(formatUsdc(5_485_438n)).toBe('5.485438')
    expect(formatUsdc(1n)).toBe('0.000001')
    expect(formatUsdc(0n)).toBe('0.000000')
    expect(formatUsdc(1_234_567_000_000n)).toBe('1,234,567.000000')
  })

  it('formats a rate to two places, rounding half up', () => {
    expect(formatRate('1367.2564963439627')).toBe('1,367.26')
    expect(formatRate('1367.254')).toBe('1,367.25')
    expect(formatRate('1367.255')).toBe('1,367.26')
    expect(formatRate('1500')).toBe('1,500.00')
    expect(formatRate('0.5')).toBe('0.50')
    expect(formatRate('1367.999')).toBe('1,368.00')
  })
})

describe('pressKey', () => {
  const d = (digit: string) => ({ kind: 'digit' as const, digit })

  it('appends digits and double zero', () => {
    expect(pressKey('', d('7'))).toBe('7')
    expect(pressKey('75', { kind: 'double-zero' })).toBe('7500')
  })

  it('refuses a leading zero', () => {
    expect(pressKey('', d('0'))).toBeNull()
    expect(pressKey('', { kind: 'double-zero' })).toBeNull()
  })

  it('refuses a press past the digit cap, including a double zero that would cross it', () => {
    const full = '9'.repeat(MAX_NAIRA_DIGITS)
    expect(pressKey(full, d('1'))).toBeNull()
    expect(pressKey(full.slice(1), { kind: 'double-zero' })).toBeNull()
    expect(pressKey(full.slice(1), d('0'))).toBe(full.slice(1) + '0')
  })

  it('deletes, and refuses a delete on an empty entry', () => {
    expect(pressKey('750', { kind: 'delete' })).toBe('75')
    expect(pressKey('', { kind: 'delete' })).toBeNull()
  })

  it('refuses a malformed digit', () => {
    expect(pressKey('1', d('a'))).toBeNull()
    expect(pressKey('1', d(''))).toBeNull()
  })
})

describe('formatToken', () => {
  it('shows every base unit up to six places, without trailing zeros', () => {
    expect(formatToken(45_020_311n, 6)).toBe('45.020311')
    expect(formatToken(73_095n, 6)).toBe('0.073095')
    expect(formatToken(1_234_567_891n, 9)).toBe('1.234568')
    expect(formatToken(288_780_100_000n, 5)).toBe('2,887,801')
    expect(formatToken(40_000_000n, 9)).toBe('0.04')
    expect(formatToken(7n, 0)).toBe('7')
  })

  it('keeps five significant digits below 1, so a quote agrees with its bound', () => {
    expect(formatToken(1_243_712n, 9)).toBe('0.0012437')
    expect(formatToken(24_123_456n, 9)).toBe('0.024123')
  })

  it('still takes an explicit precision', () => {
    expect(formatToken(45_020_350n, 6, 4)).toBe('45.0204')
  })

  it('never shows a real payment as zero', () => {
    expect(formatToken(12n, 9)).toBe('0.000000012')
  })
})

describe('formatPremium', () => {
  it('names the side of the market', () => {
    expect(formatPremium(31)).toBe('0.31% above')
    expect(formatPremium(-12)).toBe('0.12% below')
    expect(formatPremium(250)).toBe('2.50% above')
    expect(formatPremium(0)).toBe('at market')
  })
})

describe('formatBound', () => {
  it('shows the bound at the first precision that differs from the quote', () => {
    // 0.0012000 SOL quoted, 0.001206 at most: shown at the quote's own precision, they differ.
    expect(formatBound(1_200_000n, 1_206_000n, 9)).toEqual({ amount: '0.001206', pct: '0.50%' })
    // 0.0012437 quoted, 0.0012500 at most: the same five significant digits tell them apart.
    expect(formatBound(1_243_712n, 1_250_000n, 9)).toEqual({ amount: '0.00125', pct: '0.51%' })
  })
  it('rounds the bound up, never down', () => {
    expect(formatBound(1_200_000n, 1_214_901n, 9)).toEqual({ amount: '0.001215', pct: '1.25%' })
  })
  it('keeps the quote\'s precision when they already differ, and rounds the margin up', () => {
    expect(formatBound(45_020_311n, 45_470_514n, 6)).toEqual({ amount: '45.470514', pct: '1.00%' })
    expect(formatBound(1_000_000n, 1_000_001n, 6)).toEqual({ amount: '1.000001', pct: '0.01%' })
  })
  it('stops at the token decimals', () => {
    expect(formatBound(100n, 101n, 2)).toEqual({ amount: '1.01', pct: '1.00%' })
  })
})
