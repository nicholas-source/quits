import { useEffect, useState, type ReactNode } from 'react'
import {
  AbsoluteFill,
  Html5Audio,
  continueRender,
  delayRender,
  Easing,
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

/** A piece of picture inside the phone frame. Videos are 720x1280 recordings shown at the phone's real
 *  9:20 shape; stills are full-resolution 1080x2400 screenshots. `zoom` pushes in on a point. */
type Shot =
  | { kind: 'video'; src: string; sec: number; clipSec: number; aspect?: number }
  | { kind: 'still'; src: string; sec: number; focus?: Focus }

type Beat = {
  id: string
  vo: string
  sec: number
  caption: string
  sub: string
  shots?: Shot[]
  card?: 'built' | 'next'
  pair?: [string, string]
}

const v = (src: string, sec: number, clipSec: number, aspect?: number): Shot => ({ kind: 'video', src, sec, clipSec, aspect })
type Focus = { top: number; bottom: number; at?: number; l?: number; r?: number; noCallout?: boolean }
const st = (src: string, sec: number, focus?: Focus): Shot => ({ kind: 'still', src, sec, focus })

const BEATS: Beat[] = [
  {
    id: 'b01', vo: 'b01', sec: 8.6,
    caption: 'A till that prices in naira.',
    sub: 'Quits on Android, on a real phone, paid on Solana mainnet.',
    shots: [v('captures/b01-type.mp4', 8.6, 8.3)],
  },
  {
    id: 'b02', vo: 'b02', sec: 15.2,
    caption: 'Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn’t happen.',
    sub: '₦7,500 becomes exactly 5.474943 USDC at Coingecko’s rate. The price holds for two minutes.',
    shots: [v('captures/b02-charge.mp4', 3.4, 3.6), st('stills/b02-slip.png', 11.8, { top: 0.405, bottom: 0.45, at: 2.5, noCallout: true })],
  },
  {
    id: 'b03', vo: 'b03', sec: 8.5,
    caption: 'The customer opens the charge in Quits.',
    sub: 'Every token they hold is checked against the Coingecko market before anything is signed.',
    shots: [v('captures/b03-read.mp4', 8.5, 9)],
  },
  {
    id: 'b04', vo: 'b04', sec: 22.4,
    caption: 'A thin market is refused.',
    sub: 'A ₦100 sale. JOBCOIN traded $42,750 in 24 hours, under Quits’ $100,000 minimum. Nothing was signed.',
    shots: [v('captures/b04-list.mp4', 2.6, 2.6), st('stills/b04-refusal.png', 19.8, { top: 0.705, bottom: 0.818, at: 3, l: 0.04, r: 0.96 })],
  },
  {
    id: 'b05', vo: 'b05', sec: 16.4,
    caption: 'WIF passes the market check.',
    sub: 'Back to the ₦7,500 sale. The shop’s amount is fixed; only the WIF can move, and the slip shows the most it can be.',
    shots: [v('captures/b05-wif.mp4', 5.4, 5.4), st('stills/b05-wif-slip.png', 11, { top: 0.385, bottom: 0.605, at: 1, l: 0.045, r: 0.955 })],
  },
  {
    id: 'b06', vo: 'b06', sec: 8.3,
    caption: 'One signature.',
    sub: 'Solflare signs one transaction that swaps the WIF and pays the shop.',
    shots: [v('captures/b06-sign.mp4', 8.3, 9, 576 / 960)],
  },
  {
    id: 'b07', vo: 'b07', sec: 8.9,
    caption: 'Paid in full, only after the chain confirms.',
    sub: '47.524094 WIF paid. 5.474943 USDC read back from Solana.',
    shots: [v('captures/b07-paid.mp4', 4.4, 4.4), st('stills/b07-customer-receipt.png', 4.5, { top: 0.525, bottom: 0.66, at: 0.6, l: 0.045, r: 0.955 })],
  },
  {
    id: 'b08', vo: 'b08', sec: 10.7,
    caption: 'The shop’s sales are read from the chain.',
    sub: '₦7,500, paid in WIF, 5.474943 USDC received.',
    shots: [v('captures/b08-sales.mp4', 1.7, 1.7), st('stills/b08-sales.png', 2.2), st('stills/b08-shop-receipt.png', 6.8, { top: 0.525, bottom: 0.66, at: 0.8, l: 0.045, r: 0.955 })],
  },
  {
    id: 'b09', vo: 'b09', sec: 8.2,
    caption: 'Every failure says so.',
    sub: 'An expired price, and a wallet that didn’t send. Captured on the test emulator.',
    pair: ['stills/b09-expired.png', 'stills/b09-not-sent.png'],
  },
  {
    id: 'b10', vo: 'b10', sec: 19.2,
    caption: 'How it’s built',
    sub: '',
    card: 'built',
  },
  {
    id: 'b11', vo: 'b11', sec: 7.1,
    caption: 'Next: more currencies than naira.',
    sub: 'Coingecko already prices the rand, the rupee, the peso and more. Today: customers pay inside Quits; tested with Solflare; not audited.',
    card: 'next',
  },
  {
    id: 'b12', vo: 'b12', sec: 13.3,
    caption: 'On Solana, the memo says fair.',
    sub: 'The shop’s USDC rose by exactly 5.474943. The customer’s WIF fell by 47.524094.',
    shots: [st('stills/b12-tokens.png', 5.3, { top: 0.178, bottom: 0.405, at: 0.8, l: 0.04, r: 0.96 })],
  },
]
const END_SEC = 4.5

const starts: number[] = []
{
  let at = 0
  for (const b of BEATS) {
    starts.push(at)
    at += s(b.sec)
  }
}
export const totalFrames = BEATS.reduce((n, b) => n + s(b.sec), 0) + s(END_SEC)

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

const fade = (frame: number, len: number, inF = 8, outF = 8) =>
  interpolate(frame, [0, inF, len - outF, len], [0, 1, 1, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })

// Phone screen: 9:20, the Redmi's real shape.
const PH = 940
const PW = Math.round((PH * 9) / 20)

function Screen({ children, aspect }: { children: ReactNode; aspect?: number }) {
  const h = aspect ? Math.round(PW / aspect) : PH
  return (
    <div
      style={{
        position: 'absolute',
        left: 250,
        top: (1080 - h) / 2,
        width: PW,
        height: h,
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

function ShotView({ shot }: { shot: Shot }) {
  const frame = useCurrentFrame()
  if (shot.kind === 'video') {
    return (
      <Screen aspect={shot.aspect}>
        <OffthreadVideo
          src={staticFile(shot.src)}
          muted
          playbackRate={shot.clipSec / shot.sec}
          style={{ width: '100%', height: '100%', objectFit: 'fill' }}
        />
      </Screen>
    )
  }
  const f = shot.focus
  const on = f
    ? interpolate(frame, [s(f.at ?? 1), s((f.at ?? 1) + 0.5)], [0, 1], {
        extrapolateLeft: 'clamp',
        extrapolateRight: 'clamp',
        easing: Easing.bezier(0.33, 0, 0.2, 1),
      })
    : 0
  return (
    <Screen>
      <Img src={staticFile(shot.src)} style={{ width: '100%', height: '100%', objectFit: 'fill' }} />
      {f ? (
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
      ) : null}
    </Screen>
  )
}

function StillCallout({ shot }: { shot: Shot }) {
  return shot.kind === 'still' && shot.focus && !shot.focus.noCallout ? <Callout src={shot.src} focus={shot.focus} /> : null
}

/** The highlighted line, enlarged from the same full-resolution screenshot, so it reads at any size. */
const CALLOUT_W = 880
const imgW = (f: Focus) => CALLOUT_W / ((f.r ?? 1) - (f.l ?? 0))
const imgH = (f: Focus) => (imgW(f) * 2400) / 1080
const calloutH = (f: Focus) => Math.round((f.bottom - f.top) * imgH(f))

function Callout({ src, focus }: { src: string; focus: Focus }) {
  const frame = useCurrentFrame()
  const at = s((focus.at ?? 1) + 0.3)
  const on = interpolate(frame, [at, at + 12], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const rise = interpolate(frame, [at, at + 14], [16, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) })
  const h = calloutH(focus)
  return (
    <div
      style={{
        position: 'absolute',
        left: 820,
        bottom: 110,
        width: CALLOUT_W,
        height: h,
        overflow: 'hidden',
        borderRadius: 22,
        opacity: on,
        transform: `translateY(${rise}px)`,
        boxShadow: `0 0 0 3px ${EMBER}, 0 30px 90px rgba(0,0,0,.55)`,
      }}
    >
      <Img src={staticFile(src)} style={{ position: 'absolute', left: -Math.round((focus.l ?? 0) * imgW(focus)), top: -Math.round(focus.top * imgH(focus)), width: imgW(focus), height: imgH(focus) }} />
    </div>
  )
}

function Caption({ beat, len, room = 0 }: { beat: Beat; len: number; room?: number }) {
  const frame = useCurrentFrame()
  const o = fade(frame, len, 10, 8)
  const lift = interpolate(frame, [0, 14], [12, 0], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) })
  const long = beat.caption.length > 60
  return (
    <div style={{ position: 'absolute', left: 820, right: 150, top: 0, bottom: room, display: 'flex', flexDirection: 'column', justifyContent: 'center', opacity: o, transform: `translateY(${lift}px)` }}>
      <div style={{ fontFamily: 'Geist', fontWeight: 600, fontSize: long ? 50 : 64, lineHeight: 1.08, color: INK, letterSpacing: '-0.02em', textWrap: 'balance' }}>
        {beat.caption}
      </div>
      {beat.sub ? (
        <div style={{ marginTop: 28, fontFamily: 'Geist', fontWeight: 400, fontSize: 30, lineHeight: 1.4, color: TEXT2, maxWidth: 860, textWrap: 'pretty' }}>
          {beat.sub}
        </div>
      ) : null}
    </div>
  )
}

function Row({ from, via, to, delay }: { from: string; via: string; to: string; delay: number }) {
  const frame = useCurrentFrame()
  const o = interpolate(frame, [delay, delay + 12], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  const box = (t: string, hot?: boolean) => (
    <div style={{ flex: 1, padding: '26px 30px', borderRadius: 20, border: `2px solid ${hot ? EMBER : EDGE}`, background: hot ? 'rgba(255,90,31,.08)' : '#15110d', fontFamily: 'Geist', fontWeight: 500, fontSize: 32, color: INK, lineHeight: 1.25 }}>
      {t}
    </div>
  )
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 22, opacity: o }}>
      {box(from)}
      <div style={{ color: TEXT2, fontSize: 40 }}>→</div>
      {box(via, true)}
      <div style={{ color: TEXT2, fontSize: 40 }}>→</div>
      {box(to)}
    </div>
  )
}

function BuiltCard() {
  return (
    <AbsoluteFill style={{ padding: '120px 160px', justifyContent: 'center', gap: 36 }}>
      <div style={{ fontFamily: 'Geist', fontWeight: 600, fontSize: 64, color: INK, letterSpacing: '-0.02em', marginBottom: 20 }}>How it’s built</div>
      <Row from="Price in naira" via="Coingecko: rate, token prices, 24 h volume" to="An exact USDC amount" delay={s(1.2)} />
      <Row from="The customer’s token" via="Jupiter ExactOut swap, one transaction" to="The shop’s USDC account" delay={s(5.5)} />
      <Row from="The customer’s wallet" via="Solana Mobile Wallet Adapter" to="One signature in Quits" delay={s(10.5)} />
      <div style={{ fontFamily: 'Geist', fontSize: 28, color: TEXT2, marginTop: 16, opacity: 0.9 }}>API keys stay on the server, not in the app. Data by Coingecko.</div>
    </AbsoluteFill>
  )
}

function NextCard({ beat, len }: { beat: Beat; len: number }) {
  const frame = useCurrentFrame()
  const o = fade(frame, len)
  return (
    <AbsoluteFill style={{ padding: '0 160px', justifyContent: 'center', opacity: o }}>
      <div style={{ fontFamily: 'Geist', fontWeight: 600, fontSize: 64, color: INK, letterSpacing: '-0.02em' }}>{beat.caption}</div>
      <div style={{ fontFamily: 'Geist Mono', fontWeight: 500, fontSize: 40, color: EMBER, marginTop: 34, letterSpacing: '0.04em' }}>
        ZAR · PHP · INR · IDR · VND · PKR · BRL · ARS · TRY
      </div>
      <div style={{ fontFamily: 'Geist', fontSize: 30, color: TEXT2, marginTop: 40, lineHeight: 1.45, maxWidth: 1300 }}>{beat.sub}</div>
    </AbsoluteFill>
  )
}

function Pair({ srcs }: { srcs: [string, string] }) {
  const h = 820
  const w = Math.round((h * 9) / 20)
  return (
    <>
      {srcs.map((src, i) => (
        <div key={src} style={{ position: 'absolute', left: 150 + i * (w + 40), top: (1080 - h) / 2, width: w, height: h, borderRadius: 40, overflow: 'hidden', boxShadow: `0 0 0 2px ${EDGE}, 0 30px 90px rgba(0,0,0,.55)` }}>
          <Img src={staticFile(src)} style={{ width: '100%', height: '100%' }} />
        </div>
      ))}
    </>
  )
}

function MemoClose({ len }: { len: number }) {
  const frame = useCurrentFrame()
  const inO = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' })
  const scale = interpolate(frame, [0, s(2.5)], [1, 1.06], { extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic) })
  const thesis = interpolate(frame, [s(3.2), s(3.8)], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' })
  return (
    <AbsoluteFill style={{ opacity: fade(frame, len, 8, 10) }}>
      <div style={{ position: 'absolute', left: 160, right: 160, top: 170, opacity: inO, transform: `scale(${scale})`, transformOrigin: 'center top' }}>
        <Img src={staticFile('stills/b12-memo.png')} style={{ width: '100%', borderRadius: 18, boxShadow: `0 0 0 2px ${EDGE}, 0 30px 100px rgba(0,0,0,.6)` }} />
      </div>
      <div style={{ position: 'absolute', left: 160, right: 160, bottom: 150, opacity: thesis, fontFamily: 'Geist', fontWeight: 600, fontSize: 54, lineHeight: 1.12, color: INK, letterSpacing: '-0.02em', textWrap: 'balance' }}>
        Whatever token your customer pays with, the shop gets the full price in USDC, or the sale doesn’t happen.
      </div>
    </AbsoluteFill>
  )
}

function End({ len }: { len: number }) {
  const frame = useCurrentFrame()
  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', opacity: fade(frame, len, 12, 1) }}>
      <div style={{ fontFamily: 'Geist', fontWeight: 600, fontSize: 120, color: INK, letterSpacing: '-0.03em' }}>Quits</div>
      <div style={{ fontFamily: 'Geist Mono', fontWeight: 500, fontSize: 34, color: TEXT2, marginTop: 30 }}>quits-flax.vercel.app · github.com/nicholas-source/quits</div>
      <div style={{ fontFamily: 'Geist', fontSize: 24, color: TEXT2, marginTop: 60, opacity: 0.8 }}>Data by Coingecko · Swaps by Jupiter · Voice by ElevenLabs</div>
    </AbsoluteFill>
  )
}

function BeatView({ beat, len }: { beat: Beat; len: number }) {
  const focusH = Math.max(0, ...(beat.shots ?? []).map((x) => (x.kind === 'still' && x.focus && !x.focus.noCallout ? calloutH(x.focus) : 0)))
  const room = focusH ? focusH + 150 : 0
  let at = 0
  return (
    <AbsoluteFill>
      {beat.shots?.map((shot, i) => {
        const from = at
        const dur = s(shot.sec)
        at += dur
        return (
          <Sequence key={i} from={from} durationInFrames={dur} layout="none">
            <ShotView shot={shot} />
            <StillCallout shot={shot} />
          </Sequence>
        )
      })}
      {beat.pair ? <Pair srcs={beat.pair} /> : null}
      {beat.card === 'built' ? <BuiltCard /> : null}
      {beat.card === 'next' ? <NextCard beat={beat} len={len} /> : null}
      {beat.id === 'b12' ? (
        <Sequence from={s(5.3)} durationInFrames={len - s(5.3)} layout="none">
          <MemoClose len={len - s(5.3)} />
        </Sequence>
      ) : null}
      {beat.card ? null : (
        <Sequence durationInFrames={beat.id === 'b12' ? s(5.3) : len} layout="none">
          {beat.pair ? (
            <div style={{ position: 'absolute', inset: 0, left: 300 }}>
              <Caption beat={beat} len={len} />
            </div>
          ) : (
            <Caption beat={beat} len={beat.id === 'b12' ? s(5.3) : len} room={room} />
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
            <Html5Audio src={staticFile(`voice/${b.vo}.mp3`)} />
          </Sequence>
        </Sequence>
      ))}
      <Sequence from={totalFrames - s(END_SEC)} durationInFrames={s(END_SEC)}>
        <End len={s(END_SEC)} />
      </Sequence>
    </AbsoluteFill>
  )
}
