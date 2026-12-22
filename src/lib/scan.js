import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import { sharpen } from './sharpen.js'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'

// Load the reader from our own files, so scanning also works offline.
prepareZXingModule({
  overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
})

const FORMATS = ['EAN13', 'EAN8', 'UPCA', 'UPCE']

/** A 13-digit code starting with 0 is the same as its 12-digit form; store just one. */
export const cleanCode = (text) => {
  const digits = String(text).replace(/\D/g, '')
  return digits.length === 13 && digits[0] === '0' ? digits.slice(1) : digits
}

/** Returns a clean barcode, or '' when none is found. */
async function decode(imageData) {
  const found = await readBarcodes(imageData, { formats: FORMATS, maxNumberOfSymbols: 1, tryHarder: true })
  return found[0]?.isValid ? cleanCode(found[0].text) : ''
}

/**
 * Ways to look at a picture, tried in turn: [part of the width, size to read it at, sharpen].
 * Real cameras are often a little out of focus, or the barcode is small, and no single way reads all.
 */
const LOOKS = [[0.9, 1100, false], [0.9, 1100, true], [0.5, 1100, true], [1, 1400, true]]

const context = () => document.createElement('canvas').getContext('2d', { willReadFrequently: true })

function look(ctx, source, w, h, [part, size, sharp]) {
  const cw = w * part, ch = part === 1 ? h : Math.min(h, cw * 0.6)
  // Small parts are enlarged on purpose, but never more than twice.
  const scale = Math.min(2, size / Math.max(cw, ch))
  const { canvas } = ctx
  canvas.width = Math.round(cw * scale)
  canvas.height = Math.round(ch * scale)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, (w - cw) / 2, (h - ch) / 2, cw, ch, 0, 0, canvas.width, canvas.height)
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return decode(sharp ? sharpen(image) : image)
}

/** A blurry barcode can pass its own check digit and still be wrong, so trust a code seen twice. */
function twice() {
  const seen = new Map()
  return (code) => {
    if (!code) return false
    seen.set(code, (seen.get(code) ?? 0) + 1)
    return seen.get(code) >= 2
  }
}

/** Watch a playing video and call onCode once when a barcode is read. */
export function watchVideo(video, onCode, onFail) {
  const ctx = context(), sure = twice()
  let stopped = false, turn = 0, timer
  async function next() {
    if (stopped) return
    try {
      if (video.readyState >= 2 && video.videoWidth) {
        const code = await look(ctx, video, video.videoWidth, video.videoHeight, LOOKS[turn++ % LOOKS.length])
        if (stopped) return
        if (sure(code)) return onCode(code)
      }
    } catch (e) {
      return stopped || onFail(e)
    }
    timer = setTimeout(next, 40)
  }
  next()
  return () => { stopped = true; clearTimeout(timer) }
}

/** Read a barcode from a still photo, which is sharper than video. */
export async function codeFromPhoto(blob) {
  const img = await createImageBitmap(blob)
  const sure = twice()
  try {
    for (const size of [1100, 1700, 2400]) {
      for (const part of [0.9, 0.5, 1]) {
        for (const sharp of [false, true]) {
          const code = await look(context(), img, img.width, img.height, [part, size, sharp])
          if (sure(code)) return code
        }
      }
    }
    return ''
  } finally {
    img.close()
  }
}

/** Read a barcode from an already straightened picture, such as a price tag. */
export async function codeFromCanvas(canvas) {
  const sure = twice()
  for (const size of [canvas.width, canvas.width * 0.7, canvas.width * 1.5]) {
    for (const sharp of [false, true]) {
      const code = await look(context(), canvas, canvas.width, canvas.height, [1, size, sharp])
      if (sure(code)) return code
    }
  }
  return ''
}

/** Ask the free Open Food Facts database for a name. Sends the barcode only. */
export async function lookupName(code) {
  try {
    const res = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=product_name,brands,quantity`,
      { signal: AbortSignal.timeout(5000) })
    if (!res.ok) return ''
    const { product: p } = await res.json()
    if (!p?.product_name) return ''
    const brand = p.brands?.split(',')[0].trim() ?? ''
    const named = p.product_name.toLowerCase().includes(brand.toLowerCase())
    return [named ? '' : brand, p.product_name.trim(), p.quantity?.trim()].filter(Boolean).join(' ')
  } catch {
    return '' // offline or not found: the person types the name
  }
}
