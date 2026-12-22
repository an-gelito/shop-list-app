import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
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

/** Watch a playing video and call onCode once with the first barcode read twice in a row. */
export function watchVideo(video, onCode, onFail) {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  let stopped = false, last = '', timer
  async function look() {
    if (stopped) return
    try {
      if (video.readyState >= 2 && video.videoWidth) {
        const scale = Math.min(1, 1280 / video.videoWidth)
        canvas.width = Math.round(video.videoWidth * scale)
        canvas.height = Math.round(video.videoHeight * scale)
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const found = await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), {
          formats: FORMATS, maxNumberOfSymbols: 1, tryHarder: true,
        })
        if (stopped) return
        const code = found[0]?.isValid ? cleanCode(found[0].text) : ''
        if (code && code === last) return onCode(code)
        if (code) last = code
      }
    } catch (e) {
      return stopped || onFail(e)
    }
    timer = setTimeout(look, 120)
  }
  look()
  return () => { stopped = true; clearTimeout(timer) }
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
