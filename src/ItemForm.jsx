import { useState } from 'react'
import * as S from './lib/shop.js'
import { Dialog } from './ui.jsx'

const priceText = (product, storeId) => {
  const c = product && S.priceAt(product, storeId)
  return c == null ? '' : String(c / 100)
}
const pricesOf = (state, product) =>
  Object.fromEntries(state.stores.map((s) => [s.id, priceText(product, s.id)]))

/** One form for adding, editing, and confirming a scanned item. */
export default function ItemForm({ state, start, onSave, onRemove, onClose }) {
  const item = state.list.find((i) => i.id === start.itemId)
  const [productId, setProductId] = useState(start.productId ?? null)
  const first = state.products.find((p) => p.id === start.productId)
  const [f, setF] = useState(() => ({
    name: first?.name ?? start.name ?? '',
    unit: first?.unit ?? 'pc',
    want: first?.want ?? false,
    qty: String(item?.qty ?? 1),
    off: item?.off ? String(item.off / 100) : '',
    // A price just read from the shelf is newer than the saved one.
    prices: { ...pricesOf(state, first), ...(start.price != null && { [state.storeId]: String(start.price / 100) }) },
  }))
  const [error, setError] = useState('')
  const set = (o) => { setF((old) => ({ ...old, ...o })); setError('') }

  function setName(name) {
    // Picking a saved product fills in its prices (only while adding).
    const known = !start.itemId && !start.barcode && S.findByName(state, name)
    if (known) {
      setProductId(known.id)
      set({ name, unit: known.unit, want: known.want, prices: pricesOf(state, known) })
    } else {
      if (!start.itemId && !start.barcode && productId) {
        setProductId(null)
        set({ name, prices: pricesOf(state, null) })
      } else set({ name })
    }
  }

  function read() {
    if (!f.name.trim()) return { error: 'Type the item’s name.' }
    const qty = S.parseQty(f.qty, f.unit)
    if (qty == null) return { error: f.unit === 'pc' ? 'How many must be a whole number, like 2.' : 'Type the weight in kilos, like 1.5.' }
    const prices = {}
    for (const s of state.stores) {
      const text = f.prices[s.id].trim()
      prices[s.id] = text ? S.parsePeso(text) : null
      if (text && prices[s.id] == null) return { error: `Check the ${s.name} price. It should look like 25 or 25.50.` }
    }
    const off = f.off.trim() ? S.parsePeso(f.off) : 0
    if (off == null) return { error: 'Check the discount. It should look like 5 or 5.50.' }
    const inCart = item?.inCart || Boolean(start.inCart)
    if (inCart && prices[state.storeId] == null) return { error: `Type the ${here.name} price so your money left stays right.` }
    return { form: { itemId: start.itemId, productId, barcode: start.barcode, name: f.name, unit: f.unit, want: f.want, qty, off, prices, inCart } }
  }

  const here = state.stores.find((s) => s.id === state.storeId)
  const ordered = [here, ...state.stores.filter((s) => s !== here)]
  const result = read()
  const total = result.form && S.lineTotal(result.form.prices[state.storeId], result.form.qty, result.form.off)
  const after = result.form && total != null
    ? S.summary(S.saveItem(state, { ...result.form, inCart: true })).left : null
  const step = (n) => set({ qty: String(Math.max(1, (S.parseQty(f.qty, 'kg') ?? 0) + n)) })

  return (
    <Dialog title={start.title} onClose={onClose}>
      <form noValidate onSubmit={(e) => {
        e.preventDefault()
        if (result.error) setError(result.error)
        else onSave(result.form)
      }}>
        {start.note && <p className="soft">{start.note}</p>}
        <label>Item name
          <input value={f.name} list="known" autoComplete="off" maxLength={80} onChange={(e) => setName(e.target.value)} />
        </label>
        <datalist id="known">{state.products.map((p) => <option key={p.id} value={p.name} />)}</datalist>

        <div className="pair">
          <label>Sold by
            <select value={f.unit} onChange={(e) => set({ unit: e.target.value })}>
              <option value="pc">Piece or pack</option>
              <option value="kg">Kilo</option>
            </select>
          </label>
          <label>{f.unit === 'kg' ? 'Kilos' : 'How many'}
            <span className="stepper">
              <button type="button" aria-label="One less" onClick={() => step(-1)}>−</button>
              <input inputMode="decimal" value={f.qty} onChange={(e) => set({ qty: e.target.value })} />
              <button type="button" aria-label="One more" onClick={() => step(1)}>+</button>
            </span>
          </label>
        </div>

        <fieldset>
          <legend>Price {f.unit === 'kg' ? 'per kilo' : 'each'}, in pesos</legend>
          <div className="grid2">
            {ordered.map((s) => (
              <label key={s.id}>{s.name}{s === here ? ' (you’re here)' : ''}
                <input inputMode="decimal" value={f.prices[s.id]} placeholder="No price yet"
                  onChange={(e) => set({ prices: { ...f.prices, [s.id]: e.target.value } })} />
              </label>
            ))}
          </div>
        </fieldset>

        <div className="pair">
          <fieldset>
            <legend>Need or want?</legend>
            <div className="choice">
              {[['Need', false], ['Want', true]].map(([t, v]) => (
                <label key={t}><input type="radio" name="want" checked={f.want === v} onChange={() => set({ want: v })} /><span>{t}</span></label>
              ))}
            </div>
          </fieldset>
          <label>Discount, in pesos
            <input inputMode="decimal" value={f.off} placeholder="0" onChange={(e) => set({ off: e.target.value })} />
          </label>
        </div>

        {total != null && (
          <p className={'strip' + (state.budget && after < 0 ? ' over' : '')}>
            <span>Total {S.peso(total)}</span>
            {state.budget > 0 && <span>{after < 0 ? `${S.peso(-after)} over budget` : `${S.peso(after)} left after`}</span>}
          </p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="main">{start.save}</button>
        {onRemove && <button type="button" className="line" onClick={onRemove}>Remove from list</button>}
      </form>
    </Dialog>
  )
}
