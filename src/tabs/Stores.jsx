import { useState } from 'react'
import * as S from '../lib/shop.js'
import { Confirm } from '../ui.jsx'

export default function Stores({ state, update, go }) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [removing, setRemoving] = useState(null)
  const [dropping, setDropping] = useState(null)
  const cmp = S.compareStores(state)
  const diffs = S.differences(state).slice(0, 6)
  const left = (t) => {
    if (t.missing) return `${t.missing} ${t.missing === 1 ? 'item has' : 'items have'} no price yet`
    if (!state.budget) return 'Set a budget to see what’s left'
    const n = state.budget - t.total
    return n < 0 ? `${S.peso(-n)} over your budget` : `${S.peso(n)} left after shopping`
  }
  const choose = (id) => update((s) => ({ ...s, storeId: id }))
  const count = state.list.length

  return (
    <main>
      <h1>{!count ? 'Your stores' : !cmp.best ? 'Compare your list'
        : cmp.saves ? `${cmp.best.name} is ${S.peso(cmp.saves)} cheaper for this list` : 'Same total at your cheapest stores'}</h1>
      <div className="stores">
        {cmp.totals.map((t) => {
          const on = t.store.id === state.storeId
          return (
            <button key={t.store.id} className={'store' + (on ? ' on' : '')} aria-pressed={on} onClick={() => choose(t.store.id)}>
              <span className="between"><b>{t.store.name}</b>{count > 0 && <span className="total">{S.peso(t.total)}</span>}</span>
              <span className="small">{on ? 'You’re shopping here' : 'Tap to shop here'}{count > 0 && ` · ${left(t)}`}</span>
            </button>
          )
        })}
      </div>
      {cmp.best && cmp.splitSaves > 0 && <p className="soft">Buying each item where it’s cheapest saves {S.peso(cmp.splitSaves)} more. Go to both only if your extra fare is less than that.</p>}
      {count > 0 && !cmp.best && <p className="soft">Add prices from at least two stores for every item on your list to see which is cheaper. The app never guesses a price.</p>}
      {diffs.length > 0 && (
        <section>
          <h2>Biggest price differences</h2>
          {diffs.map((d) => (
            <div className="row" key={d.id}><span className="grow strong">{d.name}</span>
              <span className="soft">{S.peso(d.diff)} less at</span><span className="tag">{d.store.name}</span></div>
          ))}
        </section>
      )}
      <button className="main" onClick={() => go('list')}>Shop at {state.stores.find((s) => s.id === state.storeId).name}</button>

      <section>
        <h2>Saved prices</h2>
        {!state.products.length && <p className="soft">Prices you type are saved here, with the date you last checked them.</p>}
        {state.products.toSorted((a, b) => a.name.localeCompare(b.name)).map((p) => (
          <div className="row" key={p.id}><div className="grow stack"><span className="strong">{p.name}</span>
            <span className="soft">{state.stores.filter((s) => p.prices[s.id]).map((s) =>
              `${s.name} ${S.peso(p.prices[s.id].c)}${p.unit === 'kg' ? '/kg' : ''}, ${new Date(p.prices[s.id].at).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' })}`).join(' · ') || 'No price yet'}</span></div>
            <button className="text" aria-label={`Remove ${p.name}`} onClick={() => setDropping(p)}>Remove</button></div>
        ))}
      </section>

      <section>
        <h2>Edit stores</h2>
        {state.stores.map((s) => (
          <div className="row" key={s.id}><span className="grow strong">{s.name}</span>
            {state.stores.length > 1 && <button className="text" aria-label={`Remove ${s.name}`} onClick={() => setRemoving(s)}>Remove</button>}</div>
        ))}
        <form noValidate onSubmit={(e) => {
          e.preventDefault()
          if (S.addStore(state, name) === state) return setError(name.trim() ? 'You already have that store.' : 'Type the store’s name.')
          update((s) => S.addStore(s, name))
          setName('')
        }}>
          <label>New store
            <input value={name} maxLength={30} autoComplete="off" onChange={(e) => { setName(e.target.value); setError('') }} />
          </label>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="line">Add store</button>
        </form>
      </section>
      {dropping && <Confirm title={`Remove ${dropping.name}?`} yes="Remove item" text="Its saved prices are deleted, and it leaves your list. Past trips stay the same."
        onYes={() => update((s) => S.removeProduct(s, dropping.id))} onClose={() => setDropping(null)} />}
      {removing && <Confirm title={`Remove ${removing.name}?`} yes="Remove store" text="All the prices you saved for it are deleted too."
        onYes={() => update((s) => S.removeStore(s, removing.id))} onClose={() => setRemoving(null)} />}
    </main>
  )
}
