// Turns the text of a receipt into items. Anything unclear is left for the person to check.

const PESO = String.raw`(?:₱|(?<![A-Z])PHP|(?<![A-Z])P)?`
const MONEY = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}`
const TAIL = new RegExp(String.raw`(-|\()?\s*${PESO}\s*(-)?(${MONEY})(-|\))?\s*[A-Z*]{0,3}$`, 'i')
// "4 @ 27.00", "2 PC * 38.50", "3 x 52.00". The unit price can also go missing: "2 PC 38.50 77.00".
const QTY = new RegExp(String.raw`(\d+(?:\.\d{1,3})?)\s*(KGS?|PCS?|[RBFP][CG]|EA|PKS?|PACKS?)?\s*[@X×*]\s*${PESO}\s*(${MONEY})`, 'i')
const QTY_FIRST = new RegExp(String.raw`^\W*([\dIL!]{1,3}|\d+\.\d{1,3})?\s*(KGS?|PCS?|[RBFI]{1,2}C|EA|PKS?|PACKS?)\b[^\w]*(${MONEY})?\s+(?=\S*\d)`, 'i')
const SKIP = /\b(VAT(ABLE)?|V\.A\.T|TIN|CASH(IER)?|CHANGE|TENDER(ED)?|SUKLI|BALANCE|POINTS?|CARD|GCASH|MAYA|DATE|TIME|TEL|INVOICE|OFFICIAL|RECEIPT|TRANS(ACTION)?|TERMINAL|POS|MIN|SERIAL|EXEMPT|ZERO.RATED|THANK|CUSTOMER)\b/i
// Once there are items, these start the payment part, so nothing below is a product.
const END = /PUR[CL]HASED|\bITEMS?\s+SOLD\b|\bROUNDING\b|^\W*(SALES?|CHANGE|CASH|TENDER\w*|VAT\w*|PHP)\b/i
const TOTAL = /\b(TOTAL|AMOUNT\s+DUE|AMT\s+DUE)\b/i
const NOT_TOTAL = /\b(ITEMS?|QTY|SAVINGS?|DISC(OUNT)?)\b/i
const SUBTOTAL = /\bSUB\s*-?\s*TOTAL\b/i
const DISCOUNT = /\b(DISC(OUNT)?|LESS|PROMO|VOID|SENIOR|SC\/PWD)\b/i

const cents = (t) => Math.round(Number(t.replace(/,/g, '')) * 100)

/** Fix the usual misreads, but only inside something that already looks like a price. */
const fixPrices = (line) => line
  .replace(/(?<![A-Z0-9])[\dOolI,]*[\dOolI]\s?[.,]\s?[\dOo]{2}(?![\dA-Z.,])(?=\s*[A-Z*]{0,3}\s*$|\s)/gi, (m) => {
    if (!/\d/.test(m)) return m
    const t = m.replace(/\s/g, '').replace(/[oO]/g, '0').replace(/[lI]/g, '1')
    return t.slice(0, -3).replace(/\.$/, '') + '.' + t.slice(-2)
  })

/** Below the items only numbers matter: "280 50" is 280.50. */
const looseMoney = (line) => {
  const m = line.match(/(\d{1,3}(?:,\d{3})+|\d+)\s?[ .,]\s?(\d{2})\W*$/)
  return m ? cents(`${m[1]}.${m[2]}`) : null
}

export function validBarcode(code) {
  if (![8, 12, 13].includes(code.length)) return false
  const sum = [...code].reverse().reduce((a, d, i) => a + d * (i % 2 ? 3 : 1), 0)
  return sum % 10 === 0
}

export const cleanName = (t) => t.replace(/[^\p{L}\p{N}&/.%'+!() -]/gu, ' ')
  .replace(/(?<=\s)(\d[\do]*)[yq](?=\s|$)/gi, '$1g') // "24y" is "24g"
  .replace(/(?<=\s)(\d+)o(\d*g)(?=\s|$)/gi, '$10$2') // "8og" is "80g"
  .replace(/(?<=\s)([1-9]\d{1,2})9$/, '$1g') // "1509" is "150g"
  .replace(/\s+/g, ' ').replace(/^[\s.'()/-]+|[\s.'(/-]+$/g, '')
  .replace(/^\p{Ll}/u, (c) => c.toUpperCase())
const hasName = (t) => (t.match(/\p{L}/gu) ?? []).length >= 2

/** Month first, as on O!Save receipts. If that isn't a real past date, try day first. */
function findDay(line, now) {
  const m = line.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2}|\d{2})\b/)
  if (!m) return null
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
  for (const [mo, d] of [[m[1], m[2]], [m[2], m[1]]].map((x) => x.map(Number))) {
    const t = new Date(y, mo - 1, d)
    if (t.getMonth() === mo - 1 && t.getDate() === d && t <= now && now - t < 370 * 86400000) {
      return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }
  }
  return null
}

export function parseReceipt(text, now = new Date()) {
  const items = []
  const totals = [] // every number that should equal what was paid, best first
  let subtotal = null, discount = 0, ended = false, day = null
  let vat = 0, cash = null
  let nameAbove = '', codeAbove = '', qtyAbove = null

  const add = (name, amount, q, barcode) => {
    let qty = 1, unit = 'pc', price = amount
    if (q) {
      // The line's own total is the safest number; the unit price follows from it.
      qty = q.qty
      unit = q.kg ? 'kg' : 'pc'
      price = q.price != null && Math.abs(q.price * qty - amount) <= 2 ? q.price : Math.round(amount / qty)
    }
    items.push({ raw: name, barcode, qty, unit, price, amount })
    nameAbove = codeAbove = ''
    qtyAbove = null
  }

  for (const source of text.split(/\r?\n/)) {
    const line = fixPrices(source.replace(/[|_~\\]/g, ' ').replace(/\s+/g, ' ').trim())
    if (!line) continue
    if (/issue/i.test(line)) continue // the printer permit's date, not the sale's
    day ??= findDay(line, now)
    const tail = line.match(TAIL)
    const amount = tail ? cents(tail[3]) : null
    if (SUBTOTAL.test(line)) { subtotal = amount ?? subtotal; ended = true; continue }
    if (TOTAL.test(line) && !NOT_TOTAL.test(line)) {
      const n = amount ?? looseMoney(line)
      if (n) totals.unshift(n)
      ended ||= items.length > 0
      continue
    }
    if (items.length && END.test(line)) ended = true
    if (ended) {
      const n = amount ?? looseMoney(line)
      if (n == null) continue
      if (/^\W*(TOTAL\s+)?SALES?\b\W*[\d]/i.test(line)) totals.push(n)
      else if (/^\W*(VA\w*|ZERO)\b/i.test(line)) vat += n
      else if (/\b(CASH|PHP)\b/i.test(line) && !/CHANGE/i.test(line)) cash ??= n
      else if (/CHANGE/i.test(line) && cash != null) totals.push(cash - n)
      continue
    }
    if (tail && (tail[1] || tail[2] || tail[4] || DISCOUNT.test(line))) { discount += amount; continue }
    if (SKIP.test(line)) { nameAbove = ''; continue }

    const m = line.match(QTY)
    const first = !m && tail && nameAbove ? line.match(QTY_FIRST) : null
    let q = m && Number(m[1]) > 0
      ? { qty: Number(m[1]), kg: /^KG/i.test(m[2] ?? '') || m[1].includes('.'), price: cents(m[3]) } : null
    if (first) {
      // "1 PC 38.00": how many, then the line's total. A price in between is the price each.
      const n = Number((first[1] ?? '1').replace(/[IL!]/gi, '1')) || 1
      q = { qty: n, kg: /^KG/i.test(first[2]) || String(n).includes('.'), price: first[3] ? cents(first[3]) : null }
      add(nameAbove, amount, q, codeAbove)
      continue
    }
    const end = Math.min(m ? m.index : Infinity, tail ? tail.index : Infinity, line.length)
    let before = line.slice(0, end)
    const digits = before.match(/(?<!\d)\d{8,14}(?!\d)/)?.[0] ?? ''
    if (digits) before = before.replace(digits, ' ')
    const code = validBarcode(digits) ? (digits.length === 13 && digits[0] === '0' ? digits.slice(1) : digits) : ''
    const name = cleanName(before)

    if (q) {
      const own = tail && tail.index >= m.index + m[0].length - 1 // a total after "2 @ 27.00"
      const sum = own ? amount : Math.round(q.qty * q.price)
      const last = items.at(-1)
      if (hasName(name)) add(name, sum, q, code || codeAbove)
      else if (nameAbove) add(nameAbove, sum, q, code || codeAbove)
      else if (last && last.qty === 1 && Math.abs(last.amount - sum) <= 2) {
        Object.assign(last, { qty: q.qty, unit: q.kg ? 'kg' : 'pc', price: q.price })
      } else qtyAbove = { ...q, sum }
    } else if (amount) {
      const label = hasName(name) ? name : nameAbove
      if (label) add(label, amount, qtyAbove && Math.abs(qtyAbove.sum - amount) <= 2 ? qtyAbove : null, code || codeAbove)
    } else {
      if (code) codeAbove = code
      // A quantity line whose price can't be read: keep the item, so it isn't lost.
      const bare = nameAbove && line.match(/^\W*(\d{1,3}|[IL!])?\s*(PCS?|[RBF]C|EA)\b/i)
      if (bare) {
        items.push({ raw: nameAbove, barcode: codeAbove, qty: Number(bare[1]) || 1, unit: 'pc', price: null, amount: null })
        nameAbove = codeAbove = ''
      } else nameAbove = hasName(name) ? name : code ? nameAbove : ''
    }
  }
  if (vat) totals.push(vat)
  const sum = items.reduce((a, i) => a + (i.amount ?? 0), 0) - discount
  // Receipts repeat what was paid (total, sales, VAT). Trust the one the items agree with.
  const total = totals.find((t) => Math.abs(t - sum) <= 5) ?? totals[0] ?? subtotal
  return { items: items.map(({ amount, ...i }) => i), total, totals, discount, day, head: text.split('\n').slice(0, 8).join('\n') }
}

const lineSum = (items) => items.reduce((a, i) => a + Math.round((i.price ?? 0) * i.qty), 0)

/** Do the items add up to the printed total? */
export const addsUp = (r) => r.total != null && r.items.length > 0
  && r.items.every((i) => i.price != null) && Math.abs(lineSum(r.items) - r.discount - r.total) <= 5

/**
 * Combine two readings of the same photo. Where they disagree on a price,
 * use the mix that adds up to a printed total; otherwise keep the fuller reading.
 */
export function better(a, b) {
  const totals = [...new Set([...a.totals, ...b.totals])]
  const n = a.items.length
  if (n && n === b.items.length) {
    const unclear = a.items.map((x, i) => (x.price !== b.items[i].price || x.qty !== b.items[i].qty ? i : -1)).filter((i) => i >= 0)
    if (unclear.length <= 10) {
      for (let mask = 0; mask < 1 << unclear.length; mask++) {
        const items = a.items.map((x, i) => {
          const at = unclear.indexOf(i)
          return at >= 0 && mask & (1 << at) ? { ...x, price: b.items[i].price, qty: b.items[i].qty, unit: b.items[i].unit } : x
        })
        for (const total of totals) {
          const r = { ...a, items, total, totals, day: a.day ?? b.day }
          if (addsUp(r)) return r
        }
      }
    }
  }
  const rank = (r) => (addsUp(r) ? 1000 : 0) + (r.total != null ? 2 : 0) + r.items.length
  const best = rank(b) > rank(a) ? b : a
  return { ...best, day: best.day ?? a.day ?? b.day, head: `${a.head}\n${b.head}` }
}
