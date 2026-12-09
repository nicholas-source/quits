import { tokenFromLink } from '@/features/checkout/checkout-client'

export type Scan =
  | { kind: 'pay'; token: string }
  /** Not a Quits code: what to tell the customer while the camera keeps looking. */
  | { kind: 'other'; message: string }

/**
 * What a scanned QR code is. Only a Quits charge opens the checkout; the checkout itself then
 * checks the charge's seal and expiry with the server, so nothing here trusts the code's contents.
 */
export function readScan(data: string): Scan {
  const token = tokenFromLink(data)
  if (token) return { kind: 'pay', token }
  if (/^solana:/i.test(data.trim()))
    return {
      kind: 'other',
      message: 'This is a Solana Pay code from another app. Quits pays only codes from a Quits till.',
    }
  return { kind: 'other', message: 'This isn’t a payment code. Point the camera at the code on the shop’s till.' }
}
