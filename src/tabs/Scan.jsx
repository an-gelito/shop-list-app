import { useEffect, useRef, useState } from 'react'
import * as S from '../lib/shop.js'
import { cleanCode, codeFromPhoto, lookupName, watchVideo } from '../lib/scan.js'
import { PhotoButton } from '../ui.jsx'
import Receipt from './Receipt.jsx'

export default function Scan({ mode, setMode, ...props }) {
  const choice = (
    <div className="choice modes" role="group" aria-label="What to scan">
      {[['receipt', 'Receipt'], ['barcode', 'Barcode']].map(([id, name]) => (
        <button key={id} aria-pressed={mode === id} onClick={() => setMode(id)}>{name}</button>
      ))}
    </div>
  )
  return mode === 'receipt' ? <Receipt {...props} choice={choice} /> : <Barcode {...props} choice={choice} />
}

function Barcode({ state, edit, paused, choice }) {
  const video = useRef(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState('')
  const [slow, setSlow] = useState(false)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  async function found(raw) {
    const barcode = cleanCode(raw)
    setError('')
    const product = S.findByBarcode(state, barcode)
    if (product) {
      const item = state.list.find((i) => i.productId === product.id)
      return edit({
        title: product.name, barcode, productId: product.id, itemId: item?.id, inCart: true,
        note: item?.inCart ? 'Already in your cart. Change how many if you’re getting more.' : 'Check that the price is still right.',
        save: item?.inCart ? 'Update cart' : 'Add to cart',
      })
    }
    setBusy('Looking up the name…')
    const name = await lookupName(barcode)
    if (!alive.current) return
    setBusy('')
    edit({
      title: 'New item', barcode, name, inCart: true, save: 'Add to cart',
      note: name ? 'Found online. Check the name, then type the shelf price.' : `Barcode ${barcode} is new. Type its name and price once and it’s saved.`,
    })
  }
  const latest = useRef(found)
  latest.current = found

  async function photo(file) {
    setError('')
    setBusy('Reading the photo…')
    let code = ''
    try { code = await codeFromPhoto(file) } catch { /* same advice as not found */ }
    if (!alive.current) return
    setBusy('')
    if (code) found(code)
    else setError('No barcode found in that photo. Try again closer, flat, and in good light, or type the number.')
  }

  const watching = !paused && !busy
  useEffect(() => {
    if (!watching) return
    let stream, stop, run = 0
    const off = () => { run++; stop?.(); stop = null; stream?.getTracks().forEach((t) => t.stop()); stream = null }
    async function start() {
      off()
      const mine = run
      if (!navigator.mediaDevices?.getUserMedia) return setProblem('The camera isn’t available in this browser.')
      try {
        const got = await navigator.mediaDevices.getUserMedia({
          audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
        })
        if (mine !== run) return got.getTracks().forEach((t) => t.stop())
        stream = got
        const [track] = got.getVideoTracks()
        if (track.getCapabilities?.().focusMode?.includes('continuous')) {
          track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {})
        }
        video.current.srcObject = got
        await video.current.play()
        if (mine !== run) return
        setProblem('')
        stop = watchVideo(video.current, (code) => { off(); latest.current(code) },
          (e) => { off(); setProblem(`The scanner couldn’t start (${e.name}).`) })
      } catch (e) {
        if (mine !== run) return
        off()
        setProblem(e.name === 'NotAllowedError' ? 'Camera access is off. Allow the camera for this app in your phone’s settings.'
          : `The camera couldn’t start (${e.name}).`)
      }
    }
    // Phones stop the camera when you leave the app, so start it again on return.
    const visible = () => { if (document.hidden) off(); else start() }
    start()
    const hint = setTimeout(() => setSlow(true), 7000)
    document.addEventListener('visibilitychange', visible)
    return () => { off(); clearTimeout(hint); document.removeEventListener('visibilitychange', visible) }
  }, [watching])

  return (
    <>
      <div className="camera">
        {/* The video stays in the page even after a problem, so the camera can recover. */}
        <video ref={video} muted playsInline autoPlay aria-label="Camera view" hidden={Boolean(problem)} />
        {problem ? <p role="alert">{problem} You can take a photo of the barcode or type its number below.</p> : (
          <>
            <div className="frame" aria-hidden="true" />
            <p className="hint" role="status">{busy || (slow ? 'Not reading? Move back a little, or take a photo' : 'Point the camera at the barcode')}</p>
          </>
        )}
      </div>
      <main>
        {choice}
        <h1>Scan a barcode</h1>
        <PhotoButton camera className="line" disabled={Boolean(busy)} onPhoto={photo}>Take a photo of the barcode</PhotoButton>
        <form noValidate onSubmit={(e) => {
          e.preventDefault()
          if (busy) return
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
