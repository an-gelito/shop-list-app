/** Average over a (2r+1) square, using running sums so the size of r costs nothing. */
function box(src, w, h, r) {
  const pass = (from, len, count, step, next) => {
    const out = new Float32Array(from.length)
    for (let n = 0; n < count; n++) {
      const at = (i) => from[n * next + Math.min(len - 1, Math.max(0, i)) * step]
      let sum = 0
      for (let i = -r; i <= r; i++) sum += at(i)
      for (let i = 0; i < len; i++) {
        out[n * next + i * step] = sum / (2 * r + 1)
        sum += at(i + r + 1) - at(i - r)
      }
    }
    return out
  }
  return pass(pass(src, w, h, 1, w), h, w, w, 1)
}

/** Bring back the edges of an out-of-focus barcode. Changes the ImageData in place. */
export function sharpen(image) {
  const { data, width: w, height: h } = image
  const grey = new Float32Array(w * h)
  for (let i = 0; i < grey.length; i++) grey[i] = data[i * 4] * 0.3 + data[i * 4 + 1] * 0.59 + data[i * 4 + 2] * 0.11
  const calm = box(grey, w, h, 1) // removes camera grain first, or it would be sharpened too
  const wide = box(calm, w, h, 6)
  for (let i = 0; i < grey.length; i++) {
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = calm[i] + 3 * (calm[i] - wide[i])
  }
  return image
}
