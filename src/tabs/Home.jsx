import { useRef, useState } from 'react'
import * as S from '../lib/shop.js'
import { Confirm, Dialog } from '../ui.jsx'

export function BudgetDialog({ state, update, onClose }) {
  const [text, setText] = useState(state.budget ? String(state.budget / 100) : '')
  const [error, setError] = useState('')
  return (
    <Dialog title="Your budget" onClose={onClose}>
      <form noValidate onSubmit={(e) => {
        e.preventDefault()
        const budget = S.parsePeso(text)
        if (!budget) return setError('Type an amount, like 1000.')
        update((s) => ({ ...s, budget }))
        onClose()
      }}>
        <label>How much can you spend, in pesos?
          <input inputMode="decimal" value={text} onChange={(e) => { setText(e.target.value); setError('') }} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="main">Save budget</button>
      </form>
    </Dialog>
  )
}

export default function Home({ state, update, go, askBudget }) {
  const sum = S.summary(state)
  const cmp = S.compareStores(state)
  const spent = S.monthTrips(state).reduce((a, t) => a + t.total, 0)
  const file = useRef(null)
  const [incoming, setIncoming] = useState(null)
  const [note, setNote] = useState('')
  const store = state.stores.find((s) => s.id === state.storeId).name

  async function backup() {
    const name = `shop-list-backup-${new Date().toLocaleDateString('en-CA')}.json`
    const f = new File([JSON.stringify(state)], name, { type: 'application/json' })
    // On phones the share sheet lets you send the file to your other phone.
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) {
      try { await navigator.share({ files: [f] }); return } catch (e) { if (e.name === 'AbortError') return }
    }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(f), download: name })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }

  async function pick(e) {
    const f = e.target.files[0]
    e.target.value = ''
    if (!f) return
    const data = S.readBackup(await f.text())
    setNote(data ? '' : 'That file isn’t a Shop List backup. Nothing was changed.')
    setIncoming(data)
  }

  return (
    <main>
      <h1>Today’s shopping</h1>
      <section className={'card' + (sum.status === 'over' ? ' over' : '')}>
        <div className="between">
          <span className="strong">{sum.status === 'over' ? 'Over budget by' : 'Money left'}</span>
          <button className="ghost" onClick={askBudget}>{state.budget ? `Budget ${S.peso(state.budget)}` : 'Set budget'}</button>
        </div>
        <div className="huge">{state.budget ? S.peso(Math.abs(sum.left)) : '₱—'}</div>
        <p>{!state.budget ? 'Start with how much you can spend.'
          : sum.inCart ? `${S.peso(sum.cart)} in your cart at ${store}`
            : sum.count ? `Your list costs about ${S.peso(sum.toGet)} at ${store}` : 'Your list is empty.'}</p>
        <button className="main pink" onClick={state.budget ? () => go('list') : askBudget}>
          {!state.budget ? 'Set your budget' : sum.inCart ? 'Continue shopping' : sum.count ? 'Open your list' : 'Make your list'}
        </button>
      </section>

      {sum.count > 0 && (
        <section>
          <h2>Cost of your list</h2>
          {cmp.totals.map((t) => (
            <div className="row" key={t.store.id}>
              <span className="grow strong">{t.store.name}</span>
              <span className="soft">{t.missing ? `${t.missing} no price yet`
                : cmp.best === t.store && cmp.saves > 0 ? `${S.peso(cmp.saves)} cheaper` : ''}</span>
              <span className="amount">{S.peso(t.total)}</span>
            </div>
          ))}
          <button className="text" onClick={() => go('stores')}>Compare prices</button>
        </section>
      )}

      <button className="month" onClick={() => go('spending')}><span>Spent this month</span><b>{S.peso(spent)}</b></button>

      <section>
        <h2>Backup</h2>
        <p className="soft">Your data stays on this phone. Save a backup, or use it to copy everything to another phone.</p>
        <div className="pair">
          <button className="line" onClick={backup}>Save backup</button>
          <button className="line" onClick={() => file.current.click()}>Load backup</button>
        </div>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={pick} />
        {note && <p className="error" role="alert">{note}</p>}
      </section>
      {incoming && <Confirm title="Load this backup?" yes="Replace my data"
        text={`It has ${incoming.products.length} saved products and ${incoming.trips.length} trips. It replaces everything on this phone now.`}
        onYes={() => update(() => incoming)} onClose={() => setIncoming(null)} />}
    </main>
  )
}
