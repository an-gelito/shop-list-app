// All money is stored as whole centavos, so adding prices never drifts.
// Every function here is pure: it takes the state and returns a value or a new state.

export const newId = () =>
  globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2)

export const emptyState = () => ({
  v: 1,
  budget: 0,
  storeId: 'lcc',
  stores: [{ id: 'lcc', name: 'LCC' }, { id: 'osave', name: 'O!Save' }],
  products: [], // { id, name, barcode, unit: 'pc' | 'kg', want, prices: { [storeId]: { c, at } } }
  list: [], // { id, productId, qty, off, inCart }
  trips: [], // { id, at, store, budget, total, items: [{ name, qty, unit, total }] }
})

export function peso(centavos) {
  const abs = Math.abs(centavos)
  const text = (abs / 100).toLocaleString('en-PH', {
    minimumFractionDigits: abs % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  })
  return (centavos < 0 ? '−₱' : '₱') + text
}

/** "1,000.50" -> 100050. Returns null when it is blank or not a price. */
export function parsePeso(text) {
  const t = String(text).replace(/[₱,\s]/g, '')
  return /^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(t) ? Math.round(Number(t) * 100) : null
}

export function parseQty(text, unit) {
  const n = Number(String(text).trim())
  if (!Number.isFinite(n) || n <= 0 || n > 9999) return null
  if (unit === 'pc') return Number.isInteger(n) ? n : null
  return Math.round(n * 1000) / 1000 || null
}

export const priceAt = (product, storeId) => product.prices[storeId]?.c ?? null

export const lineTotal = (price, qty, off = 0) =>
  price == null ? null : Math.max(0, Math.round(price * qty) - off)

/** List items joined with their product and today's total at the chosen store. */
export function rows(state) {
  const byId = new Map(state.products.map((p) => [p.id, p]))
  return state.list.filter((i) => byId.has(i.productId)).map((item) => {
    const product = byId.get(item.productId)
    return { ...item, product, total: lineTotal(priceAt(product, state.storeId), item.qty, item.off) }
  })
}

export function summary(state) {
  const all = rows(state)
  const sum = (xs) => xs.reduce((a, r) => a + (r.total ?? 0), 0)
  const cart = sum(all.filter((r) => r.inCart))
  const toGet = sum(all.filter((r) => !r.inCart))
  const left = state.budget - cart
  let status = 'ok'
  if (!state.budget) status = 'none'
  else if (left < 0) status = 'over'
  else if (cart > 0 && left < state.budget * 0.1) status = 'near'
  return {
    cart, toGet, left, status,
    spare: left - toGet,
    count: all.length,
    inCart: all.filter((r) => r.inCart).length,
    noPrice: all.filter((r) => r.total == null).length,
  }
}

/** When the whole list is over budget: which "wants" to drop, biggest first. */
export function suggestCuts(state) {
  const { spare } = summary(state)
  if (!state.budget || spare >= 0) return { short: 0, cuts: [], enough: true }
  const wants = rows(state)
    .filter((r) => r.product.want && !r.inCart && r.total)
    .sort((a, b) => b.total - a.total)
  const cuts = []
  let saved = 0
  for (const w of wants) {
    if (saved >= -spare) break
    cuts.push(w)
    saved += w.total
  }
  return { short: -spare, cuts, enough: saved >= -spare }
}

/** Whole-list total per store. Discounts are left out: they belong to one visit. */
export function compareStores(state) {
  const all = rows(state)
  const totals = state.stores.map((store) => {
    const prices = all.map((r) => lineTotal(priceAt(r.product, store.id), r.qty))
    return {
      store,
      total: prices.reduce((a, p) => a + (p ?? 0), 0),
      missing: prices.filter((p) => p == null).length,
    }
  })
  // A store with missing prices looks cheap by accident, so only complete ones compete.
  const complete = all.length ? totals.filter((t) => !t.missing).sort((a, b) => a.total - b.total) : []
  if (complete.length < 2) return { totals, best: null, saves: 0, splitSaves: 0 }
  const split = all.reduce((a, r) => a + Math.min(
    ...complete.map((t) => lineTotal(priceAt(r.product, t.store.id), r.qty))), 0)
  return {
    totals,
    best: complete[0].store,
    saves: complete[1].total - complete[0].total,
    splitSaves: complete[0].total - split,
  }
}

/** Items on the list that are cheaper at one store than another, biggest gap first. */
export function differences(state) {
  return rows(state).map((r) => {
    const known = state.stores
      .map((s) => ({ store: s, total: lineTotal(priceAt(r.product, s.id), r.qty) }))
      .filter((x) => x.total != null)
      .sort((a, b) => a.total - b.total)
    return known.length < 2 ? null
      : { id: r.id, name: r.product.name, store: known[0].store, diff: known.at(-1).total - known[0].total }
  }).filter((d) => d?.diff > 0).sort((a, b) => b.diff - a.diff)
}

/** The cheapest other store for one product, or null if this one is already the cheapest. */
export function cheaperElsewhere(state, product) {
  const here = priceAt(product, state.storeId)
  if (here == null) return null
  const best = state.stores
    .map((s) => ({ store: s, price: priceAt(product, s.id) }))
    .filter((x) => x.price != null && x.price < here)
    .sort((a, b) => a.price - b.price)[0]
  return best ? { store: best.store, diff: here - best.price } : null
}

const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase()
export const findByBarcode = (state, code) => state.products.find((p) => p.barcode === code) ?? null
export const findByName = (state, name) => state.products.find((p) => sameName(p.name, name)) ?? null

/** The saved product for this barcode or name, if any. */
function findKnown(state, name, barcode) {
  const coded = barcode && findByBarcode(state, barcode)
  if (coded) return coded
  const named = findByName(state, name)
  // Same name but another barcode is usually another size, so keep them apart.
  return named && !(barcode && named.barcode && named.barcode !== barcode) ? named : null
}

/** Receipts shorten names, so each product remembers the receipt names you linked to it. */
export const receiptKey = (raw) => raw.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim()

/** 0 to 1: how alike two texts are, by the letters that must change. */
function likeness(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    row = next
  }
  return 1 - row[b.length] / Math.max(a.length, b.length, 1)
}

/**
 * The saved product a receipt line means. The reader may get a few letters wrong each time,
 * so a close name counts too, but only with the same size or about the same price:
 * an 85g and a 40g pack have nearly the same name.
 */
export function findByReceipt(state, raw, barcode, { storeId, price } = {}) {
  const key = receiptKey(raw), size = key.replace(/\D/g, '')
  const exact = (barcode && findByBarcode(state, barcode))
    || state.products.find((p) => p.aliases?.includes(key)) || findByName(state, raw)
  if (exact) return exact
  let best = null, top = 0.8
  for (const p of state.products) {
    if (barcode && p.barcode) continue // both have codes and they differ
    const known = p.prices[storeId]?.c
    const samePrice = price != null && known != null && Math.abs(known - price) <= known * 0.1
    for (const name of [receiptKey(p.name), ...(p.aliases ?? [])]) {
      if (key.length < 6 || !(samePrice || (size && size === name.replace(/\D/g, '')))) continue
      const score = likeness(key, name)
      if (score >= top) { top = score; best = p }
    }
  }
  return best
}

/** Which of your stores a receipt is from. "0Save" and "olsave" are both O!Save. */
export function findStore(state, text) {
  const plain = (t) => t.toUpperCase().replace(/0/g, 'O')
  const loose = (t) => plain(t).replace(/[^A-Z\s]|[LI]/g, '')
  return state.stores.find((s) => {
    const name = loose(s.name).replace(/\s/g, '')
    return plain(text).split(/[^A-Z!]+/).includes(plain(s.name))
      || (name.length >= 4 && loose(text).split(/\s+/).includes(name))
  }) ?? null
}

const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString()

/**
 * Save a checked receipt: its prices, and the trip itself.
 * receipt: { storeId, at, total, rows: [{ raw, name, barcode, qty, unit, price }] }
 * Today's receipt also finishes the current trip; an old one leaves the list alone.
 */
export function saveReceipt(state, receipt, now = Date.now()) {
  let products = state.products
  const bought = new Set()
  for (const r of receipt.rows) {
    const old = findKnown({ products }, r.name, r.barcode)
    const key = receiptKey(r.raw)
    const seen = old?.prices[receipt.storeId]
    const prices = { ...old?.prices }
    if (!seen || seen.at <= receipt.at) prices[receipt.storeId] = { c: r.price, at: receipt.at }
    const product = {
      want: false,
      ...old,
      id: old?.id ?? newId(),
      name: old?.name ?? r.name.trim(),
      barcode: old?.barcode || r.barcode || '',
      unit: old?.unit ?? r.unit,
      aliases: [...new Set([...(old?.aliases ?? []), key])].filter(Boolean),
      prices,
    }
    // A receipt name points to one product only: the one linked last.
    const others = products.map((p) => p.id !== product.id && key && p.aliases?.includes(key)
      ? { ...p, aliases: p.aliases.filter((a) => a !== key) } : p)
    products = old ? others.map((p) => (p.id === old.id ? product : p)) : [...others, product]
    bought.add(product.id)
  }
  const today = sameDay(receipt.at, now)
  const trip = {
    id: newId(),
    at: receipt.at,
    store: state.stores.find((s) => s.id === receipt.storeId)?.name ?? '',
    budget: today ? state.budget : 0,
    total: receipt.total,
    items: receipt.rows.map((r) => ({ name: r.name.trim(), qty: r.qty, unit: r.unit, total: lineTotal(r.price, r.qty) })),
  }
  return {
    ...state,
    products,
    trips: [trip, ...state.trips].sort((a, b) => b.at - a.at),
    list: today ? state.list.filter((i) => !i.inCart && !bought.has(i.productId)) : state.list,
  }
}

/**
 * Save the item form. `form.prices` is { [storeId]: centavos | null }.
 * Reuses a known product, so one product never appears twice.
 */
export function saveItem(state, form, now = Date.now()) {
  const barcode = form.barcode || ''
  const chosen = state.products.find((p) => p.id === form.productId) ?? null
  const picked = Boolean(chosen)
  const old = chosen ?? findKnown(state, form.name, barcode)

  const prices = { ...old?.prices }
  for (const [storeId, c] of Object.entries(form.prices)) {
    if (c != null) {
      const same = prices[storeId]?.c === c
      // Saving while in this store confirms the price today; other stores keep their old date.
      prices[storeId] = same && storeId !== state.storeId ? prices[storeId] : { c, at: now }
    } else if (picked) delete prices[storeId]
  }
  const product = {
    ...old,
    id: old?.id ?? newId(),
    name: form.name.trim(),
    barcode: barcode || old?.barcode || '',
    unit: form.unit,
    want: form.want,
    prices,
  }
  const products = old
    ? state.products.map((p) => (p.id === old.id ? product : p))
    : [...state.products, product]

  const editing = state.list.find((i) => i.id === form.itemId)
  const already = !editing && state.list.find((i) => i.productId === product.id)
  let list
  if (editing) {
    list = state.list.map((i) => i === editing
      ? { ...i, productId: product.id, qty: form.qty, off: form.off, inCart: form.inCart } : i)
  } else if (already) {
    list = state.list.map((i) => i === already ? {
      ...i,
      qty: Math.round((i.qty + form.qty) * 1000) / 1000,
      off: i.off + form.off,
      inCart: i.inCart || form.inCart,
    } : i)
  } else {
    list = [...state.list, { id: newId(), productId: product.id, qty: form.qty, off: form.off, inCart: form.inCart }]
  }
  return { ...state, products, list }
}

export const toggleItem = (state, id) => ({
  ...state, list: state.list.map((i) => (i.id === id ? { ...i, inCart: !i.inCart } : i)),
})

export const removeTrip = (state, id) => ({ ...state, trips: state.trips.filter((t) => t.id !== id) })

export const removeProduct = (state, id) => ({
  ...state,
  products: state.products.filter((p) => p.id !== id),
  list: state.list.filter((i) => i.productId !== id),
})

export const removeItem = (state, id) => ({ ...state, list: state.list.filter((i) => i.id !== id) })

/** Save what is in the cart as a trip. Items not bought stay on the list. */
export function finishTrip(state, now = Date.now()) {
  const bought = rows(state).filter((r) => r.inCart)
  if (!bought.length) return state
  const trip = {
    id: newId(),
    at: now,
    store: state.stores.find((s) => s.id === state.storeId)?.name ?? '',
    budget: state.budget,
    total: summary(state).cart,
    items: bought.map((r) => ({ name: r.product.name, qty: r.qty, unit: r.product.unit, total: r.total ?? 0 })),
  }
  return { ...state, trips: [trip, ...state.trips], list: state.list.filter((i) => !i.inCart) }
}

export function addStore(state, name) {
  const clean = name.trim()
  if (!clean || state.stores.some((s) => sameName(s.name, clean))) return state
  return { ...state, stores: [...state.stores, { id: newId(), name: clean }] }
}

export function removeStore(state, id) {
  if (state.stores.length < 2) return state
  const stores = state.stores.filter((s) => s.id !== id)
  return {
    ...state,
    stores,
    storeId: state.storeId === id ? stores[0].id : state.storeId,
    products: state.products.map((p) => {
      const { [id]: _gone, ...prices } = p.prices
      return { ...p, prices }
    }),
  }
}

export function monthTrips(state, now = Date.now()) {
  const d = new Date(now)
  return state.trips.filter((t) => {
    const x = new Date(t.at)
    return x.getMonth() === d.getMonth() && x.getFullYear() === d.getFullYear()
  })
}

/** Check a backup (or saved data) before trusting it. Returns null if it is not ours. */
export function readBackup(text) {
  let d
  try { d = JSON.parse(text) } catch { return null }
  const cents = (n) => Number.isSafeInteger(n) && n >= 0
  const str = (s) => typeof s === 'string'
  const qty = (n) => Number.isFinite(n) && n > 0
  const ok = d && d.v === 1 && cents(d.budget)
    && [d.stores, d.products, d.list, d.trips].every(Array.isArray)
    && d.stores.length > 0 && d.stores.every((s) => s && str(s.id) && str(s.name))
    && d.stores.some((s) => s.id === d.storeId)
    && d.products.every((p) => p && str(p.id) && str(p.name) && str(p.barcode)
      && ['pc', 'kg'].includes(p.unit) && typeof p.want === 'boolean'
      && (p.aliases === undefined || (Array.isArray(p.aliases) && p.aliases.every(str)))
      && p.prices && typeof p.prices === 'object'
      && Object.values(p.prices).every((x) => x && cents(x.c) && Number.isFinite(x.at)))
    && d.list.every((i) => i && str(i.id) && qty(i.qty) && cents(i.off)
      && typeof i.inCart === 'boolean' && d.products.some((p) => p.id === i.productId))
    && d.trips.every((t) => t && str(t.id) && str(t.store) && Number.isFinite(t.at)
      && cents(t.total) && cents(t.budget) && Array.isArray(t.items)
      && t.items.every((i) => i && str(i.name) && qty(i.qty) && cents(i.total)))
  return ok ? d : null
}
