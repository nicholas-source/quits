import AsyncStorage from '@react-native-async-storage/async-storage'
import { useEffect, useSyncExternalStore } from 'react'

/** The server's limits (server/lib/charge.ts): the name is signed into every code the till prints. */
export const SHOP_MAX_CHARS = 32
const SHOP_MAX_BYTES = 64

export type CleanName = { ok: true; name: string } | { ok: false; reason: string }

function utf8Length(s: string): number {
  let n = 0
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0
    n += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4
  }
  return n
}

/** A shop name the way the server will sign it: NFC, inner spaces collapsed, trimmed. Same rules. */
export function cleanShopName(input: string): CleanName {
  const name = input.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (name === '') return { ok: false, reason: 'Type the name customers know your shop by.' }
  if (/[\p{Cc}\p{Cf}\p{Co}\p{Cn}]/u.test(name))
    return { ok: false, reason: 'Use letters, numbers and punctuation only.' }
  if ([...name].length > SHOP_MAX_CHARS || utf8Length(name) > SHOP_MAX_BYTES)
    return { ok: false, reason: `Keep it to ${SHOP_MAX_CHARS} characters.` }
  return { ok: true, name }
}

// One name per wallet, kept on this phone. A different wallet starts unnamed.
const key = (address: string) => `quits.shop-name.${address}`
const names = new Map<string, string | null>()
const loading = new Set<string>()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

async function load(address: string) {
  if (names.has(address) || loading.has(address)) return
  loading.add(address)
  let stored: string | null = null
  try {
    stored = await AsyncStorage.getItem(key(address))
  } catch {
    // Unreadable storage is treated as no name: the till asks again rather than guess.
  }
  const clean = stored === null ? null : cleanShopName(stored)
  names.set(address, clean?.ok ? clean.name : null)
  loading.delete(address)
  emit()
}

/** Saves the name for this wallet. Throws if storage refuses, so the screen can say so. */
export async function saveShopName(address: string, input: string): Promise<string> {
  const clean = cleanShopName(input)
  if (!clean.ok) throw new Error(clean.reason)
  await AsyncStorage.setItem(key(address), clean.name)
  names.set(address, clean.name)
  emit()
  return clean.name
}

/**
 * The shop's name for this wallet: a string once named, null if never named, undefined while it
 * is being read (or with no wallet).
 */
export function useShopName(address: string | undefined): string | null | undefined {
  const name = useSyncExternalStore(
    subscribe,
    () => (address ? names.get(address) : undefined),
    () => undefined, // nothing is stored on a server render
  )
  useEffect(() => {
    if (address) void load(address)
  }, [address])
  return name
}
