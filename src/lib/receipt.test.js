import { describe, expect, it } from 'vitest'
import { addsUp, better, parseReceipt, validBarcode } from './receipt.js'
import * as S from './shop.js'

const brief = (t) => parseReceipt(t).items.map((i) => [i.raw, i.qty, i.price / 100])

describe('reading receipts', () => {
  it('reads a normal receipt and ignores the rest', () => {
    const r = parseReceipt(`LCC SUPERMARKET
123 RIZAL ST LEGAZPI
TIN 000-111-222-000 VAT REG
CASHIER: ANA   POS 02
PIATTOS CHEESE 85G        25.00V
SRDNS TOM 155G
  4 @ 27.00              108.00V
RICE WHITE 1.250KG @ 52.00  65.00
4801234567897 EGGS MED 12S  108.00
LESS PROMO                 -5.00
SUBTOTAL                  306.00
TOTAL                     ₱301.00
CASH                      500.00
CHANGE                    199.00
VATABLE SALES             268.75`)
    expect(r.items.map((i) => [i.raw, i.qty, i.unit, i.price])).toEqual([
      ['PIATTOS CHEESE 85G', 1, 'pc', 2500], ['SRDNS TOM 155G', 4, 'pc', 2700],
      ['RICE WHITE', 1.25, 'kg', 5200], ['EGGS MED 12S', 1, 'pc', 10800],
    ])
    expect(r.items[3].barcode).toBe('4801234567897')
    expect([r.total, r.discount]).toEqual([30100, 500])
  })
  it('handles other quantity layouts', () => {
    expect(brief('NOODLES 5 x 16.00 80.00')).toEqual([['NOODLES', 5, 16]])
    expect(brief('NOODLES CHK 80.00\n5 @ 16.00')).toEqual([['NOODLES CHK', 5, 16]])
    expect(brief('5 @ 16.00\nNOODLES CHK 80.00')).toEqual([['NOODLES CHK', 5, 16]])
    expect(brief('4801234567897\nNOODLES CHK\n1,080.00')).toEqual([['NOODLES CHK', 1, 1080]])
  })
  it('fixes common misreads in prices only', () => {
    expect(brief('COFFEE OOLONG 1O5.O0')).toEqual([['COFFEE OOLONG', 1, 105]])
    expect(brief('SOAP 65,00')).toEqual([['SOAP', 1, 65]])
    expect(brief('OIL 98 .00')).toEqual([['OIL', 1, 98]])
  })
  it('prefers the reading that adds up to the total', () => {
    const good = parseReceipt('EGGS 108.00\nLESS PROMO -8.00\nTOTAL 100.00')
    const bad = parseReceipt('EGGS 108.00\nSOAP 65.00\nOIL 98.00')
    expect([addsUp(good), addsUp(bad)]).toEqual([true, false])
    expect(better(bad, good)).toBe(good)
    expect(better(good, bad)).toBe(good)
  })
  it('returns nothing for text that is not a receipt', () => {
    expect(parseReceipt('hello\nthere')).toEqual({ items: [], total: null, discount: 0 })
    expect(validBarcode('4801234567893')).toBe(false)
  })
})

describe('saving receipts', () => {
  const day = 86400000, now = new Date(2026, 11, 22, 12).getTime()
  const row = (o) => ({ raw: 'SRDNS TOM', name: 'Sardines', barcode: '', qty: 2, unit: 'pc', price: 2700, ...o })
  const form = (o) => ({ name: 'x', barcode: '', unit: 'pc', want: false, qty: 1, off: 0, inCart: false, prices: {}, ...o })
  const start = () => [form({ name: 'Sardines', want: true, prices: { lcc: 2500, osave: 2400 } }), form({ name: 'Eggs', inCart: true, prices: { lcc: 100 } }), form({ name: 'Soap' })]
    .reduce((s, f) => S.saveItem(s, f, now - day), { ...S.emptyState(), budget: 50000 })

  it('updates prices, records the trip, finishes the list, and remembers the short name', () => {
    const s = S.saveReceipt(start(), { storeId: 'lcc', at: now, total: 5400, rows: [row()] }, now)
    expect(s.products).toHaveLength(3)
    expect(s.products[0]).toMatchObject({ want: true, prices: { lcc: { c: 2700 }, osave: { c: 2400 } } })
    expect(s.trips[0]).toMatchObject({ store: 'LCC', total: 5400, budget: 50000 })
    expect(S.rows(s).map((r) => r.product.name)).toEqual(['Soap'])
    expect(S.findByReceipt(s, 'srdns  tom', '').name).toBe('Sardines')
    expect(S.readBackup(JSON.stringify(s))).toEqual(s)
    const edited = S.saveItem(s, form({ productId: s.products[0].id, name: 'Sardines', prices: {} }))
    expect(edited.products[0].aliases).toEqual(['SRDNS TOM'])
  })
  it('an old receipt keeps newer prices and leaves the list alone', () => {
    const s = S.saveReceipt(start(), { storeId: 'lcc', at: now - 30 * day, total: 1, rows: [row({ price: 1 })] }, now)
    expect(s.products[0].prices.lcc.c).toBe(2500)
    expect(s.list).toHaveLength(3)
    expect(s.trips[0].budget).toBe(0)
  })
  it('moves a short name when you link it to another product', () => {
    let s = S.saveReceipt(start(), { storeId: 'lcc', at: now, total: 1, rows: [row()] }, now)
    s = S.saveReceipt(s, { storeId: 'lcc', at: now, total: 1, rows: [row({ name: 'Tuna' })] }, now)
    expect(S.findByReceipt(s, 'SRDNS TOM', '').name).toBe('Tuna')
  })
})
