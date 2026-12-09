// A charge is stateless: everything the payment needs travels in a short token that the server
// signs with CHARGE_SECRET, so a customer cannot change the price or the shop it pays.
//
// Token v2 = base64url( 2 | merchant[32] | reference[32] | naira u64 | usdcMicro u64 | expires u32 |
//                       shopLen u8 | shop UTF-8[shopLen] | mac[16] )
// 102 bytes (136 characters) with no shop name, 166 at most (a 64-byte name). Version 1 tokens,
// without the name byte, are still read: a paid charge stays checkable.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { PublicKey } from '@solana/web3.js'

const VERSION = 2
const FIXED = 1 + 32 + 32 + 8 + 8 + 4
const MAC = 16
export const CHARGE_TTL_S = 120
/** A shop name is at most this many characters and UTF-8 bytes. */
export const SHOP_MAX_CHARS = 32
export const SHOP_MAX_BYTES = 64

export type Charge = {
  merchant: string
  reference: string
  naira: bigint
  usdcMicro: bigint
  /** Unix seconds. */
  expires: number
  /** The name the shop gave itself, as the shop typed it. '' when it gave none. Not verified by anyone. */
  shop: string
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

/**
 * A shop name as the till sent it: trimmed, inner spaces collapsed, NFC. Absent or blank is ''.
 * null when it can't be printed: too long, or carrying control or invisible format characters.
 */
export function parseShopName(value: unknown): string | null {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') return null
  const name = value.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/u.test(name)) return null
  if ([...name].length > SHOP_MAX_CHARS || Buffer.byteLength(name, 'utf8') > SHOP_MAX_BYTES) return null
  return name
}

export function encodeCharge(c: Charge, env = process.env): string {
  const shop = Buffer.from(c.shop, 'utf8')
  if (shop.length > SHOP_MAX_BYTES) throw new Error('shop name too long')
  const body = Buffer.alloc(FIXED + 1 + shop.length)
  body.writeUInt8(VERSION, 0)
  new PublicKey(c.merchant).toBuffer().copy(body, 1)
  new PublicKey(c.reference).toBuffer().copy(body, 33)
  body.writeBigUInt64BE(c.naira, 65)
  body.writeBigUInt64BE(c.usdcMicro, 73)
  body.writeUInt32BE(c.expires, 81)
  body.writeUInt8(shop.length, FIXED)
  shop.copy(body, FIXED + 1)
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
  const version = raw.length > 0 ? raw.readUInt8(0) : 0
  let size: number
  if (version === 1) size = FIXED
  else if (version === 2 && raw.length > FIXED) size = FIXED + 1 + raw.readUInt8(FIXED)
  else throw new ChargeError('malformed')
  if (raw.length !== size + MAC || size > FIXED + 1 + SHOP_MAX_BYTES) throw new ChargeError('malformed')
  const body = raw.subarray(0, size)
  if (!timingSafeEqual(raw.subarray(size), mac(body, secret(env)))) throw new ChargeError('forged')
  const shop = version === 2 ? body.subarray(FIXED + 1).toString('utf8') : ''
  const charge: Charge = {
    merchant: new PublicKey(body.subarray(1, 33)).toBase58(),
    reference: new PublicKey(body.subarray(33, 65)).toBase58(),
    naira: body.readBigUInt64BE(65),
    usdcMicro: body.readBigUInt64BE(73),
    expires: body.readUInt32BE(81),
    shop,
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
