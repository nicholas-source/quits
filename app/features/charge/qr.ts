// The QR encoder's core is plain JS (no canvas, no fs), so it runs in React Native unchanged.
import QRCodeCore from 'qrcode/lib/core/qrcode'

export type QrMatrix = { size: number; dark: (row: number, col: number) => boolean }

/** Medium error correction leaves room for the logo square in the centre (under 5% of the area). */
export function qrMatrix(text: string): QrMatrix {
  const { modules } = QRCodeCore.create(text, { errorCorrectionLevel: 'M' })
  return { size: modules.size, dark: (r, c) => modules.data[r * modules.size + c] === 1 }
}

/** One SVG path drawing every dark module as a unit square, row by row with runs merged. */
export function qrPath(m: QrMatrix): string {
  let d = ''
  for (let r = 0; r < m.size; r++) {
    let c = 0
    while (c < m.size) {
      if (!m.dark(r, c)) {
        c++
        continue
      }
      const start = c
      while (c < m.size && m.dark(r, c)) c++
      d += `M${start} ${r}h${c - start}v1h-${c - start}z`
    }
  }
  return d
}
