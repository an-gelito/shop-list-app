import { useEffect, useRef, useState } from 'react'
import * as S from '../lib/shop.js'
import { addsUp, better, parseReceipt } from '../lib/receipt.js'
import { PhotoButton } from '../ui.jsx'

const isoDay = (t) => new Date(t).toLocaleDateString('en-CA')
const money = (c) => (c == null ? '' : String(c / 100))

export default function Receipt({ state, update, go, choice, draft, setDraft }) {
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [pasted, setPasted] = useState('')
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])

  function take(r) {
    if (!r.items.length) return setError('No items with prices were found. Lay the receipt flat, fill the photo with it, and try again in good light.')
    const storeId = draft?.storeId ?? S.findStore(state, r.head)?.id ?? state.storeId
    const rows = r.items.map((i) => {
      const known = S.findByReceipt(state, i.raw, i.barcode, { storeId, price: i.price })
      return { id: S.newId(), raw: i.raw, barcode: i.barcode, unit: i.unit, name: known?.name ?? i.raw, qty: String(i.qty), price: money(i.price) }
    })
    setError('')
    setPasted('')
    // Reading another part of a long receipt adds to what is already here.
    setDraft((d) => ({
      storeId: d?.storeId ?? storeId,
      day: d?.day ?? r.day ?? isoDay(Date.now()),
      rows: [...(d?.rows ?? []), ...rows],
      discount: money((S.parsePeso(d?.discount ?? '') ?? 0) + r.discount || null),
      total: r.total != null ? money(r.total) : d?.total ?? '',
    }))
  }

  async function photo(file) {
    setError('')
    setBusy('Getting the reader ready…')
    try {
      const { readPhoto } = await import('../lib/ocr.js')
      const read = async (label, options) => parseReceipt(await readPhoto(file,
        (n) => alive.current && setBusy(n == null ? 'Getting the reader ready…' : `${label}… ${n}%`), options))
      let r = await read('Reading your receipt')
      // When the items don't add up, a second look without trimming the edges often helps.
      if (alive.current && !addsUp(r)) r = better(r, await read('Checking again', { crop: false }))
      if (alive.current) take(r)
    } catch {
      if (alive.current) setError(navigator.onLine
        ? 'The photo couldn’t be read. Try again, or paste the receipt’s text instead.'
        : 'The first receipt needs internet to download the reader (about 7 MB). After that it works offline.')
    }
    if (alive.current) setBusy('')
  }

  const photos = (
    <div className="pair">
      <PhotoButton camera className="main" disabled={Boolean(busy)} onPhoto={photo}>Take a photo</PhotoButton>
      <PhotoButton className="line" disabled={Boolean(busy)} onPhoto={photo}>Choose photo</PhotoButton>
    </div>
  )
  const status = <>
    {busy && <p className="strip" role="status">{busy}</p>}
    {error && <p className="error" role="alert">{error}</p>}
  </>

  if (!draft) {
    return (
      <main>
        {choice}
        <h1>Scan a receipt</h1>
        <p>After you pay, take a photo of your receipt. You check the items, then their prices and your spending are saved.</p>
        {photos}
        {status}
        <p className="soft">Lay it flat, fill the photo with the receipt, and avoid shadows. The photo stays on your phone.</p>
        <details>
          <summary><span className="strong">Photo not reading well? Paste the text</span></summary>
          <p className="soft">Open the photo in your phone’s gallery, copy the text from it (Live Text on iPhone, Google Lens on Android), then paste it here.</p>
          <label>Receipt text
            <textarea rows="6" value={pasted} onChange={(e) => { setPasted(e.target.value); setError('') }} />
          </label>
          <button className="line" onClick={() => take(parseReceipt(pasted))}>Read this text</button>
        </details>
      </main>
    )
  }

  const set = (o) => { setDraft({ ...draft, ...o }); setError('') }
  const setRow = (id, o) => set({ rows: draft.rows.map((r) => (r.id === id ? { ...r, ...o } : r)) })
  const lines = draft.rows.map((r) => S.lineTotal(S.parsePeso(r.price), S.parseQty(r.qty, 'kg') ?? 0))
  const discount = draft.discount.trim() ? S.parsePeso(draft.discount) : 0
  const sum = Math.max(0, lines.reduce((a, n) => a + (n ?? 0), 0) - (discount ?? 0))
  const typedTotal = draft.total.trim() ? S.parsePeso(draft.total) : null
  const gap = typedTotal == null ? 0 : typedTotal - sum
  const today = draft.day === isoDay(Date.now())
  const cart = S.summary(state).inCart

  function save() {
    if (!draft.rows.length) return setError('Add at least one item.')
    const rows = []
    for (const r of draft.rows) {
      const name = r.name.trim(), price = S.parsePeso(r.price)
      // A weight like 1.25 means the item is sold by the kilo.
      const unit = S.parseQty(r.qty, 'pc') == null ? 'kg' : r.unit
      const qty = S.parseQty(r.qty, unit)
      if (!name) return setError('One item has no name. Type it, or remove the item.')
      if (qty == null) return setError(`Check how many for ${name}.`)
      if (price == null) return setError(`Check the price of ${name}.`)
      rows.push({ raw: r.raw, name, barcode: r.barcode, qty, unit, price })
    }
    if (discount == null) return setError('Check the discount.')
    if (draft.total.trim() && typedTotal == null) return setError('Check the total.')
    const at = today ? Date.now() : new Date(draft.day + 'T12:00').getTime()
    if (!Number.isFinite(at) || at > Date.now()) return setError('Check the date.')
    update((s) => S.saveReceipt(s, { storeId: draft.storeId, at, total: typedTotal ?? sum, rows }))
    setDraft(null)
    go('spending')
  }

  return (
    <main>
      {choice}
      <h1>Check your receipt</h1>
      <p className="soft">The reader can make mistakes. Check the store, date, and prices, and fix any wrong name. It remembers the names you change.</p>
      <div className="pair">
        <label>Store
          <select value={draft.storeId} onChange={(e) => set({ storeId: e.target.value })}>
            {state.stores.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>Date
          <input type="date" value={draft.day} max={isoDay(Date.now())} onChange={(e) => set({ day: e.target.value })} />
        </label>
      </div>
      <datalist id="receipt-names">{state.products.map((p) => <option key={p.id} value={p.name} />)}</datalist>
      <section>
        <h2>{draft.rows.length} {draft.rows.length === 1 ? 'item' : 'items'}</h2>
        {draft.rows.map((r, n) => (
          <fieldset className="receipt-row" key={r.id}>
            <legend className="sr">Item {n + 1}</legend>
            <label>Item name
              <input value={r.name} list="receipt-names" autoComplete="off" maxLength={80} onChange={(e) => setRow(r.id, { name: e.target.value })} />
            </label>
            {r.raw && S.receiptKey(r.raw) !== S.receiptKey(r.name) && <p className="soft">On the receipt: {r.raw}</p>}
            <div className="triple">
              <label>How many
                <input inputMode="decimal" value={r.qty} onChange={(e) => setRow(r.id, { qty: e.target.value })} />
              </label>
              <label>Price each
                <input inputMode="decimal" value={r.price} onChange={(e) => setRow(r.id, { price: e.target.value })} />
              </label>
              <button className="text" aria-label={`Remove ${r.name || 'item'}`} onClick={() => set({ rows: draft.rows.filter((x) => x.id !== r.id) })}>Remove</button>
            </div>
          </fieldset>
        ))}
        <button className="text" onClick={() => set({ rows: [...draft.rows, { id: S.newId(), raw: '', barcode: '', unit: 'pc', name: '', qty: '1', price: '' }] })}>Add a missing item</button>
      </section>
      <div className="pair">
        <label>Discount
          <input inputMode="decimal" placeholder="0" value={draft.discount} onChange={(e) => set({ discount: e.target.value })} />
        </label>
        <label>Total paid
          <input inputMode="decimal" placeholder={money(sum)} value={draft.total} onChange={(e) => set({ total: e.target.value })} />
        </label>
      </div>
      <p className={'strip' + (Math.abs(gap) > 5 ? ' over' : '')} role="status">
        {Math.abs(gap) > 5
          ? <span>Items add up to {S.peso(sum)}, but the total is {S.peso(typedTotal)}. Look for a {gap > 0 ? 'missing item or low price' : 'repeated item or high price'}.</span>
          : <><span>Items add up to</span><span>{S.peso(sum)}</span></>}
      </p>
      {today && cart > 0 && <p className="soft">Saving also finishes your trip: the {cart} {cart === 1 ? 'item' : 'items'} in your cart will leave your list.</p>}
      {status}
      <button className="main" disabled={Boolean(busy)} onClick={save}>Save receipt</button>
      <PhotoButton camera className="line" disabled={Boolean(busy)} onPhoto={photo}>Long receipt? Add the next part</PhotoButton>
      <button className="text" onClick={() => { setDraft(null); setError('') }}>Discard this receipt</button>
    </main>
  )
}
