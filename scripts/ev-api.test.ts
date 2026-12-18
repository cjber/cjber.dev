import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import type { Claim } from '../lib/ev/types'
import { parseClaim } from '../functions/_lib/claims'
import { onRequest } from '../functions/api/ev/[[path]]'
import { ALLOWED_EMAIL } from '../functions/_lib/access'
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
  expectedEv: 4.2,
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
  assert.equal(res.value.expectedEv, null)
})

test('expectedEv is optional, may be negative and is rounded to pence', () => {
  const res = parseClaim({ operator: 'Op', deposit: 10, status: 'planned', expectedEv: -3.456 })
  assert.ok(res.ok)
  assert.equal(res.value.expectedEv, -3.46)
  const cleared = parseClaim({ expectedEv: null }, stored)
  assert.ok(cleared.ok)
  assert.equal(cleared.value.expectedEv, null)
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
    [{ operator: 'Op', deposit: 10, status: 'planned', expectedEv: '4' }, /expectedEv/],
    [{ operator: 'Op', deposit: 10, status: 'planned', expectedEv: NaN }, /expectedEv/],
    [{ operator: 'Op', deposit: 10, status: 'planned', expectedEv: -2_000_000 }, /expectedEv/],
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

const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const
const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const encodeJson = (value: unknown) => b64url(new TextEncoder().encode(JSON.stringify(value)))

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

/** Serves a fresh Access key through fetch and returns an env plus a token it accepts. */
async function signedIn() {
  const pair = await crypto.subtle.generateKey({ ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['sign', 'verify'])
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }
  globalThis.fetch = (async () => new Response(JSON.stringify({ keys: [jwk] }))) as unknown as typeof fetch
  const domain = `claims${crypto.randomUUID()}.cloudflareaccess.com`
  const now = Math.floor(Date.now() / 1000)
  const head = encodeJson({ alg: 'RS256', kid: 'k1', typ: 'JWT' })
  const body = encodeJson({ aud: ['aud'], iss: `https://${domain}`, exp: now + 600, iat: now - 10, email: ALLOWED_EMAIL })
  const sig = await crypto.subtle.sign(RS256, pair.privateKey, new TextEncoder().encode(`${head}.${body}`))
  return { env: { ACCESS_TEAM_DOMAIN: domain, ACCESS_AUD: 'aud' }, token: `${head}.${body}.${b64url(new Uint8Array(sig))}` }
}

/** An in-memory claims table speaking the few statements the handler sends. */
function claimsDb() {
  const rows = new Map<string, Record<string, unknown>>()
  const sql: string[] = []
  const cols = ['offer_id', 'operator', 'claimed_at', 'deposit', 'bonus', 'cashout', 'status', 'notes', 'expected_ev']
  const db: D1Database = {
    prepare(query: string) {
      sql.push(query)
      let args: unknown[] = []
      const stmt = {
        bind: (...values: unknown[]) => ((args = values), stmt),
        first: async <T,>() => (rows.get(args[0] as string) ?? null) as T | null,
        all: async <T,>() => ({ results: [...rows.values()] as T[], meta: { changes: 0 } }),
        run: async () => {
          const id = args[cols.length] as string
          rows.set(id, { id, ...Object.fromEntries(cols.map((c, i) => [c, args[i]])) })
          return { results: [], meta: { changes: 1 } }
        },
      }
      return stmt
    },
  }
  return { db, rows, sql }
}

test('a claim keeps the expected EV it was logged with, with no join to the re-scored offer', async () => {
  const { env, token } = await signedIn()
  const { db, rows, sql } = claimsDb()
  const call = (method: string, path: string[], body?: unknown) =>
    onRequest({
      request: new Request(`https://cjber.dev/api/ev/${path.join('/')}`, {
        method,
        headers: { 'Cf-Access-Jwt-Assertion': token, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      env: { ...env, EV_DB: db },
      params: { path },
    })

  const created = await call('POST', ['claims'], { offerId: 'op-1', operator: 'Op', deposit: 20, status: 'planned', expectedEv: 4.25 })
  assert.equal(created.status, 201)
  const claim = (await created.json()) as Claim
  assert.equal(claim.expectedEv, 4.25)
  assert.equal(rows.get(claim.id)?.expected_ev, 4.25)

  const patched = await call('PATCH', ['claims', claim.id], { expectedEv: 3 })
  assert.equal(((await patched.json()) as Claim).expectedEv, 3)

  const listed = (await (await call('GET', ['claims'])).json()) as { claims: Claim[] }
  assert.deepEqual(listed.claims.map((c) => c.expectedEv), [3])
  assert.ok(sql.every((q) => !/offers/i.test(q)), sql.join('\n'))
})
