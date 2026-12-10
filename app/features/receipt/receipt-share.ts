import { PayStatus } from '@/features/charge/status-client'
import { formatNaira, formatToken, formatUsdc } from '@/utils/money'

type Confirmed = Extract<PayStatus, { state: 'confirmed' }>

export function explorerTx(signature: string): string {
  return `https://explorer.solana.com/tx/${signature}`
}

/**
 * The receipt as plain text for Android's share sheet. Every figure is the one on the receipt: the
 * naira price, what left the payer's wallet, the exact USDC the shop received, and a link anyone can
 * open to check the transaction themselves.
 */
export function shareText(naira: bigint, status: Confirmed, at: string | null): string {
  return [
    `Quits receipt: ${formatNaira(naira)} paid in full`,
    ...(status.paid ? [`Paid with ${formatToken(status.paid.amount, status.paid.decimals)} ${status.paid.symbol}`] : []),
    `Shop received ${formatUsdc(status.usdcMicro)} USDC`,
    `Confirmed on Solana${at ? ` at ${at}` : ''}`,
    `Verify: ${explorerTx(status.signature)}`,
  ].join('\n')
}
