import { useEffect, useRef, useState } from 'react'
import * as S from '../lib/shop.js'
import { cleanCode, lookupName, watchVideo } from '../lib/scan.js'

export default function Scan({ state, edit, paused }) {
  const video = useRef(null)
  const [problem, setProblem] = useState('')
  const [looking, setLooking] = useState(false)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  async function found(raw) {
    const barcode = cleanCode(raw)
    const product = S.findByBarcode(state, barcode)
    if (product) {
      const item = state.list.find((i) => i.productId === product.id)
      return edit({
        title: product.name, barcode, productId: product.id, itemId: item?.id, inCart: true,
        note: item?.inCart ? 'Already in your cart. Change how many if you’re getting more.' : 'Check that the price is still right.',
        save: item?.inCart ? 'Update cart' : 'Add to cart',
      })
    }
    setLooking(true)
    const name = await lookupName(barcode)
    if (!alive.current) return
    setLooking(false)
    edit({
      title: 'New item', barcode, name, inCart: true, save: 'Add to cart',
      note: name ? 'Found online. Check the name, then type the shelf price.' : `Barcode ${barcode} is new. Type its name and price once and it’s saved.`,
    })
  }
  const latest = useRef(found)
  latest.current = found

  const watching = !paused && !looking
  useEffect(() => {
    if (!watching) return
    let stream, stop, gone = false
    const off = () => { stop?.(); stream?.getTracks().forEach((t) => t.stop()); stream = null }
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) return setProblem('The camera isn’t available here. Type the barcode number below.')
      try {
        const got = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        })
        if (gone || document.hidden) return got.getTracks().forEach((t) => t.stop())
        off()
        stream = got
        video.current.srcObject = got
        await video.current.play()
        setProblem('')
        stop = watchVideo(video.current, (code) => { off(); latest.current(code) },
          () => { off(); setProblem('The scanner couldn’t start. Type the barcode number below.') })
      } catch (e) {
        if (gone) return
        off()
        setProblem(e.name === 'NotAllowedError'
          ? 'Camera access is off. Allow it in your browser settings, or type the barcode number below.'
          : 'The camera couldn’t start. Type the barcode number below.')
      }
    }
    // Phones stop the camera when you leave the app, so start it again on return.
    const visible = () => { if (document.hidden) off(); else start() }
    start()
    document.addEventListener('visibilitychange', visible)
    return () => { gone = true; off(); document.removeEventListener('visibilitychange', visible) }
  }, [watching])

  return (
    <>
      <div className="camera">
        {problem ? <p role="alert">{problem}</p> : <video ref={video} muted playsInline aria-label="Camera view" />}
        {!problem && <div className="frame" aria-hidden="true" />}
        {!problem && <p className="hint" role="status">{looking ? 'Looking up the name…' : 'Point the camera at the barcode'}</p>}
      </div>
      <main>
        <h1>Scan an item</h1>
        <form noValidate onSubmit={(e) => {
          e.preventDefault()
          if (looking) return
          const code = cleanCode(typed)
          if (code.length < 8 || code.length > 14) return setError('Type all the numbers under the barcode (8 to 14 digits).')
          setTyped('')
          found(code)
        }}>
          <label>Or type the barcode number
            <input inputMode="numeric" autoComplete="off" value={typed} onChange={(e) => { setTyped(e.target.value); setError('') }} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="line">Find item</button>
        </form>
        <button className="text" onClick={() => edit({ title: 'Add an item', save: 'Add to cart', inCart: true })}>No barcode? Add it by name</button>
      </main>
    </>
  )
}
