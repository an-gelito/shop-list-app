import { useState } from 'react'
import * as S from '../lib/shop.js'
import { Confirm } from '../ui.jsx'

const qtyText = (r) => r.product.unit === 'kg' ? `${r.qty} kg` : r.qty > 1 ? `${r.qty} pcs` : '1 pc'

function Row({ state, r, onToggle, onEdit }) {
  const cheaper = S.cheaperElsewhere(state, r.product)
  const price = S.priceAt(r.product, state.storeId)
  return (
    <div className="item">
      <input type="checkbox" checked={r.inCart} aria-label={`${r.product.name} in cart`} onChange={onToggle} />
      <button className="grow" onClick={onEdit}>
        <span className="between"><span className="strong">{r.product.name}</span>
          <span className="amount">{r.total == null ? 'Add price' : S.peso(r.total)}</span></span>
        <span className="soft">{r.product.want ? 'Want' : 'Need'} · {qtyText(r)}{price != null && r.qty !== 1 ? ` × ${S.peso(price)}` : ''}
          {r.off > 0 ? ` · ${S.peso(r.off)} off` : ''}{cheaper ? ` · ${S.peso(cheaper.diff)} less at ${cheaper.store.name}` : ''}</span>
      </button>
    </div>
  )
}

export default function List({ state, update, edit, go, askBudget }) {
  const [finishing, setFinishing] = useState(false)
  const sum = S.summary(state)
  const all = S.rows(state)
  const plan = S.suggestCuts(state)
  const store = state.stores.find((s) => s.id === state.storeId)
  const used = state.budget ? Math.min(100, (sum.cart / state.budget) * 100) : 0

  const open = (r, o = {}) => edit({ title: 'Edit item', save: 'Save', itemId: r.id, productId: r.product.id, barcode: r.product.barcode, ...o })
  function toggle(r) {
    if (!r.inCart && r.total == null) {
      open(r, { title: 'What’s the price?', save: 'Add to cart', inCart: true })
    } else update((s) => S.toggleItem(s, r.id))
  }
  const group = (rows) => rows.map((r) => <Row key={r.id} state={state} r={r} onToggle={() => toggle(r)} onEdit={() => open(r)} />)

  return (
    <>
      <header className={'top ' + sum.status}>
        <div className="between">
          <h1>Shopping at {store.name}</h1>
          <button className="text" onClick={() => go('stores')}>Change</button>
        </div>
        {state.budget ? (
          <>
            <div className="between end">
              <span className="big">{S.peso(Math.abs(sum.left))}</span>
              <span>{sum.left < 0 ? 'over' : 'left of'} {S.peso(state.budget)}</span>
            </div>
            <div className="bar" aria-hidden="true"><div style={{ width: used + '%' }} /></div>
            <div className="between small"><span>{S.peso(sum.cart)} in cart</span>
              <span>{sum.spare < 0 ? `${S.peso(-sum.spare)} short for this list` : `${S.peso(sum.spare)} spare after this list`}</span></div>
          </>
        ) : <button className="main pink" onClick={askBudget}>Set your budget</button>}
      </header>
      <main>
        {sum.status === 'near' && <p className="strip" role="status">Almost at your budget. Check before you add more.</p>}
        {plan.short > 0 && (
          <section className="strip block" role="status">
            <p className="strong">{plan.cuts.length
              ? plan.enough ? 'To fit your budget, skip these wants:' : 'Skipping these wants helps, but isn’t enough:'
              : 'Your list is over budget and has no wants to skip. Try fewer pieces or a cheaper store.'}</p>
            {plan.cuts.map((r) => (
              <div className="between" key={r.id}><span>{r.product.name}, {S.peso(r.total)}</span>
                <button className="text" onClick={() => update((s) => S.removeItem(s, r.id))}>Skip it</button></div>
            ))}
          </section>
        )}
        {all.length === 0 && <p className="empty">Nothing on your list yet. Add what you need to buy, or scan it.</p>}
        {sum.count > sum.inCart && <section><div className="between"><h2>Still to get</h2><span className="soft">{sum.inCart} of {sum.count} in cart</span></div>
          {group(all.filter((r) => !r.inCart))}</section>}
        {sum.inCart > 0 && <section><h2>In your cart</h2>{group(all.filter((r) => r.inCart))}</section>}
        {sum.noPrice > 0 && <p className="soft">{sum.noPrice} {sum.noPrice === 1 ? 'item has' : 'items have'} no {store.name} price, so the total is not complete.</p>}
        <button className="line" onClick={() => edit({ title: 'Add an item', save: 'Add to list' })}>Add an item</button>
        {sum.inCart > 0 && <button className="main" onClick={() => setFinishing(true)}>Finish trip</button>}
      </main>
      {finishing && <Confirm title="Finish this trip?" yes="Finish trip"
        text={`${S.peso(sum.cart)} at ${store.name} goes to your spending. ${sum.count > sum.inCart ? 'Items you didn’t get stay on your list.' : 'Your list will be empty for next time.'}`}
        onYes={() => { update((s) => S.finishTrip(s)); go('spending') }} onClose={() => setFinishing(false)} />}
    </>
  )
}
