import { PSM, withReader } from './ocr.js'
import { cleanName, validBarcode } from './receipt.js'
import { codeFromCanvas } from './scan.js'

/** Cut a square-ish piece around a point, turned by `deg` and scaled to `out` pixels wide. */
function piece(img, cx, cy, size, deg, out, shape = 0.7) {
  const c = document.createElement('canvas')
  c.width = Math.round(out)
  c.height = Math.round(out * shape)
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.translate(c.width / 2, c.height / 2)
  ctx.rotate((deg * Math.PI) / 180)
  ctx.scale(out / size, out / size)
  ctx.drawImage(img, -cx, -cy)
  return c
}

/** Grey levels, 0 (black) to 255. */
function greys(c) {
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
  const g = new Float32Array(c.width * c.height)
  for (let i = 0; i < g.length; i++) g[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11
  return g
}

/** Shelves and lines of print make strong level edges once the photo is straight. */
function findTilt(img, cx, cy, size) {
  let best = 0, most = -1
  for (let deg = -30; deg <= 30; deg += 1.5) {
    const c = piece(img, cx, cy, size, deg, 260)
    const g = greys(c)
    let edges = 0
    for (let y = 20; y < c.height - 20; y++) {
      let row = 0
      for (let x = 26; x < 234; x++) row += g[y * 260 + x] - g[(y - 1) * 260 + x]
      edges += row * row
    }
    if (edges > most) { most = edges; best = deg }
  }
  return best
}

/** Dark shapes on the tag as boxes, found by flood fill. */
function shapes(c) {
  const { width: w, height: h } = c, g = greys(c)
  const sorted = Float32Array.from(g).sort()
  const cut = sorted[Math.floor(sorted.length * 0.8)] * 0.5
  const seen = new Uint8Array(w * h), out = [], stack = []
  for (let s = 0; s < g.length; s++) {
    if (seen[s] || g[s] >= cut) continue
    let x0 = w, x1 = 0, y0 = h, y1 = 0, n = 0
    stack.push(s); seen[s] = 1
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i - x) / w
      n++
      if (x < x0) x0 = x; if (x > x1) x1 = x
      if (y < y0) y0 = y; if (y > y1) y1 = y
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy, j = Y * w + X
        if (X >= 0 && Y >= 0 && X < w && Y < h && !seen[j] && g[j] < cut) { seen[j] = 1; stack.push(j) }
      }
    }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1
    if (x0 > 0 && y0 > 0 && x1 < w - 1 && y1 < h - 1) out.push({ x0, x1, y0, y1, w: bw, h: bh, fill: n / (bw * bh) })
  }
  return out
}

/** The price is the row of big digits nearest the tap; small raised digits after it are centavos. */
function findPrice(c) {
  const all = shapes(c).filter((b) => b.h > c.height * 0.03 && b.w < b.h * 1.4 && b.w > b.h * 0.12 && b.fill > 0.2 && b.fill < 0.9)
  const mid = [c.width / 2, c.height / 2]
  const far = (b) => Math.hypot((b.x0 + b.x1) / 2 - mid[0], (b.y0 + b.y1) / 2 - mid[1])
  const seeds = all.filter((b) => b.h > c.height * 0.07 && far(b) < c.width * 0.3).sort((a, b) => b.h - a.h || far(a) - far(b))
  if (!seeds.length) return null
  const seed = seeds[0]
  const row = [seed]
  for (let grew = true; grew;) {
    grew = false
    for (const b of all) {
      if (row.includes(b) || Math.abs(b.h - seed.h) > seed.h * 0.2) continue
      const near = row.some((r) => Math.abs(b.y0 - r.y0) < seed.h * 0.25 && Math.max(b.x0 - r.x1, r.x0 - b.x1) < seed.h * 0.4)
      if (near) { row.push(b); grew = true }
    }
  }
  const box = (bs) => ({ x0: Math.min(...bs.map((b) => b.x0)), x1: Math.max(...bs.map((b) => b.x1)), y0: Math.min(...bs.map((b) => b.y0)), y1: Math.max(...bs.map((b) => b.y1)) })
  const pesos = box(row)
  const small = all.filter((b) => b.h > seed.h * 0.25 && b.h < seed.h * 0.7 && b.x0 > pesos.x1 - 2
    && b.x0 < pesos.x1 + seed.h * 1.2 && Math.abs(b.y0 - pesos.y0) < seed.h * 0.35).sort((a, b) => a.x0 - b.x0).slice(0, 2)
  return { pesos, height: seed.h, digits: row.length, cents: small.length === 2 ? box(small) : null, loose: small.length }
}

/** Only the digits, at the size the reader likes best, on plain white. */
function digitsOnly(c, b) {
  const pad = (b.y1 - b.y0) * 0.12, h = b.y1 - b.y0 + pad * 2, w = b.x1 - b.x0 + pad * 2, scale = 44 / h
  const out = document.createElement('canvas')
  out.width = Math.round(w * scale) + 60
  out.height = 104
  const ctx = out.getContext('2d', { willReadFrequently: true })
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.imageSmoothingQuality = 'high'
  ctx.filter = 'grayscale(1) contrast(1.6) brightness(1.25)'
  ctx.drawImage(c, b.x0 - pad, b.y0 - pad, w, h, 30, 30, w * scale, 44)
  return out
}

/** The number printed under a barcode, checked with its own check digit. */
export function codeFromText(text) {
  for (const line of text.split('\n')) {
    const d = line.replace(/[^\d]/g, '')
    if (d.length === 13 && validBarcode(d)) return d
    // The long bars in the middle are often read as one extra digit.
    const fixed = d.slice(0, 7) + d.slice(8)
    if (d.length === 14 && validBarcode(fixed)) return fixed
  }
  return ''
}

/** Lines of words above the price, scored by how much was read clearly. */
function nameLines(blocks) {
  return blocks.flatMap((b) => b.paragraphs.flatMap((p) => p.lines)).flatMap((l) => {
    const words = l.words.filter((w) => w.confidence > 25 && /[\p{L}\d]{2}/u.test(w.text))
    const text = cleanName(words.map((w) => w.text).join(' '))
    const letters = (text.match(/\p{L}/gu) ?? []).length
    if (letters < 5) return []
    // Total evidence: long words read with confidence beat a short, partial line.
    return [{ text, score: words.reduce((a, w) => a + (w.confidence - 20) * w.text.length, 0) }]
  })
}

/** Read a shelf price tag. `at` is where the person tapped, as fractions of the photo. */
export async function readTag(blob, at, onProgress) {
  const img = await createImageBitmap(blob)
  try {
    const cx = img.width * at.x, cy = img.height * at.y
    let found = null, view, size, deg
    for (const part of [0.45, 0.8, 0.28]) {
      size = Math.min(img.width, img.height) * part
      deg = findTilt(img, cx, cy, size)
      view = piece(img, cx, cy, size, deg, 1000)
      found = findPrice(view)
      if (found) break
    }
    // Everything on the tag is placed relative to the price, in units of its digit height.
    const unit = found ? found.height * (size / 1000) : size / 9
    const r = (-deg * Math.PI) / 180
    const px = found ? ((found.pesos.x0 + found.pesos.x1) / 2 - 500) * (size / 1000) : 0
    const py = found ? ((found.pesos.y0 + found.pesos.y1) / 2 - 350) * (size / 1000) : 0
    /** A strip whose middle is (right, down) units from the price, wide x tall units. */
    const strip = (right, down, wide, tall, turn, line) => {
      const dx = px + right * unit, dy = py + down * unit
      return piece(img, cx + dx * Math.cos(r) - dy * Math.sin(r), cy + dx * Math.sin(r) + dy * Math.cos(r),
        wide * unit, deg + turn, wide * line, tall / wide)
    }
    return await withReader(onProgress, async (read) => {
      const number = async (b) => (await read(digitsOnly(view, b), PSM.SINGLE_LINE, { only: '0123456789' })).text.replace(/\D/g, '')
      let price = null
      if (found) {
        const pesos = await number(found.pesos)
        const cents = found.cents ? await number(found.cents) : found.loose ? '' : '00'
        // Every digit seen must be read; a half-read price is worse than none.
        if (pesos.length === found.digits && cents.length === 2 && Number(pesos)) price = Number(pesos) * 100 + Number(cents)
      }
      if (!found) return { price, name: '', code: await codeFromCanvas(strip(0, 0, 9, 5.6, 0, 160)) }
      const names = [], codes = []
      const scanned = await codeFromCanvas(strip(0.5, 1, 6, 2.6, 0, 220)) || await codeFromCanvas(strip(0.5, 1, 6, 2.6, -4, 220))
      if (scanned) codes.push({ code: scanned, sure: true })
      // Tag print is tiny, so read it a few ways and keep the clearest.
      for (const [turn, line] of [[0, 150], [-3, 150], [-4, 200], [-2, 110], [2, 150]]) {
        const top = await read(strip(-0.3, -0.98, 7.5, 0.9, turn, line), PSM.SINGLE_BLOCK)
        names.push(...nameLines(top.blocks ?? []))
        if (scanned) continue
        const { text } = await read(strip(0.4, 1.15, 5.2, 0.8, turn, line), PSM.SINGLE_BLOCK, { only: '0123456789' })
        codes.push({ code: codeFromText(text) })
      }
      names.sort((a, b) => b.score - a.score)
      const seen = codes.filter((c) => c.code)
      // A number read as text must come out the same twice.
      const code = seen.find((c) => c.sure || seen.filter((x) => x.code === c.code).length > 1)?.code ?? ''
      return { price, name: names[0]?.text ?? '', code }
    })
  } finally {
    img.close()
  }
}
