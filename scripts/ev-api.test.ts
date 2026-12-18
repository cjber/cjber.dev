import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Claim } from '../lib/ev/types'
import { parseClaim } from '../functions/_lib/claims'
import { onRequest } from '../functions/api/ev/[[path]]'
import type { D1Database } from '../functions/_lib/d1'

const stored: Claim = {
  id: 'c1',
  offerId: 'op-1',
  operator: 'Op',
  claimedAt: '2026-12-01T00:00:00.000Z',
  deposit: 20,
  bonus: 20,
  cashout: null,
  status: 'playing',
  notes: '',
}

test('a new claim needs operator, deposit and status and gets defaults for the rest', () => {
  assert.deepEqual(parseClaim({ operator: 'Op', deposit: 10 }), { ok: false, error: 'status is required' })
  const res = parseClaim({ operator: ' Op ', deposit: 10.005, status: 'planned' })
  assert.ok(res.ok)
  assert.equal(res.value.operator, 'Op')
  assert.equal(res.value.deposit, 10.01)
  assert.equal(res.value.bonus, 0)
  assert.equal(res.value.cashout, null)
  assert.equal(res.value.offerId, null)
})

test('a patch overrides only the fields it sends', () => {
  const res = parseClaim({ cashout: 55.5, status: 'withdrawn' }, stored)
  assert.ok(res.ok)
  assert.deepEqual({ id: stored.id, ...res.value }, { ...stored, cashout: 55.5, status: 'withdrawn' })
})

test('rejects bad claim input', () => {
  for (const [body, error] of [
    [null, /JSON object/],
    [[1], /JSON object/],
    [{ operator: 'Op', deposit: 10, status: 'planned', id: 'x' }, /unknown fields: id/],
    [{ operator: '', deposit: 10, status: 'planned' }, /operator/],
    [{ operator: 'Op', deposit: -1, status: 'planned' }, /deposit/],
    [{ operator: 'Op', deposit: '10', status: 'planned' }, /deposit/],
    [{ operator: 'Op', deposit: Infinity, status: 'planned' }, /deposit/],
    [{ operator: 'Op', deposit: 10, status: 'won' }, /status/],
    [{ operator: 'Op', deposit: 10, status: 'planned', claimedAt: 'yesterday' }, /claimedAt/],
    [{ operator: 'Op', deposit: 10, status: 'planned', notes: 'x'.repeat(2001) }, /notes/],
    [{ operator: 'Op', deposit: 10, status: 'planned', offerId: 5 }, /offerId/],
  ] as const) {
    const res = parseClaim(body)
    assert.ok(!res.ok && error.test(res.error), JSON.stringify(body)?.slice(0, 80))
  }
})

test('the API fails closed with 503 before touching D1 when Access is not configured', async () => {
  const db = new Proxy({}, { get: () => assert.fail('D1 was used') }) as D1Database
  const res = await onRequest({
    request: new Request('https://cjber.dev/api/ev/offers'),
    env: { EV_DB: db, ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: '' },
    params: { path: ['offers'] },
  })
  assert.equal(res.status, 503)
  assert.equal(res.headers.get('Cache-Control'), 'no-store')
  assert.match(res.headers.get('X-Robots-Tag') ?? '', /noindex/)
})
