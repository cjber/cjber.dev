import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { ALLOWED_EMAIL, verifyAccess } from '../functions/_lib/access'

const AUD = 'test-aud'
const NOW = 1_800_000_000_000
const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const encodeJson = (value: unknown) => b64url(new TextEncoder().encode(JSON.stringify(value)))

async function makeKey(kid: string) {
  const pair = await crypto.subtle.generateKey(
    { ...RS256, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ['sign', 'verify'],
  )
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid, alg: 'RS256', use: 'sig' }
  return { kid, privateKey: pair.privateKey, jwk }
}

type Key = Awaited<ReturnType<typeof makeKey>>

async function sign(key: Key, payload: Record<string, unknown>, header: Record<string, unknown> = {}) {
  const head = encodeJson({ alg: 'RS256', kid: key.kid, typ: 'JWT', ...header })
  const body = encodeJson(payload)
  const sig = await crypto.subtle.sign(RS256, key.privateKey, new TextEncoder().encode(`${head}.${body}`))
  return `${head}.${body}.${b64url(new Uint8Array(sig))}`
}

// tsx runs this file as CommonJS, so the keys are made in a before hook, not with top-level await.
let primary: Key
let other: Key
let rotated: Key
before(async () => {
  ;[primary, other, rotated] = await Promise.all([makeKey('k1'), makeKey('k1'), makeKey('k2')])
})

// The verifier caches keys per team domain, so each test gets its own domain.
let domainCounter = 0
function setup(keys: Key[] = [primary]) {
  const domain = `team${++domainCounter}.cloudflareaccess.com`
  const served = { keys: keys.map((k) => k.jwk) }
  const calls: string[] = []
  const fetchImpl = (async (url: string) => {
    calls.push(url)
    return new Response(JSON.stringify(served), { status: 200 })
  }) as unknown as typeof fetch
  const env = { ACCESS_TEAM_DOMAIN: domain, ACCESS_AUD: AUD }
  const claims = (extra: Record<string, unknown> = {}) => ({
    aud: [AUD],
    iss: `https://${domain}`,
    exp: NOW / 1000 + 600,
    iat: NOW / 1000 - 10,
    email: ALLOWED_EMAIL,
    ...extra,
  })
  let now = NOW
  const check = (token: string | null, via: 'header' | 'cookie' = 'header') => {
    const headers = new Headers()
    if (token && via === 'header') headers.set('Cf-Access-Jwt-Assertion', token)
    if (token && via === 'cookie') headers.set('Cookie', `theme=dark; CF_Authorization=${token}`)
    return verifyAccess(new Request('https://cjber.dev/api/ev/offers', { headers }), env, { fetchImpl, now: () => now })
  }
  return { env, served, calls, claims, check, advance: (ms: number) => (now += ms) }
}

test('accepts a valid token from the header or the cookie', async () => {
  const s = setup()
  const token = await sign(primary, s.claims())
  assert.deepEqual(await s.check(token), { ok: true, email: ALLOWED_EMAIL })
  assert.deepEqual(await s.check(token, 'cookie'), { ok: true, email: ALLOWED_EMAIL })
  assert.equal(s.calls.length, 1, 'keys are cached between requests')
  assert.equal(s.calls[0], `https://${s.env.ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`)
})

test('accepts a string aud', async () => {
  const s = setup()
  assert.equal((await s.check(await sign(primary, s.claims({ aud: AUD })))).ok, true)
})

test('fails closed with 503 when Access is not configured', async () => {
  for (const env of [{ ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: AUD }, { ACCESS_TEAM_DOMAIN: 'x.cloudflareaccess.com', ACCESS_AUD: '' }, {}]) {
    const res = await verifyAccess(new Request('https://cjber.dev/api/ev/offers'), env)
    assert.deepEqual(res, { ok: false, status: 503, error: 'Access is not configured' })
  }
})

test('rejects a missing or malformed token with 401', async () => {
  const s = setup()
  assert.equal((await s.check(null)).ok, false)
  for (const bad of ['abc', 'a.b', 'a.b.c', '!!!.###.$$$']) {
    const res = await s.check(bad)
    assert.equal(res.ok === false && res.status, 401, bad)
  }
})

async function rejects(token: Promise<string> | string, status: number, error: string, s = setup()) {
  const res = await s.check(await token)
  assert.deepEqual(res, { ok: false, status, error })
}

test('rejects each bad claim or header', async () => {
  const s = setup()
  await rejects(sign(other, s.claims()), 401, 'bad signature', s)
  await rejects(sign(primary, s.claims(), { alg: 'HS256' }), 401, 'unsupported token algorithm', s)
  await rejects(sign(primary, s.claims(), { alg: 'none' }), 401, 'unsupported token algorithm', s)
  await rejects(sign(primary, s.claims({ aud: ['someone-else'] })), 401, 'wrong audience', s)
  await rejects(sign(primary, s.claims({ iss: 'https://evil.cloudflareaccess.com' })), 401, 'wrong issuer', s)
  await rejects(sign(primary, s.claims({ exp: NOW / 1000 - 1 })), 401, 'token expired', s)
  await rejects(sign(primary, s.claims({ exp: undefined })), 401, 'token expired', s)
  await rejects(sign(primary, s.claims({ nbf: NOW / 1000 + 60 })), 401, 'token not yet valid', s)
  await rejects(sign(primary, s.claims({ email: 'someone@example.com' })), 403, 'not allowed', s)
  await rejects(sign(primary, s.claims({ email: undefined })), 403, 'not allowed', s)
})

test('a tampered payload fails the signature check', async () => {
  const s = setup()
  const [head, , sig] = (await sign(primary, s.claims({ email: 'someone@example.com' }))).split('.')
  await rejects(`${head}.${encodeJson(s.claims())}.${sig}`, 401, 'bad signature', s)
})

test('an unknown kid refetches the keys, at most once a minute', async () => {
  const s = setup([primary])
  assert.equal((await s.check(await sign(primary, s.claims()))).ok, true)
  s.served.keys.push(rotated.jwk)
  const token = await sign(rotated, s.claims())
  await rejects(token, 401, 'unknown signing key', s)
  assert.equal(s.calls.length, 1, 'no refetch within a minute of the last one')
  s.advance(61_000)
  assert.equal((await s.check(token)).ok, true)
  assert.equal(s.calls.length, 2)
})

test('returns 503 when the certs endpoint fails', async () => {
  const fetchImpl = (async () => new Response('down', { status: 500 })) as unknown as typeof fetch
  const env = { ACCESS_TEAM_DOMAIN: 'down.cloudflareaccess.com', ACCESS_AUD: AUD }
  const token = await sign(primary, { aud: AUD, iss: 'https://down.cloudflareaccess.com', exp: NOW / 1000 + 60, email: ALLOWED_EMAIL })
  const req = new Request('https://cjber.dev/api/ev/offers', { headers: { 'Cf-Access-Jwt-Assertion': token } })
  assert.deepEqual(await verifyAccess(req, env, { fetchImpl, now: () => NOW }), { ok: false, status: 503, error: 'could not load Access keys' })
})
