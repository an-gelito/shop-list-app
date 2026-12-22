import { describe, expect, it } from 'vitest'
import * as S from './shop.js'

const form = (o) => ({ name: 'Item', barcode: '', unit: 'pc', want: false, qty: 1, off: 0, inCart: false, prices: {}, ...o })
const build = (forms, extra = {}) => forms.reduce((s, f) => S.saveItem(s, form(f)), { ...S.emptyState(), ...extra })
const both = (lcc, osave) => ({ lcc, osave })

// The same sample list as the design: LCC 750, O!Save 720, split 709.
const sample = () => build([
  { name: 'Rice', unit: 'kg', qty: 3, prices: both(5200, 4900) },
  { name: 'Eggs', prices: both(10800, 10200) },
  { name: 'Sardines', qty: 4, prices: both(2700, 2400) },
  { name: 'Piattos', qty: 2, want: true, prices: both(2500, 2900) },
  { name: 'Noodles', qty: 5, prices: both(1600, 1500) },
  { name: 'Oil', prices: both(9800, 9200) },
  { name: 'Coffee', want: true, prices: both(8500, 8800) },
  { name: 'Soap', prices: both(6500, 6200) },
], { budget: 100000 })

describe('money', () => {
  it('reads and writes pesos', () => {
    expect(S.parsePeso('₱1,000.50')).toBe(100050)
    expect(S.parsePeso('1.1')).toBe(110)
    for (const bad of ['', 'abc', '-5', '1.234', '.']) expect(S.parsePeso(bad)).toBeNull()
    expect([S.peso(100000), S.peso(2550), S.peso(-500)]).toEqual(['₱1,000', '₱25.50', '−₱5'])
  })
  it('handles weight, discounts and bad quantities', () => {
    expect(S.lineTotal(5250, 1.25)).toBe(6563)
    expect(S.lineTotal(1000, 1, 5000)).toBe(0)
    expect(S.parseQty('1.5', 'pc')).toBeNull()
    expect(S.parseQty('1.5', 'kg')).toBe(1.5)
    expect(S.parseQty('0', 'kg')).toBeNull()
  })
})

describe('budget', () => {
  it('tracks the cart and what is left', () => {
    let s = sample()
    s = S.toggleItem(s, s.list[0].id)
    expect(S.summary(s)).toMatchObject({ cart: 15600, left: 84400, spare: 25000, inCart: 1, count: 8, status: 'ok' })
  })
  it('warns when near and over', () => {
    const one = (budget) => S.summary(build([{ inCart: true, prices: both(9500, null) }], { budget })).status
    expect([one(0), one(20000), one(10000), one(9500), one(9000)]).toEqual(['none', 'ok', 'near', 'near', 'over'])
  })
  it('suggests the biggest wants first', () => {
    const cut = (budget) => S.suggestCuts({ ...sample(), budget })
    expect(cut(70000).cuts.map((c) => c.product.name)).toEqual(['Coffee'])
    expect(cut(64000).cuts.map((c) => c.product.name)).toEqual(['Coffee', 'Piattos'])
    expect(cut(50000).enough).toBe(false)
    expect(cut(100000).cuts).toEqual([])
  })
})

describe('stores', () => {
  it('compares the whole list', () => {
    const r = S.compareStores(sample())
    expect(r.totals.map((t) => t.total)).toEqual([75000, 72000])
    expect([r.best.name, r.saves, r.splitSaves]).toEqual(['O!Save', 3000, 1100])
    expect(S.differences(sample())[0]).toMatchObject({ name: 'Sardines', diff: 1200 })
  })
  it('names no winner while prices are missing', () => {
    const s = S.saveItem(sample(), form({ name: 'Milk', prices: { lcc: 9000 } }))
    expect(S.compareStores(s).best).toBeNull()
    expect(S.compareStores(S.emptyState()).best).toBeNull()
  })
  it('finds a cheaper store for one product', () => {
    const s = { ...sample(), storeId: 'osave' }
    expect(S.cheaperElsewhere(s, S.findByName(s, 'piattos'))).toMatchObject({ store: { name: 'LCC' }, diff: 400 })
    expect(S.cheaperElsewhere(s, S.findByName(s, 'Rice'))).toBeNull()
  })
  it('removes a store with its prices but never the last one', () => {
    let s = S.removeStore(sample(), 'lcc')
    expect(s.storeId).toBe('osave')
    expect(s.products[0].prices.lcc).toBeUndefined()
    expect(S.removeStore(s, 'osave')).toBe(s)
  })
})

describe('saving items', () => {
  it('reuses a product and adds up the quantity', () => {
    const s = build([{ name: 'Eggs', prices: { lcc: 100 } }, { name: ' eggs ', qty: 2, prices: { lcc: null } }])
    expect(s.products).toHaveLength(1)
    expect(s.list[0].qty).toBe(3)
    expect(s.products[0].prices.lcc.c).toBe(100)
  })
  it('keeps two sizes with different barcodes apart', () => {
    expect(build([{ name: 'Piattos', barcode: '1' }, { name: 'Piattos', barcode: '2' }]).products).toHaveLength(2)
  })
  it('edits in place and can clear a price', () => {
    let s = build([{ name: 'Eggs', prices: both(100, 200) }])
    s = S.saveItem(s, form({ itemId: s.list[0].id, productId: s.products[0].id, name: 'Big eggs', qty: 4, prices: both(150, null) }))
    expect(s.list).toHaveLength(1)
    expect(s.list[0].qty).toBe(4)
    expect(s.products[0]).toMatchObject({ name: 'Big eggs', prices: { lcc: { c: 150 } } })
    expect(s.products[0].prices.osave).toBeUndefined()
  })
  it('refreshes the price date only for the store you are in', () => {
    let s = S.saveItem(S.emptyState(), form({ name: 'Eggs', prices: both(100, 200) }), 1)
    s = S.saveItem(s, form({ itemId: s.list[0].id, productId: s.products[0].id, name: 'Eggs', prices: both(100, 200) }), 9)
    expect(s.products[0].prices).toEqual({ lcc: { c: 100, at: 9 }, osave: { c: 200, at: 1 } })
  })
})

describe('trips and backup', () => {
  it('records the cart and keeps what was not bought', () => {
    let s = sample()
    s = S.finishTrip(S.toggleItem(s, s.list[0].id))
    expect(s.trips[0]).toMatchObject({ store: 'LCC', total: 15600, budget: 100000 })
    expect(s.list).toHaveLength(7)
    expect(S.monthTrips(s)).toHaveLength(1)
    expect(S.finishTrip(s)).toBe(s)
  })
  it('accepts its own backup and refuses anything else', () => {
    let s = sample()
    s = S.finishTrip(S.toggleItem(s, s.list[0].id))
    expect(S.readBackup(JSON.stringify(s))).toEqual(s)
    for (const bad of ['', '{}', 'null', '[]', JSON.stringify({ ...s, budget: '5' }), JSON.stringify({ ...s, products: [] })]) {
      expect(S.readBackup(bad)).toBeNull()
    }
  })
})
