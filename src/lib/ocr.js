import { createWorker, OEM, PSM } from 'tesseract.js'
export { PSM }

const file = (name) => new URL(`ocr/${name}`, document.baseURI).href

function make(w, h) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  const ctx = c.getContext('2d', { willReadFrequently: true })
  ctx.imageSmoothingQuality = 'high'
  return [c, ctx]
}

/** Halve step by step; one big jump would skip pixels and add noise. */
function shrink(source, w, h) {
  let from = source, cw = source.width, ch = source.height
  while (cw > w * 2) {
    const [c, ctx] = make(cw / 2, ch / 2)
    ctx.drawImage(from, 0, 0, c.width, c.height)
    from = c; cw = c.width; ch = c.height
  }
  const [c, ctx] = make(w, h)
  ctx.drawImage(from, 0, 0, c.width, c.height)
  return c
}

const greyOf = (canvas) => {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
  const g = new Float32Array(data.length / 4)
  for (let i = 0; i < g.length; i++) g[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11
  return g
}

/**
 * Find the paper: for each row of a small copy, the longest bright, colorless stretch.
 * The table around a receipt has edges and grain that get misread as letters.
 * Returns [left, right] per row in small-copy cells, or null when there is no clear paper.
 */
function findPaper(small) {
  const { width: w, height: h } = small
  const { data } = small.getContext('2d').getImageData(0, 0, w, h)
  const score = new Uint8Array(w * h)
  const hist = new Array(256).fill(0)
  for (let i = 0; i < score.length; i++) {
    const [r, g, b] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]]
    const color = Math.max(r, g, b) - Math.min(r, g, b)
    score[i] = Math.max(0, r * 0.3 + g * 0.59 + b * 0.11 - color)
    hist[score[i]]++
  }
  // Otsu's method: the cut that best separates bright from dark.
  const n = score.length, all = hist.reduce((a, c, v) => a + c * v, 0)
  let cut = 0, best = 0, count = 0, sum = 0, dark = 0, bright = 0
  for (let v = 0; v < 255; v++) {
    count += hist[v]; sum += hist[v] * v
    if (!count || count === n) continue
    const lo = sum / count, hi = (all - sum) / (n - count), gap = count * (n - count) * (hi - lo) ** 2
    if (gap > best) { best = gap; cut = v; dark = lo; bright = hi }
  }
  if (bright - dark < 35) return null // the paper already fills the photo
  const rows = []
  for (let y = 0; y < h; y++) {
    let top = [0, -1], start = -1, last = -9
    for (let x = 0; x < w; x++) {
      if (score[y * w + x] <= cut) continue
      if (x - last > 3) start = x
      last = x
      if (last - start > top[1] - top[0]) top = [start, last]
    }
    rows.push(top)
  }
  const widest = Math.max(...rows.map(([a, b]) => b - a))
  const good = rows.map(([a, b]) => (b - a > widest * 0.5 ? [a, b] : null))
  // A real paper edge is a sudden step. A soft change is only a shadow, so nothing is cut.
  const steps = good.flatMap((g, y) => !g ? [] : [
    g[0] > 2 ? score[y * w + g[0] + 2] - score[y * w + g[0] - 3] : null,
    g[1] < w - 3 ? score[y * w + g[1] - 2] - score[y * w + g[1] + 3] : null,
  ]).filter((n) => n != null).sort((a, b) => a - b)
  if (!steps.length || steps[steps.length >> 1] < 30) return null
  return widest < w * 0.25 || good.filter(Boolean).length < h * 0.25 ? null : good
}

/** Shrink the photo, even out shadows, and turn faded print into dark text on white. */
export async function prepare(blob, { width = 1700, low = 0.5, high = 0.88, crop = true } = {}) {
  let img = await createImageBitmap(blob)
  if (crop) {
    // Zoom in on the paper: small print reads far better when it is larger.
    const s = 1000 / Math.max(img.width, img.height)
    const rows = findPaper(shrink(img, (img.width * s) / 20, (img.height * s) / 20))
    const found = rows?.filter(Boolean)
    if (found?.length) {
      const cell = 20 / s
      const x = Math.max(0, (Math.min(...found.map((r) => r[0])) - 1) * cell)
      const y = Math.max(0, (rows.findIndex(Boolean) - 1) * cell)
      const w = Math.min(img.width - x, (Math.max(...found.map((r) => r[1])) + 2) * cell - x)
      const h = Math.min(img.height - y, (rows.findLastIndex(Boolean) + 2) * cell - y)
      const cut = await createImageBitmap(img, x, y, w, h)
      img.close()
      img = cut
    }
  }
  const scale = Math.min(2, width / img.width, 4000 / img.height)
  const canvas = shrink(img, img.width * scale, img.height * scale)
  img.close()
  const { width: w, height: h } = canvas
  // A tiny copy stretched back up is the paper's brightness without the letters.
  const small = shrink(canvas, w / 32, h / 32)
  const edges = crop ? findPaper(small) : null
  const [paper, p] = make(w, h)
  p.drawImage(small, 0, 0, w, h)
  const ink = greyOf(canvas), light = greyOf(paper)
  const out = new ImageData(w, h)
  for (let i = 0; i < ink.length; i++) {
    const edge = edges?.[Math.min(small.height - 1, Math.floor(i / w / h * small.height))]
    const x = (i % w) / w * small.width
    const outside = edges && (!edge || x < edge[0] + 1.6 || x > edge[1] - 0.6)
    const v = outside ? 1 : (ink[i] / Math.max(30, light[i]) - low) / (high - low)
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = Math.max(0, Math.min(1, v)) * 255
    out.data[i * 4 + 3] = 255
  }
  canvas.getContext('2d').putImageData(out, 0, 0)
  return canvas
}

/** Reads the photo on the phone itself; it is never uploaded. */
export async function readPhoto(blob, onProgress, options = {}) {
  const canvas = await prepare(blob, options)
  return withReader(onProgress, async (read) => (await read(canvas, PSM.SINGLE_BLOCK, { rotateAuto: true })).text)
}

/** Start the reader, hand `job` a read(canvas, mode, options) function, and always clean up. */
export async function withReader(onProgress, job) {
  let fail
  const failed = new Promise((_, no) => { fail = no })
  const starting = createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: file('worker.min.js'),
    corePath: file('tesseract-core-simd-lstm.wasm.js'),
    langPath: file('').replace(/\/$/, ''),
    workerBlobURL: false, // lets the offline cache serve these files
    logger: (m) => onProgress(m.status === 'recognizing text' ? Math.round(m.progress * 100) : null),
    errorHandler: (e) => fail(e instanceof Error ? e : new Error(String(e))),
  })
  let worker
  try {
    worker = await Promise.race([starting, failed])
    return await job(async (canvas, mode, { only = '', ...options } = {}) => {
      await worker.setParameters({ tessedit_pageseg_mode: mode, tessedit_char_whitelist: only, preserve_interword_spaces: '1' })
      return (await Promise.race([worker.recognize(canvas, options, { text: true, blocks: true }), failed])).data
    })
  } finally {
    worker?.terminate()
  }
}
