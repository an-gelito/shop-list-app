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
    expect(better(bad, good).items).toEqual(good.items)
    expect(better(good, bad).items).toEqual(good.items)
  })
  // The reader's real output for an O!Save receipt, mistakes included.
  const OSAVE = `olsave Everyday Low Price
0Save Trading Philippines Corporation
VAT REG TIN: 600-000-000-00000
Sales Invoice Number     000010880
Transact ron Number       : 12108
coined Tuna san Marino 1509
2     PC   *     38.50       77.00 V
Cookies crinkles chocolitos 6.50 x 30s
1     PC                       38.00 V
Filled Biscilueherriesneshery 33g x 10s
|     BC                       72.00 V
Carn Chipe Nacho Cheese Mr. chips 249
1     PC                       6.25 V
Pork chicharon Marlo's 8og
1     PC                       47.50 V
white Bread Classic pan de Pedirito 450g
1     PC                      39.75 Vv
11EMS PURCHASED: 7
Total                       28050
Sales:                         280.50
PHP                 PHI     1,000.00
vaTable sale                  250.45
Va (12%)                      30.05
11/3/2026 18:11 1132 2 12108
Date Issued: 05/25/21`
  const now = new Date(2026, 11, 22)
  it('reads an O!Save receipt, with names above the quantities', () => {
    const r = parseReceipt(OSAVE, now)
    expect(r.items.map((i) => [i.raw, i.qty, i.price])).toEqual([
      ['Coined Tuna san Marino 150g', 2, 3850], ['Cookies crinkles chocolitos 6.50 x 30s', 1, 3800],
      ['Filled Biscilueherriesneshery 33g x 10s', 1, 7200], ['Carn Chipe Nacho Cheese Mr. chips 24g', 1, 625],
      ["Pork chicharon Marlo's 80g", 1, 4750], ['White Bread Classic pan de Pedirito 450g', 1, 3975],
    ])
    expect([r.total, r.day, addsUp(r)]).toEqual([28050, '2026-11-03', true])
    expect(S.findStore(S.emptyState(), r.head).name).toBe('O!Save')
    expect(S.findStore(S.emptyState(), 'LCC SUPERMARKET').name).toBe('LCC')
    expect(S.findStore(S.emptyState(), 'ACCOUNT SAVED')).toBeNull()
  })
  it('mixes two readings when each has one wrong price', () => {
    const a = parseReceipt(OSAVE.replace('47.50', '41.50'), now), b = parseReceipt(OSAVE.replace('72.00', '12.00'), now)
    expect([addsUp(a), addsUp(b), addsUp(better(a, b))]).toEqual([false, false, true])
  })
  it('keeps an item whose price is unreadable instead of losing it', () => {
    const r = parseReceipt(OSAVE.replace('47.50 V', '4?.S'), now)
    expect(r.items[4]).toMatchObject({ raw: "Pork chicharon Marlo's 80g", price: null })
    expect(addsUp(r)).toBe(false)
  })
  it('returns nothing for text that is not a receipt', () => {
    expect(parseReceipt('hello\nthere')).toMatchObject({ items: [], total: null, discount: 0, day: null })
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
  it('knows a slightly misread name, but not another size', () => {
    const s = S.saveReceipt(start(), { storeId: 'lcc', at: now, total: 1, rows: [row({ raw: 'CORNED TUNA SAN MARINO 150G', name: 'Corned tuna' })] }, now)
    const find = (raw, price) => S.findByReceipt(s, raw, '', { storeId: 'lcc', price })?.name
    expect(find('coined Tuna san Marino 150g', 9900)).toBe('Corned tuna')
    expect(find('coined Tuna san Marino 15', 2700)).toBe('Corned tuna')
    expect(find('CORNED TUNA SAN MARINO 85G', 1500)).toBeUndefined()
  })
  it('deletes a wrong trip or product', () => {
    let s = S.saveReceipt(start(), { storeId: 'lcc', at: now, total: 1, rows: [row()] }, now)
    s = S.removeProduct(S.removeTrip(s, s.trips[0].id), s.products[2].id)
    expect([s.trips.length, s.products.length, s.list.length]).toEqual([0, 2, 0])
    expect(S.readBackup(JSON.stringify(s))).toEqual(s)
  })
  it('moves a short name when you link it to another product', () => {
    let s = S.saveReceipt(start(), { storeId: 'lcc', at: now, total: 1, rows: [row()] }, now)
    s = S.saveReceipt(s, { storeId: 'lcc', at: now, total: 1, rows: [row({ name: 'Tuna' })] }, now)
    expect(S.findByReceipt(s, 'SRDNS TOM', '').name).toBe('Tuna')
  })
})
