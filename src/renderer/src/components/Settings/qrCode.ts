// The pairing QR code (spec 2026-11-25 §6): text in, an SVG path out. `qrcode-generator` (MIT, no
// dependencies) does the encoding; this file turns its module grid into ONE path of horizontal runs,
// so the component draws a single `<path d>` — never HTML built from a string (security: the
// renderer never sets raw HTML). The path holds numbers and `M h v z` only. Error correction M, the
// smallest version that fits.
import qrcode from 'qrcode-generator'

export interface QrCode {
  /** Side length in modules. The SVG's viewBox is `0 0 size size` (the caller adds the quiet zone). */
  size: number
  /** One rectangle per run of dark modules: `M<x> <y>h<n>v1h-<n>z`. */
  path: string
}

export function qrCode(text: string): QrCode {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const size = qr.getModuleCount()
  const parts: string[] = []
  for (let row = 0; row < size; row++) {
    let col = 0
    while (col < size) {
      if (!qr.isDark(row, col)) {
        col++
        continue
      }
      const start = col
      while (col < size && qr.isDark(row, col)) col++
      const run = col - start
      parts.push(`M${start} ${row}h${run}v1h-${run}z`)
    }
  }
  return { size, path: parts.join('') }
}
