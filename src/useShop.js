import { useEffect, useState } from 'react'
import { emptyState, readBackup } from './lib/shop.js'

const KEY = 'shop-list-app'

function load() {
  let text = null
  try { text = localStorage.getItem(KEY) } catch { /* storage blocked: start empty */ }
  if (!text) return emptyState()
  const data = readBackup(text)
  if (data) return data
  try { localStorage.setItem(KEY + '-damaged', text) } catch { /* nothing more to do */ }
  return emptyState()
}

export function useShop() {
  const [state, setState] = useState(load)
  const [saveFailed, setSaveFailed] = useState(false)
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state))
      setSaveFailed(false)
    } catch { setSaveFailed(true) }
  }, [state])
  useEffect(() => { navigator.storage?.persist?.().catch(() => {}) }, [])
  return [state, setState, saveFailed]
}
