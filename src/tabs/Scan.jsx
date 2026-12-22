import { useEffect, useRef, useState } from 'react'
import * as S from '../lib/shop.js'
import { cleanCode, codeFromPhoto, lookupName, watchVideo } from '../lib/scan.js'
import { PhotoButton } from '../ui.jsx'
import Receipt from './Receipt.jsx'

export default function Scan({ mode, setMode, ...props }) {
  const choice = (
    <div className="choice modes" role="group" aria-label="What to scan">
      {[['receipt', 'Receipt'], ['barcode', 'Price tag']].map(([id, name]) => (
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

  /** `tag` is what a price tag photo gave: { price, name }. */
  async function found(raw, tag = {}) {
    const barcode = cleanCode(raw)
    const here = state.stores.find((s) => s.id === state.storeId).name
    const priced = tag.price != null ? `The tag says ${S.peso(tag.price)}. Check it, then save it for ${here}.` : ''
    setError('')
    const product = S.findByReceipt(state, tag.name ?? '', barcode, { storeId: state.storeId, price: tag.price })
    if (product) {
      const item = state.list.find((i) => i.productId === product.id)
      return edit({
        title: product.name, barcode: barcode || product.barcode, price: tag.price, productId: product.id, itemId: item?.id, inCart: true,
        note: item?.inCart ? 'Already in your cart. Change how many if you’re getting more.' : priced || 'Check that the price is still right.',
        save: item?.inCart ? 'Update cart' : 'Add to cart',
      })
    }
    setBusy('Looking up the name…')
    const online = barcode ? await lookupName(barcode) : ''
    const name = online || tag.name || ''
    if (!alive.current) return
    setBusy('')
    edit({
      title: 'New item', barcode, name, price: tag.price, inCart: true, save: 'Add to cart',
      note: priced ? `${priced} Fix the name if it’s wrong.` : online ? 'Found online. Check the name, then type the shelf price.' : `Barcode ${barcode} is new. Type its name and price once and it’s saved.`,
    })
  }
  const latest = useRef(found)
  latest.current = found

  const [photo, setPhoto] = useState(null) // { file, url } while choosing where the price is
  const showPhoto = (file) => { setError(''); setPhoto({ file, url: URL.createObjectURL(file) }) }
  const closePhoto = () => { URL.revokeObjectURL(photo.url); setPhoto(null); setError('') }

  async function barcodeOnly() {
    setError('')
    setBusy('Reading the barcode…')
    let code = ''
    try { code = await codeFromPhoto(photo.file) } catch { /* same advice as not found */ }
    if (!alive.current) return
    setBusy('')
    if (!code) return setError('No barcode found in this photo. Take it closer and in good light, or type the number.')
    closePhoto()
    found(code)
  }

  async function tapped(e) {
    const box = e.currentTarget.getBoundingClientRect()
    // A keyboard press has no position, so it means the middle.
    const at = e.detail ? { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height } : { x: 0.5, y: 0.5 }
    setError('')
    setBusy('Reading the price tag…')
    let tag = null
    try {
      const { readTag } = await import('../lib/tag.js')
      tag = await readTag(photo.file, at, () => {})
    } catch { /* handled below */ }
    if (!alive.current) return
    setBusy('')
    if (!tag) {
      return setError(navigator.onLine ? 'The photo couldn’t be read. Try taking it again.'
        : 'The first price tag needs internet to download the reader (about 7 MB). After that it works offline.')
    }
    if (tag.price == null && !tag.code) return setError('No price found there. Tap right on the big price numbers, or take the photo closer.')
    // The store's logo is printed before the name.
    const [first, ...rest] = tag.name.split(' ')
    const logo = state.stores.some((s) => s.name.length === first.length && s.name[0].toUpperCase() === first[0]?.toUpperCase())
    closePhoto()
    found(tag.code, { ...tag, name: logo ? rest.join(' ') : tag.name })
  }

  const watching = !paused && !busy && !photo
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

  if (photo) {
    return (
      <main>
        <h1>Tap the price on the tag</h1>
        <button className="tap" disabled={Boolean(busy)} onClick={tapped}><img src={photo.url} alt="Your photo. Tap the big price numbers." /></button>
        {busy && <p className="strip" role="status">{busy}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="line" disabled={Boolean(busy)} onClick={barcodeOnly}>No price, just a barcode</button>
        <button className="text" disabled={Boolean(busy)} onClick={closePhoto}>Cancel</button>
      </main>
    )
  }

  return (
    <>
      <div className="camera">
        {/* The video stays in the page even after a problem, so the camera can recover. */}
        <video ref={video} muted playsInline autoPlay aria-label="Camera view" hidden={Boolean(problem)} />
        {problem ? <p role="alert">{problem} You can take a photo of the price tag or type the barcode number below.</p> : (
          <>
            <div className="frame" aria-hidden="true" />
            <p className="hint" role="status">{busy || (slow ? 'Not reading? Move back a little, or take a photo' : 'Point the camera at the barcode')}</p>
          </>
        )}
      </div>
      <main>
        {choice}
        <h1>Scan a price tag</h1>
        <p className="soft">A photo of the shelf tag reads the price, name, and barcode. The live camera above reads the barcode only.</p>
        <div className="pair">
          <PhotoButton camera className="main" disabled={Boolean(busy)} onPhoto={showPhoto}>Take a photo</PhotoButton>
          <PhotoButton className="line" disabled={Boolean(busy)} onPhoto={showPhoto}>Choose photo</PhotoButton>
        </div>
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
