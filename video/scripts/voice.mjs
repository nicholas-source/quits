// Renders each narration line to public/voice/<id>.mp3 with ElevenLabs, skipping lines already
// rendered with the same text. The key comes from the repo root's .env.local and is never printed.
// Run from video/: node scripts/voice.mjs [id ...]
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const env = readFileSync(new URL('../../.env.local', import.meta.url), 'utf8')
const key = env.match(/^ELEVENLABS_API_KEY=(.+)$/m)?.[1]?.trim()
if (!key) throw new Error('ELEVENLABS_API_KEY is not set in .env.local')

const { voice, model, lines } = JSON.parse(readFileSync(new URL('../src/narration.json', import.meta.url), 'utf8'))
const only = process.argv.slice(2)
const dir = new URL('../public/voice/', import.meta.url)
mkdirSync(dir, { recursive: true })

for (const { id, text } of lines) {
  if (only.length && !only.includes(id)) continue
  const hash = createHash('sha256').update(`${voice}|${model}|${text}`).digest('hex').slice(0, 12)
  const stamp = new URL(`${id}.hash`, dir)
  if (existsSync(stamp) && readFileSync(stamp, 'utf8') === hash && existsSync(new URL(`${id}.mp3`, dir))) {
    console.log(id, 'unchanged')
    continue
  }
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({
      text,
      model_id: model,
      voice_settings: { stability: 0.6, similarity_boost: 0.75, style: 0, use_speaker_boost: true },
    }),
    signal: AbortSignal.timeout(60_000),
  })
  if (!res.ok) throw new Error(`${id}: ElevenLabs answered ${res.status} ${await res.text()}`)
  writeFileSync(new URL(`${id}.mp3`, dir), Buffer.from(await res.arrayBuffer()))
  writeFileSync(stamp, hash)
  console.log(id, 'rendered', text.length, 'chars')
}
