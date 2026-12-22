import { useState } from 'react'
import * as S from '../lib/shop.js'
import { Confirm } from '../ui.jsx'

const day = (at) => new Date(at).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })
const versus = (n) => n < 0 ? `${S.peso(-n)} over budget` : `${S.peso(n)} under budget`

export default function Spending({ state, update, go, setMode }) {
  const [removing, setRemoving] = useState(null)
  const month = S.monthTrips(state)
  const spent = month.reduce((a, t) => a + t.total, 0)
  const budgeted = month.filter((t) => t.budget)
  const saved = budgeted.reduce((a, t) => a + t.budget - t.total, 0)
  return (
    <main>
      <h1>{new Date().toLocaleDateString('en-PH', { month: 'long' })} spending</h1>
      <section className="card soft-card">
        <span className="strong">Spent in {month.length} {month.length === 1 ? 'trip' : 'trips'}</span>
        <div className="huge">{S.peso(spent)}</div>
        {budgeted.length > 0 && <p>{versus(saved)}</p>}
      </section>
      <button className="main" onClick={() => { setMode('receipt'); go('scan') }}>Add a receipt</button>
      <section>
        <h2>Your trips</h2>
        {!state.trips.length && <p className="empty">No trips yet. When you finish shopping, scan your receipt or tap “Finish trip” in your list.</p>}
        {state.trips.map((t) => (
          <details key={t.id}>
            <summary>
              <span className="between strong"><span>{t.store}</span><span>{S.peso(t.total)}</span></span>
              <span className="between soft"><span>{day(t.at)}</span><span>{t.budget ? versus(t.budget - t.total) : ''}</span></span>
            </summary>
            {t.items.map((i, n) => (
              <div className="between small" key={n}><span>{i.name}, {i.qty}{i.unit === 'kg' ? ' kg' : ''}</span><span>{S.peso(i.total)}</span></div>
            ))}
            <button className="text" onClick={() => setRemoving(t)}>Delete this trip</button>
          </details>
        ))}
      </section>
      {removing && <Confirm title="Delete this trip?" yes="Delete trip"
        text={`${removing.store}, ${day(removing.at)}, ${S.peso(removing.total)}. This can’t be undone. Prices you saved stay in Stores.`}
        onYes={() => update((s) => S.removeTrip(s, removing.id))} onClose={() => setRemoving(null)} />}
    </main>
  )
}
