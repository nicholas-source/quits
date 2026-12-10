import { afterEach, describe, expect, it, vi } from 'vitest'
import { timed } from '../lib/chain.js'

describe('timed: every chain read has a deadline', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('turns an RPC call that never answers into an error at the deadline', async () => {
    vi.useFakeTimers()
    const hung = new Promise<number>(() => {})
    const result = timed(hung, 'balance', 8000)
    const caught = result.catch((e: unknown) => e)
    await vi.advanceTimersByTimeAsync(7999)
    let settled = false
    void result.then(
      () => (settled = true),
      () => (settled = true),
    )
    await Promise.resolve()
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(await caught).toEqual(new Error('balance timed out after 8s'))
  })

  it('passes an answer through and leaves no timer behind', async () => {
    vi.useFakeTimers()
    await expect(timed(Promise.resolve(42), 'balance', 8000)).resolves.toBe(42)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('passes an RPC error through unchanged', async () => {
    await expect(timed(Promise.reject(new Error('429 Too Many Requests')), 'balance', 50)).rejects.toThrow(
      '429 Too Many Requests',
    )
  })
})
