import { describe, expect, it, vi } from 'vitest'

vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: vi.fn(), setItem: vi.fn() } }))

const { cleanShopName } = await import('@/features/shop/shop-name')

describe('cleanShopName', () => {
  it('cleans the name the way the server signs it', () => {
    expect(cleanShopName('  Chika   Barbers ')).toEqual({ ok: true, name: 'Chika Barbers' })
    expect(cleanShopName('Iya Bọ́lá Foods')).toEqual({ ok: true, name: 'Iya Bọ́lá Foods'.normalize('NFC') })
  })

  it('refuses a blank name, one too long, and hidden characters', () => {
    expect(cleanShopName('   ').ok).toBe(false)
    expect(cleanShopName('a'.repeat(33))).toEqual({ ok: false, reason: 'Keep it to 32 characters.' })
    expect(cleanShopName('Ọ'.repeat(22)).ok).toBe(false) // 22 characters but 66 bytes
    expect(cleanShopName('é'.repeat(31) + 'a').ok).toBe(true) // 63 bytes
    expect(cleanShopName('Shop‮evil').ok).toBe(false)
  })
})
