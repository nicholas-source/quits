// A charge is stateless: everything the payment needs travels in a short token that the server
// signs with CHARGE_SECRET, so a customer cannot change the price or the shop it pays.
//
// Token = base64url( v1 | merchant[32] | reference[32] | naira u64 | usdcMicro u64 | expires u32 | mac[16] )
// 1 + 32 + 32 + 8 + 8 + 4 + 16 = 101 bytes → 135 characters, small enough for a sparse QR.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { PublicKey } from '@solana/web3.js'

const VERSION = 1
const BODY = 1 + 32 + 32 + 8 + 8 + 4
const MAC = 16
export const CHARGE_TTL_S = 120

export type Charge = {
  merchant: string
  reference: string
  naira: bigint
  usdcMicro: bigint
  /** Unix seconds. */
  expires: number
}

function secret(env = process.env): Buffer {
  const s = env.CHARGE_SECRET
  if (!s || s.length < 32) throw new Error('CHARGE_SECRET is not configured')
  return Buffer.from(s, 'utf8')
}

function mac(body: Buffer, key: Buffer): Buffer {
  return createHmac('sha256', key).update(body).digest().subarray(0, MAC)
}

export function newReference(): string {
  return new PublicKey(randomBytes(32)).toBase58()
}

export function encodeCharge(c: Charge, env = process.env): string {
  const body = Buffer.alloc(BODY)
  body.writeUInt8(VERSION, 0)
  new PublicKey(c.merchant).toBuffer().copy(body, 1)
  new PublicKey(c.reference).toBuffer().copy(body, 33)
  body.writeBigUInt64BE(c.naira, 65)
  body.writeBigUInt64BE(c.usdcMicro, 73)
  body.writeUInt32BE(c.expires, 81)
  return Buffer.concat([body, mac(body, secret(env))]).toString('base64url')
}

export class ChargeError extends Error {
  constructor(readonly code: 'malformed' | 'forged' | 'expired') {
    super(code)
  }
}

/** Decodes and authenticates a token, whatever its age (a paid charge stays checkable). Throws ChargeError. */
export function readCharge(token: string, env = process.env): Charge {
  if (!/^[A-Za-z0-9_-]+$/.test(token)) throw new ChargeError('malformed')
  const raw = Buffer.from(token, 'base64url')
  if (raw.length !== BODY + MAC || raw.readUInt8(0) !== VERSION) throw new ChargeError('malformed')
  const body = raw.subarray(0, BODY)
  if (!timingSafeEqual(raw.subarray(BODY), mac(body, secret(env)))) throw new ChargeError('forged')
  const charge: Charge = {
    merchant: new PublicKey(body.subarray(1, 33)).toBase58(),
    reference: new PublicKey(body.subarray(33, 65)).toBase58(),
    naira: body.readBigUInt64BE(65),
    usdcMicro: body.readBigUInt64BE(73),
    expires: body.readUInt32BE(81),
  }
  return charge
}

/** Decodes and authenticates a token for payment. Throws ChargeError; an expired charge is refused at `now`. */
export function decodeCharge(token: string, now = Date.now(), env = process.env): Charge {
  const charge = readCharge(token, env)
  if (now / 1000 > charge.expires) throw new ChargeError('expired')
  return charge
}

/** A base58 address of 32 bytes, or null. */
export function parseAddress(value: unknown): string | null {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44) return null
  try {
    return new PublicKey(value).toBase58() === value ? value : null
  } catch {
    return null
  }
}

/** The Solana Pay transaction-request link. No query string, so per the spec it is not URL-encoded. */
export function payLink(origin: string, token: string): string {
  return `solana:${origin}/pay/${token}`
}
