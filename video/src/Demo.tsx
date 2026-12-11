import { useEffect, useState, type ReactNode } from 'react'
import {
  AbsoluteFill,
  continueRender,
  delayRender,
  Easing,
  Html5Audio,
  Img,
  interpolate,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
} from 'remotion'

export const FPS = 30
const s = (sec: number) => Math.round(sec * FPS)

// The app's own palette and type (constants/theme.ts, night).
const BG = '#0b0907'
const INK = '#F6F1E9'
const TEXT2 = '#B9AFA2'
const EMBER = '#FF5A1F'
const EDGE = '#2a241e'
const OUT = Easing.out(Easing.cubic)
const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const

/** A line on a full-resolution screenshot, as fractions of its height (and width, to crop the callout). */
type Focus = { top: number; bottom: number; at?: number; l?: number; r?: number; noCallout?: boolean; src?: string }

/** Videos are the phone's own recordings (576x1280 after the pillarbox crop), stills are 1080x2400
 *  screenshots. Either can outline a line; the callout always reads from a full-resolution still. */
type Shot =
  | { kind: 'video'; src: string; sec: number; clipSec: number; contain?: boolean; focus?: Focus }
  | { kind: 'still'; src: string; sec: number; focus?: Focus }

type Beat = { id: string; sec: number; caption: string; sub: string; shots?: Shot[]; card?: 'built'; pair?: [string, string]; close?: true }

const v = (src: string, sec: number, clipSec: number, extra: { contain?: boolean; focus?: Focus } = {}): Shot => ({ kind: 'video', src, sec, clipSec, ...extra })
const st = (src: string, sec: number, focus?: Focus): Shot => ({ kind: 'still', src, sec, focus })

const BEATS: Beat[] = [
  {
    id: 'b01', sec: 8.6,
    caption: 'A till that prices in naira.',
    sub: 'Quits on Android, on a real phone, paid on Solana mainnet.',
    shots: [v('captures/b01-type.mp4', 8.6, 8.2)],
  },
  {
    id: 'b02', sec: 11.4,
    caption: 'Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn’t happen.',
    sub: '₦7,500 becomes exactly 5.474943 USDC at Coingecko’s rate. The price holds for two minutes.',
    shots: [
      v('captures/b02-slip.mp4', 9.8, 9.77, { focus: { top: 0.405, bottom: 0.45, at: 6.2, l: 0.12, r: 0.88, src: 'stills/b02-slip.png' } }),
      st('stills/b02-slip-last.png', 1.6, { top: 0.405, bottom: 0.45, at: -1, l: 0.12, r: 0.88, src: 'stills/b02-slip.png' }),
    ],
  },
  {
    id: 'b03', sec: 9.8,
    caption: 'The customer opens the charge and connects their wallet.',
    sub: 'Solflare connects over Mobile Wallet Adapter. Every token the customer holds is checked against the Coingecko market before anything is signed.',
    shots: [v('captures/b03-connect.mp4', 9.8, 7.47)],
  },
  {
    id: 'b04', sec: 17.8,
    caption: 'A thin market is refused.',
    sub: 'A ₦100 sale. JOBCOIN traded $42,750 in 24 hours, under Quits’ $100,000 minimum. Nothing was signed.',
    shots: [
      v('captures/b04-list.mp4', 2.6, 2.6),
      st('stills/b04-refusal.png', 11.4, { top: 0.705, bottom: 0.832, at: 2.2, l: 0.04, r: 0.96 }),
      st('stills/b04-refusal.png', 3.8, { top: 0.236, bottom: 0.282, at: 0, l: 0.04, r: 0.96 }),
    ],
  },
  {
    id: 'b05', sec: 14,
    caption: 'WIF passes the market check.',
    sub: 'Back to the ₦7,500 sale. The shop’s amount is fixed; only the WIF can move, up to the limit on the slip.',
    shots: [v('captures/b05-wif.mp4', 5.4, 5.4), st('stills/b05-wif-slip.png', 8.6, { top: 0.385, bottom: 0.605, at: 0.8, l: 0.045, r: 0.955 })],
  },
  {
    id: 'b06', sec: 8.3,
    caption: 'One signature.',
    sub: 'Solflare signs one transaction that swaps the WIF and pays the shop.',
    shots: [v('captures/b06-sign.mp4', 8.3, 9, { contain: true })],
  },
  {
    id: 'b07', sec: 8.9,
    caption: 'Paid in full, only after the chain confirms.',
    sub: 'Quoted 47.491465 WIF, paid 47.524094, inside the 47.728923 limit. The shop’s 5.474943 USDC is read back from Solana.',
    shots: [v('captures/b07-paid.mp4', 4.4, 4.4), st('stills/b07-customer-receipt.png', 4.5, { top: 0.525, bottom: 0.66, at: 0.6, l: 0.045, r: 0.955 })],
  },
  {
    id: 'b08', sec: 10.7,
    caption: 'The shop’s sales are read from the chain.',
    sub: '₦7,500, paid in WIF, 5.474943 USDC received.',
    shots: [st('stills/b08-sales.png', 3.9), st('stills/b08-shop-receipt.png', 6.8, { top: 0.525, bottom: 0.66, at: 0.8, l: 0.045, r: 0.955 })],
  },
  {
    id: 'b09', sec: 8.2,
    caption: 'Every failure says so.',
    sub: 'An expired price, and a wallet that didn’t send. Captured on the test emulator.',
    pair: ['stills/b09-expired.png', 'stills/b09-not-sent.png'],
  },
  { id: 'b10', sec: 12.6, caption: 'How it’s built', sub: '', card: 'built' },
  {
    id: 'b12', sec: 17.8,
    caption: 'On Solana, the shop’s USDC rose by exactly 5.474943.',
    sub: 'The customer’s WIF fell by 47.524094, in one transaction they signed alone.',
    shots: [st('stills/b12-tokens.png', 6.4, { top: 0.178, bottom: 0.405, at: 0.8, l: 0.04, r: 0.96 })],
    close: true,
  },
]
const END = { sec: 6.5, vo: 'b11' }
const CLOSE_AT = 6.4 // beat seconds where the memo replaces the token balances
const THESIS_AT = 10.45 // beat seconds where the voice begins the thesis

const starts: number[] = []
{
  let at = 0
  for (const b of BEATS) {
    starts.push(at)
    at += s(b.sec)
  }
}
const endFrom = BEATS.reduce((n, b) => n + s(b.sec), 0) - 10
export const totalFrames = endFrom + s(END.sec)

function useFonts() {
  const [handle] = useState(() => delayRender('fonts'))
  useEffect(() => {
    const faces = [
      new FontFace('Geist', `url(${staticFile('fonts/Geist_400Regular.ttf')})`, { weight: '400' }),
      new FontFace('Geist', `url(${staticFile('fonts/Geist_500Medium.ttf')})`, { weight: '500' }),
      new FontFace('Geist', `url(${staticFile('fonts/Geist_600SemiBold.ttf')})`, { weight: '600' }),
      new FontFace('Geist Mono', `url(${staticFile('fonts/GeistMono_500Medium.ttf')})`, { weight: '500' }),
    ]
    Promise.all(faces.map((f) => f.load().then(() => document.fonts.add(f)))).then(() => continueRender(handle))
  }, [handle])
}

/** 0→1→0 over a span: in over `inF` frames, out over the last `outF`. */
const fade = (frame: number, len: number, inF = 10, outF = 8) =>
  interpolate(frame, [0, inF, len - outF, len], [0, 1, 1, 0], clamp)
/** An element that arrives at `at` and leaves with its shot. */
const arrive = (frame: number, at: number, len: number) =>
  Math.min(
    interpolate(frame, [at, at + 15], [0, 1], { ...clamp, easing: Easing.bezier(0.33, 0, 0.2, 1) }),
    interpolate(frame, [len - 8, len], [1, 0], clamp),
  )

// Phone screen: 9:20, the Redmi's real shape, the same size in every shot.
const PH = 940
const PW = Math.round((PH * 9) / 20)

function Screen({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: 250,
        top: (1080 - PH) / 2,
        width: PW,
        height: PH,
        borderRadius: 46,
        overflow: 'hidden',
        background: '#000',
        boxShadow: `0 0 0 2px ${EDGE}, 0 40px 120px rgba(0,0,0,.6), 0 0 160px rgba(255,90,31,.10)`,
      }}
    >
      {children}
    </div>
  )
}

function Outline({ f, on }: { f: Focus; on: number }) {
  return (
    <>
      {/* Dim everything but the line that matters; the whole screen stays readable. */}
      <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: `${f.top * 100}%`, background: `rgba(0,0,0,${0.45 * on})` }} />
      <div style={{ position: 'absolute', left: 0, right: 0, top: `${f.bottom * 100}%`, bottom: 0, background: `rgba(0,0,0,${0.45 * on})` }} />
      <div
        style={{
          position: 'absolute',
          left: '2.5%',
          right: '2.5%',
          top: `${f.top * 100}%`,
          height: `${(f.bottom - f.top) * 100}%`,
          borderRadius: 14,
          boxShadow: `0 0 0 3px rgba(255,90,31,${on}), 0 0 40px rgba(255,90,31,${0.35 * on})`,
        }}
      />
    </>
  )
}

function ShotView({ shot, len }: { shot: Shot; len: number }) {
  const frame = useCurrentFrame()
  const f = shot.focus
  const on = f ? arrive(frame, s(f.at ?? 1), len) : 0
  return (
    <Screen>
      {shot.kind === 'video' ? (
        <OffthreadVideo
          src={staticFile(shot.src)}
          muted
          playbackRate={shot.clipSec / shot.sec}
          style={{ width: '100%', height: '100%', objectFit: shot.contain ? 'contain' : 'fill' }}
        />
      ) : (
        <Img src={staticFile(shot.src)} style={{ width: '100%', height: '100%', objectFit: 'fill' }} />
      )}
      {f ? <Outline f={f} on={on} /> : null}
    </Screen>
  )
}

/** The highlighted line, enlarged from the full-resolution screenshot, so it reads at any size. */
const CALLOUT_W = 880
const imgW = (f: Focus) => CALLOUT_W / ((f.r ?? 1) - (f.l ?? 0))
const imgH = (f: Focus) => (imgW(f) * 2400) / 1080
const calloutH = (f: Focus) => Math.round((f.bottom - f.top) * imgH(f))
const hasCallout = (x: Shot) => !!x.focus && !x.focus.noCallout

function Callout({ shot, len }: { shot: Shot; len: number }) {
  const frame = useCurrentFrame()
  const f = shot.focus
  if (!f || f.noCallout) return null
  const src = f.src ?? shot.src
  const at = s((f.at ?? 1) + 0.3)
  const on = arrive(frame, at, len)
  const rise = interpolate(frame, [at, at + 14], [16, 0], { ...clamp, easing: OUT })
  return (
    <div
      style={{
        position: 'absolute',
        left: 820,
        bottom: 110,
        width: CALLOUT_W,
        height: calloutH(f),
        overflow: 'hidden',
        borderRadius: 22,
        opacity: on,
        transform: `translateY(${rise}px)`,
        boxShadow: `0 0 0 3px ${EMBER}, 0 30px 90px rgba(0,0,0,.55)`,
      }}
    >
      <Img
        src={staticFile(src)}
        style={{ position: 'absolute', left: -Math.round((f.l ?? 0) * imgW(f)), top: -Math.round(f.top * imgH(f)), width: imgW(f), height: imgH(f) }}
      />
    </div>
  )
}

function Caption({ beat, len, room = 0 }: { beat: Beat; len: number; room?: number }) {
  const frame = useCurrentFrame()
  const o = fade(frame, len, 10, 8)
  const lift = interpolate(frame, [0, 14], [12, 0], { extrapolateRight: 'clamp', easing: OUT })
  const long = beat.caption.length > 60
  return (
    <div style={{ position: 'absolute', left: 820, right: 150, top: 0, bottom: room, display: 'flex', flexDirection: 'column', justifyContent: 'center', opacity: o, transform: `translateY(${lift}px)` }}>
      <div style={{ fontFamily: 'Geist', fontWeight: 600, fontSize: long ? 50 : 64, lineHeight: 1.08, color: INK, letterSpacing: '-0.02em', textWrap: 'balance' }}>{beat.caption}</div>
      {beat.sub ? (
        <div style={{ marginTop: 28, fontFamily: 'Geist', fontWeight: 400, fontSize: 30, lineHeight: 1.4, color: TEXT2, maxWidth: 860, textWrap: 'pretty' }}>{beat.sub}</div>
      ) : null}
    </div>
  )
}

function Row({ from, via, to, delay, next }: { from: string; via: string; to: string; delay: number; next?: number }) {
  const frame = useCurrentFrame()
  const o = interpolate(frame, [delay, delay + 14], [0, 1], { ...clamp, easing: OUT })
  const lift = interpolate(frame, [delay, delay + 14], [12, 0], { ...clamp, easing: OUT })
  // Once the next row lands, this one steps back so one row is in focus at a time.
  const dim = next === undefined ? 1 : interpolate(frame, [next, next + 14], [1, 0.45], clamp)
  const box = (t: string, hot?: boolean) => (
    <div style={{ flex: 1, padding: '26px 30px', borderRadius: 20, border: `2px solid ${hot ? EMBER : EDGE}`, background: hot ? 'rgba(255,90,31,.08)' : '#15110d', fontFamily: 'Geist', fontWeight: 500, fontSize: 32, color: INK, lineHeight: 1.25 }}>{t}</div>
  )
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 22, opacity: o * dim, transform: `translateY(${lift}px)` }}>
      {box(from)}
      <div style={{ color: TEXT2, fontSize: 40 }}>→</div>
      {box(via, true)}
      <div style={{ color: TEXT2, fontSize: 40 }}>→</div>
      {box(to)}
    </div>
  )
}

function BuiltCard({ len }: { len: number }) {
  const frame = useCurrentFrame()
  // Rows land when the narration names them: "Coingecko" 1.6 s, "Jupiter" 5.2 s, "The wallet" 9.0 s.
  const [r1, r2, r3] = [s(1.6), s(5.2), s(9.0)]
  const foot = interpolate(frame, [s(10.2), s(10.2) + 14], [0, 1], clamp)
  return (
    <AbsoluteFill style={{ padding: '120px 160px', justifyContent: 'center', gap: 36, opacity: fade(frame, len, 10, 8) }}>
      <div style={{ fontFamily: 'Geist', fontWeight: 600, fontSize: 64, color: INK, letterSpacing: '-0.02em', marginBottom: 20 }}>How it’s built</div>
      <Row from="Price in naira" via="Coingecko: the rate, each token’s price, 24 h volume" to="An exact USDC amount" delay={r1} next={r2} />
      <Row from="The customer’s token" via="Jupiter ExactOut swap, one transaction" to="The shop’s USDC account" delay={r2} next={r3} />
      <Row from="The customer’s wallet" via="Solana Mobile Wallet Adapter" to="One signature in Quits" delay={r3} />
      <div style={{ fontFamily: 'Geist', fontSize: 28, color: TEXT2, marginTop: 16, opacity: foot }}>API keys stay on the server, not in the app. Data by Coingecko.</div>
    </AbsoluteFill>
  )
}

function Pair({ srcs, len }: { srcs: [string, string]; len: number }) {
  const frame = useCurrentFrame()
  const h = 820
  const w = Math.round((h * 9) / 20)
  return (
    <AbsoluteFill style={{ opacity: fade(frame, len, 10, 8) }}>
      {srcs.map((src, i) => (
        <div key={src} style={{ position: 'absolute', left: 150 + i * (w + 40), top: (1080 - h) / 2, width: w, height: h, borderRadius: 40, overflow: 'hidden', boxShadow: `0 0 0 2px ${EDGE}, 0 30px 90px rgba(0,0,0,.55)` }}>
          <Img src={staticFile(src)} style={{ width: '100%', height: '100%' }} />
        </div>
      ))}
    </AbsoluteFill>
  )
}

// "fair" in the memo card screenshot (2064x456), as fractions of the image.
const FAIR = { left: 0.6, top: 0.735, width: 0.112, height: 0.15 }

function MemoClose({ len }: { len: number }) {
  const frame = useCurrentFrame()
  const inO = interpolate(frame, [0, 12], [0, 1], clamp)
  const scale = interpolate(frame, [0, s(2.5)], [1, 1.04], { extrapolateRight: 'clamp', easing: OUT })
  const fair = interpolate(frame, [s(1.9), s(1.9) + 12], [0, 1], clamp)
  const thesisAt = s(THESIS_AT - CLOSE_AT)
  const thesis = interpolate(frame, [thesisAt, thesisAt + 14], [0, 1], { ...clamp, easing: OUT })
  const lift = interpolate(frame, [thesisAt, thesisAt + 14], [12, 0], { ...clamp, easing: OUT })
  return (
    <AbsoluteFill style={{ opacity: interpolate(frame, [len - 10, len], [1, 0], clamp) }}>
      <div style={{ position: 'absolute', left: 160, right: 160, top: 150, opacity: inO, transform: `scale(${scale})`, transformOrigin: 'center top' }}>
        <div style={{ position: 'relative' }}>
          <Img src={staticFile('stills/b12-memo.png')} style={{ width: '100%', display: 'block', borderRadius: 18, boxShadow: `0 0 0 2px ${EDGE}, 0 30px 100px rgba(0,0,0,.6)` }} />
          <div
            style={{
              position: 'absolute',
              left: `${FAIR.left * 100}%`,
              top: `${FAIR.top * 100}%`,
              width: `${FAIR.width * 100}%`,
              height: `${FAIR.height * 100}%`,
              borderRadius: 8,
              boxShadow: `0 0 0 3px rgba(255,90,31,${fair}), 0 0 30px rgba(255,90,31,${0.4 * fair})`,
            }}
          />
        </div>
        <div style={{ fontFamily: 'Geist', fontSize: 28, color: TEXT2, marginTop: 26, opacity: fair }}>
          The memo Quits wrote into the transaction: Coingecko’s verdict on the route.
        </div>
      </div>
      <div style={{ position: 'absolute', left: 160, right: 160, bottom: 140, opacity: thesis, transform: `translateY(${lift}px)`, fontFamily: 'Geist', fontWeight: 600, fontSize: 56, lineHeight: 1.12, color: INK, letterSpacing: '-0.02em', textWrap: 'balance' }}>
        Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn’t happen.
      </div>
    </AbsoluteFill>
  )
}

function End({ len }: { len: number }) {
  const frame = useCurrentFrame()
  return (
    <AbsoluteFill style={{ background: BG, opacity: fade(frame, len, 12, 12), padding: '0 160px', flexDirection: 'row', alignItems: 'center', gap: 110 }}>
      <div style={{ flex: 1 }}>
        <div style={{ fontFamily: 'Geist', fontWeight: 600, fontSize: 112, color: INK, letterSpacing: '-0.03em', lineHeight: 1 }}>Quits</div>
        <div style={{ fontFamily: 'Geist', fontWeight: 500, fontSize: 36, color: INK, marginTop: 34 }}>Next: more currencies than naira.</div>
        <div style={{ fontFamily: 'Geist Mono', fontWeight: 500, fontSize: 30, color: EMBER, marginTop: 14, letterSpacing: '0.04em' }}>ZAR · PHP · INR · IDR · VND · PKR · BRL · ARS · TRY</div>
        <div style={{ fontFamily: 'Geist', fontSize: 26, color: TEXT2, marginTop: 34, lineHeight: 1.5 }}>
          Paid on mainnet so far: SOL and WIF. Customers pay inside Quits; tested with Solflare. Not audited.
        </div>
        <div style={{ fontFamily: 'Geist', fontSize: 22, color: TEXT2, marginTop: 34, opacity: 0.8 }}>Data by Coingecko · Swaps by Jupiter · Voice by ElevenLabs</div>
      </div>
      <div style={{ width: 380, textAlign: 'center' }}>
        <Img src={staticFile('stills/tx-qr.png')} style={{ width: 380, height: 380, borderRadius: 18 }} />
        <div style={{ fontFamily: 'Geist', fontSize: 24, color: INK, marginTop: 20 }}>This sale on Solana Explorer</div>
        <div style={{ fontFamily: 'Geist Mono', fontWeight: 500, fontSize: 20, color: TEXT2, marginTop: 8 }}>tx 34KoQV…sVd7</div>
      </div>
    </AbsoluteFill>
  )
}

function BeatView({ beat, len }: { beat: Beat; len: number }) {
  const focusH = Math.max(0, ...(beat.shots ?? []).map((x) => (hasCallout(x) && x.focus ? calloutH(x.focus) : 0)))
  const room = focusH ? focusH + 150 : 0
  const captionLen = beat.close ? s(CLOSE_AT) : len
  let at = 0
  return (
    <AbsoluteFill>
      {beat.shots?.map((shot, i) => {
        const from = at
        const dur = s(shot.sec)
        at += dur
        return (
          <Sequence key={i} from={from} durationInFrames={dur} layout="none">
            <ShotView shot={shot} len={dur} />
            <Callout shot={shot} len={dur} />
          </Sequence>
        )
      })}
      {beat.pair ? <Pair srcs={beat.pair} len={len} /> : null}
      {beat.card === 'built' ? <BuiltCard len={len} /> : null}
      {beat.close ? (
        <Sequence from={s(CLOSE_AT)} durationInFrames={len - s(CLOSE_AT)} layout="none">
          <MemoClose len={len - s(CLOSE_AT)} />
        </Sequence>
      ) : null}
      {beat.card ? null : (
        <Sequence durationInFrames={captionLen} layout="none">
          {beat.pair ? (
            <div style={{ position: 'absolute', inset: 0, left: 300 }}>
              <Caption beat={beat} len={captionLen} />
            </div>
          ) : (
            <Caption beat={beat} len={captionLen} room={room} />
          )}
        </Sequence>
      )}
    </AbsoluteFill>
  )
}

export const Demo = () => {
  useFonts()
  return (
    <AbsoluteFill style={{ background: `radial-gradient(1200px 700px at 18% -10%, rgba(255,90,31,.20), transparent 70%), ${BG}` }}>
      {BEATS.map((b, i) => (
        <Sequence key={b.id} from={starts[i]} durationInFrames={s(b.sec)}>
          <BeatView beat={b} len={s(b.sec)} />
          <Sequence from={s(0.4)} layout="none">
            <Html5Audio src={staticFile(`voice/${b.id}.mp3`)} />
          </Sequence>
        </Sequence>
      ))}
      {/* The end card starts while the close fades, so there is no empty frame between them. */}
      <Sequence from={endFrom} durationInFrames={s(END.sec)}>
        <End len={s(END.sec)} />
        <Sequence from={s(0.8)} layout="none">
          <Html5Audio src={staticFile(`voice/${END.vo}.mp3`)} />
        </Sequence>
      </Sequence>
    </AbsoluteFill>
  )
}
