// Draws Watson's menu bar icons: resources/tray/*Template.png (18 pt, @1x and @2x).
// Template images are black + alpha; macOS tints them for light and dark menu bars.
// Pure Node (no browser, no network). Run: npm run tray-icons
//
// The glyph: a small orb inside an orbit ring, broken at the top right by a spark.
//   idle       orb + ring + spark
//   listening  three voice bars instead of the orb
//   muted      idle with a slash
//   hidden     idle, dimmed (half alpha), the way macOS shows a status item that is "off"
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const OUT = path.resolve('resources/tray')
const PT = 18
const C = PT / 2

// ---- shapes in points (0..18), each returns true when (x, y) is inside ----
const disk = (cx, cy, r) => (x, y) => Math.hypot(x - cx, y - cy) <= r
const angleOf = (x, y) => (Math.atan2(y - C, x - C) * 180) / Math.PI // 0 = right, -90 = up
const GAP_AT = -45 // the spark sits in the ring's gap, top right
const GAP_HALF = 30
const ring = (r0, r1) => (x, y) => {
  const d = Math.hypot(x - C, y - C)
  if (d < r0 || d > r1) return false
  let a = angleOf(x, y) - GAP_AT
  a = ((a + 540) % 360) - 180
  return Math.abs(a) > GAP_HALF
}
// Rounded ends for the ring's gap, so it doesn't look clipped.
const ringCaps = (r0, r1) => {
  const rm = (r0 + r1) / 2
  const w = (r1 - r0) / 2
  const cap = (deg) => {
    const t = (deg * Math.PI) / 180
    return disk(C + rm * Math.cos(t), C + rm * Math.sin(t), w)
  }
  const a = cap(GAP_AT - GAP_HALF)
  const b = cap(GAP_AT + GAP_HALF)
  return (x, y) => a(x, y) || b(x, y)
}
// Four-point sparkle: |dx|^p + |dy|^p <= r^p with p < 1 gives concave star arms.
const spark = (cx, cy, r, p = 0.55) => (x, y) => Math.abs(x - cx) ** p + Math.abs(y - cy) ** p <= r ** p
const bar = (cx, h, w = 1.5) => (x, y) => {
  // A vertical capsule centred on the glyph.
  const top = C - h / 2 + w / 2
  const bottom = C + h / 2 - w / 2
  const yy = Math.max(top, Math.min(bottom, y))
  return Math.hypot(x - cx, y - yy) <= w / 2
}
// A line from (x0,y0) to (x1,y1) of width w (round caps).
const line = (x0, y0, x1, y1, w) => (x, y) => {
  const dx = x1 - x0
  const dy = y1 - y0
  const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy)) <= w / 2
}
const any = (...fs) => (x, y) => fs.some((f) => f(x, y))

const R0 = 6.15
const R1 = 7.55
const sparkAt = { x: C + 6.85 * Math.cos((GAP_AT * Math.PI) / 180), y: C + 6.85 * Math.sin((GAP_AT * Math.PI) / 180) }
const orbit = any(ring(R0, R1), ringCaps(R0, R1), spark(sparkAt.x, sparkAt.y, 2.7))

const glyphs = {
  idle: { shape: any(orbit, disk(C, C, 3.1)) },
  listening: { shape: any(orbit, bar(C - 2.5, 3.6), bar(C, 6.4), bar(C + 2.5, 4.4)) },
  muted: {
    shape: any(orbit, disk(C, C, 3.1), line(3.2, 3.2, 14.8, 14.8, 1.45)),
    // A clear margin around the slash so it reads at 18 pt.
    knockout: (x, y) => line(3.2, 3.2, 14.8, 14.8, 3.6)(x, y) && !line(3.2, 3.2, 14.8, 14.8, 1.45)(x, y),
  },
  hidden: { shape: any(orbit, disk(C, C, 3.1)), alpha: 0.5 },
}

function render({ shape, knockout, alpha = 1 }, scale) {
  const n = PT * scale
  const S = 6 // 6×6 samples per pixel
  const px = Buffer.alloc(n * n * 4)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      let hit = 0
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const x = (i + (sx + 0.5) / S) / scale
          const y = (j + (sy + 0.5) / S) / scale
          if (shape(x, y) && !(knockout && knockout(x, y))) hit++
        }
      }
      px[(j * n + i) * 4 + 3] = Math.round((hit / (S * S)) * alpha * 255)
    }
  }
  return png(n, n, px)
}

// ---- minimal PNG encoder (RGBA, 8-bit) ----
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
const crc32 = (buf) => {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(w, h, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

fs.mkdirSync(OUT, { recursive: true })
for (const [name, g] of Object.entries(glyphs)) {
  const base = name === 'idle' ? 'tray' : `tray-${name}`
  fs.writeFileSync(path.join(OUT, `${base}Template.png`), render(g, 1))
  fs.writeFileSync(path.join(OUT, `${base}Template@2x.png`), render(g, 2))
  // A large copy only for looking at the design (not shipped).
  if (process.env.PREVIEW) fs.writeFileSync(path.join(process.env.PREVIEW, `${base}-preview.png`), render(g, 16))
}
console.log(`Wrote ${Object.keys(glyphs).length * 2} icons to ${OUT}`)
