import { useEffect, useState } from 'react'
import { useShop } from './useShop.js'
import * as S from './lib/shop.js'
import { Icon } from './ui.jsx'
import ItemForm from './ItemForm.jsx'
import Home, { BudgetDialog } from './tabs/Home.jsx'
import List from './tabs/List.jsx'
import Scan from './tabs/Scan.jsx'
import Stores from './tabs/Stores.jsx'
import Spending from './tabs/Spending.jsx'

const TABS = [['home', 'Home', Home], ['list', 'List', List], ['scan', 'Scan', Scan], ['stores', 'Stores', Stores], ['spending', 'Spending', Spending]]

export default function App() {
  const [state, update, saveFailed] = useShop()
  const [tab, setTab] = useState('home')
  const [form, setForm] = useState(null)
  const [budget, setBudget] = useState(false)
  const [scanMode, setScanMode] = useState('receipt')
  const [receipt, setReceipt] = useState(null) // kept here so changing tabs doesn't lose it
  useEffect(() => { window.scrollTo(0, 0) }, [tab])
  const Tab = TABS.find((t) => t[0] === tab)[2]

  return (
    <>
      {saveFailed && <p className="error banner" role="alert">Your changes can’t be saved on this phone. Free up space, or turn off private browsing.</p>}
      <Tab state={state} update={update} go={setTab} edit={setForm} askBudget={() => setBudget(true)} paused={Boolean(form)}
        mode={scanMode} setMode={setScanMode} draft={receipt} setDraft={setReceipt} />
      <nav aria-label="Main">
        {TABS.map(([id, name]) => (
          <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)}><Icon name={id} />{name}</button>
        ))}
      </nav>
      {budget && <BudgetDialog state={state} update={update} onClose={() => setBudget(false)} />}
      {form && <ItemForm state={state} start={form} onClose={() => setForm(null)}
        onSave={(f) => { update((s) => S.saveItem(s, f)); setForm(null); if (f.inCart) setTab('list') }}
        onRemove={form.itemId ? () => { update((s) => S.removeItem(s, form.itemId)); setForm(null) } : null} />}
    </>
  )
}
