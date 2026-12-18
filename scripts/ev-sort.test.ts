import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { OfferRow } from '../functions/_lib/api'
import { sortRows } from '../components/ev/offers-table'

const row = (id: string, ev: number | null, pBust = 0.5, minutes = 60): OfferRow =>
  ({
    offer: { id, confidence: 0.9 },
    ev: ev === null ? null : { ev, evPerPoundDeposited: ev / 10, pProfit: 0.5, pBust, minutes, recommended: { deposit: 10 } },
  }) as unknown as OfferRow

const ids = (rows: OfferRow[]) => rows.map((r) => r.offer.id)
const rows = [row('neg', -5, 0.1), row('small', 10, 0.2), row('none', null), row('big', 80, 0.9)]

test('EV descending puts +EV first, then negative and unscored', () => {
  assert.deepEqual(ids(sortRows(rows, 'ev', true)), ['big', 'small', 'neg', 'none'])
})

test('another column reorders within each group, keeping +EV on top', () => {
  assert.deepEqual(ids(sortRows(rows, 'pBust', false)), ['small', 'big', 'neg', 'none'])
})

test('per hour uses EV over play time and leaves zero-minute offers unknown', () => {
  const r = [row('slow', 20, 0.5, 120), row('fast', 15, 0.5, 30), row('instant', 5, 0.5, 0)]
  assert.deepEqual(ids(sortRows(r, 'perHour', true)), ['fast', 'slow', 'instant'])
})
