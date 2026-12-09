// The checkout's token ledger: every token a customer holds, and whether it can pay this charge.
// A token marked payable has passed the same payWith that /pay runs, simulation included, so the
// ledger never offers a payment the server would then refuse. The rest say why, with the numbers.

import {
  type Chain,
  type Deps,
  FALLBACK_ORDER,
  FEE_RESERVE,
  payWith,
  type Refusal,
  type Upstream,
  USDC,
  WSOL,
} from './build-payment.js'
import type { Charge } from './charge.js'
import type { MarketPrice } from './fairness.js'
import type { TokenInfo } from './market.js'

/** How many holdings get the full check (a Jupiter route and a simulation each). */
export const MAX_CHECKED = 6
/**
 * At most this many holdings are priced (two Coingecko calls each for prices and names, sent at
 * once). A wallet holding hundreds of tokens otherwise spends the whole budget on prices.
 */
export const MAX_PRICED = 50
/** At most this many lines are shown; the smallest refused holdings drop off. */
export const MAX_LINES = 12
/**
 * The whole ledger answers within this, so the checkout (which waits 20 s) never times out on a
 * wallet with many tokens. A route still being checked at the deadline is listed as not checked,
 * and is checked in full by /pay if the customer chooses it.
 */
export const BUDGET_MS = 10_000

export type LedgerDeps = Deps & {
  prices(mints: string[]): Promise<Map<string, MarketPrice | null>>
  info(mints: string[]): Promise<Map<string, TokenInfo>>
  budgetMs?: number
}

const LATE = Symbol('late')
type Late = typeof LATE

/** One deadline for the whole request: every step waits only for the time that is left. */
function deadline(ms: number) {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<Late>((resolve) => {
    timer = setTimeout(() => resolve(LATE), ms)
  })
  return {
    within: <T>(p: Promise<T>): Promise<T | Late> => Promise.race([p, late]),
    clear: () => clearTimeout(timer),
  }
}

export type Verdict =
  | { ok: true; need: string; maxIn: string; premiumBps: number; message: string }
  | { ok: false; reason: Refusal | Upstream | 'not_checked'; message: string }

export type Line = {
  mint: string
  symbol: string
  name: string
  image: string | null
  decimals: number
  held: string
  /** What the holding is worth in naira at Coingecko's price; null when Coingecko has no price. */
  heldNaira: string | null
  verdict: Verdict
}

export type Ledger =
  | { ok: true; lines: Line[] }
  | { ok: false; error: 'already_paid' | 'rpc_unavailable' | 'coingecko_unavailable'; message: string }

const KNOWN = new Map(FALLBACK_ORDER.map((t) => [t.mint, t.symbol]))

function naira(n: bigint): string {
  return `₦${n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`
}

/** Shares one read per key across the parallel checks, so six routes don't make eighteen RPC calls. */
function sharedReads(chain: Chain): Chain {
  const memo = new Map<string, Promise<unknown>>()
  const once = <T>(key: string, f: () => Promise<T>): Promise<T> => {
    if (!memo.has(key)) memo.set(key, f())
    return memo.get(key) as Promise<T>
  }
  return {
    ...chain,
    referenceUsed: (r) => once(`ref:${r}`, () => chain.referenceUsed(r)),
    lamports: (o) => once(`lam:${o}`, () => chain.lamports(o)),
    accountExists: (a) => once(`acc:${a}`, () => chain.accountExists(a)),
    tokenAccountRent: () => once('rent', () => chain.tokenAccountRent()),
    holding: (o, m) => once(`hold:${o}:${m}`, () => chain.holding(o, m)),
    latestBlockhash: () => once('bh', () => chain.latestBlockhash()),
  }
}

/**
 * Naira value of a base-unit amount at a Coingecko USD price, for ranking and display only. The
 * charge fixes the naira-per-USD rate: its naira price over its USDC amount, at USDC's market price.
 */
function nairaValue(amount: bigint, decimals: number, usd: number, nairaPerUsd: number): bigint {
  const units = Number(amount) / 10 ** decimals
  const v = units * usd * nairaPerUsd
  return Number.isFinite(v) && v > 0 ? BigInt(Math.floor(v)) : 0n
}

export async function ledger(charge: Charge, account: string, d: LedgerDeps): Promise<Ledger> {
  const clock = deadline(d.budgetMs ?? BUDGET_MS)
  try {
    return await build(charge, account, d, clock.within)
  } finally {
    clock.clear()
  }
}

async function build(
  charge: Charge,
  account: string,
  d: LedgerDeps,
  within: <T>(p: Promise<T>) => Promise<T | Late>,
): Promise<Ledger> {
  const chain = sharedReads(d.chain)
  const deps: Deps = { ...d, chain }

  let lamports: bigint
  let tokens: Awaited<ReturnType<Chain['holdings']>>
  let accountRent: bigint
  try {
    // The paid check and the wallet reads don't depend on each other, so they run together.
    const read = await within(
      Promise.all([
        chain.referenceUsed(charge.reference),
        chain.lamports(account),
        chain.holdings(account),
        chain.tokenAccountRent(),
      ]),
    )
    if (read === LATE)
      return { ok: false, error: 'rpc_unavailable', message: 'Reading your wallet took too long. Try again.' }
    if (read[0]) return { ok: false, error: 'already_paid', message: 'This sale has already been paid.' }
    ;[, lamports, tokens, accountRent] = read
  } catch (e) {
    return { ok: false, error: 'rpc_unavailable', message: `Could not read your wallet: ${String(e)}` }
  }

  // NFTs (0 decimals) and empty accounts can't pay; SOL counts as a holding of wrapped SOL.
  const held = tokens.filter((t) => t.amount > 0n && t.decimals > 0 && t.mint !== WSOL)
  if (lamports > 0n) held.push({ mint: WSOL, account, amount: lamports, decimals: 9, frozen: false })
  if (held.length === 0) return { ok: true, lines: [] }
  // USDC, SOL and the well-known tokens are priced first; past MAX_PRICED a holding is not checked.
  const known = (m: string) => (m === USDC || KNOWN.has(m) ? 1 : 0)
  held.sort((a, b) => known(b.mint) - known(a.mint))
  const unpriced = new Set(held.slice(MAX_PRICED).map((h) => h.mint))
  const priced = held.slice(0, MAX_PRICED).map((h) => h.mint)

  // Names are nice to have; a Coingecko hiccup or a late answer only costs the logos.
  const infoRead = within(d.info(priced)).catch((): Late => LATE)
  let prices: Map<string, MarketPrice | null>
  try {
    const p = await within(d.prices([...priced, USDC]))
    if (p === LATE)
      return {
        ok: false,
        error: 'coingecko_unavailable',
        message: 'Coingecko took too long to answer, so no token can be checked. Try again.',
      }
    prices = p
  } catch (e) {
    return {
      ok: false,
      error: 'coingecko_unavailable',
      message: `Coingecko did not answer, so no token can be checked: ${String(e)}`,
    }
  }
  const named = await infoRead
  const info = named === LATE ? new Map<string, TokenInfo>() : named

  const usdcUsd = prices.get(USDC)?.usd ?? 1
  const nairaPerUsd = Number(charge.naira) / ((Number(charge.usdcMicro) / 1e6) * usdcUsd)

  const rows = held.map((h) => {
    const meta = info.get(h.mint)
    const symbol = KNOWN.get(h.mint) ?? meta?.symbol ?? `${h.mint.slice(0, 4)}…`
    const price = prices.get(h.mint) ?? null
    // SOL keeps back what the network fee and the shop's account rent may take.
    const spendable = h.mint === WSOL ? h.amount - FEE_RESERVE - accountRent : h.amount
    const value =
      h.mint === USDC
        ? (h.amount * charge.naira) / charge.usdcMicro
        : price
          ? nairaValue(spendable > 0n ? spendable : 0n, h.decimals, price.usd, nairaPerUsd)
          : null
    return {
      h,
      symbol,
      name: h.mint === WSOL ? 'Solana' : (meta?.name ?? symbol),
      image: meta?.image ?? null,
      price,
      value,
    }
  })

  type Row = (typeof rows)[number]
  const line = (r: Row, verdict: Verdict): Line => ({
    mint: r.h.mint,
    symbol: r.symbol,
    name: r.name,
    image: r.image,
    decimals: r.h.decimals,
    held: r.h.amount.toString(),
    heldNaira: r.value === null ? null : r.value.toString(),
    verdict,
  })

  const out: Line[] = []
  const candidates: Row[] = []
  for (const r of rows) {
    if (unpriced.has(r.h.mint)) {
      out.push(
        line(r, {
          ok: false,
          reason: 'not_checked',
          message: `Not checked: Quits prices up to ${MAX_PRICED} tokens per wallet. Choose it to check its route.`,
        }),
      )
    } else if (r.h.mint !== USDC && !r.price) {
      out.push(
        line(r, {
          ok: false,
          reason: 'no_market_price',
          message: `Coingecko has no market price for ${r.symbol}, so Quits can't check a route for it.`,
        }),
      )
    } else if (r.value !== null && r.value * 100n < charge.naira * 98n) {
      // Clearly short of the price at market value: no route needed to say so.
      out.push(
        line(r, {
          ok: false,
          reason: 'insufficient_funds',
          message: `You hold about ${naira(r.value)} of ${r.symbol}; this sale is ${naira(charge.naira)}.`,
        }),
      )
    } else candidates.push(r)
  }

  // USDC and SOL are what most customers hold, so they are always checked; then the largest holdings.
  const rank = (r: Row) => (r.h.mint === USDC ? 2 : r.h.mint === WSOL ? 1 : 0)
  candidates.sort((a, b) => rank(b) - rank(a) || Number((b.value ?? 0n) - (a.value ?? 0n)))
  const checked = candidates.slice(0, MAX_CHECKED)
  for (const r of candidates.slice(MAX_CHECKED)) {
    out.push(
      line(r, {
        ok: false,
        reason: 'not_checked',
        message: 'Not checked yet. Choose it to check its route.',
      }),
    )
  }

  const results = await Promise.all(
    checked.map((r) => within(payWith(charge, account, r.h.mint, deps, r.symbol))),
  )
  for (const [i, res] of results.entries()) {
    const r = checked[i] as Row
    if (res === LATE) {
      out.push(
        line(r, {
          ok: false,
          reason: 'not_checked',
          message: 'Not checked in time. Choose it to check its route.',
        }),
      )
      continue
    }
    if (!res.ok && res.error === 'already_paid')
      return { ok: false, error: 'already_paid', message: res.message }
    out.push(
      line(
        r,
        res.ok
          ? {
              ok: true,
              need: res.inAmount,
              maxIn: res.maxIn,
              premiumBps: res.premiumBps,
              message: res.message,
            }
          : { ok: false, reason: res.error, message: res.message },
      ),
    )
  }

  // Payable first, cheapest against the market first; then refusals, largest holding first.
  out.sort((a, b) => {
    if (a.verdict.ok !== b.verdict.ok) return a.verdict.ok ? -1 : 1
    if (a.verdict.ok && b.verdict.ok) return a.verdict.premiumBps - b.verdict.premiumBps
    return Number(BigInt(b.heldNaira ?? '0') - BigInt(a.heldNaira ?? '0'))
  })
  return { ok: true, lines: out.slice(0, MAX_LINES) }
}
