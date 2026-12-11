import { describe, expect, it } from 'vitest'
import { explorerTx, shareText } from './receipt-share'

// The first sale from the app on mainnet (E-006): ₦100 paid in SOL, the shop got 73,263 micro-USDC.
const SIG = '4duo8zHfxPBjgxtZEKX1zFVVpSiyRwYLnS7caMeZ4GSxDkgEhhttauqhZHVRD2XaZiXKPJ4xwuejZ6Bnw7KYbjmi'
const sale = {
  state: 'confirmed' as const,
  signature: SIG,
  usdcMicro: 73_263n,
  payer: 'payer',
  confirmedAt: null,
  paid: { symbol: 'SOL', amount: 1_172_818n, decimals: 9 },
  premiumBps: -13,
}

describe('shareText', () => {
  it('carries the price, what was paid, the exact USDC and the explorer link', () => {
    expect(shareText(100n, sale, '14:02')).toBe(
      [
        'Quits receipt: ₦100 paid in full',
        'Paid with 0.0011728 SOL',
        'Shop received 0.073263 USDC',
        'Confirmed on Solana at 14:02',
        `Verify: https://explorer.solana.com/tx/${SIG}`,
      ].join('\n'),
    )
  })

  it('leaves out the paid line when the transaction did not say, and the time when unknown', () => {
    const text = shareText(7_500n, { ...sale, paid: null }, null)
    expect(text).not.toContain('Paid with')
    expect(text).toContain('Quits receipt: ₦7,500 paid in full')
    expect(text).toContain('Confirmed on Solana\n')
  })

  it('links the transaction on the Solana Explorer', () => {
    expect(explorerTx(SIG)).toBe(`https://explorer.solana.com/tx/${SIG}`)
  })
})
