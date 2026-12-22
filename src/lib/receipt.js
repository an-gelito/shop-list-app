// Turns the text of a receipt into items. Anything unclear is left for the person to check.

const MONEY = String.raw`(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2}`
const TAIL = new RegExp(String.raw`(-|\()?\s*(?:₱|(?<![A-Z])PHP|(?<![A-Z])P)?\s*(-)?(${MONEY})(-|\))?\s*[A-Z*]{0,3}$`, 'i')
const QTY = new RegExp(String.raw`(\d+(?:\.\d{1,3})?)\s*(KGS?|PCS?|PC|EA)?\s*[@X×]\s*(?:₱|(?<![A-Z])PHP|(?<![A-Z])P)?\s*(${MONEY})`, 'i')
const SKIP = /\b(VAT(ABLE)?|V\.A\.T|TIN|CASH(IER)?|CHANGE|TENDER(ED)?|SUKLI|BALANCE|POINTS?|CARD|GCASH|MAYA|DATE|TIME|TEL|INVOICE|OFFICIAL|RECEIPT|TRANS(ACTION)?|TERMINAL|POS|MIN|SERIAL|ITEMS? SOLD|EXEMPT|ZERO.RATED|THANK|CUSTOMER)\b/i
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

export function validBarcode(code) {
  if (![8, 12, 13].includes(code.length)) return false
  const sum = [...code].reverse().reduce((a, d, i) => a + d * (i % 2 ? 3 : 1), 0)
  return sum % 10 === 0
}

const cleanName = (t) => t.replace(/[^\p{L}\p{N}&/.%'+!() -]/gu, ' ').replace(/\s+/g, ' ').replace(/^[\s.'()/-]+|[\s.'(/-]+$/g, '')
const hasName = (t) => (t.match(/\p{L}/gu) ?? []).length >= 2

export function parseReceipt(text) {
  const items = []
  let total = null, subtotal = null, discount = 0
  let nameAbove = '', codeAbove = '', qtyAbove = null

  const add = (name, amount, q, barcode) => {
    let qty = 1, unit = 'pc', price = amount
    if (q) {
      // The line's own total is the safest number; the unit price follows from it.
      qty = q.qty
      unit = q.kg ? 'kg' : 'pc'
      price = Math.abs(q.price * qty - amount) <= 2 ? q.price : Math.round(amount / qty)
    }
    items.push({ raw: name, barcode, qty, unit, price, amount })
    nameAbove = codeAbove = ''
    qtyAbove = null
  }

  for (const source of text.split(/\r?\n/)) {
    const line = fixPrices(source.replace(/[|_~]/g, ' ').replace(/\s+/g, ' ').trim())
    if (!line) continue
    const tail = line.match(TAIL)
    const amount = tail ? cents(tail[3]) : null
    if (SUBTOTAL.test(line)) { subtotal = amount ?? subtotal; continue }
    if (TOTAL.test(line) && !NOT_TOTAL.test(line)) {
      if (amount == null) continue
      total = amount
      break // everything below is payment and tax
    }
    if (tail && (tail[1] || tail[2] || tail[4] || DISCOUNT.test(line))) { discount += amount; continue }
    if (SKIP.test(line)) { nameAbove = ''; continue }

    const m = line.match(QTY)
    const q = m && Number(m[1]) > 0
      ? { qty: Number(m[1]), kg: /^KG/i.test(m[2] ?? '') || m[1].includes('.'), price: cents(m[3]) } : null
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
      nameAbove = hasName(name) ? name : code ? nameAbove : ''
    }
  }
  return { items: items.map(({ amount, ...i }) => i), total: total ?? subtotal, discount }
}

/** Do the items add up to the printed total? */
export const addsUp = (r) => r.total != null && r.items.length > 0
  && Math.abs(r.items.reduce((a, i) => a + Math.round(i.price * i.qty), 0) - r.discount - r.total) <= 5

/** Pick the better of two readings of the same photo. */
export const better = (a, b) => {
  const rank = (r) => (addsUp(r) ? 1000 : 0) + (r.total != null ? 2 : 0) + r.items.length
  return rank(b) > rank(a) ? b : a
}
